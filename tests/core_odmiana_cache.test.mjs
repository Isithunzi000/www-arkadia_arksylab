import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ODM_CASE_NAMES, ODMIEN_TRIGGER_PATTERN, normalizeOdmianaKey, createOdmianaCache, createOdmianaLearner,
} from '../src/arkadia_arksylab/odmianaCache.js';
import { createAsAshHandler } from '../src/arkadia_arksylab/send.js';
import { codec } from '../src/arkadia_arksylab/engine.js';

function makeClock() {
  let nextId = 1, now = 0;
  const timers = new Map();
  return {
    setTimeout(fn, ms) { const id = nextId++; timers.set(id, { fn, due: now + ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      const target = now + ms;
      for (let g = 0; g < 1000; g++) {
        const due = [...timers.entries()].filter(([, t]) => t.due <= target).sort((a, b) => a[1].due - b[1].due || a[0] - b[0]);
        if (!due.length) break;
        const [id, t] = due[0];
        timers.delete(id);
        now = t.due;
        t.fn();
      }
      now = target;
    },
    activeCount: () => timers.size,
  };
}

function makeEnv(over = {}) {
  const sent = [];
  const clock = makeClock();
  const cache = over.cache || createOdmianaCache(100);
  const learner = createOdmianaLearner({
    cache,
    sendQuiet(cmd) {
      if (over.sendThrows) throw new Error('transport fail');
      if (over.sendReturnsFalse) return false;
      sent.push(cmd);
      return true;
    },
    clock,
    ...(over.timeoutMs !== undefined ? { timeoutMs: over.timeoutMs } : {}),
    ...(over.minSendIntervalMs !== undefined ? { minSendIntervalMs: over.minSendIntervalMs } : {}),
    ...(over.maxAttempts !== undefined ? { maxAttempts: over.maxAttempts } : {}),
  });
  return { learner, sent, clock, cache };
}

function blockLines(values, { keywordsLine = true, nameInMianownik = null } = {}) {
  const lines = ['Syntetyczny opis bazy odmienia sie nastepujaco:'];
  ODM_CASE_NAMES.forEach((cn, i) => {
    const val = cn === 'Mianownik' && nameInMianownik ? nameInMianownik : values[i];
    const punct = i < 5 ? ',' : '.';
    const indent = ' '.repeat((i * 2) % 5);
    lines.push(`${indent}${cn}: ${val}${punct}`);
  });
  if (keywordsLine) lines.push('Rozpoznawane nazwy: karczmarz, wlasciciel, mezczyzna i Alabaster.');
  return lines;
}

const FORMS_A = [
  'szary dziarski czlowiek', 'szarego dziarskiego czlowieka', 'szaremu dziarskiemu czlowiekowi',
  'szarego dziarskiego czlowieka', 'szarym dziarskim czlowiekiem', 'szarym dziarskim czlowieku',
];

test('LRU cache: dokladnie 100 roznych kluczy po normalizacji, odswiezenie przy odczycie, clear', () => {
  const cache = createOdmianaCache(100);
  for (let i = 0; i < 105; i++) cache.set(`Klucz-${i}`, { cases: { Mianownik: `v${i}` }, keywords: [] });
  assert.equal(cache.size, 100);
  for (let i = 0; i < 5; i++) assert.equal(cache.has(`klucz-${i}`), false);
  assert.equal(cache.has('klucz-5'), true);
  cache.get('  KLUCZ-5  ');
  for (let i = 105; i < 110; i++) cache.set(`klucz-${i}`, { cases: {}, keywords: [] });
  assert.equal(cache.size, 100);
  assert.equal(cache.has('klucz-5'), true);
  assert.equal(cache.has('klucz-6'), false);
  assert.equal(normalizeOdmianaKey('  Wielka Litera '), 'wielka litera');
  assert.equal(cache.set('', { cases: {}, keywords: [] }), undefined);
  cache.clear();
  assert.equal(cache.size, 0);
});

test('cichy learner: jedno odmien naraz, chowa tylko wlasne linie, klucz z zapytania, tempo 1100 ms i 2 aktywne timery', () => {
  const { learner, sent, clock, cache } = makeEnv();
  learner.enqueueDescriptions(['opis pierwszy npc syntetyczny', 'drugi opis bazy']);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent, ['odmien opis pierwszy npc syntetyczny']);
  assert.equal(ODMIEN_TRIGGER_PATTERN.test(blockLines(FORMS_A)[0]), true);

  const outputs = [];
  for (const text of blockLines(FORMS_A, { nameInMianownik: 'Alabaster' })) {
    if (learner.handleLine(text) === 'pass') outputs.push(text);
  }
  assert.deepEqual(outputs, []);
  const entry = cache.get('opis pierwszy npc syntetyczny');
  assert.equal(learner.getOdmianaForms('opis pierwszy npc syntetyczny'), entry);
  assert.ok(entry);
  assert.equal(entry.cases.Celownik, FORMS_A[2]);
  assert.equal(entry.cases.Mianownik, 'Alabaster');
  assert.deepEqual(entry.keywords, ['karczmarz', 'wlasciciel', 'mezczyzna', 'Alabaster']);
  assert.equal(learner.getOdmianaForms('alabaster'), undefined);

  assert.equal(sent.length, 1);
  clock.advance(1100);
  assert.equal(sent.length, 2);
  assert.equal(sent[1], 'odmien drugi opis bazy');
  assert.equal(clock.activeCount(), 2);

  for (const text of blockLines(FORMS_A, { keywordsLine: false }).slice(0, 7)) {
    assert.equal(learner.handleLine(text), 'eat');
  }
  assert.equal(learner.getOdmianaForms('drugi opis bazy').cases.Mianownik, FORMS_A[0]);
  assert.equal(learner.handleLine('Alabaster mowi: zwykla kwestia'), 'pass');
  assert.equal(clock.activeCount(), 1);
  clock.advance(1100);
  assert.equal(clock.activeCount(), 0);
  assert.equal(sent.length, 2);
  learner.destroy();
});

test('reczny odmien gracza przy bezczynnym learnerze nigdy nie jest chowany ani zapisywany', () => {
  const { learner, sent } = makeEnv();
  for (const text of blockLines(FORMS_A)) assert.equal(learner.handleLine(text), 'pass');
  assert.equal(learner.getOdmianaForms('szary dziarski czlowiek'), undefined);
  assert.equal(learner.handleLine('Odmien <kto/co>?'), 'pass');
  assert.equal(sent.length, 0);
  learner.destroy();
});

test('obca linia (np. Slucham?) w srodku bloku natychmiast przerywa chowanie i przepuszcza kolejne linie', () => {
  const { learner, clock } = makeEnv();
  learner.enqueueDescriptions(['przerwany opis postaci']);
  const lines = blockLines(FORMS_A);
  assert.equal(learner.handleLine(lines[0]), 'eat');
  assert.equal(learner.handleLine(lines[1]), 'eat');
  assert.equal(learner.handleLine('Slucham?'), 'pass');
  assert.equal(learner.getOdmianaForms('przerwany opis postaci'), undefined);
  assert.equal(clock.activeCount(), 1);
  for (const text of lines.slice(2)) assert.equal(learner.handleLine(text), 'pass');
  learner.destroy();
  assert.equal(clock.activeCount(), 0);
});

test('timeout i limit prob: ponowienie z tempem, maksymalnie 2 proby, brak pozostalych timerow', () => {
  const { learner, sent, clock } = makeEnv({ timeoutMs: 3000, minSendIntervalMs: 1100 });
  learner.enqueueDescriptions(['przemilczany opis']);
  assert.equal(sent.length, 1);
  clock.advance(3000);
  assert.equal(sent.length, 2);
  clock.advance(3000);
  clock.advance(10000);
  assert.equal(sent.length, 2);
  assert.equal(clock.activeCount(), 0);
  learner.enqueueDescriptions(['przemilczany opis']);
  clock.advance(10000);
  assert.equal(sent.length, 2);
  learner.destroy();
});

test('blad serwera Odmien w oknie jest chowany, kolejny element idzie z tempem; po destroy czysto', () => {
  const { learner, sent, clock } = makeEnv();
  learner.enqueueDescriptions(['pierwszy zly cel', 'drugi dobry cel']);
  assert.equal(learner.handleLine('Odmien <kto/co>?'), 'eat');
  assert.equal(sent.length, 1);
  clock.advance(1100);
  assert.equal(sent.length, 2);
  assert.equal(sent[1], 'odmien drugi dobry cel');
  learner.destroy();
  assert.equal(clock.activeCount(), 0);
});

test('odmien poznane w RAM steruje granica wielowyrazowego Celownika w send.js', () => {
  const { learner, clock } = makeEnv();
  learner.enqueueDescriptions(['szary dziarski czlowiek']);
  for (const text of blockLines(FORMS_A)) learner.handleLine(text);

  const gameSent = [];
  const handler = createAsAshHandler({
    sendQuiet(cmd) { gameSent.push(cmd); return true; },
    outputPrint() {},
    getObjects: () => [{ num: 55, desc: 'szary dziarski czlowiek' }],
    getKey: () => null,
    hasPassphrase: () => false,
    getDialectId: () => 0,
    getOdmianaForms: (key) => learner.getOdmianaForms(key),
  });
  assert.equal(handler('as szepnij szaremu dziarskiemu czlowiekowi zakodowana wiadomosc'), true);
  assert.equal(gameSent.length, 1);
  assert.ok(gameSent[0].startsWith('szepnij szaremu dziarskiemu czlowiekowi '));
  const wire = gameSent[0].slice('szepnij szaremu dziarskiemu czlowiekowi '.length);
  assert.equal(codec.decodePayload(wire, { defaultDialectId: 0 }).text, 'zakodowana wiadomosc');
  learner.destroy();
  clock.advance(5000);
});

test('zapytania odmien wysylane malymi literami nawet dla wielkich liter opisu', () => {
  const { learner, sent } = makeEnv();
  learner.enqueueDescriptions(['WielkaPostac', 'Brodaty Bystrooki Mezczyzna']);
  assert.deepEqual(sent, ['odmien wielkapostac']);
  learner.destroy();

  const second = makeEnv();
  second.learner.enqueueDescriptions(['Brodaty Bystrooki Mezczyzna']);
  assert.deepEqual(second.sent, ['odmien brodaty bystrooki mezczyzna']);
  second.learner.destroy();
});

test('tempo liczone od poprzedniej wysylki takze przy bardzo szybkim zakonczeniu odpowiedzi', () => {
  const { learner, sent, clock } = makeEnv({ minSendIntervalMs: 1100 });
  learner.enqueueDescriptions(['pierwszy opis', 'drugi opis']);
  for (const text of blockLines(FORMS_A)) learner.handleLine(text);
  assert.equal(sent.length, 1);
  clock.advance(1099);
  assert.equal(sent.length, 1);
  clock.advance(1);
  assert.equal(sent.length, 2);
  assert.equal(sent[1], 'odmien drugi opis');
  learner.destroy();
});

test('Slucham? w oknie przepuszczone i jedno ponowienie po tempie skutkuje zapisem do cache', () => {
  const { learner, sent, clock } = makeEnv({ timeoutMs: 3000, minSendIntervalMs: 1100 });
  learner.enqueueDescriptions(['fraza testowa']);
  assert.equal(learner.handleLine('Slucham?'), 'pass');
  assert.equal(sent.length, 1);
  clock.advance(1100);
  assert.equal(sent.length, 2);
  for (const text of blockLines(FORMS_A)) learner.handleLine(text);
  assert.ok(learner.getOdmianaForms('fraza testowa'));
  learner.destroy();
});

test('ponowienie ląduje na koncu kolejki: nieprobowane ida przed nim', () => {
  const { learner, sent, clock } = makeEnv({ timeoutMs: 3000, minSendIntervalMs: 1100, maxAttempts: 2 });
  learner.enqueueDescriptions(['pierwsza fraza', 'druga fraza']);
  clock.advance(305);
  assert.equal(learner.handleLine('Odmien <kto/co>?'), 'eat');
  assert.equal(sent.length, 1);
  clock.advance(1100 - 305);
  assert.deepEqual(sent, ['odmien pierwsza fraza', 'odmien druga fraza']);
  for (const text of blockLines(FORMS_A)) learner.handleLine(text);
  clock.advance(1100);
  assert.equal(sent[2], 'odmien pierwsza fraza');
  learner.destroy();
  clock.advance(10000);
});

test('limit kolejki 30 na wywolanie enqueue, deduplikacja i resetForCharacterSwitch czysci wszystko', () => {
  const { learner, sent, clock } = makeEnv();
  learner.enqueueDescriptions(Array.from({ length: 40 }, (_, i) => `opis unikalny numer ${i}`));
  assert.equal(learner.activeCount, 30, '30 elementow w kolejce (jeden juz aktywny z 29 w kolejce)');
  learner.enqueueDescriptions(['opis unikalny numer 5', 'opis unikalny numer 5']);
  assert.equal(learner.activeCount, 30, 'duplikaty nie rozwijaja kolejki');

  learner.resetForCharacterSwitch();
  assert.equal(learner.activeCount, 0);
  assert.equal(clock.activeCount(), 0);
  assert.equal(learner.handleLine('Mianownik: cokolwiek,'), 'pass');
  clock.advance(10000);
  assert.equal(sent.length, 1);
  learner.destroy();
});

test('rzut lub false z sendQuiet przy odmien nie wiesza okna learnera i nie rzuca wyjatkiem', () => {
  const a = makeEnv({ sendThrows: true });
  assert.doesNotThrow(() => a.learner.enqueueDescriptions(['opis rzucajacy blad']));
  a.clock.advance(10000);
  a.learner.destroy();
  assert.equal(a.clock.activeCount(), 0);

  const b = makeEnv({ sendReturnsFalse: true });
  assert.doesNotThrow(() => b.learner.enqueueDescriptions(['opis false transport']));
  b.clock.advance(10000);
  b.learner.destroy();
  assert.equal(b.clock.activeCount(), 0);
});
