// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_RETENTION_SECONDS, RATE_LIMITS } from '@/lib/constants';
import { formatDurationSeconds } from '@/lib/format';
import { buildFaq } from '@/content/faq';
import { buildPrivacy } from '@/content/privacy';

const contentDir = path.join(process.cwd(), 'src', 'content');

function allContent(): string {
  return fs
    .readdirSync(contentDir)
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .map((file) => fs.readFileSync(path.join(contentDir, file), 'utf8'))
    .join('\n');
}

describe('configuration-driven content', () => {
  it('never uses developer-only conditional wording', () => {
    expect(allContent().toLowerCase()).not.toContain('when redis is configured');
  });

  it('uses plain, configuration-specific privacy sentences', () => {
    const withRedis = buildPrivacy({ redisConfigured: true });
    const without = buildPrivacy({ redisConfigured: false });
    const text = (value: typeof withRedis): string =>
      value.sections.map((section) => section.paragraphs.join(' ')).join(' ');

    expect(text(withRedis)).toContain('in a Redis database hosted by Upstash');
    expect(text(withRedis)).toContain('held in Redis as a keyed hash');
    expect(text(withRedis)).toContain(
      'If Redis is temporarily unavailable, they are held in server memory only while that serverless instance stays warm.',
    );
    expect(text(without)).not.toContain('Upstash');
    expect(text(without)).not.toContain('Redis');
    expect(text(without)).toContain('on our server only.');
    expect(text(without)).toContain(
      'held in server memory while the serverless instance stays warm',
    );
    expect(text(withRedis)).toContain(formatDurationSeconds(MAX_RETENTION_SECONDS));
    expect(text(without)).toContain(formatDurationSeconds(MAX_RETENTION_SECONDS));
    const window = formatDurationSeconds(
      Math.max(...Object.values(RATE_LIMITS).map((rule) => rule.windowMs)) / 1000,
    );
    expect(text(withRedis)).toContain(window);
  });

  it('keeps the visible FAQ and its builder in step for both configurations', () => {
    for (const redisConfigured of [true, false]) {
      const faq = buildFaq({ redisConfigured });
      const data = faq.find((item) => item.id === 'data');
      expect(data?.answer.includes('Upstash')).toBe(redisConfigured);
      expect(data?.answer).toContain('Results are cached briefly');
    }
  });
});
