#!/usr/bin/env python3
"""Benchmark der Bild- und Videomodelle auf kiste (28.11.2026, Hendrik: „erst die Bild- und Videomodelle benchmarken
und damit feinste Ausstellungs- und Portfolio-Renders machen“).

Baut auf Reihe 6 (portfolio.py: FLUX.2 dev 2 MP, FLUX 3 Klein 1 MP, LTX-2.5) und MiniMax H3 (minimax.py) auf und
ergänzt, was zum Vergleich fehlt – mit denselben Prompts und demselben Seed:
  A  FLUX 3 Klein in 2 MP (gleiche Fläche wie FLUX.2 dev)            – 6 Motive
  B  Wan 2.2 14B Bild→Video, „Schnell“ (4 Schritte) und „Fein“ (8)    – dieselben 2 Startbilder wie LTX-2.5
  C  SeedVR2 hochskalieren (2×) der stärksten Bilder                  – Ausstellungsgröße
Jeder Auftrag: Sicherheitsprüfung (g.sicher), nur ein Programm auf der Karte (g.karte_allein), Abbruch bei fremdem
Grafikspeicher, Speichernot oder Hitze (g.Messung). Ergebnis: <ordner>/benchmark-ergebnisse.json, 00 Benchmark.jpg,
00 Benchmark.md (Tabelle Zeit/VRAM) und die Dateien.

  python3 benchmark.py <ordner> [A] [B] [C]
"""
import json
import os
import re
import shutil
import sys
import time

import gemeinsam as g
import minimax
import vergleich

LOG = "benchmark.log"
SEED = 20261122
PORTFOLIO_ERG = os.path.join(g.HOME, "claude-tests", "portfolio-2026-11-21", "portfolio-ergebnisse.json")
ENDE = ("completed", "failed", "canceled", "nsfw", "error", "fertig", "fehler")
# dieselben Bewegungen wie LTX-2.5 in portfolio.py
VIDEO = {
    "landschaft": ("Slow majestic camera push-in toward the floating island city, waterfalls flowing, clouds drifting, "
                   "airships gliding past, birds.", "16:9"),
    "portrait": ("The old fisherman slowly turns his head toward the window and smiles softly, light flickers gently.",
                 "9:16"),
}


def urls(antwort):
    return re.findall(r"https?://[^\s\"']+\.(?:png|jpg|jpeg|webp|mp4|webm|glb)", json.dumps(antwort))


_LETZTE_ROUTE = [None]
# 29.11.: Folgt ein Auftrag mit demselben Modell (z. B. drei LTX-Clips), bleibt es in ComfyUI geladen – kein Leeren und
# Neuladen dazwischen. Gilt nur für ComfyUI-Routen (labor/…, local/flux…), nicht für Blender/3D (eigene Prozesse).
HALTEN = os.environ.get("PA_MODELLE_HALTEN", "1") == "1"


def auftrag(name, route, body, bedarf_gb, allein=False, max_s=3600, status="/requests/{rid}/status"):
    gleich = HALTEN and route == _LETZTE_ROUTE[0] and route.startswith(("labor/", "local/flux", "local/tool/"))
    ok, info = g.sicher(bedarf_gb, 3 * 3600, LOG, eigenes_zaehlt_frei=gleich)
    if ok and allein and not gleich and not g.karte_allein(LOG):
        ok, info = False, "Karte nicht leer"
    if not ok:
        g.log(LOG, f"{name}: übersprungen – {info}")
        return {"name": name, "status": "übersprungen", "grund": info}
    m = g.Messung()
    m.start()
    t0 = time.time()
    a = g.rufe("POST", "/" + route, body)
    rid = a.get("request_id") or a.get("id") or (a.get("ids") or [None])[0]  # Musik: {"ids": [...]}
    s = a
    while rid and time.time() - t0 < max_s:
        time.sleep(5)
        s = g.rufe("GET", status.format(rid=rid))
        if str(s.get("status")) in ENDE:
            break
        if m.zu_heiss or m.fremd:
            grund = m.fremd or f"zu heiß {m.tmax}"
            g.log(LOG, f"{name}: Abbruch – {grund}")
            g.notbremse(LOG, status.format(rid=rid).replace("/status", "") + "/cancel")
            s = {**s, "status": f"abgebrochen ({grund})"}
            break
    m.halt = True
    _LETZTE_ROUTE[0] = route
    erg = {"name": name, "route": route, "status": s.get("status"), "sekunden": round(time.time() - t0),
           **m.werte(), "urls": urls(s), "fehler": s.get("fehler") or s.get("error") or s.get("detail")
           or (None if rid else a)}
    g.log(LOG, f"{name}: {erg['status']} in {erg['sekunden']} s, VRAM-Spitze {erg['vram_spitze_gb']} GB, "
               f"Temp {erg['temperatur_max']}" + (f", Fehler: {str(erg['fehler'])[:300]}" if erg["fehler"] else ""))
    return erg


def main():
    ordner = os.path.abspath(sys.argv[1])
    teile = set(sys.argv[2:]) or {"A", "B", "C"}
    os.makedirs(ordner, exist_ok=True)
    pfad_json = os.path.join(ordner, "benchmark-ergebnisse.json")
    alle = g.json_datei(pfad_json, {}) or {}

    def merken(e, datei=None):
        e["dateien"] = [d for d in ([datei] if datei else
                                    [g.laden(u, os.path.join(ordner, "Dateien", f"{e['name']}{os.path.splitext(u)[1]}"))
                                     for u in e.get("urls", [])]) if d]
        alle[e["name"]] = e
        json.dump(alle, open(pfad_json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    motive = minimax.portfolio_motive()
    if "A" in teile:
        for motiv, (prompt, seite) in motive.items():
            merken(auftrag(f"klein2mp_{motiv}", "local/flux2-klein-4b",
                           {"prompt": prompt, "aspect_ratio": seite, "resolution": "2 MP", "seed": SEED}, 16))
    if "B" in teile:
        pe = g.json_datei(PORTFOLIO_ERG, {}) or {}
        for motiv, (prompt, seite) in VIDEO.items():
            start = next(iter(pe.get(f"bild_{motiv}_flux2dev", {}).get("urls") or []), None)
            if not start:
                g.log(LOG, f"wan {motiv}: kein Startbild von FLUX.2 dev")
                continue
            for stufe in ("Schnell", "Fein"):
                merken(auftrag(f"wan14b_{stufe.lower()}_{motiv}", "labor/wan-2.2-14b",
                               {"prompt": prompt, "start_image_url": start, "aspect_ratio": seite,
                                "resolution": "720p", "duration": 5, "qualitaet": stufe, "seed": SEED}, 30,
                               allein=True, max_s=2 * 3600))
    if "C" in teile:
        # die stärksten Bilder aus Reihe 6 und dem Showcase: in den Ausgabeordner der Brücke, dann SeedVR2 2×
        quelle = os.path.join(g.COMFY_AUSGABE, "studio", "benchmark")
        os.makedirs(quelle, exist_ok=True)
        auswahl = [d for d in os.environ.get("BENCH_C_DATEIEN", "").split("|") if d and os.path.isfile(d)]
        show = os.path.join(ordner, "..", "2026-11-28 Portfolio-Automatik (KI-Kiste)", "9 Showcase MiniMax H3")
        for muster in (() if auswahl else ("01 Editorial-Porträt – seed 7_", "03 Architektur", "05 Concept-Art")):
            treffer = sorted(f for f in os.listdir(show) if f.startswith(muster) and f.endswith(".png")) \
                if os.path.isdir(show) else []
            if treffer:
                auswahl.append(os.path.join(show, treffer[0]))
        for nr, datei in enumerate(auswahl, 1):
            ziel = os.path.join(quelle, f"auswahl_{nr}.png")
            shutil.copy2(datei, ziel)
            url = f"{g.BRUECKE}/files/studio/benchmark/auswahl_{nr}.png"
            if (alle.get(f"seedvr2_{nr}_{os.path.basename(datei)[:20]}") or {}).get("status") == "completed":
                continue  # beim Weitermachen nach einer Pause nicht noch einmal rechnen
            merken(auftrag(f"seedvr2_{nr}_{os.path.basename(datei)[:20]}", "local/tool/hochskalieren",
                           {"source_image_url": url, "style": "SeedVR2", "factor": "2x"}, 16, allein=True))
    # Blatt: je Motiv Klein 1 MP | Klein 2 MP | FLUX.2 dev 2 MP | MiniMax H3
    pe = g.json_datei(PORTFOLIO_ERG, {}) or {}
    rf6 = os.path.join(ordner, "..", "2026-11-28 Portfolio-Automatik (KI-Kiste)", "6 KI-Bild (Modellvergleich)")
    zeilen = []
    for motiv in motive:
        zeilen.append((motiv, [
            {"kurz": "FLUX 3 Klein 1 MP", "datei": os.path.join(rf6, f"{motiv} – flux2klein.png")},
            {"kurz": "FLUX 3 Klein 2 MP", "datei": next(iter(alle.get(f"klein2mp_{motiv}", {}).get("dateien") or []), None)},
            {"kurz": "FLUX.2 dev 2 MP", "datei": os.path.join(rf6, f"{motiv} – flux2dev.png")},
            {"kurz": "MiniMax H3 4 MP", "datei": next((os.path.join(rf6, "minimax_h3", f) for f in sorted(
                os.listdir(os.path.join(rf6, "minimax_h3"))) if f.startswith(motiv + "_")), None)
             if os.path.isdir(os.path.join(rf6, "minimax_h3")) else None},
        ]))
    for _m, liste in zeilen:
        for x in liste:
            if x["datei"] and not os.path.isfile(x["datei"]):
                x["datei"] = None
    blatt = vergleich.blatt(os.path.join(ordner, "00 Benchmark Bild.jpg"),
                            "Bildmodelle auf kiste – gleicher Prompt, Seed 20261122", zeilen)
    # Tabelle
    z = ["# Benchmark Bild- und Videomodelle (kiste, Radeon Pro W7900 48 GB)", "",
         f"Stand {time.strftime('%Y-%m-%d %H:%M')} – Zeiten inkl. Laden des Modells, gemessen von der Brücke.", "",
         "| Auftrag | Status | Sekunden | VRAM-Spitze GB | Hotspot max °C |", "|---|---|---|---|---|"]
    for e in alle.values():
        z.append(f"| {e['name']} | {e['status']} | {e.get('sekunden')} | {e.get('vram_spitze_gb')} | "
                 f"{(e.get('temperatur_max') or {}).get('junction')} |")
    open(os.path.join(ordner, "00 Benchmark.md"), "w", encoding="utf-8").write("\n".join(z) + "\n")
    g.log(LOG, f"Benchmark fertig: {len(alle)} Aufträge, Blatt {blatt}")


if __name__ == "__main__":
    main()
