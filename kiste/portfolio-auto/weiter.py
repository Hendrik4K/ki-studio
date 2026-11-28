#!/usr/bin/env python3
"""Nach einer Pause (KI_User rechnet) weitermachen, sobald die Karte 15 Minuten am Stück frei ist (28.11.2026).
Dann: Rest der Nachtschicht (Fertiges wird übersprungen), danach Druckfassungen der Seed-Jagd-Gewinner."""
import os
import subprocess
import sys
import time

import gemeinsam as g

LOG = "weiter.log"
NS = os.path.join(g.HOME, "ki-studio", "Ergebnisse", "KI-Vergleiche", "2026-11-28 Nachtschicht (KI-Kiste)")
BENCH = os.path.join(g.HOME, "ki-studio", "Ergebnisse", "KI-Vergleiche", "2026-11-28 Modell-Benchmark (KI-Kiste)")
JAGD = os.path.join(NS, "10 Seed-Jagd MiniMax")
GEWINNER = ("01 Editorial-Porträt – seed 2027_", "02 Produkt-Kampagne – seed 101_", "03 Architektur – seed 101_",
            "05 Concept-Art – seed 777_")
LIVE = os.path.expanduser("~/.local/state/ki-live.txt")


def live(text):
    open(LIVE, "w").write(text + "\n")
    g.log(LOG, text)


def frei():
    vorher = g.cpu_sekunden(g.FREMDES_KONTO)
    time.sleep(20)
    ki = sum(t - vorher.get(p, 0) for p, t in g.cpu_sekunden(g.FREMDES_KONTO).items() if t >= vorher.get(p, 0))
    return g.gpu_last() < 5 and g.fremd_vram_gb() < 1 and ki < 2


ruhig = 0
while ruhig < 15:
    ruhig = ruhig + 1 if frei() else 0
    live(f"PAUSE: warte auf freie Karte ({ruhig}/15 min frei) – danach Rest der Nachtschicht + Druckfassungen")
    time.sleep(40)
live("Karte frei: Rest der Nachtschicht (Kathedrale, Uhr, Editorial, Render vs. KI, 3D-Drehteller)")
subprocess.run([sys.executable, "-u", "nachtschicht.py", NS, "clips", "render", "drehteller"])
dateien = [os.path.join(JAGD, f) for m in GEWINNER for f in sorted(os.listdir(JAGD)) if f.startswith(m)][:4]
live("Druckfassungen (SeedVR2 2×): " + ", ".join(os.path.basename(d)[:24] for d in dateien))
subprocess.run([sys.executable, "-u", "benchmark.py", BENCH, "C"], env={**os.environ, "BENCH_C_DATEIEN": "|".join(dateien)})
live("Nachtschicht komplett – Claude sichtet, räumt auf und trägt den Verlauf ein")
