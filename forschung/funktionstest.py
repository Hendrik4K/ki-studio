"""Funktionstest: je ein kleiner echter Auftrag pro Bereich über dieselben Schnittstellen wie das Studio (ohne
Verlaufseintrag). Gibt je Fall Status, Dauer und Ergebnis aus; am Ende eine Übersicht.

  python3 -I forschung/funktionstest.py                 → alle Fälle (etwa 15 Minuten)
  python3 -I forschung/funktionstest.py bild,code       → nur diese Gruppen (bild, werkzeuge, code, steckbrief,
                                                          vocals, 3d, video)
"""
import json
import sys
import time
import urllib.error
import urllib.request

BRUECKE = "http://127.0.0.1:8189"
FOTO = BRUECKE + "/files/studio/krea2_00050_.png"


def http(methode, pfad, daten=None, timeout=60):
    req = urllib.request.Request(BRUECKE + pfad, method=methode, data=json.dumps(daten).encode() if daten else None,
                                 headers={"Content-Type": "application/json", "Authorization": "funktionstest"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as antwort:
            roh = antwort.read()
    except urllib.error.HTTPError as fehler:
        return {"status": "failed", "fehler": f"HTTP {fehler.code}: {fehler.read().decode(errors='replace')[:300]}"}
    return json.loads(roh) if roh[:1] in (b"{", b"[") else {"roh": roh[:200].decode(errors="replace")}


def warten(pfad, grenze=1800):
    start = time.time()
    while time.time() - start < grenze:
        stand = http("GET", pfad)
        if stand.get("status") in ("completed", "failed", "canceled", "fertig", "fehler"):
            return stand
        time.sleep(3)
    return {"status": "failed", "fehler": "Zeitlimit"}


def ergebnis(stand):
    for schluessel in ("images", "video", "audio", "dateien", "modell", "ergebnis", "url", "code"):
        wert = stand.get(schluessel)
        if wert:
            return json.dumps(wert, ensure_ascii=False)[:160]
    return json.dumps({k: v for k, v in stand.items() if k not in ("logs",)}, ensure_ascii=False)[:220]


uebersicht = []


def fall(name, start, status_pfad):
    t = time.time()
    antwort = start()
    kennung = antwort.get("request_id") or antwort.get("id")
    if not kennung:
        stand = antwort if antwort.get("status") == "failed" else {"status": "failed", "fehler": antwort}
    else:
        stand = warten(status_pfad(kennung))
    ok = stand.get("status") in ("completed", "fertig")
    meldung = ergebnis(stand) if ok else stand.get("fehler") or stand.get("error") or stand
    print(f"{'OK    ' if ok else 'FEHLER'} {name:28} {time.time() - t:6.0f} s  {meldung}", flush=True)
    uebersicht.append((name, ok))
    return stand


def req(kennung):
    return f"/requests/{kennung}/status"


nur = sys.argv[1].split(",") if len(sys.argv) > 1 else None


def an(name):
    return not nur or name in nur


bild = {"aspect_ratio": "1:1", "resolution": "1 MP", "seed": 5}
erstes = None
if an("bild"):
    for modell, extra in (("flux2-klein-4b", {"steps": 4, "cfg": 1, "sampler": "euler"}),
                          ("z-image-turbo", {"steps": 8}), ("krea-2", {"steps": 8}), ("sdxl", {"steps": 20})):
        stand = fall(f"Bild {modell}", lambda: http("POST", f"/local/{modell}", {
            "prompt": "Ein roter Apfel auf einem Holztisch, weiches Fensterlicht, Produktfoto", **bild, **extra}), req)
        erstes = erstes or ((stand.get("images") or [{}])[0].get("url"))
if an("werkzeuge"):
    quelle = erstes or FOTO
    for werkzeug, extra in (("freistellen", {}), ("bearbeiten", {"prompt": "make the apple green", "steps": 4,
                                                                 "cfg": 1, "sampler": "euler", "resolution": "1 MP"}),
                            ("hochskalieren", {"factor": 2})):
        fall(f"Werkzeug {werkzeug}", lambda: http("POST", f"/local/tool/{werkzeug}", {
            "source_image_url": quelle, "reference_image_urls": [], "aspect_ratio": "1:1", **extra}), req)
if an("code"):
    fall("Code gpt-oss", lambda: http("POST", "/local/code/gpt-oss", {
        "prompt": "Eine einfache HTML-Seite mit einem Knopf, der beim Klicken einen Zähler erhöht."}), req)
if an("steckbrief"):
    t = time.time()
    antwort = http("POST", "/local/fabric", {"url": FOTO}, timeout=600)
    ok = bool(antwort.get("teile"))
    teile = [(x.get("name"), x.get("farbcode")) for x in antwort.get("teile") or []]
    print(f"{'OK    ' if ok else 'FEHLER'} {'Stoff-Steckbrief':28} {time.time() - t:6.0f} s  {teile or antwort}",
          flush=True)
    uebersicht.append(("Stoff-Steckbrief", ok))
if an("vocals"):
    fall("Vocals Qwen gestalten", lambda: http("POST", "/local/vocals", {
        "modus": "gestalten", "modell": "qwen", "text": "Hallo, das ist ein kurzer Test.", "sprache": "de",
        "stimme": "Eine ruhige, freundliche Männerstimme."}), lambda i: f"/local/vocals/{i}")
    fall("Vocals Chatterbox", lambda: http("POST", "/local/vocals", {
        "modus": "gestalten", "modell": "chatterbox", "text": "Hallo, das ist ein kurzer Test.", "sprache": "de"}),
         lambda i: f"/local/vocals/{i}")
if an("3d"):
    fall("3D Bild zu 3D", lambda: http("POST", "/local/3d", {
        "art": "objekt", "bild_url": erstes or FOTO, "uv_aufraeumen": False, "drehung": False,
        "name": "Funktionstest"}), lambda i: f"/local/3d/{i}")
if an("video"):
    fall("Video Wan 480p 2 s", lambda: http("POST", "/local/wan-2.2-5b", {
        "prompt": "A red apple slowly rotating on a wooden table", "aspect_ratio": "16:9", "resolution": "480p",
        "duration": 2}), req)

print("\nÜbersicht: " + ", ".join(f"{n} {'✓' if ok else '✗'}" for n, ok in uebersicht), flush=True)
sys.exit(0 if all(ok for _, ok in uebersicht) else 1)
