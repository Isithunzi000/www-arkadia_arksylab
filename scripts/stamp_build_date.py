#!/usr/bin/env python3
"""Stempel daty builda (DD-MM-YYYY) w arksylab_shim.js.

Odpalac PRZED make_release_zip.py na rozpakowanym zrodle. Aktualizuje
var EXT_DATE i linie naglowka "// arkadia_arksylab vX.Y.Z | DD-MM-YYYY"
(wersja z EXT_VERSION w tym samym pliku). Kazdy wzorzec musi trafic dokladnie
raz, inaczej exit 1 i zero zmian w pliku. Re-run tego samego dnia = no-op.
"""
import os
import sys
from datetime import date

TODAY = date.today().strftime("%d-%m-%Y")
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

import re

REL = 'arkadia_arksylab/arksylab_shim.js'
EXT_DATE_RX = re.compile(r"var EXT_DATE    = '\d{2}-\d{2}-\d{4}'")
HEADER_RX = re.compile(r"^// arkadia_arksylab v[\d.]+ \| \d{2}-\d{2}-\d{4}$", re.M)
EXT_VER_RX = re.compile(r"var EXT_VERSION\s*=\s*'([^']+)'")


def compute_new(s):
    hits = EXT_DATE_RX.findall(s)
    if len(hits) != 1:
        raise SystemExit("BLAD: wzorzec EXT_DATE ma %d trafien (oczekiwano 1)" % len(hits))
    hhits = HEADER_RX.findall(s)
    if len(hhits) != 1:
        raise SystemExit("BLAD: wzorzec naglowka ma %d trafien (oczekiwano 1)" % len(hhits))
    m = EXT_VER_RX.search(s)
    if not m:
        raise SystemExit("BLAD: brak EXT_VERSION w " + REL)
    s1 = s.replace(hits[0], "var EXT_DATE    = '%s'" % TODAY, 1)
    s2 = s1.replace(hhits[0], "// arkadia_arksylab v%s | %s" % (m.group(1), TODAY), 1)
    return s2


def main():
    root = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'src')
    path = os.path.join(root, REL)
    if not os.path.isfile(path):
        raise SystemExit("BLAD: brak pliku " + path)
    with open(path, encoding="utf-8", newline="") as f:
        s = f.read()
    new = compute_new(s)
    if new == s:
        print("bez zmian: " + REL)
        return
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(new)
    print("stamp: " + REL)


if __name__ == "__main__":
    main()
