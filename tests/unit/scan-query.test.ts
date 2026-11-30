import { describe, expect, it } from 'vitest';
import { hashAlgorithm, isHashQuery, parseScanQuery } from '@/lib/scan-query';

describe('parseScanQuery', () => {
  it.each([
    ['a'.repeat(31), 'invalid'],
    ['a'.repeat(32), 'md5'],
    ['a'.repeat(33), 'invalid'],
    ['b'.repeat(39), 'invalid'],
    ['b'.repeat(40), 'sha1'],
    ['b'.repeat(41), 'invalid'],
    ['c'.repeat(63), 'invalid'],
    ['c'.repeat(64), 'sha256'],
    ['c'.repeat(65), 'invalid'],
  ])('classifies length %i', (raw, expected) => {
    const parsed = parseScanQuery(raw);
    expect(
      parsed.kind === 'hash' ? parsed.algorithm : parsed.kind === 'invalid' ? 'invalid' : 'url',
    ).toBe(expected);
  });

  it('lowercases hashes and trims surrounding whitespace', () => {
    expect(parseScanQuery('  ABCDEF0123456789ABCDEF0123456789  ')).toEqual({
      kind: 'hash',
      hash: 'abcdef0123456789abcdef0123456789',
      algorithm: 'md5',
    });
    expect('A'.repeat(40)).toBe('A'.repeat(40));
    expect(hashAlgorithm('A'.repeat(64))).toBe('sha256');
    expect(isHashQuery(` ${'A'.repeat(32)} `)).toBe(true);
  });

  it.each([
    `a${' '.repeat(1)}${'a'.repeat(31)}`,
    '0x' + 'a'.repeat(30),
    'g' + 'a'.repeat(31),
    'a'.repeat(31) + 'z',
    'g' + 'a'.repeat(39),
    'g' + 'a'.repeat(63),
  ])('rejects non-hash %s', (raw) => {
    expect(isHashQuery(raw)).toBe(false);
    expect(parseScanQuery(raw).kind).toBe('invalid');
  });

  it('keeps a URL whose path contains a 64-hex string as a URL', () => {
    const parsed = parseScanQuery(`https://example.com/${'a'.repeat(64)}?x=1`);
    expect(parsed).toEqual({ kind: 'url', url: `https://example.com/${'a'.repeat(64)}?x=1` });
  });

  it('rejects a scheme-less domain and empty input', () => {
    expect(parseScanQuery('example.com')).toEqual({ kind: 'invalid', reason: 'unsupported' });
    expect(parseScanQuery('   ')).toEqual({ kind: 'invalid', reason: 'empty' });
  });
});
