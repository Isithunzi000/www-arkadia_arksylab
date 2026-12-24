// index.js - the ArkSylab codec facade: the object a client adapter
// drives. Pure protocol logic only; I/O (triggers, GMCP, storage) is
// the adapter's job.

import { encodeFrame, decodeFrame, maxContentBytes } from './frame.js';
import { bytesToSyllables, syllablesToBytes } from './syllables.js';
import {
  matchSpeakingLine, normalizePayload, candidateScore, extractFrameCandidates,
} from './detect.js';

const SCORE_THRESHOLD = 0.8;

// Pure speech display marker carrying the dialect name (DECISIONS sec. 4).
// Falls back to profile.markers[mode] when the dialect table entry is unknown.
export function buildSpeechMarker(profile, mode, dialectId, tables) {
  const fallback = mode === 'keyed' ? profile.markers.keyed : profile.markers.open;
  const tab = Number.isInteger(dialectId) && tables && tables.byId ? tables.byId[dialectId] : null;
  if (!tab || typeof tab.key !== 'string') return fallback;
  const names = profile.dialectNames || {};
  const name = names[tab.key] ?? tab.key;
  const keyed = mode === 'keyed';
  if (profile.locale === 'pl') {
    return keyed ? `w ArkSylab dialekt ${name} (haslo):` : `w ArkSylab dialekt ${name}:`;
  }
  return keyed ? `in ArkSylab dialect ${name} (pass):` : `in ArkSylab dialect ${name}:`;
}

function orderedTables(tables, defaultDialectId) {
  const ids = [];
  if (Number.isInteger(defaultDialectId)) ids.push(defaultDialectId);
  for (let i = 0; i < tables.byId.length; i++) {
    if (!ids.includes(i)) ids.push(i);
  }
  return ids.map((i) => tables.byId[i]);
}

export function createCodec({ tables, profile }) {
  if (!tables || !profile) throw new Error('tables and profile are required');

  return {
    tables,
    profile,

    buildSpeechMarker: (mode, dialectId) => buildSpeechMarker(profile, mode, dialectId, tables),

    maxContentBytes,

    // text -> { wire, frame, dialectId, mode } ; the wire is the
    // syllable stream to place after the carrier command
    encodeForSend(text, { mode, dialectId = 0, key = null, rng } = {}) {
      const content = new TextEncoder().encode(text);
      const frame = encodeFrame({ dialectId, mode, content, key, rng });
      const wire = bytesToSyllables(frame, tables.byId[dialectId]);
      if (wire.length > profile.maxWireChars) {
        throw new Error(`wire too large: ${wire.length} > ${profile.maxWireChars}`);
      }
      return { wire, frame, dialectId, mode };
    },

    // syllable payload -> { text, mode, dialectId, skipTokens } | null
    // handles the recipient/adverb prefix scan and the per-table try
    decodePayload(payload, { key = null, defaultDialectId } = {}) {
      const normalized = normalizePayload(payload);
      if (candidateScore(normalized, tables.union) < SCORE_THRESHOLD) return null;
      const candidates = extractFrameCandidates(normalized, tables);
      const tryTables = orderedTables(tables, defaultDialectId);
      for (const cand of candidates) {
        for (const tab of tryTables) {
          let decoded;
          try {
            decoded = syllablesToBytes(cand.frameText, tab);
          } catch {
            continue;
          }
          const frame = decodeFrame(decoded.bytes, { key });
          if (frame === null || frame.dialectId !== tab.id) continue;
          return {
            text: new TextDecoder('utf-8', { fatal: false }).decode(frame.content),
            mode: frame.mode,
            dialectId: frame.dialectId,
            skipTokens: cand.skipTokens,
          };
        }
      }
      return null;
    },

    // a full game line -> { matched: false } | { matched: true, line,
    // mode, dialectId, content, skipTokens }; the original prefix is
    // preserved byte for byte (DECISIONS sec. 4, the one-line
    // invariant)
    processLine(line, { key = null, defaultDialectId } = {}) {
      const clean = String(line).replace(/[\r\n]/g, '');
      const m = matchSpeakingLine(clean);
      if (!m) return { matched: false };
      const decoded = this.decodePayload(m.payload, { key, defaultDialectId });
      if (!decoded) return { matched: false };
      const prefix = clean.slice(0, clean.length - m.payload.length);
      const marker = buildSpeechMarker(profile, decoded.mode, decoded.dialectId, tables);
      return {
        matched: true,
        line: `${prefix}${marker} ${decoded.text}`,
        mode: decoded.mode,
        dialectId: decoded.dialectId,
        content: decoded.text,
        skipTokens: decoded.skipTokens,
      };
    },
  };
}

export * from './crypto.js';
export * from './frame.js';
export * from './syllables.js';
export * from './detect.js';
export * from './messages.js';
export * from './sendcheck.js';
export * from './speechparse.js';
export * from './targetparse.js';
export * from './commands.js';
export * from './width.js';
export { arkadiaProfile } from './profile/arkadia.js';
export { genericProfile, createGenericProfile } from './profile/generic.js';
