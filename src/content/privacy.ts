import {
  HASH_MAX_BYTES,
  MAX_RETENTION_SECONDS,
  RATE_LIMITS,
  UPLOAD_MAX_BYTES,
  VERIFIED_EXTERNAL_URLS,
} from '@/lib/constants';
import { formatBytes, formatDurationSeconds } from '@/lib/format';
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

const maxIpWindowSeconds =
  Math.max(...Object.values(RATE_LIMITS).map((rule) => rule.windowMs)) / 1000;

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
        `Results are cached for up to ${formatDurationSeconds(
          MAX_RETENTION_SECONDS,
        )} on our server and, when Redis is configured, in a Redis database hosted by Upstash. A cached record can include the URL or file name you submitted, the file's fingerprints and VirusTotal's report. Cache keys are hashed. Temporary working records (which analysis belongs to which submitted URL or file) are kept for the same maximum. We do not keep your files.`,
      ],
    },
    {
      id: 'ip',
      heading: 'IP addresses and hosting',
      paragraphs: [
        `IP addresses are used only for rate limiting. In server memory they are kept only while that serverless instance stays warm; in Redis they are held as a keyed hash (never the raw address) for up to ${formatDurationSeconds(
          maxIpWindowSeconds,
        )}. Our hosting provider (Vercel) may also log requests, including IP addresses and the address requested (which contains the hash for hash and file lookups).`,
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
        'The third parties involved are VirusTotal, which supplies the reports, Vercel, which hosts this site, and Upstash, which hosts the temporary cache when Redis is configured. VirusTotal’s and Upstash’s own terms and privacy notices are on their websites.',
      ],
      links: [
        { label: 'VirusTotal website', href: VERIFIED_EXTERNAL_URLS.virusTotal },
        { label: 'Upstash website', href: VERIFIED_EXTERNAL_URLS.upstash },
      ],
    },
  ] satisfies readonly LegalSection[],
};
