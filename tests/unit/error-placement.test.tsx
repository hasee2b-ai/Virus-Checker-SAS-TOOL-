import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ScanState } from '@/features/scan/scan-machine';

const stateRef = vi.hoisted(() => ({ current: { kind: 'idle' } as unknown as ScanState }));

vi.mock('@/features/scan/use-scan', () => ({
  useScan: () => ({ state: stateRef.current, submit: vi.fn(), reset: vi.fn() }),
}));

import { ScanPanel } from '@/features/scan/scan-panel';

const cases: ReadonlyArray<readonly [string, 'inline' | 'status']> = [
  ['Please check what you submitted and try again.', 'inline'],
  ['The scan service is unavailable. Please try again later.', 'status'],
  ['Something went wrong. Please try again.', 'status'],
  ['This scan is taking longer than expected.', 'status'],
];

const kinds = ['invalid_input', 'unavailable', 'unknown', 'timeout'] as const;

function stateFor(index: number, message: string): ScanState {
  return { kind: 'error', error: { kind: kinds[index] ?? 'unknown', message } };
}

describe('error message placement', () => {
  cases.forEach(([message, placement], index) => {
    it(`shows "${message}" exactly once in the ${placement} location`, () => {
      stateRef.current = stateFor(index, message);
      const { container } = render(<ScanPanel />);

      expect(screen.getAllByText(message)).toHaveLength(1);
      const input = screen.getByRole('textbox', { name: 'URL or file hash' });
      const live = container.querySelector('[aria-live]');

      if (placement === 'inline') {
        expect(input).toHaveAttribute('aria-describedby', 'scan-query-sharing scan-query-error');
        expect(document.getElementById('scan-query-error')).toHaveTextContent(message);
        expect(live?.textContent).toBe('');
        expect(container.querySelector('[role="alert"]')).toBe(
          document.getElementById('scan-query-error'),
        );
      } else {
        expect(input).toHaveAttribute('aria-describedby', 'scan-query-sharing');
        expect(document.getElementById('scan-query-error')).toBeNull();
        expect(live).toHaveAttribute('role', 'alert');
        expect(live).toHaveTextContent(message);
      }
    });
  });
});
