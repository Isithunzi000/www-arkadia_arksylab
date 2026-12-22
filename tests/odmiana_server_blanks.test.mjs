import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOdmianaLearner, createOdmianaCache, ODM_CASE_NAMES } from '../src/arkadia_arksylab/odmianaCache.js';

function makeClock() {
  let now = 0;
  let seq = 1;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const id = seq++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    tick(ms) {
      const target = now + ms;
      while (true) {
        let nextId = null;
        let nextAt = Infinity;
        for (const [id, t] of timers) {
          if (t.at <= target && t.at < nextAt) { nextAt = t.at; nextId = id; }
        }
        if (nextId === null) break;
        const t = timers.get(nextId);
        timers.delete(nextId);
        now = t.at;
        t.fn();
      }
      now = target;
    },
  };
}

const HEADER = 'Opis pokoju odmienia sie nastepujaco:';

function serverReply(key) {
  const byCase = {
    Mianownik: 'karczmarz stary',
    Dopelniacz: 'karczmarza starego',
    Celownik: 'karczmarzowi staremu',
    Biernik: 'karczmarza starego',
    Narzednik: 'karczmarzem starym',
    Miejscownik: 'karczmarzu starym',
  };
  const lines = [HEADER, ''];
  for (const c of ODM_CASE_NAMES) {
    lines.push(c + ': ' + byCase[c] + (c === 'Miejscownik' ? '.' : ','));
  }
  lines.push('');
  lines.push('Rozpoznawane nazwy: karczmarz, barman i miejscowy.');
  return lines;
}

test('learner: realny format serwera z liniami pustymi nie przerywa bloku i zapisuje cala tabele z keywords', () => {
  const clock = makeClock();
  const cache = createOdmianaCache(100);
  const pending = [];
  const learner = createOdmianaLearner({
    cache,
    clock,
    minSendIntervalMs: 1100,
    timeoutMs: 3000,
    maxAttempts: 2,
    sendQuiet: (cmd) => { pending.push(cmd); return true; },
  });

  learner.enqueueDescriptions(['karczmarz stary', 'drugi opis']);

  // Petla symulujaca serwer: po 120 ms od wysylki serwer odsyla pelna odpowiedz z 2 pustymi liniami
  const verdictsByLine = [];
  let steps = 0;
  while (steps < 100) {
    steps++;
    clock.tick(20);
    if (pending.length > 0) {
      const cmd = pending.shift();
      const key = cmd.slice('odmien '.length);
      for (const line of serverReply(key)) {
        const v = learner.handleLine(line);
        verdictsByLine.push({ line, v });
      }
    }
    if (learner.activeCount === 0 && pending.length === 0) break;
  }
  clock.tick(5000);

  for (const key of ['karczmarz stary', 'drugi opis']) {
    const forms = learner.getOdmianaForms(key);
    assert.ok(forms, 'brak wpisu w cache dla klucza ' + key);
    assert.equal(forms.cases.Celownik, 'karczmarzowi staremu');
    assert.equal(forms.cases.Miejscownik, 'karczmarzu starym');
    assert.ok(Array.isArray(forms.keywords) && forms.keywords.length === 3, 'keywords niekompletne: ' + JSON.stringify(forms.keywords));
  }

  const nonBlank = verdictsByLine.filter((x) => x.line.trim() !== '');
  assert.ok(nonBlank.length > 0);
  for (const { line, v } of nonBlank) {
    assert.equal(v, 'eat', 'linia tabeli powinna byc schowana: ' + line);
  }
  learner.destroy();
});

test('learner: biale spacje wewnatrz bloku nie przerywaja fazy, a obca NIEPUSTA linia nadal bezpiecznie przerywa', () => {
  const clock = makeClock();
  const cache = createOdmianaCache(100);
  const pending = [];
  const learner = createOdmianaLearner({
    cache,
    clock,
    minSendIntervalMs: 0,
    timeoutMs: 3000,
    maxAttempts: 2,
    sendQuiet: (cmd) => { pending.push(cmd); return true; },
  });

  learner.enqueueDescriptions(['karczmarz stary']);
  clock.tick(10);
  assert.equal(pending.length, 1);

  assert.equal(learner.handleLine(HEADER), 'eat');
  assert.equal(learner.handleLine('   '), 'pass');
  assert.equal(learner.handleLine('Mianownik: karczmarz stary,'), 'eat');
  assert.equal(learner.handleLine(''), 'pass');
  // Teraz obca niepusta linia w trakcie oczekiwania na Dopelniacz MUSI przerwac okno i przejsc ('pass')
  assert.equal(learner.handleLine('Ktos inny powiedzial cos obcego'), 'pass');
  assert.equal(learner.getOdmianaForms('karczmarz stary'), undefined, 'po przerwaniu obca linia nie moze zostawic niepelnego wpisu jako kompletnego');
  learner.destroy();
});
