import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decideSend, createAsAshHandler, NO_CONTENT_MSG, TARGET_REFUSAL_MSG } from '../src/arkadia_arksylab/send.js';
import { createOdmianaCache, createOdmianaReader } from '../src/arkadia_arksylab/odmianaCache.js';
import { codec, profile } from '../src/arkadia_arksylab/engine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vectors = JSON.parse(fs.readFileSync(path.join(root, 'vectors', 'speech-vectors.json'), 'utf8'));

function makeDeps(over = {}) {
  const objects = over.objects ?? [{ num: 101, desc: 'szary dziarski czlowiek' }];
  const forms = over.odmiana ?? {};
  return {
    profile,
    codec,
    getObjects: () => objects,
    getOdmianaForms: (k) => forms[k],
    hasPassphrase: () => true,
    getKey: () => new Uint8Array(32).fill(5),
    getDialectId: () => 0,
    sendQuiet: over.sendQuiet ?? (() => true),
    outputPrint: over.outputPrint ?? (() => {}),
  };
}

test('parser rdzenia 1.3.0: wszystkie wspolne wektory ramki mowy przez decideSend', () => {
  const deps = makeDeps();
  for (const v of vectors.frames) {
    const exp = v.expected;
    const got = decideSend(v.argsText, 'open', deps);
    if (exp.mode === 'refuse') {
      assert.deepEqual(got, { kind: 'refuse', message: NO_CONTENT_MSG }, v.argsText);
    } else if (exp.mode === 'unknown_carrier') {
      assert.equal(got.kind, 'refuse', v.argsText);
    } else if (exp.mode === 'plain') {
      assert.equal(got.kind, 'game', v.argsText);
      assert.equal(got.adverb, exp.adverb || null, 'adverb ' + v.argsText);
      assert.equal(got.recipient, null, 'recipient ' + v.argsText);
      assert.equal(got.text, exp.text, 'text ' + v.argsText);
      assert.equal(codec.decodePayload(got.wire, { defaultDialectId: 0 }).text, exp.text, 'wire ' + v.argsText);
    } else if (exp.mode === 'target') {
      if (got.kind === 'refuse') {
        assert.equal(got.message, TARGET_REFUSAL_MSG, v.argsText);
      } else {
        assert.equal(got.adverb, exp.adverb || null, 'adverb ' + v.argsText);
        assert.ok(got.command.startsWith(exp.carrier + ' '), v.argsText);
      }
    }
  }
});

test('parser rdzenia 1.3.0: wspolne wektory adresatow bez cache odmien i z cache przez decideSend', () => {
  for (const v of vectors.targets) {
    if (v.allowShortcuts) continue; // www never expands @ shortcuts
    const deps = makeDeps({ objects: v.objects, odmiana: v.odmiana });
    const args = v.preferCase === 'Celownik' ? 'szepnij ' + v.text : 'powiedz do ' + v.text;
    const got = decideSend(args, 'open', deps);
    if ('error' in v.expected) {
      assert.deepEqual(got, { kind: 'refuse', message: TARGET_REFUSAL_MSG }, v.name);
    } else {
      assert.equal(got.kind, 'game', v.name);
      const expRec = (v.preferCase === 'Celownik' ? '' : 'do ') + v.expected.target;
      assert.equal(got.recipient, expRec, v.name);
      assert.equal(got.text, v.expected.content, v.name);
      assert.equal(codec.decodePayload(got.wire, { defaultDialectId: 0 }).text, v.expected.content, v.name);
    }
  }
  const at = decideSend('powiedz do @tank tresc', 'open', makeDeps());
  assert.equal(at.recipient, 'do @tank');
});

const ODM_KARCZ = [
  'Brodaty bystrooki mezczyzna odmienia sie nastepujaco:',
  '  Mianownik: brodaty bystrooki mezczyzna,',
  ' Dopelniacz: brodatego bystrookiego mezczyzny,',
  '   Celownik: brodatemu bystrookiemu mezczyznie,',
  '    Biernik: brodatego bystrookiego mezczyzne,',
  '  Narzednik: brodatym bystrookim mezczyzna,',
  'Miejscownik: brodatym bystrookim mezczyznie.',
  'Rozpoznawane nazwy: wlasciciel, czlowiek, karczmarz i mezczyzna.',
];

test('pasywnosc odmien 1: parser i decideSend z pustym cache nie wysylaja zadnych komend ani timerow', () => {
  let sends = 0;
  const origSetTimeout = globalThis.setTimeout;
  let timerCalls = 0;
  globalThis.setTimeout = (...a) => { timerCalls++; return origSetTimeout(...a); };
  try {
    const deps = makeDeps({
      objects: [{ num: 43, desc: 'barczysty duzy karczmarz' }],
      sendQuiet: () => { sends++; return true; },
    });
    const d = decideSend('powiedz do barczystego duzego karczmarza czesc', 'open', deps);
    assert.equal(d.kind, 'game');
    assert.equal(d.recipient, 'do barczystego duzego karczmarza');
    assert.equal(d.text, 'czesc');
    assert.equal(sends, 0);
    assert.equal(timerCalls, 0);
    const h = createAsAshHandler(deps);
    assert.equal(h('as powiedz do barczystego duzego karczmarza czesc'), true);
    assert.equal(sends, 1);
  } finally {
    globalThis.setTimeout = origSetTimeout;
  }
});

test('pasywnosc odmien 2: prawdziwy wypis odmien zasilas RAM bez wysylki i bez wycinania linii, potem parser uzywa form', () => {
  const cache = createOdmianaCache(100);
  const sent = [];
  const reader = createOdmianaReader({ cache, sendQuiet: (c) => { sent.push(c); return true; } });
  const visible = [];
  for (const line of ODM_KARCZ) {
    const r = reader.handleLine(line);
    assert.equal(r, undefined, 'handleLine never returns gag/eat directive');
    visible.push(line);
  }
  assert.equal(visible.length, ODM_KARCZ.length);
  assert.equal(sent.length, 0);
  const deps = makeDeps({
    objects: [{ num: 42, desc: 'brodaty bystrooki mezczyzna' }],
    getOdmianaForms: undefined,
  });
  deps.getOdmianaForms = (k) => reader.getOdmianaForms(k);
  const d = decideSend('szepnij karczmarzowi czesc', 'open', deps);
  assert.equal(d.recipient, 'karczmarzowi');
  assert.equal(d.text, 'czesc');
  const forms = reader.getOdmianaForms('brodaty bystrooki mezczyzna');
  assert.equal(forms.cases.Dopelniacz, 'brodatego bystrookiego mezczyzny');
  assert.deepEqual(forms.keywords, ['wlasciciel', 'czlowiek', 'karczmarz', 'mezczyzna']);
});

test('pasywnosc odmien 3: cache RAM LRU 100, czyszczenie przy zmianie postaci i destroy', () => {
  const cache = createOdmianaCache();
  const reader = createOdmianaReader({ cache });
  for (let i = 1; i <= 120; i++) cache.set('k' + i, { cases: { Celownik: 'c' + i } });
  assert.equal(cache.size, 100);
  assert.equal(cache.has('k20'), false);
  reader.resetForCharacterSwitch();
  assert.equal(cache.size, 0);
  cache.set('x', { cases: { Celownik: 'y' } });
  reader.destroy();
  assert.equal(cache.size, 0);
});
