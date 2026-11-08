"""Vocals im KI-Studio: Audio zu Text – aus einer Aufnahme (Ton oder Video) wird geschriebener Text.

Aufruf durch die Brücke: asr-venv/bin/python -I transkribieren.py AUFTRAG.json
  AUFTRAG.json: {"modell": "qwen" | "whisper", "ton": Pfad zu einer 16-kHz-Mono-WAV,
                 "sprache": "German" | "English" | … | "" (erkennen), "zeitstempel": true | false}
Fortschritt als "[vocals] …", zuletzt eine Zeile "ERGEBNIS {json}" mit Text, erkannter Sprache und – mit
Zeitstempeln – Abschnitten für Untertitel ({"start", "ende", "text"} in Sekunden).

qwen:    Qwen3-ASR-1.7B (Alibaba Qwen, Apache-2.0) – die genaueste Erkennung; Zeitstempel pro Wort über
         Qwen3-ForcedAligner-0.6B, daraus werden Untertitelzeilen.
whisper: Whisper large-v3-turbo (OpenAI, MIT) – schneller, Zeitstempel je Satzabschnitt gleich mit.
"""
import json
import os
import re
import sys
import time

HIER = os.path.dirname(os.path.abspath(__file__))
MODELLE = {"qwen": "Qwen3-ASR-1.7B", "whisper": "whisper-large-v3-turbo"}
ALIGNER = "Qwen3-ForcedAligner-0.6B"
# Untertitelzeilen: höchstens so lang und so viele Zeichen, neue Zeile bei einer Pause
ZEILE_SEKUNDEN, ZEILE_ZEICHEN, PAUSE = 6.0, 84, 0.7


def log(text):
    print(f"[vocals] {text}", flush=True)


def kern(wort):
    return re.sub(r"[\W_]+", "", wort.lower())


def woerter_mit_zeit(text, items):
    """Die Wörter des fertigen Texts (mit Satzzeichen und Großschreibung) bekommen die Zeiten des Aligners,
    der nur nackte Wörter kennt: der Reihe nach, bis die Buchstaben übereinstimmen."""
    out, j = [], 0
    for wort in text.split():
        ziel, gesehen, start, ende = kern(wort), "", None, None
        while j < len(items) and len(gesehen) < len(ziel):
            gesehen += kern(items[j].text)
            start = items[j].start_time if start is None else start
            ende = items[j].end_time
            j += 1
        if start is None:  # nur Satzzeichen oder Text länger als die Zeiten: an das vorige Wort hängen
            if out:
                out[-1]["text"] += " " + wort
            continue
        out.append({"start": float(start), "ende": float(ende), "text": wort})
    return out


def zeilen(woerter):
    abschnitte = []
    for w in woerter:
        z = abschnitte[-1] if abschnitte else None
        if (z and w["start"] - z["ende"] < PAUSE and w["ende"] - z["start"] <= ZEILE_SEKUNDEN
                and len(z["text"]) + 1 + len(w["text"]) <= ZEILE_ZEICHEN
                and not re.search(r"[.!?…]$", z["text"])):
            z["text"] += " " + w["text"]
            z["ende"] = w["ende"]
        else:
            abschnitte.append(dict(w))
    return abschnitte


def qwen(auftrag):
    import torch
    import qwen_asr.inference.qwen3_asr as qwen3_asr
    from qwen_asr import Qwen3ASRModel

    # Lange Aufnahmen teilt qwen-asr in Stücke (ohne Zeitstempel bis 20 Minuten, mit bis 3 Minuten) und rechnet
    # mehrere davon gleichzeitig. Bei einer 57-Minuten-Aufnahme lief die 16-GB-Karte damit über (5.11.2026):
    # höchstens 5 Minuten je Stück und zwei zugleich.
    qwen3_asr.MAX_ASR_INPUT_SECONDS = min(qwen3_asr.MAX_ASR_INPUT_SECONDS, 300)

    mit_zeit = bool(auftrag.get("zeitstempel"))
    log("lädt Qwen3-ASR" + (" und den Zeitstempel-Aligner" if mit_zeit else ""))
    extra = {}
    if mit_zeit:
        extra = {"forced_aligner": os.path.join(HIER, "modelle", ALIGNER),
                 "forced_aligner_kwargs": {"dtype": torch.bfloat16, "device_map": "cuda:0"}}
    model = Qwen3ASRModel.from_pretrained(os.path.join(HIER, "modelle", MODELLE["qwen"]), dtype=torch.bfloat16,
                                          device_map="cuda:0", max_inference_batch_size=2, max_new_tokens=4096,
                                          **extra)
    log("hört zu und schreibt mit")
    r = model.transcribe(audio=auftrag["ton"], language=auftrag.get("sprache") or None,
                         return_time_stamps=mit_zeit)[0]
    abschnitte = zeilen(woerter_mit_zeit(r.text, list(r.time_stamps))) if mit_zeit and r.time_stamps else []
    return r.text.strip(), r.language, abschnitte


def whisper(auftrag):
    import torch
    from transformers import pipeline

    log("lädt Whisper large-v3-turbo")
    erkenner = pipeline("automatic-speech-recognition", model=os.path.join(HIER, "modelle", MODELLE["whisper"]),
                        dtype=torch.float16, device="cuda:0")
    log("hört zu und schreibt mit")
    optionen = {"task": "transcribe"}
    if auftrag.get("sprache"):
        optionen["language"] = auftrag["sprache"].lower()
    r = erkenner(auftrag["ton"], chunk_length_s=30, batch_size=8, return_timestamps=True,
                 generate_kwargs=optionen)
    abschnitte = []
    for stueck in r.get("chunks") or []:
        start, ende = stueck["timestamp"]
        text = stueck["text"].strip()
        if text:
            abschnitte.append({"start": float(start or 0), "ende": float(ende if ende is not None else start or 0),
                               "text": text})
    return r["text"].strip(), auftrag.get("sprache") or "", abschnitte if auftrag.get("zeitstempel") else []


def main():
    auftrag = json.load(open(sys.argv[1], encoding="utf-8"))
    modell = auftrag.get("modell") if auftrag.get("modell") in MODELLE else "qwen"
    start = time.time()
    import soundfile as sf

    dauer = sf.info(auftrag["ton"]).duration
    text, sprache, abschnitte = (qwen if modell == "qwen" else whisper)(auftrag)
    if not text:
        raise SystemExit("In der Aufnahme war keine Sprache zu erkennen.")
    # am Ende liefert der Aligner manchmal eine Zeit ohne Länge oder hinter dem Tonende
    for a in abschnitte:
        a["start"] = round(min(a["start"], dauer), 2)
        a["ende"] = round(min(max(a["ende"], a["start"] + 0.4), dauer), 2)
    log("fertig")
    print("ERGEBNIS " + json.dumps({"text": text, "sprache": sprache, "abschnitte": abschnitte,
                                    "modell": MODELLE[modell] + (f" + {ALIGNER}" if modell == "qwen" and abschnitte else ""),
                                    "sekunden": round(dauer, 1), "rechenzeit": round(time.time() - start, 1)},
                                   ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
