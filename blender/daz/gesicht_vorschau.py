"""Gesichts-Vorschau für den Bereich „Aussehen“ im Kleiderschrank (Hendrik 20.11.2026).

Ein kleines Porträt (Kopf und Schultern, ohne Haare) einer schon gebauten DAZ-Figur ohne eigenes Aussehen – darauf kommt
die Wahl aus dem Studio, nur für dieses Bild (die .blend wird nie gespeichert):
  augen, brauen (sonst wie die Haarfarbe), grundierung, rouge, lidschatten, lippen, makeup, lidstrich (auch "#rrggbb"),
  kopf (Kopf-Mischung).
Der Körper (Größe, Proportionen) und der Nagellack sind im Porträt nicht zu sehen und bleiben weg.

Klares, ruhiges Porträtlicht (großes weiches Hauptlicht schräg von vorn, Aufheller, Kantenlicht), neutral grauer
Hintergrund, damit man sieht, was sich am Gesicht ändert.

Aufruf (nur Prozessor; das Studio startet es mit nice -n 19, immer nur eines gleichzeitig):
  OCIO=~/ki-studio/kleidung3d/ocio/config.ocio blender --background <figur.blend> --threads 4 \
      --python ~/ki-studio/blender/daz/gesicht_vorschau.py -- auftrag.json ausgabe.png [groesse=384] [samples=24]

auftrag.json: {"augen": "01"…, "brauen": id, "haarfarbe": "blond"…, "lippen": id, "makeup": id, "lidstrich": id,
               "kopf": {"kat": 0…1, …}}
Die Grafikkarte wird nie benutzt.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import daz_materialien  # noqa: E402
from daz_gemeinsam import (argumente, augen_setzen, aussehen_eintrag, cycles_einrichten, formen_einbacken,  # noqa: E402
                           formen_werte, importer, log, pfad_in_bibliothek, schminke_schichten,
                           schminke_setzen)

# wie daz_auftrag.py: Brauen „wie Haar“
BRAUEN = "People/Genesis 9/Anatomy/Daz Originals/Base Anatomy/Eyebrows Card/Materials/G9 Eyebrows Color %s.duf"
BRAUEN_FARBE = {"blond": "Blond", "hellblond": "Blond", "dunkelblond": "Brown", "braun": "Brown", "schwarz": "Black",
                "rot": "Red", "grau": "Grey"}

importer()
args = argumente()
with open(args[0], encoding="utf-8") as fh:
    WAHL = json.load(fh)
AUSGABE = args[1]
OPT = dict(a.split("=", 1) for a in args[2:] if "=" in a)
GROESSE = max(96, min(768, int(OPT.get("groesse", 384))))
scene = bpy.context.scene

rig = next((o for o in scene.objects if o.type == "ARMATURE" and "ki_studio_koerper" in o), None) or next(
    o for o in scene.objects if o.type == "ARMATURE")
body = scene.objects.get(rig.get("ki_studio_koerper", "")) or max(
    (o for o in scene.objects if o.type == "MESH" and o.parent == rig), key=lambda o: len(o.data.vertices))

# --- die Wahl auf die Figur (nur für dieses Bild) ---
kopf_wahl = {k: float(v) for k, v in (WAHL.get("kopf") or {}).items() if isinstance(v, (int, float)) and v}
if kopf_wahl:
    werte, _ = formen_werte(kopf_wahl, None)
    if werte:
        formen_einbacken(rig, body, werte, 1.0, log=log)

brauen = aussehen_eintrag("brauen", WAHL.get("brauen"))
brauen_preset = pfad_in_bibliothek(brauen["preset"]) if brauen else None
if not brauen_preset and BRAUEN_FARBE.get(WAHL.get("haarfarbe", "")):
    brauen_preset = pfad_in_bibliothek(BRAUEN % BRAUEN_FARBE[WAHL["haarfarbe"]])
if brauen_preset:
    ziele = [o for o in scene.objects if o.type == "MESH" and "Eyebrows" in o.name]
    daz_materialien.leere_reparieren(ziele, [brauen_preset], {"Eyebrows_Primary": brauen_preset,
                                                             "Eyebrows_Secondary": brauen_preset}, log=log)
    log("Brauen:", os.path.basename(brauen_preset), "auf", [o.name for o in ziele])

if WAHL.get("augen"):
    try:
        log("Augenfarbe", WAHL["augen"], ":", augen_setzen(rig, WAHL["augen"]))
    except ValueError:
        log("Augenfarbe ungültig:", WAHL["augen"])

schichten = schminke_schichten(WAHL)  # 22.11.2026: Grundierung, Rouge, Lidschatten, (Set), Lippen, Lidstrich
if schichten:
    log("Make-up:", schminke_setzen(rig, body, schichten))

bpy.context.view_layer.update()

# --- Porträt: Kamera, Licht, Hintergrund ---
for ob in list(scene.objects):  # Lichter und Kameras aus der Figur-Datei stören das Porträtlicht
    if ob.type in ("LIGHT", "CAMERA"):
        bpy.data.objects.remove(ob)
# Haare aus: sie verdecken Brauen und Lidstrich, und ohne sie ist das Bild in einem Viertel der Zeit fertig
for ob in scene.objects:
    if ob.type == "CURVES" or (ob.type == "MESH" and ob != body and "hair" in ob.name.lower()):
        ob.hide_render = True

pb = rig.pose.bones
kopf = rig.matrix_world @ pb["head"].head
augen_pos = [rig.matrix_world @ pb[n].head for n in ("l_eye", "r_eye") if n in pb]
blick_punkt = (sum(augen_pos, Vector()) / len(augen_pos)) if augen_pos else kopf + Vector((0, 0, 0.09))
# Ausschnitt: Stirn bis Kinn mit etwas Luft, die Augen im oberen Drittel
ziel = bpy.data.objects.new("Porträt Ziel", None)
scene.collection.objects.link(ziel)
ziel.location = blick_punkt + Vector((0, 0, -0.045))

cd = bpy.data.cameras.new("Porträt")
cd.lens, cd.sensor_width, cd.clip_start = 85, 36, 0.05
kam = bpy.data.objects.new("Porträt", cd)
scene.collection.objects.link(kam)
abstand, wink = 0.8, math.radians(8)
kam.location = (ziel.location.x - abstand * math.sin(wink), ziel.location.y - abstand * math.cos(wink),
                ziel.location.z + 0.03)
c = kam.constraints.new("TRACK_TO")
c.target, c.track_axis, c.up_axis = ziel, "TRACK_NEGATIVE_Z", "UP_Y"
scene.camera = kam


def flaechenlicht(name, versatz, energie, groesse, farbe=(1, 1, 1)):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = "RECTANGLE"
    ld.size, ld.size_y = groesse
    ld.energy, ld.color = energie, farbe
    ob = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(ob)
    ob.location = ziel.location + Vector(versatz)
    t = ob.constraints.new("TRACK_TO")
    t.target, t.track_axis, t.up_axis = ziel, "TRACK_NEGATIVE_Z", "UP_Y"
    return ob


# Klassisches Porträtlicht: Hauptlicht groß und weich, 40° links, leicht von oben; Aufheller rechts, halb so hell;
# Kante von hinten oben trennt Haar und Schultern vom Hintergrund
flaechenlicht("Hauptlicht", (-0.95, -1.05, 0.55), 95, (0.9, 0.9), (1.0, 0.97, 0.94))
flaechenlicht("Aufheller", (1.15, -0.9, 0.1), 32, (1.2, 1.2), (0.95, 0.97, 1.0))
flaechenlicht("Kante", (0.6, 0.9, 0.75), 55, (0.4, 0.9), (1.0, 0.98, 0.95))

welt = scene.world or bpy.data.worlds.new("Welt")
scene.world = welt
if not welt.node_tree:
    welt.use_nodes = True
hg = welt.node_tree.nodes.get("Background")
if hg:
    hg.inputs["Color"].default_value = (0.11, 0.11, 0.115, 1)
    hg.inputs["Strength"].default_value = 1.0

# Augen schauen in die Kamera
for name in ("l_eye", "r_eye"):
    if name in pb:
        t = pb[name].constraints.new("DAMPED_TRACK")
        t.target, t.track_axis, t.influence = kam, "TRACK_Y", 0.85

cycles_einrichten(scene, samples=int(OPT.get("samples", 24)), gpu=False)  # immer der Prozessor
scene.cycles.transparent_max_bounces = 128
scene.cycles.max_bounces = 6
scene.render.use_simplify = True
scene.render.simplify_child_particles_render = 0.5
scene.cycles.texture_limit_render = "2048"
scene.render.resolution_x = scene.render.resolution_y = GROESSE
scene.render.resolution_percentage = 100
scene.render.film_transparent = False
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 88
scene.render.image_settings.color_mode = "RGB"
scene.render.filepath = AUSGABE
log("Rendere Gesicht", GROESSE, "px,", scene.cycles.samples, "Samples (Prozessor) …")
bpy.ops.render.render(write_still=True)
log("Fertig:", AUSGABE)
