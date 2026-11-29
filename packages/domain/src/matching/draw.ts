import type { ClassicDraw, Draw, EventConfig, KidsDraw } from '../config.js';

import { count, joinNames } from '../names.js';
import { type Rng } from '../random.js';
import { integrityIssues, readinessIssues } from '../validate.js';
import { type ClassicSolution, components, solveClassic } from './classic.js';
import { kidsQuota, solveKids } from './kids.js';

/**
 * Draws on the event's config: the rules (household, exclusions) become `allowed` matrices for the solvers, and
 * impossible draws come back with an explanation in plain Spanish for the organizer.
 */
export interface Problem {
  summary: string;
  details: string[];
}

export interface ClassicResult {
  flavour: 'classic';
  drawId: string;
  pairs: Array<{ giver: string; receiver: string }>;
}

export interface KidsResult {
  flavour: 'kids';
  drawId: string;
  units: string[][];
  pairs: Array<{ unit: number; kid: string }>;
}

export type DrawResult = ClassicResult | KidsResult;

export type DrawOutcome =
  { ok: false; drawId: string; problem: Problem } | { ok: true; result: DrawResult };

/** Whether `giver` may give to `receiver` in a draw: never themselves, nor (by choice) their household, nor an
 * exclusion. */
export const createRules = (config: EventConfig) => {
  const householdOf = new Map(config.people.map((person) => [person.id, person.householdId]));
  const excluded = new Set<string>();
  for (const exclusion of config.exclusions) {
    excluded.add(`${exclusion.from}>${exclusion.to}`);
    if (exclusion.twoWay) {
      excluded.add(`${exclusion.to}>${exclusion.from}`);
    }
  }
  return (giver: string, receiver: string, householdRule: boolean): boolean =>
    giver !== receiver &&
    !(householdRule && householdOf.get(giver) === householdOf.get(receiver)) &&
    !excluded.has(`${giver}>${receiver}`);
};

const namer = (config: EventConfig) => {
  const names = new Map(config.people.map((person) => [person.id, person.name]));
  return (personId: string): string => names.get(personId) ?? '?';
};

const verb = (people: number, singular: string, plural: string): string =>
  people === 1 ? singular : plural;

const classicAllowed = (config: EventConfig, draw: ClassicDraw): boolean[][] => {
  const may = createRules(config);
  return draw.participants.map((giver) =>
    draw.participants.map((receiver) => may(giver, receiver, draw.householdRule)),
  );
};

const explainClassic = (
  config: EventConfig,
  draw: ClassicDraw,
  allowed: boolean[][],
  solution: Exclude<ClassicSolution, { status: 'ok' }>,
): Problem => {
  const nameOf = namer(config);
  const ids = draw.participants;
  const n = ids.length;
  const giving = allowed.map((row) => row.filter(Boolean).length);
  const receiving = ids.map((_, receiver) => allowed.filter((row) => row[receiver]).length);
  const cannot = `No se puede hacer «${draw.name}».`;

  // People or kids with no valid candidate at all: the plainest reason, and the one to fix first.
  const noOne = ids.filter((_, giver) => giving[giver] === 0).map(nameOf);
  const nobody = ids.filter((_, receiver) => receiving[receiver] === 0).map(nameOf);
  const details: string[] = [];
  if (noOne.length > 0) {
    details.push(
      `${joinNames(noOne)} no ${verb(noOne.length, 'tiene', 'tienen')} a nadie a quien regalar: el resto de participantes son de su hogar o están excluidos.`,
    );
  }
  if (nobody.length > 0) {
    details.push(`Nadie puede regalar a ${joinNames(nobody)}.`);
  }
  if (details.length > 0) {
    return { summary: cannot, details };
  }

  // One household with more than half the participants: its members can't all give outside it.
  if (draw.householdRule) {
    const householdOf = new Map(config.people.map((person) => [person.id, person.householdId]));
    const sizes = new Map<string, number>();
    for (const personId of ids) {
      const household = householdOf.get(personId) ?? '';
      sizes.set(household, (sizes.get(household) ?? 0) + 1);
    }
    for (const [householdId, size] of sizes) {
      if (size > n - size) {
        const name =
          config.households.find((household) => household.id === householdId)?.name ?? '';
        details.push(
          `El hogar «${name}» tiene ${size} de los ${n} participantes: como nadie regala a alguien de su hogar, no hay bastantes personas de fuera para todos.`,
        );
      }
    }
    if (details.length > 0) {
      return { summary: cannot, details };
    }
  }

  const counts = ids.map(
    (personId, giver) =>
      `${nameOf(personId)}: puede regalar a ${count(giving[giver] ?? 0, 'persona', 'personas')}.`,
  );
  if (solution.status === 'impossible' && solution.cause === 'disconnected') {
    const smallest = components(allowed).toSorted((a, b) => a.length - b.length)[0] ?? [];
    const names = smallest.map((index) => nameOf(ids[index] ?? ''));
    return {
      summary: `No se puede hacer «${draw.name}» en una sola cadena.`,
      details: [
        `${joinNames(names)} no ${verb(names.length, 'puede', 'pueden')} enlazar con el resto de la cadena con estas exclusiones.`,
        'Quita alguna exclusión o desactiva «Una sola cadena».',
      ],
    };
  }
  if (draw.singleLoop) {
    const loose = solveClassic(allowed, () => 0, { singleLoop: false, attempts: 0 });
    if (loose.status === 'ok') {
      return {
        summary:
          solution.status === 'gaveUp'
            ? `No he encontrado ninguna forma de hacer «${draw.name}» en una sola cadena.`
            : `No se puede hacer «${draw.name}» en una sola cadena.`,
        details: ['Sin «Una sola cadena» sí se podría sortear.', ...counts],
      };
    }
  }
  return {
    summary: `Las exclusiones de «${draw.name}» son demasiado estrictas: no hay ninguna combinación posible.`,
    details: counts,
  };
};

const runClassic = (config: EventConfig, draw: ClassicDraw, rng: Rng): DrawOutcome => {
  const allowed = classicAllowed(config, draw);
  const solution = solveClassic(allowed, rng, { singleLoop: draw.singleLoop });
  if (solution.status !== 'ok') {
    return { ok: false, drawId: draw.id, problem: explainClassic(config, draw, allowed, solution) };
  }
  return {
    ok: true,
    result: {
      flavour: 'classic',
      drawId: draw.id,
      pairs: solution.receivers.map((receiver, giver) => ({
        giver: draw.participants[giver] ?? '',
        receiver: draw.participants[receiver] ?? '',
      })),
    },
  };
};

/** A unit may give to a kid only if every member may. */
const kidsAllowed = (config: EventConfig, draw: KidsDraw): boolean[][] => {
  const may = createRules(config);
  return draw.units.map((unit) =>
    draw.kids.map((kid) => unit.every((member) => may(member, kid, draw.householdRule))),
  );
};

const explainKids = (config: EventConfig, draw: KidsDraw, allowed: boolean[][]): Problem => {
  const nameOf = namer(config);
  const unitName = (unit: readonly string[]): string => joinNames(unit.map(nameOf));
  const perUnit = allowed.map((row) => row.filter(Boolean).length);
  const perKid = draw.kids.map((_, kid) => allowed.filter((row) => row[kid]).length);
  const quota = kidsQuota(draw.units.length, draw.kids.length);
  const cannot = `No se puede hacer «${draw.name}».`;
  const details: string[] = [];

  draw.units.forEach((unit, index) => {
    if (perUnit[index] === 0) {
      details.push(
        `${unitName(unit)} no ${verb(unit.length, 'puede', 'pueden')} regalar a ninguno de los niños: son de su hogar o están excluidos.`,
      );
    }
  });
  const nobody = draw.kids.filter((_, kid) => perKid[kid] === 0).map(nameOf);
  if (nobody.length > 0) {
    details.push(`Nadie puede regalar a ${joinNames(nobody)}.`);
  }
  if (details.length > 0) {
    return { summary: cannot, details };
  }

  if (quota.perUnit.min > 1) {
    draw.units.forEach((unit, index) => {
      const options = perUnit[index] ?? 0;
      if (options < quota.perUnit.min) {
        details.push(
          `${unitName(unit)} solo ${verb(unit.length, 'puede', 'pueden')} regalar a ${count(options, 'niño', 'niños')}, pero a cada grupo le tocan al menos ${quota.perUnit.min}.`,
        );
      }
    });
  }
  if (quota.perKid.min > 1) {
    draw.kids.forEach((kid, index) => {
      const options = perKid[index] ?? 0;
      if (options < quota.perKid.min) {
        details.push(
          `A ${nameOf(kid)} solo le ${verb(options, 'puede', 'pueden')} regalar ${count(options, 'grupo', 'grupos')}, pero a cada niño le tocan al menos ${quota.perKid.min}.`,
        );
      }
    });
  }
  if (details.length > 0) {
    return { summary: cannot, details };
  }
  return {
    summary: `Las exclusiones de «${draw.name}» son demasiado estrictas para repartir a los niños de forma equilibrada.`,
    details: [
      ...draw.units.map(
        (unit, index) =>
          `${unitName(unit)}: ${count(perUnit[index] ?? 0, 'niño posible', 'niños posibles')}.`,
      ),
      ...draw.kids.map(
        (kid, index) =>
          `${nameOf(kid)}: ${count(perKid[index] ?? 0, 'grupo posible', 'grupos posibles')}.`,
      ),
    ],
  };
};

const runKids = (config: EventConfig, draw: KidsDraw, rng: Rng): DrawOutcome => {
  const allowed = kidsAllowed(config, draw);
  const solution = solveKids(allowed, draw.kids.length, rng);
  if (solution.status !== 'ok') {
    return { ok: false, drawId: draw.id, problem: explainKids(config, draw, allowed) };
  }
  return {
    ok: true,
    result: {
      flavour: 'kids',
      drawId: draw.id,
      units: draw.units.map((unit) => [...unit]),
      pairs: solution.pairs.map(([unit, kid]) => ({ unit, kid: draw.kids[kid] ?? '' })),
    },
  };
};

export const runDraw = (config: EventConfig, draw: Draw, rng: Rng): DrawOutcome =>
  draw.flavour === 'classic' ? runClassic(config, draw, rng) : runKids(config, draw, rng);

export type EventOutcome =
  | { ok: false; issues: string[]; problems: Array<{ drawId: string; problem: Problem }> }
  | { ok: true; results: DrawResult[] };

/**
 * Every draw of the event, or why not. The live check while editing calls this too, and throws the results away.
 */
export const runEvent = (config: EventConfig, rng: Rng): EventOutcome => {
  const issues = [...integrityIssues(config), ...readinessIssues(config)];
  if (issues.length > 0) {
    return { ok: false, issues: issues.map((issue) => issue.message), problems: [] };
  }
  const results: DrawResult[] = [];
  const problems: Array<{ drawId: string; problem: Problem }> = [];
  for (const draw of config.draws) {
    const outcome = runDraw(config, draw, rng);
    if (outcome.ok) {
      results.push(outcome.result);
    } else {
      problems.push({ drawId: outcome.drawId, problem: outcome.problem });
    }
  }
  return problems.length > 0 ? { ok: false, issues: [], problems } : { ok: true, results };
};
