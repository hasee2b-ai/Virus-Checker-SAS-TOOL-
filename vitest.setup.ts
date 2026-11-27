import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

/** Tests must never reach the real network. */
vi.stubGlobal('fetch', () => {
  throw new Error('Real network requests are forbidden in tests.');
});

/** jsdom may not implement AbortSignal.timeout; supply a harmless equivalent. */
if (typeof AbortSignal.timeout !== 'function') {
  Object.defineProperty(AbortSignal, 'timeout', {
    configurable: true,
    value: (milliseconds: number): AbortSignal => {
      const controller = new AbortController();
      setTimeout(() => {
        controller.abort();
      }, milliseconds);
      return controller.signal;
    },
  });
}
