import { type EventConfig, type Kind, LIMITS } from '@psst/domain/config';
import {
  addHousehold,
  addPerson,
  removeHousehold,
  removePerson,
  renameHousehold,
  updatePerson,
} from '@psst/domain/edit';
import { useState } from 'preact/hooks';

type Edit = (change: (config: EventConfig) => EventConfig) => void;

/** Households and their people. A household is who lives together: by default, nobody gives within their own. */
export const People = ({ config, edit }: { config: EventConfig; edit: Edit }) => {
  const [household, setHousehold] = useState('');
  return (
    <section class="card" aria-labelledby="personas">
      <h2 id="personas">Hogares y personas</h2>
      <p class="muted small">
        Un hogar es la gente que vive junta. Por defecto nadie regala a alguien de su hogar, y así
        se evitan parejas y padres con sus hijos. Adulto o niño solo cambia en qué sorteos entra
        cada persona por defecto.
      </p>
      {config.households.map((home) => (
        <HouseholdCard key={home.id} config={config} householdId={home.id} edit={edit} />
      ))}
      <form
        class="inline-form"
        onSubmit={(submit) => {
          submit.preventDefault();
          const name = household.trim();
          if (name) {
            edit(addHousehold(name));
            setHousehold('');
          }
        }}
      >
        <input
          name="new-household"
          value={household}
          maxLength={LIMITS.name}
          placeholder="Casa de Ana y Luis"
          aria-label="Nombre del nuevo hogar"
          onInput={(input) => setHousehold(input.currentTarget.value)}
        />
        <button type="submit" class="button">
          Añadir hogar
        </button>
      </form>
    </section>
  );
};

const HouseholdCard = ({
  config,
  householdId,
  edit,
}: {
  config: EventConfig;
  householdId: string;
  edit: Edit;
}) => {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('adult');
  const home = config.households.find((household) => household.id === householdId);
  if (!home) {
    return null;
  }
  const members = config.people.filter((person) => person.householdId === householdId);
  return (
    <div class="household">
      <div class="household__header">
        <input
          class="household__name"
          value={home.name}
          maxLength={LIMITS.name}
          aria-label="Nombre del hogar"
          onInput={(input) => edit(renameHousehold(householdId, input.currentTarget.value))}
        />
        <button
          type="button"
          class="button button--small button--quiet"
          aria-label={`Borrar el hogar ${home.name}`}
          onClick={() => {
            if (
              members.length === 0 ||
              confirm(`¿Borrar «${home.name}» y a sus ${members.length} personas?`)
            ) {
              edit(removeHousehold(householdId));
            }
          }}
        >
          Borrar
        </button>
      </div>
      <ul class="people">
        {members.map((person) => (
          <li key={person.id} class="person">
            <input
              value={person.name}
              maxLength={LIMITS.name}
              aria-label="Nombre"
              aria-invalid={person.name.trim() === ''}
              onInput={(input) =>
                edit(updatePerson(person.id, { name: input.currentTarget.value }))
              }
            />
            <select
              value={person.kind}
              aria-label={`${person.name}: adulto o niño`}
              onChange={(change) =>
                edit(updatePerson(person.id, { kind: change.currentTarget.value as Kind }))
              }
            >
              <option value="adult">Adulto</option>
              <option value="kid">Niño</option>
            </select>
            <button
              type="button"
              class="button button--small button--quiet"
              aria-label={`Quitar a ${person.name}`}
              onClick={() => edit(removePerson(person.id))}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <form
        class="inline-form"
        onSubmit={(submit) => {
          submit.preventDefault();
          const trimmed = name.trim();
          if (trimmed) {
            edit(addPerson({ name: trimmed, householdId, kind }));
            setName('');
          }
        }}
      >
        <input
          name="new-person"
          value={name}
          maxLength={LIMITS.name}
          placeholder="Nombre"
          aria-label={`Nueva persona en ${home.name}`}
          onInput={(input) => setName(input.currentTarget.value)}
        />
        <select
          value={kind}
          aria-label="Adulto o niño"
          onChange={(change) => setKind(change.currentTarget.value as Kind)}
        >
          <option value="adult">Adulto</option>
          <option value="kid">Niño</option>
        </select>
        <button type="submit" class="button">
          Añadir
        </button>
      </form>
    </div>
  );
};
