// Commit message guard: ASCII only, single line, at most 100 chars,
// no banned whole words, no camelCase, no fixup/squash markers.
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BANNED_WORDS = [
  'fala', 'red', 'green', 'hunt', 'lustro', 'interop', 'mirror', 'e2e',
  'dg', 'www', 'harness', 'spec',
];

export function lint(message) {
  const problems = [];
  const text = typeof message === 'string' ? message.trim() : '';
  if (text.length === 0) problems.push('empty message');
  if (text.length > 100) problems.push(`too long: ${text.length} > 100`);
  if (/[^\x20-\x7e]/.test(text)) problems.push('non-ascii or control characters');
  const lower = text.toLowerCase();
  for (const word of BANNED_WORDS) {
    const re = new RegExp(`\\b${word}\\b`);
    if (re.test(lower)) problems.push(`banned word: ${word}`);
  }
  if (/[a-z][A-Z]/.test(text)) problems.push('camelCase detected');
  if (/\bfixup\b|\bsquash\b/i.test(text)) problems.push('fixup/squash marker');
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const arg = process.argv[2];
  let message;
  if (arg === '-') {
    message = readFileSync(0, 'utf8');
  } else if (arg && existsSync(arg) && statSync(arg).isFile()) {
    message = readFileSync(arg, 'utf8');
  } else if (arg) {
    message = process.argv.slice(2).join(' ');
  } else {
    console.error('usage: node scripts/lint_commit_msg.mjs <message-file | - | message...>');
    process.exit(2);
  }
  const problems = lint(message);
  if (problems.length > 0) {
    for (const p of problems) console.error(`lint: ${p}`);
    process.exit(1);
  }
}
