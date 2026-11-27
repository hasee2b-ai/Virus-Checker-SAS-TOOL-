/** Injected time source; tests use a fake so TTLs never depend on wall-clock time. */
export interface Clock {
  nowMs(): number;
}

export const systemClock: Clock = { nowMs: () => Date.now() };
