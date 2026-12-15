import fs from 'node:fs/promises';
const registry = new URL(process.argv[2]);
if (!['http:', 'https:'].includes(registry.protocol) || registry.username || registry.password || registry.search || registry.hash) throw new Error('Specify an HTTP(S) registry URL without credentials/query. Configure authentication in your local npm config.');
const base = registry.href.replace(/\/$/, '');
const file = 'package-lock.json';
const lock = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
let count = 0;
for (const pkg of Object.values(lock.packages ?? {})) {
  if (!pkg.resolved) continue;
  const url = new URL(pkg.resolved);
  if (url.hostname === 'registry.npmjs.org') { pkg.resolved = base + url.pathname; count++; }
  else if (!pkg.resolved.startsWith(base + '/')) throw new Error('Lockfile contains another registry. Review it before installing: ' + url.host);
}
await fs.writeFile(file, JSON.stringify(lock, null, 2) + '\n');
console.log(`Prepared ${count} package URLs for the internal registry; integrity hashes retained.`);
