const HEX_RE = /^#[0-9a-fA-F]{6}$/;
export const COLOR_POPUP_ERROR_TEXT = 'Nieprawidłowy kolor. Wpisz kod w formacie #rrggbb (np. #35c4ff).';
const HOST_ID = 'arkadia-arksylab-colors-host';

function setStyles(el, props) {
  for (const [k, v] of Object.entries(props)) el.style[k] = v;
}

export function createColorsPopup(deps) {
  const doc = deps.doc ?? document;
  let host = null;
  let shadow = null;
  let refs = null;
  let destroyed = false;

  function clearError() {
    if (!refs) return;
    refs.errorBox.textContent = '';
    refs.errorBox.style.display = 'none';
  }

  function showError() {
    if (!refs) return;
    refs.errorBox.textContent = COLOR_POPUP_ERROR_TEXT;
    refs.errorBox.style.display = 'block';
  }

  function updatePreviews() {
    if (!refs) return;
    refs.openPreview.style.color = deps.state.colors.open;
    refs.keyedPreview.style.color = deps.state.colors.keyed;
  }

  function syncScope(scope) {
    if (!refs) return;
    const color = deps.state.colors[scope];
    if (scope === 'open') {
      refs.openPicker.value = color;
      refs.openHex.value = color;
    } else {
      refs.keyedPicker.value = color;
      refs.keyedHex.value = color;
    }
    updatePreviews();
  }

  function syncAll() {
    syncScope('open');
    syncScope('keyed');
  }

  function makeSection(scope, labelText, marker, sample, inputId) {
    const section = doc.createElement('div');
    setStyles(section, { marginBottom: '14px' });

    const label = doc.createElement('label');
    label.setAttribute('for', inputId);
    label.textContent = labelText;
    setStyles(label, { display: 'block', marginBottom: '6px', fontWeight: 'bold', color: '#e8eef5' });
    section.appendChild(label);

    const row = doc.createElement('div');
    setStyles(row, { display: 'flex', gap: '10px', alignItems: 'center' });
    const picker = doc.createElement('input');
    picker.type = 'color';
    picker.value = deps.state.colors[scope];
    picker.setAttribute('aria-label', labelText);
    setStyles(picker, { width: '48px', height: '34px', padding: '0', border: '1px solid #667', background: '#222' });

    const hexInput = doc.createElement('input');
    hexInput.type = 'text';
    hexInput.value = deps.state.colors[scope];
    hexInput.maxLength = 7;
    hexInput.id = inputId;
    hexInput.setAttribute('spellcheck', 'false');
    hexInput.setAttribute('placeholder', '#rrggbb');
    setStyles(hexInput, {
      width: '110px', fontFamily: 'monospace', fontSize: '14px', padding: '5px 8px',
      color: '#e8eef5', background: '#151d29', border: '1px solid #667', borderRadius: '4px',
    });
    row.appendChild(picker);
    row.appendChild(hexInput);

    const previewWrap = doc.createElement('div');
    setStyles(previewWrap, { marginTop: '8px', fontFamily: 'monospace', fontSize: '13px' });
    const prefixSpan = doc.createElement('span');
    prefixSpan.textContent = 'Alabaster mowi: ';
    prefixSpan.style.color = '#c8d0da';
    const coloredSpan = doc.createElement('span');
    coloredSpan.setAttribute('data-color-preview', scope);
    coloredSpan.textContent = `${marker} ${sample}`;
    coloredSpan.style.color = deps.state.colors[scope];
    previewWrap.appendChild(prefixSpan);
    previewWrap.appendChild(coloredSpan);

    section.appendChild(row);
    section.appendChild(previewWrap);

    const onChange = (rawVal) => {
      const hex = String(rawVal || '').trim();
      if (HEX_RE.test(hex) && deps.state.setColor(scope, hex.toLowerCase())) {
        if (deps.colorsChanged) deps.colorsChanged();
        syncScope(scope);
        clearError();
      } else {
        showError();
      }
    };
    picker.addEventListener('input', () => onChange(picker.value));
    hexInput.addEventListener('input', () => onChange(hexInput.value));

    return { section, picker, hexInput, preview: coloredSpan };
  }

  function ensureBuilt() {
    if (refs || destroyed) return;
    host = doc.getElementById(HOST_ID);
    if (host && host.shadowRoot) host.remove();
    host = doc.createElement('div');
    host.id = HOST_ID;
    shadow = host.attachShadow({ mode: 'open' });

    const styleEl = doc.createElement('style');
    styleEl.textContent = ':host { all: initial; }';
    shadow.appendChild(styleEl);

    const panel = doc.createElement('div');
    panel.setAttribute('data-arksylab-panel', '1');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'ArkSylab — kolory');
    setStyles(panel, {
      display: 'none', position: 'fixed', top: '8vh', left: '50%', transform: 'translateX(-50%)',
      zIndex: '99998', width: '420px', maxWidth: '92vw', padding: '18px 20px',
      background: '#1d2836', color: '#e8eef5', border: '2px solid #4d657f',
      borderRadius: '8px', fontFamily: 'sans-serif', boxSizing: 'border-box',
      boxShadow: '0 8px 32px rgba(0,0,0,0.65)',
    });

    const title = doc.createElement('div');
    title.textContent = 'ArkSylab — kolory';
    setStyles(title, { fontSize: '17px', fontWeight: 'bold', marginBottom: '14px', color: '#ffffff' });
    panel.appendChild(title);

    const openPart = makeSection('open', 'Kolor wiadomości jawnych (as)', 'w ArkSylab:', 'przykładowa wypowiedź otwarta', 'arksylab-color-open');
    const keyedPart = makeSection('keyed', 'Kolor wiadomości hasłowych (ash)', 'w ArkSylab (haslo):', 'przykładowa wypowiedź hasłowa', 'arksylab-color-keyed');

    const errorBox = doc.createElement('div');
    errorBox.setAttribute('role', 'alert');
    errorBox.style.display = 'none';
    setStyles(errorBox, { color: '#ff9b9b', fontSize: '13px', marginBottom: '10px' });

    const buttons = doc.createElement('div');
    setStyles(buttons, { display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '6px' });
    const resetBtn = doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.textContent = 'Przywróć domyślne';
    setStyles(resetBtn, {
      padding: '7px 12px', borderRadius: '4px', border: '1px solid #667',
      background: '#2b3a4d', color: '#e8eef5', cursor: 'pointer',
    });
    resetBtn.addEventListener('click', () => {
      deps.state.resetColors();
      if (deps.colorsChanged) deps.colorsChanged();
      syncAll();
      clearError();
    });

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'Zamknij';
    setStyles(closeBtn, {
      padding: '7px 14px', borderRadius: '4px', border: '1px solid #4d657f',
      background: '#35648f', color: '#ffffff', cursor: 'pointer',
    });
    closeBtn.addEventListener('click', () => { close(); });

    buttons.appendChild(resetBtn);
    buttons.appendChild(closeBtn);
    panel.appendChild(openPart.section);
    panel.appendChild(keyedPart.section);
    panel.appendChild(errorBox);
    panel.appendChild(buttons);

    shadow.appendChild(panel);
    (doc.body || doc.documentElement).appendChild(host);

    refs = {
      panel,
      openPicker: openPart.picker,
      openHex: openPart.hexInput,
      keyedPicker: keyedPart.picker,
      keyedHex: keyedPart.hexInput,
      openPreview: openPart.preview,
      keyedPreview: keyedPart.preview,
      errorBox,
    };
    syncAll();
  }

  function open(scope) {
    if (destroyed) return;
    ensureBuilt();
    if (!refs) return;
    refs.panel.style.display = 'block';
    if (scope === 'open') refs.openHex.focus();
    if (scope === 'keyed') refs.keyedHex.focus();
  }

  function close() {
    if (!refs) return;
    refs.panel.style.display = 'none';
  }

  return {
    open,
    close,
    refresh() { if (!destroyed) syncAll(); },
    isOpen() {
      return Boolean(!destroyed && refs && refs.panel.style.display !== 'none');
    },
    getShadowRoot() { return shadow; },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (host && host.parentNode) {
        try { host.parentNode.removeChild(host); } catch { /* ignore */ }
      }
      host = null;
      shadow = null;
      refs = null;
    },
  };
}
