"""Brücken-Teil des Modelltrainings (eigene Charaktere als LoRA für FLUX.2 Klein 4B).

Liegt in einer eigenen Datei, damit comfy-bruecke.py – an der viele gleichzeitig arbeiten – nur ein paar Zeilen
dazubekommt: einrichten(Brückenmodul) beim Start, abfrage()/aktion() für die Adressen /local/modelltraining…,
charakter_einhaengen() im FLUX.2-Klein-Ablauf. Alles andere aus der Brücke (Warteschlange, ComfyUI, Gemma 4,
Grafikspeicher) wird über das Brückenmodul `b` benutzt.

Ablauf eines Trainings (alles Aufträge in der Warteschlange der Brücke):
  Fotos hochladen → „Beschreiben“ (Gemma 4 schreibt je Foto eine englische Beschriftung) → „Trainieren“ →
  Abschnitt 1 (250 Schritte, training.py) → 4 Probebilder mit dem schnellen Klein + Zwischenstand →
  Abschnitt 2 … bis zur Gesamtzahl. Zwischen den Abschnitten kommen wartende Bilder anderer Bereiche dran.
  Bricht etwas ab (Absturz, Neustart der Brücke), geht es beim nächsten Start der Brücke ab dem letzten
  Zwischenstand weiter, solange Hendrik nicht „Anhalten“ gedrückt hat.
"""
import base64
import io
import json
import os
import re
import shutil
import signal
import subprocess
import threading
import time
import uuid

HIER = os.path.dirname(os.path.abspath(__file__))
PY = os.path.join(HIER, "venv", "bin", "python")
SKRIPT = os.path.join(HIER, "training.py")
BILDENDUNGEN = (".jpg", ".jpeg", ".png", ".webp")
MAX_FOTOS = 60
BASIS = "FLUX.2 Klein Base 4B"
# Seit 19.11.2026 ist „FLUX.2 Klein“ im Studio in Wahrheit FLUX 3 Klein (andere Architektur), und das destillierte
# FLUX.2 Klein 4B ist gelöscht. musubi-tuner kann FLUX 3 noch nicht trainieren. Deshalb rechnen Charaktere und
# Probebilder mit genau dem Modell, auf dem trainiert wird: FLUX.2 Klein Base 4B (unverkürzt: mehr Schritte, echte
# Führung/CFG – langsamer als das destillierte, aber das LoRA passt exakt).
BASIS_DATEI = "flux-2-klein-base-4b.safetensors"
BASIS_SCHRITTE = 28
BASIS_CFG = 4.0
# diese Einstellungen übernimmt „Als Vorlage für ein neues Training“
VORLAGE_FELDER = ("gesamt", "abschnitt", "aufloesung", "format", "rang", "lernrate", "seed", "klasse")
# Bildformat der Trainingsbilder: „anpassen“ = jedes Foto behält sein Seitenverhältnis (musubi sortiert sie in
# passende Größen-Eimer), sonst werden alle auf dieses Format zugeschnitten (training.py, FORMATE)
FORMATE = ("anpassen", "1:1", "3:4", "4:3", "2:3", "16:9", "9:16")
SCHRITTE_MIN, SCHRITTE_MAX = 250, 6000
# Grafikspeicher, der vor einem Abschnitt frei sein muss (gemessen 18.11.2026; musubi_lauf.py begrenzt PyTorch auf
# 85 % der Karte). Auf der 48-GB-Karte von kiste läuft ohne fp8 und mit 1024 px.
BRAUCHT_LOKAL = 12.5 * 2**30
# kiste ist ein geteilter Rechner: andere Konten belegen dauerhaft ~22 GiB der 45 GiB. Vorläufiger Wert, bis ein
# Probeabschnitt (1024 px, bf16) den echten Bedarf gemessen hat.
BRAUCHT_KISTE = 20.0 * 2**30
RESERVE = 2.0 * 2**30
RESERVE_DESKTOP = 1.5 * 2**30  # Hendriks PC: so viel bleibt für Cinnamon/Bildschirm frei
# Hendriks PC: nur trainieren, wenn sonst nichts los ist (siehe hindernis)
LAST_GRENZE = 8.0          # Prozessorlast (1 Minute), darüber rechnet gerade etwas anderes
RAM_FREI_GB = 16           # wie bei ComfyUI-Aufträgen (am 17.11. war der Speicher voll)
NEU_VERSUCH_S = 120        # wartet ein Abschnitt, versucht er es nach 2 Minuten neu
PAUSE_NACH_ABSCHNITT_S = 60  # bleibt immer frei: PyTorch soll die Daten der anderen nicht aus der Karte drängen

# Probebilder je Zwischenstand: immer dieselben Szenen und Zufallszahlen, damit man die Stände vergleichen kann.
# {p} wird zu „photo of <Erkennungswort> <man/woman/person>“.
PROBEN = [
    ("{p}, close-up portrait, looking at the camera, soft window light, plain light grey background", 1101),
    ("{p}, full body, walking down a sunny city street, casual summer outfit, candid photo", 2202),
    ("{p}, sitting in a cozy cafe at night, warm lamp light, smiling, shallow depth of field", 3303),
    ("{p}, wearing a red wool coat in a snowy park, winter afternoon, three-quarter view", 4404),
]

BESCHRIFTEN_SYSTEM = (
    "You write training captions for a LoRA that teaches an image model one specific person. You get one photo of "
    "that person. Answer only with the requested JSON. In 'klasse' say whether the person is a man, a woman or a "
    "person (if unsure). In 'text' write ONE English sentence of at most 35 words that describes everything that "
    "CHANGES between photos: framing (close-up portrait, upper body, full body), pose, facial expression, clothing "
    "and accessories, the place and background, the light. Do NOT describe what always stays the same "
    "about the person: no face shape, eye colour, hair colour or usual haircut, skin tone, age, ethnicity or body "
    "type, no name – those must stick to the person (mention hair only when it is clearly different, e.g. a hat, "
    "tied up or wet). "
    "Do not start with 'A photo of'.")
BESCHRIFTEN_SCHEMA = {
    "type": "object", "required": ["klasse", "text"],
    "properties": {"klasse": {"type": "string", "enum": ["man", "woman", "person"]},
                   "text": {"type": "string"}}}

b = None  # das Brückenmodul (comfy-bruecke.py), gesetzt von einrichten()
laufend = {}  # id → {"prozess": Popen, "auftrag": Kennung in der Warteschlange}
sperre = threading.Lock()


def einrichten(bruecke):
    """Beim Start der Brücke: Trainings, die laufen sollten (Absturz, Neustart), wieder einreihen."""
    global b
    b = bruecke
    # Richtwerte für den Fortschrittsbalken, bis echte Zeiten gemessen sind (ein Abschnitt: 250 Schritte)
    b.DEFAULT_SECONDS.setdefault("modelltraining", 1500)
    b.DEFAULT_SECONDS.setdefault("modelltraining-beschreiben", 300)
    os.makedirs(wurzel(), exist_ok=True)
    for tid in sorted(os.listdir(wurzel())):
        auftrag = lies_json(os.path.join(wurzel(), tid, "auftrag.json"))
        if not auftrag:
            continue
        status = lies_json(os.path.join(wurzel(), tid, "status.json"), {}) or {}
        if status.get("phase") == "beschriften":
            setze_status(tid, phase="neu", text="Beschreiben wurde unterbrochen")
        if auftrag.get("soll") == "laeuft" and status.get("phase") != "fertig":
            # Hendriks PC: nur anhalten, wenn beim Ende der Brücke gerade ein Abschnitt rechnete (dann war es
            # womöglich ein Absturz); hat das Training nur gewartet (geplanter Neustart in einer Lücke), geht es weiter
            mitten_drin = status.get("phase") in ("training", "vorbereiten")
            if b.KI_KISTE or b.ON_KISTE or not mitten_drin:
                print(f"[bruecke] Modelltraining „{auftrag.get('name')}“ geht weiter (ab Schritt "
                      f"{erledigt(tid)})", flush=True)
                abschnitt_einreihen(tid)
            else:
                # Hendriks PC fror am 18.11.2026 während eines Abschnitts ein: nach einem Neustart nie von selbst
                # weiter (sonst womöglich gleich wieder) – „Weiter trainieren“ ist ein bewusster Klick
                auftrag_setzen(tid, soll="steht")
                setze_status(tid, text=f"Nach einem Neustart angehalten bei Schritt {erledigt(tid)} – "
                                       "„Weiter trainieren“ macht dort weiter")


# --- Ablage -----------------------------------------------------------------------------------------------------

def wurzel():
    return os.path.join(b.OUTPUT_DIR, "studio", "modelltraining")


def ordner(tid):
    if not re.fullmatch(r"[a-z0-9-]{4,60}", str(tid or "")):
        raise ValueError("Unbekanntes Training")
    pfad = os.path.join(wurzel(), tid)
    if not os.path.isdir(pfad):
        raise ValueError("Dieses Training gibt es nicht (mehr).")
    return pfad


def lies_json(pfad, standard=None):
    try:
        with open(pfad, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return standard


def schreibe_json(pfad, daten):
    tmp = pfad + ".neu"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(daten, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, pfad)


def auftrag_von(tid):
    return lies_json(os.path.join(ordner(tid), "auftrag.json"), {}) or {}


def auftrag_setzen(tid, **werte):
    pfad = os.path.join(ordner(tid), "auftrag.json")
    with sperre:
        daten = lies_json(pfad, {}) or {}
        daten.update(werte)
        schreibe_json(pfad, daten)
    return daten


def setze_status(tid, **werte):
    pfad = os.path.join(ordner(tid), "status.json")
    with sperre:
        daten = lies_json(pfad, {}) or {}
        daten.update(werte, aktualisiert=time.time())
        schreibe_json(pfad, daten)


def erledigt(tid):
    return int((lies_json(os.path.join(ordner(tid), "zustand", "info.json"), {}) or {}).get("schritt") or 0)


def link(pfad):
    return f"http://{b.HOST}:{b.PORT}/files/" + os.path.relpath(pfad, b.OUTPUT_DIR)


def lora_ordner():
    return os.path.join(b.COMFY_DIR, "models", "loras")


def erkennungswort(name):
    """Ein erfundenes Wort, das es in keiner Sprache gibt (so empfiehlt es BFL): Buchstaben des Namens + Ziffern."""
    buchstaben = re.sub(r"[^a-z]", "", name.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue")
                        .replace("ß", "ss"))[:5] or "chr"
    return f"{buchstaben}{uuid.uuid4().int % 90 + 10}k"


def fotos_von(tid):
    pfad = os.path.join(ordner(tid), "fotos")
    return sorted(f for f in os.listdir(pfad) if f.lower().endswith(BILDENDUNGEN)) if os.path.isdir(pfad) else []


# --- Anfragen aus dem Studio ------------------------------------------------------------------------------------

def abfrage(parts):
    """GET /local/modelltraining (Liste), …/charaktere (fertige LoRAs), …/<id> (alles zu einem Training)."""
    if b is None:
        raise ValueError("Modelltraining ist in dieser Brücke nicht eingerichtet.")
    if len(parts) == 2:
        return {"trainings": [kurz(t) for t in liste()], "eingerichtet": eingerichtet()}
    if parts[2] == "charaktere":
        return {"charaktere": charaktere()}
    return voll(parts[2])


def eingerichtet():
    fehlt = [n for n, p in (("musubi-tuner", PY),
                            ("FLUX.2 Klein Base 4B", os.path.join(b.COMFY_DIR, "models", "diffusion_models",
                                                                  "flux-2-klein-base-4b.safetensors")))
             if not os.path.exists(p)]
    kiste = bool(b.KI_KISTE or b.ON_KISTE)
    return {"ok": not fehlt, "fehlt": fehlt, "rechner": "kiste" if kiste else "pc",
            "aufloesungen": aufloesungen(), "formate": list(FORMATE)}


def aufloesungen():
    """Was die Karte schafft: hier (RX 7800 XT, 16 GB, fp8) liefen 512/768/1024 stabil (18.11.2026: Spitze 5,8 /
    6,5 GiB, 1024 ohne Messung) – mehr nicht ausprobiert, also nicht angeboten. kiste (W7900, 48 GB) schafft mehr."""
    return [512, 768, 1024, 1280, 1536] if (b.KI_KISTE or b.ON_KISTE) else [512, 768, 1024]


def einstellungen_pruefen(tid, daten):
    """gesamt/aufloesung/format aus einer Anfrage – Auflösung und Format nur, solange noch nicht trainiert wurde
    (sonst passt der Zwischenstand nicht mehr zu den Bildern)."""
    werte = {}
    if daten.get("gesamt"):
        werte["gesamt"] = max(SCHRITTE_MIN, min(SCHRITTE_MAX, int(daten["gesamt"])))
    neu_aufl = daten.get("aufloesung")
    neu_format = daten.get("format")
    auftrag = auftrag_von(tid)
    if neu_aufl is not None and int(neu_aufl) != int(auftrag.get("aufloesung") or 0):
        if int(neu_aufl) not in aufloesungen():
            raise ValueError(f"{neu_aufl} px schafft die Grafikkarte hier nicht.")
        if erledigt(tid):
            raise ValueError("Die Auflösung lässt sich nach Trainingsbeginn nicht mehr ändern – "
                             "dafür „Neustart“ nehmen.")
        werte["aufloesung"] = int(neu_aufl)
    if neu_format is not None and neu_format != (auftrag.get("format") or "anpassen"):
        if neu_format not in FORMATE:
            raise ValueError("Unbekanntes Format")
        if erledigt(tid):
            raise ValueError("Das Format lässt sich nach Trainingsbeginn nicht mehr ändern – "
                             "dafür „Neustart“ nehmen.")
        werte["format"] = neu_format
    return werte


def liste():
    if not os.path.isdir(wurzel()):
        return []
    tids = [t for t in os.listdir(wurzel()) if os.path.isfile(os.path.join(wurzel(), t, "auftrag.json"))]
    return sorted(tids, key=lambda t: -(auftrag_von(t).get("angelegt") or 0))


def kurz(tid):
    auftrag = auftrag_von(tid)
    status = lies_json(os.path.join(ordner(tid), "status.json"), {}) or {}
    titelbild = next(iter(fotos_von(tid)), None)
    gewaehlt = auftrag.get("gewaehlt")
    vorschau = proben_von(tid, gewaehlt)[:1] if gewaehlt else []
    lora = os.path.join(lora_ordner(), "charaktere", f"{tid}.safetensors")
    stand = os.path.join(ordner(tid), "zustand", "info.json")
    return {"id": tid, "name": auftrag.get("name"), "phase": phase_von(tid, status, auftrag),
            "schritt": status.get("schritt") or erledigt(tid), "gesamt": auftrag.get("gesamt"),
            "erledigt": erledigt(tid), "gewaehlt": gewaehlt, "fotos": len(fotos_von(tid)),
            "bild": vorschau[0] if vorschau else (link(os.path.join(ordner(tid), "fotos", titelbild))
                                                  if titelbild else None),
            # für die Übersicht „Eigene Modelle“
            "angelegt": auftrag.get("angelegt"),
            "fertig_am": os.path.getmtime(lora) if gewaehlt and os.path.isfile(lora)
            else (os.path.getmtime(stand) if os.path.isfile(stand) else None),
            "trainingszeit_s": auftrag.get("trainingszeit_s"),
            "basis": auftrag.get("basis") or BASIS, "aufloesung": auftrag.get("aufloesung"),
            "format": auftrag.get("format") or "anpassen", "kann_weiter": os.path.isdir(
                os.path.join(ordner(tid), "zustand", "state")),
            "rang": auftrag.get("rang"), "vorlage_von": auftrag.get("vorlage_von"),
            "bewertung": auftrag.get("bewertung"), "kurve": kurven_hinweis(tid)}


def kurven_hinweis(tid):
    """Was die Fehlerkurve über das Training sagt – ehrlich wenig: Bei Flow-Matching-Training (FLUX) schwankt der
    Fehler stark mit dem zufälligen Rauschgrad je Schritt und sinkt insgesamt nur um einige Prozent. Er zeigt, ob
    das Training noch lernt oder sich eingependelt hat – nicht, ob die Person gut getroffen ist. Das zeigen nur die
    Probebilder (bzw. Hendriks eigene Bewertung)."""
    verlauf = lies_json(os.path.join(ordner(tid), "verlauf.json"), []) or []
    werte = [float(v[1]) for v in verlauf if isinstance(v, list) and len(v) > 1]
    if len(werte) < 200:
        return None
    viertel = max(50, len(werte) // 4)

    def mittel(teil):
        return sum(teil) / len(teil)

    anfang, vorletztes, letztes = mittel(werte[:viertel]), mittel(werte[-2 * viertel:-viertel]), mittel(werte[-viertel:])
    gesamt = (anfang - letztes) / anfang if anfang else 0.0
    zuletzt = (vorletztes - letztes) / vorletztes if vorletztes else 0.0
    if zuletzt > 0.03:
        urteil, text = "lernt", ("Die Kurve sinkt am Ende noch – das Modell passt sich den Fotos weiter an. Ob es "
                                 "dadurch besser wird oder die Fotos nur auswendig lernt (gleiche Kleidung, gleicher "
                                 "Hintergrund), zeigen nur die Probebilder.")
    elif gesamt > 0.02:
        urteil, text = "eingependelt", "Die Kurve ist gesunken und flacht ab – das Training hat das Meiste gelernt."
    else:
        urteil, text = "flach", "Die Kurve ist kaum gesunken – das sagt bei FLUX wenig; die Probebilder entscheiden."
    return {"urteil": urteil, "text": text, "anfang": round(anfang, 4), "ende": round(letztes, 4),
            "gesunken_prozent": round(gesamt * 100, 1)}


def phase_von(tid, status, auftrag):
    """Was das Studio anzeigt: läuft gerade / wartet in der Warteschlange / steht."""
    phase = status.get("phase") or "neu"
    with sperre:
        im_lauf = tid in laufend
    if phase in ("training", "vorbereiten", "beschriften") and not im_lauf:
        # status.json sagt „läuft“, aber kein Prozess: nach Absturz/Neustart, oder in der Warteschlange
        return "wartet" if auftrag.get("soll") == "laeuft" else "angehalten"
    if phase == "pause":
        return "wartet" if auftrag.get("soll") == "laeuft" else "angehalten"
    return phase


def proben_von(tid, schritt):
    pfad = os.path.join(ordner(tid), "probebilder")
    if not schritt or not os.path.isdir(pfad):
        return []
    return [link(os.path.join(pfad, f)) for f in sorted(os.listdir(pfad))
            if f.startswith(f"s{int(schritt):05d}-") and f.endswith(".png")]


def voll(tid):
    pfad = ordner(tid)
    auftrag = auftrag_von(tid)
    status = lies_json(os.path.join(pfad, "status.json"), {}) or {}
    texte = lies_json(os.path.join(pfad, "beschriftungen.json"), {}) or {}
    stufen = []
    zw = os.path.join(pfad, "zwischenstaende")
    for f in sorted(os.listdir(zw)) if os.path.isdir(zw) else []:
        m = re.fullmatch(r"schritt-(\d+)\.safetensors", f)
        if m:
            schritt = int(m.group(1))
            stufen.append({"schritt": schritt, "proben": proben_von(tid, schritt)})
    verlauf = lies_json(os.path.join(pfad, "verlauf.json"), []) or []
    # die Fehlerkurve geglättet und auf höchstens 200 Punkte gekürzt – roh schwankt sie stark
    kurve = []
    if verlauf:
        schritt_weite = max(1, len(verlauf) // 200)
        for i in range(0, len(verlauf), schritt_weite):
            fenster = [v[1] for v in verlauf[max(0, i - 20):i + 1]]
            kurve.append([verlauf[i][0], round(sum(fenster) / len(fenster), 4)])
    return {
        "id": tid, "name": auftrag.get("name"), "trigger": auftrag.get("trigger"), "klasse": auftrag.get("klasse"),
        "gesamt": auftrag.get("gesamt"), "abschnitt": auftrag.get("abschnitt"),
        "aufloesung": auftrag.get("aufloesung"), "format": auftrag.get("format") or "anpassen",
        "soll": auftrag.get("soll"), "gewaehlt": auftrag.get("gewaehlt"),
        "phase": phase_von(tid, status, auftrag), "status": status, "erledigt": erledigt(tid),
        "fotos": [{"datei": f, "url": link(os.path.join(pfad, "fotos", f)), "text": texte.get(f, "")}
                  for f in fotos_von(tid)],
        "stufen": stufen[::-1], "kurve": kurve, "eingerichtet": eingerichtet(),
    }


def charaktere():
    """Fertige Charaktere für „Bild erzeugen“ und die Fashion-Werkstatt."""
    out = []
    for tid in liste():
        auftrag = auftrag_von(tid)
        if not auftrag.get("gewaehlt"):
            continue
        datei = f"charaktere/{tid}.safetensors"
        if not os.path.isfile(os.path.join(lora_ordner(), datei)):
            continue
        proben = proben_von(tid, auftrag["gewaehlt"])
        out.append({"id": tid, "name": auftrag.get("name"), "trigger": auftrag.get("trigger"),
                    "klasse": auftrag.get("klasse") or "person", "lora": datei,
                    "bild": proben[0] if proben else None})
    return out


def auto_eintraege():
    """Fertige Charaktere als Einträge für die Modellliste des Studios (wie automatisch eingebundene Modelle,
    Familie „flux2-klein-charakter“): „Lena · FLUX.2 Klein“. Gerechnet wird über local/flux2-klein-4b + charakter."""
    if b is None:
        return []
    try:
        return [{"id": f"auto-charakter-{c['id']}", "datei": c["lora"], "name": c["name"],
                 "familie": "flux2-klein-charakter", "art": "image", "status": "bereit", "charakter": c["id"],
                 "trigger": c["trigger"], "bild": c["bild"], "parameter": "FLUX.2 Klein Base 4B + eigenes LoRA", "vram_gb": 10,
                 "erkannt": time.strftime("%d.%m.%Y", time.localtime(os.path.getmtime(
                     os.path.join(lora_ordner(), c["lora"]))))}
                for c in charaktere()]
    except OSError:
        return []


def aktion(daten):
    """POST /local/modelltraining {aktion, …}."""
    if b is None:
        raise ValueError("Modelltraining ist in dieser Brücke nicht eingerichtet.")
    was = daten.get("aktion")
    if was == "neu":
        return neu(daten)
    tid = daten.get("id")
    ordner(tid)
    if was == "fotos":
        return fotos_dazu(tid, daten.get("urls") or [])
    if was == "foto-weg":
        return foto_weg(tid, str(daten.get("datei") or ""))
    if was == "text":
        return text_setzen(tid, str(daten.get("datei") or ""), str(daten.get("text") or ""))
    if was == "beschriften":
        return beschriften_einreihen(tid)
    if was == "start":
        return starten(tid, daten)
    if was == "stopp":
        return anhalten(tid)
    if was == "waehlen":
        return waehlen(tid, int(daten.get("schritt") or 0))
    if was == "umbenennen":
        name = str(daten.get("name") or "").strip()[:60]
        if not name:
            raise ValueError("Bitte einen Namen eingeben.")
        auftrag_setzen(tid, name=name)
        return {"ok": True}
    if was == "loeschen":
        return loeschen(tid)
    if was == "einstellungen":
        werte = einstellungen_pruefen(tid, daten)
        if werte:
            auftrag_setzen(tid, **werte)
        return {"ok": True, **werte}
    if was == "vorlage":
        return vorlage(tid, str(daten.get("name") or "").strip()[:60])
    if was == "bewerten":
        wert = int(daten.get("wert") or 0)
        auftrag_setzen(tid, bewertung=wert if 1 <= wert <= 5 else None)
        return {"ok": True}
    raise ValueError("Unbekannte Aktion")


def neu(daten):
    name = str(daten.get("name") or "").strip()[:60]
    if not name:
        raise ValueError("Bitte gib dem Charakter einen Namen.")
    kiste = b.KI_KISTE or b.ON_KISTE
    tid = time.strftime("%Y-%m-%d-") + uuid.uuid4().hex[:6]
    pfad = os.path.join(wurzel(), tid)
    os.makedirs(os.path.join(pfad, "fotos"))
    schreibe_json(os.path.join(pfad, "auftrag.json"), {
        "name": name, "trigger": erkennungswort(name), "angelegt": time.time(), "soll": "steht",
        # 48 GB auf kiste: volle Genauigkeit und 1024 px; die 16-GB-Karte hier braucht fp8 und 512 px (Abstürze am 18.11.2026)
        "gesamt": 2000, "abschnitt": 250, "aufloesung": 1024 if kiste else 512, "fp8": not kiste,
        "rang": 32, "lernrate": 1e-4, "seed": 42, "basis": BASIS})
    schreibe_json(os.path.join(pfad, "status.json"), {"phase": "neu", "text": "Fotos hinzufügen"})
    return {"id": tid}


def vorlage(alt, name):
    """„Neustart“: ein neues Training mit denselben Fotos, Beschriftungen und Einstellungen wie `alt`.
    Es wird nur angelegt, nicht gestartet. Fotos als harte Links (kein zweiter Platz auf der Platte)."""
    quelle = auftrag_von(alt)
    tid = neu({"name": name or f"{quelle.get('name') or 'Charakter'} (neu)"})["id"]
    werte = {k: quelle[k] for k in VORLAGE_FELDER if quelle.get(k) is not None}
    # fp8 hängt am Rechner, nicht an der Vorlage (16-GB-Karte hier braucht es)
    auftrag_setzen(tid, vorlage_von=alt, **werte)
    for f in fotos_von(alt):
        von, nach = os.path.join(ordner(alt), "fotos", f), os.path.join(ordner(tid), "fotos", f)
        try:
            os.link(von, nach)
        except OSError:
            shutil.copy2(von, nach)
    texte = lies_json(os.path.join(ordner(alt), "beschriftungen.json"), {}) or {}
    schreibe_json(os.path.join(ordner(tid), "beschriftungen.json"), texte)
    fehlen = [f for f in fotos_von(tid) if not texte.get(f)]
    setze_status(tid, phase="bereit" if fotos_von(tid) and not fehlen else "neu",
                 text="Aus Vorlage angelegt – Einstellungen prüfen, dann „Training starten“" if not fehlen
                 else f"Aus Vorlage angelegt – {len(fehlen)} Foto(s) ohne Beschriftung")
    return {"id": tid}


def fotos_dazu(tid, urls):
    pfad = os.path.join(ordner(tid), "fotos")
    vorhanden = len(fotos_von(tid))
    neu_dazu = []
    for url in urls[: max(0, MAX_FOTOS - vorhanden)]:
        quelle = b.url_to_path(url)
        if not quelle or not quelle.lower().endswith(BILDENDUNGEN):
            continue
        name = f"foto-{time.strftime('%H%M%S')}-{uuid.uuid4().hex[:4]}{os.path.splitext(quelle)[1].lower()}"
        shutil.copy2(quelle, os.path.join(pfad, name))
        neu_dazu.append(name)
    if neu_dazu:
        setze_status(tid, phase="neu", text="Fotos hinzugefügt – jetzt beschreiben lassen")
    return {"neu": neu_dazu, "anzahl": len(fotos_von(tid)), "hinweis": pruefen(tid)}


def pruefen(tid):
    """Hinweise zu den Fotos: zu klein, zu wenige."""
    from PIL import Image
    hinweise, klein = [], 0
    for f in fotos_von(tid):
        try:
            with Image.open(os.path.join(ordner(tid), "fotos", f)) as im:
                if max(im.size) < 768:
                    klein += 1
        except OSError:
            hinweise.append(f"{f} lässt sich nicht öffnen")
    n = len(fotos_von(tid))
    if n < 15:
        hinweise.append(f"{n} Fotos – mindestens 15, am besten 20 bis 30")
    if klein:
        hinweise.append(f"{klein} Foto(s) kleiner als 768 Pixel – die werden unscharf gelernt")
    return hinweise


def foto_weg(tid, datei):
    if datei not in fotos_von(tid):
        raise ValueError("Dieses Foto gibt es nicht.")
    os.remove(os.path.join(ordner(tid), "fotos", datei))
    pfad = os.path.join(ordner(tid), "beschriftungen.json")
    with sperre:
        texte = lies_json(pfad, {}) or {}
        texte.pop(datei, None)
        schreibe_json(pfad, texte)
    return {"ok": True, "anzahl": len(fotos_von(tid))}


def text_setzen(tid, datei, text):
    if datei not in fotos_von(tid):
        raise ValueError("Dieses Foto gibt es nicht.")
    pfad = os.path.join(ordner(tid), "beschriftungen.json")
    with sperre:
        texte = lies_json(pfad, {}) or {}
        texte[datei] = re.sub(r"\s+", " ", text).strip()[:400]
        schreibe_json(pfad, texte)
    return {"ok": True}


# --- Beschreiben mit Gemma 4 ------------------------------------------------------------------------------------

def beschriften_einreihen(tid):
    if not fotos_von(tid):
        raise ValueError("Erst Fotos hinzufügen.")
    rid = "training-" + uuid.uuid4().hex[:8]
    setze_status(tid, phase="beschriften", text="wartet auf die Grafikkarte", fertig_beschriftet=0)
    with b.render_lock:
        b.render_queue.append({"id": rid, "model": "modelltraining-beschreiben", "body": {},
                               "run": lambda job: beschriften(tid, job["id"])})
        b.render_lock.notify_all()
    return {"ok": True}


def beschriften(tid, rid):
    """Gemma 4 schreibt je Foto eine Beschriftung (nur Fotos ohne eigene Beschriftung)."""
    from PIL import Image, ImageOps
    with sperre:
        laufend[tid] = {"auftrag": rid, "prozess": None}
    try:
        if b.comfy_idle_to_free():
            b.free_comfy_vram()
        pfad = os.path.join(ordner(tid), "beschriftungen.json")
        texte = lies_json(pfad, {}) or {}
        offen = [f for f in fotos_von(tid) if not texte.get(f)]
        klassen = {}
        for nr, f in enumerate(offen, 1):
            if rid in b.canceled:
                break
            setze_status(tid, phase="beschriften", text=f"Gemma 4 beschreibt Foto {nr} von {len(offen)}")
            with Image.open(os.path.join(ordner(tid), "fotos", f)) as im:
                im = ImageOps.exif_transpose(im).convert("RGB")
                im.thumbnail((896, 896))
                puffer = io.BytesIO()
                im.save(puffer, "JPEG", quality=88)
            body = {"model": b.REWRITE_MODEL, "stream": False, "keep_alive": "60s", "think": False,
                    "format": BESCHRIFTEN_SCHEMA, "options": {"temperature": 0.2, "num_predict": 200},
                    "messages": [{"role": "system", "content": BESCHRIFTEN_SYSTEM},
                                 {"role": "user", "content": "Caption this photo.",
                                  "images": [base64.b64encode(puffer.getvalue()).decode()]}]}
            try:
                antwort = json.loads(b.gemma_chat(body, None, timeout=240))
                text = re.sub(r"\s+", " ", str(antwort.get("text") or "")).strip().rstrip(".")
                klassen[antwort.get("klasse")] = klassen.get(antwort.get("klasse"), 0) + 1
            except Exception as err:  # noqa: BLE001 – ein Foto ohne Text ist kein Grund, alles abzubrechen
                print(f"[bruecke] Modelltraining: Foto {f} nicht beschrieben: {err}", flush=True)
                continue
            with sperre:
                texte = lies_json(pfad, {}) or {}
                texte[f] = text
                schreibe_json(pfad, texte)
        if klassen:
            klasse = max(klassen, key=klassen.get)
            auftrag_setzen(tid, klasse=klasse if klasse in ("man", "woman") else "person")
        b.free_ollama_vram()
        fehlen = [f for f in fotos_von(tid) if not (lies_json(pfad, {}) or {}).get(f)]
        setze_status(tid, phase="bereit" if not fehlen else "neu",
                     text="Beschriftungen fertig – prüfen und Training starten" if not fehlen
                     else f"{len(fehlen)} Foto(s) ohne Beschriftung")
    except Exception as err:  # noqa: BLE001
        setze_status(tid, phase="neu", text=f"Beschreiben gescheitert: {str(err)[:200]}")
    finally:
        with sperre:
            laufend.pop(tid, None)


# --- Training ---------------------------------------------------------------------------------------------------

def starten(tid, daten):
    if not eingerichtet()["ok"]:
        raise ValueError("Für das Training fehlt noch: " + ", ".join(eingerichtet()["fehlt"]))
    n = len(fotos_von(tid))
    if n < 5:
        raise ValueError(f"Zu wenige Fotos ({n}) – mindestens 5, besser 20 bis 30.")
    werte = {"soll": "laeuft", **einstellungen_pruefen(tid, daten)}
    auftrag = auftrag_setzen(tid, **werte)
    if erledigt(tid) >= int(auftrag["gesamt"]):
        auftrag_setzen(tid, soll="steht")
        raise ValueError("Das Training ist schon fertig. Für mehr Schritte die Gesamtzahl erhöhen.")
    with sperre:
        schon = tid in laufend
    if not schon and not in_warteschlange(tid):
        abschnitt_einreihen(tid)
    return {"ok": True}


def in_warteschlange(tid):
    with b.render_lock:
        return any(job.get("training") == tid for job in b.render_queue)


def abschnitt_einreihen(tid):
    rid = "training-" + uuid.uuid4().hex[:8]
    setze_status(tid, text="wartet auf die Grafikkarte")
    with b.render_lock:
        b.render_queue.append({"id": rid, "model": "modelltraining", "body": {}, "training": tid,
                               "run": lambda job: abschnitt(tid, job["id"])})
        b.render_lock.notify_all()
    return rid


def anhalten(tid):
    auftrag_setzen(tid, soll="steht")
    with b.render_lock:
        b.render_queue[:] = [job for job in b.render_queue if job.get("training") != tid]
    with sperre:
        eintrag = laufend.get(tid)
    proc = eintrag and eintrag.get("prozess")
    if proc and proc.poll() is None:
        b.canceled.add(eintrag["auftrag"])
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except OSError:
            pass
    setze_status(tid, text=f"Angehalten bei Schritt {erledigt(tid)} – „Weiter“ macht dort weiter")
    return {"ok": True, "schritt": erledigt(tid)}


def hier():
    """Auf Hendriks PC (nicht kiste)."""
    return not (b.KI_KISTE or b.ON_KISTE)


def hindernis(tid):
    """Warum ein Abschnitt gerade nicht starten soll – oder None. Auf Hendriks PC fror die Karte am 18.11.2026
    zweimal beim Training ein (Page-Fault 22:06, Einfrieren 22:47, beide Male rechneten nebenher Blender/Krea 2).
    Darum trainiert sie nur, wenn sonst gar nichts los ist; Studio-Aufträge haben immer Vorrang."""
    with b.render_lock:
        andere = [job for job in b.render_queue if job.get("training") != tid]
    if andere:
        return "Studio-Aufträge haben Vorrang – das Training wartet, bis die Warteschlange leer ist"
    if blender_laeuft():
        return "wartet, bis Blender fertig ist"
    if hier():
        last = os.getloadavg()[0]
        if last > LAST_GRENZE:
            return f"wartet, bis der Prozessor ruhiger ist (Last {last:.1f})"
        frei_ram = b.ram_free_gb()
        if frei_ram < RAM_FREI_GB:
            return f"wartet auf Arbeitsspeicher ({frei_ram:.0f} von {RAM_FREI_GB} GB frei)"
    return None


def platz_schaffen(tid, rid):
    """True: jetzt trainieren. Sonst steht der Grund im Status, und der Abschnitt reiht sich in zwei Minuten neu ein –
    er hält die Warteschlange nie fest, solange er nur wartet. ComfyUI und Ollama geben vorher ihren Grafikspeicher
    her (der Start war Hendriks Erlaubnis); Programme außerhalb des Studios fasst die Brücke nie an."""
    braucht = BRAUCHT_KISTE if not hier() else BRAUCHT_LOKAL
    if rid in b.canceled or auftrag_von(tid).get("soll") != "laeuft":
        return False
    grund = hindernis(tid)
    if not grund:
        try:
            if b.comfy_idle_to_free():
                b.free_comfy_vram()
        except b.ComfyDown:
            pass
        b.free_ollama_vram()
        raum = b.vram_overview()
        for _ in range(30):  # entladene Modelle geben den Speicher erst nach ein paar Sekunden frei
            if raum is None or raum["frei"] >= braucht:
                return True
            time.sleep(1)
            raum = b.vram_overview()
        andere = ", ".join(f"{p['name']} ({b.gb(p['bytes'])} GB)" for p in raum["programme"]
                           if p["art"] != "studio" and p["bytes"] > 0.2 * 2**30)
        grund = (f"wartet auf Grafikspeicher ({b.gb(raum['frei'])} von {b.gb(braucht)} GB frei"
                 + (f"; belegt: {andere}" if andere else "") + ")")
    setze_status(tid, text=grund)
    spaeter(tid, NEU_VERSUCH_S)
    return False


def spaeter(tid, sekunden):
    """Den nächsten Abschnitt nach einer Pause einreihen (wenn er dann noch laufen soll)."""
    def los():
        try:
            with sperre:
                beschaeftigt = tid in laufend
            if auftrag_von(tid).get("soll") == "laeuft" and not beschaeftigt and not in_warteschlange(tid):
                abschnitt_einreihen(tid)
        except ValueError:
            pass  # inzwischen gelöscht
    timer = threading.Timer(sekunden, los)
    timer.daemon = True
    timer.start()


def vram_anteil():
    """Wie viel der Karte PyTorch nehmen darf: was nach dem Abräumen frei ist, minus Reserve. Auf kiste belegen
    andere Konten dauerhaft einen Teil – den sollen sie behalten (höchstens 85 %)."""
    dev = b.gpu_device()
    raum = b.vram_overview()
    if not dev or not raum:
        return None
    gesamt = b.read_number(f"{dev}/mem_info_vram_total") or 0
    if not gesamt:
        return None
    if hier():
        # Hendrik: die Karte ruhig fast ganz nutzen, wenn vorher alles andere abgeräumt ist – nur der Desktop braucht
        # seinen Rest (22:13 am 18.11.2026 stürzte Cinnamon ab: „Failed to pin framebuffer“, Karte voll)
        return max(0.3, min(0.95, (raum["frei"] - RESERVE_DESKTOP) / gesamt))
    return max(0.3, min(0.85, (raum["frei"] - RESERVE) / gesamt))


def blender_laeuft():
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{pid}/comm") as fh:
                if fh.read().strip() == "blender":
                    return True
        except OSError:
            continue
    return False


def abschnitt(tid, rid):
    """Ein Abschnitt (250 Schritte) als Auftrag der Warteschlange: training.py, dann Probebilder, dann den nächsten
    Abschnitt hinten einreihen."""
    with sperre:
        laufend[tid] = {"auftrag": rid, "prozess": None}
    try:
        if not platz_schaffen(tid, rid):
            return
        start = time.time()
        protokoll = open(os.path.join(ordner(tid), "protokoll.txt"), "a", encoding="utf-8")
        protokoll.write(f"\n=== {time.strftime('%Y-%m-%d %H:%M:%S')} Abschnitt ab Schritt {erledigt(tid)}\n")
        protokoll.flush()
        env = dict(os.environ)
        if b.KI_KISTE or b.ON_KISTE:
            env["KI_COMFY_DIR"] = b.COMFY_DIR
        anteil = vram_anteil()
        if anteil:
            env["KI_VRAM_ANTEIL"] = f"{anteil:.3f}"
        proc = subprocess.Popen([PY, "-I", SKRIPT, ordner(tid)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, env=env, cwd=HIER, start_new_session=True)
        with sperre:
            laufend[tid]["prozess"] = proc
        letzte = []
        for zeile in proc.stdout:
            protokoll.write(zeile)
            protokoll.flush()
            if zeile.strip():
                letzte = (letzte + [zeile.strip()])[-30:]
        code = proc.wait()
        protokoll.close()
        # reine Rechenzeit auf der Grafikkarte (ohne Warten in der Schlange) – für die Übersicht „Eigene Modelle“
        with sperre:
            pfad = os.path.join(ordner(tid), "auftrag.json")
            daten = lies_json(pfad, {}) or {}
            daten["trainingszeit_s"] = round(float(daten.get("trainingszeit_s") or 0) + time.time() - start)
            schreibe_json(pfad, daten)
        if rid in b.canceled or auftrag_von(tid).get("soll") != "laeuft":
            setze_status(tid, text=f"Angehalten bei Schritt {erledigt(tid)} – „Weiter“ macht dort weiter")
            return
        if code:
            meldung = next((json.loads(z).get("fehler") for z in reversed(letzte)
                            if z.startswith("{\"fehler\"")), None) or (letzte[-1] if letzte else "unbekannt")
            print(f"[bruecke] Modelltraining {tid}: Fehler {code}:\n" + "\n".join(letzte[-12:]), flush=True)
            auftrag_setzen(tid, soll="steht")
            setze_status(tid, phase="fehler", text=f"Training gescheitert: {meldung[:240]}")
            return
        b.remember_duration(b.duration_key("modelltraining", {}), time.time() - start)
        schritt = erledigt(tid)
        proben_einreihen(tid, schritt)
        if schritt < int(auftrag_von(tid).get("gesamt") or 0) and auftrag_von(tid).get("soll") == "laeuft":
            # kurze Pause: die Probebilder und wartende Studio-Aufträge kommen zuerst dran, die Karte kühlt ab
            setze_status(tid, text=f"Zwischenstand {schritt} gespeichert – kurze Pause, dann geht es weiter")
            spaeter(tid, PAUSE_NACH_ABSCHNITT_S if hier() else 5)
        else:
            auftrag_setzen(tid, soll="steht")
    except Exception as err:  # noqa: BLE001 – das Training scheitert, die Warteschlange läuft weiter
        print(f"[bruecke] Modelltraining {tid}: {err}", flush=True)
        auftrag_setzen(tid, soll="steht")
        setze_status(tid, phase="fehler", text=f"Training gescheitert: {str(err)[:240]}")
    finally:
        with sperre:
            laufend.pop(tid, None)


# --- Probebilder und Auswahl ------------------------------------------------------------------------------------

def lora_bereitstellen(tid, schritt):
    """Der Zwischenstand als LoRA für ComfyUI (harter Link, kein zweiter Platz auf der Platte)."""
    quelle = os.path.join(ordner(tid), "zwischenstaende", f"schritt-{schritt:05d}.safetensors")
    name = f"modelltraining/{tid}/schritt-{schritt:05d}.safetensors"
    ziel = os.path.join(lora_ordner(), name)
    if not os.path.exists(ziel):
        os.makedirs(os.path.dirname(ziel), exist_ok=True)
        try:
            os.link(quelle, ziel)
        except OSError:
            shutil.copy2(quelle, ziel)
    return name


def charakter_prompt(auftrag):
    return f"photo of {auftrag.get('trigger')} {auftrag.get('klasse') or 'person'}"


def proben_einreihen(tid, schritt):
    auftrag = auftrag_von(tid)
    lora = lora_bereitstellen(tid, schritt)
    for nr, (vorlage, seed) in enumerate(PROBEN, 1):
        body = {"prompt": vorlage.format(p=charakter_prompt(auftrag)), "aspect_ratio": "3:4",
                "resolution": "1 MP", "seed": seed, "_training_lora": lora,
                "_training_prefix": f"studio/modelltraining/{tid}/probebilder/s{schritt:05d}-p{nr}"}
        b.enqueue_render("local/flux2-klein-4b", body, probe_bauen)


def klein2_workflow(body):
    """Bildablauf auf FLUX.2 Klein Base 4B (siehe BASIS_DATEI). Die Studio-Einstellungen gehören zu FLUX 3 Klein
    (16 Schritte, CFG 1) – für das Base-Modell gelten mindestens BASIS_SCHRITTE Schritte und CFG um 4."""
    body = dict(body)
    try:
        schritte = int(float(body.get("steps") or 0))
    except (TypeError, ValueError):
        schritte = 0
    try:
        cfg = float(body.get("cfg") or 0)
    except (TypeError, ValueError):
        cfg = 0.0
    body["steps"] = max(schritte, BASIS_SCHRITTE)
    body["cfg"] = cfg if 2.0 <= cfg <= 8.0 else BASIS_CFG
    workflow = b.flux2_klein_workflow(body, model_file=BASIS_DATEI)
    # mit echter Führung braucht das Negativ einen leeren Text statt „Null“ (so die BFL-Vorlage für die Base-Modelle)
    workflow["neg"] = {"class_type": "CLIPTextEncode", "inputs": {"text": "", "clip": ["clip", 0]}}
    return workflow


def probe_bauen(body):
    workflow = klein2_workflow(body)
    workflow = lora_einhaengen(workflow, body["_training_lora"], 1.0)
    workflow["save"]["inputs"]["filename_prefix"] = body["_training_prefix"]
    return workflow


def lora_einhaengen(workflow, lora, staerke):
    """Ein LoRA zwischen das Modell („unet“) und alles, was es benutzt, schalten."""
    for knoten in workflow.values():
        for schluessel, wert in knoten.get("inputs", {}).items():
            if wert == ["unet", 0]:
                knoten["inputs"][schluessel] = ["charakter", 0]
    workflow["charakter"] = {"class_type": "LoraLoaderModelOnly", "inputs": {
        "model": ["unet", 0], "lora_name": lora, "strength_model": float(staerke)}}
    return workflow


def charakter_einhaengen(workflow, body):
    """FLUX.2 Klein in „Bild erzeugen“/Werkstatt: mit body["charakter"] = Kennung eines fertigen Charakters kommt
    sein LoRA in den Ablauf und das Erkennungswort vor den Prompt. Ohne Charakter bleibt alles, wie es war."""
    tid = body.get("charakter") if isinstance(body, dict) else None
    if not tid or b is None:
        return workflow
    eintrag = next((c for c in charaktere() if c["id"] == tid), None)
    if not eintrag:
        raise ValueError("Diesen Charakter gibt es nicht (mehr) – im Modelltraining einen Zwischenstand wählen.")
    # Das LoRA ist auf FLUX.2 Klein Base 4B trainiert: der fertige FLUX-3-Ablauf wird durch den passenden ersetzt
    workflow = klein2_workflow(body)
    try:
        staerke = min(1.5, max(0.2, float(body.get("charakter_staerke") or 1.0)))
    except (TypeError, ValueError):
        staerke = 1.0
    workflow = lora_einhaengen(workflow, eintrag["lora"], staerke)
    pos = workflow.get("pos", {}).get("inputs", {})
    if isinstance(pos.get("text"), str) and eintrag["trigger"] not in pos["text"]:
        pos["text"] = f"photo of {eintrag['trigger']} {eintrag['klasse']}, {pos['text']}"
    return workflow


def waehlen(tid, schritt):
    quelle = os.path.join(ordner(tid), "zwischenstaende", f"schritt-{schritt:05d}.safetensors")
    if not os.path.isfile(quelle):
        raise ValueError("Diesen Zwischenstand gibt es nicht.")
    ziel = os.path.join(lora_ordner(), "charaktere", f"{tid}.safetensors")
    os.makedirs(os.path.dirname(ziel), exist_ok=True)
    tmp = ziel + ".neu"
    if os.path.exists(tmp):
        os.remove(tmp)
    try:
        os.link(quelle, tmp)
    except OSError:
        shutil.copy2(quelle, tmp)
    os.replace(tmp, ziel)
    auftrag_setzen(tid, gewaehlt=schritt)
    return {"ok": True, "lora": f"charaktere/{tid}.safetensors"}


def loeschen(tid):
    """In den Papierkorb (gio trash), nicht endgültig – samt LoRA-Links."""
    anhalten(tid)
    for pfad in (ordner(tid), os.path.join(lora_ordner(), "modelltraining", tid),
                 os.path.join(lora_ordner(), "charaktere", f"{tid}.safetensors")):
        if os.path.exists(pfad):
            subprocess.run(["gio", "trash", pfad], check=False, capture_output=True)
    return {"ok": True}
