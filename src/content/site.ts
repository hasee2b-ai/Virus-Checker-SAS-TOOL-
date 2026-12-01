export interface NavLink {
  readonly label: string;
  readonly href: string;
}

export const LEGAL_LAST_UPDATED = '2026-12-01';

export interface SiteContent {
  readonly name: string;
  readonly siteName: string;
  readonly defaultTitle: string;
  readonly titleTemplate: string;
  readonly description: string;
  readonly heroHeading: string;
  readonly tagline: string;
  readonly navLinks: readonly NavLink[];
  readonly scanNote: string;
  readonly attribution: { readonly label: string; readonly href: string };
  readonly notAffiliated: string;
  readonly copyright: (year: number) => string;
  readonly contactEmail: string | null;
  readonly vtTermsUrl: string;
  readonly vtPrivacyUrl: string;
}

export const site: SiteContent = {
  name: 'Clearscan',
  siteName: 'Clearscan',
  defaultTitle: 'Free file and URL malware checks',
  titleTemplate: '%s | Clearscan',
  description:
    'Check a file, hash or URL for malware with Clearscan. Reports come from VirusTotal; known files are checked by fingerprint before any upload.',
  heroHeading: 'Check any file or URL for malware',
  tagline:
    'Results come from VirusTotal, which compares what you submit against many security engines.',
  navLinks: [
    { label: 'How it works', href: '#how-it-works' },
    { label: 'FAQ', href: '#faq' },
  ],
  scanNote:
    'Looking up a hash or checking a file sends only its fingerprint to VirusTotal. Uploaded files and submitted URLs are shared with VirusTotal and its security partners.',
  attribution: { label: 'Powered by VirusTotal', href: 'https://www.virustotal.com' },
  notAffiliated: 'Not affiliated with VirusTotal.',
  copyright: (year) => `© ${String(year)} Clearscan`,
  contactEmail: null,
  vtTermsUrl: 'https://cloud.google.com/terms/secops',
  vtPrivacyUrl: 'https://cloud.google.com/terms/secops/privacy-notice',
};
