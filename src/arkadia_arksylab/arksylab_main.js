import { engine, codec, profile } from './engine.js';
import { createCharacterState } from './state.js';
import { createAsAshHandler } from './send.js';
import { decideSpeechLine } from './receive.js';
import {
  runPluginCommand, createArkSylabCommandHandler, createCommandState, formatDialectStatusLabel,
} from './commands.js';
import { createOdmianaCache, createOdmianaLearner } from './odmianaCache.js';
import { createWidthController } from './widthController.js';
import { createDialectAutoController } from './dialectAuto.js';
import { createColorsPopup } from './colorsPopup.js';

export const PLUGIN_VERSION = '1.0.6';
export const PLUGIN_DESCRIPTION =
  'Sylabowy kamuflaż mowy w oficjalnym kliencie WWW: tryb otwarty i z hasłem (alias /arksylab pomoc)';
export const PLUGIN_NAME = 'ArkSylab';
export const stableId = 'arksylab';

const CMD_PLUGIN_RX = /^\s*\/arksylab(?:\s+([\s\S]*))?$/i;
const PASS_CMD_RX = /^\s*\/arksylab\s+(?:haslo|pass)(?:\s|$)/i;

function positiveId(v) {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function createArkSylabInstance(deps = {}) {
  const win = deps.win ?? window;
  const doc = deps.doc ?? win.document;
  const shim = deps.shim ?? win.__arksylab_shim;
  if (!shim) throw new Error('arksylab_shim niedostepny');

  let ls = null;
  try { ls = deps.localStorage ?? win.localStorage; } catch (e) { ls = null; }

  let destroyed = false;
  let currentCharId = null;
  let lastKnownGmcpRace = null;
  let lastRoomSig = '';
  let sweepTimer = null;
  const charChangeSubs = new Set();
  const tempStore = new Map();

  function mirrorCharId() {
    try { return positiveId(win.Game?.data?.char?.id); } catch (e) { return null; }
  }

  function mirrorRace() {
    try {
      const r = win.Game?.data?.char?.race;
      if (typeof r === 'string' && r) return r;
    } catch (e) { /* ignore */ }
    return lastKnownGmcpRace;
  }

  try {
    const r0 = win.Game?.data?.char?.race;
    if (typeof r0 === 'string' && r0) lastKnownGmcpRace = r0;
  } catch (e) { /* ignore */ }
  currentCharId = mirrorCharId();

  function storageKey() { return 'arksylab:' + currentCharId; }

  function readBag() {
    if (currentCharId === null || !ls) return null;
    try {
      const raw = ls.getItem(storageKey());
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? { ...parsed } : {};
    } catch (e) { return {}; }
  }

  function writeBag(bag) {
    if (currentCharId === null || !ls) return false;
    try {
      ls.setItem(storageKey(), JSON.stringify(bag));
      return true;
    } catch (e) { return false; }
  }

  // Magazyn widoczny dla state i widthController: per postac w localStorage,
  // a zanim poznamy char.id — tylko tymczasowa mapa w RAM (0 zapisu do localStorage).
  const store = {
    get(key, def) {
      if (currentCharId === null) return tempStore.has(key) ? tempStore.get(key) : def;
      const bag = readBag();
      if (!bag || !Object.prototype.hasOwnProperty.call(bag, key)) return def;
      return bag[key];
    },
    set(key, value) {
      if (currentCharId === null) { tempStore.set(key, value); return; }
      const bag = readBag() || {};
      bag[key] = value;
      writeBag(bag);
    },
    remove(key) {
      if (currentCharId === null) { tempStore.delete(key); return; }
      const bag = readBag() || {};
      delete bag[key];
      if (Object.keys(bag).length === 0) {
        try { if (ls) ls.removeItem(storageKey()); } catch (e) { /* ignore */ }
      } else writeBag(bag);
    },
  };

  function subscribeCharacterChange(cb) {
    charChangeSubs.add(cb);
    return () => charChangeSubs.delete(cb);
  }

  function notifyCharChange() {
    const list = Array.from(charChangeSubs);
    for (const cb of list) {
      try { cb(currentCharId); } catch (e) { /* ignore */ }
    }
  }

  function setCurrentCharId(id) {
    const next = id === null ? null : positiveId(id);
    if (next === currentCharId || destroyed) return false;
    currentCharId = next;
    tempStore.clear();
    notifyCharChange();
    return true;
  }

  // 1. State rejestruje wlasny reload jako PIERWSZY sluchacz zmiany postaci.
  const state = createCharacterState({ store, subscribeCharacterChange });

  const odmCache = createOdmianaCache(100);
  const learner = createOdmianaLearner({
    cache: odmCache,
    sendQuiet: (cmd) => shim.sendQuiet(cmd),
  });

  function makeWidth() {
    return createWidthController({
      store,
      sendQuiet: (cmd) => shim.sendQuiet(cmd),
      requestGmcp: (pkg) => shim.requestGmcp(pkg),
      outputPrint: (text) => shim.outputPrint(text),
      subscribeGmcpOptions: (cb) => shim.onGmcpOptions(cb),
    });
  }

  function makeDialectAuto() {
    return createDialectAutoController({
      state,
      requestGmcp: (pkg) => shim.requestGmcp(pkg),
      outputPrint: (text) => shim.outputPrint(text),
      subscribeGmcpInfo: (cb) => shim.onGmcpInfo(cb),
      getMirrorRace: () => mirrorRace(),
    });
  }

  let widthCtrl = makeWidth();
  let dialectAuto = makeDialectAuto();

  // Stabilny delegat dla createCommandState — po zmianie postaci wola nowy kontroler.
  const dialectAutoDelegate = {
    cancelPending: () => dialectAuto.cancelPending(),
    requestAuto: () => dialectAuto.requestAuto(),
  };

  let popup = createColorsPopup({
    state,
    doc,
    colorsChanged: () => { if (popup) popup.refresh(); },
  });

  const commandState = createCommandState(state, dialectAutoDelegate);

  const runLocalCommand = createArkSylabCommandHandler({
    state: commandState,
    outputPrint: (text) => shim.outputPrint(text),
    openColors: (scope) => popup.open(scope),
    colorsChanged: () => popup.refresh(),
    onDialectAuto: () => dialectAuto.requestAuto(),
    widthCommand: (action) => widthCtrl.command(action),
    getDialectStatusLabel: () => formatDialectStatusLabel(state),
  });

  const runAsAsh = createAsAshHandler({
    sendQuiet: (cmd) => shim.sendQuiet(cmd),
    outputPrint: (text) => shim.outputPrint(text),
    getObjects: () => shim.getObjects(),
    hasPassphrase: () => state.hasPassphrase,
    getKey: () => state.getKey(),
    getDialectId: () => state.dialectId,
    getOdmianaForms: (key) => learner.getOdmianaForms(key),
  });

  // 2. Druga kolejnosc rejestracji: po state.reload() resetujemy cache i kontrolery (wzór index.ts Dargoth).
  charChangeSubs.add(() => {
    learner.resetForCharacterSwitch();
    lastRoomSig = '';
    widthCtrl.destroy();
    widthCtrl = makeWidth();
    widthCtrl.start();
    dialectAuto.destroy();
    dialectAuto = makeDialectAuto();
    dialectAuto.start();
  });

  function commandHandler(raw) {
    try {
      if (typeof raw === 'string' && CMD_PLUGIN_RX.test(raw)) {
        if (currentCharId === null && PASS_CMD_RX.test(raw)) {
          shim.outputPrint('ArkSylab czeka na dane postaci z gry — spróbuj za chwilę.');
          return true;
        }
        return runLocalCommand(raw) !== false;
      }
      return runAsAsh(raw);
    } catch {
      try { shim.outputPrint('Błąd komendy ArkSylab.'); } catch (e) { /* ignore */ }
      return true;
    }
  }

  function lineHandler(clean) {
    try {
      if (learner.handleLine(clean) === 'eat') return { action: 'mask' };
      return decideSpeechLine(clean, {
        getKey: () => state.getKey(),
        getDialectId: () => state.dialectId,
        getColors: () => state.colors,
        getEcho: () => state.echo,
      });
    } catch {
      return { action: 'pass' };
    }
  }

  function prefetchRoomOdmiana() {
    if (destroyed) return;
    try {
      const objs = shim.getObjects() || [];
      let selfNum = null;
      try { selfNum = win.Game?.data?.char?.object_num ?? null; } catch (e) { selfNum = null; }
      const descs = [];
      for (const o of objs) {
        if (!o) continue;
        if (selfNum !== null && Number(o.num) === Number(selfNum)) continue;
        const d = typeof o.desc === 'string' ? o.desc.trim() : '';
        if (d) descs.push(d);
      }
      if (!descs.length) return;
      const sig = descs.join('|');
      if (sig === lastRoomSig) return;
      lastRoomSig = sig;
      learner.enqueueDescriptions(descs);
    } catch { /* ignore */ }
  }

  shim.setLineHandler(lineHandler);
  shim.setCommandHandler(commandHandler);

  const offInfo = shim.onGmcpInfo((payload) => {
    if (!payload || typeof payload !== 'object') return;
    if (typeof payload.race === 'string' && payload.race) lastKnownGmcpRace = payload.race;
    const id = positiveId(payload.id);
    if (id !== null) setCurrentCharId(id);
  });
  const offObjects = shim.onObjectsEvent(() => prefetchRoomOdmiana());

  widthCtrl.start();
  dialectAuto.start();

  if (typeof win.setInterval === 'function') {
    sweepTimer = win.setInterval(() => {
      const id = mirrorCharId();
      if (id !== null) setCurrentCharId(id);
    }, 1000);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (sweepTimer !== null) {
      try { win.clearInterval(sweepTimer); } catch (e) { /* ignore */ }
      sweepTimer = null;
    }
    try { shim.setLineHandler(null); } catch (e) { /* ignore */ }
    try { shim.setCommandHandler(null); } catch (e) { /* ignore */ }
    for (const u of [offInfo, offObjects]) {
      if (typeof u === 'function') { try { u(); } catch (e) { /* ignore */ } }
    }
    try { widthCtrl.destroy(); } catch (e) { /* ignore */ }
    try { dialectAuto.destroy(); } catch (e) { /* ignore */ }
    try { learner.destroy(); } catch (e) { /* ignore */ }
    try { state.dispose(); } catch (e) { /* ignore */ }
    try { popup.destroy(); } catch (e) { /* ignore */ }
    tempStore.clear();
    charChangeSubs.clear();
    try { shim.destroy(); } catch (e) { /* ignore */ }
  }

  return {
    destroy,
    isDestroyed: () => destroyed,
    getState: () => state,
    getLearner: () => learner,
    getCodec: () => codec,
    getColorsPopup: () => popup,
    getWidthController: () => widthCtrl,
    getDialectAuto: () => dialectAuto,
    getCurrentCharId: () => currentCharId,
    prefetchRoomOdmiana,
  };
}

export function startArkSylab(winObj) {
  const w = winObj ?? (typeof window !== 'undefined' ? window : null);
  if (!w || !w.__arksylab_shim) return null;
  if (w.__arksylab_main_handle__ && !w.__arksylab_main_handle__.isDestroyed()) {
    return w.__arksylab_main_handle__;
  }

  const inst = createArkSylabInstance({ win: w, doc: w.document });
  let pageListener = null;

  const handle = {
    ...inst,
    destroy() {
      if (pageListener) {
        try { w.removeEventListener('pagehide', pageListener); } catch (e) { /* ignore */ }
        pageListener = null;
      }
      inst.destroy();
      if (w.__arksylab_main_handle__ === handle) {
        try { delete w.__arksylab_main_handle__; } catch (e) { w.__arksylab_main_handle__ = null; }
      }
    },
  };

  pageListener = () => { handle.destroy(); };
  if (typeof w.addEventListener === 'function') w.addEventListener('pagehide', pageListener);
  w.__arksylab_main_handle__ = handle;
  return handle;
}

// Autostart odporny na kolejnosc wykonania content scripts: w Firefoxie skrypt MAIN
// (shim) bywa wykonywany po wykonaniu ciala modulu ESM z loadera. Gdy shima jeszcze nie
// ma, probujemy ponownie w ograniczonym oknie i zawsze sprzatamy timer po starcie / pagehide.
export function scheduleArkSylabAutostart(win, deps = {}) {
  const w = win;
  if (!w || w.__arksylab_no_autostart__) return false;
  const startFn = typeof deps.startFn === 'function' ? deps.startFn : startArkSylab;
  const setT = deps.setTimeoutFn || ((fn, ms) => w.setTimeout(fn, ms));
  const clearT = deps.clearTimeoutFn || ((id) => w.clearTimeout(id));
  const maxAttempts = Number.isInteger(deps.maxAttempts) && deps.maxAttempts > 0 ? deps.maxAttempts : 50;
  const intervalMs = typeof deps.intervalMs === 'number' ? deps.intervalMs : 100;

  let timerId = null;
  let attempts = 0;
  let stopped = false;
  const stop = () => {
    if (timerId !== null) {
      try { clearT(timerId); } catch (e) { /* ignore */ }
      timerId = null;
    }
    stopped = true;
  };
  const tick = () => {
    if (stopped) return;
    if (w.__arksylab_no_autostart__) { stop(); return; }
    const existing = w.__arksylab_main_handle__;
    if (existing && typeof existing.isDestroyed === 'function' && !existing.isDestroyed()) { stop(); return; }
    if (w.__arksylab_shim) {
      try {
        const h = startFn(w);
        if (h) { stop(); return; }
      } catch (e) { /* kolejna proba w limicie */ }
    }
    attempts += 1;
    if (attempts >= maxAttempts) { stop(); return; }
    timerId = setT(tick, intervalMs);
  };
  if (typeof w.addEventListener === 'function') {
    w.addEventListener('pagehide', stop, { once: true });
  }
  tick();
  return true;
}

if (typeof window !== 'undefined' && window) {
  scheduleArkSylabAutostart(window);
}
