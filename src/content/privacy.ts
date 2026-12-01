import {
  CACHE_TTL_SECONDS,
  HASH_MAX_BYTES,
  UPLOAD_MAX_BYTES,
  VERIFIED_EXTERNAL_URLS,
} from '@/lib/constants';
import { formatBytes } from '@/lib/format';
import { LEGAL_LAST_UPDATED } from './site';

export interface LegalLink {
  readonly label: string;
  readonly href: string;
}

export interface LegalSection {
  readonly id: string;
  readonly heading: string;
  readonly paragraphs: readonly string[];
  readonly links?: readonly LegalLink[];
}

export const privacy = {
  title: 'Privacy Policy',
  lastUpdated: LEGAL_LAST_UPDATED,
  sections: [
    {
      id: 'processed',
      heading: 'What we process',
      paragraphs: [
        `We process URLs you submit, file fingerprints (MD5, SHA-1 and SHA-256), files you choose to upload after confirming, and your IP address. Files over ${formatBytes(
          HASH_MAX_BYTES,
        )} cannot be checked here.`,
      ],
    },
    {
      id: 'files',
      heading: 'Files and fingerprints',
      paragraphs: [
        `Your browser computes a file's fingerprint. A known file is looked up by that fingerprint and is not uploaded. A file unknown to VirusTotal is uploaded only after you confirm; it passes through this server's memory on its way to VirusTotal and is not stored or logged here. Uploaded files are shared with VirusTotal and its security partners. This site accepts uploads up to ${formatBytes(
          UPLOAD_MAX_BYTES,
        )}.`,
      ],
    },
    {
      id: 'retention',
      heading: 'How long results are kept',
      paragraphs: [
        `Results may be cached on our server for up to ${String(
          CACHE_TTL_SECONDS.analysisResult,
        )} seconds. We do not keep your files.`,
      ],
    },
    {
      id: 'ip',
      heading: 'IP addresses and hosting',
      // UPDATE when rate limiting moves to Redis
      paragraphs: [
        'IP addresses are used for rate limiting and held briefly in server memory. Our hosting provider (Vercel) may log each request, including your IP address and the address requested, which for a hash or file lookup contains the hash.',
      ],
    },
    {
      id: 'logs',
      heading: 'Server logs',
      paragraphs: [
        'Our own application error logs contain only the route, the error class and an HTTP status. They never contain URLs, hashes, file names or file contents.',
      ],
    },
    {
      id: 'trackers',
      heading: 'Cookies and trackers',
      paragraphs: [
        'We set no cookies, run no analytics, and load no third-party scripts, fonts or ads.',
      ],
    },
    {
      id: 'third-parties',
      heading: 'Third parties',
      paragraphs: [
        'The two third parties involved are VirusTotal, which supplies the reports, and Vercel, which hosts this site. VirusTotal’s own terms and privacy notice are on its website.',
      ],
      links: [{ label: 'VirusTotal website', href: VERIFIED_EXTERNAL_URLS.virusTotal }],
    },
  ] satisfies readonly LegalSection[],
};
