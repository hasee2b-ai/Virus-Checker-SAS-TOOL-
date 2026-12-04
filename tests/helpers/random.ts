/** Tiny deterministic PRNG so every fuzz failure can be replayed from its seed. */
export interface SeededRandom {
  next(): number;
  int(maxExclusive: number): number;
  pick<T>(items: readonly T[]): T;
  text(length: number, alphabet: string): string;
}

export function makeRandom(seed: number): SeededRandom {
  let state = seed >>> 0;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  return {
    next,
    int: (maxExclusive) => Math.floor(next() * maxExclusive),
    pick: (items) => items[Math.floor(next() * items.length)] as never,
    text: (length, alphabet) => {
      let value = '';
      for (let index = 0; index < length; index += 1) {
        value += alphabet[Math.floor(next() * alphabet.length)] ?? '';
      }
      return value;
    },
  };
}
