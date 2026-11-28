#!/usr/bin/env python3
"""Demo-Ergebnisse in den Home-Verlauf des Studios eintragen (28.11.2026, Hendrik: „die Demo-Ergebnisse sollen unter
dem Home-Verlauf alle sichtbar sein – bis auf die, die wir löschen, wenn es epischere Versuche desselben Themas gibt“).

Weg wie das Studio selbst: POST /local/state {"upsertRuns": [...]} (studio/lib/studio/history.ts saveHistory). Die
Datendatei wird weder gelesen noch von Hand geändert; die Antwort der Brücke (der ganze Stand) wird verworfen.
Die Dateien liegen danach unter ComfyUI/output/studio/portfolio-demo/ (dort, wo /files/ sie ausliefert); jeder Eintrag
hat die Kennung „demo-…“ und lässt sich im Studio wie jedes Ergebnis löschen.

  python3 verlauf.py auswahl.json          # [{"datei", "titel", "modell", "label", "prompt", "art"}, …]
  python3 verlauf.py auswahl.json --trocken
"""
import hashlib
import json
import os
import shutil
import sys

from PIL import Image

import gemeinsam as g

ZIEL = os.path.join(g.COMFY_AUSGABE, "studio", "portfolio-demo")
LOG = "verlauf.log"


def eintrag(a):
    quelle = os.path.abspath(a["datei"])
    endung = os.path.splitext(quelle)[1].lower()
    kennung = "demo-" + hashlib.sha1(quelle.encode()).hexdigest()[:12]
    name = f"{kennung}{endung}"
    if a.get("art", "image") == "image":
        with Image.open(quelle) as bild:
            aspect = round(bild.width / bild.height, 4)
    else:
        aspect = float(a.get("aspect") or 16 / 9)
    return quelle, name, {
        "id": kennung, "requestId": kennung, "surface": a.get("art", "image"),
        "modelId": a["modell"], "modelLabel": a["label"], "prompt": a.get("prompt") or a["titel"],
        "settings": {"quelle": "Portfolio-Automatik kiste 28.11.2026"}, "aspect": aspect, "measured": True,
        "status": "completed", "urls": [f"{g.BRUECKE}/files/studio/portfolio-demo/{name}"],
        "createdAt": int(os.path.getmtime(quelle) * 1000), "titel": a["titel"]}


def main():
    auswahl = json.load(open(sys.argv[1], encoding="utf-8"))
    trocken = "--trocken" in sys.argv
    os.makedirs(ZIEL, exist_ok=True)
    runs = []
    for a in auswahl:
        if not os.path.isfile(a["datei"]):
            g.log(LOG, "fehlt:", a["datei"])
            continue
        quelle, name, run = eintrag(a)
        if not trocken:
            shutil.copy2(quelle, os.path.join(ZIEL, name))
        runs.append(run)
    if trocken:
        print(json.dumps(runs[:2], ensure_ascii=False, indent=1))
        print(len(runs), "Einträge (trocken)")
        return
    antwort = g.rufe("POST", "/local/state", {"upsertRuns": runs}, timeout=120)
    ok = isinstance(antwort, dict) and "runs" in antwort  # Inhalt wird nicht ausgegeben
    g.log(LOG, f"{len(runs)} Demo-Ergebnisse in den Verlauf eingetragen: {'ok' if ok else 'FEHLER'}",
          [r["id"] for r in runs])
    print(len(runs), "eingetragen:", "ok" if ok else "FEHLER")


if __name__ == "__main__":
    main()
