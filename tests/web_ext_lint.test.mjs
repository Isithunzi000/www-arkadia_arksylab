import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, PKG } from './helpers/pkg_fixture.mjs';

test('manifest: strict_min_version >= 142.0 dla data_collection_permissions bez ostrzezen web-ext', () => {
  const man = JSON.parse(fs.readFileSync(path.join(REPO, 'src', PKG, 'manifest.json'), 'utf8'));
  const v = man.browser_specific_settings.gecko.strict_min_version;
  const [maj, min] = v.split('.').map(Number);
  assert.ok(maj > 142 || (maj === 142 && (min || 0) >= 0), 'strict_min_version musi byc >= 142.0, jest: ' + v);
});

test('workflow Tests: uruchamia przypiety web-ext lint dla self-hosted z 0 ostrzezen', () => {
  const yml = fs.readFileSync(path.join(REPO, '.github', 'workflows', 'tests.yml'), 'utf8');
  assert.match(yml, /web-ext@10\.10\.0\s+lint/, 'krok lint ma uzywac przypietej wersji web-ext 10.10.0');
  assert.ok(yml.includes('--self-hosted'), 'lint ma uzyc --self-hosted (hosting na wlasnych Pages)');
  assert.ok(yml.includes('--warnings-as-errors'), 'lint ma traktowac ostrzezenia jako bledy');
  assert.ok(yml.includes('src/' + PKG), 'lint ma sprawdzac katalog paczki src/' + PKG);
});
