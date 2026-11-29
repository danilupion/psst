import { eventDetailsSchema, LIMITS } from '@psst/domain/config';
import { useEffect, useState } from 'preact/hooks';

import { api, ApiError } from './api';
import { navigate } from './navigate';
import { forgetEvent, rememberEvent, storedEvents } from './storage';
import { Notice } from './ui';

/** Create an event, or go back to one this device remembers. */
export const Home = () => {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [budget, setBudget] = useState('');
  const [notes, setNotes] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [events, setEvents] = useState(storedEvents);

  useEffect(() => {
    document.title = 'Amigo Invisible';
    api
      .info()
      .then((info) => setNeedsCode(info.organizerCode))
      .catch(() => undefined);
  }, []);

  const create = async (event: Event) => {
    event.preventDefault();
    const details = eventDetailsSchema.safeParse({ name, date: date || null, budget, notes });
    if (!details.success) {
      setError('Ponle un nombre al evento.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const created = await api.createEvent(details.data, needsCode ? code : undefined);
      const adminPath = `/admin/${created.id}#${created.adminToken}`;
      rememberEvent(created.id, details.data.name, adminPath, false);
      navigate(adminPath);
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.status === 403
          ? 'El código de organizador no es correcto.'
          : caught instanceof ApiError && caught.status === 429
            ? 'Has creado muchos eventos seguidos. Espera un rato y vuelve a probar.'
            : 'No se ha podido crear el evento. Comprueba tu conexión y vuelve a probar.',
      );
      setBusy(false);
    }
  };

  return (
    <main class="page">
      <header class="hero">
        <p class="hero__icon" aria-hidden="true">
          🎁
        </p>
        <h1>Amigo Invisible</h1>
        <p class="lead">
          Organiza el amigo invisible de la familia. El sorteo se hace en tu móvil y cada persona
          recibe un enlace con su resultado cifrado: nadie más puede verlo, ni tú ni el servidor.
        </p>
      </header>

      {events.length > 0 && (
        <section class="card">
          <h2>Tus eventos en este dispositivo</h2>
          <ul class="list">
            {events.map(([id, stored]) => (
              <li key={id} class="list__row">
                <a
                  href={stored.adminPath}
                  onClick={(click) => (click.preventDefault(), navigate(stored.adminPath))}
                >
                  {stored.name}
                </a>
                <button
                  type="button"
                  class="button button--small button--quiet"
                  onClick={() => {
                    forgetEvent(id);
                    setEvents(storedEvents());
                  }}
                >
                  Olvidar
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <form class="card" onSubmit={create}>
        <h2>Nuevo evento</h2>
        <label class="field">
          <span>Nombre</span>
          <input
            name="name"
            value={name}
            maxLength={LIMITS.eventName}
            placeholder="Navidad 2026 familia"
            required
            onInput={(input) => setName(input.currentTarget.value)}
          />
        </label>
        <div class="row">
          <label class="field">
            <span>Fecha (opcional)</span>
            <input
              name="date"
              type="date"
              value={date}
              onInput={(input) => setDate(input.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span>Presupuesto (opcional)</span>
            <input
              name="budget"
              value={budget}
              maxLength={LIMITS.budget}
              placeholder="30 €"
              onInput={(input) => setBudget(input.currentTarget.value)}
            />
          </label>
        </div>
        <label class="field">
          <span>Notas (opcional)</span>
          <textarea
            name="notes"
            value={notes}
            maxLength={LIMITS.notes}
            rows={3}
            placeholder="Dónde y cuándo se dan los regalos…"
            onInput={(input) => setNotes(input.currentTarget.value)}
          />
        </label>
        {needsCode && (
          <label class="field">
            <span>Código de organizador</span>
            <input
              name="code"
              value={code}
              autocomplete="off"
              required
              onInput={(input) => setCode(input.currentTarget.value)}
            />
          </label>
        )}
        {error && <Notice kind="danger">{error}</Notice>}
        <button type="submit" class="button button--primary button--block" disabled={busy}>
          {busy ? 'Creando…' : 'Crear evento'}
        </button>
      </form>

      <section class="card card--plain">
        <h2>Cómo funciona</h2>
        <ol class="steps">
          <li>Apunta a la familia por hogares: nadie regala a alguien de su propia casa.</li>
          <li>Crea uno o varios sorteos: uno entre adultos, otro para los niños…</li>
          <li>
            Pulsa «Sortear». Tu móvil hace el sorteo, cifra cada resultado y solo sube los sobres
            cerrados.
          </li>
          <li>
            Envía a cada persona su enlace. Solo esa persona lo abre, y verá si alguien lo abrió
            antes.
          </li>
        </ol>
      </section>
    </main>
  );
};
