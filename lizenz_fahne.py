#!/usr/bin/env python3
"""Rote Fahne für Modelle mit Lizenz-Einschränkung (10.12.2026) – die Python-Seite.

Die Liste selbst steht an EINER Stelle: studio/lib/studio/eingeschraenkte-modelle.json (das Studio liest sie über
lib/studio/lizenz-fahne.ts). Auf der KI-Kiste liegt eine Kopie neben der Brücke (~/ki-studio/eingeschraenkte-modelle.json).
Keine Sperre: die Modelle bleiben nutzbar, ihre Ergebnisse werden nur markiert (Metadaten, Verlauf, Fahne im Studio)
und bei Hochschul- oder Website-Ausgaben standardmäßig ausgelassen.

Benutzt von comfy-bruecke.py, code-werkstatt.py und forschung/portfolio.py. Von Hand:

  python3 -I lizenz_fahne.py liste                         → die eingeschränkten Modelle
  python3 -I lizenz_fahne.py pruefen DATEI|ORDNER …        → welche Dateien eine rote Fahne tragen
  python3 -I lizenz_fahne.py kopieren QUELLE … ZIEL [--mit-markierten]
        → kopiert, lässt markierte Ergebnisse aus (mit Warnung); --mit-markierten nimmt sie trotzdem mit
"""
import json
import os
import shutil
import subprocess
import sys

HIER = os.path.dirname(os.path.abspath(__file__))
LISTEN_ORTE = (os.path.join(HIER, "studio", "lib", "studio", "eingeschraenkte-modelle.json"),
               os.path.join(HIER, "eingeschraenkte-modelle.json"))
METADATEN_FELD = "Lizenz-Fahne"   # im Eintrag „KI-Studio“ jedes Ergebnisses (PNG-Text bzw. Video-Metadaten)
_geladen = {}


def liste():
    """Die ganze Liste (zweck, fahne, weitergabe_ordner, modelle) – einmal gelesen. Fehlt sie, ist sie leer und es
    gibt eine Meldung (dann fehlt nur die Fahne, das Studio läuft weiter)."""
    if "liste" not in _geladen:
        daten = None
        for ort in LISTEN_ORTE:
            try:
                with open(ort, encoding="utf-8") as fh:
                    daten = json.load(fh)
                break
            except FileNotFoundError:
                continue
            except ValueError as fehler:
                print(f"[lizenz-fahne] {ort} ist kaputt: {fehler}", file=sys.stderr, flush=True)
        if daten is None:
            print("[lizenz-fahne] Liste eingeschraenkte-modelle.json nicht gefunden – keine roten Fahnen.",
                  file=sys.stderr, flush=True)
            daten = {}
        daten.setdefault("modelle", [])
        daten.setdefault("weitergabe_ordner", [])
        daten.setdefault("fahne", "Nicht weitergeben/veröffentlichen – Lizenz: {grund}")
        _geladen["liste"] = daten
    return _geladen["liste"]


def modelle():
    return liste()["modelle"]


def fahnen_text(eintraege):
    """„Nicht weitergeben/veröffentlichen – Lizenz: <Grund>“ (bei mehreren Modellen die Gründe nacheinander)."""
    gruende = list(dict.fromkeys(f"{e['name']}: {e['grund']}" if len(eintraege) > 1 else e["grund"]
                                 for e in eintraege))
    return liste()["fahne"].format(grund="; ".join(gruende)) if gruende else ""


def _eindeutig(eintraege):
    gesehen, aus = set(), []
    for e in eintraege:
        if e["kennung"] not in gesehen:
            gesehen.add(e["kennung"])
            aus.append(e)
    return aus


def fuer_kennungen(kennungen):
    wanted = set(kennungen or [])
    return [e for e in modelle() if e["kennung"] in wanted]


def fuer_modell(modell_id):
    """Studio-Modell (z. B. "local-qwen-image-2.1", "local-tool-hochskalieren") → betroffene Einträge."""
    modell_id = str(modell_id or "")
    return [e for e in modelle() if modell_id in (e.get("studio_modelle") or [])]


def fuer_dateien(namen):
    """Modelldateien (z. B. aus den Loader-Knoten eines Workflows) → betroffene Einträge."""
    klein = [os.path.basename(str(n)).lower() for n in namen or [] if n]
    return [e for e in modelle() if any(teil.lower() in n for teil in e.get("dateien") or [] for n in klein)]


def fuer_workflow(workflow):
    """Alle Modelldateien, die ein ComfyUI-Workflow lädt (Eingänge, die auf …name enden) → betroffene Einträge."""
    namen = []
    for knoten in (workflow or {}).values():
        if not isinstance(knoten, dict):
            continue
        for schluessel, wert in (knoten.get("inputs") or {}).items():
            if isinstance(wert, str) and schluessel.endswith("name"):
                namen.append(wert)
    return fuer_dateien(namen)


def markierung(eintraege):
    """Was in die Metadaten eines Ergebnisses kommt (Feld „Lizenz-Fahne“ im Eintrag „KI-Studio“)."""
    eintraege = _eindeutig(eintraege)
    if not eintraege:
        return None
    return {"Kennungen": [e["kennung"] for e in eintraege], "Modelle": [e["name"] for e in eintraege],
            "Hinweis": fahnen_text(eintraege)}


def _metadaten(pfad):
    """(KI-Studio-Eintrag, ComfyUI-Workflow) aus einer Bild- oder Videodatei – leer, wenn nichts drinsteht."""
    endung = os.path.splitext(pfad)[1].lower()
    roh = {}
    if endung in (".png", ".webp", ".jpg", ".jpeg"):
        try:
            from PIL import Image
            with Image.open(pfad) as bild:
                roh = dict(bild.info)
        except (OSError, ImportError):
            roh = {}
    elif endung in (".mp4", ".webm", ".mov", ".mkv"):
        try:
            fertig = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format_tags", "-of", "json", pfad],
                                    capture_output=True, text=True, timeout=30)
            tags = (json.loads(fertig.stdout or "{}").get("format") or {}).get("tags") or {}
            roh = {str(k): v for k, v in tags.items()}
        except (OSError, ValueError, subprocess.SubprocessError):
            roh = {}
    klein = {k.lower(): v for k, v in roh.items() if isinstance(v, str)}

    def lesen(schluessel):
        try:
            wert = json.loads(klein.get(schluessel.lower()) or "{}")
        except ValueError:
            return {}
        return wert if isinstance(wert, dict) else {}
    return lesen("KI-Studio"), lesen("prompt")


def fuer_datei(pfad):
    """Trägt diese Datei eine rote Fahne? → (Einträge, Beleg). Belege, stärkster zuerst: das Feld „Lizenz-Fahne“
    in den Metadaten, die Modelldateien im eingebetteten Workflow, zuletzt Datei- oder Ordnername (z. B. qwen_image_2.1_…)."""
    ki, workflow = _metadaten(pfad)
    fahne = ki.get(METADATEN_FELD)
    if isinstance(fahne, dict) and fuer_kennungen(fahne.get("Kennungen")):
        return fuer_kennungen(fahne.get("Kennungen")), "Metadaten (Lizenz-Fahne)"
    treffer = fuer_workflow(workflow)
    if treffer:
        return _eindeutig(treffer), "eingebetteter Workflow (Modelldateien)"
    teile = [t.lower() for t in os.path.normpath(os.path.abspath(pfad)).split(os.sep)[-3:]]
    treffer = [e for e in modelle() if any(n.lower() in t for n in e.get("namen") or [] for t in teile)]
    if treffer:
        return _eindeutig(treffer), "Datei- oder Ordnername"
    return [], ""


def ist_weitergabe_ordner(pfad):
    """Hochschul- oder Website-Ordner (Praktikum, Professor, Abgabe, Website …)? Dorthin kommen markierte Ergebnisse
    standardmäßig nicht."""
    if not pfad:
        return False
    teile = [t.lower() for t in os.path.normpath(os.path.abspath(os.path.expanduser(str(pfad)))).split(os.sep) if t]
    return any(muster in t for muster in liste()["weitergabe_ordner"] for t in teile)


def weitergabe_hinweis(pfad):
    if not ist_weitergabe_ordner(pfad):
        return None
    return ("Hochschul- oder Website-Ordner: Ergebnisse mit roter Fahne (eingeschränkte Lizenz: "
            + ", ".join(e["name"] for e in modelle()) + ") kommen hier nicht hinein.")


# --- von Hand -------------------------------------------------------------------------------------------------------

MEDIEN = (".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm", ".mov", ".mkv")


def _dateien(pfade):
    for pfad in pfade:
        if os.path.isdir(pfad):
            for wurzel, ordner, namen in os.walk(pfad):
                ordner.sort()
                for name in sorted(namen):
                    if name.lower().endswith(MEDIEN):
                        yield os.path.join(wurzel, name)
        elif os.path.isfile(pfad):
            yield pfad


def pruefen(pfade):
    gefunden = 0
    for datei in _dateien(pfade):
        treffer, beleg = fuer_datei(datei)
        if treffer:
            gefunden += 1
            print(f"ROTE FAHNE  {datei}\n            {fahnen_text(treffer)}  [{beleg}]")
    print(f"{gefunden} Datei(en) mit roter Fahne.")
    return gefunden


def kopieren(quellen, ziel, mit_markierten=False):
    """Kopiert Dateien nach ZIEL; markierte Ergebnisse bleiben standardmäßig draußen (Warnung je Datei)."""
    os.makedirs(ziel, exist_ok=True)
    if ist_weitergabe_ordner(ziel):
        print(f"Achtung: {ziel} ist ein Hochschul- oder Website-Ordner.")
    kopiert, ausgelassen = 0, 0
    for datei in _dateien(quellen):
        treffer, beleg = fuer_datei(datei)
        if treffer and not mit_markierten:
            ausgelassen += 1
            print(f"AUSGELASSEN {datei}\n            {fahnen_text(treffer)}  [{beleg}]")
            continue
        if treffer:
            print(f"WARNUNG     {datei} trotz roter Fahne kopiert: {fahnen_text(treffer)}")
        shutil.copy2(datei, os.path.join(ziel, os.path.basename(datei)))
        kopiert += 1
    print(f"{kopiert} kopiert, {ausgelassen} mit roter Fahne ausgelassen.")
    return kopiert, ausgelassen


def main(argv):
    if not argv or argv[0] not in ("liste", "pruefen", "kopieren"):
        print(__doc__)
        return 2
    if argv[0] == "liste":
        for e in modelle():
            print(f"{e['name']} ({e['kennung']}): {e['grund']}" + (f" – Regionen: {', '.join(e['regionen'])}"
                                                                     if e.get("regionen") else ""))
            print(f"    Bedingung: {e['bedingung']}\n    Quelle: {e['quelle']}")
        return 0
    if argv[0] == "pruefen":
        pruefen(argv[1:] or ["."])
        return 0
    rest = [a for a in argv[1:] if a != "--mit-markierten"]
    if len(rest) < 2:
        print("kopieren QUELLE … ZIEL [--mit-markierten]")
        return 2
    kopieren(rest[:-1], rest[-1], "--mit-markierten" in argv)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
