#!/usr/bin/env python3
"""Schreibt AUTONOMER-ARBEITSBERICHT.md im Projektordner aus den echten Protokollen – nichts wird geschönt.
Läuft beim Start des Wächters, alle 30 min und nach dem Ablauf (22.11.2026)."""
import json
import os
import subprocess
import time

import gemeinsam as g

ZIEL = os.path.join(g.REPO, "AUTONOMER-ARBEITSBERICHT.md")


def lesen(pfad, standard=None):
    try:
        with open(pfad, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return standard


def log_zeilen(name, n):
    try:
        with open(g.pfad(name), encoding="utf-8") as fh:
            return fh.read().splitlines()[-n:]
    except OSError:
        return []


def main():
    status = g.json_lesen("status.json", {}) or {}
    ablauf = (g.json_lesen("ablauf.json", {}) or {}).get("schritte", [])
    vorb = lesen(os.path.join(os.path.dirname(os.path.abspath(__file__)), "vorbereitung.json"), {})
    ordner = (g.json_lesen("ergebnisordner.json", {}) or {}).get("ordner")
    merker = [m for m in ("STOP", "NICHT_VOR", "LAEUFT", "FERTIG", "FEHLER") if os.path.exists(g.pfad(m))]
    commits = subprocess.run(["git", "-C", g.REPO, "log", "--oneline", "08fb46e..HEAD"], capture_output=True,
                             text=True).stdout.strip()
    gesamt, belegt = status.get("minuten_gesamt", 0), status.get("minuten_belegt", 0)
    dienst = subprocess.run(["systemctl", "--user", "is-active", "ki-portfolio-auto"], capture_output=True,
                            text=True).stdout.strip() or "unbekannt"
    z = [f"# Autonomer Arbeitsbericht – KI-Kiste", "",
         f"Stand: {time.strftime('%Y-%m-%d %H:%M:%S')} (automatisch aus den Protokollen erzeugt, "
         f"`kiste/portfolio-auto/bericht.py`)", "",
         "## Kurzstatus", "",
         f"- Automatik: **{status.get('zustand', 'unbekannt')}**; Merker: {', '.join(merker) or 'keine'}",
         f"- GPU beobachtet: {gesamt} min, davon belegt {belegt} min; längste freie Phase am Stück: "
         f"{status.get('max_ruhe_am_stueck', 0)} min (nötig: 60)",
         "- " + ("Der Wächter hat noch keine Minute gemessen (Dienst noch nicht gestartet?)" if not gesamt else
                 "GPU wurde frei – Ablauf gestartet" if ablauf else
                 "GPU bisher nie 60 Minuten am Stück frei – noch keine Tests gelaufen"),
         f"- Dienst ki-portfolio-auto: {dienst}",
         ""]
    lm = status.get("letzte_minute")
    if lm:
        z += [f"- Letzte Messung {lm.get('zeit')}: GPU max {lm.get('busy')} %, KI_User {lm.get('ki_cpu')} s CPU/min, "
              f"fremder VRAM {lm.get('fremd_vram')} GB, Gründe: {', '.join(lm.get('gruende') or []) or 'frei'}", ""]
    z += ["## Vor der Abwesenheit erledigt (CPU)", ""]
    for punkt in vorb.get("erledigt", []):
        z.append(f"- {punkt}")
    z += ["", "## Ablauf nach freier GPU", ""]
    if not ablauf:
        z.append("- Noch nicht gestartet (die GPU war nie 60 Minuten am Stück frei).")
    for s in ablauf:
        z.append(f"- {'✅' if s['ok'] else '❌'} {s['zeit']} **{s['schritt']}** – {s['info']}")
    z += ["", "## Ergebnisse", ""]
    if ordner and os.path.isdir(ordner):
        z.append(f"Ordner: `{ordner}`")
        for r in lesen(os.path.join(ordner, "reihen-uebersicht.json"), []) or []:
            z.append(f"- {r['reihe']}: Blender {r['blender']}/{r['erwartet']}, KI {r['ki']}/{r['erwartet']}, "
                     f"Hybrid {r['hybrid']} – Status {r['status']}" + (f", Fehler: {r['fehler']}" if r.get("fehler") else ""))
        pe = lesen(os.path.join(g.HOME, "claude-tests", "portfolio-2026-11-21", "portfolio-ergebnisse.json"), {})
        for name, e in sorted((pe or {}).items()):
            z.append(f"- portfolio.py `{name}`: {e.get('status')} in {e.get('sekunden')} s, VRAM {e.get('vram_proc_gb')} GB"
                     + (f", Fehler: {str(e.get('fehler'))[:200]}" if e.get("fehler") else ""))
        mm = lesen(os.path.join(ordner, "minimax-ergebnisse.json"), {}) or {}
        if mm:
            e_ = mm.get("ergebnisse") or {}
            gut = sum(1 for e in e_.values() if e.get("dateien") and not e.get("fehler"))
            z.append(f"- MiniMax H3 (Reihe 6 + Showcase 9): {mm.get('status')} – {gut}/{len(mm.get('auftraege', []))} Bilder"
                     + (f", {mm.get('sekunden_gesamt')} s, VRAM-Spitze {(mm.get('messung') or {}).get('vram_spitze_gb')} GB"
                        if mm.get("messung") else ""))
            for name, e in sorted(e_.items()):
                if e.get("fehler"):
                    z.append(f"  - Fehler {name}: {str(e['fehler'])[:200]}")
    else:
        z.append("- Noch keine (es lief kein Test).")
    z += ["", "## Nicht automatisch möglich / ausstehend", ""]
    for punkt in vorb.get("offen", []):
        z.append(f"- {punkt}")
    z += ["", "## Fehler und Korrekturen", ""]
    for punkt in vorb.get("korrekturen", []):
        z.append(f"- {punkt}")
    fehler = [s for s in ablauf if not s["ok"]]
    for s in fehler:
        z.append(f"- Offen: {s['schritt']} – {s['info']}")
    z += ["", "## Lokale Git-Commits (seit 08fb46e, nicht gepusht)", "", "```", commits or "(keine)", "```", "",
          "Später auf dem PC bzw. nach GitHub-Anmeldung: `git -C ~/Desktop/KI-Studio-Portfolio/ki-studio push origin main`",
          "", "## Letzte Zeilen der Protokolle", "", "```"]
    z += log_zeilen("waechter.log", 8) + ["…"] + log_zeilen("ablauf.log", 15) + ["…"] + log_zeilen("reihen.log", 15)
    z += ["```", "", "## Prüfen und Stoppen", "", "```bash",
          "systemctl --user status ki-portfolio-auto",
          "tail -f ~/.local/state/ki-portfolio-auto/waechter.log",
          "touch ~/.local/state/ki-portfolio-auto/STOP && systemctl --user stop ki-portfolio-auto",
          "```", "", "## Nächste Schritte", ""]
    for punkt in vorb.get("naechste", []):
        z.append(f"- {punkt}")
    tmp = ZIEL + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write("\n".join(z) + "\n")
    os.replace(tmp, ZIEL)


if __name__ == "__main__":
    main()
