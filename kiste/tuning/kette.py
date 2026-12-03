#!/usr/bin/env python3
"""Warte-Kette für die offenen Tuning-Messreihen (30.11.2026, Hendrik: „die Benchmarks weiter, wenn wieder Platz ist“).

Läuft als eigener Dienst (systemd-run --user --unit=ki-tuning …), ohne Endzeit:
  1. wartet, bis die Demo-Nacht fertig ist (~/.local/state/demo-nacht-fertig) – die hat Vorrang;
  2. wartet auf eine echte Lücke: KI_User < 1 GB auf der Karte und GPU-Last < 15 %, 45 s am Stück, ki-weiter läuft nicht;
  3. fährt den nächsten offenen Auftrag einzeln über messreihen.py (Brücke, Schutzregeln der Automatik);
  4. kommt KI_User zurück, bricht messreihen.py ab (Messung.fremd → Notbremse) – die Kette wartet auf die nächste
     Lücke und macht an derselben Stelle weiter;
  5. M4-Varianten brauchen einen ComfyUI-Drop-in (tuning.conf): er wird nur für die Variante gesetzt und nach der
     Variante, nach jedem Abbruch, bei jedem Fehler und beim Beenden des Dienstes sofort wieder entfernt.
M1/M2 fehlen absichtlich (brauchen _modell_behalten in der eingespielten Brücke). Am Ende: ~/.local/state/tuning-reihen-fertig

  python3 kette.py --plan        nur zeigen, was noch offen ist (keine GPU)
"""
import json
import os
import signal
import subprocess
import sys
import time

HIER = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.expanduser("~/.local/state")
STAND = os.path.join(STATE, "ki-tuning", "stand.json")
DEMO_FERTIG = os.path.join(STATE, "demo-nacht-fertig")
ALLES_FERTIG = os.path.join(STATE, "tuning-reihen-fertig")
DROPIN_DIR = os.path.expanduser("~/.config/systemd/user/ki-comfyui.service.d")
DROPIN = os.path.join(DROPIN_DIR, "tuning.conf")
ORDNER = "2026-11-30 Tuning-Messreihen (KI-Kiste)"
STARTBILD = "http://127.0.0.2:8199/files/studio/nachtschicht/clip_burg_wan.png"
RUHE_S = 45
MAX_VERSUCHE = 2  # ein Auftrag, der zweimal echt scheitert (failed), wird nicht endlos wiederholt
LOG = "tuning.log"

START = ("%h/ki-studio/ComfyUI/venv/bin/python main.py --listen 127.0.0.2 --port 8191 --disable-pinned-memory "
         "--disable-async-offload --reserve-vram 1.5 --disable-dynamic-vram --cache-ram 60")
KOPF = "# vorübergehend: Tuning-Messreihe M4 (kiste/tuning/kette.py) – wird nach der Variante wieder gelöscht\n[Service]\n"
VARIANTEN = {
    "aotriton-aus": KOPF + "Environment=TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL=0\n",
    "split": KOPF + f"ExecStart=\nExecStart={START} --use-split-cross-attention\n",
    "quad": KOPF + f"ExecStart=\nExecStart={START} --use-quad-cross-attention\n",
}
NOTIZ = {None: "heute (cache-ram 60, AOTriton an)", "aotriton-aus": "AOTriton aus",
         "split": "--use-split-cross-attention", "quad": "--use-quad-cross-attention"}

# (Reihe, Auftrag, Variante) – Reihenfolge: Grundlinie fertig machen, dann Format, Wachstum, zuletzt Attention
SCHRITTE = [("M0", n, None) for n in ("dev1", "dev2", "ltx720_5s", "wan480_i2v_5s")]
SCHRITTE += [("M5", n, None) for n in ("wan480_t2v_fp8_2s", "wan480_i2v_int8_2s")]
SCHRITTE += [("M3", n, None) for n in ("wan480_i2v_1s", "wan480_i2v_3s", "wan720_i2v_1s", "wan720_i2v_2s")]
for _v in (None, "aotriton-aus", "split", "quad"):
    SCHRITTE += [("M4", n, _v) for n in ("klein2", "wan480_i2v_2s", "ltx720_3s")]


def schluessel(reihe, name, variante):
    return f"{reihe}/{name}/{variante or 'heute'}"


def gemeinsam():
    sys.path.insert(0, os.environ.get("TUNING_GEMEINSAM") or os.path.join(HIER, "..", "portfolio-auto"))
    import gemeinsam as g  # noqa: E402
    return g


def stand_lesen():
    try:
        return json.load(open(STAND, encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def stand_schreiben(stand):
    os.makedirs(os.path.dirname(STAND), exist_ok=True)
    tmp = STAND + ".tmp"
    json.dump(stand, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    os.replace(tmp, STAND)


def offen(stand):
    return [s for s in SCHRITTE if (stand.get(schluessel(*s)) or {}).get("status") not in ("completed", "aufgegeben")]


def ist_aktiv(dienst):
    return subprocess.run(["systemctl", "--user", "is-active", "--quiet", dienst]).returncode == 0


def comfy_neu_starten(g, warum):
    """Nur wenn Brücke und ComfyUI nichts zu tun haben (sonst würde ein fremder Studio-Auftrag mit abgebrochen)."""
    for _ in range(120):
        if g.warteschlangen()[0]:
            break
        time.sleep(10)
    subprocess.run(["systemctl", "--user", "daemon-reload"], timeout=60)
    r = subprocess.run(["systemctl", "--user", "restart", "ki-comfyui"], timeout=300)
    g.log(LOG, f"Kette: ComfyUI neu gestartet ({warum}), Rückgabe {r.returncode}")


def dropin_setzen(g, variante):
    """variante=None → Drop-in weg (Originalzustand). Startet ComfyUI nur neu, wenn sich etwas ändert."""
    soll = VARIANTEN.get(variante) if variante else None
    try:
        ist = open(DROPIN, encoding="utf-8").read()
    except OSError:
        ist = None
    if ist == soll:
        return
    if soll is None:
        os.remove(DROPIN)
        try:
            os.rmdir(DROPIN_DIR)  # nur, wenn leer – andere Drop-ins blieben unberührt
        except OSError:
            pass
    else:
        os.makedirs(DROPIN_DIR, exist_ok=True)
        with open(DROPIN, "w", encoding="utf-8") as fh:
            fh.write(soll)
    comfy_neu_starten(g, f"Drop-in {variante or 'entfernt'}")


def luecke_abwarten(g):
    """Demo-Nacht fertig, ki-weiter aus, KI_User < 1 GB und Last < 15 % – RUHE_S am Stück."""
    ruhig_seit, zuletzt = None, 0
    while True:
        grund = None
        if not os.path.exists(DEMO_FERTIG):
            grund = "Demo-Nacht noch nicht fertig"
        elif ist_aktiv("ki-weiter"):
            grund = "ki-weiter läuft"
        elif g.fremd_vram_gb() >= 1 or g.gpu_last() >= 15:
            grund = f"Karte belegt (KI_User {g.fremd_vram_gb():.1f} GB, Last {g.gpu_last()} %)"
        if grund:
            ruhig_seit = None
            if time.time() - zuletzt > 900:
                g.log(LOG, f"Kette wartet: {grund}")
                zuletzt = time.time()
        else:
            ruhig_seit = ruhig_seit or time.time()
            if time.time() - ruhig_seit >= RUHE_S:
                return
        time.sleep(10)


def laeufe_von(g, reihe, name, notiz):
    """Alle Läufe dieses Auftrags in dieser Variante (gleiche Notiz) aus <Reihe>.json, älteste zuerst."""
    pfad = os.path.join(g.ERGEBNIS_BASIS, ORDNER, f"{reihe}.json")
    try:
        laeufe = json.load(open(pfad, encoding="utf-8"))
    except (OSError, ValueError):
        return []
    # 02.12.2026: früher nur nach dem Namen gesucht – dann galt split/quad als „completed“, weil der ältere Lauf
    # derselben Aufgabe (Variante „heute“) gefunden wurde, obwohl messreihen.py gar nicht gelaufen war
    return [e for lauf in laeufe if lauf.get("notiz") == notiz
            for e in lauf.get("auftraege", []) if e.get("name") == name]


def auftrag(g, reihe, name, variante):
    stopp = os.path.join(HIER, ".stopp")
    if os.path.exists(stopp):
        os.remove(stopp)  # der Abbruch von vorhin ist vorbei – die Lücke ist neu geprüft
    vorher = len(laeufe_von(g, reihe, name, NOTIZ[variante]))
    # „--notiz=…“ statt „--notiz …“: die Notizen der Attention-Varianten beginnen mit „--“, argparse hielt sie
    # sonst für einen eigenen Schalter und brach sofort ab (01.12.2026, 6 Läufe ohne Messung)
    cmd = [sys.executable, "-I", os.path.join(HIER, "messreihen.py"), reihe, "--nur", name, "--ordner", ORDNER,
           "--startbild", STARTBILD, "--notiz=" + NOTIZ[variante], "--warte-s", "300", "--max-minuten", "120"]
    subprocess.run(cmd, timeout=3 * 3600)
    neu = laeufe_von(g, reihe, name, NOTIZ[variante])
    if len(neu) <= vorher:
        return "fehler"  # kein neuer Lauf eingetragen → zählt als Versuch, statt fälschlich als fertig
    return str(neu[-1].get("status"))


def main():
    if "--plan" in sys.argv:
        stand = stand_lesen()
        for s in SCHRITTE:
            print(f"{schluessel(*s):40s} {(stand.get(schluessel(*s)) or {}).get('status', 'offen')}")
        return 0
    g = gemeinsam()
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))  # → finally: Drop-in zurück
    g.log(LOG, f"Kette startet: {len(offen(stand_lesen()))} Aufträge offen")
    try:
        dropin_setzen(g, None)  # falls ein früherer Lauf mitten in einer Variante endete
        while True:
            stand = stand_lesen()
            rest = offen(stand)
            if not rest:
                break
            reihe, name, variante = rest[0]
            luecke_abwarten(g)
            dropin_setzen(g, variante)
            status = auftrag(g, reihe, name, variante)
            eintrag = stand.get(schluessel(reihe, name, variante)) or {"versuche": 0}
            eintrag["letzter"] = status
            eintrag["zeit"] = time.strftime("%Y-%m-%d %H:%M")
            if status == "completed":
                eintrag["status"] = "completed"
            elif status in ("failed", "error", "fehler"):
                eintrag["versuche"] += 1
                if eintrag["versuche"] >= MAX_VERSUCHE:
                    eintrag["status"] = "aufgegeben"
            stand[schluessel(reihe, name, variante)] = eintrag
            stand_schreiben(stand)
            g.log(LOG, f"Kette: {schluessel(reihe, name, variante)} → {status}")
            weiter = offen(stand)
            # Drop-in sofort zurück: nach der Variante und nach jedem Abbruch/Fehler (dann wird vor dem nächsten
            # Versuch neu gesetzt – ComfyUI steht nie in einer Testeinstellung, während die Kette wartet)
            if variante and (status != "completed" or not weiter or weiter[0][2] != variante):
                dropin_setzen(g, None)
        open(ALLES_FERTIG, "w").write(time.strftime("%Y-%m-%d %H:%M\n"))
        g.log(LOG, "Kette fertig: alle offenen Messreihen gelaufen")
    finally:
        try:
            dropin_setzen(g, None)
        except Exception as fehler:  # noqa: BLE001 – im Protokoll sichtbar, Dienst endet trotzdem
            g.log(LOG, f"Kette: Drop-in zurückbauen fehlgeschlagen: {fehler}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
