import { FILE_NAME_MAX_LENGTH } from './constants';

/** Basename only, no control characters, bounded length, always non-empty. */
export function sanitizeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, FILE_NAME_MAX_LENGTH);
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? 'file' : cleaned;
}
