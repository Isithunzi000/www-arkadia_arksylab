import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PKG, GECKO_ID, PAGES_BASE, makeRoot, copyScripts, makeReleaseZipInFixture, runNode } from './helpers/pkg_fixture.mjs';

function makeFixture(version) {
  const root = makeRoot();
  copyScripts(root, ['build.js']);
  makeReleaseZipInFixture(root, version);
  return root;
}

function fakeSignedXpi(root) {
  const p = path.join(root, 'signed.xpi');
  fs.writeFileSync(p, crypto.randomBytes(4096));
  return p;
}

function runBuild(root, args = []) {
  return runNode([path.join(root, 'scripts', 'build.js'), ...args], root);
}

test('updates.json: build z podpisanym XPI emituje zgodny updates.json, XPI i index.json', () => {
  const root = makeFixture('1.2.3');
  const signed = fakeSignedXpi(root);
  const r = runBuild(root, [signed]);
  assert.equal(r.status, 0, r.stderr);

  const uj = JSON.parse(fs.readFileSync(path.join(root, 'dist', 'updates.json'), 'utf8'));
  const upd = uj.addons && uj.addons[GECKO_ID] && uj.addons[GECKO_ID].updates && uj.addons[GECKO_ID].updates[0];
  assert.ok(upd, 'brak addons[gecko].updates[0]');
  assert.equal(upd.version, '1.2.3');
  assert.equal(upd.update_link, `${PAGES_BASE}/${PKG}_1_2_3.xpi`);
  assert.match(upd.update_hash, /^sha256:[0-9a-f]{64}$/);

  const distXpi = path.join(root, 'dist', `${PKG}_1_2_3.xpi`);
  assert.ok(fs.existsSync(distXpi));
  const h = crypto.createHash('sha256').update(fs.readFileSync(distXpi)).digest('hex');
  assert.equal(upd.update_hash, 'sha256:' + h);

  const floatXpi = fs.readFileSync(path.join(root, 'dist', `${PKG}.xpi`));
  assert.equal(floatXpi.equals(fs.readFileSync(distXpi)), true, 'plywajacy XPI != wersjonowany XPI');
  const floatZip = fs.readFileSync(path.join(root, 'dist', `${PKG}.zip`));
  const verZip = fs.readFileSync(path.join(root, 'dist', `${PKG}_1_2_3.zip`));
  assert.equal(floatZip.equals(verZip), true, 'plywajacy zip != wersjonowany zip');
});

test('updates.json: build bez XPI pada i nie zostawia updates.json w dist/', () => {
  const root = makeFixture('1.2.3');
  const r = runBuild(root, []);
  assert.notEqual(r.status, 0);
  assert.equal(fs.existsSync(path.join(root, 'dist', 'updates.json')), false);
});
