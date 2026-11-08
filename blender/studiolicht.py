"""Studiolicht für Vorschaubild und 360°-Drehung der 3D-Ergebnisse (vorschau.py, drehung.py).

EEVEE statt Workbench: TRELLIS liefert echte PBR-Karten mit (Glanz, Metall, Normalen) – Workbench zeigte davon nur
die Grundfarbe, Glasur wirkte matt und Weiß grau. Licht und Spiegelungen kommen von Blenders mitgeliefertem
Studio-HDRI und einer weichen Sonne von links vorn oben; die Kamera sieht dahinter den dunklen Studiogrund.
Für AgX braucht Blender eine lesbare OCIO-Konfiguration (die Brücke setzt OCIO, sonst bleibt es bei Standard).
"""
import math
import os

import bpy
from mathutils import Vector

GRUND = (0.035, 0.035, 0.04, 1.0)


def einrichten(scene, richtung):
    """richtung: aus der die Kamera auf das Modell schaut (normiert). Licht und Welt drehen sich nicht mit."""
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 16  # bei ruhigem Studiolicht reichen wenige – 96 Bilder sollen schnell gehen
    scene.eevee.use_shadows = True
    scene.eevee.use_raytracing = True  # Spiegelungen auf Lack, Glasur und Metall
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass

    welt = bpy.data.worlds.new("Studio")
    welt.use_nodes = True
    knoten, links = welt.node_tree.nodes, welt.node_tree.links
    hdri = knoten.new("ShaderNodeTexEnvironment")
    hdri.image = bpy.data.images.load(os.path.join(bpy.utils.system_resource("DATAFILES"), "studiolights", "world",
                                                   "studio.exr"))
    licht = knoten["Background"]
    links.new(hdri.outputs["Color"], licht.inputs["Color"])
    grund = knoten.new("ShaderNodeBackground")
    grund.inputs["Color"].default_value = GRUND
    strahl = knoten.new("ShaderNodeLightPath")
    mischen = knoten.new("ShaderNodeMixShader")
    links.new(strahl.outputs["Is Camera Ray"], mischen.inputs["Fac"])
    links.new(licht.outputs[0], mischen.inputs[1])
    links.new(grund.outputs[0], mischen.inputs[2])
    links.new(mischen.outputs[0], knoten["World Output"].inputs["Surface"])
    scene.world = welt

    sonne = bpy.data.objects.new("Sonne", bpy.data.lights.new("Sonne", "SUN"))
    sonne.data.energy = 2.5
    sonne.data.angle = math.radians(25)  # weiche Schatten
    links_davon = Vector((richtung.y, -richtung.x, 0)).normalized() * 0.6  # von der Kamera aus gesehen links
    sonne.rotation_euler = (-(richtung + links_davon + Vector((0, 0, 0.6)))).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sonne)
