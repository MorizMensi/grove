// Checks the built package (run after `ng build renderer`):
// - grovemd-renderer/doclang loads and converts in plain Node, with no Angular in it;
// - renderer.css defines exactly the --grovemd-* variables the component styles read,
//   and Grove's own mapping covers all of them.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const project = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(project, '../../dist/grovemd-renderer');
const pkg = JSON.parse(readFileSync(join(dist, 'package.json'), 'utf8'));

function checkDoclang() {
  const entry = pkg.exports?.['./doclang']?.default;
  assert.ok(entry, 'package.json exports ./doclang');
  const file = join(dist, entry);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /@angular\//, 'grovemd-renderer/doclang imports no Angular');
  return import(pathToFileURL(file).href);
}

// Peers cover the Angular majors the package has been checked with; widen per major after checking it.
for (const peer of ['@angular/common', '@angular/core', '@angular/platform-browser']) {
  assert.equal(pkg.peerDependencies?.[peer], '>=19.2.0 <23', `${peer} peer range`);
}

const doclang = await checkDoclang();
const doc = await doclang.markdownToDocLang('# Title\n\nSee [x](javascript:alert(1)).');
assert.equal(doc.children[0].type, 'h');
assert.equal(doc.children[0].id, 'title');
assert.ok(!JSON.stringify(doc).includes('javascript:'), 'unsafe link dropped');
assert.equal(doclang.isSafeUrl('javascript:alert(1)'), false);
assert.equal(doclang.resolveRelative(['a'], '../../x'), null);
function cssVariables(text, pattern) {
  return new Set([...text.matchAll(pattern)].map(m => m[1]));
}

function scssSources(dir) {
  return readdirSync(dir, { recursive: true })
    .filter(f => f.endsWith('.scss'))
    .map(f => readFileSync(join(dir, f), 'utf8'))
    .join('\n');
}

function checkCssContract() {
  const read = cssVariables(scssSources(join(project, 'editor/src')), /var\((--grovemd-[a-z0-9-]+)/g);
  const defined = cssVariables(readFileSync(join(dist, 'renderer.css'), 'utf8'), /^\s*(--grovemd-[a-z0-9-]+)\s*:/gm);
  const missing = [...read].filter(v => !defined.has(v));
  const unused = [...defined].filter(v => !read.has(v));
  assert.deepEqual({ missing, unused }, { missing: [], unused: [] }, 'renderer.css defines exactly what the styles read');
  const grove = cssVariables(readFileSync(join(project, '../../src/styles/_grovemd.scss'), 'utf8'), /(--grovemd-[a-z0-9-]+)\s*:/g);
  assert.deepEqual([...read].filter(v => !grove.has(v)), [], "Grove's _grovemd.scss maps every variable");
  return read.size;
}

const variables = checkCssContract();
console.log(`grovemd-renderer package checks passed (${variables} CSS variables)`);
