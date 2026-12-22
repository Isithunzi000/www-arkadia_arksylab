import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
export const PKG = 'arkadia_arksylab';
export const GECKO_ID = PKG + '@isithunzi000';
export const PAGES_BASE = 'https://isithunzi000.github.io/www-arkadia_arksylab';

export function makeRoot(prefix = 'arksylab-rel-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function copyScripts(root, names) {
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  for (const n of names) {
    fs.copyFileSync(path.join(REPO, 'scripts', n), path.join(root, 'scripts', n));
  }
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ type: 'module' }) + '\n');
}

export function writePkgSource(srcRoot, version) {
  const pkgDir = path.join(srcRoot, PKG);
  fs.cpSync(path.join(REPO, 'src', PKG), pkgDir, { recursive: true });
  const shimP = path.join(pkgDir, 'arksylab_shim.js');
  let shim = fs.readFileSync(shimP, 'utf8');
  shim = shim
    .replace(/var EXT_VERSION = '[^']+';/, `var EXT_VERSION = '${version}';`)
    .replace(/^\/\/ arkadia_arksylab v[\d.]+ \| \d{2}-\d{2}-\d{4}$/m,
      `// arkadia_arksylab v${version} | 01-01-2020`);
  fs.writeFileSync(shimP, shim);
  const manP = path.join(pkgDir, 'manifest.json');
  const man = JSON.parse(fs.readFileSync(manP, 'utf8'));
  man.version = version;
  fs.writeFileSync(manP, JSON.stringify(man, null, 2) + '\n');
  return pkgDir;
}

export function runPy(args) {
  const r = spawnSync('python3', args, { encoding: 'utf8' });
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

export function runNode(args, cwd) {
  const r = spawnSync('node', args, { encoding: 'utf8', cwd });
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

export function makeReleaseZipInFixture(root, version, srcLayout = 'src') {
  copyScripts(root, ['make_release_zip.py']);
  const srcRoot = path.join(root, srcLayout);
  writePkgSource(srcRoot, version);
  const r = runPy([path.join(root, 'scripts', 'make_release_zip.py'), srcRoot, version]);
  if (r.status !== 0) throw new Error('make_release_zip failed: ' + r.stderr + r.stdout);
  return { zipPath: path.join(root, 'releases', `${PKG}_${version.replace(/\./g, '_')}.zip`), srcRoot, result: r };
}

export function patternMatches(pattern, relPath) {
  const patSegs = pattern.split('/');
  const pathSegs = relPath.split('/');
  if (patSegs.length !== pathSegs.length) return false;
  return patSegs.every((seg, i) => {
    if (seg === '*' || seg === '*.js') return true;
    return seg === pathSegs[i];
  });
}
