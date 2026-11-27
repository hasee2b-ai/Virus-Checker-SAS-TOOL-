import { VERDICT } from '@/lib/constants';

export interface FaqItem {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
}

export const faqItems: readonly FaqItem[] = [
  {
    id: 'what',
    question: 'What does Clearscan check?',
    answer:
      'It checks files and web addresses against reports from VirusTotal’s public API. For a file, we first look up its SHA-256 hash; only files unknown to VirusTotal need to be uploaded.',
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
    answer: `Clearscan marks a result malicious when at least ${String(VERDICT.maliciousThreshold)} engines flag it as malicious, suspicious when one or two do or any engine marks it suspicious, and clean otherwise. This is Clearscan's own summary; VirusTotal's report has the raw detections.`,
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
    answer:
      'Submitted URLs and files are shared with VirusTotal and its security partners. We do not keep your files. Results may be cached briefly on our server.',
  },
  {
    id: 'limits',
    question: 'Are there limits?',
    answer:
      'Yes. Clearscan uses a shared free VirusTotal key, so requests are rate-limited and the service can be busy when many people use it at once.',
  },
  {
    id: 'cost',
    question: 'Does it cost anything?',
    answer:
      'No. Clearscan is free to use. The scanning itself is provided by VirusTotal’s public API.',
  },
];
