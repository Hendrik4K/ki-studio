"""Kleine Vorschaubilder der Gesichtsausdrücke (mimik.json) für die Auswahl im Studio (Professor, 20.11.2026).

Je Ausdruck ein Porträt 256 × 256 (Kopf und Schultern) der Standardfigur Eight unter
~/ki-studio/Bibliothek/DAZ/Vorschau/mimik/<id>.jpg – das Studio liefert sie über
/api/goldener-workflow?mimik=1 aus. Was schon da ist, bleibt; nur fehlende Ausdrücke werden gemacht.

Aufruf (normales Python, nicht in Blender):
  python3 ~/ki-studio/blender/daz/mimik_vorschau.py [--aus <Ordner mit <id>.png>] [--figur <figur.blend>] [--neu]

  --aus    fertige Nah-Renders (640 × 800, ausschnitt=nah) nur zuschneiden – z. B. die Mimik-Tafel des
           Kleidungs-Shootings (ComfyUI/output/claude-tests/kleidungs-shooting/1c-mimik)
  --neu    vorhandene Vorschaubilder ersetzen

Fehlt ein Render, rechnet Blender ihn mit daz_render.py – nur auf dem Prozessor, mit nice -n 19, einer
nach dem anderen und erst, wenn kein anderes Blender läuft. Die Grafikkarte wird nie benutzt.
"""
import argparse
import json
import os
import subprocess
import tempfile
import time

from PIL import Image

HIER = os.path.dirname(os.path.abspath(__file__))
KI = os.path.expanduser("~/ki-studio")
ZIEL = os.path.join(KI, "Bibliothek", "DAZ", "Vorschau", "mimik")
FIGUR = os.path.join(KI, "Bibliothek", "DAZ", "Blender", "gw-CHTEight9Feminine-df3825e7.blend")
OCIO = os.path.join(KI, "kleidung3d", "ocio", "config.ocio")
GROESSE = 256


def zuschneiden(quelle, ziel):
    """Aus dem Nah-Render (Kopf oben in der Mitte) ein Quadrat um Gesicht und Schultern, 256 px."""
    bild = Image.open(quelle).convert("RGB")
    b, h = bild.size
    seite = round(0.85 * b)
    links = round(0.515 * b - seite / 2)
    oben = round(0.16 * h)
    bild = bild.crop((links, oben, links + seite, oben + seite)).resize((GROESSE, GROESSE), Image.LANCZOS)
    bild.save(ziel, "JPEG", quality=86)


def warten():
    """Erst rechnen, wenn kein anderes Blender läuft (Hendriks Arbeiten haben Vorrang)."""
    while subprocess.run(["pgrep", "-x", "blender"], capture_output=True).returncode == 0:
        time.sleep(20)


def rendern(figur, mimik_id, png):
    warten()
    befehl = ["nice", "-n", "19", "blender", "--background", figur, "--threads", "4",
              "--python", os.path.join(HIER, "daz_render.py"), "--", png,
              "ausschnitt=nah", "winkel=12", "augenkontakt=1", "mimik=" + mimik_id,
              "aufloesung=640x800", "samples=32"]
    log = png[:-4] + ".log"
    with open(log, "w") as fh:
        code = subprocess.run(befehl, env=dict(os.environ, OCIO=OCIO), stdout=fh, stderr=subprocess.STDOUT).returncode
    return code == 0 and os.path.isfile(png)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--aus", help="Ordner mit fertigen Nah-Renders <id>.png")
    p.add_argument("--figur", default=FIGUR)
    p.add_argument("--neu", action="store_true")
    a = p.parse_args()
    with open(os.path.join(HIER, "mimik.json"), encoding="utf-8") as fh:
        ausdruecke = json.load(fh)["ausdruecke"]
    os.makedirs(ZIEL, exist_ok=True)
    arbeit = tempfile.mkdtemp(prefix="mimik-vorschau-")
    for e in ausdruecke:
        ziel = os.path.join(ZIEL, e["id"] + ".jpg")
        if os.path.isfile(ziel) and not a.neu:
            continue
        fertig = os.path.join(a.aus, e["id"] + ".png") if a.aus else ""
        if not os.path.isfile(fertig):
            fertig = os.path.join(arbeit, e["id"] + ".png")
            print("Rendere", e["id"], "auf dem Prozessor …", flush=True)
            if not rendern(a.figur, e["id"], fertig):
                print("  fehlgeschlagen – Protokoll:", fertig[:-4] + ".log", flush=True)
                continue
        zuschneiden(fertig, ziel)
        print("Vorschau", ziel, flush=True)


if __name__ == "__main__":
    main()
