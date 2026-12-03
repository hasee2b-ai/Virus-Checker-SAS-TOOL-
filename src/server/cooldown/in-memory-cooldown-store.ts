import 'server-only';
import type { CooldownStore } from './cooldown-store';

/** Per-instance cooldown with an injected clock. */
export class InMemoryCooldownStore implements CooldownStore {
  private untilMs = 0;

  constructor(private readonly now: () => number) {}

  remainingSeconds(): Promise<number> {
    return Promise.resolve(Math.max(0, Math.ceil((this.untilMs - this.now()) / 1000)));
  }

  start(seconds: number): Promise<void> {
    this.untilMs = this.now() + Math.max(0, seconds) * 1000;
    return Promise.resolve();
  }
}
