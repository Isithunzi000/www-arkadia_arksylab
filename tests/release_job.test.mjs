import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, PKG, PAGES_BASE } from './helpers/pkg_fixture.mjs';

const yml = fs.readFileSync(path.join(REPO, '.github', 'workflows', 'build.yml'), 'utf8');

test('build.yml: zero GitHub Release i zero triggera po tagach', () => {
  assert.ok(!yml.includes('gh release create'));
  assert.ok(!/\n  release:\n/.test(yml));
  assert.ok(!/\n  tags:/.test(yml));
});

test('build.yml: push wyzwalany wylacznie przez releases/*.zip', () => {
  assert.ok(/push:\s*\n\s*branches:\s*\[main\]\s*\n\s*paths:\s*\n\s*- "releases\/\*\.zip"/.test(yml),
    'sekcja on.push ma ograniczac sie do releases/*.zip');
});

test('build.yml: kontrakt podpisu i Pages dla arkadia_arksylab', () => {
  assert.ok(yml.includes('Isithunzi000/arkadia-package-publish/.github/workflows/firefox-sign.yml@main'));
  assert.ok(yml.includes('pkg: ' + PKG));
  assert.ok(yml.includes('pages_base: ' + PAGES_BASE));
  assert.ok(yml.includes('AMO_JWT_ISSUER: ${{ secrets.AMO_JWT_ISSUER }}'));
  assert.ok(yml.includes('AMO_JWT_SECRET: ${{ secrets.AMO_JWT_SECRET }}'));
  assert.ok(yml.includes('paths:'), 'brak filtrow paths');
});

test('build.yml: komunikat commita bota sync-xpi przechodzi lint_commit_msg', async () => {
  const m = await import('../scripts/lint_commit_msg.mjs');
  assert.deepEqual(m.lint(`chore(releases): sync podpisanego XPI ${PKG}_1_0_0.xpi z AMO/Pages`), []);
});
