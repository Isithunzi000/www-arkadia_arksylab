import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createWwwHost, blockLines } from './helpers/host_www.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = path.join(root, 'src', 'arkadia_arksylab', 'arksylab_main.js');
const mainUrl = pathToFileURL(mainPath).href;

async function boot(opts = {}) {
  const h = createWwwHost(opts);
  // shim klasyczny w MAIN world:
  const shimSrc = fs.readFileSync(path.join(root, 'src/arkadia_arksylab/arksylab_shim.js'), 'utf8');
  h.window.eval(shimSrc);
  const mod = await import(mainUrl);
  const handle = opts.useStarter
    ? mod.startArkSylab(h.window)
    : mod.createArkSylabInstance({ win: h.window, doc: h.window.document });
  return { h, mod, handle };
}

function decodeLastWire(codec, wireStr, key = null) {
  // wyciagnij payload po komendzie nosnej i ewentualnym odbiorcy: decodePayload skanuje sam
  return codec.decodePayload(wireStr, { key, defaultDialectId: 0 });
}

test('start sklada moduly: rasa z lustra daje dialekt gnom, szerokosc auto ustawia 0 z zapisem oryginalu, haslo nie ma w localStorage na start', async () => {
  const { h, handle } = await boot();
  try {
    assert.equal(handle.getCurrentCharId(), 555);
    assert.equal(handle.getState().dialectId, 2, 'rasa gnom -> dialectId 2');
    assert.ok(h.window.Gmcp.sent.includes('char.options'), 'widthController poprosil char.options');
    h.sendPackage('char.options', { screen_width: 80 });
    assert.ok(h.wire.includes('opcje szerokosc 0\r\n'), 'ustawiono szerokosc 0 przez sendQuiet');
    const saved = JSON.parse(h.window.localStorage.getItem('arksylab:555'));
    assert.deepEqual(saved.width, { mode: 'auto', originalWidth: 80 });
    h.sendPackage('char.options', { screen_width: 0 });
    assert.equal(handle.getState().hasPassphrase, false);
  } finally {
    handle.destroy();
    h.dom.window.close();
  }
});

test('as i ash przez Input.process_input: diakrytyki zachowane w tresci, wire na drucie, historia RAM, keyed odbior tylko z kluczem', async () => {
  const { h, mod, handle } = await boot();
  try {
    const codec = handle.getCodec();
    h.typeInput('as powiedz Zażółć gęślą jaźń');
    assert.equal(h.wire.length, 1, 'jedno wyslanie do gry');
    const openCmd = h.wire[0];
    assert.ok(openCmd.startsWith('powiedz ') && openCmd.endsWith('\r\n'), openCmd.slice(0, 40));
    assert.equal(h.window.document.querySelectorAll('.output_msg_command').length, 0, 'brak lokalnego echa komendy');
    assert.equal(h.window.Input.history[0], 'as powiedz Zażółć gęślą jaźń', 'as w historii RAM');
    const openWire = openCmd.slice('powiedz '.length, -2);
    const decOpen = codec.decodePayload(openWire, { defaultDialectId: 2 });
    assert.ok(decOpen, 'ramka otwarta dekodowalna');
    assert.equal(decOpen.text, 'Zażółć gęślą jaźń');
    assert.equal(decOpen.dialectId, 2);

    // echo własnej wypowiedzi z serwera -> podmiana na ekranie z kolorem
    h.sendMsgs('comm', `Mowisz: ${openWire}\n`);
    assert.ok(h.outText().includes('w ArkSylab dialekt gnom: Zażółć gęślą jaźń'), 'zdekodowane echo widoczne na ekranie');

    h.typeInput('/arksylab haslo TajneHasloZa');
    assert.equal(h.window.Input.history.some((x) => x.includes('TajneHasloZa')), false, 'haslo nigdy w historii');
    assert.ok(!h.wire.some((w) => w.includes('TajneHasloZa')), 'haslo nigdy wyslane do gry');
    assert.ok(!h.outText().includes('TajneHasloZa'), 'haslo nie wypisane na ekranie');
    assert.ok(h.window.localStorage.getItem('arksylab:555').includes('TajneHasloZa'), 'haslo zapisane per postac');

    const wireBefore = h.wire.length;
    h.typeInput('ash powiedz Sekretna tresc ąę');
    assert.equal(h.wire.length, wireBefore + 1);
    const keyedCmd = h.wire[h.wire.length - 1];
    const key = handle.getState().getKey();
    const decKey = codec.decodePayload(keyedCmd.slice('powiedz '.length, -2), { key, defaultDialectId: 2 });
    assert.ok(decKey && decKey.text === 'Sekretna tresc ąę', 'keyed dekodowalny wlasciwym kluczem');
    assert.equal(codec.decodePayload(keyedCmd.slice('powiedz '.length, -2), { key: new Uint8Array(32).fill(1), defaultDialectId: 2 }), null);

    // linia haslowa przychodzaca z serwera dekoduje sie i ma kolor keyed
    const encIn = codec.encodeForSend('<b>pogrub</b> haslo', { mode: 'keyed', dialectId: 0, key });
    h.sendMsgs('comm', `Ktos szepcze: ${encIn.wire}\n`);
    assert.ok(h.outText().includes('w ArkSylab dialekt czlowiek (haslo): <b>pogrub</b> haslo'));
    assert.equal(h.window.document.getElementById('main_out').querySelectorAll('b').length, 0, 'brak tagow b w DOM');
  } finally {
    handle.destroy();
    h.dom.window.close();
  }
});

test('komendy /arksylab status, kolory okno Shadow DOM i kolory z komendy zmieniaja kolor podmiany', async () => {
  const { h, handle } = await boot();
  try {
    const codec = handle.getCodec();
    h.typeInput('/arksylab kolory otwarte #224466');
    assert.equal(handle.getState().colors.open, '#224466');
    h.typeInput('/arksylab kolory');
    const popup = handle.getColorsPopup();
    assert.equal(popup.isOpen(), true, 'okno kolorow otwarte po /arksylab kolory');
    assert.ok(h.window.document.getElementById('arkadia-arksylab-colors-host').shadowRoot);

    const enc = codec.encodeForSend('kolorowa linia', { mode: 'open', dialectId: 0 });
    h.sendMsgs('comm', `X mowi: ${enc.wire}\n`);
    const colored = [...h.window.document.getElementById('main_out').querySelectorAll('span')]
      .find((sp) => /#224466|rgb\(34,\s*68,\s*102\)/i.test(sp.getAttribute('style') || ''));
    assert.ok(colored, 'znaleziono span z wlasnym kolorem #224466');
    assert.equal(colored.textContent, 'w ArkSylab dialekt czlowiek: kolorowa linia');

    h.typeInput('/arksylab status');
    assert.ok(h.outText().includes('ustawione') === false); // haslo nieustawione -> label 'brak'
    assert.ok(h.outText().includes('brak'));
    assert.ok(!h.outText().includes('{dialect}'));
  } finally {
    handle.destroy();
    h.dom.window.close();
  }
});

test('prefetch odmian chowa wlasne tabele i zasila wielowyrazowego szepnij, a Slucham? przechodzi', async () => {
  const { h, handle } = await boot();
  try {
    handle.prefetchRoomOdmiana();
    assert.ok(h.wire.includes('odmien szary karczmarz\r\n'), 'zapytanie odmien poszlo cicho');
    const before = h.window.document.getElementById('main_out').children.length;
    const forms = [
      'szary karczmarz', 'szarego karczmarza', 'szaremu karczmarzowi',
      'szarego karczmarza', 'szarym karczmarzem', 'szarym karczmarzu',
    ];
    for (const line of blockLines(forms)) h.sendMsgs('other', line + '\n');
    h.window.Output.flush_buffer();
    assert.ok(!h.outText().includes('Mianownik: szary karczmarz'), 'wlasne linie odmian schowane');
    assert.ok(handle.getLearner().getOdmianaForms('szary karczmarz'), 'forms w RAM cache');

    const wireBefore = h.wire.length;
    h.typeInput('as szepnij szaremu karczmarzowi szept sylabami');
    assert.equal(h.wire.length, wireBefore + 1);
    const cmd = h.wire[h.wire.length - 1];
    assert.ok(cmd.startsWith('szepnij szaremu karczmarzowi '), cmd.slice(0, 60));
    const codec = handle.getCodec();
    const dec = codec.decodePayload(cmd.slice('szepnij szaremu karczmarzowi '.length, -2), {});
    assert.equal(dec.text, 'szept sylabami');
  } finally {
    handle.destroy();
    h.dom.window.close();
  }
});

test('przelaczenie postaci po char.info id: osobne localStorage, kasowanie starego klucza, czyszczenie cache odmian, reczny dialekt wygrywa po switchu', async () => {
  const { h, handle } = await boot();
  try {
    h.typeInput('/arksylab haslo HasloPostaciA');
    const oldKey = handle.getState().getKey();
    assert.ok(oldKey && oldKey.some((b) => b !== 0));

    handle.prefetchRoomOdmiana();
    for (const line of blockLines(['szary karczmarz', 'szarego karczmarza', 'szaremu karczmarzowi', 'szarego karczmarza', 'szarym karczmarzem', 'szarym karczmarzu'])) {
      h.sendMsgs('other', line + '\n', false);
    }
    assert.ok(handle.getLearner().getOdmianaForms('szary karczmarz'));

    // postac B: inne id i rasa elf
    h.window.Game.data.char = { id: 777, object_num: 901, race: 'elf' };
    h.sendPackage('char.info', { id: 777, race: 'elf' });
    assert.equal(handle.getCurrentCharId(), 777);
    assert.equal(handle.getState().hasPassphrase, false, 'postac B nie widzi hasla A');
    assert.ok(oldKey.every((b) => b === 0), 'klucz postaci A wyzerowany w RAM');
    assert.equal(handle.getLearner().getOdmianaForms('szary karczmarz'), undefined, 'cache odmian wyczyszczony przy zmianie postaci');

    h.typeInput('/arksylab haslo HasloPostaciB');
    assert.ok(h.window.localStorage.getItem('arksylab:777').includes('HasloPostaciB'));
    assert.ok(h.window.localStorage.getItem('arksylab:555').includes('HasloPostaciA'));

    // reczny dialekt na B i spozniony GMCP char.info tej samej postaci nie nadpisuje
    h.typeInput('/arksylab dialekt czlowiek');
    assert.equal(handle.getState().dialectMode, 'manual');
    h.sendPackage('char.info', { id: 777, race: 'gnom' });
    assert.equal(handle.getState().dialectId, 0, 'manual czlowiek = 0 mimo pozniejszego race gnom');

    // powrot do A (przez mirror sweep lub char.info)
    h.window.Game.data.char = { id: 555, object_num: 900, race: 'gnom' };
    h.sendPackage('char.info', { id: 555, race: 'gnom' });
    assert.equal(handle.getCurrentCharId(), 555);
    assert.equal(handle.getState().hasPassphrase, true, 'powrot do A odczytuje zapisane haslo A');
    assert.equal(handle.getState().dialectMode, 'auto', 'tryb auto postaci A odczytany z jej magazynu');
  } finally {
    handle.destroy();
    h.dom.window.close();
  }
});

test('brak znanego char.id: magazyn tymczasowy RAM nie zapisuje localStorage, haslo wstrzymane komunikatem do czasu poznania postaci', async () => {
  const { h, handle } = await boot({ noCharMirror: true });
  try {
    assert.equal(handle.getCurrentCharId(), null);
    h.typeInput('/arksylab haslo WczesneHaslo');
    assert.equal(h.window.localStorage.getItem('arksylab:555'), null);
    assert.equal(Object.keys(h.window.localStorage).filter((k) => k.startsWith('arksylab:')).length, 0);
    assert.ok(h.outText().includes('czeka na dane postaci'), 'lokalny komunikat o oczekiwaniu na char.info');
    assert.equal(handle.getState().hasPassphrase, false);

    h.sendPackage('char.info', { id: 555, race: 'gnom' });
    assert.equal(handle.getCurrentCharId(), 555);
    h.typeInput('/arksylab haslo TerazJuz');
    assert.ok(h.window.localStorage.getItem('arksylab:555').includes('TerazJuz'));
  } finally {
    handle.destroy();
    h.dom.window.close();
  }
});

test('startArkSylab singleton, pagehide robi destroy, przywraca referencje globali i pozwala na czysty restart', async () => {
  const { h, mod, handle } = await boot({ useStarter: true });
  const h1 = handle;
  try {
    assert.equal(mod.startArkSylab(h.window), h1, 'powtorny start zwraca ten sam handle');
    assert.equal(h.window.Input.process_input !== h.orig.processInput, true);

    h.window.dispatchEvent(new h.window.Event('pagehide'));
    assert.equal(h.window.Input.process_input, h.orig.processInput, 'pagehide przywrocil process_input');
    assert.equal(h.window.Input.send, h.orig.inputSend);
    assert.equal(h.window.Gmcp.parse_option_subnegotiation, h.orig.gmcp);
    assert.equal(h.window.Output.flush_buffer, h.orig.flush);
    assert.equal(h.window.Output.send, h.orig.outSend);
    assert.equal(h.window.__arksylab_shim, undefined, 'surface shimu usunieta po destroy');
    assert.equal(h.window.__arksylab_main_handle__, undefined, 'handle usuniety');
  } finally {
    h1.destroy();
  }

  // swiezy restart po ponownej iniekcji skryptu tresci MV3 (hot-reload) dziala ponownie
  const shimSrc = fs.readFileSync(path.join(root, 'src/arkadia_arksylab/arksylab_shim.js'), 'utf8');
  h.window.eval(shimSrc);
  const h2 = mod.startArkSylab(h.window);
  assert.ok(h2 && h2 !== h1 && !h2.isDestroyed());
  h2.destroy();
  h.dom.window.close();
});

test('metadane PLUGIN_VERSION i PLUGIN_DESCRIPTION zgodne z manifest.json', async () => {
  const { h, mod, handle } = await boot();
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/arkadia_arksylab/manifest.json'), 'utf8'));
    assert.equal(mod.PLUGIN_VERSION, manifest.version);
    assert.equal(mod.PLUGIN_DESCRIPTION, manifest.description);
    assert.equal(mod.stableId, 'arksylab');
  } finally {
    handle.destroy();
    h.dom.window.close();
  }
});

test('autostart przy imporcie modulu ESM gdy window.__arksylab_shim istnieje (jak wstrzykniecie przez loader MV3)', async () => {
  const h = createWwwHost();
  const shimSrc = fs.readFileSync(path.join(root, 'src/arkadia_arksylab/arksylab_shim.js'), 'utf8');
  h.window.eval(shimSrc);
  globalThis.window = h.window;
  try {
    const mod = await import(mainUrl + '?autostart-unit=' + Date.now());
    assert.ok(h.window.__arksylab_main_handle__, 'autostart zalozyl handle na window');
    assert.equal(h.window.__arksylab_main_handle__, mod.startArkSylab(h.window));
    h.window.__arksylab_main_handle__.destroy();
    assert.equal(h.window.Input.process_input, h.orig.processInput);
  } finally {
    delete globalThis.window;
    h.dom.window.close();
  }
});
