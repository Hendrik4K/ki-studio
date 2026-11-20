"""Die Frau im Ballkleid (step01.blend des Professors) als eigene Person – eine abgeleitete Kopie ihrer Datei.

Die Originaldatei ist eine Übungsszene: ein starrer Import ohne Rig und ohne Gewichte, die Teile heißen nur nach
Nummern. Bestandsaufnahme (20.11.2026):

  001, 002   linker und rechter Pumps (weißes Leder, goldene Schnalle „Bijou“, schwarze Sohle)
  003        der Rock des Ballkleids (ein Netz, in Falten drapiert)
  003_1      die Schnürung hinten am Mieder (Band „default“ mit Metallösen)
  004        die Kette (Samtband mit Anhänger und Steinen)
  005        die Ohrringe (beide)
  006        das Mieder (trägerlos; die Seitenteile „fabric-side“ sind im Original unsichtbar: Alpha 0 und
             Transmission 0,73 wie Glas – Flanke und Brustseite wären frei)
  007        die Frau selbst: Körper, Gesicht, Augen, Zähne UND die Haare (hair1/hair2) in einem Netz

Dieses Skript öffnet das Original nur zum Lesen und speichert daneben (eigener Ordner unter Personen, die Texturen
bleiben beim Professor und werden relativ gefunden):

  Body_Geo      die Frau (Person)                 Hair_Geo      die Frisur (Person, eigenes Objekt)
  Dress_Geo     Ballkleid = Mieder + Rock + Schnürung – immer an (unter dem Kleid ist nichts, Inhaltsregel)
  Shoes_Geo     beide Pumps                        Necklace_Geo  Kette          Earrings_Geo  Ohrringe

Dazu: die Figur steht auf dem Boden (Füße bei z = 0), mittig und in echten Metern (1,78 m mit Frisur und Absatz);
Licht und Kamera der Datei wandern mit. Die Seitenteile des Mieders werden blickdicht (geschmackvoll).
Angaben fürs Studio wie bei der Professorin (professorin_teilen.py): ki_titel, ki_farben, ki_immer_an.

  nice -n 15 blender -b -t 4 ".../Professor – FemaleBase/step01.blend" --python kleid_teilen.py -- ZIEL.blend
"""
import json
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

ziel = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
quelle = os.path.abspath(bpy.data.filepath)
if os.path.dirname(ziel) == os.path.dirname(quelle):
    raise SystemExit("Die Teile-Datei kommt in einen eigenen Ordner – die Dateien des Professors bleiben unberührt.")

ERWARTET = ("001", "002", "003", "003_1", "004", "005", "006", "007")
fehlt = [n for n in ERWARTET if bpy.data.objects.get(n) is None]
if fehlt:
    raise SystemExit(f"In der Datei fehlt: {', '.join(fehlt)}")

HOEHE = 1.78  # Meter, vom Absatz bis zur Frisur

# ------------------------------------------------------------------------------ Maßstab und Stand
netze = [bpy.data.objects[n] for n in ERWARTET]
ecken = [o.matrix_world @ Vector(c) for o in netze for c in o.bound_box]
unten = Vector([min(c[i] for c in ecken) for i in range(3)])
oben = Vector([max(c[i] for c in ecken) for i in range(3)])
# die Mitte der Frau (nicht des weiten Rocks): Körper-Netz
koerper_ecken = [bpy.data.objects["007"].matrix_world @ Vector(c) for c in bpy.data.objects["007"].bound_box]
mitte_x = (min(c.x for c in koerper_ecken) + max(c.x for c in koerper_ecken)) / 2
mitte_y = (min(c.y for c in koerper_ecken) + max(c.y for c in koerper_ecken)) / 2
s = HOEHE / (oben.z - unten.z)
umbau = Matrix.Scale(s, 4) @ Matrix.Translation((-mitte_x, -mitte_y, -unten.z))
for o in bpy.data.objects:
    if o.parent is None:
        o.matrix_world = umbau @ o.matrix_world
    if o.type == "LIGHT":
        o.scale = (1, 1, 1)
        if o.data.type == "AREA":
            o.data.size *= s
            o.data.size_y *= s
        elif hasattr(o.data, "shadow_soft_size"):
            o.data.shadow_soft_size *= s
        o.data.energy *= s * s  # gleiche Helligkeit an der Figur bei kleinerem Abstand
    if o.type == "CAMERA":
        o.scale = (1, 1, 1)
for o in netze:
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix.Identity(4)
print(f"[kleid] Maßstab {s:.4f}, Höhe {HOEHE} m", flush=True)


# ------------------------------------------------------------------------------ Teilen und Zusammenfügen
def nur_flaechen(obj, behalten, name):
    """Kopie von obj mit nur den Flächen, deren Material in `behalten` liegt."""
    neu = obj.copy()
    neu.data = obj.data.copy()
    neu.name = neu.data.name = name
    for c in obj.users_collection:
        c.objects.link(neu)
    bm = bmesh.new()
    bm.from_mesh(neu.data)
    namen = [s.material.name if s.material else "" for s in neu.material_slots]
    weg = [f for f in bm.faces if namen[f.material_index] not in behalten]
    bmesh.ops.delete(bm, geom=weg, context="FACES")
    bm.to_mesh(neu.data)
    bm.free()
    return neu


def zusammen(namen, name):
    teile = [bpy.data.objects[n] for n in namen]
    with bpy.context.temp_override(active_object=teile[0], object=teile[0], selected_objects=teile,
                                   selected_editable_objects=teile):
        bpy.ops.object.join()
    teile[0].name = teile[0].data.name = name
    return teile[0]


frau = bpy.data.objects["007"]
alle = {s.material.name for s in frau.material_slots if s.material}
haar_mats = {m for m in alle if m.lower().startswith("hair")}
if not haar_mats:
    raise SystemExit("Die Haare (Material hair…) fehlen im Netz 007.")
haar = nur_flaechen(frau, haar_mats, "Hair_Geo")
koerper = nur_flaechen(frau, alle - haar_mats, "Body_Geo")
bpy.data.objects.remove(frau)

kleid = zusammen(["006", "003", "003_1"], "Dress_Geo")
schuhe = zusammen(["001", "002"], "Shoes_Geo")
kette = bpy.data.objects["004"]
kette.name = kette.data.name = "Necklace_Geo"
ohrringe = bpy.data.objects["005"]
ohrringe.name = ohrringe.data.name = "Earrings_Geo"

# Seitenteile des Mieders blickdicht (im Original Alpha 0 – Flanke und Brustseite wären frei)
for slot in kleid.material_slots:
    m = slot.material
    if m and m.node_tree:
        for n in m.node_tree.nodes:
            if n.type != "BSDF_PRINCIPLED":
                continue
            # durchsichtig gestellt (Alpha) oder wie Glas (Transmission 0,73 an den Seitenteilen): blickdicht
            for eingang, wert in (("Alpha", 1.0), ("Transmission Weight", 0.0)):
                e = n.inputs.get(eingang)
                if e is not None and not e.is_linked and e.default_value != wert:
                    print(f"[kleid] {m.name}: {eingang} {e.default_value:.2f} → {wert} (blickdicht)", flush=True)
                    e.default_value = wert

# ------------------------------------------------------------------------------ Angaben fürs Studio
STUECKE = {
    "Dress_Geo": ("Ballkleid", [("Champagner", "#b89c74"), ("Rosé", "#a05a66"), ("Nachtblau", "#1c2a4a")]),
    "Shoes_Geo": ("Pumps", []),  # Tönung färbte auch die goldene Schnalle und die Sohle – bleiben weiß
    "Necklace_Geo": ("Kette", []),
    "Earrings_Geo": ("Ohrringe", []),
}
for name, (titel, farben) in STUECKE.items():
    obj = bpy.data.objects[name]
    obj["ki_titel"] = titel
    if farben:
        obj["ki_farben"] = json.dumps([{"name": n, "farbe": f} for n, f in farben], ensure_ascii=False)
# unter dem Kleid trägt die Figur nichts: das Kleid bleibt immer an (Inhaltsregel, geschmackvoll)
kleid["ki_immer_an"] = True

# ungenutzte Material-Plätze entfernen (Körper ohne Haar-Materialien und umgekehrt)
def materialien_aufraeumen(obj):
    me = obj.data
    benutzt = sorted({p.material_index for p in me.polygons})
    neu_index = {alt: i for i, alt in enumerate(benutzt)}
    mats = [me.materials[i] for i in benutzt]
    idx = [neu_index[p.material_index] for p in me.polygons]
    me.materials.clear()
    for m in mats:
        me.materials.append(m)
    me.polygons.foreach_set("material_index", idx)
    me.update()


for obj in (haar, koerper):
    materialien_aufraeumen(obj)

for o in bpy.data.objects:
    if o.type == "MESH":
        print(f"[kleid] {o.name}: {len(o.data.vertices)} Punkte, Materialien "
              f"{[s.material.name for s in o.material_slots if s.material]}", flush=True)

bpy.context.scene["ki_abgeleitet_von"] = os.path.basename(quelle)
os.makedirs(os.path.dirname(ziel), exist_ok=True)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=ziel, relative_remap=True, compress=True)
print(f"[kleid] gespeichert: {ziel}", flush=True)
