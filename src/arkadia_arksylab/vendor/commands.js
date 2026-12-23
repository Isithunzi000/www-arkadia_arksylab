// commands.js - the /arksylab subcommand vocabulary and the colors
// argument parser. Both locales are always accepted (a player may mix
// languages); the UI locale only decides which form help displays.
// Machine results only: opening a picker is the adapter's job, the
// library says which action the input asked for.

export const COMMAND_NAMES = Object.freeze({
  en: Object.freeze({
    pass: 'pass',
    passReset: 'reset',
    dialect: 'dialect',
    colors: 'colors',
    colorsOpen: 'open',
    colorsKeyed: 'keyed',
    colorsReset: 'reset',
    width: 'width',
    echo: 'echo',
    status: 'status',
    help: 'help',
  }),
  pl: Object.freeze({
    pass: 'haslo',
    passReset: 'reset',
    dialect: 'dialekt',
    colors: 'kolory',
    colorsOpen: 'otwarte',
    colorsKeyed: 'haslowe',
    colorsReset: 'reset',
    width: 'szerokosc',
    echo: 'echo',
    status: 'status',
    help: 'pomoc',
  }),
});

export function commandName(key, locale) {
  const table = locale === 'pl' ? COMMAND_NAMES.pl : COMMAND_NAMES.en;
  const name = table[key];
  if (name === undefined) throw new Error(`unknown command key: ${key}`);
  return name;
}

export function matchCommand(key, token) {
  const t = String(token).toLowerCase();
  return COMMAND_NAMES.en[key] === t || COMMAND_NAMES.pl[key] === t;
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

// Wire bytes for a plain GMCP request (no body): IAC SB 201 <pkg> IAC SE.
// Verified online against Arkadia 2026-12-22: the server answers a
// char.info request even when the game command `stan` does not resend it.
export function buildGmcpRequest(packageName) {
  if (typeof packageName !== 'string' || packageName.trim() === '') {
    throw new Error('empty gmcp package name');
  }
  const payload = new TextEncoder().encode(packageName);
  const out = new Uint8Array(3 + payload.length + 2);
  out[0] = 255; out[1] = 250; out[2] = 201;
  out.set(payload, 3);
  out[out.length - 2] = 255; out[out.length - 1] = 240;
  return out;
}

// Parses the tokens after `/arksylab colors`. No hex argument means the
// adapter opens the native color picker; a valid hex sets the color
// directly. Results are plain data for the adapter to act on.
export function parseColorsArgs(tokens) {
  const args = tokens.map((t) => String(t));
  if (args.length === 0) return { action: 'list' };
  const [scopeToken, hex] = args;
  if (matchCommand('colorsReset', scopeToken)) return { action: 'reset' };
  let scope = null;
  if (matchCommand('colorsOpen', scopeToken)) scope = 'open';
  if (matchCommand('colorsKeyed', scopeToken)) scope = 'keyed';
  if (scope === null) {
    return { action: 'error', code: 'UNKNOWN_COLOR_SCOPE', token: scopeToken };
  }
  if (hex === undefined) return { action: 'picker', scope };
  if (!HEX_RE.test(hex)) {
    return { action: 'error', code: 'BAD_COLOR_HEX', color: hex };
  }
  return { action: 'set', scope, hex: hex.toLowerCase() };
}

// Parses the tokens after `/arksylab width` (`szerokosc`). Both auto and
// reset spellings are shared by EN and PL; empty input asks for status.
export function parseWidthArgs(tokens) {
  const args = tokens.map((t) => String(t));
  if (args.length === 0) return { action: 'status' };
  const head = args[0].toLowerCase();
  if (args.length === 1 && head === 'auto') return { action: 'auto' };
  if (args.length === 1 && head === 'reset') return { action: 'reset' };
  return { action: 'error', code: 'UNKNOWN_WIDTH_ARG', token: args.join(' ') };
}

// Parses the tokens after `/arksylab echo`. Empty input asks for status;
// on/off toggles the local raw speech preview (per character in adapters).
export function parseEchoArgs(tokens) {
  const args = tokens.map((t) => String(t));
  if (args.length === 0) return { action: 'status' };
  const head = args[0].toLowerCase();
  if (args.length === 1 && head === 'on') return { action: 'set', enabled: true };
  if (args.length === 1 && head === 'off') return { action: 'set', enabled: false };
  return { action: 'error', code: 'UNKNOWN_ECHO_ARG', token: args.join(' ') };
}
