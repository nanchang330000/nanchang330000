#!/usr/bin/env node
// Gzip budget gate for the built web client (web/dist must exist).
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'web', 'dist');
if (!existsSync(dist)) {
  console.error('budget-check: web/dist missing, run `npm run build` in web/ first');
  process.exit(1);
}
const limits = {
  totalJsGzip: 5 * 1024 * 1024,
  entryJsGzip: 1.5 * 1024 * 1024,
  firstLoadBytes: 3.0 * 1024 * 1024,
  firstLoadRequests: 80,
};
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}
const files = walk(dist);
const gz = (p) => gzipSync(readFileSync(p), { level: 9 }).length;
let totalJsGzip = 0;
for (const f of files) {
  if (f.endsWith('.js')) totalJsGzip += gz(f);
}
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entryRefs = [...html.matchAll(/(?:src|href)="(?:\/[^"/]+)?\/(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
let entryJsGzip = 0;
let firstLoadBytes = 0;
let firstLoadRequests = 0;
for (const ref of new Set(entryRefs)) {
  const p = join(dist, ref);
  if (!existsSync(p)) continue;
  const bytes = statSync(p).size;
  firstLoadBytes += bytes;
  firstLoadRequests += 1;
  if (ref.endsWith('.js')) entryJsGzip += gz(p);
}
// world manifest + first tiles are fetched after boot; count the manifest.
const manifest = join(root, 'world-build', 'manifest.json');
if (existsSync(manifest)) {
  firstLoadBytes += gz(manifest);
  firstLoadRequests += 1;
}
const rows = [
  ['total js gzip', totalJsGzip, limits.totalJsGzip],
  ['entry js gzip', entryJsGzip, limits.entryJsGzip],
  ['first load bytes (dist entry + manifest)', firstLoadBytes, limits.firstLoadBytes],
  ['first load requests (entry + manifest)', firstLoadRequests, limits.firstLoadRequests],
];
let failed = false;
for (const [name, value, limit] of rows) {
  const ok = value <= limit;
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${value} / ${limit}`);
}
process.exit(failed ? 1 : 0);
