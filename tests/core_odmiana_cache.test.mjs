import { test } from 'node:test';
import assert from 'node:assert/strict';

let modP;
const getMod = () => (modP ??= import('../src/arkadia_arksylab/odmianaCache.js'));

const NAMES = ['Mianownik', 'Dopelniacz', 'Celownik', 'Biernik', 'Narzednik', 'Miejscownik'];

function makeBlock({ header = 'Szary karczmarz', mianownik = 'szary karczmarz', keywords = 'karczmarz, wlasciciel i stary znajomy', withKeywords = true } = {}) {
  const vals = [mianownik, 'szarego karczmarza', 'szaremu karczmarzowi', 'szarego karczmarza', 'szarym karczmarzem', 'szarym karczmarzu'];
  const lines = [`${header} odmienia sie nastepujaco:`, ''];
  NAMES.forEach((cn, i) => {
    const val = cn === 'Mianownik' ? mianownik : vals[i];
    lines.push(`${cn}: ${val}${i < 5 ? ',' : '.'}`);
  });
  lines.push('');
  if (withKeywords) lines.push(`Rozpoznawane nazwy: ${keywords}.`);
  return lines;
}

async function makeReader(capacity = 100) {
  const m = await getMod();
  assert.equal(typeof m.createOdmianaReader, 'function', 'pasywny eksport createOdmianaReader istnieje');
  const cache = m.createOdmianaCache(capacity);
  const calls = [];
  const reader = m.createOdmianaReader({ cache, sendQuiet: (c) => { calls.push(c); return true; } });
  return { m, cache, reader, calls };
}

test('pasywny czytnik: zapisuje 6 przypadkow i keywords pod kluczami fraz i slow kluczowych, bez wysylek i dyrektyw chowania', async () => {
  const { reader, calls } = await makeReader();
  for (const l of makeBlock()) {
    assert.equal(reader.handleLine(l), undefined, 'brak zwrotu eat/mask');
  }
  assert.equal(calls.length, 0, 'zero komend odmien na serwer');

  const e = reader.getOdmianaForms('Szary Karczmarz');
  assert.ok(e);
  assert.equal(e.cases.Celownik, 'szaremu karczmarzowi');
  assert.equal(e.cases.Dopelniacz, 'szarego karczmarza');
  assert.deepEqual(Array.from(e.keywords), ['karczmarz', 'wlasciciel', 'stary znajomy']);
  assert.equal(reader.getOdmianaForms('wlasciciel').cases.Celownik, 'szaremu karczmarzowi');
  assert.equal(reader.getOdmianaForms('stary znajomy').cases.Mianownik, 'szary karczmarz');
  assert.equal(typeof reader.enqueueDescriptions, 'undefined');
});

test('pasywny czytnik: nie zapisuje polow blokow przy zlej kolejnosci lub obcej linii, zachowuje poprzednie wpisy', async () => {
  const { reader } = await makeReader();
  for (const l of makeBlock({ header: 'Staly wpis', mianownik: 'staly wpis' })) reader.handleLine(l);
  assert.ok(reader.getOdmianaForms('staly wpis'));

  // Pominiecie przypadku
  reader.handleLine('Zly porzadek odmienia sie nastepujaco:');
  reader.handleLine('Mianownik: zly porzadek,');
  reader.handleLine('Celownik: zlemu porzadkowi,');
  reader.handleLine('Dopelniacz: zlego porzadku,');
  reader.handleLine('Biernik: zly porzadek,');
  reader.handleLine('Narzednik: zlym porzadkiem,');
  reader.handleLine('Miejscownik: zlym porzadku.');
  assert.equal(reader.getOdmianaForms('zly porzadek'), undefined);

  // Obca niepusta linia w srodku
  reader.handleLine('Przeplatany opis odmienia sie nastepujaco:');
  reader.handleLine('Mianownik: przeplatany opis,');
  reader.handleLine('Ktos wszedl do pokoju i cos powiedzial');
  for (const l of makeBlock().slice(3)) reader.handleLine(l);
  assert.equal(reader.getOdmianaForms('przeplatany opis'), undefined);

  assert.ok(reader.getOdmianaForms('staly wpis'));
});

test('pasywny czytnik: sam blok przypadkow bez keywords zapisuje po 6. przypadku, keywords poza oknem nie podpina sie', async () => {
  const { reader } = await makeReader();
  for (const l of makeBlock({ withKeywords: false })) reader.handleLine(l);
  assert.ok(reader.getOdmianaForms('szary karczmarz'));
  assert.equal(reader.getOdmianaForms('szary karczmarz').keywords.length, 0);

  reader.handleLine('Ktos cos powiedzial po tabeli');
  reader.handleLine('Rozpoznawane nazwy: pozny klucz.');
  assert.equal(reader.getOdmianaForms('pozny klucz'), undefined);
});

test('pasywny czytnik: resetForCharacterSwitch i destroy czyszcza cache i sa idempotentne', async () => {
  const { reader, cache } = await makeReader();
  for (const l of makeBlock()) reader.handleLine(l);
  assert.ok(cache.size > 0);
  reader.resetForCharacterSwitch();
  assert.equal(cache.size, 0);
  reader.destroy();
  reader.destroy();
  for (const l of makeBlock()) reader.handleLine(l);
  assert.equal(cache.size, 0);
  assert.equal(reader.getOdmianaForms('szary karczmarz'), undefined);
});

test('kontrakty pomocnicze createOdmianaCache, normalizeOdmianaKey i ODMIEN_TRIGGER_PATTERN zachowane', async () => {
  const m = await getMod();
  assert.equal(m.normalizeOdmianaKey('  Alabaster  '), 'alabaster');
  const c = m.createOdmianaCache(2);
  c.set('a', { cases: {} }); c.set('b', { cases: {} }); c.set('c', { cases: {} });
  assert.equal(c.size, 2);
  assert.equal(c.has('a'), false);
  assert.equal(c.has('c'), true);
  assert.ok(m.ODMIEN_TRIGGER_PATTERN.test('X odmienia sie nastepujaco:'));
  assert.ok(m.ODMIEN_TRIGGER_PATTERN.test('Celownik: x,'));
  assert.ok(m.ODMIEN_TRIGGER_PATTERN.test('Rozpoznawane nazwy: a.'));
});
