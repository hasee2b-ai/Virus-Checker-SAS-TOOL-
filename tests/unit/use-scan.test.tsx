import { act, renderHook, type RenderHookResult } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { ScanApiClient, AnalysisOutcome, SubmitOutcome } from '@/features/scan/scan-api';
import { useScan } from '@/features/scan/use-scan';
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
const coldResult: ScanResult = {
  ...result,
  details: { kind: 'url', url: null, finalUrl: null },
  permalink: null,
};

let visible = true;

beforeEach(() => {
  vi.useFakeTimers();
  visible = true;
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (visible ? 'visible' : 'hidden'),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

interface FakeClient {
  readonly client: ScanApiClient;
  readonly submitMock: MockInstance;
  readonly getMock: MockInstance;
  readonly signals: AbortSignal[];
}

function fakeClient(submit: SubmitOutcome, poll: () => Promise<AnalysisOutcome>): FakeClient {
  const signals: AbortSignal[] = [];
  const submitMock = vi.fn(async (_url: string, signal?: AbortSignal) => {
    if (signal) {
      signals.push(signal);
    }
    return submit;
  });
  const getMock = vi.fn(async (_id: string, signal?: AbortSignal) => {
    if (signal) {
      signals.push(signal);
    }
    return poll();
  });
  return { client: { submitUrl: submitMock, getAnalysis: getMock }, submitMock, getMock, signals };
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

async function submitAndFlush(
  resultHook: RenderHookResult<ReturnType<typeof useScan>, unknown>,
): Promise<void> {
  await act(async () => {
    resultHook.result.current.submit(' HTTPS://EXAMPLE.COM/ ');
    await Promise.resolve();
  });
}

describe('useScan', () => {
  it('polls at exactly the server-supplied interval', async () => {
    const { client, getMock } = fakeClient(queued(7), async () => pending(11));
    const hook = renderHook(() => useScan({ client }));
    await submitAndFlush(hook);

    expect(hook.result.current.state.kind).toBe('scanning');
    expect(getMock).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7_000);
    });
    expect(getMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_999);
    });
    expect(getMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(getMock).toHaveBeenCalledTimes(2);
  });

  it('reaches done on a completed analysis', async () => {
    const { client } = fakeClient(queued(3), async () => completed);
    const hook = renderHook(() => useScan({ client }));
    await submitAndFlush(hook);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(hook.result.current.state).toMatchObject({
      kind: 'done',
      submittedUrl: 'https://example.com/',
    });
  });

  it('keeps scanning after a poll 429 and retries after retryAfterSeconds', async () => {
    let calls = 0;
    const { client, getMock } = fakeClient(queued(5), async () => {
      calls += 1;
      if (calls === 1) {
        return {
          kind: 'failure',
          failure: { kind: 'busy', retryAfterSeconds: 4, message: 'busy' },
        };
      }
      return completed;
    });
    const hook = renderHook(() => useScan({ client }));
    await submitAndFlush(hook);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(hook.result.current.state).toMatchObject({ kind: 'scanning', pollAfterSeconds: 4 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(hook.result.current.state.kind).toBe('done');
  });

  it('enters busy on a submit 429 and never auto-retries the submit', async () => {
    const submit: SubmitOutcome = {
      kind: 'failure',
      failure: { kind: 'busy', retryAfterSeconds: 4, message: 'busy' },
    };
    const { client, submitMock, getMock } = fakeClient(submit, async () => completed);
    const hook = renderHook(() => useScan({ client }));
    await submitAndFlush(hook);
    expect(hook.result.current.state).toMatchObject({ kind: 'busy', retryAfterSeconds: 4 });
    await advanceSeconds(20);
    expect(submitMock).toHaveBeenCalledTimes(1);
    expect(getMock).not.toHaveBeenCalled();
    expect(hook.result.current.state).toMatchObject({ kind: 'busy', retryAfterSeconds: 0 });
  });

  it('pauses while hidden and resumes on visibilitychange', async () => {
    const { client, getMock } = fakeClient(queued(7), async () => completed);
    const hook = renderHook(() => useScan({ client }));
    await submitAndFlush(hook);
    setVisibility(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(getMock).not.toHaveBeenCalled();

    await act(async () => {
      setVisibility(true);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('aborts an in-flight poll on unmount and ignores its late result', async () => {
    const signals: AbortSignal[] = [];
    let resolvePoll: ((outcome: AnalysisOutcome) => void) | undefined;
    const getMock = vi.fn(async (_id: string, signal?: AbortSignal) => {
      if (signal) {
        signals.push(signal);
      }
      return await new Promise<AnalysisOutcome>((resolve) => {
        resolvePoll = resolve;
      });
    });
    const client: ScanApiClient = {
      submitUrl: vi.fn().mockResolvedValue(queued(9)),
      getAnalysis: getMock,
    };
    const hook = renderHook(() => useScan({ client }));
    await submitAndFlush(hook);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_000);
    });
    expect(getMock).toHaveBeenCalledTimes(1);

    hook.unmount();
    expect(signals[0]?.aborted).toBe(true);
    await act(async () => {
      resolvePoll?.(completed);
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('times out after the shared maximum wait', async () => {
    const { client } = fakeClient(queued(1), async () => pending(1));
    const hook = renderHook(() => useScan({ client, maxWaitSeconds: 2 }));
    await submitAndFlush(hook);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(hook.result.current.state).toMatchObject({
      kind: 'error',
      error: { kind: 'timeout' },
    });
  });

  it('ignores a double submit while submitting or scanning', async () => {
    const { client, submitMock } = fakeClient(queued(15), async () => pending(15));
    const hook = renderHook(() => useScan({ client }));
    await submitAndFlush(hook);
    await act(async () => {
      hook.result.current.submit('https://other.example/');
      hook.result.current.submit('https://third.example/');
      await Promise.resolve();
    });
    expect(submitMock).toHaveBeenCalledTimes(1);
  });

  it('reaches done with a cold-instance result', async () => {
    const { client } = fakeClient(queued(5), async () => ({
      kind: 'completed',
      result: coldResult,
    }));
    const hook = renderHook(() => useScan({ client }));
    await submitAndFlush(hook);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(hook.result.current.state).toMatchObject({ kind: 'done' });
  });
});
