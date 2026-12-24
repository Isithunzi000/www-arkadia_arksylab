import { engine, profile as defaultProfile } from './engine.js';

const DEFAULT_TIMEOUT_MS = 3000;

function defaultClock() {
  return {
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (id) => globalThis.clearTimeout(id),
  };
}

export function createDialectAutoController(deps) {
  const profile = deps.profile ?? defaultProfile;
  const clock = deps.clock ?? defaultClock();
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const state = deps.state;
  const getMirrorRace = deps.getMirrorRace ?? (() => undefined);

  let timer = null;
  let started = false;
  let destroyed = false;
  let unsubscribe = null;

  const clearTimer = () => {
    if (timer !== null) {
      clock.clearTimeout(timer);
      timer = null;
    }
  };

  const safeMirrorRace = () => {
    try { return getMirrorRace(); } catch { return undefined; }
  };

  const isKnownRace = (race) => typeof race === 'string' && Object.hasOwn(profile.raceToDialectKey, race);

  const printSetDialect = (dialectName) => {
    if (destroyed) return;
    const msg = engine.translate('dialect.set', { dialect: dialectName }, profile.locale);
    if (msg) deps.outputPrint(msg);
  };

  const warnFallback = () => {
    if (destroyed) return;
    const fbName = profile.dialectNames[profile.fallbackDialectKey] ?? 'czlowiek';
    const msg = engine.translate('dialect.fallback', { dialect: fbName }, profile.locale);
    if (msg) deps.outputPrint(msg);
  };

  const applyFallback = () => {
    state.setDialectRace(null);
    warnFallback();
  };

  const beginRequest = () => {
    clearTimer();
    if (destroyed) return;
    if (profile.charInfoSource?.type !== 'gmcp') {
      applyFallback();
      return;
    }
    try { deps.requestGmcp(profile.charInfoSource.request || 'char.info'); } catch { /* timer obsluzy fallback */ }
    timer = clock.setTimeout(() => {
      timer = null;
      if (destroyed || state.dialectMode !== 'auto') return;
      applyFallback();
    }, timeoutMs);
  };

  const onCharInfo = (payload) => {
    if (destroyed) return;
    if (state.dialectMode !== 'auto') return;
    const race = payload && typeof payload === 'object' ? payload.race : undefined;
    if (isKnownRace(race)) {
      const hadTimer = timer !== null;
      const prevId = state.dialectId;
      const resolved = state.setDialectRace(race);
      clearTimer();
      if (hadTimer || resolved.dialectId !== prevId) {
        printSetDialect(resolved.dialectName);
      }
      return;
    }
    if (timer !== null) {
      clearTimer();
      applyFallback();
    }
  };

  return {
    start() {
      if (started || destroyed) return;
      started = true;
      if (typeof deps.subscribeGmcpInfo === 'function') {
        const u = deps.subscribeGmcpInfo(onCharInfo);
        if (typeof u === 'function') unsubscribe = u;
      }
      if (state.dialectMode !== 'auto') {
        printSetDialect(state.dialectName);
        return;
      }
      const mr = safeMirrorRace();
      if (isKnownRace(mr)) {
        const resolved = state.setDialectRace(mr);
        printSetDialect(resolved.dialectName);
        return;
      }
      beginRequest();
    },
    requestAuto() {
      const info = state.setDialectModeAuto();
      if (destroyed) return info;
      const mr = safeMirrorRace();
      if (isKnownRace(mr)) {
        clearTimer();
        const resolved = state.setDialectRace(mr);
        printSetDialect(resolved.dialectName);
        return { dialectId: resolved.dialectId, dialectName: resolved.dialectName };
      }
      beginRequest();
      return info;
    },
    cancelPending() {
      clearTimer();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimer();
      if (unsubscribe) {
        try { unsubscribe(); } catch { /* ignore */ }
        unsubscribe = null;
      }
    },
  };
}
