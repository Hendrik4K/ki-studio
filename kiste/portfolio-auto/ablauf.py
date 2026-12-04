#!/usr/bin/env python3
"""Portfolio-Ablauf nach einer freien GPU-Stunde (vom Wächter genau einmal gestartet) – 22.11.2026.

 1. Vorbereitungen prüfen (gebaute Fassung, Bibliothek, Studio-Abhängigkeiten)  – Fehler: sicher anhalten
 2. keine doppelten Portfolio-Prozesse, eigene Warteschlangen leer (höchstens 30 min warten)
 3. neue Fassung einspielen (bau/einspielen-<ID>.sh) – vorher Sicherung, zweimal leere Warteschlange prüfen;
    klappt die Prüfung danach nicht: alles zurück auf den alten Stand und anhalten. ComfyUI wird NIE neu gestartet.
 4. Dienste und Erreichbarkeit prüfen, Reihen-Werte aus dem Studio-Code lesen (reihen-dump.mjs)
 5. Testreihen 1–4, 7 (reihen.py), dann 6 (portfolio.py, nur Modelle auf kiste), dann MiniMax H3 (minimax.py:
    Spalte in Reihe 6 + Showcase-Reihe 9), dann 8 (Vergleichsblätter)
 6. Bericht schreiben (bericht.py)
Rückgabe 0 = durchgelaufen (einzelne fehlgeschlagene Tests stehen im Bericht), sonst kritischer Halt.
"""
import json
import os
import shutil
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gemeinsam as g  # noqa: E402
import vergleich  # noqa: E402

LOG = "ablauf.log"
HIER = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(g.HOME, "ki-studio-app")
RELEASE = os.path.join(APP, "releases", g.FASSUNG)
PORTFOLIO = os.path.join(g.HOME, "claude-tests", "portfolio-2026-11-21")
NODE = os.path.join(g.HOME, ".local", "opt", "node", "bin", "node")
KISTE_MODELLE = [["flux2dev", "labor/flux2-dev", 40, "2 MP"], ["flux2klein", "local/flux2-klein-4b", 16, "1 MP"]]
schritte = []


def schritt(name, ok, info=""):
    schritte.append({"zeit": time.strftime("%Y-%m-%d %H:%M:%S"), "schritt": name, "ok": ok, "info": info})
    g.json_schreiben("ablauf.json", {"schritte": schritte})
    g.log(LOG, ("OK   " if ok else "FEHL ") + name + (f" – {info}" if info else ""))


def halt(name, info, code):
    schritt(name, False, info)
    g.log(LOG, f"== KRITISCH – sicher angehalten (Rückgabe {code})")
    bericht()
    sys.exit(code)


def bericht():
    subprocess.run([sys.executable, os.path.join(HIER, "bericht.py")], timeout=120)


def dienste_ok():
    aktiv = {d: subprocess.run(["systemctl", "--user", "is-active", d], capture_output=True, text=True).stdout.strip()
             for d in ("ki-comfyui", "ki-studio-bruecke", "ki-studio-web")}
    web = subprocess.run(["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "-m", "15", g.WEB + "/"],
                         capture_output=True, text=True).stdout.strip()
    q = g.frag_json(g.BRUECKE + "/local/queue")
    ok = all(v == "active" for v in aktiv.values()) and web.isdigit() and 200 <= int(web) < 500 and q is not None
    return ok, f"Dienste {aktiv}, Web HTTP {web}, Brücke antwortet {q is not None}"


def einspielen():
    current = os.path.realpath(os.path.join(APP, "current"))
    if current == os.path.realpath(RELEASE):
        schritt("Fassung einspielen", True, f"{g.FASSUNG} läuft schon")
        return
    for i in range(2):  # zweimal prüfen, 30 s Abstand (HANDOFF.md)
        leer, text = g.warteschlangen()
        if not leer or g.gpu_last() >= 30:
            halt("Fassung einspielen", f"nicht eingespielt – Arbeit läuft ({text}, GPU {g.gpu_last()}%)", 6)
        if i == 0:
            time.sleep(30)
    sich = os.path.join(g.HOME, "ki-studio", "sicherungen", f"vor-{g.FASSUNG}-{time.strftime('%Y%m%d-%H%M%S')}")
    os.makedirs(sich)
    ks = os.path.join(g.HOME, "ki-studio")
    teile = ["comfy-bruecke.py", "ordner-symbole.py", "ordner-icon.py", "app-symbole", "ordner-symbole", "blender"]
    subprocess.run(["rsync", "-a", "--exclude", "__pycache__"] + [os.path.join(ks, t) for t in teile
                   if os.path.exists(os.path.join(ks, t))] + [sich + "/"], check=True)
    subprocess.run(["rsync", "-a", "--exclude", "venv", "--exclude", "modelle", "--exclude", "__pycache__",
                    os.path.join(ks, "modelltraining") + "/", os.path.join(sich, "modelltraining") + "/"], check=True)
    neue = os.path.join(APP, "bau", "neue-fassung.txt")
    shutil.copy2(neue, os.path.join(sich, "neue-fassung.txt"))
    with open(os.path.join(sich, "current-vorher.txt"), "w") as fh:
        fh.write(current + "\n")
    with open(neue, "w") as fh:
        fh.write(g.FASSUNG + "\n")
    r = subprocess.run(["bash", os.path.join(APP, "bau", f"einspielen-{g.FASSUNG}.sh")], capture_output=True,
                       text=True, timeout=600)
    g.log(LOG, "einspielen:", (r.stdout + r.stderr)[-1500:])
    time.sleep(15)
    ok, text = dienste_ok()
    if r.returncode == 0 and ok:
        schritt("Fassung einspielen", True, f"{g.FASSUNG} läuft, Sicherung {sich}; {text}")
        return
    # zurück auf den alten Stand
    g.log(LOG, "Einspielen fehlgeschlagen – zurück auf", current)
    subprocess.run(["rsync", "-a", sich + "/" + "", ks + "/", "--exclude", "neue-fassung.txt",
                    "--exclude", "current-vorher.txt", "--exclude", "modelltraining"])
    subprocess.run(["rsync", "-a", os.path.join(sich, "modelltraining") + "/", os.path.join(ks, "modelltraining") + "/"])
    shutil.copy2(os.path.join(sich, "neue-fassung.txt"), neue)
    subprocess.run(["ln", "-sfn", current, os.path.join(APP, "current")])
    subprocess.run(["systemctl", "--user", "restart", "ki-studio-bruecke"])
    time.sleep(3)
    subprocess.run(["systemctl", "--user", "restart", "ki-studio-web"])
    time.sleep(10)
    ok2, text2 = dienste_ok()
    halt("Fassung einspielen", f"fehlgeschlagen (Rückgabe {r.returncode}; {text}) – zurückgesetzt: {text2}", 5)


def ergebnisordner():
    basis = os.path.join(g.ERGEBNIS_BASIS, time.strftime("%Y-%m-%d") + " Portfolio-Automatik (KI-Kiste)")
    ziel, n = basis, 2
    while os.path.exists(ziel):
        ziel = f"{basis} ({n})"
        n += 1
    os.makedirs(ziel)
    return ziel


def ki_bilder_auswerten(ordner):
    """Reihe 6: die Bilder von portfolio.py je Motiv nebeneinander (Spalten = Modelle)."""
    pfad = os.path.join(PORTFOLIO, "portfolio-ergebnisse.json")
    erg = g.json_datei(pfad, {}) or {}
    minimax = g.json_datei(os.path.join(ordner, "minimax-ergebnisse.json"), {}) or {}
    mm_motive = {a["motiv"] for a in minimax.get("auftraege", []) if a.get("teil") == "vergleich"}
    if not erg and not minimax.get("ergebnisse"):
        return {"status": "keine Ergebnisse von portfolio.py und MiniMax"}
    ziel = os.path.join(ordner, "6 KI-Bild (Modellvergleich)")
    os.makedirs(ziel, exist_ok=True)
    motive = sorted({k.split("_")[1] for k in erg if k.startswith("bild_")} | mm_motive)
    zeilen = []
    for motiv in motive:
        liste = []
        for kurz, _weg, _b, _a in KISTE_MODELLE:
            e = erg.get(f"bild_{motiv}_{kurz}", {})
            urls = [u for u in e.get("urls", []) if u.lower().endswith((".png", ".jpg", ".webp"))]
            datei = g.laden(urls[0], os.path.join(ziel, f"{motiv} – {kurz}.png")) if urls else None
            liste.append({"kurz": kurz, "datei": datei})
        mm = (minimax.get("ergebnisse") or {}).get(f"vergleich_{motiv}", {})
        liste.append({"kurz": "minimax_h3", "datei": next(iter(mm.get("dateien") or []), None)})
        zeilen.append((motiv, liste))
    blatt = vergleich.blatt(os.path.join(ziel, "00 Vergleich.jpg"), "KI-Bild: gleicher Prompt, verschiedene Modelle",
                            zeilen)
    for name in [k for k in erg if k.startswith(("3d_", "video_"))]:
        for u in erg[name].get("urls", []):
            g.laden(u, os.path.join(ziel, "3D und Video", f"{name}{os.path.splitext(u)[1]}"))
    if os.path.isfile(pfad):
        shutil.copy2(pfad, os.path.join(ziel, "portfolio-ergebnisse.json"))
    return {"status": "ok", "vergleich": blatt, "eintraege": len(erg)}


def main():
    g.log(LOG, "== Portfolio-Ablauf startet")
    # ein älteres portfolio.py (von Hand gestartet) wird nicht beendet – der Ablauf wartet, bis es fertig ist
    andere = g.andere_portfolio_prozesse()
    bis = time.time() + 12 * 3600
    while andere and time.time() < bis:
        g.log(LOG, "WARTE: anderer Portfolio-Prozess läuft noch (kein Doppellauf):", andere)
        time.sleep(300)
        andere = g.andere_portfolio_prozesse()
    if andere:
        halt("Doppellauf-Schutz", f"nach 12 h läuft immer noch: {andere}", 4)
    schritt("Doppellauf-Schutz", True, "kein anderer Portfolio-Prozess (mehr)")
    fehlt = [p for p in (os.path.join(RELEASE, "studio", "server.js"), os.path.join(g.HOME, "ki-studio", "Bibliothek", "Blender"),
                         os.path.join(g.REPO, "studio", "node_modules"), NODE) if not os.path.exists(p)]
    if fehlt:
        halt("Vorbereitungen", f"es fehlt: {fehlt}", 3)
    schritt("Vorbereitungen", True, "Fassung gebaut, Bibliothek verknüpft, Studio-Abhängigkeiten da")
    for _ in range(30):
        leer, text = g.warteschlangen()
        if leer:
            break
        time.sleep(60)
    else:
        halt("Warteschlangen", f"nach 30 min nicht leer: {text}", 6)
    schritt("Warteschlangen", True, text)
    einspielen()
    ok, text = dienste_ok()
    if not ok:
        halt("Dienste", text, 7)
    schritt("Dienste", True, text)
    ordner = ergebnisordner()
    g.json_schreiben("ergebnisordner.json", {"ordner": ordner})
    reihen_json = os.path.join(ordner, "reihen-aus-studio-code.json")
    r = subprocess.run([NODE, os.path.join(HIER, "reihen-dump.mjs"), os.path.join(g.REPO, "studio")],
                       capture_output=True, text=True, timeout=300, cwd=g.REPO)
    if r.returncode != 0:
        halt("Workflows laden", r.stderr[-800:], 8)
    with open(reihen_json, "w", encoding="utf-8") as fh:
        fh.write(r.stdout)
    abl = g.frag_json(g.BRUECKE + "/local/werkstatt-ablaeufe") or {}
    schritt("Workflows laden", True, f"Reihen aus dem Studio-Code gelesen; Werkstatt-Abläufe lesbar: "
                                     f"{bool(abl.get('daten'))}")
    # Reihen 1–4 und 7 (Blender, KI, Hybrid)
    try:
        r = subprocess.run([sys.executable, "-u", os.path.join(HIER, "reihen.py"), reihen_json, ordner], timeout=8 * 3600)
        schritt("Testreihen 1–4, 7 (reihen.py)", r.returncode == 0, f"Rückgabe {r.returncode}")
    except subprocess.TimeoutExpired:
        schritt("Testreihen 1–4, 7 (reihen.py)", False, "nach 8 h abgebrochen")
    bericht()
    # Reihe 6 (portfolio.py, SOFORT: der Wächter hat die ruhige Stunde schon abgewartet)
    env = {**os.environ, "SOFORT": "1", "PORTFOLIO_MODELLE": json.dumps(KISTE_MODELLE), "PORTFOLIO_SEED": "20261122"}
    try:
        with open(os.path.join(PORTFOLIO, "portfolio.out"), "a") as out:
            r = subprocess.run([sys.executable, "-u", "portfolio.py"], cwd=PORTFOLIO, env=env, stdout=out,
                               stderr=subprocess.STDOUT, timeout=10 * 3600)
        schritt("Testreihe 6 (portfolio.py)", r.returncode == 0, f"Rückgabe {r.returncode}")
    except subprocess.TimeoutExpired:
        schritt("Testreihe 6 (portfolio.py)", False, "nach 10 h abgebrochen")
    # MiniMax H3 (lokal, ohne Brücke): Vergleichsspalte für Reihe 6 + Showcase-Reihe 9 – ein Modell-Laden für beides
    try:
        r = subprocess.run([sys.executable, "-u", os.path.join(HIER, "minimax.py"), ordner], timeout=4 * 3600)
        mm = g.json_datei(os.path.join(ordner, "minimax-ergebnisse.json"), {}) or {}
        schritt("MiniMax H3 (Reihe 6 + Showcase 9)", r.returncode == 0, f"Rückgabe {r.returncode}: {mm.get('status')}")
    except subprocess.TimeoutExpired:
        schritt("MiniMax H3 (Reihe 6 + Showcase 9)", False, "nach 4 h abgebrochen")
    bericht()
    info = ki_bilder_auswerten(ordner)
    schritt("Testreihe 8 (Vergleich KI-Bild)", info.get("status") == "ok", json.dumps(info, ensure_ascii=False))
    schritt("Testreihe 5 (Blender Studio: Grundriss Kamera|Person)", False,
            "nicht automatisch: läuft nur in der Studio-Oberfläche (goldener-workflow.tsx), siehe Bericht")
    bericht()
    g.log(LOG, "== Portfolio-Ablauf fertig")
    return 0


if __name__ == "__main__":
    sys.exit(main())
