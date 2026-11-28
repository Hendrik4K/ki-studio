"""Modelltraining: ein eigener Charakter als LoRA für FLUX.2 Klein 4B – mit musubi-tuner (kohya-ss).

Die Brücke ruft dieses Skript als Auftrag in ihrer Warteschlange auf, immer für EINEN Abschnitt (Standard 250
Schritte). Danach ist die Grafikkarte wieder frei: wartende Bilder kommen dran, die Probebilder des neuen
Zwischenstands entstehen, und der nächste Abschnitt reiht sich hinten ein. So geht bei einem Abbruch höchstens ein
Abschnitt verloren, und das Training blockiert das Studio nie stundenlang.

    venv/bin/python -I training.py <Arbeitsordner>              einen Abschnitt trainieren
    venv/bin/python -I training.py <Arbeitsordner> --vorbereiten  nur Datensatz und Vorberechnung

Der Arbeitsordner (ComfyUI/output/studio/modelltraining/<id>/) enthält:
    auftrag.json          Name, Erkennungswort, Schritte, Auflösung … (schreibt die Brücke)
    fotos/                die Originalfotos
    beschriftungen.json   {Dateiname: englische Beschriftung} (schreibt die Brücke mit Gemma 4)
    datensatz/            vorbereitete Bilder + .txt, musubi-Cache (entsteht hier)
    zwischenstaende/      schritt-00250.safetensors … (die LoRAs zum Auswählen)
    zustand/              Lernzustand zum Fortsetzen (nur der neueste) + info.json
    status.json           Fortschritt für das Studio
    verlauf.json          Fehlerkurve (Schritt, Loss)

Trainiert wird auf FLUX.2 Klein BASE 4B (nicht destilliert, so empfiehlt es Black Forest Labs); das LoRA
funktioniert danach im schnellen, destillierten Klein, mit dem das Studio Bilder macht.
Exit-Codes: 0 fertig, 2 Eingabe fehlt/ungültig, 3 Grafikspeicher voll, 1 sonstiger Fehler.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time

HIER = os.path.dirname(os.path.abspath(__file__))
COMFY_DIR = os.environ.get("KI_COMFY_DIR") or os.path.join(os.path.expanduser("~"), "ki-studio", "ComfyUI")
PY = os.path.join(HIER, "venv", "bin", "python")
DIT = os.path.join(COMFY_DIR, "models", "diffusion_models", "flux-2-klein-base-4b.safetensors")
TEXT_ENCODER = os.path.join(COMFY_DIR, "models", "text_encoders", "qwen_3_4b.safetensors")
VAE_COMFY = os.path.join(COMFY_DIR, "models", "vae", "flux2-vae.safetensors")
VAE = os.path.join(HIER, "modelle", "flux2-ae-musubi.safetensors")
BILDENDUNGEN = (".jpg", ".jpeg", ".png", ".webp")
# Ein gesundes FLUX.2-Latent liegt bei |x| < 15. Am 18.11.2026 kam bei voller Karte einmal |x| = 255 000 heraus
# (danach Loss 1e7) – solche Dateien werden neu berechnet, statt das Training zu verderben.
LATENT_GRENZE = 100.0

# festes Bildformat (Breite:Höhe); „anpassen“ = jedes Foto behält seines (siehe bruecke_training.FORMATE)
FORMATE = {"1:1": (1, 1), "3:4": (3, 4), "4:3": (4, 3), "2:3": (2, 3), "16:9": (16, 9), "9:16": (9, 16)}

STANDARD = {"format": "anpassen", "gesamt": 2000, "abschnitt": 250, "aufloesung": 768, "rang": 32, "lernrate": 1e-4, "fp8": True,
            "seed": 42}


def umgebung():
    env = dict(os.environ)
    env.setdefault("HIP_VISIBLE_DEVICES", "0")  # nur die große Karte, nicht die Prozessorgrafik
    env.setdefault("TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL", "1")
    env.setdefault("ROCPROFILER_REGISTER_ENABLED", "0")  # siehe comfyui-start.sh (CPU-Dauerlast)
    env["HF_HOME"] = os.path.join(HIER, "hf")  # nur der Qwen3-Tokenizer (≈ 11 MB) liegt hier
    env["PYTHONUNBUFFERED"] = "1"
    return env


def schreibe_json(pfad, daten):
    tmp = pfad + ".neu"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(daten, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, pfad)


def lies_json(pfad, standard=None):
    try:
        with open(pfad, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return standard


class Status:
    def __init__(self, ordner):
        self.pfad = os.path.join(ordner, "status.json")
        self.daten = lies_json(self.pfad, {}) or {}

    def setze(self, **werte):
        self.daten.update(werte, aktualisiert=time.time())
        schreibe_json(self.pfad, self.daten)


def auftrag_lesen(ordner):
    auftrag = lies_json(os.path.join(ordner, "auftrag.json"))
    if not auftrag:
        raise SystemExit(fehler(2, "auftrag.json fehlt"))
    return {**STANDARD, **auftrag}


def fehler(code, text):
    print(json.dumps({"fehler": text}, ensure_ascii=False), flush=True)
    return code


def erledigte_schritte(ordner):
    return int((lies_json(os.path.join(ordner, "zustand", "info.json"), {}) or {}).get("schritt") or 0)


# --- Datensatz --------------------------------------------------------------------------------------------------

def datensatz_vorbereiten(ordner, auftrag, status):
    """fotos/ + beschriftungen.json → datensatz/bild-NN.png + .txt. Gedreht nach EXIF, RGB, lange Seite höchstens
    1536 px (musubi skaliert danach selbst auf die Auflösungsstufe). Ändert sich nichts, bleibt alles stehen."""
    from PIL import Image, ImageOps

    fotos = sorted(f for f in os.listdir(os.path.join(ordner, "fotos")) if f.lower().endswith(BILDENDUNGEN))
    texte = lies_json(os.path.join(ordner, "beschriftungen.json"), {}) or {}
    if len(fotos) < 5:
        raise SystemExit(fehler(2, f"Zu wenige Fotos ({len(fotos)}); mindestens 5, besser 20 bis 30."))
    trigger = auftrag.get("trigger") or ""
    # Derselbe Anfang wie später im Prompt (bruecke_training.charakter_prompt): „photo of <Wort> woman, …“
    anfang = f"photo of {trigger} {auftrag.get('klasse') or 'person'}" if trigger else ""
    zeilen = []
    for f in fotos:
        text = str(texte.get(f) or "").strip().rstrip(".")
        if anfang and trigger.lower() not in text.lower():
            text = f"{anfang}, {text[:1].lower()}{text[1:]}" if text else anfang
        zeilen.append((f, text or "a photo"))
    fingerabdruck = hashlib.sha256(json.dumps(
        [zeilen, auftrag["aufloesung"], auftrag.get("format") or "anpassen"] + [os.path.getsize(os.path.join(ordner, "fotos", f)) for f in fotos]
    ).encode()).hexdigest()
    ziel = os.path.join(ordner, "datensatz")
    stand = lies_json(os.path.join(ziel, "stand.json"), {}) or {}
    if stand.get("fingerabdruck") == fingerabdruck and stand.get("gecacht"):
        return ziel, False
    status.setze(phase="vorbereiten", text="Fotos werden vorbereitet")
    bilder = os.path.join(ziel, "bilder")
    shutil.rmtree(ziel, ignore_errors=True)
    os.makedirs(bilder)
    seite = max(1536, int(auftrag["aufloesung"]) * 3 // 2)  # genug Reserve über der Trainingsauflösung
    format_ = FORMATE.get(auftrag.get("format") or "anpassen")
    for nr, (f, text) in enumerate(zeilen, 1):
        with Image.open(os.path.join(ordner, "fotos", f)) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            if format_:
                im = zuschneiden(im, *format_)
            im.thumbnail((seite, seite), Image.LANCZOS)
            im.save(os.path.join(bilder, f"bild-{nr:03d}.png"))
        with open(os.path.join(bilder, f"bild-{nr:03d}.txt"), "w", encoding="utf-8") as fh:
            fh.write(text + "\n")
    a = int(auftrag["aufloesung"])
    with open(os.path.join(ziel, "datensatz.toml"), "w", encoding="utf-8") as fh:
        fh.write(f"""[general]
resolution = [{a}, {a}]
caption_extension = ".txt"
batch_size = 1
enable_bucket = true
bucket_no_upscale = false

[[datasets]]
image_directory = "{bilder}"
cache_directory = "{os.path.join(ziel, 'cache')}"
num_repeats = 1
""")
    schreibe_json(os.path.join(ziel, "stand.json"), {"fingerabdruck": fingerabdruck, "gecacht": False,
                                                     "anzahl": len(zeilen)})
    return ziel, True


def zuschneiden(im, breite, hoehe):
    """Auf ein festes Seitenverhältnis zuschneiden. Wird oben/unten gekürzt, bleibt mehr vom oberen Teil stehen
    (dort ist bei Personenfotos meist der Kopf); links/rechts wird mittig gekürzt."""
    w, h = im.size
    ziel = breite / hoehe
    if w / h > ziel:
        neu_w = round(h * ziel)
        x = (w - neu_w) // 2
        return im.crop((x, 0, x + neu_w, h))
    neu_h = round(w / ziel)
    y = round((h - neu_h) * 0.25)
    return im.crop((0, y, w, y + neu_h))


def vae_bereitstellen():
    """musubi-tuner erwartet die VAE mit BFL-Schlüsselnamen (ae.safetensors); ComfyUIs flux2-vae.safetensors hat
    dieselben Gewichte unter Diffusers-Namen. Einmal umbenennen spart den Download aus dem gesperrten dev-Repo."""
    if os.path.isfile(VAE):
        return
    os.makedirs(os.path.dirname(VAE), exist_ok=True)
    subprocess.run([PY, "-I", os.path.join(HIER, "werkzeuge", "vae_umbenennen.py"), VAE_COMFY, VAE + ".neu"],
                   check=True, env=umgebung())
    os.replace(VAE + ".neu", VAE)


def schlechte_latents(cache):
    """Cache-Dateien mit kaputten Werten (siehe LATENT_GRENZE)."""
    script = ("import sys,glob\nfrom safetensors.torch import load_file\n"
              "for f in glob.glob(sys.argv[1]+'/*.safetensors'):\n"
              "    if f.endswith('_te.safetensors'): continue\n"
              "    v=[t.float().abs().max().item() for t in load_file(f).values()]\n"
              f"    if not v or max(v)>{LATENT_GRENZE} or max(v)!=max(v): print(f)\n")
    out = subprocess.run([PY, "-I", "-c", script, cache], capture_output=True, text=True, env=umgebung())
    return [z for z in out.stdout.splitlines() if z.strip()]


def vorberechnen(ziel, status):
    """Bilder → Latents (VAE) und Beschriftungen → Text-Einbettungen (Qwen3 4B), einmal pro Datensatz."""
    stand_pfad = os.path.join(ziel, "stand.json")
    stand = lies_json(stand_pfad, {})
    if stand.get("gecacht"):
        return
    vae_bereitstellen()
    toml = os.path.join(ziel, "datensatz.toml")
    for versuch in range(3):
        status.setze(phase="vorbereiten", text="Bilder werden für das Training umgerechnet")
        lauf([PY, "-I", "-m", "musubi_tuner.flux_2_cache_latents", "--dataset_config", toml, "--vae", VAE,
              "--model_version", "klein-base-4b", "--vae_dtype", "bfloat16"], None)
        schlecht = schlechte_latents(os.path.join(ziel, "cache"))
        if not schlecht:
            break
        print(f"[training] {len(schlecht)} kaputte Latents, rechne neu (Versuch {versuch + 1})", flush=True)
        for f in schlecht:
            os.remove(f)
    else:
        raise SystemExit(fehler(1, "Die Bilder ließen sich nicht sauber umrechnen (Grafikkarte überlastet?)."))
    status.setze(phase="vorbereiten", text="Beschriftungen werden eingelesen")
    lauf([PY, "-I", "-m", "musubi_tuner.flux_2_cache_text_encoder_outputs", "--dataset_config", toml,
          "--text_encoder", TEXT_ENCODER, "--batch_size", "4", "--model_version", "klein-base-4b"], None)
    stand["gecacht"] = True
    schreibe_json(stand_pfad, stand)


# --- Training ---------------------------------------------------------------------------------------------------

FORTSCHRITT = re.compile(r"steps:\s+\d+%\|[^|]*\|\s*(\d+)/(\d+)\s*\[[^\]]*?([\d.]+)(s/it|it/s)(?:, avr_loss=([\d.e+-]+))?")


def lauf(befehl, beobachter, cwd=None):
    """Programm starten, Ausgabe zeilenweise (auch tqdm-\\r-Zeilen) an beobachter geben und ins Protokoll
    schreiben. Wirft SystemExit mit passendem Code, wenn es scheitert."""
    proc = subprocess.Popen(befehl, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=umgebung(), cwd=cwd)
    rest, letzte = b"", []
    for block in iter(lambda: proc.stdout.read1(4096), b""):
        rest += block
        teile = re.split(rb"[\r\n]", rest)
        rest = teile.pop()
        for teil in teile:
            zeile = teil.decode(errors="replace").strip()
            if not zeile:
                continue
            letzte = (letzte + [zeile])[-40:]
            if beobachter:
                beobachter(zeile)
            if not zeile.startswith("steps:"):
                print(zeile, flush=True)
    code = proc.wait()
    if code:
        text = "\n".join(letzte)
        if re.search(r"out of memory|OutOfMemory", text, re.I):
            raise SystemExit(fehler(3, "Der Grafikspeicher war voll."))
        raise SystemExit(fehler(1, "musubi-tuner ist mit Fehler beendet: " + (letzte[-1] if letzte else "?")))


def abschnitt_trainieren(ordner, auftrag, status, ziel):
    erledigt = erledigte_schritte(ordner)
    gesamt = int(auftrag["gesamt"])
    n = min(int(auftrag["abschnitt"]), gesamt - erledigt)
    if n <= 0:
        status.setze(phase="fertig", schritt=erledigt, gesamt=gesamt, text="Training abgeschlossen")
        return 0
    lauf_dir = os.path.join(ordner, "lauf")
    shutil.rmtree(lauf_dir, ignore_errors=True)
    zustand = os.path.join(ordner, "zustand", "state")
    befehl = [PY, "-I", os.path.join(HIER, "musubi_lauf.py"),
              "--model_version", "klein-base-4b", "--dit", DIT, "--vae", VAE, "--text_encoder", TEXT_ENCODER,
              "--dataset_config", os.path.join(ziel, "datensatz.toml"), "--sdpa", "--mixed_precision", "bf16",
              "--timestep_sampling", "flux2_shift", "--weighting_scheme", "none",
              "--optimizer_type", "AdamW", "--learning_rate", str(auftrag["lernrate"]), "--gradient_checkpointing",
              "--max_data_loader_n_workers", "1", "--network_module", "networks.lora_flux_2",
              "--network_dim", str(auftrag["rang"]), "--network_alpha", str(auftrag["rang"]),
              "--save_precision", "bf16", "--max_train_steps", str(n), "--save_state_on_train_end",
              # pro Abschnitt ein anderer Zufall: sonst sähe jeder Abschnitt die Fotos in derselben Reihenfolge
              "--seed", str(int(auftrag["seed"]) + erledigt),
              "--output_dir", lauf_dir, "--output_name", "lora",
              "--training_comment", f"KI-Studio Modelltraining: {auftrag.get('name', '')}"]
    if auftrag.get("fp8"):
        befehl += ["--fp8_base", "--fp8_scaled"]
    if os.path.isdir(zustand):
        befehl += ["--resume", zustand]
    verlauf_pfad = os.path.join(ordner, "verlauf.json")
    verlauf = lies_json(verlauf_pfad, []) or []
    neu, zuletzt = [], [0.0]

    def beobachter(zeile):
        m = FORTSCHRITT.search(zeile)
        if not m:
            return
        schritt = erledigt + int(m.group(1))
        tempo = float(m.group(3))
        sek = tempo if m.group(4) == "s/it" else (1 / tempo if tempo else 0)
        loss = float(m.group(5)) if m.group(5) else None
        if loss is not None and (not neu or neu[-1][0] != schritt):
            neu.append([schritt, round(loss, 5)])
        if time.time() - zuletzt[0] > 2:
            zuletzt[0] = time.time()
            status.setze(phase="training", schritt=schritt, gesamt=gesamt, sek_pro_schritt=round(sek, 2),
                         loss=loss, text=f"Training läuft: Schritt {schritt} von {gesamt}")

    status.setze(phase="training", schritt=erledigt, gesamt=gesamt, text="Modell wird geladen")
    lauf(befehl, beobachter)
    fertig = erledigt + n
    # Ergebnis an seinen Platz: das LoRA als Zwischenstand, der Lernzustand ersetzt den alten
    os.makedirs(os.path.join(ordner, "zwischenstaende"), exist_ok=True)
    os.replace(os.path.join(lauf_dir, "lora.safetensors"),
               os.path.join(ordner, "zwischenstaende", f"schritt-{fertig:05d}.safetensors"))
    os.makedirs(os.path.join(ordner, "zustand"), exist_ok=True)
    alt = zustand + ".alt"
    shutil.rmtree(alt, ignore_errors=True)
    if os.path.isdir(zustand):
        os.replace(zustand, alt)
    os.replace(os.path.join(lauf_dir, "lora-state"), zustand)
    schreibe_json(os.path.join(ordner, "zustand", "info.json"), {"schritt": fertig, "zeit": time.time()})
    shutil.rmtree(alt, ignore_errors=True)
    shutil.rmtree(lauf_dir, ignore_errors=True)
    schreibe_json(verlauf_pfad, verlauf + neu)
    phase = "fertig" if fertig >= gesamt else "pause"
    status.setze(phase=phase, schritt=fertig, gesamt=gesamt,
                 text="Training abgeschlossen" if phase == "fertig" else f"Zwischenstand {fertig} gespeichert")
    print(json.dumps({"schritt": fertig, "gesamt": gesamt,
                      "zwischenstand": f"zwischenstaende/schritt-{fertig:05d}.safetensors"}), flush=True)
    return 0


def main():
    if len(sys.argv) < 2:
        return fehler(2, __doc__.strip().splitlines()[0])
    ordner = os.path.abspath(sys.argv[1])
    auftrag = auftrag_lesen(ordner)
    status = Status(ordner)
    for pfad in (DIT, TEXT_ENCODER):
        if not os.path.isfile(pfad):
            return fehler(2, f"Modelldatei fehlt: {pfad}")
    ziel, _ = datensatz_vorbereiten(ordner, auftrag, status)
    vorberechnen(ziel, status)
    if "--vorbereiten" in sys.argv:
        status.setze(phase="bereit", text="Datensatz vorbereitet")
        return 0
    return abschnitt_trainieren(ordner, auftrag, status, ziel)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception as err:  # noqa: BLE001 – das Studio bekommt eine lesbare Meldung
        sys.exit(fehler(1, f"{type(err).__name__}: {err}"))
