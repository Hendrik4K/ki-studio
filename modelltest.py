#!/usr/bin/env python3
"""Testauftrag: jedes lokale Bildmodell mit verschiedenen Einstellungen rechnen lassen.

Schickt die Aufträge genau so an die Brücke (comfy-bruecke.py, Port 8189), wie das Studio es tut
(toPlatform in studio/generation/catalog/models/local-*.ts), und trägt jedes Ergebnis in den Verlauf
ein – gesammelt im Projekt „Modelltest <Datum>“. Danach wird jedes Bild geprüft (Größe, schwarz,
einfarbig, Rauschen), und ob ComfyUI noch antwortet. Bericht: forschung/Testbericht-Bildmodelle.md

Aufruf:  python3 -I ~/ki-studio/modelltest.py            (alle Fälle)
         python3 -I ~/ki-studio/modelltest.py flux zimage  (nur Fälle, deren Modell-ID das enthält)
"""
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime

from PIL import Image, ImageStat

BRUECKE = "http://127.0.0.1:8189"
COMFY = "http://127.0.0.1:8188"
DIR = os.path.dirname(os.path.abspath(__file__))
BERICHT = os.path.join(DIR, "forschung", "Testbericht-Bildmodelle.md")
ROHDATEN = os.path.join(DIR, "forschung", "modelltest-ergebnisse.json")
ZEITLIMIT = 20 * 60  # pro Bild
HEUTE = datetime.now().strftime("%d.%m.%Y")
PROJEKT = {"id": f"modelltest-{datetime.now():%Y-%m-%d}", "name": f"Modelltest {HEUTE}"}

# Modell-ID im Studio → (Anzeigename, Pfad an der Brücke)
MODELLE = {
    "local-flux2-klein-4b": ("FLUX.2 Klein 4B (lokal)", "local/flux2-klein-4b"),
    "local-z-image-turbo": ("Z-Image-Turbo (lokal)", "local/z-image-turbo"),
    "local-krea-2": ("Krea 2 Turbo (lokal)", "local/krea-2"),
    "local-sdxl": ("SDXL (lokal)", "local/sdxl"),
}

# Vorlage für „Bild als Vorlage“ (Z-Image, Krea 2): das neueste fertige Bild im Verlauf (main() setzt sie).
# Kein fester Dateiname – wird ein Ergebnis gelöscht, vergibt ComfyUI seinen Namen neu.
VORLAGE = None

P = {
    "fuchs": "A red fox in a misty birch forest at dawn, golden rim light, shallow depth of field, wildlife photography",
    "stadt": "Futuristic night city in the rain, neon reflections on wet asphalt, flying trams, cinematic wide shot",
    "leuchtturm": "Ein Leuchtturm auf einer Klippe im Sturm, riesige Wellen, dramatischer Himmel, Ölgemälde",
    "schild": "A cozy bakery storefront with a wooden sign that reads \"KI-STUDIO BÄCKEREI\", morning light, photo",
    "astronaut": "Ein Astronaut sitzt in einem Sonnenblumenfeld und liest ein Buch, Abendsonne, verträumt",
    "drache": "A tiny dragon made of glass sleeping on a stack of old books, macro photo, soft window light",
    "wueste": "Endless sand dunes under a starry sky with the milky way, a lone camel caravan, ultra wide",
    "portraet": "Portrait of an elderly fisherman with a weathered face and a knitted cap, Rembrandt lighting",
    "berg": "Snow-covered alpine village at blue hour, warm lit windows, smoke from chimneys, postcard",
    "unterwasser": "Ein versunkener Tempel unter Wasser, Lichtstrahlen, Schwärme bunter Fische, fantastisch",
    "kueche": "Isometric cutaway of a tiny cozy kitchen, pastel colors, detailed 3D render",
    "roboter": "A rusty old robot watering flowers in a greenhouse, Studio Ghibli inspired, warm colors",
}

# (Modell-ID, Studio-Einstellungen, Prompt, mit Vorlage?) – Grenzwerte aus dem Katalog bewusst mit drin
FAELLE = [
    # FLUX.2 Klein 4B: Schritte 2–12, CFG 1–2, 1/2/4 MP, eigenes Seitenverhältnis erlaubt
    ("local-flux2-klein-4b", {"aspectRatio": "1:1", "resolution": "1 MP", "steps": 4, "cfg": 1, "sampler": "euler"}, "fuchs", False),
    ("local-flux2-klein-4b", {"aspectRatio": "16:9", "resolution": "2 MP", "steps": 8, "cfg": 1.5, "sampler": "res_multistep"}, "stadt", False),
    ("local-flux2-klein-4b", {"aspectRatio": "9:16", "resolution": "4 MP", "steps": 4, "cfg": 1, "sampler": "dpmpp_2m"}, "leuchtturm", False),
    ("local-flux2-klein-4b", {"aspectRatio": "16:9", "resolution": "4 MP", "steps": 12, "cfg": 2, "sampler": "euler"}, "berg", False),
    ("local-flux2-klein-4b", {"aspectRatio": "3:4", "resolution": "1 MP", "steps": 2, "cfg": 1, "sampler": "euler"}, "portraet", False),
    ("local-flux2-klein-4b", {"aspectRatio": "21:9", "resolution": "4 MP", "steps": 4, "cfg": 1, "sampler": "euler"}, "wueste", False),
    # Z-Image-Turbo: Schritte 4–16, CFG 1–2,5, Shift 1–6, 1/2 MP, Bild als Vorlage
    ("local-z-image-turbo", {"aspectRatio": "1:1", "resolution": "1 MP", "steps": 8, "cfg": 1, "sampler": "res_multistep", "scheduler": "simple", "shift": 3}, "schild", False),
    ("local-z-image-turbo", {"aspectRatio": "16:9", "resolution": "2 MP", "steps": 16, "cfg": 2.5, "sampler": "euler", "scheduler": "beta", "shift": 6}, "stadt", False),
    ("local-z-image-turbo", {"aspectRatio": "9:16", "resolution": "2 MP", "steps": 4, "cfg": 1, "sampler": "dpmpp_2m", "scheduler": "normal", "shift": 1}, "astronaut", False),
    ("local-z-image-turbo", {"aspectRatio": "4:3", "resolution": "1 MP", "steps": 8, "cfg": 1.5, "sampler": "euler", "scheduler": "normal", "shift": 3}, "unterwasser", False),
    ("local-z-image-turbo", {"aspectRatio": "21:9", "resolution": "2 MP", "steps": 8, "cfg": 1, "sampler": "res_multistep", "scheduler": "simple", "shift": 3}, "wueste", False),
    ("local-z-image-turbo", {"aspectRatio": "1:1", "resolution": "1 MP", "strength": 0.2, "steps": 8, "cfg": 1, "sampler": "res_multistep", "scheduler": "simple", "shift": 3}, "Same scene, autumn colors", True),
    ("local-z-image-turbo", {"aspectRatio": "1:1", "resolution": "2 MP", "strength": 0.9, "steps": 8, "cfg": 1, "sampler": "euler", "scheduler": "beta", "shift": 3}, "Gleiche Pose, aber als Comic-Zeichnung", True),
    # Krea 2 Turbo: Schritte 4–16, kein CFG-Regler, 1/2 MP, Bild als Vorlage
    ("local-krea-2", {"aspectRatio": "1:1", "resolution": "1 MP", "steps": 8, "sampler": "euler", "scheduler": "simple"}, "drache", False),
    ("local-krea-2", {"aspectRatio": "16:9", "resolution": "2 MP", "steps": 16, "sampler": "res_multistep", "scheduler": "beta"}, "berg", False),
    ("local-krea-2", {"aspectRatio": "9:16", "resolution": "2 MP", "steps": 4, "sampler": "dpmpp_2m", "scheduler": "normal"}, "leuchtturm", False),
    ("local-krea-2", {"aspectRatio": "21:9", "resolution": "2 MP", "steps": 8, "sampler": "euler", "scheduler": "simple"}, "stadt", False),
    ("local-krea-2", {"aspectRatio": "3:4", "resolution": "1 MP", "strength": 0.5, "steps": 8, "sampler": "euler", "scheduler": "simple"}, "Same model, evening light, cinematic", True),
    ("local-krea-2", {"aspectRatio": "1:1", "resolution": "2 MP", "strength": 0.9, "steps": 12, "sampler": "res_multistep", "scheduler": "beta"}, "Watercolor painting of the same person", True),
    # SDXL: Schritte 10–60, CFG 1–12, sechs Sampler, fünf Scheduler, feste Seitenverhältnisse
    ("local-sdxl", {"aspectRatio": "1:1", "steps": 30, "cfg": 7, "sampler": "dpmpp_2m", "scheduler": "karras"}, "roboter", False),
    ("local-sdxl", {"aspectRatio": "16:9", "steps": 10, "cfg": 1, "sampler": "euler", "scheduler": "simple"}, "wueste", False),
    ("local-sdxl", {"aspectRatio": "9:16", "steps": 60, "cfg": 12, "sampler": "dpmpp_2m_sde", "scheduler": "exponential"}, "portraet", False),
    ("local-sdxl", {"aspectRatio": "4:3", "steps": 20, "cfg": 5, "sampler": "euler_ancestral", "scheduler": "normal"}, "kueche", False),
    ("local-sdxl", {"aspectRatio": "3:4", "steps": 25, "cfg": 7, "sampler": "dpmpp_sde", "scheduler": "sgm_uniform"}, "fuchs", False),
    ("local-sdxl", {"aspectRatio": "1:1", "steps": 30, "cfg": 6, "sampler": "ddim", "scheduler": "normal"}, "drache", False),
]


# „eingrenzen“: Im Modelltest am 05.11. gaben Z-Image mit 2 MP (zweimal, mit ganz verschiedenen Reglern) ein
# verwaschenes Falschfarbenbild und Krea 2 mit 2 MP, 4 Schritten, dpmpp_2m/normal ein verbranntes. Liegt es an
# Größe/Einstellung – oder am Zustand der Karte (jeweils das erste Bild eines Modells war sauber)? Fester Seed;
# die 1-MP-Kontrollen stehen bewusst direkt hinter einem 2-MP-Bild.
_SEED = 208590305419196
_Z = {"aspectRatio": "16:9", "resolution": "2 MP", "steps": 8, "cfg": 1, "sampler": "res_multistep",
      "scheduler": "simple", "shift": 3, "seed": _SEED}  # Vorgaben des Studios
_K = {"aspectRatio": "9:16", "resolution": "2 MP", "steps": 4, "sampler": "dpmpp_2m", "scheduler": "normal",
      "seed": _SEED}  # Krea-Test 10
EINGRENZEN = [("local-z-image-turbo", {**_Z, **aenderung}, "stadt", False) for aenderung in (
    {},                                   # 2 MP mit den Vorgaben – geht das schon kaputt?
    {"resolution": "1 MP"},               # Kontrolle direkt danach
    {"resolution": "1.5 MP"},             # wo liegt die Grenze?
    {"resolution": "1 MP", "steps": 4, "sampler": "dpmpp_2m", "scheduler": "normal", "shift": 1},  # Test 9, aber 1 MP
    {"resolution": "1 MP", "steps": 16, "cfg": 2.5, "sampler": "euler", "scheduler": "beta", "shift": 6},  # Test 6, 1 MP
    {"seed": 4242},                       # 2 MP Vorgaben, anderer Seed
)] + [("local-krea-2", {**_K, **aenderung}, "leuchtturm", False) for aenderung in (
    {},                                   # Test 10 noch einmal
    {"resolution": "1 MP"},               # Größe?
    {"steps": 8},                         # zu wenige Schritte?
    {"scheduler": "simple"},              # Scheduler?
    {"sampler": "euler"},                 # Sampler?
    {"sampler": "euler", "scheduler": "simple"},  # Vorgaben des Studios mit 4 Schritten
)]

# „eingrenzen2“: Die Einstellungen von Test 6 und 9 waren mit 1 MP heil (Test 9 nur überschärft), mit 2 MP
# kaputt; 2 MP mit den Vorgaben war heil. Mit 2 MP jeweils einen Regler zurück auf die Vorgabe.
_T9 = {**_Z, "steps": 4, "sampler": "dpmpp_2m", "scheduler": "normal", "shift": 1}
_T6 = {**_Z, "steps": 16, "cfg": 2.5, "sampler": "euler", "scheduler": "beta", "shift": 6}
EINGRENZEN2 = [("local-z-image-turbo", {**basis, **aenderung}, "stadt", False) for basis, aenderungen in (
    (_T9, ({}, {"shift": 3}, {"sampler": "res_multistep"}, {"scheduler": "simple"}, {"steps": 8})),
    (_T6, ({}, {"cfg": 1}, {"shift": 3}, {"steps": 8}, {"scheduler": "simple"}, {"sampler": "res_multistep"})),
) for aenderung in aenderungen]

# „gegenprobe“: Eingrenzung E6 (Z-Image, 2 MP, Vorgaben, Seed 4242) war kaputt, E1 (gleiche Regler, anderer Seed)
# heil – also kein Regler, sondern Zufall bei 2 MP. Verdacht: ComfyUIs „dynamic VRAM“ lagert mitten im Bild aus.
# Einmal mit und einmal ohne --disable-dynamic-vram laufen lassen und vergleichen.
GEGENPROBE = [("local-z-image-turbo", {**_Z, "seed": seed}, "stadt", False) for seed in (4242, _SEED, 1, 2, 3)]

# „nachher“: nach dem Neustart mit --disable-dynamic-vram. Die Gegenprobe zweimal, dazwischen andere Modelle
# (ein frischer Neustart allein hilft für die ersten Bilder auch) – und die fraglichen Regler noch einmal.
NACHHER = GEGENPROBE + [
    ("local-krea-2", {**_K, "steps": 8, "sampler": "euler", "scheduler": "simple"}, "leuchtturm", False),
    ("local-flux2-klein-4b", {"aspectRatio": "16:9", "resolution": "4 MP", "steps": 4, "cfg": 1, "sampler": "euler",
                              "seed": _SEED}, "berg", False),
    ("local-krea-2", {**_K, "scheduler": "beta"}, "leuchtturm", False),   # dpmpp_2m mit beta statt normal
    ("local-krea-2", _K, "leuchtturm", False),                            # dpmpp_2m + normal: liegt's am Regler?
] + GEGENPROBE + [
    ("local-z-image-turbo", _T6, "stadt", False),
    ("local-z-image-turbo", _T9, "stadt", False),
]


def http(method, url, body=None, timeout=30):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Content-Type": "application/json", "Authorization": "modelltest"})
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


def seitenverhaeltnis(text):
    try:
        w, h = (float(x) for x in str(text).split(":"))
        return w / h
    except ValueError:
        return 1.0


def erwartete_groesse(einstellungen):
    """Wie image_size() in comfy-bruecke.py."""
    ratio = seitenverhaeltnis(einstellungen.get("aspectRatio"))
    match = re.match(r"[\d.]+", str(einstellungen.get("resolution") or "1"))
    pixels = min(max(float(match.group()) if match else 1.0, 0.25), 4.0) * 1024 * 1024
    width = (pixels * ratio) ** 0.5
    return int(round(width / 64)) * 64, int(round(width / ratio / 64)) * 64


def bild_pruefen(url):
    """Größe und Auffälligkeiten: schwarz, einfarbig, Rauschen (Nachbarpixel springen so stark wie das ganze Bild)."""
    raw = http("GET", url, timeout=60)
    bild = Image.open(io.BytesIO(raw))
    grau = bild.convert("L")
    stat = ImageStat.Stat(grau)
    mittel, streuung = stat.mean[0], stat.stddev[0]
    klein = grau.resize((512, max(1, round(512 * grau.height / grau.width))))
    px = klein.load()
    sprung = sum(abs(px[x + 1, y] - px[x, y]) for y in range(klein.height) for x in range(klein.width - 1))
    sprung /= (klein.width - 1) * klein.height
    rauschen = sprung / (streuung + 1e-6)
    befund = []
    if mittel < 6:
        befund.append("fast schwarz")
    elif streuung < 3:
        befund.append("einfarbig")
    elif streuung < 15:  # gesunde Bilder lagen bei 27–72; Z-Image mit CFG 2,5 + Shift 6 gab 9,9 (verwaschen)
        befund.append(f"verwaschen? (Kontrast {streuung:.0f})")
    if rauschen > 0.6:
        befund.append(f"Rauschen? ({rauschen:.2f})")
    return {"breite": bild.width, "hoehe": bild.height, "helligkeit": round(mittel, 1),
            "kontrast": round(streuung, 1), "rauschwert": round(rauschen, 3), "befund": befund}


def studio_body(modell, einstellungen, prompt, vorlage):
    """Wie toPlatform im Katalog: Studio-Einstellungen → Felder für die Brücke."""
    body = {"prompt": prompt, "aspect_ratio": einstellungen.get("aspectRatio")}
    if modell != "local-sdxl":
        body["resolution"] = einstellungen.get("resolution")
    if vorlage:
        body["source_image_url"] = VORLAGE
        body["strength"] = einstellungen.get("strength")
    for key in ("steps", "cfg", "sampler", "scheduler", "shift", "seed"):
        if key in einstellungen:
            body[key] = einstellungen[key]
    return body


def verlauf(eintrag):
    http("POST", f"{BRUECKE}/local/state", {"upsertRuns": [eintrag]})


def ein_fall(nummer, modell, einstellungen, prompt_key, vorlage):
    label, pfad = MODELLE[modell]
    prompt = P.get(prompt_key, prompt_key)
    ergebnis = {"nr": nummer, "modell": modell, "label": label, "einstellungen": einstellungen, "id": None,
                "prompt": prompt, "vorlage": vorlage}
    lauf_id = str(uuid.uuid4())
    eintrag = {"id": lauf_id, "requestId": lauf_id, "surface": "image", "modelId": modell, "modelLabel": label,
               "prompt": prompt, "settings": einstellungen, "projectId": PROJEKT["id"],
               "aspect": seitenverhaeltnis(einstellungen.get("aspectRatio")),
               "status": "running", "urls": [], "createdAt": int(time.time() * 1000)}
    start = time.time()
    try:
        antwort = http("POST", f"{BRUECKE}/{pfad}", studio_body(modell, einstellungen, prompt, vorlage))
    except Exception as err:  # noqa: BLE001
        ergebnis.update(status="abgelehnt", fehler=fehlertext(err), sekunden=0)
        return ergebnis
    request_id = antwort["request_id"]
    eintrag.update(id=request_id, requestId=request_id)
    ergebnis["id"] = request_id
    verlauf(eintrag)
    status = {}
    vram_spitze = 0.0
    while time.time() - start < ZEITLIMIT:
        try:
            status = http("GET", f"{BRUECKE}/requests/{request_id}/status")
        except Exception as err:  # noqa: BLE001
            status = {"status": "failed", "error": {"detail": fehlertext(err)}}
        lebt, vram = comfy_lebt()
        if vram:
            vram_spitze = max(vram_spitze, vram)
        if status.get("status") in ("completed", "failed", "canceled"):
            break
        time.sleep(2)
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
        urls = [img["url"] for img in status.get("images") or []]
        ergebnis.update(status="fertig", urls=urls)
        try:
            ergebnis["bild"] = bild_pruefen(urls[0])
            b = ergebnis["bild"]
            eintrag["aspect"] = b["breite"] / b["hoehe"]
            eintrag["measured"] = True
            if not vorlage and modell != "local-sdxl":
                soll = erwartete_groesse(einstellungen)
                if (b["breite"], b["hoehe"]) != soll:
                    b["befund"].append(f"Größe {b['breite']}×{b['hoehe']} statt {soll[0]}×{soll[1]}")
        except Exception as err:  # noqa: BLE001
            ergebnis["bild"] = {"befund": [f"Bild nicht lesbar: {err}"]}
        eintrag.update(status="completed", urls=urls)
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
    teile = [e.get("aspectRatio"), e.get("resolution")]
    teile += [f"{k} {e[k]}" for k in ("steps", "cfg", "shift", "strength", "seed") if k in e]
    teile += [e[k] for k in ("sampler", "scheduler") if k in e]
    return " · ".join(str(t) for t in teile if t)


def bericht(ergebnisse, beginn, abgebrochen):
    # Die Brücke benennt fertige Bilder um, danach vergibt ComfyUI den alten Dateinamen neu –
    # die gültige Adresse steht im Verlauf.
    try:
        urls = {r["id"]: r.get("urls") for r in http("GET", f"{BRUECKE}/local/state")["runs"]}
        for r in ergebnisse:
            if urls.get(r.get("id")):
                r["urls"] = urls[r["id"]]
    except Exception:  # noqa: BLE001
        pass
    fertig = [r for r in ergebnisse if r["status"] == "fertig"]
    auffaellig = [r for r in fertig if (r.get("bild") or {}).get("befund")]
    kaputt = [r for r in ergebnisse if r["status"] != "fertig"]
    zeilen = [
        f"# Testbericht Bildmodelle – {HEUTE}",
        "",
        f"Testauftrag `modelltest.py`, gestartet {beginn:%H:%M}, Dauer {round((time.time() - beginn.timestamp()) / 60)} min. "
        f"Alle Bilder liegen im Verlauf im Projekt „{PROJEKT['name']}“.",
        "",
        f"**{len(ergebnisse)} Aufträge: {len(fertig)} fertig, {len(kaputt)} gescheitert, "
        f"{len(auffaellig)} mit auffälligem Bild.**" + (f" ⚠ Abgebrochen: {abgebrochen}" if abgebrochen else ""),
        "",
        "| # | Modell | Einstellungen | Status | Dauer | VRAM | Bild | Befund |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for r in ergebnisse:
        b = r.get("bild") or {}
        groesse = f"{b['breite']}×{b['hoehe']}" if "breite" in b else ""
        befund = "; ".join(b.get("befund") or []) or (r.get("fehler") or "")
        if r.get("comfy_lebt") is False:
            befund = ("**ComfyUI antwortet nicht mehr** " + befund).strip()
        link = f"[{groesse}]({r['urls'][0]})" if r.get("urls") else groesse
        vorlage = " (Vorlage)" if r["vorlage"] else ""
        zeilen.append(f"| {r['nr']} | {r['label']}{vorlage} | {einstellungen_text(r['einstellungen'])} | "
                      f"{r['status']} | {r.get('sekunden', 0):.0f} s | {r.get('vram_gb') or '–'} GB | {link} | "
                      f"{befund.replace('|', '/')} |")
    zeilen += ["", "Befund-Prüfung: „fast schwarz“ = mittlere Helligkeit < 6, „einfarbig“ = Kontrast < 3, "
               "„Rauschen?“ = Nachbarpixel springen mehr als 0,6 × Bildkontrast (Pixelmüll). "
               "VRAM = höchster belegter Grafikspeicher, den ComfyUI während des Bildes gemeldet hat.", ""]
    os.makedirs(os.path.dirname(BERICHT), exist_ok=True)
    with open(BERICHT, "w") as fh:
        fh.write("\n".join(zeilen))
    with open(ROHDATEN, "w") as fh:
        json.dump(ergebnisse, fh, indent=1, ensure_ascii=False)


def reihenfolge(faelle):
    """Abwechselnd zwischen den Modellen – so wird auch das Laden und Ausladen bei jedem Wechsel getestet."""
    gruppen = {}
    for fall in faelle:
        gruppen.setdefault(fall[0], []).append(fall)
    listen = list(gruppen.values())
    out = []
    while any(listen):
        for liste in listen:
            if liste:
                out.append(liste.pop(0))
    return out


def main():
    filter_ = sys.argv[1:]
    reihen = {"eingrenzen": EINGRENZEN, "eingrenzen2": EINGRENZEN2, "gegenprobe": GEGENPROBE, "nachher": NACHHER}
    if len(filter_) == 1 and filter_[0] in reihen:
        global BERICHT, ROHDATEN
        BERICHT = BERICHT.replace(".md", f"-{filter_[0].capitalize()}.md")
        ROHDATEN = ROHDATEN.replace(".json", f"-{filter_[0]}.json")
        faelle = reihen[filter_[0]]
    else:
        faelle = reihenfolge([f for f in FAELLE if not filter_ or any(x in f[0] for x in filter_)])
    global VORLAGE
    VORLAGE = next(r["urls"][0] for r in http("GET", f"{BRUECKE}/local/state")["runs"]
                   if r.get("surface") == "image" and r.get("status") == "completed" and r.get("urls")
                   and r.get("projectId") != PROJEKT["id"])
    print(f"Vorlage: {VORLAGE}", flush=True)
    beginn = datetime.now()
    jetzt = int(time.time() * 1000)
    http("POST", f"{BRUECKE}/local/state", {"upsertProjects": [{**PROJEKT, "createdAt": jetzt, "updatedAt": jetzt}]})
    ergebnisse, abgebrochen = [], None
    for nummer, (modell, einstellungen, prompt, vorlage) in enumerate(faelle, 1):
        if not comfy_lebt()[0]:
            print("ComfyUI antwortet nicht – warte bis zu 3 Minuten …", flush=True)
            if not warte_auf_comfy():
                abgebrochen = f"ComfyUI war vor Auftrag {nummer} nicht mehr erreichbar."
                print(abgebrochen, flush=True)
                break
        print(f"[{nummer}/{len(faelle)}] {MODELLE[modell][0]}: {einstellungen_text(einstellungen)}"
              f"{' (Vorlage)' if vorlage else ''}", flush=True)
        r = ein_fall(nummer, modell, einstellungen, prompt, vorlage)
        befund = "; ".join((r.get("bild") or {}).get("befund") or []) or r.get("fehler") or "ok"
        print(f"    → {r['status']} nach {r.get('sekunden', 0):.0f} s, VRAM {r.get('vram_gb')} GB: {befund}", flush=True)
        ergebnisse.append(r)
        bericht(ergebnisse, beginn, None)
    bericht(ergebnisse, beginn, abgebrochen)
    print(f"Fertig. Bericht: {BERICHT}", flush=True)


if __name__ == "__main__":
    main()
