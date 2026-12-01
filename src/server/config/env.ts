import 'server-only';
import { z } from 'zod';

const serverEnvSchema = z.object({
  VT_API_KEY: z.string().trim().min(1),
  SITE_URL: z.string().trim().optional(),
});

export interface ServerEnv {
  readonly VT_API_KEY: string;
  readonly SITE_URL?: string;
}

/**
 * Reads the VirusTotal key on the server only. The value is never logged and
 * never included in an error message or response body.
 */
export function getServerEnv(): ServerEnv {
  if (typeof window !== 'undefined') {
    throw new Error('Server configuration cannot be read from the browser.');
  }

  const parsed = serverEnvSchema.safeParse({ VT_API_KEY: process.env.VT_API_KEY });
  if (!parsed.success) {
    throw new Error('Server configuration is incomplete: VT_API_KEY is missing.');
  }
  return Object.freeze({
    VT_API_KEY: parsed.data.VT_API_KEY,
    SITE_URL: parsed.data.SITE_URL,
  });
}

/** Non-throwing check used at startup; does not reveal the key. */
export function isServerConfigured(): boolean {
  return typeof process.env.VT_API_KEY === 'string' && process.env.VT_API_KEY.trim().length > 0;
}
