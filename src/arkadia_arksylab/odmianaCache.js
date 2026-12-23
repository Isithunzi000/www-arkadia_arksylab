export const ODM_CASE_NAMES = Object.freeze(['Mianownik', 'Dopelniacz', 'Celownik', 'Biernik', 'Narzednik', 'Miejscownik']);

const HEADER_RE = /^(.+) odmienia(?:ja)? sie nastepujaco:$/;
const CASE_RE = /^\s*(Mianownik|Dopelniacz|Celownik|Biernik|Narzednik|Miejscownik): (.+?)[,.]$/;
const KEYWORDS_RE = /^\s*Rozpoznawane nazwy:\s+(.+)$/;

export const ODMIEN_TRIGGER_PATTERN =
  /(?:^.+ odmienia(?:ja)? sie nastepujaco:$|^\s*(?:Mianownik|Dopelniacz|Celownik|Biernik|Narzednik|Miejscownik): |Rozpoznawane nazwy:|^Odmien\b)/;

export const normalizeOdmianaKey = (key) => key.trim().toLowerCase();

// Cache tylko w pamieci (Map), nigdy zapisywany do localStorage.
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

function parseKeywords(raw) {
  const clean = raw.trim().replace(/\.+\s*$/, '');
  return clean.split(/,\s*|\s+i\s+/).map((s) => s.trim()).filter((s) => s.length > 0);
}

/**
 * Wylacznie pasywny czytnik: nigdy nie wysyla odmien i nigdy nie chowa linii.
 * Zapamietuje kompletne bloki 6 przypadkow w scislej kolejnosci (bez timerow).
 */
export function createOdmianaReader(deps) {
  const cache = deps.cache;
  let pending = null;
  let lastEntry = null;
  let committedKeys = [];
  let canAttachKeywords = false;
  let destroyed = false;

  const clearTransient = () => {
    pending = null;
    lastEntry = null;
    committedKeys = [];
    canAttachKeywords = false;
  };

  return {
    handleLine(rawText) {
      if (destroyed || typeof rawText !== 'string') return;
      const clean = rawText.replace(/\r$/, '');
      if (clean.trim() === '') return;

      const hm = HEADER_RE.exec(clean);
      if (hm) {
        clearTransient();
        pending = { headerKey: normalizeOdmianaKey(hm[1]), cases: {}, expectedIdx: 0 };
        return;
      }

      const km = KEYWORDS_RE.exec(clean);
      if (km) {
        if (canAttachKeywords && lastEntry) {
          const next = { cases: { ...lastEntry.cases }, keywords: parseKeywords(km[1]) };
          const keys = new Set(committedKeys);
          for (const kw of next.keywords) {
            const nk = normalizeOdmianaKey(kw);
            if (nk) keys.add(nk);
          }
          lastEntry = next;
          committedKeys = [...keys];
          for (const k of committedKeys) cache.set(k, lastEntry);
        }
        clearTransient();
        return;
      }

      const cm = CASE_RE.exec(clean);
      if (cm) {
        canAttachKeywords = false;
        lastEntry = null;
        committedKeys = [];
        if (pending) {
          if (cm[1] === ODM_CASE_NAMES[pending.expectedIdx]) {
            pending.cases[cm[1]] = cm[2].trim();
            pending.expectedIdx++;
            if (pending.expectedIdx === ODM_CASE_NAMES.length) {
              lastEntry = { cases: { ...pending.cases }, keywords: [] };
              const keys = new Set();
              if (pending.headerKey) keys.add(pending.headerKey);
              const mian = normalizeOdmianaKey(lastEntry.cases.Mianownik || '');
              if (mian) keys.add(mian);
              committedKeys = [...keys];
              for (const k of committedKeys) cache.set(k, lastEntry);
              pending = null;
              canAttachKeywords = true;
            }
          } else {
            pending = null;
          }
        }
        return;
      }

      clearTransient();
    },

    getOdmianaForms(descLower) {
      if (typeof descLower !== 'string') return undefined;
      return cache.get(normalizeOdmianaKey(descLower));
    },

    resetForCharacterSwitch() {
      clearTransient();
      cache.clear();
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTransient();
      cache.clear();
    },
  };
}
