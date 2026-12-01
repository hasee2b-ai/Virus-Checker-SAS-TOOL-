import { HASH_MAX_BYTES, UPLOAD_MAX_BYTES, VERDICT } from '@/lib/constants';
import { formatBytes } from '@/lib/format';
import { LEGAL_LAST_UPDATED, site } from './site';
import type { LegalSection } from './privacy';

export const terms = {
  title: 'Terms of Use',
  lastUpdated: LEGAL_LAST_UPDATED,
  sections: [
    {
      id: 'about',
      heading: 'About this service',
      paragraphs: [
        `Clearscan is an unofficial interface to VirusTotal's public reports. It is not affiliated with VirusTotal.`,
      ],
    },
    {
      id: 'results',
      heading: 'Results',
      paragraphs: [
        'Reports can be incomplete, delayed or wrong. A clean result is not a guarantee of safety. No report found is not a statement that a file or URL is safe. Clearscan marks a result malicious when at least ' +
          String(VERDICT.maliciousThreshold) +
          " engines flag it as malicious, and suspicious when fewer do or any engine marks it suspicious; VirusTotal's report has the raw detections.",
      ],
    },
    {
      id: 'use',
      heading: 'Acceptable use',
      paragraphs: [
        "Do not upload files containing other people's private data or anything you are not allowed to share. Do not abuse the service or automate beyond its rate limits. Do not use it for illegal content.",
      ],
    },
    {
      id: 'limits',
      heading: 'Availability and limits',
      paragraphs: [
        `This service uses a shared free VirusTotal key, so it can be busy or unavailable. You can hash files up to ${formatBytes(
          HASH_MAX_BYTES,
        )}, and upload unknown files up to ${formatBytes(UPLOAD_MAX_BYTES)}. We may change or stop the service.`,
      ],
    },
    {
      id: 'third-parties',
      heading: 'Third-party terms',
      paragraphs: ["VirusTotal's terms apply to what you submit through this site."],
      links: [{ label: 'VirusTotal terms', href: site.vtTermsUrl }],
    },
    {
      id: 'as-is',
      heading: 'Provided as is',
      paragraphs: [
        'This service is provided as is, without warranties, to the extent permitted by law. Our liability is limited to the extent permitted by law.',
      ],
    },
  ] satisfies readonly LegalSection[],
};
