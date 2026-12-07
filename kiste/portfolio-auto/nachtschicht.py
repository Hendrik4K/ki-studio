#!/usr/bin/env python3
"""Nachtschicht auf kiste (28.11.2026, Hendrik: „die Rechenpower nutzen“ – Punkte 2, 4, 5 und 7 der Liste).

  clips      Showcase-Stills werden 5-s-Clips: LTX-2.5 und Wan 2.2 14B „Fein“ (Uhr, Burg, Kathedrale, Editorial)
  render     „Render vs. KI“: Eight Mix 1 als Blender-Render und als KI-Foto, beide mit Wan „Fein“ bewegt
  drehteller TRELLIS 2: Uhr, Parfüm und Fuchs als 3D-Objekt mit Drehteller-Clip
(Die Seed-Jagd läuft über minimax.py mit PA_MM_MOTIVE; die Druckfassungen nach der Auswahl über benchmark.py C.)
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
SHOW = os.path.join(AUTO, "9 Showcase MiniMax H3")
# Seed-Jagd-Gewinner (28.11.2026) ersetzen die ersten Showcase-Seeds als Startbilder
JAGD = os.path.join(KV, "2026-11-28 Nachtschicht (KI-Kiste)", "10 Seed-Jagd MiniMax")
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

    if "clips" in teile:
        uhr = erstes(JAGD, "02 Produkt-Kampagne – seed 101_")
        burg = erstes(os.path.join(AUTO, "6 KI-Bild (Modellvergleich)", "minimax_h3"), "landschaft_")
        kathedrale = erstes(JAGD, "05 Concept-Art – seed 777_")
        editorial = erstes(JAGD, "01 Editorial-Porträt – seed 2027_")
        video("clip_burg_ltx", "labor/ltx-2.5", burg,
              "Slow majestic push-in toward the floating castle, waterfalls pouring into the sea of clouds, small "
              "airships drifting past, sunrise light slowly shifting across the towers. Wind and distant rushing water.",
              "16:9", {"fps": "24", "ton": True})
        video("clip_burg_ltx_1080p", "labor/ltx-2.5", burg,
              "Slow majestic push-in toward the floating castle, waterfalls pouring into the sea of clouds, small "
              "airships drifting past, sunrise light slowly shifting across the towers. Wind and distant rushing water.",
              "16:9", {"fps": "24", "ton": True, "resolution": "1080p"})
        video("clip_burg_wan", "labor/wan-2.2-14b", burg,
              "Slow majestic push-in toward the floating castle, waterfalls pouring into the sea of clouds, small "
              "airships drifting past, sunrise light slowly shifting across the towers.", "16:9", {"qualitaet": "Fein"})
        # 29.11.: Bewerbungs-Demo zuerst – die stärksten Motive in 1080p mit LTX-2.5 (schnell, mit Ton)
        video("clip_uhr_ltx", "labor/ltx-2.5", uhr,
              "Slow orbit around the floating skeleton wristwatch, the tiny gears turning, the second hand ticking, "
              "thin mist swirling, the rim light sliding along the titanium edges. Quiet mechanical ticking.",
              "9:16", {"fps": "24", "ton": True, "resolution": "1080p"})
        video("clip_editorial_ltx", "labor/ltx-2.5", editorial,
              "The model slowly turns her head toward the camera, the hard sunlight shadow sliding across her face, the "
              "emerald wool coat moving slightly in the wind, subtle film grain.", "9:16",
              {"fps": "24", "ton": False, "resolution": "1080p"})
        video("clip_kathedrale_ltx", "labor/ltx-2.5", kathedrale,
              "The figure in the red raincoat walks slowly down the aisle, dust particles drifting through the colored "
              "light beams, giant ferns and vines swaying gently, slow dolly forward. Soft echoing footsteps, birdsong.",
              "16:9", {"fps": "24", "ton": True, "resolution": "1080p"})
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
        for name, datei in (("3d_uhr", erstes(JAGD, "02 Produkt-Kampagne – seed 101_")),
                            ("3d_parfuem", os.path.join(rf6, "produkt – flux2klein.png")),
                            ("3d_fuchs", erstes(os.path.join(rf6, "minimax_h3"), "figur_"))):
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
