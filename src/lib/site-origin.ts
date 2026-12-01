export interface SiteOriginEnv {
  readonly [key: string]: string | undefined;
  readonly SITE_URL?: string;
  readonly VERCEL_PROJECT_PRODUCTION_URL?: string;
  readonly VERCEL_ENV?: string;
}

function validOrigin(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.pathname !== '/' ||
      url.search !== '' ||
      url.hash !== ''
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/** Never throws and never reveals the value of an invalid SITE_URL. */
export function resolveSiteOrigin(env: SiteOriginEnv): string {
  const configured = env.SITE_URL?.trim() ?? '';
  if (configured !== '') {
    const origin = validOrigin(configured);
    if (origin) {
      return origin;
    }
    console.warn('SITE_URL is not a valid http(s) origin; ignoring it.');
  }

  const vercelHost = env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ?? '';
  if (vercelHost !== '') {
    const origin = validOrigin(`https://${vercelHost.replace(/\/+$/, '')}`);
    if (origin) {
      return origin;
    }
  }

  return 'http://localhost:3000';
}

/** Only the production deployment may be indexed. */
export function isIndexable(env: SiteOriginEnv): boolean {
  return env.VERCEL_ENV === 'production';
}
