import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, normalize } from 'node:path';

// The deployed site is public/ as its root with src/ copied next to it (site/src, see publish.yml).
// Locally the dev server clamps ".." at the root, so a wrong "../../src" works there and 404s in production,
// which leaves the game page on "Loading..." forever. Check every relative import against the deployed layout.
const root = new URL('..', import.meta.url).pathname;
const pub = join(root, 'public');
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (n === 'node_modules' || n === 'data') return [];
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : [];
});
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"?]+\.js)\1/g;

test('every relative import in public/ resolves on the deployed site', () => {
  const bad = [];
  for (const file of walk(pub)) {
    const dir = dirname(relative(pub, file)); // folder on the site
    for (const [, , spec] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const target = normalize(join(dir, spec)); // path on the site
      const real = target.startsWith('src/') ? join(root, target) : join(pub, target);
      if (target.startsWith('..') || !existsSync(real)) bad.push(`${relative(root, file)} imports ${spec} -> ${target}`);
    }
  }
  assert.deepEqual(bad, []);
});
