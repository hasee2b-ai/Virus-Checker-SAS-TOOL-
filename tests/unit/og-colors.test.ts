import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OG_COLORS } from '@/lib/og-colors';

const css = fs.readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8');

function token(name: string): string {
  const match = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!match?.[1]) {
    throw new Error(`Missing --color-${name}`);
  }
  return match[1];
}

describe('OG_COLORS', () => {
  it.each([
    ['background', OG_COLORS.background],
    ['text', OG_COLORS.text],
    ['accent', OG_COLORS.accent],
  ])('matches --color-%s', (name, value) => {
    expect(value).toBe(token(name));
  });
});
