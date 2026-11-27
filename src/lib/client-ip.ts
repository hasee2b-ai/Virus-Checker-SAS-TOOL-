/**
 * Client IP for per-visitor throttling. Only trustworthy when deployed behind
 * Vercel's proxy, which sets these headers; otherwise they can be spoofed.
 */
export function getClientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) {
    return forwarded;
  }
  const real = headers.get('x-real-ip')?.trim();
  if (real) {
    return real;
  }
  return 'ip:unknown';
}
