import { engine, profile as defaultProfile } from './engine.js';

const DEFAULT_VALID_COLOR_SCOPES = 'open, keyed, otwarte, haslowe, reset';
const USAGE_PASS = 'Użycie: /arksylab haslo <haslo> albo /arksylab haslo reset.';

// Powiazania z index.ts Dargotha: reczny dialekt kasuje oczekujacy timer auto,
// a etykieta statusu w trybie auto z poznana rasa dostaje przyrostek " (auto)".
export function createCommandState(state, dialectAuto) {
  return {
    get passStateLabel() { return state.passStateLabel; },
    get colors() { return state.colors; },
    get echo() { return state.echo; },
    setEcho: (v) => state.setEcho(v),
    get dialectName() { return state.dialectName; },
    get dialectMode() { return state.dialectMode; },
    setPassphrase: (v) => state.setPassphrase(v),
    resetPassphrase: () => state.resetPassphrase(),
    setColor: (scope, hex) => state.setColor(scope, hex),
    resetColors: () => state.resetColors(),
    setDialectManual: (race) => {
      const r = state.setDialectManual(race);
      if (r.ok) dialectAuto.cancelPending();
      return r;
    },
  };
}

export function formatDialectStatusLabel(state) {
  return state.dialectMode === 'auto' && state.race ? `${state.dialectName} (auto)` : state.dialectName;
}

function printText(deps, text) {
  for (const line of String(text).split('\n')) deps.outputPrint(line);
}

export function runPluginCommand(argsText, deps) {
  const profile = deps.profile ?? defaultProfile;
  const locale = profile.locale || 'pl';
  const state = deps.state;
  const trimmed = argsText.trim();
  const tokens = trimmed ? trimmed.split(/\s+/) : [];
  const sub = tokens[0] ?? '';
  const tr = (key, params = {}) => engine.translate(key, params, locale) ?? '';

  if (sub && engine.matchCommand('pass', sub)) {
    const restTokens = tokens.slice(1);
    if (restTokens.length === 1 && engine.matchCommand('passReset', restTokens[0])) {
      state.resetPassphrase();
      deps.outputPrint(tr('pass.reset'));
      return;
    }
    const value = restTokens.join(' ');
    if (!value || !state.setPassphrase(value)) {
      deps.outputPrint(USAGE_PASS);
      return;
    }
    deps.outputPrint(tr('pass.set'));
    return;
  }

  if (sub && engine.matchCommand('dialect', sub)) {
    const arg = (tokens[1] ?? '').toLowerCase();
    if (!arg || arg === 'auto') {
      const info = deps.onDialectAuto();
      deps.outputPrint(tr('dialect.auto', { dialect: info.dialectName }));
      return;
    }
    const r = state.setDialectManual(arg);
    if (r && r.ok) {
      deps.outputPrint(tr('dialect.set', { dialect: state.dialectName }));
      return;
    }
    const valid = deps.validDialectsText ?? ['auto', ...Object.keys(profile.raceToDialectKey)].join(', ');
    deps.outputPrint(tr('error.unknownDialect', { valid }));
    return;
  }

  if (sub && engine.matchCommand('colors', sub)) {
    const action = engine.parseColorsArgs(tokens.slice(1));
    if (action.action === 'list') {
      deps.outputPrint(tr('colors.list', { open: state.colors.open, keyed: state.colors.keyed }));
      deps.openColors();
      return;
    }
    if (action.action === 'picker') {
      deps.openColors(action.scope);
      return;
    }
    if (action.action === 'set') {
      if (state.setColor(action.scope, action.hex)) {
        if (deps.colorsChanged) deps.colorsChanged();
        deps.outputPrint(tr('colors.set', { which: action.scope, color: action.hex }));
      } else {
        deps.outputPrint(tr('error.badColorHex', { color: action.hex }));
      }
      return;
    }
    if (action.action === 'reset') {
      state.resetColors();
      if (deps.colorsChanged) deps.colorsChanged();
      deps.outputPrint(tr('colors.reset'));
      return;
    }
    const validColors = deps.validColorScopesText ?? DEFAULT_VALID_COLOR_SCOPES;
    if (action.code === 'BAD_COLOR_HEX') {
      deps.outputPrint(tr('error.badColorHex', { color: action.color ?? '' }));
    } else {
      deps.outputPrint(tr('error.unknownColorName', { which: action.token ?? '', valid: validColors }));
    }
    return;
  }

  if (sub && engine.matchCommand('width', sub)) {
    const action = engine.parseWidthArgs(tokens.slice(1));
    if (action.action === 'error') {
      printText(deps, engine.buildWidthHelpBlock(profile, locale));
      return;
    }
    deps.widthCommand(action.action);
    return;
  }

  if (sub && engine.matchCommand('echo', sub)) {
    const action = engine.parseEchoArgs(tokens.slice(1));
    if (action.action === 'error') {
      deps.outputPrint(tr('error.unknownEchoArg', { token: action.token }));
      return;
    }
    if (action.action === 'set') state.setEcho(action.enabled);
    deps.outputPrint(tr('echo.status', { state: state.echo ? 'on' : 'off' }));
    return;
  }

  if (sub && engine.matchCommand('status', sub)) {
    const dialectLabel = deps.getDialectStatusLabel ? deps.getDialectStatusLabel() : state.dialectName;
    deps.outputPrint(tr('status.line', {
      passState: state.passStateLabel,
      dialect: dialectLabel,
      open: state.colors.open,
      keyed: state.colors.keyed,
    }));
    if (profile.widthControl) deps.widthCommand('status');
    deps.outputPrint(tr('echo.status', { state: state.echo ? 'on' : 'off' }));
    return;
  }

  if (sub && engine.matchCommand('help', sub)) {
    printText(deps, engine.buildHelp(profile, locale));
    return;
  }

  deps.outputPrint(tr('help.short'));
}

// Zwraca true = komenda lokalna zjedzona (nigdy do serwera i nigdy do historii).
export function createArkSylabCommandHandler(deps) {
  return (command) => {
    const m = /^\s*\/arksylab(?:\s+([\s\S]*))?$/i.exec(typeof command === 'string' ? command : '');
    if (!m) return false;
    try {
      runPluginCommand((m[1] ?? '').trim(), deps);
    } catch {
      try { deps.outputPrint('Błąd komendy ArkSylab.'); } catch { /* ignore */ }
    }
    return true;
  };
}
