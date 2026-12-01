export interface SecurityHeader {
  readonly key: string;
  readonly value: string;
}

const PRODUCTION_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

/** Pure, testable header list. Vercel supplies HSTS; we supply no nonce. */
export function buildSecurityHeaders({
  isProduction,
}: {
  readonly isProduction: boolean;
}): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
  ];
  if (isProduction) {
    headers.unshift({ key: 'Content-Security-Policy', value: PRODUCTION_CSP });
  }
  return headers;
}
