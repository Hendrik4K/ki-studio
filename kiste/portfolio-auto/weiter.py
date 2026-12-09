#!/usr/bin/env python3
"""Nach einer Pause (KI_User rechnet) weitermachen, sobald die Karte kurz frei ist (28.11.2026).

Fair-Play-Regel (Hendrik, 28.11.): KI_User startet selbst in eine belegte Karte – sobald er die Karte freigibt, nehmen
wir sie direkt wieder. „Frei“ heißt: GPU < 5 %, KI_User hat keinen Prozess mehr auf der Karte (sein Programm gibt zwischen
Schritten kurz Speicher frei – das ist keine Lücke)
und rechnet nicht – eine Messung über 20 s genügt, dann wird sofort belegt (Hendrik: „wenn Platz ist, direkt
belegen und rendern“). In eine Karte, auf der er rechnet, starten wir nicht. Kommt er zurück, tritt die Notbremse wie bisher
sofort zurück (zwei Programme gleichzeitig auf der Karte = Absturzgefahr für alle) – dann wartet dieses Skript
wieder und macht beim nächsten Freiwerden mit dem Rest weiter. Fertiges wird nie doppelt gerechnet.
Reihenfolge: Rest der Nachtschicht, danach Druckfassungen (SeedVR2) der Seed-Jagd-Gewinner."""
import json
import os
import subprocess
import sys
import time

import gemeinsam as g
import platz

LOG = "weiter.log"
NS = os.path.join(g.HOME, "ki-studio", "Ergebnisse", "KI-Vergleiche", "2026-11-28 Nachtschicht (KI-Kiste)")
BENCH = os.path.join(g.HOME, "ki-studio", "Ergebnisse", "KI-Vergleiche", "2026-11-28 Modell-Benchmark (KI-Kiste)")
JAGD = os.path.join(NS, "10 Seed-Jagd MiniMax")
GEWINNER = ("01 Editorial-Porträt – seed 2027_", "02 Produkt-Kampagne – seed 101_", "03 Architektur – seed 101_",
            "05 Concept-Art – seed 777_")
NS_AUFTRAEGE = ("clip_burg_ltx", "clip_burg_ltx_1080p", "clip_burg_wan", "clip_kathedrale_ltx", "clip_uhr_ltx",
                "clip_editorial_ltx", "render_vs_ki_blender", "render_vs_ki_ki", "3d_uhr", "3d_parfuem", "3d_fuchs")
FREI_PRUEF = int(os.environ.get("WEITER_FREI_PRUEF", "1"))  # Messungen à 20 s
RUNDEN = 30
LIVE = os.path.expanduser("~/.local/state/ki-live.txt")


def live(text):
    open(LIVE, "w").write(text + "\n")
    g.log(LOG, text)


def frei():
    vorher = g.cpu_sekunden(g.FREMDES_KONTO)
    time.sleep(20)
    ki = sum(t - vorher.get(p, 0) for p, t in g.cpu_sekunden(g.FREMDES_KONTO).items() if t >= vorher.get(p, 0))
    if g.tag_grund():  # 24-h-Rhythmus (04.12.2026): an KI_Users Tag nie
        return False
    return g.gpu_last() < 15 and g.fremd_vram_gb() < 1 and ki < 2  # Leerlauf mit Anzeige ~5–10 %


def warten(was):
    ruhig = 0
    n = 0
    while ruhig < FREI_PRUEF:
        ruhig = ruhig + 1 if frei() else 0
        n += 1
        if ruhig < FREI_PRUEF and n % 3 == 1:  # Log höchstens einmal pro Minute
            live(f"PAUSE: KI_User hat die Karte – sobald sie frei ist, sofort weiter mit {was}")


def offen_ns():
    d = g.json_datei(os.path.join(NS, "nachtschicht-ergebnisse.json"), {}) or {}
    return [n for n in NS_AUFTRAEGE if (d.get(n) or {}).get("status") != "completed"]


def offen_c(dateien):
    d = g.json_datei(os.path.join(BENCH, "benchmark-ergebnisse.json"), {}) or {}
    return [x for nr, x in enumerate(dateien, 1)
            if (d.get(f"seedvr2_{nr}_{os.path.basename(x)[:20]}") or {}).get("status") != "completed"]


dateien = [os.path.join(JAGD, f) for m in GEWINNER for f in sorted(os.listdir(JAGD)) if f.startswith(m)][:4]
ENDE = os.environ.get("PA_ENDE")  # z. B. "2026-11-30 00:00": danach nichts Neues mehr starten
for runde in range(1, RUNDEN + 1):
    if ENDE and time.time() >= time.mktime(time.strptime(ENDE, "%Y-%m-%d %H:%M")):
        live(f"Zeitfenster bis {ENDE} vorbei – Karte gehört wieder KI_User")
        break
    ns, c = offen_ns(), offen_c(dateien)
    if not ns and not c:
        break
    warten(f"noch offen: {len(ns)} Nachtschicht, {len(c)} Druckfassungen")
    platz.bereit(6)  # Platz aus unserer Reserve für Clips, 3D und Druckfassungen
    if ns:
        live(f"Karte frei – wir nehmen sie (Runde {runde}): " + ", ".join(ns))
        subprocess.run([sys.executable, "-u", "nachtschicht.py", NS, "clips", "render", "drehteller"])
    if not offen_ns() and offen_c(dateien):
        live("Druckfassungen (SeedVR2 2×): " + ", ".join(os.path.basename(x)[:24] for x in offen_c(dateien)))
        subprocess.run([sys.executable, "-u", "benchmark.py", BENCH, "C"],
                       env={**os.environ, "BENCH_C_DATEIEN": "|".join(dateien)})
ns, c = offen_ns(), offen_c(dateien)
live("Nachtschicht komplett – Claude sichtet, räumt auf und trägt den Verlauf ein" if not ns and not c
     else f"Nach {RUNDEN} Runden noch offen: {ns + [os.path.basename(x) for x in c]}")
