import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDialectAutoController } from '../src/arkadia_arksylab/dialectAuto.js';
import { createCharacterState } from '../src/arkadia_arksylab/state.js';
import { createCommandState } from '../src/arkadia_arksylab/commands.js';
import { engine, profile } from '../src/arkadia_arksylab/engine.js';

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

function makeEnv(initialRace, profileOverride, sharedStoreMap = new Map()) {
  const storeMap = sharedStoreMap;
  const store = {
    get: (k, d) => (storeMap.has(k) ? storeMap.get(k) : d),
    set: (k, v) => storeMap.set(k, v),
    remove: (k) => storeMap.delete(k),
  };
  const state = createCharacterState({ store, deriveKeyFn: () => new Uint8Array(32) });
  const printed = [];
  const requests = [];
  const listeners = new Set();
  const clock = makeClock();
  const deps = {
    state,
    clock,
    getMirrorRace: () => initialRace,
    requestGmcp(pkg) { requests.push(pkg); return true; },
    outputPrint(text) { printed.push(text); },
    subscribeGmcpInfo(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    ...(profileOverride ? { profile: profileOverride } : {}),
  };
  return {
    deps, state, clock, printed, requests, storeMap,
    emitInfo(payload) { for (const fn of [...listeners]) fn(payload); },
    listenerCount: () => listeners.size,
  };
}

test('auto z znana rasa z lustra na starcie: dialect.set raz, bez zadania GMCP i timera, powtorzona rasa w tle milczy', () => {
  const env = makeEnv('elf');
  const ctrl = createDialectAutoController(env.deps);
  ctrl.start();
  assert.equal(env.state.dialectId, 1);
  assert.equal(env.state.dialectMode, 'auto');
  assert.equal(env.requests.length, 0);
  assert.equal(env.clock.activeCount(), 0);
  assert.deepEqual(env.printed, [engine.translate('dialect.set', { dialect: 'elf' }, 'pl')]);
  env.emitInfo({ race: 'elf' });
  assert.equal(env.printed.length, 1);
  ctrl.destroy();
  env.state.dispose();
});

test('brak lustra: brak komunikatu w oczekiwaniu, odpowiedz w oknie 3 s zawsze daje dialect.set takze przy czlowiek 0 -> 0', () => {
  for (const [race, wantId, wantName] of [['polelf', 4, 'polelf'], ['czlowiek', 0, 'czlowiek']]) {
    const env = makeEnv(undefined);
    const ctrl = createDialectAutoController(env.deps);
    ctrl.start();
    assert.deepEqual(env.requests, ['char.info']);
    assert.equal(env.clock.activeCount(), 1);
    assert.equal(env.printed.length, 0, 'brak komunikatu pending przy uzbrojonym timerze');
    env.emitInfo({ race });
    assert.equal(env.state.dialectId, wantId);
    assert.equal(env.state.race, race);
    assert.equal(env.clock.activeCount(), 0);
    assert.deepEqual(env.printed, [engine.translate('dialect.set', { dialect: wantName }, 'pl')]);
    env.clock.advance(10000);
    assert.equal(env.printed.length, 1);
    ctrl.destroy();
    env.state.dispose();
  }
});

test('timeout i ponowna proba reczna: kazdy timeout daje dialect.fallback, a pozna rasa tylko przy zmianie dialectId', () => {
  const fb = engine.translate('dialect.fallback', { dialect: 'czlowiek' }, 'pl');
  const env = makeEnv(undefined);
  const ctrl = createDialectAutoController(env.deps);
  ctrl.start();
  env.clock.advance(2999);
  assert.equal(env.printed.length, 0);
  env.clock.advance(1);
  assert.equal(env.state.dialectId, 0);
  assert.equal(env.state.dialectName, 'czlowiek');
  assert.equal(env.state.dialectKey, 'human');
  assert.equal(env.clock.activeCount(), 0);
  assert.deepEqual(env.printed, [fb]);

  env.clock.advance(10000);
  assert.deepEqual(env.printed, [fb], 'jednorazowy timer nie drukuje powtornie sam z siebie');

  const infoRetry = ctrl.requestAuto();
  assert.equal(infoRetry.dialectId, 0);
  assert.equal(infoRetry.pending, undefined);
  assert.equal(env.printed.length, 1, 'ponowiona proba przed wynikiem milczy');
  env.clock.advance(3000);
  assert.deepEqual(env.printed, [fb, fb], 'druga nieudana proba wypisuje fallback ponownie');

  env.emitInfo({ race: 'nieznana_rasa_testowa' });
  env.emitInfo({ race: 'czlowiek' });
  assert.equal(env.printed.length, 2, 'po fallbacku bez timera rasa nieznana ani ta sama 0 -> 0 nie drukuja');

  env.emitInfo({ race: 'elf' });
  assert.equal(env.state.dialectId, 1);
  assert.deepEqual(env.printed, [fb, fb, engine.translate('dialect.set', { dialect: 'elf' }, 'pl')]);
  env.emitInfo({ race: 'elf' });
  assert.equal(env.printed.length, 3);
  ctrl.destroy();
  env.state.dispose();
});

test('nieznana rasa lub nieobiektowa ladunek char.info przy uzbrojonym timerze daje jeden fallback', () => {
  const env = makeEnv(undefined);
  const ctrl = createDialectAutoController(env.deps);
  ctrl.start();
  env.emitInfo(null);
  assert.equal(env.state.dialectId, 0);
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.printed.length, 1);
  assert.equal(env.printed[0], engine.translate('dialect.fallback', { dialect: 'czlowiek' }, 'pl'));
  env.emitInfo({ race: 'inna_nieznana' });
  assert.equal(env.printed.length, 1, 'bez uzbrojonego timera pozne pakiety nie wypisuja komunikatow');
  ctrl.destroy();
  env.state.dispose();
});

test('reczny wybor wygrywa z auto: cancelPending kasuje timer i spozniona rasa GMCP nie nadpisuje wyboru ani nie drukuje', () => {
  const env = makeEnv(undefined);
  const ctrl = createDialectAutoController(env.deps);
  ctrl.start();
  env.state.setDialectManual('elf');
  ctrl.cancelPending();
  assert.equal(env.clock.activeCount(), 0);
  env.emitInfo({ race: 'gnom' });
  env.clock.advance(10000);
  assert.equal(env.state.dialectId, 1);
  assert.equal(env.state.dialectMode, 'manual');
  assert.equal(env.printed.length, 0);
  ctrl.destroy();
  env.state.dispose();
});

test('zapisany tryb manual na starcie: jeden komunikat dialect.set z biezacym dialektem i zero reakcji na rase z gry', () => {
  const shared = new Map();
  const env1 = makeEnv(undefined, undefined, shared);
  env1.state.setDialectManual('elf');
  env1.state.dispose();

  const env = makeEnv('gnom', undefined, shared);
  const ctrl = createDialectAutoController(env.deps);
  ctrl.start();
  assert.equal(env.state.dialectMode, 'manual');
  assert.equal(env.state.dialectId, 1);
  assert.equal(env.requests.length, 0);
  assert.equal(env.clock.activeCount(), 0);
  assert.deepEqual(env.printed, [engine.translate('dialect.set', { dialect: 'elf' }, 'pl')]);
  env.emitInfo({ race: 'gnom' });
  assert.equal(env.state.dialectId, 1);
  assert.equal(env.printed.length, 1);
  ctrl.destroy();
  env.state.dispose();
});

test('requestAuto korzysta z lustra (jeden dialect.set, bez pending) lub wysyla zadanie; po destroy milczy i sprzata zasoby', () => {
  const env = makeEnv('krasnolud');
  const ctrl = createDialectAutoController(env.deps);
  const info = ctrl.requestAuto();
  assert.equal(env.state.dialectMode, 'auto');
  assert.equal(env.state.dialectId, 3);
  assert.equal(info.dialectId, 3);
  assert.equal(info.dialectName, 'krasnolud');
  assert.equal(info.pending, undefined);
  assert.deepEqual(env.printed, [engine.translate('dialect.set', { dialect: 'krasnolud' }, 'pl')]);
  assert.equal(env.requests.length, 0);
  ctrl.destroy();
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.listenerCount(), 0);
  const after = ctrl.requestAuto();
  assert.equal(after.dialectId, 3);
  assert.equal(env.printed.length, 1, 'kontroler po destroy nic nie wypisuje');
  env.state.dispose();

  const env2 = makeEnv(undefined);
  const ctrl2 = createDialectAutoController(env2.deps);
  const info2 = ctrl2.requestAuto();
  assert.equal(info2.dialectId, 0);
  assert.equal(info2.pending, undefined);
  assert.equal(env2.printed.length, 0);
  assert.deepEqual(env2.requests, ['char.info']);
  assert.equal(env2.clock.activeCount(), 1);
  ctrl2.destroy();
  assert.equal(env2.clock.activeCount(), 0);
  assert.equal(env2.listenerCount(), 0);
  env2.state.dispose();
});

test('integracja kompozycji z commands.js: setDialectManual przez commandState kasuje timer auto-dialektu', () => {
  const env = makeEnv(undefined);
  const ctrl = createDialectAutoController(env.deps);
  ctrl.start();
  const cs = createCommandState(env.state, ctrl);
  const r = cs.setDialectManual('elf');
  assert.equal(r.ok, true);
  assert.equal(env.clock.activeCount(), 0);
  env.emitInfo({ race: 'gnom' });
  assert.equal(env.state.dialectId, 1);
  assert.equal(env.printed.length, 0);
  ctrl.destroy();
  env.state.dispose();
});

test('profil bez charInfoSource gmcp lub rzucajace lustro przechodzi bezpiecznie do fallbacku bez zawieszenia', () => {
  const profNone = { ...profile, charInfoSource: Object.freeze({ type: 'none' }) };
  const env = makeEnv(undefined, profNone);
  const ctrl = createDialectAutoController(env.deps);
  assert.doesNotThrow(() => ctrl.start());
  assert.equal(env.state.dialectId, 0);
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.requests.length, 0);
  assert.equal(env.printed.length, 1);
  assert.equal(env.printed[0], engine.translate('dialect.fallback', { dialect: 'czlowiek' }, 'pl'));
  ctrl.requestAuto();
  assert.equal(env.printed.length, 2, 'reczna proba auto przy profilu bez gmcp ponownie raportuje fallback');
  ctrl.destroy();
  env.state.dispose();

  const env2 = makeEnv('elf');
  env2.deps.getMirrorRace = () => { throw new Error('mirror broken'); };
  const ctrl2 = createDialectAutoController(env2.deps);
  assert.doesNotThrow(() => ctrl2.start());
  assert.deepEqual(env2.requests, ['char.info']);
  assert.equal(env2.printed.length, 0);
  ctrl2.destroy();
  env2.state.dispose();
});
