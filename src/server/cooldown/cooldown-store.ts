import 'server-only';

/** Shared upstream cooldown contract; implementations may be local or Redis-backed. */
export interface CooldownStore {
  remainingSeconds(): Promise<number>;
  start(seconds: number): Promise<void>;
}
