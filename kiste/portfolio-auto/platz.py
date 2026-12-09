#!/usr/bin/env python3
"""Platzreserve für unsere Pipeline auf kiste (28.11.2026, Hendrik: „reservier die letzten GB für uns – 35 GB“).

Die Systemplatte (/, ext4) teilen sich alle Konten. Wir halten eine Reserve aus 1-GB-Blöcken in unserem Home und geben
sie Stück für Stück frei, wenn unsere eigenen Aufträge Platz brauchen.
Notventil: Fallen auf / weniger als NOT_GB frei, wird ein Block freigegeben (und protokolliert), damit kiste, unsere
Brücke und ComfyUI nicht an einer randvollen Platte hängen bleiben.

  python3 platz.py anlegen [GB]   Reserve auf GB Blöcke auffüllen (Standard 35)
  python3 platz.py frei [GB]      GB Blöcke für eigene Arbeit freigeben
  python3 platz.py status
  python3 platz.py waechter       Notventil (läuft als Dienst ki-platz)
"""
import os
import subprocess
import sys
import time

import gemeinsam as g

ORDNER = os.path.join(g.HOME, ".local", "share", "ki-studio", "platzreserve")
LOG = "platz.log"
NOT_GB = 2.0
ZIEL_GB = 35


def frei_gb():
    s = os.statvfs("/")
    return s.f_bavail * s.f_frsize / 1024 ** 3


def bloecke():
    try:
        return sorted(os.path.join(ORDNER, f) for f in os.listdir(ORDNER) if f.endswith(".bin"))
    except OSError:
        return []


def anlegen(gb=ZIEL_GB):
    os.makedirs(ORDNER, exist_ok=True)
    nr = 0
    while len(bloecke()) < gb:
        if frei_gb() < NOT_GB + 1.5:
            g.log(LOG, f"anlegen gestoppt: nur noch {frei_gb():.1f} GB frei")
            break
        while os.path.exists(os.path.join(ORDNER, f"block-{nr:03d}.bin")):
            nr += 1
        subprocess.run(["fallocate", "-l", "1G", os.path.join(ORDNER, f"block-{nr:03d}.bin")], check=True)
    g.log(LOG, f"Reserve: {len(bloecke())} GB, frei auf /: {frei_gb():.1f} GB")


def freigeben(gb, grund="eigene Arbeit"):
    weg = 0
    for b in bloecke()[::-1][:int(gb)]:
        os.remove(b)
        weg += 1
    if weg:
        g.log(LOG, f"{weg} GB freigegeben ({grund}); Reserve {len(bloecke())} GB, frei {frei_gb():.1f} GB")
    return weg


def bereit(bedarf_gb):
    """Vor eigenen Aufträgen: so viel Reserve freigeben, dass bedarf_gb + Notabstand frei sind."""
    fehlt = bedarf_gb + NOT_GB - frei_gb()
    if fehlt > 0:
        freigeben(int(fehlt) + 1, f"eigener Auftrag braucht {bedarf_gb} GB")


def waechter():
    while True:
        if frei_gb() < NOT_GB and bloecke():
            freigeben(1, f"NOTVENTIL – nur noch {frei_gb():.1f} GB frei auf /, damit kiste nicht hängt")
        time.sleep(15)


if __name__ == "__main__":
    was = (sys.argv[1:] or ["status"])[0]
    zahl = int(sys.argv[2]) if len(sys.argv) > 2 else None
    if was == "anlegen":
        anlegen(zahl or ZIEL_GB)
    elif was == "frei":
        freigeben(zahl or 1, "von Hand")
    elif was == "waechter":
        waechter()
    print(f"Reserve {len(bloecke())} GB, frei auf / {frei_gb():.1f} GB")
