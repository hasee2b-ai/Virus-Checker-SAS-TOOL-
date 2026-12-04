export interface DetectionCounts {
  readonly malicious: number;
  readonly suspicious: number;
  readonly total: number;
}

export type DetectionSubject = 'URL' | 'file';

/** One sentence describing every flagged category, consistent with the verdict. */
export function describeDetections(counts: DetectionCounts, subject: DetectionSubject): string {
  const malicious = String(counts.malicious);
  const suspicious = String(counts.suspicious);
  const total = String(counts.total);

  if (counts.malicious > 0 && counts.suspicious > 0) {
    return `${malicious} of ${total} engines flagged this ${subject} as malicious and ${suspicious} as suspicious.`;
  }
  if (counts.malicious > 0) {
    return `${malicious} of ${total} engines flagged this ${subject} as malicious.`;
  }
  if (counts.suspicious > 0) {
    return `${malicious} of ${total} engines flagged this ${subject} as malicious, and ${suspicious} flagged it as suspicious.`;
  }
  if (counts.total === 0) {
    return `No engines reported for this ${subject} yet.`;
  }
  return `No engine flagged this ${subject} (${total} checked).`;
}
