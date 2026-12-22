import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(root, 'src', 'arkadia_arksylab', 'arksylab_shim.js'), 'utf8');

test('FF guard: isFirefox() zdefiniowana dokladnie raz i uzyta przed fetch UPDATE_URL', () => {
  const defs = SRC.match(/function isFirefox\s*\(/g) || [];
  assert.equal(defs.length, 1);
  const m = SRC.match(/setTimeout\(function \(\) \{[\s\S]{0,300}?fetch\(UPDATE_URL/);
  assert.ok(m, 'blok update-check setTimeout + fetch UPDATE_URL');
  assert.ok(/if \(isFirefox\(\)\) return;/.test(m[0]));
});

test('update URL i lock wskazuja Pages wtyczki i nie uzywaja innerHTML w modalu', () => {
  assert.ok(SRC.includes('UPDATE_URL') && SRC.includes('https://isithunzi000.github.io/www-arkadia_arksylab/index.json'));
  assert.ok(SRC.includes('__arkadia_update_active__') && SRC.includes('arkadia_update_dismissed'));
  assert.ok(SRC.includes('arkadia-arksylab-update'));
  const start = SRC.indexOf('function showUpdateNotification');
  const end = SRC.indexOf('win.setTimeout(function () {');
  assert.ok(start > 0 && end > start);
  const modalBlock = SRC.slice(start, end);
  for (const sink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML']) assert.ok(!modalBlock.includes(sink), sink);
});
