import { type ClassicDraw, type EventConfig, type KidsDraw, LIMITS } from '@psst/domain/config';
import {
  addDraw,
  removeDraw,
  setUnit,
  toggleKid,
  toggleParticipant,
  updateDraw,
} from '@psst/domain/edit';
import { kidsQuota } from '@psst/domain/matching/kids';
import { joinNames } from '@psst/domain/names';

type Edit = (change: (config: EventConfig) => EventConfig) => void;

export type DrawCheck = { ok: false; summary: string; details: string[] } | { ok: true };

/** The draws: each a flavour applied to some of the event's people, checked live as they change. */
export const Draws = ({
  config,
  edit,
  checks,
}: {
  config: EventConfig;
  edit: Edit;
  checks: Map<string, DrawCheck>;
}) => (
  <section class="card" aria-labelledby="sorteos">
    <h2 id="sorteos">Sorteos</h2>
    <p class="muted small">
      Un evento puede tener varios: por ejemplo, un sorteo clásico entre adultos y otro para los
      regalos de los niños. Cada persona recibe un solo enlace con todo lo que le toca.
    </p>
    {config.draws.map((draw) => (
      <div key={draw.id} class="draw">
        <div class="draw__header">
          <input
            class="draw__name"
            value={draw.name}
            maxLength={LIMITS.name}
            aria-label="Nombre del sorteo"
            onInput={(input) => edit(updateDraw(draw.id, { name: input.currentTarget.value }))}
          />
          <span class="badge">{draw.flavour === 'classic' ? 'Clásico' : 'Niños'}</span>
        </div>
        <Check check={checks.get(draw.id)} />
        {draw.flavour === 'classic' ? (
          <Classic config={config} draw={draw} edit={edit} />
        ) : (
          <Kids config={config} draw={draw} edit={edit} />
        )}
        <button
          type="button"
          class="button button--small button--quiet"
          onClick={() => {
            if (confirm(`¿Borrar el sorteo «${draw.name}»?`)) {
              edit(removeDraw(draw.id));
            }
          }}
        >
          Borrar sorteo
        </button>
      </div>
    ))}
    {config.draws.length < LIMITS.draws && (
      <div class="actions">
        <button type="button" class="button" onClick={() => edit(addDraw('classic'))}>
          + Sorteo clásico
        </button>
        <button type="button" class="button" onClick={() => edit(addDraw('kids'))}>
          + Sorteo de niños
        </button>
      </div>
    )}
  </section>
);

const Check = ({ check }: { check: DrawCheck | undefined }) => {
  if (!check) {
    return null;
  }
  if (check.ok) {
    return (
      <p class="check-result check-result--ok" role="status">
        ✓ Se puede sortear
      </p>
    );
  }
  return (
    <div class="check-result check-result--bad" role="status">
      <p>✗ {check.summary}</p>
      {check.details.length > 0 && (
        <ul>
          {check.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </div>
  );
};

const Classic = ({
  config,
  draw,
  edit,
}: {
  config: EventConfig;
  draw: ClassicDraw;
  edit: Edit;
}) => (
  <>
    <fieldset class="choices">
      <legend>Participantes ({draw.participants.length})</legend>
      {config.people.map((person) => (
        <label key={person.id} class="chip">
          <input
            type="checkbox"
            checked={draw.participants.includes(person.id)}
            onChange={() => edit(toggleParticipant(draw.id, person.id))}
          />
          {person.name}
        </label>
      ))}
    </fieldset>
    <label class="check">
      <input
        type="checkbox"
        checked={draw.householdRule}
        onChange={(change) =>
          edit(updateDraw(draw.id, { householdRule: change.currentTarget.checked }))
        }
      />
      Nadie regala a alguien de su hogar
    </label>
    <label class="check">
      <input
        type="checkbox"
        checked={draw.singleLoop}
        onChange={(change) =>
          edit(updateDraw(draw.id, { singleLoop: change.currentTarget.checked }))
        }
      />
      Una sola cadena (A → B → C → … → A), para abrir los regalos en cadena
    </label>
  </>
);

const Kids = ({ config, draw, edit }: { config: EventConfig; draw: KidsDraw; edit: Edit }) => {
  const nameOf = (id: string) => config.people.find((person) => person.id === id)?.name ?? '?';
  const unitOf = (id: string) => draw.units.findIndex((unit) => unit.includes(id));
  const unitLabel = (index: number) =>
    `Grupo ${index + 1}: ${joinNames((draw.units[index] ?? []).map(nameOf))}`;
  const candidates = config.people.filter((person) => !draw.kids.includes(person.id));
  const quota =
    draw.units.length > 0 && draw.kids.length > 0
      ? kidsQuota(draw.units.length, draw.kids.length)
      : undefined;
  const range = (min: number, max: number) => (min === max ? `${min}` : `${min} o ${max}`);
  return (
    <>
      <fieldset class="choices choices--stacked">
        <legend>Quién regala (los grupos compran juntos)</legend>
        {candidates.map((person) => {
          const current = unitOf(person.id);
          return (
            <label key={person.id} class="unit-row">
              <span>{person.name}</span>
              <select
                value={current === -1 ? 'none' : String(current)}
                onChange={(change) => {
                  const value = change.currentTarget.value;
                  edit(
                    setUnit(
                      draw.id,
                      person.id,
                      value === 'none' || value === 'new' ? value : Number(value),
                    ),
                  );
                }}
              >
                <option value="none">No regala</option>
                {draw.units.map((_, index) => (
                  <option key={index} value={String(index)}>
                    {unitLabel(index)}
                  </option>
                ))}
                <option value="new">Grupo propio</option>
              </select>
            </label>
          );
        })}
      </fieldset>
      <fieldset class="choices">
        <legend>Niños que reciben ({draw.kids.length})</legend>
        {config.people.map((person) => (
          <label key={person.id} class="chip">
            <input
              type="checkbox"
              checked={draw.kids.includes(person.id)}
              onChange={() => edit(toggleKid(draw.id, person.id))}
            />
            {person.name}
          </label>
        ))}
      </fieldset>
      {quota && (
        <p class="muted small">
          {draw.units.length} {draw.units.length === 1 ? 'grupo' : 'grupos'} y {draw.kids.length}{' '}
          {draw.kids.length === 1 ? 'niño' : 'niños'}:{' '}
          {draw.units.length >= draw.kids.length
            ? `cada grupo regala a 1 niño, y cada niño recibe de ${range(quota.perKid.min, quota.perKid.max)} grupos.`
            : `cada niño recibe de 1 grupo, y cada grupo regala a ${range(quota.perUnit.min, quota.perUnit.max)} niños.`}{' '}
          Quienes regalan al mismo niño verán con quién ponerse de acuerdo.
        </p>
      )}
      <label class="check">
        <input
          type="checkbox"
          checked={draw.householdRule}
          onChange={(change) =>
            edit(updateDraw(draw.id, { householdRule: change.currentTarget.checked }))
          }
        />
        Nadie regala a niños de su hogar
      </label>
    </>
  );
};
