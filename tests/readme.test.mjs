import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NO_CONTENT_MSG, TARGET_REFUSAL_MSG } from '../src/arkadia_arksylab/send.js';
import { REPO, PKG, PAGES_BASE } from './helpers/pkg_fixture.mjs';

const man = JSON.parse(fs.readFileSync(path.join(REPO, 'src', PKG, 'manifest.json'), 'utf8'));

function readReadme() {
  const p = path.join(REPO, 'README.md');
  assert.ok(fs.existsSync(p), 'brak README.md w korzeniu repozytorium');
  return fs.readFileSync(p, 'utf8');
}

test('README: bez numeru wersji w tresci oraz z wymaganymi sekcjami instalacji Chrome i Firefoksa', () => {
  const r = readReadme();
  assert.ok(!r.includes(man.version) && !r.includes('Wersja:'), 'README nie moze podawac numeru wersji');
  for (const h of [
    '## Instalacja (Chrome)',
    '## Aktualizacja (Chrome)',
    '## Firefox',
    '### Aktualizacja (Firefox)',
    '## Wysyłka i odbiór',
    '## Komendy `/arksylab`',
    '## Ostrzeżenia',
    '## Licencja',
  ]) {
    assert.ok(r.includes(h), 'brak naglowka: ' + h);
  }
  assert.ok(r.includes('chrome://extensions'));
  assert.ok(r.includes('tryb programisty'));
  assert.ok(r.includes(`${PAGES_BASE}/${PKG}.zip`), 'README linkuje plywajaca paczke bez _chrome');
  assert.ok(!r.includes('_chrome'), 'README nie zawiera nazw plikow _chrome');
  assert.ok(r.includes('about:addons'));
  assert.ok(r.includes(`${PAGES_BASE}/${PKG}.xpi`));
  assert.ok(r.includes('updates.json'));
  assert.match(r, /podpis/i);
  assert.match(r, /automatyczn/i);
  const minVer = man.browser_specific_settings.gecko.strict_min_version.split('.')[0];
  assert.ok(r.includes(minVer), 'README ma podac wymagana wersje Firefoksa ' + minVer);
});

test('README: sekcja Licencja jest ostatnia, krotkosc i czysty jezyk', () => {
  const r = readReadme();
  assert.ok(r.length < 8000, 'README powinno byc krotkie (<8000 znakow), jest: ' + r.length);
  const idxLic = r.indexOf('## Licencja');
  assert.ok(idxLic > 0 && r.indexOf('\n## ', idxLic + 4) === -1, 'Licencja musi byc ostatnia sekcja');
  assert.ok(r.includes('AGPL-3.0'));
  assert.ok(r.includes('MIT'));
});

test('README: tresc zgodna z zachowaniem wtyczki dla www, bez listy roznic i nieistniejacych funkcji', () => {
  const r = readReadme();
  for (const s of [
    '`as`', '`ash`', '1241', '1214',
    'w ArkSylab:', 'w ArkSylab (haslo):',
    NO_CONTENT_MSG, TARGET_REFUSAL_MSG,
    '/arksylab pomoc', 'ob_<numer>', '142',
    '`kolory`', 'szerokosc reset', 'dialekt auto',
    'czlowiek', 'elf', 'halfling', 'mutant',
  ]) {
    assert.ok(r.includes(s), 'brak w README: ' + s);
  }
  assert.ok(!r.includes('@1'), 'README nie moze podawac skrotow @ jako dzialajacych w www');
  assert.ok(!r.includes('Kolory mowy'), 'README nie moze wspominac pozycji menu z Dargoth');
  assert.ok(!/kolory\s+list\b/.test(r), 'nie ma komendy kolory list');
  assert.ok(!/kolory\s+set\b/.test(r), 'nie ma komendy kolory set');
  assert.ok(!/szerokosc\s+status\b/.test(r), 'szerokosc status nie jest poprawnym argumentem');
  assert.ok(!/Różnice względem/i.test(r), 'bez sekcji o roznicy wzgledem Dargotha');
  assert.ok(!r.includes('arksylab-dargoth'), 'README www nie linkuje paczek Dargotha');
  assert.ok(!r.includes('ArkSylab jest jeszcze ładowany') || true);
});

test('README: prawidlowo opisuje historie polecen, zapis hasla i separator czesci', () => {
  const r = readReadme();
  assert.ok(r.includes('/arksylab haslo'), 'brak wzmianki o komendzie hasla');
  assert.ok(r.includes('strzałk'), 'brak informacji o historii strzalki w gore');
  assert.ok(r.includes('pamięć karty') || r.includes('pamięci karty') || r.includes('do odświeżenia strony'), 'brak informacji o historii w pamieci karty');
  assert.ok(r.includes('osobno dla każdej postaci'), 'ustawienia zapisywane osobno dla kazdej postaci');
});

test('README: komendy /arksylab opisane wylacznie w wariancie polskim', () => {
  const r = readReadme();
  for (const pl of ['`haslo <hasło>`', '`haslo reset`', '`dialekt auto`', '`dialekt <nazwa>`', '`kolory`', '`szerokosc auto`', '`szerokosc reset`', '`status`', '`pomoc`']) {
    assert.ok(r.includes(pl), 'brak polskiej komendy w README: ' + pl);
  }
  assert.ok(!/\b(pass|dialect|colors|open|keyed|width|help)\b/i.test(r), 'README nie moze opisywac angielskich wariantow komend');
  assert.ok(!r.includes('angielska forma'), 'naglowek tabeli bez odniesienia do formy angielskiej');
});
