// syllables.js - the 6-bit syllabic alphabet: table loading and the
// bytes <-> syllable-stream packing (4 syllables = 3 bytes, one space
// per group; SPEC-FRAME sec. 3).

import { DIALECTS_DATA } from './dialects-data.js';

export const PADDING_INDEX = 63;

// The dialect tables bundled inside the npm package, so an installed
// package works out of the box without fetching vectors/dialects.json.
export function loadDefaultDialects() {
  return loadDialects(DIALECTS_DATA);
}

export function loadDialects(raw /* parsed vectors/dialects.json */) {
  const byKey = new Map();
  const byPlCode = new Map();
  const byId = [];
  for (const [key, d] of Object.entries(raw.dialects)) {
    if (byId[d.id]) throw new Error(`duplicate dialect id ${d.id}`);
    const entry = Object.freeze({
      id: d.id, key, plCode: d.plCode,
      syllables: Object.freeze(d.syllables.slice()),
    });
    byId[d.id] = entry;
    byKey.set(key, entry);
    if (byPlCode.has(d.plCode)) throw new Error(`duplicate plCode ${d.plCode}`);
    byPlCode.set(d.plCode, entry);
  }
  for (let i = 0; i < byId.length; i++) {
    if (!byId[i]) throw new Error(`missing dialect id ${i}`);
  }
  const union = new Set();
  for (const tab of byId) for (const s of tab.syllables) union.add(s);
  return { byId, byKey, byPlCode, union };
}

export function bytesToSyllables(bytes, table) {
  const out = [];
  let sylCount = 0;
  let acc = 0, bits = 0;
  const push = (idx) => {
    if (sylCount > 0 && sylCount % 4 === 0) out.push(' ');
    out.push(table.syllables[idx]);
    sylCount++;
  };
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 6) {
      bits -= 6;
      push((acc >>> bits) & 0x3f);
      acc &= (1 << bits) - 1;
    }
  }
  if (bits > 0) {
    // final partial chunk: data in the high bits, padding ones below;
    // the exact padding bits are normative (SPEC-FRAME sec. 3)
    push(((acc << (6 - bits)) | ((1 << (6 - bits)) - 1)) & 0x3f);
  }
  if (out.length && out[out.length - 1] === ' ') out.pop();
  return out.join('');
}

// text -> { bytes, leftoverBits } ; throws on any token outside the
// table, on odd syllable counts, on malformed grouping (double spaces,
// words of other than 2 or 8 letters, except the final word which may
// also be 4 or 6 letters) and when the padding bits are not all ones.
// Case-insensitive. Index 63 is ordinary data anywhere in the stream;
// the bitstream is padded with 1-bits to the 6-bit boundary
// (SPEC-FRAME sec. 3), so the trailing 2-4 bits must read as ones.
export function syllablesToBytes(text, table) {
  if (text.length === 0) return { bytes: new Uint8Array(0), leftoverBits: 0 };
  if (/  /.test(text)) throw new Error('double space in syllable stream');
  const words = text.toLowerCase().split(' ');
  words.forEach((w, i) => {
    const last = i === words.length - 1;
    if (w.length === 8) return; // full group
    if (last && w.length % 2 === 0 && w.length >= 2 && w.length <= 8) return;
    throw new Error(`bad word length: ${w.length}`);
  });
  const tokens = text.toLowerCase().split(' ').join('').match(/.{2}/g) || [];
  const index = new Map();
  table.syllables.forEach((s, i) => index.set(s, i));
  const chunks = [];
  for (const tok of tokens) {
    if (!index.has(tok)) throw new Error(`syllable not in table: ${tok}`);
    chunks.push(index.get(tok));
  }
  const bytes = [];
  let acc = 0, bits = 0;
  for (const c of chunks) {
    acc = (acc << 6) | c; bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >>> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  // 0..4 leftover bits remain; they are the 1-bit padding and must all
  // be ones (a zero there means a corrupted or foreign stream)
  if (bits > 4) throw new Error('impossible trailing bit count');
  const paddingMask = (1 << bits) - 1;
  if (bits > 0 && acc !== paddingMask) {
    throw new Error('padding bits are not all ones');
  }
  return { bytes: new Uint8Array(bytes), leftoverBits: bits };
}
