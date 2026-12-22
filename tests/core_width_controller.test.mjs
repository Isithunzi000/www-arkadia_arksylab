import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWidthController } from '../src/arkadia_arksylab/widthController.js';
import { STORAGE_KEYS } from '../src/arkadia_arksylab/state.js';
import { engine } from '../src/arkadia_arksylab/engine.js';

function makeClock() {
  let nextId = 1, now = 0;
  const timers = new Map();
  return {
    setTimeout(fn, ms) { const id = nextId++; timers.set(id, { fn, due: now + ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      const target = now + ms;
      for (let guard = 0; guard < 1000; guard++) {
        const due = [...timers.entries()].filter(([, t]) => t.due <= target).sort((a, b) => a[1].due - b[1].due || a[0] - b[0]);
        if (!due.length) break;
        const [id, t] = due[0];
        timers.delete(id);
        now = t.due;
        t.fn();
        if (guard === 999) throw new Error('timer loop runaway');
      }
      now = target;
    },
    activeCount: () => timers.size,
  };
}

function makeEnv(initial = {}) {
  const storageMap = new Map(Object.entries(initial));
  const trace = [];
  const printed = [];
  const sent = [];
  const gmcpRequests = [];
  const listeners = new Set();
  const clock = makeClock();

  const store = {
    get: (k, def) => (storageMap.has(k) ? structuredClone(storageMap.get(k)) : def),
    set: (k, v) => {
      storageMap.set(k, structuredClone(v));
      trace.push({ op: 'persist', key: k, value: structuredClone(v) });
    },
  };

  const deps = {
    store,
    sendQuiet(cmd) {
      trace.push({ op: 'send-command', command: cmd });
      sent.push(cmd);
      return true;
    },
    outputPrint(text) {
      trace.push({ op: 'print', text });
      printed.push(text);
    },
    requestGmcp(pkg) {
      gmcpRequests.push(pkg);
      trace.push({ op: 'gmcp-request', package: pkg });
      return true;
    },
    subscribeGmcpOptions(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    clock,
  };
  return {
    deps, trace, printed, sent, gmcpRequests, clock, storageMap,
    listenerCount: () => listeners.size,
    emitOptions(payload) { for (const fn of [...listeners]) fn(structuredClone(payload)); },
  };
}

const countOp = (env, op) => env.trace.filter((e) => e.op === op).length;
const lastPrint = (env) => env.printed[env.printed.length - 1];

test('start w auto ustawia 0 z persist PRZED send-command, zapisuje oryginal i czysci timer po wlasnym echu', () => {
  const env = makeEnv();
  const ctrl = createWidthController(env.deps);
  ctrl.start();
  assert.equal(countOp(env, 'gmcp-request'), 1);
  assert.deepEqual(env.gmcpRequests, ['char.options']);
  assert.equal(env.clock.activeCount(), 1);
  ctrl.start();
  assert.equal(countOp(env, 'gmcp-request'), 1, 'idempotentny start');

  env.emitOptions({ screen_width: 80 });
  const iPersist = env.trace.findIndex((e) => e.op === 'persist');
  const iSend = env.trace.findIndex((e) => e.op === 'send-command');
  assert.ok(iPersist !== -1 && iSend > iPersist);
  assert.deepEqual(env.trace[iPersist].value, { mode: 'auto', originalWidth: 80 });
  assert.equal(env.trace[iPersist].key, STORAGE_KEYS.width);
  assert.deepEqual(env.sent, ['opcje szerokosc 0']);
  assert.equal(env.clock.activeCount(), 1);

  const before = env.printed.length;
  env.emitOptions({ screen_width: 0 });
  assert.equal(ctrl.getState().pendingInternal, null);
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.printed.length, before);
  ctrl.destroy();
});

test('timeout odczytu: dokladnie 1 ponowienie GMCP, potem width.readFailed z ostrzezeniem i 0 slepych komend', () => {
  const env = makeEnv();
  const ctrl = createWidthController(env.deps);
  ctrl.start();
  assert.equal(env.gmcpRequests.length, 1);
  env.clock.advance(1999);
  assert.equal(env.gmcpRequests.length, 1);
  env.clock.advance(1);
  assert.equal(env.gmcpRequests.length, 2);
  assert.equal(env.clock.activeCount(), 1);
  env.clock.advance(2000);
  assert.equal(env.gmcpRequests.length, 2);
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.sent.length, 0);
  const expected = engine.translate('width.readFailed', { cmd: '/arksylab', sub: 'szerokosc' }, 'pl') + ' ' +
    engine.translate('width.wrapWarn', {}, 'pl');
  assert.equal(lastPrint(env), expected);
  ctrl.destroy();
});

test('originalWidth nigdy nie jest nadpisywany pozniejszym 0, persist tylko przy zmianie', () => {
  const env = makeEnv({ width: { mode: 'auto', originalWidth: 120 } });
  const ctrl = createWidthController(env.deps);
  ctrl.start();
  env.emitOptions({ screen_width: 0 });
  assert.equal(ctrl.getState().originalWidth, 120);
  assert.equal(countOp(env, 'persist'), 0);
  assert.equal(env.sent.length, 0);
  assert.ok(lastPrint(env).includes('120'));
  ctrl.destroy();
});

test('reczna zewnetrzna zmiana szerokosci nie jest cofana i daje komunikat z ostrzezeniem, powtorka cicha', () => {
  const env = makeEnv({ width: { mode: 'auto', originalWidth: 100 } });
  const ctrl = createWidthController(env.deps);
  ctrl.start();
  env.emitOptions({ screen_width: 0 });
  const before = env.printed.length;
  env.emitOptions({ screen_width: 150 });
  assert.equal(ctrl.getState().externalOverride, true);
  assert.equal(ctrl.getState().lastKnownWidth, 150);
  assert.equal(env.printed.length, before + 1);
  assert.ok(lastPrint(env).includes('150'));
  assert.ok(lastPrint(env).includes('Ostrze'));

  const after = env.printed.length;
  env.emitOptions({ screen_width: 150 });
  assert.equal(env.printed.length, after);
  assert.equal(countOp(env, 'send-command'), 0);
  ctrl.destroy();
});

test('reset zapisuje mode off i czysci originalWidth PRZED przywroceniem, reset bez oryginalu nie wysyla', () => {
  const env = makeEnv({ width: { mode: 'auto', originalWidth: 90 } });
  const ctrl = createWidthController(env.deps);
  ctrl.start();
  env.emitOptions({ screen_width: 0 });
  env.trace.length = 0;

  ctrl.command('reset');
  const iPersist = env.trace.findIndex((e) => e.op === 'persist');
  const iSend = env.trace.findIndex((e) => e.op === 'send-command');
  assert.ok(iPersist === 0 && iSend > iPersist, JSON.stringify(env.trace));
  assert.deepEqual(env.trace[iPersist].value, { mode: 'off', originalWidth: null });
  assert.equal(env.sent[env.sent.length - 1], 'opcje szerokosc 90');
  assert.ok(lastPrint(env).includes('90'));
  assert.equal(ctrl.getState().mode, 'off');

  const before = env.printed.length;
  env.emitOptions({ screen_width: 40 });
  assert.equal(env.printed.length, before);
  ctrl.destroy();

  const env2 = makeEnv({ width: { mode: 'auto', originalWidth: null } });
  const ctrl2 = createWidthController(env2.deps);
  ctrl2.start();
  env2.trace.length = 0;
  const sentBefore = env2.sent.length;
  ctrl2.command('reset');
  assert.equal(env2.sent.length, sentBefore);
  assert.ok(lastPrint(env2).startsWith('Brak zapisanego oryginalu szerokosci.'));
  assert.equal(ctrl2.getState().mode, 'off');
  ctrl2.destroy();
});

test('tryb off z magazynu przy starcie nie zmienia szerokosci gry i ostrzega raz przy wartosci roznej od 0', () => {
  const env = makeEnv({ width: { mode: 'off', originalWidth: null } });
  const ctrl = createWidthController(env.deps);
  ctrl.start();
  env.emitOptions({ screen_width: 100 });
  assert.equal(env.sent.length, 0, 'tryb off nie wysyla komend do gry');
  assert.ok(env.printed.some((p) => p.includes('Ostrze')));
  ctrl.destroy();
});

test('czesciowe char.options bez screen_width, tablice i niecalkowite liczby sa ignorowane', () => {
  const env = makeEnv();
  const ctrl = createWidthController(env.deps);
  ctrl.start();
  env.emitOptions({ screen_width: 0 });
  env.trace.length = 0;
  for (const p of [{ autocorrect: 0 }, { screen_width: [0, 40] }, { screen_width: -5 }, { screen_width: 80.5 }, null, 'tekst']) {
    env.emitOptions(p);
  }
  assert.deepEqual(env.trace, []);
  ctrl.destroy();
});

test('command status renderuje status z parametrami bez nawiasow {}, auto wlacza tryb auto', () => {
  const env = makeEnv();
  const ctrl = createWidthController(env.deps);
  ctrl.start();
  ctrl.command('status');
  assert.ok(lastPrint(env).startsWith('Szerokosc ekranu - tryb:'));
  assert.ok(!/\{[a-zA-Z]+\}/.test(lastPrint(env)));
  ctrl.command('auto');
  assert.equal(ctrl.getState().mode, 'auto');
  ctrl.destroy();
});

test('destroy kasuje timery, odpina listener, ignoruje pozne zdarzenia i jest idempotentny', () => {
  const env = makeEnv();
  const ctrl = createWidthController(env.deps);
  ctrl.start();
  env.emitOptions({ screen_width: 80 });
  assert.ok(env.clock.activeCount() > 0);
  assert.equal(env.listenerCount(), 1);

  ctrl.destroy();
  assert.equal(env.clock.activeCount(), 0);
  assert.equal(env.listenerCount(), 0);
  const len = env.trace.length;
  assert.doesNotThrow(() => env.emitOptions({ screen_width: 50 }));
  assert.doesNotThrow(() => env.clock.advance(10000));
  assert.doesNotThrow(() => ctrl.command('auto'));
  assert.doesNotThrow(() => ctrl.destroy());
  assert.equal(env.trace.length, len);
});
