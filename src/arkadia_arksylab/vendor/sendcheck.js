// sendcheck.js - send-side validation with machine-readable results.
// The adapter renders the result through the message catalog; the
// library never prints by itself.

import { maxContentBytes } from './frame.js';

export const SEND_ERRORS = Object.freeze({
  UNKNOWN_CARRIER: 'UNKNOWN_CARRIER',
  OVER_LIMIT: 'OVER_LIMIT',
  KEYED_NEEDS_PASSPHRASE: 'KEYED_NEEDS_PASSPHRASE',
  RECIPIENT_NOT_FOUND: 'RECIPIENT_NOT_FOUND',
});

export function checkCarrier(profile, token) {
  const hit = profile.carrierCommands.find(
    (c) => c.toLowerCase() === String(token).toLowerCase());
  if (hit !== undefined) return { ok: true, carrier: hit };
  return {
    ok: false,
    code: SEND_ERRORS.UNKNOWN_CARRIER,
    token,
    valid: profile.carrierCommands.join(' '),
  };
}

// Validates in a fixed order: carrier, passphrase, size limit. Sizes
// are measured in bytes (UTF-8), the conservative reading of the
// frame limit.
export function checkSend({ profile, carrier, text, mode, hasPassphrase }) {
  const carrierCheck = checkCarrier(profile, carrier);
  if (!carrierCheck.ok) return carrierCheck;
  if (mode !== 'open' && mode !== 'keyed') throw new Error(`unknown mode: ${mode}`);
  if (mode === 'keyed' && !hasPassphrase) {
    return { ok: false, code: SEND_ERRORS.KEYED_NEEDS_PASSPHRASE };
  }
  const actual = new TextEncoder().encode(text).length;
  const max = maxContentBytes(mode);
  if (actual > max) {
    return { ok: false, code: SEND_ERRORS.OVER_LIMIT, mode, max, actual };
  }
  return { ok: true };
}

// -> the exact game command line to send. The adverb is only what the
// player typed (never generated); carriers with an adverb slot are
// declared by the profile (`adverbCarriers`).
export function buildSendLine({ profile, mode, carrier, adverb = null, recipient = null, wire }) {
  const prefix = profile.sendPrefixes[mode];
  if (prefix === undefined) throw new Error(`unknown mode: ${mode}`);
  if (adverb !== null && adverb !== undefined && adverb !== '') {
    const supports = (profile.adverbCarriers ?? []).some(
      (c) => c.toLowerCase() === String(carrier).toLowerCase());
    if (!supports) throw new Error(`adverb not allowed for carrier: ${carrier}`);
  }
  const parts = [prefix, carrier];
  if (adverb) parts.push(adverb);
  if (recipient) parts.push(recipient);
  parts.push(wire);
  return parts.join(' ');
}
