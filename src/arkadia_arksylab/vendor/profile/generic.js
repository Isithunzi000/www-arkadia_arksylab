// profile/generic.js - a host-agnostic profile for any other MUD:
// English dialect names, configurable carrier commands and markers.
// Frame constants (tables, frame layout) stay identical - they are the
// interoperability contract; only the host surface differs.

import { validateWidthControl } from '../width.js';

export function createGenericProfile(overrides = {}) {
  const { widthControl = null, adverbs = null, ...rest } = overrides;
  return Object.freeze({
    name: 'generic',
    carrierCommands: Object.freeze(['whisper', 'say', 'psay', 'shout', 'pshout', "'", '"']),
    sendPrefixes: Object.freeze({ open: 'as', keyed: 'ash' }),
    markers: Object.freeze({
      open: 'in ArkSylab:',
      keyed: 'in ArkSylab (pass):',
    }),
    raceToDialectKey: Object.freeze({}),
    fallbackDialectKey: 'human',
    dialectNames: Object.freeze({
      human: 'human', elf: 'elven', gnome: 'gnomish', dwarf: 'dwarven',
      halfelf: 'half-elven', ogre: 'ogrish', halfling: 'halfling',
      mutant: 'mutant',
    }),
    defaultColors: Object.freeze({ open: '#35c4ff', keyed: '#b48cff' }),
    maxWireChars: 3736,
    // How `dialect auto` learns the character race; a MUD without a
    // gmcp char info reply overrides this (game command, gag, none).
    charInfoSource: Object.freeze({ type: 'gmcp', request: 'char.info' }),
    locale: 'en',
    adverbCarriers: Object.freeze(['psay', 'pshout', '"']),
    // Empty by default: on unknown hosts the parser never cuts words from text.
    adverbs: Object.freeze([]),
    adverbMinAbbrLength: 3,
    adverbNoneToken: null,
    adverbOptionalCarriers: Object.freeze(['"']),
    command: '/arksylab',
    ...rest,
    // Copy and sort overrides.adverbs without mutating the caller array.
    adverbs: adverbs === null ? Object.freeze([]) : Object.freeze([...adverbs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))),
    // null by default on unknown hosts: width feature hidden and inert.
    widthControl: validateWidthControl(widthControl),
  });
}

export const genericProfile = createGenericProfile();
