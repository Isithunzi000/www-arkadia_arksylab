// Straznik artefaktu releases/*.xpi: jesli istnieje, MUSI byc podpisanym XPI
// z AMO (korzen manifest.json, META-INF podpisu, digesty SHA-256). W Etapie 2
// katalog releases/ jest pusty — testy repo przeskakuja wtedy blok releases/,
// ale zawsze sprawdzaja logike na syntetycznych archiwach fixture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { REPO, PKG, makeRoot, makeReleaseZipInFixture } from './helpers/pkg_fixture.mjs';

const DIR = process.env.RELEASES_XPI_DIR || path.join(REPO, 'releases');

function parseVersion(filename) {
  const m = filename.match(new RegExp(`^${PKG}_(\\d+_\\d+_\\d+)\\.xpi$`));
  return m ? m[1].replace(/_/g, '.') : null;
}

function findLatestXpi() {
  if (!fs.existsSync(DIR)) return null;
  const files = fs.readdirSync(DIR).filter((f) => parseVersion(f));
  if (!files.length) return null;
  files.sort((a, b) => {
    const pa = parseVersion(a).split('.').map(Number);
    const pb = parseVersion(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pb[i] - pa[i];
    return 0;
  });
  return { file: files[0], version: parseVersion(files[0]), path: path.join(DIR, files[0]) };
}

const unzipBuf = (xpi, entry) => execFileSync('unzip', ['-p', xpi, entry]);
const unzipText = (xpi, entry) => execFileSync('unzip', ['-p', xpi, entry], { encoding: 'utf8' });
const listNames = (xpi) => execFileSync('unzip', ['-Z1', xpi], { encoding: 'utf8' }).split('\n').filter(Boolean);

// Zwraca liste bledow (pusta = podpisany XPI poprawny).
export function xpiErrors(xpiPath, expectedVersion) {
  const errors = [];
  const names = listNames(xpiPath);
  if (!names.includes('manifest.json')) errors.push('brak manifest.json w korzeniu');
  if (names.includes(`${PKG}/manifest.json`)) errors.push('manifest w podkatalogu pakietu');
  for (const e of ['META-INF/mozilla.rsa', 'META-INF/mozilla.sf', 'META-INF/manifest.mf']) {
    if (!names.includes(e)) errors.push('brak ' + e);
  }
  if (!names.includes('manifest.json')) return errors;
  const man = JSON.parse(unzipText(xpiPath, 'manifest.json'));
  if (man.version !== expectedVersion) errors.push(`wersja manifestu ${man.version} != ${expectedVersion}`);
  if (!String(man.browser_specific_settings?.gecko?.id || '').startsWith(PKG + '@')) {
    errors.push('niezgodny gecko.id');
  }
  if (!names.includes('META-INF/manifest.mf')) return errors;
  const mf = unzipText(xpiPath, 'META-INF/manifest.mf');
  const sections = mf.split(/\n\s*\n/).filter((s) => s.includes('Name: '));
  const listed = new Set();
  for (const sec of sections) {
    const name = sec.match(/^Name: (.+)$/m)?.[1]?.trim();
    const digest = sec.match(/^SHA256-Digest: (.+)$/m)?.[1]?.trim();
    if (!name || !digest) { errors.push('sekcja manifest.mf bez Name/digest'); continue; }
    if (name.startsWith('META-INF/')) continue;
    listed.add(name);
    if (!names.includes(name)) { errors.push('brak pliku z manifest.mf: ' + name); continue; }
    const actual = crypto.createHash('sha256').update(unzipBuf(xpiPath, name)).digest('base64');
    if (actual !== digest) errors.push('digest niezgody dla ' + name);
  }
  for (const n of names) {
    if (!n.endsWith('/') && !n.startsWith('META-INF/') && !listed.has(n)) {
      errors.push('plik poza manifest.mf: ' + n);
    }
  }
  return errors;
}

function makeFakeSignedXpi(version, tamper = false) {
  const root = makeRoot('xpi-fixture-');
  const pkgDir = path.join(root, 'pkg');
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.writeFileSync(path.join(pkgDir, 'manifest.json'), JSON.stringify({
    version,
    browser_specific_settings: { gecko: { id: `${PKG}@isithunzi000` } },
  }));
  fs.writeFileSync(path.join(pkgDir, 'arksylab_shim.js'), 'var EXT_VERSION = 1;\n');
  fs.writeFileSync(path.join(pkgDir, 'payload.bin'), Buffer.from([0, 255, 254, 128, 10, 13]));
  const mfLines = ['Manifest-Version: 1.0', ''];
  for (const f of ['arksylab_shim.js', 'manifest.json', 'payload.bin']) {
    const d = crypto.createHash('sha256').update(fs.readFileSync(path.join(pkgDir, f))).digest('base64');
    mfLines.push(`Name: ${f}`, `SHA256-Digest: ${d}`, '');
  }
  fs.writeFileSync(path.join(pkgDir, 'manifest.mf.tmp'), mfLines.join('\n'));
  fs.mkdirSync(path.join(pkgDir, 'META-INF'), { recursive: true });
  fs.renameSync(path.join(pkgDir, 'manifest.mf.tmp'), path.join(pkgDir, 'META-INF', 'manifest.mf'));
  fs.writeFileSync(path.join(pkgDir, 'META-INF', 'mozilla.sf'), 'Signature-Version: 1.0\n');
  fs.writeFileSync(path.join(pkgDir, 'META-INF', 'mozilla.rsa'), Buffer.from([48, 130, 1]));
  const out = path.join(root, 'signed.xpi');
  execFileSync('python3', ['-c',
    'import sys, os, zipfile\n' +
    'root, out = sys.argv[1], sys.argv[2]\n' +
    'with zipfile.ZipFile(out, "w") as z:\n' +
    '    for dp, _, fns in os.walk(root):\n' +
    '        for fn in sorted(fns):\n' +
    '            full = os.path.join(dp, fn)\n' +
    '            z.write(full, os.path.relpath(full, root))\n',
    pkgDir, out]);
  if (tamper) {
    execFileSync('python3', ['-c',
      'import sys, zipfile\n' +
      'z = zipfile.ZipFile(sys.argv[1], "a"); z.writestr("arksylab_shim.js", b"tampered"); z.close()\n',
      out]);
  }
  return out;
}

const meta = findLatestXpi();
const skipReason = meta ? false : 'brak releases/*.xpi (przed Etapem 5)';

test('XPI w releases/ istnieje i jest podpisanym artefaktem AMO', { skip: skipReason }, () => {
  assert.ok(fs.statSync(meta.path).size > 0);
  assert.deepEqual(xpiErrors(meta.path, meta.version), []);
});

test('xpiErrors: poprawny syntetyczny XPI przechodzi (takze pliki binarne)', () => {
  const p = makeFakeSignedXpi('1.0.0');
  assert.deepEqual(xpiErrors(p, '1.0.0'), []);
});

test('xpiErrors: odrzuca layout katalogu pakietu (zip bez podpisu zmieniony na .xpi)', () => {
  const root = makeRoot();
  const { zipPath } = makeReleaseZipInFixture(root, '1.2.3');
  const fakeXpi = zipPath.replace(/\.zip$/, '.xpi');
  fs.renameSync(zipPath, fakeXpi);
  assert.ok(xpiErrors(fakeXpi, '1.2.3').length > 0, 'niepodpisany zip ma byc wykryty jako zly XPI');
});

test('xpiErrors: wykrywa podmianę pliku po podpisie i bledna wersje', () => {
  assert.ok(xpiErrors(makeFakeSignedXpi('1.0.0', true), '1.0.0').some((e) => e.includes('digest')));
  assert.ok(xpiErrors(makeFakeSignedXpi('1.0.0'), '1.0.1').some((e) => e.includes('wersja')));
});
