import { describe, expect, it } from 'vitest';
import { FILE_NAME_MAX_LENGTH } from '@/lib/constants';
import { sanitizeFileName } from '@/lib/file-name';

describe('sanitizeFileName', () => {
  it.each([
    ['C:\\Users\\me\\secret.txt', 'secret.txt'],
    ['/var/tmp/report.pdf', 'report.pdf'],
    ['../../etc/passwd', 'passwd'],
    ['bad\u0000name\u001f.txt', 'badname.txt'],
    ['   spaced.txt   ', 'spaced.txt'],
    ['', 'file'],
    ['.', 'file'],
    ['..', 'file'],
    ['a'.repeat(FILE_NAME_MAX_LENGTH + 50), 'a'.repeat(FILE_NAME_MAX_LENGTH)],
  ])('sanitizes %s', (input, expected) => {
    expect(sanitizeFileName(input)).toBe(expected);
  });
});
