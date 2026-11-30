import { HASH_MAX_BYTES, UPLOAD_MAX_BYTES } from '@/lib/constants';
import { formatBytes } from '@/lib/format';

export interface HowItWorksStep {
  readonly id: string;
  readonly title: string;
  readonly body: string;
}

export const howItWorksSteps: readonly HowItWorksStep[] = [
  {
    id: 'hash',
    title: 'Your browser computes the file’s SHA-256',
    body: `Paste an MD5, SHA-1 or SHA-256 hash to look up a report directly. For a file, your browser computes its SHA-256 in chunks, up to ${formatBytes(
      HASH_MAX_BYTES,
    )}, and we look for an existing report by that hash. A known file up to ${formatBytes(
      HASH_MAX_BYTES,
    )} is checked without uploading it.`,
  },
  {
    id: 'confirm',
    title: 'You confirm before any upload',
    body: `If VirusTotal has no report and the file is at most ${formatBytes(
      UPLOAD_MAX_BYTES,
    )}, you can choose to upload it. The file passes through this site’s server on its way to VirusTotal and is not stored here. Uploaded files are shared with VirusTotal and its security partners.`,
  },
  {
    id: 'result',
    title: 'You read the report',
    body: 'We show the verdict, detection tally, per-engine results and a link to the full VirusTotal report. A clean result is not a guarantee of safety.',
  },
];
