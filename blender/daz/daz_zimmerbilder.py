"""Ein Vorschaubild je Zimmer eines vorbereiteten Raums (für den „Goldenen Workflow“).

Aufruf (Prozessor):
  OCIO=~/ki-studio/kleidung3d/ocio/config.ocio blender --background raum.blend --threads 8 \
      --python ~/ki-studio/blender/daz/daz_zimmerbilder.py

Liest die Zimmer aus <raum>.json (siehe daz_raum.py) und legt <raum>-<Zimmer>.jpg daneben: Blick von der
unteren Wand in die Mitte – derselbe Standpunkt, mit dem die Kamera im Studio startet.
"""
import json
import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from daz_gemeinsam import cycles_einrichten, log  # noqa: E402

scene = bpy.context.scene
basis = os.path.splitext(bpy.data.filepath)[0]
with open(basis + ".json", encoding="utf-8") as fh:
    zimmer = json.load(fh)["zimmer"]

welt = scene.world or bpy.data.worlds.new("Welt")
scene.world = welt
welt.use_nodes = True
hg = welt.node_tree.nodes["Background"]
hg.inputs["Color"].default_value = (0.55, 0.62, 0.72, 1)
hg.inputs["Strength"].default_value = 1.2
sd = bpy.data.lights.new("Sonne", "SUN")
sd.energy, sd.angle = 2.5, math.radians(3)
sonne = bpy.data.objects.new("Sonne", sd)
scene.collection.objects.link(sonne)
sonne.rotation_euler = (math.radians(50), 0, math.radians(35))

cd = bpy.data.cameras.new("Zimmerbild")
cd.lens, cd.sensor_width, cd.clip_start = 17, 36, 0.05
kam = bpy.data.objects.new("Zimmerbild", cd)
scene.collection.objects.link(kam)
scene.camera = kam
ziel = bpy.data.objects.new("Zimmerbild Ziel", None)
scene.collection.objects.link(ziel)
c = kam.constraints.new("TRACK_TO")
c.target, c.track_axis, c.up_axis = ziel, "TRACK_NEGATIVE_Z", "UP_Y"
fuell = bpy.data.lights.new("Zimmerbild Licht", "AREA")
fuell.size, fuell.energy = 2.0, 250
lampe = bpy.data.objects.new("Zimmerbild Licht", fuell)
scene.collection.objects.link(lampe)

cycles_einrichten(scene, samples=40)
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 800, 450, 100
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 86
for z in zimmer:
    (x0, x1), (y0, y1) = z["x"], z["y"]
    boden = z.get("boden", 0)
    kam.location = ((x0 + x1) / 2, y0 + (y1 - y0) * 0.12, boden + 1.5)
    ziel.location = ((x0 + x1) / 2, y0 + (y1 - y0) * 0.6, boden + 1.0)
    lampe.location = ((x0 + x1) / 2, y0 + (y1 - y0) * 0.3, boden + 2.3)
    fuell.energy = 250 if z.get("art") == "innen" else 0
    scene.render.filepath = "%s-%s.jpg" % (basis, z["name"])
    bpy.ops.render.render(write_still=True)
    log("Zimmerbild:", scene.render.filepath)
