#!/usr/bin/env python3
"""Harter Stopp am Ende eines abgesprochenen Zeitfensters (29.11.2026: Karte bis 0 Uhr für Hendrik):
ki-weiter beenden, laufende eigene Aufträge in ComfyUI abbrechen und den Grafikspeicher freigeben."""
import subprocess

import gemeinsam as g

subprocess.run(["systemctl", "--user", "stop", "ki-weiter", "ki-charakter"])
g.notbremse("weiter.log")
open(g.os.path.expanduser("~/.local/state/ki-live.txt"), "w").write("0 Uhr: Zeitfenster vorbei – Karte freigegeben für KI_User\n")
g.log("weiter.log", "ENDE Zeitfenster: ki-weiter gestoppt, eigene Karte frei")
