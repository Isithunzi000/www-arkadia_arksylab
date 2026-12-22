# ArkSylab

Kamuflaż mowy w sylaby dla oficjalnego klienta WWW w grze Arkadia. Wtyczka zamienia Twoją wypowiedź na sylaby przed wysłaniem do gry, a u odbiorcy z wtyczką odkodowuje je z powrotem na tekst.

- `as` — tryb otwarty: kamuflaż bez hasła. Odczyta go każdy, kto ma wtyczkę.
- `ash` — tryb z hasłem: szyfrowany. Odczyta go tylko osoba ze wspólnym hasłem.

Osoby bez wtyczki widzą w grze same sylaby przy obu trybach. Ustawienia są zapisywane osobno dla każdej postaci. Wersja: **1.0.0**.

## Instalacja (Chrome)

1. Pobierz [arkadia_arksylab_chrome.zip](https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab_chrome.zip) i rozpakuj do osobnego katalogu. Plik `manifest.json` leży w jego korzeniu.
2. Otwórz `chrome://extensions`, włącz **tryb programisty** (prawy górny róg), kliknij **Załaduj rozpakowane** i wskaż rozpakowany katalog z `manifest.json`.
3. Odśwież stronę gry `https://arkadia.rpg.pl/` i zaloguj się.

Używaj tylko jednej kopii ArkSylaba naraz — dwie kopie odpowiadają dwa razy.

## Aktualizacja (Chrome)

- Przy nowszej wersji na stronie gry pojawia się okienko z przyciskiem pobrania paczki.
- Rozpakuj nowy ZIP z nadpisaniem do tego samego katalogu, odśwież wtyczkę w `chrome://extensions` i przeładuj stronę gry. Ustawienia zostają.
- Aktualizacja paczki ZIP jest ręczna.

## Firefox

Wymagany Firefox **142** lub nowszy. Plik XPI ma podpis AMO w kanale `unlisted`, więc działa w normalnym Firefoksie bez wyłączania sprawdzania podpisów.

1. Pobierz podpisany [arkadia_arksylab.xpi](https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab.xpi).
2. Otwórz plik w Firefoksie i potwierdź instalację albo wybierz w `about:addons` zębatkę → **Zainstaluj dodatek z pliku**.
3. Odśwież stronę gry.

### Aktualizacja (Firefox)

Firefox pobiera nowe wersje **automatycznie** z `updates.json` na Pages wskazanego w `manifest.json`. Po aktualizacji (można sprawdzić w `about:addons`) odśwież stronę gry. Nie instaluj obok wersji XPI kopii z ZIP-a.

## Wysyłka i odbiór

Po `as` lub `ash` piszesz komendę mowy i treść. Do gry trafia tylko gotowa linia z sylabami, nigdy `as` ani `ash`. Polskie znaki w treści i haśle są zachowane.

Przykłady:

- `as powiedz Cześć wszystkim` — otwarte do wszystkich na lokacji.
- `ash powiedz Tajna wiadomość` — hasłowe (wymaga ustawionego hasła).
- `as szepnij karczmarzowi Jestem w tawernie` — szept do wybranego odbiorcy.
- `as powiedz do karczmarza Psst` — wypowiedź do wybranej osoby.

- **Nośniki:** `powiedz`, `szepnij`, `ppowiedz`, `krzyknij`, `pkrzyknij`, `'` i `"` (także sklejone `'tekst` i `"tekst`). Inne komendy są odrzucane lokalnie.
- **Odmiana odbiorcy:** jak w grze — przy `szepnij` celownik (`karczmarzowi`), przy `powiedz do` dopełniacz (`karczmarza`, `do` może być wielkimi literami). Wtyczka nie odmienia za Ciebie, a serwer sprawdza przypadek i istnienie odbiorcy. Zamiast opisu podaj numer `ob_<numer>` (np. `ob_101`). Skróty z `@` nie są rozpoznawane. Poza znanymi frazami odbiorcą jest pierwszy wyraz, więc przy wielowyrazowym opisie podaj pełną formę albo `ob_`.
- **Przysłówki:** w `pkrzyknij` pierwsze słowo to przysłówek (`as pkrzyknij glosno uwaga`, wymaga dalszych słów). W `ppowiedz` i `"` przysłówek działa tylko z `do`: `as ppowiedz wesolo do karczmarza czesc` albo `as "wesolo do karczmarza czesc`. Bez `do` cała reszta po nośniku idzie do treści; `do` w środku zdania nie obcina treści.
- **Limity:** jedna linia, do 1241 bajtów treści przy `as` i 1214 bajtów przy `ash`. Dłuższa jest odrzucana przed wysłaniem.
- **Odmowy lokalne** (nic nie idzie do gry):
  - nośniki z odbiorcą bez odbiorcy lub bez treści, `;` lub `#` w odbiorcy: `Nie rozpoznano odbiorcy lub brak treści wiadomości — nic nie wysłano.`;
  - `powiedz` w powietrze, `krzyknij` lub `pkrzyknij` bez treści, `;` lub `#` w przysłówku oraz samo `as` lub `ash`: `Brak treści wiadomości — nic nie wysłano.`.
- **Odbiór na ekranie:** sylaby zastępuje `w ArkSylab:` (otwarte) lub `w ArkSylab (haslo):` (hasłowe) i tekst w kolorze. Początek linii z nazwą mówiącego zostaje. Tryb widać po napisie, nie tylko po kolorze.
- **Brak właściwego hasła i zwykła mowa:** linia hasłowa bez hasła lub ze złym hasłem zostaje surowymi sylabami bez znacznika. Zwykła mowa przechodzi bez zmian. Odczytany tekst pokazuje się jako zwykły tekst, nie kod strony. Autokorekta gry (wielka litera i kropka) nie przeszkadza.
- **Separator części (domyślnie `;`):** klient dzieli wpisany tekst separatorem z opcji (`Conf.data.input_split`). Części z `as`, `ash` lub `/arksylab` wykonuje wtyczka, a resztę normalny klient — `powiedz jeden; as powiedz dwa` wykona obie. Uważaj na separator **w treści**: `as powiedz jeden; dwa` podzieli wpis i samo `dwa` trafi do gry jako zwykła komenda. Wpisuj wypowiedzi pojedynczo, bez separatora w treści, odbiorcy czy przysłówku.

## Komendy `/arksylab`

Polecenia wpisuj z prefiksem `/arksylab`. Są lokalne — nie trafiają do gry.

| Funkcja | Polska forma / angielska forma |
|---|---|
| Ustaw hasło (może mieć spacje) | `haslo <hasło>` / `pass <hasło>` |
| Skasuj hasło | `haslo reset` / `pass reset` |
| Dialekt auto lub ręczny | `dialekt auto` / `dialect auto`, ręcznie `dialekt <nazwa>` / `dialect <nazwa>` |
| Okno kolorów i kody | `kolory` / `colors` |
| Okno jednego koloru | `kolory otwarte` lub `haslowe` / `colors open` lub `keyed` |
| Kolor kodem i powrót do domyślnych | `kolory otwarte #35c4ff` / `colors keyed #b48cff`, domyślne: `kolory reset` / `colors reset` |
| Stan i tryby szerokości | `szerokosc` / `width` oraz `szerokosc auto` lub `szerokosc reset` / `width auto` lub `width reset` |
| Stan wtyczki | `status` |
| Pomoc | `pomoc` / `help` |

Pełna pomoc z grą jest też pod `/arksylab pomoc`.

- **Dialekt:** ręcznie `czlowiek`, `elf`, `polelf`, `ogr`, `gnom`, `krasnolud`, `halfling`, `mutant`. `auto` dobiera dialekt do rasy postaci (gdy rasa nieznana — na razie `czlowiek` i komunikat). Ręczny wybór wygrywa z `auto`.
- **Kolory:** domyślne `#35c4ff` (otwarty) i `#b48cff` (hasłowy). Okno „ArkSylab — kolory” otwierasz komendą `/arksylab kolory`. Poprawny kod `#rrggbb` zapisuje się od razu; jest podgląd.
- **Szerokość ekranu:** szerokość inna niż 0 łamie długie sylaby i psuje odczyt. Domyślne `auto` ustawia raz na sesję `opcje szerokosc 0`, pamiętając pierwotną wartość. `szerokosc reset` wyłącza to i przywraca pierwotną szerokość, jeśli była zapisana. Twoich ręcznych zmian w sesji wtyczka nie cofa, tylko ostrzega o łamaniu linii. Gdy nie odczyta początkowej szerokości, niczego nie zmienia.
- **Wielowyrazowe odbiorcy:** wtyczka pyta w tle o odmiany opisów z lokacji i chowa tylko pełne odpowiedzi na własne pytania. Twoje `odmien` i mowa graczy przechodzą bez zmian. Odmiany pamięta tylko do odświeżenia strony.

## Ostrzeżenia

1. **`as` to kamuflaż, nie szyfr.** Każdy z wtyczką lub samą biblioteką odczyta sylaby otwarte.
2. **Hasło jest zapisane lokalnie w przeglądarce.** Wtyczka go nie wypisuje ani nie wysyła do gry; po odświeżeniu strony odbiór hasłowy działa bez ponownego wpisywania. Sam wpis `/arksylab haslo <hasło>` nie trafia do historii pod strzałką w górę, a wypowiedzi `as` i `ash` trafiają do lokalnej historii poleceń w pamięci karty (do odświeżenia strony, przy włączonym echu). Osoba z dostępem do profilu przeglądarki może odczytać hasło. Wyczyszczenie danych strony kasuje hasło i ustawienia. Hasło nie przenosi się samo na inny komputer.
3. **Brak weryfikacji nadawcy.** Kto zna hasło, może podszywać się pod inną osobę, a kto zapisał przechwycone linie i później pozna hasło — odczyta je później. Odkodowany tekst traktuj jak zwykłą mowę gracza.
4. **Zawinięte linie.** Wypowiedzi podzielonej na kilka linii wtyczka nie skleja — zostawia ją w oryginale.

## Licencja

Wtyczka ArkSylab jest na licencji **GNU Affero General Public License v3** (**AGPL-3.0**) — pełny tekst w pliku `LICENSE`. Dołączona biblioteka `arksylab-js` jest na licencji **MIT**. Licencje składowych są opisane w pliku `THIRD-PARTY-NOTICES.md`.
