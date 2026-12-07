"""Erkennungsregeln und Standardwerte für das Einbinde-Werkzeug (einbinden.py) – ohne KI, nur aus dem Dateikopf.

Wer eine neue Modellfamilie einbindet, ändert NUR diese Datei: eine Regel in ROLLEN_REGELN bzw. HAUPT_REGELN und
einen Eintrag in FAMILIEN. Die Regeln sind an den Dateien auf kiste festgemacht (Dateiköpfe gelesen am 29.11.2026,
siehe docs/MODELL-EINBINDEN.md). Jede Regel bekommt einen Kopf (einbinden.Kopf) und gibt None oder ein Dict zurück:
  rolle    diffusion | textkodierer | vae | lora | hochskalierer | sprachmodell | zubehoer
  familie  Schlüssel in FAMILIEN (nur bei rolle diffusion) bzw. Kennung für Zusatzdateien („qwen3-4b“, „flux2-vae“ …)
  variante z. B. „i2v“, „t2v“, „edit“ – frei
  hinweis  Satz für Hendrik
"""

# --- Hilfen -------------------------------------------------------------------------------------------------------


def _breite(kopf, *schluessel):
    """Zweite Zahl der Form des ersten vorhandenen Schlüssels (z. B. Eingangsbreite einer Linear-Schicht)."""
    for s in schluessel:
        form = kopf.form(s)
        if len(form) >= 2:
            return form[1]
    return None


def _zeilen(kopf, *schluessel):
    for s in schluessel:
        form = kopf.form(s)
        if form:
            return form[0]
    return None


# --- Hauptmodelle (diffusion_models) ------------------------------------------------------------------------------


def _flux2(kopf):
    if not kopf.hat("double_stream_modulation_img.lin.weight"):
        return None
    txt = _breite(kopf, "txt_in.weight")
    if txt == 7680:
        # destilliert oder Basis sieht man am Aufbau nicht – nur am Namen (Black Forest Labs: „…-base-…“)
        base = "base" in kopf.name.lower()
        return {"familie": "flux2-klein", "variante": "base" if base else None,
                "hinweis": "FLUX.2 Klein (Textkodierer Qwen3 4B)" + (", laut Name das nicht destillierte Basis-Modell"
                                                                    if base else "")}
    if txt == 15360:
        return {"familie": "flux2-dev", "hinweis": "FLUX.2 dev (Textkodierer Mistral Small 3)"}
    return {"familie": None, "hinweis": f"FLUX.2-Variante mit unbekannter Textbreite {txt}"}


def _flux3(kopf):
    if kopf.hat_anfang("content_mode_blocks.image.") and kopf.hat_anfang("txt_mode_blocks."):
        return {"familie": "flux3-klein", "hinweis": f"FLUX 3 Image ({kopf.meta.get('model') or 'klein'})"}
    return None


def _zimage(kopf):
    if all(kopf.hat_anfang(p) for p in ("cap_embedder", "noise_refiner", "context_refiner")):
        return {"familie": "zimage"}
    return None


def _krea2(kopf):
    return {"familie": "krea2"} if kopf.hat_anfang("txtfusion.layerwise_blocks") else None


def _qwen_image(kopf):
    if not (kopf.hat_anfang("transformer_blocks.0.attn.add_k_proj") and _breite(kopf, "img_in.weight") == 64):
        return None
    edit = kopf.hat("__index_timestep_zero__")
    return {"familie": "qwen-image", "variante": "edit" if edit else "bild",
            "hinweis": "Qwen-Image" + (" Edit (Hinweis: __index_timestep_zero__)" if edit else "")}


def _wan(kopf):
    if not (kopf.hat("patch_embedding.weight") and kopf.hat_anfang("blocks.0.self_attn.q.")):
        return None
    form = kopf.form("patch_embedding.weight")
    dim, eingang = (form + [0, 0])[:2]
    if dim == 3072:
        return {"familie": "wan22-5b", "hinweis": "Wan 2.2 TI2V 5B"}
    if dim != 5120:
        return {"familie": None, "hinweis": f"Wan-Videomodell mit {dim}er Blöcken – unbekannte Größe"}
    if kopf.hat_anfang("audio_injector."):
        return {"familie": "wan22-14b", "variante": "s2v", "hinweis": "Wan 2.2 S2V 14B (Sprechen lassen)"}
    if "animate" in str(kopf.meta.get("config", "")) or kopf.hat_anfang("img_emb."):
        return {"familie": "wan22-14b", "variante": "animate", "hinweis": "Wan Animate (Bewegung übertragen)"}
    variante = {16: "t2v", 36: "i2v"}.get(eingang, f"eingang-{eingang}")
    return {"familie": "wan22-14b", "variante": variante,
            "hinweis": "Wan 2.2 14B " + ("Text zu Video" if variante == "t2v" else "Bild zu Video" if variante == "i2v"
                                         else f"(Eingang {eingang} Kanäle)")}


def _ltx2(kopf):
    cfg = str(kopf.meta.get("config", ""))
    if "AVTransformer3DModel" in cfg or (kopf.hat_anfang("model.diffusion_model.") and "ltx" in str(
            kopf.meta.get("model_version", "") + str(kopf.meta.get("license", ""))).lower()):
        return {"familie": "ltx2", "hinweis": f"LTX {kopf.meta.get('model_version', '2.x')} (Bild + Ton)"}
    return None


def _minimax(kopf):
    if "pdd_steps" in str(kopf.meta.get("config", "")) or (kopf.hat("adaln_t_table")
                                                            and kopf.hat_anfang("token_refiner.")):
        return {"familie": "minimax-h3"}
    return None


def _seedvr2(kopf):
    if all(kopf.hat_anfang(p) for p in ("vid_in.", "vid_out.", "emb_in.", "txt_in.")):
        return {"familie": "seedvr2", "hinweis": "SeedVR2 (Hochskalieren Bild/Video)"}
    return None


def _alt(kopf):
    if kopf.hat("model.diffusion_model.input_blocks.0.0.weight"):
        return {"familie": None, "hinweis": "Stable Diffusion 1.5/SDXL – dafür gibt es keinen Workflow mehr"}
    if kopf.hat("double_blocks.0.img_attn.qkv.weight"):
        return {"familie": None, "hinweis": "FLUX.1 – dafür gibt es noch keinen Workflow"}
    if kopf.hat_anfang("model.img2shape"):
        return {"familie": None, "hinweis": "TRELLIS.2 (3D) – läuft über den 3D-Bereich, nicht als Bildmodell"}
    return None


HAUPT_REGELN = [_flux2, _flux3, _zimage, _krea2, _qwen_image, _wan, _ltx2, _minimax, _seedvr2, _alt]


# --- Rolle (welcher ComfyUI-Ordner) --------------------------------------------------------------------------------


def _lora(kopf):
    if not any(("lora_down" in k or "lora_up" in k or ".lora_A." in k or ".lora_B." in k) for k in kopf.namen):
        return None
    namen = " ".join(kopf.namen[:50])
    ziel = ("wan" if "blocks.0.cross_attn" in namen and "diffusion_model.blocks" in namen else
            "qwen-image" if "transformer_blocks.0.attn.add_k_proj" in namen else
            "flux" if "double_blocks" in namen or "single_blocks" in namen else None)
    return {"rolle": "lora", "familie": ziel, "hinweis": f"LoRA für {ziel or 'unbekanntes Modell'}"}


def _textkodierer(kopf):
    m = kopf.meta
    if "minimax_h3_te" in m:
        return {"rolle": "textkodierer", "familie": "qwen3vl-32b-minimax"}
    if "gemma_config" in m or (kopf.hat_anfang("model.layers.") and kopf.hat_anfang("audio_projector")):
        breite = _breite(kopf, "model.embed_tokens.weight")
        return {"rolle": "textkodierer", "familie": {3840: "gemma4-12b", 1536: "gemma4-e2b"}.get(breite, "gemma4")}
    if kopf.hat_anfang("encoder.block.") and (kopf.hat("shared.weight") or kopf.hat("spiece_model")):
        return {"rolle": "textkodierer", "familie": "umt5-xxl"}
    if kopf.hat("tekken_model") or _zeilen(kopf, "model.embed_tokens.weight") == 131072:
        return {"rolle": "textkodierer", "familie": "mistral3-small"}
    if kopf.hat_anfang("model.language_model.") and kopf.hat_anfang("model.visual."):
        breite = _breite(kopf, "model.language_model.embed_tokens.weight")
        return {"rolle": "textkodierer", "familie": {2560: "qwen3vl-4b", 4096: "qwen3vl-8b"}.get(breite, "qwen3vl")}
    if kopf.hat_anfang("model.layers.") and kopf.hat_anfang("visual.merger"):
        return {"rolle": "textkodierer", "familie": "qwen25vl-7b"}
    if kopf.hat_anfang("model.layers.") and _breite(kopf, "model.embed_tokens.weight") == 2560:
        return {"rolle": "textkodierer", "familie": "qwen3-4b"}
    return None


def _vae(kopf):
    if "CausalDiffusionVAE" in str(kopf.meta.get("config", "")):
        return {"rolle": "vae", "familie": "ltx2-video-vae"}
    if kopf.hat_anfang("audio_vae.") and kopf.hat_anfang("vocoder."):
        return {"rolle": "vae", "familie": "ltx2-audio-vae"}
    if not (kopf.hat_anfang("decoder.") and kopf.hat_anfang("encoder.")):
        return None
    if kopf.hat_anfang("decoder.transformer_blocks"):
        return {"rolle": "vae", "familie": "minimax-h3-vae"}
    d_in = kopf.form("decoder.conv_in.weight")
    if not (d_in or kopf.hat("decoder.conv1.weight")):
        return None  # Encoder/Decoder, aber keine Bild-VAE (z. B. RT-DETR, Personenerkennung)
    if len(d_in) == 5:  # 3D-Faltung im Diffusers-Aufbau: SeedVR2-VAE (Video)
        return {"rolle": "vae", "familie": "seedvr2-vae"}
    d1 = kopf.form("decoder.conv1.weight")
    if len(d1) == 5:  # 3D-Faltung: Wan/Qwen-Image-VAE
        return {"rolle": "vae", "familie": {16: "wan21-vae", 48: "wan22-vae"}.get(d1[1], "wan-vae")}
    if kopf.hat("bn.running_mean"):  # FLUX.2-VAE (32 Kanäle, mit Batchnorm)
        return {"rolle": "vae", "familie": "flux2-vae"}
    if _zeilen(kopf, "encoder.conv_out.weight") == 32:
        return {"rolle": "vae", "familie": "flux1-vae"}
    return {"rolle": "vae", "familie": None}


def _hochskalierer(kopf):
    if (kopf.hat_anfang("body.") and kopf.hat("conv_first.weight")) or (
            kopf.hat_anfang("layers.") and kopf.hat("conv_first.weight")):
        return {"rolle": "hochskalierer", "familie": None}
    return None


def _haupt(kopf):
    for regel in HAUPT_REGELN:
        treffer = regel(kopf)
        if treffer:
            return {"rolle": "diffusion", **treffer}
    return None


ROLLEN_REGELN = [_lora, _haupt, _textkodierer, _vae, _hochskalierer]

# GGUF: general.architecture → (rolle, familie); Sprachmodelle (Ollama, llama.cpp) gehören nicht in ComfyUI
GGUF_ARCH = {"flux": ("diffusion", None), "wan": ("diffusion", "wan22-14b"), "qwen_image": ("diffusion", "qwen-image"),
             "ltxv": ("diffusion", "ltx2"), "t5encoder": ("textkodierer", "umt5-xxl")}

# --- Familien: was eine laufende Familie braucht ----------------------------------------------------------------------
# bruecke:  vorlage = vorhandene Workflow-Funktion; datei_param = ob sie eine andere Modelldatei annimmt (model_file);
#           weg = "local" (Auto-Einbinden bzw. WORKFLOWS) oder "labor" (LABOR_WORKFLOWS, auf KI-Kiste über kiste_bau)
# braucht:  Zusatzdateien (Ordner, Kennung aus der Rollen-Erkennung, Name heute, clip_type für CLIPLoader)
# standard: Vorgaben wie in der Brücke (tuning(...)) – das Studio bekommt dieselben (tuningSettings)

FAMILIEN = {
    "flux2-klein": {
        "name": "FLUX.2 Klein", "art": "image", "auto": True,
        "bruecke": {"vorlage": "flux2_klein_workflow", "datei_param": True, "weg": "local"},
        "braucht": [("text_encoders", "qwen3-4b", "qwen_3_4b.safetensors", "flux2"),
                    ("vae", "flux2-vae", "flux2-vae.safetensors", None)],
        "standard": {"steps": [2, 12, 4, 1], "cfg": [1, 2, 1, 0.5], "samplers": ["euler", "res_multistep"]},
        "aufloesungen": ["1 MP", "2 MP", "4 MP"], "referenzen": 4, "sprache": None, "puffer_gb": 3,
        "achtung": "Die Brücke erkennt FLUX.2 Klein am Dateinamen: Er muss mit „flux-2“ beginnen, sonst nimmt "
                   "flux2_klein_workflow den Textkodierer von FLUX 3 Klein.",
        # nicht destilliert: viele Schritte und echtes CFG (Vorlage von Black Forest Labs: ~50 Schritte, CFG ~4)
        "varianten": {"base": {"standard": {"steps": [20, 60, 50, 1], "cfg": [2, 6, 4, 0.5],
                                            "samplers": ["euler", "res_multistep"]}, "puffer_gb": 4}},
    },
    "flux3-klein": {
        "name": "FLUX 3 Klein", "art": "image", "auto": False,
        "bruecke": {"vorlage": "flux2_klein_workflow", "datei_param": True, "weg": "local"},
        "braucht": [("text_encoders", "qwen3vl-4b", "qwen3vl_4b_int8_convrot.safetensors", "flux3"),
                    ("vae", "flux2-vae", "flux2-vae.safetensors", None)],
        "standard": {"steps": [8, 24, 16, 2], "cfg": [1, 2, 1, 0.5], "samplers": ["euler", "res_multistep", "dpmpp_2m"]},
        "aufloesungen": ["1 MP", "2 MP", "4 MP"], "referenzen": 4, "sprache": None, "puffer_gb": 3,
        "achtung": "AUTO_FAMILIES kennt FLUX 3 nicht als eigene Familie (detect_family erkennt nur FLUX.2-Köpfe).",
    },
    "flux2-dev": {
        "name": "FLUX.2 dev", "art": "image", "auto": False,
        "bruecke": {"vorlage": "flux2_dev_workflow", "datei_param": False, "weg": "labor"},
        "braucht": [("text_encoders", "mistral3-small", "mistral_3_small_flux2_fp8.safetensors", "flux2"),
                    ("vae", "flux2-vae", "flux2-vae.safetensors", None)],
        "standard": {"steps": [16, 50, 28, 1], "cfg": [1.5, 6, 4, 0.5], "samplers": ["euler", "res_multistep"]},
        "aufloesungen": ["1 MP", "2 MP", "4 MP"], "referenzen": 4, "sprache": None, "puffer_gb": 3,
    },
    "zimage": {
        "name": "Z-Image", "art": "image", "auto": True,
        "bruecke": {"vorlage": "zimage_workflow", "datei_param": True, "weg": "local"},
        "braucht": [("text_encoders", "qwen3-4b", "qwen_3_4b.safetensors", "lumina2"),
                    ("vae", "flux1-vae", "ae.safetensors", None)],
        "standard": {"steps": [4, 16, 8, 1], "cfg": [1, 2.5, 1, 0.5], "samplers": ["res_multistep", "euler"],
                     "schedulers": ["simple", "beta", "normal"], "shift": [1, 6, 3, 0.5]},
        "aufloesungen": ["1 MP", "2 MP"], "referenzen": 0, "sprache": None, "puffer_gb": 2,
    },
    "krea2": {
        "name": "Krea 2", "art": "image", "auto": True,
        "bruecke": {"vorlage": "krea2_workflow", "datei_param": True, "weg": "local"},
        "braucht": [("text_encoders", "qwen3vl-4b", "qwen3vl_4b_fp8_scaled.safetensors", "krea2"),
                    ("vae", "wan21-vae", "qwen_image_vae.safetensors", None)],
        "standard": {"steps": [4, 16, 8, 1], "samplers": ["euler", "res_multistep"],
                     "schedulers": ["simple", "beta", "normal"]},
        "aufloesungen": ["1 MP", "2 MP"], "referenzen": 0, "sprache": None, "puffer_gb": 2,
    },
    "qwen-image": {
        "name": "Qwen-Image", "art": "image", "auto": False,
        "bruecke": {"vorlage": "qwen_image_workflow", "datei_param": False, "weg": "labor"},
        "braucht": [("text_encoders", "qwen25vl-7b", "qwen_2.5_vl_7b_fp8_scaled.safetensors", "qwen_image"),
                    ("vae", "wan21-vae", "qwen_image_vae.safetensors", None)],
        "standard": {}, "aufloesungen": ["1 MP", "2 MP"], "referenzen": 0, "sprache": None, "puffer_gb": 3,
        "achtung": "Qwen-Image läuft heute mit dem 4-Schritt-Lightning-LoRA (feste 4 Schritte). Eine Edit-Datei gehört "
                   "zu den Bearbeiten-Werkzeugen (qwen_edit_workflow), nicht zu „Bild erzeugen“.",
    },
    "wan22-5b": {
        "name": "Wan 2.2 5B", "art": "video", "auto": True,
        "bruecke": {"vorlage": "wan_workflow", "datei_param": True, "weg": "local"},
        "braucht": [("text_encoders", "umt5-xxl", "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "wan"),
                    ("vae", "wan22-vae", "wan2.2_vae.safetensors", None)],
        "standard": {}, "aufloesungen": ["480p", "720p"], "referenzen": 0, "sprache": None, "puffer_gb": 4,
    },
    "wan22-14b": {
        "name": "Wan 2.2 14B", "art": "video", "auto": False,
        "bruecke": {"vorlage": "wan14b_workflow", "datei_param": False, "weg": "labor"},
        "braucht": [("text_encoders", "umt5-xxl", "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "wan"),
                    ("vae", "wan21-vae", "wan_2.1_vae.safetensors", None)],
        "standard": {}, "aufloesungen": ["480p", "720p"], "referenzen": 0, "sprache": None, "puffer_gb": 8,
        "achtung": "Wan 14B hat zwei Hälften (high/low noise): Die Brücke setzt die Namen in wan_files() zusammen. "
                   "Eine neue Datei braucht ihr Gegenstück (…high… ↔ …low…).",
    },
    "ltx2": {
        "name": "LTX", "art": "video", "auto": False,
        "bruecke": {"vorlage": "ltx25_workflow", "datei_param": False, "weg": "labor"},
        "braucht": [("text_encoders", "gemma4-12b", "gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors",
                     "ltxv"),
                    ("vae", "ltx2-video-vae", "ltx-2.5-video-vae-bf16.safetensors", None),
                    ("vae", "ltx2-audio-vae", "ltx-2.5-audio-vae-bf16.safetensors", None)],
        "standard": {}, "aufloesungen": ["480p", "720p", "1080p"], "referenzen": 0, "sprache": None, "puffer_gb": 8,
    },
    "minimax-h3": {
        "name": "MiniMax H3 Image", "art": "image", "auto": False,
        "bruecke": {"vorlage": None, "datei_param": False, "weg": "labor"},
        "braucht": [("text_encoders", "qwen3vl-32b-minimax", "qwen3vl_32b_minimax_h3_int8_convrot.safetensors", None),
                    ("vae", "minimax-h3-vae", "minimax_h3_image_vae_fp16.safetensors", None)],
        "standard": {"steps": [4, 12, 6, 1]}, "aufloesungen": ["4 MP"], "referenzen": 0, "sprache": None,
        "puffer_gb": 8,
        "achtung": "MiniMax H3 gibt es nur in der Portfolio-Automatik (kiste/portfolio-auto/minimax.py, eigener "
                   "Prozess je Bild) – in der Brücke fehlt ein Workflow. Beim Laden ~42 GB VRAM.",
    },
    "seedvr2": {
        "name": "SeedVR2", "art": "werkzeug", "auto": False,
        "bruecke": {"vorlage": "seedvr2_workflow", "datei_param": False, "weg": "local"},
        "braucht": [("vae", "seedvr2-vae", "seedvr2_ema_vae_fp16.safetensors", None)],
        "standard": {}, "aufloesungen": [], "referenzen": 0, "sprache": None, "puffer_gb": 8,
        "achtung": "Werkzeug (Hochskalieren): die Brücke wählt die Datei aus SEEDVR2_MODELS (erste vorhandene).",
    },
}

# Genauigkeit aus dem Kopf → Hinweis zur Geschwindigkeit auf der W7900 (ComfyUI-Protokoll auf kiste, 29.11.2026:
# native ops w6a8_int8, int8_tensorwise, asym_w4a8_int8, convrot_w4a4 – emulated float8_e4m3fn, nvfp4, float8_e5m2)
FORMAT_HINWEIS = {
    "int8": "int8 – rechnet auf der W7900 nativ (schnell)",
    "fp8": "fp8 – wird auf der W7900 nur nachgebildet (langsamer als int8; spart nur Speicher)",
    "bf16": "bf16 – nativ, aber doppelt so groß wie int8",
    "fp16": "fp16 – nativ, doppelt so groß wie int8",
    "fp32": "fp32 – sehr groß; für Hauptmodelle unüblich",
    "gguf": "GGUF – braucht ComfyUI-GGUF (fehlt auf kiste); Entpacken kostet Zeit, auf 48 GB kein Gewinn",
}

# Katalog-Eintrag, dessen Einstellungen eine neue Datei derselben Familie übernimmt (studio/generation/catalog/models)
KATALOG_BASIS = {
    "flux2-klein": "local-flux2-klein-4b", "flux3-klein": "local-flux2-klein-4b", "flux2-dev": "labor-flux2-dev",
    "zimage": "local-z-image-turbo", "krea2": "local-krea-2", "qwen-image": "labor-qwen-image-2512",
    "wan22-5b": "local-wan-2.2-5b", "wan22-14b": "labor-wan-2.2-14b", "ltx2": "labor-ltx-2.5",
}
