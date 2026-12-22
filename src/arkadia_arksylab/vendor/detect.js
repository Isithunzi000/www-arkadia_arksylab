// detect.js - speaking-line recognition, payload normalization and
// candidate extraction (SPEC-FRAME sec. 4, DECISIONS sec. 6).

// In-game shapes (LINE-FORMATS): foreign lines carry a subject and one
// of mowi|szepcze|krzyczy; own echoes are Mowisz|Szepczesz|Krzyczysz
// with no subject. Space before the colon appears in both variants;
// the payload must be non-empty.
export const LINE_PATTERN =
  /^(?:(?<kto>.{1,120}?) )?(?<verb>mowisz|mowi|szepczesz|szepcze|krzyczysz|krzyczy)\b(?<mid>[^:]{0,200})?: ?(?<payload>.+)$/i;

// autocorrect may capitalize the first letter and append a dot; both
// option states normalize to the same string (idempotent)
export function normalizePayload(text) {
  return text.toLowerCase().replace(/[^a-z ]+$/, '');
}

// -> { kto, verb, mid, payload } | null ; groups are raw (not
// normalized) - the caller preserves the original for display
export function matchSpeakingLine(line) {
  // JS `.` excludes CR and LF: strip line-break characters so raw
  // telnet lines ending in \r\n match like clean trigger strings.
  const clean = String(line).replace(/[\r\n]/g, '');
  const m = LINE_PATTERN.exec(clean);
  if (!m || !m.groups) return null;
  return {
    kto: m.groups.kto ?? '',
    verb: m.groups.verb.toLowerCase(),
    mid: m.groups.mid ?? '',
    payload: m.groups.payload,
  };
}

function tokenHits(token, union) {
  if (!/^[a-z]{2,8}$/.test(token) || token.length % 2 !== 0) return null;
  const units = token.length / 2;
  for (let i = 0; i < token.length; i += 2) {
    if (!union.has(token.slice(i, i + 2))) return null;
  }
  return units;
}

// fraction of the 2-letter units that are syllables of the union;
// a non-syllable token counts as one unit (DECISIONS sec. 6: >= 0.8)
export function candidateScore(payload, union) {
  const tokens = payload.split(' ').filter((t) => t.length > 0);
  let hits = 0, total = 0;
  for (const tok of tokens) {
    const h = tokenHits(tok, union);
    if (h === null) total += 1;
    else { hits += h; total += h; }
  }
  return total === 0 ? 0 : hits / total;
}

const MAX_SKIP_TOKENS = 8;

// Split-point scan (SPEC-FRAME sec. 4.1): the wire frame may be
// preceded by a recipient phrase or a ppowiedz adverb (1-8 tokens,
// e.g. `do jednej z kelnerek`). For S = 0..8 skipped leading tokens,
// the remainder is a candidate when every token is a syllable word of
// the union in valid wire grouping (full 8-letter words, the final
// word may also be 4 or 6 letters). Returns candidates in scan order.
export function extractFrameCandidates(payload, tables) {
  const tokens = payload.split(' ').filter((t) => t.length > 0);
  const out = [];
  for (let skip = 0; skip <= MAX_SKIP_TOKENS && skip < tokens.length; skip++) {
    const rest = tokens.slice(skip);
    if (rest.length === 0) continue;
    let shapeOk = true;
    for (let i = 0; i < rest.length; i++) {
      const tok = rest[i];
      const h = tokenHits(tok, tables.union);
      if (h === null) { shapeOk = false; break; }
      if (i < rest.length - 1 && tok.length !== 8) { shapeOk = false; break; }
    }
    if (!shapeOk) continue;
    out.push({ skipTokens: skip, frameText: rest.join(' ') });
  }
  return out;
}
