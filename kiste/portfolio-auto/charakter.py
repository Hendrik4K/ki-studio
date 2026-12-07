#!/usr/bin/env python3
"""Charakter-Sheets aus Hendriks Blender-Vorlagen (29.11.2026: „Blender-Modell-Vorlage → Charakter-Styles“).

Fährt den Werkstatt-Ablauf „charakter-sheet“ (chfigur → chfelder → chblatt) ohne Browser über die eigene Brücke nach –
dieselben Aufrufe wie das Studio (fashion-workshop.tsx charakterFelder/charakterBlatt):
  1  Startbild: POST /local/modell – die Vorlage als Ganzkörper-Render (Cycles, grauer Hintergrund, 3:4)
              POST /local/tool/veredeln – FLUX Klein macht daraus ein Foto
  2  Felder:   POST /local/charakter-details {startbild} (Gemma, CPU) → 4 Details
              8 × POST /local/tool/charakterkachel (seite, vorne, hinten, gesicht, 4 Details)
  3  Blatt:    POST /local/charakter-blatt – die Brücke setzt das Sheet zusammen, legt das Projekt unter
              Ergebnisse/Workflows/Charakter-Sheet ab und trägt es in den Verlauf ein
Alle GPU-Aufträge über benchmark.auftrag (Sicherheitsprüfung, Notbremse). Stoppt vor PA_ENDE.

  python3 charakter.py <ordner> [kurzname ...]
"""
import json
import os
import random
import sys
import time

import benchmark as b
import gemeinsam as g

LOG = "charakter.log"
b.LOG = LOG
DAZ = os.path.join(g.HOME, "ki-studio", "Bibliothek", "DAZ", "Blender")
FIGUREN = [  # (Kurzname, Titel, .blend) – Hendriks Vorlagen aus vorlagen.json
    ("eight-mix1", "Eight – Mix 1", "gw-CHTEight9Feminine-06ae061a-HD.blend"),
    ("laura", "Laura – V7 Girl", "gw-LauraforGenesis9-fda87b22.blend"),
    ("fabrice", "Fabrice – Boyyy", "gw-FabriceforGenesis9-f9fd6569.blend"),
    ("kat", "Kat – Variante", "gw-KatforGenesis9-d0aeead6.blend"),
    ("ty", "Ty – Typ E", "gw-TyforGenesis9-fcdacc40.blend"),
    ("eight-mix2", "Eight – Mix 2", "gw-CHTEight9Feminine-82d18a98-HD.blend"),
    ("eight-bizzy", "Eight – Bizzy", "gw-CHTEight9Feminine-222b17fa-HD.blend"),
    ("amala", "Amala – GoldEye", "gw-AmalaforGenesis9-6c6beb51.blend"),
]
# 29.11.: „wie in der Vorlage“ reicht nicht, wenn der Render kahl ist und leere Augen hat – die KI machte Amala zweimal
# hellhäutig mit erfundenen Haaren. Ausdrückliche Beschreibung vor den Foto-Prompt.
NEUER_VERSUCH = {"ty": "-2", "amala": "-2"}
BESCHREIBUNG = {
    "amala": "Eine junge Schwarze Frau mit tiefbrauner Haut, kahl rasiertem Kopf ohne Haare und goldbraunen Augen.",
}
FOTO = ("Fotorealistisches Ganzkörperfoto einer echten Person, von Kopf bis Fuß, aufrecht stehend, hellgrauer "
        "Studiohintergrund, weiches gleichmäßiges Licht, Vollformatkamera, scharfe Details. Echte Haut mit feinen "
        "Poren, echte Haare mit einzelnen Strähnen, echter Stoff mit sichtbarer Webstruktur. Kleidung, Frisur, "
        "Haarfarbe und Proportionen genau wie in der Vorlage. Seidenmatte Haut ohne fettigen Glanz; Alter und "
        "Gesichtsform genau wie in der Vorlage, die Person nicht älter machen. Hautfarbe, Herkunft und Gesichtszüge "
        "genau wie in der Vorlage – die Haut nicht aufhellen und keine andere Person daraus machen.")
# 29.11.: Amala (dunkle Haut) wurde ohne diesen Satz zu einer hellhäutigen, älteren Frau – Sheet verworfen.
FESTE = ("seite", "vorne", "hinten", "gesicht")
EINSTELLUNG = {"steps": 16, "cfg": 1, "sampler": "euler", "_uebersetzen": True, "_fuer": "Charakter-Sheet: ein Feld"}
ENDE = os.environ.get("PA_ENDE")
MIN_REST_S = 15 * 60  # so viel Zeit muss bis PA_ENDE noch bleiben, um eine Figur anzufangen


def rest_s():
    return time.mktime(time.strptime(ENDE, "%Y-%m-%d %H:%M")) - time.time() if ENDE else 1e9


def live(text):
    open(os.path.expanduser("~/.local/state/ki-live.txt"), "w").write(text + "\n")
    g.log(LOG, text)


def erste(e, ohne=("vorschau", "thumb")):
    return next((u for u in e.get("urls") or [] if not any(x in u.lower() for x in ohne)), None)


def figur(kurz, titel, blend, ordner):
    ziel = os.path.join(ordner, titel)
    os.makedirs(ziel, exist_ok=True)
    meta = {"figur": titel, "blend": blend, "start": time.strftime("%Y-%m-%d %H:%M:%S"), "schritte": []}
    # 29.11.: Ty bekam mit dem ersten Seed einen dritten Arm im Startfoto → neuer Versuch mit anderem Seed
    seed = random.Random(kurz + NEUER_VERSUCH.get(kurz, "")).randint(1, 2**31 - 1)

    def merken():
        json.dump(meta, open(os.path.join(ziel, "meta.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    # 1 Startbild
    r = b.auftrag(f"{kurz} render", "local/modell",
                  {"pfad": DAZ, "blend": blend, "aufnahmen": [{"winkel": 0, "hoehe": "auge", "abstand": "ganz"}],
                   "format": "3:4", "mp": 1, "qualitaet": "fein", "hintergrund": "grau"},
                  6, allein=True, max_s=1800, status="/local/modell/{rid}")
    meta["schritte"].append(r)
    render = erste(r)
    if not render:
        meta["fehler"] = "kein Render"
        merken()
        return False
    g.laden(render, os.path.join(ziel, "01 Blender-Render.png"))
    v = b.auftrag(f"{kurz} foto", "local/tool/veredeln",
                  {"source_image_url": render, "prompt": (BESCHREIBUNG.get(kurz, "") + " " + FOTO).strip(), "licht": "wie 3D", "naehe": "nah",
                   "resolution": "1 MP", "seed": seed, "modell": "flux2", "steps": 4}, 16)
    meta["schritte"].append(v)
    start = erste(v)
    if not start:
        meta["fehler"] = "kein Startfoto"
        merken()
        return False
    g.laden(start, os.path.join(ziel, "02 Startfoto (KI).png"))
    meta["startbild"] = start
    # 2 Details (Gemma auf der CPU) und 8 Felder
    d = g.rufe("POST", "/local/charakter-details", {"startbild": start}, timeout=480)
    details = [{"id": f"d-{kurz}-{i}", "titel": x.get("titel"), "motiv": x.get("motiv")}
               for i, x in enumerate((d or {}).get("details") or [])][:4]
    meta["details"] = details
    g.log(LOG, f"{kurz}: Details {[x['titel'] for x in details]}")
    felder = {}
    jobs = [(k, {"prompt": "", "kachel": k, "detail_nr": 1, "detail_anzahl": 1}) for k in FESTE] + \
           [(x["id"], {"prompt": x["motiv"], "kachel": "detail", "detail_nr": i + 1, "detail_anzahl": len(details)})
            for i, x in enumerate(details)]
    for i, (fid, teil) in enumerate(jobs, 1):
        e = b.auftrag(f"{kurz} feld {fid}", "local/tool/charakterkachel",
                      {**teil, "reference_image_urls": [start], "vorlage": "Wie Vorlage", "resolution": "1 MP",
                       "seed": seed, **EINSTELLUNG}, 16)
        meta["schritte"].append(e)
        u = erste(e)
        if u:
            felder[fid] = u
            g.laden(u, os.path.join(ziel, "Felder", f"{i:02d} {fid}.png"))
        live(f"Charakter-Sheet {titel}: Feld {i}/{len(jobs)}")
    meta["felder"] = felder
    # 3 Blatt (PIL auf der Brücke, legt Projekt und Verlaufseintrag selbst an)
    blatt = g.rufe("POST", "/local/charakter-blatt", {
        "kacheln": felder, "details": details, "startbild": start, "titel": f"Charakter {titel}",
        "ablauf": "charakter-sheet",
        "protokoll": {"Vorlage": "Wie Vorlage", "Auflösung": "1 MP", "Zufallswert": seed,
                      "Details": ", ".join(x["titel"] or "" for x in details), "Person": f"{titel} ({blend})",
                      "Startbild": start}}, timeout=300) or {}
    meta["blatt"] = {k: blatt.get(k) for k in ("url", "projekt", "ablage")}
    if blatt.get("url"):
        g.laden(blatt["url"], os.path.join(ziel, f"00 Charakter-Sheet {titel}.png"))
    meta["ende"] = time.strftime("%Y-%m-%d %H:%M:%S")
    merken()
    g.log(LOG, f"{kurz}: Blatt {'fertig' if blatt.get('url') else 'FEHLT ' + str(blatt)[:200]}, {len(felder)}/8 Felder")
    return bool(blatt.get("url"))


def main():
    ordner = os.path.abspath(sys.argv[1])
    nur = set(sys.argv[2:])
    os.makedirs(ordner, exist_ok=True)
    for kurz, titel, blend in FIGUREN:
        if nur and kurz not in nur:
            continue
        if os.path.isfile(os.path.join(ordner, titel, f"00 Charakter-Sheet {titel}.png")):
            continue
        if not os.path.isfile(os.path.join(DAZ, blend)):
            g.log(LOG, f"{kurz}: Vorlage fehlt ({blend})")
            continue
        if rest_s() < MIN_REST_S:
            live(f"Charakter-Sheets: Zeitfenster bis {ENDE} fast vorbei – {titel} und Rest nicht mehr angefangen")
            break
        live(f"Charakter-Sheet: {titel} (Blender-Vorlage → Startfoto → 8 Felder → Blatt)")
        figur(kurz, titel, blend, ordner)
    live("Charakter-Sheets fertig")


if __name__ == "__main__":
    main()
