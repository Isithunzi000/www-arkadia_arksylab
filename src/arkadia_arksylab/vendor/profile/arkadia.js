// profile/arkadia.js - the Arkadia (PL) host profile: Polish carrier
// commands, Polish marker strings, the GMCP race mapping. These
// literals are wire constants of the Arkadia deployment (DECISIONS).

import { validateWidthControl } from '../width.js';
import { ARKADIA_ADVERBS } from './arkadia-adverbs.js';

export const arkadiaProfile = Object.freeze({
  name: 'arkadia',

  // carrier commands accepted after the as/ash prefix (DECISIONS sec. 1)
  carrierCommands: Object.freeze([
    'szepnij', 'powiedz', 'ppowiedz', 'krzyknij', 'pkrzyknij', "'", '"',
  ]),

  sendPrefixes: Object.freeze({ open: 'as', keyed: 'ash' }),

  // display markers (DECISIONS sec. 4); the mode is NEVER color-only
  markers: Object.freeze({
    open: 'w ArkSylab:',
    keyed: 'w ArkSylab (haslo):',
  }),

  // /arksylab dialekt takes the raw GMCP nominatives (owner decision);
  // unknown race falls back to czlowiek (DECISIONS sec. 2)
  raceToDialectKey: Object.freeze({
    czlowiek: 'human',
    elf: 'elf',
    polelf: 'halfelf',
    ogr: 'ogre',
    gnom: 'gnome',
    krasnolud: 'dwarf',
    halfling: 'halfling',
    mutant: 'mutant',
  }),
  fallbackDialectKey: 'human',

  // dialect names for the /arksylab dialekt command (PL nominatives)
  dialectNames: Object.freeze({
    human: 'czlowiek', elf: 'elf', gnome: 'gnom', dwarf: 'krasnolud',
    halfelf: 'polelf', ogre: 'ogr', halfling: 'halfling', mutant: 'mutant',
  }),

  // display colors (DECISIONS sec. 9)
  defaultColors: Object.freeze({ open: '#35c4ff', keyed: '#b48cff' }),

  // per-line capacity (SPEC-FRAME sec. 5)
  maxWireChars: 3736,
  // How `dialect auto` learns the character race: send a GMCP request
  // and read the race from the char.info reply (verified online that
  // the game command `stan` does NOT resend char.info).
  charInfoSource: Object.freeze({ type: 'gmcp', request: 'char.info' }),
  // UI locale of the profile (international package, per-host language)
  // and the carriers that accept an optional `[jak]` adverb slot.
  locale: 'pl',
  adverbCarriers: Object.freeze(['ppowiedz', 'pkrzyknij', '"']),
  // 1.3.0 core speech parser: full sorted adverb vocabulary (1274 ASCII entries),
  // minimum 1-word abbreviation length, dot token suppressing the default
  // adverb, and carriers where a matched adverb falls back to plain text
  // when nothing follows (`pkrzyknij` requires non-empty text after adverb).
  adverbs: ARKADIA_ADVERBS,
  adverbMinAbbrLength: 3,
  adverbNoneToken: '.',
  adverbOptionalCarriers: Object.freeze(['ppowiedz', '"']),

  // screen width management (DECISIONS sec. 2): auto sets `opcje szerokosc 0`
  // on session start; width != 0 lets the server wrap long speech lines.
  widthControl: validateWidthControl({
    gmcpPackage: 'char.options',
    field: 'screen_width',
    request: 'char.options',
    setCommand: 'opcje szerokosc {value}',
    autoValue: 0,
  }),

  // the plugin command namespace
  command: '/arksylab',
});
