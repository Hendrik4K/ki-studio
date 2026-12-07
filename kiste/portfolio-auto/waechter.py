#!/usr/bin/env python3
"""GPU-Wächter für die Portfolio-Tests auf kiste (systemd-User-Dienst ki-portfolio-auto) – 22.11.2026.

Jede Minute (12 Proben à 5 s) wird geprüft:
  * GPU-Last: die höchste Probe der Minute < 5 %
  * KI_User rechnet nicht: dessen Prozesse zusammen < 3 s CPU-Zeit in der Minute (nur gelesen, nie angefasst)
  * eigene Brücke und eigenes ComfyUI ohne Auftrag
  * fremde Prozesse (KI_User) belegen höchstens so viel Grafikspeicher, dass noch 30 GB frei sind
    (sonst würde jeder Auftrag mangels VRAM übersprungen und der einzige Durchlauf wäre verschenkt)
Erst nach 60 solchen Minuten AM STÜCK startet ablauf.py – genau einmal. Jede belegte Minute setzt den Zähler auf 0.
Kein Sprachmodell, keine Netz-Aufrufe außer an die eigenen Dienste auf 127.0.0.2.

Merker in ~/.local/state/ki-portfolio-auto/: STOP (anhalten), NICHT_VOR (Sperre bis Datum), LAEUFT, FERTIG, FEHLER – mit LAEUFT/FERTIG/FEHLER
startet der Wächter den Ablauf nie ein zweites Mal (auch nicht nach Neustart des Dienstes).

Simulation (Test ohne echte Wartezeit):  PA_SIM=zustaende.json PA_MINUTE=0.1 PA_STATE=/tmp/x PA_AKTION="echo ok"
  zustaende.json = [{"busy": 0, "ki_cpu": 0, "leer": true, "fremd_vram": 33.7}, …] – eine Zeile je Minute.
"""
import json
import os
import pwd
import shlex
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gemeinsam as g  # noqa: E402

RUHE_MINUTEN = int(os.environ.get("PA_RUHE_MINUTEN", "60"))
MINUTE = float(os.environ.get("PA_MINUTE", "60"))
GRENZE_LAST = 5
GRENZE_KI_CPU = 3.0
# Fremder Grafikspeicher: mindestens so viel muss ohne fremde Prozesse frei sein (FLUX Klein 16 + 8 Reserve + eigenes ComfyUI ~5)
GRENZE_VRAM_FREI = float(os.environ.get("PA_VRAM_FREI", "30"))
LOG = "waechter.log"
SIM = os.environ.get("PA_SIM")


def merker(name):
    return os.path.exists(g.pfad(name))


def echte_minute():
    proben, schritt = [], MINUTE / 12
    vorher = g.cpu_sekunden(g.FREMDES_KONTO)
    for _ in range(12):
        proben.append(g.gpu_last())
        time.sleep(schritt)
        if merker("STOP"):
            break
    nachher = g.cpu_sekunden(g.FREMDES_KONTO)
    ki_cpu = sum(t - vorher.get(pid, 0) for pid, t in nachher.items() if t >= vorher.get(pid, 0))
    leer, warte_text = g.warteschlangen()
    procs = g.gpu_prozesse()
    ich = pwd.getpwuid(os.getuid()).pw_name
    fremd = round(sum(gb for _pid, konto, gb in procs if konto != ich), 1)
    benutzt, gesamt = g.vram()
    return {"busy": max(proben) if proben else 100, "busy_mittel": round(sum(proben) / max(len(proben), 1), 1),
            "ki_cpu": ki_cpu, "leer": leer, "warteschlangen": warte_text, "fremd_vram": fremd,
            "vram": round(benutzt, 1), "vram_gesamt": round(gesamt, 1),
            "gpu_prozesse": [f"{pid}:{konto}:{gb}GB" for pid, konto, gb in procs]}


def sim_minuten():
    with open(SIM, encoding="utf-8") as fh:
        for z in json.load(fh):
            time.sleep(MINUTE)
            yield {"busy": z.get("busy", 0), "busy_mittel": z.get("busy", 0), "ki_cpu": z.get("ki_cpu", 0),
                   "leer": z.get("leer", True), "warteschlangen": "simuliert", "fremd_vram": z.get("fremd_vram", 0),
                   "vram": 0, "vram_gesamt": z.get("vram_gesamt", 48.3), "gpu_prozesse": []}


def gesperrt_bis():
    """Merker NICHT_VOR (Inhalt „JJJJ-MM-TT HH:MM“): vorher zählt keine Minute als frei – z. B. solange ein Kollege
    die Karte noch braucht und nur kurz Pause macht. Fehlt die Datei oder ist sie unlesbar: keine Sperre."""
    try:
        with open(g.pfad("NICHT_VOR"), encoding="utf-8") as fh:
            text = fh.read().strip()
        return text if time.time() < time.mktime(time.strptime(text, "%Y-%m-%d %H:%M")) else None
    except (OSError, ValueError):
        return None


def gruende(m):
    g_ = []
    bis = gesperrt_bis()
    if bis:
        g_.append(f"gesperrt bis {bis} (NICHT_VOR)")
    tg = g.tag_grund()  # 24-h-Rhythmus (04.12.2026)
    if tg:
        g_.append(tg)
    if m["busy"] >= GRENZE_LAST:
        g_.append(f"GPU {m['busy']}%")
    if m["ki_cpu"] >= GRENZE_KI_CPU:
        g_.append(f"KI_User rechnet ({m['ki_cpu']} s CPU/min)")
    if not m["leer"]:
        g_.append(f"Warteschlange nicht leer ({m['warteschlangen']})")
    if m["vram_gesamt"] - m["fremd_vram"] < GRENZE_VRAM_FREI:
        g_.append(f"fremder Grafikspeicher {m['fremd_vram']} GB belegt (frei ohne ihn < {GRENZE_VRAM_FREI:g} GB)")
    return g_


def bericht():
    if SIM:
        return
    try:
        subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "bericht.py")],
                       timeout=120, capture_output=True)
    except subprocess.TimeoutExpired:
        pass


def ablauf_starten():
    aktion = os.environ.get("PA_AKTION")
    befehl = shlex.split(aktion) if aktion else [sys.executable, "-u",
                                                 os.path.join(os.path.dirname(os.path.abspath(__file__)), "ablauf.py")]
    with open(g.pfad("LAEUFT"), "w") as fh:
        fh.write(time.strftime("%Y-%m-%d %H:%M:%S\n"))
    g.log(LOG, "== START Ablauf:", " ".join(befehl))
    code = subprocess.run(befehl).returncode
    ziel = "FERTIG" if code == 0 else "FEHLER"
    with open(g.pfad(ziel), "w") as fh:
        fh.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} Rückgabe {code}\n")
    os.remove(g.pfad("LAEUFT"))
    g.log(LOG, f"== ENDE Ablauf: {ziel} (Rückgabe {code}) – der Wächter startet ihn nicht noch einmal")
    return code


def main():
    for m in ("LAEUFT", "FERTIG", "FEHLER"):
        if merker(m):
            g.log(LOG, f"Merker {m} liegt vor – nichts zu tun (Ablauf läuft nicht ein zweites Mal). Beenden.")
            return 0
    g.log(LOG, f"Wächter gestartet: {RUHE_MINUTEN} ruhige Minuten am Stück nötig (GPU < {GRENZE_LAST} %, "
               f"KI_User < {GRENZE_KI_CPU} s CPU/min, Warteschlangen leer, ohne fremde Prozesse ≥ {GRENZE_VRAM_FREI:g} GB VRAM frei){' – SIMULATION' if SIM else ''}")
    status = g.json_lesen("status.json", {}) or {}
    status.update(zustand="wartet", gestartet=time.strftime("%Y-%m-%d %H:%M:%S"), ruhige_minuten=0)
    status.setdefault("minuten_gesamt", 0)
    status.setdefault("minuten_belegt", 0)
    status.setdefault("max_ruhe_am_stueck", 0)
    quelle = sim_minuten() if SIM else iter(echte_minute, None)
    letzter_bericht = 0
    for m in quelle:
        if merker("STOP"):
            g.log(LOG, "STOP-Merker gefunden – Wächter hält an, ohne etwas zu starten.")
            status["zustand"] = "angehalten (STOP)"
            g.json_schreiben("status.json", status)
            return 0
        warum = gruende(m)
        status["minuten_gesamt"] += 1
        if warum:
            status["ruhige_minuten"] = 0
            status["minuten_belegt"] += 1
        else:
            status["ruhige_minuten"] += 1
        status["max_ruhe_am_stueck"] = max(status["max_ruhe_am_stueck"], status["ruhige_minuten"])
        status["letzte_minute"] = {**m, "zeit": time.strftime("%Y-%m-%d %H:%M:%S"), "gruende": warum}
        g.json_schreiben("status.json", status)
        g.log(LOG, f"ruhig {status['ruhige_minuten']:>2}/{RUHE_MINUTEN} | GPU max {m['busy']}% "
                   f"Ø{m['busy_mittel']}% | KI_User {m['ki_cpu']} s | fremder VRAM {m['fremd_vram']} GB | "
                   f"{'frei' if not warum else 'belegt: ' + '; '.join(warum)}")
        if time.time() - letzter_bericht > 1800:
            bericht()
            letzter_bericht = time.time()
        if status["ruhige_minuten"] >= RUHE_MINUTEN:
            status["zustand"] = "Ablauf läuft"
            g.json_schreiben("status.json", status)
            code = ablauf_starten()
            status["zustand"] = "fertig" if code == 0 else f"Fehler (Rückgabe {code})"
            g.json_schreiben("status.json", status)
            bericht()
            return 0
    g.log(LOG, "Simulation zu Ende – kein Start." if SIM else "Messquelle zu Ende.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
