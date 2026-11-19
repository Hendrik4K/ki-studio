#!/usr/bin/env python3
"""Ordner-Symbole in den Farben des KI-Studios: Bilder pink mit Bild-Symbol, Videos orange mit Klappe, Code
türkis, 3D indigo, Vocals lila, Musik gold, Schneider-Mappen rot … – statt des üblichen Ordner-Symbols.

Zeichnet je Bereich ein PNG (Ordnerform mit dem Farbverlauf und dem Symbol aus der Seitenleiste des Studios,
Symbole aus lucide in ordner-symbole/glyphen.json) und setzt es per gio als eigenes Symbol – auf die Ordner
unter Ergebnisse, die eigenen Speicherorte (Speichereinstellungen) und die Verknüpfungen auf dem Schreibtisch.
Nemo zeigt es sofort. Rückgängig: gio set -t unset <Ordner> metadata::custom-icon

Aufruf: python3 -I ~/ki-studio/ordner-symbole.py          (zeichnen, falls nötig, und alle Ordner setzen)
        python3 -I ~/ki-studio/ordner-symbole.py --neu    (alle Bilder neu zeichnen)
"""
import json
import os
import subprocess
import sys
import tempfile

HOME = os.path.expanduser("~")
STUDIO = os.path.join(HOME, "ki-studio")
ERGEBNISSE = os.path.join(STUDIO, "Ergebnisse")

ORDNER = os.path.join(STUDIO, "ordner-symbole")
STIL = 1  # bei Änderungen am Aussehen hochzählen – der Dateiname ändert sich, Nemo lädt neu


def schreibtisch():
    """Der Schreibtisch laut xdg-user-dir (wie in der Brücke), sonst ~/Desktop."""
    try:
        pfad = subprocess.run(["xdg-user-dir", "DESKTOP"], capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pfad = ""
    return pfad if os.path.isabs(pfad) and os.path.realpath(pfad) != os.path.realpath(HOME) \
        else os.path.join(HOME, "Desktop")


# Bereich → Farbverlauf (wie ICON_TILE_GRADIENT in studio/components/studio/icon-tile.tsx)
FARBEN = {
    "image": ((226, 110, 178), (130, 20, 74)),
    "video": ((245, 168, 88), (168, 66, 18)),
    "code": ((81, 226, 224), (18, 92, 141)),
    "3d": ((110, 128, 226), (30, 34, 130)),
    "vocals": ((158, 120, 226), (63, 26, 130)),
    "musik": ((250, 204, 21), (180, 83, 9)),
    "fashion": ((235, 108, 104), (140, 22, 34)),
    "ergebnisse": ((212, 255, 58), (74, 122, 8)),
    "material": ((150, 150, 158), (62, 62, 70)),
    "workflows": ((150, 150, 158), (62, 62, 70)),
    "vergleiche": ((150, 150, 158), (62, 62, 70)),
    "praktikum": ((150, 150, 158), (62, 62, 70)),
}
# Ordner unter Ergebnisse (bzw. der eigene Speicherort) → Bereich
UNTERORDNER = {
    "KI-Bilder": "image", "KI-Videos": "video", "KI-Code": "code", "KI-3D": "3d", "KI-Vocals": "vocals",
    "KI-Musik": "musik", "KI-Schneider-Mappen": "fashion", "Workflows": "fashion", "KI-Arbeitsmaterial": "material",
    "KI-Workflows": "workflows", "KI-Vergleiche": "vergleiche", "Praktikum": "praktikum",
}
# einstellbar (Speichereinstellungen) – Schlüssel wie PLACE_KINDS in der Brücke
EIGENE = {"image": "KI-Bilder", "video": "KI-Videos", "code": "KI-Code", "3d": "KI-3D",
          "fashion": "Workflows", "vocals": "KI-Vocals", "musik": "KI-Musik"}


def hex_(rgb):
    return "#%02x%02x%02x" % rgb


def dunkler(rgb, faktor=0.72):
    return tuple(int(c * faktor) for c in rgb)


def svg(bereich, glyphe):
    hell, dunkel = FARBEN[bereich]
    # Ordner: hinten die Lasche (dunkler), vorne die Fläche mit dem Verlauf, darauf weiß das Symbol
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="v" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="{hex_(hell)}"/><stop offset="1" stop-color="{hex_(dunkel)}"/>
    </linearGradient>
    <linearGradient id="glanz" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.32"/><stop offset="0.35" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <path d="M30 34 h70 a14 14 0 0 1 11 5 l13 16 h102 a16 16 0 0 1 16 16 v20 H14 V50 a16 16 0 0 1 16 -16z"
        fill="{hex_(dunkler(dunkel, 0.85))}"/>
  <rect x="14" y="66" width="228" height="160" rx="20" fill="url(#v)"/>
  <rect x="14" y="66" width="228" height="160" rx="20" fill="url(#glanz)"/>
  <rect x="15" y="67" width="226" height="158" rx="19" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2"/>
  <g transform="translate(78 96) scale(4.17)" fill="none" stroke="#ffffff" stroke-width="2"
     stroke-linecap="round" stroke-linejoin="round">{glyphe}</g>
</svg>"""


def bild(bereich):
    return os.path.join(ORDNER, f"{bereich}-{STIL}.png")


def zeichnen(neu=False):
    with open(os.path.join(ORDNER, "glyphen.json"), encoding="utf-8") as fh:
        glyphen = json.load(fh)
    with tempfile.TemporaryDirectory() as tmp:
        for bereich in FARBEN:
            ziel = bild(bereich)
            if os.path.exists(ziel) and not neu:
                continue
            quelle = os.path.join(tmp, f"{bereich}.svg")
            with open(quelle, "w", encoding="utf-8") as fh:
                fh.write(svg(bereich, glyphen[bereich]))
            subprocess.run(["inkscape", quelle, "--export-type=png", f"--export-filename={ziel}", "-w", "256",
                            "-h", "256"], check=True, capture_output=True)


def setzen(pfad, bereich, kein_folgen=False):
    """Eigenes Symbol per gio – kein_folgen für Verknüpfungen (das Symbol gehört dann zur Verknüpfung)."""
    if not os.path.lexists(pfad):
        return False
    uri = "file://" + bild(bereich)
    subprocess.run(["gio", "set", *(["-n"] if kein_folgen else []), pfad, "metadata::custom-icon", uri],
                   check=False, capture_output=True)
    return True


def eigene_orte():
    try:
        with open(os.path.join(STUDIO, "einstellungen.json"), encoding="utf-8") as fh:
            return {k: v for k, v in (json.load(fh).get("speicherorte") or {}).items() if isinstance(v, str)}
    except (OSError, ValueError):
        return {}


def alle_setzen():
    gesetzt = []
    if setzen(ERGEBNISSE, "ergebnisse"):
        gesetzt.append(ERGEBNISSE)
    for name, bereich in UNTERORDNER.items():
        if setzen(os.path.join(ERGEBNISSE, name), bereich):
            gesetzt.append(os.path.join(ERGEBNISSE, name))
    for bereich, pfad in eigene_orte().items():
        if bereich in EIGENE and setzen(pfad, bereich):
            gesetzt.append(pfad)
    # Verknüpfungen auf dem Schreibtisch, die in die Ergebnisse zeigen (KI-Modelle macht ordner-icon.py)
    tisch = schreibtisch()
    for name in os.listdir(tisch) if os.path.isdir(tisch) else []:
        pfad = os.path.join(tisch, name)
        if not os.path.islink(pfad):
            continue
        if name == "KI-Ergebnisse":
            bereich = "ergebnisse"
        else:
            bereich = UNTERORDNER.get(name)
        if bereich and setzen(pfad, bereich, kein_folgen=True):
            gesetzt.append(pfad)
    return gesetzt


if __name__ == "__main__":
    zeichnen("--neu" in sys.argv)
    for pfad in alle_setzen():
        print(pfad.replace(HOME, "~", 1))
