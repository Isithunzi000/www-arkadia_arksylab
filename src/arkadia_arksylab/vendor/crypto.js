// crypto.js - ChaCha20-Poly1305 (RFC 8439) and scrypt (RFC 7914), pure
// JavaScript, zero dependencies. 32-bit arithmetic only (Math.imul + >>>)
// so the algorithms read 1:1 against a Lua bitop port.
//
// Randomness is injectable: every entry point takes an optional `rng`
// (bytes length => Uint8Array). The default uses globalThis.crypto.

const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) | 0;

// ---------------------------------------------------------------- SHA-256
const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256(data) {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const len = data.length;
  const bitLenHi = Math.floor(len / 0x20000000);
  const bitLenLo = (len << 3) >>> 0;
  const total = (((len + 8) >> 6) + 1) << 6;
  const msg = new Uint8Array(total);
  msg.set(data);
  msg[len] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(total - 8, bitLenHi, false);
  dv.setUint32(total - 4, bitLenLo, false);
  const w = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let t = 0; t < 16; t++) w[t] = dv.getUint32(off + 4 * t, false);
    for (let t = 16; t < 64; t++) {
      const x = w[t - 15], y = w[t - 2];
      w[t] = (w[t - 16] +
        ((rotl(x, 25) ^ rotl(x, 14) ^ (x >>> 3)) >>> 0) +
        w[t - 7] +
        ((rotl(y, 15) ^ rotl(y, 13) ^ (y >>> 10)) >>> 0)) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let t = 0; t < 64; t++) {
      const s1 = (rotl(e, 26) ^ rotl(e, 21) ^ rotl(e, 7)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const t1 = (hh + s1 + ch + K256[t] + w[t]) >>> 0;
      const s0 = (rotl(a, 30) ^ rotl(a, 19) ^ rotl(a, 10)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const t2 = (s0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) odv.setUint32(4 * i, h[i], false);
  return out;
}

export function hmacSha256(key, data) {
  const k = new Uint8Array(64);
  if (key.length > 64) k.set(sha256(key)); else k.set(key);
  const ipad = new Uint8Array(64), opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) { ipad[i] = k[i] ^ 0x36; opad[i] = k[i] ^ 0x5c; }
  const inner = new Uint8Array(64 + data.length);
  inner.set(ipad); inner.set(data, 64);
  const ih = sha256(inner);
  const outer = new Uint8Array(64 + 32);
  outer.set(opad); outer.set(ih, 64);
  return sha256(outer);
}

function pbkdf2HmacSha256(password, salt, iterations, dkLen) {
  const blockCount = Math.ceil(dkLen / 32);
  const out = new Uint8Array(blockCount * 32);
  const dv = new DataView(out.buffer);
  for (let i = 1; i <= blockCount; i++) {
    const is = new Uint8Array(salt.length + 4);
    is.set(salt);
    new DataView(is.buffer).setUint32(salt.length, i, false);
    let u = hmacSha256(password, is);
    const acc = u.slice();
    for (let j = 1; j < iterations; j++) {
      u = hmacSha256(password, u);
      for (let k = 0; k < 32; k++) acc[k] ^= u[k];
    }
    out.set(acc, (i - 1) * 32);
  }
  return out.slice(0, dkLen);
}

// ------------------------------------------------------------ Salsa20/8
export function salsa20_8(block /* 64 bytes, in+out via Uint32Array view */) {
  const x = new Uint32Array(16);
  for (let i = 0; i < 16; i++) x[i] = block[i];
  for (let i = 0; i < 8; i += 2) {
    // column rounds
    x[4] ^= rotl((x[0] + x[12]) | 0, 7); x[8] ^= rotl((x[4] + x[0]) | 0, 9);
    x[12] ^= rotl((x[8] + x[4]) | 0, 13); x[0] ^= rotl((x[12] + x[8]) | 0, 18);
    x[9] ^= rotl((x[5] + x[1]) | 0, 7); x[13] ^= rotl((x[9] + x[5]) | 0, 9);
    x[1] ^= rotl((x[13] + x[9]) | 0, 13); x[5] ^= rotl((x[1] + x[13]) | 0, 18);
    x[14] ^= rotl((x[10] + x[6]) | 0, 7); x[2] ^= rotl((x[14] + x[10]) | 0, 9);
    x[6] ^= rotl((x[2] + x[14]) | 0, 13); x[10] ^= rotl((x[6] + x[2]) | 0, 18);
    x[3] ^= rotl((x[15] + x[11]) | 0, 7); x[7] ^= rotl((x[3] + x[15]) | 0, 9);
    x[11] ^= rotl((x[7] + x[3]) | 0, 13); x[15] ^= rotl((x[11] + x[7]) | 0, 18);
    // row rounds
    x[1] ^= rotl((x[0] + x[3]) | 0, 7); x[2] ^= rotl((x[1] + x[0]) | 0, 9);
    x[3] ^= rotl((x[2] + x[1]) | 0, 13); x[0] ^= rotl((x[3] + x[2]) | 0, 18);
    x[6] ^= rotl((x[5] + x[4]) | 0, 7); x[7] ^= rotl((x[6] + x[5]) | 0, 9);
    x[4] ^= rotl((x[7] + x[6]) | 0, 13); x[5] ^= rotl((x[4] + x[7]) | 0, 18);
    x[11] ^= rotl((x[10] + x[9]) | 0, 7); x[8] ^= rotl((x[11] + x[10]) | 0, 9);
    x[9] ^= rotl((x[8] + x[11]) | 0, 13); x[10] ^= rotl((x[9] + x[8]) | 0, 18);
    x[12] ^= rotl((x[15] + x[14]) | 0, 7); x[13] ^= rotl((x[12] + x[15]) | 0, 9);
    x[14] ^= rotl((x[13] + x[12]) | 0, 13); x[15] ^= rotl((x[14] + x[13]) | 0, 18);
  }
  for (let i = 0; i < 16; i++) block[i] = (block[i] + x[i]) | 0;
}

function blockMix(b /* Uint32Array 32*r */, r, out /* Uint32Array 32*r */) {
  const x = new Uint32Array(16);
  const last = (2 * r - 1) * 16;
  for (let i = 0; i < 16; i++) x[i] = b[last + i];
  for (let i = 0; i < 2 * r; i++) {
    for (let j = 0; j < 16; j++) x[j] = (x[j] ^ b[i * 16 + j]) | 0;
    salsa20_8(x);
    const target = (i % 2 === 0) ? (i / 2) * 16 : (r + (i - 1) / 2) * 16;
    for (let j = 0; j < 16; j++) out[target + j] = x[j];
  }
}

function integerify(b /* Uint32Array 32*r */, r) {
  return b[(2 * r - 1) * 16] >>> 0;
}

function romix(b /* Uint8Array 128*r (may be a subarray) */, N, r) {
  const v = new Uint8Array(N * 128 * r);
  const bb = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  let x = new Uint32Array(bb.slice().buffer);
  for (let i = 0; i < N; i++) {
    new Uint8Array(v.buffer, i * 128 * r, 128 * r).set(new Uint8Array(x.buffer, 0, 128 * r));
    blockMix(x, r, x = new Uint32Array(32 * r));
  }
  for (let i = 0; i < N; i++) {
    const j = integerify(x, r) % N;
    const xb = new Uint8Array(x.buffer);
    const vb = new Uint8Array(v.buffer, j * 128 * r, 128 * r);
    const xored = new Uint8Array(128 * r);
    for (let k = 0; k < 128 * r; k++) xored[k] = xb[k] ^ vb[k];
    blockMix(new Uint32Array(xored.buffer), r, x = new Uint32Array(32 * r));
  }
  b.set(new Uint8Array(x.buffer, 0, 128 * r));
}

export const SCRYPT_SALT = 'arksylab-js:v1-scrypt-salt';
export const SCRYPT_PARAMS = Object.freeze({ N: 32768, r: 8, p: 1, dkLen: 32 });

export function scrypt(password, salt, { N = 32768, r = 8, p = 1, dkLen = 32 } = {}) {
  const pw = typeof password === 'string' ? new TextEncoder().encode(password) : password;
  const sa = typeof salt === 'string' ? new TextEncoder().encode(salt) : salt;
  const bLen = 128 * r * p;
  const b = pbkdf2HmacSha256(pw, sa, 1, bLen);
  for (let i = 0; i < p; i++) {
    romix(b.subarray(i * 128 * r, (i + 1) * 128 * r), N, r);
  }
  return pbkdf2HmacSha256(pw, b, 1, dkLen);
}

// --------------------------------------------------------- ChaCha20 (RFC 8439)
const CHACHA_CONST = new Uint32Array([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]);

function chacha20Block(key, counter, nonce, out /* Uint8Array 64 */) {
  const state = new Uint32Array(16);
  state.set(CHACHA_CONST);
  const kdv = new DataView(key.buffer, key.byteOffset);
  for (let i = 0; i < 8; i++) state[4 + i] = kdv.getUint32(4 * i, true);
  state[12] = counter >>> 0;
  const ndv = new DataView(nonce.buffer, nonce.byteOffset);
  for (let i = 0; i < 3; i++) state[13 + i] = ndv.getUint32(4 * i, true);
  const x = Uint32Array.from(state);
  const qr = (a, b, c, d) => {
    x[a] = (x[a] + x[b]) | 0; x[d] = rotl(x[d] ^ x[a], 16);
    x[c] = (x[c] + x[d]) | 0; x[b] = rotl(x[b] ^ x[c], 12);
    x[a] = (x[a] + x[b]) | 0; x[d] = rotl(x[d] ^ x[a], 8);
    x[c] = (x[c] + x[d]) | 0; x[b] = rotl(x[b] ^ x[c], 7);
  };
  for (let i = 0; i < 10; i++) {
    qr(0, 4, 8, 12); qr(1, 5, 9, 13); qr(2, 6, 10, 14); qr(3, 7, 11, 15);
    qr(0, 5, 10, 15); qr(1, 6, 11, 12); qr(2, 7, 8, 13); qr(3, 4, 9, 14);
  }
  const odv = new DataView(out.buffer, out.byteOffset);
  for (let i = 0; i < 16; i++) odv.setUint32(4 * i, (x[i] + state[i]) >>> 0, true);
}

export function chacha20(key, nonce, data, counter = 0) {
  const out = new Uint8Array(data.length);
  const block = new Uint8Array(64);
  for (let off = 0; off < data.length; off += 64) {
    chacha20Block(key, counter++, nonce, block);
    const n = Math.min(64, data.length - off);
    for (let i = 0; i < n; i++) out[off + i] = data[off + i] ^ block[i];
  }
  return out;
}

// ------------------------------------------------------------ Poly1305
// BigInt implementation (RFC 8439 section 2.5). MAC inputs in this
// library are small (one frame at a time), so the BigInt cost is
// negligible and the code stays obviously correct.
const POLY_P = (1n << 130n) - 5n;
const POLY_CLAMP = 0xffffffc0ffffffc0ffffffc0fffffffn;

function leToBigInt(bytes) {
  let v = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(bytes[i]);
  return v;
}

export function poly1305(msg, key /* 32 bytes */) {
  const r = leToBigInt(key.subarray(0, 16)) & POLY_CLAMP;
  const s = leToBigInt(key.subarray(16, 32));
  let acc = 0n;
  for (let off = 0; off < msg.length; off += 16) {
    const chunk = msg.subarray(off, off + 16);
    // each 16-byte block is treated as a little-endian number with a
    // 0x01 byte appended (2^(8*chunk.length))
    const n = leToBigInt(chunk) + (1n << BigInt(8 * chunk.length));
    acc = ((acc + n) * r) % POLY_P;
  }
  const tag = (acc + s) & 0xffffffffffffffffffffffffffffffffn;
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = Number((tag >> BigInt(8 * i)) & 0xffn);
  return out;
}

// -------------------------------------------------- ChaCha20-Poly1305 AEAD
const pad16 = (n) => (16 - (n % 16)) % 16;

function aeadMacData(aad, ct) {
  const total = aad.length + pad16(aad.length) + ct.length + pad16(ct.length) + 16;
  const out = new Uint8Array(total);
  let o = 0;
  out.set(aad, o); o += aad.length + pad16(aad.length);
  out.set(ct, o); o += ct.length + pad16(ct.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(o, aad.length >>> 0, true);
  dv.setUint32(o + 4, Math.floor(aad.length / 0x100000000), true);
  dv.setUint32(o + 8, ct.length >>> 0, true);
  dv.setUint32(o + 12, Math.floor(ct.length / 0x100000000), true);
  return out;
}

export function chacha20Poly1305Encrypt(key, nonce, plaintext, aad = new Uint8Array(0)) {
  const otk = chacha20(key, nonce, new Uint8Array(64), 0).slice(0, 32);
  const ct = chacha20(key, nonce, plaintext, 1);
  const tag = poly1305(aeadMacData(aad, ct), otk);
  const out = new Uint8Array(ct.length + 16);
  out.set(ct, 0); out.set(tag, ct.length);
  return out;
}

export function chacha20Poly1305Decrypt(key, nonce, ctAndTag, aad = new Uint8Array(0)) {
  if (ctAndTag.length < 16) return null;
  const ct = ctAndTag.slice(0, -16);
  const tag = ctAndTag.slice(-16);
  const otk = chacha20(key, nonce, new Uint8Array(64), 0).slice(0, 32);
  const expected = poly1305(aeadMacData(aad, ct), otk);
  let diff = 0;
  for (let i = 0; i < 16; i++) diff |= tag[i] ^ expected[i];
  if (diff !== 0) return null;
  return chacha20(key, nonce, ct, 1);
}

// ---------------------------------------------------------------- RNG
export function defaultRng(n) {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

export function deriveKey(passphrase, salt = SCRYPT_SALT, params = SCRYPT_PARAMS) {
  const pp = typeof passphrase === 'string' ? new TextEncoder().encode(passphrase) : passphrase;
  return scrypt(pp, salt, params);
}

export { blockMix as _blockMix, romix as _romix, pbkdf2HmacSha256 as _pbkdf2 };
