export const ODM_CASE_NAMES = Object.freeze(['Mianownik', 'Dopelniacz', 'Celownik', 'Biernik', 'Narzednik', 'Miejscownik']);

const HEADER_RE = /^.+ odmienia(?:ja)? sie nastepujaco:$/;
const CASE_RE = /^\s*(Mianownik|Dopelniacz|Celownik|Biernik|Narzednik|Miejscownik): (.+?)[,.]$/;
const KEYWORDS_RE = /^\s*Rozpoznawane nazwy:\s+(.+)$/;
const ERROR_RE = /^Odmien\b/;

export const ODMIEN_TRIGGER_PATTERN =
  /(?:^.+ odmienia(?:ja)? sie nastepujaco:$|^\s*(?:Mianownik|Dopelniacz|Celownik|Biernik|Narzednik|Miejscownik): |Rozpoznawane nazwy:|^Odmien\b)/;

export const normalizeOdmianaKey = (key) => key.trim().toLowerCase();

// Cache tylko w RAM (Map), nigdy zapisywany do localStorage.
export function createOdmianaCache(capacity = 100) {
  const limit = Number.isInteger(capacity) && capacity > 0 ? capacity : 100;
  const map = new Map();
  return {
    get size() { return map.size; },
    get(key) {
      const k = normalizeOdmianaKey(key);
      const hit = map.get(k);
      if (hit === undefined) return undefined;
      map.delete(k);
      map.set(k, hit);
      return hit;
    },
    has(key) {
      return map.has(normalizeOdmianaKey(key));
    },
    set(key, value) {
      const k = normalizeOdmianaKey(key);
      if (!k) return;
      if (map.has(k)) map.delete(k);
      map.set(k, value);
      while (map.size > limit) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
    },
    clear() {
      map.clear();
    },
  };
}

function defaultClock() {
  return {
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (id) => globalThis.clearTimeout(id),
  };
}

function parseKeywords(raw) {
  const clean = raw.trim().replace(/\.+\s*$/, '');
  return clean.split(/,\s*|\s+i\s+/).map((s) => s.trim()).filter((s) => s.length > 0);
}

export function createOdmianaLearner(deps) {
  const cache = deps.cache;
  const clock = deps.clock ?? defaultClock();
  const timeoutMs = deps.timeoutMs ?? 3000;
  const minSendIntervalMs =
    typeof deps.minSendIntervalMs === 'number' && Number.isFinite(deps.minSendIntervalMs) && deps.minSendIntervalMs >= 0
      ? deps.minSendIntervalMs
      : 1100;
  const maxAttempts =
    Number.isInteger(deps.maxAttempts) && deps.maxAttempts >= 1
      ? deps.maxAttempts
      : 2;

  const queue = [];
  const queuedKeys = new Set();
  const attempts = new Map();
  let active = null;
  let timer = null;
  let paceTimer = null;
  let destroyed = false;

  const clearTimer = () => {
    if (timer !== null) {
      clock.clearTimeout(timer);
      timer = null;
    }
  };

  const clearPaceTimer = () => {
    if (paceTimer !== null) {
      clock.clearTimeout(paceTimer);
      paceTimer = null;
    }
  };

  const armTimer = () => {
    clearTimer();
    timer = clock.setTimeout(() => {
      timer = null;
      if (destroyed || !active) return;
      failActive(true);
    }, timeoutMs);
  };

  function failActive(requeueOnFailure) {
    if (!active) return;
    const key = active.key;
    active = null;
    clearTimer();
    queuedKeys.delete(key);
    if (
      requeueOnFailure &&
      !destroyed &&
      !cache.has(key) &&
      (attempts.get(key) ?? 0) < maxAttempts &&
      !queuedKeys.has(key)
    ) {
      queue.push({ key });
      queuedKeys.add(key);
    }
    pump();
  }

  function pump() {
    if (destroyed || active !== null || paceTimer !== null) return;
    while (queue.length > 0) {
      const next = queue.shift();
      queuedKeys.delete(next.key);
      const done = attempts.get(next.key) ?? 0;
      if (cache.has(next.key) || done >= maxAttempts) continue;
      attempts.set(next.key, done + 1);
      active = { key: next.key, phase: -1, cases: {} };
      paceTimer = clock.setTimeout(() => {
        paceTimer = null;
        pump();
      }, minSendIntervalMs);
      try {
        const r = deps.sendQuiet(`odmien ${next.key}`);
        if (r === false) throw new Error('sendQuiet failed');
        armTimer();
        return;
      } catch {
        active = null;
        clearTimer();
        clearPaceTimer();
        return;
      }
    }
  }

  return {
    get activeCount() { return queue.length + (active ? 1 : 0); },
    enqueueDescriptions(descs) {
      if (destroyed || !Array.isArray(descs)) return;
      for (const raw of descs) {
        if (typeof raw !== 'string') continue;
        const key = normalizeOdmianaKey(raw);
        if (!key || queue.length >= 30) continue;
        if (cache.has(key) || queuedKeys.has(key) || (attempts.get(key) ?? 0) >= maxAttempts) continue;
        queue.push({ key });
        queuedKeys.add(key);
      }
      pump();
    },
    // Wejscie: kompletna czysta linia (bez ANSI i bez \r). Wyjscie: 'eat' albo 'pass'.
    handleLine(text) {
      if (destroyed || active === null) return 'pass';
      const clean = typeof text === 'string' ? text.replace(/\r$/, '') : '';
      // Serwer oddziela naglowek i przypadki liniami pustymi — w Dargoth nie trafialy do handleLine
      // (trigger tylko na ODMIEN_TRIGGER_PATTERN). W www handleLine widzi kazda linie: puste nie przerywaja okna.
      if (clean.trim() === '') return 'pass';

      if (active.phase === -1) {
        if (HEADER_RE.test(clean)) {
          active.phase = 0;
          armTimer();
          return 'eat';
        }
        if (ERROR_RE.test(clean)) {
          failActive(true);
          return 'eat';
        }
        failActive(true);
        return 'pass';
      }

      if (active.phase >= 0 && active.phase < 6) {
        const m = CASE_RE.exec(clean);
        if (m && m[1] === ODM_CASE_NAMES[active.phase]) {
          active.cases[m[1]] = m[2].trim();
          active.phase++;
          if (active.phase === 6) {
            cache.set(active.key, { cases: { ...active.cases }, keywords: [] });
          }
          armTimer();
          return 'eat';
        }
        if (ERROR_RE.test(clean)) {
          failActive(true);
          return 'eat';
        }
        failActive(true);
        return 'pass';
      }

      const km = KEYWORDS_RE.exec(clean);
      if (km) {
        const key = active.key;
        const existing = cache.get(key);
        if (existing) cache.set(key, { cases: { ...existing.cases }, keywords: parseKeywords(km[1]) });
        clearTimer();
        active = null;
        pump();
        return 'eat';
      }
      clearTimer();
      active = null;
      pump();
      return 'pass';
    },
    getOdmianaForms(descLower) {
      return cache.get(descLower);
    },
    resetForCharacterSwitch() {
      clearTimer();
      clearPaceTimer();
      active = null;
      queue.length = 0;
      queuedKeys.clear();
      attempts.clear();
      cache.clear();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimer();
      clearPaceTimer();
      active = null;
      queue.length = 0;
      queuedKeys.clear();
      attempts.clear();
      cache.clear();
    },
  };
}
