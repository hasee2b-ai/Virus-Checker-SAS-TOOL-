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

export interface ContentFlags {
  readonly redisConfigured: boolean;
}

const maxIpWindowSeconds =
  Math.max(...Object.values(RATE_LIMITS).map((rule) => rule.windowMs)) / 1000;

/** Public policy text is built from the deployment's real configuration. */
export function buildPrivacy({ redisConfigured }: ContentFlags) {
  const retention = redisConfigured
    ? `Results are cached for up to ${formatDurationSeconds(
        MAX_RETENTION_SECONDS,
      )} on our server and in a Redis database hosted by Upstash.`
    : `Results are cached for up to ${formatDurationSeconds(
        MAX_RETENTION_SECONDS,
      )} on our server only.`;
  const ip = redisConfigured
    ? `IP addresses are used only for rate limiting. They are held in Redis as a keyed hash (never the raw address) for up to ${formatDurationSeconds(
        maxIpWindowSeconds,
      )}. If Redis is temporarily unavailable, they are held in server memory only while that serverless instance stays warm.`
    : 'IP addresses are used only for rate limiting and are held in server memory while the serverless instance stays warm.';

  return {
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
          `${retention} A cached record can include the URL or file name you submitted, the file's fingerprints and VirusTotal's report. Cache keys are hashed. Cached values remain readable to the storage operator. Expired memory entries are removed lazily when accessed or evicted, and may remain in a warm process until then. Temporary working records (which analysis belongs to which submitted URL or file) are kept for the same maximum. We do not keep your files.`,
        ],
      },
      {
        id: 'ip',
        heading: 'IP addresses and hosting',
        paragraphs: [
          `${ip} Our hosting provider (Vercel) may also log requests, including IP addresses and the address requested (which contains the hash for hash and file lookups).`,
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
          redisConfigured
            ? 'The third parties involved are VirusTotal, which supplies the reports, Vercel, which hosts this site, and Upstash, which hosts the temporary cache. VirusTotal’s and Upstash’s own terms and privacy notices are on their websites.'
            : 'The third parties involved are VirusTotal, which supplies the reports, and Vercel, which hosts this site. VirusTotal’s own terms and privacy notice are on its website.',
        ],
        links: redisConfigured
          ? [
              { label: 'VirusTotal website', href: VERIFIED_EXTERNAL_URLS.virusTotal },
              { label: 'Upstash website', href: VERIFIED_EXTERNAL_URLS.upstash },
            ]
          : [{ label: 'VirusTotal website', href: VERIFIED_EXTERNAL_URLS.virusTotal }],
      },
    ] satisfies readonly LegalSection[],
  };
}

/** Default for tests and non-rendering consumers; pages use the real flag. */
export const privacy = buildPrivacy({ redisConfigured: true });
