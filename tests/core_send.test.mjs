import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideSend, createAsAshHandler, NO_CONTENT_MSG, TARGET_REFUSAL_MSG } from '../src/arkadia_arksylab/send.js';
import { engine, codec, profile } from '../src/arkadia_arksylab/engine.js';

const ODM_FORMS = {
  Mianownik: 'szary dziarski czlowiek',
  Dopelniacz: 'szarego dziarskiego czlowieka',
  Celownik: 'szaremu dziarskiemu czlowiekowi',
  Biernik: 'szarego dziarskiego czlowieka',
  Narzednik: 'szarym dziarskim czlowiekiem',
  Miejscownik: 'szarym dziarskim czlowieku',
};

function makeDeps(over = {}) {
  const sent = [];
  const printed = [];
  const objects = over.objects || [
    { num: 101, desc: 'szary dziarski czlowiek' },
    { num: 102, desc: 'mlody wysoki elf' },
  ];
  const key = over.key || new Uint8Array(32).fill(5);
  let getKeyCalls = 0;
  const deps = {
    sendQuiet(command) {
      if (over.sendThrows) throw new Error('transport error');
      if (over.sendReturnsFalse) return false;
      sent.push(command);
      return true;
    },
    outputPrint(text) { printed.push(text); },
    getObjects: over.objectsThrow
      ? () => { throw new Error('objects unavailable'); }
      : (() => objects),
    hasPassphrase: over.hasPassphrase || (() => true),
    getKey: over.getKey || (() => { getKeyCalls++; return key; }),
    getDialectId: over.getDialectId || (() => 0),
    getOdmianaForms: over.getOdmianaForms || ((desc) => desc === 'szary dziarski czlowiek' ? { cases: ODM_FORMS, keywords: ['karczmarz', 'wlasciciel'] } : undefined),
  };
  return { deps, sent, printed, keyCalls: () => getKeyCalls };
}

function decodeTail(fullCommand, prefixText, opts = {}) {
  assert.ok(fullCommand.startsWith(prefixText), `command "${fullCommand.slice(0, 80)}" should start with "${prefixText}"`);
  const wire = fullCommand.slice(prefixText.length);
  return { wire, dec: codec.decodePayload(wire, { defaultDialectId: 0, key: null, ...opts }) };
}

test('handler zjada tylko caly token as/ash i zwraca true, dla innych false bez wysylki', () => {
  const { deps, sent } = makeDeps();
  const h = createAsAshHandler(deps);
  for (const c of ['powiedz hej', 'asymetria cos', 'asy test', 'ashley cos', '/arksylab status', 'opcje szerokosc 0']) {
    assert.equal(h(c), false, c);
  }
  assert.equal(sent.length, 0);
  assert.equal(h('as powiedz probka'), true);
  assert.equal(sent.length, 1);
  assert.equal(h('ash powiedz probka kluczowa'), true);
  assert.equal(sent.length, 2);
  assert.equal(h('  AS POWIEDZ duze litery '), true);
  assert.equal(sent.length, 3);
});

test('open powiedz zachowuje diakrytyki w tresci i koduje do czystego wire przez sendQuiet', () => {
  const { deps, sent, printed } = makeDeps();
  const h = createAsAshHandler(deps);
  const text = 'żółć śźęą i duże ZŁ';
  assert.equal(h(`as powiedz ${text}`), true);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].startsWith('powiedz '));
  assert.ok(!sent[0].toLowerCase().startsWith('as '));
  const wire = sent[0].slice('powiedz '.length);
  assert.match(wire, /^[a-z ]+$/);
  const dec = codec.decodePayload(wire, { defaultDialectId: 0 });
  assert.equal(dec.text, text);
  assert.equal(printed.length, 0);
});

test('szepnij: celownik jednowyrazowy, pula RAM, ob_ oraz BRAK rozwijania skrotow @ w www', () => {
  const objects = [
    { num: 101, desc: 'szary dziarski czlowiek', get shortcut() { throw new Error('shortcut must not be read'); } },
    { num: 102, desc: 'mlody wysoki elf' },
    { num: 103, desc: 'gracz testowy', avatar: true },
  ];
  const { deps, sent } = makeDeps({ objects });
  const h = createAsAshHandler(deps);

  h('as szepnij karczmarzowi probka pierwsza');
  h('as szepnij andrzejowi probka druga');
  h('as szepnij szaremu dziarskiemu czlowiekowi trzecia proba');
  h('as szepnij ob_102 piata proba');
  h('as szepnij @1 czwarta proba');

  assert.equal(sent.length, 5);
  assert.equal(decodeTail(sent[0], 'szepnij karczmarzowi ').dec.text, 'probka pierwsza');
  assert.equal(decodeTail(sent[1], 'szepnij andrzejowi ').dec.text, 'probka druga');
  assert.equal(decodeTail(sent[2], 'szepnij szaremu dziarskiemu czlowiekowi ').dec.text, 'trzecia proba');
  assert.equal(decodeTail(sent[3], 'szepnij ob_102 ').dec.text, 'piata proba');
  // @1 nie jest zamieniane na ob_101 — zostaje doslownym tokenem celu (serwer bezpiecznie odmowi)
  assert.ok(sent[4].startsWith('szepnij @1 '), `oczekiwano szepnij @1 ..., dostalem: ${sent[4].slice(0, 40)}`);
  assert.equal(decodeTail(sent[4], 'szepnij @1 ').dec.text, 'czwarta proba');

  const dAt = decideSend('powiedz do @tank tresc', 'open', deps);
  assert.equal(dAt.kind, 'game');
  assert.equal(dAt.recipient, 'do @tank');
});

test('odmowy: brak tresci odbiorcy (pula i pojedynczy token) bez wysylki', () => {
  const { deps, sent, printed } = makeDeps();
  const h = createAsAshHandler(deps);
  const cases = [
    'as powiedz do szarego dziarskiego czlowieka',
    'as powiedz do karczmarz',
    "as ' do karczmarz",
    'as szepnij wlasciciel',
    'as szepnij szaremu dziarskiemu czlowiekowi',
    'as ppowiedz do karczmarz',
    'as ppowiedz wesolo do karczmarz',
    'as " do karczmarz',
    'as "wesolo do karczmarza',
    'ash powiedz do karczmarz',
    'ash szepnij wlasciciel',
    'ash ppowiedz wesolo do szarego dziarskiego czlowieka',
    'as powiedz do ob_101',
    'as szepnij ob_102',
    'as powiedz do nieznany-wyraz',
    'ash powiedz do nieznany-inny',
    'as powiedz do',
    'ash ppowiedz do',
    'as szepnij',
  ];
  for (const c of cases) assert.equal(h(c), true, c);
  assert.equal(sent.length, 0);
  assert.equal(printed.length, cases.length);
  for (const p of printed) assert.equal(p, TARGET_REFUSAL_MSG);
});

test('powiedz do, powiedz bez do, krzyknij i apostrof zachowuja kompletne formaty polecen', () => {
  const { deps, sent } = makeDeps();
  const h = createAsAshHandler(deps);
  h('as powiedz do szarego dziarskiego czlowieka tresc powiedzenia');
  h('as powiedz hej wszystkim');
  h('as krzyknij uwaga na polnoc');
  h("as 'sklejony apostrof dziala");
  h("as ' z odstepem");
  assert.equal(sent.length, 5);
  assert.equal(decodeTail(sent[0], 'powiedz do szarego dziarskiego czlowieka ').dec.text, 'tresc powiedzenia');
  assert.equal(decodeTail(sent[1], 'powiedz ').dec.text, 'hej wszystkim');
  assert.equal(decodeTail(sent[2], 'krzyknij ').dec.text, 'uwaga na polnoc');
  assert.equal(decodeTail(sent[3], "' ").dec.text, 'sklejony apostrof dziala');
  assert.equal(decodeTail(sent[4], "' ").dec.text, 'z odstepem');
});

test('ppowiedz i " przyslowek tylko przed do lub jako reszta mowy; pkrzyknij przyslowek', () => {
  const { deps, sent, printed } = makeDeps();
  const h = createAsAshHandler(deps);
  h('as ppowiedz wesolo do karczmarza czesc z przyslowkiem');
  h('as ppowiedz do karczmarza bez przyslowka');
  h('as "wesolo do karczmarza przez cudzyslow');
  h('as ppowiedz wesolo proba bez do');
  h('as ppowiedz spokojnie radosnie do karczmarza zly przyslowek');
  h('as pkrzyknij wesolo proba jeden');
  assert.equal(sent.length, 6);
  assert.equal(decodeTail(sent[0], 'ppowiedz wesolo do karczmarza ').dec.text, 'czesc z przyslowkiem');
  assert.equal(decodeTail(sent[1], 'ppowiedz do karczmarza ').dec.text, 'bez przyslowka');
  assert.equal(decodeTail(sent[2], '" wesolo do karczmarza ').dec.text, 'przez cudzyslow');
  assert.equal(decodeTail(sent[3], 'ppowiedz wesolo ').dec.text, 'proba bez do');
  assert.equal(decodeTail(sent[4], 'ppowiedz spokojnie ').dec.text, 'radosnie do karczmarza zly przyslowek');
  assert.equal(decodeTail(sent[5], 'pkrzyknij wesolo ').dec.text, 'proba jeden');
  assert.equal(printed.length, 0);

  assert.equal(h('as pkrzyknij wesolo'), true);
  assert.equal(h('as pkrzyknij'), true);
  assert.equal(sent.length, 6);
});

test('limity bajtowe i brak hasla odmawiaja katalogowymi tekstami zanim pobiora klucz', () => {
  const { deps, sent, printed, keyCalls } = makeDeps();
  const h = createAsAshHandler(deps);
  h(`as powiedz ${'a'.repeat(1241)}`);
  assert.equal(sent.length, 1);
  h(`as powiedz ${'a'.repeat(1242)}`);
  assert.equal(sent.length, 1);
  assert.equal(printed[0], engine.translate('error.overLimit', { mode: 'jawny', max: 1241, actual: 1242 }, 'pl'));
  h(`ash powiedz ${'a'.repeat(1215)}`);
  assert.equal(sent.length, 1);
  assert.equal(printed[1], engine.translate('error.overLimit', { mode: 'haslowy', max: 1214, actual: 1215 }, 'pl'));
  assert.equal(keyCalls(), 0);

  const noPass = makeDeps({ hasPassphrase: () => false });
  assert.equal(createAsAshHandler(noPass.deps)('ash szepnij karczmarzowi tajne'), true);
  assert.equal(noPass.sent.length, 0);
  assert.equal(noPass.printed[0], engine.translate('error.keyedNeedsPassphrase', {}, 'pl'));
  assert.equal(noPass.keyCalls(), 0);
});

test('keyed ash roundtrip z kluczem i wybranym dialektem, nieznany nosnik i separator w tresci', () => {
  const key = new Uint8Array(32).fill(42);
  const { deps, sent, printed } = makeDeps({ getDialectId: () => 3, key });
  const h = createAsAshHandler(deps);
  h('ash szepnij karczmarzowi sekretna wiadomosc z polskimi ąęść');
  assert.equal(sent.length, 1);
  const wire = sent[0].slice('szepnij karczmarzowi '.length);
  const dec = codec.decodePayload(wire, { key, defaultDialectId: 3 });
  assert.equal(dec.text, 'sekretna wiadomosc z polskimi ąęść');
  assert.equal(dec.dialectId, 3);

  h('as teleportuj cos tam');
  assert.equal(sent.length, 1);
  assert.equal(printed[0], engine.translate('error.unknownCarrier', { token: 'teleportuj', valid: profile.carrierCommands.join(' ') }, 'pl'));

  const dSep = decideSend('szepnij ob_102 tresc; druga czesc #hasz', 'open', deps);
  assert.equal(dSep.kind, 'game');
  assert.ok(!/[;#]/.test(dSep.wire));
  assert.equal(decodeTail(dSep.command, 'szepnij ob_102 ', { key }).dec.text, 'tresc; druga czesc #hasz');
});

test('getObjects rzucajace wyjatkiem nie psuje mowy bez odbiorcy ani szepnij pojedynczym slowem', () => {
  const { deps, sent } = makeDeps({ objectsThrow: true });
  const h = createAsAshHandler(deps);
  h('as powiedz nadal dziala');
  h('as szepnij karczmarzowi i to dziala');
  assert.equal(sent.length, 2);
  assert.equal(decodeTail(sent[1], 'szepnij karczmarzowi ').dec.text, 'i to dziala');
});

test('separatory ; i # w odbiorcy lub przyslowku sa odmawiane lokalnie bez wywolania klucza', () => {
  const { deps, sent, printed, keyCalls } = makeDeps();
  for (const args of [
    'szepnij karcz;powiedz tresc',
    'powiedz do karcz;krzyknij tresc',
    "' do karcz;krzyknij tresc",
    'szepnij karcz#taj tresc',
    'powiedz do karcz#taj tresc',
  ]) {
    assert.deepEqual(decideSend(args, 'open', deps), { kind: 'refuse', message: TARGET_REFUSAL_MSG });
  }
  for (const args of ['ppowiedz wes;olo do karczmarza tresc', 'pkrzyknij wes#olo tresc', '"wes#olo do karczmarza tresc']) {
    const d = decideSend(args, 'open', deps);
    assert.equal(d.kind, 'game', args);
    assert.equal(d.adverb, null);
    assert.equal(d.recipient, null);
  }
  assert.equal(keyCalls(), 0, 'open mode never fetches key');
  for (const c of ['as szepnij karcz;krzyknij tresc', 'as ppowiedz wes;olo do karczmarza tresc']) {
    assert.equal(createAsAshHandler(deps)(c), true);
  }
  assert.equal(sent.length, 1);
  assert.equal(keyCalls(), 0);
  assert.equal(printed.length, 1);
});

test('gole as/ash, puste i biale znaki daja NO_CONTENT_MSG', () => {
  const { deps, sent, printed, keyCalls } = makeDeps();
  const h = createAsAshHandler(deps);
  for (const mode of ['open', 'keyed']) {
    for (const args of ['', '   ']) {
      assert.deepEqual(decideSend(args, mode, deps), { kind: 'refuse', message: NO_CONTENT_MSG });
    }
  }
  for (const c of ['as', 'ash', 'as   ', 'ash\t']) assert.equal(h(c), true);
  assert.deepEqual(printed, [NO_CONTENT_MSG, NO_CONTENT_MSG, NO_CONTENT_MSG, NO_CONTENT_MSG]);
  assert.equal(sent.length, 0);
  assert.equal(keyCalls(), 0);
});

test('do case-insensitive na pozycjach 0 i 1 (nie trafia do mowy publicznej bez do)', () => {
  const { deps } = makeDeps();
  for (const [args, prefix] of [
    ['powiedz DO karczmarza tresc', 'powiedz do karczmarza '],
    ['powiedz Do karczmarza tresc', 'powiedz do karczmarza '],
    ["' DO karczmarza tresc", "' do karczmarza "],
  ]) {
    const d = decideSend(args, 'open', deps);
    assert.equal(d.kind, 'game', args);
    assert.equal(d.recipient, 'do karczmarza');
    assert.equal(decodeTail(d.command, prefix).dec.text, 'tresc');
  }
  for (const [args, prefix, adv, rec, body] of [
    ['ppowiedz DO karczmarza tresc', 'ppowiedz do karczmarza ', null, 'do karczmarza', 'tresc'],
    ['ppowiedz wesolo DO karczmarza tresc', 'ppowiedz wesolo do karczmarza ', 'wesolo', 'do karczmarza', 'tresc'],
    ['" wesolo Do karczmarza tresc', '" wesolo do karczmarza ', 'wesolo', 'do karczmarza', 'tresc'],
    ['ppowiedz Wesolo DO karczmarza tresc', 'ppowiedz ', null, null, 'Wesolo DO karczmarza tresc'],
    ['" Wesolo Do karczmarza tresc', '" ', null, null, 'Wesolo Do karczmarza tresc'],
  ]) {
    const d = decideSend(args, 'open', deps);
    assert.equal(d.kind, 'game', args);
    assert.equal(d.adverb, adv, args);
    assert.equal(d.recipient, rec, args);
    assert.equal(d.text, body, args);
    assert.equal(decodeTail(d.command, prefix).dec.text, body);
  }
});

test('handler reaguje na false z sendQuiet komunikatem bledu wysylki i nigdy nie rzuca', () => {
  const f = makeDeps({ sendReturnsFalse: true });
  assert.equal(createAsAshHandler(f.deps)('as powiedz proba'), true);
  assert.deepEqual(f.printed, ['Nie udało się wysłać zakodowanej wypowiedzi.']);
  assert.equal(f.sent.length, 0);

  const t = makeDeps({ sendThrows: true });
  assert.equal(createAsAshHandler(t.deps)('as powiedz proba'), true);
  assert.deepEqual(t.printed, ['Nie udało się wysłać zakodowanej wypowiedzi.']);

  const inner = makeDeps();
  inner.deps.hasPassphrase = () => { throw new Error('internal'); };
  assert.equal(createAsAshHandler(inner.deps)('as powiedz proba'), true);
  assert.deepEqual(inner.printed, ['Błąd wysyłki ArkSylab — nic nie wysłano.']);

  const throwingGet = makeDeps();
  throwingGet.deps.getOdmianaForms = () => { throw new Error('boom'); };
  assert.equal(createAsAshHandler(throwingGet.deps)('as szepnij szaremu tresc'), true);
});

test('rdzenie w www: wielowyrazowy odmieniony opis z desc dobierany synchronicznie na zimnym cache bez zapytan odmien', () => {
  const objects = [
    { num: 1, desc: 'Andrzej' },
    { num: 2, desc: 'wielkouchy cichy elf' },
    { num: 3, desc: 'stary karczmarz' },
    { num: 4, desc: 'stary zbrojmistrz' },
  ];
  const { deps, sent } = makeDeps({ objects, getOdmianaForms: () => undefined });

  const b = decideSend('szepnij wielkouchemu cichemu elfowi halo swiat', 'open', deps);
  assert.equal(b.kind, 'game');
  assert.equal(b.recipient, 'wielkouchemu cichemu elfowi');
  assert.equal(b.text, 'halo swiat');

  const c = decideSend('powiedz do wielkouchego cichego elfa halo', 'open', deps);
  assert.equal(c.kind, 'game');
  assert.equal(c.recipient, 'do wielkouchego cichego elfa');
  assert.equal(c.text, 'halo');

  const d = decideSend('ppowiedz wesolo do wielkouchego cichego elfa halo', 'open', deps);
  assert.equal(d.kind, 'game');
  assert.equal(d.adverb, 'wesolo');
  assert.equal(d.recipient, 'do wielkouchego cichego elfa');

  const spaced = decideSend('szepnij Wielkouchemu  cichemu Elfowi   halo swiat', 'open', deps);
  assert.equal(spaced.recipient, 'Wielkouchemu cichemu Elfowi');
  assert.equal(spaced.text, 'halo swiat');

  const twoStar = decideSend('szepnij staremu karczmarzowi halo', 'open', deps);
  assert.equal(twoStar.recipient, 'staremu karczmarzowi');
  assert.equal(twoStar.text, 'halo');
  assert.equal(sent.length, 0, 'decideSend niczego nie wysyla na serwer');
});

test('rdzenie w www: warunek niepustej tresci, slowa funkcyjne, identyczne opisy i brak odczytu shortcut/avatar', () => {
  const objects = [
    { num: 1, desc: 'szary karczmarz' },
    { num: 2, desc: 'szary karczmarz' },
    { num: 3, desc: 'cichy elf z lasu', get shortcut() { throw new Error('shortcut nie moze byc czytane'); } },
    { num: 900, desc: 'wlasna postac', avatar: true },
  ];
  const { deps } = makeDeps({ objects, getOdmianaForms: () => undefined });

  const dup = decideSend('szepnij szaremu karczmarzowi halo', 'open', deps);
  assert.equal(dup.recipient, 'szaremu karczmarzowi');
  assert.equal(dup.text, 'halo');

  const longN = decideSend('szepnij cichemu elfowi z lasu halo', 'open', deps);
  assert.equal(longN.recipient, 'cichemu elfowi z lasu');
  assert.equal(longN.text, 'halo');

  const coldDeps = makeDeps({ objects: [{ num: 9, desc: 'wielkouchy cichy elf' }], getOdmianaForms: () => undefined }).deps;
  for (const args of ['szepnij wielkouchy cichy elf', 'szepnij wielkouchemu']) {
    const shortNoContent = decideSend(args, 'open', coldDeps);
    assert.equal(shortNoContent.kind, 'refuse', args);
    assert.equal(shortNoContent.message, TARGET_REFUSAL_MSG);
  }

  // www: tylko ob_<numer> jest jawny, @ nie jest rozwijane w stem match
  const ob = decideSend('szepnij ob_2 wielkouchemu cichemu elfowi halo', 'open', deps);
  assert.equal(ob.recipient, 'ob_2');
  assert.equal(ob.text, 'wielkouchemu cichemu elfowi halo');
});
