import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist']);
const SKIP_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.zip', '.gz', '.tgz',
  '.7z', '.pdf', '.wasm', '.woff', '.woff2', '.ttf', '.mp4', '.ogg', '.mp3',
]);
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const FORBIDDEN_WORD_SHA256 = new Set(["6e7d5a943a27db85a885797f805626416aeeefa1833c169c8d50507fee52a50e", "7fdcd571727a5b93ecb87baf25fd91b5ad0c3a20a8776e53488f7d6850631e84", "ae3c201f83a8d4d48c5121b257602ecf9eca92e41a99c2a0a27a05821ef70207"]);
const DEFAULT_RAW_SECRETS = [{"chars": [86, 118], "offset": 0, "length": 6, "sha256": "6e7d5a943a27db85a885797f805626416aeeefa1833c169c8d50507fee52a50e", "sha256Lower": "6e7d5a943a27db85a885797f805626416aeeefa1833c169c8d50507fee52a50e"}, {"chars": [90, 122], "offset": 0, "length": 5, "sha256": "7fdcd571727a5b93ecb87baf25fd91b5ad0c3a20a8776e53488f7d6850631e84", "sha256Lower": "bfb6b35d3dab1901486d2cefcb952b08cff4c8ffa2eedff05426a506949dc650"}, {"chars": [70, 102], "offset": 0, "length": 8, "sha256": "ae3c201f83a8d4d48c5121b257602ecf9eca92e41a99c2a0a27a05821ef70207", "sha256Lower": "d3a1fb359c0b453d1255aac0a19fe75a81f5c08edf10043784f423218a0f11b3"}, {"chars": [65, 97], "offset": 0, "length": 8, "sha256": "853b717bc3d7cd588cfc30b652cbc213e98802421f5c4c2f13f67a7023fdb003"}];

const TOKEN_RE = /\b(?:github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|ghs_[A-Za-z0-9]{20,}|ghr_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{20,})/;
const P_ROOTS = ['ku' + 'rw', 'pie' + 'rdol', 'sku' + 'rw', 'j' + 'eb', 'ch' + 'uj'];
const PROFANITY_RE = new RegExp('(?:' + P_ROOTS.join('|') + ')[\\p{L}]*', 'giu');

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function isTextBuffer(buf) {
  const probe = buf.subarray(0, Math.min(buf.length, 8192));
  for (let i = 0; i < probe.length; i++) {
    if (probe[i] === 0) return false;
  }
  return true;
}

function hasRawSecret(text, rules) {
  const n = text.length;
  for (const rule of rules) {
    const len = rule.length;
    if (n < len) continue;
    for (let i = 0; i <= n - len; i++) {
      const cc = text.charCodeAt(i + rule.offset);
      const codes = rule.chars || (rule.charCode !== undefined ? [rule.charCode] : []);
      if (!codes.includes(cc)) continue;
      const slice = text.slice(i, i + len);
      if (sha256(slice) === rule.sha256) return true;
      if (rule.sha256Lower && sha256(slice.toLowerCase()) === rule.sha256Lower) return true;
    }
  }
  return false;
}

export function scanDirectory(rootDir, opts = {}) {
  const root = path.resolve(rootDir);
  const wordHashes = new Set([...FORBIDDEN_WORD_SHA256, ...(opts.extraForbiddenWordSha256 || [])]);
  const rawRules = [...DEFAULT_RAW_SECRETS, ...(opts.extraRawSecrets || [])];
  const violations = [];
  let scannedFiles = 0;

  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      const full = path.join(dir, entry.name);
      const ext = path.extname(entry.name).toLowerCase();
      if (SKIP_EXT.has(ext)) continue;
      const stat = fs.statSync(full);
      if (stat.size > MAX_FILE_BYTES) continue;
      const buf = fs.readFileSync(full);
      if (!isTextBuffer(buf)) continue;
      const text = buf.toString('utf8');
      scannedFiles++;
      const rel = path.relative(root, full).split(path.sep).join('/');

      if (TOKEN_RE.test(text)) violations.push({ file: rel, kind: 'token' });

      PROFANITY_RE.lastIndex = 0;
      if (PROFANITY_RE.test(text)) violations.push({ file: rel, kind: 'profanity' });

      const tokens = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
      let hitWord = false;
      for (const t of tokens) {
        if (wordHashes.has(sha256(t))) { hitWord = true; break; }
      }
      if (hitWord || hasRawSecret(text, rawRules)) {
        violations.push({ file: rel, kind: 'sensitive' });
      }
    }
  };

  walk(root);
  return { scannedFiles, violations };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const target = process.argv[2] || '.';
  const result = scanDirectory(target);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.violations.length > 0 ? 1 : 0);
}
