import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { PKG, makeRoot, copyScripts, makeReleaseZipInFixture, runNode } from './helpers/pkg_fixture.mjs';

function makeFixture(version, suffix) {
  const root = makeRoot('arksylab-zip-' + suffix + '-');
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

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

test('paczka ZIP: build emituje tylko jedna konwencje ZIP bez _chrome (folder pakietu w srodku)', () => {
  const root = makeFixture('1.2.3', 'layout');
  const signed = fakeSignedXpi(root, 'a');
  const r = runNode([path.join(root, 'scripts', 'build.js'), signed], root);
  assert.equal(r.status, 0, r.stderr);

  const dist = path.join(root, 'dist');
  const distFiles = fs.readdirSync(dist).sort();
  const expectedDist = [
    `${PKG}.zip`,
    `${PKG}_1_2_3.zip`,
    `${PKG}.xpi`,
    `${PKG}_1_2_3.xpi`,
    'index.json',
    'updates.json',
  ].sort();
  assert.deepEqual(distFiles, expectedDist, 'dist/ zawiera nieoczekiwane pliki (m.in. _chrome)');
  assert.ok(!distFiles.some((f) => f.includes('_chrome')), 'w dist/ nie moze byc plikow _chrome');

  const relZip = path.join(root, 'releases', `${PKG}_1_2_3.zip`);
  const relBuf = fs.readFileSync(relZip);
  for (const name of [`${PKG}.zip`, `${PKG}_1_2_3.zip`]) {
    const p = path.join(dist, name);
    assert.ok(fs.existsSync(p), 'brak paczki ' + name);
    assert.equal(fs.readFileSync(p).equals(relBuf), true, name + ' musi byc bajtowo rowny paczce z releases/');
    const entries = zipEntries(p);
    assert.ok(entries.includes(`${PKG}/manifest.json`), 'manifest.json ma byc w folderze pakietu w ' + name);
    assert.ok(!entries.includes('manifest.json'), 'manifest.json nie moze byc luzem w korzeniu zipa ' + name);
    for (const rel of ['arksylab_loader.js', 'arksylab_shim.js', 'arksylab_main.js', 'engine.js', 'colorsPopup.js', 'THIRD-PARTY-NOTICES.md', 'vendor/index.js']) {
      assert.ok(entries.includes(`${PKG}/${rel}`), 'brak pliku w paczce: ' + rel);
    }
  }
});

test('paczka ZIP: dwie budowy w roznych katalogach daja bajtowo identyczny plik zip', () => {
  const r1 = makeFixture('1.0.0', 'det1');
  const r2 = makeFixture('1.0.0', 'det2');
  const b1 = runNode([path.join(r1, 'scripts', 'build.js'), fakeSignedXpi(r1, 'x')], r1);
  const b2 = runNode([path.join(r2, 'scripts', 'build.js'), fakeSignedXpi(r2, 'y')], r2);
  assert.equal(b1.status, 0, b1.stderr);
  assert.equal(b2.status, 0, b2.stderr);
  const name = `${PKG}_1_0_0.zip`;
  const h1 = sha256(fs.readFileSync(path.join(r1, 'dist', name)));
  const h2 = sha256(fs.readFileSync(path.join(r2, 'dist', name)));
  assert.equal(h1, h2, 'paczka ZIP musi byc deterministyczna');
  const f1 = sha256(fs.readFileSync(path.join(r1, 'dist', `${PKG}.zip`)));
  assert.equal(f1, h1, 'plywajacy zip musi byc identyczny z wersjonowanym');
});
