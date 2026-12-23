// messages.js - the user-facing message catalog, arkmap-js LOCALES
// pattern: English-first, Polish opt-in per call, no global state.
// Polish texts are pure ASCII by design - the game world and this
// repository both use no diacritics (LINE-FORMATS sec. 3).

export const LOCALES = Object.freeze(['en', 'pl']);

export function resolveLocale(locale) {
  return locale === 'pl' ? 'pl' : 'en';
}

export const MESSAGES = {
  en: {
    'help.short':
      'Unknown /arksylab command. See /arksylab help.',
    'help.full':
      'ArkSylab - syllabic speech camouflage.\n' +
      '\n' +
      'Sending:\n' +
      '  as <command> <content>    open mode (PLAINTEXT - a disguise, not a cipher)\n' +
      '  ash <command> <content>   keyed mode (ChaCha20-Poly1305, shared passphrase)\n' +
      '  commands: {carriers}\n' +
      '\n' +
      'Plugin commands:\n' +
      '  /arksylab pass <pass>            set the passphrase for this character\n' +
      '  /arksylab pass reset             clear the passphrase\n' +
      '  /arksylab dialect auto           dialect from the character race (GMCP)\n' +
      '  /arksylab dialect <name>         human|elven|gnomish|dwarven|half-elven|ogrish|halfling|mutant\n' +
      '  /arksylab colors                 list colors\n' +
      '  /arksylab colors open|keyed      opens the color picker\n' +
      '  /arksylab colors open|keyed <#rrggbb>   sets the color directly\n' +
      '  /arksylab colors reset           back to the defaults\n' +
      '  /arksylab echo                   raw speech preview state\n' +
      '  /arksylab echo on|off            show raw server line before decoded (2 lines)\n' +
      '  /arksylab status                 state\n' +
      '  /arksylab help                   this text',
    'echo.status':
      'Raw speech preview: {state}',
    'error.unknownEchoArg':
      'Unknown echo argument {token}. Valid: on, off',
    'pass.set':
      'Passphrase set for this character.',
    'pass.reset':
      'Passphrase cleared.',
    'status.passSet': 'set',
    'status.passUnset': 'not set',
    'dialect.set':
      'Dialect set to {dialect}.',
    'dialect.auto':
      'Dialect follows the character race: {dialect}.',
    'dialect.fallback':
      'Auto dialect unavailable; fallback: {dialect}.',
    'error.unknownDialect':
      'Unknown dialect. Valid: {valid}',
    'colors.list':
      'Colors - open: {open}, keyed: {keyed}',
    'colors.set':
      'Color set ({which}): {color}',
    'colors.reset':
      'Colors reset to defaults.',
    'error.unknownColorName':
      'Unknown color target {which}. Valid: {valid}',
    'error.badColorHex':
      'Malformed color {color}; expected #rrggbb.',
    'error.unknownCarrier':
      'Unknown speaking command {token}. Valid: {valid}',
    'error.overLimit':
      'Content too long for {mode} mode: {actual} bytes, limit {max}.',
    'error.recipientNotFound':
      "No being matching '{recipient}' here.",
    'error.keyedNeedsPassphrase':
      'Keyed mode needs a passphrase: /arksylab pass <pass>',
    'status.line':
      'Passphrase: {passState}; dialect: {dialect}; colors: open {open}, keyed {keyed}',
    'width.applied':
      'Screen width auto: set to {value} for single-line decoding (original {original} saved). {cmd} {sub} reset restores it; manual changes are not reverted.',
    'width.already':
      'Screen width is already {value}; auto mode active (original {original} saved).',
    'width.external':
      'Screen width changed outside ArkSylab to {value}. ArkSylab will not revert it this session. {cmd} {sub} auto enables auto again; {cmd} {sub} reset restores original ({original}).',
    'width.restored':
      'Original screen width restored: {value}. Width management is now off for this character.',
    'width.noOriginal':
      'No original screen width saved. Width management is now off; game width left unchanged.',
    'width.readFailed':
      'Could not read current screen width via GMCP; game width left unchanged. Retry the auto command to try again.',
    'width.unavailable':
      'Screen width management is not supported by this profile.',
    'width.status':
      'Screen width - mode: {mode}; current: {current}; saved original: {original}',
    'width.modeAuto': 'auto (managed)',
    'width.modeOff': 'off (manual)',
    'width.wrapWarn':
      'Warning: screen width other than 0 can wrap lines - ArkSylab may not work correctly. Set width to 0 for reliable decoding.',
    'help.width':
      'Screen width:\n' +
      '  {cmd} {sub}                 screen width status\n' +
      '  {cmd} {sub} auto           set screen width to {autoValue} (default) so speech lines do not wrap\n' +
      '  {cmd} {sub} reset          restore original screen width and turn width management off\n' +
      '  Note: auto disables word wrapping of all game text. Manual width changes are respected and reported.',
  },
  pl: {
    'help.short':
      'Nieznana komenda /arksylab. Zobacz /arksylab pomoc.',
    'help.full':
      'ArkSylab - sylabowy kamuflaz mowy.\n' +
      '\n' +
      'Wysylka:\n' +
      '  as <komenda> <tresc>    tryb jawny (JAWNY TEKST - kamuflaz, nie szyfr)\n' +
      '  ash <komenda> <tresc>   tryb haslowy (ChaCha20-Poly1305, wspolne haslo)\n' +
      '  komendy: {carriers}\n' +
      '\n' +
      'Komendy pluginu:\n' +
      '  /arksylab haslo <haslo>          ustawia haslo dla tej postaci\n' +
      '  /arksylab haslo reset            czysci haslo\n' +
      '  /arksylab dialekt auto           dialekt z rasy postaci (GMCP)\n' +
      '  /arksylab dialekt <nazwa>        czlowiek|elf|gnom|krasnolud|polelf|ogr|halfling|mutant\n' +
      '  /arksylab kolory                 lista kolorow\n' +
      '  /arksylab kolory otwarte|haslowe     otwiera picker kolorow\n' +
      '  /arksylab kolory otwarte|haslowe <#rrggbb>   ustawia kolor wprost\n' +
      '  /arksylab kolory reset           przywrocenie wartosci domyslnych\n' +
      '  /arksylab echo                   stan podgladu surowej wypowiedzi\n' +
      '  /arksylab echo on|off            pokazuje surowa linie serwera przed odkodowana (2 linie)\n' +
      '  /arksylab status                 stan\n' +
      '  /arksylab pomoc                  ten tekst',
    'echo.status':
      'Podglad surowej wypowiedzi: {state}',
    'error.unknownEchoArg':
      'Nieznany argument echo: {token}. Dostepne: on, off',
    'pass.set':
      'Ustawiono haslo dla tej postaci.',
    'pass.reset':
      'Wyczyszczono haslo.',
    'status.passSet': 'ustawione',
    'status.passUnset': 'brak',
    'dialect.set':
      'Ustawiono dialekt: {dialect}.',
    'dialect.auto':
      'Dialekt z rasy postaci: {dialect}.',
    'dialect.fallback':
      'Auto dialekt niedostepne; fallback: {dialect}.',
    'error.unknownDialect':
      'Nieznany dialekt. Dostepne: {valid}',
    'colors.list':
      'Kolory - jawny: {open}, haslowy: {keyed}',
    'colors.set':
      'Ustawiono kolor ({which}): {color}',
    'colors.reset':
      'Przywrocono domyslne kolory.',
    'error.unknownColorName':
      'Nieznany cel koloru {which}. Dostepne: {valid}',
    'error.badColorHex':
      'Nieprawidlowy kolor {color}; oczekiwano #rrggbb.',
    'error.unknownCarrier':
      'Nieznana komenda mowy {token}. Dostepne: {valid}',
    'error.overLimit':
      'Za dluga tresc w trybie {mode}: {actual} bajtow, limit {max}.',
    'error.recipientNotFound':
      "Brak istoty pasujacej do '{recipient}' w tym miejscu.",
    'error.keyedNeedsPassphrase':
      'Tryb haslowy wymaga hasla: /arksylab haslo <haslo>',
    'status.line':
      'Haslo: {passState}; dialekt: {dialect}; kolory: jawny {open}, haslowy {keyed}',
    'width.applied':
      'Szerokosc ekranu auto: ustawiono {value} dla wypowiedzi w jednej linii (oryginal {original} zapisany). {cmd} {sub} reset przywraca oryginal; recznych zmian nie cofam.',
    'width.already':
      'Szerokosc ekranu jest juz {value}; tryb auto aktywny (oryginal {original} zapisany).',
    'width.external':
      'Szerokosc ekranu zmieniona poza ArkSylab na {value}. ArkSylab nie cofnie jej w tej sesji. {cmd} {sub} auto wlacza ponownie auto; {cmd} {sub} reset przywraca oryginal ({original}).',
    'width.restored':
      'Przywrocono oryginalna szerokosc ekranu: {value}. Zarzadzanie szerokoscia jest wylaczone dla tej postaci.',
    'width.noOriginal':
      'Brak zapisanego oryginalu szerokosci. Zarzadzanie szerokoscia wylaczone; szerokosc w grze bez zmian.',
    'width.readFailed':
      'Nie udalo sie odczytac biezacej szerokosci przez GMCP; szerokosc w grze bez zmian. Sprobuj ponownie komenda auto.',
    'width.unavailable':
      'Zarzadzanie szerokoscia ekranu nie jest obslugiwane w tym profilu.',
    'width.status':
      'Szerokosc ekranu - tryb: {mode}; biezaca: {current}; zapisany oryginal: {original}',
    'width.modeAuto': 'auto (zarzadzane)',
    'width.modeOff': 'off (reczne)',
    'width.wrapWarn':
      'Ostrzezenie: szerokosc inna niz 0 moze lamac linie - ArkSylab moze nie dzialac poprawnie. Ustaw szerokosc 0.',
    'help.width':
      'Szerokosc ekranu:\n' +
      '  {cmd} {sub}                 stan szerokosci ekranu\n' +
      '  {cmd} {sub} auto           ustawia szerokosc {autoValue} (domyslnie), zeby wypowiedzi nie byly lamane\n' +
      '  {cmd} {sub} reset          przywraca oryginalna szerokosc i wylacza zarzadzanie szerokoscia\n' +
      '  Uwaga: auto wylacza zawijanie calego tekstu gry. Reczne zmiany szerokosci sa respektowane i sygnalizowane.',
  },
};

// key -> text; {param} substitution. Polish falls back to English for
// a missing key; a missing English key is a programmer error and
// throws.
export function translate(key, params = {}, locale) {
  const loc = resolveLocale(locale);
  let text = MESSAGES[loc][key];
  if (text === undefined) {
    if (loc === 'pl') {
      text = MESSAGES.en[key];
      if (text === undefined) return null;
    } else {
      throw new Error(`unknown message key: ${key}`);
    }
  }
  return text.replace(/\{(\w+)\}/g, (m, name) =>
    (params[name] !== undefined ? String(params[name]) : m));
}

// CLDR plural rules for the two supported locales; forms are
// [one, other] for en and [one, few, many] for pl.
export function plural(locale, n, forms) {
  if (resolveLocale(locale) === 'en') {
    return n === 1 ? forms[0] : forms[1];
  }
  const mod10 = n % 10, mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}
