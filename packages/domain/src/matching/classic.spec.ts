import { describe, expect, it } from 'vitest';

import { randomPermutation, seededRng } from '../random.js';
import {
  type Allowed,
  isSingleCycle,
  randomMatching,
  solveClassic,
  stronglyConnected,
} from './classic.js';

/** A random instance: households, then random one-way exclusions at some density. */
const randomInstance = (seed: number, n: number) => {
  const rng = seededRng(seed);
  const households = Array.from({ length: n }, () => rng(Math.max(1, Math.ceil(n / 2))));
  const householdRule = rng(4) > 0;
  const density = rng(5) / 10;
  const allowed = Array.from({ length: n }, (_, giver) =>
    Array.from(
      { length: n },
      (_, receiver) =>
        giver !== receiver &&
        !(householdRule && households[giver] === households[receiver]) &&
        rng(1000) >= density * 1000,
    ),
  );
  return { allowed, singleLoop: rng(3) === 0 };
};

const respects = (allowed: Allowed, receivers: number[]): boolean =>
  receivers.length === allowed.length &&
  new Set(receivers).size === receivers.length &&
  receivers.every((receiver, giver) => giver !== receiver && allowed[giver]?.[receiver] === true);

/** Every permutation of 0..n-1 (n ≤ 7 keeps this at 5040). */
const permutations = (n: number): number[][] => {
  if (n === 0) {
    return [[]];
  }
  return permutations(n - 1).flatMap((smaller) =>
    Array.from({ length: n }, (_, position) => [
      ...smaller.slice(0, position),
      n - 1,
      ...smaller.slice(position),
    ]),
  );
};

const PERMUTATIONS = new Map(Array.from({ length: 8 }, (_, n) => [n, permutations(n)]));

const bruteForceExists = (allowed: Allowed, singleLoop: boolean): boolean =>
  (PERMUTATIONS.get(allowed.length) ?? []).some(
    (candidate) => respects(allowed, candidate) && (!singleLoop || isSingleCycle(candidate)),
  );

const free = (n: number): boolean[][] =>
  Array.from({ length: n }, (_, giver) =>
    Array.from({ length: n }, (_, receiver) => giver !== receiver),
  );

describe('solveClassic', () => {
  it('respects every rule across thousands of random draws, and finds one whenever one exists', () => {
    let solved = 0;
    let impossible = 0;
    for (let seed = 1; seed <= 4_000; seed += 1) {
      const n = 2 + (seed % 6);
      const { allowed, singleLoop } = randomInstance(seed, n);
      const solution = solveClassic(allowed, seededRng(seed * 7919), { singleLoop });
      const exists = bruteForceExists(allowed, singleLoop);
      if (solution.status === 'ok') {
        solved += 1;
        expect(respects(allowed, solution.receivers)).toBe(true);
        if (singleLoop) {
          expect(isSingleCycle(solution.receivers)).toBe(true);
        }
        expect(exists).toBe(true);
      } else {
        impossible += 1;
        // Never a give-up on a family-sized group: an answer either way.
        expect(solution.status).toBe('impossible');
        expect(exists).toBe(false);
      }
    }
    // The generator makes both kinds; the checks above mean little otherwise.
    expect(solved).toBeGreaterThan(1_000);
    expect(impossible).toBeGreaterThan(200);
  });

  it('also respects the rules when the search runs (no sampling attempts)', () => {
    for (let seed = 1; seed <= 1_500; seed += 1) {
      const n = 2 + (seed % 6);
      const { allowed, singleLoop } = randomInstance(seed, n);
      const solution = solveClassic(allowed, seededRng(seed), { singleLoop, attempts: 0 });
      const exists = bruteForceExists(allowed, singleLoop);
      expect(solution.status === 'ok').toBe(exists);
      if (solution.status === 'ok') {
        expect(respects(allowed, solution.receivers)).toBe(true);
        expect(!singleLoop || isSingleCycle(solution.receivers)).toBe(true);
      }
    }
  });

  it('makes a single loop one cycle through everyone, for larger groups too', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const n = 3 + (seed % 25);
      const solution = solveClassic(free(n), seededRng(seed), { singleLoop: true });
      expect(solution.status).toBe('ok');
      if (solution.status === 'ok') {
        expect(isSingleCycle(solution.receivers)).toBe(true);
      }
    }
  });

  it('is deterministic for a given Rng', () => {
    const { allowed } = randomInstance(42, 7);
    const first = solveClassic(allowed, seededRng(1), { singleLoop: false });
    const second = solveClassic(allowed, seededRng(1), { singleLoop: false });
    expect(second).toEqual(first);
  });

  it('is roughly uniform on a small group with no rules (4 people: 9 derangements)', () => {
    const rng = seededRng(2026);
    const counts = new Map<string, number>();
    const runs = 18_000;
    for (let run = 0; run < runs; run += 1) {
      const solution = solveClassic(free(4), rng, { singleLoop: false });
      if (solution.status !== 'ok') {
        throw new Error('A free group of 4 always has a draw');
      }
      const key = solution.receivers.join('');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(9);
    const expected = runs / 9;
    const chiSquare = [...counts.values()].reduce(
      (sum, seen) => sum + (seen - expected) ** 2 / expected,
      0,
    );
    // 8 degrees of freedom: 26.1 is the 0.1% critical value.
    expect(chiSquare).toBeLessThan(26.1);
  });

  it('is roughly uniform with households (two couples: 4 valid draws)', () => {
    // 0,1 live together; 2,3 live together.
    const allowed = [
      [false, false, true, true],
      [false, false, true, true],
      [true, true, false, false],
      [true, true, false, false],
    ];
    const rng = seededRng(7);
    const counts = new Map<string, number>();
    for (let run = 0; run < 8_000; run += 1) {
      const solution = solveClassic(allowed, rng, { singleLoop: false });
      if (solution.status !== 'ok') {
        throw new Error('Two couples always have a draw');
      }
      const key = solution.receivers.join('');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(4);
    for (const seen of counts.values()) {
      expect(seen).toBeGreaterThan(1_800);
      expect(seen).toBeLessThan(2_200);
    }
  });

  it('is roughly uniform over single loops (5 people: 24 cycles)', () => {
    const rng = seededRng(99);
    const counts = new Map<string, number>();
    const runs = 24_000;
    for (let run = 0; run < runs; run += 1) {
      const solution = solveClassic(free(5), rng, { singleLoop: true });
      if (solution.status !== 'ok') {
        throw new Error('A free group of 5 always has a loop');
      }
      const key = solution.receivers.join('');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(24);
    const expected = runs / 24;
    const chiSquare = [...counts.values()].reduce(
      (sum, seen) => sum + (seen - expected) ** 2 / expected,
      0,
    );
    // 23 degrees of freedom: 49.7 is the 0.1% critical value.
    expect(chiSquare).toBeLessThan(49.7);
  });

  it('reports impossible draws at once', () => {
    // Everyone in one household.
    const one = Array.from({ length: 6 }, () => Array<boolean>(6).fill(false));
    expect(solveClassic(one, seededRng(1), { singleLoop: false })).toEqual({
      status: 'impossible',
      cause: 'matching',
    });
    // Three in one household, one outside: the three can't all give to the one.
    const crowded = [
      [false, false, false, true],
      [false, false, false, true],
      [false, false, false, true],
      [true, true, true, false],
    ];
    expect(solveClassic(crowded, seededRng(1), { singleLoop: false }).status).toBe('impossible');
    expect(solveClassic([[false]], seededRng(1), { singleLoop: false }).status).toBe('impossible');
  });

  it('tells a matching from a loop that cannot close', () => {
    // Two pairs who can only swap with each other: a valid draw, but no single loop.
    const pairs = [
      [false, true, false, false],
      [true, false, false, false],
      [false, false, false, true],
      [false, false, true, false],
    ];
    expect(solveClassic(pairs, seededRng(3), { singleLoop: false }).status).toBe('ok');
    expect(stronglyConnected(pairs)).toBe(false);
    expect(solveClassic(pairs, seededRng(3), { singleLoop: true })).toEqual({
      status: 'impossible',
      cause: 'disconnected',
    });
  });

  it('never hangs on large, tightly constrained groups', () => {
    for (let seed = 1; seed <= 6; seed += 1) {
      const n = 100;
      const rng = seededRng(seed);
      // Each person may give to only a handful of others: hard for a single loop.
      const allowed = Array.from({ length: n }, (_, giver) =>
        Array.from({ length: n }, (_, receiver) => giver !== receiver && rng(100) < 4),
      );
      const started = performance.now();
      const solution = solveClassic(allowed, rng, { singleLoop: true });
      // Tens of milliseconds on its own: the bound only catches a search that never stops.
      expect(performance.now() - started).toBeLessThan(20_000);
      expect(['ok', 'impossible', 'gaveUp']).toContain(solution.status);
      if (solution.status === 'ok') {
        expect(isSingleCycle(solution.receivers)).toBe(true);
        expect(respects(allowed, solution.receivers)).toBe(true);
      }
    }
  });
});

describe('randomMatching', () => {
  it('finds a perfect matching exactly when the brute force does', () => {
    for (let seed = 1; seed <= 1_000; seed += 1) {
      const n = 2 + (seed % 6);
      const { allowed } = randomInstance(seed, n);
      const matching = randomMatching(allowed, seededRng(seed));
      expect(matching !== undefined).toBe(bruteForceExists(allowed, false));
      if (matching) {
        expect(respects(allowed, matching)).toBe(true);
      }
    }
  });
});

describe('isSingleCycle', () => {
  it('accepts one cycle and rejects several', () => {
    expect(isSingleCycle([1, 2, 0])).toBe(true);
    expect(isSingleCycle([1, 0, 3, 2])).toBe(false);
    expect(isSingleCycle([0])).toBe(false);
    const rng = seededRng(5);
    expect(isSingleCycle(randomPermutation(1, rng))).toBe(false);
  });
});
