#!/usr/bin/env python3
"""Deterministyczny zip wydania rozszerzenia arkadia_arksylab.

Wejscie: <katalog_zrodlowy>/arkadia_arksylab/... (w repo: src/).
Wyjscie: releases/arkadia_arksylab_<X_Y_Z>.zip — WYLACZNIE zip (wejscie podpisu
AMO i paczka Chrome). Plik .xpi tworzy wylacznie podpis AMO i job sync-xpi.

Wartosci stale: data wpisow 1980-01-01, STORED, sortowane sciezki, stale
atrybuty Unix, create_system=3. Istniejacy plik docelowy NIGDY nie jest
nadpisywany (nowa wersja = nowy numer). Wymaga zgodnosci wersji z argumentem:
manifest.version == EXT_VERSION w arksylab_shim.js == <wersja>.
"""
import hashlib
import json
import os
import re
import sys
import zipfile

PKG = "arkadia_arksylab"
REQUIRED = [
    "manifest.json",
    "arksylab_loader.js",
    "arksylab_shim.js",
    "engine.js",
    "state.js",
    "send.js",
    "receive.js",
    "odmianaCache.js",
    "commands.js",
    "widthController.js",
    "dialectAuto.js",
    "colorsPopup.js",
    "arksylab_main.js",
    "THIRD-PARTY-NOTICES.md",
]
FIXED_DATE = (1980, 1, 1, 0, 0, 0)
DIR_ATTR = 0o40775 << 16
FILE_ATTR = 0o100644 << 16


def write_entry(zf, arcname, data=None):
    zi = zipfile.ZipInfo(arcname, date_time=FIXED_DATE)
    zi.create_system = 3
    if data is None:
        zi.external_attr = DIR_ATTR
        zf.writestr(zi, b"")
    else:
        zi.external_attr = FILE_ATTR
        zi.compress_type = zipfile.ZIP_STORED
        zf.writestr(zi, data)


def collect_files(pkg_dir):
    found = []
    for dp, dns, fns in os.walk(pkg_dir):
        dns[:] = sorted(d for d in dns if d != "__pycache__" and not d.startswith("."))
        for fn in sorted(fns):
            if fn.endswith(".pyc") or fn.startswith("."):
                continue
            full = os.path.join(dp, fn)
            rel = os.path.relpath(full, pkg_dir).replace(os.sep, "/")
            found.append(rel)
    return sorted(found)


def build(src_root, version):
    pkg_dir = os.path.join(src_root, PKG)
    if not os.path.isdir(pkg_dir):
        raise SystemExit("BLAD: brak katalogu pakietu " + pkg_dir)

    files = collect_files(pkg_dir)
    for name in REQUIRED:
        if name not in files:
            raise SystemExit("BLAD: brak wymaganego pliku " + os.path.join(pkg_dir, name))
    for rel in files:
        if not (rel.endswith(".js") or rel in REQUIRED):
            raise SystemExit("BLAD: nieoczekiwany plik w pakiecie: " + rel)

    with open(os.path.join(pkg_dir, "manifest.json"), encoding="utf-8") as f:
        man_ver = json.load(f).get("version")
    with open(os.path.join(pkg_dir, "arksylab_shim.js"), encoding="utf-8") as f:
        shim_text = f.read()
    m_ext = re.search(r"var EXT_VERSION\s*=\s*'([^']+)'", shim_text)
    ext_ver = m_ext.group(1) if m_ext else None
    if man_ver != version or ext_ver != version:
        raise SystemExit(
            "BLAD: niespojnosc wersji: argument=" + version
            + " manifest=" + str(man_ver) + " EXT_VERSION=" + str(ext_ver)
        )

    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_dir = os.path.join(here, "releases")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, PKG + "_" + version.replace(".", "_") + ".zip")
    if os.path.exists(out_path):
        raise SystemExit("BLAD: plik juz istnieje (nadpisywanie zabronione): " + out_path)

    dirs = set([""])
    for rel in files:
        parts = rel.split("/")[:-1]
        for i in range(1, len(parts) + 1):
            dirs.add("/".join(parts[:i]))
    dir_entries = sorted(d for d in dirs if d)
    # Pakiet zyje w zipie pod katalogiem PKG/ (uklad wejscia AMO i Chrome).
    dir_entries = [PKG + "/" + d + "/" for d in dir_entries]
    dir_entries.insert(0, PKG + "/")

    tmp_path = out_path + ".tmp-" + str(os.getpid())
    try:
        with zipfile.ZipFile(tmp_path, "w") as zf:
            for d in dir_entries:
                write_entry(zf, d, None)
            for rel in files:
                with open(os.path.join(pkg_dir, rel), "rb") as f:
                    write_entry(zf, PKG + "/" + rel, f.read())
        if os.path.exists(out_path):
            raise SystemExit("BLAD: plik docelowy pojawil sie w miedzyczasie: " + out_path)
        os.rename(tmp_path, out_path)
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)

    h = hashlib.sha256()
    with open(out_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    print(h.hexdigest() + "  " + out_path)


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Uzycie: python3 scripts/make_release_zip.py <katalog_zrodlowy> <X.Y.Z>")
    src_root, version = sys.argv[1], sys.argv[2]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise SystemExit("BLAD: wersja ma byc w formacie X.Y.Z, dostalem: " + version)
    build(src_root, version)


if __name__ == "__main__":
    main()
