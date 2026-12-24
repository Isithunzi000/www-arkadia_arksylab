import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { JSDOM } from 'jsdom';

const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..', 'src', 'arkadia_arksylab');
const loaderSrc = readFileSync(join(pkgDir, 'arksylab_loader.js'), 'utf8');
const shimSrc = readFileSync(join(pkgDir, 'arksylab_shim.js'), 'utf8');

function runInWindow(src, window) {
  window.eval(src);
}

test('loader wstrzykuje arksylab_main.js przez chrome.runtime.getURL i jest idempotentny', () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'outside-only', url: 'https://arkadia.rpg.pl/' });
  const { window } = dom;
  window.chrome = { runtime: { getURL: (p) => `chrome-extension://abcdefgh/${p}` } };
  runInWindow(loaderSrc, window);
  runInWindow(loaderSrc, window);
  const scripts = [...window.document.documentElement.querySelectorAll('script')];
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].type, 'module');
  assert.equal(scripts[0].src, 'chrome-extension://abcdefgh/arksylab_main.js');
  dom.window.close();
});

test('loader bez chrome.runtime nie rzuca i nic nie wstrzykuje', () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'outside-only', url: 'https://arkadia.rpg.pl/' });
  const { window } = dom;
  runInWindow(loaderSrc, window);
  assert.equal(window.document.querySelectorAll('script').length, 0);
  dom.window.close();
});

test('shim: naglowek wersji i daty zgodny z EXT_VERSION i EXT_DATE, idempotentny start', () => {
  const firstLine = shimSrc.split('\n')[0];
  const m = firstLine.match(/^\/\/ arkadia_arksylab v(\d+\.\d+\.\d+) \| (\d{2}-\d{2}-\d{4})$/);
  assert.ok(m, `niepoprawna linia naglowka: ${firstLine}`);
  const ver = shimSrc.match(/var EXT_VERSION = '([^']+)';/);
  const dt = shimSrc.match(/var EXT_DATE\s*= '([^']+)';/);
  assert.ok(ver && dt, 'brak EXT_VERSION lub EXT_DATE');
  assert.equal(ver[1], m[1]);
  assert.equal(dt[1], m[2]);
  assert.equal(ver[1], '1.0.10');

  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'outside-only', url: 'https://arkadia.rpg.pl/' });
  const { window } = dom;
  runInWindow(shimSrc, window);
  const keysAfterFirst = Object.keys(window).filter((k) => k.includes('arksylab'));
  runInWindow(shimSrc, window);
  const keysAfterSecond = Object.keys(window).filter((k) => k.includes('arksylab'));
  assert.deepEqual(keysAfterSecond, keysAfterFirst);
  assert.ok(keysAfterFirst.length > 0, 'shim powinien oznaczyc zaladowanie na window');
  dom.window.close();
});
