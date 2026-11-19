"""ComfyUIs FLUX.2-VAE (Diffusers-Schlüsselnamen) für musubi-tuner umbenennen (Original-Schlüsselnamen wie BFLs
ae.safetensors). Die Gewichte bleiben gleich, nur Namen und bei der Aufmerksamkeit die Form (Linear → 1×1-Faltung).
Aufruf: venv/bin/python -I werkzeuge/vae_umbenennen.py <ComfyUI-VAE> <Ziel>"""
import sys

sys.path.insert(0, "/home/hendrik/ki-studio/ComfyUI")
from comfy.diffusers_convert import convert_vae_state_dict  # noqa: E402
from safetensors.torch import load_file, save_file  # noqa: E402

quelle, ziel = sys.argv[1], sys.argv[2]
sd = load_file(quelle)
neu = convert_vae_state_dict(sd)
for alt, name in (("quant_conv.", "encoder.quant_conv."), ("post_quant_conv.", "decoder.post_quant_conv.")):
    for k in [k for k in neu if k.startswith(alt)]:
        neu[name + k[len(alt):]] = neu.pop(k)
save_file({k: v.contiguous() for k, v in neu.items()}, ziel)
print(len(neu), "Schlüssel nach", ziel)
