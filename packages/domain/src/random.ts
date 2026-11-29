/**
 * Randomness for the matching. Every algorithm takes an `Rng`, so tests can pass a seeded one and get the same draw
 * every time; the browser passes `cryptoRng()`.
 */

/** A uniformly random integer in [0, bound). */
export type Rng = (bound: number) => number;

const UINT32 = 2 ** 32;

const checkBound = (bound: number): void => {
  if (!Number.isInteger(bound) || bound < 1 || bound > UINT32) {
    throw new RangeError(`Rng bound must be an integer in [1, 2^32], got ${bound}`);
  }
};

/**
 * Backed by crypto.getRandomValues, without modulo bias: values from the incomplete last block of 2^32 are drawn
 * again.
 */
export const cryptoRng = (): Rng => {
  const buffer = new Uint32Array(64);
  let index = buffer.length;
  const next = (): number => {
    if (index === buffer.length) {
      crypto.getRandomValues(buffer);
      index = 0;
    }
    const value = buffer[index] ?? 0;
    index += 1;
    return value;
  };
  return (bound) => {
    checkBound(bound);
    const limit = UINT32 - (UINT32 % bound);
    let value = next();
    while (value >= limit) {
      value = next();
    }
    return value % bound;
  };
};

/** A deterministic generator (mulberry32) for tests and simulations: never for a real draw. */
export const seededRng = (seed: number): Rng => {
  let state = seed >>> 0;
  return (bound) => {
    checkBound(bound);
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / UINT32) * bound);
  };
};

/** A shuffled copy (Fisher–Yates). */
export const shuffle = <T>(items: readonly T[], rng: Rng): T[] => {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = rng(index + 1);
    const item = out[index] as T;
    out[index] = out[other] as T;
    out[other] = item;
  }
  return out;
};

/** A uniformly random permutation of 0..n-1. */
export const randomPermutation = (n: number, rng: Rng): number[] =>
  shuffle(
    Array.from({ length: n }, (_, index) => index),
    rng,
  );

/**
 * A uniformly random cyclic permutation of 0..n-1 (Sattolo's algorithm): i → result[i] visits everyone in one cycle.
 */
export const randomCycle = (n: number, rng: Rng): number[] => {
  const out = Array.from({ length: n }, (_, index) => index);
  for (let index = n - 1; index > 0; index -= 1) {
    const other = rng(index);
    const item = out[index] as number;
    out[index] = out[other] as number;
    out[other] = item;
  }
  return out;
};
