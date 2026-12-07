#!/usr/bin/env python3
"""Neues Modell einbinden – erkennt Typ und Familie aus dem Dateikopf (safetensors, GGUF) und schlägt vor, was in
Katalog und Brücke dazugehört. Ohne KI, ohne GPU, ohne Netz: Es liest nur die ersten Megabytes jeder Datei und
ändert nichts am Studio. Entwurf und Grenzen: docs/MODELL-EINBINDEN.md.

  python3 einbinden.py DATEI [DATEI …]          Bericht je Datei (Rolle, Familie, Format, Zusatzdateien, Vorschlag)
  python3 einbinden.py --alle                   alle Dateien in ~/ki-studio/ComfyUI/models: erkannt? benutzt?
  python3 einbinden.py DATEI --vorschlag ORDNER  Vorschlag als Dateien (vorschlag.json, katalog.ts, bruecke.py)
  python3 einbinden.py … --json                 maschinenlesbar

Familien und Regeln stehen in familien.py – nur dort ändern, wenn eine neue Familie dazukommt.
"""
import argparse
import json
import os
import re
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # auch mit python3 -I
import familien as fam  # noqa: E402

MODELLE = os.environ.get("KI_MODELLE") or os.path.expanduser("~/ki-studio/ComfyUI/models")
REPO = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
ENDUNGEN = (".safetensors", ".sft", ".gguf")
KOPF_MAX = 100_000_000  # größer ist kein echter Dateikopf


class Kopf:
    """Was im Dateikopf steht: Tensor-Namen mit Datentyp und Form, dazu die Metadaten."""

    def __init__(self, tensoren, meta, art, name=""):
        self.name = name  # Dateiname – nur für Hinweise (z. B. „base“), nie für die Erkennung selbst
        self.tensoren = tensoren  # Name → (dtype, form)
        self.meta = meta
        self.art = art  # "safetensors" | "gguf"
        self.namen = sorted(tensoren)

    def hat(self, name):
        return name in self.tensoren

    def hat_anfang(self, anfang):
        return any(n.startswith(anfang) for n in self.namen)

    def form(self, name):
        return list((self.tensoren.get(name) or (None, []))[1])


def lies_safetensors(pfad):
    with open(pfad, "rb") as fh:
        groesse = struct.unpack("<Q", fh.read(8))[0]
        if not 2 <= groesse <= KOPF_MAX:
            raise ValueError("kein safetensors-Dateikopf")
        roh = json.loads(fh.read(groesse))
    meta = roh.pop("__metadata__", None) or {}
    return Kopf({n: (v.get("dtype"), v.get("shape") or []) for n, v in roh.items()}, meta, "safetensors")


# GGUF (llama.cpp / ComfyUI-GGUF): https://github.com/ggml-org/ggml/blob/master/docs/gguf.md
GGUF_TYPEN = {0: "<B", 1: "<b", 2: "<H", 3: "<h", 4: "<I", 5: "<i", 6: "<f", 7: "<?", 10: "<Q", 11: "<q", 12: "<d"}
GGML_TYPEN = {0: "F32", 1: "F16", 2: "Q4_0", 3: "Q4_1", 6: "Q5_0", 7: "Q5_1", 8: "Q8_0", 9: "Q8_1", 10: "Q2_K",
              11: "Q3_K", 12: "Q4_K", 13: "Q5_K", 14: "Q6_K", 15: "Q8_K", 24: "I8", 25: "I16", 26: "I32", 28: "F64",
              30: "BF16"}


def lies_gguf(pfad):
    with open(pfad, "rb") as fh:
        def zahl(fmt):
            return struct.unpack(fmt, fh.read(struct.calcsize(fmt)))[0]

        def text():
            n = zahl("<Q")
            if n > KOPF_MAX:
                raise ValueError("GGUF-Text zu lang")
            return fh.read(n).decode("utf-8", "replace")

        def wert(typ):
            if typ == 8:
                return text()
            if typ == 9:
                inner, n = zahl("<I"), zahl("<Q")
                werte = [wert(inner) for _ in range(n)]
                return werte if n <= 16 else f"<{n} Werte>"  # Wortlisten (Tokenizer) nicht aufheben
            if typ not in GGUF_TYPEN:
                raise ValueError(f"unbekannter GGUF-Werttyp {typ}")
            return zahl(GGUF_TYPEN[typ])

        if fh.read(4) != b"GGUF":
            raise ValueError("keine GGUF-Datei")
        version = zahl("<I")
        anzahl_t, anzahl_kv = zahl("<Q"), zahl("<Q")
        meta = {"gguf.version": version}
        for _ in range(anzahl_kv):
            schluessel = text()
            meta[schluessel] = wert(zahl("<I"))
        tensoren = {}
        for _ in range(anzahl_t):
            name = text()
            dims = [zahl("<Q") for _ in range(zahl("<I"))]
            typ = zahl("<I")
            zahl("<Q")  # Versatz
            tensoren[name] = (GGML_TYPEN.get(typ, f"GGML{typ}"), list(reversed(dims)))  # GGUF zählt innen zuerst
    return Kopf(tensoren, meta, "gguf")


def lies(pfad):
    with open(pfad, "rb") as fh:
        magie = fh.read(4)
    kopf = lies_gguf(pfad) if magie == b"GGUF" else lies_safetensors(pfad)
    kopf.name = os.path.basename(pfad)
    return kopf


# --- Erkennen ------------------------------------------------------------------------------------------------------

def genauigkeit(kopf):
    """Wie die großen Gewichte gespeichert sind: int8 | fp8 | bf16 | fp16 | fp32 | gguf-<Typ>."""
    gross = {}
    for name, (dtype, form) in kopf.tensoren.items():
        if len(form) >= 2 and not _hilfstensor(name):
            n = 1
            for d in form:
                n *= d
            gross[dtype] = gross.get(dtype, 0) + n
    if not gross:
        return "gguf" if kopf.art == "gguf" else "unbekannt"
    haupt = max(gross, key=gross.get)  # nach Anzahl Gewichte, nicht nach Anzahl Tensoren
    if kopf.art == "gguf":
        return "gguf-" + haupt
    return {"I8": "int8", "F8_E4M3": "fp8", "F8_E5M2": "fp8", "BF16": "bf16", "F16": "fp16", "F32": "fp32"}.get(
        haupt, haupt.lower())


def _hilfstensor(name):
    return bool(re.search(r"(scale|_scale_|input_scale|weight_scale|scale_weight|scale_input|comfy_quant|"
                          r"\.alpha|num_batches_tracked)", name))


def parameter(kopf):
    """Anzahl Gewichte ohne Skalierungs-Hilfstensoren (int8/fp8-Dateien haben je Schicht einige)."""
    summe = 0
    for name, (dtype, form) in kopf.tensoren.items():
        if _hilfstensor(name) or dtype == "U8":
            continue
        n = 1
        for d in form:
            n *= d
        summe += n
    return summe


def parameter_text(n):
    if n >= 1e9:
        return f"{n / 1e9:.1f}".replace(".", ",") + " Mrd."
    return f"{round(n / 1e6)} Mio."


def erkennen(kopf):
    """{rolle, familie, variante, hinweis} – ohne Treffer rolle „unbekannt“ mit einem Fingerabdruck des Aufbaus."""
    if kopf.art == "gguf":
        arch = str(kopf.meta.get("general.architecture") or "")
        rolle, familie = fam.GGUF_ARCH.get(arch, ("sprachmodell", None))
        if rolle == "diffusion":  # gleiche Tensor-Namen wie safetensors (ComfyUI-GGUF): die Regeln gelten auch
            treffer = fam._haupt(kopf)
            if treffer:
                return {"variante": None, "hinweis": "", **treffer}
        return {"rolle": rolle, "familie": familie, "variante": None,
                "hinweis": f"GGUF, Architektur „{arch or '?'}“" + (" – Sprachmodell (Ollama/llama.cpp), nicht "
                                                                  "ComfyUI" if rolle == "sprachmodell" else "")}
    for regel in fam.ROLLEN_REGELN:
        treffer = regel(kopf)
        if treffer:
            return {"variante": None, "hinweis": "", **treffer}
    oben = {}
    for n in kopf.namen:
        oben[n.split(".")[0]] = oben.get(n.split(".")[0], 0) + 1
    fingerabdruck = ", ".join(f"{k} ({v})" for k, v in sorted(oben.items(), key=lambda x: -x[1])[:5])
    klasse = re.search(r'"_class_name":\s*"([^"]+)"', str(kopf.meta.get("config", "")))
    return {"rolle": "unbekannt", "familie": None, "variante": None,
            "hinweis": f"Aufbau: {fingerabdruck}" + (f"; Klasse {klasse.group(1)}" if klasse else "")
            + (f"; Titel {kopf.meta['modelspec.title']}" if kopf.meta.get("modelspec.title") else "")}


ORDNER_JE_ROLLE = {"diffusion": "diffusion_models", "textkodierer": "text_encoders", "vae": "vae", "lora": "loras",
                   "hochskalierer": "upscale_models"}
# Ordner mit Spezialmodellen (eigene Lader-Knoten): was hier liegt, ist Zubehör dieses Ordners, kein Bild-/Videomodell
ZUBEHOER_ORDNER = {"audio_encoders", "background_removal", "clip_vision", "detection", "frame_interpolation",
                   "geometry_estimation", "latent_upscale_models", "mmaudio"}


def bestand(wurzel=MODELLE):
    """Alle Modelldateien in den ComfyUI-Ordnern: [(Ordner, Name, Pfad)]."""
    gefunden = []
    if not os.path.isdir(wurzel):
        return gefunden
    for ordner in sorted(os.listdir(wurzel)):
        pfad = os.path.join(wurzel, ordner)
        if not os.path.isdir(pfad):
            continue
        for name in sorted(os.listdir(pfad)):
            if name.endswith(ENDUNGEN) and os.path.isfile(os.path.join(pfad, name)):
                gefunden.append((ordner, name, os.path.join(pfad, name)))
    return gefunden


_kennungen = {}


def kennung_von(pfad):
    """Rollen-Erkennung einer vorhandenen Datei (zwischengespeichert)."""
    ordner = os.path.basename(os.path.dirname(pfad))
    if ordner in ZUBEHOER_ORDNER:
        return {"rolle": "zubehoer", "familie": ordner, "hinweis": f"Spezialmodell im Ordner {ordner}"}
    if pfad not in _kennungen:
        try:
            _kennungen[pfad] = erkennen(lies(pfad))
        except (OSError, ValueError, struct.error, UnicodeDecodeError) as fehler:
            _kennungen[pfad] = {"rolle": "fehler", "familie": None, "hinweis": str(fehler)}
    return _kennungen[pfad]


def zusatzdateien(familie, wurzel=MODELLE):
    """Für jede nötige Zusatzdatei: was liegt da (heutiger Name bevorzugt), was fehlt."""
    ergebnis = []
    for ordner, kennung, heute, clip_typ in fam.FAMILIEN[familie]["braucht"]:
        kandidaten = [name for o, name, pfad in bestand(wurzel) if o == ordner
                      and (kennung is None and name == heute or kennung and kennung_von(pfad).get("familie") == kennung)]
        wahl = heute if heute in kandidaten else (kandidaten[0] if kandidaten else None)
        ergebnis.append({"ordner": ordner, "kennung": kennung, "datei": wahl, "andere": [k for k in kandidaten
                                                                                          if k != wahl],
                         "clip_typ": clip_typ, "fehlt": wahl is None, "heute": heute})
    return ergebnis


def groesse_gb(pfad):
    try:
        return os.path.getsize(pfad) / 1e9
    except OSError:
        return 0.0


def vram_schaetzung(haupt_gb, zusatz, familie, wurzel=MODELLE):
    """Grob: Modell + Textkodierer + VAE + Puffer für Bild/Video. Passt das nicht in 44 GB, lagert ComfyUI den
    Textkodierer während des Rechnens aus – dann zählt er nur zu einem Teil. Nach dem Probelauf ersetzen!"""
    te = sum(groesse_gb(os.path.join(wurzel, z["ordner"], z["datei"])) for z in zusatz
             if z["datei"] and z["ordner"] == "text_encoders")
    rest = sum(groesse_gb(os.path.join(wurzel, z["ordner"], z["datei"])) for z in zusatz
               if z["datei"] and z["ordner"] != "text_encoders")
    puffer = fam.FAMILIEN[familie]["puffer_gb"]
    gesamt = haupt_gb + te + rest + puffer
    if gesamt > 44:
        gesamt = haupt_gb + 0.3 * te + rest + puffer
    return int(gesamt + 0.999)


# Teile von Dateinamen, die nur das Format beschreiben – fallen im Anzeigenamen und in der ID weg
FORMAT_WOERTER = {"fp8", "int8", "convrot", "scaled", "e4m3fn", "e5m2", "bf16", "fp16", "fp32", "mixed", "fp8mixed",
                  "comfy", "pruned", "tensorwise"}


def kurzname(datei):
    teile = [t for t in re.split(r"[_\s-]+", os.path.splitext(datei)[0]) if t]
    behalten = [t for t in teile if t.lower() not in FORMAT_WOERTER]
    return " ".join(behalten or teile)


def slug(name):
    return re.sub(r"[^a-z0-9.]+", "-", kurzname(name).lower()).strip("-.")[:40].strip("-.") or "modell"


# --- Vorschlag ------------------------------------------------------------------------------------------------------

def vorschlag(pfad, wurzel=MODELLE, bruecken_text=None):
    """Alles, was für ein neues Hauptmodell (diffusion) anfällt – als Dict mit fertigen Textbausteinen."""
    kopf = lies(pfad)
    name = os.path.basename(pfad)
    erkannt = erkennen(kopf)
    format_ = genauigkeit(kopf)
    g = {"datei": name, "pfad": pfad, "groesse_gb": round(groesse_gb(pfad), 1), "art": kopf.art,
         "format": format_, "format_hinweis": fam.FORMAT_HINWEIS.get(format_.split("-")[0], ""),
         "parameter": parameter_text(parameter(kopf)), **erkannt, "warnungen": [], "schritte": []}
    ordner_soll = ORDNER_JE_ROLLE.get(erkannt["rolle"])
    ordner_ist = os.path.basename(os.path.dirname(os.path.abspath(pfad)))
    if ordner_soll and ordner_ist != ordner_soll:
        g["warnungen"].append(f"Liegt in „{ordner_ist}“, gehört nach ComfyUI/models/{ordner_soll}/.")
    if format_ == "fp8":
        g["warnungen"].append(fam.FORMAT_HINWEIS["fp8"] + " – gibt es eine int8-Fassung?")
    if format_.startswith("gguf"):
        g["warnungen"].append(fam.FORMAT_HINWEIS["gguf"])
    bekannt = bruecken_text if bruecken_text is not None else bruecken_dateinamen()
    if name in bekannt:
        g["warnungen"].append("Die Brücke nennt diese Datei schon – sie ist eingebunden.")
    if erkannt["rolle"] != "diffusion" or not erkannt.get("familie") or erkannt["familie"] not in fam.FAMILIEN:
        g["schritte"].append(_ohne_familie(erkannt))
        return g
    familie = erkannt["familie"]
    f = fam.FAMILIEN[familie]
    eigene = f.get("varianten", {}).get(erkannt.get("variante") or "")
    if eigene:
        f = {**f, **eigene}
    zusatz = zusatzdateien(familie, wurzel)
    g["zusatz"] = zusatz
    for z in zusatz:
        if z["fehlt"]:
            g["warnungen"].append(f"Zusatzdatei fehlt: {z['ordner']}/{z['heute']} ({z['kennung'] or 'Zubehör'}).")
        elif z["datei"] != z["heute"]:
            g["warnungen"].append(f"Statt {z['heute']} liegt {z['datei']} da – die Vorlage nennt den heutigen Namen.")
    if f.get("achtung"):
        g["warnungen"].append(f["achtung"])
    kennung = slug(name)
    weg = f["bruecke"]["weg"]
    g.update(id=f"{weg}-{kennung}", route=f"{weg}/{kennung}",
             vram_gb=vram_schaetzung(g["groesse_gb"], zusatz, familie, wurzel), familie_name=f["name"])
    if f.get("auto") and f["bruecke"]["datei_param"]:
        g["schritte"].append("Einfachster Weg: Datei nach ~/ki-studio/KI-Modelle/" + ("Video" if f["art"] == "video"
                             else "Bild") + " legen – die Brücke bindet sie selbst ein (Probebild, dann „auto-…“ "
                             "im Studio). Der Vorschlag unten ist der feste Weg mit eigenem Namen.")
    g["bruecke"] = bruecken_baustein(g, f)
    g["katalog"] = katalog_baustein(g, f, familie)
    g["uebersicht"] = (f'    "{name}": ("{"Video" if f["art"] == "video" else "Bild"}", "{_anzeigename(kopf, name)}"),',
                       f"| {_anzeigename(kopf, name)} – " + f"{g['groesse_gb']:.1f}".replace(".", ",")
                       + f" GB | `ComfyUI/models/{ORDNER_JE_ROLLE['diffusion']}/{name}` |")
    g["schritte"] += [
        "Brücke: Baustein unten bei WORKFLOWS bzw. LABOR_WORKFLOWS eintragen" + (
            "" if f["bruecke"]["datei_param"] else
            f" – vorher {f['bruecke']['vorlage']} um model_file=None ergänzen (Vorbild flux2_klein_workflow)"
            if f["bruecke"]["vorlage"] else " – vorher eine neue Workflow-Funktion schreiben (es gibt keine Vorlage)"),
        "Katalog: Baustein in studio/generation/catalog/models/" + ("local-wan.ts" if f["art"] == "video"
                                                                     else "local-images.ts"),
        "Übersicht: Zeile in KNOWN_MODELS (Brücke) und MODELLE.md",
        "Hauptchat: Studio bauen, Brücke neu starten, Probebild; danach vramGb/KISTE_BEDARF_GB mit der Messung ersetzen",
    ]
    return g


def _anzeigename(kopf, name):
    titel = str(kopf.meta.get("modelspec.title") or kopf.meta.get("general.name") or "").strip()
    return titel or kurzname(name)


def _ohne_familie(erkannt):
    rolle = erkannt["rolle"]
    if rolle in ("textkodierer", "vae", "lora", "hochskalierer"):
        return (f"Zusatzdatei ({rolle}{', ' + erkannt['familie'] if erkannt.get('familie') else ''}): in den Ordner "
                f"{ORDNER_JE_ROLLE[rolle]}/ legen. Eingebunden ist sie erst, wenn ein Workflow sie nennt.")
    if rolle == "sprachmodell":
        return "Sprachmodell: gehört zu Ollama (ollama create/pull), nicht in die ComfyUI-Ordner."
    return ("Keine bekannte Familie: Hier braucht es Handarbeit – passende ComfyUI-Vorlage suchen (Menü Workflow → "
            "Vorlagen), daraus eine *_workflow-Funktion bauen und die Regel in familien.py ergänzen.")


def bruecken_baustein(g, f):
    vorlage, weg = f["bruecke"]["vorlage"], f["bruecke"]["weg"]
    zeilen = [f"# {g['familie_name']} – {g['datei']} (vorgeschlagen von modell-einbinden/einbinden.py)"]
    if not vorlage:
        zeilen.append("# KEINE VORLAGE: neue Funktion nach der ComfyUI-Vorlage der Familie schreiben "
                      "(require_files + image_basics + tuning + Graph), dann hier eintragen.")
        vorlage = "neu_workflow"
    if weg == "local":
        zeilen.append(f'WORKFLOWS["{g["route"]}"] = lambda body: {vorlage}(body, model_file="{g["datei"]}")')
    else:
        art = "Videomodell" if f["art"] == "video" else "Bildmodell"
        zeilen.append(f'LABOR_WORKFLOWS["{g["route"]}"] = ("{_kurz(g)}", "{art}",\n'
                      f'    lambda body, on_labor=True: {vorlage}(body, on_labor, model_file="{g["datei"]}"))')
        zeilen.append(f'KISTE_BEDARF_GB["{g["route"]}"] = {g["vram_gb"]}  # Schätzung – nach dem Probelauf messen')
    return "\n".join(zeilen)


def _kurz(g):
    return kurzname(g["datei"])[:48]


def katalog_baustein(g, f, familie):
    basis = fam.KATALOG_BASIS.get(familie)
    labor = f["bruecke"]["weg"] == "labor"
    info = (f'{{ runsOn: "{"labor" if labor else "local"}", vramGb: {g["vram_gb"]}, params: "{g["parameter"]}", '
            f'strengths: "{f["name"]}-Familie, eingebunden aus {g["datei"]} – Stärken nach dem Probelauf eintragen." }}')
    if f["art"] == "image":
        s = f["standard"]
        tuning = ", ".join(f"{k}: {json.dumps(v)}" for k, v in s.items())
        return (f'  // {f["name"]} – {g["datei"]} (Vorschlag von modell-einbinden/einbinden.py)\n'
                f'  localImageModel(\n    "{g["id"]}",\n    "{_kurz(g)} ({"Labor" if labor else "lokal"})",\n'
                f'    "{g["route"]}",\n    -3,\n    {info},\n    {json.dumps(f["aufloesungen"])},\n'
                f'    {{ {tuning} }},\n    false,\n    {f["referenzen"]}\n  ),'
                + (f'\n// index.ts: "{g["id"]}" in KISTE_LABOR aufnehmen' if labor else ""))
    return (f'// {f["name"]} – {g["datei"]}: Variante von „{basis}“ (gleiche Einstellungen, andere Datei)\n'
            f'const basis = models.find((m) => m.id === "{basis}")!\n'
            f'export const neu: ModelEntry = {{\n  ...basis,\n  id: "{g["id"]}",\n  label: "{_kurz(g)}",\n'
            f'  info: {{ ...basis.info!, {info[2:-2]} }},\n'
            f'  toPlatform: (plane) => ({{ ...basis.toPlatform!(plane), path: "{g["route"]}" }}),\n}}'
            + (f'\n// index.ts: "{g["id"]}" in KISTE_LABOR aufnehmen' if labor else ""))


def bruecken_dateinamen():
    """Alle Dateinamen, die Brücke und Automatik nennen (grob per Suchmuster – ohne die Brücke zu starten)."""
    namen = set()
    for datei in [os.path.join(REPO, "comfy-bruecke.py"), *[os.path.join(REPO, "kiste", "portfolio-auto", n) for n in
                                                             ("minimax.py", "gemeinsam.py")]]:
        try:
            text = open(datei, encoding="utf-8").read()
        except OSError:
            continue
        namen |= set(re.findall(r"[\w.\-]+\.(?:safetensors|gguf|pth|ckpt)", text))
        # zusammengesetzte Wan-Namen (wan_files): beide Hälften
        for kind in ("t2v", "i2v", "fun_camera"):
            for half in ("high", "low"):
                namen.add(f"wan2.2_{kind}_{half}_noise_14B_fp8_scaled.safetensors")
                namen.add(f"wan2.2_i2v_A14b_{half}_noise_int8_lightx2v_4step.safetensors")
                namen.add(f"wan2.2_{'t2v' if kind == 't2v' else 'i2v'}_lightx2v_4steps_lora_"
                          f"{'v1.1' if kind == 't2v' else 'v1'}_{half}_noise.safetensors")
    return namen


# --- Ausgabe --------------------------------------------------------------------------------------------------------

def bericht(g):
    z = [f"== {g['datei']}  ({g['groesse_gb']} GB, {g['art']})",
         f"   Rolle: {g['rolle']}" + (f" · Familie: {g['familie']}" if g.get("familie") else "")
         + (f" · Variante: {g['variante']}" if g.get("variante") else "") + f" · {g['parameter']} Parameter",
         f"   Format: {g['format']}" + (f" – {g['format_hinweis']}" if g["format_hinweis"] else "")]
    if g.get("hinweis"):
        z.append(f"   Erkannt: {g['hinweis']}")
    for z_ in g.get("zusatz", []):
        z.append(f"   braucht {z_['ordner']}/{z_['heute']}: " + ("FEHLT" if z_["fehlt"] else f"da ({z_['datei']})"))
    if g.get("vram_gb"):
        z.append(f"   VRAM grob: {g['vram_gb']} GB · Weg: /{g['route']} · Studio-ID: {g['id']}")
    z += [f"   ! {w}" for w in g["warnungen"]]
    z += [f"   → {s}" for s in g["schritte"]]
    for teil in ("bruecke", "katalog"):
        if g.get(teil):
            z.append(f"   --- {teil} ---")
            z += ["   " + zeile for zeile in g[teil].splitlines()]
    if g.get("uebersicht"):
        z += ["   --- KNOWN_MODELS / MODELLE.md ---", "   " + g["uebersicht"][0], "   " + g["uebersicht"][1]]
    return "\n".join(z)


def inventur(wurzel=MODELLE):
    bekannt = bruecken_dateinamen()
    zeilen = []
    for ordner, name, pfad in bestand(wurzel):
        k = kennung_von(pfad)
        try:
            form = genauigkeit(lies(pfad))
        except (OSError, ValueError, struct.error):
            form = "?"
        zeilen.append({"ordner": ordner, "datei": name, "gb": round(groesse_gb(pfad), 1), "rolle": k["rolle"],
                       "familie": k.get("familie"), "variante": k.get("variante"), "format": form,
                       "benutzt": name in bekannt})
    return zeilen


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("dateien", nargs="*")
    ap.add_argument("--alle", action="store_true", help="alle Dateien im Modellordner prüfen")
    ap.add_argument("--vorschlag", metavar="ORDNER", help="Vorschlag je Datei als Dateien ablegen")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--modelle", default=MODELLE, help=f"Modellordner (Vorgabe {MODELLE})")
    a = ap.parse_args(argv)
    if a.alle:
        liste = inventur(a.modelle)
        if a.json:
            print(json.dumps(liste, ensure_ascii=False, indent=1))
            return 0
        print(f"{'Ordner':<22} {'Datei':<64} {'GB':>5}  {'Rolle':<13} {'Familie':<20} {'Format':<6} benutzt")
        for e in liste:
            fam_text = (e["familie"] or "–") + (f"/{e['variante']}" if e["variante"] else "")
            print(f"{e['ordner']:<22} {e['datei'][:64]:<64} {e['gb']:>5}  {e['rolle']:<13} {fam_text:<20} "
                  f"{e['format']:<6} {'ja' if e['benutzt'] else 'NEIN'}")
        neu = [e for e in liste if not e["benutzt"]]
        print(f"\n{len(liste)} Dateien, davon {len(neu)} ohne Bezug in Brücke/Automatik (Kandidaten zum Einbinden "
              "oder Aufräumen).")
        return 0
    if not a.dateien:
        ap.print_help()
        return 2
    ergebnisse = []
    for pfad in a.dateien:
        try:
            g = vorschlag(os.path.abspath(pfad), a.modelle)
        except (OSError, ValueError, struct.error, UnicodeDecodeError) as fehler:
            g = {"datei": os.path.basename(pfad), "fehler": f"nicht lesbar: {fehler}"}
        ergebnisse.append(g)
        if a.vorschlag and not g.get("fehler"):
            ziel = os.path.join(a.vorschlag, slug(g["datei"]))
            os.makedirs(ziel, exist_ok=True)
            with open(os.path.join(ziel, "vorschlag.json"), "w", encoding="utf-8") as fh:
                json.dump(g, fh, ensure_ascii=False, indent=1)
            for teil, endung in (("bruecke", "py"), ("katalog", "ts")):
                if g.get(teil):
                    with open(os.path.join(ziel, f"{teil}.{endung}"), "w", encoding="utf-8") as fh:
                        fh.write(g[teil] + "\n")
    if a.json:
        print(json.dumps(ergebnisse, ensure_ascii=False, indent=1))
    else:
        for g in ergebnisse:
            print(f"== {g['datei']}: {g['fehler']}" if g.get("fehler") else bericht(g))
            print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
