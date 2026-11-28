#!/usr/bin/env python3
"""MiniMax H3 Image in der Portfolio-Automatik (kiste, 22.11.2026) – lokal, ohne Brücke und ohne Kosten.

Zwei Teile in EINEM Lauf (ein Modell-Laden):
  A) Vergleich (Reihe 6): dieselben sechs Motive wie portfolio.py, derselbe Seed (20261122) – Spalte „minimax_h3“
  B) Showcase (Reihe 9): eigene, ausgearbeitete Portfolio-Motive in voller Auflösung, je zwei Seeds

MiniMax H3 gibt es nicht in Brücke/Studio. Gerendert wird wie beim Bildvergleich vom 19.11. mit
~/.cache/ki-studio/einrichtung/comfy_kopflos.py (ComfyUI ohne Server, kein Port, kein Schlüssel) als eigener
systemd-Lauf mit Speichergrenzen. Das Modell braucht beim Laden ~42 GB VRAM (Textteil 26 GB, Bildteil 20 GB) –
deshalb vorher das eigene ComfyUI leeren und auf freie Karte warten; sonst wird MiniMax übersprungen (nicht erzwungen).

  python3 minimax.py ERGEBNISORDNER          (vom Ablauf aufgerufen)
  python3 minimax.py ERGEBNISORDNER --trocken (nur Aufträge schreiben und prüfen, keine GPU)
"""
import ast
import json
import math
import os
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gemeinsam as g  # noqa: E402
import vergleich  # noqa: E402

LOG = "minimax.log"
EINRICHTUNG = os.path.join(g.HOME, ".cache", "ki-studio", "einrichtung")
KOPFLOS = os.path.join(EINRICHTUNG, "comfy_kopflos.py")
COMFY_PY = os.path.join(g.HOME, "ki-studio", "ComfyUI", "venv", "bin", "python")
MODELLE = os.path.join(g.HOME, "ki-studio", "ComfyUI", "models")
DATEIEN = {"unet": ("diffusion_models", "minimax_h3_image_pruned_int8_convrot.safetensors"),
           "clip": ("text_encoders", "qwen3vl_32b_minimax_h3_int8_convrot.safetensors"),
           "vae": ("vae", "minimax_h3_image_vae_fp16.safetensors")}
PORTFOLIO_PY = os.path.join(g.HOME, "claude-tests", "portfolio-2026-11-21", "portfolio.py")
SEED = 20261122
SHOW_SEEDS = (20261122, 7)
STEPS = 6            # wie am 19.11. (86 s für 2048×2048 inkl. Laden)
FLAECHE = 2048 * 2048  # „The model is tuned for 2048x2048 pixels of area“ (ComfyUI-Knoten)
BEDARF_GB = 34       # + 8 GB Puffer in g.sicher → 42 GB frei
VERGLEICH_ORDNER = "6 KI-Bild (Modellvergleich)"
SHOW_ORDNER = "9 Showcase MiniMax H3"

# Showcase: Motive, die im Portfolio stark wirken und verschiedene Stärken zeigen (Haut, Material, Licht, Schrift, Raum)
SHOWCASE = {
    "01 Editorial-Porträt": (
        "High-end fashion editorial portrait of a woman in her thirties with short platinum hair, wearing a sculptural "
        "oversized coat in deep emerald wool, standing against a raw concrete wall. Hard late-afternoon sunlight cuts a "
        "diagonal shadow across her face, one eye in light, one in shadow. Visible skin pores and fine peach fuzz, "
        "natural imperfections, subtle film grain, shot on medium format, 110mm lens, f/4, Vogue editorial styling",
        "3:4"),
    "02 Produkt-Kampagne": (
        "Luxury advertising photograph of a mechanical wristwatch with a skeleton dial and polished titanium case, "
        "floating at a slight angle above a dark slate surface, thin mist drifting around it, a single hard rim light "
        "from behind tracing the edges, tiny gears visible through the crystal, razor-sharp detail, deep black "
        "background, premium magazine campaign look", "4:5"),
    "03 Architektur": (
        "Architectural photograph of a modern cantilevered concrete villa on a rocky Norwegian fjord at blue hour, "
        "floor-to-ceiling glass glowing with warm interior light, a still dark water surface with perfect reflections, "
        "light snow on the rocks, long exposure, verticals corrected, wide-angle tilt-shift lens, Architectural Digest "
        "cover quality", "16:9"),
    "04 Typo-Plakat": (
        "Swiss International Style typographic poster for a design festival, strict grid, huge bold sans-serif headline "
        "'KI STUDIO' in black, smaller text 'Bild · Video · 3D' and 'Ausstellung 2027' set in clean Helvetica-like "
        "type, one large vermilion red circle overlapping the letters, off-white paper texture, subtle offset print "
        "misregistration, museum-quality print", "2:3"),
    "05 Concept-Art": (
        "Cinematic concept art of an abandoned overgrown cathedral turned into a greenhouse, sunlight streaming through "
        "broken stained-glass windows in colored beams, a lone figure in a red raincoat walking down the aisle between "
        "giant ferns and hanging vines, dust particles in the air, sense of scale, atmospheric perspective, "
        "film still from a big-budget fantasy movie", "16:9"),
    "06 Action-Foto": (
        "Professional sports photograph of a female sprinter exploding out of the starting blocks on a wet blue track "
        "at night, stadium floodlights behind her, water droplets frozen mid-air around her spikes, muscles tense, "
        "determined expression, 1/4000s shutter, 400mm telephoto compression, shallow depth of field, Olympic "
        "photojournalism", "3:4"),
}


def groesse(seite):
    """Seitenverhältnis „3:4“ → (Breite, Höhe), Fläche ≈ 2048², Vielfache von 32 (Raster des Knotens)."""
    a, b = (float(x) for x in seite.split(":"))
    w = int(round(math.sqrt(FLAECHE * a / b) / 32) * 32)
    h = int(round(FLAECHE / w / 32) * 32)
    return w, h


def portfolio_motive():
    """BILDER aus portfolio.py lesen, ohne es auszuführen (nur das Wörterbuch-Literal)."""
    with open(PORTFOLIO_PY, encoding="utf-8") as fh:
        baum = ast.parse(fh.read())
    for knoten in baum.body:
        if isinstance(knoten, ast.Assign) and any(getattr(t, "id", "") == "BILDER" for t in knoten.targets):
            return ast.literal_eval(knoten.value)
    raise RuntimeError("BILDER nicht in portfolio.py gefunden")


def workflow(text, seite, seed, prefix):
    w, h = groesse(seite)
    return {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": DATEIEN["unet"][1], "weight_dtype": "default"}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": DATEIEN["clip"][1], "type": "minimax",
                                                       "device": "default"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": DATEIEN["vae"][1]}},
        "cond": {"class_type": "MiniMaxH3ImageConditioning", "inputs": {"clip": ["clip", 0], "vae": ["vae", 0],
                                                                       "prompt": text, "width": w, "height": h}},
        "neg": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["cond", 0]}},
        "sample": {"class_type": "KSampler", "inputs": {"model": ["unet", 0], "positive": ["cond", 0],
                                                       "negative": ["neg", 0], "latent_image": ["cond", 1],
                                                       "seed": seed, "steps": STEPS, "cfg": 1.0, "sampler_name": "euler",
                                                       "scheduler": "simple", "denoise": 1.0}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": {"class_type": "SaveImage", "inputs": {"images": ["dec", 0], "filename_prefix": prefix}},
    }


# Seed-Jagd (28.11.2026): PA_MM_MOTIVE="01,02,03,05" PA_MM_SEEDS="11,23,…" PA_MM_ORDNER="10 Seed-Jagd MiniMax" –
# nur diese Showcase-Motive mit diesen Seeds, ohne Reihe-6-Vergleich
JAGD_MOTIVE = [m for m in os.environ.get("PA_MM_MOTIVE", "").split(",") if m]
if JAGD_MOTIVE:
    SHOWCASE = {t: v for t, v in SHOWCASE.items() if any(t.startswith(m) for m in JAGD_MOTIVE)}
    SHOW_SEEDS = tuple(int(x) for x in os.environ.get("PA_MM_SEEDS", "11,23,42,101,777,2027").split(","))
    SHOW_ORDNER = os.environ.get("PA_MM_ORDNER", "10 Seed-Jagd MiniMax")


def auftraege():
    liste = []
    if JAGD_MOTIVE:
        for titel, (text, seite) in SHOWCASE.items():
            for seed in SHOW_SEEDS:
                liste.append({"name": f"show_{titel}_{seed}", "teil": "showcase", "motiv": titel, "seite": seite,
                              "seed": seed, "text": text,
                              "prompt": workflow(text, seite, seed, f"{SHOW_ORDNER}/{titel} – seed {seed}")})
        return liste
    for motiv, (text, seite) in portfolio_motive().items():
        liste.append({"name": f"vergleich_{motiv}", "teil": "vergleich", "motiv": motiv, "seite": seite, "seed": SEED,
                      "text": text, "prompt": workflow(text, seite, SEED, f"{VERGLEICH_ORDNER}/minimax_h3/{motiv}")})
    for titel, (text, seite) in SHOWCASE.items():
        for seed in SHOW_SEEDS:
            liste.append({"name": f"show_{titel}_{seed}", "teil": "showcase", "motiv": titel, "seite": seite,
                          "seed": seed, "text": text,
                          "prompt": workflow(text, seite, seed, f"{SHOW_ORDNER}/{titel} – seed {seed}")})
    return liste


def pruefen(liste):
    """Ohne GPU: Modelldateien da, Größen im Raster, Werte wie im erprobten Workflow vom 19.11."""
    fehler = [f"fehlt: {d}/{n}" for d, n in DATEIEN.values() if not os.path.isfile(os.path.join(MODELLE, d, n))]
    for a in liste:
        c = a["prompt"]["cond"]["inputs"]
        if c["width"] % 32 or c["height"] % 32 or not 3.8e6 < c["width"] * c["height"] < 4.6e6:
            fehler.append(f"Größe {a['name']}: {c['width']}×{c['height']}")
    for d in (KOPFLOS, COMFY_PY):
        if not os.path.exists(d):
            fehler.append(f"fehlt: {d}")
    return fehler


def comfy_leeren():
    """Eigenes ComfyUI (ki-comfyui, 8191) gibt seine geladenen Modelle ab – wie es die Brücke selbst tut."""
    g.frag(g.COMFY + "/free", "-X", "POST", "-H", "Content-Type: application/json",
           "--data-binary", '{"unload_models": true, "free_memory": true}', "-m", "60", timeout=90)


def main():
    ordner = os.path.abspath(sys.argv[1])
    trocken = "--trocken" in sys.argv
    liste = auftraege()
    fehler = pruefen(liste)
    os.makedirs(ordner, exist_ok=True)
    datei = os.path.join(ordner, "minimax-auftraege.json")
    with open(datei, "w", encoding="utf-8") as fh:
        json.dump([{"name": a["name"], "prompt": a["prompt"]} for a in liste], fh, ensure_ascii=False, indent=1)
    meta = {"modell": "MiniMax H3 Image (lokal, int8)", "dateien": DATEIEN, "steps": STEPS, "cfg": 1.0,
            "sampler": "euler/simple", "flaeche": "≈2048×2048",
            "auftraege": [{k: a[k] for k in ("name", "teil", "motiv", "seite", "seed", "text")} |
                          {"groesse": groesse(a["seite"])} for a in liste], "pruefung": fehler or "ok"}
    if trocken or fehler:
        meta["status"] = "trocken geprüft" if trocken and not fehler else f"nicht gestartet: {fehler}"
        json.dump(meta, open(os.path.join(ordner, "minimax-ergebnisse.json"), "w", encoding="utf-8"),
                  ensure_ascii=False, indent=1)
        g.log(LOG, "MiniMax:", meta["status"], f"({len(liste)} Aufträge)")
        return 1 if fehler else 0
    # freie Karte: eigenes ComfyUI leeren, dann wie jeder Auftrag warten (höchstens 1 h, sonst überspringen)
    ok, info = g.sicher(BEDARF_GB, 3600, LOG)
    if ok and not g.karte_allein(LOG):
        ok, info = False, "Karte nicht leer"
    if ok and g.ram_frei_gb() < 90:
        ok, info = False, f"RAM frei {g.ram_frei_gb():.0f} GB < 90 GB"
    if ok and g.fremd_vram_gb() > 1:
        # 27.11.: KI_User hielt noch einen GPU-Prozess (Pause zwischen zwei Schritten) – nur bei ganz leerer Karte
        ok, info = False, f"KI_User hält noch {g.fremd_vram_gb()} GB Grafikspeicher"
    if not ok:
        meta["status"] = f"übersprungen – kiste nicht frei ({info})"
        json.dump(meta, open(os.path.join(ordner, "minimax-ergebnisse.json"), "w", encoding="utf-8"),
                  ensure_ascii=False, indent=1)
        g.log(LOG, "MiniMax übersprungen:", info)
        return 2
    # 28.11.2026: EIN Bild pro Prozess. Im selben Prozess lädt ComfyUI beim zweiten Bild das 26-GB-Textmodell neu,
    # ohne das alte freizugeben – der Speicher lief gegen 64 GB und Swap (27.11.: Absturz von kiste, 28.11.: 30 min
    # Stillstand). Ein frischer Prozess je Bild lädt ~45 GB neu (≈ 40 s), gibt danach aber alles zurück.
    protokoll = g.pfad("minimax-comfy.log")
    g.log(LOG, f"MiniMax startet: {len(liste)} Bilder, je Bild ein Prozess, frei: {info}")
    m = g.Messung()
    m.start()
    t0, grund = time.time(), None
    with open(protokoll, "a") as fh:
        fh.write(f"\n===== {time.strftime('%Y-%m-%d %H:%M:%S')} Portfolio MiniMax ({ordner}) =====\n")
    einzel = os.path.join(ordner, "minimax-auftrag-einzeln.json")
    for nr, a in enumerate(liste, 1):
        if nr > 1 and not g.karte_allein(LOG):
            grund = "Karte nicht leer geworden"
            break
        with open(einzel, "w", encoding="utf-8") as fh:
            json.dump([{"name": a["name"], "prompt": a["prompt"]}], fh, ensure_ascii=False)
        einheit = f"ki-portfolio-minimax-{time.strftime('%H%M%S')}-{nr:02d}"
        befehl = ["systemd-run", "--user", "--collect", "--wait", "--quiet", f"--unit={einheit}",
                  "-p", "MemoryHigh=56G", "-p", "MemoryMax=64G", "-p", "OOMPolicy=stop", "-p", "Nice=5",
                  "bash", "-c", f"cd {EINRICHTUNG} && {COMFY_PY} -I comfy_kopflos.py '{einzel}' '{ordner}' >> '{protokoll}' 2>&1"]
        g.log(LOG, f"MiniMax Bild {nr}/{len(liste)}: {a['name']}")
        p = subprocess.Popen(befehl)
        t1 = time.time()
        while p.poll() is None:
            time.sleep(5)
            if m.zu_heiss:
                grund = f"zu heiß {m.tmax}"
            elif m.fremd:
                grund = m.fremd
            elif time.time() - t1 > 15 * 60:
                grund = f"Bild {a['name']} über 15 min"
            elif time.time() - t0 > 2 * 3600:
                grund = "über 2 h"
            if grund:
                g.log(LOG, "MiniMax wird angehalten:", grund)
                subprocess.run(["systemctl", "--user", "stop", einheit], timeout=120)
                p.wait(timeout=300)
                break
        if grund:
            break
    try:
        os.remove(einzel)
    except OSError:
        pass
    m.halt = True
    # Ergebnisse aus den ERGEBNIS-Zeilen dieses Laufs
    erg = {}
    with open(protokoll, encoding="utf-8", errors="replace") as fh:
        teil = fh.read().split(f"Portfolio MiniMax ({ordner})")[-1]
    for zeile in teil.splitlines():
        if zeile.startswith("ERGEBNIS "):
            try:
                e = json.loads(zeile[9:])
                erg[e["name"]] = e
            except ValueError:
                pass
    meta.update({"status": grund and f"abgebrochen ({grund})" or f"fertig (Rückgabe {p.returncode})",
                 "sekunden_gesamt": round(time.time() - t0), "messung": m.werte(), "ergebnisse": erg})
    json.dump(meta, open(os.path.join(ordner, "minimax-ergebnisse.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    # Showcase-Blatt: je Motiv eine Zeile, Spalten = Seeds
    zeilen = []
    for titel in SHOWCASE:
        zeilen.append((titel, [{"kurz": f"seed {s}", "datei": next(iter(erg.get(f"show_{titel}_{s}", {})
                                                                         .get("dateien") or []), None)}
                               for s in SHOW_SEEDS]))
    blatt = vergleich.blatt(os.path.join(ordner, SHOW_ORDNER, "00 Showcase.jpg"),
                            "MiniMax H3 Image – Showcase (lokal, 2048² Fläche, 6 Schritte)", zeilen)
    gut = sum(1 for e in erg.values() if e.get("dateien") and not e.get("fehler"))
    g.log(LOG, f"MiniMax fertig: {gut}/{len(liste)} Bilder in {round(time.time() - t0)} s; Blatt {blatt}; "
               f"VRAM-Spitze {m.werte()['vram_spitze_gb']} GB, max {m.tmax}")
    return 0 if gut == len(liste) else 3


if __name__ == "__main__":
    sys.exit(main())
