// frame.js - the binary frame (SPEC-FRAME sec. 2): 3-byte header,
// open mode (plaintext + CRC-8/SMBUS) and keyed mode (nonce +
// ChaCha20-Poly1305, the 3-byte header as additional authenticated
// data).

import { chacha20Poly1305Encrypt, chacha20Poly1305Decrypt, defaultRng } from './crypto.js';

export const FRAME_VERSION = 1;
export const DIALECT_COUNT = 8;
export const CRC8_POLY = 0x07; // CRC-8, MSB-first, init 0x00

// Capacity (SPEC-FRAME sec. 5): the wire payload of one game line is
// capped at 3736 chars; the syllabic encoding costs 9 chars per 3
// bytes (8 letters + 1 space per group; the last group carries no
// trailing space), so the largest frame that still fits is
// floor((3736 + 1) / 9) * 3 = 415 * 3 = 1245 bytes.
export const MAX_WIRE_CHARS = 3736;
const BYTES_PER_GROUP = 3;
const CHARS_PER_GROUP = 9;
const GROUPS = Math.floor((MAX_WIRE_CHARS + 1) / CHARS_PER_GROUP);
export const MAX_FRAME_BYTES = GROUPS * BYTES_PER_GROUP;
if (GROUPS * CHARS_PER_GROUP - 1 > MAX_WIRE_CHARS) {
  throw new Error('capacity constant mismatch');
}

const HEADER_BYTES = 3;
const CRC_BYTES = 1;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export function maxContentBytes(mode) {
  if (mode === 'open') return GROUPS * BYTES_PER_GROUP - HEADER_BYTES - CRC_BYTES;
  if (mode === 'keyed') {
    return GROUPS * BYTES_PER_GROUP - HEADER_BYTES - NONCE_BYTES - TAG_BYTES;
  }
  throw new Error(`unknown mode: ${mode}`);
}

export function crc8(bytes) {
  let crc = 0x00;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x80 ? ((crc << 1) ^ CRC8_POLY) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
}

export function encodeFrame({ dialectId, mode, content, key = null, rng = defaultRng }) {
  if (!Number.isInteger(dialectId) || dialectId < 0 || dialectId >= DIALECT_COUNT) {
    throw new Error(`dialect id out of range: ${dialectId}`);
  }
  if (mode !== 'open' && mode !== 'keyed') throw new Error(`unknown mode: ${mode}`);
  if (!(content instanceof Uint8Array)) throw new Error('content must be a Uint8Array');
  const maxContent = maxContentBytes(mode);
  if (content.length > maxContent) {
    throw new Error(`content too large for ${mode} mode: ` +
      `${content.length} > ${maxContent}`);
  }
  const header = new Uint8Array(HEADER_BYTES);
  header[0] = (FRAME_VERSION << 4) | (dialectId << 1) | (mode === 'keyed' ? 1 : 0);
  // the header length bytes are part of the AEAD additional data, so
  // the body length must be final before sealing
  const bodyLen = mode === 'open'
    ? content.length + CRC_BYTES
    : NONCE_BYTES + content.length + TAG_BYTES;
  header[1] = (bodyLen >>> 8) & 0xff;
  header[2] = bodyLen & 0xff;
  let body;
  if (mode === 'open') {
    body = new Uint8Array(content.length + CRC_BYTES);
    body.set(content, 0);
    body[body.length - 1] = crc8(content);
  } else {
    if (!key) throw new Error('keyed mode requires a key');
    const nonce = rng(NONCE_BYTES);
    if (!(nonce instanceof Uint8Array) || nonce.length !== NONCE_BYTES) {
      throw new Error(`rng must return ${NONCE_BYTES} bytes`);
    }
    const sealed = chacha20Poly1305Encrypt(key, nonce, content, header);
    body = new Uint8Array(NONCE_BYTES + sealed.length);
    body.set(nonce, 0);
    body.set(sealed, NONCE_BYTES);
  }
  const frame = new Uint8Array(HEADER_BYTES + body.length);
  frame.set(header, 0);
  frame.set(body, HEADER_BYTES);
  return frame;
}

// -> { version, dialectId, mode, content } or null on any mismatch
export function decodeFrame(frame, { key = null } = {}) {
  if (!(frame instanceof Uint8Array) || frame.length < HEADER_BYTES) return null;
  const version = frame[0] >>> 4;
  if (version !== FRAME_VERSION) return null;
  const dialectId = (frame[0] >> 1) & 7;
  const keyed = (frame[0] & 1) === 1;
  const bodyLen = (frame[1] << 8) | frame[2];
  if (frame.length !== HEADER_BYTES + bodyLen) return null;
  const header = frame.subarray(0, HEADER_BYTES);
  const body = frame.subarray(HEADER_BYTES);
  if (!keyed) {
    if (bodyLen < CRC_BYTES) return null;
    const content = body.subarray(0, body.length - CRC_BYTES);
    if (crc8(content) !== body[body.length - 1]) return null;
    return { version, dialectId, mode: 'open', content };
  }
  if (!key) return null;
  if (bodyLen < NONCE_BYTES + TAG_BYTES) return null;
  const nonce = body.subarray(0, NONCE_BYTES);
  const sealed = body.subarray(NONCE_BYTES);
  const content = chacha20Poly1305Decrypt(key, nonce, sealed, header);
  if (content === null) return null;
  return { version, dialectId, mode: 'keyed', content };
}
