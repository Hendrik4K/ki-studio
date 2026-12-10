#!/usr/bin/env python3
"""Tests für lizenz_fahne.py (rote Fahne) – nur mit Testdaten in einem Temp-Ordner: python3 -I test_lizenz_fahne.py"""
import importlib.util
import json
import os
import sys
import tempfile
import unittest

HIER = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("lizenz_fahne", os.path.join(HIER, "lizenz_fahne.py"))
lf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lf)


class Liste(unittest.TestCase):
    def test_vier_modelle_mit_pflichtfeldern(self):
        kennungen = {e["kennung"] for e in lf.modelle()}
        self.assertEqual(kennungen, {"minimax-h3-video", "minimax-h3-image", "qwen-image-2.1", "4x-ultrasharp-v2"})
        for e in lf.modelle():
            for feld in ("name", "grund", "regionen", "bedingung", "quelle", "studio_modelle", "dateien"):
                self.assertIn(feld, e)

    def test_studio_modelle_gibt_es_im_katalog(self):
        katalog = ""
        for name in ("local-images.ts", "local-wan.ts"):
            with open(os.path.join(HIER, "studio", "generation", "catalog", "models", name), encoding="utf-8") as fh:
                katalog += fh.read()
        for e in lf.modelle():
            for modell in e["studio_modelle"]:
                kern = modell.split("~")[0].replace("local-tool-", "").replace("labor-tool-", "")
                self.assertIn(kern.replace("local-", "").replace("labor-", ""), katalog, modell)


class Erkennen(unittest.TestCase):
    def test_modell(self):
        self.assertEqual([e["kennung"] for e in lf.fuer_modell("labor-minimax-h3")], ["minimax-h3-video"])
        self.assertEqual([e["kennung"] for e in lf.fuer_modell("local-tool-hochskalieren")], ["4x-ultrasharp-v2"])
        self.assertEqual(lf.fuer_modell("local-tool-hochskalieren~realesrgan"), [])
        self.assertEqual([e["kennung"] for e in lf.fuer_modell("local-tool-bearbeiten~qwen21")], ["qwen-image-2.1"])
        self.assertEqual(lf.fuer_modell("local-flux2-klein-4b"), [])

    def test_workflow(self):
        wf = {"1": {"class_type": "UpscaleModelLoader", "inputs": {"model_name": "4x-UltraSharpV2.safetensors"}},
              "2": {"class_type": "UNETLoader", "inputs": {"unet_name": "qwen_image_2.1_turbo_int8_convrot.safetensors"}}}
        self.assertEqual({e["kennung"] for e in lf.fuer_workflow(wf)}, {"4x-ultrasharp-v2", "qwen-image-2.1"})
        self.assertEqual(lf.fuer_workflow({"1": {"inputs": {"unet_name": "flux-2-klein-4b.safetensors"}}}), [])

    def test_fahnen_text(self):
        text = lf.fahnen_text(lf.fuer_modell("local-qwen-image-2.1"))
        self.assertTrue(text.startswith("Nicht weitergeben/veröffentlichen – Lizenz: nur Forschung"), text)

    def test_weitergabe_ordner(self):
        self.assertTrue(lf.ist_weitergabe_ordner("~/ki-studio/Ergebnisse/Praktikum/Portfolio-Material"))
        self.assertTrue(lf.ist_weitergabe_ordner("/home/x/Ergebnisse/KI-Websites/meine-seite/img"))
        self.assertTrue(lf.ist_weitergabe_ordner("/home/x/Hochschule/Abgabe"))
        self.assertFalse(lf.ist_weitergabe_ordner("/home/x/ki-studio/Ergebnisse/KI-Bilder"))


class Dateien(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.ordner = self.tmp.name

    def tearDown(self):
        self.tmp.cleanup()

    def png(self, name, ki=None):
        from PIL import Image, PngImagePlugin
        info = PngImagePlugin.PngInfo()
        if ki is not None:
            info.add_text("KI-Studio", json.dumps(ki))
        pfad = os.path.join(self.ordner, name)
        Image.new("RGB", (4, 4)).save(pfad, pnginfo=info)
        return pfad

    def test_metadaten_name_und_ohne(self):
        markiert = self.png("a.png", {"Lizenz-Fahne": lf.markierung(lf.fuer_modell("labor-minimax-h3"))})
        frei = self.png("b.png", {"KI-Modelle": ["FLUX.2 Klein 4B"]})
        nach_name = self.png("minimax_h3_00001_.png")
        self.assertEqual(lf.fuer_datei(markiert)[1], "Metadaten (Lizenz-Fahne)")
        self.assertEqual(lf.fuer_datei(frei), ([], ""))
        self.assertEqual(lf.fuer_datei(nach_name)[1], "Datei- oder Ordnername")

    def test_kopieren_laesst_markierte_aus(self):
        self.png("ok.png", {})
        self.png("x.png", {"Lizenz-Fahne": lf.markierung(lf.fuer_modell("local-qwen-image-2.1"))})
        ziel = os.path.join(self.ordner, "Praktikum")
        kopiert, aus = lf.kopieren([os.path.join(self.ordner, "ok.png"), os.path.join(self.ordner, "x.png")], ziel)
        self.assertEqual((kopiert, aus), (1, 1))
        self.assertEqual(sorted(os.listdir(ziel)), ["ok.png"])


if __name__ == "__main__":
    sys.exit(unittest.main(verbosity=1))
