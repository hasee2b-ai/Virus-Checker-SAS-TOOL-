import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VIRUSTOTAL_UPLOAD_URL } from '@/lib/constants';
import { site } from '@/content/site';
import { scanCopy } from '@/content/scan';
import type { ScanState } from '@/features/scan/scan-machine';

const current: { state: ScanState } = vi.hoisted(() => ({ state: { kind: 'idle' } }));

vi.mock('@/features/scan/use-scan', () => ({
  useScan: () => ({
    state: current.state,
    submit: vi.fn(),
    scanFile: vi.fn(),
    confirmUpload: vi.fn(),
    rejectFile: vi.fn(),
    cancel: vi.fn(),
    reset: vi.fn(),
  }),
}));

import { ScanPanel } from '@/features/scan/scan-panel';

const file = new File(['abc'], 'sample.txt');
const sha256 = 'a'.repeat(64);
const result = {
  analysisId: 'analysis-1',
  verdict: 'clean' as const,
  detections: 0,
  suspiciousCount: 0,
  totalEngines: 1,
  engines: [],
  details: { kind: 'url' as const, url: 'https://example.com/', finalUrl: null },
  permalink: null,
};

const states: ReadonlyArray<readonly [string, ScanState, boolean]> = [
  ['idle', { kind: 'idle' }, true],
  ['submitting', { kind: 'submitting' }, false],
  ['hashing', { kind: 'hashing', name: 'sample.txt', size: 3, progress: 0.5 }, false],
  ['checking', { kind: 'checking', name: 'sample.txt', size: 3, sha256 }, false],
  ['confirm_upload', { kind: 'confirm_upload', file, name: 'sample.txt', size: 3, sha256 }, false],
  ['uploading', { kind: 'uploading', name: 'sample.txt', size: 3, sha256 }, false],
  ['too_large', { kind: 'too_large', name: 'big.bin', size: 5, sha256 }, false],
  [
    'scanning',
    {
      kind: 'scanning',
      analysisId: 'analysis-1',
      subject: { kind: 'file', name: 'sample.txt', size: 3, sha256 },
      pollAfterSeconds: 15,
      uploaded: false,
    },
    false,
  ],
  [
    'done',
    {
      kind: 'done',
      result,
      subject: { kind: 'file', name: 'sample.txt', size: 3, sha256 },
      uploaded: false,
    },
    true,
  ],
  ['error', { kind: 'error', error: { kind: 'unknown', message: '' } }, true],
  ['busy', { kind: 'busy', retryAfterSeconds: 5 }, true],
  ['hash_not_found', { kind: 'hash_not_found', hash: 'a'.repeat(64), algorithm: 'sha256' }, true],
];

describe('ScanPanel copy and link placement', () => {
  it.each(states)(
    'renders the large-file note in %s only when expected',
    (_name, state, expected) => {
      current.state = state;
      const { container } = render(<ScanPanel />);

      const note = screen.queryByText(scanCopy.largeFileNote, { exact: false });
      expect(Boolean(note)).toBe(expected);

      const privacy = screen.getByText(site.scanNote);
      expect(privacy.textContent).toBe(site.scanNote);

      const links = container.querySelectorAll(`a[href="${VIRUSTOTAL_UPLOAD_URL}"]`);
      expect(links).toHaveLength(expected ? 1 : state.kind === 'too_large' ? 1 : 0);
    },
  );

  it('shows exactly one VirusTotal upload link in too_large', () => {
    current.state = { kind: 'too_large', name: 'big.bin', size: 5, sha256 };
    const { container } = render(<ScanPanel />);
    expect(container.querySelectorAll(`a[href="${VIRUSTOTAL_UPLOAD_URL}"]`)).toHaveLength(1);
  });
});
