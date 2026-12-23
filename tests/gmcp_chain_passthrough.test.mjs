// Przepustka GMCP comm pass do wewnetrznego lancucha (wspolistnienie z innymi
// rozszerzeniami mowy, np. ArkSzeptem): czysty pakiet pass bez ogona musi trafic
// jako oryginalna ramka do _origGmcp, a nie byc konsumowany i drukowany przez shim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shimSrc = fs.readFileSync(path.join(root, 'src/arkadia_arksylab/arksylab_shim.js'), 'utf8');

function b64(str) {
  return Buffer.from(str, 'latin1').toString('base64');
}

function msgFrame(type, text) {
  return '\xff\xfa' + '\xc9gmcp_msgs ' + JSON.stringify({ type, text: b64(text) }) + '\xff\xf0';
}

function decodeMsgFrame(match) {
  const message = match.substring(2, match.length - 2);
  assert.equal(message.charCodeAt(0), 0xc9);
  const pkg = message.slice(1, message.indexOf(' ')).toLowerCase();
  assert.equal(pkg, 'gmcp_msgs');
  const payload = JSON.parse(message.slice(message.indexOf(' ') + 1));
  return { type: payload.type, text: Buffer.from(payload.text, 'base64').toString('latin1') };
}

function makeChainHost() {
  const downstreamFrames = [];
  const nativeBuffer = [];
  const renderedText = [];
  const directHtml = [];

  const win = {
    console,
    atob: (str) => Buffer.from(str, 'base64').toString('latin1'),
    btoa: (str) => Buffer.from(str, 'latin1').toString('base64'),
    setTimeout: () => 1,
    clearTimeout: () => {},
    Conf: { data: { input_split: 59, input_echo: 1, history_limit: 20 } },
    Text: {
      encode_html: (s) => String(s),
      parse_patterns: (s) => String(s),
      filter_alphanumeric: (s) => String(s),
      style_command: (s) => String(s),
    },
    Output: {
      buffer: nativeBuffer,
      send(html, type) {
        if (typeof html === 'string' && html.length) directHtml.push({ html, type });
        return true;
      },
      flush_buffer() {
        for (const item of nativeBuffer) renderedText.push(item.text);
        nativeBuffer.length = 0;
        return true;
      },
    },
    Client: { options: { echo: true }, send: () => true },
    Input: {
      element: { value: '' },
      history: [],
      process_input() {},
      send() { return true; },
    },
    Gmcp: {
      send: () => true,
      // Wewnetrzny parser GMCP klienta (spod lancucha rozszerzen).
      parse_option_subnegotiation(match) {
        const message = match.substring(2, match.length - 2);
        if (message.charCodeAt(0) !== 0xc9) return;
        const spaceIdx = message.indexOf(' ');
        const pkg = message.slice(1, spaceIdx).toLowerCase();
        if (pkg !== 'gmcp_msgs') return;
        const payload = JSON.parse(message.slice(spaceIdx + 1));
        if (payload && typeof payload.text === 'string') {
          const raw = Buffer.from(payload.text, 'base64').toString('latin1');
          const n = nativeBuffer.length;
          if (n && nativeBuffer[n - 1].type === payload.type) nativeBuffer[n - 1].text += raw;
          else nativeBuffer.push({ text: raw, type: payload.type });
        }
      },
    },
  };
  win.window = win;

  // Wewnetrzny hook obserwacyjny (jak inny plugin mowy siedzacy pod ArkSylabem).
  const innerHook = win.Gmcp.parse_option_subnegotiation;
  win.Gmcp.parse_option_subnegotiation = function (match) {
    downstreamFrames.push(match);
    return innerHook(match);
  };

  vm.createContext(win);
  vm.runInContext(shimSrc, win);
  const shim = win.__arksylab_shim;
  return { win, shim, downstreamFrames, renderedText, directHtml, flush: () => win.Output.flush_buffer() };
}

test('czysty pakiet comm pass idzie oryginalna ramka do wewnetrznego lancucha bez dublowania druku', () => {
  const h = makeChainHost();
  try {
    h.shim.setLineHandler(() => ({ action: 'pass' }));
    const f = msgFrame('comm', 'Zwykly szept do innego gracza\n');
    h.win.Gmcp.parse_option_subnegotiation(f);

    assert.deepEqual(h.downstreamFrames, [f], 'ramka oryginalna bajtowo trafia do wewnetrznego hooka');
    h.flush();
    assert.equal(h.renderedText.join(''), 'Zwykly szept do innego gracza\n', 'klient wypisuje tekst dokladnie raz');
    assert.equal(h.directHtml.length, 0, 'shim nie wypisuje HTML dla pass');
    assert.equal(h.shim.pendingCount(), 0);
  } finally {
    h.shim.destroy();
  }
});

test('kompletna linia z urwanego ogona przy samym pass dociera do lancucha bez zgubienia', () => {
  const h = makeChainHost();
  try {
    h.shim.setLineHandler(() => ({ action: 'pass' }));
    const f1 = msgFrame('comm', 'poczatek zdania ');
    const f2 = msgFrame('comm', 'koniec zdania\n');
    h.win.Gmcp.parse_option_subnegotiation(f1);
    assert.equal(h.downstreamFrames.length, 0, 'urwany ogon jeszcze czeka w shimie');

    h.win.Gmcp.parse_option_subnegotiation(f2);
    assert.equal(h.shim.pendingCount(), 0, 'ogon oprozniony');
    const texts = h.downstreamFrames.map(decodeMsgFrame);
    assert.equal(texts.length, 2, 'zalegly ogon i biezaca ramka ida do lancucha');
    assert.equal(texts[0].type, 'comm');
    assert.equal(texts.map((t) => t.text).join(''), 'poczatek zdania koniec zdania\n');
    h.flush();
    assert.equal(h.renderedText.join(''), 'poczatek zdania koniec zdania\n');
    assert.equal(h.directHtml.length, 0);
  } finally {
    h.shim.destroy();
  }
});

test('pakiet comm z maskiem jest nadal konsumowany i nie trafia do wewnetrznego lancucha', () => {
  const h = makeChainHost();
  try {
    h.shim.setLineHandler(() => ({ action: 'mask' }));
    h.win.Gmcp.parse_option_subnegotiation(msgFrame('comm', 'linia do zjedzenia\n'));
    assert.equal(h.downstreamFrames.length, 0, 'mask nie idzie do lancucha');
    h.flush();
    assert.equal(h.renderedText.join(''), '', 'mask bez druku');
  } finally {
    h.shim.destroy();
  }
});
