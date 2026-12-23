import { test } from 'node:test';
import assert from 'node:assert/strict';

const CASES = ['Mianownik', 'Dopelniacz', 'Celownik', 'Biernik', 'Narzednik', 'Miejscownik'];
const HEADER = 'Karczmarz stary odmienia sie nastepujaco:';

function serverReply(keywords = true) {
  const byCase = {
    Mianownik: 'karczmarz stary',
    Dopelniacz: 'karczmarza starego',
    Celownik: 'karczmarzowi staremu',
    Biernik: 'karczmarza starego',
    Narzednik: 'karczmarzem starym',
    Miejscownik: 'karczmarzu starym',
  };
  const lines = [HEADER, ''];
  for (const c of CASES) lines.push(`${c}: ${byCase[c]}${c === 'Miejscownik' ? '.' : ','}`);
  lines.push('');
  if (keywords) lines.push('Rozpoznawane nazwy: karczmarz, barman i miejscowy.');
  return lines;
}

test('pasywny czytnik w www: realny format serwera z liniami pustymi nie przerywa bloku i zapisuje cala tabele z keywords', async () => {
  const mod = await import('../src/arkadia_arksylab/odmianaCache.js');
  assert.equal(typeof mod.createOdmianaReader, 'function', 'pasywny czytnik dostepny');
  const cache = mod.createOdmianaCache(100);
  const reader = mod.createOdmianaReader({ cache });
  try {
    for (const line of serverReply(true)) reader.handleLine(line);
    const forms = reader.getOdmianaForms('karczmarz stary');
    assert.ok(forms);
    assert.equal(forms.cases.Celownik, 'karczmarzowi staremu');
    assert.equal(forms.cases.Miejscownik, 'karczmarzu starym');
    assert.equal(forms.keywords.length, 3);
    assert.equal(reader.getOdmianaForms('miejscowy').cases.Dopelniacz, 'karczmarza starego');
  } finally {
    reader.destroy();
  }
});

test('pasywny czytnik w www: biale spacje nie przerywaja bloku, a obca NIEPUSTA linia porzuca blok bez chowania jej na ekranie', async () => {
  const mod = await import('../src/arkadia_arksylab/odmianaCache.js');
  assert.equal(typeof mod.createOdmianaReader, 'function', 'pasywny czytnik dostepny');
  const cache = mod.createOdmianaCache(100);
  const reader = mod.createOdmianaReader({ cache });
  try {
    const lines = serverReply(false);
    reader.handleLine(lines[0]);
    assert.equal(reader.handleLine('   '), undefined);
    reader.handleLine(lines[2]);
    assert.equal(reader.handleLine(''), undefined);
    // Obca niepusta linia po Mianownik: przerywa zbieranie tego bloku (Mianownik juz zostal, Dopelniacz przerwany)
    assert.equal(reader.handleLine('Ktos inny powiedzial cos obcego'), undefined);
    for (let i = 3; i < lines.length; i++) reader.handleLine(lines[i]);
    assert.equal(reader.getOdmianaForms('karczmarz stary'), undefined, 'po przerwaniu obca linia nie zostawia niepelnej tabelei');

    // Nastepny czysty blok przechodzi od nowego naglowka
    for (const l of serverReply(true)) reader.handleLine(l);
    assert.ok(reader.getOdmianaForms('karczmarz stary'), 'nastepny poprawny blok jest zapisywany');
  } finally {
    reader.destroy();
  }
});
