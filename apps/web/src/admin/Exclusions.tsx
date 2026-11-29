import { type EventConfig } from '@psst/domain/config';
import { addExclusion, removeExclusion } from '@psst/domain/edit';
import { useState } from 'preact/hooks';

type Edit = (change: (config: EventConfig) => EventConfig) => void;

/**
 * Who must not give to whom, beyond households: one way ("A no regala a B") or both. This is also how to avoid last
 * year's pairs: the server never knows any pair, so it can't remember them for you.
 */
export const Exclusions = ({ config, edit }: { config: EventConfig; edit: Edit }) => {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [twoWay, setTwoWay] = useState(false);
  const nameOf = (id: string) => config.people.find((person) => person.id === id)?.name ?? '?';
  return (
    <section class="card" aria-labelledby="exclusiones">
      <h2 id="exclusiones">Exclusiones</h2>
      <p class="muted small">
        Para casos que el hogar no cubre: por ejemplo, para no repetir las parejas del año pasado.
        Valen para todos los sorteos.
      </p>
      {config.exclusions.length > 0 && (
        <ul class="list">
          {config.exclusions.map((exclusion) => (
            <li key={exclusion.id} class="list__row">
              <span>
                <strong>{nameOf(exclusion.from)}</strong> {exclusion.twoWay ? '⇄' : '→'}{' '}
                <strong>{nameOf(exclusion.to)}</strong>{' '}
                <span class="muted small">
                  {exclusion.twoWay ? '(en los dos sentidos)' : '(solo en ese sentido)'}
                </span>
              </span>
              <button
                type="button"
                class="button button--small button--quiet"
                aria-label="Quitar exclusión"
                onClick={() => edit(removeExclusion(exclusion.id))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {config.people.length >= 2 && (
        <form
          class="exclusion-form"
          onSubmit={(submit) => {
            submit.preventDefault();
            if (from && to && from !== to) {
              edit(addExclusion(from, to, twoWay));
              setFrom('');
              setTo('');
              setTwoWay(false);
            }
          }}
        >
          <select
            value={from}
            aria-label="Quién"
            onChange={(change) => setFrom(change.currentTarget.value)}
          >
            <option value="">Quién…</option>
            {config.people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
          <span class="muted">no regala a</span>
          <select
            value={to}
            aria-label="A quién no"
            onChange={(change) => setTo(change.currentTarget.value)}
          >
            <option value="">A quién…</option>
            {config.people
              .filter((person) => person.id !== from)
              .map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
          </select>
          <label class="check">
            <input
              type="checkbox"
              checked={twoWay}
              onChange={(change) => setTwoWay(change.currentTarget.checked)}
            />
            En los dos sentidos
          </label>
          <button type="submit" class="button" disabled={!from || !to || from === to}>
            Añadir exclusión
          </button>
        </form>
      )}
    </section>
  );
};
