import 'server-only';
import { REDIS_TIMEOUT_MS } from '@/lib/constants';

export type RedisErrorKind = 'timeout' | 'network' | 'http' | 'command' | 'malformed';

const DEFAULT_MESSAGES: Record<RedisErrorKind, string> = {
  timeout: 'Redis request timed out.',
  network: 'Redis request could not be completed.',
  http: 'Redis request was rejected.',
  command: 'Redis command failed.',
  malformed: 'Redis response was malformed.',
};

/**
 * Safe by construction: messages and JSON contain only a fixed kind and text.
 * No token, URL host, header value, command argument or key name is ever kept.
 */
export class RedisError extends Error {
  readonly kind: RedisErrorKind;

  constructor(kind: RedisErrorKind) {
    super(DEFAULT_MESSAGES[kind]);
    this.name = 'RedisError';
    this.kind = kind;
  }

  toJSON(): Record<string, string> {
    return { name: this.name, kind: this.kind, message: this.message };
  }
}

export type RedisFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface RedisClientOptions {
  readonly baseUrl: string;
  readonly token: string;
  readonly fetch: RedisFetch;
  readonly timeoutMs?: number;
}

/** Minimal Upstash REST client: plain fetch, no dependency, constructor injection only. */
export class RedisClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchFn: RedisFetch;
  private readonly timeoutMs: number;

  constructor(options: RedisClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.token = options.token;
    this.fetchFn = options.fetch;
    this.timeoutMs = options.timeoutMs ?? REDIS_TIMEOUT_MS;
  }

  async command(args: readonly string[]): Promise<unknown> {
    const payload = await this.post('', [...args]);
    return singleResult(payload);
  }

  async pipeline(commands: readonly (readonly string[])[]): Promise<unknown[]> {
    const payload = await this.post(
      '/pipeline',
      commands.map((command) => [...command]),
    );
    return arrayResults(payload, commands.length);
  }

  async transaction(commands: readonly (readonly string[])[]): Promise<unknown[]> {
    const payload = await this.post(
      '/multi-exec',
      commands.map((command) => [...command]),
    );
    return arrayResults(payload, commands.length);
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error: unknown) {
      throw new RedisError(isTimeout(error) ? 'timeout' : 'network');
    }

    if (!response.ok) {
      throw new RedisError('http');
    }
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new RedisError('malformed');
    }
  }
}

function isTimeout(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'TimeoutError' ||
      error.name === 'AbortError' ||
      /timed out/i.test(error.message))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function singleResult(payload: unknown): unknown {
  if (!isRecord(payload)) {
    throw new RedisError('malformed');
  }
  if ('error' in payload) {
    throw new RedisError('command');
  }
  if (!('result' in payload)) {
    throw new RedisError('malformed');
  }
  return payload.result;
}

function arrayResults(payload: unknown, expected: number): unknown[] {
  // A discarded transaction returns one error object instead of an array.
  if (isRecord(payload) && 'error' in payload) {
    throw new RedisError('command');
  }
  if (!Array.isArray(payload) || payload.length !== expected) {
    throw new RedisError('malformed');
  }
  return payload.map(singleResult);
}
