import type { Verdict } from '@/types';

export interface VerdictNoteParams {
  readonly verdict: Verdict;
  readonly subject: 'URL' | 'file';
}

/** Shown under the verdict word; the FAQ link is rendered separately. */
export function verdictNote({ verdict, subject }: VerdictNoteParams): string {
  if (verdict === 'clean') {
    return 'A clean result is not a guarantee of safety.';
  }
  return `Be careful with this ${subject}. The full report has the details.`;
}

export function suspiciousHeadlineNote(subject: 'URL' | 'file'): string {
  return `VirusTotal's headline score counts only malicious detections, so its report may show 0 for this ${subject}.`;
}

export const faqLinkLabel = 'How verdicts work';
