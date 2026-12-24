import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const pkgDir = join(root, 'src', 'arkadia_arksylab');
const manifest = JSON.parse(readFileSync(join(pkgDir, 'manifest.json'), 'utf8'));

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(relative(pkgDir, full).split('\\').join('/'));
  }
  return out;
}

function patternMatches(pattern, relPath) {
  const patSegs = pattern.split('/');
  const pathSegs = relPath.split('/');
  if (patSegs.length !== pathSegs.length) return false;
  return patSegs.every((seg, i) => {
    if (seg === '*' || seg === '*.js') return true;
    return seg === pathSegs[i];
  });
}

test('manifest: MV3, wersja 1.0.10, blok gecko dla Firefox i Pages', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '1.0.10');
  assert.equal(typeof manifest.name, 'string');
  assert.ok(manifest.name.length > 0);
  assert.equal(manifest.description, 'Sylabowy kamuflaż mowy w oficjalnym kliencie WWW: tryb otwarty i z hasłem (alias /arksylab pomoc)');
  const gecko = manifest.browser_specific_settings?.gecko;
  assert.ok(gecko, 'brak browser_specific_settings.gecko');
  assert.equal(gecko.id, 'arkadia_arksylab@isithunzi000');
  assert.ok(Number.parseFloat(gecko.strict_min_version) >= 128.0);
  assert.equal(gecko.update_url, 'https://isithunzi000.github.io/www-arkadia_arksylab/updates.json');
  assert.deepEqual(gecko.data_collection_permissions.required, ['none']);
  assert.deepEqual(gecko.data_collection_permissions.optional ?? [], []);
  assert.equal('action' in manifest, false);
});

test('manifest: dwa content_scripts — loader izolowany, shim w MAIN, document_idle', () => {
  const cs = manifest.content_scripts;
  assert.ok(Array.isArray(cs));
  assert.equal(cs.length, 2);
  const [loader, shim] = cs;
  assert.deepEqual(loader.js, ['arksylab_loader.js']);
  assert.deepEqual(loader.matches, ['https://arkadia.rpg.pl/*']);
  assert.equal(loader.run_at, 'document_idle');
  assert.equal('world' in loader, false, 'loader musi dzialac w swiecie izolowanym');

  assert.deepEqual(shim.js, ['arksylab_shim.js']);
  assert.deepEqual(shim.matches, ['https://arkadia.rpg.pl/*']);
  assert.equal(shim.run_at, 'document_idle');
  assert.equal(shim.world, 'MAIN');
});

test('manifest: host_permissions i web_accessible_resources pokrywaja kazdy plik .js bez * przez /', () => {
  assert.ok(manifest.host_permissions.includes('https://arkadia.rpg.pl/*'));
  assert.ok(manifest.host_permissions.includes('https://isithunzi000.github.io/*'));

  const war = manifest.web_accessible_resources;
  assert.ok(Array.isArray(war) && war.length > 0);
  const patterns = [];
  for (const entry of war) {
    assert.deepEqual(entry.matches, ['https://arkadia.rpg.pl/*']);
    for (const p of entry.resources) {
      assert.ok(!p.includes('..'), `niedozwolone .. w ${p}`);
      for (const seg of p.split('/')) {
        assert.ok(seg !== '', `pusty segment w ${p}`);
        if (seg.includes('*')) assert.ok(seg === '*' || seg === '*.js', `wzorzec gwiazdki tylko pelny segment: ${p}`);
      }
      patterns.push(p);
    }
  }

  const jsFiles = walk(pkgDir).filter((f) => f.endsWith('.js'));
  assert.ok(jsFiles.includes('arksylab_loader.js'));
  assert.ok(jsFiles.includes('arksylab_shim.js'));
  assert.ok(jsFiles.includes('engine.js'));
  assert.ok(jsFiles.filter((f) => f.startsWith('vendor/')).length === 15);

  for (const f of jsFiles) {
    assert.ok(patterns.some((p) => patternMatches(p, f)), `plik ${f} nie jest pokryty w web_accessible_resources`);
  }
});
