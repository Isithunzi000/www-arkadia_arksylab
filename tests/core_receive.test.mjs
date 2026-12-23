import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decideSpeechLine } from '../src/arkadia_arksylab/receive.js';
import { codec } from '../src/arkadia_arksylab/engine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeDeps(over = {}) {
  const colors = over.colors || { open: '#35c4ff', keyed: '#b48cff' };
  return {
    getKey: over.getKey || (() => null),
    getDialectId: over.getDialectId || (() => 0),
    getColors: over.getColors || (() => ({ ...colors })),
    ...(over.processLineFn ? { processLineFn: over.processLineFn } : {}),
  };
}

function assertConsistentReplace(res, original) {
  assert.equal(res.action, 'replace');
  assert.equal(res.lineText, original);
  assert.ok(Number.isInteger(res.start) && res.start >= 0);
  assert.equal(res.end, original.length);
  assert.equal(original.slice(0, res.start), res.prefixText);
  assert.ok(res.replacement.length > 0);
  assert.equal(original.slice(0, res.start) + res.replacement, `${res.prefixText}${res.marker} ${res.content}`);
  assert.equal(res.replacement, `${res.marker} ${res.content}`);
}

test('otwarta mowa: podmienia tylko zakres ladowunku, zachowuje prefix bajt w bajt i kolor open', () => {
  const deps = makeDeps();
  const enc = codec.encodeForSend('Czesc Alabaster wielkie litery', { mode: 'open', dialectId: 0 });
  const prefix = 'Alabaster mowi: ';
  const original = prefix + enc.wire;
  const res = decideSpeechLine(original, deps);
  assertConsistentReplace(res, original);
  assert.equal(res.start, prefix.length);
  assert.equal(res.colorHex, '#35c4ff');
  assert.equal(res.mode, 'open');
  assert.equal(res.marker, 'w ArkSylab dialekt czlowiek:');
  assert.equal(prefix + res.replacement, `${prefix}w ArkSylab dialekt czlowiek: Czesc Alabaster wielkie litery`);
});

test('prefiks z frazami i spacja przed dwukropkiem zachowany bajt w bajt, wlasne kolory i dialekt', () => {
  const deps = makeDeps({ getColors: () => ({ open: '#101010', keyed: '#abcdef' }) });
  const enc = codec.encodeForSend('tajemnicza tresc', { mode: 'open', dialectId: 3 });
  const prefix = 'Mowisz do czarodzieja o dlugiej nazwie  : ';
  const original = prefix + enc.wire;
  const res = decideSpeechLine(original, deps);
  assertConsistentReplace(res, original);
  assert.equal(prefix + res.replacement, `${prefix}w ArkSylab dialekt krasnolud: tajemnicza tresc`);
  assert.equal(res.colorHex, '#101010');
});

test('autokorekta (wielka litera i kropka na koncu) oraz token przyslowka przed wire', () => {
  const deps = makeDeps();
  const enc = codec.encodeForSend('wiadomosc z autokorekta', { mode: 'open', dialectId: 2 });
  const first = enc.wire[0].toUpperCase() + enc.wire.slice(1) + '.';
  const s1 = `X mowi: ${first}`;
  const r1 = decideSpeechLine(s1, deps);
  assertConsistentReplace(r1, s1);
  assert.equal(s1.slice(0, r1.start) + r1.replacement, 'X mowi: w ArkSylab dialekt gnom: wiadomosc z autokorekta');

  const enc2 = codec.encodeForSend('po przyslowku w srodku', { mode: 'open', dialectId: 0 });
  const s2 = `Alabaster mowi: wesolo ${enc2.wire}`;
  const r2 = decideSpeechLine(s2, deps);
  assertConsistentReplace(r2, s2);
  assert.equal(r2.start, 'Alabaster mowi: '.length);
  assert.equal(s2.slice(0, r2.start) + r2.replacement, 'Alabaster mowi: w ArkSylab dialekt czlowiek: po przyslowku w srodku');
});

test('mowa haslowa dekoduje tylko z pasujacym kluczem i kolorem keyed; otwarta nadal dziala przy kluczu', () => {
  const key = new Uint8Array(32).fill(9);
  const wrongKey = new Uint8Array(32).fill(3);
  const encK = codec.encodeForSend('tajna wiadomosc kluczowa', { mode: 'keyed', dialectId: 1, key });

  assert.deepEqual(decideSpeechLine(`Alabaster szepcze: ${encK.wire}`, makeDeps({ getKey: () => null })), { action: 'pass' });
  assert.deepEqual(decideSpeechLine(`Alabaster szepcze: ${encK.wire}`, makeDeps({ getKey: () => wrongKey })), { action: 'pass' });

  const s3 = `Alabaster szepcze: ${encK.wire}`;
  const r3 = decideSpeechLine(s3, makeDeps({ getKey: () => key }));
  assertConsistentReplace(r3, s3);
  assert.equal(r3.colorHex, '#b48cff');
  assert.equal(r3.marker, 'w ArkSylab dialekt elf (haslo):');
  assert.equal(s3.slice(0, r3.start) + r3.replacement, 'Alabaster szepcze: w ArkSylab dialekt elf (haslo): tajna wiadomosc kluczowa');

  const encO = codec.encodeForSend('jawna mimo klucza', { mode: 'open', dialectId: 1 });
  const s4 = `X mowi: ${encO.wire}`;
  const r4 = decideSpeechLine(s4, makeDeps({ getKey: () => key }));
  assert.equal(r4.action, 'replace');
  assert.equal(s4.slice(0, r4.start) + r4.replacement, 'X mowi: w ArkSylab dialekt elf: jawna mimo klucza');
});

test('treść z HTML wraca jako surowy tekst content (escape dopiero w shimie), brak sinkow DOM w module', () => {
  const deps = makeDeps();
  const evil = '<b>tescik</b> <img src=x onerror=alert(1)> <script>bad()</script> " \'';
  const enc = codec.encodeForSend(evil, { mode: 'open', dialectId: 0 });
  const s = `X mowi: ${enc.wire}`;
  const res = decideSpeechLine(s, deps);
  assertConsistentReplace(res, s);
  assert.equal(res.content, evil);
  assert.ok(res.replacement.includes('<b>tescik</b>'));

  const src = fs.readFileSync(path.join(root, 'src/arkadia_arksylab/receive.js'), 'utf8');
  for (const forbidden of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'eval(']) {
    assert.ok(!src.includes(forbidden), `zakazany sink w receive.js: ${forbidden}`);
  }
});

test('linie niepasujace, smieci, \r\n i przypadkowe teksty zwracaja pass bez wyjatku', () => {
  const deps = makeDeps();
  const samples = [
    '', 'Alabaster wchodzi na sale.', 'Szepnij komu co?', 'Do kogo chcesz sie odezwac?',
    'Odmien <kto/co>?', 'Mianownik: alabaster', 'Zjednoczone Królestwo — dziwne znaki ąęłżźć',
    'Slucham?', 'Ktos mowi: abc def ghi',
  ];
  let seed = 1234567;
  const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
  for (let i = 0; i < 500; i++) {
    samples.push('cos ' + Math.floor(rnd() * 1e9).toString(36) + ' mowi: ' + rnd().toString(36));
  }
  for (const s of samples) {
    assert.deepEqual(decideSpeechLine(s, deps), { action: 'pass' }, s);
  }
  assert.deepEqual(decideSpeechLine(null, deps), { action: 'pass' });
  assert.deepEqual(decideSpeechLine(undefined, deps), { action: 'pass' });
});

test('niespojne wyjscie processLine lub wyjatek w processLineFn daja pass', () => {
  const deps = makeDeps();
  const hostile = makeDeps({
    processLineFn: () => ({ matched: true, line: 'INNY PREFIKS: w ArkSylab: podmienione', mode: 'open', content: 'podmienione' }),
  });
  assert.deepEqual(decideSpeechLine('X mowi: jakakolwiek tresc', hostile), { action: 'pass' });

  const badMode = makeDeps({
    processLineFn: () => ({ matched: true, line: 'X mowi: w ArkSylab: t', mode: 'weird', content: 't' }),
  });
  assert.deepEqual(decideSpeechLine('X mowi: jakakolwiek tresc', badMode), { action: 'pass' });

  const throwing = makeDeps({ processLineFn: () => { throw new Error('decode fail'); } });
  assert.deepEqual(decideSpeechLine('X mowi: jakakolwiek tresc', throwing), { action: 'pass' });

  const emptyPayload = decideSpeechLine('X mowi: ', makeDeps({ processLineFn: () => ({ matched: false }) }));
  assert.deepEqual(emptyPayload, { action: 'pass' });
});
