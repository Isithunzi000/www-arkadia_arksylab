// speechparse.js - pure speech command frame parser (adverb slot rules).
// No I/O, no GMCP calls, no timers. All returned objects contain only strings
// (or the integer `consumed`) so JS and Lua ports produce byte-identical JSON.

import { checkCarrier } from './sendcheck.js';

function trim(s) {
  return String(s == null ? '' : s).trim();
}

function tokensOf(restText) {
  const t = trim(restText);
  return t ? t.split(/\s+/) : [];
}

function hasEntry(list, value) {
  if (!Array.isArray(list)) return false;
  const v = value.toLowerCase();
  return list.some((x) => String(x).toLowerCase() === v);
}

function binaryLowerBound(adverbs, phrase) {
  let lo = 0;
  let hi = adverbs.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (adverbs[mid] < phrase) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Returns { consumed, phrase } where phrase is '' when consumed is 0.
export function matchAdverbPrefix(profile, tokens) {
  const list = Array.isArray(tokens) ? tokens : [];
  const adverbs = profile && Array.isArray(profile.adverbs) ? profile.adverbs : [];
  const minLen = profile && Number.isInteger(profile.adverbMinAbbrLength) ? profile.adverbMinAbbrLength : 3;
  const noneToken = profile && profile.adverbNoneToken !== undefined ? profile.adverbNoneToken : null;
  const maxWords = 2;

  for (let s = Math.min(list.length, maxWords); s >= 1; s--) {
    if (s === 1) {
      if (noneToken !== null && noneToken !== undefined && list[0] === noneToken) {
        return { consumed: 1, phrase: list[0] };
      }
      if (list[0].length < minLen) break;
    }
    const phrase = list.slice(0, s).join(' ');
    if (adverbs.length > 0) {
      const i = binaryLowerBound(adverbs, phrase);
      if (i < adverbs.length && adverbs[i].startsWith(phrase)) {
        return { consumed: s, phrase };
      }
    }
  }
  return { consumed: 0, phrase: '' };
}

function makeResult(fields) {
  return {
    mode: fields.mode || '',
    carrier: fields.carrier || '',
    adverb: fields.adverb || '',
    text: fields.text || '',
    preferCase: fields.preferCase || '',
    recipientPrefix: fields.recipientPrefix || '',
    token: fields.token || '',
    reason: fields.reason || '',
  };
}

function refuseNoContent(carrier) {
  return makeResult({ mode: 'refuse', carrier, reason: 'no_content' });
}

function plain(carrier, adverb, text) {
  return makeResult({ mode: 'plain', carrier, adverb, text });
}

function target(carrier, adverb, text, preferCase, recipientPrefix) {
  return makeResult({ mode: 'target', carrier, adverb, text, preferCase, recipientPrefix });
}

// Parses argsText (the argument text after stripping the local as/ash prefix).
// For mode 'plain', adapter encodes `text` and passes `adverb || null`.
// For mode 'target', adapter calls pickTarget(`text`, `preferCase`, true, deps)
// and prefixes the returned target with `recipientPrefix` on the wire.
export function parseSpeechFrame(profile, argsText) {
  const trimmedArgs = trim(argsText);
  if (!trimmedArgs) return refuseNoContent('');

  let carrierToken;
  let restText;
  if (trimmedArgs.startsWith("'") || trimmedArgs.startsWith('"')) {
    carrierToken = trimmedArgs[0];
    restText = trim(trimmedArgs.slice(1));
  } else {
    const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(trimmedArgs);
    carrierToken = m ? m[1] : '';
    restText = m && m[2] ? m[2].trim() : '';
  }

  const cc = checkCarrier(profile, carrierToken);
  if (!cc.ok) {
    return makeResult({ mode: 'unknown_carrier', token: carrierToken, reason: 'unknown_carrier' });
  }
  const carrier = cc.carrier;
  const c = carrier.toLowerCase();
  const tokens = tokensOf(restText);

  if (c === 'szepnij') {
    return target(carrier, '', restText, 'Celownik', '');
  }

  if (c === 'powiedz' || c === "'") {
    if (tokens.length > 0 && tokens[0].toLowerCase() === 'do') {
      return target(carrier, '', tokens.slice(1).join(' '), 'Dopelniacz', 'do ');
    }
    if (!restText) return refuseNoContent(carrier);
    return plain(carrier, '', restText);
  }

  if (c === 'krzyknij') {
    if (!restText) return refuseNoContent(carrier);
    return plain(carrier, '', restText);
  }

  const optionalAdverb = hasEntry(profile.adverbOptionalCarriers, c);
  const shoutAdverb = c === 'pkrzyknij' || (!optionalAdverb && hasEntry(profile.adverbCarriers, c));

  if (optionalAdverb || shoutAdverb) {
    const m = matchAdverbPrefix(profile, tokens);
    if (m.consumed > 0) {
      const after = tokens.slice(m.consumed);
      if (after.length === 0) {
        // Server fallback for ppowiedz/" vs plugin refusal for pkrzyknij.
        if (shoutAdverb) return refuseNoContent(carrier);
        return plain(carrier, '', restText);
      }
      if (optionalAdverb && after[0].toLowerCase() === 'do') {
        return target(carrier, m.phrase, after.slice(1).join(' '), 'Dopelniacz', 'do ');
      }
      return plain(carrier, m.phrase, after.join(' '));
    }
  }

  if (!restText) return refuseNoContent(carrier);
  if (optionalAdverb && tokens.length > 0 && tokens[0].toLowerCase() === 'do') {
    return target(carrier, '', tokens.slice(1).join(' '), 'Dopelniacz', 'do ');
  }
  return plain(carrier, '', restText);
}
