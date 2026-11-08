"""360°-Drehung eines 3D-Ergebnisses für das KI-Studio – Blender rendert sie im Hintergrund.

Aufruf durch die Brücke: blender -b --factory-startup --python drehung.py -- MODELL.glb ORDNER [BILDER]
Rendert BILDER (Standard 96 = 4 Sekunden bei 24 Bildern pro Sekunde) Bilder ORDNER/0001.png … einer vollen
Drehung um die Hochachse – Kamera und Studiolicht (studiolicht.py) wie beim Vorschaubild (vorschau.py), dunkler
Grund wie im Studio.
Das letzte Bild ist eins vor dem ersten, so läuft das Video ohne Ruck in Schleife. Zuletzt eine Zeile
"WERTE {json}" mit Punkten und Flächen des Modells.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import studiolicht  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:]
source, folder = args[:2]
frames = int(args[2]) if len(args) > 2 else 96
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)

scene = bpy.context.scene
meshes = [o for o in scene.objects if o.type == "MESH"]
if not meshes:
    raise SystemExit("Im Modell ist kein Netz.")
corners = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
low = Vector((min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners)))
high = Vector((max(c.x for c in corners), max(c.y for c in corners), max(c.z for c in corners)))
center, size = (low + high) / 2, max((high - low).length, 1e-3)

# alles hängt an einem Drehpunkt in der Mitte des Modells, der sich einmal ganz herumdreht
pivot = bpy.data.objects.new("Drehpunkt", None)
scene.collection.objects.link(pivot)
pivot.location = center
bpy.context.view_layer.update()
for obj in [o for o in scene.objects if o.parent is None and o is not pivot]:
    world = obj.matrix_world.copy()
    obj.parent = pivot
    obj.matrix_world = world

camera = bpy.data.objects.new("Kamera", bpy.data.cameras.new("Kamera"))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.lens = 50
# schräg von vorn oben, mit etwas Rand – der Abstand reicht für jede Seite des Modells
direction = Vector((math.sin(math.radians(35)), -math.cos(math.radians(35)), 0.45)).normalized()
camera.location = center + direction * size * 1.6
camera.rotation_euler = (center - camera.location).to_track_quat("-Z", "Y").to_euler()

studiolicht.einrichten(scene, direction)
scene.render.film_transparent = False
scene.render.resolution_x = scene.render.resolution_y = 720
scene.render.image_settings.file_format = "PNG"
# Bild für Bild ein Stück weiter gedreht (ohne Schlüsselbilder – deren Ablage hat sich mit Blender 5 geändert)
for i in range(frames):
    pivot.rotation_euler = (0, 0, 2 * math.pi * i / frames)
    scene.render.filepath = os.path.join(folder, f"{i + 1:04d}.png")
    bpy.ops.render.render(write_still=True)

depsgraph = bpy.context.evaluated_depsgraph_get()
points = faces = 0
for obj in meshes:
    mesh = obj.evaluated_get(depsgraph).to_mesh()
    points += len(mesh.vertices)
    faces += len(mesh.polygons)
    obj.evaluated_get(depsgraph).to_mesh_clear()
print("WERTE " + json.dumps({"punkte": points, "flaechen": faces}), flush=True)
