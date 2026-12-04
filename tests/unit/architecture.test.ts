// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function listFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) {
    return [];
  }
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

const sourceRoot = path.join(process.cwd(), 'src');

describe('layer boundaries', () => {
  it('keeps API route handlers free of client, cache and limiter implementations', () => {
    const routes = listFiles(path.join(sourceRoot, 'app', 'api')).filter((file) =>
      file.endsWith('route.ts'),
    );
    expect(routes.length).toBeGreaterThan(0);
    for (const file of routes) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source).not.toMatch(/@\/server\/clients/);
      expect(source).not.toMatch(/@\/server\/cache/);
      expect(source).not.toMatch(/@\/server\/rate-limit/);
      expect(source).not.toMatch(/InMemory/);
    }
  });

  it('keeps presentational and feature UI out of the server layer', () => {
    const uiFiles = [
      ...listFiles(path.join(sourceRoot, 'components')),
      ...listFiles(path.join(sourceRoot, 'features')),
    ].filter((file) => file.endsWith('.ts') || file.endsWith('.tsx'));
    for (const file of uiFiles) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/@\/server\//);
    }
  });

  it('keeps lib and features free of server and Node-only imports', () => {
    const clientFiles = [
      ...listFiles(path.join(sourceRoot, 'lib')),
      ...listFiles(path.join(sourceRoot, 'features')),
    ].filter((file) => /\.(ts|tsx)$/.test(file));
    expect(clientFiles.length).toBeGreaterThan(0);

    for (const file of clientFiles) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/from ['"]@\/server\//);
      expect(source, file).not.toMatch(/from ['"]node:/);
      expect(source, file).not.toMatch(/from ['"]server-only['"]/);
    }
  });

  it('keeps Redis adapters behind the server layer', () => {
    const serverRoot = path.join(sourceRoot, 'server');
    const compositionRoot = path.join(sourceRoot, 'server', 'container.ts');
    for (const file of listFiles(sourceRoot)) {
      if (!/\.(ts|tsx)$/.test(file)) {
        continue;
      }
      const source = fs.readFileSync(file, 'utf8');
      if (!file.startsWith(serverRoot)) {
        expect(source, file).not.toMatch(/from ['"][^'"]*server\/redis/);
      }
      if (file !== compositionRoot && !file.startsWith(path.join(serverRoot, 'redis'))) {
        expect(source, file).not.toMatch(
          /new (RedisClient|UpstashCacheStore|UpstashRateLimiter|RedisCooldownStore|ResilientCacheStore|ResilientRateLimiter|SharedCooldownStore)\b/,
        );
      }
    }
  });

  it('marks the validated env module as server-only', () => {
    const source = fs.readFileSync(path.join(sourceRoot, 'server', 'config', 'env.ts'), 'utf8');
    expect(source).toContain("import 'server-only'");
  });

  it('marks every Redis adapter as server-only', () => {
    const files = listFiles(path.join(sourceRoot, 'server', 'redis')).filter((file) =>
      /\.(ts|tsx)$/.test(file),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(fs.readFileSync(file, 'utf8'), file).toContain("import 'server-only'");
    }
  });

  it('keeps the service independent of the concrete VT client', () => {
    const service = fs.readFileSync(
      path.join(sourceRoot, 'server', 'services', 'scan-service.ts'),
      'utf8',
    );
    expect(service).not.toMatch(/VirusTotalClient|InMemoryCacheStore|InMemoryRateLimiter/);
  });
});
