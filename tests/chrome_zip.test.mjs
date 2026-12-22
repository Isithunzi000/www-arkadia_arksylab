import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { PKG, makeRoot, copyScripts, makeReleaseZipInFixture, runNode } from './helpers/pkg_fixture.mjs';

function makeFixture(version, suffix) {
  const root = makeRoot('arksylab-chrome-' + suffix + '-');
  copyScripts(root, ['build.js']);
  makeReleaseZipInFixture(root, version);
  return root;
}

function fakeSignedXpi(root, label) {
  const p = path.join(root, 'signed-' + label + '.xpi');
  fs.writeFileSync(p, Buffer.concat([Buffer.from('PK-fake'), crypto.randomBytes(1024)]));
  return p;
}

function zipEntries(zipPath) {
  const listing = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return listing.split('\n').map((s) => s.trim()).filter(Boolean).sort();
}

function zipRead(zipPath, entry) {
  return execFileSync('unzip', ['-p', zipPath, entry], { maxBuffer: 64 * 1024 * 1024 });
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

test('paczka Chrome: build emituje wersjonowany i plywajacy ZIP z manifestem w korzeniu', () => {
  const root = makeFixture('1.2.3', 'layout');
  const signed = fakeSignedXpi(root, 'a');
  const r = runNode([path.join(root, 'scripts', 'build.js'), signed], root);
  assert.equal(r.status, 0, r.stderr);

  const verPath = path.join(root, 'dist', `${PKG}_chrome_1_2_3.zip`);
  const floatPath = path.join(root, 'dist', `${PKG}_chrome.zip`);
  assert.ok(fs.existsSync(verPath), 'brak wersjonowanej paczki Chrome');
  assert.ok(fs.existsSync(floatPath), 'brak plywajacej paczki Chrome');
  assert.equal(fs.readFileSync(floatPath).equals(fs.readFileSync(verPath)), true, 'plywajaca paczka Chrome != wersjonowana');

  const entries = zipEntries(verPath);
  assert.ok(entries.includes('manifest.json'), 'manifest.json musi byc w korzeniu paczki Chrome');
  assert.ok(!entries.some((e) => e.startsWith(PKG + '/')), 'paczka Chrome nie moze miec katalogu zewnetrznego: ' + entries[0]);
  assert.ok(!entries.some((e) => e.startsWith('META-INF/')), 'paczka Chrome nie moze miec META-INF z podpisu AMO');
  for (const rel of ['arksylab_loader.js', 'arksylab_shim.js', 'arksylab_main.js', 'engine.js', 'colorsPopup.js', 'THIRD-PARTY-NOTICES.md', 'vendor/index.js']) {
    assert.ok(entries.includes(rel), 'brak pliku w paczce Chrome: ' + rel);
  }

  const srcEntries = zipEntries(path.join(root, 'releases', `${PKG}_1_2_3.zip`)).filter((e) => !e.endsWith('/'));
  const expected = srcEntries.map((e) => e.slice(PKG.length + 1)).sort();
  assert.deepEqual(entries, expected, 'zawartosc paczki Chrome musi odpowiadac paczce zrodlowej po zdjeciu prefiksu');

  const man = JSON.parse(zipRead(verPath, 'manifest.json').toString('utf8'));
  assert.equal(man.version, '1.2.3');
  assert.equal(man.browser_specific_settings.gecko.id, `${PKG}@isithunzi000`);
});

test('paczka Chrome: dwie budowy w roznych katalogach daja bajtowo identyczny ZIP', () => {
  const r1 = makeFixture('1.0.0', 'det1');
  const r2 = makeFixture('1.0.0', 'det2');
  const b1 = runNode([path.join(r1, 'scripts', 'build.js'), fakeSignedXpi(r1, 'x')], r1);
  const b2 = runNode([path.join(r2, 'scripts', 'build.js'), fakeSignedXpi(r2, 'y')], r2);
  assert.equal(b1.status, 0, b1.stderr);
  assert.equal(b2.status, 0, b2.stderr);
  const name = `${PKG}_chrome_1_0_0.zip`;
  const h1 = sha256(fs.readFileSync(path.join(r1, 'dist', name)));
  const h2 = sha256(fs.readFileSync(path.join(r2, 'dist', name)));
  assert.equal(h1, h2, 'paczka Chrome musi byc deterministyczna');
});
