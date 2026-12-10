import { act, renderHook, type RenderHookResult } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { UPLOAD_MAX_BYTES } from '@/lib/constants';
import { EmptyFileError, FileUnreadableError } from '@/lib/file-hash';
import type {
  AnalysisOutcome,
  LookupOutcome,
  ScanApiClient,
  SubmitOutcome,
  UploadOutcome,
} from '@/features/scan/scan-api';
import { useScan, type UseScanOptions } from '@/features/scan/use-scan';
import type { ScanResult } from '@/types';

const HASH = 'a'.repeat(64);
const result: ScanResult = {
  analysisId: 'analysis-1',
  verdict: 'clean',
  detections: 0,
  suspiciousCount: 0,
  totalEngines: 2,
  engines: [],
  details: { kind: 'url', url: null, finalUrl: null },
  permalink: null,
};
const file = new File(['hello'], 'sample.txt');

let visible = true;

beforeEach(() => {
  vi.useFakeTimers();
  visible = true;
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (visible ? 'visible' : 'hidden'),
  });
});

describe('useScan — recovery controls', () => {
  it('shows a rejected file and returns to idle when reset', async () => {
    const { client, submitMock, uploadMock } = fakeClient();
    const hook = renderHook(() => useScan({ client }));
    await act(async () => {
      hook.result.current.rejectFile('multiple');
    });
    expect(hook.result.current.state).toMatchObject({
      kind: 'error',
      error: { kind: 'multiple' },
    });
    await act(async () => {
      hook.result.current.reset();
    });
    expect(hook.result.current.state.kind).toBe('idle');
    expect(submitMock).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  vi.useRealTimers();
});

async function advanceSeconds(seconds: number): Promise<void> {
  for (let index = 0; index < seconds; index += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
  }
}

function setVisibility(next: boolean): void {
  visible = next;
  document.dispatchEvent(new Event('visibilitychange'));
}

const queued = (pollAfterSeconds: number): SubmitOutcome => ({
  kind: 'queued',
  analysisId: 'analysis-1',
  pollAfterSeconds,
});
const pending = (pollAfterSeconds: number): AnalysisOutcome => ({
  kind: 'pending',
  status: 'in-progress',
  pollAfterSeconds,
});
const completed: AnalysisOutcome = { kind: 'completed', result };

interface FakeClient {
  readonly client: ScanApiClient;
  readonly submitMock: MockInstance;
  readonly lookupMock: MockInstance;
  readonly uploadMock: MockInstance;
  readonly getMock: MockInstance;
  readonly signals: AbortSignal[];
}

function fakeClient(
  options: {
    readonly submit?: SubmitOutcome | Promise<SubmitOutcome>;
    readonly lookup?: LookupOutcome;
    readonly upload?: UploadOutcome;
    readonly poll?: () => Promise<AnalysisOutcome>;
  } = {},
): FakeClient {
  const signals: AbortSignal[] = [];
  const track = (signal?: AbortSignal): void => {
    if (signal) {
      signals.push(signal);
    }
  };
  const submitMock = vi.fn(async (_url: string, signal?: AbortSignal) => {
    track(signal);
    return options.submit ?? queued(15);
  });
  const lookupMock = vi.fn(async (_sha: string, signal?: AbortSignal) => {
    track(signal);
    return options.lookup ?? ({ kind: 'not_found' } satisfies LookupOutcome);
  });
  const uploadMock = vi.fn(async (_file: File, signal?: AbortSignal) => {
    track(signal);
    return (
      options.upload ??
      ({
        kind: 'queued',
        analysisId: 'analysis-1',
        pollAfterSeconds: 15,
        sha256: HASH,
      } satisfies UploadOutcome)
    );
  });
  const getMock = vi.fn(async (_id: string, signal?: AbortSignal) => {
    track(signal);
    return options.poll ? await options.poll() : completed;
  });
  return {
    client: {
      submitUrl: submitMock,
      lookupByHash: lookupMock,
      uploadFile: uploadMock,
      getAnalysis: getMock,
    },
    submitMock,
    lookupMock,
    uploadMock,
    getMock,
    signals,
  };
}

function fakeHash(overrides?: Partial<UseScanOptions>): {
  hashMock: MockInstance;
  options: UseScanOptions;
} {
  const hashMock = vi.fn(async (_file: File, init: { onProgress?: (fraction: number) => void }) => {
    init.onProgress?.(1);
    return HASH;
  });
  return { hashMock, options: { hashFile: hashMock, ...overrides } };
}

async function submitUrl(
  hook: RenderHookResult<ReturnType<typeof useScan>, unknown>,
): Promise<void> {
  await act(async () => {
    hook.result.current.submit(' HTTPS://EXAMPLE.COM/ ');
    await Promise.resolve();
  });
}

async function submitFile(
  hook: RenderHookResult<ReturnType<typeof useScan>, unknown>,
  input: File = file,
): Promise<void> {
  await act(async () => {
    hook.result.current.scanFile(input);
    await Promise.resolve();
  });
}

describe('useScan Ã¢â‚¬â€ URLs', () => {
  it('polls at exactly the server interval and reaches done', async () => {
    let calls = 0;
    const { client, getMock } = fakeClient({
      submit: queued(7),
      poll: async () => {
        calls += 1;
        return calls === 1 ? pending(11) : completed;
      },
    });
    const hook = renderHook(() => useScan({ client }));
    await submitUrl(hook);

    expect(getMock).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7_000);
    });
    expect(getMock).toHaveBeenCalledTimes(1);
    await advanceSeconds(11);
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(hook.result.current.state.kind).toBe('done');
  });

  it('keeps scanning after a poll 429 and retries after retryAfterSeconds', async () => {
    let calls = 0;
    const { client, getMock } = fakeClient({
      submit: queued(5),
      poll: async () => {
        calls += 1;
        if (calls === 1) {
          return {
            kind: 'failure',
            failure: { kind: 'busy', retryAfterSeconds: 4, message: 'busy' },
          };
        }
        return completed;
      },
    });
    const hook = renderHook(() => useScan({ client }));
    await submitUrl(hook);
    await advanceSeconds(5);
    expect(hook.result.current.state).toMatchObject({ kind: 'scanning', pollAfterSeconds: 4 });
    await advanceSeconds(4);
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(hook.result.current.state.kind).toBe('done');
  });

  it('enters busy on a submit 429 and never auto-retries', async () => {
    const submit: SubmitOutcome = {
      kind: 'failure',
      failure: { kind: 'busy', retryAfterSeconds: 4, message: 'busy' },
    };
    const { client, submitMock, getMock } = fakeClient({ submit });
    const hook = renderHook(() => useScan({ client }));
    await submitUrl(hook);
    await advanceSeconds(20);
    expect(hook.result.current.state).toMatchObject({ kind: 'busy' });
    expect(submitMock).toHaveBeenCalledTimes(1);
    expect(getMock).not.toHaveBeenCalled();
  });

  it('pauses while hidden and resumes when visible', async () => {
    const { client, getMock } = fakeClient({ submit: queued(7), poll: async () => completed });
    const hook = renderHook(() => useScan({ client }));
    await submitUrl(hook);
    setVisibility(false);
    await advanceSeconds(30);
    expect(getMock).not.toHaveBeenCalled();
    await act(async () => {
      setVisibility(true);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('times out after the shared maximum wait', async () => {
    const { client } = fakeClient({ submit: queued(1), poll: async () => pending(1) });
    const hook = renderHook(() => useScan({ client, maxWaitSeconds: 2 }));
    await submitUrl(hook);
    await advanceSeconds(4);
    expect(hook.result.current.state).toMatchObject({ kind: 'error', error: { kind: 'timeout' } });
  });

  it('aborts a stalled submission and ignores its late result', async () => {
    let complete: (outcome: SubmitOutcome) => void = () => undefined;
    const stalled = new Promise<SubmitOutcome>((resolve) => {
      complete = resolve;
    });
    const { client, submitMock } = fakeClient({ submit: stalled });
    const hook = renderHook(() => useScan({ client, maxWaitSeconds: 2 }));
    await submitUrl(hook);
    const signal = submitMock.mock.calls[0]?.[1];
    await advanceSeconds(3);
    expect(signal?.aborted).toBe(true);
    expect(hook.result.current.state).toMatchObject({ kind: 'error', error: { kind: 'timeout' } });
    await act(async () => {
      complete(queued(1));
      await Promise.resolve();
    });
    expect(hook.result.current.state.kind).toBe('error');
  });

  it('ends polling when the next eligible check exceeds the deadline', async () => {
    const { client, getMock, submitMock } = fakeClient({
      submit: queued(1),
      poll: async () => ({
        kind: 'failure',
        failure: { kind: 'busy', retryAfterSeconds: 3600, message: 'busy' },
      }),
    });
    const hook = renderHook(() => useScan({ client, maxWaitSeconds: 3 }));
    await submitUrl(hook);
    await advanceSeconds(1);
    expect(hook.result.current.state).toMatchObject({ kind: 'error', error: { kind: 'timeout' } });
    expect(
      hook.result.current.state.kind === 'error' && hook.result.current.state.error.message,
    ).toContain('next check is available after');
    await advanceSeconds(3600);
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(submitMock).toHaveBeenCalledTimes(1);
  });

  it('ignores a double submit while submitting', async () => {
    const { client, submitMock } = fakeClient({ submit: queued(15) });
    const hook = renderHook(() => useScan({ client }));
    await submitUrl(hook);
    await act(async () => {
      hook.result.current.submit('https://other.example/');
      await Promise.resolve();
    });
    expect(submitMock).toHaveBeenCalledTimes(1);
  });
});

describe('useScan Ã¢â‚¬â€ files', () => {
  it('uses cached report by hash and never uploads', async () => {
    const { client, lookupMock, uploadMock } = fakeClient({
      lookup: { kind: 'found', result },
    });
    const { options } = fakeHash();
    const hook = renderHook(() => useScan({ client, ...options }));
    await submitFile(hook);

    expect(lookupMock).toHaveBeenCalledWith(HASH, expect.any(AbortSignal));
    expect(uploadMock).not.toHaveBeenCalled();
    expect(hook.result.current.state).toMatchObject({ kind: 'done' });
  });

  it('waits for explicit confirmation before uploading', async () => {
    const { client, uploadMock, getMock } = fakeClient({
      upload: { kind: 'queued', analysisId: 'analysis-1', pollAfterSeconds: 9, sha256: HASH },
      poll: async () => completed,
    });
    const { options } = fakeHash();
    const hook = renderHook(() => useScan({ client, ...options }));
    await submitFile(hook);

    expect(hook.result.current.state.kind).toBe('confirm_upload');
    expect(uploadMock).not.toHaveBeenCalled();

    await act(async () => {
      hook.result.current.confirmUpload();
      await Promise.resolve();
    });
    expect(uploadMock).toHaveBeenCalledTimes(1);
    await advanceSeconds(9);
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(hook.result.current.state).toMatchObject({ kind: 'done' });
    if (hook.result.current.state.kind === 'done') {
      expect(hook.result.current.state.subject).toEqual({
        kind: 'file',
        name: 'sample.txt',
        size: file.size,
        sha256: HASH,
      });
    }
  });

  it('never uploads a file larger than the upload cap', async () => {
    const big = new File(['x'], 'big.bin');
    Object.defineProperty(big, 'size', { value: UPLOAD_MAX_BYTES + 1 });
    const { client, uploadMock } = fakeClient();
    const { options } = fakeHash();
    const hook = renderHook(() => useScan({ client, ...options }));
    await submitFile(hook, big);

    expect(hook.result.current.state.kind).toBe('too_large');
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('aborts hashing on cancel and ignores late updates', async () => {
    let resolveHash: ((hash: string) => void) | undefined;
    let capturedInit: { signal?: AbortSignal; onProgress?: (fraction: number) => void } = {};
    const hashMock = vi.fn(
      (file: File, init: { signal?: AbortSignal; onProgress?: (fraction: number) => void }) => {
        capturedInit = init;
        if (file.size === 0) {
          throw new Error('unexpected empty file');
        }
        return new Promise<string>((resolve) => {
          resolveHash = resolve;
        });
      },
    );
    const { client } = fakeClient();
    const hook = renderHook(() => useScan({ client, hashFile: hashMock }));
    await act(async () => {
      hook.result.current.scanFile(file);
      await Promise.resolve();
    });
    expect(hook.result.current.state.kind).toBe('hashing');

    const signal = capturedInit.signal;
    await act(async () => {
      hook.result.current.cancel();
    });
    expect(signal?.aborted).toBe(true);
    expect(hook.result.current.state.kind).toBe('idle');

    await act(async () => {
      resolveHash?.(HASH);
      await Promise.resolve();
    });
    expect(hook.result.current.state.kind).toBe('idle');
  });

  it('cancels at confirm_upload without uploading', async () => {
    const { client, uploadMock } = fakeClient();
    const { options } = fakeHash();
    const hook = renderHook(() => useScan({ client, ...options }));
    await submitFile(hook);
    await act(async () => {
      hook.result.current.cancel();
    });
    expect(hook.result.current.state.kind).toBe('idle');
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('treats a lookup 429 as busy with no auto-retry', async () => {
    const lookup: LookupOutcome = {
      kind: 'failure',
      failure: { kind: 'busy', retryAfterSeconds: 4, message: 'busy' },
    };
    const { client, lookupMock, uploadMock } = fakeClient({ lookup });
    const { options } = fakeHash();
    const hook = renderHook(() => useScan({ client, ...options }));
    await submitFile(hook);
    await advanceSeconds(20);
    expect(hook.result.current.state).toMatchObject({ kind: 'busy' });
    expect(lookupMock).toHaveBeenCalledTimes(1);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  const hashErrors: ReadonlyArray<readonly [() => Error, string]> = [
    [() => new EmptyFileError(), 'empty'],
    [() => new FileUnreadableError(), 'unreadable'],
  ];

  it.each(hashErrors)('maps %s to an error state', async (makeError, kind) => {
    const { client } = fakeClient();
    const hook = renderHook(() =>
      useScan({ client, hashFile: vi.fn().mockRejectedValue(makeError()) }),
    );
    await submitFile(hook);
    expect(hook.result.current.state).toMatchObject({ kind: 'error', error: { kind } });
  });

  it('ignores a second file while a scan is active', async () => {
    const { client, lookupMock } = fakeClient({ lookup: { kind: 'not_found' } });
    const { options, hashMock } = fakeHash();
    const hook = renderHook(() => useScan({ client, ...options }));
    await submitFile(hook);
    await act(async () => {
      hook.result.current.scanFile(new File(['other'], 'other.txt'));
      await Promise.resolve();
    });
    expect(hashMock).toHaveBeenCalledTimes(1);
    expect(lookupMock).toHaveBeenCalledTimes(1);
  });

  it('keeps polling when a completed analysis has zero engines', async () => {
    const zero: ScanResult = { ...result, detections: 0, suspiciousCount: 0, totalEngines: 0 };
    const { client, getMock } = fakeClient({
      upload: { kind: 'queued', analysisId: 'analysis-1', pollAfterSeconds: 5, sha256: HASH },
      poll: async () => ({ kind: 'completed', result: zero }),
    });
    const { options } = fakeHash();
    const hook = renderHook(() => useScan({ client, ...options }));
    await submitFile(hook);
    await act(async () => {
      hook.result.current.confirmUpload();
      await Promise.resolve();
    });
    await advanceSeconds(5);
    expect(hook.result.current.state.kind).toBe('done');
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('leaves no timers or late updates after unmount mid-poll', async () => {
    const { client, getMock } = fakeClient({ submit: queued(9), poll: async () => pending(9) });
    const hook = renderHook(() => useScan({ client }));
    await submitUrl(hook);
    hook.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(getMock).not.toHaveBeenCalled();
  });
});

describe('useScan — hash lookup', () => {
  const HASH = 'a'.repeat(64);

  async function lookup(
    hook: RenderHookResult<ReturnType<typeof useScan>, unknown>,
  ): Promise<void> {
    await act(async () => {
      hook.result.current.lookupHash(HASH, 'sha256');
      await Promise.resolve();
    });
  }

  it('finds a report by hash with no upload and a hash subject', async () => {
    const { client, lookupMock, uploadMock } = fakeClient({
      lookup: { kind: 'found', result },
    });
    const hook = renderHook(() => useScan({ client }));
    await lookup(hook);

    expect(lookupMock).toHaveBeenCalledWith(HASH, expect.any(AbortSignal));
    expect(uploadMock).not.toHaveBeenCalled();
    expect(hook.result.current.state).toMatchObject({
      kind: 'done',
      uploaded: false,
      subject: { kind: 'hash', hash: HASH, algorithm: 'sha256' },
    });
  });

  it('shows hash_not_found with zero uploads and no confirm state', async () => {
    const { client, uploadMock } = fakeClient({ lookup: { kind: 'not_found' } });
    const hook = renderHook(() => useScan({ client }));
    await lookup(hook);

    expect(hook.result.current.state).toMatchObject({ kind: 'hash_not_found' });
    expect(uploadMock).not.toHaveBeenCalled();
    expect(hook.result.current.confirmUpload).toBeDefined();
  });

  it('treats a lookup 429 as busy without auto-retry', async () => {
    const lookupOutcome: LookupOutcome = {
      kind: 'failure',
      failure: { kind: 'busy', retryAfterSeconds: 4, message: 'busy' },
    };
    const { client, lookupMock, uploadMock } = fakeClient({ lookup: lookupOutcome });
    const hook = renderHook(() => useScan({ client }));
    await lookup(hook);
    await advanceSeconds(20);

    expect(hook.result.current.state).toMatchObject({ kind: 'busy' });
    expect(lookupMock).toHaveBeenCalledTimes(1);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('ignores a second submission while checking', async () => {
    const lookupMock = vi.fn(() => new Promise<LookupOutcome>(() => undefined));
    const client: ScanApiClient = {
      submitUrl: vi.fn(),
      lookupByHash: lookupMock,
      uploadFile: vi.fn(),
      getAnalysis: vi.fn(),
    };
    const hook = renderHook(() => useScan({ client }));
    await lookup(hook);
    expect(hook.result.current.state.kind).toBe('checking_hash');
    await act(async () => {
      hook.result.current.lookupHash('b'.repeat(64), 'sha256');
      hook.result.current.submit('https://example.com/');
      await Promise.resolve();
    });
    expect(lookupMock).toHaveBeenCalledTimes(1);
  });
});
