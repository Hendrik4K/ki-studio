"""Show-Szene fürs 3D-Demo-GIF: kleiner schwebender Raum, die KI-Modelle kommen nacheinander dazu.

Rendert nach jedem neuen Teil ein Bild (Stufe 0 = Milchglas-Boden, dann Teppich, Sessel, Tischchen, Croissant,
Schreibtisch, Büste) mit durchsichtigem Grund – im GIF ploppt dann genau das neue Teil samt Schatten auf.
Nur CPU (Hausregel): Cycles mit Gerät CPU, dazu llvmpipe statt Grafikkarte:
  LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=llvmpipe blender -b --factory-startup --gpu-backend opengl \
      --python docs/demos/szene_3d.py -- <ordner> [breite] [samples]
"""
import math
import os
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
ORDNER = args[0]
BREITE = int(args[1]) if len(args) > 1 else 1600
SAMPLES = int(args[2]) if len(args) > 2 else 96
NUR_LETZTE = "--probe" in args          # nur das fertige Bild (zum Ausprobieren)
D3 = os.path.expanduser("~/ki-studio/ComfyUI/output/studio/3d/")

# (Name, Datei, Höhe in m, Lage x/y, Drehung um z in Grad, worauf es steht)
TEILE = [
    ("Sessel", "2026-11-07_07-23-25_modell_uv.glb", 0.88, (-0.72, 0.12), 28, None),
    ("Tischchen", "{tischchen}", 0.58, (0.12, 0.42), 0, None),
    ("Croissant", "2026-11-07_07-29-10_modell_uv.glb", 0.11, (0.12, 0.42), -30, "Tischchen"),   # für die Show etwas größer
    ("Schreibtisch", "{schreibtisch}", 0.76, (0.78, 1.12), 0, None),
    ("Büste", "2026-11-07_07-35-55_modell_uv.glb", 0.40, (0.56, 1.16), 18, "Schreibtisch"),
]
DATEIEN = {"tischchen": os.environ.get("TISCHCHEN", ""), "schreibtisch": os.environ.get("SCHREIBTISCH", "")}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, farbe, rauh=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*farbe, 1)
    bsdf.inputs["Roughness"].default_value = rauh
    return m


def quader(name, groesse, lage, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=lage)
    o = bpy.context.object
    o.name, o.scale = name, groesse
    bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.modifier_add(type="BEVEL")
    o.modifiers[-1].width, o.modifiers[-1].segments = 0.015, 3
    o.data.materials.append(mat)
    return o


# Raum: nur eine schwebende Bodenplatte aus Milchglas (keine Wände), darauf ploppt zuerst der Teppich.
# Milchglas = raues, leicht milchiges Glas; im Bild bleibt es durchsichtig (der Hintergrund des GIFs scheint durch).
glas = bpy.data.materials.new("Milchglas")
glas.use_nodes = True
g = glas.node_tree.nodes["Principled BSDF"]
g.inputs["Base Color"].default_value = (0.95, 0.97, 1.0, 1)
g.inputs["Roughness"].default_value = 0.3
g.inputs["Transmission Weight"].default_value = 0.9       # 10 % milchiger Anteil
g.inputs["IOR"].default_value = 1.45
g.inputs["Coat Weight"].default_value = 0.6
g.inputs["Coat Roughness"].default_value = 0.05
scene.cycles.film_transparent_glass = True
scene.cycles.film_transparent_roughness = 1.0
teppich = material("Teppich", (0.055, 0.085, 0.055), 0.95)
quader("Boden", (2.9, 2.3, 0.10), (0, 0.35, -0.05), glas)
teppich_obj = quader("Teppich", (1.6, 1.25, 0.012), (-0.35, 0.22, 0.006), teppich)


def laden(name, datei):
    vorher = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=datei)
    neu = [o for o in bpy.data.objects if o not in vorher]
    netze = [o for o in neu if o.type == "MESH"]
    leer = bpy.data.objects.new(name, None)
    scene.collection.objects.link(leer)
    for o in neu:
        if o.parent is None:
            o.parent = leer
    bpy.context.view_layer.update()
    ecken = [o.matrix_world @ Vector(c) for o in netze for c in o.bound_box]
    tief = Vector((min(c.x for c in ecken), min(c.y for c in ecken), min(c.z for c in ecken)))
    hoch = Vector((max(c.x for c in ecken), max(c.y for c in ecken), max(c.z for c in ecken)))
    return leer, netze, tief, hoch


objekte = {}
for name, datei, hoehe, (x, y), dreh, auf in TEILE:
    datei = os.path.join(D3, datei.format(**DATEIEN)) if "{" not in datei else datei.format(**DATEIEN)
    leer, netze, tief, hoch = laden(name, datei)
    s = hoehe / (hoch.z - tief.z)
    mitte = (tief + hoch) / 2
    # erst um den Fußpunkt-Mittelpunkt skalieren und drehen, dann hinstellen
    for o in [c for c in leer.children]:
        o.location -= Vector((mitte.x, mitte.y, tief.z))
    leer.scale = (s, s, s)
    leer.rotation_euler = (0, 0, math.radians(dreh))
    z = 0.0
    if auf:
        z = objekte[auf]["oben"]
    leer.location = (x, y, z)
    bpy.context.view_layer.update()
    ecken = [o.matrix_world @ Vector(c) for o in netze for c in o.bound_box]
    objekte[name] = {"leer": leer, "netze": netze, "oben": max(c.z for c in ecken)}
    print("TEIL", name, "oben", round(objekte[name]["oben"], 3), flush=True)

# Kamera: schräg von vorn rechts oben auf die Raumecke
kam = bpy.data.objects.new("Kamera", bpy.data.cameras.new("Kamera"))
scene.collection.objects.link(kam)
scene.camera = kam
kam.data.lens = 38
ziel = Vector((-0.02, 0.38, 0.5))
kam.location = ziel + Vector((3.4, -4.6, 2.9)) * 0.98
kam.rotation_euler = (ziel - kam.location).to_track_quat("-Z", "Y").to_euler()

# Licht: weiche Sonne durchs „Fenster“ rechts, Fülllicht von vorn, dunkle Welt
sonne = bpy.data.objects.new("Sonne", bpy.data.lights.new("Sonne", "SUN"))
scene.collection.objects.link(sonne)
sonne.data.energy, sonne.data.angle = 4.5, math.radians(6)
sonne.data.color = (1.0, 0.93, 0.82)
sonne.rotation_euler = (math.radians(52), 0, math.radians(38))
fuell = bpy.data.objects.new("Fülllicht", bpy.data.lights.new("Fülllicht", "AREA"))
scene.collection.objects.link(fuell)
fuell.data.energy, fuell.data.size = 70, 3.0
fuell.location = (1.5, -3.2, 2.6)
fuell.rotation_euler = (Vector((0, 0.4, 0.5)) - fuell.location).to_track_quat("-Z", "Y").to_euler()
welt = bpy.data.worlds.new("Welt")
scene.world = welt
welt.use_nodes = True
welt.node_tree.nodes["Background"].inputs["Color"].default_value = (0.05, 0.05, 0.06, 1)
welt.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.3

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = BREITE, int(BREITE * 0.52)
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "AgX"

os.makedirs(ORDNER, exist_ok=True)
objekte["Teppich"] = {"leer": teppich_obj, "netze": []}
reihenfolge = ["Teppich"] + [t[0] for t in TEILE]
for stufe in ([len(reihenfolge)] if NUR_LETZTE else range(len(reihenfolge) + 1)):
    sichtbar = set(reihenfolge[:stufe])
    for name, o in objekte.items():
        for n in [o["leer"]] + o["netze"] + list(o["leer"].children_recursive):
            n.hide_render = name not in sichtbar
    scene.render.filepath = os.path.join(ORDNER, f"stufe_{stufe}.png")
    bpy.ops.render.render(write_still=True)
    print("STUFE", stufe, "fertig", flush=True)
