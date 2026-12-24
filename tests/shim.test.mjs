import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shimSrc = fs.readFileSync(path.join(root, 'src/arkadia_arksylab/arksylab_shim.js'), 'utf8');

function b64(str) {
  return Buffer.from(str, 'latin1').toString('base64');
}

function makeHost(opts = {}) {
  const dom = new JSDOM('<!doctype html><html class="game conf"><body><input id="user_input"><div id="out"></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://arkadia.rpg.pl/',
  });
  const { window } = dom;
  const wire = [];
  const origCalls = { processInput: 0, inputSend: 0, gmcp: 0, flush: 0, outSend: 0 };
  let parsePatternsCalls = 0;

  window.Conf = {
    data: {
      input_split: opts.inputSplit !== undefined ? opts.inputSplit : 59,
      input_echo: opts.inputEcho !== undefined ? opts.inputEcho : 1,
      history_limit: 20,
      output_limit: 50,
      patterns: [],
      aliases: {},
      color_codes: { xterm: [] },
    },
  };
  window.Client = {
    socket: { readyState: opts.socketReady === false ? 3 : 1 },
    options: { echo: true, gmcp: true, mccp: false },
    send(str) {
      if (window.Client.sendReturnFalse) return false;
      wire.push(str);
      return true;
    },
  };
  window.Text = {
    encode_html(e) {
      return String(e).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    },
    parse_patterns(e) {
      parsePatternsCalls++;
      return String(e).replace(/\x1B\[33m([\s\S]*?)\x1B\[0m/g, '<span style="color:#ffff00">$1</span>');
    },
    filter_alphanumeric(s) {
      return String(s).replace(/[^\x20-\x7e]/g, '');
    },
    style_command(s) { return '<div class="style_command">' + s + '</div>'; },
  };

  window.Output = {
    element: window.document.getElementById('out'),
    buffer: [],
    send(e, a) {
      origCalls.outSend++;
      if (typeof e === 'string' && e.length) {
        window.Output.buffer.push({ text: e, type: a || 'other' });
      }
      const cont = window.document.getElementById('out');
      for (const item of window.Output.buffer) {
        const div = window.document.createElement('div');
        div.className = 'output_msg output_msg_' + String(item.type || 'other').replace('.', '_');
        div.innerHTML = item.text;
        cont.appendChild(div);
      }
      window.Output.buffer = [];
      return true;
    },
    flush_buffer() {
      origCalls.flush++;
      if (window.Output.buffer.length) {
        for (const item of window.Output.buffer) {
          item.text = window.Text.encode_html(item.text);
          item.text = window.Text.parse_patterns(item.text);
        }
        window.Output.send();
      }
      return true;
    },
  };

  window.Gmcp = {
    sent: [],
    send(pkg) {
      if (window.Gmcp.sendReturnFalse) return false;
      window.Gmcp.sent.push(pkg);
      return true;
    },
    parse_option_subnegotiation(match) {
      origCalls.gmcp++;
      const message = match.substring(2, match.length - 2);
      if (message.charCodeAt(0) !== 0xC9) return;
      const spaceIdx = message.indexOf(' ');
      const pkg = message.substring(1, spaceIdx).toLowerCase();
      let payload = null;
      try { payload = JSON.parse(message.substring(spaceIdx + 1).replace(/\u001b/g, '\\u001B')); } catch (e) { return; }
      if (pkg === 'gmcp_msgs' && payload && payload.type) {
        const raw = atob(payload.text);
        const buf = window.Output.buffer;
        const n = buf.length;
        if (n && buf[n - 1].type === payload.type) buf[n - 1].text += raw;
        else buf.push({ text: raw, type: payload.type });
      }
    },
  };

  window.Input = {
    element: window.document.getElementById('user_input'),
    history: [],
    index: -1,
    prefix: '',
    prefix_history: [],
    set_color() {},
    send(cmd) {
      origCalls.inputSend++;
      if (typeof cmd !== 'string') return false;
      const ok = window.Client.send(cmd + '\r\n');
      if (ok && window.Client.options.echo) window.Output.send(window.Text.style_command(window.Text.encode_html(cmd)), 'command');
      return ok;
    },
    process_command(e) {
      const field = window.Input.element;
      if (e === undefined) e = field.value;
      if (e !== window.Input.history[0] && e !== '' && window.Client.options.echo === true) {
        window.Input.history.unshift(e);
        window.Input.history = window.Input.history.slice(0, parseInt(window.Conf.data.history_limit || 20, 10));
      }
      if (window.Conf.data.input_echo === 1) {
        field.value = e;
        field.setSelectionRange(0, e.length);
      } else field.value = '';
      window.Input.index = -1;
      window.Input.prefix = '';
    },
    process_input() {
      origCalls.processInput++;
      const field = window.Input.element;
      if (window.Client.socket != null && window.Client.socket.readyState === 1) {
        const sep = window.Conf.data.input_split
          ? new RegExp(String.fromCharCode(8629) + '|\\' + String.fromCharCode(window.Conf.data.input_split), 'g')
          : new RegExp(String.fromCharCode(8629), 'g');
        for (const part of field.value.split(sep)) {
          window.Input.send(window.Text.filter_alphanumeric(part));
        }
        window.Input.process_command();
      } else field.value = '';
    },
  };

  window.Game = {
    data: {
      char: { id: 555, object_num: 900, race: 'gnom' },
      objects: {
        data: {
          111: { desc: 'brodaty karczmarz', avatar: undefined },
          112: { desc: 'gracz alabaster', avatar: true },
          900: { desc: 'moja postac', avatar: true },
        },
        list: [111, 112, 900],
      },
    },
  };

  Object.defineProperty(window.navigator, 'userAgent', { value: opts.userAgent || 'Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36', configurable: true });
  if (opts.fetchMock) window.fetch = opts.fetchMock;
  else window.fetch = () => Promise.reject(new Error('unexpected fetch'));

  if (opts.stubTimers) {
    const timers = new Map();
    let idSeq = 1;
    window.setTimeout = (fn, ms) => { const id = idSeq++; timers.set(id, { fn, ms }); return id; };
    window.clearTimeout = (id) => { timers.delete(id); };
    window.__timers = timers;
  }

  const origRefs = {
    processInput: window.Input.process_input,
    inputSend: window.Input.send,
    gmcp: window.Gmcp.parse_option_subnegotiation,
    flush: window.Output.flush_buffer,
    outSend: window.Output.send,
  };
  return { dom, window, wire, origCalls, origRefs, parsePatternsCount: () => parsePatternsCalls };
}

function sendGmcp(h, type, text) {
  const frame = '\xff\xfa' + '\xc9' + 'gmcp_msgs ' + JSON.stringify({ type, text: b64(text) }) + '\xff\xf0';
  h.window.Gmcp.parse_option_subnegotiation(frame);
}

function sendGmcpPacketRaw(pkg, objOrStr) {
  const json = typeof objOrStr === 'string' ? objOrStr : JSON.stringify(objOrStr);
  return '\xff\xfa' + '\xc9' + pkg + ' ' + json + '\xff\xf0';
}

function domText(h) {
  return h.window.document.getElementById('out').textContent;
}

function loadShim(h) {
  h.window.eval(shimSrc);
  return h.window.__arksylab_shim;
}

test('shim montuje sie bez bledu, podwojne uruchomienie nie dubluje hookow, dziala bez globali klienta', () => {
  const h = makeHost({ stubTimers: true });
  const s1 = loadShim(h);
  assert.ok(s1 && typeof s1.sendQuiet === 'function');
  assert.equal(s1.version(), '1.0.10');
  const wrapped = h.window.Input.process_input;
  h.window.eval(shimSrc);
  assert.equal(h.window.Input.process_input, wrapped, 'drugi eval nie podmienia wrappera drugi raz');
  s1.destroy();

  const bareDom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://arkadia.rpg.pl/' });
  bareDom.window.eval(shimSrc);
  assert.ok(bareDom.window.__arksylab_shim);
  bareDom.window.__arksylab_shim.destroy();
  bareDom.window.close();
  h.dom.window.close();
});

test('sendQuiet przez Client.send(cmd + CRLF) bez echa Input.send, zwraca bool; requestGmcp przez Gmcp.send', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  assert.equal(s.sendQuiet('powiedz AbCZa'), true);
  assert.deepEqual(h.wire, ['powiedz AbCZa\r\n']);
  assert.equal(h.origCalls.inputSend, 0, 'sendQuiet nigdy nie wola Input.send');
  assert.equal(h.window.document.querySelectorAll('.output_msg_command').length, 0);

  h.window.Client.sendReturnFalse = true;
  assert.equal(s.sendQuiet('powiedz x'), false);
  h.window.Client.sendReturnFalse = false;

  assert.equal(s.requestGmcp('char.info'), true);
  assert.deepEqual(h.window.Gmcp.sent, ['char.info']);
  h.window.Gmcp.sendReturnFalse = true;
  assert.equal(s.requestGmcp('char.info'), false);
  s.destroy();
  h.dom.window.close();
});

test('okno przed modułem ESM: /arksylab z haslem i as/ash sa zjadane, pole czyszczone, brak hasla w historii i localStorage', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  const field = h.window.Input.element;

  field.value = '/arksylab haslo SuperTajneHaslo';
  h.window.Input.process_input();
  assert.equal(h.wire.length, 0);
  assert.equal(h.origCalls.inputSend, 0);
  assert.equal(field.value, '', 'pole wyczyszczone mimo input_echo=1');
  assert.ok(!h.window.Input.history.some((x) => x.includes('SuperTajneHaslo')));
  assert.ok(!JSON.stringify(h.window.localStorage).includes('SuperTajneHaslo'));

  field.value = 'as powiedz tajna tresc';
  h.window.Input.process_input();
  assert.equal(h.wire.length, 0);
  assert.equal(field.value, '');

  assert.equal(h.window.Input.send('/arksylab status'), true);
  assert.equal(h.wire.length, 0);
  assert.ok(domText(h).includes('adowany'), 'lokalny komunikat o ladowaniu widoczny');

  // niepluginowa komenda przechodzi normalnie
  field.value = 'powiedz zwykla wiadomosc';
  h.window.Input.process_input();
  assert.deepEqual(h.wire, ['powiedz zwykla wiadomosc\r\n']);
  s.destroy();
  h.dom.window.close();
});

test('hook komend po podpieciu handlera: diakrytyki przed filter_alphanumeric, /arksylab poza historia, as/ash w RAM historii', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  const seen = [];
  s.setCommandHandler((raw) => { seen.push(raw); return true; });
  const field = h.window.Input.element;

  field.value = 'as powiedz Zażółć Gęślą JAŹŃ';
  h.window.Input.process_input();
  assert.deepEqual(seen, ['as powiedz Zażółć Gęślą JAŹŃ']);
  assert.equal(h.wire.length, 0, 'handler obsluguje wysylke sam przez sendQuiet');
  assert.equal(field.value, '');
  assert.equal(h.window.Input.history[0], 'as powiedz Zażółć Gęślą JAŹŃ');
  assert.ok(!h.window.Input.history.some((x) => x.startsWith('/')));

  field.value = '/arksylab haslo Tajne 123';
  h.window.Input.process_input();
  assert.equal(h.window.Input.history.length, 1, 'komenda /arksylab nie dodala wpisu do historii');

  // powtorzenie tego samego as nie dubluje history[0]
  field.value = 'as powiedz Zażółć Gęślą JAŹŃ';
  h.window.Input.process_input();
  assert.equal(h.window.Input.history.filter((x) => x.startsWith('as powiedz')).length, 1);
  assert.equal(h.window.Input.history.length, 1, 'identyczna komenda przy history[0] nie jest powtarzana (jak w process_command)');

  const beforeSendCalls = h.origCalls.inputSend;
  assert.equal(h.window.Input.send('ash powiedz klucz'), true);
  assert.equal(h.origCalls.inputSend, beforeSendCalls, 'dla Input.send plugin omija _origInput');
  assert.equal(h.window.Input.history[0], 'ash powiedz klucz');

  // komenda podobna do as nie jest łapana
  field.value = 'ashore idz dalej';
  h.window.Input.process_input();
  assert.equal(h.wire.includes('ashore idz dalej\r\n'), true);
  assert.equal(seen.length, 4);
  s.destroy();
  h.dom.window.close();
});

test('mieszane wklejenie z ; zachowuje kolejnosc na drucie, zjada czesc pluginowa bez historii i czysci pole', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  s.setCommandHandler((raw) => {
    if (/^as\b/i.test(raw.trim())) return s.sendQuiet('powiedz WIRE_Z_SHIM') || true;
    return true; // /arksylab lokalne, nic do gry
  });
  const field = h.window.Input.element;
  field.value = 'powiedz pierwsza; as powiedz srodek; /arksylab haslo TajneXYZ; powiedz czwarta';
  h.window.Input.process_input();
  assert.deepEqual(h.wire, [
    'powiedz pierwsza\r\n',
    'powiedz WIRE_Z_SHIM\r\n',
    ' powiedz czwarta\r\n', // natywny klient zachowuje odstep po separatorze ';'
  ]);
  assert.equal(field.value, '');
  for (const x of h.window.Input.history) {
    assert.ok(!x.includes('TajneXYZ'), 'haslo nie trafilo do historii przy mieszanym wklejeniu: ' + x);
  }
  s.destroy();
  h.dom.window.close();
});

test('wyjatek w commandHandler nie wypuszcza komendy wtyczki do gry (zjadanie mimo bledu)', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  s.setCommandHandler(() => { throw new Error('boom'); });
  h.window.Input.element.value = 'as powiedz nie moze wyjsc';
  assert.doesNotThrow(() => h.window.Input.process_input());
  assert.equal(h.wire.length, 0);
  s.destroy();
  h.dom.window.close();
});

test('odbior pass: kompletne linie comm i other przechodza przez natywny flush z parse_patterns i terminatorem newline', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  const lines = [];
  s.setLineHandler((clean, type) => { lines.push([clean, type]); return { action: 'pass' }; });
  sendGmcp(h, 'comm', '\x1B[33mAlabaster mowi:\x1B[0m zwykla kwestia\n');
  sendGmcp(h, 'other', 'Slucham?\n');
  h.window.Output.flush_buffer();
  assert.deepEqual(lines, [['Alabaster mowi: zwykla kwestia', 'comm'], ['Slucham?', 'other']]);
  const txt = domText(h);
  assert.ok(txt.includes('Alabaster mowi: zwykla kwestia\n'));
  assert.ok(txt.includes('Slucham?\n'));
  assert.ok(h.parsePatternsCount() >= 2, 'natywny parse_patterns uruchomiony dla pass');
  assert.equal(s.pendingCount(), 0);
  s.destroy();
  h.dom.window.close();
});

test('odbior replace: dokladny kolor hex w span, surowy HTML treści escapowany jako tekst, typ zachowany, brak parse_patterns na wypisie', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  const evil = '<b>pogrubione</b> <script>zlo()</script>';
  const wireDummy = 'bubabeda godaditu';
  s.setLineHandler((clean) => {
    if (clean.includes(wireDummy)) {
      const prefix = 'Alabaster mowi: ';
      const replacement = 'w ArkSylab: ' + evil;
      return { action: 'replace', start: prefix.length, end: clean.length, replacement, prefixText: prefix, content: evil, colorHex: '#123456' };
    }
    return { action: 'pass' };
  });

  sendGmcp(h, 'comm', 'Alabaster mowi: poprzednia zwykla\n');
  sendGmcp(h, 'comm', '\x1B[33mAlabaster mowi:\x1B[0m ' + wireDummy + '\n');
  sendGmcp(h, 'comm', 'Alabaster mowi: kolejna po podmianie\n');
  h.window.Output.flush_buffer();

  const cont = h.window.document.getElementById('out');
  assert.ok(cont.textContent.includes('poprzednia zwykla\n'), 'linia przed podmiana zachowana');
  assert.ok(cont.textContent.includes('kolejna po podmianie\n'), 'linia po podmianie zachowana');
  assert.ok(cont.textContent.includes('w ArkSylab: ' + evil), 'literalne tagi widoczne jako tekst');
  assert.equal(cont.querySelectorAll('script').length, 0, 'zero script z treści');
  assert.equal(cont.querySelectorAll('b').length, 0, 'zero b z treści');

  const colored = cont.querySelector('span[style*="#123456"]') || [...cont.querySelectorAll('span')].find((sp) => /rgb\(18,\s*52,\s*86\)|#123456/i.test(sp.getAttribute('style') || ''));
  assert.ok(colored, 'span z kolorem hex #123456 obecny: ' + [...cont.querySelectorAll('span')].map((sp) => sp.getAttribute('style')).join(','));
  assert.equal(colored.textContent, 'w ArkSylab: ' + evil);
  const replaceDiv = colored.closest('.output_msg');
  assert.ok(replaceDiv.classList.contains('output_msg_comm'), 'oryginalny type comm zachowany');
  assert.equal(s.pendingCount(), 0);
  s.destroy();
  h.dom.window.close();
});

test('odbior mask chowa tylko wlasne linie odmien, a Slucham? przechodzi nietkniete', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  s.setLineHandler((clean) => (clean.startsWith('Mianownik:') ? { action: 'mask' } : { action: 'pass' }));
  sendGmcp(h, 'other', 'Mianownik: karczmarz,\n');
  sendGmcp(h, 'other', 'Slucham?\n');
  h.window.Output.flush_buffer();
  assert.ok(!domText(h).includes('Mianownik: karczmarz'));
  assert.ok(domText(h).includes('Slucham?\n'));
  s.destroy();
  h.dom.window.close();
});

test('fragmentacja bez newline sklejana per typ; resztka spuszczana na granicy flush_buffer i przy zmianie typu', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  const seen = [];
  s.setLineHandler((clean) => { seen.push(clean); return { action: 'pass' }; });

  sendGmcp(h, 'comm', 'Alabaster mowi: pierw');
  assert.equal(s.pendingCount(), 1);
  sendGmcp(h, 'comm', 'sza linia');
  assert.equal(seen.length, 0, 'jeszcze bez \\n nie woła handlera');
  sendGmcp(h, 'other', 'Obca linia\n');
  assert.deepEqual(seen, ['Alabaster mowi: pierwsza linia', 'Obca linia'], 'zmiana typu spuscila tail comm najpierw');

  sendGmcp(h, 'other', 'Urwany koniec');
  h.window.Output.flush_buffer();
  assert.equal(s.pendingCount(), 0);
  assert.ok(domText(h).includes('Urwany koniec'), 'resztka bez newline widoczna po flush');

  sendGmcp(h, 'other', 'Nowa paczka linia\n');
  h.window.Output.flush_buffer();
  assert.equal(seen[seen.length - 1], 'Nowa paczka linia', 'handler nie skleil nowej linii z dawnym talem');
  s.destroy();
  h.dom.window.close();
});

test('wyjatek lineHandler jest fail-open (oryginalna linia drukuje sie na ekran)', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  s.setLineHandler(() => { throw new Error('bad'); });
  sendGmcp(h, 'comm', 'Tresc serwerowa zachowana\n');
  h.window.Output.flush_buffer();
  assert.ok(domText(h).includes('Tresc serwerowa zachowana'));
  s.destroy();
  h.dom.window.close();
});

test('podglad char.info, char.options, objects.* i room.info zawsze przepuszcza oryginalna ramke do oryginalnego parsera', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  const infos = [], opts = [], objs = [];
  s.onGmcpInfo((p) => infos.push(p));
  s.onGmcpOptions((p) => opts.push(p));
  s.onObjectsEvent((pkg, p) => objs.push([pkg, p]));
  const gBefore = h.origCalls.gmcp;

  h.window.Gmcp.parse_option_subnegotiation(sendGmcpPacketRaw('char.info', { id: 555, race: 'gnom' }));
  h.window.Gmcp.parse_option_subnegotiation(sendGmcpPacketRaw('char.options', { screen_width: 0 }));
  h.window.Gmcp.parse_option_subnegotiation(sendGmcpPacketRaw('objects.data', { 111: { desc: 'nowy opis' } }));
  h.window.Gmcp.parse_option_subnegotiation(sendGmcpPacketRaw('room.info', { map: { x: 1, y: 2 } }));
  assert.equal(h.origCalls.gmcp - gBefore, 4, 'wszystkie 4 ramki poszly do _origGmcp');
  assert.equal(infos.length, 1);
  assert.equal(infos[0].race, 'gnom');
  assert.deepEqual(JSON.parse(JSON.stringify(opts)), [{ screen_width: 0 }]);
  assert.equal(objs.length, 2);

  // zla ramka JSON w gmcp_msgs tez przechodzi verbatim bez wyjatku
  const broken = '\xff\xfa' + '\xc9' + 'gmcp_msgs {nie-json' + '\xff\xf0';
  h.window.Gmcp.parse_option_subnegotiation(broken);
  assert.equal(h.origCalls.gmcp - gBefore, 5);
  s.destroy();
  h.dom.window.close();
});

test('getObjects zwraca tylko nie-graczy jako { num, desc }', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  assert.deepEqual(JSON.parse(JSON.stringify(s.getObjects())), [{ num: 111, desc: 'brodaty karczmarz' }]);
  s.destroy();
  h.dom.window.close();
});

test('destroy przywraca dokladne referencje globali, czysci timer i jest idempotentny; nie rusza pozniejszej cudzej podmiany', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  assert.notEqual(h.window.Input.process_input, h.origRefs.processInput);
  s.destroy();
  s.destroy();
  assert.equal(h.window.Input.process_input, h.origRefs.processInput);
  assert.equal(h.window.Input.send, h.origRefs.inputSend);
  assert.equal(h.window.Gmcp.parse_option_subnegotiation, h.origRefs.gmcp);
  assert.equal(h.window.Output.flush_buffer, h.origRefs.flush);
  assert.equal(h.window.Output.send, h.origRefs.outSend);
  assert.equal(h.window.__timers.size, 0, 'wszystkie timery shimu skasowane');

  // pozniejsza cudza podmiana nie jest nadpisywana przez destroy
  const h2 = makeHost({ stubTimers: true });
  const s2 = loadShim(h2);
  const custom = function () { return 'custom'; };
  h2.window.Input.send = custom;
  s2.destroy();
  assert.equal(h2.window.Input.send, custom);
  assert.equal(h2.window.Input.process_input, h2.origRefs.processInput);
  h2.dom.window.close();
  h.dom.window.close();
});

test('update check: Chrome przy nowszej wersji pokazuje modal z czystym DOM i lockiem, Później zwalnia lock; wspolny lock innego pluginu szanowany', async () => {
  let fetchCalls = 0;
  const fetchMock = () => {
    fetchCalls++;
    return Promise.resolve({ json: () => Promise.resolve({ version: '2.0.0', zip: 'arkadia_arksylab_2_0_0.zip' }) });
  };
  const h = makeHost({ stubTimers: true, fetchMock });
  const s = loadShim(h);
  // odpal timer update (pierwszy setTimeout 1000 ms)
  const timerEntry = [...h.window.__timers.values()].find((t) => t.ms === 1000);
  assert.ok(timerEntry);
  timerEntry.fn();
  await new Promise((r) => setTimeout(r, 10));
  const doc = h.window.document;
  const modal = doc.getElementById('arkadia-arksylab-update');
  assert.ok(modal, 'modal aktualizacji istnieje');
  assert.equal(modal.textContent.includes('2.0.0'), true);
  const link = modal.querySelector('a');
  assert.equal(link.getAttribute('href'), 'https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab.zip');
  assert.equal(link.getAttribute('download'), 'arkadia_arksylab.zip');
  assert.ok(h.window.__arkadia_update_active__);
  const btn = [...modal.querySelectorAll('button')].find((b) => b.textContent === 'Później');
  btn.click();
  assert.equal(doc.getElementById('arkadia-arksylab-update'), null);
  assert.equal(h.window.__arkadia_update_active__, false);
  assert.equal(fetchCalls, 1);
  s.destroy();
  h.dom.window.close();
});

test('update check na Firefoksie nie robi fetch i nie pokazuje modala; przy starszej/uszkodzonej dacie nic nie robi', async () => {
  let fetchCalls = 0;
  const fetchMock = () => { fetchCalls++; return Promise.resolve({ json: () => Promise.resolve({ version: '9.9.9' }) }); };
  const h = makeHost({ stubTimers: true, fetchMock, userAgent: 'Mozilla/5.0 Firefox/140.0' });
  const s = loadShim(h);
  const t = [...h.window.__timers.values()].find((x) => x.ms === 1000);
  t.fn();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fetchCalls, 0);
  assert.equal(h.window.document.getElementById('arkadia-arksylab-update'), null);
  s.destroy();
  h.dom.window.close();

  const h2 = makeHost({ stubTimers: true, fetchMock: () => Promise.resolve({ json: () => Promise.resolve({ version: '0.9.0' }) }) });
  const s2 = loadShim(h2);
  [...h2.window.__timers.values()].find((x) => x.ms === 1000).fn();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(h2.window.document.getElementById('arkadia-arksylab-update'), null);
  s2.destroy();
  h2.dom.window.close();
});

test('re-entrancja flush_buffer -> Output.send nie powoduje podwojnego encode_html, a przed replace bufor jest spuszczany bezpiecznie', () => {
  const h = makeHost({ stubTimers: true });
  const s = loadShim(h);
  s.setLineHandler((clean) => {
    if (clean.startsWith('Alabaster mowi: ' + 'bubabeda')) {
      const prefix = 'Alabaster mowi: ';
      return { action: 'replace', start: prefix.length, end: clean.length, replacement: 'w ArkSylab: <b>t</b>', prefixText: prefix, content: '<b>t</b>', colorHex: '#35c4ff' };
    }
    return { action: 'pass' };
  });

  // linia pass z surowym '<' — natywny flush musi zamienic na &lt; dokladnie raz
  sendGmcp(h, 'other', 'komentarz <u>tag</u> serwerowy\n');
  h.window.Output.flush_buffer();
  assert.equal(h.window.document.getElementById('out').textContent.includes('komentarz <u>tag</u> serwerowy'), true,
    'textContent pokazuje literalny tag (jednokrotny escape)');
  assert.equal(h.window.document.getElementById('out').querySelectorAll('u').length, 0, 'brak realnego elementu u');

  // bufor ma juz surowa linie z '<x>' (bez flush), po czym przychodzi replace — shim musi najpierw zrobic natywny flush
  h.window.Output.buffer.push({ text: 'wczesniejsza <script>bad()</script>', type: 'comm' });
  sendGmcp(h, 'comm', 'Alabaster mowi: bubabeda\n');
  h.window.Output.flush_buffer();
  const out = h.window.document.getElementById('out');
  assert.equal(out.querySelectorAll('script').length, 0, 'zadnego script ze starego bufora ani z treści');
  assert.ok(out.textContent.includes('wczesniejsza <script>bad()</script>'), 'stara linia zescapowana i widoczna');
  assert.ok(out.textContent.includes('w ArkSylab: <b>t</b>'), 'podmiana widoczna jako tekst');
  s.destroy();
  h.dom.window.close();
});

test('update check szanuje zajety wspolny lock i destroy nie kasuje cudzego locka', async () => {
  const fetchMock = () => Promise.resolve({ json: () => Promise.resolve({ version: '5.0.0', zip: 'arkadia_arksylab_5_0_0.zip' }) });
  const h = makeHost({ stubTimers: true, fetchMock });
  h.window.__arkadia_update_active__ = true;
  const s = loadShim(h);
  [...h.window.__timers.values()].find((t) => t.ms === 1000).fn();
  await new Promise((r) => setTimeout(r, 10));
  const doc = h.window.document;
  assert.equal(doc.getElementById('arkadia-arksylab-update'), null, 'przy zajetym locku modal odlozony');

  s.destroy();
  assert.equal(h.window.__arkadia_update_active__, true, 'destroy nie rusza cudzego locka');

  // nowa instancja przy innym shimmie pokazuje po zdarzeniu dismissed
  h.window.__arkadia_update_active__ = true;
  const s2 = loadShim(h);
  [...h.window.__timers.values()].find((t) => t.ms === 1000).fn();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(doc.getElementById('arkadia-arksylab-update'), null);
  h.window.__arkadia_update_active__ = false;
  doc.dispatchEvent(new h.window.CustomEvent('arkadia_update_dismissed'));
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(doc.getElementById('arkadia-arksylab-update'), 'modal pojawil sie po zwolnieniu locka');
  s2.destroy();
  assert.equal(doc.getElementById('arkadia-arksylab-update'), null, 'destroy usuwa wlasny modal');
  h.dom.window.close();
});

test('ponowne wstrzykniecie po destroy zaklada swieze hooki i nie zostawia duplikatow', () => {
  const h = makeHost({ stubTimers: true });
  const s1 = loadShim(h);
  s1.destroy();
  assert.equal(h.window.Input.process_input, h.origRefs.processInput);
  const s2 = loadShim(h);
  assert.ok(s2 && !s2.isDestroyed());
  assert.notEqual(h.window.Input.process_input, h.origRefs.processInput);
  const seen = [];
  s2.setCommandHandler((c) => { seen.push(c); return true; });
  h.window.Input.element.value = 'as powiedz po reload';
  h.window.Input.process_input();
  assert.deepEqual(seen, ['as powiedz po reload']);
  assert.equal(h.wire.length, 0);
  s2.destroy();
  h.dom.window.close();
});

test('update modal: klik Pobierz zapisuje blob zawsze jako arkadia_arksylab.zip mimo wersjonowanego data.zip', async () => {
  const blobPayload = { fakeZip: true, size: 4321 };
  const zipRequests = [];
  const fetchMock = (url, opts) => {
    if (String(url).endsWith('index.json')) {
      return Promise.resolve({ json: () => Promise.resolve({ version: '2.0.0', zip: 'arkadia_arksylab_2_0_0.zip' }) });
    }
    zipRequests.push({ url, opts });
    return Promise.resolve({ ok: true, status: 200, blob: () => Promise.resolve(blobPayload) });
  };
  const h = makeHost({ stubTimers: true, fetchMock });
  const blobUrlsCreated = [];
  const blobUrlsRevoked = [];
  h.window.URL.createObjectURL = (b) => {
    assert.equal(b, blobPayload, 'do createObjectURL trafia pobrany blob');
    blobUrlsCreated.push('blob:mock-sylab-1');
    return 'blob:mock-sylab-1';
  };
  h.window.URL.revokeObjectURL = (u) => { blobUrlsRevoked.push(u); };

  const aClicks = [];
  h.window.HTMLAnchorElement.prototype.click = function () {
    aClicks.push({ download: this.getAttribute('download'), href: this.getAttribute('href') });
  };

  const s = loadShim(h);
  [...h.window.__timers.values()].find((t) => t.ms === 1000).fn();
  await new Promise((r) => setTimeout(r, 10));
  const doc = h.window.document;
  const modal = doc.getElementById('arkadia-arksylab-update');
  assert.ok(modal);
  const link = modal.querySelector('a');
  assert.equal(link.getAttribute('href'), 'https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab.zip');
  assert.equal(link.getAttribute('download'), 'arkadia_arksylab.zip');

  const existingTimers = new Set(h.window.__timers.keys());
  link.dispatchEvent(new h.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(zipRequests.length, 1, 'jedno pobranie zip');
  assert.equal(zipRequests[0].url, 'https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab.zip', 'staly adres plywajacy');
  assert.equal(zipRequests[0].opts && zipRequests[0].opts.cache, 'no-store', 'bez cache przegladarki');
  assert.deepEqual(aClicks, [{ download: 'arkadia_arksylab.zip', href: 'blob:mock-sylab-1' }],
    'plik zapisywany jest wylacznie pod stala nazwa arkadia_arksylab.zip');
  assert.equal(doc.querySelectorAll('a[href^="blob:"]').length, 0, 'tymczasowy link blob usuniety z DOM');
  assert.equal(doc.querySelectorAll('#arkadia-arksylab-update a[download]').length, 1, 'zostaje tylko widoczny link modala');

  const newTimers = [...h.window.__timers.entries()].filter(([id]) => !existingTimers.has(id)).map(([, t]) => t);
  for (const t of newTimers.filter((t) => t.ms === 1000)) t.fn();
  assert.deepEqual(blobUrlsRevoked, ['blob:mock-sylab-1'], 'URL blob zwolniony po zapisie');
  for (const t of newTimers.filter((t) => t.ms === 300)) t.fn();
  assert.equal(doc.getElementById('arkadia-arksylab-update'), null, 'modal zamkniety po pobraniu');
  assert.equal(h.window.__arkadia_update_active__, false);
  s.destroy();
  h.dom.window.close();
});

test('update modal: blad HTTP pobierania (503) zostawia modal otwarty, bez window.open, z trybem bezposrednim linku', async () => {
  const zipRequests = [];
  const fetchMock = (url) => {
    if (String(url).endsWith('index.json')) {
      return Promise.resolve({ json: () => Promise.resolve({ version: '2.0.0', zip: 'arkadia_arksylab_2_0_0.zip' }) });
    }
    zipRequests.push(url);
    return Promise.resolve({ ok: false, status: 503, blob: () => Promise.resolve({ size: 0 }) });
  };
  const h = makeHost({ stubTimers: true, fetchMock });
  const opened = [];
  h.window.open = (url, target, features) => { opened.push({ url, target, features }); return null; };

  const s = loadShim(h);
  [...h.window.__timers.values()].find((t) => t.ms === 1000).fn();
  await new Promise((r) => setTimeout(r, 10));
  const link = h.window.document.querySelector('#arkadia-arksylab-update a[download]');
  assert.equal(link.getAttribute('href'), 'https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab.zip');
  link.dispatchEvent(new h.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 20));

  assert.deepEqual(zipRequests, ['https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab.zip']);
  assert.equal(opened.length, 0, 'brak window.open po bledzie HTTP');
  assert.ok(h.window.document.getElementById('arkadia-arksylab-update'), 'modal pozostaje otwarty');
  assert.equal(h.window.__arkadia_update_active__ !== false, true, 'wspolny lock nadal aktywny');

  const ev = new h.window.MouseEvent('click', { bubbles: true, cancelable: true });
  link.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, false, 'kolejne klikniecie uzywa naturalnego linku bez preventDefault');
  assert.equal(zipRequests.length, 1, 'w trybie bezposrednim brak ponownego fetch');
  assert.equal(opened.length, 0, 'nadal zero window.open');
  s.destroy();
  h.dom.window.close();
});
