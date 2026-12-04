/** Pure checks for the live smoke script. No network, no secrets, no dependencies. */

export function result(name, ok, detail = '') {
  return { name, ok, detail };
}

function attr(html, tag, attribute, value) {
  const tagPattern = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
  const attributePattern = new RegExp(`${attribute}\\s*=\\s*["']([^"']*)["']`, 'i');
  for (const match of html.matchAll(tagPattern)) {
    if (new RegExp(`\\b${attribute}\\s*=`, 'i').test(match[0]) === false) {
      continue;
    }
    if (value) {
      const namePattern = new RegExp(`(?:name|property|rel)\\s*=\\s*["']${value}["']`, 'i');
      if (!namePattern.test(match[0])) {
        continue;
      }
    }
    const found = attributePattern.exec(match[0]);
    if (found) {
      return found[1];
    }
  }
  return null;
}

function originOf(value) {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function checkHomeHtml(html, origin, expectNoindex) {
  const h1 = (html.match(/<h1\b/gi) ?? []).length;
  if (h1 !== 1) {
    return result('home structure', false, `h1 count=${String(h1)}`);
  }
  const title = /<title\b[^>]*>([^<]+)<\/title>/i.exec(html)?.[1]?.trim() ?? '';
  if (title === '') {
    return result('home structure', false, 'missing title');
  }
  if (!attr(html, 'meta', 'content', 'description')) {
    return result('home structure', false, 'missing meta description');
  }
  const canonical = attr(html, 'link', 'href', 'canonical') ?? '';
  const canonicalOrigin = originOf(canonical);
  const robots = attr(html, 'meta', 'content', 'robots') ?? '';
  if (expectNoindex) {
    if (!robots.toLowerCase().includes('noindex')) {
      return result('home structure', false, 'expected noindex');
    }
    const note =
      canonicalOrigin && canonicalOrigin !== origin
        ? 'canonical origin differs (expected in noindex mode)'
        : '';
    return result('home structure', true, note || `title=${title}`);
  }
  if (canonicalOrigin !== origin) {
    return result('home structure', false, 'canonical origin mismatch');
  }
  if (!/index/i.test(robots) || !/follow/i.test(robots)) {
    return result('home structure', false, `robots=${robots}`);
  }
  return result('home structure', true, `title=${title}`);
}

export function checkImages(html, origin, image) {
  const og = attr(html, 'meta', 'content', 'og:image');
  const twitter = attr(html, 'meta', 'content', 'twitter:image');
  if (!og || !twitter) {
    return result('social images', false, 'missing og:image or twitter:image');
  }
  if (!og.startsWith('http') || !twitter.startsWith('http')) {
    return result('social images', false, 'relative image URL');
  }
  if (originOf(og) !== origin || originOf(twitter) !== origin) {
    return result('social images', false, 'image origin mismatch');
  }
  if (!image) {
    return result('social images', false, 'image response missing');
  }
  if (!String(image.contentType ?? '').includes('image/png')) {
    return result('social images', false, 'not image/png');
  }
  const bytes = image.bytes;
  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return result('social images', false, 'bad PNG signature');
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width !== 1200 || height !== 630) {
    return result('social images', false, `size=${String(width)}x${String(height)}`);
  }
  return result('social images', true, '1200x630 PNG');
}

export function checkJsonLd(html) {
  const blocks = [
    ...html.matchAll(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  const types = [];
  for (const block of blocks) {
    try {
      const parsed = JSON.parse(block[1]);
      for (const entry of Array.isArray(parsed) ? parsed : [parsed]) {
        if (entry && typeof entry['@type'] === 'string') {
          types.push(entry['@type']);
        }
      }
    } catch {
      // ignore malformed blocks; other blocks may still be valid
    }
  }
  const missing = ['WebApplication', 'FAQPage'].filter((type) => !types.includes(type));
  return missing.length === 0
    ? result('structured data', true, types.join(','))
    : result('structured data', false, `missing ${missing.join(',')}`);
}

export function checkLegalPage(status, html, expectedStatus) {
  if (status !== expectedStatus) {
    return result('legal pages', false, `status=${String(status)}`);
  }
  if (expectedStatus === 200 && (html.match(/<h1\b/gi) ?? []).length !== 1) {
    return result('legal pages', false, 'h1 count');
  }
  if (expectedStatus === 404 && !/noindex/i.test(html)) {
    return result('legal pages', false, '404 not noindex');
  }
  return result('legal pages', true);
}

export function checkRobots(body, origin, expectNoindex) {
  if (expectNoindex) {
    if (!/disallow:\s*\//i.test(body)) {
      return result('robots.txt', false, 'no Disallow: /');
    }
    return result('robots.txt', true, 'sitemap omitted in noindex mode');
  }
  if (!/allow:\s*\//i.test(body) || !/disallow:\s*\/api/i.test(body)) {
    return result('robots.txt', false, 'rules mismatch');
  }
  if (!body.includes(`${origin}/sitemap.xml`)) {
    return result('robots.txt', false, 'sitemap origin mismatch');
  }
  return result('robots.txt', true);
}

export function checkSitemap(body, origin) {
  const urls = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  const expected = ['/', '/privacy', '/terms'].map((path) => `${origin}${path}`);
  if (urls.length !== 3 || expected.some((url) => !urls.includes(url))) {
    return result('sitemap.xml', false, `urls=${String(urls.length)}`);
  }
  return result('sitemap.xml', true, '3 pages');
}

function getHeader(headers, name) {
  if (typeof headers.get === 'function') {
    return headers.get(name);
  }
  const key = Object.keys(headers).find((entry) => entry.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : null;
}

export function checkHeaders(headers, label) {
  const required = {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': /camera=\(\)/,
    'cross-origin-opener-policy': 'same-origin',
    'x-frame-options': 'DENY',
  };
  const csp = String(getHeader(headers, 'content-security-policy') ?? '');
  for (const directive of [
    "default-src 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
  ]) {
    if (!csp.includes(directive)) {
      return result(`headers ${label}`, false, `csp missing ${directive}`);
    }
  }
  for (const [name, expected] of Object.entries(required)) {
    const value = String(getHeader(headers, name) ?? '');
    const ok = expected instanceof RegExp ? expected.test(value) : value === expected;
    if (!ok) {
      return result(`headers ${label}`, false, `${name} missing or wrong`);
    }
  }
  if (getHeader(headers, 'x-powered-by') !== null) {
    return result(`headers ${label}`, false, 'x-powered-by present');
  }
  return result(`headers ${label}`, true);
}

export function checkNoCookie(headers) {
  return getHeader(headers, 'set-cookie') === null
    ? result('no cookies', true)
    : result('no cookies', false, 'Set-Cookie present');
}

export function checkApiProbe(status, headers, body, expectedStatus) {
  if (status !== expectedStatus) {
    return result(`API probe ${String(expectedStatus)}`, false, `status=${String(status)}`);
  }
  if (String(getHeader(headers, 'cache-control') ?? '') !== 'no-store') {
    return result(`API probe ${String(expectedStatus)}`, false, 'cache-control not no-store');
  }
  const text = JSON.stringify(body ?? {});
  if (/stack|\btrace\b|VT_|upstream|at \/|node_modules/i.test(text)) {
    return result(`API probe ${String(expectedStatus)}`, false, 'unsafe body content');
  }
  return result(`API probe ${String(expectedStatus)}`, true);
}

export function checkHttpsRedirect(status, location, httpsOrigin) {
  if (status >= 300 && status < 400 && location && originOf(location) === httpsOrigin) {
    return result('https redirect', true, `status=${String(status)}`);
  }
  return result('https redirect', false, `status=${String(status)}`);
}
