import 'server-only';
import { createHash } from 'node:crypto';

export type RedisEnvironment = 'prod' | 'preview' | 'local';

/** The deployment tier is injected; this module never reads process.env. */
export function redisEnvironment(vercelEnv: string | undefined): RedisEnvironment {
  if (vercelEnv === 'production') {
    return 'prod';
  }
  if (vercelEnv === 'preview') {
    return 'preview';
  }
  return 'local';
}

function sha256hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * Logical keys can contain submitted URLs, hashes or file names, so only their
 * SHA-256 digest is ever sent to Redis.
 */
export function redisKey(namespace: string, logicalKey: string, env: RedisEnvironment): string {
  return `cs:v1:${env}:${namespace}:${sha256hex(logicalKey)}`;
}

/**
 * The VirusTotal budget and its cooldown protect one upstream key across all
 * deployments, so these fixed names deliberately omit the env segment.
 */
export function budgetKey(logicalKey: string): string {
  return `cs:v1:budget:${sha256hex(logicalKey)}`;
}
