#!/usr/bin/env python3
"""Demo-Nacht nach dem Tuning (30.11.2026, Hendrik: „Audio-Demos und Laura-Fix nach dem Tuning anhängen … und wenn vor 8
fertig ist, noch mehr Demo-Material, das zum Bewerben cool wäre“).

Wartet, bis der Tuning-Chat fertig ist (Marke ~/.local/state/tuning-fertig, sonst 15 min lang kein messreihen.py und
kein Tuning-Drop-in für ComfyUI mehr), dann – alles über benchmark.auftrag (Sicherheitsprüfung, Notbremse):
  1  Sprache: 3 × Qwen3-TTS „gestalten“, 1 × Chatterbox      → Ergebnisse/KI-Vocals (legt die Brücke selbst ab)
  2  Musik:   3 Songs mit ACE-Step (eigene Texte, kein Songtexter) → Ergebnisse/KI-Musik
  3  Laura:   die zwei Unterwäsche-Detailfelder durch Ärmel/Haare ersetzen, viertes Detail dazu, Blatt neu
  4  Render vs. KI in 1080p (LTX-2.5)
  5  Extras 1080p (LTX-2.5): Eight Mix 2 / Amala / Fabrice als Video aus dem Charakter-Startfoto, Fjord-Villa
Jeder Schritt nur, wenn bis PA_ENDE noch genug Zeit ist. Fertige Schritte werden beim Neustart übersprungen.

  python3 nachher.py [teil ...]      # teile: sprache musik laura render extras (Standard: alle)
  python3 nachher.py --trocken       # nur zeigen, was gemacht würde
"""
import glob
import json
import os
import random
import shutil
import subprocess
import sys
import time

import benchmark as b
import gemeinsam as g
import charakter as ch
import nachtschicht as ns

LOG = "nachher.log"
b.LOG = LOG
KV = os.path.join(g.HOME, "ki-studio", "Ergebnisse", "KI-Vergleiche")
ORDNER = os.path.join(KV, "2026-11-30 Demo-Nacht (KI-Kiste)")
VIDEOS = os.path.join(g.HOME, "ki-studio", "Ergebnisse", "KI-Videos")
SHEETS = os.path.join(KV, "2026-11-29 Charakter-Sheets (KI-Kiste)")
AUTO = os.path.join(KV, "2026-11-28 Portfolio-Automatik (KI-Kiste)")
JAGD = os.path.join(KV, "2026-11-28 Nachtschicht (KI-Kiste)", "10 Seed-Jagd MiniMax")
MARKE = os.path.expanduser("~/.local/state/tuning-fertig")
DROPIN = os.path.expanduser("~/.config/systemd/user/ki-comfyui.service.d/tuning.conf")
ENDE = os.environ.get("PA_ENDE")
TROCKEN = "--trocken" in sys.argv
NOTFALL_AB = time.mktime(time.strptime(os.environ.get("NACHHER_NOTFALL_AB", "2026-11-30 05:30"), "%Y-%m-%d %H:%M"))

SPRACHE = [
    ("tts_erzaehler", {"modell": "qwen", "modus": "gestalten", "sprache": "Deutsch",
                       "text": "Alles, was du hier siehst, ist auf einem einzigen Rechner entstanden: Bilder, Videos, "
                               "3D-Modelle, Stimmen und Musik. Ohne Cloud, ohne Abo – ein KI-Studio für alle.",
                       "stimme": "Eine tiefe, ruhige Männerstimme wie ein Dokumentarfilm-Sprecher, warm und souverän, "
                                 "langsames Tempo."}),
    ("tts_werbung_en", {"modell": "qwen", "modus": "gestalten", "sprache": "Englisch",
                        "text": "Welcome to KI-Studio. Type an idea, and watch it turn into images, motion and sound – "
                                "all running locally on one machine.",
                        "stimme": "A bright, energetic young female voice, friendly and confident, like a modern tech "
                                  "commercial."}),
    ("tts_maerchen", {"modell": "qwen", "modus": "gestalten", "sprache": "Deutsch",
                      "text": "Es war einmal eine Grafikkarte mit achtundvierzig Gigabyte Speicher. Sie träumte davon, "
                              "ganze Welten zu erschaffen – und eines Nachts fing sie einfach damit an.",
                      "stimme": "Eine ältere, warme Frauenstimme, die ein Märchen vorliest, leise lächelnd, mit "
                                "kleinen Pausen."}),
    ("tts_chatterbox", {"modell": "chatterbox", "modus": "gestalten", "sprache": "Deutsch", "gefuehl": 0.9,
                        "ruhe": 0.4,
                        "text": "Das hier ist Chatterbox, die zweite Sprach-KI im Studio. Das Gefühl lässt sich "
                                "regeln – von ganz ruhig bis richtig begeistert!"}),
]
SONGTEXT = """[Verse]
Nachts um drei, der Lüfter singt,
ein Bild entsteht, das Licht beginnt.
Ein Satz von mir, ein Funke nur,
und plötzlich tickt die Skelettuhr.

[Chorus]
Achtundvierzig Gigabyte Traum,
wir bauen Welten in den Raum.
Kein Abo und kein fremdes Netz –
das Studio läuft, und zwar jetzt.

[Verse]
Ein Schloss im Himmel, Wasserfall,
ein Mantel grün, ein Widerhall.
Aus Blender wird ein echtes Licht,
die Maschine träumt – und schläft noch nicht.

[Chorus]
Achtundvierzig Gigabyte Traum,
wir bauen Welten in den Raum.
Kein Abo und kein fremdes Netz –
das Studio läuft, und zwar jetzt."""
MUSIK = [
    ("song_trailer", {"titel": "KI-Studio Trailer (Instrumental)", "instrumental": True, "sekunden": 60,
                      "stil": "cinematic orchestral, epic strings, soft piano, choir pads, slow build, hopeful, "
                              "big drums at the end, 90 bpm"}),
    ("song_synthpop", {"titel": "Achtundvierzig Gigabyte Traum", "sprache": "Deutsch", "sekunden": 90,
                       "stil": "german synth-pop, female vocals, warm analog synths, punchy drums, catchy chorus, "
                               "uplifting, 112 bpm", "lyrics": SONGTEXT}),
    ("song_lofi", {"titel": "Nachtschicht Lo-Fi (Instrumental)", "instrumental": True, "sekunden": 60,
                   "stil": "lo-fi hip hop, mellow rhodes piano, vinyl crackle, soft boom bap drums, relaxed, "
                           "late night, 80 bpm"}),
]
# Laura: Gemma hatte BH und Slip-Bund als Details gewählt – für ein Bewerbungs-Sheet ersetzt
LAURA_DETAILS = [
    {"id": "d-laura-v2-0", "titel": "Ärmelbündchen", "motiv": "the cuff of the dark grey knit sleeve with the small "
                                                               "silver snap buttons, fabric texture"},
    {"id": "d-laura-v2-1", "titel": "Haare und Pony", "motiv": "her long straight light brown hair with blunt bangs, "
                                                               "individual strands, soft studio light"},
    {"id": "d-laura-2", "titel": "Jeansdetails", "motiv": "the orange stitching on the blue denim jeans"},
    {"id": "d-laura-v2-3", "titel": "Hosenaufschlag", "motiv": "the rolled-up cuff at the hem of the blue jeans "
                                                               "showing the lighter inner denim"},
]
DREHUNG = ("The person slowly lowers the arms to the sides, shifts the weight and turns a little toward the camera with "
           "a calm natural expression, breathing, the clothes moving slightly, soft even studio light, static camera, "
           "plain light grey background.")
RVK = ("She smiles softly, shifts her weight and tucks a strand of blond hair behind her ear, natural breathing, the "
       "blouse fabric moving slightly, slow camera push-in, the room stays still.")


def startfoto(titel):
    return os.path.join(SHEETS, titel, "02 Startfoto (KI).png")


def erstes(ordner, anfang):
    return ns.erstes(ordner, anfang)


VIDEO_RENDER = [
    ("rvk_blender_1080p", "Render vs. KI – Eight als Blender-Render bewegt (1080p)",
     lambda: erstes(os.path.join(AUTO, "3 Tiefenschärfe", "Blender"), "02 f"), RVK, "9:16", False),
    ("rvk_ki_1080p", "Render vs. KI – Eight als KI-Foto bewegt (1080p)",
     lambda: erstes(os.path.join(AUTO, "3 Tiefenschärfe", "KI (FLUX Klein)"), "02 f"), RVK, "9:16", False),
]
VIDEO_EXTRAS = [
    ("clip_eight_mix2", "Eight Mix 2 – vom Blender-Modell zum Video (1080p)",
     lambda: startfoto("Eight – Mix 2"), DREHUNG, "9:16", False),
    ("clip_fjord_villa", "Fjord-Villa zur blauen Stunde – Clip 1080p",
     lambda: erstes(JAGD, "03 Architektur – seed 101_"),
     "Slow cinematic drone push-in toward the cantilevered concrete villa above the fjord at blue hour, warm light "
     "glowing through the floor-to-ceiling glass, thin mist drifting over the dark water, gentle ripples, the first "
     "stars appearing. Quiet wind and soft lapping water.", "16:9", True),
    ("clip_amala", "Amala – vom Blender-Modell zum Video (1080p)", lambda: startfoto("Amala – GoldEye"), DREHUNG,
     "9:16", False),
    ("clip_fabrice", "Fabrice – vom Blender-Modell zum Video (1080p)", lambda: startfoto("Fabrice – Boyyy"), DREHUNG,
     "9:16", False),
]


def rest_s():
    return time.mktime(time.strptime(ENDE, "%Y-%m-%d %H:%M")) - time.time() if ENDE else 1e9


def live(text):
    if not TROCKEN:
        open(os.path.expanduser("~/.local/state/ki-live.txt"), "w").write(text + "\n")
    g.log(LOG, text)


def tuning_laeuft():
    return bool(subprocess.run(["pgrep", "-u", str(os.getuid()), "-f", "messreihen.py"],
                               capture_output=True).stdout.strip())


def auf_tuning_warten():
    ruhig_seit = None
    zuletzt = 0
    while True:
        if rest_s() < 20 * 60:
            return False
        if os.path.exists(MARKE) and not os.path.exists(DROPIN):
            g.log(LOG, "Tuning-Chat meldet fertig (Marke)")
            return True
        if tuning_laeuft() or os.path.exists(DROPIN):
            ruhig_seit = None
        elif ruhig_seit is None:
            ruhig_seit = time.time()
        elif time.time() - ruhig_seit > 15 * 60 and time.time() >= NOTFALL_AB:
            # ohne Marke erst ab 05:30 – zwischen zwei Messreihen kann der Tuning-Chat länger nachdenken
            g.log(LOG, "keine Fertig-Marke, aber seit 15 min kein messreihen.py und kein Tuning-Drop-in – Tuning gilt als fertig")
            return True
        if time.time() - zuletzt > 600:
            live("Demo-Nacht wartet auf das Ende der Tuning-Messreihen" +
                 (" (Tuning-Drop-in für ComfyUI noch aktiv)" if os.path.exists(DROPIN) else ""))
            zuletzt = time.time()
        time.sleep(30)


RUHE_S = int(os.environ.get("NACHHER_RUHE_S", "45"))  # seine Auftragswechsel: 4–32 s, echte Pausen: ab 5 min


def karte_frei_warten():
    """30.11. (Hendrik: „wenn GB auf der Karte frei werden, direkt starten“): KI_User hält mit seinem ComfyUI-Server
    dauerhaft ~0,5 GB, auch im Leerlauf. Frei = sein Speicher < 1 GB und Karte ohne Last, RUHE_S Sekunden am Stück.
    Seine Pausen zwischen zwei Aufträgen dauern ~10 s (Skript mit sleep 60) – die lösen nichts aus. Startet er danach
    doch, bricht Messung.fremd unseren Auftrag sofort ab (Notbremse); er hat Vorrang."""
    ruhig_seit, zuletzt = None, 0
    while rest_s() > 20 * 60:
        if not g.tag_grund() and g.fremd_vram_gb() < 1 and g.gpu_last() < 15:  # + 24-h-Rhythmus (04.12.)
            ruhig_seit = ruhig_seit or time.time()
            if time.time() - ruhig_seit >= RUHE_S:
                return True
        else:
            ruhig_seit = None
        if time.time() - zuletzt > 600:
            live(f"Demo-Nacht wartet auf freie Karte (KI_User {g.fremd_vram_gb():.1f} GB, Last {g.gpu_last()} %)")
            zuletzt = time.time()
        time.sleep(10)
    return False


def main():
    teile = {t for t in sys.argv[1:] if not t.startswith("--")} or {"sprache", "musik", "laura", "render", "extras"}
    os.makedirs(os.path.join(ORDNER, "Dateien"), exist_ok=True)
    pfad_json = os.path.join(ORDNER, "demo-nacht-ergebnisse.json")
    alle = g.json_datei(pfad_json, {}) or {}

    def fertig(name):
        return (alle.get(name) or {}).get("status") == "completed"

    def merken(e):
        alle[e["name"]] = e
        json.dump(alle, open(pfad_json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    def zeit(name, brauche_s):
        if rest_s() < brauche_s:
            g.log(LOG, f"{name}: nicht mehr angefangen – bis {ENDE} nur noch {int(rest_s() / 60)} min")
            return False
        return True

    if TROCKEN:
        for name, _ in SPRACHE + MUSIK:
            print("Audio:", name, "fertig" if fertig(name) else "offen")
        for name, titel, bild, _, seite, ton in VIDEO_RENDER + VIDEO_EXTRAS:
            d = bild()
            print("Video:", name, seite, "Ton" if ton else "", "| Startbild:", d, os.path.isfile(d or ""))
        print("Laura-Felder:", [x["titel"] for x in LAURA_DETAILS])
        print("Rest bis Ende:", int(rest_s() / 60), "min; Tuning läuft:", tuning_laeuft(), "; Drop-in:",
              os.path.exists(DROPIN))
        return

    if not auf_tuning_warten():
        live(f"Demo-Nacht: Zeitfenster bis {ENDE} zu knapp – nichts gestartet")
        return
    alle_namen = [n for n, _ in SPRACHE + MUSIK] + ["laura_v2"] + [v[0] for v in VIDEO_RENDER + VIDEO_EXTRAS]
    for runde in range(1, 41):  # abgebrochene Aufträge (KI_User kam zurück) in der nächsten Lücke noch einmal
        offen = [n for n in alle_namen if not fertig(n)]
        if not offen:
            break
        if not karte_frei_warten():
            live(f"Demo-Nacht: Zeitfenster bis {ENDE} zu knapp – {len(offen)} Aufträge offen")
            return
        live(f"Demo-Nacht Runde {runde}: Karte frei, {len(offen)} Aufträge offen")
        runde_fahren(teile, fertig, merken, zeit)
    live("Demo-Nacht fertig")
    open(os.path.expanduser("~/.local/state/demo-nacht-fertig"), "w").write(time.strftime("%Y-%m-%d %H:%M") + "\n")
    z = ["# Demo-Nacht kiste (30.11.2026)", "", f"Stand {time.strftime('%Y-%m-%d %H:%M')}", "",
         "| Auftrag | Status | Sekunden | VRAM-Spitze GB |", "|---|---|---|---|"]
    z += [f"| {e['name']} | {e['status']} | {e.get('sekunden')} | {e.get('vram_spitze_gb')} |" for e in alle.values()]
    open(os.path.join(ORDNER, "00 Demo-Nacht.md"), "w", encoding="utf-8").write("\n".join(z) + "\n")


def frei_fuer_naechsten():
    """Zwischen zwei eigenen Aufträgen: ist KI_User wieder da, die Runde beenden (zurück ins Warten)."""
    return not g.tag_grund() and g.fremd_vram_gb() < 1  # + 24-h-Rhythmus (04.12.)


def runde_fahren(teile, fertig, merken, zeit):

    if "sprache" in teile:
        for name, body in SPRACHE:
            if fertig(name) or not zeit(name, 10 * 60):
                continue
            if not frei_fuer_naechsten():
                return
            live(f"Demo-Nacht: Sprache {name}")
            merken(b.auftrag(name, "local/vocals", body, 10, allein=True, max_s=900, status="/local/vocals/{rid}"))
    if "musik" in teile:
        for name, body in MUSIK:
            if fertig(name) or not zeit(name, 15 * 60):
                continue
            if not frei_fuer_naechsten():
                return
            live(f"Demo-Nacht: Musik {body['titel']}")
            merken(b.auftrag(name, "local/musik", {**body, "versionen": 1}, 16, allein=True, max_s=1800,
                             status="/local/musik/{rid}"))

    if "laura" in teile and not fertig("laura_v2") and zeit("laura_v2", 15 * 60) and frei_fuer_naechsten():
        live("Demo-Nacht: Laura-Sheet mit neuen Detailfeldern")
        laura_neu(merken)

    for gruppe, liste in (("render", VIDEO_RENDER), ("extras", VIDEO_EXTRAS)):
        if gruppe not in teile:
            continue
        for name, titel, bild, prompt, seite, ton in liste:
            if fertig(name) or not zeit(name, 16 * 60):
                continue
            if not frei_fuer_naechsten():
                return
            datei = bild()
            if not datei or not os.path.isfile(datei):
                g.log(LOG, f"{name}: Startbild fehlt ({datei})")
                continue
            live(f"Demo-Nacht: {titel}")
            body = {"prompt": prompt, "start_image_url": ns.bereitstellen(datei, name), "aspect_ratio": seite,
                    "resolution": "1080p", "duration": 5, "fps": "24", "ton": ton, "seed": b.SEED}
            e = b.auftrag(name, "labor/ltx-2.5", body, 34, allein=True, max_s=2 * 3600)
            e["dateien"] = [d for d in (g.laden(u, os.path.join(ORDNER, "Dateien", f"{name}_{i}{os.path.splitext(u)[1]}"))
                                        for i, u in enumerate(e.get("urls", [])) if u.endswith(".mp4")) if d]
            merken(e)
            if e.get("status") == "completed" and e["dateien"]:
                veroeffentlichen(e["dateien"][0], titel, prompt, seite)


def veroeffentlichen(datei, titel, prompt, seite):
    """Kopie mit lesbarem Namen nach KI-Videos und Eintrag im Home-Verlauf (verlauf.py)."""
    ziel = os.path.join(VIDEOS, titel + ".mp4")
    if not os.path.exists(ziel):
        shutil.copy2(datei, ziel)
    w, h = (16, 9) if seite == "16:9" else (9, 16)
    auswahl = os.path.join(ORDNER, f".verlauf-{os.path.basename(datei)}.json")
    json.dump([{"datei": ziel, "titel": titel, "modell": "ltx-2.5", "label": "LTX-2.5 (1080p)", "prompt": prompt,
                "art": "video", "aspect": round(w / h, 4)}], open(auswahl, "w", encoding="utf-8"), ensure_ascii=False)
    subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "verlauf.py"),
                    auswahl], cwd=os.path.dirname(os.path.abspath(__file__)))


def laura_neu(merken):
    titel = "Laura – V7 Girl"
    ziel = os.path.join(SHEETS, titel)
    meta = json.load(open(os.path.join(ziel, "meta.json"), encoding="utf-8"))
    start = meta["startbild"]
    seed = random.Random("laura").randint(1, 2**31 - 1)
    felder = {k: v for k, v in meta["felder"].items() if k in ch.FESTE or k == "d-laura-2"}
    neu = [x for x in LAURA_DETAILS if x["id"] not in felder]
    for x in neu:
        i = LAURA_DETAILS.index(x)
        e = b.auftrag(f"laura feld {x['id']}", "local/tool/charakterkachel",
                      {"prompt": x["motiv"], "kachel": "detail", "detail_nr": i + 1, "detail_anzahl": len(LAURA_DETAILS),
                       "reference_image_urls": [start], "vorlage": "Wie Vorlage", "resolution": "1 MP", "seed": seed,
                       **ch.EINSTELLUNG}, 16)
        u = ch.erste(e)
        if u:
            felder[x["id"]] = u
            g.laden(u, os.path.join(ziel, "Felder v2", f"{5 + i:02d} {x['titel']}.png"))
    if len(felder) < 8:
        g.log(LOG, f"Laura: nur {len(felder)}/8 Felder – Blatt nicht neu gebaut")
        merken({"name": "laura_v2", "status": "unvollständig", "felder": felder})
        return
    reihenfolge = {k: felder[k] for k in ch.FESTE} | {x["id"]: felder[x["id"]] for x in LAURA_DETAILS}
    blatt = g.rufe("POST", "/local/charakter-blatt", {
        "kacheln": reihenfolge, "details": LAURA_DETAILS, "startbild": start, "titel": f"Charakter {titel}",
        "ablauf": "charakter-sheet",
        "protokoll": {"Vorlage": "Wie Vorlage", "Auflösung": "1 MP", "Zufallswert": seed,
                      "Details": ", ".join(x["titel"] for x in LAURA_DETAILS), "Person": f"{titel} ({meta['blend']})",
                      "Startbild": start}}, timeout=300) or {}
    if blatt.get("url"):
        g.laden(blatt["url"], os.path.join(ziel, f"00 Charakter-Sheet {titel} (v2).png"))
        # altes Blatt mit BH-Detail aus dem Home-Verlauf nehmen (Antwort der Brücke wird nicht gelesen)
        g.rufe("POST", "/local/state", {"deleteRuns": ["charakter-blatt-" + meta["blatt"]["projekt"]]}, timeout=120)
        g.log(LOG, "Laura: neues Blatt fertig, altes aus dem Verlauf genommen")
    merken({"name": "laura_v2", "status": "completed" if blatt.get("url") else "fehler",
            "blatt": {k: blatt.get(k) for k in ("url", "projekt", "ablage")}, "felder": felder})


if __name__ == "__main__":
    main()
