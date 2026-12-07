#!/usr/bin/env python3
"""Figuren für den Modell-Kleiderschrank vorbauen (30.11.2026, Hendrik: „Personen schon mit Kleidung vorgeladen“).

Die Rezepte (gw-*.rezept.json) vom PC liegen in Bibliothek/DAZ/Blender, die .blend dazu fehlt auf kiste – wählt man
dieselbe Kombi im Studio, baut daz_auftrag.py sie erst dann (≈ 1 min). Hier werden sie vorher gebaut, unter genau dem
Namen, den daz_auftrag.figur_datei findet (gleiches Rezept daneben → Treffer, kein Bau).

Auswahl: neueste Rezepte zuerst, reihum je Person, je Person jede Kleidungs-Kombi nur einmal; nur Rezepte, die auf kiste
erlaubt sind (Oberkörper und Hüfte bedeckt) und deren Dateien alle in der Bibliothek liegen.
Grenzen: höchstens GRENZE_GB neue .blend und nie unter MIN_FREI_GB freiem Platz. Nur Prozessor (nice 15), PARALLEL Bauten.

  python3 vorbauen.py [--liste]
"""
import json
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

DAZ = os.path.expanduser("~/ki-studio/blender/daz")
BLENDER = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Blender")
OCIO = os.path.expanduser("~/ki-studio/kleidung3d/ocio/config.ocio")
GRENZE_GB = float(os.environ.get("VORBAU_GRENZE_GB", "8"))
MIN_FREI_GB = 30
HOECHSTENS = 40
PARALLEL = 4
sys.path.insert(0, DAZ)
from daz_auftrag import bedeckung_fehlt  # noqa: E402


def frei_gb():
    s = os.statvfs(BLENDER)
    return s.f_bavail * s.f_frsize / 1e9


def vorhanden(rel):
    """Liegt die Datei in der Bibliothek (ohne Rücksicht auf Groß-/Kleinschreibung, wie pfad_in_bibliothek)?"""
    pfad = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Inhalte")
    for teil in [t for t in rel.replace("\\", "/").split("/") if t]:
        try:
            namen = os.listdir(pfad)
        except OSError:
            return False
        treffer = next((n for n in namen if n == teil), None) or next((n for n in namen if n.lower() == teil.lower()), None)
        if not treffer:
            return False
        pfad = os.path.join(pfad, treffer)
    return os.path.isfile(pfad)


def auswahl():
    rezepte = []
    for datei in os.listdir(BLENDER):
        if not datei.endswith(".rezept.json") or os.path.isfile(os.path.join(BLENDER, datei[:-12] + ".blend")):
            continue
        pfad = os.path.join(BLENDER, datei)
        try:
            r = json.load(open(pfad, encoding="utf-8"))
        except (OSError, ValueError):
            continue
        kleidung = r.get("kleidung") or []
        if not kleidung or bedeckung_fehlt(kleidung):
            continue
        dateien = [r.get("figur", "")] + kleidung + (r.get("haar") or [])
        if not all(vorhanden(x) for x in dateien if x):
            continue
        rezepte.append((os.path.getmtime(pfad), pfad, r))
    rezepte.sort(key=lambda x: -x[0])
    je_person, gesehen = {}, set()
    for _, pfad, r in rezepte:
        kombi = (r["figur"], tuple(sorted(r["kleidung"])), tuple(sorted(r.get("haar") or [])))
        if kombi in gesehen:
            continue
        gesehen.add(kombi)
        je_person.setdefault(r["figur"], []).append(pfad)
    liste, listen = [], list(je_person.values())
    while any(listen) and len(liste) < HOECHSTENS:  # reihum: jede Person kommt früh dran
        for l in listen:
            if l and len(liste) < HOECHSTENS:
                liste.append(l.pop(0))
    return liste


def bauen(rezept):
    ziel = rezept[:-12] + ".blend"
    t0 = time.time()
    log = os.path.join(os.path.expanduser("~/.local/state/ki-portfolio-auto/vorbau"), os.path.basename(rezept)[:-12] + ".log")
    os.makedirs(os.path.dirname(log), exist_ok=True)
    with open(log, "w") as fh:
        code = subprocess.run(["nice", "-n", "15", "blender", "--background", "--threads", "8", "--python",
                               os.path.join(DAZ, "daz_figur.py"), "--", rezept, ziel],
                              env=dict(os.environ, OCIO=OCIO), stdout=fh, stderr=subprocess.STDOUT).returncode
    groesse = os.path.getsize(ziel) / 1e9 if os.path.isfile(ziel) else 0
    return code, groesse, time.time() - t0


def main():
    liste = auswahl()
    if "--liste" in sys.argv:
        for p in liste:
            r = json.load(open(p, encoding="utf-8"))
            print(os.path.basename(p), "|", os.path.basename(r["figur"]), "|",
                  ", ".join(os.path.basename(k)[:-4] for k in r["kleidung"]), "|", len(r.get("haar") or []), "Haar")
        print(len(liste), "Rezepte; frei", round(frei_gb(), 1), "GB")
        return
    belegt, fertig, fehler = 0.0, 0, 0
    print(f"[{time.strftime('%H:%M')}] Vorbau: {len(liste)} Rezepte, Grenze {GRENZE_GB} GB, frei {frei_gb():.1f} GB",
          flush=True)
    offen = list(liste)
    with ThreadPoolExecutor(PARALLEL) as pool:
        laufend = {}
        while offen or laufend:
            # neue Bauten nur, solange die Grenze auch mit den laufenden (je ≤ 0,4 GB) sicher hält
            while offen and len(laufend) < PARALLEL and belegt + 0.4 * (len(laufend) + 1) <= GRENZE_GB \
                    and frei_gb() - 0.4 * (len(laufend) + 1) > MIN_FREI_GB:
                p = offen.pop(0)
                laufend[pool.submit(bauen, p)] = p
            if not laufend:
                break
            for f in [f for f in laufend if f.done()]:
                p = laufend.pop(f)
                code, gb, s = f.result()
                belegt += gb
                fertig += code == 0 and gb > 0
                fehler += not (code == 0 and gb > 0)
                print(f"[{time.strftime('%H:%M')}] {os.path.basename(p)[:-12]}: {'fertig' if gb else 'FEHLER'} "
                      f"{gb * 1000:.0f} MB in {s:.0f} s – zusammen {belegt:.2f} GB", flush=True)
            time.sleep(2)
    print(f"[{time.strftime('%H:%M')}] Vorbau fertig: {fertig} gebaut, {fehler} Fehler, {belegt:.2f} GB, "
          f"{len(offen)} nicht angefangen (Grenze), frei {frei_gb():.1f} GB", flush=True)


if __name__ == "__main__":
    main()
