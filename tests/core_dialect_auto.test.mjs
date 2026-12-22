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

function makeEnv(initialRace, profileOverride) {
  const storeMap = new Map();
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
    deps, state, clock, printed, requests,
    emitInfo(payload) { for (const fn of [...listeners]) fn(payload); },
    listenerCount: () => listeners.size,
  };
}

test('auto z znana rasa z lustra: natychmiast bez zadania GMCP, timera i komunikatow', () => {
  const env = makeEnv('elf');
  const ctrl = createDialectAutoController(env.deps);
  ctrl.start();
  assert.equal(env.state.dialectId, 1);
  assert.equal(env.state.dialectMode, 'auto');
  assert.equal(env.requests.length, 0);
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.printed.length, 0);
  ctrl.destroy();
  env.state.dispose();
});

test('leniwe zadanie przy braku lustra rozwiazuje sie na char.info i kasuje timer bez komunikatow', () => {
  const env = makeEnv(undefined);
  const ctrl = createDialectAutoController(env.deps);
  ctrl.start();
  assert.deepEqual(env.requests, ['char.info']);
  assert.equal(env.clock.activeCount(), 1);
  env.emitInfo({ race: 'polelf' });
  assert.equal(env.state.dialectId, 4);
  assert.equal(env.state.race, 'polelf');
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.printed.length, 0);
  env.clock.advance(10000);
  assert.equal(env.printed.length, 0);
  ctrl.destroy();
  env.state.dispose();
});

test('timeout bez odpowiedzi daje fallback czlowiek (id 0) i dokladnie jeden komunikat dialect.fallback', () => {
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
  assert.equal(env.printed.length, 1);
  assert.equal(env.printed[0], engine.translate('dialect.fallback', { dialect: 'czlowiek' }, 'pl'));
  env.clock.advance(10000);
  assert.equal(env.printed.length, 1);
  ctrl.destroy();
  env.state.dispose();
});

test('nieznana rasa w odpowiedzi GMCP przy uzbrojonym timerze daje fallback, bez timera jest ignorowana bez komunikatu', () => {
  const env = makeEnv(undefined);
  const ctrl = createDialectAutoController(env.deps);
  ctrl.start();
  env.emitInfo({ race: 'nieznana_rasa_testowa' });
  assert.equal(env.state.dialectId, 0);
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.printed.length, 1);
  env.emitInfo({ race: 'inna_nieznana' });
  assert.equal(env.printed.length, 1, 'bez uzbrojonego timera spoznione smieci nie wypisuja kolejnych komunikatow');
  ctrl.destroy();
  env.state.dispose();
});

test('reczny wybor wygrywa z auto: cancelPending kasuje timer i spozniona rasa GMCP nie nadpisuje wyboru', () => {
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

test('requestAuto korzysta z lustra lub wysyla swieze zadanie, a destroy odpina listener i timer', () => {
  const env = makeEnv('krasnolud');
  const ctrl = createDialectAutoController(env.deps);
  const info = ctrl.requestAuto();
  assert.equal(env.state.dialectMode, 'auto');
  assert.equal(env.state.dialectId, 3);
  assert.equal(info.dialectId, 3);
  assert.equal(env.requests.length, 0);
  ctrl.destroy();
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.listenerCount(), 0);
  env.state.dispose();

  const env2 = makeEnv(undefined);
  const ctrl2 = createDialectAutoController(env2.deps);
  const info2 = ctrl2.requestAuto();
  assert.equal(info2.dialectId, 0);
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
  assert.equal(env.clock.activeCount(), 0, 'timer kasowany natychmiast przez kompozycje komend');
  env.emitInfo({ race: 'gnom' });
  assert.equal(env.state.dialectId, 1);
  assert.equal(env.printed.length, 0);
  ctrl.destroy();
  env.state.dispose();
});

test('profil bez charInfoSource gmcp lub rzucajace lustro przechodzi bezpiecznie do fallbacku bez zawieszenia', () => {
  const env = makeEnv(undefined, { ...profile, charInfoSource: Object.freeze({ type: 'none' }) });
  const ctrl = createDialectAutoController(env.deps);
  assert.doesNotThrow(() => ctrl.start());
  assert.equal(env.state.dialectId, 0);
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.requests.length, 0);
  assert.equal(env.printed.length, 1);
  ctrl.destroy();
  env.state.dispose();

  const env2 = makeEnv('elf');
  env2.deps.getMirrorRace = () => { throw new Error('mirror broken'); };
  const ctrl2 = createDialectAutoController(env2.deps);
  assert.doesNotThrow(() => ctrl2.start());
  assert.deepEqual(env2.requests, ['char.info'], 'uszkodzone lustro traktowane jak brak rasy w lustrze');
  ctrl2.destroy();
  env2.state.dispose();
});
