// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = process.cwd();
const plantedDummy = 'dummy-secret-value-0123456789abcdef0123456789abcdef';

const alwaysSkipped = new Set(['node_modules', '.git']);
const generatedNames = new Set(['package-lock.json', 'tsconfig.tsbuildinfo']);

function walk(directory: string, skipNext = true): string[] {
  if (!fs.existsSync(directory)) {
    return [];
  }
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (alwaysSkipped.has(entry.name) || generatedNames.has(entry.name)) {
      return [];
    }
    if (skipNext && entry.name === '.next') {
      return [];
    }
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(full, skipNext) : [full];
  });
}

function readText(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function relative(file: string): string {
  return path.relative(repo, file).replace(/\\/g, '/');
}

/** Only file names are ever reported; line contents are never included. */
function violationMessage(label: string, files: readonly string[]): string {
  return `Secret guard failed (${label}): ${files.map(relative).join(', ')}`;
}

const assignmentPattern = new RegExp('(KEY|SECRET|TOKEN|PASSWORD)\\s*=\\s*[A-Za-z0-9+/_-]{32,}');

describe('secrets guard', () => {
  it('has an empty value for every sensitive variable in .env.example', () => {
    const example = path.join(repo, '.env.example');
    const offenders: string[] = [];
    const suspiciousStrings: string[] = [];

    for (const line of readText(example).split(/\r?\n/)) {
      const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
      const name = assignment?.[1] ?? '';
      const value = assignment?.[2]?.trim() ?? '';
      if (/(KEY|SECRET|TOKEN|PASSWORD)/.test(name) && value !== '') {
        offenders.push(example);
      }
      if (/(?:[A-Fa-f0-9]{32,}|[A-Za-z0-9+/_-]{40,})/.test(line)) {
        suspiciousStrings.push(example);
      }
    }

    expect(offenders).toEqual([]);
    expect(suspiciousStrings).toEqual([]);
  });

  it('finds no secret-looking assignment in repository files', () => {
    const offenders = walk(repo)
      .filter((file) => path.basename(file) !== '.env.local')
      .filter((file) => assignmentPattern.test(readText(file)));

    expect(violationMessage('assignment', offenders)).toBe('Secret guard failed (assignment): ');
    expect(offenders).toEqual([]);
  });

  it('keeps the real VT_API_KEY value out of every other file', () => {
    const local = path.join(repo, '.env.local');
    if (!fs.existsSync(local)) {
      console.info('SKIP: .env.local does not exist; no runtime key to check.');
      return;
    }

    const match = /^VT_API_KEY=(.*)$/m.exec(readText(local));
    const key = match?.[1]?.trim() ?? '';
    if (key.length <= 16) {
      console.info('SKIP: .env.local has no VT_API_KEY longer than 16 characters.');
      return;
    }

    const keyBytes = Buffer.from(key);
    const offenders = walk(repo, false)
      .filter((file) => file !== local)
      .filter((file) => fs.readFileSync(file).includes(keyBytes));

    expect(violationMessage('runtime key', offenders)).toBe('Secret guard failed (runtime key): ');
    expect(offenders).toEqual([]);
  }, 20_000);

  it('failure messages contain file names only, never the planted dummy value', () => {
    const message = violationMessage('dummy', ['.env.example', 'tests/unit/example.test.ts']);
    expect(message).toContain('.env.example');
    expect(message).not.toContain(plantedDummy);
    expect(message).not.toContain('=' + plantedDummy);
    expect(message).not.toContain('\n');
  });
});
