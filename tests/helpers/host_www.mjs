import { JSDOM } from 'jsdom';

export function b64Latin1(str) {
  return Buffer.from(str, 'latin1').toString('base64');
}

// Atrapa hosta www wierna client.min.js (Input/Output/GMCP/Client/Text/Game/Conf).
export function createWwwHost(opts = {}) {
  const dom = new JSDOM(
    '<!doctype html><html class="game conf"><body><input id="user_input"><div id="main_out"></div></body></html>',
    { runScripts: 'outside-only', url: 'https://arkadia.rpg.pl/' },
  );
  const { window } = dom;
  const wire = [];
  const stats = { processInput: 0, inputSend: 0, gmcp: 0, flush: 0, outSend: 0, parsePatterns: 0 };

  window.Conf = {
    data: {
      input_split: opts.inputSplit !== undefined ? opts.inputSplit : 59,
      input_echo: 1,
      history_limit: 20,
      output_limit: 50,
      patterns: [],
      aliases: {},
      color_codes: { xterm: [] },
    },
  };
  window.Client = {
    socket: { readyState: 1 },
    options: { echo: true, gmcp: true, mccp: false },
    send(str) {
      if (opts.blockWire) return false;
      wire.push(str);
      return true;
    },
  };
  window.Text = {
    encode_html(e) {
      return String(e).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    },
    parse_patterns(e) {
      stats.parsePatterns++;
      return String(e).replace(/\x1B\[33m([\s\S]*?)\x1B\[0m/g, '<span style="color:#ffff00">$1</span>');
    },
    filter_alphanumeric(s) {
      return String(s).replace(/[^\x20-\x7e]/g, '');
    },
    style_command(s) { return '<div class="style_command">→ ' + s + '</div>'; },
  };

  window.Output = {
    element: window.document.getElementById('main_out'),
    buffer: [],
    send(e, a) {
      stats.outSend++;
      if (typeof e === 'string' && e.length) window.Output.buffer.push({ text: e, type: a || 'other' });
      const cont = window.document.getElementById('main_out');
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
      stats.flush++;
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
    send(pkg) { window.Gmcp.sent.push(pkg); return true; },
    parse_option_subnegotiation(match) {
      stats.gmcp++;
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
      stats.inputSend++;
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
      stats.processInput++;
      const field = window.Input.element;
      if (window.Client.socket != null && window.Client.socket.readyState === 1) {
        const sep = window.Conf.data.input_split
          ? new RegExp(String.fromCharCode(8629) + '|\\' + String.fromCharCode(window.Conf.data.input_split), 'g')
          : new RegExp(String.fromCharCode(8629), 'g');
        for (const part of field.value.split(sep)) window.Input.send(window.Text.filter_alphanumeric(part));
        window.Input.process_command();
      } else field.value = '';
    },
  };

  window.Game = {
    data: {
      char: opts.noCharMirror ? {} : { id: 555, object_num: 900, race: opts.race || 'gnom' },
      objects: {
        data: opts.objects || {
          111: { desc: 'szary karczmarz', avatar: undefined },
          112: { desc: 'alabaster gracz', avatar: true },
          900: { desc: 'wlasna postac', avatar: true },
        },
        list: [111, 112, 900],
      },
    },
  };

  Object.defineProperty(window.navigator, 'userAgent', {
    value: 'Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36', configurable: true,
  });
  window.fetch = opts.fetchMock || (() => Promise.reject(new Error('no fetch expected')));

  const orig = {
    processInput: window.Input.process_input,
    inputSend: window.Input.send,
    gmcp: window.Gmcp.parse_option_subnegotiation,
    flush: window.Output.flush_buffer,
    outSend: window.Output.send,
  };

  return {
    dom, window, wire, stats, orig,
    typeInput(text) {
      window.Input.element.value = text;
      window.Input.process_input();
    },
    sendMsgs(type, text, flush = true) {
      const frame = '\xff\xfa' + '\xc9' + 'gmcp_msgs ' + JSON.stringify({ type, text: b64Latin1(text) }) + '\xff\xf0';
      window.Gmcp.parse_option_subnegotiation(frame);
      if (flush) window.Output.flush_buffer();
    },
    sendPackage(pkg, payload, flush = true) {
      const frame = '\xff\xfa' + '\xc9' + pkg + ' ' + JSON.stringify(payload) + '\xff\xf0';
      window.Gmcp.parse_option_subnegotiation(frame);
      if (flush) window.Output.flush_buffer();
    },
    outText() {
      return window.document.getElementById('main_out').textContent;
    },
    outHtml() {
      return window.document.getElementById('main_out').innerHTML;
    },
  };
}

export function blockLines(forms, withKeywords = true) {
  const names = ['Mianownik', 'Dopelniacz', 'Celownik', 'Biernik', 'Narzednik', 'Miejscownik'];
  const out = ['Opis bazy odmienia sie nastepujaco:'];
  names.forEach((cn, i) => out.push(cn + ': ' + forms[i] + (i < 5 ? ',' : '.')));
  if (withKeywords) out.push('Rozpoznawane nazwy: karczmarz, wlasciciel.');
  return out;
}
