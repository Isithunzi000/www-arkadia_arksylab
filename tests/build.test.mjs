import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, PKG, makeRoot, copyScripts, writePkgSource, runNode, runPy, makeReleaseZipInFixture } from './helpers/pkg_fixture.mjs';

function runBuild(root, args = []) {
  const r = runNode([path.join(root, 'scripts', 'build.js'), ...args], root);
  return r;
}

function fixtureWithZips(versions, extraNames = []) {
  const root = makeRoot();
  fs.mkdirSync(path.join(root, 'releases'), { recursive: true });
  copyScripts(root, ['build.js', 'make_release_zip.py']);
  for (const v of versions) {
    makeReleaseZipInFixture(root, v);
  }
  for (const n of extraNames) {
    fs.writeFileSync(path.join(root, 'releases', n), 'not-a-versioned-zip');
  }
  return root;
}

test('build.js jest czystym ESM (import, zero require)', () => {
  const src = fs.readFileSync(path.join(REPO, 'scripts', 'build.js'), 'utf8');
  assert.ok(src.includes('import '), 'build.js ma uzywac import');
  assert.ok(!/\brequire\s*\(/.test(src), 'build.js nie moze uzywac require');
});

test('D7: pusty releases/ konczy sie bledem i nie publikuje dist/', () => {
  const root = makeRoot();
  fs.mkdirSync(path.join(root, 'releases'), { recursive: true });
  copyScripts(root, ['build.js']);
  const fakeXpi = path.join(root, 'signed.xpi');
  fs.writeFileSync(fakeXpi, 'fake-xpi');
  const r = runBuild(root, [fakeXpi]);
  assert.notEqual(r.status, 0);
  assert.equal(fs.existsSync(path.join(root, 'dist')), false);
});

test('D5: zip bez wersji w nazwie jest glosno pomijany, wybierany najwyzszy numer wersji', () => {
  const root = fixtureWithZips(['1.0.0', '1.0.9'], [`${PKG}.zip`, `${PKG}_1.2.zip`]);
  const fakeXpi = path.join(root, 'signed.xpi');
  fs.writeFileSync(fakeXpi, 'fake-xpi');
  const r = runBuild(root, [fakeXpi]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok((r.stdout + r.stderr).includes('POMINIETY'), 'brak logu POMINIETY');
  const dist = path.join(root, 'dist');
  assert.ok(fs.existsSync(path.join(dist, `${PKG}_1_0_9.zip`)));
  assert.ok(fs.existsSync(path.join(dist, `${PKG}.zip`)));
  assert.ok(!fs.existsSync(path.join(dist, `${PKG}_1_0_0.zip`)), 'starsza wersja nie trafia do dist/');
  const idx = JSON.parse(fs.readFileSync(path.join(dist, 'index.json'), 'utf8'));
  assert.equal(idx.version, '1.0.9');
  assert.equal(idx.zip, `${PKG}_1_0_9.zip`);
});

test('guard wersji: zip z niezgodnym EXT_VERSION lub manifest.version jest odrzucany', () => {
  const root = fixtureWithZips(['1.0.0']);
  // podmien nazwe na wyzsza wersje bez zmiany zawartosci
  fs.renameSync(path.join(root, 'releases', `${PKG}_1_0_0.zip`), path.join(root, 'releases', `${PKG}_1_0_5.zip`));
  const fakeXpi = path.join(root, 'signed.xpi');
  fs.writeFileSync(fakeXpi, 'fake-xpi');
  const r = runBuild(root, [fakeXpi]);
  assert.notEqual(r.status, 0, 'build ma odrzucic zip z rozjazdem wersji');
});

test('brak sciezki XPI lub nieistniejacy XPI przerywa build bez dist/', () => {
  const root = fixtureWithZips(['1.0.0']);
  assert.notEqual(runBuild(root, []).status, 0);
  assert.notEqual(runBuild(root, ['nie-ma-takiego.xpi']).status, 0);
  assert.equal(fs.existsSync(path.join(root, 'dist')), false);
});
