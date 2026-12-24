// arkadia_arksylab v1.0.10 | 24-12-2026
(function () {
  'use strict';

  var EXT_VERSION = '1.0.10';
  var EXT_DATE    = '24-12-2026';

  var win = window;
  if (win.__arksylab_shim_loaded__) return;

  var UPDATE_URL = 'https://isithunzi000.github.io/www-arkadia_arksylab/index.json';
  var UPDATE_ZIP_URL = 'https://isithunzi000.github.io/www-arkadia_arksylab/arkadia_arksylab.zip';
  var Z_UPDATE = 99999;
  var UPDATE_MODAL_ID = 'arkadia-arksylab-update';
  var ANSI_RX = /\x1B\[[0-9;?]*[ -\/]*[@-~]/g;
  var HEX_RX = /^#[0-9a-fA-F]{6}$/;
  var CMD_PLUGIN_RX = /^\s*\/arksylab(?:\s+([\s\S]*))?$/i;
  var ASH_RX = /^\s*(as|ash)(?:\s+([\s\S]*))?$/i;

  var destroyed = false;
  var lineHandler = null;
  var commandHandler = null;
  var infoListeners = new Set();
  var optionsListeners = new Set();
  var objectListeners = new Set();
  var tails = { comm: '', other: '' };
  var inFlush = false;
  var inEmit = false;
  var updateTimer = null;
  var updateLockToken = null;
  var updateOverlay = null;

  function isFirefox() {
    try { return /firefox/i.test(win.navigator.userAgent); } catch (e) { return false; }
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripAnsi(s) {
    return String(s == null ? '' : s).replace(ANSI_RX, '');
  }

  function isCommandText(s) {
    if (typeof s !== 'string') return false;
    return CMD_PLUGIN_RX.test(s) || ASH_RX.test(s);
  }

  function isAsAshText(s) {
    return typeof s === 'string' && ASH_RX.test(s);
  }

  function inputSplitRegex() {
    var code = 0;
    try { code = win.Conf && win.Conf.data ? Number(win.Conf.data.input_split) : 0; } catch (e) { code = 0; }
    if (code && Number.isFinite(code)) {
      return new RegExp(String.fromCharCode(8629) + '|\\' + String.fromCharCode(code), 'g');
    }
    return new RegExp(String.fromCharCode(8629), 'g');
  }

  function setStyles(el, props) {
    for (var k in props) {
      if (Object.prototype.hasOwnProperty.call(props, k)) el.style[k] = props[k];
    }
  }

  // --- Wyjscie tekstu i HTML (sciezki zweryfikowane w client.min.js) ---------

  var _origGmcp = null;
  var _origFlush = null;
  var _origOutputSend = null;
  var _origProcessInput = null;
  var _origInput = null;
  var wrappedGmcp = null;
  var wrappedFlush = null;
  var wrappedOutputSend = null;
  var wrappedProcessInput = null;
  var wrappedInputSend = null;

  function pushRawToBuffer(raw, type) {
    try {
      var out = win.Output;
      if (!out || !Array.isArray(out.buffer)) return;
      var n = out.buffer.length;
      if (n && out.buffer[n - 1].type === type) out.buffer[n - 1].text += raw;
      else out.buffer.push({ text: raw, type: type });
    } catch (e) { /* shim nigdy nie przerywa klienta */ }
  }

  function flushTail(type) {
    var t = tails[type] || '';
    if (!t) return;
    tails[type] = '';
    if (typeof lineHandler === 'function' && !destroyed) {
      var clean = stripAnsi(t).replace(/\r$/, '');
      var v = null;
      try { v = lineHandler(clean, type); } catch (e) { v = { action: 'pass' }; }
      if (v && v.action === 'mask') return;
      if (v && v.action === 'replace' && typeof v.start === 'number' && typeof v.replacement === 'string') {
        if (v.alsoRaw === true) pushRawToBuffer(t + '\n', type);
        printRawHtml(buildReplacementHtml(t, v), type);
        return;
      }
    }
    pushRawToBuffer(t, type);
  }

  function flushAllTails() {
    flushTail('comm');
    flushTail('other');
  }

  // Natywny render bufora z encode_html + parse_patterns, bez rekurencji
  function flushNativeBuffer() {
    if (typeof _origFlush !== 'function') return;
    var prev = inFlush;
    inFlush = true;
    try { _origFlush.call(win.Output); } catch (e) { /* ignore */ }
    finally { inFlush = prev; }
  }

  function printRawHtml(html, type) {
    try {
      flushAllTails();
      flushNativeBuffer();
      inEmit = true;
      try {
        if (typeof _origOutputSend === 'function') _origOutputSend.call(win.Output, html, type);
        else pushRawToBuffer(html, type);
      } finally { inEmit = false; }
    } catch (e) { /* ignore */ }
  }

  function outputPrint(text) {
    printRawHtml(escapeHtml(text), 'system');
  }

  function sliceRawByStrippedCount(raw, targetCount) {
    var re = new RegExp(ANSI_RX.source, 'g');
    var pos = 0;
    var visible = 0;
    while (pos < raw.length && visible < targetCount) {
      re.lastIndex = pos;
      var m = re.exec(raw);
      if (m && m.index === pos) {
        pos = m.index + m[0].length;
        continue;
      }
      var nextAnsi = m ? m.index : raw.length;
      var plainRun = nextAnsi - pos;
      var need = targetCount - visible;
      if (plainRun >= need) {
        pos = pos + need;
        visible = targetCount;
        break;
      }
      visible += plainRun;
      pos = nextAnsi;
    }
    re.lastIndex = pos;
    var after = re.exec(raw);
    while (after && after.index === pos) {
      pos = after.index + after[0].length;
      re.lastIndex = pos;
      after = re.exec(raw);
    }
    return raw.slice(0, pos);
  }

  function buildReplacementHtml(rawLine, v) {
    var rawPrefix = sliceRawByStrippedCount(rawLine, v.start);
    var prefixHtml = null;
    try {
      var T = win.Text;
      if (T && typeof T.parse_patterns === 'function' && typeof T.encode_html === 'function') {
        prefixHtml = String(T.parse_patterns(T.encode_html(rawPrefix)));
      }
    } catch (e) { prefixHtml = null; }
    if (prefixHtml === null) prefixHtml = escapeHtml(v.prefixText);
    var hex = typeof v.colorHex === 'string' && HEX_RX.test(v.colorHex) ? v.colorHex.toLowerCase() : '#35c4ff';
    return prefixHtml + '<span style="color:' + hex + '">' + escapeHtml(v.replacement) + '</span>';
  }

  function emitVerdict(rawLine, type, v) {
    if (v && v.action === 'mask') return;
    if (v && v.action === 'replace' && typeof v.start === 'number' && typeof v.replacement === 'string') {
      if (v.alsoRaw === true) pushRawToBuffer(rawLine + '\n', type);
      printRawHtml(buildReplacementHtml(rawLine, v), type);
      return;
    }
    pushRawToBuffer(rawLine + '\n', type);
  }

  // --- Komendy lokalne ------------------------------------------------------

  function addAsAshToHistory(entry) {
    try {
      var e = String(entry || '').trim();
      if (!e || e.charAt(0) === '/') return;
      var inp = win.Input;
      if (!inp || !Array.isArray(inp.history)) return;
      var echo = true;
      try { if (win.Client && win.Client.options && win.Client.options.echo === false) echo = false; } catch (e2) { /* ignore */ }
      if (!echo) return;
      var limit = 20;
      try { limit = parseInt(win.Conf.data.history_limit || 20, 10) || 20; } catch (e3) { /* ignore */ }
      if (inp.history[0] !== e) inp.history.unshift(e);
      inp.history = inp.history.slice(0, limit);
    } catch (e4) { /* ignore */ }
  }

  function dispatchPluginText(text) {
    if (typeof commandHandler === 'function') {
      try { return commandHandler(text) !== false; } catch (e) {
        outputPrint(isAsAshText(text) ? 'Błąd wysyłki ArkSylab — nic nie wysłano.' : 'Błąd komendy ArkSylab.');
        return true;
      }
    }
    outputPrint('ArkSylab jest jeszcze ładowany — spróbuj ponownie za chwilę.');
    return true;
  }

  function clearInputState(field) {
    try {
      if (field) {
        field.value = '';
        if (typeof field.setSelectionRange === 'function') {
          try { field.setSelectionRange(0, 0); } catch (e) { /* ignore */ }
        }
      }
      var inp = win.Input;
      if (inp) {
        inp.index = -1;
        inp.prefix = '';
        inp.prefix_history = [];
        if (typeof inp.set_color === 'function') {
          try { inp.set_color(); } catch (e2) { /* ignore */ }
        }
      }
    } catch (e3) { /* ignore */ }
  }

  // --- Zdarzenia GMCP i obiekty --------------------------------------------

  function notifySet(set, arg1, arg2) {
    if (!set.size) return;
    var arr = Array.from(set);
    for (var i = 0; i < arr.length; i++) {
      try {
        if (arg2 === undefined) arr[i](arg1);
        else arr[i](arg1, arg2);
      } catch (e) { /* sluchacz nie moze zepsuc klienta */ }
    }
  }

  function getObjects() {
    try {
      var game = win.Game;
      var data = game && game.data && game.data.objects && game.data.objects.data;
      if (!data || typeof data !== 'object') return [];
      var out = [];
      var keys = Object.keys(data);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var o = data[k];
        if (!o || typeof o !== 'object' || o.avatar === true) continue;
        out.push({ num: Number(k), desc: typeof o.desc === 'string' ? o.desc : '' });
      }
      return out;
    } catch (e) { return []; }
  }

  // --- Montowanie hookow ----------------------------------------------------

  function handleGmcpFrame(match) {
    var message = match.substring(2, match.length - 2);
    if (message.charCodeAt(0) !== 0xC9) return false;
    var spaceIdx = message.indexOf(' ');
    if (spaceIdx <= 1) return false;
    var pkg = message.substring(1, spaceIdx).toLowerCase();
    var rawJson = message.substring(spaceIdx + 1).replace(/\u001b/g, '\\u001B');
    var payload = null;
    try { payload = JSON.parse(rawJson); } catch (e) { return false; }

    if (pkg === 'char.info') {
      if (payload && typeof payload === 'object') notifySet(infoListeners, payload);
      return false;
    }
    if (pkg === 'char.options') {
      if (payload && typeof payload === 'object') notifySet(optionsListeners, payload);
      return false;
    }
    if (pkg === 'objects.nums' || pkg === 'objects.data' || pkg === 'room.info') {
      notifySet(objectListeners, pkg, payload);
      return false;
    }

    if (pkg !== 'gmcp_msgs' || !payload || typeof payload.type !== 'string' || typeof payload.text !== 'string') {
      if (pkg === 'gmcp_msgs') flushAllTails();
      return false;
    }

    var type = payload.type;
    var isMonitored = type === 'comm' || type === 'other';
    if (!isMonitored || typeof lineHandler !== 'function') {
      flushAllTails();
      return false;
    }

    var decoded;
    try { decoded = atob(payload.text); } catch (e) { return false; }
    flushTail(type === 'comm' ? 'other' : 'comm');
    var prevTail = tails[type] || '';
    var combined = prevTail + decoded;
    var parts = combined.split('\n');
    var rest = parts.pop();
    tails[type] = '';
    var verdicts = new Array(parts.length);
    var anyAction = false;
    for (var i = 0; i < parts.length; i++) {
      var clean = stripAnsi(parts[i]).replace(/\r$/, '');
      var v = null;
      try { v = lineHandler(clean, type); } catch (e2) { v = { action: 'pass' }; }
      verdicts[i] = v;
      if (v && (v.action === 'replace' || v.action === 'mask')) anyAction = true;
    }
    // Czysty pakiet pass bez ogona i zaleglego taila idzie oryginalna ramka do
    // _origGmcp, aby inne pluginy mowy w lancuchu takze otrzymaly te linie.
    if (!anyAction && rest === '') {
      var releasedOk = true;
      if (prevTail) {
        try {
          var pf = String.fromCharCode(255, 250, 201) + 'gmcp_msgs ' + JSON.stringify({ type: type, text: btoa(prevTail) }) + String.fromCharCode(255, 240);
          _origGmcp(pf);
        } catch (e3) { releasedOk = false; }
      }
      if (releasedOk) return false;
    }
    for (var j = 0; j < parts.length; j++) {
      emitVerdict(parts[j], type, verdicts[j]);
    }
    tails[type] = rest || '';
    return true;
  }

  if (win.Input) {
    if (typeof win.Input.process_input === 'function') {
      _origProcessInput = win.Input.process_input;
      wrappedProcessInput = function () {
        if (destroyed) return _origProcessInput.apply(this, arguments);
        try {
          var field = win.Input.element;
          var raw = field && typeof field.value === 'string' ? field.value : '';
          if (!raw) return _origProcessInput.apply(this, arguments);
          var sep = inputSplitRegex();
          var parts = raw.split(sep);
          var hasPlugin = false;
          for (var i = 0; i < parts.length; i++) {
            if (isCommandText(parts[i])) { hasPlugin = true; break; }
          }
          if (!hasPlugin) return _origProcessInput.apply(this, arguments);

          var batch = [];
          var runBatch = function () {
            if (!batch.length) return;
            var text = batch.join(String.fromCharCode(8629));
            batch = [];
            field.value = text;
            try { _origProcessInput.apply(win.Input, []); } catch (e) { /* ignore */ }
          };
          for (var j = 0; j < parts.length; j++) {
            var p = parts[j];
            if (isCommandText(p)) {
              runBatch();
              if (isAsAshText(p)) addAsAshToHistory(p.trim());
              dispatchPluginText(p);
            } else if (p.trim() !== '') {
              batch.push(p);
            }
          }
          runBatch();
          clearInputState(field);
          return undefined;
        } catch (e) {
          clearInputState(win.Input && win.Input.element);
          return undefined;
        }
      };
      win.Input.process_input = wrappedProcessInput;
    }

    if (typeof win.Input.send === 'function') {
      _origInput = win.Input.send;
      wrappedInputSend = function (cmd) {
        if (!destroyed && isCommandText(cmd)) {
          try {
            if (isAsAshText(cmd)) addAsAshToHistory(cmd.trim());
            dispatchPluginText(cmd);
          } catch (e) { /* nigdy nie przepuszczaj do gry */ }
          return true;
        }
        return _origInput.apply(this, arguments);
      };
      win.Input.send = wrappedInputSend;
    }
  }

  if (win.Gmcp && typeof win.Gmcp.parse_option_subnegotiation === 'function') {
    _origGmcp = win.Gmcp.parse_option_subnegotiation;
    wrappedGmcp = function (match) {
      if (!destroyed && typeof match === 'string') {
        var consumed = false;
        try { consumed = handleGmcpFrame(match); } catch (e) { consumed = false; }
        if (consumed) return undefined;
      }
      return _origGmcp.apply(this, arguments);
    };
    win.Gmcp.parse_option_subnegotiation = wrappedGmcp;
  }

  if (win.Output && typeof win.Output.flush_buffer === 'function') {
    _origFlush = win.Output.flush_buffer;
    wrappedFlush = function () {
      if (!destroyed) {
        try { flushAllTails(); } catch (e) { /* ignore */ }
      }
      var prev = inFlush;
      inFlush = true;
      try { return _origFlush.apply(this, arguments); }
      finally { inFlush = prev; }
    };
    win.Output.flush_buffer = wrappedFlush;
  }

  if (win.Output && typeof win.Output.send === 'function') {
    _origOutputSend = win.Output.send;
    wrappedOutputSend = function () {
      if (inFlush || inEmit || destroyed) return _origOutputSend.apply(this, arguments);
      try { flushAllTails(); } catch (e) { /* ignore */ }
      return _origOutputSend.apply(this, arguments);
    };
    win.Output.send = wrappedOutputSend;
  }

  // --- Most dla modulu ESM i cicha wysylka ----------------------------------

  function sendQuiet(cmd) {
    if (destroyed || typeof cmd !== 'string' || !cmd) return false;
    try {
      var c = win.Client;
      if (c && typeof c.send === 'function') {
        return c.send(cmd + String.fromCharCode(13) + String.fromCharCode(10)) === true;
      }
      return false;
    } catch (e) { return false; }
  }

  function requestGmcp(pkg) {
    if (destroyed || typeof pkg !== 'string' || !pkg) return false;
    try {
      var g = win.Gmcp;
      if (g && typeof g.send === 'function') return g.send(pkg) !== false;
      return false;
    } catch (e) { return false; }
  }

  function subscribeInto(set, fn) {
    if (destroyed || typeof fn !== 'function') return function () {};
    set.add(fn);
    return function () { set.delete(fn); };
  }

  function setLineHandler(fn) {
    lineHandler = typeof fn === 'function' && !destroyed ? fn : null;
  }

  function setCommandHandler(fn) {
    commandHandler = typeof fn === 'function' && !destroyed ? fn : null;
  }

  // --- Powiadomienie o nowej wersji (tylko Chrome) --------------------------

  function versionNewer(remote, local) {
    var r = String(remote).split('.').map(Number);
    var l = String(local).split('.').map(Number);
    var len = Math.max(r.length, l.length);
    for (var i = 0; i < len; i++) {
      var a = r[i] || 0, b = l[i] || 0;
      if (a > b) return true;
      if (a < b) return false;
    }
    return false;
  }

  function showUpdateNotification(version, zipUrl) {
    if (destroyed) return;
    var doc = win.document;
    if (win.__arkadia_update_active__) {
      doc.addEventListener('arkadia_update_dismissed', function handler() {
        doc.removeEventListener('arkadia_update_dismissed', handler);
        showUpdateNotification(version, zipUrl);
      }, { once: true });
      return;
    }
    if (doc.getElementById(UPDATE_MODAL_ID)) return;
    var myToken = {};
    win.__arkadia_update_active__ = myToken;
    updateLockToken = myToken;
    var previousFocus = doc.activeElement;
    var dismissed = false;

    var overlay = doc.createElement('div');
    overlay.id = UPDATE_MODAL_ID;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', UPDATE_MODAL_ID + '-title');
    setStyles(overlay, {
      position: 'fixed', top: '0', left: '0', width: '100%', height: '100%',
      zIndex: String(Z_UPDATE), display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'rgba(0,0,0,0.6)',
    });

    var box = doc.createElement('div');
    setStyles(box, {
      background: '#1a1a1a', border: '2px solid #555', borderRadius: '8px',
      padding: '28px 36px', fontFamily: 'monospace', color: '#e0e0e0', textAlign: 'center',
      maxWidth: '420px', width: '90%',
    });

    var title = doc.createElement('div');
    title.textContent = 'ArkSylab';
    setStyles(title, { fontSize: '20px', fontWeight: 'bold', color: '#fff', marginBottom: '10px' });

    var msg = doc.createElement('div');
    msg.id = UPDATE_MODAL_ID + '-title';
    msg.textContent = 'Dostępna nowa wersja ' + version;
    setStyles(msg, { fontSize: '16px', color: '#bbb', marginBottom: '6px' });

    var sub = doc.createElement('div');
    sub.textContent = 'Zapisze się jako arkadia_arksylab.zip. Zainstaluj w chrome://extensions i odśwież stronę gry.';
    setStyles(sub, { fontSize: '12px', color: '#999', marginBottom: '24px' });

    var row = doc.createElement('div');
    setStyles(row, { display: 'flex', gap: '12px', justifyContent: 'center' });

    var link = doc.createElement('a');
    var zipTargetUrl = UPDATE_ZIP_URL;
    link.href = zipTargetUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('download', 'arkadia_arksylab.zip');
    link.textContent = 'Pobierz';
    setStyles(link, {
      background: '#2a6496', color: '#fff', padding: '10px 28px', borderRadius: '4px',
      textDecoration: 'none', fontSize: '15px', cursor: 'pointer',
    });
    var directMode = false;
    var errBox = doc.createElement('div');
    errBox.id = UPDATE_MODAL_ID + '-error';
    errBox.textContent = '';
    setStyles(errBox, { fontSize: '12px', color: '#e8a0a0', marginBottom: '10px' });
    function failToDirect() {
      if (destroyed || dismissed) return;
      directMode = true;
      errBox.textContent = 'Automatyczne pobieranie nie powiodło się. Kliknij Pobierz ponownie — plik zapisze się jako arkadia_arksylab.zip.';
    }
    link.addEventListener('click', function (e) {
      if (directMode) {
        setTimeout(function () { dismiss(); }, 300);
        return;
      }
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      try {
        win.fetch(zipTargetUrl, { cache: 'no-store' })
          .then(function (r) {
            if (!r || r.ok === false || typeof r.blob !== 'function') throw new Error('http');
            return r.blob();
          })
          .then(function (blob) {
            if (destroyed || dismissed) return;
            if (!blob || typeof blob.size !== 'number' || blob.size <= 0) { failToDirect(); return; }
            if (!win.URL || typeof win.URL.createObjectURL !== 'function') { failToDirect(); return; }
            var blobUrl = win.URL.createObjectURL(blob);
            var a = doc.createElement('a');
            a.href = blobUrl;
            a.setAttribute('download', 'arkadia_arksylab.zip');
            (doc.body || doc.documentElement).appendChild(a);
            try { a.click(); } finally { if (a.parentNode) a.parentNode.removeChild(a); }
            setTimeout(function () {
              try { if (win.URL && typeof win.URL.revokeObjectURL === 'function') win.URL.revokeObjectURL(blobUrl); } catch (e3) { /* ignore */ }
            }, 1000);
            setTimeout(function () { dismiss(); }, 300);
          })
          .catch(failToDirect);
      } catch (e8) {
        failToDirect();
      }
    });

    var dismissBtn = doc.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.textContent = 'Później';
    setStyles(dismissBtn, {
      background: '#333', border: '1px solid #555', color: '#aaa', padding: '10px 20px',
      borderRadius: '4px', fontSize: '15px', cursor: 'pointer', fontFamily: 'monospace',
    });

    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (updateOverlay === overlay) updateOverlay = null;
      if (win.__arkadia_update_active__ === myToken) win.__arkadia_update_active__ = false;
      if (updateLockToken === myToken) updateLockToken = null;
      if (previousFocus && typeof previousFocus.focus === 'function' && previousFocus.isConnected) {
        try { previousFocus.focus(); } catch (e) { /* ignore */ }
      }
      try { doc.dispatchEvent(new win.CustomEvent('arkadia_update_dismissed')); } catch (e2) { /* ignore */ }
    }

    function onKeydown(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
        return;
      }
      if (e.key !== 'Tab') return;
      if (e.shiftKey && doc.activeElement === link) {
        e.preventDefault();
        dismissBtn.focus();
      } else if (!e.shiftKey && doc.activeElement === dismissBtn) {
        e.preventDefault();
        link.focus();
      }
    }

    dismissBtn.addEventListener('click', function () { dismiss(); });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) dismiss(); });
    overlay.addEventListener('keydown', onKeydown);

    row.appendChild(link);
    row.appendChild(dismissBtn);
    box.appendChild(title);
    box.appendChild(msg);
    box.appendChild(sub);
    box.appendChild(row);
    box.appendChild(errBox);
    overlay.appendChild(box);
    (doc.body || doc.documentElement).appendChild(overlay);
    updateOverlay = overlay;
    link.focus();
  }

  updateTimer = win.setTimeout(function () {
    if (destroyed) return;
    if (isFirefox()) return; // Firefox aktualizuje sie natywnie z updates.json
    win.fetch(UPDATE_URL, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (destroyed) return;
        if (data && data.version && versionNewer(data.version, EXT_VERSION)) {
          showUpdateNotification(data.version, UPDATE_ZIP_URL);
        }
      })
      .catch(function () {});
  }, 1000);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (updateTimer !== null) {
      try { win.clearTimeout(updateTimer); } catch (e) { /* ignore */ }
      updateTimer = null;
    }
    if (updateOverlay) {
      try { if (updateOverlay.parentNode) updateOverlay.parentNode.removeChild(updateOverlay); } catch (e2) { /* ignore */ }
      updateOverlay = null;
    }
    try { if (updateLockToken && win.__arkadia_update_active__ === updateLockToken) win.__arkadia_update_active__ = false; } catch (e3) { /* ignore */ }
    updateLockToken = null;

    if (win.Input) {
      if (_origProcessInput && win.Input.process_input === wrappedProcessInput) win.Input.process_input = _origProcessInput;
      if (_origInput && win.Input.send === wrappedInputSend) win.Input.send = _origInput;
    }
    if (win.Gmcp && _origGmcp && win.Gmcp.parse_option_subnegotiation === wrappedGmcp) {
      win.Gmcp.parse_option_subnegotiation = _origGmcp;
    }
    if (win.Output) {
      if (_origFlush && win.Output.flush_buffer === wrappedFlush) win.Output.flush_buffer = _origFlush;
      if (_origOutputSend && win.Output.send === wrappedOutputSend) win.Output.send = _origOutputSend;
    }

    tails.comm = '';
    tails.other = '';
    lineHandler = null;
    commandHandler = null;
    infoListeners.clear();
    optionsListeners.clear();
    objectListeners.clear();
    try { if (win.__arksylab_shim === shimSurface) delete win.__arksylab_shim; } catch (e4) { win.__arksylab_shim = null; }
    try { delete win.__arksylab_shim_loaded__; } catch (e5) { win.__arksylab_shim_loaded__ = undefined; }
  }

  win.__arksylab_shim_loaded__ = { version: EXT_VERSION, date: EXT_DATE };
  var shimSurface = {
    version: function () { return EXT_VERSION; },
    buildDate: function () { return EXT_DATE; },
    sendQuiet: sendQuiet,
    requestGmcp: requestGmcp,
    outputPrint: outputPrint,
    printLine: outputPrint,
    getObjects: getObjects,
    setLineHandler: setLineHandler,
    setCommandHandler: setCommandHandler,
    onGmcpInfo: function (fn) { return subscribeInto(infoListeners, fn); },
    onGmcpOptions: function (fn) { return subscribeInto(optionsListeners, fn); },
    onObjectsEvent: function (fn) { return subscribeInto(objectListeners, fn); },
    stripAnsi: stripAnsi,
    escapeHtml: escapeHtml,
    sliceRawByStrippedCount: sliceRawByStrippedCount,
    buildReplacementHtml: buildReplacementHtml,
    pendingCount: function () { return (tails.comm ? 1 : 0) + (tails.other ? 1 : 0); },
    flushAll: flushAllTails,
    isDestroyed: function () { return destroyed; },
    destroy: destroy,
  };
  win.__arksylab_shim = shimSurface;
})();
