import { describe, expect, it, vi } from 'vitest';
import { createCoalescer } from '@/lib/coalesce';

describe('createCoalescer', () => {
  it('runs identical concurrent work once and shares its result', async () => {
    const coalesce = createCoalescer();
    const work = vi.fn(async () => {
      await Promise.resolve();
      return { value: 42 };
    });

    const results = await Promise.all([
      coalesce('key', work),
      coalesce('key', work),
      coalesce('key', work),
    ]);

    expect(work).toHaveBeenCalledTimes(1);
    expect(results).toEqual([{ value: 42 }, { value: 42 }, { value: 42 }]);
  });

  it('keeps different keys independent', async () => {
    const coalesce = createCoalescer();
    const work = vi.fn(async (value: string) => {
      await Promise.resolve();
      return value;
    });
    await Promise.all([coalesce('a', () => work('a')), coalesce('b', () => work('b'))]);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('allows fresh work after completion and does not retain failures', async () => {
    const coalesce = createCoalescer();
    const work = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue('ok');

    await expect(coalesce('key', work)).rejects.toThrow('boom');
    await expect(coalesce('key', work)).resolves.toBe('ok');
    expect(work).toHaveBeenCalledTimes(2);
  });
});
