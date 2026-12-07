#!/usr/bin/env python3
"""Tests für das Einbinde-Werkzeug – nur mit winzigen, selbst gebauten Dateiköpfen (keine echten Modelle, keine GPU).

  python3 -I modell-einbinden/test_einbinden.py
"""
import json
import os
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import einbinden as e  # noqa: E402


def safetensors(pfad, tensoren, meta=None):
    """Nur der Kopf und so viele Null-Bytes, wie die Tensoren bräuchten, wäre zu groß – der Kopf reicht dem Werkzeug."""
    kopf, versatz = {}, 0
    for name, (dtype, form) in tensoren.items():
        kopf[name] = {"dtype": dtype, "shape": form, "data_offsets": [versatz, versatz]}
    if meta:
        kopf["__metadata__"] = meta
    roh = json.dumps(kopf).encode()
    os.makedirs(os.path.dirname(pfad), exist_ok=True)
    with open(pfad, "wb") as fh:
        fh.write(struct.pack("<Q", len(roh)) + roh)
    return pfad


def gguf(pfad, arch, tensoren):
    def text(s):
        b = s.encode()
        return struct.pack("<Q", len(b)) + b
    kv = [("general.architecture", 8, text(arch)), ("general.name", 8, text("Test")),
          ("general.file_type", 4, struct.pack("<I", 8))]
    roh = b"GGUF" + struct.pack("<IQQ", 3, len(tensoren), len(kv))
    for schluessel, typ, wert in kv:
        roh += text(schluessel) + struct.pack("<I", typ) + wert
    for name, (typ, form) in tensoren.items():
        dims = list(reversed(form))  # GGUF zählt die innerste Achse zuerst
        roh += text(name) + struct.pack("<I", len(dims)) + struct.pack(f"<{len(dims)}Q", *dims) + struct.pack(
            "<IQ", typ, 0)
    os.makedirs(os.path.dirname(pfad), exist_ok=True)
    with open(pfad, "wb") as fh:
        fh.write(roh)
    return pfad


WAN_I2V = {"patch_embedding.weight": ("F32", [5120, 36, 1, 2, 2]), "blocks.0.self_attn.q.weight": ("I8", [5120, 5120]),
           "blocks.0.self_attn.q.weight_scale": ("F32", [1]), "head.head.weight": ("BF16", [64, 5120])}
WAN_T2V = {"patch_embedding.weight": ("F16", [5120, 16, 1, 2, 2]),
           "blocks.0.self_attn.q.weight": ("F8_E4M3", [5120, 5120]), "blocks.0.self_attn.q.scale_weight": ("F32", [1])}
KLEIN = {"double_stream_modulation_img.lin.weight": ("BF16", [18432, 3072]), "txt_in.weight": ("BF16", [3072, 7680]),
         "img_in.weight": ("BF16", [3072, 128]), "double_blocks.0.img_attn.qkv.weight": ("F8_E4M3", [9216, 3072]),
         "single_blocks.0.linear1.weight": ("F8_E4M3", [27648, 3072])}
DEV = {**KLEIN, "txt_in.weight": ("BF16", [6144, 15360])}
QWEN3_4B = {"model.embed_tokens.weight": ("BF16", [151936, 2560]),
            "model.layers.0.mlp.down_proj.weight": ("BF16", [2560, 9728])}
UMT5 = {"encoder.block.0.layer.0.SelfAttention.q.weight": ("F8_E4M3", [4096, 4096]), "shared.weight": ("F16", [256384, 4096])}
FLUX2_VAE = {"decoder.conv_in.weight": ("F32", [512, 32, 3, 3]), "encoder.conv_out.weight": ("F32", [64, 512, 3, 3]),
             "bn.running_mean": ("F32", [128])}
WAN_VAE = {"decoder.conv1.weight": ("BF16", [384, 16, 3, 3, 3]), "encoder.conv1.weight": ("BF16", [96, 3, 3, 3, 3])}
MISTRAL = {"model.embed_tokens.weight": ("BF16", [131072, 5120]), "tekken_model": ("U8", [100])}


class Erkennung(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.m = os.path.join(self.tmp.name, "models")

    def tearDown(self):
        self.tmp.cleanup()

    def datei(self, ordner, name, tensoren, meta=None):
        return safetensors(os.path.join(self.m, ordner, name), tensoren, meta)

    def test_wan_varianten_und_format(self):
        k = e.lies(self.datei("diffusion_models", "a.safetensors", WAN_I2V))
        self.assertEqual(e.erkennen(k)["familie"], "wan22-14b")
        self.assertEqual(e.erkennen(k)["variante"], "i2v")
        self.assertEqual(e.genauigkeit(k), "int8")
        k = e.lies(self.datei("diffusion_models", "b.safetensors", WAN_T2V))
        self.assertEqual(e.erkennen(k)["variante"], "t2v")
        self.assertEqual(e.genauigkeit(k), "fp8")

    def test_zusatzdateien_und_textkodierer(self):
        self.assertEqual(e.erkennen(e.lies(self.datei("text_encoders", "q.safetensors", QWEN3_4B)))["familie"], "qwen3-4b")
        self.assertEqual(e.erkennen(e.lies(self.datei("text_encoders", "u.safetensors", UMT5)))["familie"], "umt5-xxl")
        self.assertEqual(e.erkennen(e.lies(self.datei("vae", "f.safetensors", FLUX2_VAE)))["familie"], "flux2-vae")
        self.assertEqual(e.erkennen(e.lies(self.datei("vae", "w.safetensors", WAN_VAE)))["familie"], "wan21-vae")

    def test_lora(self):
        k = e.lies(self.datei("loras", "l.safetensors", {
            "diffusion_model.blocks.0.cross_attn.k.lora_down.weight": ("F32", [64, 5120]),
            "diffusion_model.blocks.0.cross_attn.k.lora_up.weight": ("F32", [5120, 64])}))
        self.assertEqual(e.erkennen(k)["rolle"], "lora")
        self.assertEqual(e.erkennen(k)["familie"], "wan")

    def test_unbekannt_mit_fingerabdruck(self):
        k = e.lies(self.datei("diffusion_models", "x.safetensors", {"foo.0.weight": ("BF16", [8, 8])},
                              {"config": '{"_class_name": "NeuesModell"}'}))
        erkannt = e.erkennen(k)
        self.assertEqual(erkannt["rolle"], "unbekannt")
        self.assertIn("NeuesModell", erkannt["hinweis"])
        self.assertIn("foo", erkannt["hinweis"])

    def test_vorschlag_lokal_mit_vorhandenen_zusatzdateien(self):
        self.datei("text_encoders", "qwen_3_4b.safetensors", QWEN3_4B)
        self.datei("vae", "flux2-vae.safetensors", FLUX2_VAE)
        pfad = self.datei("diffusion_models", "flux-2-klein-9b-fp8.safetensors", KLEIN)
        g = e.vorschlag(pfad, self.m, bruecken_text=set())
        self.assertEqual(g["familie"], "flux2-klein")
        self.assertEqual(g["route"], "local/flux-2-klein-9b")
        self.assertFalse(any(z["fehlt"] for z in g["zusatz"]))
        self.assertIn('flux2_klein_workflow(body, model_file="flux-2-klein-9b-fp8.safetensors")', g["bruecke"])
        self.assertIn('"local/flux-2-klein-9b"', g["katalog"])
        self.assertTrue(any("nachgebildet" in w for w in g["warnungen"]))  # fp8 auf der W7900

    def test_vorschlag_labor_ohne_dateiparameter(self):
        self.datei("text_encoders", "mistral_3_small_flux2_fp8.safetensors", MISTRAL)
        pfad = self.datei("diffusion_models", "flux2_dev_int8.safetensors", DEV)
        g = e.vorschlag(pfad, self.m, bruecken_text=set())
        self.assertEqual(g["familie"], "flux2-dev")
        self.assertTrue(g["route"].startswith("labor/"))
        self.assertIn("LABOR_WORKFLOWS", g["bruecke"])
        self.assertIn("KISTE_BEDARF_GB", g["bruecke"])
        self.assertTrue(any("model_file=None" in s for s in g["schritte"]))
        self.assertTrue(any("flux2-vae" in w for w in g["warnungen"]))  # VAE fehlt im Testordner

    def test_basis_variante_bekommt_eigene_vorgaben(self):
        pfad = self.datei("diffusion_models", "flux-2-klein-base-4b.safetensors", KLEIN)
        g = e.vorschlag(pfad, self.m, bruecken_text=set())
        self.assertEqual(g["variante"], "base")
        self.assertIn("[20, 60, 50, 1]", g["katalog"])

    def test_falscher_ordner_und_schon_bekannt(self):
        pfad = self.datei("checkpoints", "wan.safetensors", WAN_I2V)
        g = e.vorschlag(pfad, self.m, bruecken_text={"wan.safetensors"})
        self.assertTrue(any("diffusion_models" in w for w in g["warnungen"]))
        self.assertTrue(any("schon" in w for w in g["warnungen"]))

    def test_gguf_diffusion_und_sprachmodell(self):
        # GGUF-Typ 8 = Q8_0; die Erkennung nutzt dieselben Tensor-Namen wie bei safetensors
        pfad = gguf(os.path.join(self.m, "diffusion_models", "wan-q8.gguf"), "wan",
                    {"patch_embedding.weight": (0, [5120, 36, 1, 2, 2]), "blocks.0.self_attn.q.weight": (8, [5120, 5120])})
        k = e.lies(pfad)
        self.assertEqual(k.form("patch_embedding.weight"), [5120, 36, 1, 2, 2])
        self.assertEqual(e.erkennen(k)["variante"], "i2v")
        self.assertEqual(e.genauigkeit(k), "gguf-Q8_0")
        llm = gguf(os.path.join(self.m, "llm", "x.gguf"), "llama", {"token_embd.weight": (8, [32000, 4096])})
        self.assertEqual(e.erkennen(e.lies(llm))["rolle"], "sprachmodell")

    def test_kaputte_datei(self):
        pfad = os.path.join(self.m, "diffusion_models", "kaputt.safetensors")
        os.makedirs(os.path.dirname(pfad))
        with open(pfad, "wb") as fh:
            fh.write(b"\xff" * 16)
        with self.assertRaises(ValueError):
            e.lies(pfad)

    def test_inventur_kennt_zubehoer_ordner(self):
        self.datei("mmaudio", "m.safetensors", FLUX2_VAE)  # sähe aus wie eine VAE – zählt aber zum Ordner
        self.datei("vae", "flux2-vae.safetensors", FLUX2_VAE)
        liste = {x["datei"]: x for x in e.inventur(self.m)}
        self.assertEqual(liste["m.safetensors"]["rolle"], "zubehoer")
        self.assertEqual(liste["flux2-vae.safetensors"]["rolle"], "vae")

    def test_namen(self):
        self.assertEqual(e.slug("ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors"),
                         "ltx-2.5-22b-distilled-transformer")
        self.assertFalse(e.slug("a" * 80 + ".safetensors").endswith("-"))


if __name__ == "__main__":
    unittest.main(verbosity=1)
