const BYTE_UNITS = ['B', 'KB', 'MB', 'GB'] as const;

/** Human-readable duration, e.g. "1 hour" or "60 seconds". */
export function formatDurationSeconds(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds));
  if (value < 60) {
    return `${String(value)} seconds`;
  }
  if (value < 3600) {
    const minutes = value / 60;
    return `${String(Number.isInteger(minutes) ? minutes : Math.round(minutes * 10) / 10)} minutes`;
  }
  const hours = value / 3600;
  return `${String(Number.isInteger(hours) ? hours : Math.round(hours * 10) / 10)} hours`;
}

/** Human-readable byte count, e.g. "1.2 MB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes === 0) {
    return '0 B';
  }

  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), BYTE_UNITS.length - 1);
  const value = bytes / 1024 ** exponent;
  const rounded = exponent === 0 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${String(rounded)} ${BYTE_UNITS[exponent] ?? 'B'}`;
}
