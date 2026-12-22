import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadDialects, syllablesToBytes, decodeFrame, deriveKey } from '../src/arkadia_arksylab/engine.js';
import { codec, tables, profile } from '../src/arkadia_arksylab/engine.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const GOLDEN_SHA256 = '3109158613b220a8a222fa1ae7f3c1b46127dcadc479e55866655ff7941fd6e7';
const DIALECTS_SHA256 = '9fa6e72e188f2f14456c1b85c29b78d00f3301c61fc57c786586a66b9bf617e4';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const unhex = (s) => new Uint8Array(Buffer.from(s, 'hex'));

const goldenRaw = readFileSync(join(root, 'vectors', 'golden.json'));
const dialectsRaw = readFileSync(join(root, 'vectors', 'dialects.json'));
const golden = JSON.parse(goldenRaw.toString('utf8'));
const tablesFromVectors = loadDialects(JSON.parse(dialectsRaw.toString('utf8')));

test('wektory golden i tabele maja przypiete sumy SHA-256', () => {
  assert.equal(sha256(goldenRaw), GOLDEN_SHA256);
  assert.equal(sha256(dialectsRaw), DIALECTS_SHA256);
});

test('wszystkie 98 wektorow golden dekoduje sie zgodnie z biblioteka vendor', () => {
  assert.equal(golden.vectors.length, 98);
  const key = deriveKey(golden.passphrase);
  for (const v of golden.vectors) {
    const tab = tablesFromVectors.byId[v.dialectId];
    const { bytes } = syllablesToBytes(v.wire, tab);
    assert.deepEqual(bytes, unhex(v.frameHex), `wire ${v.dialect}/${v.mode}/${v.label}`);
    const frame = decodeFrame(bytes, { key: v.mode === 'keyed' ? key : null });
    assert.ok(frame, `ramka odrzucona ${v.dialect}/${v.mode}/${v.label}`);
    assert.equal(frame.dialectId, v.dialectId);
    assert.equal(frame.mode, v.mode);
    assert.deepEqual(frame.content, unhex(v.contentHex), `tresc ${v.dialect}/${v.mode}/${v.label}`);
  }
});

test('wektory pokrywaja 8 dialektow x 2 tryby i granice dlugosci', () => {
  for (let id = 0; id < 8; id++) {
    for (const mode of ['open', 'keyed']) {
      const subset = golden.vectors.filter((v) => v.dialectId === id && v.mode === mode);
      assert.ok(subset.length >= 4, `dialekt ${id} ${mode}: tylko ${subset.length}`);
      assert.ok(subset.some((v) => v.contentHex === ''));
      assert.ok(subset.some((v) => v.contentHex.length === 2));
    }
  }
  assert.ok(golden.vectors.some((v) => v.label === 'max-open'));
  assert.ok(golden.vectors.some((v) => v.label === 'max-keyed'));
  assert.equal(new Set(golden.vectors.map((v) => v.wire)).size, golden.vectors.length);
});

test('engine.js eksponuje domyslny profil, tabele i kodek zgodny z wektorami', () => {
  assert.equal(tables.byId.length, 8);
  assert.ok(profile && typeof profile.markers === 'object');
  const key = deriveKey(golden.passphrase);
  for (const v of golden.vectors.filter((x) => x.label.includes('roundtrip') || x.mode === 'open').slice(0, 10)) {
    const line = `Ktos mowi: ${v.wire}`;
    const res = codec.processLine(line, { key: v.mode === 'keyed' ? key : null });
    if (v.label === 'empty') continue;
    if (res.matched) assert.equal(typeof res.content, 'string');
  }
  const enc = codec.encodeForSend('proba silnika', { mode: 'open', dialectId: 0 });
  const dec = codec.processLine(`Ktos mowi: ${enc.wire}`);
  assert.equal(dec.matched, true);
  assert.equal(dec.content, 'proba silnika');
});
