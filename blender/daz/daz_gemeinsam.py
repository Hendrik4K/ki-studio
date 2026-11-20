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


# --- gespiegelte Posen (Hendrik 19.11.2026): jede Pose auch als rechte Seite, auch ohne eigene Spiegel-Datei
SPIEGEL_ZUSATZ = "#gespiegelt"


def pose_teilen(rel):
    """„…/Pose.duf#gespiegelt“ → („…/Pose.duf“, True): die rechte Seite einer Pose, die keine eigene Spiegel-Datei
    hat (alle Grundposen). Sonst (rel, False)."""
    if isinstance(rel, str) and rel.endswith(SPIEGEL_ZUSATZ):
        return rel[: -len(SPIEGEL_ZUSATZ)], True
    return rel, False


def _spiegel_partner(name, namen):
    """l_thigh ↔ r_thigh (Genesis 9), lThighBend ↔ rThighBend (Genesis 8); Knochen der Mitte bleiben."""
    if name[:2] in ("l_", "r_"):
        neu = ("r_" if name[0] == "l" else "l_") + name[2:]
        return neu if neu in namen else name
    if len(name) > 1 and name[0] in "lr" and name[1].isupper():
        neu = ("r" if name[0] == "l" else "l") + name[1:]
        return neu if neu in namen else name
    return name


def pose_spiegeln(rig):
    """Spiegelt die Pose der Figur links ↔ rechts: Jeder Knochen bekommt die gespiegelte Bewegung seines Partners
    (Knochen der Mitte ihre eigene). Gerechnet im Raum des Skeletts, darum egal, wie die Achsen der einzelnen
    Knochen liegen – nur die Grundhaltung muss symmetrisch sein (bei DAZ-Figuren ist sie das)."""
    from mathutils import Matrix
    S = Matrix.Diagonal((-1.0, 1.0, 1.0, 1.0))  # Spiegel an der Mitte der Figur (x = 0 im Skelett)
    knochen = rig.pose.bones
    namen = {k.name for k in knochen}
    jetzt = {k.name: k.matrix.copy() for k in knochen}
    ruhe = {k.name: k.bone.matrix_local.copy() for k in knochen}
    # wo jeder Knochen hin soll: die Bewegung des Partners (jetzt · ruhe⁻¹), gespiegelt, auf die eigene Ruhelage
    ziel = {}
    for k in knochen:
        q = _spiegel_partner(k.name, namen)
        ziel[k.name] = S @ jetzt[q] @ ruhe[q].inverted() @ S @ ruhe[k.name]
    # daraus die eigene Drehung/Verschiebung jedes Knochens gegenüber seinem Eltern-Knochen
    for k in knochen:
        if k.parent:
            p = k.parent.name
            k.matrix_basis = (ruhe[p].inverted() @ ruhe[k.name]).inverted() @ ziel[p].inverted() @ ziel[k.name]
        else:
            k.matrix_basis = ruhe[k.name].inverted() @ ziel[k.name]
