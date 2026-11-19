"""Startet musubi-tuners FLUX.2-Training in diesem Prozess (statt über `accelerate launch`), damit vorher eine
Obergrenze für den Grafikspeicher gesetzt werden kann: Ohne sie nimmt PyTorch beim Laden fast die ganze Karte
(Probelauf 18.11.2026: 16,7 von 17,2 GB), und für Bildschirm und Desktop bleibt nichts.

    KI_VRAM_ANTEIL=0.85 venv/bin/python -I musubi_lauf.py <Argumente von flux_2_train_network.py>
"""
import atexit
import os
import runpy
import sys

import torch

if torch.cuda.is_available():
    anteil = min(max(float(os.environ.get("KI_VRAM_ANTEIL") or 0.85), 0.3), 0.95)
    torch.cuda.set_per_process_memory_fraction(anteil, 0)


def spitze():
    """Für die Brücke/das Protokoll: wie viel Grafikspeicher PyTorch höchstens belegt hat (Messung je Abschnitt)."""
    if torch.cuda.is_available():
        print(f"VRAM_SPITZE {torch.cuda.max_memory_reserved(0) / 2**30:.2f} GiB "
              f"(Grenze {torch.cuda.get_device_properties(0).total_memory * anteil / 2**30:.2f} GiB)", flush=True)


atexit.register(spitze)
sys.argv = ["flux_2_train_network"] + sys.argv[1:]
runpy.run_module("musubi_tuner.flux_2_train_network", run_name="__main__", alter_sys=True)
