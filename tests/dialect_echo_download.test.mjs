import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { decideSpeechLine } from '../src/arkadia_arksylab/receive.js';
import { createCharacterState, STORAGE_KEYS } from '../src/arkadia_arksylab/state.js';
import { runPluginCommand, createCommandState } from '../src/arkadia_arksylab/commands.js';
import { engine, codec, tables } from '../src/arkadia_arksylab/engine.js';
import { createWwwHost } from './helpers/host_www.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainUrl = pathToFileURL(path.join(root, 'src/arkadia_arksylab/arksylab_main.js')).href;
const shimSrc = fs.readFileSync(path.join(root, 'src/arkadia_arksylab/arksylab_shim.js'), 'utf8');

function receiveDeps(over = {}) {
  return {
    getKey: () => null,
    getDialectId: () => 0,
    getColors: () => ({ open: '#35c4ff', keyed: '#b48cff' }),
    ...over,
  };
}

test('receive: marker z dialektem PL i EN oraz fallback i expectedFull z buildSpeechMarker', () => {
  for (const [dialectId, name] of [[0, 'czlowiek'], [4, 'polelf'], [5, 'ogr']]) {
    const enc = codec.encodeForSend('proba tekstu', { mode: 'open', dialectId });
    const line = `Mowisz : ${enc.wire}`;
    const r = decideSpeechLine(line, receiveDeps());
    assert.equal(r.action, 'replace');
    assert.equal(r.marker, `w ArkSylab dialekt ${name}:`);
    assert.equal(r.lineText.slice(0, r.start) + r.replacement, `Mowisz : w ArkSylab dialekt ${name}: proba tekstu`);
  }

  const { genericProfile } = engine;
  const genCodec = engine.createCodec({ tables, profile: genericProfile });
  const encKey = genCodec.encodeForSend('secret words', { mode: 'keyed', dialectId: 1, key: engine.deriveKey('pass-123') });
  const key = engine.deriveKey('pass-123');
  const rEn = decideSpeechLine(`Elowen mowi: ${encKey.wire}`, receiveDeps({
    profile: genericProfile, codec: genCodec, getKey: () => key,
  }));
  assert.equal(rEn.action, 'replace');
  assert.equal(rEn.marker, 'in ArkSylab dialect elven (pass):');
  assert.equal(rEn.replacement, 'in ArkSylab dialect elven (pass): secret words');

  const enc = codec.encodeForSend('klasyczny fallback', { mode: 'open', dialectId: 0 });
  const realProcess = (t, o) => codec.processLine(t, o);
  // Podrobione processLineFn ze starym markerem bez dialektu musi odpasc na expectedFull.
  const forged = receiveDeps({
    processLineFn: (t, o) => {
      const res = realProcess(t, o);
      if (res.matched) return { ...res, line: t.replace(enc.wire, 'w ArkSylab: klasyczny fallback') };
      return res;
    },
  });
  assert.deepEqual(decideSpeechLine(`X mowi: ${enc.wire}`, forged), { action: 'pass' });
});

test('receive: alsoRaw tylko dla replace przy getEcho() === true, nigdy dla pass', () => {
  const enc = codec.encodeForSend('slyszane slowa', { mode: 'open', dialectId: 3 });
  const raw = `Ktos mowi: ${enc.wire}`;
  const offRes = decideSpeechLine(raw, receiveDeps({ getEcho: () => false }));
  assert.equal(offRes.action, 'replace');
  assert.notEqual(offRes.alsoRaw, true);

  const noFn = decideSpeechLine(raw, receiveDeps());
  assert.equal(noFn.action, 'replace');
  assert.notEqual(noFn.alsoRaw, true);

  const onRes = decideSpeechLine(raw, receiveDeps({ getEcho: () => true }));
  assert.equal(onRes.action, 'replace');
  assert.equal(onRes.alsoRaw, true);
  assert.equal(onRes.replacement, 'w ArkSylab dialekt krasnolud: slyszane slowa');

  const passRes = decideSpeechLine('Zwykla mowa bez sylab', receiveDeps({ getEcho: () => true }));
  assert.deepEqual(passRes, { action: 'pass' });
});

function makeStateEnv() {
  const perChar = new Map([['A', new Map()], ['B', new Map()]]);
  let current = 'A';
  const subs = new Set();
  const store = {
    get(k, def) { return perChar.get(current).has(k) ? perChar.get(current).get(k) : def; },
    set(k, v) { perChar.get(current).set(k, v); },
    remove(k) { perChar.get(current).delete(k); },
  };
  const state = createCharacterState({
    store,
    subscribeCharacterChange(fn) { subs.add(fn); return () => subs.delete(fn); },
    deriveKeyFn: () => new Uint8Array(32).fill(1),
  });
  return {
    state,
    store,
    perChar,
    switchTo(name) {
      current = name;
      for (const fn of subs) fn(name);
    },
  };
}

test('state: echo domyslnie true dla braku klucza, jawny off per postac wygrywa i przeladowuje sie', () => {
  const env = makeStateEnv();
  assert.equal(STORAGE_KEYS.echo, 'echo');
  assert.equal(env.state.echo, true, 'postać A bez zapisanego klucza echo ma domyślne true');
  assert.equal(env.perChar.get('A').has('echo'), false, 'odczyt domyślnego nie zapisuje klucza echo w localStorage');

  env.state.setEcho(false);
  assert.equal(env.state.echo, false);
  assert.equal(env.perChar.get('A').get('echo'), false);

  env.switchTo('B');
  assert.equal(env.state.echo, true, 'postać B bez własnego zapisu ma domyślne true i nie dziedziczy off z A');

  env.state.setEcho(true);
  assert.equal(env.perChar.get('B').get('echo'), true);

  env.switchTo('A');
  assert.equal(env.state.echo, false, 'powrót do postaci A przywraca jawnie zapisane echo off mimo domyślnego true');
});

test('commands: /arksylab echo status/on/off/blad, wiersz w status i sekcja w pomocy', () => {
  const env = makeStateEnv();
  const printed = [];
  const commandState = createCommandState(env.state, { cancelPending() {} });
  assert.equal(commandState.echo, true);
  assert.equal(typeof commandState.setEcho, 'function');

  const deps = {
    state: commandState,
    outputPrint(line) { printed.push(line); },
    openColors() {},
    onDialectAuto() { return { dialectName: 'czlowiek' }; },
    widthCommand() {},
  };

  runPluginCommand('echo', deps);
  assert.ok(printed.at(-1).includes('on'), 'bez argumentu pokazuje domyślne on: ' + printed.at(-1));

  runPluginCommand('echo off', deps);
  assert.equal(env.state.echo, false);
  assert.ok(printed.at(-1).includes('off'));

  runPluginCommand('echo on', deps);
  assert.equal(env.state.echo, true);
  assert.ok(printed.at(-1).includes('on'));

  runPluginCommand('status', deps);
  assert.ok(printed.length >= 2, 'status wypisuje wiersz glowny i osobny wiersz echa');
  assert.ok(printed.slice(-2).some((l) => l.includes('on') && l.toLowerCase().includes('surow')), 'osobny wiersz echa w status: ' + printed.slice(-2).join(' | '));

  runPluginCommand('echo maybe', deps);
  assert.equal(env.state.echo, true, 'bledny argument nie zmienia stanu');
  assert.ok(printed.at(-1).includes('on') && printed.at(-1).includes('off'), 'blad podaje poprawne argumenty: ' + printed.at(-1));

  runPluginCommand('echo off', deps);
  assert.equal(env.state.echo, false);

  printed.length = 0;
  runPluginCommand('pomoc', deps);
  assert.ok(printed.some((l) => l.includes('/arksylab echo')), 'pomoc zawiera /arksylab echo');
});

// --- Shim: kolejnosc raw -> decoded przy alsoRaw ---

function makeShimHost(lineHandler) {
  const dom = new JSDOM('<!doctype html><html><body><div id="out"></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://arkadia.rpg.pl/',
  });
  const w = dom.window;
  w.Conf = { data: { input_split: 59, patterns: [] } };
  w.Client = { socket: { readyState: 1 }, send() { return true; } };
  w.Text = {
    encode_html(e) { return String(e).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
    parse_patterns(e) { return String(e); },
    filter_alphanumeric(s) { return String(s); },
  };
  w.Output = {
    buffer: [],
    element: w.document.getElementById('out'),
    send(e, a) {
      if (typeof e === 'string' && e.length) this.buffer.push({ text: e, type: a || 'other' });
      const cont = w.document.getElementById('out');
      for (const item of this.buffer) {
        const div = w.document.createElement('div');
        div.className = 'line';
        div.innerHTML = item.text;
        cont.appendChild(div);
      }
      this.buffer = [];
      return true;
    },
    flush_buffer() {
      if (this.buffer.length) {
        for (const item of this.buffer) item.text = w.Text.parse_patterns(w.Text.encode_html(item.text));
        this.send();
      }
      return true;
    },
  };
  w.Gmcp = { send() {}, parse_option_subnegotiation(match) {
    const msg = match.substring(2, match.length - 2);
    if (msg.charCodeAt(0) !== 0xC9) return;
    const sp = msg.indexOf(' ');
    const pkg = msg.substring(1, sp).toLowerCase();
    if (pkg !== 'gmcp_msgs') return;
    const p = JSON.parse(msg.substring(sp + 1));
    const raw = atob(p.text);
    if (w.Output.buffer.length && w.Output.buffer[w.Output.buffer.length - 1].type === p.type) w.Output.buffer[w.Output.buffer.length - 1].text += raw;
    else w.Output.buffer.push({ text: raw, type: p.type });
  } };
  w.Input = { send() {}, process_input() {} };
  w.eval(shimSrc);
  w.__arksylab_shim.setLineHandler(lineHandler);
  const frame = (text) => String.fromCharCode(255, 250, 201) + 'gmcp_msgs ' + JSON.stringify({ type: 'comm', text: Buffer.from(text, 'latin1').toString('base64') }) + String.fromCharCode(255, 240);
  const screenLines = () => [...w.document.querySelectorAll('#out .line')].map((d) => d.textContent);
  return { dom, w, frame, screenLines };
}

test('shim alsoRaw: pojedyncza linia raw -> decoded, brak raw przy echo off i dla pass, kolejnosc w pakiecie mieszanym', () => {
  const verdicts = {
    L1: { action: 'replace', start: 0, end: 10, replacement: 'DEC1', prefixText: '', content: 'DEC1', colorHex: '#35c4ff', alsoRaw: true },
    L2: { action: 'pass' },
    L3: { action: 'replace', start: 0, end: 10, replacement: 'DEC3', prefixText: '', content: 'DEC3', colorHex: '#35c4ff', alsoRaw: true },
    L4: { action: 'replace', start: 0, end: 10, replacement: 'DEC4', prefixText: '', content: 'DEC4', colorHex: '#35c4ff' },
  };
  const s = makeShimHost((clean) => verdicts[clean] || { action: 'pass' });
  try {
    s.w.Gmcp.parse_option_subnegotiation(s.frame('L1\nL2\nL3\nL4\n'));
    const lines = s.screenLines().join('\n').split('\n').map((t) => t.trim()).filter(Boolean);
    assert.deepEqual(lines, ['L1', 'DEC1', 'L2', 'L3', 'DEC3', 'DEC4'], 'dokladna kolejnosc raw/dec: ' + JSON.stringify(lines));
  } finally {
    s.w.__arksylab_shim.destroy();
    s.dom.window.close();
  }
});

// --- Shim: utwardzone pobieranie Chrome ---

function bootUpdateModal({ fetchZipImpl, dataZip = 'arkadia_arksylab_9_9_9.zip' } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://arkadia.rpg.pl/' });
  const w = dom.window;
  w.Conf = { data: { input_split: 59, patterns: [] } };
  w.Client = { socket: { readyState: 1 }, send() { return true; } };
  w.Text = { encode_html: (x) => x, parse_patterns: (x) => x, filter_alphanumeric: (x) => x };
  w.Output = { buffer: [], flush_buffer() { return true; }, send() { return true; } };
  w.Gmcp = { send() {}, parse_option_subnegotiation() {} };
  w.Input = { send() {}, process_input() {} };

  const opened = [];
  w.open = (...args) => { opened.push(args); return null; };
  const zipUrls = [];
  const createUrlCalls = [];
  w.URL.createObjectURL = (b) => { createUrlCalls.push(b); return 'blob:test-zip'; };
  w.URL.revokeObjectURL = () => {};

  w.fetch = (url, opts) => {
    if (String(url).endsWith('index.json')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ version: '9.9.9', zip: dataZip }) });
    }
    zipUrls.push({ url, opts });
    return fetchZipImpl(url, opts);
  };
  const aClicks = [];
  w.HTMLAnchorElement.prototype.click = function () {
    aClicks.push({ download: this.getAttribute('download'), href: this.getAttribute('href') });
  };

  const timers = new Map();
  let timerSeq = 1;
  w.setTimeout = (fn, ms) => { const id = timerSeq++; timers.set(id, { fn, ms }); return id; };
  w.clearTimeout = (id) => { timers.delete(id); };
  w.eval(shimSrc);
  const upd = [...timers.values()].find((t) => t.ms === 1000);
  assert.ok(upd, 'timer sprawdzania aktualizacji zarejestrowany');
  upd.fn();
  return new Promise((resolve) => {
    setTimeout(() => {
      const modal = w.document.getElementById('arkadia-arksylab-update');
      resolve({ dom, w, modal, opened, zipUrls, createUrlCalls, aClicks, shim: w.__arksylab_shim });
    }, 20);
  });
}

test('update modal: data.zip zlosliwy nigdy nie zmienia URL, podtytul podaje stala nazwe i chrome://extensions', async () => {
  const env = await bootUpdateModal({
    dataZip: 'https://evil.invalid/steal.zip',
    fetchZipImpl: () => Promise.resolve({ ok: true, blob: () => Promise.resolve({ size: 100 }) }),
  });
  try {
    assert.ok(env.modal, 'modal sie pokazal');
    const link = env.modal.querySelector('a[download]');
    assert.equal(link.getAttribute('href'), 'https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab.zip');
    assert.equal(link.getAttribute('download'), 'arkadia_arksylab.zip');
    assert.equal(link.getAttribute('target'), '_blank');
    assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
    assert.ok(env.modal.textContent.includes('arkadia_arksylab.zip'), 'podtytul podaje nazwe pliku');
    assert.ok(env.modal.textContent.includes('chrome://extensions'), 'podtytul wspomina chrome://extensions');
  } finally {
    env.shim.destroy();
    env.dom.window.close();
  }
});

test('update modal: pusty blob (size 0) i odrzucone fetch nie zamykaja modala, nie wołaja window.open, wlaczaja directMode', async () => {
  for (const fetchZipImpl of [
    () => Promise.resolve({ ok: true, blob: () => Promise.resolve({ size: 0 }) }),
    () => Promise.reject(new Error('network down')),
  ]) {
    const env = await bootUpdateModal({ fetchZipImpl });
    try {
      const doc = env.w.document;
      const link = doc.querySelector('#arkadia-arksylab-update a[download]');
      link.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 20));

      assert.ok(doc.getElementById('arkadia-arksylab-update'), 'modal zostaje otwarty po bledzie');
      assert.equal(env.opened.length, 0, 'brak window.open po bledzie');
      assert.equal(env.createUrlCalls.length, 0, 'brak createObjectURL dla bledu');
      assert.ok(doc.getElementById('arkadia-arksylab-update').textContent.includes('arkadia_arksylab.zip'));

      // Drugi klik w directMode: naturalna nawigacja (brak preventDefault), bez drugiego fetcha.
      const ev = new env.w.MouseEvent('click', { bubbles: true, cancelable: true });
      link.dispatchEvent(ev);
      assert.equal(ev.defaultPrevented, false, 'w directMode link nie blokuje domyslnej akcji');
      assert.equal(env.zipUrls.length, 1, 'w directMode brak kolejnego fetch zip');
      assert.equal(env.opened.length, 0, 'w directMode nadal zero window.open');
    } finally {
      env.shim.destroy();
      env.dom.window.close();
    }
  }
});

// --- Pelna integracja plugin + shim: echo off = 1 linia, echo on = raw + decoded ---

test('integracja www: domyslne echo on daje surowa i odkodowana linie, echo off daje 1 linie z markerem', async () => {
  const h = createWwwHost();
  h.window.eval(shimSrc);
  const mod = await import(mainUrl);
  const handle = mod.createArkSylabInstance({ win: h.window, doc: h.window.document });
  try {
    const c = handle.getCodec();
    const enc = c.encodeForSend('slychac mnie dobrze', { mode: 'open', dialectId: 2 });
    const rawLine = `Mowisz: ${enc.wire}`;

    h.typeInput('/arksylab echo');
    assert.ok(h.outText().includes('on'), 'poczatkowy stan echo to domyslne on');

    const r1 = h.outText().length;
    h.sendMsgs('comm', `${rawLine}\n`);
    let divs = [...h.window.document.querySelectorAll('#main_out .output_msg')].map((d) => d.textContent);
    let joined = divs.join('\n');
    const idxRaw = joined.indexOf(rawLine.slice(0, 30));
    const idxDec = joined.indexOf('Mowisz: w ArkSylab dialekt gnom: slychac mnie dobrze', idxRaw + 1);
    assert.ok(joined.includes(enc.wire), 'domyslne on: surowe sylaby widoczne na ekranie');
    assert.ok(idxRaw !== -1 && idxDec > idxRaw, 'domyslne on: surowa linia przed odkodowana: ' + divs.join(' | '));

    h.typeInput('/arksylab echo off');
    h.sendMsgs('comm', `${rawLine}\n`);
    divs = [...h.window.document.querySelectorAll('#main_out .output_msg')].map((d) => d.textContent);
    const tailDivs = divs.slice(-1).join('');
    assert.ok(!tailDivs.includes(enc.wire), 'po echo off kolejna wypowiedz bez surowych sylab w ostatniej linii: ' + tailDivs);
    assert.ok(h.outText().slice(r1).includes('w ArkSylab dialekt gnom: slychac mnie dobrze'), 'off: rozkodowana linia widoczna');

    h.typeInput('/arksylab echo on');
    h.sendMsgs('comm', `${rawLine}\n`);
    const tailAfterOn = [...h.window.document.querySelectorAll('#main_out .output_msg')].slice(-3).map((d) => d.textContent).join('\n');
    assert.ok(tailAfterOn.includes(enc.wire) && tailAfterOn.includes('slychac mnie dobrze'), 'ponowne echo on przywraca pare linii');
  } finally {
    handle.destroy();
    h.dom.window.close();
  }
});
