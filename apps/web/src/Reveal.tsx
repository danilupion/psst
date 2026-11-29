import { EnvelopeError, isEnvelopeKey, openEnvelope } from '@psst/domain/envelope';
import { joinNames } from '@psst/domain/names';
import { type Payload } from '@psst/domain/payload';
import { useEffect, useState } from 'preact/hooks';

import { api, ApiError, type Open } from './api';
import { longDate, moment, times } from './format';
import { Notice } from './ui';

/**
 * One giver's envelope. Loading the page is not an open: it fetches only whose link it is. Only a tap on «Descubrir»
 * records an open and fetches the ciphertext, which the key in the fragment decrypts here, in the browser.
 */
type State =
  | { kind: 'broken' }
  | { kind: 'closed'; giverName: string; opening: boolean; failure?: string }
  | { kind: 'gone' }
  | { kind: 'loading' }
  | { kind: 'offline' }
  | { kind: 'open'; payload: Payload; opens: Open[] };

const keyFromFragment = (): string | undefined => {
  const key = location.hash.slice(1);
  return isEnvelopeKey(key) ? key : undefined;
};

export const Reveal = ({ envelopeId }: { envelopeId: string }) => {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const key = keyFromFragment();

  useEffect(() => {
    document.title = 'Amigo Invisible';
    if (!key) {
      setState({ kind: 'broken' });
      return;
    }
    api
      .envelope(envelopeId)
      .then(({ giverName }) => {
        document.title = `Para ${giverName} · Amigo Invisible`;
        setState({ kind: 'closed', giverName, opening: false });
      })
      .catch((caught: unknown) =>
        setState(
          caught instanceof ApiError && caught.status === 404
            ? { kind: 'gone' }
            : { kind: 'offline' },
        ),
      );
  }, [envelopeId, key]);

  const discover = async (giverName: string) => {
    if (!key) {
      return;
    }
    setState({ kind: 'closed', giverName, opening: true });
    try {
      const sealed = await api.open(envelopeId);
      const payload = await openEnvelope({
        envelopeId,
        key,
        iv: sealed.iv,
        ciphertext: sealed.ciphertext,
      });
      setState({ kind: 'open', payload, opens: sealed.opens });
      window.scrollTo(0, 0);
    } catch (caught) {
      setState({
        kind: 'closed',
        giverName,
        opening: false,
        failure:
          caught instanceof EnvelopeError
            ? 'Este enlace no abre su sobre: puede que esté incompleto. Pide a quien organiza que te lo reenvíe.'
            : caught instanceof ApiError && caught.status === 429
              ? 'Demasiados intentos seguidos. Espera un minuto y vuelve a probar.'
              : caught instanceof ApiError && caught.status === 404
                ? 'Este enlace ya no es válido: puede que se haya repetido el sorteo. Pide tu nuevo enlace.'
                : 'No se ha podido abrir. Comprueba tu conexión y vuelve a probar.',
      });
    }
  };

  return (
    <main class="page page--narrow">
      {state.kind === 'loading' && <p class="muted center">Cargando…</p>}
      {state.kind === 'broken' && (
        <section class="card">
          <h1>Enlace incompleto</h1>
          <p>
            A este enlace le falta su parte final, la que abre el sobre. Ábrelo desde el mensaje
            original, o pide a quien organiza que te lo reenvíe.
          </p>
        </section>
      )}
      {state.kind === 'gone' && (
        <section class="card">
          <h1>Este enlace ya no es válido</h1>
          <p>
            Puede que se haya repetido el sorteo, o que el evento ya haya pasado y se haya borrado.
            Pide tu nuevo enlace a quien organiza.
          </p>
        </section>
      )}
      {state.kind === 'offline' && (
        <section class="card">
          <h1>No se ha podido cargar</h1>
          <p>Comprueba tu conexión y vuelve a cargar la página.</p>
        </section>
      )}
      {state.kind === 'closed' && (
        <section class="card envelope">
          <p class="envelope__icon" aria-hidden="true">
            ✉️
          </p>
          <h1>
            Este enlace es para <strong>{state.giverName}</strong>
          </h1>
          <p class="lead">
            Si no eres {state.giverName}, no lo abras: cada apertura queda registrada, y{' '}
            {state.giverName} sabrá que alguien lo ha abierto.
          </p>
          {state.failure && <Notice kind="danger">{state.failure}</Notice>}
          <button
            type="button"
            class="button button--primary button--block button--big"
            disabled={state.opening}
            onClick={() => void discover(state.giverName)}
          >
            {state.opening ? 'Abriendo…' : 'Descubrir'}
          </button>
        </section>
      )}
      {state.kind === 'open' && <Revealed payload={state.payload} opens={state.opens} />}
    </main>
  );
};

const Revealed = ({ payload, opens }: { payload: Payload; opens: Open[] }) => {
  const { event } = payload;
  const [first] = opens;
  return (
    <>
      <header class="card result__event">
        <p class="eyebrow">Hola, {payload.giver}</p>
        <h1>{event.name}</h1>
        {event.date && <p class="muted">{longDate(event.date)}</p>}
        {event.budget && (
          <p>
            Presupuesto: <strong>{event.budget}</strong>
          </p>
        )}
        {event.notes && <p class="notes">{event.notes}</p>}
      </header>

      {payload.assignments.length === 0 && (
        <section class="card">
          <p>No tienes ningún regalo asignado en este evento.</p>
        </section>
      )}
      {payload.assignments.map((assignment) => (
        <section key={assignment.draw} class="card result">
          <p class="eyebrow">{assignment.draw}</p>
          {assignment.flavour === 'classic' ? (
            <>
              <p>Te ha tocado regalar a</p>
              <p class="result__name">{assignment.receiver}</p>
            </>
          ) : (
            assignment.kids.map((kid) => {
              const partners = kid.coGivers
                .filter((coGiver) => coGiver.sameUnit)
                .map((coGiver) => coGiver.name);
              const others = kid.coGivers
                .filter((coGiver) => !coGiver.sameUnit)
                .map((coGiver) => coGiver.name);
              return (
                <div key={kid.name} class="result__kid">
                  <p>Te ha tocado regalar a</p>
                  <p class="result__name">{kid.name}</p>
                  {kid.coGivers.length === 0 ? (
                    <p class="muted">Este regalo es solo tuyo.</p>
                  ) : (
                    <ul class="coGivers">
                      {partners.length > 0 && (
                        <li>
                          Compráis juntos: <strong>{joinNames(partners)}</strong>
                        </li>
                      )}
                      {others.length > 0 && (
                        <li>
                          También regala{others.length === 1 ? '' : 'n'} a {kid.name}:{' '}
                          <strong>{joinNames(others)}</strong>. Poneos de acuerdo.
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              );
            })
          )}
        </section>
      ))}

      {first && (
        <section class="card history">
          <h2>Aperturas de este enlace</h2>
          <p>
            Primera apertura: <strong>{moment(first.at)}</strong> desde{' '}
            <strong>{first.device}</strong>. Abierto {times(opens.length)}.
          </p>
          {opens.length > 1 && (
            <ol class="history__list">
              {opens.map((open, index) => (
                <li key={`${open.at}-${index}`}>
                  {moment(open.at)} · {open.device}
                </li>
              ))}
            </ol>
          )}
          <Notice kind={opens.length > 1 ? 'warning' : 'info'}>
            Si la primera apertura no fuiste tú, alguien ha visto tu resultado. Avisa a quien
            organiza para que repita el sorteo.
          </Notice>
        </section>
      )}
      <p class="muted center small">No reenvíes este enlace: es solo para ti.</p>
    </>
  );
};
