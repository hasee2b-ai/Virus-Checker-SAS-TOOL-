// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  checkApiProbe,
  checkHomeHtml,
  checkHttpsRedirect,
  checkImages,
  checkJsonLd,
  checkLegalPage,
  checkNoCookie,
  checkRobots,
  checkSitemap,
  checkHeaders,
} from './smoke-checks.mjs';

const ORIGIN = 'https://clearscan.example';
const HTML = `<!doctype html><html><head>
<title>Free file and URL malware checks</title>
<meta name="description" content="Check files and URLs">
<link rel="canonical" href="${ORIGIN}/">
<meta name="robots" content="index, follow">
<meta property="og:image" content="${ORIGIN}/opengraph-image">
<meta name="twitter:image" content="${ORIGIN}/twitter-image">
<script type="application/ld+json">{"@type":"WebApplication"}</script>
<script type="application/ld+json">{"@type":"FAQPage"}</script>
</head><body><h1>Check any file or URL for malware</h1></body></html>`;

function png(width = 1200, height = 630) {
  const bytes = Buffer.alloc(24);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[0] = 0x89;
  bytes[1] = 0x50;
  bytes[2] = 0x4e;
  bytes[3] = 0x47;
  return bytes;
}

const HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=()',
  'cross-origin-opener-policy': 'same-origin',
  'x-frame-options': 'DENY',
};

describe('smoke checks', () => {
  it('checks home structure in both modes', () => {
    expect(checkHomeHtml(HTML, ORIGIN, false).ok).toBe(true);
    expect(checkHomeHtml(HTML.replace('<h1>', '<h1><h1>'), ORIGIN, false).ok).toBe(false);
    expect(checkHomeHtml(HTML, ORIGIN, false).ok).toBe(true);
    const noindex = HTML.replace('content="index, follow"', 'content="noindex, nofollow"');
    expect(checkHomeHtml(noindex, ORIGIN, true).ok).toBe(true);
    expect(checkHomeHtml(HTML, ORIGIN, true).ok).toBe(false);
  });

  it('checks absolute social images and PNG dimensions', () => {
    const image = { contentType: 'image/png', bytes: png() };
    expect(checkImages(HTML, ORIGIN, image).ok).toBe(true);
    expect(
      checkImages(HTML.replace(`${ORIGIN}/opengraph-image`, '/opengraph-image'), ORIGIN, image).ok,
    ).toBe(false);
    expect(checkImages(HTML, ORIGIN, { ...image, contentType: 'text/html' }).ok).toBe(false);
    expect(checkImages(HTML, ORIGIN, { ...image, bytes: Buffer.alloc(24) }).ok).toBe(false);
    expect(checkImages(HTML, ORIGIN, { ...image, bytes: png(600, 300) }).ok).toBe(false);
  });

  it('finds both structured-data types', () => {
    expect(checkJsonLd(HTML).ok).toBe(true);
    expect(checkJsonLd(HTML.replace('FAQPage', 'OtherPage')).ok).toBe(false);
  });

  it('checks legal pages, robots and sitemap', () => {
    expect(checkLegalPage(200, '<h1>Privacy Policy</h1>', 200).ok).toBe(true);
    expect(checkLegalPage(200, '<h1></h1><h1></h1>', 200).ok).toBe(false);
    expect(checkLegalPage(404, 'noindex', 404).ok).toBe(true);
    const robots = `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${ORIGIN}/sitemap.xml\n`;
    expect(checkRobots(robots, ORIGIN, false).ok).toBe(true);
    expect(checkRobots('Disallow: /', ORIGIN, false).ok).toBe(false);
    expect(checkRobots('Disallow: /', ORIGIN, true).ok).toBe(true);
    const sitemap = `<?xml version="1.0"?><urlset><url><loc>${ORIGIN}/</loc></url><url><loc>${ORIGIN}/privacy</loc></url><url><loc>${ORIGIN}/terms</loc></url></urlset>`;
    expect(checkSitemap(sitemap, ORIGIN).ok).toBe(true);
    expect(checkSitemap(sitemap.replace(`${ORIGIN}/terms`, `${ORIGIN}/about`), ORIGIN).ok).toBe(
      false,
    );
  });

  it('checks headers and rejects a missing header and Set-Cookie', () => {
    expect(checkHeaders(HEADERS, '/').ok).toBe(true);
    const without = { ...HEADERS };
    delete without['x-frame-options'];
    expect(checkHeaders(without, '/').ok).toBe(false);
    expect(checkHeaders({ ...HEADERS, 'x-powered-by': 'Next.js' }, '/').ok).toBe(false);
    expect(checkNoCookie(HEADERS).ok).toBe(true);
    expect(checkNoCookie({ ...HEADERS, 'set-cookie': 'a=b' }).ok).toBe(false);
  });

  it('checks API probe responses', () => {
    const body = { error: { code: 'invalid_input', message: 'Invalid file hash.' } };
    expect(checkApiProbe(400, { 'cache-control': 'no-store' }, body, 400).ok).toBe(true);
    expect(checkApiProbe(500, { 'cache-control': 'no-store' }, body, 400).ok).toBe(false);
    expect(checkApiProbe(400, {}, body, 400).ok).toBe(false);
    expect(checkApiProbe(400, { 'cache-control': 'no-store' }, { stack: 'at /app' }, 400).ok).toBe(
      false,
    );
  });

  it('checks the https redirect', () => {
    expect(checkHttpsRedirect(308, `${ORIGIN}/`, ORIGIN).ok).toBe(true);
    expect(checkHttpsRedirect(200, null, ORIGIN).ok).toBe(false);
  });
});
