# ArkSylab

Kamuflaż mowy w sylaby dla oficjalnego klienta WWW w grze Arkadia. Wtyczka zamienia Twoją wypowiedź na sylaby przed wysłaniem do gry, a u odbiorcy z wtyczką odkodowuje je z powrotem na tekst.

- `as` — tryb otwarty: kamuflaż bez hasła. Odczyta go każdy, kto ma wtyczkę.
- `ash` — tryb z hasłem: szyfrowany. Odczyta go tylko osoba ze wspólnym hasłem.

Osoby bez wtyczki widzą w grze same sylaby przy obu trybach. Ustawienia są zapisywane osobno dla każdej postaci.

## Instalacja (Chrome)

1. Pobierz [arkadia_arksylab.zip](https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab.zip) i rozpakuj do folderu `arkadia_arksylab` z `manifest.json`.
2. W `chrome://extensions` włącz **tryb programisty**, kliknij **Załaduj rozpakowane** i wskaż folder `arkadia_arksylab`.
3. Odśwież stronę gry `https://arkadia.rpg.pl/` i zaloguj się.

Używaj tylko jednej kopii ArkSylaba naraz — dwie kopie odpowiadają dwa razy.

## Aktualizacja (Chrome)

- Okienko nowej wersji zapisuje plik jako `arkadia_arksylab.zip` (bez numeru wersji w nazwie). Jeśli pobieranie z okienka się nie powiedzie, kliknij Pobierz ponownie — zadziała zwykły link.
- Rozpakuj ZIP z nadpisaniem do `arkadia_arksylab`, odśwież wtyczkę w `chrome://extensions` i przeładuj grę. Ustawienia zostają.

## Firefox

Wymagany Firefox **142** lub nowszy. Plik XPI ma podpis AMO w kanale `unlisted`, więc działa w normalnym Firefoksie bez wyłączania sprawdzania podpisów.

1. Pobierz podpisany [arkadia_arksylab.xpi](https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab.xpi).
2. Otwórz plik w Firefoksie albo w `about:addons` wybierz **Zainstaluj dodatek z pliku**.
3. Odśwież stronę gry.

### Aktualizacja (Firefox)

Firefox pobiera nowe wersje **automatycznie** z `updates.json` z Pages. Po aktualizacji odśwież grę. Nie instaluj obok XPI kopii z ZIP.

## Wysyłka i odbiór

Po `as` lub `ash` piszesz komendę mowy i treść. Do gry trafia tylko gotowa linia z sylabami, nigdy `as` ani `ash`. Polskie znaki w treści i haśle są zachowane.

Przykłady:

- `as powiedz Cześć wszystkim` — otwarte do wszystkich na lokacji.
- `ash powiedz Tajna wiadomość` — hasłowe (wymaga ustawionego hasła).
- `as szepnij karczmarzowi Jestem w tawernie` — szept do wybranego odbiorcy.
- `as powiedz do karczmarza Psst` — wypowiedź do wybranej osoby.

- **Nośniki:** `powiedz`, `szepnij`, `ppowiedz`, `krzyknij`, `pkrzyknij`, `'` i `"` (także sklejone `'tekst` i `"tekst`). Inne komendy są odrzucane lokalnie.
- **Odmiana i dobór odbiorcy:** jak w grze — przy `szepnij` celownik (`karczmarzowi`), przy `powiedz do` dopełniacz (`karczmarza`, `do` może być wielkimi literami). Wtyczka nie zmienia wpisanych wyrazów. Wielowyrazowy odmieniony opis z pokoju (`wielkouchemu cichemu elfowi` przy `wielkouchy cichy elf`) rozpoznaje po początkach wyrazów i oddziela od treści. Możesz podać numer `ob_<numer>` (`ob_101`). Skróty z `@` nie działają. Poza rozpoznanymi frazami cel to pierwszy wyraz (wystarcza dla słów kluczowych spoza opisu) — przy nieznanych długich frazach użyj `ob_<numer>`.
- **Przysłówki:** w `pkrzyknij` pierwsze słowo to przysłówek (`as pkrzyknij glosno uwaga`, wymaga dalszych słów). W `ppowiedz` i `"` przysłówek działa tylko z `do`: `as ppowiedz wesolo do karczmarza czesc` albo `as "wesolo do karczmarza czesc`. Bez `do` cała reszta po nośniku idzie do treści; `do` w środku zdania nie obcina treści.
- **Limity:** jedna linia, do 1241 bajtów treści przy `as` i 1214 bajtów przy `ash`. Dłuższa jest odrzucana przed wysłaniem.
- **Odmowy lokalne** (nic nie idzie do gry):
  - nośniki z odbiorcą bez odbiorcy lub bez treści, `;` lub `#` w odbiorcy: `Nie rozpoznano odbiorcy lub brak treści wiadomości — nic nie wysłano.`;
  - `powiedz` w powietrze, `krzyknij` lub `pkrzyknij` bez treści, `;` lub `#` w przysłówku oraz samo `as` lub `ash`: `Brak treści wiadomości — nic nie wysłano.`.
- **Odbiór na ekranie:** sylaby zastępuje marker z dialektem `w ArkSylab dialekt <nazwa>:` lub `w ArkSylab dialekt <nazwa> (haslo):` (dla nieznanego dialektu bazowe `w ArkSylab:` albo `w ArkSylab (haslo):`) i tekst w kolorze. Początek linii zostaje.
- **Brak właściwego hasła i zwykła mowa:** linia hasłowa bez hasła lub ze złym hasłem zostaje surowymi sylabami bez znacznika. Zwykła mowa przechodzi bez zmian. Odczytany tekst pokazuje się jako zwykły tekst, nie kod strony. Autokorekta gry (wielka litera i kropka) nie przeszkadza.
- **Separator części (`;`):** klient dzieli wpis (`Conf.data.input_split`). Części z `as`, `ash` lub `/arksylab` wykonuje wtyczka, resztę klient — `powiedz jeden; as powiedz dwa` wykona obie. `as powiedz jeden; dwa` wyśle `dwa` jako zwykłą komendę. Nie używaj separatora w treści, celu ani przysłówku.

## Komendy `/arksylab`

Polecenia wpisuj z prefiksem `/arksylab`. Są lokalne — nie trafiają do gry.

| Funkcja | Polska forma |
|---|---|
| Ustaw hasło (może mieć spacje) | `haslo <hasło>` |
| Skasuj hasło | `haslo reset` |
| Dialekt auto lub ręczny | `dialekt auto`, ręcznie `dialekt <nazwa>` |
| Okno kolorów i kody | `kolory` |
| Okno jednego koloru | `kolory otwarte` lub `kolory haslowe` |
| Kolor kodem i powrót do domyślnych | `kolory otwarte #35c4ff` lub `kolory haslowe #b48cff`, domyślne: `kolory reset` |
| Stan i tryby szerokości | `szerokosc`, `szerokosc auto` lub `szerokosc reset` |
| Podgląd surowej linii z sylabami | `echo`, `echo on` lub `echo off` |
| Stan wtyczki | `status` |
| Pomoc | `pomoc` |

Pełna pomoc z grą jest też pod `/arksylab pomoc`.

- **Dialekt:** `czlowiek`, `elf`, `polelf`, `ogr`, `gnom`, `krasnolud`, `halfling`, `mutant` lub `auto`. Ustawienie daje `Ustawiono dialekt: <nazwa>.`; nieudane auto po 3 s daje `Auto dialekt niedostepne; fallback: czlowiek.` i `czlowiek` (kolejne próby też drukują). Późna rasa zmienia dialekt tylko przy zmianie jego numeru. Ręczny wybór wygrywa — z gry go nie rusza ani nie drukuje w tle.
- **Kolory:** domyślne `#35c4ff` (otwarty) i `#b48cff` (hasłowy). Okno „ArkSylab — kolory” otwierasz komendą `/arksylab kolory`. Poprawny kod `#rrggbb` zapisuje się od razu; jest podgląd.
- **Podgląd echa (`echo`):** `on` (domyślnie) daje dwie linie: surową z sylabami i pod nią odkodowaną. `echo off` daje jedną rozkodowaną, a samo `echo` pokazuje stan bez przełączania. Niedekodowane linie są zawsze raz. Własne odbitki wymagają serwerowego `echo +` (ustawienie go nie zmienia).
- **Szerokość ekranu:** inna niż 0 łamie sylaby i psuje odczyt. `auto` ustawia raz na sesję `opcje szerokosc 0`, zapisując poprzednią. `szerokosc reset` ją przywraca i wyłącza zarządzanie. Ręcznych zmian nie cofa, tylko ostrzega.
- **Bez zapytań w tle i ukrywania:** wtyczka nigdy sama nie pyta gry o odmiany i nie chowa linii na ekranie — ani na lokacji, ani przy wysyłce. Jeśli sam wpiszesz ręcznie w grze `odmien` (np. dla długich słów rozpoznawanych spoza opisu z pokoju), zapamięta pełną tabelę w pamięci do odświeżenia strony lub zmiany postaci. Twoje ręczne `odmien` widać w całości.

## Ostrzeżenia

1. **`as` to kamuflaż, nie szyfr.** Każdy z wtyczką lub samą biblioteką odczyta sylaby otwarte.
2. **Hasło jest zapisane lokalnie w przeglądarce.** Nie jest wypisywane ani wysyłane do gry. Wpis `/arksylab haslo <hasło>` nie trafia pod strzałkę w górę; `as` i `ash` trafiają do historii w pamięci karty (do odświeżenia strony, przy włączonym echu). Osoba z dostępem do profilu może odczytać hasło. Hasło nie przenosi się między komputerami.
3. **Brak weryfikacji nadawcy.** Kto zna hasło, może podszywać się pod inną osobę, a kto zapisał przechwycone linie i później pozna hasło — odczyta je później. Odkodowany tekst traktuj jak zwykłą mowę gracza.
4. **Zawinięte linie.** Wypowiedzi podzielonej na kilka linii wtyczka nie skleja — zostawia ją w oryginale.

## Licencja

Wtyczka ArkSylab jest na licencji **GNU Affero General Public License v3** (**AGPL-3.0**) — pełny tekst w pliku `LICENSE`. Dołączona biblioteka `arksylab-js` jest na licencji **MIT**. Licencje składowych są opisane w pliku `THIRD-PARTY-NOTICES.md`.
