import { describe, expect, it } from 'vitest';
import { UPLOAD_MAX_BYTES } from '@/lib/constants';
import {
  scanReducer,
  type ScanEvent,
  type ScanState,
  type ScanSubject,
} from '@/features/scan/scan-machine';
import type { ScanResult } from '@/types';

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
const urlSubject: ScanSubject = { kind: 'url', url: 'https://example.com/' };
const fileSubject: ScanSubject = {
  kind: 'file',
  name: 'sample.txt',
  size: 12,
  sha256: 'a'.repeat(64),
};
const file = new File(['x'], 'sample.txt');

const idle: ScanState = { kind: 'idle' };
const submitting: ScanState = { kind: 'submitting' };
const hashing: ScanState = { kind: 'hashing', name: 'sample.txt', size: 12, progress: 0 };
const checking: ScanState = {
  kind: 'checking',
  name: fileSubject.name,
  size: fileSubject.size,
  sha256: fileSubject.sha256,
};
const confirm: ScanState = {
  kind: 'confirm_upload',
  file,
  name: fileSubject.name,
  size: fileSubject.size,
  sha256: fileSubject.sha256,
};
const uploading: ScanState = {
  kind: 'uploading',
  name: fileSubject.name,
  size: fileSubject.size,
  sha256: fileSubject.sha256,
};
const tooLarge: ScanState = {
  kind: 'too_large',
  name: fileSubject.name,
  size: fileSubject.size,
  sha256: fileSubject.sha256,
};
const scanning: ScanState = {
  kind: 'scanning',
  analysisId: 'analysis-1',
  subject: urlSubject,
  pollAfterSeconds: 15,
  uploaded: false,
};
const done: ScanState = { kind: 'done', result, subject: urlSubject, uploaded: false };
const errored: ScanState = {
  kind: 'error',
  error: { kind: 'unavailable', message: 'The scan service is unavailable.' },
};
const busy: ScanState = { kind: 'busy', retryAfterSeconds: 4 };
const hashSubject = { kind: 'hash' as const, hash: 'a'.repeat(64), algorithm: 'sha256' as const };
const checkingHash: ScanState = {
  kind: 'checking_hash',
  hash: hashSubject.hash,
  algorithm: hashSubject.algorithm,
};
const hashNotFound: ScanState = {
  kind: 'hash_not_found',
  hash: hashSubject.hash,
  algorithm: hashSubject.algorithm,
};

const transitions: ReadonlyArray<readonly [string, ScanState, ScanEvent, ScanState]> = [
  ['idle + SUBMIT_URL', idle, { type: 'SUBMIT_URL', url: 'https://example.com/' }, submitting],
  [
    'idle + SUBMIT_FILE',
    idle,
    { type: 'SUBMIT_FILE', file, name: 'sample.txt', size: 12 },
    hashing,
  ],
  [
    'submitting + QUEUED',
    submitting,
    { type: 'QUEUED', analysisId: 'analysis-1', subject: urlSubject, pollAfterSeconds: 15 },
    scanning,
  ],
  ['submitting + RESULT', submitting, { type: 'RESULT', result, subject: urlSubject }, done],
  [
    'hashing + HASH_PROGRESS',
    hashing,
    { type: 'HASH_PROGRESS', progress: 0.5 },
    { ...hashing, progress: 0.5 },
  ],
  ['hashing + HASHED', hashing, { type: 'HASHED', sha256: 'a'.repeat(64) }, checking],
  ['hashing + CANCEL', hashing, { type: 'CANCEL' }, idle],
  [
    'checking + LOOKUP_FOUND',
    checking,
    { type: 'LOOKUP_FOUND', result },
    { kind: 'done', result, subject: fileSubject, uploaded: false },
  ],
  ['checking + LOOKUP_NOT_FOUND small', checking, { type: 'LOOKUP_NOT_FOUND', file }, confirm],
  [
    'checking + LOOKUP_NOT_FOUND large',
    {
      kind: 'checking',
      name: 'sample.txt',
      size: UPLOAD_MAX_BYTES + 1,
      sha256: 'a'.repeat(64),
    },
    { type: 'LOOKUP_NOT_FOUND', file },
    { kind: 'too_large', name: 'sample.txt', size: UPLOAD_MAX_BYTES + 1, sha256: 'a'.repeat(64) },
  ],
  ['checking + LOOKUP_BUSY', checking, { type: 'LOOKUP_BUSY', retryAfterSeconds: 4 }, busy],
  ['idle + SUBMIT_HASH', idle, { type: 'SUBMIT_HASH', ...hashSubject }, checkingHash],
  [
    'checking_hash + HASH_LOOKUP_FOUND',
    checkingHash,
    { type: 'HASH_LOOKUP_FOUND', result },
    { kind: 'done', result, subject: hashSubject, uploaded: false },
  ],
  [
    'checking_hash + HASH_LOOKUP_NOT_FOUND',
    checkingHash,
    { type: 'HASH_LOOKUP_NOT_FOUND' },
    hashNotFound,
  ],
  [
    'checking_hash + LOOKUP_BUSY',
    checkingHash,
    { type: 'LOOKUP_BUSY', retryAfterSeconds: 4 },
    busy,
  ],
  [
    'hash_not_found + SUBMIT_URL',
    hashNotFound,
    { type: 'SUBMIT_URL', url: 'https://example.com/' },
    submitting,
  ],
  ['confirm_upload + CONFIRM', confirm, { type: 'CONFIRM' }, uploading],
  ['confirm_upload + CANCEL', confirm, { type: 'CANCEL' }, idle],
  [
    'uploading + UPLOAD_QUEUED',
    uploading,
    { type: 'UPLOAD_QUEUED', analysisId: 'analysis-1', pollAfterSeconds: 7 },
    {
      kind: 'scanning',
      analysisId: 'analysis-1',
      subject: fileSubject,
      pollAfterSeconds: 7,
      uploaded: true,
    },
  ],
  ['uploading + TOO_LARGE', uploading, { type: 'TOO_LARGE' }, tooLarge],
  ['uploading + UPLOAD_BUSY', uploading, { type: 'UPLOAD_BUSY', retryAfterSeconds: 4 }, busy],
  [
    'too_large + SUBMIT_URL',
    tooLarge,
    { type: 'SUBMIT_URL', url: 'https://example.com/' },
    submitting,
  ],
  ['scanning + COMPLETED', scanning, { type: 'COMPLETED', result }, done],
  [
    'scanning + POLL_BUSY',
    scanning,
    { type: 'POLL_BUSY', retryAfterSeconds: 7 },
    { ...scanning, pollAfterSeconds: 7 },
  ],
  ['busy + TICK', busy, { type: 'TICK' }, { ...busy, retryAfterSeconds: 3 }],
  [
    'busy + SUBMIT_URL when ready',
    { ...busy, retryAfterSeconds: 0 },
    { type: 'SUBMIT_URL', url: 'https://example.com/' },
    submitting,
  ],
  ['done + SUBMIT_URL', done, { type: 'SUBMIT_URL', url: 'https://example.com/' }, submitting],
  [
    'error + SUBMIT_FILE',
    errored,
    { type: 'SUBMIT_FILE', file, name: 'sample.txt', size: 12 },
    hashing,
  ],
  ['any + RESET', scanning, { type: 'RESET' }, idle],
];

const rejectedFromIdle: ReadonlyArray<readonly [string, ScanState, ScanEvent]> = [
  ['idle + FAIL multiple', idle, { type: 'FAIL', errorKind: 'multiple', message: '' }],
  ['idle + FAIL folder', idle, { type: 'FAIL', errorKind: 'folder', message: '' }],
];

const ignored: ReadonlyArray<readonly [string, ScanState, ScanEvent]> = [
  ['idle + PENDING', idle, { type: 'PENDING', status: 'queued', pollAfterSeconds: 15 }],
  ['submitting + SUBMIT_URL', submitting, { type: 'SUBMIT_URL', url: 'https://example.com/' }],
  ['hashing + SUBMIT_FILE', hashing, { type: 'SUBMIT_FILE', file, name: 'a', size: 1 }],
  ['hashing + SUBMIT_URL', hashing, { type: 'SUBMIT_URL', url: 'https://example.com/' }],
  ['checking + CANCEL', checking, { type: 'CANCEL' }],
  ['checking + SUBMIT_FILE', checking, { type: 'SUBMIT_FILE', file, name: 'a', size: 1 }],
  ['confirm_upload + SUBMIT_FILE', confirm, { type: 'SUBMIT_FILE', file, name: 'a', size: 1 }],
  ['confirm_upload + SUBMIT_URL', confirm, { type: 'SUBMIT_URL', url: 'https://example.com/' }],
  ['uploading + SUBMIT_FILE', uploading, { type: 'SUBMIT_FILE', file, name: 'a', size: 1 }],
  ['uploading + CANCEL', uploading, { type: 'CANCEL' }],
  ['scanning + SUBMIT_URL', scanning, { type: 'SUBMIT_URL', url: 'https://example.com/' }],
  ['scanning + SUBMIT_FILE', scanning, { type: 'SUBMIT_FILE', file, name: 'a', size: 1 }],
  ['busy + PENDING', busy, { type: 'PENDING', status: 'queued', pollAfterSeconds: 15 }],
  ['checking_hash + CONFIRM', checkingHash, { type: 'CONFIRM' }],
  ['checking_hash + LOOKUP_NOT_FOUND', checkingHash, { type: 'LOOKUP_NOT_FOUND', file }],
  ['checking_hash + SUBMIT_FILE', checkingHash, { type: 'SUBMIT_FILE', file, name: 'a', size: 1 }],
  ['hash_not_found + CONFIRM', hashNotFound, { type: 'CONFIRM' }],
];

describe('scanReducer', () => {
  it.each(transitions)('%s', (_label, state, event, expected) => {
    expect(scanReducer(state, event)).toEqual(expected);
  });

  it.each(ignored)('ignores %s', (_label, state, event) => {
    expect(scanReducer(state, event)).toBe(state);
  });

  it.each(rejectedFromIdle)('shows %s in the status line', (_label, state, event) => {
    const next = scanReducer(state, event);
    expect(next.kind).toBe('error');
    if (next.kind === 'error' && event.type === 'FAIL') {
      expect(next.error.kind).toBe(event.errorKind);
    }
  });

  it('drops the File reference after confirm, cancel and error', () => {
    for (const next of [
      scanReducer(confirm, { type: 'CONFIRM' }),
      scanReducer(confirm, { type: 'CANCEL' }),
      scanReducer(hashing, {
        type: 'FAIL',
        errorKind: 'unreadable',
        message: 'The file could not be read.',
      }),
    ]) {
      expect('file' in next).toBe(false);
    }
  });

  it('never lets the busy countdown go below zero', () => {
    expect(scanReducer({ ...busy, retryAfterSeconds: 0 }, { type: 'TICK' })).toEqual({
      ...busy,
      retryAfterSeconds: 0,
    });
  });
});
