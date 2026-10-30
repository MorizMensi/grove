// Checks the built package (run after `ng build renderer`):
// grovemd-renderer/doclang loads and converts in plain Node, with no Angular in it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '../../../dist/grovemd-renderer');
const pkg = JSON.parse(readFileSync(join(dist, 'package.json'), 'utf8'));

function checkDoclang() {
  const entry = pkg.exports?.['./doclang']?.default;
  assert.ok(entry, 'package.json exports ./doclang');
  const file = join(dist, entry);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /@angular\//, 'grovemd-renderer/doclang imports no Angular');
  return import(pathToFileURL(file).href);
}

const doclang = await checkDoclang();
const doc = await doclang.markdownToDocLang('# Title\n\nSee [x](javascript:alert(1)).');
assert.equal(doc.children[0].type, 'h');
assert.equal(doc.children[0].id, 'title');
assert.ok(!JSON.stringify(doc).includes('javascript:'), 'unsafe link dropped');
assert.equal(doclang.isSafeUrl('javascript:alert(1)'), false);
assert.equal(doclang.resolveRelative(['a'], '../../x'), null);
console.log('grovemd-renderer package checks passed');
