import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createColorsPopup } from '../src/arkadia_arksylab/colorsPopup.js';
import { createCharacterState } from '../src/arkadia_arksylab/state.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ERROR_TEXT = 'Nieprawidłowy kolor. Wpisz kod w formacie #rrggbb (np. #35c4ff).';

function setup() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://arkadia.rpg.pl/' });
  const { window } = dom;
  const map = new Map();
  const store = {
    get: (k, d) => (map.has(k) ? structuredClone(map.get(k)) : d),
    set: (k, v) => map.set(k, structuredClone(v)),
    remove: (k) => map.delete(k),
  };
  const state = createCharacterState({ store, deriveKeyFn: () => new Uint8Array(32) });
  let changed = 0;
  const popup = createColorsPopup({ state, doc: window.document, colorsChanged: () => { changed++; } });
  return { dom, window, doc: window.document, state, popup, get changed() { return changed; } };
}

test('domyslnie ukryte, brak auto-otwierania, open/close zachowuja kolory, Shadow DOM i dokladne ID i aria-label', () => {
  const s = setup();
  assert.equal(s.doc.getElementById('arkadia-arksylab-colors-host'), null, 'brak hosta w DOM przed pierwszym open (brak auto-otwierania)');
  assert.equal(s.popup.isOpen(), false);

  s.popup.open();
  const host = s.doc.getElementById('arkadia-arksylab-colors-host');
  assert.ok(host, 'host w dokumencie po open');
  assert.ok(host.shadowRoot, 'Shadow DOM podpiety');
  const rootNode = host.shadowRoot;
  const panel = rootNode.querySelector('[data-arksylab-panel]');
  assert.ok(panel);
  assert.equal(s.popup.isOpen(), true);
  assert.notEqual(panel.style.display, 'none');

  const pickers = [...rootNode.querySelectorAll('input[type="color"]')];
  assert.equal(pickers.length, 2);
  assert.deepEqual(pickers.map((p) => p.getAttribute('aria-label')), [
    'Kolor wiadomości jawnych (as)', 'Kolor wiadomości hasłowych (ash)',
  ]);
  const openHex = rootNode.querySelector('#arksylab-color-open');
  const keyedHex = rootNode.querySelector('#arksylab-color-keyed');
  assert.ok(openHex && keyedHex);
  assert.equal(openHex.type, 'text');
  assert.equal(openHex.maxLength, 7);
  assert.equal(openHex.value, '#35c4ff');
  assert.equal(keyedHex.value, '#b48cff');

  s.state.setColor('open', '#112233');
  s.popup.refresh();
  s.popup.close();
  assert.equal(s.popup.isOpen(), false);
  assert.equal(panel.style.display, 'none');
  s.popup.open('open');
  assert.equal(openHex.value, '#112233', 'ponowne otwarcie pokazuje zapisane kolory');
  s.popup.destroy();
  assert.equal(s.doc.getElementById('arkadia-arksylab-colors-host'), null, 'destroy usuwa host z DOM');
  assert.equal(s.popup.isOpen(), false);
  assert.doesNotThrow(() => { s.popup.open(); s.popup.destroy(); });
  s.dom.window.close();
});

test('poprawny hex na input zapisuje lowercased do state i synchronizuje pole, podglad oraz czysci blad', () => {
  const s = setup();
  s.popup.open('open');
  const rootNode = s.doc.getElementById('arkadia-arksylab-colors-host').shadowRoot;
  const openHex = rootNode.querySelector('#arksylab-color-open');
  const picker = rootNode.querySelector('input[aria-label="Kolor wiadomości jawnych (as)"]');
  const previews = rootNode.querySelectorAll('[data-color-preview]');
  assert.equal(previews.length, 2);
  assert.ok(previews[0].textContent.includes('w ArkSylab:'));

  openHex.value = '#A1B2C3';
  openHex.dispatchEvent(new s.window.Event('input', { bubbles: true }));
  assert.equal(s.state.colors.open, '#a1b2c3');
  assert.equal(picker.value, '#a1b2c3');
  assert.equal(openHex.value, '#a1b2c3');
  assert.match(previews[0].style.color, /^(#a1b2c3|rgb\(161, 178, 195\))$/i);
  assert.equal(s.changed, 1);

  picker.value = '#0f0e0d';
  picker.dispatchEvent(new s.window.Event('input', { bubbles: true }));
  assert.equal(s.state.colors.open, '#0f0e0d');
  assert.equal(openHex.value, '#0f0e0d');
  assert.equal(s.changed, 2);
  s.popup.destroy();
  s.dom.window.close();
});

test('bledny hex wypisuje dokladny komunikat i NIE zmienia state ani picker.value; reset i zamkniecie', () => {
  const s = setup();
  s.popup.open('keyed');
  const rootNode = s.doc.getElementById('arkadia-arksylab-colors-host').shadowRoot;
  const keyedHex = rootNode.querySelector('#arksylab-color-keyed');
  const picker = rootNode.querySelector('input[aria-label="Kolor wiadomości hasłowych (ash)"]');

  for (const bad of ['zzzzzz', '#12345', 'red', '#1234567']) {
    keyedHex.value = bad;
    keyedHex.dispatchEvent(new s.window.Event('input', { bubbles: true }));
    assert.equal(s.state.colors.keyed, '#b48cff', bad);
    assert.equal(picker.value, '#b48cff');
  }
  const errBox = [...rootNode.querySelectorAll('div')].find((d) => d.textContent === ERROR_TEXT);
  assert.ok(errBox, 'komunikat bledu widoczny w textContent');

  // przywroc domyslne po wlasnych zmianach
  s.state.setColor('open', '#101010');
  const resetBtn = [...rootNode.querySelectorAll('button')].find((b) => b.textContent === 'Przywróć domyślne');
  assert.ok(resetBtn);
  resetBtn.click();
  assert.deepEqual(s.state.colors, { open: '#35c4ff', keyed: '#b48cff' });
  assert.equal(keyedHex.value, '#b48cff');

  const closeBtn = [...rootNode.querySelectorAll('button')].find((b) => b.textContent === 'Zamknij');
  closeBtn.click();
  assert.equal(s.popup.isOpen(), false);
  assert.deepEqual(s.state.colors, { open: '#35c4ff', keyed: '#b48cff' });
  s.popup.destroy();
  s.dom.window.close();
});

test('kod modulu nie uzywa wklejania stringow HTML', () => {
  const src = fs.readFileSync(path.join(root, 'src/arkadia_arksylab/colorsPopup.js'), 'utf8');
  for (const sink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'eval(']) {
    assert.ok(!src.includes(sink), `zakazany sink: ${sink}`);
  }
});
