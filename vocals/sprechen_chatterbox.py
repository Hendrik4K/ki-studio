"""Vocals im KI-Studio: Text zu Sprache mit Chatterbox Multilingual (Resemble AI, MIT).

Version V3 (t3_mtl23ls_v3, weniger Erfundenes, ähnlicher beim Klonen); Code von github.com/resemble-ai/chatterbox.

Aufruf durch die Brücke: chatterbox-venv/bin/python -I sprechen_chatterbox.py AUFTRAG.json ZIEL.wav
  AUFTRAG.json: {"modus": "gestalten" | "klonen", "text": …, "sprache": "German" | …,
                 "vorlage": Pfad zur Stimmprobe (klonen; ohne sie spricht die eingebaute Stimme),
                 "gefuehl": 0.25 … 2.0 (exaggeration), "ruhe": 0 … 1 (cfg_weight), "variation": 0.3 … 1.3}
Schreibt die Sprache als WAV und zuletzt eine Zeile "ERGEBNIS {json}". Fortschritt als "[vocals] …".
Chatterbox setzt in jede Aufnahme ein unhörbares Wasserzeichen (Perth) – so ist sie als KI-Stimme erkennbar.
"""
import json
import os
import sys
import time

HIER = os.path.dirname(os.path.abspath(__file__))
SPRACHEN = {"German": "de", "English": "en", "French": "fr", "Spanish": "es", "Italian": "it", "Portuguese": "pt",
            "Russian": "ru", "Japanese": "ja", "Korean": "ko", "Chinese": "zh", "Auto": "de"}


def log(text):
    print(f"[vocals] {text}", flush=True)


def zahl(wert, unten, oben, sonst):
    return float(wert) if isinstance(wert, (int, float)) and unten <= wert <= oben else sonst


def main():
    auftrag = json.load(open(sys.argv[1], encoding="utf-8"))
    ziel = sys.argv[2]
    text = str(auftrag.get("text") or "").strip()
    if not text:
        raise SystemExit("Kein Text zum Sprechen.")
    start = time.time()

    import soundfile as sf
    import torch
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS

    log("lade Chatterbox Multilingual …")
    model = ChatterboxMultilingualTTS.from_local(os.path.join(HIER, "modelle", "chatterbox"), device="cuda",
                                                 t3_model="v3")
    log(f"Modell geladen nach {time.time() - start:.0f} s")
    vorlage = auftrag.get("vorlage") if auftrag.get("modus") == "klonen" else None
    if vorlage and not os.path.isfile(vorlage):
        raise SystemExit("Die Stimmprobe fehlt.")
    log("hört die Stimmprobe an und spricht …" if vorlage else "spricht …")
    gefuehl = zahl(auftrag.get("gefuehl"), 0.25, 2.0, 0.5)
    if vorlage:
        # Die Stimmprobe anhören (Stimm-Erkenner) ohne MIOpen: dessen Batch-Norm bricht auf der RX 7800 XT
        # mit "miopenStatusUnknownError" ab. PyTorchs eigener Rechenweg auf der Grafikkarte kann es.
        with torch.backends.cudnn.flags(enabled=False):
            model.prepare_conditionals(vorlage, exaggeration=gefuehl)
    wav = model.generate(text, language_id=SPRACHEN.get(auftrag.get("sprache"), "de"),
                         exaggeration=gefuehl,
                         cfg_weight=zahl(auftrag.get("ruhe"), 0.0, 1.0, 0.5),
                         temperature=zahl(auftrag.get("variation"), 0.3, 1.3, 0.8))
    sf.write(ziel, wav.squeeze(0).cpu().numpy(), model.sr)
    sekunden = round(wav.shape[-1] / model.sr, 1)
    log(f"{sekunden} s Sprache in {time.time() - start:.0f} s, Spitze "
        f"{torch.cuda.max_memory_allocated() / 2**30:.1f} GiB")
    print("ERGEBNIS " + json.dumps({"datei": ziel, "sekunden": sekunden, "sr": model.sr,
                                    "modell": "Chatterbox Multilingual V3"}), flush=True)


if __name__ == "__main__":
    main()
