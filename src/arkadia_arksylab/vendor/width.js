// width.js - pure screen-width management logic (profile.widthControl).
// Zero I/O: the adapter executes returned effects (GMCP request, game
// command, durable per-character persist, notify). Timers live in the
// adapter and re-enter the pure state machine as events.

import { commandName } from './commands.js';
import { translate } from './messages.js';

// Validates and deep-freezes a widthControl config (null passes through).
export function validateWidthControl(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('invalid widthControl: expected an object or null');
  }
  if (typeof raw.gmcpPackage !== 'string' || raw.gmcpPackage.trim() === '') {
    throw new Error('invalid widthControl: gmcpPackage must be a non-empty string');
  }
  if (typeof raw.field !== 'string' || raw.field.trim() === '') {
    throw new Error('invalid widthControl: field must be a non-empty string');
  }
  if (raw.request !== null && (typeof raw.request !== 'string' || raw.request.trim() === '')) {
    throw new Error('invalid widthControl: request must be a non-empty string or null');
  }
  if (typeof raw.setCommand !== 'string' || !raw.setCommand.includes('{value}')) {
    throw new Error('invalid widthControl: setCommand must contain {value}');
  }
  if (!Number.isInteger(raw.autoValue) || raw.autoValue < 0) {
    throw new Error('invalid widthControl: autoValue must be a non-negative integer');
  }
  return Object.freeze({
    gmcpPackage: raw.gmcpPackage,
    field: raw.field,
    request: raw.request === undefined ? null : raw.request,
    setCommand: raw.setCommand,
    autoValue: raw.autoValue,
  });
}

// Renders the profile's setCommand template with a concrete integer width.
export function buildWidthSetCommand(config, value) {
  if (!config || typeof config.setCommand !== 'string' || !config.setCommand.includes('{value}')) {
    throw new Error('width config is missing or has no {value} template');
  }
  if (!Number.isInteger(value) || value < 0) {
    throw new Error('width value must be a non-negative integer');
  }
  return config.setCommand.split('{value}').join(String(value));
}

// Extracts a valid width from a GMCP packet, or returns null when the
// packet is for another package, lacks the width field (partial updates
// of other options) or carries a non-integer/negative value.
export function readWidthFromGmcp(packageName, payload, config) {
  if (!config || typeof packageName !== 'string') return null;
  if (packageName.toLowerCase() !== config.gmcpPackage.toLowerCase()) return null;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  if (!Object.hasOwn(payload, config.field)) return null;
  const v = payload[config.field];
  return Number.isInteger(v) && v >= 0 ? v : null;
}

// Warning rule: any width other than confirmed 0 (non-zero or unknown)
// can wrap long lines on the server and break single-line decoding.
export function widthNeedsWarning(width) {
  return width !== 0;
}

// Builds the initial width-controller state for one character session.
// Durable stored fields (persisted per character): mode ('auto' default
// when unset, 'off' after reset) and originalWidth (integer or null).
export function createWidthState(profile, stored = {}) {
  const locale = profile.locale === 'pl' ? 'pl' : 'en';
  return {
    widthControl: validateWidthControl(profile.widthControl ?? null),
    locale,
    cmd: typeof profile.command === 'string' && profile.command ? profile.command : '/arksylab',
    sub: commandName('width', locale),
    mode: stored.mode === 'off' ? 'off' : 'auto',
    originalWidth: Number.isInteger(stored.originalWidth) && stored.originalWidth >= 0
      ? stored.originalWidth : null,
    // session-only fields
    lastKnownWidth: null,
    pendingInternal: null,
    externalOverride: false,
    baselineDone: false,
    pendingRead: false,
    readAttempts: 0,
    recheckPending: false,
    offWarned: false,
  };
}

function notifyOf(s, key, extra, warn) {
  return {
    type: 'notify',
    key,
    params: { cmd: s.cmd, sub: s.sub, ...extra },
    warn: Boolean(warn),
    locale: s.locale,
  };
}

function gmcpRequestEffect(s) {
  return { type: 'gmcp-request', package: s.widthControl.request };
}

function applyAuto(draft, effects) {
  // requires a known current width (draft.lastKnownWidth !== null)
  const original = draft.originalWidth !== null ? draft.originalWidth : draft.lastKnownWidth;
  if (draft.originalWidth === null) draft.originalWidth = original;
  if (draft.lastKnownWidth !== draft.widthControl.autoValue) {
    draft.pendingInternal = draft.widthControl.autoValue;
    effects.push({
      type: 'send-command',
      command: buildWidthSetCommand(draft.widthControl, draft.widthControl.autoValue),
    });
    effects.push(notifyOf(draft, 'width.applied', { value: draft.widthControl.autoValue, original }, false));
  } else {
    effects.push(notifyOf(draft, 'width.already', { value: draft.widthControl.autoValue, original }, false));
  }
  draft.externalOverride = false;
}

// Pure transition: (state, event) -> { state, effects }.
// Input state is never mutated. When durable fields change, a single
// { type: 'persist', mode, originalWidth } effect is placed FIRST so
// storage is updated before any game command is sent.
export function reduceWidth(state, event) {
  const next = { ...state };
  const effects = [];
  const finish = () => {
    if (next.mode !== state.mode || next.originalWidth !== state.originalWidth) {
      effects.unshift({ type: 'persist', mode: next.mode, originalWidth: next.originalWidth });
    }
    return { state: next, effects };
  };

  switch (event.type) {
    case 'start': {
      if (!next.widthControl) return finish();
      next.pendingRead = true;
      next.readAttempts = 1;
      effects.push(gmcpRequestEffect(next));
      return finish();
    }

    case 'read-timeout': {
      if (!next.widthControl || !state.pendingRead) return finish();
      if (state.readAttempts < 2) {
        next.readAttempts = state.readAttempts + 1;
        next.pendingRead = true;
        effects.push(gmcpRequestEffect(next));
        return finish();
      }
      next.pendingRead = false;
      if (state.recheckPending) {
        next.recheckPending = false;
        if (next.mode === 'auto') next.externalOverride = true;
        effects.push(notifyOf(next, 'width.readFailed', {}, true));
      } else if (!state.baselineDone) {
        // baselineDone stays false so a late GMCP reply still completes
        // the baseline cleanly; pendingRead=false blocks repeat timeouts.
        effects.push(notifyOf(next, 'width.readFailed', {}, true));
      }
      return finish();
    }

    case 'set-timeout': {
      if (!next.widthControl || state.pendingInternal === null) return finish();
      next.pendingInternal = null;
      next.recheckPending = true;
      next.pendingRead = true;
      next.readAttempts = 1;
      effects.push(gmcpRequestEffect(next));
      return finish();
    }

    case 'gmcp': {
      const w = readWidthFromGmcp(event.package, event.payload, next.widthControl);
      if (w === null) return finish();

      if (!state.baselineDone) {
        next.baselineDone = true;
        next.pendingRead = false;
        next.lastKnownWidth = w;
        if (next.mode === 'off') {
          if (w !== 0 && !state.offWarned) {
            next.offWarned = true;
            effects.push(notifyOf(next, 'width.wrapWarn', {}, false));
          }
          return finish();
        }
        applyAuto(next, effects);
        return finish();
      }

      if (state.recheckPending) {
        next.recheckPending = false;
        next.pendingRead = false;
        next.lastKnownWidth = w;
        if (next.mode === 'auto' && w !== next.widthControl.autoValue) {
          next.externalOverride = true;
          const orig = next.originalWidth !== null ? next.originalWidth : w;
          effects.push(notifyOf(next, 'width.external', { value: w, original: orig }, w !== 0));
        }
        return finish();
      }

      if (state.pendingInternal !== null) {
        // Own echo clears pendingInternal silently; any other value while
        // an internal set is still unconfirmed is held until confirmation
        // or set-timeout so no false external notice is emitted.
        next.lastKnownWidth = w;
        if (w === state.pendingInternal) next.pendingInternal = null;
        return finish();
      }

      next.lastKnownWidth = w;
      if (w === state.lastKnownWidth) return finish();
      if (next.mode === 'off') return finish();
      next.externalOverride = true;
      const orig = next.originalWidth !== null ? next.originalWidth : w;
      effects.push(notifyOf(next, 'width.external', { value: w, original: orig }, w !== 0));
      return finish();
    }

    case 'command': {
      if (!next.widthControl) {
        effects.push(notifyOf(next, 'width.unavailable', {}, false));
        return finish();
      }
      if (event.action === 'status') {
        const modeLabel = translate(state.mode === 'auto' ? 'width.modeAuto' : 'width.modeOff', {}, state.locale);
        effects.push(notifyOf(next, 'width.status', {
          mode: modeLabel,
          current: state.lastKnownWidth === null ? '-' : state.lastKnownWidth,
          original: state.originalWidth === null ? '-' : state.originalWidth,
        }, state.lastKnownWidth !== 0));
        return finish();
      }
      if (event.action === 'auto') {
        next.mode = 'auto';
        next.externalOverride = false;
        if (next.lastKnownWidth === null) {
          next.baselineDone = false;
          next.pendingRead = true;
          next.readAttempts = 1;
          effects.push(gmcpRequestEffect(next));
          return finish();
        }
        applyAuto(next, effects);
        return finish();
      }
      if (event.action === 'reset') {
        next.mode = 'off';
        next.externalOverride = false;
        next.baselineDone = true;
        next.pendingInternal = null;
        next.pendingRead = false;
        next.recheckPending = false;
        next.offWarned = true;
        if (state.originalWidth !== null) {
          const orig = state.originalWidth;
          next.originalWidth = null;
          effects.push({ type: 'send-command', command: buildWidthSetCommand(next.widthControl, orig) });
          effects.push(notifyOf(next, 'width.restored', { value: orig, original: orig }, orig !== 0));
        } else {
          effects.push(notifyOf(next, 'width.noOriginal', {}, state.lastKnownWidth !== 0));
        }
        return finish();
      }
      return finish();
    }

    default:
      return finish();
  }
}

// Renders a notify effect into one localized text (warning appended
// when effect.warn is true). Adapters print strings from this helper.
export function renderWidthNotice(effect) {
  const base = translate(effect.key, effect.params || {}, effect.locale);
  if (!effect.warn) return base;
  return `${base} ${translate('width.wrapWarn', {}, effect.locale)}`;
}

// Renders the width-only help block for a profile with widthControl.
export function buildWidthHelpBlock(profile, locale = profile.locale) {
  if (!profile.widthControl) return translate('width.unavailable', {}, locale);
  return translate('help.width', {
    cmd: profile.command || '/arksylab',
    sub: commandName('width', locale),
    autoValue: profile.widthControl.autoValue,
  }, locale);
}

// Full localized help: existing help.full (with profile carriers) plus
// the width section appended ONLY when profile.widthControl is set.
export function buildHelp(profile, locale = profile.locale) {
  const base = translate('help.full', {
    carriers: (profile.carrierCommands || []).join(', '),
  }, locale);
  if (!profile.widthControl) return base;
  return `${base}\n${buildWidthHelpBlock(profile, locale)}`;
}
