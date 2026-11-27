// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { getServerEnv, isServerConfigured } from '@/server/config/env';

const originalKey = process.env.VT_API_KEY;
const SECRET = 'test-key-value-that-must-never-leak';

afterEach(() => {
  if (originalKey === undefined) {
    delete process.env.VT_API_KEY;
  } else {
    process.env.VT_API_KEY = originalKey;
  }
});

describe('server env', () => {
  it('reads a configured key without exposing it in errors', () => {
    process.env.VT_API_KEY = SECRET;
    expect(isServerConfigured()).toBe(true);
    expect(getServerEnv().VT_API_KEY).toBe(SECRET);
  });

  it('throws a generic error when the key is missing', () => {
    delete process.env.VT_API_KEY;
    expect(isServerConfigured()).toBe(false);
    expect(() => getServerEnv()).toThrow('VT_API_KEY is missing');
  });

  it('does not include the key value in the error message', () => {
    process.env.VT_API_KEY = SECRET;
    delete process.env.VT_API_KEY;
    try {
      getServerEnv();
      expect.unreachable('getServerEnv should throw');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain(SECRET);
    }
  });
});
