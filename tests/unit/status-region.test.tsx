import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StatusRegion } from '@/features/scan/status-region';
import type { ScanState } from '@/features/scan/scan-machine';

const idle: ScanState = { kind: 'idle' };
const props = { onConfirm: vi.fn(), onCancel: vi.fn() };

const statuses: ReadonlyArray<readonly [ScanState, string]> = [
  [{ kind: 'submitting' }, 'Submitting...'],
  [{ kind: 'hashing', name: 'sample.txt', size: 12, progress: 0.5 }, 'Reading sample.txt...'],
  [
    { kind: 'checking', name: 'sample.txt', size: 12, sha256: 'a'.repeat(64) },
    'Checking VirusTotal for an existing report...',
  ],
  [
    { kind: 'uploading', name: 'sample.txt', size: 12, sha256: 'a'.repeat(64) },
    'Sending sample.txt to VirusTotal...',
  ],
  [
    {
      kind: 'scanning',
      analysisId: 'a',
      subject: { kind: 'url', url: 'https://example.com/' },
      pollAfterSeconds: 15,
      uploaded: false,
    },
    'Scanning. This can take longer when the service is busy.',
  ],
];

describe('StatusRegion', () => {
  it('keeps exactly one live region in the DOM even when idle', () => {
    const { container } = render(<StatusRegion state={idle} {...props} />);
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(1);
    expect(container.querySelector('[aria-live]')).toHaveAttribute('aria-live', 'polite');
  });

  it.each(statuses)('shows the status text', (state, text) => {
    render(<StatusRegion state={state} {...props} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('keeps percentage changes out of the live region', () => {
    const first: ScanState = { kind: 'hashing', name: 'sample.txt', size: 12, progress: 0.25 };
    const second: ScanState = { ...first, progress: 0.75 };
    const { container, rerender } = render(<StatusRegion state={first} {...props} />);
    const live = container.querySelector('[aria-live]');
    expect(live).toHaveTextContent('Reading sample.txt...');
    expect(live).not.toHaveTextContent('25%');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-label', 'Hashing sample.txt');
    rerender(<StatusRegion state={second} {...props} />);
    expect(live).not.toHaveTextContent('75%');
  });

  it('hides the busy countdown from assistive tech and announces completion', () => {
    const busy: ScanState = { kind: 'busy', retryAfterSeconds: 5 };
    const { rerender, container } = render(<StatusRegion state={busy} {...props} />);
    expect(screen.getByText('5')).toHaveAttribute('aria-hidden', 'true');
    const live = container.querySelector('[aria-live]');
    expect(live).not.toHaveTextContent('You can try again now.');

    rerender(<StatusRegion state={{ ...busy, retryAfterSeconds: 4 }} {...props} />);
    expect(screen.getByText('4')).toHaveAttribute('aria-hidden', 'true');

    rerender(<StatusRegion state={{ ...busy, retryAfterSeconds: 0 }} {...props} />);
    expect(live).toHaveTextContent('You can try again now.');
  });

  it('focuses the confirm heading and confirms only once', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const state: ScanState = {
      kind: 'confirm_upload',
      file: new File(['x'], 'sample.txt'),
      name: 'sample.txt',
      size: 12,
      sha256: 'a'.repeat(64),
    };
    render(<StatusRegion state={state} onConfirm={onConfirm} onCancel={onCancel} />);

    const heading = screen.getByRole('heading', { name: /no report for sample.txt/i });
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(heading);
    await user.click(screen.getByRole('button', { name: 'Upload and scan' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('uses role=alert only for hard errors', () => {
    const { container, rerender } = render(<StatusRegion state={idle} {...props} />);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    rerender(
      <StatusRegion
        state={{ kind: 'error', error: { kind: 'unavailable', message: 'raw' } }}
        {...props}
      />,
    );
    expect(container.querySelector('[role="alert"]')).toHaveAttribute('aria-live', 'polite');
    expect(container).not.toHaveTextContent('raw');
  });
});
