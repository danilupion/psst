import { describe, expect, it } from 'vitest';

import { seededRng } from '../random.js';
import { type KidsAllowed, kidsQuota, solveKids } from './kids.js';

const balanced = (
  allowed: KidsAllowed,
  kids: number,
  pairs: ReadonlyArray<readonly [number, number]>,
): boolean => {
  const units = allowed.length;
  const quota = kidsQuota(units, kids);
  const perUnit = Array<number>(units).fill(0);
  const perKid = Array<number>(kids).fill(0);
  const seen = new Set<string>();
  for (const [unit, kid] of pairs) {
    if (allowed[unit]?.[kid] !== true || seen.has(`${unit}:${kid}`)) {
      return false;
    }
    seen.add(`${unit}:${kid}`);
    perUnit[unit] = (perUnit[unit] ?? 0) + 1;
    perKid[kid] = (perKid[kid] ?? 0) + 1;
  }
  const within = (values: number[], { min, max }: { min: number; max: number }): boolean =>
    values.every((value) => value >= min && value <= max);
  return (
    within(perUnit, quota.perUnit) &&
    within(perKid, quota.perKid) &&
    Math.max(...perKid) - Math.min(...perKid) <= 1 &&
    Math.max(...perUnit) - Math.min(...perUnit) <= 1
  );
};

/** Every balanced assignment, by brute force: each of the `left` side picks one of the `right` side. */
const bruteForceExists = (allowed: KidsAllowed, kids: number): boolean => {
  const units = allowed.length;
  const unitsLeft = units >= kids;
  const [left, right] = unitsLeft ? [units, kids] : [kids, units];
  const choice = Array<number>(left).fill(0);
  const total = right ** left;
  for (let code = 0; code < total; code += 1) {
    let rest = code;
    for (let l = 0; l < left; l += 1) {
      choice[l] = rest % right;
      rest = Math.floor(rest / right);
    }
    const pairs = choice.map((r, l): [number, number] => (unitsLeft ? [l, r] : [r, l]));
    if (balanced(allowed, kids, pairs)) {
      return true;
    }
  }
  return false;
};

const randomInstance = (seed: number) => {
  const rng = seededRng(seed);
  const units = 1 + rng(6);
  const kids = 1 + rng(6);
  const density = rng(6) / 10;
  const allowed = Array.from({ length: units }, () =>
    Array.from({ length: kids }, () => rng(100) >= density * 100),
  );
  return { allowed, kids };
};

describe('kidsQuota', () => {
  it('balances units over kids, or kids over units', () => {
    expect(kidsQuota(5, 2)).toEqual({ perUnit: { min: 1, max: 1 }, perKid: { min: 2, max: 3 } });
    expect(kidsQuota(2, 5)).toEqual({ perUnit: { min: 2, max: 3 }, perKid: { min: 1, max: 1 } });
    expect(kidsQuota(4, 4)).toEqual({ perUnit: { min: 1, max: 1 }, perKid: { min: 1, max: 1 } });
  });
});

describe('solveKids', () => {
  it('is balanced and respects the rules across thousands of random draws, and finds one whenever one exists', () => {
    let solved = 0;
    let impossible = 0;
    for (let seed = 1; seed <= 3_000; seed += 1) {
      const { allowed, kids } = randomInstance(seed);
      // Small sizes only, so the brute force stays cheap.
      if (Math.max(allowed.length, kids) ** Math.min(allowed.length, kids) > 50_000) {
        continue;
      }
      const solution = solveKids(allowed, kids, seededRng(seed * 31));
      const exists = bruteForceExists(allowed, kids);
      if (solution.status === 'ok') {
        solved += 1;
        expect(balanced(allowed, kids, solution.pairs)).toBe(true);
      } else {
        impossible += 1;
      }
      expect(solution.status === 'ok').toBe(exists);
    }
    expect(solved).toBeGreaterThan(1_000);
    expect(impossible).toBeGreaterThan(100);
  });

  it('balances through the flow too (no sampling attempts)', () => {
    for (let seed = 1; seed <= 3_000; seed += 1) {
      const { allowed, kids } = randomInstance(seed);
      if (Math.max(allowed.length, kids) ** Math.min(allowed.length, kids) > 50_000) {
        continue;
      }
      const solution = solveKids(allowed, kids, seededRng(seed), { attempts: 0 });
      expect(solution.status === 'ok').toBe(bruteForceExists(allowed, kids));
      if (solution.status === 'ok') {
        expect(solution.method).toBe('flow');
        expect(balanced(allowed, kids, solution.pairs)).toBe(true);
      }
    }
  });

  it('gives every kid 2 or 3 units with 5 units and 2 kids', () => {
    const allowed = Array.from({ length: 5 }, () => [true, true]);
    for (let seed = 1; seed <= 200; seed += 1) {
      const solution = solveKids(allowed, 2, seededRng(seed));
      if (solution.status !== 'ok') {
        throw new Error('Always possible');
      }
      const perKid = [0, 1].map((kid) => solution.pairs.filter(([, k]) => k === kid).length);
      expect(perKid.toSorted((a, b) => a - b)).toEqual([2, 3]);
      expect(solution.pairs).toHaveLength(5);
    }
  });

  it('gives every unit 2 or 3 kids with 2 units and 5 kids', () => {
    const allowed = [Array<boolean>(5).fill(true), Array<boolean>(5).fill(true)];
    for (let seed = 1; seed <= 200; seed += 1) {
      const solution = solveKids(allowed, 5, seededRng(seed));
      if (solution.status !== 'ok') {
        throw new Error('Always possible');
      }
      const perUnit = [0, 1].map((unit) => solution.pairs.filter(([u]) => u === unit).length);
      expect(perUnit.toSorted((a, b) => a - b)).toEqual([2, 3]);
      // Every kid exactly once.
      expect(solution.pairs.map(([, kid]) => kid).toSorted((a, b) => a - b)).toEqual([
        0, 1, 2, 3, 4,
      ]);
    }
  });

  it('is roughly uniform over the balanced draws (3 units, 2 kids: 6 draws)', () => {
    const allowed = Array.from({ length: 3 }, () => [true, true]);
    const counts = new Map<string, number>();
    const rng = seededRng(11);
    for (let run = 0; run < 12_000; run += 1) {
      const solution = solveKids(allowed, 2, rng);
      if (solution.status !== 'ok') {
        throw new Error('Always possible');
      }
      const key = solution.pairs.map(([, kid]) => kid).join('');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(6);
    for (const seen of counts.values()) {
      expect(seen).toBeGreaterThan(1_800);
      expect(seen).toBeLessThan(2_200);
    }
  });

  it('reports an impossible draw, quickly, even when large', () => {
    // Nobody may give to the last kid.
    const allowed = Array.from({ length: 60 }, () =>
      Array.from({ length: 40 }, (_, kid) => kid !== 39),
    );
    const started = performance.now();
    expect(solveKids(allowed, 40, seededRng(1)).status).toBe('impossible');
    expect(performance.now() - started).toBeLessThan(20_000);
    expect(solveKids([], 3, seededRng(1)).status).toBe('impossible');
    expect(solveKids([[true]], 0, seededRng(1)).status).toBe('impossible');
  });
});
