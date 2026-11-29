import { randomPermutation, type Rng, shuffle } from '../random.js';

/**
 * The kids draw on indices: giver units (a person, or people who buy together) give to kids, and
 * `allowed[unit][kid]` says whether a unit may give to a kid. Balanced both ways:
 *
 * - at least as many units as kids: each unit gets exactly one kid, and each kid gets ⌊U/K⌋ or ⌈U/K⌉ units;
 * - fewer units than kids: each kid gets exactly one unit, and each unit gets ⌊K/U⌋ or ⌈K/U⌉ kids.
 *
 * Rejection sampling first (uniform over the balanced assignments that respect the rules), then a randomized
 * maximum flow with capacities, which is polynomial, so an impossible draw is settled at once and never hangs.
 */
export type KidsAllowed = readonly (readonly boolean[])[];

export interface Quota {
  /** Kids per unit. */
  perUnit: { min: number; max: number };
  /** Units per kid. */
  perKid: { min: number; max: number };
}

export const kidsQuota = (units: number, kids: number): Quota =>
  units >= kids
    ? {
        perUnit: { min: 1, max: 1 },
        perKid: { min: Math.floor(units / kids), max: Math.ceil(units / kids) },
      }
    : {
        perUnit: { min: Math.floor(kids / units), max: Math.ceil(kids / units) },
        perKid: { min: 1, max: 1 },
      };

export type KidsSolution =
  | { status: 'ok'; method: 'flow' | 'sampling'; pairs: Array<[unit: number, kid: number]> }
  | { status: 'impossible' };

export const DEFAULT_KIDS_ATTEMPTS = 2_000;

/**
 * The general shape of both cases: each of `left` items gets exactly one of `right` items (left ≥ right), and each
 * right item gets ⌊left/right⌋ or ⌈left/right⌉ left items. Returns assignment[l] = r.
 */
const sampleBalanced = (
  left: number,
  right: number,
  ok: (l: number, r: number) => boolean,
  rng: Rng,
  attempts: number,
): number[] | undefined => {
  const low = Math.floor(left / right);
  const extra = left % right;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    // Which right items get one more is uniform; then a uniform permutation of the slots: every balanced
    // assignment is equally likely.
    const lucky = new Set(randomPermutation(right, rng).slice(0, extra));
    const slots: number[] = [];
    for (let r = 0; r < right; r += 1) {
      for (let copy = 0; copy < low + (lucky.has(r) ? 1 : 0); copy += 1) {
        slots.push(r);
      }
    }
    const assignment = shuffle(slots, rng);
    if (assignment.every((r, l) => ok(l, r))) {
      return assignment;
    }
  }
  return undefined;
};

/**
 * Max flow as a b-matching by augmenting paths, in two phases: first every right item up to ⌊left/right⌋, which must
 * saturate them all (the lower bound); then capacities raised to ⌈left/right⌉ for the left items still unassigned.
 * An augmenting path never lowers a right item's count, so the lower bounds from phase one still hold at the end.
 */
const flowBalanced = (
  left: number,
  right: number,
  ok: (l: number, r: number) => boolean,
  rng: Rng,
): number[] | undefined => {
  const low = Math.floor(left / right);
  const high = Math.ceil(left / right);
  const options = Array.from({ length: left }, (_, l) =>
    shuffle(
      Array.from({ length: right }, (__, r) => r).filter((r) => ok(l, r)),
      rng,
    ),
  );
  const assigned = Array<number>(left).fill(-1);
  const members: number[][] = Array.from({ length: right }, () => []);
  let capacity = low;

  const augment = (l: number, seen: boolean[]): boolean => {
    for (const r of options[l] ?? []) {
      if (seen[r]) {
        continue;
      }
      seen[r] = true;
      const current = members[r] ?? [];
      if (current.length < capacity) {
        current.push(l);
        assigned[l] = r;
        return true;
      }
      // `current` itself is never changed below: a success replaces members[r] with a new array, then returns.
      for (const other of current) {
        if (augment(other, seen)) {
          members[r] = (members[r] ?? []).filter((member) => member !== other);
          members[r].push(l);
          assigned[l] = r;
          return true;
        }
      }
    }
    return false;
  };

  const order = randomPermutation(left, rng);
  for (const l of order) {
    augment(l, Array<boolean>(right).fill(false));
  }
  if (members.some((group) => group.length < low)) {
    return undefined;
  }
  capacity = high;
  for (const l of order) {
    if (assigned[l] === -1 && !augment(l, Array<boolean>(right).fill(false))) {
      return undefined;
    }
  }
  return assigned;
};

export const solveKids = (
  allowed: KidsAllowed,
  kids: number,
  rng: Rng,
  { attempts = DEFAULT_KIDS_ATTEMPTS }: { attempts?: number } = {},
): KidsSolution => {
  const units = allowed.length;
  if (units === 0 || kids === 0) {
    return { status: 'impossible' };
  }
  // The side that gets exactly one is "left".
  const unitsLeft = units >= kids;
  const [left, right] = unitsLeft ? [units, kids] : [kids, units];
  const ok = (l: number, r: number): boolean =>
    (unitsLeft ? allowed[l]?.[r] : allowed[r]?.[l]) === true;
  const toPairs = (assignment: number[]): Array<[number, number]> =>
    assignment.map((r, l) => (unitsLeft ? [l, r] : [r, l]));

  const sampled = sampleBalanced(left, right, ok, rng, attempts);
  if (sampled) {
    return { status: 'ok', method: 'sampling', pairs: toPairs(sampled) };
  }
  const flowed = flowBalanced(left, right, ok, rng);
  return flowed
    ? { status: 'ok', method: 'flow', pairs: toPairs(flowed) }
    : { status: 'impossible' };
};
