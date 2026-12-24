// targetparse.js - pure recipient splitter (layers A, B, C).
// Input data arrives only via callbacks `deps.getObjects()` and
// `deps.getOdmianaForms(lowerBase)`. Zero I/O, zero GMCP API calls,
// zero game commands, zero timers.

const CASE_NAMES = Object.freeze(['Mianownik', 'Dopelniacz', 'Celownik', 'Biernik', 'Narzednik', 'Miejscownik']);

function trim(s) {
  return String(s == null ? '' : s).trim();
}

function tokensOf(s) {
  const t = trim(s);
  return t ? t.split(/\s+/) : [];
}

function splitFirstToken(text) {
  const t = trim(text);
  if (!t) return { first: '', after: '' };
  const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(t);
  return { first: m ? m[1] : t, after: m && m[2] ? m[2].trim() : '' };
}

function listObjects(deps) {
  try {
    const list = deps && typeof deps.getObjects === 'function' ? (deps.getObjects() || []) : [];
    if (!Array.isArray(list)) return [];
    return list.filter((o) => o && typeof o === 'object' && o.avatar !== true);
  } catch {
    return [];
  }
}

function commonPrefixLen(a, b) {
  const m = Math.min(a.length, b.length);
  let i = 0;
  while (i < m && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

// Strict match: exact case-insensitive equality, or common prefix covering
// the shorter word with length >= 3, or >= 4 prefix chars with delta <= 3.
// Lengths are UTF-16 code units (identical to JS String.prototype.length).
export function wordsMatch(typed, base) {
  const a = String(typed == null ? '' : typed).toLowerCase();
  const b = String(base == null ? '' : base).toLowerCase();
  if (!a || !b) return false;
  const m = Math.min(a.length, b.length);
  const l = commonPrefixLen(a, b);
  return a === b || (l === m && m >= 3) || (l >= 4 && m - l <= 3);
}

// Relaxed adjective-only match used inside Warstwa B ordered subsequences:
// strict rule OR a short 4-char stem losing at most 1 char (`duzy` -> `duzego`).
export function adjectiveWordsMatch(typed, base) {
  if (wordsMatch(typed, base)) return true;
  const a = String(typed == null ? '' : typed).toLowerCase();
  const b = String(base == null ? '' : base).toLowerCase();
  if (!a || !b) return false;
  const m = Math.min(a.length, b.length);
  const l = commonPrefixLen(a, b);
  return l >= 3 && m - l <= 2;
}

export function buildPhrasePool(deps, preferCase) {
  const byKey = new Map();
  const add = (phrase, prefer) => {
    if (typeof phrase !== 'string') return;
    const trimmed = trim(phrase);
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    const prev = byKey.get(key);
    byKey.set(key, { key, len: trimmed.length, prefer: Boolean(prefer || (prev && prev.prefer)) });
  };
  for (const o of listObjects(deps)) {
    if (typeof o.desc !== 'string' || !trim(o.desc)) continue;
    const base = trim(o.desc);
    const lowerBase = base.toLowerCase();
    add(base, false);
    const forms = deps && typeof deps.getOdmianaForms === 'function' ? deps.getOdmianaForms(lowerBase) : undefined;
    if (forms && forms.cases && typeof forms.cases === 'object') {
      for (const cn of CASE_NAMES) add(forms.cases[cn], cn === preferCase);
    }
    if (forms && Array.isArray(forms.keywords)) {
      for (const kw of forms.keywords) add(kw, false);
    }
  }
  return [...byKey.values()];
}

function findExplicitObjectToken(firstToken, deps, options) {
  if (/^ob_\d+$/.test(firstToken)) return firstToken;
  if (options && options.allowShortcuts === true && firstToken.startsWith('@') && firstToken.length > 1) {
    const short = firstToken.slice(1).toLowerCase();
    const hit = listObjects(deps).find(
      (o) => o.shortcut !== undefined && String(o.shortcut).toLowerCase() === short);
    if (hit && hit.num !== undefined) return `ob_${hit.num}`;
  }
  return null;
}

// Warstwa B: longest `k` (1 <= k <= min(n, typedCount)) such that:
// - typed[k-1] matches the noun descWords[n-1] via strict wordsMatch, and
// - typed[0..k-2] is an ordered subsequence of adjectives descWords[0..n-2]
//   via adjectiveWordsMatch (omitting desc adjectives is allowed, omitting
//   typed words is not).
// Global winner: largest k across all objects; ties broken deterministically by
// fewer omitted adjectives (`skipped = n - k`) and then first GMCP array index.
// Output target/content depend only on k and typedWords, never on object order.
function matchSpanByDesc(trimmed, deps) {
  const typedWords = tokensOf(trimmed);
  if (typedWords.length === 0) return null;
  let bestK = 0;
  let bestSkipped = Infinity;
  let bestObjIdx = Infinity;
  const objs = listObjects(deps);
  for (let oi = 0; oi < objs.length; oi++) {
    const o = objs[oi];
    if (typeof o.desc !== 'string' || !trim(o.desc)) continue;
    const descWords = tokensOf(o.desc);
    const n = descWords.length;
    if (n === 0) continue;
    const noun = descWords[n - 1];
    const kMax = Math.min(n, typedWords.length);
    for (let k = kMax; k >= 1; k--) {
      if (k < bestK || (k === bestK && n - k >= bestSkipped)) break;
      if (!wordsMatch(typedWords[k - 1], noun)) continue;
      // Greedy ordered subsequence match over adjectives descWords[0..n-2].
      let adji = 0;
      let ok = true;
      for (let ti = 0; ti < k - 1; ti++) {
        while (adji <= n - 2 && !adjectiveWordsMatch(typedWords[ti], descWords[adji])) adji++;
        if (adji > n - 2) { ok = false; break; }
        adji++;
      }
      if (!ok) continue;
      const skipped = n - k;
      if (k > bestK || skipped < bestSkipped || (skipped === bestSkipped && oi < bestObjIdx)) {
        bestK = k;
        bestSkipped = skipped;
        bestObjIdx = oi;
      }
      // k loop goes descending, so smaller k cannot beat this object.
      break;
    }
  }
  if (bestK === 0) return null;
  return {
    target: typedWords.slice(0, bestK).join(' '),
    content: typedWords.slice(bestK).join(' '),
  };
}

export function pickTarget(text, preferCase, allowSingleWordFallback, deps, options = {}) {
  const trimmed = trim(text);
  if (!trimmed) return { error: 'missing' };
  const { first, after } = splitFirstToken(trimmed);

  // Warstwa A: explicit token and cached/inflected phrase pool.
  const explicit = findExplicitObjectToken(first, deps, options);
  if (explicit) {
    if (!after) return { error: 'missing' };
    return { target: explicit, content: after };
  }

  const pool = buildPhrasePool(deps, preferCase);
  const lower = trimmed.toLowerCase();
  let best = null;
  for (const entry of pool) {
    if (!lower.startsWith(entry.key)) continue;
    if (trimmed.length > entry.len && !/\s/.test(trimmed.charAt(entry.len))) continue;
    if (!best || entry.len > best.len || (entry.len === best.len && entry.prefer && !best.prefer)) {
      best = entry;
    }
  }
  if (best) {
    const content = trimmed.slice(best.len).trim();
    if (!content) return { error: 'missing' };
    return { target: trimmed.slice(0, best.len), content };
  }

  // Warstwa B: subsequence span on passive GMCP desc.
  const span = matchSpanByDesc(trimmed, deps);
  if (span) {
    if (!span.content) return { error: 'missing' };
    return span;
  }

  // Warstwa C: single-word keyword fallback (server validates or rejects silently).
  void allowSingleWordFallback;
  if (!after) return { error: 'missing' };
  return { target: first, content: after };
}
