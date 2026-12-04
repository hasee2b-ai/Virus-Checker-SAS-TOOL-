import { HASH_MAX_BYTES, UPLOAD_MAX_BYTES, VERDICT, VIRUSTOTAL_UPLOAD_URL } from '@/lib/constants';
import { formatBytes } from '@/lib/format';

export interface FaqItem {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
}

import type { ContentFlags } from './privacy';

/** One builder feeds both the visible FAQ and its FAQPage JSON-LD. */
export function buildFaq({ redisConfigured }: ContentFlags): readonly FaqItem[] {
  const dataAnswer =
    'A lookup sends only the file’s SHA-256 fingerprint; the file is not sent. If you confirm an upload, the file passes through this site’s server on its way to VirusTotal and is not stored here. Uploaded files and submitted URLs are shared with VirusTotal and its security partners. ' +
    (redisConfigured
      ? 'Results are cached briefly, including in a database hosted by Upstash.'
      : 'Results are cached briefly in server memory only.');

  return [
    {
      id: 'what',
      question: 'What does Clearscan check?',
      answer:
        'It checks files, file hashes and web addresses against reports from VirusTotal’s public API. You can paste an MD5, SHA-1 or SHA-256 hash for a direct lookup. For a file, your browser hashes it first; only files unknown to VirusTotal can be uploaded.',
    },
    {
      id: 'hash',
      question: 'Can I look up a file hash?',
      answer:
        'Yes. Paste an MD5, SHA-1 or SHA-256 hash into the box and we ask VirusTotal for an existing report. If there is none, we cannot scan it because we do not have the file. Domains, IP addresses and free-text search are not supported.',
    },
    {
      id: 'clean',
      question: 'Does “clean” mean a file is safe?',
      answer:
        'No. A clean result means no participating engine flagged that item in the report we received. It is not a guarantee of safety.',
    },
    {
      id: 'verdict',
      question: 'How is the verdict decided?',
      answer: `Clearscan marks a result malicious when at least ${String(
        VERDICT.maliciousThreshold,
      )} engines flag it as malicious, suspicious when one or two do or any engine marks it suspicious, and clean otherwise. A suspicious-only result is shown as “Suspicious” even though VirusTotal's headline score counts only malicious detections, so its report may show 0 there. This is Clearscan's own summary; VirusTotal's report has the raw detections.`,
    },
    {
      id: 'waiting',
      question: 'Why can a scan take time?',
      answer:
        'VirusTotal queues new submissions. We show the result once its analysis is complete, and during busy periods an analysis can take longer.',
    },
    {
      id: 'data',
      question: 'What happens to what I submit?',
      answer: dataAnswer,
    },
    {
      id: 'limits',
      question: 'Are there limits?',
      answer: `Clearscan can hash files up to ${formatBytes(
        HASH_MAX_BYTES,
      )}. Unknown files can be uploaded here only up to ${formatBytes(
        UPLOAD_MAX_BYTES,
      )}; larger files can be scanned at ${VIRUSTOTAL_UPLOAD_URL}. The shared free key is rate-limited, so the service can be busy when many people use it at once.`,
    },
    {
      id: 'cost',
      question: 'Does it cost anything?',
      answer:
        'No. Clearscan is free to use. The scanning itself is provided by VirusTotal’s public API.',
    },
  ] as const;
}

/** Default for tests and non-rendering consumers; pages use the real flag. */
export const faqItems: readonly FaqItem[] = buildFaq({ redisConfigured: true });
