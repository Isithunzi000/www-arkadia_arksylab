import { engine, profile as defaultProfile, tables as defaultTables } from './engine.js';

export const STORAGE_KEYS = Object.freeze({
  passphrase: 'passphrase',
  colors: 'colors',
  dialect: 'dialect',
  width: 'width',
  echo: 'echo',
});

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const VALID_HEX_COLOR = HEX_COLOR_RE;

export function createCharacterState(deps) {
  const profile = deps.profile ?? defaultProfile;
  const tables = deps.tables ?? defaultTables;
  const deriveKeyFn = deps.deriveKeyFn ?? ((pass) => engine.deriveKey(pass));
  const store = deps.store;
  const subscribeCharacterChange = deps.subscribeCharacterChange;

  let passphrase = '';
  let keyCache = null;
  let colors = { ...profile.defaultColors };
  let echoEnabled = false;
  let dialectMode = 'auto';
  let manualRace = null;
  let learnedRace = null;
  let disposed = false;

  function wipeKey() {
    if (keyCache) keyCache.fill(0);
    keyCache = null;
  }

  function validColor(v) {
    return typeof v === 'string' && HEX_COLOR_RE.test(v);
  }

  function dialectTableForRace(race) {
    if (race !== null && Object.hasOwn(profile.raceToDialectKey, race)) {
      const key = profile.raceToDialectKey[race];
      const tab = tables.byKey.get(key);
      if (tab) return { tab, fallback: false };
    }
    const fbKey = profile.fallbackDialectKey;
    const fb = tables.byKey.get(fbKey);
    if (!fb) throw new Error(`fallback dialect missing: ${fbKey}`);
    return { tab: fb, fallback: true };
  }

  function currentDialectInfo() {
    const { tab, fallback } = dialectMode === 'manual'
      ? dialectTableForRace(manualRace)
      : dialectTableForRace(learnedRace);
    return {
      dialectId: tab.id,
      dialectKey: tab.key,
      dialectName: profile.dialectNames[tab.key] ?? tab.key,
      fallback: dialectMode === 'auto' && fallback,
    };
  }

  function loadFromStorage() {
    wipeKey();
    echoEnabled = store.get(STORAGE_KEYS.echo, false) === true;
    const p = store.get(STORAGE_KEYS.passphrase, '');
    passphrase = typeof p === 'string' ? p : '';

    const storedColors = store.get(STORAGE_KEYS.colors, null);
    colors = {
      open: validColor(storedColors?.open) ? storedColors.open.toLowerCase() : profile.defaultColors.open,
      keyed: validColor(storedColors?.keyed) ? storedColors.keyed.toLowerCase() : profile.defaultColors.keyed,
    };

    const storedDialect = store.get(STORAGE_KEYS.dialect, null);
    learnedRace = null;
    if (storedDialect && storedDialect.mode === 'manual' && typeof storedDialect.race === 'string'
        && Object.hasOwn(profile.raceToDialectKey, storedDialect.race)) {
      dialectMode = 'manual';
      manualRace = storedDialect.race;
    } else {
      dialectMode = 'auto';
      manualRace = null;
    }
  }

  loadFromStorage();
  const unsubscribe = typeof subscribeCharacterChange === 'function'
    ? subscribeCharacterChange(() => {
      if (!disposed) api.reload();
    })
    : null;

  const api = {
    get hasPassphrase() {
      return passphrase.length > 0;
    },
    get passStateLabel() {
      return engine.translate(passphrase.length > 0 ? 'status.passSet' : 'status.passUnset', {}, profile.locale) ?? '';
    },
    get colors() {
      return { ...colors };
    },
    get echo() {
      return echoEnabled;
    },
    get dialectMode() {
      return dialectMode;
    },
    get race() {
      return dialectMode === 'manual' ? manualRace : learnedRace;
    },
    get dialectId() {
      return currentDialectInfo().dialectId;
    },
    get dialectKey() {
      return currentDialectInfo().dialectKey;
    },
    get dialectName() {
      return currentDialectInfo().dialectName;
    },
    getKey() {
      if (!passphrase) return null;
      if (!keyCache) keyCache = deriveKeyFn(passphrase);
      return keyCache;
    },
    setEcho(value) {
      echoEnabled = value === true;
      store.set(STORAGE_KEYS.echo, echoEnabled);
      return echoEnabled;
    },
    setPassphrase(value) {
      if (typeof value !== 'string' || value.length === 0) return false;
      wipeKey();
      passphrase = value;
      store.set(STORAGE_KEYS.passphrase, value);
      return true;
    },
    resetPassphrase() {
      wipeKey();
      passphrase = '';
      store.remove(STORAGE_KEYS.passphrase);
    },
    setColor(scope, hex) {
      if (scope !== 'open' && scope !== 'keyed') return false;
      if (!validColor(hex)) return false;
      const next = { ...colors, [scope]: hex.toLowerCase() };
      colors = next;
      store.set(STORAGE_KEYS.colors, next);
      return true;
    },
    resetColors() {
      colors = { ...profile.defaultColors };
      store.set(STORAGE_KEYS.colors, { ...colors });
    },
    setDialectManual(raceCode) {
      if (typeof raceCode !== 'string' || !Object.hasOwn(profile.raceToDialectKey, raceCode)) return { ok: false };
      dialectMode = 'manual';
      manualRace = raceCode;
      store.set(STORAGE_KEYS.dialect, { mode: 'manual', race: raceCode });
      return { ok: true, ...currentDialectInfo() };
    },
    setDialectModeAuto() {
      dialectMode = 'auto';
      manualRace = null;
      store.set(STORAGE_KEYS.dialect, { mode: 'auto' });
      return currentDialectInfo();
    },
    setDialectRace(race) {
      learnedRace = typeof race === 'string' && Object.hasOwn(profile.raceToDialectKey, race) ? race : null;
      return currentDialectInfo();
    },
    reload() {
      if (!disposed) loadFromStorage();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (typeof unsubscribe === 'function') {
        try { unsubscribe(); } catch { /* ignore */ }
      }
      wipeKey();
      passphrase = '';
    },
  };

  return api;
}
