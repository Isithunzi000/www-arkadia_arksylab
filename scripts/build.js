#!/usr/bin/env node
// Sklada dist/ do publikacji na GitHub Pages z najnowszego zipa w releases/
// i podpisanego przez AMO XPI (argv[2]). Modul ESM ("type": "module").
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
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
