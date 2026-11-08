"""Blender-Szene für simulierte Kleidung: Körper, Kleidungsstück mit Stoffmaterial, Licht, Kamera, Render, Export.

Aufruf:  blender -b --factory-startup --python blender_kleidung.py -- AUFTRAG.json
AUFTRAG.json:
  {"kleidung": [{"obj": ".../x_sim.obj", "uv_cm": [186.4, 183.5], "muster": "karo", "farbe": "#3d5a80"}],
   "koerper": ".../mean_all.obj", "bild": ".../render.png", "detail": ".../detail.png",
   "blend": ".../szene.blend", "glb": ".../kleidung.glb", "obj": ".../kleidung.obj",
   "aufloesung": [1024, 1280], "samples": 96, "gpu": true}
Am Ende steht eine Zeile „ERGEBNIS {…}“ mit den geschriebenen Dateien.

Maße: GarmentCode rechnet die Kleidung in cm, den Körper liest es in Metern (beides y-oben) – Blender bekommt Meter,
z-oben (das macht der OBJ-Import). Das Stoffmuster sitzt auf GarmentCodes UV-Layout: jede UV-Insel ist ein
Schnittteil in seinen echten 2D-Maßen, also läuft das Muster im Fadenlauf des Schnitts. uv_cm rechnet UV in cm um.
"""
import json
import math
import re
import sys
import time
from pathlib import Path

import bpy
from mathutils import Vector

# dasselbe Studiolicht wie Vorschaubild und Drehung der 3D-Ergebnisse (~/ki-studio/blender/studiolicht.py)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "blender"))
import studiolicht  # noqa: E402

MUSTER = ("uni", "karo", "streifen", "jeans")


def farbe(hex_text, standard=(0.24, 0.35, 0.5)):
    """„#3d5a80“ → lineares RGBA, wie Blender es im Shader erwartet."""
    try:
        werte = [int(hex_text.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    except (AttributeError, ValueError):
        werte = list(standard)
    linear = [w / 12.92 if w <= 0.04045 else ((w + 0.055) / 1.055) ** 2.4 for w in werte]
    return (*linear, 1.0)


def importieren(pfad, massstab):
    vorher = set(bpy.data.objects)
    bpy.ops.wm.obj_import(filepath=str(pfad), forward_axis="NEGATIVE_Z", up_axis="Y")
    neu = [o for o in bpy.data.objects if o not in vorher and o.type == "MESH"]
    if not neu:
        raise SystemExit(f"In {pfad} ist kein Netz.")
    for obj in neu:
        obj.scale = (massstab,) * 3
        bpy.context.view_layer.objects.active = obj
        for o in bpy.context.selected_objects:
            o.select_set(False)
        obj.select_set(True)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
        obj.data.materials.clear()
    return neu


def knoten(baum, art, ort, **werte):
    k = baum.nodes.new(art)
    k.location = ort
    for name, wert in werte.items():
        if name in k.inputs:
            k.inputs[name].default_value = wert
        else:
            setattr(k, name, wert)
    return k


def rechnen(baum, op, a, b=None, ort=(0, 0)):
    """Math-Knoten; a/b sind Ausgänge oder Zahlen."""
    k = knoten(baum, "ShaderNodeMath", ort, operation=op)
    for i, wert in enumerate((a, b)):
        if wert is None:
            continue
        if isinstance(wert, (int, float)):
            k.inputs[i].default_value = wert
        else:
            baum.links.new(wert, k.inputs[i])
    return k.outputs[0]


def stoff_material(name, rgba, muster, uv_cm):
    """Gewebter Stoff, prozedural und maßstabsgetreu: Faden-Relief (Leinwand- bzw. Köperbindung), Stoffglanz (Sheen),
    leichte Fasernoise; Muster karo/streifen in Farbe, jeans als Köper in Indigo."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    baum = mat.node_tree
    baum.nodes.clear()
    ausgabe = knoten(baum, "ShaderNodeOutputMaterial", (1400, 0))
    bsdf = knoten(baum, "ShaderNodeBsdfPrincipled", (1100, 0), Roughness=0.82)
    for eingang, wert in (("Sheen Weight", 0.6), ("Sheen Roughness", 0.35)):
        if eingang in bsdf.inputs:
            bsdf.inputs[eingang].default_value = wert
    baum.links.new(bsdf.outputs[0], ausgabe.inputs["Surface"])

    # UV → Zentimeter auf dem Schnittteil
    uv = knoten(baum, "ShaderNodeUVMap", (-1400, 0))
    cm = knoten(baum, "ShaderNodeVectorMath", (-1200, 0), operation="MULTIPLY")
    cm.inputs[1].default_value = (uv_cm[0], uv_cm[1], 1.0)
    baum.links.new(uv.outputs[0], cm.inputs[0])
    xyz = knoten(baum, "ShaderNodeSeparateXYZ", (-1000, 0))
    baum.links.new(cm.outputs[0], xyz.inputs[0])
    x_cm, y_cm = xyz.outputs[0], xyz.outputs[1]

    # Fäden: Kette (längs) und Schuss (quer), je Zelle liegt abwechselnd einer oben
    faeden = 9.0 if muster != "jeans" else 12.0  # Fäden je cm – grob genug, dass man es in der Nahaufnahme sieht
    x = rechnen(baum, "MULTIPLY", x_cm, faeden, (-800, 200))
    y = rechnen(baum, "MULTIPLY", y_cm, faeden, (-800, 0))
    kette = rechnen(baum, "SINE", rechnen(baum, "MULTIPLY", rechnen(baum, "FRACT", x, None, (-600, 250)),
                                          math.pi, (-450, 250)), None, (-300, 250))
    schuss = rechnen(baum, "SINE", rechnen(baum, "MULTIPLY", rechnen(baum, "FRACT", y, None, (-600, 50)),
                                           math.pi, (-450, 50)), None, (-300, 50))
    if muster == "jeans":  # Köper 2/1: die Bindung wandert je Schuss um einen Faden → Schrägrippen
        zelle = rechnen(baum, "MODULO", rechnen(baum, "ADD", rechnen(baum, "FLOOR", x, None, (-600, -150)),
                                                rechnen(baum, "FLOOR", y, None, (-600, -250)), (-450, -200)),
                        3.0, (-300, -200))
        oben = rechnen(baum, "LESS_THAN", zelle, 1.5, (-150, -200))
    else:  # Leinwand: schachbrettartig
        zelle = rechnen(baum, "MODULO", rechnen(baum, "ADD", rechnen(baum, "FLOOR", x, None, (-600, -150)),
                                                rechnen(baum, "FLOOR", y, None, (-600, -250)), (-450, -200)),
                        2.0, (-300, -200))
        oben = rechnen(baum, "LESS_THAN", zelle, 0.5, (-150, -200))
    hoehe = knoten(baum, "ShaderNodeMix", (0, 100), data_type="FLOAT")
    baum.links.new(oben, hoehe.inputs["Factor"])
    baum.links.new(schuss, hoehe.inputs["A"])
    baum.links.new(kette, hoehe.inputs["B"])
    relief = knoten(baum, "ShaderNodeBump", (850, -250), Strength=0.35, Distance=0.0004)
    baum.links.new(hoehe.outputs["Result"], relief.inputs["Height"])
    baum.links.new(relief.outputs[0], bsdf.inputs["Normal"])

    # Farbe: Grundfarbe bzw. Muster, in den Fadenzwischenräumen etwas dunkler, dazu leichte Faserunruhe
    weiss = (0.86, 0.85, 0.82, 1.0)
    if muster == "karo":  # Vichy-Karo, 1,6 cm
        sx = rechnen(baum, "LESS_THAN", rechnen(baum, "FRACT", rechnen(baum, "DIVIDE", x_cm, 1.6, (-800, -450)),
                                                None, (-650, -450)), 0.5, (-500, -450))
        sy = rechnen(baum, "LESS_THAN", rechnen(baum, "FRACT", rechnen(baum, "DIVIDE", y_cm, 1.6, (-800, -600)),
                                                None, (-650, -600)), 0.5, (-500, -600))
        anteil = rechnen(baum, "MULTIPLY", rechnen(baum, "ADD", sx, sy, (-350, -520)), 0.5, (-200, -520))
    elif muster == "streifen":  # Längsstreifen im Fadenlauf, 1,2 cm
        anteil = rechnen(baum, "LESS_THAN", rechnen(baum, "FRACT", rechnen(baum, "DIVIDE", x_cm, 1.2, (-800, -450)),
                                                    None, (-650, -450)), 0.45, (-500, -450))
    else:
        anteil = None
    grund = knoten(baum, "ShaderNodeMix", (200, -450), data_type="RGBA")
    grund.inputs["A"].default_value = weiss
    grund.inputs["B"].default_value = rgba
    if anteil is None:
        grund.inputs["Factor"].default_value = 1.0
    else:
        baum.links.new(anteil, grund.inputs["Factor"])
    fasern = knoten(baum, "ShaderNodeTexNoise", (200, -700), Scale=6.0, Detail=6.0)
    baum.links.new(cm.outputs[0], fasern.inputs["Vector"])
    tiefe = knoten(baum, "ShaderNodeMapRange", (400, -150))
    baum.links.new(hoehe.outputs["Result"], tiefe.inputs["Value"])
    tiefe.inputs["To Min"].default_value = 0.72
    unruhe = knoten(baum, "ShaderNodeMapRange", (400, -700))
    baum.links.new(fasern.outputs["Fac"], unruhe.inputs["Value"])
    unruhe.inputs["To Min"].default_value = 0.9
    unruhe.inputs["To Max"].default_value = 1.08
    hell = rechnen(baum, "MULTIPLY", tiefe.outputs[0], unruhe.outputs[0], (600, -350))
    endfarbe = knoten(baum, "ShaderNodeMix", (800, -450), data_type="RGBA", blend_type="MULTIPLY")
    endfarbe.inputs["Factor"].default_value = 1.0
    baum.links.new(grund.outputs["Result"], endfarbe.inputs["A"])
    baum.links.new(hell, endfarbe.inputs["B"])
    baum.links.new(endfarbe.outputs["Result"], bsdf.inputs["Base Color"])
    return mat


def puppe_material():
    mat = bpy.data.materials.new("Schaufensterpuppe")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.62, 0.6, 0.57, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.5
    return mat


def grenzen(objekte):
    ecken = [o.matrix_world @ Vector(c) for o in objekte for c in o.bound_box]
    tief = Vector((min(c.x for c in ecken), min(c.y for c in ecken), min(c.z for c in ecken)))
    hoch = Vector((max(c.x for c in ecken), max(c.y for c in ecken), max(c.z for c in ecken)))
    return tief, hoch


def kamera_auf(kamera, ziel, richtung, abstand):
    kamera.location = ziel + richtung.normalized() * abstand
    kamera.rotation_euler = (ziel - kamera.location).to_track_quat("-Z", "Y").to_euler()


def render(ziel_bild):
    bpy.context.scene.render.filepath = str(ziel_bild)
    bpy.ops.render.render(write_still=True)


def geraet_waehlen(gpu):
    szene = bpy.context.scene
    szene.cycles.device = "CPU"
    if not gpu:
        return "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "HIP"
        prefs.get_devices()
        # Der Grafikteil im Ryzen erscheint auch als HIP-Gerät (mit dem Prozessornamen) – darauf stürzt Cycles ab
        prozessoren = {d.name for d in prefs.devices if d.type == "CPU"}
        karten = [d for d in prefs.devices if d.type == "HIP" and d.name not in prozessoren]
        for d in prefs.devices:
            d.use = d in karten
        if karten:
            szene.cycles.device = "GPU"
            return "GPU (HIP): " + ", ".join(sorted({d.name for d in karten}))
    except Exception as fehler:  # noqa: BLE001 – dann eben die CPU
        print(f"[blender] HIP nicht nutzbar: {fehler}", flush=True)
    return "CPU"


def stofffarbe_backen(objekte, groesse=2048):
    """Das prozedurale Stoffmuster als Bild ins UV-Layout backen – GLB/OBJ können keine Shader-Knoten tragen."""
    szene = bpy.context.scene
    bilder = []
    for obj in objekte:
        bild = bpy.data.images.new(f"{obj.name}_stoff", groesse, groesse)
        mat = obj.active_material
        ziel = mat.node_tree.nodes.new("ShaderNodeTexImage")
        ziel.image = bild
        mat.node_tree.nodes.active = ziel
        for o in bpy.context.selected_objects:
            o.select_set(False)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        szene.render.bake.use_pass_direct = False
        szene.render.bake.use_pass_indirect = False
        szene.render.bake.margin = 4
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, use_clear=True)
        bilder.append((obj, mat, ziel, bild))
    return bilder


def main():
    auftrag = json.loads(Path(sys.argv[sys.argv.index("--") + 1]).read_text())
    start = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    szene = bpy.context.scene

    koerper = importieren(auftrag["koerper"], 1.0)  # Meter
    for obj in koerper:
        obj.name = "Koerper"
        obj.data.materials.append(puppe_material())
    kleider = []
    for i, teil in enumerate(auftrag["kleidung"]):
        muster = teil.get("muster", "uni") if teil.get("muster") in MUSTER else "uni"
        rgba = farbe(teil.get("farbe"), (0.06, 0.11, 0.25) if muster == "jeans" else (0.24, 0.35, 0.5))
        for obj in importieren(teil["obj"], 0.01):  # cm → m
            # „Pullover“, „Rock“ … – auch als Dateiname der Textur, also nur einfache Zeichen
            obj.name = re.sub(r"[^A-Za-z0-9_-]+", "_", teil.get("name") or Path(teil["obj"]).stem.replace("_sim", ""))
            obj.data.materials.append(stoff_material(f"Stoff_{i}_{muster}", rgba, muster, teil["uv_cm"]))
            dicke = obj.modifiers.new("Stoffdicke", "SOLIDIFY")
            # ohne „gleichmäßigen Versatz“: an scharfen Falten (Kragen) schoss er einzelne Ecken bis 27 cm hinaus
            dicke.thickness, dicke.offset, dicke.use_even_offset = 0.0015, 0.0, False
            glatt = obj.modifiers.new("Glätten", "SUBSURF")
            glatt.levels, glatt.render_levels = 1, 1
            kleider.append(obj)

    # dunkler Boden, der mit dem Studiogrund verschmilzt – sichtbar bleiben weiche Kontaktschatten und ein Hauch Glanz
    bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, 0))
    boden = bpy.context.active_object
    boden.name = "Boden"
    boden_mat = bpy.data.materials.new("Boden")
    boden_mat.use_nodes = True
    # so dunkel, dass er im Studiolicht so hell wird wie der Grund dahinter (keine Horizontkante)
    boden_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.016, 0.016, 0.018, 1.0)
    boden_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 1.0
    # ohne Glanz: unter flachem Winkel spiegelte er sonst das helle Studio-HDRI und zeichnete eine Horizontkante
    boden_mat.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0.0
    boden.data.materials.append(boden_mat)

    tief, hoch = grenzen(kleider)
    mitte, groesse = (tief + hoch) / 2, hoch - tief

    kamera = bpy.data.objects.new("Kamera", bpy.data.cameras.new("Kamera"))
    szene.collection.objects.link(kamera)
    szene.camera = kamera
    kamera.data.lens = 70
    breite, hoehe = auftrag.get("aufloesung", [1024, 1280])
    szene.render.resolution_x, szene.render.resolution_y = breite, hoehe
    szene.render.resolution_percentage = 100
    # Bildwinkel der längeren Seite (36-mm-Sensor), Kleidungsstück mit 18 % Rand
    halb = math.atan(18 / kamera.data.lens)
    noetig = max(groesse.z / 2 * (hoehe / max(hoehe, breite)) ** -1, groesse.x / 2 * (breite / max(hoehe, breite)) ** -1)
    abstand = noetig * 1.18 / math.tan(halb) + groesse.y / 2
    vorn = Vector((math.sin(math.radians(22)), -math.cos(math.radians(22)), 0.12))
    kamera_auf(kamera, mitte, vorn, abstand)

    # Bilder mit EEVEE im Studiolicht (HDRI und weiche Sonne, AgX); Cycles nur noch fürs Backen der Stofftextur
    studiolicht.einrichten(szene, vorn.normalized())
    szene.eevee.taa_render_samples = 64
    geraet = geraet_waehlen(auftrag.get("gpu", True))
    szene.cycles.use_denoising = True
    szene.render.image_settings.file_format = "PNG"

    dateien = {}
    render(auftrag["bild"])
    dateien["bild"] = auftrag["bild"]
    if auftrag.get("detail"):
        # Nahaufnahme vorne auf Hüft- bzw. Brusthöhe: Stoffstruktur und Naht
        ziel = Vector((mitte.x, tief.y, mitte.z + groesse.z * 0.15))
        kamera.data.lens = 85
        kamera_auf(kamera, ziel, Vector((0.35, -1.0, 0.1)), 0.32)
        render(auftrag["detail"])
        dateien["detail"] = auftrag["detail"]
        kamera.data.lens = 70
        kamera_auf(kamera, mitte, vorn, abstand)
    if auftrag.get("drehung"):
        # 3D-Vorschau fürs Studio: rundherum alle 360°/n, klein und schnell – dort dreht sie sich von selbst oder per
        # Ziehen, die Brücke macht daraus außerdem drehung.mp4
        dreh = auftrag["drehung"]
        ordner = Path(dreh["ordner"])
        ordner.mkdir(parents=True, exist_ok=True)
        anzahl = int(dreh.get("bilder", 12))
        szene.render.resolution_x, szene.render.resolution_y = dreh.get("aufloesung", [400, 500])
        szene.eevee.taa_render_samples = max(16, int(dreh.get("samples", 16)))
        szene.render.image_settings.file_format = "JPEG"
        szene.render.image_settings.quality = 88
        # wie auf einem Drehteller: Puppe, Kleidung und Boden drehen sich, Kamera und Licht bleiben – so ist jede
        # Seite gleich gut beleuchtet (eine kreisende Kamera sähe den Rücken im Schatten)
        teller = bpy.data.objects.new("Drehteller", None)
        szene.collection.objects.link(teller)
        teller.location = (mitte.x, mitte.y, 0)
        bpy.context.view_layer.update()
        gedreht = [o for o in szene.objects if o.type == "MESH" and o.parent is None]
        for obj in gedreht:
            welt = obj.matrix_world.copy()
            obj.parent = teller
            obj.matrix_world = welt
        # als eine Animation gerendert: jeder Renderaufruf kostet bei EEVEE fest ~18 s (Stoff-Shader), die Bilder
        # selbst nur Bruchteile; gedreht wird beim Bildwechsel statt mit Schlüsselbildern
        def drehen(sc, *_):
            teller.rotation_euler.z = -2 * math.pi * sc.frame_current / anzahl  # Bild 0 wie das Hauptbild
        bpy.app.handlers.frame_change_pre.append(drehen)
        szene.frame_start, szene.frame_end = 0, anzahl - 1
        szene.render.filepath = str(ordner / "##")
        bpy.ops.render.render(animation=True)
        bpy.app.handlers.frame_change_pre.remove(drehen)
        dateien["drehung"] = [str(ordner / f"{k:02d}.jpg") for k in range(anzahl)]
        # zurück auf das Hauptbild, so wird auch die Blender-Datei gespeichert
        szene.frame_set(0)
        teller.rotation_euler.z = 0
        bpy.context.view_layer.update()
        for obj in gedreht:
            welt = obj.matrix_world.copy()
            obj.parent = None
            obj.matrix_world = welt
        bpy.data.objects.remove(teller)
        szene.render.resolution_x, szene.render.resolution_y = breite, hoehe
        szene.eevee.taa_render_samples = 64
        szene.render.image_settings.file_format = "PNG"

    if auftrag.get("blend"):
        bpy.ops.wm.save_as_mainfile(filepath=auftrag["blend"], compress=True)
        dateien["blend"] = auftrag["blend"]

    if auftrag.get("glb") or auftrag.get("obj"):
        szene.render.engine = "CYCLES"  # Backen kann nur Cycles
        szene.cycles.samples = 16
        # ohne die zwischengespeicherte Szene backen – mit ihr kennt das erste Backen das neue Bildziel nicht
        # und liefert eine schwarze Textur
        szene.render.use_persistent_data = False
        gebacken = stofffarbe_backen(kleider)
        for obj, mat, bildknoten, bild in gebacken:
            # Export-Material: Bildtextur statt Knoten-Rechnung
            # neben die OBJ-Datei (ihre MTL nennt nur den Dateinamen); das GLB bettet sie ohnehin ein
            bild.filepath_raw = str(Path(auftrag.get("obj") or auftrag["glb"]).with_name(f"{obj.name}_stoff.png"))
            bild.file_format = "PNG"
            bild.save()
            export = bpy.data.materials.new(f"{obj.name}_export")
            export.use_nodes = True
            pb = export.node_tree.nodes["Principled BSDF"]
            pb.inputs["Roughness"].default_value = 0.82
            tex = export.node_tree.nodes.new("ShaderNodeTexImage")
            tex.image = bild
            export.node_tree.links.new(tex.outputs["Color"], pb.inputs["Base Color"])
            obj.data.materials[0] = export
            dateien.setdefault("texturen", []).append(bild.filepath_raw)
        for o in bpy.context.selected_objects:
            o.select_set(False)
        if auftrag.get("glb"):
            for obj in kleider + koerper:
                obj.select_set(True)
            bpy.ops.export_scene.gltf(filepath=auftrag["glb"], export_format="GLB", use_selection=True,
                                      export_apply=False, export_yup=True)
            dateien["glb"] = auftrag["glb"]
        if auftrag.get("obj"):
            for o in bpy.context.selected_objects:
                o.select_set(False)
            for obj in kleider:
                obj.select_set(True)
            bpy.ops.wm.obj_export(filepath=auftrag["obj"], export_selected_objects=True, apply_modifiers=False,
                                  export_materials=True, path_mode="STRIP", forward_axis="NEGATIVE_Z",
                                  up_axis="Y")
            dateien["obj"] = auftrag["obj"]

    dateien["geraet"] = geraet
    dateien["sekunden"] = round(time.time() - start, 1)
    print("ERGEBNIS " + json.dumps(dateien, ensure_ascii=False), flush=True)


main()
