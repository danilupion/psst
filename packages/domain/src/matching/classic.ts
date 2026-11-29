import { randomCycle, randomPermutation, type Rng, shuffle } from '../random.js';

/**
 * The classic draw on indices: everyone gives once and receives once, nobody gets themselves, and `allowed[g][r]`
 * says whether g may give to r. Pure: no I/O, and deterministic for a given Rng.
 *
 * 1. Rejection sampling: random permutations (or, for a single loop, random cyclic permutations, Sattolo) until one
 *    respects every rule. Each valid assignment is equally likely, and with family-sized groups this almost always
 *    succeeds within the attempts.
 * 2. Otherwise a search. A randomized maximum matching first settles whether any assignment exists at all (in
 *    polynomial time, so an impossible draw is reported at once). Then a randomized backtracking search, most
 *    constrained giver first with shuffled candidates; for a single loop, a backtracking search for a Hamiltonian
 *    cycle. Both have a step budget, so the search never hangs.
 */
export type Allowed = readonly (readonly boolean[])[];

export interface ClassicOptions {
  singleLoop: boolean;
  /** Rejection-sampling attempts before searching. */
  attempts?: number;
  /** Search steps before giving up; by default scaled to the group's size, so the work stays bounded. */
  budget?: number;
}

export type ClassicSolution =
  | { status: 'ok'; method: 'sampling' | 'search'; receivers: number[] }
  | {
      status: 'impossible';
      /** matching: no assignment at all; disconnected: no single loop can link everyone; searched: none was found
       * by a search that covered every possibility. */
      cause: 'disconnected' | 'matching' | 'searched';
    }
  | { status: 'gaveUp' };

export const DEFAULT_ATTEMPTS = 2_000;

/** Roughly how many elementary operations a search may spend: tens of milliseconds at most. */
const WORK_BUDGET = 30_000_000;

const defaultBudget = (n: number): number => Math.max(1_000, Math.floor(WORK_BUDGET / (n * n)));

const may = (allowed: Allowed, giver: number, receiver: number): boolean =>
  giver !== receiver && allowed[giver]?.[receiver] === true;

const respects = (allowed: Allowed, receivers: readonly number[]): boolean =>
  receivers.every((receiver, giver) => may(allowed, giver, receiver));

const optionsOf = (allowed: Allowed, giver: number): number[] => {
  const options: number[] = [];
  for (let receiver = 0; receiver < allowed.length; receiver += 1) {
    if (may(allowed, giver, receiver)) {
      options.push(receiver);
    }
  }
  return options;
};

/**
 * A perfect matching of givers to receivers (Kuhn's augmenting paths, in random order), or undefined when none
 * exists: then no assignment respects the rules, whatever the search.
 */
export const randomMatching = (allowed: Allowed, rng: Rng): number[] | undefined => {
  const n = allowed.length;
  const options = allowed.map((_, giver) => shuffle(optionsOf(allowed, giver), rng));
  const giverOf = Array<number>(n).fill(-1);
  const augment = (giver: number, seen: boolean[]): boolean => {
    for (const receiver of options[giver] ?? []) {
      if (seen[receiver]) {
        continue;
      }
      seen[receiver] = true;
      const current = giverOf[receiver] ?? -1;
      if (current === -1 || augment(current, seen)) {
        giverOf[receiver] = giver;
        return true;
      }
    }
    return false;
  };
  for (const giver of randomPermutation(n, rng)) {
    // In Kuhn's algorithm a giver that can't be matched at its turn never can be: no perfect matching.
    if (!augment(giver, Array<boolean>(n).fill(false))) {
      return undefined;
    }
  }
  const receivers = Array<number>(n).fill(-1);
  giverOf.forEach((giver, receiver) => {
    receivers[giver] = receiver;
  });
  return receivers;
};

type Search<T> = T | 'budget' | 'exhausted';

/** Backtracking: the giver with the fewest free candidates first, candidates in random order. */
const searchAssignment = (allowed: Allowed, rng: Rng, budget: number): Search<number[]> => {
  const n = allowed.length;
  const options = allowed.map((_, giver) => shuffle(optionsOf(allowed, giver), rng));
  const order = randomPermutation(n, rng);
  const receivers = Array<number>(n).fill(-1);
  const taken = Array<boolean>(n).fill(false);
  let steps = 0;

  const search = (assigned: number): 'budget' | 'dead' | 'found' => {
    if (assigned === n) {
      return 'found';
    }
    let giver = -1;
    let best: number[] = [];
    for (const candidate of order) {
      if (receivers[candidate] !== -1) {
        continue;
      }
      const free = (options[candidate] ?? []).filter((receiver) => !taken[receiver]);
      if (free.length === 0) {
        return 'dead';
      }
      if (giver === -1 || free.length < best.length) {
        giver = candidate;
        best = free;
      }
    }
    for (const receiver of best) {
      steps += 1;
      if (steps > budget) {
        return 'budget';
      }
      receivers[giver] = receiver;
      taken[receiver] = true;
      const outcome = search(assigned + 1);
      if (outcome !== 'dead') {
        return outcome;
      }
      receivers[giver] = -1;
      taken[receiver] = false;
    }
    return 'dead';
  };

  const outcome = search(0);
  if (outcome === 'found') {
    return receivers;
  }
  return outcome === 'budget' ? 'budget' : 'exhausted';
};

const reachesAll = (n: number, next: (node: number) => number[]): boolean => {
  const seen = Array<boolean>(n).fill(false);
  const stack = [0];
  seen[0] = true;
  let reached = 1;
  while (stack.length > 0) {
    const node = stack.pop() as number;
    for (const other of next(node)) {
      if (!seen[other]) {
        seen[other] = true;
        reached += 1;
        stack.push(other);
      }
    }
  }
  return reached === n;
};

/** A single loop through everyone needs every person to reach, and be reached by, everyone else. */
export const stronglyConnected = (allowed: Allowed): boolean => {
  const n = allowed.length;
  const forward = allowed.map((_, giver) => optionsOf(allowed, giver));
  const backward = Array.from({ length: n }, (_, receiver) =>
    Array.from({ length: n }, (_, giver) => giver).filter((giver) => may(allowed, giver, receiver)),
  );
  return (
    reachesAll(n, (node) => forward[node] ?? []) && reachesAll(n, (node) => backward[node] ?? [])
  );
};

/**
 * Strongly connected components (Tarjan), each a list of indices: who can be linked with whom in a chain. Used to
 * explain why a single loop is impossible.
 */
export const components = (allowed: Allowed): number[][] => {
  const n = allowed.length;
  const index = Array<number>(n).fill(-1);
  const low = Array<number>(n).fill(0);
  const onStack = Array<boolean>(n).fill(false);
  const stack: number[] = [];
  const result: number[][] = [];
  let counter = 0;
  const visit = (node: number): void => {
    index[node] = counter;
    low[node] = counter;
    counter += 1;
    stack.push(node);
    onStack[node] = true;
    for (const other of optionsOf(allowed, node)) {
      if (index[other] === -1) {
        visit(other);
        low[node] = Math.min(low[node] ?? 0, low[other] ?? 0);
      } else if (onStack[other]) {
        low[node] = Math.min(low[node] ?? 0, index[other] ?? 0);
      }
    }
    if (low[node] === index[node]) {
      const component: number[] = [];
      let member = -1;
      do {
        member = stack.pop() as number;
        onStack[member] = false;
        component.push(member);
      } while (member !== node);
      result.push(component.toSorted((a, b) => a - b));
    }
  };
  for (let node = 0; node < n; node += 1) {
    if (index[node] === -1) {
      visit(node);
    }
  }
  return result;
};

/**
 * Backtracking for a Hamiltonian cycle: from a random start, the next person among those with the fewest onward
 * options first (Warnsdorff's rule, ties in random order), pruning paths that leave someone unable to be reached or
 * to pass on.
 */
const searchCycle = (allowed: Allowed, rng: Rng, budget: number): Search<number[]> => {
  const n = allowed.length;
  const out = allowed.map((_, giver) => optionsOf(allowed, giver));
  const start = rng(n);
  const receivers = Array<number>(n).fill(-1);
  const visited = Array<boolean>(n).fill(false);
  visited[start] = true;
  let steps = 0;

  // With `tail` just added: every unvisited person must still be able to receive from someone unvisited (or the
  // tail) and to give to someone unvisited (or back to the start).
  const viable = (tail: number): boolean => {
    for (let node = 0; node < n; node += 1) {
      if (visited[node]) {
        continue;
      }
      let canReceive = may(allowed, tail, node);
      let canGive = may(allowed, node, start);
      for (let other = 0; other < n && !(canReceive && canGive); other += 1) {
        if (other !== node && !visited[other]) {
          canReceive ||= may(allowed, other, node);
          canGive ||= may(allowed, node, other);
        }
      }
      if (!canReceive || !canGive) {
        return false;
      }
    }
    return true;
  };

  const onward = (node: number): number =>
    (out[node] ?? []).filter((other) => !visited[other]).length;

  const search = (current: number, depth: number): 'budget' | 'dead' | 'found' => {
    if (depth === n) {
      if (may(allowed, current, start)) {
        receivers[current] = start;
        return 'found';
      }
      return 'dead';
    }
    const candidates = shuffle(
      (out[current] ?? []).filter((other) => !visited[other]),
      rng,
    )
      .map((other) => ({ other, degree: onward(other) }))
      .toSorted((a, b) => a.degree - b.degree);
    for (const { other } of candidates) {
      steps += 1;
      if (steps > budget) {
        return 'budget';
      }
      visited[other] = true;
      receivers[current] = other;
      if (viable(other)) {
        const outcome = search(other, depth + 1);
        if (outcome !== 'dead') {
          return outcome;
        }
      }
      visited[other] = false;
      receivers[current] = -1;
    }
    return 'dead';
  };

  const outcome = search(start, 1);
  if (outcome === 'found') {
    return receivers;
  }
  return outcome === 'budget' ? 'budget' : 'exhausted';
};

/** Whether `receivers` (giver i → receivers[i]) is one cycle through everyone. */
export const isSingleCycle = (receivers: readonly number[]): boolean => {
  const n = receivers.length;
  if (n < 2) {
    return false;
  }
  let node = 0;
  for (let step = 1; step < n; step += 1) {
    node = receivers[node] ?? -1;
    // Back at the start too early (a shorter cycle), or off the end.
    if (node <= 0) {
      return false;
    }
  }
  return receivers[node] === 0;
};

export const solveClassic = (
  allowed: Allowed,
  rng: Rng,
  { singleLoop, attempts = DEFAULT_ATTEMPTS, budget }: ClassicOptions,
): ClassicSolution => {
  const n = allowed.length;
  if (n < 2) {
    return { status: 'impossible', cause: 'matching' };
  }
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const candidate = singleLoop ? randomCycle(n, rng) : randomPermutation(n, rng);
    if (respects(allowed, candidate)) {
      return { status: 'ok', method: 'sampling', receivers: candidate };
    }
  }

  const matching = randomMatching(allowed, rng);
  if (matching === undefined) {
    return { status: 'impossible', cause: 'matching' };
  }
  const steps = budget ?? defaultBudget(n);
  if (!singleLoop) {
    const found = searchAssignment(allowed, rng, steps);
    // A perfect matching is already a valid assignment: the search only makes it more random.
    return { status: 'ok', method: 'search', receivers: Array.isArray(found) ? found : matching };
  }
  if (!stronglyConnected(allowed)) {
    return { status: 'impossible', cause: 'disconnected' };
  }
  const cycle = searchCycle(allowed, rng, steps);
  if (cycle === 'exhausted') {
    return { status: 'impossible', cause: 'searched' };
  }
  if (cycle === 'budget') {
    return { status: 'gaveUp' };
  }
  return { status: 'ok', method: 'search', receivers: cycle };
};
