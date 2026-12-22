import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PKG, makeRoot, copyScripts, writePkgSource, runPy } from './helpers/pkg_fixture.mjs';

const TODAY = runPy(['-c', 'from datetime import date; print(date.today().strftime("%d-%m-%Y"))']).stdout.trim();

function runStamp(root, srcDir = path.join(root, 'src')) {
  return runPy([path.join(root, 'scripts', 'stamp_build_date.py'), srcDir]);
}

test('stamp: aktualizuje EXT_DATE i naglowek wersja z EXT_VERSION w arksylab_shim.js', () => {
  const root = makeRoot();
  copyScripts(root, ['stamp_build_date.py']);
  writePkgSource(path.join(root, 'src'), '9.8.7');
  const r = runStamp(root);
  assert.equal(r.status, 0, r.stderr);
  const out = fs.readFileSync(path.join(root, 'src', PKG, 'arksylab_shim.js'), 'utf8');
  assert.ok(out.startsWith(`// arkadia_arksylab v9.8.7 | ${TODAY}\n`));
  assert.ok(out.includes(`var EXT_DATE    = '${TODAY}';`));
});

test('stamp: re-run tego samego dnia jest idempotentnym no-op', () => {
  const root = makeRoot();
  copyScripts(root, ['stamp_build_date.py']);
  const pkgDir = writePkgSource(path.join(root, 'src'), '9.8.7');
  assert.equal(runStamp(root).status, 0);
  const p = path.join(pkgDir, 'arksylab_shim.js');
  const once = fs.readFileSync(p, 'utf8');
  const r2 = runStamp(root);
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(fs.readFileSync(p, 'utf8'), once);
});

test('stamp: brak celu lub podwojny wzorzec konczy sie bledem bez zmian', () => {
  const root = makeRoot();
  copyScripts(root, ['stamp_build_date.py']);
  assert.notEqual(runStamp(root).status, 0);

  const pkgDir = writePkgSource(path.join(root, 'src'), '1.0.0');
  const p = path.join(pkgDir, 'arksylab_shim.js');
  const orig = fs.readFileSync(p, 'utf8');
  fs.writeFileSync(p, orig + "\nvar EXT_DATE    = '01-01-2000';\n");
  const r = runStamp(root);
  assert.notEqual(r.status, 0);
  assert.equal(fs.readFileSync(p, 'utf8'), orig + "\nvar EXT_DATE    = '01-01-2000';\n");
});
