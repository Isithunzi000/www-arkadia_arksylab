import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  runPluginCommand, createArkSylabCommandHandler, createCommandState, formatDialectStatusLabel,
} from '../src/arkadia_arksylab/commands.js';
import { createCharacterState } from '../src/arkadia_arksylab/state.js';
import { engine, profile } from '../src/arkadia_arksylab/engine.js';

function makeEnv() {
  const storeMap = new Map();
  const store = {
    get: (k, def) => (storeMap.has(k) ? storeMap.get(k) : def),
    set: (k, v) => { storeMap.set(k, v); },
    remove: (k) => { storeMap.delete(k); },
  };
  const state = createCharacterState({ store, deriveKeyFn: () => new Uint8Array(32).fill(1) });
  const printed = [];
  const openCalls = [];
  const widthCalls = [];
  let colorsChangedCalls = 0;
  const cancelCalls = [];
  let autoCalls = 0;
  const dialectAuto = {
    cancelPending() { cancelCalls.push(1); },
    requestAuto() {
      autoCalls++;
      state.setDialectRace('gnom');
      state.setDialectModeAuto();
      return { dialectId: state.dialectId, dialectName: state.dialectName };
    },
  };

  const commandState = createCommandState(state, dialectAuto);
  const deps = {
    outputPrint(line) {
      assert.equal(typeof line, 'string');
      assert.ok(!line.includes('\n'), 'outputPrint wolane osobno dla kazdej linii');
      printed.push(line);
    },
    state: commandState,
    openColors(scope) { openCalls.push(scope === undefined ? 'NO_ARG' : scope); },
    colorsChanged() { colorsChangedCalls++; },
    onDialectAuto: () => dialectAuto.requestAuto(),
    widthCommand(action) { widthCalls.push(action); },
    getDialectStatusLabel: () => formatDialectStatusLabel(state),
  };
  return {
    state, commandState, dialectAuto, deps, store, printed, openCalls, widthCalls, cancelCalls,
    get colorsChangedCalls() { return colorsChangedCalls; },
    get autoCalls() { return autoCalls; },
  };
}

function assertCleanOutput(printed, forbidden = []) {
  for (const line of printed) {
    assert.ok(!/\{[a-zA-Z]+\}/.test(line), `niewypelniony placeholder w: ${line}`);
    assert.ok(!line.includes('undefined') && !line.includes('NaN'), `zly literal w: ${line}`);
    for (const bad of forbidden) assert.ok(!line.includes(bad), `wyciek sekretu: ${bad}`);
  }
}

test('handler komend lokalnych: tylko pelny token /arksylab, zwraca true i nigdy nie wysyla do gry', () => {
  const { deps } = makeEnv();
  const h = createArkSylabCommandHandler(deps);
  for (const c of ['powiedz cos', '/arksylabx status', '/arksz status', 'as powiedz test', '']) {
    assert.equal(h(c), false, c);
  }
  for (const c of ['/arksylab status', '  /ARKSYLAB pomoc ', '/arksylab', ' /arksylab haslo sekret']) {
    assert.equal(h(c), true, c);
  }
  assertCleanOutput(makeEnv().printed);
});

test('haslo/pass ustawia i resetuje w magazynie postaci, nigdzie nie wypisuje wartosci hasla', () => {
  const s = makeEnv();
  runPluginCommand('haslo Tajne-Haslo_987', s.deps);
  assert.equal(s.state.hasPassphrase, true);
  assert.equal(s.store.get('passphrase', null), 'Tajne-Haslo_987');
  assert.equal(s.printed[s.printed.length - 1], engine.translate('pass.set', {}, 'pl'));

  runPluginCommand('pass drugie haslo zlozone', s.deps);
  assert.equal(s.store.get('passphrase', null), 'drugie haslo zlozone');
  runPluginCommand('pass', s.deps);
  assert.equal(s.store.get('passphrase', null), 'drugie haslo zlozone');

  runPluginCommand('haslo reset', s.deps);
  assert.equal(s.state.hasPassphrase, false);
  assert.equal(s.printed[s.printed.length - 1], engine.translate('pass.reset', {}, 'pl'));

  const h = createArkSylabCommandHandler(s.deps);
  h('/arksylab haslo jeszczeInneHaslo');
  assert.equal(s.state.hasPassphrase, true);
  s.state.resetPassphrase();
  assertCleanOutput(s.printed, ['Tajne-Haslo_987', 'drugie haslo zlozone', 'jeszczeInneHaslo']);
});

test('dialekt: reczny wybor kasuje timer auto (cancelPending), bledny nie kasuje, auto wywoluje requestAuto', () => {
  const s = makeEnv();
  const h = createArkSylabCommandHandler(s.deps);
  h('/arksylab dialekt elf');
  assert.equal(s.state.dialectMode, 'manual');
  assert.equal(s.state.dialectId, 1);
  assert.equal(s.cancelCalls.length, 1);
  assert.equal(s.printed[s.printed.length - 1], engine.translate('dialect.set', { dialect: 'elf' }, 'pl'));

  h('/arksylab dialekt Gnom');
  assert.equal(s.state.dialectId, 2);
  assert.equal(s.cancelCalls.length, 2);

  h('/arksylab dialekt smok');
  assert.equal(s.cancelCalls.length, 2, 'bledny dialekt nie wywoluje cancelPending');
  assert.equal(s.printed[s.printed.length - 1],
    engine.translate('error.unknownDialect', { valid: 'auto, czlowiek, elf, polelf, ogr, gnom, krasnolud, halfling, mutant' }, 'pl'));

  const printedBeforeAuto = s.printed.length;
  h('/arksylab dialekt');
  assert.equal(s.autoCalls, 1);
  assert.equal(s.state.dialectMode, 'auto');
  assert.equal(s.state.race, 'gnom');
  assert.equal(s.printed.length, printedBeforeAuto, 'komenda auto nie drukuje sama - komunikaty naleza do kontrolera');
  runPluginCommand('dialekt auto', s.deps);
  assert.equal(s.autoCalls, 2, 'bezposrednie wywolanie komendy auto rowniez tylko deleguje');
  assert.equal(s.printed.length, printedBeforeAuto);

  h('/arksylab dialect auto');
  assert.equal(s.autoCalls, 3);
  assert.equal(s.printed.length, printedBeforeAuto);
  assertCleanOutput(s.printed);
});

test('kolory: list otwiera okno bez argumentu, picker scope, set lowercase hex, reset i bledy z biblioteki', () => {
  const s = makeEnv();
  runPluginCommand('kolory', s.deps);
  assert.deepEqual(s.openCalls, ['NO_ARG']);
  assert.equal(s.printed[s.printed.length - 1], engine.translate('colors.list', { open: '#35c4ff', keyed: '#b48cff' }, 'pl'));
  s.printed.length = 0;

  for (const [arg, expectedScope] of [['otwarte', 'open'], ['open', 'open'], ['haslowe', 'keyed'], ['keyed', 'keyed']]) {
    runPluginCommand(`kolory ${arg}`, s.deps);
    assert.equal(s.openCalls[s.openCalls.length - 1], expectedScope);
  }
  assert.equal(s.printed.length, 0, 'picker tylko otwiera okno');

  runPluginCommand('kolory otwarte #A1B2C3', s.deps);
  assert.equal(s.state.colors.open, '#a1b2c3');
  assert.equal(s.printed[s.printed.length - 1], engine.translate('colors.set', { which: 'open', color: '#a1b2c3' }, 'pl'));
  assert.equal(s.colorsChangedCalls, 1);

  runPluginCommand('kolory reset', s.deps);
  assert.deepEqual(s.state.colors, { open: '#35c4ff', keyed: '#b48cff' });
  assert.equal(s.printed[s.printed.length - 1], engine.translate('colors.reset', {}, 'pl'));
  assert.equal(s.colorsChangedCalls, 2);

  runPluginCommand('kolory zlyzakres', s.deps);
  assert.equal(s.printed[s.printed.length - 1],
    engine.translate('error.unknownColorName', { which: 'zlyzakres', valid: 'open, keyed, otwarte, haslowe, reset' }, 'pl'));

  runPluginCommand('colors open #12', s.deps);
  assert.equal(s.printed[s.printed.length - 1], engine.translate('error.badColorHex', { color: '#12' }, 'pl'));

  runPluginCommand('kolory open zzzzzz', s.deps);
  assert.equal(s.printed[s.printed.length - 1], 'Nieprawidlowy kolor zzzzzz; oczekiwano #rrggbb.');

  for (const bad of ['list', 'set open #aabbcc', 'picker']) {
    runPluginCommand(`kolory ${bad}`, s.deps);
  }
  assertCleanOutput(s.printed);
});

test('szerokosc: deleguje status/auto/reset i przy bledzie (w tym slowie "status") drukuje blok pomocy', () => {
  const s = makeEnv();
  runPluginCommand('szerokosc', s.deps);
  runPluginCommand('width auto', s.deps);
  runPluginCommand('szerokosc reset', s.deps);
  assert.deepEqual(s.widthCalls, ['status', 'auto', 'reset']);
  assert.equal(s.printed.length, 0);

  runPluginCommand('szerokosc status', s.deps);
  assert.deepEqual(s.printed, engine.buildWidthHelpBlock(profile, 'pl').split('\n'));
  assert.equal(s.widthCalls.length, 3);
  assertCleanOutput(s.printed);
});

test('status z etykieta (auto), pomoc linia po linii, nieznane i puste daja help.short', () => {
  const s = makeEnv();
  s.state.setPassphrase('HasloDoTestuStatusu');
  s.state.setDialectRace('gnom');
  assert.equal(formatDialectStatusLabel(s.state), 'gnom (auto)');

  runPluginCommand('status', s.deps);
  assert.equal(s.printed[0], engine.translate('status.line', {
    passState: 'ustawione', dialect: 'gnom (auto)', open: '#35c4ff', keyed: '#b48cff',
  }, 'pl'));
  assert.deepEqual(s.widthCalls, ['status']);

  s.state.setDialectManual('elf');
  assert.equal(formatDialectStatusLabel(s.state), 'elf');

  s.printed.length = 0;
  runPluginCommand('pomoc', s.deps);
  assert.deepEqual(s.printed, engine.buildHelp(profile, 'pl').split('\n'));
  s.printed.length = 0;
  runPluginCommand('help', s.deps);
  assert.deepEqual(s.printed, engine.buildHelp(profile, 'pl').split('\n'));

  runPluginCommand('nieistniejace', s.deps);
  runPluginCommand('', s.deps);
  assert.deepEqual(s.printed.slice(-2), [engine.translate('help.short', {}, 'pl'), engine.translate('help.short', {}, 'pl')]);
  assertCleanOutput(s.printed, ['HasloDoTestuStatusu']);
});

test('wyjatek wewnatrz komendy jest lapany i wypisuje staly komunikat bledu, handler zawsze zjada komende', () => {
  const s = makeEnv();
  const badState = { ...s.deps, get state() { throw new Error('boom'); } };
  const h = createArkSylabCommandHandler(badState);
  assert.equal(h('/arksylab status'), true);
  assert.deepEqual(s.printed, ['Błąd komendy ArkSylab.']);
  assert.equal(h('powiedz normalnie'), false);
});

test('dialekt auto z prawdziwym kontrolerem drukuje dokladnie jeden dialect.set z kontrolera, bez dublowania z komendy', async () => {
  const { createDialectAutoController } = await import('../src/arkadia_arksylab/dialectAuto.js');
  const store = {
    data: new Map(),
    get(k, d) { return this.data.has(k) ? this.data.get(k) : d; },
    set(k, v) { this.data.set(k, v); },
    remove(k) { this.data.delete(k); },
  };
  const state = createCharacterState({ store, deriveKeyFn: () => new Uint8Array(32).fill(1) });
  const printed = [];
  const clock = { setTimeout() { return 1; }, clearTimeout() {} };
  const ctrl = createDialectAutoController({
    state, clock, getMirrorRace: () => 'elf', requestGmcp: () => true, outputPrint: t => printed.push(t),
  });
  const commandState = createCommandState(state, ctrl);
  const deps = {
    state: commandState, outputPrint: t => printed.push(t), openColors() {}, widthCommand() {},
    onDialectAuto: () => ctrl.requestAuto(),
  };
  runPluginCommand('dialekt auto', deps);
  assert.deepEqual(printed, [engine.translate('dialect.set', { dialect: 'elf' }, 'pl')]);
  ctrl.destroy();
  state.dispose();
});
