import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const html = fs.readFileSync(path.join('.next', 'server', 'app', 'index.html'), 'utf8');
const sources = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((match) => match[1]);
let raw = 0;
let gzipped = 0;
for (const source of sources) {
  const file = path.join('.next', source.replace(/^\/_next\//, ''));
  if (!fs.existsSync(file)) {
    continue;
  }
  const bytes = fs.readFileSync(file);
  raw += bytes.length;
  gzipped += zlib.gzipSync(bytes).length;
}
console.log(`script tags: ${sources.length}`);
console.log(
  `First Load JS for /: ${raw} bytes raw (${(raw / 1024).toFixed(1)} KiB), ${gzipped} bytes gzipped (${(gzipped / 1024).toFixed(1)} KiB)`,
);
