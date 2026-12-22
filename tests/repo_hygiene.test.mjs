import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { scanDirectory } from '../scripts/check_hygiene.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arksylab-hyg-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('repository tree contains no secrets, forbidden names or profanity', () => {
  const result = scanDirectory(root);
  assert.equal(result.scannedFiles > 5, true);
  assert.deepEqual(result.violations, []);
});

test('detects personal access tokens and npm tokens', () => {
  withTempDir(dir => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'token ' + 'github_pat_' + 'A1'.repeat(14));
    fs.writeFileSync(path.join(dir, 'b.js'), 'const x = "npm_' + 'b2'.repeat(14) + '";');
    fs.writeFileSync(path.join(dir, 'c.md'), 'ghp_' + 'c3'.repeat(14));
    const r = scanDirectory(dir);
    assert.equal(r.violations.filter(v => v.kind === 'token').length, 3, JSON.stringify(r));
  });
});

test('detects profanity roots including compound forms and diacritics', () => {
  withTempDir(dir => {
    const w = String.fromCharCode(0x6b, 0x75, 0x72, 0x77, 0x61);
    const p = String.fromCharCode(0x70, 0x69, 0x65, 0x72, 0x64, 0x6f, 0x6c, 0x69, 0x63);
    fs.writeFileSync(path.join(dir, 'x.txt'), `to jest ${w} i roz${p} na koncu a potem ${p}`);
    const r = scanDirectory(dir);
    assert.equal(r.violations.filter(v => v.kind === 'profanity').length >= 1, true, JSON.stringify(r));
  });
});

test('detects forbidden words and raw secret strings by sha256 rules', () => {
  withTempDir(dir => {
    const forbiddenWord = 'SyntetyczneSlowoZakazane';
    const secretRaw = 'SYNTH-RAW-SECRET-12345';
    const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    const opts = {
      extraForbiddenWordSha256: [sha(forbiddenWord.toLowerCase())],
      extraRawSecrets: [{ charCode: secretRaw.charCodeAt(0), offset: 0, length: secretRaw.length, sha256: sha(secretRaw) }],
    };
    fs.writeFileSync(path.join(dir, 'names.txt'), `wartosc ${forbiddenWord.toUpperCase()} w tekscie`);
    const r1 = scanDirectory(dir, opts);
    assert.equal(r1.violations.some(v => v.kind === 'sensitive'), true, JSON.stringify(r1));
    fs.rmSync(path.join(dir, 'names.txt'));
    fs.writeFileSync(path.join(dir, 'secret.txt'), `prefix ${secretRaw} suffix`);
    const r2 = scanDirectory(dir, opts);
    assert.equal(r2.violations.some(v => v.kind === 'sensitive'), true, JSON.stringify(r2));
  });
});

test('skips node_modules, .git and dist directories and binary non-text files', () => {
  withTempDir(dir => {
    for (const sub of ['node_modules/pkg', '.git/hooks', 'dist', 'src/deep']) {
      fs.mkdirSync(path.join(dir, sub), { recursive: true });
    }
    const secret = 'github_pat_' + 'Z9'.repeat(15);
    fs.writeFileSync(path.join(dir, 'node_modules/pkg/a.js'), secret);
    fs.writeFileSync(path.join(dir, '.git/hooks/x'), secret);
    fs.writeFileSync(path.join(dir, 'dist/plugin.js'), secret);
    fs.writeFileSync(path.join(dir, 'binary.png'), Buffer.from([0, 255, 137, 80, 78, 71, 0, 1, 2]));
    fs.writeFileSync(path.join(dir, 'src/deep/ok.ts'), 'export const ok = 1;\n');
    const r = scanDirectory(dir);
    assert.deepEqual(r.violations, []);
    assert.equal(r.scannedFiles, 1, JSON.stringify(r));
  });
});

test('default scanner rejects additional session-specific forbidden names without extra options', () => {
  const names = [
    String.fromCharCode(122, 101, 100, 97, 114),
    String.fromCharCode(122, 101, 100, 97, 114, 97),
    String.fromCharCode(122, 101, 100, 97, 114, 111, 119, 105),
    String.fromCharCode(118, 105, 114, 110, 105, 107),
  ];
  for (let i = 0; i < names.length; i++) {
    withTempDir(dir => {
      fs.writeFileSync(path.join(dir, 'sample.txt'), `opis: ${names[i]} i wersja ${names[i].toUpperCase()}`);
      const r = scanDirectory(dir);
      assert.equal(r.violations.some(v => v.kind === 'sensitive'), true, `expected sensitive hit for rule index ${i}`);
    });
  }
});
