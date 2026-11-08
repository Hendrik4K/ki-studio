"""Vocals im KI-Studio: Text zu Sprache mit Qwen3-TTS (Alibaba Qwen, Apache-2.0).

Aufruf durch die Brücke: venv/bin/python -I sprechen.py AUFTRAG.json ZIEL.wav
  AUFTRAG.json: {"modus": "gestalten" | "klonen", "text": …, "sprache": "German" | "Auto" | …,
                 "stimme": Beschreibung der Stimme (gestalten), "stil": Sprechstil (gestalten),
                 "vorlage": Pfad zur Stimmprobe (klonen), "vorlage_text": was in der Probe gesagt wird,
                 "variation": 0.5 … 1.2 (Temperatur)}
Schreibt die Sprache als WAV und zuletzt eine Zeile "ERGEBNIS {json}". Fortschritt als "[vocals] …".

Gestalten: Qwen3-TTS-12Hz-1.7B-VoiceDesign – die Stimme entsteht aus einer Beschreibung in Worten.
Klonen: Qwen3-TTS-12Hz-1.7B-Base – die Stimme kommt aus ein paar Sekunden Ton; mit dem Text der Probe
klingt sie am ähnlichsten, ohne ihn nimmt das Modell nur die Klangfarbe.
"""
import json
import os
import sys
import time

HIER = os.path.dirname(os.path.abspath(__file__))
MODELLE = {"gestalten": "Qwen3-TTS-12Hz-1.7B-VoiceDesign", "klonen": "Qwen3-TTS-12Hz-1.7B-Base"}


def log(text):
    print(f"[vocals] {text}", flush=True)


def main():
    auftrag = json.load(open(sys.argv[1], encoding="utf-8"))
    ziel = sys.argv[2]
    modus = auftrag.get("modus") if auftrag.get("modus") in MODELLE else "gestalten"
    text = str(auftrag.get("text") or "").strip()
    if not text:
        raise SystemExit("Kein Text zum Sprechen.")
    start = time.time()

    import numpy as np
    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel

    log(f"lade {MODELLE[modus]} …")
    model = Qwen3TTSModel.from_pretrained(os.path.join(HIER, "modelle", MODELLE[modus]), device_map="cuda:0",
                                          dtype=torch.bfloat16, attn_implementation="sdpa")
    log(f"Modell geladen nach {time.time() - start:.0f} s")
    sprache = auftrag.get("sprache") or "German"
    variation = auftrag.get("variation")
    gen = {"max_new_tokens": 4096}
    if isinstance(variation, (int, float)) and 0.1 <= variation <= 1.5:
        gen["temperature"] = float(variation)
        gen["subtalker_temperature"] = float(variation)

    if modus == "gestalten":
        beschreibung = str(auftrag.get("stimme") or "").strip() or "Eine natürliche, freundliche Stimme."
        stil = str(auftrag.get("stil") or "").strip()
        anweisung = f"{beschreibung} {stil}".strip()
        log("spricht …")
        wavs, sr = model.generate_voice_design(text=text, instruct=anweisung, language=sprache, **gen)
    else:
        vorlage = auftrag.get("vorlage")
        if not vorlage or not os.path.isfile(vorlage):
            raise SystemExit("Die Stimmprobe fehlt.")
        vorlage_text = str(auftrag.get("vorlage_text") or "").strip() or None
        log("hört die Stimmprobe an und spricht …")
        wavs, sr = model.generate_voice_clone(text=text, language=sprache, ref_audio=vorlage, ref_text=vorlage_text,
                                              x_vector_only_mode=vorlage_text is None, **gen)
    audio = np.asarray(wavs[0], dtype=np.float32)
    sf.write(ziel, audio, sr)
    sekunden = round(len(audio) / sr, 1)
    log(f"{sekunden} s Sprache in {time.time() - start:.0f} s, Spitze "
        f"{torch.cuda.max_memory_allocated() / 2**30:.1f} GiB")
    print("ERGEBNIS " + json.dumps({"datei": ziel, "sekunden": sekunden, "sr": sr, "modell": MODELLE[modus]}),
          flush=True)


if __name__ == "__main__":
    main()
