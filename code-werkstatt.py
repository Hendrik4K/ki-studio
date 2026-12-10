#!/usr/bin/env python3
"""Code-Werkstatt (Bereich „Code“ im KI-Studio): einen Website-Ordner mit einem lokalen Code-Modell prüfen und ändern.

KI-Studio · © 2026 Hendrik Göpel (Hendrik4K) · entwickelt mit Claude (Anthropic) · siehe URHEBER.md

Die Brücke (comfy-bruecke.py) lädt diese Datei und leitet POST /local/website/<aktion> an aktion() weiter.

  Website bearbeiten   Ordner öffnen → Code prüfen (Review) oder eine Änderung beschreiben → das Modell schlägt
                       Änderungen vor → Vergleich (Diff) und Vorschau mit Änderung → Übernehmen oder Verwerfen.
  Neues Grundgerüst    das Modell schreibt eine neue Website → Vorschau → Anlegen (Ergebnisse/KI-Websites/<Name>).

Sicherheit – das Modell bekommt nur Text und liefert nur Text, es kann nichts ausführen:
  * Lesen und Schreiben macht allein diese Datei, nur im gewählten Ordner: relative Pfade ohne „..“, keine versteckten
    Dateien oder Ordner, keine symbolischen Verknüpfungen, beim Schreiben nur Web-Textdateien (.html, .css, .js …).
  * Gesperrt sind Systemordner, der Benutzerordner als Ganzes, Einstellungsordner (~/.config …) und das KI-Studio
    selbst (außer Ergebnisse/).
  * Geschrieben wird erst mit „Übernehmen“. Vorher kommen die alten Fassungen nach
    Ergebnisse/KI-Websites/Sicherungen/<Website>/<Zeit – Auftrag>/ (vorher/ und nachher/), „Rückgängig“ holt sie zurück.
  * Die Vorschau ist ein kleiner Dateiserver nur auf 127.0.0.1 (Port 8196). Er antwortet nur unter einem geheimen
    Namen (127.0.0.1:8196/<zufall>/…), liefert nur Dateien aus dem Ordner und lässt die Seiten abgeschottet laufen
    (CSP sandbox, eigene undurchsichtige Herkunft): Sie kommen weder an das Studio noch an die Brücke.
"""
import difflib
import glob
import hashlib
import html
import json
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

# --- Einstellungen ----------------------------------------------------------------------------------------------

# Was das Modell lesen und schreiben darf (Text) und was die Vorschau ausliefert (dazu Bilder, Schriften, Medien)
TEXT_ENDUNGEN = {".html", ".htm", ".css", ".scss", ".sass", ".less", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx",
                 ".vue", ".svelte", ".json", ".webmanifest", ".svg", ".xml", ".txt", ".md", ".php"}
VORSCHAU_ENDUNGEN = TEXT_ENDUNGEN | {".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".bmp", ".woff",
                                     ".woff2", ".ttf", ".otf", ".eot", ".mp4", ".webm", ".ogg", ".ogv", ".mp3", ".wav",
                                     ".m4a", ".pdf", ".map", ".csv", ".vtt"}
MIME = {".html": "text/html", ".htm": "text/html", ".css": "text/css", ".js": "text/javascript",
        ".mjs": "text/javascript", ".cjs": "text/javascript", ".json": "application/json",
        ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".xml": "application/xml",
        ".txt": "text/plain", ".md": "text/plain", ".map": "application/json", ".csv": "text/csv",
        ".vtt": "text/vtt", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
        ".avif": "image/avif", ".webp": "image/webp", ".ico": "image/x-icon", ".mp4": "video/mp4",
        ".webm": "video/webm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".pdf": "application/pdf",
        # Quelltexte, die ein Browser nicht direkt kann: als Text zeigen, nie ausführen
        ".scss": "text/plain", ".sass": "text/plain", ".less": "text/plain", ".jsx": "text/plain", ".ts": "text/plain",
        ".tsx": "text/plain", ".vue": "text/plain", ".svelte": "text/plain", ".php": "text/plain"}
# ohne geheimen Namen (Verweise ab der Wurzel) nur, was ein Browser bloß anzeigt – nie Skripte, Seiten oder Daten
BLOSS_ANZEIGEN = {".css", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".bmp", ".svg", ".woff", ".woff2",
                  ".ttf", ".otf", ".eot", ".mp4", ".webm", ".ogg", ".ogv", ".mp3", ".wav", ".m4a"}
UEBERSPRINGEN = {"node_modules", "__pycache__", "bower_components", "venv"}
SYSTEM_ORDNER = ("/usr", "/etc", "/bin", "/sbin", "/lib", "/lib64", "/boot", "/proc", "/sys", "/dev", "/var", "/opt",
                 "/root", "/srv", "/snap")
# ganze persönliche Ordner sind keine Website – bitte einen Unterordner nehmen
GANZE_ORDNER = {"Desktop", "Schreibtisch", "Dokumente", "Documents", "Downloads", "Bilder", "Pictures", "Musik", "Music",
                "Videos", "Öffentlich", "Public", "Vorlagen", "Templates"}
MAX_DATEIEN, MAX_BYTES = 5000, 2 * 1024 ** 3        # mehr ist sicher keine Website (falscher Ordner gewählt)
MAX_LESEN = 1024 ** 2                               # eine Datei zum Anzeigen
MAX_MODELL_DATEI = 120_000                          # Zeichen: größere Dateien (Bibliotheken) bekommt das Modell nicht
AUSGANG_MAX, AUSGANG_DATEI_MAX = 50 * 1024 ** 2, 5 * 1024 ** 2   # Ausgangszustand: nur Textdateien bis hierhin
VORSCHAU_PORT = int(os.environ.get("KI_VORSCHAU_PORT", "8196"))

# Code-Modelle in Ollama: klein genug, um ganz in die 16-GB-Karte zu passen (das erste installierte ist Standard).
# Gedächtnis (num_ctx) in Tokens; „zeichen“ = wie viel Code das Modell höchstens auf einmal bekommt.
MODELLE = [
    {"name": "mimo-v2.6:9b", "titel": "MiMo-V2.6 9B", "gb": 6.6, "ctx": 65536, "zeichen": 150_000, "bedarf_gb": 9.5,
     "info": "Xiaomi, auf Programmieren trainiert (Basis Qwen3.5 9B), MIT-Lizenz. Braucht Ollama ab 0.40.15."},
    {"name": "qwen3.5:9b", "titel": "Qwen3.5 9B", "gb": 6.6, "ctx": 65536, "zeichen": 150_000, "bedarf_gb": 9.5,
     "info": "Alibaba, Allrounder mit guten Code-Kenntnissen, Apache-2.0-Lizenz."},
    {"name": "gpt-oss:20b", "titel": "gpt-oss 20B", "gb": 13, "ctx": 32768, "zeichen": 70_000, "stufen": True,
     "bedarf_gb": 14.5,
     "info": "OpenAI, größer und passt nur knapp in die Karte – daher mit kleinerem Gedächtnis."},
    # KI-Kiste (W7900, 48 GB): die dort installierten Code-Modelle. Hinten angehängt, damit am PC alles bleibt, wie es
    # war; auf kiste ist keins der oberen installiert, dort ist das erste hiervon der Standard.
    {"name": "qwen3.6:27b-coding", "titel": "Qwen3.6 27B Coding", "gb": 17.4, "ctx": 32768, "zeichen": 90_000,
     "bedarf_gb": 22, "info": "Alibaba, Allround-Modell mit Coding-Schwerpunkt (27,3 Mrd.). Auf der KI-Kiste."},
    {"name": "qwen3-coder:30b", "titel": "Qwen3-Coder 30B", "gb": 18.6, "ctx": 32768, "zeichen": 90_000,
     "bedarf_gb": 23, "info": "Alibaba, reines Code-Modell, schnell (30,5 Mrd., 3,3 aktiv). Auf der KI-Kiste."},
    {"name": "gemma4:26b-a4b", "titel": "Gemma 4 26B", "gb": 18.7, "ctx": 32768, "zeichen": 90_000,
     "bedarf_gb": 23, "info": "Google, Experten-Aufbau (25,2 Mrd., ca. 4 aktiv). Auf der KI-Kiste."},
]

CFG = {"ollama": "http://127.0.0.1:11434", "ergebnisse": os.path.expanduser("~/ki-studio/Ergebnisse"),
       "studio": os.path.expanduser("~/ki-studio"), "einreihen": None, "austragen": None, "grafik_frei": None,
       "zeigen": None}
LOCK = threading.RLock()
AUFTRAEGE = {}       # Kennung → Modell-Auftrag (Prüfen, Ändern, Grundgerüst)
VORSCHLAEGE = {}     # Kennung → Änderungsvorschlag, der auf „Übernehmen“ oder „Verwerfen“ wartet
VORSCHAUEN = {}      # geheimer Name → {"root": Ordner oder None, "ueber": {Pfad: Text}} (Vorschau mit Änderung)
ORDNER_NAMEN = {}    # Ordner → geheimer Name seiner Vorschau (bleibt, solange die Brücke läuft)
_server = {"laeuft": None}


def einrichten(**werte):
    """Von der Brücke beim Start: Ollama-Adresse, Ergebnis-Ordner und ihre Warteschlange (einreihen/austragen)."""
    CFG.update({k: v for k, v in werte.items() if v is not None})


def websites_ordner():
    return os.path.join(CFG["ergebnisse"], "KI-Websites")


def sicherungen_ordner():
    return os.path.join(websites_ordner(), "Sicherungen")


def zustand_datei():
    return os.path.join(CFG["studio"], "code-werkstatt.json")


# --- Ordner und Pfade prüfen ----------------------------------------------------------------------------------------

def _drin(pfad, oben):
    return pfad == oben or pfad.startswith(oben.rstrip("/") + "/")


def ordner_pruefen(pfad, neu=False):
    """Der Website-Ordner als echter, absoluter Pfad – oder ValueError mit verständlichem Grund.
    neu=True: der Ordner darf noch fehlen (Grundgerüst), wird aber nach denselben Regeln geprüft."""
    if not isinstance(pfad, str) or not pfad.strip() or "\x00" in pfad or len(pfad) > 1000:
        raise ValueError("Bitte einen Ordner angeben.")
    pfad = os.path.expanduser(pfad.strip())
    if not os.path.isabs(pfad):
        raise ValueError("Bitte den vollständigen Pfad angeben, zum Beispiel /home/hendrik/Websites/meine-seite.")
    echt = os.path.realpath(pfad)
    if not neu and not os.path.isdir(echt):
        raise ValueError("Diesen Ordner gibt es nicht.")
    home = os.path.realpath(os.path.expanduser("~"))
    erlaubt_draussen = ("/run/media/", "/media/", "/mnt/", "/tmp/")  # USB-Sticks, zweite Platte, Testordner
    if echt == home or _drin(home, echt):
        raise ValueError("Bitte nicht den ganzen Benutzerordner, sondern den Ordner, in dem nur die Website liegt.")
    if _drin(echt, home):
        teile = os.path.relpath(echt, home).split(os.sep)
        if any(t.startswith(".") for t in teile):
            raise ValueError("Versteckte Ordner (zum Beispiel Einstellungen) sind gesperrt.")
        if len(teile) == 1 and teile[0] in GANZE_ORDNER:
            raise ValueError(f"„{teile[0]}“ ist ein ganzer persönlicher Ordner – bitte den Unterordner mit der "
                             "Website wählen.")
    elif not any(echt.startswith(o) and len(echt) > len(o) for o in erlaubt_draussen):
        raise ValueError("Dieser Ordner ist gesperrt: Websites bitte im eigenen Benutzerordner oder auf einem "
                         "USB-Stick bearbeiten.")
    if any(_drin(echt, s) for s in SYSTEM_ORDNER) or echt == "/":
        raise ValueError("Systemordner sind gesperrt.")
    # das KI-Studio selbst nie (fest ~/ki-studio, dazu der eingestellte Ordner) – nur Websites unter seinen Ergebnissen
    for studio in {os.path.realpath(CFG["studio"]), os.path.realpath(os.path.expanduser("~/ki-studio"))}:
        if not (_drin(echt, studio) or _drin(studio, echt)):
            continue
        frei = {os.path.realpath(os.path.join(studio, "Ergebnisse")), os.path.realpath(CFG["ergebnisse"])}
        if not any(_drin(echt, e) and echt != e for e in frei):
            raise ValueError("Das KI-Studio selbst ist gesperrt – nur Websites unter Ergebnisse dürfen hier bearbeitet "
                             "werden.")
    if _drin(echt, os.path.realpath(sicherungen_ordner())):
        raise ValueError("Das ist der Ordner mit den Sicherungen – bitte die Website selbst wählen.")
    if echt == os.path.realpath(websites_ordner()):
        raise ValueError("Das ist der Sammelordner aller Websites – bitte eine einzelne Website darin wählen.")
    return echt


_NAME_TEIL = re.compile(r"[\w\- .()+@,&'äöüÄÖÜß]+")


def datei_pfad(root, rel, schreiben=False):
    """(voller Pfad, sauberer relativer Pfad) einer Datei im Website-Ordner – oder ValueError.
    Kein „..“, nichts Absolutes, nichts Verstecktes, keine Verknüpfung auf dem Weg; schreiben nur Textdateien."""
    if not isinstance(rel, str) or not rel.strip() or len(rel) > 300 or "\x00" in rel:
        raise ValueError("Ungültiger Dateiname.")
    rel = rel.strip().replace("\\", "/")
    if rel.startswith(("/", "~")) or re.match(r"^[a-zA-Z]:", rel):
        raise ValueError(f"„{rel}“: nur Pfade innerhalb des Website-Ordners sind erlaubt.")
    teile = [t for t in rel.split("/") if t not in ("", ".")]
    if not teile or len(teile) > 12:
        raise ValueError(f"„{rel}“ ist kein gültiger Dateipfad.")
    for teil in teile:
        if teil == ".." or teil.startswith(".") or not _NAME_TEIL.fullmatch(teil) or len(teil) > 120:
            raise ValueError(f"„{rel}“: dieser Pfad ist nicht erlaubt.")
    endung = os.path.splitext(teile[-1])[1].lower()
    if schreiben and endung not in TEXT_ENDUNGEN:
        raise ValueError(f"„{rel}“: das Modell darf nur Web-Textdateien schreiben ({', '.join(sorted(TEXT_ENDUNGEN))}).")
    voll = root
    for teil in teile:
        voll = os.path.join(voll, teil)
        if os.path.islink(voll):
            raise ValueError(f"„{rel}“ führt über eine Verknüpfung – das ist gesperrt.")
    if not _drin(os.path.realpath(voll), root) or os.path.realpath(voll) == root:
        raise ValueError(f"„{rel}“ liegt nicht im Website-Ordner.")
    return voll, "/".join(teile)


def lesen(voll):
    """Textdatei → (Text mit \\n, Zeilenende) – Zeilenende "\\r\\n" bleibt beim Zurückschreiben erhalten."""
    with open(voll, "rb") as fh:
        roh = fh.read(MAX_LESEN * 4 + 1)
    if len(roh) > MAX_LESEN * 4:
        raise ValueError("Die Datei ist zu groß.")
    text = roh.decode("utf-8", errors="replace")
    ende = "\r\n" if "\r\n" in text else "\n"
    return text.replace("\r\n", "\n"), ende


def pruefsumme(text):
    return None if text is None else hashlib.sha256(text.encode("utf-8")).hexdigest()


def aktueller_text(root, rel):
    """Der heutige Inhalt (mit \\n) oder None, wenn es die Datei nicht gibt."""
    voll, _ = datei_pfad(root, rel)
    if not os.path.isfile(voll):
        return None
    return lesen(voll)[0]


def dateien_auflisten(root):
    """Alle Dateien der Website (ohne Verstecktes, node_modules …), sortiert – oder ValueError, wenn zu groß."""
    liste, anzahl, summe = [], 0, 0
    for ordner, unter, dateien in os.walk(root):
        unter[:] = sorted(u for u in unter if not u.startswith(".") and u not in UEBERSPRINGEN
                          and not os.path.islink(os.path.join(ordner, u)))
        for name in sorted(dateien):
            voll = os.path.join(ordner, name)
            if name.startswith(".") or os.path.islink(voll):
                continue
            try:
                info = os.stat(voll)
            except OSError:
                continue
            anzahl, summe = anzahl + 1, summe + info.st_size
            if anzahl > MAX_DATEIEN or summe > MAX_BYTES:
                raise ValueError("Dieser Ordner ist zu groß für eine Website (mehr als 5000 Dateien oder 2 GB) – "
                                 "bitte den Ordner wählen, in dem nur die Website liegt.")
            endung = os.path.splitext(name)[1].lower()
            liste.append({"pfad": os.path.relpath(voll, root).replace(os.sep, "/"), "groesse": info.st_size,
                          "text": endung in TEXT_ENDUNGEN, "zeit": int(info.st_mtime), "_ns": info.st_mtime_ns})
    return liste


def stand_von(liste):
    """Fingerabdruck des Ordners: ändert sich, sobald irgendwer eine Datei ändert (für die Live-Vorschau)."""
    h = hashlib.sha1()
    for eintrag in liste:
        h.update(f"{eintrag['pfad']}|{eintrag['groesse']}|{eintrag['_ns']}\n".encode())
    return h.hexdigest()[:16]


def ohne_intern(liste):
    return [{k: v for k, v in e.items() if not k.startswith("_")} for e in liste]


# --- Zustand: zuletzt benutzte Ordner und gewähltes Modell ------------------------------------------------------------

def zustand_lesen():
    try:
        with open(zustand_datei(), encoding="utf-8") as fh:
            daten = json.load(fh)
        return daten if isinstance(daten, dict) else {}
    except (OSError, ValueError):
        return {}


def zustand_schreiben(daten):
    tmp = zustand_datei() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(daten, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, zustand_datei())


def zuletzt_merken(root):
    with LOCK:
        daten = zustand_lesen()
        liste = [p for p in daten.get("zuletzt") or [] if isinstance(p, str) and p != root]
        daten["zuletzt"] = [root, *liste][:8]
        zustand_schreiben(daten)


def zuletzt():
    liste = []
    for pfad in zustand_lesen().get("zuletzt") or []:
        if isinstance(pfad, str) and os.path.isdir(pfad):
            liste.append({"pfad": pfad, "name": os.path.basename(pfad)})
    return liste


# --- Sicherungen und Verlauf ----------------------------------------------------------------------------------------

def _sauberer_name(text, laenge=60):
    text = re.sub(r"[^\w\- äöüÄÖÜß.,()+&]+", " ", str(text or "")).strip(" .")
    return re.sub(r"\s+", " ", text)[:laenge].strip(" .") or "website"


def sicherung_von(root):
    """Ordner mit den Sicherungen dieser Website: Sicherungen/<Ordnername>-<Kennung>."""
    kennung = hashlib.sha1(root.encode()).hexdigest()[:6]
    return os.path.join(sicherungen_ordner(), f"{_sauberer_name(os.path.basename(root), 40)}-{kennung}")


def ausgangszustand_sichern(root, liste):
    """Beim ersten Öffnen: alle Textdateien, wie sie waren (Bilder ändert die Werkstatt nie)."""
    ziel = sicherung_von(root)
    if os.path.isdir(os.path.join(ziel, "Ausgangszustand")):
        return False
    os.makedirs(ziel, exist_ok=True)
    with open(os.path.join(ziel, "LIESMICH.txt"), "w", encoding="utf-8") as fh:
        fh.write("Sicherungen der Code-Werkstatt (KI-Studio) für diesen Website-Ordner:\n"
                 f"{root}\n\n"
                 "Ausgangszustand/   alle Textdateien, wie sie beim ersten Öffnen waren\n"
                 "<Datum Zeit – Auftrag>/vorher/   die Dateien vor dieser Änderung\n"
                 "<Datum Zeit – Auftrag>/nachher/  die Dateien nach dieser Änderung\n"
                 "„Rückgängig“ im Studio holt den Stand aus vorher/ zurück.\n")
    teil = os.path.join(ziel, "Ausgangszustand.teil")
    shutil.rmtree(teil, ignore_errors=True)
    summe = 0
    for eintrag in liste:
        if not eintrag["text"] or eintrag["groesse"] > AUSGANG_DATEI_MAX or summe + eintrag["groesse"] > AUSGANG_MAX:
            continue
        quelle, rel = datei_pfad(root, eintrag["pfad"])
        kopie = os.path.join(teil, rel)
        os.makedirs(os.path.dirname(kopie), exist_ok=True)
        shutil.copy2(quelle, kopie)
        summe += eintrag["groesse"]
    os.makedirs(teil, exist_ok=True)
    os.replace(teil, os.path.join(ziel, "Ausgangszustand"))
    return True


def verlauf(root, anzahl=40):
    """Die übernommenen Änderungen dieser Website, neueste zuerst."""
    ordner = sicherung_von(root)
    eintraege = []
    try:
        namen = sorted(os.listdir(ordner), reverse=True)
    except OSError:
        return []
    for name in namen:
        datei = os.path.join(ordner, name, "aenderung.json")
        try:
            with open(datei, encoding="utf-8") as fh:
                info = json.load(fh)
        except (OSError, ValueError):
            continue
        eintraege.append({"id": name, "zeit": info.get("zeit"), "auftrag": info.get("auftrag") or "",
                          "art": info.get("art") or "aendern", "modell": info.get("modell") or "",
                          "status": info.get("status") or "aktiv",
                          "dateien": [{"pfad": d["pfad"], "neu": bool(d.get("neu"))} for d in info.get("dateien") or []]})
        if len(eintraege) >= anzahl:
            break
    return eintraege


def _eintrag_ordner(root, eintrag):
    if not isinstance(eintrag, str) or "/" in eintrag or eintrag.startswith(".") or not eintrag.strip():
        raise ValueError("Diesen Verlaufseintrag gibt es nicht.")
    ordner = os.path.join(sicherung_von(root), eintrag)
    if not os.path.isfile(os.path.join(ordner, "aenderung.json")):
        raise ValueError("Diesen Verlaufseintrag gibt es nicht (mehr).")
    return ordner


def schreiben(root, rel, text, ende="\n"):
    """Eine Textdatei sicher schreiben: erst in eine Hilfsdatei daneben, dann in einem Schritt ersetzen."""
    voll, rel = datei_pfad(root, rel, schreiben=True)
    ordner = os.path.dirname(voll)
    os.makedirs(ordner, exist_ok=True)
    if not _drin(os.path.realpath(ordner), root):
        raise ValueError(f"„{rel}“ liegt nicht im Website-Ordner.")
    modus = os.stat(voll).st_mode & 0o777 if os.path.isfile(voll) else 0o644
    tmp = os.path.join(ordner, f".{os.path.basename(voll)}.{uuid.uuid4().hex[:8]}.teil")
    with open(tmp, "w", encoding="utf-8", newline="") as fh:
        fh.write(text.replace("\n", ende) if ende != "\n" else text)
    os.chmod(tmp, modus)
    os.replace(tmp, voll)


def _kopie_ablegen(ordner, rel, text):
    ziel = os.path.join(ordner, rel)
    os.makedirs(os.path.dirname(ziel), exist_ok=True)
    with open(ziel, "w", encoding="utf-8", newline="") as fh:
        fh.write(text)


def vorschlag_uebernehmen(vorschlag_id):
    with LOCK:
        vorschlag = VORSCHLAEGE.get(vorschlag_id)
        if not vorschlag:
            raise ValueError("Diesen Vorschlag gibt es nicht mehr (die Brücke wurde neu gestartet oder er wurde schon "
                             "übernommen) – bitte noch einmal erstellen.")
        if vorschlag["art"] == "geruest":
            return _geruest_anlegen(vorschlag_id, vorschlag)
        root = ordner_pruefen(vorschlag["root"])
        # Hat jemand die Dateien seit dem Vorschlag geändert? Dann nicht überschreiben.
        enden = {}
        for rel, d in vorschlag["dateien"].items():
            voll, _ = datei_pfad(root, rel, schreiben=True)
            heute, ende = lesen(voll) if os.path.isfile(voll) else (None, "\n")
            if pruefsumme(heute) != pruefsumme(d["vorher"]):
                raise ValueError(f"„{rel}“ wurde seit dem Vorschlag geändert – bitte den Vorschlag verwerfen und neu "
                                 "erstellen, damit nichts verloren geht.")
            enden[rel] = ende
        zeit = time.time()
        name = time.strftime("%Y-%m-%d %H-%M-%S", time.localtime(zeit)) + " – " + _sauberer_name(vorschlag["auftrag"], 50)
        ordner = os.path.join(sicherung_von(root), name)
        os.makedirs(ordner, exist_ok=False)
        for rel, d in vorschlag["dateien"].items():
            if d["vorher"] is not None:
                _kopie_ablegen(os.path.join(ordner, "vorher"), rel, d["vorher"])
            _kopie_ablegen(os.path.join(ordner, "nachher"), rel, d["nachher"])
        info = {"zeit": int(zeit), "auftrag": vorschlag["auftrag"], "art": "aendern", "modell": vorschlag["modell"],
                "status": "aktiv", "ordner": root,
                "dateien": [{"pfad": rel, "neu": d["vorher"] is None, "vorher": pruefsumme(d["vorher"]),
                             "nachher": pruefsumme(d["nachher"])} for rel, d in vorschlag["dateien"].items()]}
        _json_schreiben(os.path.join(ordner, "aenderung.json"), info)
        for rel, d in vorschlag["dateien"].items():
            schreiben(root, rel, d["nachher"], enden[rel])
        _vorschlag_weg(vorschlag_id)
        print(f"[werkstatt] übernommen: {name} ({len(vorschlag['dateien'])} Dateien) in {root}", flush=True)
        return {"ok": True, "eintrag": name, "verlauf": verlauf(root)}


def _json_schreiben(pfad, daten):
    tmp = pfad + ".teil"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(daten, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, pfad)


def rueckgaengig(root, eintrag, trotzdem=False, wiederherstellen=False):
    """Rückgängig: die Dateien aus vorher/ zurück (neue Dateien weg). Wiederherstellen: wieder nachher/.
    Hat jemand eine Datei inzwischen geändert, kommt erst {"konflikt": [...]} – mit trotzdem=True wird dieser Stand
    vorher noch in den Eintrag gesichert (Unterordner „vor dem Rückgängig“ bzw. „vor dem Wiederherstellen“)."""
    with LOCK:
        ordner = _eintrag_ordner(root, eintrag)
        with open(os.path.join(ordner, "aenderung.json"), encoding="utf-8") as fh:
            info = json.load(fh)
        soll_status = "aktiv" if wiederherstellen else "zurueckgenommen"
        if info.get("status", "aktiv") == soll_status:
            return {"ok": True, "verlauf": verlauf(root)}
        von, nach = ("vorher", "nachher") if wiederherstellen else ("nachher", "vorher")
        konflikt, heute = [], {}
        for d in info.get("dateien") or []:
            rel = d["pfad"]
            voll, rel = datei_pfad(root, rel, schreiben=True)
            heute[rel] = lesen(voll) if os.path.isfile(voll) else (None, "\n")
            if pruefsumme(heute[rel][0]) != d.get(von):
                konflikt.append(rel)
        if konflikt and not trotzdem:
            return {"konflikt": konflikt}
        if konflikt:
            ablage = os.path.join(ordner, "vor dem Wiederherstellen" if wiederherstellen else "vor dem Rückgängig")
            for rel in konflikt:
                if heute[rel][0] is not None:
                    _kopie_ablegen(ablage, rel, heute[rel][0])
        for d in info.get("dateien") or []:
            rel = d["pfad"]
            voll, rel = datei_pfad(root, rel, schreiben=True)
            quelle = os.path.join(ordner, nach, rel)
            if os.path.isfile(quelle):
                with open(quelle, encoding="utf-8", newline="") as fh:
                    schreiben(root, rel, fh.read().replace("\r\n", "\n"), heute[rel][1])
            elif os.path.isfile(voll):
                os.remove(voll)  # war neu: die Kopie liegt in nachher/
        info["status"] = soll_status
        info.setdefault("schritte", []).append({"zeit": int(time.time()), "was": soll_status})
        _json_schreiben(os.path.join(ordner, "aenderung.json"), info)
        print(f"[werkstatt] {'wiederhergestellt' if wiederherstellen else 'rückgängig'}: {eintrag} in {root}", flush=True)
        return {"ok": True, "verlauf": verlauf(root)}


# --- Vorschau-Server ------------------------------------------------------------------------------------------------

# localStorage gibt es in abgeschotteten Seiten nicht: ein Ersatz, der hält, solange die Seite offen ist; dazu meldet
# die Seite dem Studio, welche Unterseite gerade offen ist (nur der Pfad, nichts sonst)
VORSCHAU_SKRIPT = (
    b"<script>(function(){try{window.localStorage.getItem('x')}catch(e){function m(){var d={};return{getItem:"
    b"function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},"
    b"removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},"
    b"get length(){return Object.keys(d).length}}}try{Object.defineProperty(window,'localStorage',{value:m(),"
    b"configurable:true});Object.defineProperty(window,'sessionStorage',{value:m(),configurable:true})}catch(e){}}"
    b"try{parent.postMessage({codeWerkstattSeite:location.pathname.replace(/^\\/[^\\/]+\\//,'')},'*')}catch(e){}})();"
    b"</script>")


class VorschauHandler(BaseHTTPRequestHandler):
    server_version = "CodeWerkstattVorschau/1"

    def log_message(self, fmt, *args):
        pass  # jede Datei einzeln würde das Protokoll der Brücke zuschütten

    def do_GET(self):
        self.liefern(True)

    def do_HEAD(self):
        self.liefern(False)

    def _nein(self, status, text):
        daten = text.encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(daten)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(daten)

    def liefern(self, mit_inhalt):
        self.ohne_freigabe = False
        # Nur an diesen PC selbst adressiert: ein auf 127.0.0.1 umgebogener fremder Name (DNS-Rebinding) schickt
        # sich selbst als Host und wird abgewiesen
        if (self.headers.get("Host") or "").lower() not in (f"127.0.0.1:{VORSCHAU_PORT}", f"localhost:{VORSCHAU_PORT}"):
            return self._nein(403, "Nur lokal erreichbar.")
        # /<geheimer Name>/<Pfad>: fremde Seiten kennen den Namen nicht
        name, _, rel = unquote(urlparse(self.path).path).lstrip("/").partition("/")
        with LOCK:
            ziel = VORSCHAUEN.get(name)
            if ziel and re.search(r"\.html?$|/$|^$", rel):
                _server["zuletzt"] = name
            ersatz = None if ziel else VORSCHAUEN.get(_server.get("zuletzt") or "")
        if not ziel:
            # Verweise ab der Wurzel (/css/style.css) kennen den geheimen Namen nicht: die zuletzt geladene Seite
            # bekommt ihre Stile, Bilder und Schriften trotzdem – aber nie Skripte, Seiten oder Daten und ohne
            # Freigabe für andere Herkunft (fremde Seiten können nichts davon lesen)
            endung = os.path.splitext(name if not rel else rel)[1].lower()
            if not ersatz or endung not in BLOSS_ANZEIGEN:
                return self._nein(404, "Diese Vorschau gibt es nicht (mehr).")
            ziel, rel = ersatz, f"{name}/{rel}" if rel else name
            self.ohne_freigabe = True
        if rel == "" or rel.endswith("/"):
            rel += "index.html"
        inhalt, strom = None, None
        try:
            _, rel_sauber = datei_pfad(ziel["root"] or "/nirgends", rel)
        except ValueError:
            return self._nein(404, "Nicht gefunden.")
        if rel_sauber in ziel["ueber"]:
            inhalt = ziel["ueber"][rel_sauber].encode("utf-8")
        elif ziel["root"]:
            voll, _ = datei_pfad(ziel["root"], rel_sauber)
            if os.path.isdir(voll):
                voll, rel_sauber = os.path.join(voll, "index.html"), rel_sauber + "/index.html"
                if os.path.islink(voll):
                    return self._nein(404, "Nicht gefunden.")
            if os.path.isfile(voll):
                groesse = os.path.getsize(voll)
                if groesse > MAX_BYTES:
                    return self._nein(404, "Nicht gefunden.")
                if groesse > 4 * 1024 ** 2 and not rel_sauber.lower().endswith((".html", ".htm")):
                    strom = voll   # Videos und große Bilder stückweise, nicht ganz in den Speicher
                else:
                    with open(voll, "rb") as fh:
                        inhalt = fh.read()
        endung = os.path.splitext(rel_sauber)[1].lower()
        if (inhalt is None and not strom) or endung not in VORSCHAU_ENDUNGEN:
            return self._nein(404, "Nicht gefunden.")
        typ = MIME.get(endung) or mimetypes.guess_type(rel_sauber)[0] or "application/octet-stream"
        self.send_response(200)
        if endung in (".html", ".htm"):
            kopf = re.search(rb"<head[^>]*>", inhalt[:20000], re.I)
            stelle = kopf.end() if kopf else 0
            inhalt = inhalt[:stelle] + VORSCHAU_SKRIPT + inhalt[stelle:]
            self.send_header("Content-Security-Policy",
                             "sandbox allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock")
            typ += "; charset=utf-8"
        elif endung in (".svg", ".xml"):
            self.send_header("Content-Security-Policy", "sandbox")  # direkt geöffnet: keine Skripte
        elif typ.startswith("text/") or typ.endswith(("json", "javascript")):
            typ += "; charset=utf-8"
        self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(os.path.getsize(strom) if strom else len(inhalt)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        # die abgeschottete Seite hat die Herkunft „null“: Module, Schriften und fetch brauchen diese Freigabe.
        # Unbedenklich, weil nur antwortet, wer den geheimen Namen kennt.
        if not self.ohne_freigabe:
            self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        if not mit_inhalt:
            return
        try:
            if strom:
                with open(strom, "rb") as fh:
                    while block := fh.read(1024 ** 2):
                        self.wfile.write(block)
            else:
                self.wfile.write(inhalt)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        self._nein(405, "Die Vorschau zeigt nur Dateien.")

    do_PUT = do_DELETE = do_PATCH = do_OPTIONS = do_POST


def _server_starten():
    with LOCK:
        if _server["laeuft"]:
            return
        server = ThreadingHTTPServer(("127.0.0.1", VORSCHAU_PORT), VorschauHandler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True, name="werkstatt-vorschau").start()
        _server["laeuft"] = server
        print(f"[werkstatt] Vorschau auf 127.0.0.1:{VORSCHAU_PORT}", flush=True)


def vorschau_url(name):
    return f"http://127.0.0.1:{VORSCHAU_PORT}/{name}/"


def vorschau_fuer_ordner(root):
    _server_starten()
    with LOCK:
        name = ORDNER_NAMEN.get(root)
        if not name:
            name = secrets.token_hex(10)
            ORDNER_NAMEN[root] = name
            VORSCHAUEN[name] = {"root": root, "ueber": {}, "zeit": time.time()}
    return vorschau_url(name)


def vorschau_mit_aenderung(root, dateien):
    """Eine eigene Vorschau, in der die geänderten Dateien schon den neuen Stand haben (nur im Speicher)."""
    _server_starten()
    name = secrets.token_hex(10)
    with LOCK:
        VORSCHAUEN[name] = {"root": root, "ueber": {rel: d["nachher"] for rel, d in dateien.items()},
                            "zeit": time.time()}
    return name


def _vorschlag_weg(vorschlag_id):
    with LOCK:
        vorschlag = VORSCHLAEGE.pop(vorschlag_id, None)
        if vorschlag:
            VORSCHAUEN.pop(vorschlag.get("vorschau_name"), None)


# --- Schnell-Check ohne KI ------------------------------------------------------------------------------------------

_VERWEIS = re.compile(r"""(?:href|src|poster)\s*=\s*["']([^"'#?]+)""", re.I)
_CSS_URL = re.compile(r"""url\(\s*["']?([^"')#?]+)""", re.I)


def schnell_check(root, liste):
    """Einfache Prüfungen ohne Modell: fehlende Dateien, Sprache, Handy-Ansicht, Titel, Bildbeschreibungen."""
    punkte, vorhanden = [], {e["pfad"] for e in liste}

    def punkt(datei, schwere, bereich, titel, erklaerung, vorschlag):
        punkte.append({"datei": datei, "schwere": schwere, "bereich": bereich, "titel": titel,
                       "erklaerung": erklaerung, "vorschlag": vorschlag, "quelle": "Schnell-Check"})

    def fehlt(von, ziel):
        ziel = ziel.strip()
        if not ziel or re.match(r"^(?:[a-z][a-z0-9+.-]*:|//|\{|\$)", ziel, re.I):
            return False  # http:, mailto:, data:, Vorlagen-Platzhalter …
        basis = "" if ziel.startswith("/") else os.path.dirname(von)
        pfad = os.path.normpath(os.path.join(basis, unquote(ziel).lstrip("/"))).replace(os.sep, "/")
        if pfad.startswith(".."):
            return False
        return pfad not in vorhanden and f"{pfad}/index.html" not in vorhanden and pfad != "."

    for eintrag in liste:
        rel, endung = eintrag["pfad"], os.path.splitext(eintrag["pfad"])[1].lower()
        if endung not in (".html", ".htm", ".css") or eintrag["groesse"] > MAX_LESEN:
            continue
        try:
            text = aktueller_text(root, rel) or ""
        except (OSError, ValueError):
            continue
        if endung == ".css":
            fehlend = sorted({z for z in _CSS_URL.findall(text) if fehlt(rel, z)})
        else:
            fehlend = sorted({z for z in _VERWEIS.findall(text) if fehlt(rel, z)})
            if re.search(r"<html(?![^>]*\blang=)[^>]*>", text, re.I):
                punkt(rel, "niedrig", "Barrierefreiheit", "Sprache der Seite fehlt",
                      "Im <html>-Tag steht nicht, in welcher Sprache die Seite ist. Vorleseprogramme und Suchmaschinen "
                      "brauchen das.", 'Im <html>-Tag lang="de" ergänzen.')
            if not re.search(r"<meta[^>]+name=[\"']viewport", text, re.I):
                punkt(rel, "mittel", "Handy", "Handy-Ansicht nicht eingestellt",
                      "Ohne „viewport“-Angabe zeigen Handys die Seite winzig verkleinert an.",
                      'Im <head> <meta name="viewport" content="width=device-width, initial-scale=1"> ergänzen.')
            if not re.search(r"<title>\s*[^<\s]", text, re.I):
                punkt(rel, "mittel", "Suchmaschinen", "Seitentitel fehlt",
                      "Ohne <title> steht im Browser-Reiter und bei Google kein Name.", "Einen passenden <title> ergänzen.")
            ohne_alt = len(re.findall(r"<img(?![^>]*\balt\s*=)[^>]*>", text, re.I))
            if ohne_alt:
                punkt(rel, "mittel", "Barrierefreiheit",
                      f"{ohne_alt} Bild{'er' if ohne_alt > 1 else ''} ohne Beschreibung (alt)",
                      "Blinde Menschen und Suchmaschinen erfahren nicht, was auf dem Bild ist.",
                      "Jedem <img> ein kurzes alt=\"…\" geben (bei reinem Schmuck alt=\"\").")
        for ziel in fehlend[:8]:
            punkt(rel, "hoch", "Fehler", f"Datei fehlt: {ziel}",
                  f"{rel} verweist auf „{ziel}“, aber diese Datei gibt es im Ordner nicht. Der Link oder das Bild "
                  "funktioniert deshalb nicht.", f"Die Datei „{ziel}“ anlegen oder den Verweis korrigieren.")
    # rote Fahne (10.12.2026): Bilder oder Videos aus Modellen mit eingeschränkter Lizenz gehören nicht auf eine Website
    fahne = CFG.get("lizenz_fahne")
    medien = [e["pfad"] for e in liste if e["pfad"].lower().endswith(fahne.MEDIEN)][:300] if fahne else []
    for rel in medien:
        treffer, beleg = fahne.fuer_datei(os.path.join(root, rel))
        if treffer:
            punkt(rel, "hoch", "Lizenz", "Ergebnis mit roter Fahne – nicht veröffentlichen",
                  f"{fahne.fahnen_text(treffer)} (erkannt an: {beleg}). Diese Datei darf nicht auf eine Website.",
                  "Die Datei aus dem Website-Ordner nehmen oder durch ein Ergebnis ohne Lizenz-Einschränkung ersetzen.")
    return punkte


# --- Das Modell (Ollama) --------------------------------------------------------------------------------------------

def installierte_modelle():
    try:
        with urllib.request.urlopen(CFG["ollama"] + "/api/tags", timeout=5) as antwort:
            return {m["name"] for m in json.loads(antwort.read()).get("models") or []}
    except (urllib.error.URLError, ConnectionError, TimeoutError, ValueError):
        return None


def modelle():
    da = installierte_modelle()
    liste = [{**{k: v for k, v in m.items() if k not in ("ctx", "zeichen", "stufen")},
              "installiert": bool(da and m["name"] in da)} for m in MODELLE]
    standard = next((m["name"] for m in liste if m["installiert"]), None)
    return {"modelle": liste, "standard": standard, "ollama": da is not None}


def modell_waehlen(name):
    da = installierte_modelle()
    if da is None:
        raise ValueError("Ollama läuft nicht. Starte das KI-Studio neu.")
    for m in MODELLE:
        if (not name or m["name"] == name) and m["name"] in da:
            return m
    if name and any(m["name"] == name for m in MODELLE):
        raise ValueError(f"Das Modell {name} ist noch nicht installiert.")
    raise ValueError("Kein passendes Code-Modell installiert (zum Beispiel qwen3.5:9b).")


def _grafikspeicher():
    """(belegt, gesamt) in Bytes der größten Grafikkarte (amdgpu, aus /sys) – oder None."""
    beste = None
    for pfad in glob.glob("/sys/class/drm/card*/device/mem_info_vram_total"):
        try:
            with open(pfad) as fh:
                gesamt = int(fh.read())
            with open(pfad.replace("_total", "_used")) as fh:
                belegt = int(fh.read())
        except (OSError, ValueError):
            continue
        if not beste or gesamt > beste[1]:
            beste = (belegt, gesamt)
    return beste


def _ollama_geladen():
    try:
        with urllib.request.urlopen(CFG["ollama"] + "/api/ps", timeout=5) as antwort:
            return json.loads(antwort.read()).get("models") or []
    except (urllib.error.URLError, ConnectionError, TimeoutError, ValueError):
        return []


def _entladen(name):
    try:
        anfrage = urllib.request.Request(CFG["ollama"] + "/api/generate", method="POST",
                                         data=json.dumps({"model": name, "keep_alive": 0}).encode(),
                                         headers={"Content-Type": "application/json"})
        urllib.request.urlopen(anfrage, timeout=30).read()
    except (urllib.error.URLError, ConnectionError, TimeoutError, ValueError):
        pass


def grafik_bereit(auftrag):
    """Erst rechnen, wenn das Modell ganz in die Grafikkarte passt. Bild- und Videomodelle geben ihren Speicher erst
    kurz nach dem Freiräumen zurück; lädt Ollama zu früh, landet das Modell halb im Arbeitsspeicher und rechnet mit
    13 statt 45 Tokens pro Sekunde (19.11.2026). Ein so halb geladenes Modell wird entladen und frisch geladen."""
    modell = auftrag["modell"]
    geladen = _ollama_geladen()
    for m in geladen:
        if m.get("name") == modell["name"] and m.get("size_vram", 0) >= 0.98 * (m.get("size") or 1):
            return  # liegt schon ganz in der Karte
    bedarf = int(modell.get("bedarf_gb", 10) * 1024 ** 3)
    speicher = _grafikspeicher()
    if not speicher:
        return
    if speicher[1] - speicher[0] >= bedarf and not any(m.get("name") == modell["name"] for m in geladen):
        return
    auftrag["schritt"] = "wartet, bis die Grafikkarte frei ist …"
    for m in geladen:   # andere ruhende Sprachmodelle und das halb ausgelagerte eigene
        _entladen(m["name"])
    for _ in range(60):
        if auftrag["abbrechen"].is_set():
            raise Abgebrochen()
        speicher = _grafikspeicher()
        if not speicher or speicher[1] - speicher[0] >= bedarf:
            return
        time.sleep(0.5)
    frei = (speicher[1] - speicher[0]) / 1024 ** 3
    print(f"[werkstatt] Grafikkarte nur {frei:.1f} GB frei – das Modell rechnet teils im Arbeitsspeicher", flush=True)
    auftrag["hinweis"] = "Die Grafikkarte war belegt – das Modell rechnet teils im Arbeitsspeicher (langsamer)."


def modell_fragen(auftrag, nachrichten, *, format=None, temperatur=0.2, max_tokens=14000):
    """Ein Gespräch mit dem Modell, Wort für Wort gelesen (Fortschritt im Auftrag; Abbrechen trennt die Verbindung)."""
    modell = auftrag["modell"]
    koerper = {"model": modell["name"], "stream": True, "keep_alive": "5m", "messages": nachrichten,
               "options": {"num_ctx": modell["ctx"], "temperature": temperatur, "num_predict": max_tokens}}
    if modell.get("stufen"):
        koerper["think"] = "medium" if auftrag["denken"] else "low"   # gpt-oss denkt immer, nur verschieden lang
    else:
        koerper["think"] = bool(auftrag["denken"])
    if format:
        koerper["format"] = format
    anfrage = urllib.request.Request(CFG["ollama"] + "/api/chat", data=json.dumps(koerper).encode(),
                                     headers={"Content-Type": "application/json"}, method="POST")
    teile, statistik = [], {}
    auftrag["schritt"] = "Modell wird geladen …"
    try:
        with urllib.request.urlopen(anfrage, timeout=900) as antwort:
            for zeile in antwort:
                if auftrag["abbrechen"].is_set():
                    raise Abgebrochen()
                daten = json.loads(zeile)
                if daten.get("error"):
                    raise ValueError(daten["error"])
                nachricht = daten.get("message") or {}
                if nachricht.get("thinking"):
                    auftrag["denk_zeichen"] += len(nachricht["thinking"])
                    auftrag["schritt"] = "denkt nach …"
                if nachricht.get("content"):
                    teile.append(nachricht["content"])
                    auftrag["zeichen"] += len(nachricht["content"])
                    auftrag["schritt"] = auftrag.get("schreibt") or "schreibt …"
                if daten.get("done"):
                    statistik = daten
    except urllib.error.HTTPError as fehler:
        if fehler.code == 404:
            raise ValueError(f"Das Modell {modell['name']} ist nicht installiert.") from fehler
        raise ValueError(f"Ollama meldet einen Fehler ({fehler.code}).") from fehler
    except urllib.error.URLError as fehler:
        raise ValueError("Ollama läuft nicht. Starte das KI-Studio neu.") from fehler
    auftrag["tokens"] += statistik.get("eval_count") or 0
    return "".join(teile)


class Abgebrochen(Exception):
    pass


def _sprache(rel):
    return {".html": "html", ".htm": "html", ".css": "css", ".js": "javascript", ".mjs": "javascript",
            ".json": "json", ".svg": "svg", ".md": "markdown", ".php": "php", ".ts": "typescript",
            ".tsx": "tsx", ".jsx": "jsx", ".scss": "scss", ".vue": "vue", ".xml": "xml"}.get(
        os.path.splitext(rel)[1].lower(), "")


def kontext(root, liste, budget, wichtig=()):
    """Der Code für das Modell: die wichtigsten Textdateien ganz, die übrigen nur als Name.
    Reihenfolge: ausdrücklich gewählte / im Auftrag genannte Dateien, index.html, HTML, CSS, JS, Rest."""
    def rang(e):
        p = e["pfad"]
        name = os.path.basename(p).lower()
        endung = os.path.splitext(p)[1].lower()
        return (0 if p in wichtig else 1, 0 if name in ("index.html", "index.htm") else 1,
                {".html": 0, ".htm": 0, ".css": 1, ".js": 2, ".mjs": 2}.get(endung, 3), p.count("/"), p)
    gezeigt, nur_name, teile, rest = [], [], [], budget
    for e in sorted(liste, key=rang):
        p = e["pfad"]
        if not e["text"] or re.search(r"\.min\.(?:js|css)$", p) or e["groesse"] > MAX_MODELL_DATEI:
            nur_name.append(p)
            continue
        try:
            text = aktueller_text(root, p) or ""
        except (OSError, ValueError):
            continue
        if len(text) + 200 > rest:
            nur_name.append(p)
            continue
        rest -= len(text) + 200
        gezeigt.append(p)
        teile.append(f"{p}\n```{_sprache(p)}\n{text}\n```")
    text = "Files of the website (complete content):\n\n" + "\n\n".join(teile)
    if nur_name:
        text += ("\n\nOther files in the folder (content not shown – images, libraries or too big):\n"
                 + "\n".join(f"- {p}" for p in sorted(nur_name)[:300]))
    return text, gezeigt


SYSTEM_AENDERN = """You are an expert web developer who edits an existing website. You get the files of the project. \
Make exactly the change the user asks for, nothing more. Keep the existing structure, language, naming and formatting.

Reply in this format:
1. First 1-3 short sentences in German that explain the change in plain words for a beginner.
2. Then one SEARCH/REPLACE block per change, like this:

css/style.css
```
<<<<<<< SEARCH
.logo { height: 48px; }
=======
.logo { height: 56px; }
>>>>>>> REPLACE
```

Rules:
- The line before each block is the file path relative to the project folder.
- The SEARCH part must be copied character for character from the current file, including indentation. Keep it \
short: only the lines that change plus one line around them, and make sure it occurs only once in the file.
- To create a new file, leave the SEARCH part empty and put the complete new file into the REPLACE part.
- Only text files inside the project (.html, .css, .js, .json, .svg, .md, .txt). Never absolute paths, never "..".
- Never delete files and do not change files that need no change.
- Images cannot be created; use CSS, inline SVG or existing images instead.
- If the request is unclear or impossible, explain why in German and write no blocks."""

SYSTEM_PRUEFEN = """You are a senior web developer and do a code review of a website for a beginner. Look for real \
problems: bugs and broken links, layout problems on phones, accessibility, search engine basics (title, \
description, headings), security (e.g. innerHTML with outside data, target=_blank without rel), performance and \
clearly outdated or messy code. Do not invent problems, do not list matters of taste, and do not repeat the points \
of the automatic check that the user already has. At most 10 points, the most important first.
Write everything in German, in simple words without jargon. "titel" is a short headline, "erklaerung" says in one or \
two sentences why it matters, "vorschlag" says concretely what should be changed (it is given to a code model as \
instruction). "datei" is the relative path of the file. "zusammenfassung" is 1-3 sentences about the overall state."""

PRUEF_FORMAT = {
    "type": "object",
    "properties": {
        "zusammenfassung": {"type": "string"},
        "punkte": {"type": "array", "items": {"type": "object", "properties": {
            "datei": {"type": "string"},
            "schwere": {"type": "string", "enum": ["hoch", "mittel", "niedrig"]},
            "bereich": {"type": "string", "enum": ["Fehler", "Darstellung", "Handy", "Barrierefreiheit",
                                                   "Suchmaschinen", "Sicherheit", "Leistung", "Code-Qualität"]},
            "titel": {"type": "string"},
            "erklaerung": {"type": "string"},
            "vorschlag": {"type": "string"}},
            "required": ["datei", "schwere", "bereich", "titel", "erklaerung", "vorschlag"]}}},
    "required": ["zusammenfassung", "punkte"]}

SYSTEM_GERUEST = """You are an expert web designer and front-end developer. Create a complete, modern, responsive \
static website from scratch with plain HTML, CSS and JavaScript (no frameworks, no build step, no CDN). Use semantic \
HTML5, <html lang="de"> unless another language is asked for, a meta viewport, a <title> and a meta description on \
every page, accessible markup (alt texts, labels, good contrast, visible focus), mobile-first CSS with custom \
properties (CSS variables) for colors and fonts, a navigation that works on phones (menu button), and small, clean \
JavaScript. Do not reference image files: use CSS gradients, inline SVG or emoji instead. Write realistic content in \
the language of the description (no lorem ipsum). Keep the code tidy and commented where it helps a beginner.

Reply with exactly these files, each as a path line followed by one fenced code block, and nothing else:

FILE: index.html
```html
...
```

FILE: css/style.css
```css
...
```

FILE: js/main.js
```javascript
...
```"""


# --- Antworten des Modells lesen ----------------------------------------------------------------------------------------

_BLOCK = re.compile(r"^[ \t]*<{5,9}[ \t]*SEARCH[^\n]*\n(.*?)^[ \t]*={5,9}[ \t]*\n(.*?)^[ \t]*>{5,9}[ \t]*REPLACE[^\n]*$",
                    re.M | re.S)
_DATEI_ZEILE = re.compile(r"^[\s#*>`'\"-]*(?:(?:file|datei|path|pfad)\s*[:=]\s*)?[`'\"*]*"
                          r"([\w\-. /äöüÄÖÜß()+@,&]+\.[A-Za-z0-9]{1,12})[`'\"*:]*\s*$", re.I)
_DATEI_KOPF = re.compile(r"^[ \t#*>]*(?:FILE|DATEI)\s*:\s*[`'\"*]*([^\n`'\"*]+?)[`'\"*]*[ \t]*$", re.M | re.I)


def _pfad_aus_text(text):
    """Der Dateipfad aus den Zeilen vor einem Block (die letzte Zeile, die wie ein Pfad aussieht)."""
    for zeile in reversed(text.strip("\n").split("\n")[-4:]):
        zeile = zeile.strip()
        if not zeile:
            continue
        if zeile.startswith("```"):
            rest = zeile.strip("`").split(None, 1)   # ```css css/style.css
            zeile = rest[1] if len(rest) > 1 else ""
            if not zeile:
                continue
        treffer = _DATEI_ZEILE.match(zeile)
        if treffer:
            return treffer.group(1).strip()
        return None
    return None


def bloecke_lesen(antwort):
    """[(Pfad oder None, suchen, ersetzen)] aus SEARCH/REPLACE-Blöcken; dazu die Erklärung davor."""
    bloecke, pos, letzter = [], 0, None
    erste = None
    for treffer in _BLOCK.finditer(antwort):
        davor = antwort[pos:treffer.start()]
        if erste is None:
            erste = treffer.start()
        pfad = _pfad_aus_text(davor) or letzter
        bloecke.append((pfad, treffer.group(1), treffer.group(2)))
        letzter, pos = pfad, treffer.end()
    erklaerung = antwort[:erste] if erste is not None else antwort
    if erste is not None:
        # der Pfad des ersten Blocks gehört nicht zur Erklärung
        zeilen = erklaerung.rstrip().split("\n")
        while zeilen and (not zeilen[-1].strip() or zeilen[-1].strip().startswith("```")
                          or _DATEI_ZEILE.match(zeilen[-1].strip())):
            zeilen.pop()
        erklaerung = "\n".join(zeilen)
    return bloecke, _erklaerung_saeubern(erklaerung)


def dateien_lesen(antwort):
    """[(Pfad, Inhalt)] aus „FILE: pfad“ + Codeblock (Grundgerüst). Ein Block endet am schließenden ``` – oder
    spätestens an der nächsten FILE-Zeile: das Modell vergisst das Schließen manchmal (19.11.2026: sonst landete das
    ganze CSS in der index.html)."""
    koepfe = list(_DATEI_KOPF.finditer(antwort))
    dateien = []
    for i, kopf in enumerate(koepfe):
        teil = antwort[kopf.end():koepfe[i + 1].start() if i + 1 < len(koepfe) else len(antwort)]
        auf = re.search(r"^[ \t]*```[^\n]*\n", teil, re.M)
        if not auf:
            continue
        inhalt = teil[auf.end():]
        zu = re.search(r"^[ \t]*```[ \t]*$", inhalt, re.M)
        if zu:
            inhalt = inhalt[:zu.start()]
        if inhalt.strip():
            dateien.append((kopf.group(1).strip(), inhalt.rstrip() + "\n"))
    return dateien


def seiten_verbinden(dateien):
    """Grundgerüst: jede Seite bindet css/style.css und js/main.js ein, auch wenn das Modell es vergessen hat."""
    for rel, d in dateien.items():
        if not rel.lower().endswith((".html", ".htm")):
            continue
        tiefe = "../" * rel.count("/")
        seite = d["nachher"]
        if "css/style.css" in dateien and "style.css" not in seite:
            zeile = f'<link rel="stylesheet" href="{tiefe}css/style.css">'
            seite = re.sub(r"</head>", f"  {zeile}\n</head>", seite, count=1, flags=re.I) if re.search(
                r"</head>", seite, re.I) else zeile + "\n" + seite
        if "js/main.js" in dateien and "main.js" not in seite:
            zeile = f'<script src="{tiefe}js/main.js" defer></script>'
            seite = re.sub(r"</body>", f"  {zeile}\n</body>", seite, count=1, flags=re.I) if re.search(
                r"</body>", seite, re.I) else seite + zeile + "\n"
        d["nachher"] = seite


def _erklaerung_saeubern(text):
    text = re.sub(r"```.*?(```|$)", "", text, flags=re.S).strip()
    text = re.sub(r"^\s*(?:\d+\.\s*)?(?:Erklärung|Explanation)\s*:?\s*", "", text, flags=re.I)
    return text[:1500].strip()


def ersetzen(inhalt, suchen, neu):
    """SEARCH → REPLACE in einem Text. Erst genau, dann ohne Leerzeichen am Zeilenende, dann ohne Einrückung
    (die Einrückung der Fundstelle wird übernommen). None, wenn die Stelle nicht zu finden ist."""
    if suchen in inhalt and suchen.strip():
        return inhalt.replace(suchen, neu, 1)
    s_zeilen = suchen.split("\n")
    while s_zeilen and not s_zeilen[-1].strip():
        s_zeilen.pop()
    while s_zeilen and not s_zeilen[0].strip():
        s_zeilen.pop(0)
    if not s_zeilen:
        return None
    n_zeilen = neu.split("\n")
    if n_zeilen and n_zeilen[-1] == "":
        n_zeilen.pop()
    zeilen = inhalt.split("\n")
    for norm in (str.rstrip, str.strip):
        ziel = [norm(z) for z in s_zeilen]
        for start in range(0, len(zeilen) - len(s_zeilen) + 1):
            if [norm(z) for z in zeilen[start:start + len(s_zeilen)]] != ziel:
                continue
            if norm is str.strip:
                ist = re.match(r"\s*", zeilen[start]).group(0)
                war = re.match(r"\s*", s_zeilen[0]).group(0)
                n_zeilen = [(ist + z[len(war):] if z.startswith(war) else ist + z.lstrip()) if z.strip() else z
                            for z in n_zeilen]
            return "\n".join(zeilen[:start] + n_zeilen + zeilen[start + len(s_zeilen):])
    return None


def bloecke_anwenden(root, bloecke, dateien, fehler):
    """Die Blöcke auf den Stand in `dateien` ({Pfad: {"vorher", "nachher"}}) anwenden; Fehlschläge in `fehler`."""
    for pfad, suchen, neu in bloecke:
        if not pfad:
            fehler.append({"datei": "?", "grund": "Das Modell hat nicht gesagt, welche Datei es ändern will.",
                           "suchen": suchen[:300]})
            continue
        try:
            voll, rel = datei_pfad(root, pfad, schreiben=True)
        except ValueError as grund:
            fehler.append({"datei": pfad, "grund": str(grund), "suchen": suchen[:300]})
            continue
        if rel not in dateien:
            vorher = lesen(voll)[0] if os.path.isfile(voll) else None
            dateien[rel] = {"vorher": vorher, "nachher": vorher}
        stand = dateien[rel]["nachher"]
        if not suchen.strip():
            # leerer SEARCH-Teil: neue Datei – oder die ganze Datei neu (sieht man im Vergleich)
            dateien[rel]["nachher"] = neu if neu.endswith("\n") else neu + "\n"
            continue
        if stand is None:
            fehler.append({"datei": rel, "grund": "Diese Datei gibt es nicht.", "suchen": suchen[:300]})
            continue
        ergebnis = ersetzen(stand, suchen, neu)
        if ergebnis is None:
            fehler.append({"datei": rel, "grund": "Die Stelle, die das Modell ändern wollte, steht so nicht in der Datei.",
                           "suchen": suchen[:600]})
            continue
        dateien[rel]["nachher"] = ergebnis
    # was am Ende gleich geblieben ist, ist keine Änderung
    for rel in [r for r, d in dateien.items() if d["vorher"] == d["nachher"]]:
        dateien.pop(rel)


def vergleich(vorher, nachher, umfeld=3):
    """Zeilenvergleich für das Studio: Abschnitte mit Zeilen {"a": " "/"-"/"+", "t": Text, "l"/"r": Zeilennummer}."""
    a = vorher.split("\n") if vorher is not None else []
    b = nachher.split("\n")
    if a and a[-1] == "":
        a.pop()
    if b and b[-1] == "":
        b.pop()
    abschnitte, plus, minus = [], 0, 0
    for gruppe in difflib.SequenceMatcher(None, a, b, autojunk=False).get_grouped_opcodes(umfeld):
        zeilen = []
        for art, i1, i2, j1, j2 in gruppe:
            if art == "equal":
                zeilen += [{"a": " ", "t": a[k], "l": k + 1, "r": j1 + k - i1 + 1} for k in range(i1, i2)]
                continue
            if art in ("replace", "delete"):
                zeilen += [{"a": "-", "t": a[k], "l": k + 1} for k in range(i1, i2)]
                minus += i2 - i1
            if art in ("replace", "insert"):
                zeilen += [{"a": "+", "t": b[k], "r": k + 1} for k in range(j1, j2)]
                plus += j2 - j1
        abschnitte.append(zeilen[:3000])
    return {"abschnitte": abschnitte[:200], "plus": plus, "minus": minus}


# --- Aufträge (laufen in der Warteschlange der Brücke, nie gleichzeitig mit Bildern oder Videos) -----------------------

def auftrag_anlegen(art, modell_name, denken, **mehr):
    modell = modell_waehlen(modell_name)
    auftrag_id = uuid.uuid4().hex
    auftrag = {"id": auftrag_id, "art": art, "status": "wartet", "modell": modell, "denken": bool(denken),
               "abbrechen": threading.Event(), "schritt": "wartet auf die Grafikkarte …", "zeichen": 0,
               "denk_zeichen": 0, "tokens": 0, "start": time.time(), "ergebnis": None, "fehler": None, **mehr}
    with LOCK:
        AUFTRAEGE[auftrag_id] = auftrag
        # alte, fertige Aufträge vergessen
        for alt in [k for k, v in AUFTRAEGE.items() if v["status"] not in ("wartet", "laeuft")
                    and time.time() - v["start"] > 6 * 3600]:
            AUFTRAEGE.pop(alt, None)
    return auftrag


def auftrag_starten(auftrag, arbeit):
    def ausfuehren():
        if auftrag["abbrechen"].is_set():
            auftrag["status"] = "abgebrochen"
            return
        auftrag["status"], auftrag["gestartet"] = "laeuft", time.time()
        try:
            if CFG["grafik_frei"]:
                auftrag["schritt"] = "räumt die Grafikkarte frei …"
                CFG["grafik_frei"]()   # Bild- und Videomodelle aus der Karte, damit das Sprachmodell Platz hat
            grafik_bereit(auftrag)
            auftrag["ergebnis"] = arbeit(auftrag)
            auftrag["status"] = "fertig"
            dauer = time.time() - auftrag["gestartet"]
            print(f"[werkstatt] {auftrag['art']} fertig: {auftrag['modell']['titel']}, {dauer:.0f} s, "
                  f"{auftrag['tokens']} Tokens", flush=True)
        except Abgebrochen:
            auftrag["status"] = "abgebrochen"
        except ValueError as fehler:
            auftrag.update(status="fehler", fehler=str(fehler))
        except Exception as fehler:  # noqa: BLE001 – lesbarer Fehler ins Studio statt Absturz der Warteschlange
            auftrag.update(status="fehler", fehler=f"Fehler in der Code-Werkstatt: {fehler}")
            print(f"[werkstatt] Fehler: {fehler!r}", flush=True)
    if CFG["einreihen"]:
        CFG["einreihen"](auftrag["id"], ausfuehren)
    else:  # ohne Brücke (Tests): gleich nebenher
        threading.Thread(target=ausfuehren, daemon=True).start()


def auftrag_stand(auftrag_id):
    with LOCK:
        auftrag = AUFTRAEGE.get(auftrag_id)
    if not auftrag:
        raise ValueError("Diesen Auftrag gibt es nicht (mehr).")
    stand = {"id": auftrag_id, "art": auftrag["art"], "status": auftrag["status"], "schritt": auftrag["schritt"],
             "zeichen": auftrag["zeichen"], "denk_zeichen": auftrag["denk_zeichen"], "modell": auftrag["modell"]["titel"],
             "sekunden": round(time.time() - auftrag.get("gestartet", auftrag["start"])),
             "hinweis": auftrag.get("hinweis")}
    if auftrag["status"] == "fertig":
        stand["ergebnis"] = auftrag["ergebnis"]
    if auftrag["status"] == "fehler":
        stand["fehler"] = auftrag["fehler"]
    return stand


def auftrag_abbrechen(auftrag_id):
    with LOCK:
        auftrag = AUFTRAEGE.get(auftrag_id)
    if not auftrag:
        return {"ok": True}
    auftrag["abbrechen"].set()
    if auftrag["status"] == "wartet" and CFG["austragen"] and CFG["austragen"](auftrag_id):
        auftrag["status"] = "abgebrochen"
    return {"ok": True}


def _vorschlag_anlegen(auftrag, root, dateien, erklaerung, fehler, art="aendern", ziel=None):
    vorschlag_id = uuid.uuid4().hex
    name = vorschau_mit_aenderung(root, dateien)
    vorschlag = {"id": vorschlag_id, "art": art, "root": root, "ziel": ziel, "dateien": dateien,
                 "erklaerung": erklaerung, "fehler": fehler, "auftrag": auftrag["text"],
                 "modell": auftrag["modell"]["titel"], "vorschau_name": name, "zeit": time.time()}
    with LOCK:
        VORSCHLAEGE[vorschlag_id] = vorschlag
        for alt in [k for k, v in VORSCHLAEGE.items() if time.time() - v["zeit"] > 12 * 3600]:
            _vorschlag_weg(alt)
    return {"id": vorschlag_id, "art": art, "erklaerung": erklaerung, "fehler": fehler, "ziel": ziel,
            "vorschau": vorschau_url(name),
            "dateien": [{"pfad": rel, "neu": d["vorher"] is None, **vergleich(d["vorher"], d["nachher"])}
                        for rel, d in sorted(dateien.items())]}


def arbeit_aendern(auftrag):
    root = ordner_pruefen(auftrag["root"])
    liste = dateien_auflisten(root)
    genannt = {e["pfad"] for e in liste if e["text"] and (os.path.basename(e["pfad"]) in auftrag["text"]
                                                         or e["pfad"] in auftrag["text"])}
    code, _ = kontext(root, liste, auftrag["modell"]["zeichen"], wichtig={*auftrag.get("fokus", ()), *genannt})
    nachrichten = [{"role": "system", "content": SYSTEM_AENDERN},
                   {"role": "user", "content": f"{code}\n\nTask (from the user, in German): {auftrag['text']}"}]
    auftrag["schreibt"] = "schreibt die Änderung …"
    antwort = modell_fragen(auftrag, nachrichten)
    bloecke, erklaerung = bloecke_lesen(antwort)
    dateien, fehler = {}, []
    bloecke_anwenden(root, bloecke, dateien, fehler)
    if fehler and not auftrag["abbrechen"].is_set():
        # zweiter Versuch nur für die Stellen, die nicht gepasst haben – mit dem aktuellen Stand der Dateien
        auftrag["schritt"] = "bessert nicht passende Stellen nach …"
        betroffen = sorted({f["datei"] for f in fehler if f["datei"] in dateien or f["datei"] != "?"})
        stand = []
        for rel in betroffen:
            try:
                text = dateien[rel]["nachher"] if rel in dateien else aktueller_text(root, rel)
            except ValueError:
                continue
            if text is not None:
                stand.append(f"{rel}\n```{_sprache(rel)}\n{text}\n```")
        nachfrage = ("Some SEARCH blocks did not match the files exactly, so they were NOT applied:\n\n"
                     + "\n\n".join(f"{f['datei']}:\n```\n{f['suchen']}\n```" for f in fehler)
                     + "\n\nCurrent content of these files (other changes are already applied):\n\n" + "\n\n".join(stand)
                     + "\n\nResend ONLY the missing changes as SEARCH/REPLACE blocks. Copy each SEARCH part exactly "
                       "from the current content above. No explanation this time.")
        nachrichten += [{"role": "assistant", "content": antwort}, {"role": "user", "content": nachfrage}]
        antwort2 = modell_fragen(auftrag, nachrichten)
        bloecke2, _ = bloecke_lesen(antwort2)
        fehler2 = []
        bloecke_anwenden(root, bloecke2, dateien, fehler2)
        fehler = fehler2 if bloecke2 else fehler
    if not dateien:
        if not erklaerung:
            erklaerung = "Das Modell hat keine Änderung vorgeschlagen."
        return {"art": "aendern", "vorschlag": None, "erklaerung": erklaerung, "fehler": fehler}
    return {"art": "aendern", "vorschlag": _vorschlag_anlegen(auftrag, root, dateien, erklaerung, fehler)}


def arbeit_pruefen(auftrag):
    root = ordner_pruefen(auftrag["root"])
    liste = dateien_auflisten(root)
    schnell = schnell_check(root, liste)
    code, gezeigt = kontext(root, liste, auftrag["modell"]["zeichen"], wichtig=set(auftrag.get("fokus", ())))
    bekannt = "\n".join(f"- {p['datei']}: {p['titel']}" for p in schnell) or "- (nothing)"
    nachrichten = [{"role": "system", "content": SYSTEM_PRUEFEN},
                   {"role": "user", "content": f"{code}\n\nThe automatic check already found:\n{bekannt}\n\n"
                                               "Now do the review and answer with the JSON object."}]
    auftrag["schreibt"] = "schreibt die Prüfung …"
    antwort = modell_fragen(auftrag, nachrichten, format=PRUEF_FORMAT, temperatur=0.3, max_tokens=8000)
    try:
        daten = json.loads(antwort)
    except ValueError:
        treffer = re.search(r"\{.*\}", antwort, re.S)
        daten = json.loads(treffer.group(0)) if treffer else {"zusammenfassung": antwort[:800], "punkte": []}
    punkte = []
    for p in (daten.get("punkte") or [])[:12]:
        if not isinstance(p, dict) or not str(p.get("titel") or "").strip():
            continue
        punkte.append({"datei": str(p.get("datei") or "")[:200], "schwere": p.get("schwere") if p.get("schwere") in
                       ("hoch", "mittel", "niedrig") else "mittel", "bereich": str(p.get("bereich") or "")[:40],
                       "titel": str(p["titel"])[:200], "erklaerung": str(p.get("erklaerung") or "")[:800],
                       "vorschlag": str(p.get("vorschlag") or "")[:800], "quelle": "Modell"})
    rang = {"hoch": 0, "mittel": 1, "niedrig": 2}
    return {"art": "pruefen", "zusammenfassung": str(daten.get("zusammenfassung") or "")[:1500],
            "punkte": sorted(schnell + punkte, key=lambda p: rang[p["schwere"]]),
            "gelesen": gezeigt, "zeit": int(time.time())}


def arbeit_geruest(auftrag):
    beschreibung = auftrag["beschreibung"]
    seiten = auftrag["seiten"]
    aufgabe = (f"Website name: {auftrag['name']}\n\nDescription (from the user):\n{beschreibung}\n\n"
               f"Style: {auftrag['stil']}. Main color: {auftrag['farbe']}.\n")
    if len(seiten) > 1:
        weitere = [s for s in seiten[1:]]
        aufgabe += ("Pages: index.html (" + seiten[0] + ") and " + ", ".join(
            f"{_seiten_datei(s)} ({s})" for s in weitere) + ". All pages share css/style.css and js/main.js and "
            "have the same header with navigation and the same footer. Add a FILE block for every page.\n")
    else:
        aufgabe += "One page (index.html) with sections and a navigation that scrolls to them.\n"
    nachrichten = [{"role": "system", "content": SYSTEM_GERUEST}, {"role": "user", "content": aufgabe}]
    auftrag["schreibt"] = "schreibt die Website …"
    antwort = modell_fragen(auftrag, nachrichten, temperatur=0.6, max_tokens=20000)
    dateien, fehler = {}, []
    for pfad, inhalt in dateien_lesen(antwort):
        try:
            _, rel = datei_pfad("/nirgends", pfad, schreiben=True)
        except ValueError as grund:
            fehler.append({"datei": pfad, "grund": str(grund), "suchen": ""})
            continue
        dateien[rel] = {"vorher": None, "nachher": inhalt}
    if not dateien:  # vielleicht als SEARCH/REPLACE mit leerem SEARCH-Teil
        bloecke, _ = bloecke_lesen(antwort)
        for pfad, suchen, neu in bloecke:
            if pfad and not suchen.strip():
                try:
                    _, rel = datei_pfad("/nirgends", pfad, schreiben=True)
                    dateien[rel] = {"vorher": None, "nachher": neu}
                except ValueError:
                    pass
    if "index.html" not in dateien:
        raise ValueError("Das Modell hat keine index.html geliefert – bitte noch einmal versuchen.")
    seiten_verbinden(dateien)
    erklaerung = f"Neue Website „{auftrag['name']}“ mit {len(dateien)} Dateien."
    return {"art": "geruest", "vorschlag": _vorschlag_anlegen(auftrag, None, dateien, erklaerung, fehler, art="geruest",
                                                              ziel=auftrag["ziel"])}


def _seiten_datei(titel):
    name = re.sub(r"[^a-z0-9]+", "-", titel.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue")
                  .replace("ß", "ss")).strip("-")
    return f"{name or 'seite'}.html"


def _geruest_anlegen(vorschlag_id, vorschlag):
    ziel = ordner_pruefen(vorschlag["ziel"], neu=True)
    if os.path.exists(ziel) and (not os.path.isdir(ziel) or os.listdir(ziel)):
        raise ValueError(f"Den Ordner „{ziel}“ gibt es schon und er ist nicht leer – bitte einen anderen Namen wählen.")
    os.makedirs(ziel, exist_ok=True)
    root = os.path.realpath(ziel)
    for rel, d in vorschlag["dateien"].items():
        schreiben(root, rel, d["nachher"])
    os.makedirs(os.path.join(root, "img"), exist_ok=True)   # für eigene Bilder
    _vorschlag_weg(vorschlag_id)
    print(f"[werkstatt] neue Website angelegt: {root}", flush=True)
    return {"ok": True, "pfad": root}


# --- Aktionen für das Studio ------------------------------------------------------------------------------------------

def ordner_oeffnen(pfad):
    root = ordner_pruefen(pfad)
    liste = dateien_auflisten(root)
    if not any(e["text"] for e in liste):
        raise ValueError("In diesem Ordner liegt keine Website (keine HTML-, CSS- oder JavaScript-Datei).")
    neu_gesichert = ausgangszustand_sichern(root, liste)
    zuletzt_merken(root)
    seiten = [e["pfad"] for e in liste if e["pfad"].lower().endswith((".html", ".htm"))]
    hinweis = None
    if not seiten:
        hinweis = "Hier liegt keine HTML-Seite – die Vorschau bleibt leer."
    elif any(e["pfad"] == "package.json" for e in liste) and "index.html" not in seiten:
        hinweis = ("Diese Website wird mit einem Werkzeug (npm) gebaut. Das Modell kann den Code bearbeiten, "
                   "die Vorschau zeigt aber nur fertige HTML-Seiten.")
    return {"pfad": root, "name": os.path.basename(root), "dateien": ohne_intern(liste[:3000]), "stand": stand_von(liste),
            "seiten": seiten, "vorschau": vorschau_url_fuer(root), "sicherungen": sicherung_von(root),
            "neu_gesichert": neu_gesichert, "verlauf": verlauf(root), "hinweis": hinweis}


def vorschau_url_fuer(root):
    return vorschau_fuer_ordner(root)


def datei_zeigen(pfad, rel):
    root = ordner_pruefen(pfad)
    voll, rel = datei_pfad(root, rel)
    if not os.path.isfile(voll):
        raise ValueError("Diese Datei gibt es nicht.")
    if os.path.splitext(rel)[1].lower() not in TEXT_ENDUNGEN:
        raise ValueError("Das ist keine Textdatei.")
    if os.path.getsize(voll) > MAX_LESEN:
        raise ValueError("Die Datei ist zu groß zum Anzeigen (über 1 MB).")
    return {"pfad": rel, "inhalt": lesen(voll)[0]}


def ordner_dialog(start):
    start = start if isinstance(start, str) and os.path.isdir(start) else os.path.expanduser("~")
    fertig = subprocess.run(["zenity", "--file-selection", "--directory", "--title=Website-Ordner wählen",
                             f"--filename={start.rstrip('/')}/"], capture_output=True, text=True, timeout=600)
    if fertig.returncode != 0 or not fertig.stdout.strip():
        return {"abgebrochen": True}
    return {"pfad": fertig.stdout.strip()}


def _text(daten, feld, laenge, pflicht=None):
    wert = daten.get(feld)
    wert = wert.strip() if isinstance(wert, str) else ""
    if pflicht and not wert:
        raise ValueError(pflicht)
    return wert[:laenge]


def aktion(name, daten):
    """POST /local/website/<name> mit JSON-Körper `daten` → Antwort (dict). Fehler für Menschen als ValueError
    (die Brücke macht daraus 400), Datei- und Programmfehler als OSError (500) – nie ein Absturz der Anfrage."""
    try:
        return _aktion(name, daten)
    except (ValueError, OSError, subprocess.SubprocessError):
        raise
    except Exception as fehler:  # noqa: BLE001
        print(f"[werkstatt] Fehler bei „{name}“: {fehler!r}", flush=True)
        raise ValueError(f"Fehler in der Code-Werkstatt: {fehler}") from fehler


def _aktion(name, daten):
    if not isinstance(daten, dict):
        raise ValueError("Ungültige Anfrage.")
    if name == "modelle":
        return modelle()
    if name == "zuletzt":
        return {"zuletzt": zuletzt(), "websites": websites_ordner()}
    if name == "oeffnen":
        return ordner_oeffnen(daten.get("pfad"))
    if name == "stand":
        root = ordner_pruefen(daten.get("pfad"))
        liste = dateien_auflisten(root)
        return {"stand": stand_von(liste), "dateien": ohne_intern(liste[:3000]),
                "seiten": [e["pfad"] for e in liste if e["pfad"].lower().endswith((".html", ".htm"))]}
    if name == "datei":
        return datei_zeigen(daten.get("pfad"), daten.get("datei"))
    if name == "verlauf":
        return {"verlauf": verlauf(ordner_pruefen(daten.get("pfad")))}
    if name in ("pruefen", "aendern"):
        root = ordner_pruefen(daten.get("pfad"))
        fokus = [f for f in daten.get("fokus") or [] if isinstance(f, str)][:5]
        text = _text(daten, "text", 4000, "Bitte beschreibe, was sich ändern soll." if name == "aendern" else None)
        # die Prüfung antwortet in festem Format und denkt nicht erst: mit Nachdenken dauerte sie über 5 Minuten
        denken = bool(daten.get("denken", True)) if name == "aendern" else False
        auftrag = auftrag_anlegen(name, daten.get("modell"), denken, root=root,
                                  text=text or "Code prüfen", fokus=fokus)
        auftrag_starten(auftrag, arbeit_aendern if name == "aendern" else arbeit_pruefen)
        return {"auftrag": auftrag["id"]}
    if name == "geruest":
        titel = _sauberer_name(_text(daten, "name", 60, "Bitte gib der Website einen Namen."), 60)
        beschreibung = _text(daten, "beschreibung", 4000, "Bitte beschreibe kurz, worum es auf der Website geht.")
        seiten = [_sauberer_name(s, 30) for s in daten.get("seiten") or [] if isinstance(s, str) and s.strip()][:6]
        # der Ordner der neuen Website: <Ort>/<Name>; ohne eigenen Ort unter Ergebnisse/KI-Websites
        ziel = os.path.join(_text(daten, "ort", 1000) or websites_ordner(), titel)
        ziel = ordner_pruefen(ziel, neu=True)
        if os.path.exists(ziel) and (not os.path.isdir(ziel) or os.listdir(ziel)):
            raise ValueError(f"Den Ordner „{ziel}“ gibt es schon – bitte einen anderen Namen wählen.")
        auftrag = auftrag_anlegen("geruest", daten.get("modell"), daten.get("denken", False), text=f"Neu: {titel}",
                                  name=titel, beschreibung=beschreibung, seiten=seiten or ["Start"],
                                  stil=_text(daten, "stil", 80) or "hell und freundlich",
                                  farbe=_text(daten, "farbe", 40) or "#2f6fed", ziel=ziel)
        auftrag_starten(auftrag, arbeit_geruest)
        return {"auftrag": auftrag["id"], "ziel": ziel}
    if name == "auftrag":
        return auftrag_stand(str(daten.get("auftrag") or ""))
    if name == "abbrechen":
        return auftrag_abbrechen(str(daten.get("auftrag") or ""))
    if name == "uebernehmen":
        return vorschlag_uebernehmen(str(daten.get("vorschlag") or ""))
    if name == "verwerfen":
        _vorschlag_weg(str(daten.get("vorschlag") or ""))
        return {"ok": True}
    if name in ("rueckgaengig", "wiederherstellen"):
        root = ordner_pruefen(daten.get("pfad"))
        return rueckgaengig(root, daten.get("eintrag"), bool(daten.get("trotzdem")), name == "wiederherstellen")
    if name == "ordner-waehlen":
        return ordner_dialog(daten.get("start"))
    if name == "zeigen":
        if daten.get("was") == "sicherungen":
            root = ordner_pruefen(daten.get("pfad"))
            ziel = sicherung_von(root)
            os.makedirs(ziel, exist_ok=True)
        elif daten.get("was") == "websites":
            ziel = websites_ordner()
            os.makedirs(ziel, exist_ok=True)
        else:
            ziel = ordner_pruefen(daten.get("pfad"))
        if not CFG["zeigen"]:
            raise ValueError("Der Dateimanager ist hier nicht verfügbar.")
        CFG["zeigen"](ziel)
        return {"ok": True}
    raise ValueError("Unbekannte Aktion der Code-Werkstatt.")
