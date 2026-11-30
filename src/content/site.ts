export interface NavLink {
  readonly label: string;
  readonly href: string;
}

export interface SiteContent {
  readonly name: string;
  readonly heroHeading: string;
  readonly tagline: string;
  readonly navLinks: readonly NavLink[];
  readonly scanNote: string;
  readonly attribution: { readonly label: string; readonly href: string };
  readonly notAffiliated: string;
  readonly copyright: (year: number) => string;
}

export const site: SiteContent = {
  name: 'Clearscan',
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
};
