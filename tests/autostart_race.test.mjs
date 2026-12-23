import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createWwwHost } from './helpers/host_www.mjs';
import { scheduleArkSylabAutostart } from '../src/arkadia_arksylab/arksylab_main.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shimSrc = fs.readFileSync(path.join(root, 'src/arkadia_arksylab/arksylab_shim.js'), 'utf8');

function manualTimers() {
  let seq = 1;
  const timers = new Map();
  return {
    setT(fn) { const id = seq++; timers.set(id, fn); return id; },
    clearT(id) { timers.delete(id); },
    tickOne() {
      const first = timers.keys().next();
      assert.equal(first.done, false, 'oczekiwano uzbrojonego timera');
      const id = first.value;
      const fn = timers.get(id);
      timers.delete(id);
      fn();
    },
    get pending() { return timers.size; },
  };
}

test('autostart: gdy modul wykona sie PRZED shimm, uruchamia sie raz po pojawieniu sie shim i kasuje timery', () => {
  const t = manualTimers();
  let calls = 0;
  const fakeHandle = { isDestroyed: () => false };
  const win = {
    listeners: {},
    setTimeout: (fn) => t.setT(fn),
    clearTimeout: (id) => t.clearT(id),
    addEventListener(name, fn) { this.listeners[name] = fn; },
  };
  win.__arksylab_main_handle__ = undefined;

  const r = scheduleArkSylabAutostart(win, {
    setTimeoutFn: (fn) => t.setT(fn),
    clearTimeoutFn: (id) => t.clearT(id),
    startFn(w) {
      calls++;
      w.__arksylab_main_handle__ = fakeHandle;
      return fakeHandle;
    },
  });
  assert.equal(r, true);
  assert.equal(calls, 0, 'bez shimu nie startuje od razu');

  t.tickOne();
  t.tickOne();
  assert.equal(calls, 0, 'przed pojawieniem sie shim nadal czeka');

  // Shim pojawia sie pozniej (inna kolejnosc content scripts w Firefoxie)
  win.__arksylab_shim = { ok: true };
  t.tickOne();
  assert.equal(calls, 1, 'start dokladnie raz po pojawieniu sie shim');
  assert.equal(win.__arksylab_main_handle__, fakeHandle);
  assert.equal(t.pending, 0, 'brak zostawionych timerow po starcie');
});

test('autostart: nigdy nie czyha nieskonczenie — limit prob i flaga no_autostart oraz pagehide zatrzymuja timery', () => {
  const t = manualTimers();
  let calls = 0;
  const win = {
    __arksylab_shim: {},
    setTimeout: (fn) => t.setT(fn),
    clearTimeout: (id) => t.clearT(id),
    addEventListener() {},
  };
  scheduleArkSylabAutostart(win, {
    maxAttempts: 7,
    setTimeoutFn: (fn) => t.setT(fn),
    clearTimeoutFn: (id) => t.clearT(id),
    startFn() { calls++; return null; },
  });
  for (let i = 0; i < 20 && t.pending > 0; i++) t.tickOne();
  assert.equal(t.pending, 0, 'po limicie prob brak timerow');
  assert.equal(calls, 7, 'dokladnie maxAttempts prob po ustawionym shim');

  // Flaga no_autostart od startu — brak timera i 0 wywolan
  const t2 = manualTimers();
  const win2 = { __arksylab_no_autostart__: true, addEventListener() {} };
  scheduleArkSylabAutostart(win2, {
    setTimeoutFn: (fn) => t2.setT(fn),
    clearTimeoutFn: (id) => t2.clearT(id),
    startFn() { calls++; return null; },
  });
  assert.equal(t2.pending, 0);

  // pagehide podczas czekania — timer zdejmowany i nie startuje pozniej
  let pagehideFn = null;
  const t3 = manualTimers();
  const win3 = {
    addEventListener(name, fn) { if (name === 'pagehide') pagehideFn = fn; },
  };
  let c3 = 0;
  scheduleArkSylabAutostart(win3, {
    setTimeoutFn: (fn) => t3.setT(fn),
    clearTimeoutFn: (id) => t3.clearT(id),
    startFn() { c3++; return { isDestroyed: () => false }; },
  });
  assert.equal(t3.pending, 1);
  assert.equal(typeof pagehideFn, 'function');
  pagehideFn();
  assert.equal(t3.pending, 0, 'pagehide czysci timer oczekiwania na shim');
  win3.__arksylab_shim = {};
  assert.equal(c3, 0);
});

test('autostart: integracyjnie z prawdziwym startArkSylab i prawdziwym shiem — pozno zaladowany shim daje dzialajaca instancje', () => {
  const h = createWwwHost();
  const t = manualTimers();
  try {
    const win = h.window;
    try {
      scheduleArkSylabAutostart(win, {
        setTimeoutFn: (fn) => t.setT(fn),
        clearTimeoutFn: (id) => t.clearT(id),
      });
      assert.equal(win.__arksylab_main_handle__, undefined);
      t.tickOne();
      h.window.eval(shimSrc);
      t.tickOne();
      const handle = win.__arksylab_main_handle__;
      assert.ok(handle && !handle.isDestroyed(), 'uchwyt main istnieje po poznym shim');
      assert.equal(t.pending, 0);
      handle.destroy();
      assert.equal(win.__arksylab_main_handle__ == null || win.__arksylab_main_handle__.isDestroyed(), true);
    } finally {
      if (win.__arksylab_main_handle__ && !win.__arksylab_main_handle__.isDestroyed()) {
        try { win.__arksylab_main_handle__.destroy(); } catch (e) {}
      }
    }
  } finally {
    h.dom.window.close();
  }
});
