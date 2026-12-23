# ArkSylab WWW — notatki techniczne

Zbiór trwałych ustaleń technicznych rozszerzenia `www-arkadia_arksylab` dla oficjalnego klienta WWW Arkadii. Wersja wtyczki opisana w tym dokumencie: **1.0.7** (stan zweryfikowany w kodzie i w grze w dniu 2026-12-23). Dokument ma charakter referencji technicznej, nie dziennika etapów. Opis dla gracza jest w `README.md` (pilnowany przez `tests/readme.test.mjs` i `tests/technical_notes.test.mjs`).

## 1. Biblioteka rdzenia i przypięcie (`vendor/`)

- Rdzeń to `arksylab-js` w wersji **1.2.0** — biblioteka jest wspólna dla adapterów www i Dargoth i nie zawiera żadnej logiki odmiany opisów obiektów, listy obiektów w pokoju ani składni wtyczki poza profilowymi listami nośników.
- Przypięcie jest trwałe w `LIBRARY-PIN.json` i powtarzalne z `scripts/vendor_library.py`:
  - `tag`: `v1.2.0`,
  - `commit`: `6b4116b8b8728d6f5c7ddc34948844f6403f209f`,
  - `tagObject` (adnotowany tag): `27a34fae424475e1ccf4249678cd416a2568ef57`,
  - `tarball`: `https://codeload.github.com/Isithunzi000/arksylab-js/tar.gz/refs/tags/v1.2.0`,
  - `tarballSha256`: `6f84162b4450acbe5075364aa5166d54a0b3180ce3f7787faa2f0d0015f8e42a`.
- Kopiowane pliki biblioteki leżą w `src/arkadia_arksylab/vendor/` (10 plików `src/*.js` oraz `profile/arkadia.js` i `profile/generic.js` — łącznie 12 plików `.js`). Każdy plik ma wpis w `LIBRARY-PIN.json` z polem `sha256` i `source` względem archiwum tagu.
- Weryfikacja lokalna i w CI: `python3 scripts/vendor_library.py --verify-only --dest src/arkadia_arksylab` (zwraca `{"verified": 12, ...}`), a w `package.json` skrypt `npm run vendor:check`. Weryfikator porównuje także `LIBRARY-PIN.json` z `vectors/` i testami (`tests/library_vendor.test.mjs`, `tests/golden_vectors.test.mjs`, `tests/vendor_script.test.mjs`).
- Jedynym modułem wtyczki importującym `vendor/` jest `src/arkadia_arksylab/engine.js` — reszta kodu korzysta z jego eksportów (`engine`, `codec`, `profile`, `tables` itd.).
- Licencje: wtyczka `AGPL-3.0` (`LICENSE`), biblioteka `MIT` — pełny tekst licencji biblioteki jest w `THIRD-PARTY-NOTICES.md`, który wchodzi do paczek wydania. Testy `firefox_guard.test.mjs`, `manifest.test.mjs` i higiena pilnują spójności metadanych.

## 2. Architektura rozszerzenia MV3: dwa światy i loader

Oficjalny klient gry działa w głównym świecie strony (`MAIN`), a rozszerzenie przeglądarki ma dostęp do `chrome.runtime` tylko w świecie izolowanym. Stąd podział na trzy pliki wejściowe w `src/arkadia_arksylab/`:

- `arksylab_shim.js` — content script w świecie `MAIN` (`"world": "MAIN"`, `run_at: "document_idle"`). Jest klasycznym skryptem IIFE (nie modułem), pracuje na `window` klienta: podpina się pod `win.Gmcp`, `win.Input`, `win.Client`, `win.Output`, `win.Text`. Ma znacznik `window.__arksylab_shim_loaded__` chroniący przed podwójnym montowaniem i udostępnia diagnostycznie `window.__arksylab_shim` (`version()` zwraca `EXT_VERSION`, `buildDate()` zwraca `EXT_DATE`, `getObjects`, `sendQuiet`, `requestGmcp`, `onGmcpInfo` itd.). Wersja i data w nagłówku shima (`EXT_VERSION = '1.0.7'`, `EXT_DATE`) muszą być zgodne z `manifest.json` — pilnują tego testy (`shim.test.mjs`, `manifest.test.mjs`, `stamp.test.mjs`).
- `arksylab_loader.js` — content script w domyślnym świecie izolowanym (`"js": ["arksylab_loader.js"]`, `run_at: "document_idle"`). Tworzy element `<script type="module" src="chrome.runtime.getURL('arksylab_main.js')">` i dokleja go do `document.documentElement`, żeby moduł ESM wykonał się w świecie `MAIN` strony z dostępem do `window` klienta. W `manifest.json` pole `web_accessible_resources` udostępnia zasoby `['*.js', 'vendor/*.js', 'vendor/profile/*.js']` dla `https://arkadia.rpg.pl/*`.
- `arksylab_main.js` — moduł ESM ładowany przez loader. Importuje `engine.js`, `send.js`, `receive.js`, `state.js`, `odmianaCache.js`, `commands.js`, `colorsPopup.js`, `widthController.js`, `dialectAuto.js` i łączy je z fasadą shima.

`manifest.json` (Manifest V3) zawiera:
- `matches`: `["https://arkadia.rpg.pl/*"]`, `host_permissions`: `https://arkadia.rpg.pl/*` i `https://isithunzi000.github.io/*` (to drugie dla sprawdzania aktualizacji na Pages),
- `browser_specific_settings.gecko`: `id` `arkadia_arksylab@isithunzi000`, `strict_min_version` `"142.0"`, `update_url` `https://isithunzi000.github.io/www-arkadia_arksylab/updates.json` oraz `data_collection_permissions.required: ["none"]` (wymóg współczesnego AMO dla dodatków do Firefoksa 142+).

## 3. Stan postaci, magazyn ustawień i klucz hasła

- Ustawienia są per postać w `localStorage` strony, pod kluczem zbudowanym z identyfikatora postaci z GMCP `char.info` (`id`): klucz ma postać `'arksylab:' + currentCharId` (funkcja `storageKey()` w `arksylab_main.js`). Zanim klient otrzyma `char.info` z poprawnym dodatnim `id`, `store` zapisuje do tymczasowej mapy `tempStore` wyłącznie w RAM — zero zapisu pod kluczem „nieznanej postaci”.
- `setCurrentCharId` czyści `tempStore` i wywołuje subskrybentów `charChangeSubs`. Kolejność subskrypcji jest istotna: `createCharacterState` rejestruje pierwszy odczyt (`state.reload()`), a później zarejestrowany callback w `arksylab_main.js` wywołuje `reader.resetForCharacterSwitch()` (czyści cache odmian w RAM), niszczy i tworzy od nowa kontrolery szerokości ekranu i dialektu auto (po wyczyszczeniu ich timerów i subskrypcji).
- Hasło (`passphrase`) jest zapisywane w magazynie postaci lokalnie, w postaci jawnej (ostrzeżenie o tym jest w `README.md`). Wtyczka nigdy nie wypisuje hasła w komunikatach ani nie wysyła go do gry. Bajty klucza wyprowadzone przez `deriveKey` są trzymane wyłącznie w RAM.
- Czyszczenie przy wyładowaniu (`destroy`): shim i moduł zdejmują własne nasłuchy, czyszczą timery i ogony buforów linii, przywracają oryginalne funkcje klienta podmienione przez shim (idempotentnie — kolejne przeładowanie rozszerzenia lub ponowna injekcja nie zostawia podwójnych callbacków).

## 4. Odbiór mowy i bezpieczeństwo wypisu (`gmcp_msgs`, ogony, `echo`)

Oficjalny klient przesyła linie tekstu w komunikatach GMCP `gmcp_msgs` (`type` to m.in. `comm`, `other`, `prompt`). Shim podpina się w `win.Gmcp.parse_option_subnegotiation` i obserwuje ramki zaczynające się od bajtu subnegotiation GMCP (`0xC9` po `IAC SB`):

- Przetwarzane są wyłącznie ramki `type === 'comm'` lub `'other'`. Każda inna ramka (w tym `prompt`) wywołuje `flushAllTails()` i przechodzi do natywnej funkcji `_origGmcp` — shim nie zmienia zachowania promptu klienta.
- Pole `text` z JSON-a jest dekodowane przez `atob`. Klient serwuje tekst w porcjach, które nie muszą pokrywać się z granicami linii: shim skleja ostatni niepełny fragment (`tails[type]`) z kolejną ramką i dzieli po `\n`. Ostatni element po ostatnim `\n` zostaje w `tails[type]` do domknięcia nowej linii albo do `flushTail(type)` przy zmianie typu strumienia lub na innej ramce `gmcp_msgs`. `flushTail` przepuszcza ogon przez ten sam `lineHandler`, dzięki czemu wypowiedź ucięta między pakietami nie gubi się i nie dekoduje na pół.
- Czysty pakiet: jeśli wszystkie kompletne linie z pakietu mają werdykt `pass`, nie ma ogona i nie było wcześniej zaległego ogona (`prevTail` pusty), shim przekazuje **oryginalną ramkę GMCP bez zmian** do `_origGmcp` (`return false`). Dzięki temu inne rozszerzenia/skrtypty mowy w kliencie (np. kolejka mowy lub inne pluginy w łańcuchu) widzą oryginalne ramki dokładnie raz. Zmodyfikowana ramka lub częściowo przetworzony pakiet jest emitowany przez ścieżkę bufora wyjścia z zachowaniem kolejności linii.
- Linia podawana do `lineHandler` ma usunięte sekwencje ANSI (`ANSI_RX`) i końcowe `\r`.

`lineHandler` w `arksylab_main.js` robi dokładnie dwie rzeczy i w tej kolejności:
1. `reader.handleLine(clean)` — pasywne zapamiętanie ewentualnego bloku `odmien` do cache w RAM (wynik zwracany przez `handleLine` to `undefined`; wynik nie wpływa na to, co widać na ekranie),
2. zwraca `decideSpeechLine(clean, deps)` z `receive.js` — jedyny rodzaj decyzji to `pass` albo `replace` (brak werdyktu `mask`).

W `decideSpeechLine` dekodowanie jest fail-closed:
- wywołanie `codec.processLine` z aktualnym kluczem i `defaultDialectId`,
- dodatkowe sprawdzenie `engine.matchSpeakingLine`, wyliczenie pozycji `start` początku payloadu i porównanie `res.line === prefixText + marker + ' ' + res.content`, gdzie `marker` pochodzi z `engine.buildSpeechMarker(profile, mode, dialectId, tables)` (markery `w ArkSylab dialekt <nazwa>` / `w ArkSylab dialekt <nazwa> (haslo)`, a przy nieznanym identyfikatorze dialektu bazowe `w ArkSylab` / `w ArkSylab (haslo)` z profilu),
- każde odstępstwo lub wyjątek daje `{ action: 'pass' }` i linia pozostaje na ekranie bez zmian.

Wypis i bezpieczeństwo HTML w shimie (`emitVerdict` i `buildReplacementHtml`):
- Zawsze jest używany `textContent`/escape — nigdy surowy niezescapowany string z dekodowania. Funkcja `buildReplacementHtml` buduje HTML jako: przetworzony prefiks (przez `Text.encode_html` i `Text.parse_patterns` klienta, z fallbackiem `escapeHtml(v.prefixText)` gdy te funkcje są niedostępne) plus `<span style="color:HEX">` + `escapeHtml(v.replacement)` + `</span>`. Kolor jest walidowany przez `HEX_RX` (`^#[0-9a-fA-F]{6}$`) z domyślnym `#35c4ff` przy błędnej wartości, a `v.replacement` (zawierające marker i odkodowaną treść) przechodzi wyłącznie przez `escapeHtml`. Nawet poprawnie zaszyfrowany HTML (`<b>`, `<script>` itd.) wyświetla się jako zwykły tekst.
- Gdy `getEcho()` zwraca `false` (ustawienie `/arksylab echo off`, domyślne dla nowej postaci), `emitVerdict` nie odkłada surowej linii do bufora — na ekran trafia tylko sformatowana linia odkodowana. Gdy `echo on`, `v.alsoRaw === true` i shim woła `pushRawToBuffer(rawLine + '\n', type)` przed wypisem rozkodowanej linii — surowa linia trafia do `Output.buffer` klienta (sklejana z sąsiednim wpisem tego samego `type`), więc renderuje się wraz z normalnym cyklem klienta i naturalnym znakiem zachęty. Niedekodowane linie są zawsze wypisywane raz przez `pushRawToBuffer`.
- Domyślne kolory to `#35c4ff` (jawny) i `#b48cff` (hasłowy). `lineHandler` nie chowa żadnych linii `odmien`, pustych linii ani promptów — ręczne `odmien` gracza jest w całości widoczne.

## 5. Wysyłka `as` / `ash` i obsługa komend lokalnych `/arksylab`

Komendy lokalne i wysyłkowe są przechwytywane w dwóch miejscach shimowej warstwy `Input` (oraz przekazywane z `Input.process_input`):

- `ASH_RX` w shimie to `/^\s*(as|ash)(?:\s+([\s\S]*))?$/i` (dopasowanie całej komendy). `CMD_PLUGIN_RX` w `arksylab_main.js` to `/^\s*\/arksylab(?:\s+([\s\S]*))?$/i`. Funkcja `isCommandText` łączy oba.
- Hook `win.Input.send(cmd)`: gdy `isCommandText(cmd)` jest prawdziwe, komenda jest kierowana do `dispatchPluginText` i zwracane jest `true` — nigdy nie przechodzi do natywnej wysyłki klienta. Inne komendy idą do `_origInput` bez zmian.
- Hook `win.Input.process_input()`: obsługuje wpisy wieloczęściowe z separatorem klienta. Separator pochodzi z `inputSplitRegex()` — bazuje na kodzie znaku `win.Conf.data.input_split` (jeśli klient ma ustawiony separator, np. średnik) i dodatkowo rozdziela po znaku `↵` (`String.fromCharCode(8629)`). Wpis jest dzielony na części:
  - części rozpoznane jako `isCommandText` (`as`, `ash`, `/arksylab`) są wykonywane przez wtyczkę przez `dispatchPluginText`, a `as`/`ash` trafiają do historii strzałki przez `addAsAshToHistory`,
  - pozostałe niepuste części są zbierane w batche i przekazywane do natywnego `_origProcessInput` po złączeniu znakiem `↵` (znak nowej linii wejścia klienta), dzięki czemu klient wykonuje je jako osobne komendy w naturalnej kolejności.
  - Skutek praktyczny opisany w `README.md`: `powiedz jeden; as powiedz dwa` wykonuje obie komendy (pierwszą normalnie w grze, drugą przez ArkSylab), a `as powiedz jeden; dwa` wysyła szyfrogram `jeden` oraz wykonuje zwykłą komendę gry `dwa`. Z tego powodu `README.md` odradza stawianie separatora w treści wiadomości, odbiorcy lub przysłówku.
- Po przechwyceniu części wtyczkowych shim czyści pole wejścia i stany pomocnicze pola (`field.value`, kursor, `index`, `prefix`, `prefix_history`, kolor pola), żeby tekst wtyczkowy nie został w polu do ponownego wysłania.

Wygenerowana linia do gry (`createAsAshHandler` w `send.js`):
- `decideSend` zwraca `kind: 'game'` z gotowym `command` (nośnik gry, np. `szepnij ... <sylaby>`, bez prefiksu `as`/`ash`) lub `kind: 'refuse'` z komunikatem lokalnym.
- Adapter wysyła gotową komendę do gry przez `deps.sendQuiet(decision.command)`, co w shimie wywołuje `win.Client.send(cmd + '\r\n')`. Ta ścieżka nie przechodzi ponownie przez `Input.process_input` i nie włącza separatora `;` na wysłanej linii. Do `win.Client.send` dołączane są znaki powrotu karetki i nowej linii (`\r\n`). Błąd wysyłki (`false` lub odrzucenie Promise) daje komunikat lokalny i nigdy nie powoduje wysyłki surowego `as`.
- Komendy `/arksylab` są lokalne: `commandHandler` kieruje je do `runLocalCommand` z `commands.js`. Wyjątek: ustawianie hasła przed poznaniem `char.id` (`currentCharId === null` i komenda hasła) daje komunikat, że wtyczka czeka na dane postaci z gry — dzięki temu hasło nie ląduje w tymczasowym magazynie sesji przed identyfikacją postaci.

Historia poleceń pod strzałką w górę w oficjalnym kliencie:
- `addAsAshToHistory` zapisuje wpisy `as`/`ash` wyłącznie w tablicy w pamięci karty `win.Input.history` (deduplikacja na pozycji 0, przycięcie do limitu z `Conf.data.history_limit`, domyślnie 20) i tylko gdy lokalne echo klienta nie jest wyłączone (`win.Client.options.echo !== false`). Po odświeżeniu strony ta historia znika.
- Komendy `/arksylab ...` (w tym `/arksylab haslo <hasło>`) nigdy nie trafiają do `Input.history` wtyczki — shim je konsumuje przed natywnym `process_input`. Odpowiednie ostrzeżenia o prywatności hasła są w `README.md`.

## 6. Dobór odbiorcy i pasywna odmiana (brak pracy w tle)

Logika doboru odbiorcy w `send.js` (`decideSend` i `pickTarget`) jest współdzielona w zachowaniu z adapterem Dargoth; różnice wynikają wyłącznie z dostępnych danych klienta:

- Nośniki z odbiorcą to `szepnij` (celownik) oraz `powiedz do`, `' do`, `ppowiedz do` (i z przysłówkiem przed `do`), `" do` — dla wszystkich wspólnym warunkiem jest obecność niepustej treści po odbiorcy.
- Priorytet `pickTarget` (synchroniczny, bez jakiejkolwiek wysyłki do serwera):
  1. `findExplicitObjectToken` — w www **wyłącznie token `ob_<numer>`** (`/^ob_\d+$/`). Skróty `@1` nie są wspierane: w www `listObjects` pochodzi z `shim.getObjects()` (`win.Game.data.objects.data`), które zwraca tylko `{ num, desc }` bez pola `shortcut`, a dodatkowo odrzuca obiekty z `o.avatar === true`. Wtyczka celowo nie czyta `@` w roli skrótu, żeby nie wysłać błędnego celu do gry.
  2. Pula fraz `buildPhrasePool`: dla każdego obiektu z pokoju z niepustym `desc` zbiera bazowy opis (`desc`), wszystkie 6 przypadków z cache odmian (`Mianownik`, `Dopelniacz`, `Celownik`, `Biernik`, `Narzednik`, `Miejscownik` z `getOdmianaForms`) oraz słowa kluczowe `Rozpoznawane nazwy` z cache. Wygrywa najdłuższa fraza pasująca na początku tekstu na granicy słowa (po wspólnej długości preferowana jest forma oczekiwanego przypadku), o ile po niej pozostaje treść.
  3. `matchTargetByStem` — dopasowanie po początkach wyrazów do `desc` obiektów w pokoju bez potrzeby posiadania odmian w cache: dla każdego `desc` o `N` wyrazach wymaga, by w tekście po `N` tokenach została niepusta treść i by każdy wyraz tekstu z pozycji `i` spełniał regułę `wordsMatch` względem wyrazu `desc[i]`. `wordsMatch` po `toLowerCase()` zwraca `true` gdy `a === b` albo wspólny początek o długości `l` spełnia `(l === m && m >= 3) || (l >= 4 && m - l <= 3)` (`m` to minimum długości wyrazów). Wygrywa maksymalne `N`; cel to dokładny wycinek tekstu gracza do końca `N`-tego wyrazu, reszta to treść.
  4. Fallback pierwszego wyrazu — dla jednowyrazowych słów spoza opisu (np. form z `Rozpoznawane nazwy` albo znanych graczowi form odmiany); bez treści daje odmowę.
- Wtyczka nigdy nie zmienia formy wyrazów gracza — na drut idzie dokładny wycinek wpisanego tekstu, a ocenę przypadka i obecności adresata wykonuje serwer.
- Przysłówki: w `ppowiedz` i `"` przysłówek jest wydzielany tylko na pozycji przed `do` (`tokens[0] === 'do'` albo `tokens[1] === 'do'`, case-insensitive). Bez `do` pierwszy wyraz idzie do treści — to celowa zasada jednoznaczności składni (`tests/core_send.test.mjs`). `pkrzyknij` zawsze bierze pierwszy token jako przysłówek i wymaga dalszych słów treści. `krzyknij`, `powiedz` bez `do` i skróty bez `do` nie przyjmują odbiorcy.
- Odmowy lokalne (nic nie idzie do gry, wypisany jest tylko komunikat przez `outputPrint`):
  - `TARGET_REFUSAL_MSG` — `Nie rozpoznano odbiorcy lub brak treści wiadomości — nic nie wysłano.` (błąd wyboru celu/brak treści w gałęziach z odbiorcą lub `;`/`#` w odbiorcy),
  - `NO_CONTENT_MSG` — `Brak treści wiadomości — nic nie wysłano.` (brak treści w gałęziach bez odbiorcy, samo `as`/`ash` lub `;`/`#` w przysłówku).
- Limity przed kodowaniem: `checkSend` weryfikuje limit treści w bajtach — 1241 B dla `as` i 1214 B dla `ash` (tryb hasłowy wymaga ustawionego hasła).

Odmiana i cache (`odmianaCache.js`):
- Wtyczka **nigdy nie wysyła `odmien` sama** — zero `prefetch` na zdarzenia obiektów pokoju, zero kolejek, timerów i ponowień. Moduł `arksylab_main.js` nie subskrybuje `onObjectsEvent` dla odmian (API shimów `onObjectsEvent` i `sendQuiet` pozostaje jako publiczna fasada używana m.in. przez `widthController`).
- `createOdmianaReader({ cache })` jest czysto pasywnym parserem strumienia linii: otwiera blok na nagłówku `^(.+) odmienia(?:ja)? sie nastepujaco:$`, ignoruje puste linie, wymaga ścisłej kolejności 6 przypadków, przy obcej niepustej linii lub złej kolejności porzuca częściowy blok bez zapisu i bez niszczenia wcześniejszych wpisów. Po 6. przypadku zapisuje wpis w `createOdmianaCache(100)` (LRU na `Map`, limit 100 kluczy w RAM) pod kluczem z nagłówka i mianownikiem; bezpośrednio następująca linia `Rozpoznawane nazwy:` dopisuje słowa kluczowe i dodatkowe klucze cache.
- Cache nie jest zapisywany na dysk (`localStorage` przechowuje tylko ustawienia, nie formy odmian). Żyje do przeładowania strony albo zmiany postaci (wtedy wołany jest `reader.resetForCharacterSwitch()`).
- Trigger w www to ten sam tor linii mowy: `reader.handleLine` jest wołany w `lineHandler` i nigdy nie powoduje ukrycia linii — wynik wypisu zależy wyłącznie od `decideSpeechLine`.

## 7. Szerokość ekranu i dialekt auto

Oba kontrolery korzystają z reducers z biblioteki (`widthControl` i logika dialektu auto) oraz z fasady shima, bez ruszania opcji serwera na ślepo:

- Zapytania GMCP: `shim.requestGmcp(pkg)` wywołuje `win.Gmcp.send(pkg)` klienta (natywna wysyłka żądania GMCP, np. `char.options` lub `char.info` z profilu `charInfoSource`). Wtyczka nie buduje ramek telnetowych IAC ręcznie i nie wysyła żądań GMCP jako komend tekstowych.
- Zdarzenia GMCP: shim przekazuje subskrybentom wewnętrznym (`onGmcpInfo`, `onGmcpOptions`) payloady `char.info` i `char.options`, a następnie i tak zwraca `false` dla tych pakietów, żeby oryginalny klient przetworzył je normalnie. Częściowe paczki `char.options` (zawierające tylko zmienione pole) są obsługiwane przez reducer szerokości z warunkiem obecności klucza `screen_width` (i odrzuceniem tablic — pole `info` ma tablicę dozwolonych szerokości).
- Komendy ustawiające szerokość w grze (`opcje szerokosc ...`) wychodzą przez `sendQuiet` (`win.Client.send`).
- Zachowanie `szerokosc`: domyślne `auto` ustawia raz na sesję wartość 0, zapisując pierwotną szerokość postaci. Ręczna zmiana gracza w trakcie sesji nie jest cofana — wtyczka pokazuje ostrzeżenie o możliwości łamania linii i nie dekodowania długich sylab. `szerokosc reset` przywraca zapisaną wartość oryginalną (jeśli znana) i wyłącza zarządzanie trwale per postać; samo `szerokosc` pokazuje status. Jeśli odczyt GMCP `char.options` nie przyniesie `screen_width` w oczekiwanym czasie, plugin niczego nie ustawia i informuje o niepowodzeniu odczytu.
- Dialekt `auto` korzysta z rasy z GMCP `char.info` (oraz lustra rasy w kliencie jako punktu startowego), wysyłając żądanie `char.info` leniwie, gdy potrzebny jest dialekt. Mapowanie ras (`czlowiek`, `elf`, `polelf`, `ogr`, `gnom`, `krasnolud`, `halfling`, `mutant`) i fallback na `czlowiek` z krótkim komunikatem są w profilu. Ręczny `/arksylab dialekt <mianownik>` zawsze wygrywa z `auto`.
- Komendy `/arksylab kolory` otwierają lokalne okno wyboru kolorów (`colorsPopup.js`, budowane z węzłów DOM i `textContent`, bez `innerHTML`, zgodne z motywem klienta); `/arksylab echo` (bez argumentu lub `on`/`off`) pokazuje lub przełącza podgląd surowych linii i nie zmienia opcji serwerowej `echo +`.

## 8. Wydania, paczki, Pages i aktualizacje

- Na tym repo **nie ma tagów ani GitHub Releases** (zasada projektu dla rozszerzenia www). Wydania żyją w katalogu `releases/` i na GitHub Pages.
- W `releases/` na `main` trzymamy wyłącznie aktualną paczkę ZIP dla Chrome i podpisany przez AMO plik XPI dla Firefoksa dla bieżącej wersji (np. `arkadia_arksylab_1_0_7.zip` i `arkadia_arksylab_1_0_7.xpi` przy 1.0.7; `PLAN.md`/`KONTEKST.md` nie istnieją, dokumentacja jest w `README.md` i `docs/`).
- Paczkę źródłową buduje `scripts/make_release_zip.py` (deterministycznie, ze stałymi datami wpisów), a paczkę Chrome bez sufiksu roboczego przygotowuje `scripts/build.js` (`dist/`). Testy `build.test.mjs`, `chrome_zip.test.mjs`, `release_job.test.mjs` i `xpi_release.test.mjs` pilnują składu i zgodności wersji.
- Workflow `.github/workflows/build.yml` (`Build`) ma filtr ścieżek: uruchamia się na push do `main` **tylko przy zmianie `releases/*.zip`** (lub ręcznie `workflow_dispatch`). Zmiana samego kodu w `src/`, testów, README lub `docs/` **nie** odpala podpisywania AMO ani aktualizacji Pages — odpala tylko `.github/workflows/tests.yml` (`Tests`). Zmiana wersji i paczki zawiera więc zawsze zaktualizowane archiwum w `releases/` w commicie wydania.
- Kroki `Build`:
  1. `meta` — wyznacza najwyższą wersję `X.Y.Z` z nazwy pliku `arkadia_arksylab_X_Y_Z.zip` w `releases/`,
  2. `sign / sign` — wywołuje współdzielony workflow `Isithunzi000/arkadia-package-publish/.github/workflows/firefox-sign.yml@main` (podpis AMO w kanale `unlisted`; sekret kluczy AMO pochodzi z repozytorium workflow), wynik trafia na Pages jako `arkadia_arksylab.xpi` i do `updates.json` wraz z SHA-256,
  3. `build` — wykonuje `node scripts/build.js signed.xpi`, składając `dist/` (m.in. pływający `arkadia_arksylab.zip`, wersjonowany ZIP i XPI, `updates.json` oraz `index.json` ze stałymi polami `version` i listą `zip` wersjonowaną dla zgodności),
  4. `deploy` — publikuje Pages (`upload-pages-artifact` / `deploy-pages`),
  5. `sync-xpi` — po propagacji Pages pobiera publiczny XPI z `updates.json` i porównuje jego SHA-256 z `updates.json` (ponowienia na opóźnienie CDN), a następnie automatycznym botem commituje zastąpienie plików `.xpi` w `releases/` podpisanym artefaktem AMO (`rm -f releases/*.xpi` i wklejenie `arkadia_arksylab_X_Y_Z.xpi`). Dlatego po zakończeniu `Build` na `main` pojawia się commit bota `sync-xpi` — to normalny krok wydania, nie duplikat błędny. Test `release_xpi_signed.test.mjs` wymaga obecności podpisanego XPI zgodnego z `updates.json`, więc pełny zestaw testów na `main` trzeba sprawdzać po tym commicie synchronizującym.
- GitHub Pages dla wtyczki: `https://isithunzi000.github.io/www-arkadia_arksylab/`.
  - Chrome pobiera `arkadia_arksylab.zip` (link pływający z README). Po rozpakowaniu i załadowaniu w `chrome://extensions` shim sprawdza `https://isithunzi000.github.io/www-arkadia_arksylab/index.json` (`UPDATE_URL` w shimie) i porównuje `version` z lokalną `EXT_VERSION` (porównanie numeryczne po segmentach `x.y.z`). Gdy dostępna jest nowsza wersja, wyświetla lokalny komunikat/modal z przyciskiem pobrania, którego adres URL to stałe `UPDATE_ZIP_URL = .../arkadia_arksylab.zip` (bez numeru wersji w nazwie — użytkownik nie dostaje pliku z sufiksem `_1_0_X`). Szczegóły pobierania pilnują `dialect_echo_download.test.mjs` i `loader_shim.test.mjs`.
  - Firefox pobiera podpisane `arkadia_arksylab.xpi` z AMO `unlisted` i aktualizuje się automatycznie z `updates.json` (`update_url` w `manifest.json`). XPI w kanale `unlisted` nie przechodzi review listingu, ale przechodzi automatyczną weryfikację AMO i ma ważny podpis dla zwykłego Firefoksa (142+).
- `scripts/stamp_build_date.py` i test `stamp.test.mjs` pilnują daty w nagłówku shima oraz zgodności `EXT_VERSION` z `manifest.json`. Skrypty publikacji zewnętrznej poza automatycznym AMO (`unlisted` z `Build`) nie są uruchamiane bez osobnego rozkazu (Chrome Web Store i inne serwisy zewnętrzne).

## 9. Narzędzia, bramki lokalne i protokół zmian

- Środowisko testowe: **Node 24** (sprawdzaj `node -v` przed uruchomieniem; w CI `matrix.node-version` to `['24.x']`). Skrypt `npm test` to `node --test tests/*.test.mjs` — jawny glob katalogu `tests/`, dzięki czemu Node 24 nie odkrywa plików `.ts` z poziomu `node_modules` ani pomocników. Pomocniki testowe trzymaj w `tests/helpers/`.
- Zależności deweloperskie są minimalne (`jsdom` w `devDependencies`); testy używają też wbudowanego `vm` i fikcyjnych obiektów `window` symulujących klienta.
- Pełny zestaw kontroli przed pushem (lokalnie, na Node 24):
  - `npm ci`,
  - `python3 scripts/vendor_library.py --verify-only --dest src/arkadia_arksylab` (12 plików),
  - `node scripts/check_hygiene.mjs .` (`npm run lint:hygiene`) — skanuje pliki tekstowe poza `node_modules`, `.git`, `dist` i formatami binarnymi pod kątem wulgaryzmów, tokenów i wzorców danych wrażliwych; zero `violations`,
  - `npx --yes web-ext@10.10.0 lint --source-dir src/arkadia_arksylab --self-hosted --warnings-as-errors` (dokładnie ten krok wykonuje CI `Tests` — 0 błędów i 0 ostrzeżeń),
  - `npm test` (w bieżącym stanie dokumentacji 200 testów — przy zmianie liczby testów aktualizuj ten numer).
- Strażnik komunikatów commitów: `scripts/lint_commit_msg.mjs` (test `tests/commit_msg.test.mjs` oraz krok CI `Commit message guard` ze zmienną `COMMIT_MSG` dla push na `main`). Wymagania: jedna linia, wyłącznie znaki ASCII z zakresu `\x20`–`\x7e` (bez polskich znaków w komunikacie commita), długość ≤ 100 znaków, brak camelCase (`[a-z][A-Z]`), brak słów całościowych `fala`, `red`, `green`, `hunt`, `lustro`, `interop`, `mirror`, `e2e`, `dg`, `www`, `harness`, `spec`, brak `fixup`/`squash`.
- Protokół zmiany kodu (RED→GREEN): nowy test najpierw uruchamiamy lokalnie na starym kodzie na Node 24 i zapisujemy wynik (exit != 0, padnięcie z właściwego powodu — `AssertionError` na sprawdzanym zachowaniu, nigdy błąd składni testu czy brak modułu jako sztuczny RED). Następnie wprowadzamy implementację i wypychamy test + poprawkę (+ wymagane dokumenty) jednym atomowym commitem przez GitHub Git Data REST API (`force: false`). CI na `main` ma potwierdzać wyłącznie zielony stan.
- Aktualizacje repozytorium przez REST API: sprawdzać świeży `ref` przed edycją, pobierać bloby przez `GET /git/blobs/<sha>` z kontrolą rozmiaru i `sha1("blob <len>\0" + raw)`, po zapisie weryfikować przez API zarówno `sha` commita i komunikat, jak i pełną listę ścieżek drzewa (zmodyfikowane, dodane i usunięte ścieżki). Przy usuwaniu pliku przez Git Data API wpis drzewa dla ścieżki ma `"sha": null`. Po `504` lub timeout HTTP: odczekać co najmniej 45 s i odczytać stan `GET` przed jakimkolwiek ponowieniem. Zero force-push.

## 10. Pokrycie testami i wyniki weryfikacji na żywo

- Jednostkowo i integracyjnie lokalnie oraz w CI: **200/200 testów zielonych** (Node 24, zero `skipped`), obejmujących m.in. kodek i wektory golden z biblioteki, wysyłkę `send.js` (wszystkie nośniki, priorytety puli, rdzenie, odmowy, przysłówki, znaki `;`/`#`), odbiór `receive.js` i shim GMCP z ogólnymi i urwanymi liniami, bezpieczeństwo HTML (`<b>`/`<i>`/atrybuty jako tekst), historię strzałki i separator `input_split`, cache odmian i parser pasywny, szerokość i dialekt auto, popup kolorów oraz meta-dane wydania i README.
- Integracja współistnienia w `vm` na prawdziwych shimach ArkSylab 1.0.7 i ArkSzept (kanał mowy i GMCP w jednym łańcuchu klienta): scenariusze wspólnej linii bez dublowania przetestowane osobno poza repo (12/12 zaliczonych).
- Weryfikacja na żywo w oficjalnym kliencie WWW (2026-12-23, właściciel projektu, wtyczka 1.0.7 z podpiętym rdzeniem 1.2.0):
  - Chrome: **58/58** komend mowy (29 jawnych `as` i 29 hasłowych `ash` z hasłem) wysłanych i rozkodowanych poprawnie, zero błędnych treści; każda wypowiedź ma poprawny marker z nazwą dialektu (np. `w ArkSylab dialekt polelf:` oraz `w ArkSylab dialekt polelf (haslo):`), a `as`/`ash` z `echo on` pokazują surową linię i rozkodowaną pod nią; 59 linii znaku zachęty na 59 komend (58 mowy + 1 zwykła komenda gry) — jeden prompt na komendę, brak dodatkowych linii zachęty z tła.
  - Firefox (wtyczka z AMO `unlisted`): analogicznie **58/58** poprawnie rozkodowanych wypowiedzi po uwzględnieniu jednej komendy początkowej, która w polu wejścia została wklepana z brakującą pierwszą literą (`s szepnij...` zamiast `as szepnij...`) i dlatego nie została przechwycona przez wtyczkę; po powtórzeniu tej pojedynczej komendy wszystkie 58 linii miały poprawny marker i treść.
  - Obcy obiekt naśladujący fragment sylab w otoczeniu nie został błędnie zdekodowany — linia pozostała tekstem gry (potwierdzenie braku fałszywych trafień i działania fail-closed).
- Co nie było testowane na żywo w najnowszej wersji (i nie jest deklarowane jako sprawdzone): instalacja z Chrome Web Store (wtyczka tam nie jest publikowana), przełączenie postaci i utrata połączenia w środku długiej sesji na najnowszej wersji (mają testy jednostkowe obsługi `charChangeSubs` i `setCurrentCharId`), a także pełna pętla wpisania ręcznego `odmien` z konsoli w tej samej sesji co długa seria `as` (parser ma pełne testy jednostkowe, a kod gwarantuje brak chowania linii).
