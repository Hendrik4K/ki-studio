#!/usr/bin/env python3
"""Nachtschicht auf kiste (28.11.2026, Hendrik: „die Rechenpower nutzen“ – Punkte 2, 4, 5 und 7 der Liste).

  clips      entfallen (10.12.2026: die Startbilder stammten von MiniMax H3, das entfernt wurde)
  render     „Render vs. KI“: Eight Mix 1 als Blender-Render und als KI-Foto, beide mit Wan „Fein“ bewegt
  drehteller TRELLIS 2: Parfüm als 3D-Objekt mit Drehteller-Clip
Alle Aufträge über benchmark.auftrag: Sicherheitsprüfung, nur ein Programm auf der Karte, Abbruch bei fremdem
Grafikspeicher, Speichernot oder Hitze.

  python3 nachtschicht.py <ordner> [clips] [render] [drehteller]
"""
import json
import os
import shutil
import sys
import time

import benchmark as b
import gemeinsam as g

KV = os.path.join(g.HOME, "ki-studio", "Ergebnisse", "KI-Vergleiche")
AUTO = os.path.join(KV, "2026-11-28 Portfolio-Automatik (KI-Kiste)")
QUELLE = os.path.join(g.COMFY_AUSGABE, "studio", "nachtschicht")
WAN_AUFL = os.environ.get("NS_WAN_AUFL", "480p")
WAN_STUFE = os.environ.get("NS_WAN_STUFE", "Schnell")


def erstes(ordner, anfang):
    try:
        return next(os.path.join(ordner, f) for f in sorted(os.listdir(ordner)) if f.startswith(anfang)
                    and f.lower().endswith((".png", ".jpg")))
    except (StopIteration, OSError):
        return None


def bereitstellen(datei, name):
    """Datei in den Ausgabeordner der Brücke legen → URL, die Brücke und ComfyUI lesen können."""
    os.makedirs(QUELLE, exist_ok=True)
    ziel = os.path.join(QUELLE, name + os.path.splitext(datei)[1].lower())
    shutil.copy2(datei, ziel)
    return f"{g.BRUECKE}/files/studio/nachtschicht/{os.path.basename(ziel)}"


def main():
    ordner = os.path.abspath(sys.argv[1])
    teile = set(sys.argv[2:]) or {"clips", "render", "drehteller"}
    os.makedirs(ordner, exist_ok=True)
    pfad_json = os.path.join(ordner, "nachtschicht-ergebnisse.json")
    alle = g.json_datei(pfad_json, {}) or {}

    def merken(e):
        e["dateien"] = [d for d in (g.laden(u, os.path.join(ordner, "Dateien", f"{e['name']}_{i}{os.path.splitext(u)[1]}"))
                                    for i, u in enumerate(e.get("urls", []))) if d]
        alle[e["name"]] = e
        json.dump(alle, open(pfad_json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    def fertig(name):  # beim Weitermachen nach einer Pause: Fertiges nicht noch einmal rechnen
        return (alle.get(name) or {}).get("status") == "completed"

    def video(name, route, datei, prompt, seite, extra=None):
        if fertig(name):
            return
        if not datei or not os.path.isfile(datei):
            g.log(b.LOG, f"{name}: Startbild fehlt ({datei})")
            return
        body = {"prompt": prompt, "start_image_url": bereitstellen(datei, name), "aspect_ratio": seite,
                "resolution": "720p", "duration": 5, "seed": b.SEED, **(extra or {})}
        if "wan" in route:  # Wan 2.2 14B ist auf kiste sehr langsam (Benchmark 28.11.): 480p, 4 Schritte
            body.update(resolution=WAN_AUFL, qualitaet=WAN_STUFE)
        bedarf = 30 if "wan" in route else 34
        merken(b.auftrag(name, route, body, bedarf, allein=True, max_s=2 * 3600))

    if "clips" in teile:  # die Startbilder kamen von MiniMax H3 – am 10.12.2026 mit dem Modell entfernt
        g.log(b.LOG, "clips: entfallen (MiniMax H3 entfernt)")
    if "render" in teile:
        tiefe = os.path.join(AUTO, "3 Tiefenschärfe")
        blender = erstes(os.path.join(tiefe, "Blender"), "02 f")    # f∕2.8
        ki = erstes(os.path.join(tiefe, "KI (FLUX Klein)"), "02 f")
        bewegung = ("She smiles softly, shifts her weight and tucks a strand of blond hair behind her ear, natural "
                    "breathing, the blouse fabric moving slightly, slow camera push-in, the room stays still.")
        video("render_vs_ki_blender", "labor/wan-2.2-14b", blender, bewegung, "9:16", {"qualitaet": "Fein"})
        video("render_vs_ki_ki", "labor/wan-2.2-14b", ki, bewegung, "9:16", {"qualitaet": "Fein"})
    if "drehteller" in teile:
        rf6 = os.path.join(AUTO, "6 KI-Bild (Modellvergleich)")
        for name, datei in (("3d_parfuem", os.path.join(rf6, "produkt – flux2klein.png")),):
            if fertig(name):
                continue
            if not datei or not os.path.isfile(datei):
                g.log(b.LOG, f"{name}: Bild fehlt")
                continue
            body = {"art": "objekt", "bild_url": bereitstellen(datei, name), "qualitaet": "fein",
                    "name": f"Nachtschicht {name}", "uv_aufraeumen": False, "drehung": True}
            merken(b.auftrag(name, "local/3d", body, 30, allein=True, status="/local/3d/{rid}"))
    z = ["# Nachtschicht kiste", "", f"Stand {time.strftime('%Y-%m-%d %H:%M')}", "",
         "| Auftrag | Status | Sekunden | VRAM-Spitze GB |", "|---|---|---|---|"]
    z += [f"| {e['name']} | {e['status']} | {e.get('sekunden')} | {e.get('vram_spitze_gb')} |" for e in alle.values()]
    open(os.path.join(ordner, "00 Nachtschicht.md"), "w", encoding="utf-8").write("\n".join(z) + "\n")
    g.log(b.LOG, f"Nachtschicht fertig: {len(alle)} Aufträge")


if __name__ == "__main__":
    main()
