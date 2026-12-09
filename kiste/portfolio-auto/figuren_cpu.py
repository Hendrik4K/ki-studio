#!/usr/bin/env python3
"""Hendriks 8 Blender-Figuren nur auf dem Prozessor rendern (30.11.2026: „die freie CPU nutzen“).

Je Figur: 360°-Drehung (BILDER Aufnahmen → MP4, 24 fps) und ein Porträt mit Augenkontakt.
Cycles „fein“ mit "gpu": false, Blender mit Software-OpenGL und nice 15 – die Grafikkarte wird nie benutzt.

  python3 figuren_cpu.py [kurzname ...]
"""
import json
import os
import subprocess
import sys
import time

from charakter import DAZ, FIGUREN

HOME = os.path.expanduser("~")
ZIEL = os.path.join(HOME, "ki-studio", "Ergebnisse", "KI-Vergleiche", "2026-11-30 Figuren (CPU-Render)")
SKRIPT = os.path.join(HOME, "ki-studio", "blender", "modell_aufnahmen.py")
OCIO = os.path.join(HOME, "ki-studio", "kleidung3d", "ocio", "config.ocio")
BILDER = 96
THREADS = os.environ.get("FIGUREN_THREADS", "24")


def blender(blend, auftrag, ordner):
    pfad = os.path.join(ordner, "auftrag.json")
    json.dump(auftrag, open(pfad, "w"), ensure_ascii=False)
    with open(os.path.join(ordner, "blender.log"), "a") as log:
        return subprocess.run(
            ["nice", "-n", "15", "blender", "-b", os.path.join(DAZ, blend), "--gpu-backend", "opengl",
             "--threads", THREADS, "--python-exit-code", "1", "--python", SKRIPT, "--", "rendern", pfad],
            env=dict(os.environ, OCIO=OCIO, LIBGL_ALWAYS_SOFTWARE="1"), stdout=log, stderr=subprocess.STDOUT).returncode


def figur(kurz, titel, blend):
    ordner = os.path.join(ZIEL, titel)
    video = os.path.join(ZIEL, f"{titel} – Drehung 360°.mp4")
    portraet = os.path.join(ZIEL, f"{titel} – Porträt.png")
    t0 = time.time()
    if not os.path.isfile(video):
        bilder = os.path.join(ordner, "drehung")
        os.makedirs(bilder, exist_ok=True)
        code = blender(blend, {"ordner": bilder, "hintergrund": "grau", "aufloesung": [768, 1024], "qualitaet": "fein",
                               "gpu": False, "augenkontakt": False,
                               "aufnahmen": [{"winkel": round(i * 360 / BILDER, 2), "hoehe": "auge", "abstand": "ganz",
                                              "licht": "studio"} for i in range(BILDER)]}, bilder)
        pngs = sorted(f for f in os.listdir(bilder) if f.endswith(".png"))
        print(f"[{time.strftime('%H:%M')}] {titel}: Drehung code {code}, {len(pngs)} Bilder", flush=True)
        if len(pngs) == BILDER:
            liste = os.path.join(bilder, "liste.txt")
            open(liste, "w").write("".join(f"file '{os.path.join(bilder, p)}'\nduration {1 / 24:.6f}\n" for p in pngs))
            subprocess.run(["nice", "-n", "15", "ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0",
                            "-i", liste, "-r", "24", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
                            "-movflags", "+faststart", video])
    if not os.path.isfile(portraet):
        p = os.path.join(ordner, "portraet")
        os.makedirs(p, exist_ok=True)
        code = blender(blend, {"ordner": p, "hintergrund": "grau", "aufloesung": [1200, 1500], "qualitaet": "fein",
                               "gpu": False,
                               "aufnahmen": [{"winkel": 20, "hoehe": "auge", "abstand": "portraet", "licht": "studio"}]}, p)
        pngs = sorted(f for f in os.listdir(p) if f.endswith(".png"))
        if pngs:
            os.replace(os.path.join(p, pngs[0]), portraet)
        print(f"[{time.strftime('%H:%M')}] {titel}: Porträt code {code}", flush=True)
    print(f"[{time.strftime('%H:%M')}] {titel}: fertig in {int(time.time() - t0)} s, Video {os.path.isfile(video)}",
          flush=True)


def main():
    nur = set(sys.argv[1:])
    os.makedirs(ZIEL, exist_ok=True)
    for kurz, titel, blend in FIGUREN:
        if (not nur or kurz in nur) and os.path.isfile(os.path.join(DAZ, blend)):
            figur(kurz, titel, blend)
    print("Figuren fertig", flush=True)


if __name__ == "__main__":
    main()
