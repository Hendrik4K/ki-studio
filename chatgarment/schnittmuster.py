"""ChatGarment auf der AMD-Karte: Foto → Schnittmuster (GarmentCode), ohne DeepSpeed und flash-attn.

Aufruf:  venv/bin/python -I schnittmuster.py BILD ZIELORDNER
Am Ende steht eine Zeile „ERGEBNIS {…}“ mit Beschreibung, Schnittmuster-Code und den erzeugten Dateien.

Ablauf wie in ChatGarment (scripts/evaluate_garment_v2_imggen_1float.py): erst beschreibt das Modell die
Kleidung als JSON, dann schreibt es mit Bild und Beschreibung den GarmentCode – Zahlenwerte kommen über
[SEG]-Zeichen aus dem float_layer (76 Werte je Kleidungsstück). GarmentCodeRC zeichnet daraus die Teile.
"""
import argparse
import json
import math
import os
import sys
import time

os.environ.setdefault("HF_HUB_OFFLINE", "1")  # nie etwas nachladen
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("PYTORCH_HIP_ALLOC_CONF", "expandable_segments:True")

HIER = os.path.dirname(os.path.abspath(__file__))
CHATGARMENT = os.path.join(HIER, "ChatGarment")
sys.path[:0] = [HIER, CHATGARMENT, os.path.join(HIER, "GarmentCodeRC")]

import numpy2_kompat  # noqa: E402,F401 – vor GarmentCodeRC
import torch  # noqa: E402
import torch.nn as nn  # noqa: E402
import torch.nn.functional as F  # noqa: E402
from PIL import Image  # noqa: E402

LLAVA = os.path.join(HIER, "hf", "llava-v1.5-7b")  # nur Einstellungen und Tokenizer
CLIP = os.path.join(HIER, "hf", "clip-vit-large-patch14-336")
GEWICHTE = os.path.join(HIER, "modell", "pytorch_model.bin")
LORA_FAKTOR = 256 / 128  # lora_alpha / lora_r aus dem Startskript
MLP_GROESSE = 3 * 4096 * 11008  # Gewichte je MLP-Block (gate, up, down)
GENERIERUNG_RESERVE = 3.3 * 2**30  # KV-Cache, Hidden States und Arbeitsspeicher beim Schreiben
SPEICHER_KNAPP = 3  # Exit-Code: Grafikspeicher beim Schreiben voll – die Brücke startet neu, mit mehr int8

DURCHSCHNITT = os.path.join(HIER, "GarmentCodeRC", "assets", "bodies", "mean_all.yaml")
# Eigene Maße: Größe, Brust, Taille, Hüfte (cm). Die übrigen Körperwerte des Durchschnittskörpers wachsen
# mit – Längen mit der Größe, Breiten mit dem Umfang, zu dem sie gehören; Winkel bleiben.
MIT_GROESSE = ("arm_length", "armscye_depth", "bust_line", "crotch_hip_diff", "head_l", "hips_line",
               "vert_bust_line", "waist_line", "waist_over_bust_line")
MIT_BRUST = ("underbust", "back_width", "bust_points", "shoulder_w", "neck_w", "wrist")
MIT_TAILLE = ("waist_back_width",)
MIT_HUEFTE = ("hip_back_width", "bum_points", "leg_circ")
GRENZEN = {"groesse": (120, 220), "brust": (60, 170), "taille": (45, 170), "huefte": (60, 180)}

FRAGE_1 = "Can you describe the geometry features of the garments worn by the model in the Json format?"
FRAGE_2 = "Can you estimate the sewing pattern code based on the image and Json format garment geometry description?"


def log(text):
    print(f"[schnittmuster] {text}", flush=True)


def schritt(text):
    """Für die Brücke: was gerade passiert (steht im Studio am Baustein)."""
    print(f"SCHRITT {text}", flush=True)


class Int8Linear(nn.Module):
    """Gewichte als int8 je Ausgabekanal; beim Rechnen zurück nach bf16. Spart die Hälfte des Speichers."""

    def __init__(self, linear):
        super().__init__()
        w = linear.weight.data  # auch auf der Karte nur mit wenig Zwischenspeicher (einmal float32)
        scale = w.abs().amax(dim=1, keepdim=True).float().clamp(min=1e-8) / 127
        self.register_buffer("q", w.float().div_(scale).round_().to(torch.int8))
        self.register_buffer("scale", scale.to(torch.bfloat16))

    def forward(self, x):
        return F.linear(x, self.q.to(x.dtype) * self.scale)


def int8_bloecke(model):
    return sum(isinstance(layer.mlp.gate_proj, Int8Linear) for layer in model.get_model().layers)


def lade_modell(mehr_int8=0):
    from transformers import AutoTokenizer, CLIPImageProcessor, CLIPVisionModel
    from llava.model.language_model.llava_garment_float50 import GarmentGPTFloat50ForCausalLM, LlavaConfig

    start = time.time()
    tokenizer = AutoTokenizer.from_pretrained(LLAVA, model_max_length=3072, padding_side="right", use_fast=False)
    tokenizer.pad_token = tokenizer.unk_token
    tokenizer.add_tokens("[SEG]")
    seg = tokenizer("[SEG]", add_special_tokens=False).input_ids[-1]

    config = LlavaConfig.from_pretrained(LLAVA)
    config.mm_vision_tower = CLIP
    config.vocab_size = len(tokenizer)  # 32000 + [SEG]
    config.use_cache = True
    config._attn_implementation = "sdpa"
    with torch.device("meta"):  # Platzhalter – die echten Gewichte kommen alle aus der ChatGarment-Datei
        model = GarmentGPTFloat50ForCausalLM(config, seg_token_idx=seg)
        tower = model.get_model().get_vision_tower()
        tower.vision_tower = CLIPVisionModel(tower.cfg_only)
    tower.image_processor = CLIPImageProcessor.from_pretrained(CLIP)
    tower.is_loaded = True

    roh = torch.load(GEWICHTE, map_location="cpu", mmap=True, weights_only=True)
    gewichte = {}
    for key, value in roh.items():
        if ".lora_" not in key:
            gewichte[key.removeprefix("base_model.model.").replace(".base_layer.", ".")] = value
    for key in [k for k in roh if ".lora_A." in k]:  # LoRA fest in q_proj/v_proj einrechnen
        ziel = key.removeprefix("base_model.model.").replace(".lora_A.default.weight", ".weight")
        a, b = roh[key].float(), roh[key.replace("lora_A", "lora_B")].float()
        gewichte[ziel] = (gewichte[ziel].float() + (b @ a) * LORA_FAKTOR).to(torch.bfloat16)
    gewichte = {k: v.to(torch.bfloat16) for k, v in gewichte.items()}
    model.load_state_dict(gewichte, strict=True, assign=True)
    del roh, gewichte
    model.eval().requires_grad_(False)
    log(f"Gewichte gelesen in {time.time() - start:.0f} s")

    # Was nicht in der Datei steht (feste Hilfstabellen), war nur Platzhalter: echt anlegen
    for name, module in model.named_modules():
        if type(module).__name__ == "LlamaRotaryEmbedding":
            module.__init__(module.dim, module.max_position_embeddings, module.base, device="cpu")
        elif type(module).__name__ == "CLIPVisionEmbeddings":
            module.register_buffer("position_ids", torch.arange(module.num_positions).expand((1, -1)),
                                   persistent=False)
    for name, buf in model.named_buffers():
        if buf.is_meta:
            raise RuntimeError(f"Puffer ohne Inhalt: {name}")

    # Passt das Modell ganz in bf16 auf die Karte? Sonst so viele MLP-Blöcke wie nötig nach int8
    frei = torch.cuda.mem_get_info()[0]
    noetig = sum(p.numel() * 2 for p in model.parameters()) + GENERIERUNG_RESERVE
    layers = model.get_model().layers
    anzahl = min(len(layers), max(0, math.ceil((noetig - frei) / MLP_GROESSE)) + mehr_int8)
    log(f"Grafikspeicher frei {frei / 2**30:.1f} GiB, gebraucht {noetig / 2**30:.1f} GiB"
        f" → {anzahl} von {len(layers)} MLP-Blöcken als int8")
    for layer in list(layers)[len(layers) - anzahl:]:
        for name in ("gate_proj", "up_proj", "down_proj"):
            setattr(layer.mlp, name, Int8Linear(getattr(layer.mlp, name)))
    model.to("cuda")
    log(f"Modell auf der Grafikkarte ({torch.cuda.memory_allocated() / 2**30:.1f} GiB) nach "
        f"{time.time() - start:.0f} s")
    return model, tokenizer, int(anzahl)


def bild_tensor(pfad, processor):
    """Wie LazyImageDataset in ChatGarment: auf ein Quadrat mit der Mittelwertfarbe auffüllen."""
    image = Image.open(pfad).convert("RGB")
    w, h = image.size
    if w != h:
        seite = max(w, h)
        quadrat = Image.new("RGB", (seite, seite), tuple(int(x * 255) for x in processor.image_mean))
        quadrat.paste(image, ((seite - w) // 2, (seite - h) // 2))
        image = quadrat
    return processor.preprocess(image, return_tensors="pt")["pixel_values"][0]


def frage(model, tokenizer, image, text):
    from llava import conversation as conversation_lib
    from llava.constants import DEFAULT_IMAGE_TOKEN
    from llava.mm_utils import tokenizer_image_token

    conv = conversation_lib.conv_templates["v1"].copy()
    conv.messages = []
    conv.append_message(conv.roles[0], DEFAULT_IMAGE_TOKEN + "\n" + text)
    conv.append_message(conv.roles[1], None)
    prompt = conv.get_prompt()
    input_ids = tokenizer_image_token(prompt, tokenizer, return_tensors="pt").unsqueeze(0).to("cuda")
    start = time.time()
    torch.cuda.reset_peak_memory_stats()
    output_ids, float_preds, _ = model.evaluate(image, image, input_ids, max_new_tokens=2048, tokenizer=tokenizer)
    output_ids = output_ids[0, 1:]
    antwort = tokenizer.decode(output_ids, skip_special_tokens=False).strip().replace("</s>", "")
    sekunden = time.time() - start
    log(f"{len(output_ids)} Zeichen-Token in {sekunden:.0f} s ({len(output_ids) / max(sekunden, 1e-3):.1f}/s),"
        f" Spitze {torch.cuda.max_memory_allocated() / 2**30:.2f} GiB")
    return antwort, float_preds


def koerper(masse, ziel):
    """Körperwerte für GarmentCode: der Durchschnittskörper, mit eigenen Maßen angepasst (koerper.yaml).
    Gibt (Pfad oder None, die vier Hauptmaße) zurück."""
    import yaml
    with open(DURCHSCHNITT) as fh:
        werte = yaml.safe_load(fh)["body"]
    haupt = {"groesse": werte["height"], "brust": werte["bust"], "taille": werte["waist"], "huefte": werte["hips"]}
    eigene = {k: float(v) for k, v in (masse or {}).items() if k in GRENZEN and v}
    for k, v in eigene.items():
        unten, oben = GRENZEN[k]
        if not unten <= v <= oben:
            raise ValueError(f"Maß „{k}“ = {v:g} cm liegt außerhalb von {unten}–{oben} cm.")
    if not eigene:
        return None, {k: round(v, 1) for k, v in haupt.items()}
    neu = {**haupt, **eigene}
    for namen, schluessel in ((MIT_GROESSE, "groesse"), (MIT_BRUST, "brust"), (MIT_TAILLE, "taille"),
                              (MIT_HUEFTE, "huefte")):
        for name in namen:
            werte[name] *= neu[schluessel] / haupt[schluessel]
    werte.update(height=neu["groesse"], bust=neu["brust"], waist=neu["taille"], hips=neu["huefte"])
    pfad = os.path.join(ziel, "koerper.yaml")
    with open(pfad, "w") as fh:
        yaml.safe_dump({"body": werte}, fh, allow_unicode=True)
    return pfad, {k: round(v, 1) for k, v in neu.items()}


def zeichne(json_output, float_preds, ziel, koerper_pfad=None):
    """GarmentCodeRC: Schnittteile als SVG/PNG und druckbar in Originalgröße (PDF, cm)."""
    os.chdir(CHATGARMENT)  # garment_utils_v2 liest docs/ und assets/ relativ zum Arbeitsordner
    from pygarment.pattern import wrappers
    from llava import garment_utils_v2
    from llava.garment_utils_v2 import run_garmentcode_parser_float50

    if koerper_pfad:  # der Parser übergibt immer None (= Durchschnittskörper)
        erzeuge = garment_utils_v2.try_generate_garments
        garment_utils_v2.try_generate_garments = lambda _pfad, *a, **k: erzeuge(koerper_pfad, *a, **k)

    serialize = wrappers.VisPattern.serialize

    def mit_druckfassung(self, path, *args, **kwargs):
        kwargs.update(with_printable=True, with_text=True)
        return serialize(self, path, *args, **kwargs)

    wrappers.VisPattern.serialize = mit_druckfassung
    specs = run_garmentcode_parser_float50([], json_output, float_preds.float().cpu(), ziel)
    teile = []
    for spec in specs:
        ordner = os.path.dirname(spec)
        dateien = sorted(os.listdir(ordner))
        finde = lambda ende: next((os.path.join(ordner, d) for d in dateien if d.endswith(ende)), None)  # noqa: E731
        teile.append({
            "teil": os.path.basename(ordner).removeprefix("valid_garment_"),
            "vorschau": finde("_pattern.png"), "svg": finde("_print_pattern.svg"),
            "pdf": finde("_print_pattern.pdf"), "spezifikation": spec, "design": finde("design.yaml"),
        })
    return teile


NAMEN = {"hoodie": "Hoodie", "pants": "Hose", "trousers": "Hose", "jeans": "Jeans", "shorts": "Shorts",
         "shirt": "Hemd", "t-shirt": "T-Shirt", "tshirt": "T-Shirt", "top": "Top", "tank top": "Tanktop",
         "blouse": "Bluse", "sweater": "Pullover", "sweatshirt": "Sweatshirt", "jacket": "Jacke", "coat": "Mantel",
         "dress": "Kleid", "skirt": "Rock", "jumpsuit": "Overall", "romper": "Einteiler", "vest": "Weste",
         "cardigan": "Strickjacke", "leggings": "Leggings", "suit": "Anzug", "gown": "Abendkleid"}


def kleidungsstuecke(beschreibung):
    """Aus der Beschreibung (Schritt 1): welche Kleidungsstücke das Modell gesehen hat, mit Merkmalen."""
    from llava.json_fixer import repair_json
    daten = repair_json(beschreibung, return_objects=True)
    stuecke = []
    for teil in ("upperbody_garment", "upper_garment", "lowerbody_garment", "lower_garment", "wholebody_garment"):
        eintrag = daten.get(teil) if isinstance(daten, dict) else None
        if not isinstance(eintrag, dict):
            continue
        art = str(eintrag.get("garment_name") or teil.split("_")[0]).strip()
        merkmale = [m for werte in (eintrag.get("geometry_styles") or {}).values() if isinstance(werte, list)
                    for m in werte if isinstance(m, str) and m != "normal"]
        stuecke.append({"art": art, "name": NAMEN.get(art.lower(), art.capitalize()), "merkmale": merkmale})
    return stuecke


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("bild")
    parser.add_argument("ziel")
    parser.add_argument("--mehr-int8", type=int, default=0,
                        help="zusätzliche int8-Blöcke (nach einem vollen Grafikspeicher)")
    parser.add_argument("--masse", default="{}", help='eigene Maße in cm, z. B. {"groesse": 168, "brust": 92}')
    parser.add_argument("--naht", type=float, default=1.0, help="Nahtzugabe in cm (0 = ohne)")
    args = parser.parse_args()
    ziel = os.path.abspath(args.ziel)
    os.makedirs(ziel, exist_ok=True)
    from llava.json_fixer import repair_json

    gesamt = time.time()
    koerper_pfad, masse = koerper(json.loads(args.masse), ziel)  # Fehler in den Maßen fallen gleich auf
    schritt("Modell wird geladen")
    model, tokenizer, _ = lade_modell(args.mehr_int8)
    image = bild_tensor(args.bild, model.get_model().get_vision_tower().image_processor)
    image = image.unsqueeze(0).to("cuda", torch.bfloat16)

    try:
        log("Schritt 1: Kleidung beschreiben")
        schritt("1/4 · beschreibt die Kleidung")
        beschreibung, _ = frage(model, tokenizer, image, FRAGE_1)
        log("Schritt 2: Schnittmuster-Code schreiben")
        schritt("2/4 · schreibt den Schnittmuster-Code")
        text = FRAGE_2 + "\n" + beschreibung.replace("upper_garment", "upperbody_garment").replace(
            "lower_garment", "lowerbody_garment")
        code, float_preds = frage(model, tokenizer, image, text)
    except torch.OutOfMemoryError as fehler:
        # im selben Prozess weiterzurechnen endet auf ROCm manchmal in einem Grafikkarten-Fehler –
        # also sauber aufhören; die Brücke startet frisch und mit mehr int8-Blöcken
        log("Grafikspeicher voll: " + str(fehler).splitlines()[0][:200])
        sys.exit(SPEICHER_KNAPP)
    int8 = int8_bloecke(model)
    code = code.replace("[STARTS]", "").replace("[SEG]", "").replace("[ENDS]", "")
    with open(os.path.join(ziel, "antworten.txt"), "w") as fh:
        fh.write(f"{beschreibung}\n\n{code}\n")
    if float_preds is None:
        raise RuntimeError("Das Modell hat keine Maße ([SEG]) geliefert.")
    json_output = repair_json(code, return_objects=True)
    del model
    torch.cuda.empty_cache()

    log("Schritt 3: Schnittteile zeichnen (GarmentCodeRC)")
    schritt("3/4 · zeichnet die Schnittteile")
    teile = zeichne(json_output, float_preds, ziel, koerper_pfad)
    if not teile:
        raise RuntimeError("GarmentCode hat keine Schnittteile erzeugt.")

    log("Schritt 4: A4-Bögen und Zuschnittplan")
    schritt("4/4 · legt Zuschnittplan und A4-Bögen an")
    import a4_bogen
    kleidung = kleidungsstuecke(beschreibung)
    titel = " und ".join(k["name"] for k in kleidung) or "Schnittmuster"
    mit_svg = [t for t in teile if t["svg"]]
    druck = a4_bogen.druckfassungen(ziel, titel, [t["svg"] for t in mit_svg], args.naht)
    for teil, gross in zip(mit_svg, druck.pop("originalgroesse")):
        teil["pdf"] = gross  # mit Nahtzugabe statt GarmentCodes eigener Druckfassung
    ergebnis = {"kleidung": kleidung, "beschreibung": beschreibung, "code": json_output, "teile": teile,
                "a4": os.path.join(ziel, "schnittmuster-a4.pdf"), "zuschnittplan": os.path.join(ziel, "zuschnittplan.png"),
                **druck, "masse": masse, "eigene_masse": koerper_pfad is not None, "int8_bloecke": int8, "sekunden": round(time.time() - gesamt, 1)}
    with open(os.path.join(ziel, "ergebnis.json"), "w") as fh:
        json.dump(ergebnis, fh, ensure_ascii=False, indent=1)
    print("ERGEBNIS " + json.dumps(ergebnis, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
