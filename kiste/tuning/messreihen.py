#!/usr/bin/env python3
"""Messreihen für das Tuning auf kiste (docs/TUNING-PLAN.md) – NUR im abgesprochenen GPU-Zeitfenster laufen lassen.

Alle Aufträge gehen über die Brücke von KI-Kiste (Warteschlange, 127.0.0.2:8199), nie direkt an ComfyUI. Vor jeder
Reihe dieselben Schutzregeln wie die Portfolio-Automatik (gemeinsam.sicher, Messung, Notbremse aus
kiste/portfolio-auto/gemeinsam.py – hier nur benutzt, nicht geändert). Was die ComfyUI-Startschalter braucht
(--cache-ram, Attention), stellt Hendrik bzw. der Hauptchat vorher um; die Reihe schreibt den Stand nur mit.

  python3 messreihen.py --liste                      Reihen und Aufträge zeigen (keine GPU, keine Brücke)
  python3 messreihen.py M1 --trocken                 prüfen, was geschickt würde (keine GPU, keine Brücke)
  python3 messreihen.py M1 [--startbild URL] [--notiz "cache-ram 24"]

Ergebnis: ~/ki-studio/Ergebnisse/KI-Vergleiche/<Datum> Tuning (KI-Kiste)/<Reihe>.json und Tuning.md (eine Zeile je
Auftrag, wird fortgeschrieben). Zeiten = Brücke (inkl. Laden) und ComfyUI („Prompt executed“ aus dem Protokoll).
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time

HIER = os.path.dirname(os.path.abspath(__file__))
SEED = 20261122
ENDE = ("completed", "failed", "canceled", "nsfw", "error", "fertig", "fehler")
LOG = "tuning.log"

P_BILD = ("Editorial product photograph of a ceramic coffee cup on a dark walnut table, soft window light from the "
          "left, steam rising, shallow depth of field")
P_VIDEO = "Slow camera push-in toward the subject, gentle natural motion, soft light, clouds drifting."


def klein(mp, **extra):
    return ("local/flux2-klein-4b", {"prompt": P_BILD, "aspect_ratio": "1:1", "resolution": mp, **extra}, 16)


def flux_dev(mp, **extra):
    return ("labor/flux2-dev", {"prompt": P_BILD, "aspect_ratio": "1:1", "resolution": mp, **extra}, 38)


def ltx(res, sekunden, **extra):
    return ("labor/ltx-2.5", {"prompt": P_VIDEO, "aspect_ratio": "16:9", "resolution": res, "duration": sekunden,
                              "ton": False, **extra}, 34)


def wan(res, sekunden, start=True, **extra):
    """start=True: Bild zu Video (int8, nativ) – start=False: Text zu Video (fp8 + LoRA, auf RDNA3 nachgebildet)."""
    body = {"prompt": P_VIDEO, "aspect_ratio": "16:9", "resolution": res, "duration": sekunden,
            "qualitaet": "Schnell", **extra}
    if start:
        body["start_image_url"] = "{startbild}"
    return ("labor/wan-2.2-14b", body, 30)


BEHALTEN = {"_modell_behalten": True}  # Messhilfe der Brücke (modell_behalten), nur ab dem 2. Auftrag einer Serie

# Reihe → Liste von Gruppen. Eine Gruppe = Aufträge, die AUF EINMAL eingereiht werden (Serie: die Warteschlange
# bleibt dazwischen nicht leer, sonst lädt die Brücke am Ende jedes Auftrags alles aus).
REIHEN = {
    "M0": ("Grundlinie: jeder Auftrag einzeln und kalt (wie heute)", [
        [("klein1_a", *klein("1 MP"))], [("klein1_b", *klein("1 MP"))],
        [("klein2_a", *klein("2 MP"))], [("klein2_b", *klein("2 MP"))],
        [("dev1", *flux_dev("1 MP"))], [("dev2", *flux_dev("2 MP"))],
        [("ltx720_5s", *ltx("720p", 5))],
        [("wan480_i2v_5s", *wan("480p", 5))],
    ]),
    "M1": ("Laden vs. Rechnen: Serie mit _modell_behalten (nur Modelle ab dem 2. Auftrag warm)", [
        [("klein1_kalt", *klein("1 MP"))] + [(f"klein1_warm{i}", *klein("1 MP", **BEHALTEN)) for i in (1, 2, 3)],
        [("klein2_kalt", *klein("2 MP"))] + [(f"klein2_warm{i}", *klein("2 MP", **BEHALTEN)) for i in (1, 2)],
        [("dev2_kalt", *flux_dev("2 MP"))] + [(f"dev2_warm{i}", *flux_dev("2 MP", **BEHALTEN)) for i in (1, 2)],
        [("ltx720_3s_kalt", *ltx("720p", 3)), ("ltx720_3s_warm", *ltx("720p", 3, **BEHALTEN))],
    ]),
    "M2": ("RAM-Zwischenspeicher: nach Umstellen von --cache-ram dieselben Aufträge (Notiz angeben!)", [
        [("dev2_kalt", *flux_dev("2 MP"))] + [(f"dev2_warm{i}", *flux_dev("2 MP", **BEHALTEN)) for i in (1, 2)],
        [("wan480_i2v_2s", *wan("480p", 2))],
        [("ltx720_3s", *ltx("720p", 3))],
    ]),
    "M3": ("Wan 14B: wie wächst die Zeit mit Bildgröße und Länge? (statt einmal 720p/5 s über eine Stunde)", [
        [("wan480_i2v_1s", *wan("480p", 1))], [("wan480_i2v_3s", *wan("480p", 3))],
        [("wan480_i2v_5s", *wan("480p", 5))],
        [("wan720_i2v_1s", *wan("720p", 1))], [("wan720_i2v_2s", *wan("720p", 2))],
    ]),
    "M4": ("Attention-Verfahren: dieselben drei Aufträge je ComfyUI-Start (Notiz: welcher Schalter)", [
        [("klein2", *klein("2 MP"))], [("wan480_i2v_2s", *wan("480p", 2))], [("ltx720_3s", *ltx("720p", 3))],
    ]),
    "M5": ("Gewichtsformat Wan: Text zu Video (fp8, nachgebildet) gegen Bild zu Video (int8, nativ), gleiche Größe", [
        [("wan480_t2v_fp8_2s", *wan("480p", 2, start=False))], [("wan480_i2v_int8_2s", *wan("480p", 2))],
    ]),
}


STOPP = os.path.join(HIER, ".stopp")  # nach einem Abbruch wegen fremdem Speicher: keine weitere Reihe mehr


def gemeinsam():
    # TUNING_GEMEINSAM: Ordner mit dem gemeinsam.py, das die Automatik gerade benutzt (nur lesen/importieren)
    sys.path.insert(0, os.environ.get("TUNING_GEMEINSAM") or os.path.join(HIER, "..", "portfolio-auto"))
    import gemeinsam as g  # noqa: E402 – erst hier: --liste/--trocken brauchen es nicht
    return g


def zielordner(g, name=None):
    ordner = os.path.join(g.ERGEBNIS_BASIS, name or time.strftime("%Y-%m-%d") + " Tuning-Messreihen (KI-Kiste)")
    os.makedirs(ordner, exist_ok=True)
    return ordner


def mit_startbild(body, startbild):
    return {k: (startbild if v == "{startbild}" else v) for k, v in body.items()}


TQDM = re.compile(r"(\d+)/(\d+) \[(?:(\d+):)?(\d+):(\d+)<")


def comfy_zeiten(seit):
    """Aus dem Protokoll des eigenen ComfyUI (Dienst ki-comfyui) seit `seit`, je Auftrag („got prompt“ …
    „Prompt executed in …“): Gesamtzeit, Sampler-Abschnitte (Schritte, Sekunden – aus den Fortschrittsbalken) und
    wie viel geladen wurde. Gesamt − Sampler ≈ Laden + Text-Kodierer + VAE."""
    try:
        roh = subprocess.run(["journalctl", "--user", "-u", "ki-comfyui", "--no-pager", "-o", "cat",
                              "--since", time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(seit))],
                             capture_output=True, text=True, timeout=30).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    fertig, jetzt = [], None
    for zeile in roh.splitlines():  # Fortschrittsbalken: jedes \r ist eine Zeile
        if "got prompt" in zeile:
            jetzt = {"sampler": [], "geladen_mb": 0.0, "modelle": []}
        elif jetzt is None:
            continue
        elif "Requested to load" in zeile:
            jetzt["modelle"].append(zeile.rsplit("load", 1)[1].strip())
        elif "MB loaded" in zeile:
            treffer = re.search(r"([\d.]+) MB loaded", zeile)
            jetzt["geladen_mb"] += float(treffer.group(1)) if treffer else 0
        elif "Prompt executed in" in zeile:
            wert = re.sub(r"\x1b\[[0-9;]*m", "", zeile).rsplit("in", 1)[1].strip()
            if wert.endswith("seconds"):
                jetzt["gesamt"] = float(wert.split()[0])
            elif ":" in wert:
                h, m, sek = (float(x) for x in wert.split(":"))
                jetzt["gesamt"] = h * 3600 + m * 60 + sek
            sampler = round(sum(x[1] for x in jetzt["sampler"]), 1)
            jetzt.pop("vorige", None)
            jetzt.update(sampler_s=sampler, rest_s=round(jetzt.get("gesamt", 0) - sampler, 1),
                         geladen_mb=round(jetzt["geladen_mb"]))
            fertig.append(jetzt)
            jetzt = None
        else:
            balken = [t for t in TQDM.findall(zeile) if t[0] == t[1]]
            vorige, jetzt["vorige"] = jetzt.get("vorige"), (balken[-1] if balken else None)
            if balken and balken[-1] != vorige:  # tqdm schreibt den fertigen Balken beim Schließen noch einmal
                n, _g, h, m, sek = balken[-1]
                jetzt["sampler"].append((int(n), int(h or 0) * 3600 + int(m) * 60 + int(sek)))
    return fertig


def cgroup_werte():
    """Speicher des ComfyUI-Dienstes: Spitze und wie oft er gebremst/beendet wurde (nur lesen, eigenes Konto)."""
    try:
        cg = subprocess.run(["systemctl", "--user", "show", "-P", "ControlGroup", "ki-comfyui"],
                            capture_output=True, text=True, timeout=10).stdout.strip()
        basis = "/sys/fs/cgroup" + cg
        spitze = int(open(os.path.join(basis, "memory.peak")).read()) / 2**30
        events = dict(z.split() for z in open(os.path.join(basis, "memory.events")).read().splitlines())
        return {"ram_spitze_gb": round(spitze, 1), "memory_high": int(events.get("high", 0)),
                "oom_kill": int(events.get("oom_kill", 0))}
    except (OSError, ValueError, subprocess.SubprocessError):
        return {}


def gruppe_laufen(g, gruppe, startbild, max_s, warte_s=3600):
    bedarf = max(b for _n, _r, _body, b in gruppe)
    ok, info = g.sicher(bedarf, warte_s, LOG)
    if ok and not g.karte_allein(LOG):
        ok, info = False, "Karte nicht leer"
    if not ok:
        g.log(LOG, f"Gruppe {[n for n, *_ in gruppe]} übersprungen: {info}")
        return [{"name": n, "route": r, "status": "übersprungen", "grund": info} for n, r, _b, _x in gruppe]
    m = g.Messung()
    m.start()
    t0, ids = time.time(), []
    for name, route, body, _bedarf in gruppe:  # alle auf einmal: die Warteschlange bleibt zwischen ihnen voll
        antwort = g.rufe("POST", "/" + route, {**mit_startbild(body, startbild), "seed": SEED})
        ids.append((name, route, antwort.get("request_id"), antwort))
    erg, start = [], t0
    for name, route, rid, antwort in ids:
        s = antwort
        while rid and time.time() - t0 < max_s:
            time.sleep(3)
            s = g.rufe("GET", f"/requests/{rid}/status")
            if str(s.get("status")) in ENDE:
                break
            if m.zu_heiss or m.fremd:
                grund = m.fremd or f"zu heiß {m.tmax}"
                for _n, _r, andere, _a in ids:
                    if andere:
                        g.rufe("POST", f"/requests/{andere}/cancel", {})
                g.notbremse(LOG)
                if m.fremd:
                    open(STOPP, "w").write(f"{time.strftime('%H:%M')} {grund}\n")
                s = {**s, "status": f"abgebrochen ({grund})"}
                break
        jetzt = time.time()
        erg.append({"name": name, "route": route, "status": s.get("status"), "urls": urls(s),
                    "sekunden_seit_start": round(jetzt - t0, 1), "sekunden_einzeln": round(jetzt - start, 1),
                    "fehler": s.get("fehler") or s.get("error") or (None if rid else antwort)})
        start = jetzt
        if str(s.get("status")).startswith("abgebrochen"):
            break
    m.halt = True
    werte, zeiten = m.werte(), comfy_zeiten(t0)
    for nr, e in enumerate(erg):
        e.update(werte)  # Spitze über die ganze Gruppe
        if nr < len(zeiten):
            z = zeiten[nr]
            e.update(comfy_sekunden=z.get("gesamt"), sampler_s=z["sampler_s"], rest_s=z["rest_s"],
                     sampler=z["sampler"], geladen_mb=z["geladen_mb"], modelle=z["modelle"])
    erg[-1].update(cgroup_werte())
    return erg


def urls(antwort):
    return sorted(set(re.findall(r"https?://[^\s\"']+\.(?:png|jpg|jpeg|webp|mp4|webm)", json.dumps(antwort))))


def dateien_sichern(g, ordner, reihe, notiz, erg):
    marke = re.sub(r"[^a-z0-9]+", "-", notiz.lower()).strip("-")
    for e in erg:
        e["dateien"] = [d for d in (g.laden(u, os.path.join(ordner, "Dateien", "_".join(
            x for x in (reihe, marke, e["name"], str(i)) if x) + os.path.splitext(u)[1]))
            for i, u in enumerate(e.get("urls") or [])) if d]


def schreiben(ordner, reihe, notiz, erg):
    pfad = os.path.join(ordner, f"{reihe}.json")
    alt = json.load(open(pfad, encoding="utf-8")) if os.path.isfile(pfad) else []
    alt.append({"zeit": time.strftime("%Y-%m-%d %H:%M"), "notiz": notiz, "auftraege": erg})
    with open(pfad, "w", encoding="utf-8") as fh:
        json.dump(alt, fh, ensure_ascii=False, indent=1)
    md = os.path.join(ordner, "Tuning.md")
    neu = not os.path.isfile(md)
    with open(md, "a", encoding="utf-8") as fh:
        if neu:
            fh.write("# Tuning-Messungen (kiste, W7900)\n\n| Zeit | Reihe | Notiz | Auftrag | Status | Brücke s | "
                     "ComfyUI s | davon Sampler s | Rest s | VRAM GB | Hotspot °C | RAM-Spitze GB |\n"
                     "|---|---|---|---|---|---|---|---|---|---|---|---|\n")
        for e in erg:
            fh.write(f"| {time.strftime('%d.%m. %H:%M')} | {reihe} | {notiz} | {e['name']} | {e['status']} | "
                     f"{e.get('sekunden_einzeln', '')} | {e.get('comfy_sekunden', '')} | {e.get('sampler_s', '')} | "
                     f"{e.get('rest_s', '')} | {e.get('vram_spitze_gb', '')} | "
                     f"{(e.get('temperatur_max') or {}).get('junction', '')} | {e.get('ram_spitze_gb', '')} |\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("reihe", nargs="?", choices=sorted(REIHEN))
    ap.add_argument("--liste", action="store_true")
    ap.add_argument("--trocken", action="store_true")
    ap.add_argument("--startbild", default="", help="URL eines Bildes aus dem Studio (für Wan Bild zu Video)")
    ap.add_argument("--notiz", default="", help="Stand der Schalter, z. B. „cache-ram 24“ oder „AOTriton aus“")
    ap.add_argument("--max-minuten", type=int, default=90, help="je Gruppe")
    ap.add_argument("--ordner", default="", help="Name des Ergebnisordners unter KI-Vergleiche")
    ap.add_argument("--nur", default="", help="nur diese Aufträge (Namen, mit Komma)")
    ap.add_argument("--warte-s", type=int, default=3600, help="so lange vor einer Gruppe auf freie Karte warten")
    a = ap.parse_args()
    if a.liste or not a.reihe:
        for name, (titel, gruppen) in REIHEN.items():
            print(f"{name}: {titel}")
            for gruppe in gruppen:
                print("   " + " + ".join(f"{n} ({r})" for n, r, _b, _x in gruppe))
        return 0
    titel, gruppen = REIHEN[a.reihe]
    if a.nur:
        wahl = {x.strip() for x in a.nur.split(",")}
        gruppen = [gr for gr in ([x for x in gr if x[0] in wahl] for gr in gruppen) if gr]
    braucht_bild = any(v == "{startbild}" for gr in gruppen for _n, _r, b, _x in gr for v in b.values())
    if braucht_bild and not a.startbild:
        print("Diese Reihe braucht --startbild (ein Bild aus dem Studio, z. B. ein FLUX.2-dev-Ergebnis).")
        return 2
    if a.trocken:
        for gruppe in gruppen:
            for n, r, b, x in gruppe:
                print(json.dumps({"name": n, "weg": "/" + r, "bedarf_gb": x,
                                  "body": {**mit_startbild(b, a.startbild or "<startbild>"), "seed": SEED}},
                                 ensure_ascii=False))
        return 0
    if os.path.isfile(STOPP):
        print("Gestoppt (fremder Speicher):", open(STOPP).read().strip(), "– keine weitere Reihe.")
        return 3
    g = gemeinsam()
    ordner = zielordner(g, a.ordner)
    g.log(LOG, f"Reihe {a.reihe} startet ({titel}) – Notiz: {a.notiz or '–'}")
    alle = []
    for gruppe in gruppen:
        erg = gruppe_laufen(g, gruppe, a.startbild, a.max_minuten * 60, a.warte_s)
        alle += erg
        dateien_sichern(g, ordner, a.reihe, a.notiz, erg)
        schreiben(ordner, a.reihe, a.notiz, erg)
        if any(str(e["status"]).startswith(("abgebrochen", "übersprungen")) for e in erg):
            g.log(LOG, f"Reihe {a.reihe} angehalten: {erg[-1].get('grund') or erg[-1]['status']}")
            break
    g.log(LOG, f"Reihe {a.reihe} fertig ({len(alle)} Aufträge) → {ordner}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
