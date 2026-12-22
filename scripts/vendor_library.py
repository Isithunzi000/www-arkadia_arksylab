#!/usr/bin/env python3
"""Fail-closed vendoring of the pinned arksylab-js release into vendor/."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import tarfile
import tempfile
import urllib.request

SHA256_RE = re.compile(r'^[0-9a-f]{64}$')
COMMIT_RE = re.compile(r'^[0-9a-f]{40}$')


def fail(message):
    raise ValueError(message)


def load_pin(pin_path):
    data = json.loads(Path(pin_path).read_text(encoding='utf-8'))
    if data.get('schemaVersion') != 1:
        fail('unsupported schemaVersion (expected 1)')
    lib = data.get('library') or {}
    for field in ('repo', 'tag', 'commit', 'tarball', 'tarballSha256'):
        if not isinstance(lib.get(field), str) or not lib[field]:
            fail(f'library.{field} must be a non-empty string')
    if not COMMIT_RE.match(lib['commit']):
        fail('library.commit must be a 40-character lowercase hex sha')
    if not SHA256_RE.match(lib['tarballSha256']):
        fail('library.tarballSha256 must be a 64-character lowercase hex sha')
    files = data.get('files')
    if not isinstance(files, dict) or not files:
        fail('files must be a non-empty object')
    for key, entry in files.items():
        p = Path(key)
        if not key.startswith('vendor/') or not key.endswith('.js') or p.is_absolute() or '..' in p.parts or '\\' in key:
            fail(f'invalid vendor path (path traversal rejected): {key}')
        source = entry.get('source')
        if not isinstance(source, str) or not source or source.startswith('/') or '..' in Path(source).parts:
            fail(f'invalid source path: {source}')
        h = entry.get('sha256')
        if not isinstance(h, str) or not SHA256_RE.match(h):
            fail(f'invalid member sha256 for {key}')
    return data


def read_tarball_bytes(lib, tarball_arg):
    local = tarball_arg or os.environ.get('VENDOR_TARBALL_PATH')
    if local:
        return Path(local).read_bytes()
    req = urllib.request.Request(lib['tarball'], headers={'User-Agent': 'arksylab-vendor-script'})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def collect_members(pin_data, tar_bytes):
    tar_sha = hashlib.sha256(tar_bytes).hexdigest()
    expected_tar = pin_data['library']['tarballSha256']
    if tar_sha != expected_tar:
        fail(f'tarball sha256 mismatch: got {tar_sha}, expected {expected_tar}')
    out = {}
    with tarfile.open(fileobj=io.BytesIO(tar_bytes), mode='r:gz') as tf:
        all_names = tf.getnames()
        tops = {n.split('/', 1)[0] for n in all_names if '/' in n and not n.startswith('/') and '..' not in n.split('/')}
        root_prefix = next(iter(tops)) + '/' if len(tops) == 1 else ''
        for key, entry in pin_data['files'].items():
            src = entry['source']
            member = None
            for cand in (src, root_prefix + src):
                try:
                    member = tf.getmember(cand)
                    break
                except KeyError:
                    continue
            if member is None:
                fail(f'missing member in tarball: {src}')
            if not member.isfile() or member.issym() or member.islnk():
                fail(f'member is not a regular file: {src}')
            extracted = tf.extractfile(member)
            raw = extracted.read() if extracted is not None else b''
            got = hashlib.sha256(raw).hexdigest()
            if got != entry['sha256']:
                fail(f'member sha256 mismatch for {key}: got {got}, expected {entry["sha256"]}')
            out[key] = raw
    return out


def resolve_dest(args):
    if args.dest:
        return Path(args.dest).resolve()
    return Path(args.pin).resolve().parent


def check_vendor_tree(pin_data, dest):
    base = Path(dest).resolve()
    vdir = base / 'vendor'
    expected_keys = set(pin_data['files'].keys())
    for key, entry in pin_data['files'].items():
        p = base / key
        if not p.is_file() or p.is_symlink():
            fail(f'missing vendored file: {key}')
        got = hashlib.sha256(p.read_bytes()).hexdigest()
        if got != entry['sha256']:
            fail(f'vendored file sha256 mismatch: {key}')
    found = set()
    if vdir.exists():
        if vdir.is_symlink():
            fail('vendor directory must not be a symlink')
        for p in vdir.rglob('*'):
            if p.is_symlink():
                fail('symlink found in vendor tree')
            if p.is_file() and p.name.endswith('.js'):
                found.add(p.relative_to(base).as_posix())
    extra = sorted(found - expected_keys)
    missing = sorted(expected_keys - found)
    if extra:
        fail('stale extra .js files in vendor: ' + ', '.join(extra))
    if missing:
        fail('missing expected .js files in vendor: ' + ', '.join(missing))


def atomic_write(path, raw):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix='.vendor-tmp-')
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(raw)
            f.flush()
        os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def clean_stale(dest, expected_keys):
    base = Path(dest).resolve()
    vdir = base / 'vendor'
    removed = 0
    if not vdir.exists():
        return removed
    for p in sorted(vdir.rglob('*.js'), reverse=True):
        rel = p.relative_to(base).as_posix()
        if rel not in expected_keys and p.is_file():
            p.unlink()
            removed += 1
    dirs = [d for d in vdir.rglob('*') if d.is_dir() and not d.is_symlink()]
    for d in sorted(dirs, key=lambda x: len(x.parts), reverse=True):
        try:
            d.rmdir()
        except OSError:
            pass
    return removed


def main(argv=None):
    parser = argparse.ArgumentParser(description='Vendor pinned arksylab-js files')
    default_root = Path(__file__).resolve().parent.parent
    parser.add_argument('--pin', default=str(default_root / 'LIBRARY-PIN.json'))
    parser.add_argument('--dest', default=None, help='Directory under which vendor/ lives (default: pin directory)')
    parser.add_argument('--tarball', default=None, help='Local .tar.gz path (offline); also VENDOR_TARBALL_PATH env')
    parser.add_argument('--verify-only', action='store_true', help='Offline verification of committed vendor/ files only')
    args = parser.parse_args(argv)
    try:
        pin_data = load_pin(args.pin)
        dest = resolve_dest(args)
        if args.verify_only:
            check_vendor_tree(pin_data, dest)
            print(json.dumps({'verified': len(pin_data['files']), 'dest': str(dest)}))
            return 0
        tar_bytes = read_tarball_bytes(pin_data['library'], args.tarball)
        contents = collect_members(pin_data, tar_bytes)
        for key, raw in contents.items():
            atomic_write(dest / key, raw)
        removed = clean_stale(dest, set(contents.keys()))
        check_vendor_tree(pin_data, dest)
        print(json.dumps({'written': len(contents), 'removedStale': removed, 'dest': str(dest)}))
        return 0
    except Exception as exc:
        print(f'vendor_library: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
