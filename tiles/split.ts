// Splits a PMTiles archive into equal parts for Cloudflare static assets (25 MiB per file,
// 20,000 files per Worker on the free plan). The Mini App reads the parts it needs and slices
// them, so the archive never needs range requests (static assets do not answer them).
//   node tiles/split.ts <archive.pmtiles> <out dir> <build name>
import { closeSync, mkdirSync, openSync, readSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAX_FILES = 18_000; // leaves room for the manifest and future builds side by side
const MIN_PART = 256 * 1024;
const [archive, outDir, build] = process.argv.slice(2);
if (!archive || !outDir || !build) {
  console.error('Usage: node tiles/split.ts <archive.pmtiles> <out dir> <build name>');
  process.exit(2);
}

const size = statSync(archive).size;
const step = 64 * 1024;
const partSize = Math.max(MIN_PART, Math.ceil(size / MAX_FILES / step) * step);
const parts = Math.ceil(size / partSize);
if (partSize > 25 * 1024 * 1024) throw new Error('Archive too large for static assets');

const dir = join(outDir, build);
mkdirSync(dir, { recursive: true });
const fd = openSync(archive, 'r');
const buf = Buffer.alloc(partSize);
for (let i = 0; i < parts; i++) {
  const n = readSync(fd, buf, 0, partSize, i * partSize);
  writeFileSync(join(dir, `${i}.bin`), buf.subarray(0, n));
}
closeSync(fd);

const manifest = { build, size, partSize, parts };
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
writeFileSync(join(outDir, 'latest.json'), JSON.stringify(manifest));
// Parts never change (a new build gets a new folder); latest.json is checked again after an hour.
writeFileSync(
  join(outDir, '_headers'),
  ['/*', '  Access-Control-Allow-Origin: *', '', `/${build}/*`, '  Cache-Control: public, max-age=31536000, immutable', '',
    '/latest.json', '  Cache-Control: public, max-age=3600', ''].join('\n'),
);
console.log(JSON.stringify(manifest));
