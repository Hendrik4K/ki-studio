"""Vorschaubild eines 3D-Ergebnisses für das KI-Studio – Blender rendert es im Hintergrund.

Aufruf durch die Brücke: blender -b --factory-startup --python vorschau.py -- MODELL.glb ZIEL.png
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studiolicht  # noqa: E402

source, target = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
if not meshes:
    raise SystemExit("Im Modell ist kein Netz.")
corners = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
low = Vector((min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners)))
high = Vector((max(c.x for c in corners), max(c.y for c in corners), max(c.z for c in corners)))
center, size = (low + high) / 2, max((high - low).length, 1e-3)

scene = bpy.context.scene
camera = bpy.data.objects.new("Kamera", bpy.data.cameras.new("Kamera"))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.lens = 50
# schräg von vorn oben, mit etwas Rand um das Objekt
direction = Vector((math.sin(math.radians(35)), -math.cos(math.radians(35)), 0.45)).normalized()
camera.location = center + direction * size * 1.55
camera.rotation_euler = (center - camera.location).to_track_quat("-Z", "Y").to_euler()

studiolicht.einrichten(scene, direction)
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 768
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = target
bpy.ops.render.render(write_still=True)
