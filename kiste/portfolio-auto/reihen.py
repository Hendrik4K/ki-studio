#!/usr/bin/env python3
"""Portfolio-Testreihen 1–4 und 7 (PORTFOLIO-TESTPLAN.md) ohne Browser, über die eigene Brücke – 22.11.2026.

Die Werte kommen genau aus dem Studio-Code (reihen-dump.mjs → studio/lib/studio/studio-reihen.ts, Lichtstufen aus
fashion-flow.ts / licht-setup.ts). Je Reihe:
  Blender  – POST /local/modell (eine Aufnahme je Variante, wie das Studio)            → "Blender"
  KI       – POST /local/tool/veredeln (FLUX Klein macht aus jedem Render ein Foto)  → "KI (FLUX Klein)"
  Hybrid   – Lichtreihe: POST /local/licht-uebertragen (Blenders Licht zurück aufs Foto) → "Hybrid"
Ergebnisse, Messwerte, Seeds, Aufträge: <Ergebnisordner>/<n> <Reihe>/ (meta.json, 00 Vergleich.jpg).
Aufruf: reihen.py <reihen.json> <Ergebnisordner> [reihe ...]
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gemeinsam as g  # noqa: E402
import vergleich  # noqa: E402

LOG = "reihen.log"
SEED = 20261122
# 28.11.2026: Hendriks eigene Figur statt der Professorin (DAZ-Vorlagen vom PC übertragen); andere Figur:
# PA_FIGUR="<Ordner>|<Datei.blend>"
FIGUR_ORDNER, FIGUR_BLEND = os.environ.get("PA_FIGUR", os.path.join(
    g.HOME, "ki-studio", "Bibliothek", "DAZ", "Blender") + "|Eight-Number08-HD.blend").split("|")
WARTE_MAX = 3 * 3600
# 28.11.2026: EEVEE („schnell“) lässt DAZ-Haut (Eight) rot glühen (Unterhautstreuung) – Cycles („fein“) rendert sie
# richtig. Gilt für Lichtstudio und Kamerapositionen, die im Studio „schnell“ als Standard haben.
QUALITAET = os.environ.get("PA_QUALITAET", "fein")
# Texte aus dem Studio (studio/components/studio/licht-stufen-block.tsx LICHT_PROMPT, fashion-workshop.tsx STUFEN_TEXT)
LICHT_PROMPT = ("Fotorealistisches Studioporträt einer echten Person, aufgenommen mit einer Vollformatkamera und "
                "85-mm-Objektiv bei Blende 4. Echte Haut mit sichtbaren Poren, feinen Härchen und kleinen natürlichen "
                "Unebenheiten, keine glatte Puppenhaut. Echte Haare mit einzelnen Strähnen, echter Stoff mit sichtbarer "
                "Webstruktur, klare feuchte Augen mit Glanzlicht. Dunkelgraue Studiowand.")
# 28.11.2026, nach Sichtung der Reihen 1–4: FLUX Klein machte die Haut ölig/verschwitzt und die Figur 15–20 Jahre
# älter. Zusatz für jeden KI-Auftrag der Reihen (PA_HAUT=aus schaltet ihn ab, z. B. für den Vergleich vorher/nachher).
HAUT = "" if os.environ.get("PA_HAUT") == "aus" else (
    "Seidenmatte, leicht gepuderte Haut ohne fettigen Glanz und ohne Schweiß. Alter, Gesichtsform, Wangen und "
    "Hautbild genau wie in der Vorlage: die Person nicht älter machen, keine zusätzlichen Falten oder Augenringe.")
STUFEN_TEXT = [
    "Das Licht genau wie in der Vorlage: nur ein einziges Führungslicht von vorne seitlich oben, etwa 45 Grad, die "
    "andere Gesichtshälfte liegt in tiefem Schatten, kein Aufheller, dunkler Hintergrund.",
    "Das Licht genau wie in der Vorlage: ein Führungslicht von vorne seitlich oben und ein großes, weiches "
    "Aufhelllicht von der anderen Seite, das die Schatten auf etwa ein Drittel der Helligkeit aufhellt, dunkelgrauer "
    "Hintergrund.",
    "Das Licht genau wie in der Vorlage: Führungslicht und Aufhelllicht, dazu ein schmales Streiflicht schräg von "
    "hinten oben, das eine helle Kante an Haaren, Wange und Schulter zeichnet, dunkelgrauer Hintergrund.",
    "Das Licht genau wie in der Vorlage: Führungslicht, Aufhelllicht und Streiflicht, dazu ein Hintergrundlicht, das "
    "auf der grauen Wand hinter Kopf und Schultern einen hellen Schein macht.",
]
ENDE = ("completed", "failed", "canceled", "nsfw", "error", "fertig", "fehler")


def warten(weg, abbruch_weg, max_s, messung):
    t0, s = time.time(), {}
    while time.time() - t0 < max_s:
        time.sleep(5)
        s = g.rufe("GET", weg)
        if str(s.get("status")) in ENDE:
            return s
        if messung.zu_heiss:
            g.log(LOG, "ZU HEISS – Auftrag wird abgebrochen", messung.tmax)
            g.rufe("POST", abbruch_weg, {})
            return {**s, "status": "abgebrochen (zu heiß)"}
        if messung.fremd:
            g.log(LOG, "VORRANG/SCHUTZ – Auftrag wird abgebrochen:", messung.fremd)
            g.notbremse(LOG, abbruch_weg)
            return {**s, "status": f"abgebrochen ({messung.fremd})"}
    g.rufe("POST", abbruch_weg, {})
    return {**s, "status": f"abgebrochen (über {max_s} s)"}


def auftrag(name, art, body, bedarf_gb):
    """Ein Auftrag mit Sicherheitsprüfung, Messung und Zeit. art: modell | tool | licht."""
    ok, info = g.sicher(bedarf_gb, WARTE_MAX, LOG)
    if ok and art == "modell" and not g.karte_allein(LOG):  # Blender nie neben einem geladenen ComfyUI
        ok, info = False, "Karte nicht leer"
    if not ok:
        g.log(LOG, f"{name}: übersprungen – kiste nicht frei ({info})")
        return {"name": name, "status": "übersprungen", "grund": info}
    m = g.Messung()
    m.start()
    t0 = time.time()
    if art == "licht":  # läuft sofort (CPU, Pillow) und antwortet mit der URL
        a = g.rufe("POST", "/local/licht-uebertragen", body, timeout=600)
        s = {"status": "completed" if a.get("url") else "failed", "url": a.get("url"), "antwort": a}
    elif art == "modell":
        a = g.rufe("POST", "/local/modell", body)
        rid = a.get("id")
        s = warten(f"/local/modell/{rid}", f"/local/modell/{rid}/cancel", 3 * 3600, m) if rid else \
            {"status": "failed", "fehler": a}
    else:
        a = g.rufe("POST", "/local/tool/veredeln", body)
        rid = a.get("request_id") or a.get("id")
        s = warten(f"/requests/{rid}/status", f"/requests/{rid}/cancel", 3600, m) if rid else \
            {"status": "failed", "fehler": a}
    m.halt = True
    erg = {"name": name, "status": s.get("status"), "sekunden": round(time.time() - t0), "vorher": info,
           **m.werte(), "fehler": s.get("fehler") or s.get("error") or s.get("detail"), "antwort": s}
    g.log(LOG, f"{name}: {erg['status']} in {erg['sekunden']} s, VRAM-Spitze {erg['vram_spitze_gb']} GB, "
               f"Temp {erg['temperatur_max']}" + (f", Fehler: {str(erg['fehler'])[:300]}" if erg["fehler"] else ""))
    return erg


def bild_urls(antwort):
    text = json.dumps(antwort)
    import re
    return re.findall(r"https?://[^\s\"']+\.(?:png|jpg|jpeg|webp)", text)


def reihe_laufen(nr, schluessel, titel, body, varianten, prompt_basis, ki_texte, ordner, licht=False):
    ziel = os.path.join(ordner, f"{nr} {titel}")
    os.makedirs(ziel, exist_ok=True)
    meta = {"reihe": titel, "testplan_nr": nr, "schluessel": schluessel, "seed_ki": SEED, "figur": FIGUR_ORDNER,
            "blend": FIGUR_BLEND, "auftrag_blender": body, "varianten": varianten, "fassung": g.FASSUNG,
            "start": time.strftime("%Y-%m-%d %H:%M:%S"), "schritte": []}
    r = auftrag(f"{nr} {titel} – Blender", "modell", body, 6)
    meta["schritte"].append(r)
    renders = []
    if r["status"] == "completed":
        bilder = (r["antwort"].get("ergebnis") or {}).get("bilder") or []
        for i, b in enumerate(bilder):
            kurz = (varianten[i]["kurz"] if i < len(varianten) else str(i + 1)).replace("/", "∕")  # f/1.4 → kein Unterordner
            pfad_ = g.laden(b.get("url"), os.path.join(ziel, "Blender", f"{i + 1:02d} {kurz} – Blender.png"))
            renders.append({"url": b.get("url"), "datei": pfad_, "kurz": kurz})
    meta["blender"] = renders
    ki, hybrid = [], []
    for i, rnd in enumerate(renders):
        text = f"{prompt_basis} {ki_texte[i] if i < len(ki_texte) else ''} {HAUT}".strip()
        body_ki = {"source_image_url": rnd["url"], "prompt": text, "licht": "wie 3D", "naehe": "nah",
                   "resolution": "1 MP", "seed": SEED, "modell": "flux2", "steps": 4}
        e = auftrag(f"{nr} {titel} – KI {rnd['kurz']}", "tool", body_ki, 16)
        e["auftrag"] = body_ki
        meta["schritte"].append(e)
        urls = bild_urls(e.get("antwort")) if e["status"] == "completed" else []
        foto = urls[0] if urls else None
        ki.append({"kurz": rnd["kurz"], "url": foto, "datei": g.laden(foto, os.path.join(
            ziel, "KI (FLUX Klein)", f"{i + 1:02d} {rnd['kurz']} – KI.png")) if foto else None})
        if licht and foto:
            h = auftrag(f"{nr} {titel} – Hybrid {rnd['kurz']}", "licht", {"ki": foto, "vorlage": rnd["url"]}, 0)
            meta["schritte"].append(h)
            hurl = h.get("antwort", {}).get("url")
            hybrid.append({"kurz": rnd["kurz"], "url": hurl, "datei": g.laden(hurl, os.path.join(
                ziel, "Hybrid (Licht aus Blender)", f"{i + 1:02d} {rnd['kurz']} – Hybrid.png")) if hurl else None})
    meta.update(ki=ki, hybrid=hybrid, ende=time.strftime("%Y-%m-%d %H:%M:%S"))
    zeilen = [("Blender", renders), ("KI (FLUX Klein)", ki)] + ([("Hybrid", hybrid)] if hybrid else [])
    meta["vergleich"] = vergleich.blatt(os.path.join(ziel, "00 Vergleich.jpg"), titel, zeilen)
    with open(os.path.join(ziel, "meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=1)
    return {"reihe": titel, "ordner": ziel, "blender": sum(1 for x in renders if x["datei"]),
            "ki": sum(1 for x in ki if x["datei"]), "hybrid": sum(1 for x in hybrid if x["datei"]),
            "erwartet": len(varianten), "status": r["status"], "fehler": r.get("fehler")}


def main():
    daten = json.load(open(sys.argv[1], encoding="utf-8"))
    ordner = sys.argv[2]
    nur = set(sys.argv[3:])
    if not os.path.isfile(os.path.join(FIGUR_ORDNER, FIGUR_BLEND)):
        g.log(LOG, "ABBRUCH: die Figur fehlt", FIGUR_ORDNER)
        return 3
    figur = {"pfad": FIGUR_ORDNER, "blend": FIGUR_BLEND}
    uebersicht = []
    # 1 Lichtstudio: Lichtstufen 1–4, Kopf und Schultern, grau, Normal (Blender „schnell“), 4:5, 1 MP – wie lightStagesRun
    if not nur or "licht" in nur:
        stufen = daten["licht"]["stufen"]
        varianten = [{"kurz": s["kurz"], "name": s["name"],
                      "aufnahme": {"winkel": 0, "hoehe": "auge", "abstand": "portraet", "licht": s["licht"]}}
                     for s in stufen]
        body = {**figur, "aufnahmen": [v["aufnahme"] for v in varianten], "format": "4:5", "mp": 1,
                "qualitaet": QUALITAET, "hintergrund": "grau"}
        uebersicht.append(reihe_laufen(1, "licht", "Lichtstudio", body, varianten, LICHT_PROMPT, STUFEN_TEXT,
                                       ordner, licht=True))
    # 2–4 (+ Einstellungsgrößen): Vergleich-Bausteine, Standardwahl wie im Studio
    for nr, key in ((2, "brennweite"), (3, "tiefenschaerfe"), (4, "position"), ("4b", "einstellung")):
        if nur and key not in nur:
            continue
        r = daten["reihen"][key]
        standard = {w["id"]: w["standard"] for w in r["wahl"]}
        liste = next(v["liste"] for v in r["varianten"] if v["wahl"] == standard)
        body = {**figur, "aufnahmen": [v["aufnahme"] for v in liste], "format": r["format"],
                "qualitaet": r["qualitaet"] or QUALITAET, "hintergrund": r["hintergrund"] or "grau",
                **({"pose": r["pose"]} if r["pose"] else {}), **({"raum": r["raum"]} if r["raum"] else {})}
        uebersicht.append(reihe_laufen(nr, key, r["titel"], body, liste, r["prompt"],
                                       [v.get("kiText") or "" for v in liste], ordner))
    with open(os.path.join(ordner, "reihen-uebersicht.json"), "w", encoding="utf-8") as fh:
        json.dump(uebersicht, fh, ensure_ascii=False, indent=1)
    g.log(LOG, "== Reihen fertig:", json.dumps(uebersicht, ensure_ascii=False)[:1500])
    return 0


if __name__ == "__main__":
    sys.exit(main())
