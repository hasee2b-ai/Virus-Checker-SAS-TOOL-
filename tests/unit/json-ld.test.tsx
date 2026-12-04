import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Home from '@/app/page';
import { buildFaq, faqItems } from '@/content/faq';
import { site } from '@/content/site';
import { faqPageSchema, webApplicationSchema } from '@/lib/structured-data';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('structured data', () => {
  it('emits WebApplication and FAQPage from the same source as the visible FAQ', () => {
    vi.stubEnv('SITE_URL', 'https://clearscan.example');
    const { container } = render(<Home />);
    const scripts = [...container.querySelectorAll('script[type="application/ld+json"]')];
    expect(scripts).toHaveLength(2);

    const parsed = scripts.map((script) => JSON.parse(script.textContent));
    expect(parsed[0]).toMatchObject({
      '@type': 'WebApplication',
      name: 'Clearscan',
      url: 'https://clearscan.example',
      applicationCategory: 'SecurityApplication',
      operatingSystem: 'Any',
      offers: { price: '0', priceCurrency: 'USD' },
    });
    expect(parsed[1]).toMatchObject({ '@type': 'FAQPage' });
    const entities = parsed[1].mainEntity;
    expect(entities).toHaveLength(faqItems.length);
    expect(entities[0].name).toBe(faqItems[0]?.question);
    expect(entities[0].acceptedAnswer.text).toBe(faqItems[0]?.answer);

    for (const script of scripts) {
      expect(script.textContent).not.toContain('</script');
      expect(script.textContent).not.toContain('<');
      expect(script.textContent).not.toContain('aggregateRating');
      expect(script.textContent).not.toContain('review');
    }
  });

  it.each([true, false])(
    'FAQPage JSON-LD matches the visible FAQ (redis=%s)',
    (redisConfigured) => {
      vi.stubEnv('UPSTASH_REDIS_REST_URL', redisConfigured ? 'https://redis.invalid' : '');
      vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', redisConfigured ? 'test-token' : '');
      vi.stubEnv('KV_REST_API_URL', '');
      vi.stubEnv('KV_REST_API_TOKEN', '');
      const expected = buildFaq({ redisConfigured });
      const { container } = render(<Home />);
      const scripts = [...container.querySelectorAll('script[type="application/ld+json"]')];
      const schema = JSON.parse(scripts[1]?.textContent ?? '{}');
      expect(schema.mainEntity).toEqual(
        expected.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      );
      for (const item of expected) {
        expect(container).toHaveTextContent(item.question);
      }
    },
  );

  it('escapes < characters in generated JSON', () => {
    const value = { name: 'a < b' };
    const escaped = JSON.stringify(value).replace(/</g, '\\u003c');
    expect(escaped).not.toContain('<');
    expect(JSON.parse(escaped)).toEqual(value);
  });

  it('describes the site without invented fields', () => {
    expect(webApplicationSchema('https://x').description).toBe(site.description);
    expect(
      faqPageSchema(faqItems).mainEntity.every(
        (item) => typeof item.acceptedAnswer.text === 'string',
      ),
    ).toBe(true);
  });
});
