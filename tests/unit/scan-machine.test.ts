import { describe, expect, it } from 'vitest';
import type { ScanResult } from '@/types';
import { scanReducer, type ScanEvent, type ScanState } from '@/features/scan/scan-machine';

const result: ScanResult = {
  analysisId: 'analysis-1',
  verdict: 'clean',
  detections: 0,
  suspiciousCount: 0,
  totalEngines: 1,
  engines: [],
  details: { kind: 'url', url: 'https://example.com/', finalUrl: null },
  permalink: null,
};

const idle: ScanState = { kind: 'idle' };
const submitting: ScanState = { kind: 'submitting' };
const scanning: ScanState = {
  kind: 'scanning',
  analysisId: 'analysis-1',
  submittedUrl: 'https://example.com/',
  pollAfterSeconds: 15,
};
const done: ScanState = { kind: 'done', result, submittedUrl: 'https://example.com/' };
const errored: ScanState = {
  kind: 'error',
  error: { kind: 'unavailable', message: 'The scan service is unavailable.' },
};
const busy: ScanState = {
  kind: 'busy',
  retryAfterSeconds: 4,
  submittedUrl: 'https://example.com/',
};

const transitions: ReadonlyArray<readonly [string, ScanState, ScanEvent, ScanState]> = [
  ['idle + SUBMIT', idle, { type: 'SUBMIT' }, submitting],
  [
    'submitting + QUEUED',
    submitting,
    {
      type: 'QUEUED',
      analysisId: 'analysis-1',
      submittedUrl: 'https://example.com/',
      pollAfterSeconds: 15,
    },
    scanning,
  ],
  [
    'submitting + RESULT',
    submitting,
    {
      type: 'RESULT',
      result,
      submittedUrl: 'https://example.com/',
    },
    done,
  ],
  [
    'submitting + SUBMIT_BUSY',
    submitting,
    {
      type: 'SUBMIT_BUSY',
      retryAfterSeconds: 4,
      submittedUrl: 'https://example.com/',
    },
    busy,
  ],
  [
    'submitting + FAIL',
    submitting,
    {
      type: 'FAIL',
      errorKind: 'unavailable',
      message: 'No',
    },
    { kind: 'error', error: { kind: 'unavailable', message: 'No' } },
  ],
  [
    'scanning + PENDING',
    scanning,
    { type: 'PENDING', status: 'in-progress', pollAfterSeconds: 9 },
    {
      ...scanning,
      pollAfterSeconds: 9,
    },
  ],
  ['scanning + COMPLETED', scanning, { type: 'COMPLETED', result }, done],
  [
    'scanning + POLL_BUSY',
    scanning,
    { type: 'POLL_BUSY', retryAfterSeconds: 7 },
    {
      ...scanning,
      pollAfterSeconds: 7,
    },
  ],
  [
    'scanning + TIMEOUT',
    scanning,
    { type: 'TIMEOUT' },
    {
      kind: 'error',
      error: { kind: 'timeout', message: 'This scan is taking longer than expected.' },
    },
  ],
  ['busy + TICK', busy, { type: 'TICK' }, { ...busy, retryAfterSeconds: 3 }],
  ['busy + SUBMIT when ready', { ...busy, retryAfterSeconds: 0 }, { type: 'SUBMIT' }, submitting],
  ['done + SUBMIT', done, { type: 'SUBMIT' }, submitting],
  ['error + SUBMIT', errored, { type: 'SUBMIT' }, submitting],
  ['any + RESET', scanning, { type: 'RESET' }, idle],
];

describe('scanReducer', () => {
  it.each(transitions)('%s', (_label, state, event, expected) => {
    expect(scanReducer(state, event)).toEqual(expected);
  });

  it.each([
    [idle, { type: 'COMPLETED', result }],
    [submitting, { type: 'SUBMIT' }],
    [scanning, { type: 'SUBMIT' }],
    [busy, { type: 'PENDING', status: 'queued', pollAfterSeconds: 15 }],
    [done, { type: 'POLL_BUSY', retryAfterSeconds: 5 }],
    [errored, { type: 'COMPLETED', result }],
  ] as ReadonlyArray<readonly [ScanState, ScanEvent]>)(
    'ignores invalid transitions without throwing',
    (state, event) => {
      expect(scanReducer(state, event)).toBe(state);
    },
  );

  it('never lets the busy countdown go below zero', () => {
    expect(scanReducer({ ...busy, retryAfterSeconds: 0 }, { type: 'TICK' })).toEqual({
      ...busy,
      retryAfterSeconds: 0,
    });
  });
});
