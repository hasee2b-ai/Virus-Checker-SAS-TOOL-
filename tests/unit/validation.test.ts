import { describe, expect, it } from 'vitest';
import { LIMITS } from '@/lib/constants';
import { isAnalysisId, isSha256, isValidFileSize, normalizeUrl } from '@/lib/validation';

const VALID_HASH = 'a'.repeat(LIMITS.sha256HexLength);

describe('isSha256', () => {
  it('accepts a lowercase 64-character hex digest', () => {
    expect(isSha256(VALID_HASH)).toBe(true);
    expect(isSha256('0123456789abcdef'.repeat(4))).toBe(true);
  });

  it.each([
    ['too short', 'a'.repeat(63)],
    ['too long', 'a'.repeat(65)],
    ['non-hex characters', 'g'.repeat(64)],
    ['uppercase', 'A'.repeat(64)],
    ['empty string', ''],
  ])('rejects %s', (_label, value) => {
    expect(isSha256(value)).toBe(false);
  });
});

describe('normalizeUrl', () => {
  it.each(['https://example.com/path?a=1', 'http://example.com'])('accepts %s', (value) => {
    expect(normalizeUrl(value)).toBe(new URL(value).toString());
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeUrl('  https://example.com  ')).toBe('https://example.com/');
  });

  it.each([
    'ftp://example.com',
    'javascript:alert(1)',
    'not a url',
    'https://user:pass@example.com',
    '',
  ])('rejects %s', (value) => {
    expect(normalizeUrl(value)).toBeNull();
  });

  it('rejects overly long input', () => {
    expect(normalizeUrl(`https://example.com/${'a'.repeat(LIMITS.maxUrlLength)}`)).toBeNull();
  });
});

describe('isAnalysisId', () => {
  it('accepts documented base64-like analysis ids', () => {
    expect(
      isAnalysisId('u-9d11db1b0q1200ba75016e4c010bc93836366881d021a658ua7f85a8b65c3c1e-1591701032'),
    ).toBe(true);
    expect(isAnalysisId('NjY0MjRlOTFjMDIyYTkyNWM0NjU2NWQzYWNlMzFmZmI6MTQ3NTA0ODI3Nw==')).toBe(true);
  });

  it('accepts file ids ending in one or two padding characters', () => {
    expect(isAnalysisId('NjY0MjRlOTFjMDIyYTkyNWM0NjU2NWQzYWNlMzFmZmI6MTQ3NTA0ODI3Nw=')).toBe(true);
    expect(isAnalysisId(`u-${'a'.repeat(64)}-1700000000`)).toBe(true);
  });

  it.each([
    'short',
    'has spaces here',
    'has?question',
    'a'.repeat(257),
    '',
    '=',
    '====',
    'abc===',
    'u-short',
  ])('rejects %s', (value) => {
    expect(isAnalysisId(value)).toBe(false);
  });
});

describe('isValidFileSize', () => {
  it('accepts positive integer sizes within the cap', () => {
    expect(isValidFileSize(1)).toBe(true);
    expect(isValidFileSize(LIMITS.maxFileBytes)).toBe(true);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, LIMITS.maxFileBytes + 1])(
    'rejects %s',
    (value) => {
      expect(isValidFileSize(value)).toBe(false);
    },
  );
});
