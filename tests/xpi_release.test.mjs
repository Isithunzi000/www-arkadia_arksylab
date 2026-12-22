import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { REPO, PKG, makeRoot, copyScripts, writePkgSource, runPy, patternMatches } from './helpers/pkg_fixture.mjs';

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function runMake(root, version) {
  return runPy([path.join(root, 'scripts', 'make_release_zip.py'), path.join(root, 'src'), version]);
}

function freshFixture(version = '1.2.3') {
  const root = makeRoot();
  copyScripts(root, ['make_release_zip.py']);
  writePkgSource(path.join(root, 'src'), version);
  return root;
}

test('release: make_release_zip tworzy tylko deterministyczny zip (bez .xpi) z rekurencja vendor', () => {
  const root = freshFixture('1.2.3');
  const r = runMake(root, '1.2.3');
  assert.equal(r.status, 0, r.stderr);
  const zip = path.join(root, 'releases', `${PKG}_1_2_3.zip`);
  assert.ok(fs.existsSync(zip), 'brak zipa');
  assert.ok(!fs.existsSync(path.join(root, 'releases', `${PKG}_1_2_3.xpi`)), 'powstal .xpi');

  const names = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(Boolean);
  for (const req of [
    `${PKG}/manifest.json`,
    `${PKG}/arksylab_shim.js`,
    `${PKG}/arksylab_loader.js`,
    `${PKG}/engine.js`,
    `${PKG}/colorsPopup.js`,
    `${PKG}/arksylab_main.js`,
    `${PKG}/THIRD-PARTY-NOTICES.md`,
    `${PKG}/vendor/index.js`,
    `${PKG}/vendor/profile/arkadia.js`,
  ]) {
    assert.ok(names.includes(req), `brak wpisu ${req} w zipie`);
  }
  assert.ok(!names.some((n) => n.includes('__pycache__') || n.endsWith('.pyc')), 'smieci pycache w zipie');
  const vendorJs = names.filter((n) => n.startsWith(`${PKG}/vendor/`) && n.endsWith('.js'));
  assert.equal(vendorJs.length, 12, `oczekiwano 12 plikow vendor, jest ${vendorJs.length}`);

  const man = JSON.parse(execFileSync('unzip', ['-p', zip, `${PKG}/manifest.json`], { encoding: 'utf8' }));
  assert.equal(man.version, '1.2.3');
  const notice = execFileSync('unzip', ['-p', zip, `${PKG}/THIRD-PARTY-NOTICES.md`], { encoding: 'utf8' });
  assert.ok(notice.includes('Permission is hereby granted, free of charge'), 'brak pelnej licencji MIT w paczce');

  // kazdy plik .js w zipie musi byc pokryty przez web_accessible_resources (bez * przez /)
  const patterns = man.web_accessible_resources.flatMap((e) => e.resources);
  for (const n of names.filter((x) => x.endsWith('.js'))) {
    const rel = n.slice(PKG.length + 1);
    assert.ok(patterns.some((p) => patternMatches(p, rel)), `brak pokrycia WAR dla ${rel}`);
  }
});

test('release: powtorny build po usunieciu = identyczny SHA-256', () => {
  const root = freshFixture();
  assert.equal(runMake(root, '1.2.3').status, 0);
  const zip = path.join(root, 'releases', `${PKG}_1_2_3.zip`);
  const h1 = sha256File(zip);
  fs.rmSync(zip);
  assert.equal(runMake(root, '1.2.3').status, 0);
  assert.equal(sha256File(zip), h1);
});

test('release: istniejacy plik docelowy nie jest nadpisywany (ochrona przed podmiana wersji)', () => {
  const root = freshFixture();
  assert.equal(runMake(root, '1.2.3').status, 0);
  const zip = path.join(root, 'releases', `${PKG}_1_2_3.zip`);
  const h1 = sha256File(zip);
  const r2 = runMake(root, '1.2.3');
  assert.notEqual(r2.status, 0, 'drugi build na istniejacym pliku ma byc odrzucony');
  assert.equal(sha256File(zip), h1, 'istniejacy zip zostal zmieniony');
});

test('release: wersja nie-X.Y.Z lub rozjazd manifestu/EXT_VERSION sa odrzucane', () => {
  for (const bad of ['1.2.3.4', '1..2', 'abc', '1.2']) {
    const root = freshFixture();
    assert.notEqual(runMake(root, bad).status, 0, `wersja ${bad} powinna byc odrzucona`);
  }
  const root = freshFixture('1.2.3');
  const manP = path.join(root, 'src', PKG, 'manifest.json');
  const man = JSON.parse(fs.readFileSync(manP, 'utf8'));
  man.version = '1.2.4';
  fs.writeFileSync(manP, JSON.stringify(man));
  assert.notEqual(runMake(root, '1.2.3').status, 0, 'rozjazd manifest.version != argv[2] musi byc odrzucony');
});

test('release: notka licencyjna zrodlowa jest tez w katalogu pakietu', () => {
  const a = fs.readFileSync(path.join(REPO, 'THIRD-PARTY-NOTICES.md'), 'utf8');
  const b = fs.readFileSync(path.join(REPO, 'src', PKG, 'THIRD-PARTY-NOTICES.md'), 'utf8');
  assert.equal(a, b);
});
