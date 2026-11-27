export interface HowItWorksStep {
  readonly id: string;
  readonly title: string;
  readonly body: string;
}

export const howItWorksSteps: readonly HowItWorksStep[] = [
  {
    id: 'hash',
    title: 'Your browser hashes the file',
    body: 'For a file, your browser computes a SHA-256 hash and we look for an existing report first. The file itself is not sent for this lookup.',
  },
  {
    id: 'submit',
    title: 'Unknown items are submitted',
    body: 'If VirusTotal has no report for that hash, the file is uploaded to VirusTotal. A URL is submitted directly. Submitted items are shared with VirusTotal and its security partners.',
  },
  {
    id: 'result',
    title: 'You read the report',
    body: 'We show the verdict, detection tally, per-engine results and a link to the full VirusTotal report. VirusTotal decides when an analysis is ready.',
  },
];
