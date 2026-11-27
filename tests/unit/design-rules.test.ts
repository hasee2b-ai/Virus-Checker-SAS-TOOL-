// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const roots = ['src/app', 'src/components', 'src/features', 'src/content'];

function listFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) {
    return [];
  }
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

/** Allows the legal symbols ©, ® and ™; still catches pictographic emoji. */
export const emojiRule =
  /(?![\u00a9\u00ae\u2122])[\p{Emoji_Presentation}\p{Extended_Pictographic}]/u;

const forbidden: ReadonlyArray<readonly [string, RegExp]> = [
  ['shadow', /shadow-(?!none)/],
  ['gradient', /bg-gradient|bg-linear|bg-radial|bg-conic/],
  ['blur', /backdrop-blur/],
  ['large radius', /rounded-(xl|2xl|3xl|full|lg|md)/],
  ['emoji', emojiRule],
];

describe('design rules', () => {
  const files = roots
    .flatMap((root) => listFiles(path.join(process.cwd(), root)))
    .filter((file) => /\.(ts|tsx|css)$/.test(file));

  it('finds the source files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('emoji rule allows legal symbols but catches real emoji', () => {
    expect(emojiRule.test('Copyright © 2026')).toBe(false);
    expect(emojiRule.test('Brand ® and trademark ™')).toBe(false);
    expect(emojiRule.test('(c) (r) TM')).toBe(false);
    expect(emojiRule.test('A smiling face: \u{1f642}')).toBe(true);
  });

  it('contains no banned ornament', () => {
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        if (line.includes('design-rules-allow')) {
          return;
        }
        for (const [name, pattern] of forbidden) {
          if (pattern.test(line)) {
            expect.fail(`${file}:${String(index + 1)} contains ${name}: ${line.trim()}`);
          }
        }
      });
    }
  });
});
