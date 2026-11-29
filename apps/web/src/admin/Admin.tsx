import { giversOf, LIMITS, receiveOnlyOf } from '@psst/domain/config';
import { runDraw } from '@psst/domain/matching/draw';
import { joinNames } from '@psst/domain/names';
import { cryptoRng } from '@psst/domain/random';
import { integrityIssues, readinessIssues } from '@psst/domain/validate';
import { useEffect, useMemo, useState } from 'preact/hooks';

import { api } from '../api';
import { longDate, moment, shortDate } from '../format';
import { navigate } from '../navigate';
import { forgetEvent, markAdminLinkSaved, rememberEvent, storedEvent } from '../storage';
import { CopyButton, Dialog, Notice, ShareButton } from '../ui';
import { type DrawCheck, Draws } from './Draws';
import { Exclusions } from './Exclusions';
import { Links } from './Links';
import { People } from './People';
import { type DrawFailure, type SaveState, useEvent } from './useEvent';

const SAVE_LABELS: Record<SaveState, string> = {
  saved: 'Guardado',
  saving: 'Guardando…',
  unsaved: 'Sin guardar…',
  invalid: 'Sin guardar: completa los nombres que faltan',
  error: 'No se ha podido guardar: se reintentará con el próximo cambio',
  conflict: 'Otro dispositivo ha cambiado este evento',
};

export const Admin = ({ eventId }: { eventId: string }) => {
  const token = location.hash.slice(1);
  if (!/^[\w-]{43}$/u.test(token)) {
    return (
      <main class="page page--narrow">
        <section class="card">
          <h1>Enlace de organizador incompleto</h1>
          <p>
            A este enlace le falta su parte final. Ábrelo tal y como lo guardaste al crear el
            evento.
          </p>
        </section>
      </main>
    );
  }
  return <Organizer eventId={eventId} token={token} />;
};

const Organizer = ({ eventId, token }: { eventId: string; token: string }) => {
  const { load, server, draft, config, save, version, edit, editDraft, refresh, draw } = useEvent(
    eventId,
    token,
  );
  const [bannerOpen, setBannerOpen] = useState(
    () => storedEvent(eventId)?.adminLinkSaved === false,
  );
  const [confirmRedraw, setConfirmRedraw] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [failure, setFailure] = useState<DrawFailure>();
  const [justDrawn, setJustDrawn] = useState(false);
  const adminUrl = `${location.origin}/admin/${eventId}#${token}`;

  const serverName = server?.details.name;
  useEffect(() => {
    if (load === 'ready' && serverName !== undefined) {
      document.title = `${serverName} · Amigo Invisible`;
      // Arriving by the link on another device: remember it there too, without the banner.
      rememberEvent(eventId, serverName, `/admin/${eventId}#${token}`);
    }
  }, [load, serverName, eventId, token]);

  // The live check: integrity, readiness, then each draw tried for real (results thrown away).
  const check = useMemo(() => {
    const issues = [...integrityIssues(config), ...readinessIssues(config)];
    const perDraw = new Map<string, DrawCheck>();
    const rng = cryptoRng();
    for (const draw of config.draws) {
      const own = issues.filter((issue) => issue.drawId === draw.id).map((issue) => issue.message);
      if (own.length > 0) {
        perDraw.set(draw.id, { ok: false, summary: own[0] ?? '', details: own.slice(1) });
        continue;
      }
      const outcome = runDraw(config, draw, rng);
      perDraw.set(draw.id, outcome.ok ? { ok: true } : { ok: false, ...outcome.problem });
    }
    const general = issues
      .filter((issue) => issue.drawId === undefined)
      .map((issue) => issue.message);
    const ready = issues.length === 0 && [...perDraw.values()].every((result) => result.ok);
    return { perDraw, general, ready };
  }, [config]);

  if (load === 'loading') {
    return <p class="page muted center">Cargando…</p>;
  }
  if (load === 'notFound' || !server) {
    return (
      <main class="page page--narrow">
        <section class="card">
          <h1>{load === 'notFound' ? 'Este evento no existe' : 'No se ha podido cargar'}</h1>
          <p>
            {load === 'notFound'
              ? 'Puede que el enlace no esté completo, que el evento se haya borrado, o que ya haya pasado y se haya eliminado automáticamente.'
              : 'Comprueba tu conexión y vuelve a cargar la página.'}
          </p>
        </section>
      </main>
    );
  }

  const givers = giversOf(config);
  const receiveOnly = receiveOnlyOf(config);
  const drawn = server.envelopes.length > 0;
  const opened = server.envelopes.filter((envelope) => envelope.opens > 0);
  const stale = drawn && server.drawnVersion !== null && version > server.drawnVersion;

  const runTheDraw = async () => {
    setConfirmRedraw(false);
    setDrawing(true);
    setFailure(undefined);
    const result = await draw();
    setDrawing(false);
    setFailure(result);
    if (!result) {
      setJustDrawn(true);
      document.getElementById('enlaces')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <main class="page">
      {bannerOpen && (
        <section class="card card--highlight" aria-labelledby="admin-link">
          <h2 id="admin-link">Guarda tu enlace de organizador</h2>
          <p>
            Es la única forma de volver a este evento: no hay cuentas ni contraseñas, y si lo
            pierdes no se puede recuperar. Guárdalo donde no lo vea nadie más (por ejemplo, en un
            mensaje a ti mismo o en tus notas).
          </p>
          <input
            class="link"
            readOnly
            value={adminUrl}
            onFocus={(focus) => focus.currentTarget.select()}
          />
          <div class="actions">
            <CopyButton text={adminUrl} label="Copiar enlace" className="button button--primary" />
            <ShareButton
              title="Amigo Invisible: enlace de organizador"
              text={`Enlace de organizador de «${server.details.name}». No lo compartas.`}
              url={adminUrl}
              className="button"
            />
            <button
              type="button"
              class="button button--quiet"
              onClick={() => {
                markAdminLinkSaved(eventId);
                setBannerOpen(false);
              }}
            >
              Ya lo he guardado
            </button>
          </div>
        </section>
      )}

      <header class="page__header">
        <p class="eyebrow">Organizar</p>
        <h1>{draft.name || server.details.name}</h1>
        <p class="muted small">
          {draft.date ? `${longDate(draft.date)} · ` : ''}Se borrará automáticamente el{' '}
          {shortDate(server.deleteAfter)}.
        </p>
        <p class={`save save--${save}`} aria-live="polite">
          {SAVE_LABELS[save]}
          {save === 'conflict' && (
            <button type="button" class="button button--small" onClick={() => location.reload()}>
              Recargar
            </button>
          )}
        </p>
      </header>

      <fieldset class="plain" disabled={drawing}>
        <section class="card">
          <h2>Detalles</h2>
          <label class="field">
            <span>Nombre</span>
            <input
              name="event-name"
              value={draft.name}
              maxLength={LIMITS.eventName}
              onInput={(input) => editDraft({ name: input.currentTarget.value })}
            />
          </label>
          <div class="row">
            <label class="field">
              <span>Fecha</span>
              <input
                name="event-date"
                type="date"
                value={draft.date}
                onInput={(input) => editDraft({ date: input.currentTarget.value })}
              />
            </label>
            <label class="field">
              <span>Presupuesto</span>
              <input
                name="event-budget"
                value={draft.budget}
                maxLength={LIMITS.budget}
                placeholder="30 €"
                onInput={(input) => editDraft({ budget: input.currentTarget.value })}
              />
            </label>
          </div>
          <label class="field">
            <span>Notas para todos</span>
            <textarea
              name="event-notes"
              value={draft.notes}
              rows={3}
              maxLength={LIMITS.notes}
              onInput={(input) => editDraft({ notes: input.currentTarget.value })}
            />
          </label>
        </section>

        <People config={config} edit={edit} />
        <Exclusions config={config} edit={edit} />
        <Draws config={config} edit={edit} checks={check.perDraw} />

        <section class="card" aria-labelledby="sortear">
          <h2 id="sortear">Sortear</h2>
          {givers.length > 0 && (
            <p>
              Recibirán un enlace ({givers.length}):{' '}
              {joinNames(givers.map((person) => person.name))}.
              {receiveOnly.length > 0 &&
                ` Solo reciben, sin enlace: ${joinNames(receiveOnly.map((person) => person.name))}.`}
            </p>
          )}
          {check.general.map((issue) => (
            <Notice key={issue} kind="warning">
              {issue}
            </Notice>
          ))}
          {!check.ready && check.general.length === 0 && (
            <Notice kind="warning">Revisa los sorteos marcados con ✗ antes de sortear.</Notice>
          )}
          {failure?.kind === 'error' && <Notice kind="danger">{failure.message}</Notice>}
          {failure?.kind === 'problems' && (
            <Notice kind="danger">
              {[...failure.issues, ...failure.problems.map(({ problem }) => problem.summary)].join(
                ' ',
              )}
            </Notice>
          )}
          <p class="muted small">
            El sorteo se hace aquí, en este dispositivo. Nadie, tampoco tú, verá quién regala a
            quién: solo los enlaces.
          </p>
          <button
            type="button"
            class="button button--primary button--block button--big"
            disabled={!check.ready || drawing || save === 'conflict'}
            onClick={() => (drawn ? setConfirmRedraw(true) : void runTheDraw())}
          >
            {drawing ? 'Sorteando…' : drawn ? 'Volver a sortear' : 'Sortear'}
          </button>
        </section>
      </fieldset>

      {drawn && (
        <Links
          eventId={eventId}
          eventName={server.details.name}
          envelopes={server.envelopes}
          drawnAt={server.drawnAt}
          stale={stale}
          justDrawn={justDrawn}
          refresh={() => void refresh().catch(() => undefined)}
        />
      )}

      <section class="card card--plain">
        <h2>Borrar el evento</h2>
        <p class="muted small">
          Borra el evento, los enlaces y su historial del servidor. No se puede deshacer.
        </p>
        <button type="button" class="button button--danger" onClick={() => setConfirmDelete(true)}>
          Borrar evento
        </button>
      </section>

      <Dialog
        open={confirmRedraw}
        title="¿Volver a sortear?"
        confirmLabel="Sí, volver a sortear"
        danger
        onCancel={() => setConfirmRedraw(false)}
        onConfirm={() => void runTheDraw()}
      >
        <p>
          Los enlaces actuales dejarán de funcionar y tendrás que enviar los nuevos a{' '}
          <strong>todo el mundo</strong>.
        </p>
        {opened.length > 0 ? (
          <Notice kind="warning">
            {opened.length === 1
              ? `${opened[0]?.giverName} ya ha abierto su enlace y ha visto un resultado que dejará de valer.`
              : `${joinNames(opened.map((envelope) => envelope.giverName))} ya han abierto su enlace (${opened.length} de ${server.envelopes.length}) y han visto un resultado que dejará de valer.`}
          </Notice>
        ) : (
          <p>Nadie ha abierto todavía su enlace.</p>
        )}
      </Dialog>

      <Dialog
        open={confirmDelete}
        title="¿Borrar el evento?"
        confirmLabel="Borrar"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          api
            .deleteEvent(eventId, token)
            .then(() => {
              forgetEvent(eventId);
              navigate('/');
            })
            .catch(() => setConfirmDelete(false));
        }}
      >
        <p>
          Se borrarán el evento, sus sorteos, los enlaces y su historial. Los enlaces enviados
          dejarán de funcionar.
        </p>
      </Dialog>

      {server.drawnAt && <p class="muted center small">Último sorteo: {moment(server.drawnAt)}.</p>}
    </main>
  );
};
