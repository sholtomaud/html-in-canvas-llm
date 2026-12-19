// Sources of streaming values for charts. The renderer runs them on a timer;
// these functions only produce the next value, so they are easy to test.

export type StreamSource =
  | { kind: 'sine'; amplitude?: number; period?: number; offset?: number }
  | {
      kind: 'random-walk';
      start?: number;
      step?: number;
      min?: number;
      max?: number;
    }
  | { kind: 'noise'; mean?: number; spread?: number }
  | { kind: 'poll'; url: string; path?: string };

/** A small deterministic PRNG (mulberry32), so tests are repeatable. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Returns a function producing the next value of a synthetic source. */
export function makeGenerator(
  source: Exclude<StreamSource, { kind: 'poll' }>,
  random: () => number = Math.random
): () => number {
  switch (source.kind) {
    case 'sine': {
      const { amplitude = 1, period = 20, offset = 0 } = source;
      let t = 0;
      return () => offset + amplitude * Math.sin((2 * Math.PI * t++) / period);
    }
    case 'random-walk': {
      const { start = 50, step = 5, min = -Infinity, max = Infinity } = source;
      let value = start;
      return () => {
        value = Math.min(max, Math.max(min, value + (random() * 2 - 1) * step));
        return value;
      };
    }
    case 'noise': {
      const { mean = 0, spread = 1 } = source;
      // Box-Muller: normally distributed around the mean.
      return () =>
        mean +
        spread *
          Math.sqrt(-2 * Math.log(1 - random())) *
          Math.cos(2 * Math.PI * random());
    }
  }
}

/** Reads `a.b[2].c` from parsed JSON. */
export function pickPath(data: unknown, path: string): unknown {
  return path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean)
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object'
          ? (value as Record<string, unknown>)[key]
          : undefined,
      data
    );
}
