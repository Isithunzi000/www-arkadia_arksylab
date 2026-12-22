import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCharacterState, STORAGE_KEYS, VALID_HEX_COLOR } from '../src/arkadia_arksylab/state.js';
import * as engineModule from '../src/arkadia_arksylab/engine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeMockEnv(initialByChar = {}) {
  const byChar = new Map(Object.entries(initialByChar).map(([k, v]) => [k, new Map(Object.entries(v))]));
  let active = Object.keys(initialByChar)[0] || 'postac-a';
  if (!byChar.has(active)) byChar.set(active, new Map());
  const charListeners = new Set();
  const writes = [];
  const globalWrites = [];

  const store = {
    get(key, def) {
      const m = byChar.get(active);
      return m && m.has(key) ? m.get(key) : def;
    },
    set(key, value) {
      byChar.get(active).set(key, structuredClone(value));
      writes.push({ char: active, key, value: structuredClone(value) });
    },
    remove(key) {
      byChar.get(active).delete(key);
      writes.push({ char: active, key, removed: true });
    },
  };

  return {
    store,
    writes,
    globalWrites,
    byChar,
    listenerCount: () => charListeners.size,
    subscribeCharacterChange(fn) {
      charListeners.add(fn);
      return () => charListeners.delete(fn);
    },
    switchTo(name) {
      if (!byChar.has(name)) byChar.set(name, new Map());
      active = name;
      for (const fn of [...charListeners]) fn(name);
    },
  };
}

function makeFakeDerive() {
  const calls = [];
  const fn = (pass) => {
    calls.push(pass);
    return new Uint8Array(32).fill(pass.length);
  };
  return { calls, fn };
}

const RACE_EXPECT = [
  ['czlowiek', 0, 'human'], ['elf', 1, 'elf'], ['gnom', 2, 'gnome'], ['krasnolud', 3, 'dwarf'],
  ['polelf', 4, 'halfelf'], ['ogr', 5, 'ogre'], ['halfling', 6, 'halfling'], ['mutant', 7, 'mutant'],
];

test('engine.js granica importu: tylko engine.js importuje vendor/', () => {
  assert.equal(typeof engineModule.engine.deriveKey, 'function');
  assert.equal(engineModule.tables.byKey.get('gnome').id, 2);
  const pkgDir = path.join(root, 'src', 'arkadia_arksylab');
  const jsFiles = fs.readdirSync(pkgDir).filter((f) => f.endsWith('.js'));
  assert.ok(jsFiles.includes('state.js'));
  for (const f of jsFiles) {
    const text = fs.readFileSync(path.join(pkgDir, f), 'utf8');
    const imports = text.match(/from\s+['"][^'"]+['"]/g) || [];
    for (const imp of imports) {
      if (/vendor\//.test(imp)) assert.equal(f, 'engine.js', `bezposredni import vendor w ${f}`);
    }
  }
});

test('klucz wyprowadzany raz na zadanie, bufor kasowany przy zmianie/reset/dispose', () => {
  const env = makeMockEnv({ ala: { passphrase: 'TajneHaslo321' } });
  const fake = makeFakeDerive();
  const st = createCharacterState({ store: env.store, deriveKeyFn: fake.fn });
  try {
    assert.equal(st.hasPassphrase, true);
    assert.equal(fake.calls.length, 0, 'deriveKey nie moze leciec w konstruktorze');
    const k1 = st.getKey();
    const k2 = st.getKey();
    assert.equal(k1.length, 32);
    assert.equal(k1, k2);
    assert.equal(fake.calls.length, 1);
    assert.ok(!JSON.stringify(st).includes('TajneHaslo321'));
    assert.equal(st.passStateLabel, 'ustawione');

    st.setPassphrase('InneHaslo987');
    assert.equal(fake.calls.length, 1);
    assert.ok(k1.every((b) => b === 0), 'stary bufor klucza musi byc wyzerowany');
    const k3 = st.getKey();
    assert.equal(fake.calls.length, 2);
    assert.deepEqual(fake.calls[1], 'InneHaslo987');
    assert.equal(k3.length, 32);

    assert.equal(st.setPassphrase(''), false);
    assert.equal(st.hasPassphrase, true);

    st.resetPassphrase();
    assert.equal(st.hasPassphrase, false);
    assert.equal(st.passStateLabel, 'brak');
    assert.equal(st.getKey(), null);
    assert.ok(!env.byChar.get('ala').has('passphrase'));
    assert.ok(env.writes.every((w) => w.char === 'ala'), 'brak zapisow do globalnego klucza');

    st.setPassphrase('Kasowanie123');
    const keyToWipe = st.getKey();
    st.dispose();
    assert.ok(keyToWipe.every((b) => b === 0), 'dispose zeruje bufor klucza w RAM');
  } finally {
    st.dispose();
  }
});

test('kolory: domyslne, walidacja hex i lowercase, reset, uszkodzony magazyn', () => {
  const env = makeMockEnv({ ala: { colors: { open: 'not-a-color', keyed: '#ABCDEF' } } });
  const st = createCharacterState({ store: env.store, deriveKeyFn: () => new Uint8Array(32) });
  try {
    assert.equal(VALID_HEX_COLOR.test('#35c4ff'), true);
    assert.equal(STORAGE_KEYS.colors, 'colors');
    assert.equal(STORAGE_KEYS.width, 'width');
    assert.equal(st.colors.open, '#35c4ff');
    assert.equal(st.colors.keyed, '#abcdef');
    const c = st.colors; c.open = '#000000';
    assert.equal(st.colors.open, '#35c4ff', 'getter colors zwraca kopie');

    assert.equal(st.setColor('open', '#12B34C'), true);
    assert.equal(st.colors.open, '#12b34c');
    assert.equal(st.setColor('keyed', '#12345'), false);
    assert.equal(st.setColor('bad-scope', '#123456'), false);
    st.resetColors();
    assert.deepEqual(st.colors, { open: '#35c4ff', keyed: '#b48cff' });
  } finally {
    st.dispose();
  }
});

test('osiem kodow ras GMCP mapuje sie na dokladne ID dialektow, reczny wygrywa z auto', () => {
  for (const [race, expectedId, expectedKey] of RACE_EXPECT) {
    const env = makeMockEnv({ ala: {} });
    const st = createCharacterState({ store: env.store, deriveKeyFn: () => new Uint8Array(32) });
    try {
      const r = st.setDialectManual(race);
      assert.equal(r.ok, true);
      assert.equal(st.dialectId, expectedId, race);
      assert.equal(st.dialectKey, expectedKey, race);
      assert.equal(st.dialectMode, 'manual');
      assert.equal(st.race, race);
    } finally {
      st.dispose();
    }
  }

  const env = makeMockEnv({ ala: {} });
  const st = createCharacterState({ store: env.store, deriveKeyFn: () => new Uint8Array(32) });
  try {
    assert.equal(st.dialectMode, 'auto');
    assert.equal(st.setDialectManual('pluto').ok, false);
    st.setDialectRace('gnom');
    assert.equal(st.dialectId, 2);
    st.setDialectManual('elf');
    const after = st.setDialectRace('gnom');
    assert.equal(st.dialectId, 1);
    assert.equal(after.fallback, false);
    const autoBack = st.setDialectModeAuto();
    assert.equal(st.dialectId, 2);
    assert.equal(autoBack.fallback, false);
    const fb = st.setDialectRace('nieznana-rasa');
    assert.equal(st.dialectId, 0);
    assert.equal(fb.fallback, true);
    assert.equal(st.dialectName, 'czlowiek');
    const storedManualInvalid = env.store.get('dialect', null);
    assert.equal(storedManualInvalid.mode, 'auto');
  } finally {
    st.dispose();
  }
});

test('przelaczenie postaci: reload magazynu, kasowanie klucza, reset race, odsubskrybowanie w dispose', () => {
  const env = makeMockEnv({
    'posta-a': { passphrase: 'HasloA', colors: { open: '#101010', keyed: '#202020' }, dialect: { mode: 'manual', race: 'elf' } },
    'posta-b': { passphrase: 'HasloB', colors: { open: '#303030', keyed: '#404040' }, dialect: { mode: 'auto' } },
    'posta-c': {},
  });
  const fake = makeFakeDerive();
  const st = createCharacterState({ store: env.store, deriveKeyFn: fake.fn, subscribeCharacterChange: env.subscribeCharacterChange });
  assert.equal(env.listenerCount(), 1);
  assert.equal(st.dialectId, 1);
  const keyA = st.getKey();

  env.switchTo('posta-b');
  assert.ok(keyA.every((b) => b === 0));
  assert.deepEqual(st.colors, { open: '#303030', keyed: '#404040' });
  assert.equal(st.dialectMode, 'auto');
  assert.equal(st.race, null);
  st.getKey();
  assert.equal(fake.calls[fake.calls.length - 1], 'HasloB');

  env.switchTo('posta-c');
  assert.equal(st.hasPassphrase, false);
  assert.deepEqual(st.colors, { open: '#35c4ff', keyed: '#b48cff' });
  assert.equal(st.getKey(), null);

  st.dispose();
  assert.equal(env.listenerCount(), 0);
  assert.equal(st.hasPassphrase, false);
  env.switchTo('posta-a');
  assert.equal(st.hasPassphrase, false);
  st.dispose();
});

test('reload() bez subskrypcji oraz walidacja typu passphrase z magazynu', () => {
  const env = makeMockEnv({ p: { passphrase: 12345, dialect: { mode: 'manual', race: 'elf' } } });
  const st = createCharacterState({ store: env.store });
  try {
    assert.equal(st.hasPassphrase, false);
    assert.equal(st.dialectMode, 'manual');
    assert.equal(st.dialectId, 1);
    env.byChar.get('p').set('dialect', { mode: 'manual', race: 'pluto' });
    st.reload();
    assert.equal(st.dialectMode, 'auto', 'nieznana rasa manualna w magazynie spada do auto');
  } finally {
    st.dispose();
  }
});
