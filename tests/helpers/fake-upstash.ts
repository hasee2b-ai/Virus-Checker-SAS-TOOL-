/** In-memory Upstash REST stand-in. No real network, no real Redis. */
export type FakeMode = 'none' | 'timeout' | 'http500' | 'malformed' | 'command-error';

export interface FakeOptions {
  readonly now: () => number;
  readonly token: string;
}

interface StringEntry {
  readonly value: string;
  expiresAtMs: number | null;
}

interface JsonResult {
  readonly result?: unknown;
  readonly error?: string;
}

export class FakeUpstash {
  readonly commands: string[][] = [];
  mode: FakeMode = 'none';
  failCommand: string | null = null;

  private readonly now: () => number;
  private readonly token: string;
  private readonly strings = new Map<string, StringEntry>();
  private readonly sortedSets = new Map<string, Map<string, number>>();
  private readonly setExpiries = new Map<string, number>();
  private commandFailed = false;

  constructor(options: FakeOptions) {
    this.now = options.now;
    this.token = options.token;
  }

  /** Bound so it can be injected directly as the client's fetch function. */
  readonly fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    await Promise.resolve();
    const endpoint = this.endpointOf(url);
    const headers = new Headers(init?.headers);
    if (headers.get('authorization') !== `Bearer ${this.token}`) {
      return this.json({ error: 'unauthorized' }, 401);
    }

    if (this.mode === 'timeout') {
      throw Object.assign(new Error('simulated timeout'), { name: 'TimeoutError' });
    }
    if (this.mode === 'http500') {
      return this.json({ error: 'internal' }, 500);
    }
    if (this.mode === 'malformed') {
      return new Response('not-json', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    const parsed: unknown = JSON.parse(typeof init?.body === 'string' ? init.body : '[]');
    if (!Array.isArray(parsed)) {
      throw new Error('Upstash request body must be a JSON array.');
    }

    if (endpoint === '') {
      if (parsed.length === 0 || Array.isArray(parsed[0])) {
        throw new Error('Single command must be a flat JSON array.');
      }
      return this.json(this.executeCommand(parsed));
    }
    const responses = parsed.map((command) => {
      if (!Array.isArray(command)) {
        throw new Error('Pipeline command must be an array.');
      }
      return this.executeCommand(command);
    });
    return this.json(responses);
  };

  /** Test seam: never used by production code. */
  peek(key: string): string | undefined {
    this.expireString(key);
    return this.strings.get(key)?.value;
  }

  /** Test seam: sorted-set contents, lowest score first. */
  sorted(key: string): readonly (readonly [string, number])[] {
    this.expireSet(key);
    return [...(this.sortedSets.get(key)?.entries() ?? [])].sort(
      (a, b) => a[1] - b[1] || a[0].localeCompare(b[0]),
    );
  }

  private endpointOf(url: string): '' | '/pipeline' | '/multi-exec' {
    const path = new URL(url).pathname.replace(/\/$/, '');
    if (path === '') {
      return '';
    }
    if (path === '/pipeline') {
      return '/pipeline';
    }
    if (path === '/multi-exec') {
      return '/multi-exec';
    }
    throw new Error(`Unsupported Upstash endpoint: ${path}`);
  }

  private executeCommand(raw: readonly unknown[]): JsonResult {
    const command = raw.map((part) => String(part));
    this.commands.push(command);
    this.commandFailed = false;
    const name = command[0]?.toUpperCase() ?? '';
    if (this.mode === 'command-error' && this.failCommand === null) {
      this.commandFailed = true;
    }
    if (this.failCommand !== null && name === this.failCommand.toUpperCase()) {
      this.commandFailed = true;
    }
    if (this.commandFailed) {
      return { error: 'ERR simulated command failure' };
    }

    const value = this.run(name, command);
    return { result: value };
  }

  private run(name: string, args: readonly string[]): unknown {
    const key = args[1] ?? '';
    switch (name) {
      case 'EVAL': {
        const script = args[1] ?? '';
        const key = args[3] ?? '';
        if (script.includes("redis.call('TIME')")) {
          const day = Number(args[4]),
            minute = Number(args[5]);
          const entries = this.sorted(key).filter(([, t]) => t > this.now() - day);
          const recent = entries.filter(([, t]) => t > this.now() - minute);
          if (entries.length >= Number(args[6]))
            return [2, Math.ceil(((entries[0]?.[1] ?? 0) + day - this.now()) / 1000)];
          if (recent.length >= Number(args[7]))
            return [1, Math.ceil(((recent[0]?.[1] ?? 0) + minute - this.now()) / 1000)];
          this.sortedSets.set(key, new Map([...entries, [args[8] ?? '', this.now()]]));
          return [0, 0];
        }
        if (this.run('GET', ['GET', key]) === args[4]) return this.run('DEL', ['DEL', key]);
        return 0;
      }
      case 'SET': {
        this.expireString(key);
        if (args.includes('NX') && this.strings.has(key)) return null;
        if (args[3] === 'NX')
          return this.run('SET', ['SET', key, args[2] ?? '', args[4] ?? '', args[5] ?? '']);
        const unit = (args[3] ?? '').toUpperCase();
        const amount = Number(args[4]);
        const expiresAtMs =
          unit === 'EX' ? this.now() + amount * 1000 : unit === 'PX' ? this.now() + amount : null;
        this.strings.set(key, { value: args[2] ?? '', expiresAtMs });
        return 'OK';
      }
      case 'GET':
        this.expireString(key);
        return this.strings.get(key)?.value ?? null;
      case 'DEL': {
        const existed = this.strings.delete(key) || this.sortedSets.delete(key);
        this.setExpiries.delete(key);
        return existed ? 1 : 0;
      }
      case 'INCR':
      case 'DECR': {
        this.expireString(key);
        const previous = this.strings.get(key);
        const next = Number(previous?.value ?? 0) + (name === 'INCR' ? 1 : -1);
        this.strings.set(key, { value: String(next), expiresAtMs: previous?.expiresAtMs ?? null });
        return next;
      }
      case 'EXPIRE':
      case 'PEXPIRE': {
        this.expireString(key);
        this.expireSet(key);
        const exists = this.strings.has(key) || this.sortedSets.has(key);
        if (!exists) {
          return 0;
        }
        const hasTtl = this.strings.get(key)?.expiresAtMs !== null || this.setExpiries.has(key);
        const isNx = (args[3] ?? '').toUpperCase() === 'NX';
        if (isNx && hasTtl) {
          return 0;
        }
        const amount = Number(args[2]);
        const expiresAtMs = this.now() + (name === 'EXPIRE' ? amount * 1000 : amount);
        const entry = this.strings.get(key);
        if (entry) {
          entry.expiresAtMs = expiresAtMs;
        }
        this.setExpiries.set(key, expiresAtMs);
        return 1;
      }
      case 'PTTL': {
        this.expireString(key);
        this.expireSet(key);
        const entry = this.strings.get(key);
        const expiresAtMs = entry ? entry.expiresAtMs : this.setExpiries.get(key);
        if (expiresAtMs === undefined) {
          return -2;
        }
        if (expiresAtMs === null) {
          return -1;
        }
        return Math.max(0, expiresAtMs - this.now());
      }
      case 'ZADD': {
        this.expireSet(key);
        const set = this.sortedSets.get(key) ?? new Map<string, number>();
        const existed = set.has(args[3] ?? '');
        set.set(args[3] ?? '', Number(args[2]));
        this.sortedSets.set(key, set);
        return existed ? 0 : 1;
      }
      case 'ZREM': {
        this.expireSet(key);
        return (this.sortedSets.get(key)?.delete(args[2] ?? '') ?? false) ? 1 : 0;
      }
      case 'ZCARD':
        this.expireSet(key);
        return this.sortedSets.get(key)?.size ?? 0;
      case 'ZRANGE': {
        this.expireSet(key);
        const entries = this.sorted(key);
        const start = Number(args[2]);
        const stop = Number(args[3]);
        const selected = entries.slice(start, stop + 1);
        return (args[4] ?? '').toUpperCase() === 'WITHSCORES'
          ? selected.flatMap(([member, score]) => [member, String(score)])
          : selected.map(([member]) => member);
      }
      case 'ZREMRANGEBYSCORE': {
        this.expireSet(key);
        const set = this.sortedSets.get(key);
        if (!set) {
          return 0;
        }
        const min = Number(args[2]);
        const max = Number(args[3]);
        let removed = 0;
        for (const [member, score] of set) {
          if (score >= min && score <= max) {
            set.delete(member);
            removed += 1;
          }
        }
        return removed;
      }
      default:
        throw new Error(`Unsupported Redis command: ${name}`);
    }
  }

  private expireString(key: string): void {
    const entry = this.strings.get(key);
    if (entry && entry.expiresAtMs !== null && entry.expiresAtMs <= this.now()) {
      this.strings.delete(key);
    }
  }

  private expireSet(key: string): void {
    const expiresAtMs = this.setExpiries.get(key);
    if (expiresAtMs !== undefined && expiresAtMs <= this.now()) {
      this.sortedSets.delete(key);
      this.setExpiries.delete(key);
    }
  }

  private json(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }
}
