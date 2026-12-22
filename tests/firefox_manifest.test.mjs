import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, PKG } from './helpers/pkg_fixture.mjs';

const man = JSON.parse(fs.readFileSync(path.join(REPO, 'src', PKG, 'manifest.json'), 'utf8'));

test('FF manifest: kompletny blok gecko dla AMO MV3', () => {
  const g = man.browser_specific_settings && man.browser_specific_settings.gecko;
  assert.ok(g);
  assert.match(g.id, /^[^@\s]+@[^@\s]+$/);
  assert.equal(g.id, PKG + '@isithunzi000');
  assert.ok(g.update_url.startsWith('https://isithunzi000.github.io/'));
  assert.ok(g.update_url.endsWith('/updates.json'));
  const [maj, min] = g.strict_min_version.split('.').map(Number);
  assert.ok(maj > 128 || (maj === 128 && (min || 0) >= 0));
  assert.ok(Array.isArray(g.data_collection_permissions.required));
  assert.ok(g.data_collection_permissions.required.includes('none'));
});

test('FF manifest: update_url zawiera nazwe pakietu', () => {
  assert.ok(man.browser_specific_settings.gecko.update_url.includes(PKG));
});
