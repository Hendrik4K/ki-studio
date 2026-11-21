"""Vorschaubilder für den Nagellack im Kleiderschrank (K4, Hendrik 21.11.2026).

Eine schon gebaute DAZ-Figur, die linke Hand nah (ohne Kleidung und Haare), darauf nacheinander jede Lackfarbe aus
aussehen.json („naegel“) – ein Bild je Farbe im Format 4:5. Die .blend wird nie gespeichert.

Aufruf (nur Prozessor, eines nach dem anderen):
  OCIO=~/ki-studio/kleidung3d/ocio/config.ocio nice -n 19 blender --background <figur.blend> --threads 4 \
      --python ~/ki-studio/blender/daz/nagel_vorschau.py -- <zielordner> [breite=320] [samples=24] [nur=#b0141e,…]

Ergebnis: <zielordner>/nagel-<rrggbb>.jpg (vorhandene Bilder bleiben, außer sie stehen in „nur“).
Die Grafikkarte wird nie benutzt.
"""
import json
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from daz_gemeinsam import argumente, cycles_einrichten, importer, log, naegel_hex, naegel_setzen  # noqa: E402

importer()
args = argumente()
ZIEL = os.path.abspath(args[0])
OPT = dict(a.split("=", 1) for a in args[1:] if "=" in a)
BREITE = max(160, min(640, int(OPT.get("breite", 320))))
NUR = {naegel_hex(x) for x in OPT.get("nur", "").split(",") if naegel_hex(x)}
scene = bpy.context.scene

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "aussehen.json"), encoding="utf-8") as fh:
    LACKE = [naegel_hex(e.get("id")) for e in json.load(fh).get("naegel", [])]
LACKE = [h for h in LACKE if h]

rig = next((o for o in scene.objects if o.type == "ARMATURE" and "ki_studio_koerper" in o), None) or next(
    o for o in scene.objects if o.type == "ARMATURE")
body = scene.objects.get(rig.get("ki_studio_koerper", "")) or max(
    (o for o in scene.objects if o.type == "MESH" and o.parent == rig), key=lambda o: len(o.data.vertices))

# nur die Hand: Kleidung, Haare, Lichter und Kameras der Figur-Datei weg
for ob in list(scene.objects):
    if ob.type in ("LIGHT", "CAMERA"):
        bpy.data.objects.remove(ob)
for ob in scene.objects:
    if ob.type == "CURVES" or (ob.type == "MESH" and ob != body and (
            "ki_kleidung" in ob or "hair" in ob.name.lower())):
        ob.hide_render = True

pb = rig.pose.bones
mw = rig.matrix_world
hand = mw @ pb["l_hand"].head
spitzen = [mw @ pb[n].tail for n in ("l_mid3", "l_index3", "l_ring3") if n in pb]
spitze = sum(spitzen, Vector()) / len(spitzen) if spitzen else hand + Vector((0, 0, -0.15))
mitte = hand * 0.2 + spitze * 0.8  # die Fingerspitzen mit den Nägeln in der Bildmitte
aussen = Vector((1 if hand.x >= 0 else -1, 0, 0))

ziel = bpy.data.objects.new("Hand Ziel", None)
scene.collection.objects.link(ziel)
ziel.location = mitte

cd = bpy.data.cameras.new("Hand")
cd.lens, cd.sensor_width, cd.clip_start = 85, 36, 0.02
kam = bpy.data.objects.new("Hand", cd)
scene.collection.objects.link(kam)
# schräg von vorn und außen auf den Handrücken, leicht von oben
kam.location = mitte + aussen * 0.2 + Vector((0, -0.17, 0.05))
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
    ob.location = mitte + Vector(versatz)
    t = ob.constraints.new("TRACK_TO")
    t.target, t.track_axis, t.up_axis = ziel, "TRACK_NEGATIVE_Z", "UP_Y"
    return ob


s = aussen.x
flaechenlicht("Hauptlicht", (0.55 * s, -0.75, 0.6), 22, (0.7, 0.7), (1.0, 0.97, 0.94))
flaechenlicht("Aufheller", (-0.2 * s, -0.9, -0.1), 7, (1.0, 1.0), (0.95, 0.97, 1.0))
flaechenlicht("Glanzlicht", (0.9 * s, 0.1, 0.5), 12, (0.25, 0.8))

welt = scene.world or bpy.data.worlds.new("Welt")
scene.world = welt
welt.use_nodes = True
hg = welt.node_tree.nodes.get("Background")
if hg:
    hg.inputs["Color"].default_value = (0.13, 0.13, 0.135, 1)
    hg.inputs["Strength"].default_value = 1.0

cycles_einrichten(scene, samples=int(OPT.get("samples", 24)), gpu=False)  # immer der Prozessor
scene.cycles.max_bounces = 6
scene.cycles.texture_limit_render = "2048"
scene.render.resolution_x = BREITE
scene.render.resolution_y = round(BREITE * 5 / 4)
scene.render.resolution_percentage = 100
scene.render.film_transparent = False
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 88
scene.render.image_settings.color_mode = "RGB"
os.makedirs(ZIEL, exist_ok=True)

for h in LACKE:
    ausgabe = os.path.join(ZIEL, "nagel-%s.jpg" % h)
    if os.path.isfile(ausgabe) and h not in NUR:
        log("Schon da:", ausgabe)
        continue
    if NUR and h not in NUR:
        continue
    naegel_setzen(rig, body, "#" + h)
    scene.render.filepath = ausgabe
    log("Rendere Nagellack #%s (%d×%d, %d Samples, Prozessor) …" % (h, scene.render.resolution_x,
                                                                    scene.render.resolution_y, scene.cycles.samples))
    bpy.ops.render.render(write_still=True)
    log("Fertig:", ausgabe)
