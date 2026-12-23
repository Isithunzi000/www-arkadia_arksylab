import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NO_CONTENT_MSG, TARGET_REFUSAL_MSG } from '../src/arkadia_arksylab/send.js';
import { REPO, PKG, PAGES_BASE } from './helpers/pkg_fixture.mjs';

function readNotes() {
  const p = path.join(REPO, 'docs', 'NOTATKI-TECHNICZNE.md');
  assert.ok(fs.existsSync(p), 'brak docs/NOTATKI-TECHNICZNE.md');
  return fs.readFileSync(p, 'utf8');
}

test('docs: notatki techniczne istnieja, roboczy dziennik usuniety, rozmiar i czystosc', () => {
  const legacy = path.join(REPO, 'docs', 'NOTATKI-ROBOCZE.md');
  assert.ok(!fs.existsSync(legacy), 'docs/NOTATKI-ROBOCZE.md powinno zostac zastapione i usuniete');
  const n = readNotes();
  assert.ok(n.length >= 12000 && n.length <= 60000, `notatki techniczne powinny byc zwiezlym zbiorem ustaleń (12000-60000 znakow), jest ${n.length}`);
  assert.ok(!n.includes('NOTATKI-ROBOCZE.md'), 'notatki techniczne nie odnosza sie do usunietego pliku roboczego');
  assert.ok(!n.includes('github_pat_') && !n.includes('ghp_'), 'notatki nie moga zawierac tokenow');
});

test('docs: notatki zgodne z wersja manifestu i pinem biblioteki z LIBRARY-PIN.json', () => {
  const n = readNotes();
  const man = JSON.parse(fs.readFileSync(path.join(REPO, 'src', PKG, 'manifest.json'), 'utf8'));
  const pin = JSON.parse(fs.readFileSync(path.join(REPO, 'LIBRARY-PIN.json'), 'utf8')).library;
  assert.ok(n.includes(`wersja ${man.version}`) || n.includes(`**${man.version}**`), 'notatki podaja wersje wtyczki z manifestu');
  assert.ok(n.includes(pin.tag), 'notatki podaja tag biblioteki z pinu');
  assert.ok(n.includes(pin.commit), 'notatki podaja commit biblioteki z pinu');
  assert.ok(n.includes(pin.tarball), 'notatki podaja dokladny adres archiwum tar.gz z pinu');
  assert.ok(!n.includes('/tags/v1.1.2'), 'notatki nie moga wskazywac archiwum starego tagu');
  assert.ok(n.includes(man.browser_specific_settings.gecko.strict_min_version.split('.')[0]), 'notatki podaja minimalna wersje Firefoksa');
});

test('docs: notatki opisuja aktualna architekture odbioru, wysylki i odmian (bez martwych mechanizmow)', () => {
  const n = readNotes();
  for (const s of [
    'createOdmianaReader', 'createOdmianaCache', 'matchTargetByStem', 'wordsMatch',
    'buildSpeechMarker', 'decideSpeechLine', 'buildReplacementHtml', 'escapeHtml',
    'gmcp_msgs', 'input_split', 'process_input', 'localStorage',
    'arkadia_arksylab.zip', 'arkadia_arksylab.xpi', 'updates.json', 'index.json',
    'web-ext', 'unlisted',
  ]) {
    assert.ok(n.includes(s), 'brak w notatkach technicznych: ' + s);
  }
  for (const dead of ['prefetchRoomOdmiana', 'createOdmianaLearner']) {
    assert.ok(!n.includes(dead), 'notatki nie moga opisywac usunietego mechanizmu: ' + dead);
  }
  assert.ok(n.includes(NO_CONTENT_MSG), 'notatki cytuja dokladny komunikat braku tresci');
  assert.ok(n.includes(TARGET_REFUSAL_MSG), 'notatki cytuja dokladny komunikat odmowy celu');
});

test('docs: README i notatki spojne z aktualnym doborem celu, brakiem tla i paczkami Pages', () => {
  const r = fs.readFileSync(path.join(REPO, 'README.md'), 'utf8');
  assert.ok(r.includes('odmien') && r.includes('widać w całości'), 'README mowi o widocznosci recznego odmien');
  assert.ok(/nigdy.*nie pyta gry o odmiany/i.test(r) || /nigdy sama nie pyta gry o odmiany/.test(r), 'README mowi o braku zapytan w tle');
  assert.ok(r.includes('ob_<numer>') && !r.includes('@1'), 'README podaje ob_<numer> i nie podaje @');
  assert.ok(r.includes(`${PAGES_BASE}/${PKG}.zip`) && r.includes(`${PAGES_BASE}/${PKG}.xpi`), 'README linkuje plywajace paczki Pages');
  const n = readNotes();
  assert.ok(n.includes('matchTargetByStem') && n.includes('ob_'), 'notatki lacza dobor celu z ob_');
});
