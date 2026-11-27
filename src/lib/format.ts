const BYTE_UNITS = ['B', 'KB', 'MB', 'GB'] as const;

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

/** "3 / 70" style detection tally. */
export function formatDetectionCount(detections: number, totalEngines: number): string {
  return `${String(detections)} of ${String(totalEngines)}`;
}
