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
  result,
} from './lib/smoke-checks.mjs';

const TIMEOUT_MS = 8000;
const args = process.argv.slice(2);
const target = args.find((arg) => !arg.startsWith('--'));
const expectNoindex = args.includes('--expect-noindex');

if (!target) {
  console.error('Usage: npm run smoke:live -- https://example.vercel.app [--expect-noindex]');
  process.exit(1);
}

let origin;
try {
  origin = new URL(target).origin;
} catch {
  console.error('The target must be an absolute http(s) URL.');
  process.exit(1);
}

const checks = [];
const seenCookies = [];

async function request(path, init = {}) {
  const response = await fetch(`${origin}${path}`, {
    ...init,
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.headers.get('set-cookie') !== null) {
    seenCookies.push(path);
  }
  return response;
}

function report(entry) {
  checks.push(entry);
  console.log(
    `${entry.ok ? 'PASS' : 'FAIL'} ${entry.name}${entry.detail ? ` — ${entry.detail}` : ''}`,
  );
}

async function run() {
  const home = await request('/');
  const html = await home.text();
  report(result('home status', home.status === 200, `status=${String(home.status)}`));
  report(checkHomeHtml(html, origin, expectNoindex));
  report(checkHeaders(home.headers, '/'));

  const og = /<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1];
  const image = og ? await request(new URL(og).pathname) : null;
  report(
    checkImages(
      html,
      origin,
      image
        ? {
            contentType: image.headers.get('content-type'),
            bytes: Buffer.from(await image.arrayBuffer()),
          }
        : null,
    ),
  );
  report(checkJsonLd(html));
  if (!expectNoindex) {
    report(checkNoCookie(home.headers));
  }

  const privacy = await request('/privacy');
  const privacyHtml = await privacy.text();
  report(checkLegalPage(privacy.status, privacyHtml, 200));
  report(checkHeaders(privacy.headers, '/privacy'));
  const terms = await request('/terms');
  report(checkLegalPage(terms.status, await terms.text(), 200));
  const missing = await request('/no-such-page');
  const missingHtml = await missing.text();
  report(checkLegalPage(missing.status, missingHtml, 404));
  report(checkHeaders(missing.headers, '404'));

  const robots = await request('/robots.txt');
  report(checkRobots(await robots.text(), origin, expectNoindex));
  const sitemap = await request('/sitemap.xml');
  report(checkSitemap(await sitemap.text(), origin));

  const badHash = await request('/api/files/not-a-hash');
  report(checkApiProbe(badHash.status, badHash.headers, await badHash.json(), 400));
  report(checkHeaders(badHash.headers, 'api'));
  const wrongType = await request('/api/files', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  report(checkApiProbe(wrongType.status, wrongType.headers, await wrongType.json(), 415));
  const badJson = await request('/api/urls', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{not json',
  });
  report(checkApiProbe(badJson.status, badJson.headers, await badJson.json(), 400));

  report(
    seenCookies.length === 0
      ? result('no cookies across run', true)
      : result('no cookies across run', false, `paths=${String(seenCookies.length)}`),
  );

  if (origin.startsWith('https://')) {
    const httpOrigin = origin.replace(/^https:/, 'http:');
    const redirect = await fetch(httpOrigin, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    report(checkHttpsRedirect(redirect.status, redirect.headers.get('location'), origin));
  }

  const failed = checks.filter((entry) => !entry.ok).length;
  console.log(`Summary: ${String(checks.length - failed)} passed, ${String(failed)} failed`);
  process.exitCode = failed === 0 ? 0 : 1;
}

run().catch((error) => {
  console.error(`smoke check aborted: ${error instanceof Error ? error.name : 'unknown'}`);
  process.exitCode = 1;
});
