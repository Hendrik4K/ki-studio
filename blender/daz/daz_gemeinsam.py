"""Gemeinsame Helfer für die DAZ-Skripte des KI-Studios (laufen in Blender, eigener Prozess).

Die DAZ-Inhalte (Hendriks Käufe) liegen in ~/ki-studio/Bibliothek/DAZ/ – nie im Git, nie hochladen.
Importiert wird mit dem Blender-Zusatz „DAZ Importer“ von Diffeomorphic (GPL, als Blender-Erweiterung
installiert, nicht Teil dieses Projekts).

Alles hier ist Prozessorarbeit. Gerendert wird mit Cycles auf dem Prozessor, die Grafikkarte nur über die
Warteschlange der Brücke (GPU-Regel vom 18.11.2026).
"""
import gzip
import json
import os
import time

import bpy

BIBLIOTHEK = os.path.expanduser("~/ki-studio/Bibliothek/DAZ")
INHALT = os.path.join(BIBLIOTHEK, "Inhalte")
BLEND_ORDNER = os.path.join(BIBLIOTHEK, "Blender")
IMPORTER = "bl_ext.user_default.import_daz"

_start = time.time()


def log(*teile):
    print("[daz %.1fs]" % (time.time() - _start), *teile, flush=True)


def argumente():
    import sys
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def importer():
    """Prüft, ob der DAZ Importer aktiv ist, und gibt seine Module zurück."""
    if IMPORTER not in bpy.context.preferences.addons:
        bpy.ops.preferences.addon_enable(module=IMPORTER)
    import importlib
    return (importlib.import_module(IMPORTER + ".settings"), importlib.import_module(IMPORTER + ".api"),
            importlib.import_module(IMPORTER + ".morphing"))


def aktiv(ob, auch=()):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    for o in auch:
        o.select_set(True)


def duf_laden(pfad):
    with open(pfad, "rb") as fh:
        roh = fh.read()
    if roh[:2] == b"\x1f\x8b":
        roh = gzip.decompress(roh)
    return json.loads(roh.decode("utf-8-sig"))


def pfad_in_bibliothek(rel):
    """Relativer DAZ-Pfad („People/…“ oder „/data/…“) → echter Pfad, ohne Rücksicht auf Groß-/Kleinschreibung."""
    from urllib.parse import unquote
    pfad = INHALT
    for teil in [t for t in unquote(rel).replace("\\", "/").split("/") if t]:
        try:
            eintraege = {e.lower(): e for e in os.listdir(pfad)}
        except OSError:
            return None
        echt = eintraege.get(teil.lower())
        if echt is None:
            return None
        pfad = os.path.join(pfad, echt)
    return pfad if os.path.exists(pfad) else None


def cycles_einrichten(scene, samples=64, gpu=False):
    """Cycles; standardmäßig Prozessor. GPU nur, wenn der Auftrag aus der Warteschlange der Brücke kommt."""
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    if gpu:
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = "HIP"
            prefs.get_devices()
            cpus = {d.name for d in prefs.devices if d.type == "CPU"}
            karten = [d for d in prefs.devices if d.type == "HIP" and d.name not in cpus]
            for d in prefs.devices:
                d.use = d in karten
            if karten:
                scene.cycles.device = "GPU"
        except Exception as fehler:  # noqa: BLE001 – dann eben der Prozessor
            log("HIP nicht nutzbar:", fehler)
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 8
    scene.cycles.transparent_max_bounces = 32
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        log("AgX fehlt – Blender ohne lesbare OCIO-Konfiguration gestartet (OCIO=… setzen)")
    return scene.cycles.device
