"""Text zu 3D: die Blender-Szene eines Projekts – im Hintergrund, die Brücke ruft es auf.

  blender -b --factory-startup --python szene.py -- neu SZENE.blend
      eine neue, leere Projektszene: dunkler Hintergrund und eine Sonne, sonst nichts
  blender -b --factory-startup SZENE.blend --python szene.py -- vorschau VORSCHAU.png MODELL.glb
      Vorschaubild (schräg von vorn oben, wie bei Bild zu 3D) und die Szene als GLB; die .blend bleibt, wie sie ist
"""
import math
import sys

import bpy
from mathutils import Vector

befehl, *dateien = sys.argv[sys.argv.index("--") + 1:]

if befehl == "neu":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    szene = bpy.context.scene
    szene.name = "Szene"
    welt = bpy.data.worlds.new("Welt")
    welt.use_nodes = True
    hintergrund = welt.node_tree.nodes["Background"]
    hintergrund.inputs["Color"].default_value = (0.05, 0.05, 0.06, 1)
    hintergrund.inputs["Strength"].default_value = 1.0
    szene.world = welt
    sonne = bpy.data.objects.new("Sonne", bpy.data.lights.new("Sonne", "SUN"))
    sonne.data.energy = 3.0
    sonne.rotation_euler = (math.radians(50), 0, math.radians(30))
    szene.collection.objects.link(sonne)
    bpy.ops.wm.save_as_mainfile(filepath=dateien[0])

elif befehl == "vorschau":
    vorschau, modell = dateien[:2]
    netze = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.visible_get()]
    if not netze:
        raise SystemExit("Noch nichts gebaut.")
    ecken = [o.matrix_world @ Vector(c) for o in netze for c in o.bound_box]
    unten = Vector((min(c.x for c in ecken), min(c.y for c in ecken), min(c.z for c in ecken)))
    oben = Vector((max(c.x for c in ecken), max(c.y for c in ecken), max(c.z for c in ecken)))
    mitte, groesse = (unten + oben) / 2, max((oben - unten).length, 1e-3)
    szene = bpy.context.scene
    kamera = bpy.data.objects.new("Vorschau-Kamera", bpy.data.cameras.new("Vorschau-Kamera"))
    szene.collection.objects.link(kamera)
    szene.camera = kamera
    kamera.data.lens = 50
    richtung = Vector((math.sin(math.radians(35)), -math.cos(math.radians(35)), 0.45)).normalized()
    kamera.location = mitte + richtung * groesse * 1.55
    kamera.rotation_euler = (mitte - kamera.location).to_track_quat("-Z", "Y").to_euler()
    szene.render.engine = "BLENDER_WORKBENCH"
    szene.display.shading.light = "STUDIO"
    szene.display.shading.color_type = "MATERIAL"  # die Bausteine setzen die Farbe auch als Anzeigefarbe
    szene.display.shading.show_cavity = True
    szene.render.film_transparent = True
    szene.render.resolution_x = szene.render.resolution_y = 768
    szene.render.image_settings.file_format = "PNG"
    szene.render.filepath = vorschau
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(kamera)
    bpy.ops.export_scene.gltf(filepath=modell, export_cameras=False, export_lights=False)

else:
    raise SystemExit(f"Unbekannter Befehl: {befehl}")
