#!/usr/bin/env python3
"""Testauftrag Video: Wan 2.2 5B (Text/Bild zu Video) und Start- und Endframe (Wan 2.2 Fun Inpaint 5B).

Schickt die Aufträge genau so an die Brücke (comfy-bruecke.py, Port 8189), wie das Studio es tut
(toPlatform in studio/generation/catalog/models/local-wan.ts), und trägt jedes Ergebnis in den Verlauf ein –
gesammelt im Projekt „Videotest <Datum>“. Danach wird jedes Video geprüft: Größe, Bildanzahl und Länge,
schwarze/einfarbige/verrauschte Bilder, eingefrorenes Bild, ob das Startbild (bzw. die Schlüsselbilder) ankam,
und ob ComfyUI noch antwortet. Bericht: forschung/Testbericht-Videomodelle.md, Bildstreifen: forschung/videotest/

Aufruf:  python3 -I ~/ki-studio/videotest.py            (alle Fälle)
         python3 -I ~/ki-studio/videotest.py kette      (nur Fälle, deren Modell-ID das enthält)
"""
import io
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime

from PIL import Image, ImageChops, ImageStat

BRUECKE = "http://127.0.0.1:8189"
COMFY = "http://127.0.0.1:8188"
DIR = os.path.dirname(os.path.abspath(__file__))
BERICHT = os.path.join(DIR, "forschung", "Testbericht-Videomodelle.md")
ROHDATEN = os.path.join(DIR, "forschung", "videotest-ergebnisse.json")
STREIFEN = os.path.join(DIR, "forschung", "videotest")
ZEITLIMIT = 45 * 60  # pro Video
HEUTE = datetime.now().strftime("%d.%m.%Y")
PROJEKT = {"id": f"videotest-{datetime.now():%Y-%m-%d}", "name": f"Videotest {HEUTE}"}

MODELLE = {
    "local-wan-2.2-5b": ("Wan 2.2 5B (lokal)", "local/wan-2.2-5b"),
    "local-tool-startend": ("Start- und Endframe (lokal)", "local/wan-2.2-5b-kette"),
}

# wie WAN_SIZES / wan_size() in comfy-bruecke.py
WAN_SIZES = {
    "720p": {"16:9": (1280, 704), "9:16": (704, 1280), "4:3": (1024, 768), "3:4": (768, 1024), "1:1": (960, 960)},
    "480p": {"16:9": (832, 480), "9:16": (480, 832), "4:3": (640, 480), "3:4": (480, 640), "1:1": (640, 640)},
}

# Start- und Schlüsselbilder: Ergebnisse aus dem Bildtest (Dateinamen im Verlauf; main() sucht die Adressen)
BILDER = {
    "stadt1": "zimage_00042_.png", "stadt2": "zimage_00039_.png", "stadt3": "zimage_00034_.png",
    "dorf": "flux2klein_00051_.png", "leuchtturm": "krea2_00024_.png",
}

P = {
    "fuchs": "A red fox walks slowly through a misty birch forest at dawn, golden light, the camera follows it",
    "welle": "Huge ocean waves crash against black rocks in slow motion, spray in the wind, cinematic",
    "kaffee": "Steam rises from a cup of coffee on a wooden table, morning sunlight, gentle camera push-in",
    "tanz": "Eine Tänzerin dreht sich im Regen auf einer leeren Straße, Lichter spiegeln sich im Wasser",
    "ballon": "Colorful hot air balloons rise over a valley at sunrise, slow aerial pan",
    "zug": "A steam train crosses a stone viaduct in the mountains, smoke drifting, wide shot",
    "katze": "A cat jumps onto a windowsill and looks outside, cozy room, soft light",
    "stadt": "The camera glides forward through the rainy neon street, trams pass by, reflections shimmer",
    "dorf": "Snow falls gently over the village, smoke rises from the chimneys, lights flicker in the windows",
    "leuchtturm": "Storm waves crash against the cliff, the lighthouse beam sweeps through the rain",
    "uebergang": "Smooth cinematic transition, the camera moves continuously from one scene into the next",
}

D = {"steps": 20, "cfg": 5, "sampler": "uni_pc", "scheduler": "simple", "shift": 8}
FAELLE = [
    # (Modell, Einstellungen, Prompt, Bilder)
    ("local-wan-2.2-5b", {"aspectRatio": "16:9", "resolution": "480p", "duration": 5, **D}, "fuchs", []),
    ("local-wan-2.2-5b", {"aspectRatio": "9:16", "resolution": "480p", "duration": 3, **D, "sampler": "euler", "scheduler": "normal"}, "tanz", []),
    ("local-wan-2.2-5b", {"aspectRatio": "1:1", "resolution": "480p", "duration": 2, "steps": 10, "cfg": 1, "sampler": "dpmpp_2m", "scheduler": "beta", "shift": 1}, "kaffee", []),
    ("local-wan-2.2-5b", {"aspectRatio": "4:3", "resolution": "480p", "duration": 2, "steps": 40, "cfg": 8, "sampler": "uni_pc", "scheduler": "simple", "shift": 12}, "welle", []),
    ("local-wan-2.2-5b", {"aspectRatio": "3:4", "resolution": "480p", "duration": 1, **D}, "katze", []),
    ("local-wan-2.2-5b", {"aspectRatio": "21:9", "resolution": "480p", "duration": 2, **D}, "zug", []),
    ("local-wan-2.2-5b", {"aspectRatio": "16:9", "resolution": "720p", "duration": 2, **D}, "ballon", []),
    ("local-wan-2.2-5b", {"aspectRatio": "16:9", "resolution": "480p", "duration": 3, **D}, "stadt", ["stadt1"]),
    ("local-wan-2.2-5b", {"aspectRatio": "9:16", "resolution": "720p", "duration": 1, **D, "sampler": "dpmpp_2m"}, "leuchtturm", ["leuchtturm"]),
    ("local-wan-2.2-5b", {"aspectRatio": "1:1", "resolution": "480p", "duration": 2, **D}, "dorf", ["dorf"]),
    ("local-tool-startend", {"aspectRatio": "auto", "resolution": "480p", "duration": 3, **D, "cfg": 6}, "uebergang", ["dorf", "stadt1"]),
    ("local-tool-startend", {"aspectRatio": "16:9", "resolution": "480p", "duration": 2, **D, "cfg": 6}, "stadt", ["stadt1", "stadt2", "stadt3"]),
    ("local-tool-startend", {"aspectRatio": "9:16", "resolution": "720p", "duration": 2, **D, "cfg": 6}, "leuchtturm", ["leuchtturm", "dorf"]),
    # muss abgelehnt werden, ohne die Karte zu belegen
    ("local-wan-2.2-5b", {"aspectRatio": "16:9", "resolution": "480p", "duration": 2, **D}, "", []),
    ("local-tool-startend", {"aspectRatio": "auto", "resolution": "480p", "duration": 3, **D}, "uebergang", ["dorf"]),
]

URLS = {}  # Kurzname → Adresse im Verlauf (main)


def http(method, url, body=None, timeout=30):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Content-Type": "application/json", "Authorization": "videotest"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
    return json.loads(raw) if raw[:1] in (b"{", b"[") else raw


def fehlertext(err):
    if isinstance(err, urllib.error.HTTPError):
        try:
            return f"HTTP {err.code}: {json.loads(err.read()).get('detail') or ''}".strip()
        except ValueError:
            return f"HTTP {err.code}"
    return str(err)


def comfy_lebt():
    try:
        stats = http("GET", f"{COMFY}/system_stats", timeout=10)
        gpu = (stats.get("devices") or [{}])[0]
        return True, round((gpu.get("vram_total", 0) - gpu.get("vram_free", 0)) / 2**30, 1)
    except Exception:  # noqa: BLE001
        return False, None


def warte_auf_comfy(sekunden=180):
    ende = time.time() + sekunden
    while time.time() < ende:
        if comfy_lebt()[0]:
            return True
        time.sleep(5)
    return False


def bild_von(name):
    raw = http("GET", URLS[name], timeout=60)
    return Image.open(io.BytesIO(raw)).convert("RGB")


def erwartung(modell, e, bilder):
    """Größe und Bildanzahl, wie die Brücke sie rechnet."""
    sizes = WAN_SIZES[e["resolution"]]
    aspect = e["aspectRatio"]
    if aspect == "auto" or (modell == "local-tool-startend" and aspect not in sizes):
        w, h = bild_von(bilder[0]).size
        aspect = "9:16" if h > 1.2 * w else "16:9" if w > 1.2 * h else "1:1"
    if aspect in sizes:
        breite, hoehe = sizes[aspect]
    else:  # eigenes Seitenverhältnis: gleiche Fläche wie 16:9
        a, b = (float(x) for x in aspect.split(":"))
        ratio = min(max(a / b, 0.25), 4.0)
        base = sizes["16:9"]
        width = (base[0] * base[1] * ratio) ** 0.5
        breite, hoehe = int(round(width / 32)) * 32, int(round(width / ratio / 32)) * 32
    laenge = 24 * max(1, min(int(e["duration"]), 5)) + 1
    abschnitte = max(1, len(bilder) - 1) if modell == "local-tool-startend" else 1
    return breite, hoehe, laenge + (abschnitte - 1) * (laenge - 1)


def video_info(pfad):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries",
                          "stream=width,height,nb_read_frames,r_frame_rate,codec_name:format=duration",
                          "-of", "json", pfad], capture_output=True, text=True, check=True)
    j = json.loads(out.stdout)
    s, f = j["streams"][0], j["format"]
    zaehler, nenner = (int(x) for x in s["r_frame_rate"].split("/"))
    return {"breite": s["width"], "hoehe": s["height"], "bilder": int(s["nb_read_frames"]), "fps": zaehler / nenner,
            "sekunden": round(float(f["duration"]), 2), "codec": s["codec_name"]}


def einzelbilder(pfad, anzahl, gesamt):
    """Gleichmäßig verteilte Bilder (das erste und das letzte immer dabei)."""
    nummern = sorted({round(i * (gesamt - 1) / (anzahl - 1)) for i in range(anzahl)})
    auswahl = "+".join(f"eq(n\\,{n})" for n in nummern)
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", pfad, "-vf", f"select='{auswahl}'", "-vsync", "0",
                          "-f", "image2pipe", "-vcodec", "png", "-"], capture_output=True, check=True).stdout
    bilder, start = [], 0
    while True:
        i = out.find(b"\x89PNG", start + 1)
        bilder.append(Image.open(io.BytesIO(out[start:i if i > 0 else len(out)])).convert("RGB"))
        if i < 0:
            break
        start = i
    return nummern, bilder


def bild_werte(bild):
    grau = bild.convert("L")
    stat = ImageStat.Stat(grau)
    mittel, streuung = stat.mean[0], stat.stddev[0]
    klein = grau.resize((256, max(1, round(256 * grau.height / grau.width))))
    px = klein.load()
    sprung = sum(abs(px[x + 1, y] - px[x, y]) for y in range(klein.height) for x in range(klein.width - 1))
    sprung /= (klein.width - 1) * klein.height
    return mittel, streuung, sprung / (streuung + 1e-6)


def abstand(a, b):
    """Mittlere Abweichung zweier Bilder (0 = gleich, 255 = Gegenteil), auf 256 px Breite verkleinert."""
    groesse = (256, max(1, round(256 * a.height / a.width)))
    diff = ImageChops.difference(a.resize(groesse), b.resize(groesse)).convert("L")
    return ImageStat.Stat(diff).mean[0]


def wie_bruecke_zuschneidet(bild, breite, hoehe):
    """Zum Vergleich mit dem ersten Videobild: auf das Videoformat mittig zuschneiden."""
    ziel = breite / hoehe
    w, h = bild.size
    if w / h > ziel:
        neu = round(h * ziel)
        bild = bild.crop(((w - neu) // 2, 0, (w - neu) // 2 + neu, h))
    else:
        neu = round(w / ziel)
        bild = bild.crop((0, (h - neu) // 2, w, (h - neu) // 2 + neu))
    return bild.resize((breite, hoehe))


def video_pruefen(nummer, url, modell, e, bilder):
    pfad = os.path.join(STREIFEN, f"{nummer:02d}.mp4")
    with open(pfad, "wb") as fh:
        fh.write(http("GET", url, timeout=300))
    info = video_info(pfad)
    befund = []
    soll_b, soll_h, soll_n = erwartung(modell, e, bilder)
    if (info["breite"], info["hoehe"]) != (soll_b, soll_h):
        befund.append(f"Größe {info['breite']}×{info['hoehe']} statt {soll_b}×{soll_h}")
    if info["bilder"] != soll_n:
        befund.append(f"{info['bilder']} Bilder statt {soll_n}")
    if abs(info["fps"] - 24) > 0.01:
        befund.append(f"{info['fps']:.2f} fps statt 24")
    nummern, frames = einzelbilder(pfad, 7, info["bilder"])
    werte = [bild_werte(f) for f in frames]
    for n, (mittel, streuung, rauschen) in zip(nummern, werte):
        if mittel < 6:
            befund.append(f"Bild {n}: fast schwarz")
        elif streuung < 3:
            befund.append(f"Bild {n}: einfarbig")
        if rauschen > 0.6:
            befund.append(f"Bild {n}: Rauschen? ({rauschen:.2f})")
    bewegung = [abstand(a, b) for a, b in zip(frames, frames[1:])]
    if max(bewegung) < 1.0:
        befund.append(f"eingefroren? (Bewegung {max(bewegung):.2f})")
    treffer = {}
    if bilder:
        b, h = info["breite"], info["hoehe"]
        treffer["start"] = round(abstand(frames[0], wie_bruecke_zuschneidet(bild_von(bilder[0]), b, h)), 1)
        if modell == "local-tool-startend":
            treffer["ende"] = round(abstand(frames[-1], wie_bruecke_zuschneidet(bild_von(bilder[-1]), b, h)), 1)
        for name, wert in treffer.items():
            if wert > 25:
                befund.append(f"{'Startbild' if name == 'start' else 'Endbild'} kaum zu erkennen (Abweichung {wert})")
    # Bildstreifen für den Bericht: die sieben Bilder nebeneinander, 180 px hoch
    hoehe = 180
    breite = round(hoehe * info["breite"] / info["hoehe"])
    streifen = Image.new("RGB", (breite * len(frames) + 6 * (len(frames) - 1), hoehe), (24, 24, 24))
    for i, f in enumerate(frames):
        streifen.paste(f.resize((breite, hoehe)), (i * (breite + 6), 0))
    streifen.save(os.path.join(STREIFEN, f"{nummer:02d}.jpg"), quality=86)
    return {**info, "soll": [soll_b, soll_h, soll_n], "helligkeit": [round(w[0], 1) for w in werte],
            "kontrast": [round(w[1], 1) for w in werte], "rauschwert": [round(w[2], 3) for w in werte],
            "bewegung": [round(x, 2) for x in bewegung], "treffer": treffer, "befund": befund}


def studio_body(modell, e, prompt, bilder):
    """Wie toPlatform in local-wan.ts."""
    body = {"prompt": prompt, "aspect_ratio": e["aspectRatio"], "resolution": e["resolution"],
            "duration": e["duration"]}
    if modell == "local-tool-startend":
        body["keyframe_urls"] = [URLS[b] for b in bilder]
    elif bilder:
        body["start_image_url"] = URLS[bilder[0]]
    for key in ("steps", "cfg", "sampler", "scheduler", "shift"):
        if key in e:
            body[key] = e[key]
    return body


def verlauf(eintrag):
    http("POST", f"{BRUECKE}/local/state", {"upsertRuns": [eintrag]})


def ein_fall(nummer, modell, e, prompt_key, bilder):
    label, pfad = MODELLE[modell]
    prompt = P.get(prompt_key, prompt_key)
    ergebnis = {"nr": nummer, "modell": modell, "label": label, "einstellungen": e, "id": None,
                "prompt": prompt, "bilder": bilder}
    a, b = (e["aspectRatio"] + ":1").split(":")[:2] if e["aspectRatio"] != "auto" else ("16", "9")
    eintrag = {"surface": "video", "modelId": modell, "modelLabel": label, "prompt": prompt, "settings": e,
               "projectId": PROJEKT["id"], "aspect": float(a) / float(b), "status": "running", "urls": [],
               "createdAt": int(time.time() * 1000)}
    start = time.time()
    try:
        antwort = http("POST", f"{BRUECKE}/{pfad}", studio_body(modell, e, prompt, bilder))
    except Exception as err:  # noqa: BLE001
        ergebnis.update(status="abgelehnt", fehler=fehlertext(err), sekunden=0)
        return ergebnis
    request_id = antwort["request_id"]
    eintrag.update(id=request_id, requestId=request_id)
    ergebnis["id"] = request_id
    verlauf(eintrag)
    status, vram_spitze = {}, 0.0
    while time.time() - start < ZEITLIMIT:
        try:
            status = http("GET", f"{BRUECKE}/requests/{request_id}/status")
        except Exception as err:  # noqa: BLE001
            status = {"status": "failed", "error": {"detail": fehlertext(err)}}
        vram = comfy_lebt()[1]
        if vram:
            vram_spitze = max(vram_spitze, vram)
        if status.get("status") in ("completed", "failed", "canceled"):
            break
        time.sleep(3)
    else:
        status = {"status": "failed", "error": {"detail": f"Zeitlimit {ZEITLIMIT // 60} min überschritten"}}
        try:
            http("POST", f"{BRUECKE}/requests/{request_id}/cancel")
        except Exception:  # noqa: BLE001
            pass
    ergebnis["sekunden"] = round(time.time() - start, 1)
    ergebnis["vram_gb"] = vram_spitze or None
    ergebnis["comfy_lebt"] = comfy_lebt()[0]
    if status.get("status") == "completed":
        url = (status.get("video") or {}).get("url")
        ergebnis.update(status="fertig", urls=[url])
        try:
            ergebnis["video"] = video_pruefen(nummer, url, modell, e, bilder)
            v = ergebnis["video"]
            eintrag.update(aspect=v["breite"] / v["hoehe"], measured=True)
        except Exception as err:  # noqa: BLE001
            ergebnis["video"] = {"befund": [f"Video nicht prüfbar: {err}"]}
        eintrag.update(status="completed", urls=[url])
    else:
        detail = (status.get("error") or {}).get("detail") or status.get("status") or "unbekannt"
        ergebnis.update(status="fehler", fehler=detail)
        eintrag.update(status="failed", error=detail)
    try:
        verlauf(eintrag)
    except Exception as err:  # noqa: BLE001
        ergebnis["verlauf_fehler"] = fehlertext(err)
    return ergebnis


def einstellungen_text(e):
    teile = [e.get("aspectRatio"), e.get("resolution"), f"{e.get('duration')} s"]
    teile += [f"{k} {e[k]}" for k in ("steps", "cfg", "shift") if k in e]
    teile += [e[k] for k in ("sampler", "scheduler") if k in e]
    return " · ".join(str(t) for t in teile if t)


def bericht(ergebnisse, beginn, abgebrochen):
    try:  # die Brücke benennt fertige Videos um – die gültige Adresse steht im Verlauf
        urls = {r["id"]: r.get("urls") for r in http("GET", f"{BRUECKE}/local/state")["runs"]}
        for r in ergebnisse:
            if urls.get(r.get("id")):
                r["urls"] = urls[r["id"]]
    except Exception:  # noqa: BLE001
        pass
    fertig = [r for r in ergebnisse if r["status"] == "fertig"]
    auffaellig = [r for r in fertig if (r.get("video") or {}).get("befund")]
    erwartet_abgelehnt = [r for r in ergebnisse if r["status"] == "abgelehnt"]
    kaputt = [r for r in ergebnisse if r["status"] == "fehler"]
    zeilen = [
        f"# Testbericht Videomodelle – {HEUTE}",
        "",
        f"Testauftrag `videotest.py`, gestartet {beginn:%H:%M}, Dauer {round((time.time() - beginn.timestamp()) / 60)} min. "
        f"Alle Videos liegen im Verlauf im Projekt „{PROJEKT['name']}“, Bildstreifen in `forschung/videotest/`.",
        "",
        f"**{len(ergebnisse)} Aufträge: {len(fertig)} fertig, {len(kaputt)} gescheitert, {len(erwartet_abgelehnt)} abgelehnt, "
        f"{len(auffaellig)} mit auffälligem Video.**" + (f" ⚠ Abgebrochen: {abgebrochen}" if abgebrochen else ""),
        "",
        "| # | Modell | Einstellungen | Bilder | Status | Dauer | VRAM | Video | Befund |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for r in ergebnisse:
        v = r.get("video") or {}
        groesse = f"{v['breite']}×{v['hoehe']}, {v['bilder']} B., {v['sekunden']} s" if "breite" in v else ""
        befund = "; ".join(v.get("befund") or []) or (r.get("fehler") or "")
        if r.get("comfy_lebt") is False:
            befund = ("**ComfyUI antwortet nicht mehr** " + befund).strip()
        link = f"[{groesse}]({r['urls'][0]})" if r.get("urls") else groesse
        zeilen.append(f"| {r['nr']} | {r['label']} | {einstellungen_text(r['einstellungen'])} | "
                      f"{', '.join(r['bilder']) or '–'} | {r['status']} | {r.get('sekunden', 0):.0f} s | "
                      f"{r.get('vram_gb') or '–'} GB | {link} | {befund.replace('|', '/')} |")
    zeilen += ["", "Prüfung: Größe und Bildanzahl wie die Brücke sie rechnet (24 · Sekunden + 1 Bilder, bei einer Kette "
               "ohne die doppelten Nahtbilder); sieben gleichmäßig verteilte Bilder je Video auf „fast schwarz“ "
               "(Helligkeit < 6), „einfarbig“ (Kontrast < 3) und Rauschen (Nachbarpixel > 0,6 × Kontrast); "
               "„eingefroren?“ = keine sichtbare Bewegung zwischen diesen Bildern; Start-/Endbild = mittlere "
               "Abweichung des ersten/letzten Videobilds vom Eingangsbild (0–255, über 25 auffällig). "
               "VRAM = höchster belegter Grafikspeicher, den ComfyUI gemeldet hat.", ""]
    with open(BERICHT, "w") as fh:
        fh.write("\n".join(zeilen))
    with open(ROHDATEN, "w") as fh:
        json.dump(ergebnisse, fh, indent=1, ensure_ascii=False)


def main():
    filter_ = sys.argv[1:]
    faelle = [f for f in FAELLE if not filter_ or any(x in f[0] for x in filter_)]
    os.makedirs(STREIFEN, exist_ok=True)
    for r in http("GET", f"{BRUECKE}/local/state")["runs"]:
        for name, datei in BILDER.items():
            if name not in URLS and r.get("status") == "completed" and any(u.endswith("/" + datei) for u in r.get("urls") or []):
                URLS[name] = next(u for u in r["urls"] if u.endswith("/" + datei))
    fehlt = [n for n in BILDER if n not in URLS]
    if fehlt:
        sys.exit(f"Eingangsbilder nicht im Verlauf: {', '.join(fehlt)}")
    beginn = datetime.now()
    jetzt = int(time.time() * 1000)
    http("POST", f"{BRUECKE}/local/state", {"upsertProjects": [{**PROJEKT, "createdAt": jetzt, "updatedAt": jetzt}]})
    ergebnisse, abgebrochen = [], None
    for nummer, (modell, e, prompt, bilder) in enumerate(faelle, 1):
        if not comfy_lebt()[0]:
            print("ComfyUI antwortet nicht – warte bis zu 3 Minuten …", flush=True)
            if not warte_auf_comfy():
                abgebrochen = f"ComfyUI war vor Auftrag {nummer} nicht mehr erreichbar."
                print(abgebrochen, flush=True)
                break
        print(f"[{nummer}/{len(faelle)}] {MODELLE[modell][0]}: {einstellungen_text(e)}"
              f"{' – Bilder: ' + ', '.join(bilder) if bilder else ''}", flush=True)
        r = ein_fall(nummer, modell, e, prompt, bilder)
        befund = "; ".join((r.get("video") or {}).get("befund") or []) or r.get("fehler") or "ok"
        print(f"    → {r['status']} nach {r.get('sekunden', 0):.0f} s, VRAM {r.get('vram_gb')} GB: {befund}", flush=True)
        ergebnisse.append(r)
        bericht(ergebnisse, beginn, None)
    bericht(ergebnisse, beginn, abgebrochen)
    print(f"Fertig. Bericht: {BERICHT}", flush=True)


if __name__ == "__main__":
    main()
