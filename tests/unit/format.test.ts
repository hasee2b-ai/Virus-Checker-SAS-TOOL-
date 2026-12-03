import { describe, expect, it } from 'vitest';
import { formatBytes, formatDurationSeconds } from '@/lib/format';

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [512, '512 B'],
    [1024, '1 KB'],
    [1536, '1.5 KB'],
    [5 * 1024 * 1024, '5 MB'],
  ])('formats %i bytes as %s', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });

  it('does not emit invalid values', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
  });
});

describe('formatDurationSeconds', () => {
  it('uses singular units for exactly one', () => {
    expect(formatDurationSeconds(1)).toBe('1 second');
    expect(formatDurationSeconds(60)).toBe('1 minute');
    expect(formatDurationSeconds(3600)).toBe('1 hour');
  });

  it('uses plural units otherwise', () => {
    expect(formatDurationSeconds(2)).toBe('2 seconds');
    expect(formatDurationSeconds(120)).toBe('2 minutes');
    expect(formatDurationSeconds(7200)).toBe('2 hours');
  });
});
