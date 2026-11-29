import { describe, expect, it } from 'vitest';
import { VERDICT } from '@/lib/constants';
import { countTotalEngines, deriveVerdict, type ScanStats } from '@/server/clients/verdict';

const base: ScanStats = { harmless: 10, malicious: 0, suspicious: 0, undetected: 5 };

describe('deriveVerdict', () => {
  it.each([
    [0, 0, 'clean'],
    [1, 0, 'suspicious'],
    [2, 0, 'suspicious'],
    [VERDICT.maliciousThreshold, 0, 'malicious'],
    [VERDICT.maliciousThreshold + 1, 0, 'malicious'],
    [0, 1, 'suspicious'],
  ])('maps %i malicious / %i suspicious to %s', (malicious, suspicious, expected) => {
    expect(deriveVerdict('completed', { ...base, malicious, suspicious })).toBe(expected);
  });

  it('treats all-zero stats as pending, never clean', () => {
    const empty: ScanStats = { harmless: 0, malicious: 0, suspicious: 0, undetected: 0 };
    expect(deriveVerdict('completed', empty)).toBe('pending');
  });

  it.each(['queued', 'in-progress'] as const)('never verdicts a %s analysis', (status) => {
    expect(deriveVerdict(status, { ...base, malicious: 10 })).toBe('pending');
  });
});

describe('countTotalEngines', () => {
  it('sums only the four counted categories', () => {
    expect(countTotalEngines({ harmless: 1, malicious: 2, suspicious: 3, undetected: 4 })).toBe(10);
  });
});
