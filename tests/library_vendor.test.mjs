import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = path.join(root, 'src', 'arkadia_arksylab');
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

const EXPECTED_KEYS = [
  'vendor/commands.js',
  'vendor/crypto.js',
  'vendor/detect.js',
  'vendor/dialects-data.js',
  'vendor/frame.js',
  'vendor/index.js',
  'vendor/messages.js',
  'vendor/profile/arkadia-adverbs.js',
  'vendor/profile/arkadia.js',
  'vendor/profile/generic.js',
  'vendor/sendcheck.js',
  'vendor/speechparse.js',
  'vendor/syllables.js',
  'vendor/targetparse.js',
  'vendor/width.js',
];

function readPin() {
  return JSON.parse(fs.readFileSync(path.join(root, 'LIBRARY-PIN.json'), 'utf8'));
}

function listVendorJs(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && e.name.endsWith('.js')) {
        out.push(path.relative(path.join(pkgDir, 'vendor'), full).split(path.sep).join('/').replace(/^/, 'vendor/'));
      }
    }
  };
  walk(dir);
  return out.sort();
}

test('LIBRARY-PIN.json pins exact frozen v1.3.0 coordinates', () => {
  const pin = readPin();
  assert.equal(pin.schemaVersion, 1);
  assert.equal(pin.library.name, 'arksylab-js');
  assert.equal(pin.library.repo, 'Isithunzi000/arksylab-js');
  assert.equal(pin.library.tag, 'v1.3.0');
  assert.equal(pin.library.commit, '43d8e1ca8f8389f79d0568fc621c944ba6946368');
  assert.equal(pin.library.tarball, 'https://codeload.github.com/Isithunzi000/arksylab-js/tar.gz/refs/tags/v1.3.0');
  assert.equal(pin.library.tarballSha256, '095f5ae3b4d0fda2b99ccd9bc08059f98bce5640887b639333da96a8adf4de97');
});

test('pin contains exactly the 15 expected library .js files with member hashes', () => {
  const pin = readPin();
  assert.deepEqual(Object.keys(pin.files).sort(), EXPECTED_KEYS);
  for (const [key, entry] of Object.entries(pin.files)) {
    assert.ok(key.startsWith('vendor/') && !key.includes('..'));
    assert.match(entry.sha256, /^[0-9a-f]{64}$/);
    assert.ok(entry.source.startsWith('packages/arksylab-js/src/'), entry.source);
  }
});

test('vendored files in src/arkadia_arksylab/vendor match sha256 and exact file set', () => {
  const pin = readPin();
  for (const [key, entry] of Object.entries(pin.files)) {
    const raw = fs.readFileSync(path.join(pkgDir, key));
    assert.equal(sha256(raw), entry.sha256, key);
  }
  assert.deepEqual(listVendorJs(path.join(pkgDir, 'vendor')), EXPECTED_KEYS);
});

test('vendor_library.py --verify-only --dest src/arkadia_arksylab passes offline', () => {
  const r = spawnSync('python3', [path.join(root, 'scripts/vendor_library.py'), '--verify-only', '--dest', pkgDir], {
    cwd: root, encoding: 'utf8', timeout: 60000,
  });
  assert.equal(r.status, 0, `stdout=${r.stdout}\nstderr=${r.stderr}`);
});
