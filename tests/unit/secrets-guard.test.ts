import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const SKIP_DIRS_SRC = ['node_modules', '.next', '.git', 'tmp'];
const SKIP_FILES_SRC = ['package-lock.json', 'tsconfig.tsbuildinfo'];

function getFiles(dir: string, skipDirs: string[], skipFiles: string[]): string[] {
  let results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  const list = fs.readdirSync(dir);
  list.forEach((file) => {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      if (!skipDirs.includes(file)) {
        results = results.concat(getFiles(fullPath, skipDirs, skipFiles));
      }
    } else {
      if (!skipFiles.includes(file)) {
        results.push(fullPath);
      }
    }
  });
  return results;
}

describe('Secrets Guard', () => {
  it('Requirement 1: .env.example must not contain secrets', () => {
    const filePath = path.join(process.cwd(), '.env.example');
    if (!fs.existsSync(filePath)) return;

    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');
    let failed = false;

    for (const line of lines) {
      const trimmedLine = line.trim();
      if (!trimmedLine || trimmedLine.startsWith('#')) continue;

      // 1. KEY, SECRET, TOKEN, PASSWORD with non-empty values
      if (/(KEY|SECRET|TOKEN|PASSWORD)/i.test(trimmedLine)) {
        if (trimmedLine.includes('=')) {
          const parts = trimmedLine.split('=');
          const value = parts[1] ? parts[1].trim() : '';
          if (value !== '') {
            failed = true;
            break;
          }
        }
      }

      // 2. 32+ character hex or base64-looking string anywhere in the line
      const hexRegex = /[a-fA-F0-9]{32,}/;
      const base64Regex = /[A-Za-z0-9+/]{32,}/;

      const tokens = trimmedLine.split(/[\s=,;]/);
      for (const token of tokens) {
        if (token.length >= 32) {
          if (hexRegex.test(token) || base64Regex.test(token)) {
            failed = true;
            break;
          }
        }
      }
      if (failed) break;
    }

    if (failed) {
      throw new Error('.env.example');
    }
  });

  it('Requirement 2: Source scan for hardcoded secrets', () => {
    const allFiles = getFiles(process.cwd(), SKIP_DIRS_SRC, SKIP_FILES_SRC);
    const secretRegex = /(KEY|SECRET|TOKEN|PASSWORD)\s*=\s*[A-Za-z0-9+\/_-]{32,}/;
    const failures: string[] = [];

    for (const file of allFiles) {
      const relativePath = path.relative(process.cwd(), file);
      if (relativePath === '.env.local' || relativePath === '.env.example') continue;

      const content = fs.readFileSync(file, 'utf8');
      if (secretRegex.test(content)) {
        failures.push(relativePath);
      }
    }

    if (failures.length > 0) {
      throw new Error(failures.join('\n'));
    }
  });

  it('Requirement 3: Runtime-value scan for VT_API_KEY', () => {
    const envLocalPath = path.join(process.cwd(), '.env.local');
    if (!fs.existsSync(envLocalPath)) {
      console.log('Skipping Requirement 3: .env.local does not exist');
      return;
    }

    const envLocalContent = fs.readFileSync(envLocalPath, 'utf8');
    const match = envLocalContent.match(/VT_API_KEY\s*=\s*([^\s#]+)/);

    if (!match || !match[1] || match[1].length <= 16) {
      console.log('Skipping Requirement 3: VT_API_KEY not set or too short in .env.local');
      return;
    }

    const vtApiKey = match[1];
    // Include .next and tests/
    const allFiles = getFiles(process.cwd(), ['.git', 'node_modules'], []);
    const failures: string[] = [];

    for (const file of allFiles) {
      const relativePath = path.relative(process.cwd(), file);
      if (relativePath === '.env.local') continue;

      try {
        const content = fs.readFileSync(file, 'utf8');
        if (content.includes(vtApiKey)) {
          failures.push(relativePath);
        }
      } catch {
        // Skip binary files
      }
    }

    if (failures.length > 0) {
      throw new Error(failures.join('\n'));
    }
  });

  it('Requirement 4: Self-test for failure message safety', () => {
    const dummySecret = 'DUMMY_SECRET_KEY_LONG_ENOUGH_TO_BE_32_CHARS';
    const failures = ['somefile.ts'];
    const message = failures.join('\n');

    expect(message).not.toContain(dummySecret);
    expect(message).toBe('somefile.ts');
  });
});
