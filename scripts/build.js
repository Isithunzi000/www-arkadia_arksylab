#!/usr/bin/env node
// Sklada dist/ do publikacji na GitHub Pages z najnowszego zipa w releases/
// i podpisanego przez AMO XPI (argv[2]). Modul ESM ("type": "module").
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(__dirname);
const RELEASES = path.join(ROOT, 'releases');
const DIST = path.join(ROOT, 'dist');
const PKG = 'arkadia_arksylab';
const PAGES_BASE = 'https://isithunzi000.github.io/www-arkadia_arksylab';
const ZIP_RE = new RegExp('^' + PKG + '_(\\d+)_(\\d+)_(\\d+)\\.zip$');

function parseVersion(filename) {
  const m = filename.match(ZIP_RE);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function unzipText(zipFile, entry) {
  return execFileSync('unzip', ['-p', path.join(RELEASES, zipFile), entry], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

// Deterministyczny ZIP bez kompresji (STORE) dla paczki Chrome:
// pliki w korzeniu archiwum (bez katalogu arka_arksylab/), stale daty 1980-01-01.
function buildStoreZip(files) {
  const sorted = [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const chunks = [];
  const centrals = [];
  let offset = 0;
  const DOS_TIME = 0;
  const DOS_DATE = (1 << 5) | 1; // 1980-01-01

  for (const f of sorted) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const crc = zlib.crc32(f.data) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6); // UTF-8 flag
    lh.writeUInt16LE(0, 8); // STORE
    lh.writeUInt16LE(DOS_TIME, 10);
    lh.writeUInt16LE(DOS_DATE, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(f.data.length, 18);
    lh.writeUInt32LE(f.data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE((3 << 8) | 20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(DOS_TIME, 12);
    ch.writeUInt16LE(DOS_DATE, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(f.data.length, 20);
    ch.writeUInt32LE(f.data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    ch.writeUInt32LE(offset, 42);

    chunks.push(lh, nameBuf, f.data);
    centrals.push(Buffer.concat([ch, nameBuf]));
    offset += lh.length + nameBuf.length + f.data.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(sorted.length, 8);
  eocd.writeUInt16LE(sorted.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, centralBuf, eocd]);
}

function makeChromeZip(releasesDir, zipName, prefix) {
  const zipPath = path.join(releasesDir, zipName);
  const listing = execFileSync('unzip', ['-Z1', zipPath], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const names = listing.split('\n').map((s) => s.trim()).filter((s) => s && !s.endsWith('/'));
  const files = [];
  for (const entry of names) {
    if (!entry.startsWith(prefix + '/')) continue;
    const rel = entry.slice(prefix.length + 1);
    if (!rel || rel.includes('..')) continue;
    const data = execFileSync('unzip', ['-p', zipPath, entry], { maxBuffer: 64 * 1024 * 1024 });
    files.push({ name: rel, data });
  }
  return buildStoreZip(files);
}

function main() {
  if (!fs.existsSync(RELEASES)) {
    throw new Error('brak katalogu releases/');
  }
  const allZips = fs.readdirSync(RELEASES).filter((f) => f.endsWith('.zip'));
  if (!allZips.length) {
    throw new Error('brak zipow w releases/ — pustego dist/ nie wolno publikowac');
  }
  const zips = [];
  for (const f of allZips) {
    if (!parseVersion(f)) {
      console.error('POMINIETY (nieparsowalna nazwa): ' + f);
    } else {
      zips.push(f);
    }
  }
  if (!zips.length) {
    throw new Error('zaden zip w releases/ nie ma parsowalnej wersji');
  }
  zips.sort((a, b) => {
    const pa = parseVersion(a), pb = parseVersion(b);
    for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pb[i] - pa[i];
    return 0;
  });

  const latestZip = zips[0];
  const vParts = parseVersion(latestZip);
  const version = vParts.join('.');

  const srcText = unzipText(latestZip, PKG + '/arksylab_shim.js');
  const mExt = srcText.match(/var EXT_VERSION\s*=\s*'([^']+)'/);
  const man = JSON.parse(unzipText(latestZip, PKG + '/manifest.json'));
  const extVer = mExt && mExt[1];
  if (extVer !== version || man.version !== version) {
    throw new Error('niespojnosc wersji w ' + latestZip +
      ': nazwa=' + version + ' EXT_VERSION=' + extVer + ' manifest=' + man.version);
  }
  console.log('Guard wersji OK: ' + version);

  const geckoId = man.browser_specific_settings && man.browser_specific_settings.gecko &&
    man.browser_specific_settings.gecko.id;
  if (!geckoId) throw new Error('brak browser_specific_settings.gecko.id w manifest.json');

  const signedXpiArg = process.argv[2];
  if (!signedXpiArg) {
    throw new Error('brak sciezki podpisanego XPI (argv[2]) — dist/ bez kanalu FF nie wolno publikowac');
  }
  const signedXpi = path.resolve(process.cwd(), signedXpiArg);
  if (!fs.existsSync(signedXpi) || !fs.statSync(signedXpi).isFile()) {
    throw new Error('podpisany XPI nie istnieje: ' + signedXpi);
  }

  // Wszystkie walidacje przeszly — budujemy swiezy dist/.
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  fs.copyFileSync(path.join(RELEASES, latestZip), path.join(DIST, latestZip));
  fs.copyFileSync(path.join(RELEASES, latestZip), path.join(DIST, PKG + '.zip'));

  const chromeZip = makeChromeZip(RELEASES, latestZip, PKG);
  const chromeVersioned = PKG + '_chrome_' + vParts.join('_') + '.zip';
  fs.writeFileSync(path.join(DIST, chromeVersioned), chromeZip);
  fs.writeFileSync(path.join(DIST, PKG + '_chrome.zip'), chromeZip);

  const xpiVersioned = PKG + '_' + vParts.join('_') + '.xpi';
  fs.copyFileSync(signedXpi, path.join(DIST, xpiVersioned));
  fs.copyFileSync(signedXpi, path.join(DIST, PKG + '.xpi'));
  const xpiHash = crypto.createHash('sha256').update(fs.readFileSync(signedXpi)).digest('hex');

  const updates = { addons: {} };
  updates.addons[geckoId] = {
    updates: [{
      version: version,
      update_link: PAGES_BASE + '/' + xpiVersioned,
      update_hash: 'sha256:' + xpiHash,
    }],
  };
  fs.writeFileSync(path.join(DIST, 'updates.json'), JSON.stringify(updates, null, 2) + '\n');

  const index = {
    built: new Date().toISOString(),
    version: version,
    zip: latestZip,
  };
  fs.writeFileSync(path.join(DIST, 'index.json'), JSON.stringify(index, null, 2) + '\n');

  console.log('Gotowe: ' + latestZip + ' + podpisany ' + xpiVersioned + ' -> dist/');
  fs.readdirSync(DIST).sort().forEach((f) => console.log('  dist/' + f));
}

try {
  main();
} catch (e) {
  console.error('BLAD: ' + (e && e.message ? e.message : String(e)));
  process.exit(1);
}
