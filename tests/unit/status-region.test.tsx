import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusRegion } from '@/features/scan/status-region';
import type { ScanState } from '@/features/scan/scan-machine';

describe('StatusRegion', () => {
  it('keeps exactly one live region in the DOM even when idle', () => {
    const { container } = render(<StatusRegion state={{ kind: 'idle' }} />);
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(1);
    expect(container.querySelector('[aria-live]')).toHaveAttribute('aria-live', 'polite');
  });

  const statuses: ReadonlyArray<readonly [ScanState, string]> = [
    [{ kind: 'submitting' }, 'Submitting...'],
    [
      {
        kind: 'scanning',
        analysisId: 'a',
        submittedUrl: 'https://example.com/',
        pollAfterSeconds: 15,
      },
      'Scanning. This can take longer when the service is busy.',
    ],
  ];

  it.each(statuses)('shows the status text', (state, text) => {
    render(<StatusRegion state={state} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('hides the busy countdown from assistive tech and announces once when ready', () => {
    const busy: ScanState = {
      kind: 'busy',
      retryAfterSeconds: 5,
      submittedUrl: 'https://example.com/',
    };
    const { rerender, container } = render(<StatusRegion state={busy} />);
    expect(screen.getByText('5')).toHaveAttribute('aria-hidden', 'true');

    rerender(<StatusRegion state={{ ...busy, retryAfterSeconds: 4 }} />);
    expect(screen.getByText('4')).toHaveAttribute('aria-hidden', 'true');
    const live = container.querySelector('[aria-live]');
    expect(live).not.toHaveTextContent('You can try again now.');

    rerender(<StatusRegion state={{ ...busy, retryAfterSeconds: 0 }} />);
    expect(live).toHaveTextContent('You can try again now.');
  });

  it('uses role=alert only for hard errors', () => {
    const { container, rerender } = render(<StatusRegion state={{ kind: 'idle' }} />);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    rerender(
      <StatusRegion
        state={{ kind: 'error', error: { kind: 'unavailable', message: 'Service unavailable.' } }}
      />,
    );
    expect(container.querySelector('[role="alert"]')).toHaveAttribute('aria-live', 'polite');
  });
});
