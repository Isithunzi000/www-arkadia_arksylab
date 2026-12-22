import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lint } from '../scripts/lint_commit_msg.mjs';

const BANNED = [
  'fala', 'red', 'green', 'hunt', 'lustro', 'interop', 'mirror', 'e2e',
  'dg', 'www', 'harness', 'spec',
];

test('accepts clean single-line ASCII messages without side effects', () => {
  assert.deepEqual(lint('docs: zapisz kontekst i plan wdrozenia'), []);
  assert.deepEqual(lint('test: dodaj sprawdzanie pinu biblioteki'), []);
  assert.deepEqual(lint('popraw licznik klucza w stanie postaci'), []);
  assert.equal(process.exitCode ?? 0, 0);
});

for (const word of BANNED) {
  test(`rejects banned whole word: ${word}`, () => {
    assert.ok(lint(`dodaj ${word} teraz`).length > 0, word);
    assert.ok(lint(`dodaj ${word.toUpperCase()} teraz`).length > 0, word.toUpperCase());
  });
  test(`allows substring containing but not whole word: ${word}`, () => {
    const sample = `dodaj prefiks${word}koncowka teraz`;
    assert.deepEqual(lint(sample), [], sample);
  });
}

test('rejects camelCase identifiers', () => {
  assert.ok(lint('popraw commandHooks w pluginie').length > 0);
  assert.ok(lint('popraw AnsiAwareBuffer w buforze').length > 0);
});

test('rejects non-ascii, newlines, tabs, length over 100, empty and fixup/squash', () => {
  assert.ok(lint('dodaj zażółć').length > 0);
  assert.ok(lint('pierwsza linia\ndruga linia').length > 0);
  assert.ok(lint('linia\ttab').length > 0);
  assert.ok(lint('a'.repeat(101)).length > 0);
  assert.deepEqual(lint('a'.repeat(100)), []);
  assert.ok(lint('').length > 0);
  assert.ok(lint('   ').length > 0);
  assert.ok(lint('fixup poprzedni').length > 0);
  assert.ok(lint('Squash commit').length > 0);
});
