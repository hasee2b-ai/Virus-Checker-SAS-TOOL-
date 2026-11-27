// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8');
const colors: Record<string, string> = {};
for (const match of css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-fA-F]{6})/g)) {
  const name = match[1];
  const value = match[2];
  if (name && value) {
    colors[name] = value;
  }
}

function luminance(hex: string): number {
  const channels = hex
    .replace('#', '')
    .match(/../g)
    ?.map((part) => Number.parseInt(part, 16) / 255)
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  if (!channels || channels.length !== 3) {
    throw new Error(`Unparseable colour token: ${hex}`);
  }
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

function contrast(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function token(name: string): string {
  const value = colors[name];
  expect(value, `Missing --color-${name} token`).toBeDefined();
  return value ?? '';
}

describe('colour token contrast', () => {
  const background = token('background');
  const accent = token('accent');

  it.each(['text', 'muted', 'accent', 'clean', 'suspicious', 'malicious'] as const)(
    '%s text meets 4.5:1 on the background',
    (name) => {
      expect(contrast(token(name), background)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('button text meets 4.5:1 on the accent', () => {
    expect(contrast(token('on-accent'), accent)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['divider', 'accent'] as const)('%s meets 3:1 on the background', (name) => {
    expect(contrast(token(name), background)).toBeGreaterThanOrEqual(3);
  });
});
