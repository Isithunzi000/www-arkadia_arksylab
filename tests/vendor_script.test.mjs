import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts/vendor_library.py');
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

const REL_SOURCES = [
  'commands.js', 'crypto.js', 'detect.js', 'dialects-data.js', 'frame.js',
  'index.js', 'messages.js', 'sendcheck.js', 'syllables.js', 'width.js',
  'profile/arkadia.js', 'profile/generic.js',
];

function makeWorkspace(t, { omit = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arksylab-vend-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const members = [];
  const files = {};
  for (const rel of REL_SOURCES) {
    const content = `// synthetic ${rel}\nexport const v = ${JSON.stringify(rel)};\n`;
    const source = `packages/arksylab-js/src/${rel}`;
    if (!omit.includes(rel)) members.push({ name: source, content });
    const key = `vendor/${rel}`;
    files[key] = { source, package: 'arksylab-js', sha256: sha256(Buffer.from(content)) };
  }

  const tarPath = path.join(dir, 'core.tar.gz');
  const pyMake = [
    'import sys, json, tarfile, io',
    'tar_path = sys.argv[1]',
    'members = json.loads(sys.argv[2])',
    'with tarfile.open(tar_path, "w:gz") as tf:',
    '    for m in members:',
    '        data = m["content"].encode("utf-8")',
    '        info = tarfile.TarInfo(m["name"])',
    '        info.size = len(data)',
    '        tf.addfile(info, io.BytesIO(data))',
  ].join('\n');
  const mk = spawnSync('python3', ['-c', pyMake, tarPath, JSON.stringify(members)], { encoding: 'utf8' });
  assert.equal(mk.status, 0, mk.stderr);

  const tarSha = sha256(fs.readFileSync(tarPath));
  const pinPath = path.join(dir, 'LIBRARY-PIN.json');
  const pin = {
    schemaVersion: 1,
    library: {
      name: 'arksylab-js', repo: 'Isithunzi000/arksylab-js', tag: 'v1.1.2',
      commit: 'a555a07da85e37c78e2a44d47da03f8906f19baa',
      tarball: 'https://codeload.github.com/Isithunzi000/arksylab-js/tar.gz/refs/tags/v1.1.2',
      tarballSha256: tarSha,
    },
    files,
  };
  fs.writeFileSync(pinPath, JSON.stringify(pin, null, 2));
  return { dir, pinPath, tarPath, pin, dest: path.join(dir, 'dest') };
}

function runScript(args, opts = {}) {
  return spawnSync('python3', [script, ...args], { encoding: 'utf8', timeout: 60000, ...opts });
}

test('script module imports without side effects, exposes main() and leaves no pycache', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arksylab-imp-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const copy = path.join(tmp, 'vendor_library.py');
  fs.copyFileSync(script, copy);
  const code = [
    'import sys, importlib.util',
    'sys.dont_write_bytecode = True',
    `spec = importlib.util.spec_from_file_location("vendor_lib", ${JSON.stringify(copy)})`,
    'm = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(m)',
    'assert callable(m.main)',
  ].join('\n');
  const r = spawnSync('python3', ['-B', '-c', code], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(tmp), ['vendor_library.py']);
});

test('good tarball writes all 12 files atomically and idempotently, also via env path', t => {
  const ws = makeWorkspace(t);
  const r1 = runScript(['--pin', ws.pinPath, '--dest', ws.dest, '--tarball', ws.tarPath]);
  assert.equal(r1.status, 0, r1.stderr);
  for (const [key, entry] of Object.entries(ws.pin.files)) {
    const raw = fs.readFileSync(path.join(ws.dest, key));
    assert.equal(sha256(raw), entry.sha256, key);
  }
  const snapshot1 = JSON.stringify(Object.entries(ws.pin.files).map(([k]) =>
    fs.readFileSync(path.join(ws.dest, k)).toString('hex')));
  const r2 = runScript(['--pin', ws.pinPath, '--dest', ws.dest], { env: { ...process.env, VENDOR_TARBALL_PATH: ws.tarPath } });
  assert.equal(r2.status, 0, r2.stderr);
  const snapshot2 = JSON.stringify(Object.entries(ws.pin.files).map(([k]) =>
    fs.readFileSync(path.join(ws.dest, k)).toString('hex')));
  assert.equal(snapshot2, snapshot1);
  const v = runScript(['--pin', ws.pinPath, '--dest', ws.dest, '--verify-only']);
  assert.equal(v.status, 0, v.stderr);
});

test('tampered member hash fails closed without overwriting existing files', t => {
  const ws = makeWorkspace(t);
  assert.equal(runScript(['--pin', ws.pinPath, '--dest', ws.dest, '--tarball', ws.tarPath]).status, 0);
  const targetKey = 'vendor/frame.js';
  const before = fs.readFileSync(path.join(ws.dest, targetKey));
  ws.pin.files[targetKey].sha256 = '0'.repeat(64);
  fs.writeFileSync(ws.pinPath, JSON.stringify(ws.pin, null, 2));
  const r = runScript(['--pin', ws.pinPath, '--dest', ws.dest, '--tarball', ws.tarPath]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /member sha256 mismatch/i);
  assert.deepEqual(fs.readFileSync(path.join(ws.dest, targetKey)), before);

  const ws2 = makeWorkspace(t);
  ws2.pin.files[targetKey].sha256 = 'f'.repeat(64);
  fs.writeFileSync(ws2.pinPath, JSON.stringify(ws2.pin, null, 2));
  const r2 = runScript(['--pin', ws2.pinPath, '--dest', ws2.dest, '--tarball', ws2.tarPath]);
  assert.notEqual(r2.status, 0);
  assert.equal(fs.existsSync(path.join(ws2.dest, 'vendor')), false, 'empty destination must not get partial vendor writes');
});

test('wrong tarball hash or missing member fails without writing anything', t => {
  const ws = makeWorkspace(t);
  assert.equal(runScript(['--pin', ws.pinPath, '--dest', path.join(ws.dir, 'base-ok'), '--tarball', ws.tarPath]).status, 0, 'baseline positive run must succeed');
  ws.pin.library.tarballSha256 = '1'.repeat(64);
  fs.writeFileSync(ws.pinPath, JSON.stringify(ws.pin, null, 2));
  const rBadTar = runScript(['--pin', ws.pinPath, '--dest', ws.dest, '--tarball', ws.tarPath]);
  assert.notEqual(rBadTar.status, 0);
  assert.match(rBadTar.stderr, /tarball sha256 mismatch/i);
  assert.equal(fs.existsSync(path.join(ws.dest, 'vendor')), false);

  const wsMiss = makeWorkspace(t, { omit: ['profile/generic.js'] });
  const rMiss = runScript(['--pin', wsMiss.pinPath, '--dest', wsMiss.dest, '--tarball', wsMiss.tarPath]);
  assert.notEqual(rMiss.status, 0);
  assert.match(rMiss.stderr, /missing member/i);
  assert.equal(fs.existsSync(path.join(wsMiss.dest, 'vendor')), false);
});

test('stale .js inside vendor cleaned on write, kept untouched by verify-only, files outside vendor safe', t => {
  const ws = makeWorkspace(t);
  assert.equal(runScript(['--pin', ws.pinPath, '--dest', ws.dest, '--tarball', ws.tarPath]).status, 0);
  fs.writeFileSync(path.join(ws.dest, 'vendor', 'stale.js'), 'stale');
  fs.writeFileSync(path.join(ws.dest, 'KEEP.txt'), 'outside vendor');
  fs.mkdirSync(path.join(ws.dest, 'src'), { recursive: true });
  fs.writeFileSync(path.join(ws.dest, 'src', 'keep.ts'), 'export const a = 1;');

  const v = runScript(['--pin', ws.pinPath, '--dest', ws.dest, '--verify-only']);
  assert.notEqual(v.status, 0, 'verify-only must reject extra stale .js in vendor');
  assert.equal(fs.existsSync(path.join(ws.dest, 'vendor', 'stale.js')), true);

  assert.equal(runScript(['--pin', ws.pinPath, '--dest', ws.dest, '--tarball', ws.tarPath]).status, 0);
  assert.equal(fs.existsSync(path.join(ws.dest, 'vendor', 'stale.js')), false);
  assert.equal(fs.readFileSync(path.join(ws.dest, 'KEEP.txt'), 'utf8'), 'outside vendor');
  assert.equal(fs.readFileSync(path.join(ws.dest, 'src', 'keep.ts'), 'utf8'), 'export const a = 1;');
});

test('path traversal keys in pin are rejected', t => {
  const ws = makeWorkspace(t);
  assert.equal(runScript(['--pin', ws.pinPath, '--dest', path.join(ws.dir, 'base-ok'), '--tarball', ws.tarPath]).status, 0, 'baseline positive run must succeed');
  ws.pin.files['vendor/../evil.js'] = { source: 'packages/arksylab-js/src/commands.js', sha256: 'a'.repeat(64) };
  fs.writeFileSync(ws.pinPath, JSON.stringify(ws.pin, null, 2));
  const r = runScript(['--pin', ws.pinPath, '--dest', ws.dest, '--tarball', ws.tarPath]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /invalid vendor path|traversal/i);
  assert.equal(fs.existsSync(path.join(ws.dest, 'evil.js')), false);
});
