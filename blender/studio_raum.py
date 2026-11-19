"""Raum-Unterstützung für die Professor-Studios (aufgerufen von modell_aufnahmen.py): ein fertiger Raum aus einer
.blend wird im Speicher angehängt und die Figur in echter Größe an ihren Stellplatz gestellt.

Warum echte Größe: Schärfentiefe, Raumlichter und Raum-Materialien rechnen in echten Metern. Figuren aus
Rig-Baukästen sind oft in Zentimetern gebaut (1,73 m = 173 Einheiten) – in einem Raum in Metern wären sie Riesen.
Deshalb wird die Figur (nicht der Raum) skaliert; was in Welt-Längen zählt (Haut-SSS, Bump), wird mitskaliert.

Die .blend-Dateien bleiben, wie sie sind: nichts wird gespeichert, der Raum nie kopiert (Step03.blend des
Professors enthält ein gekauftes Evermotion-Modell – nur per Pfad nutzen).

raum (von der Brücke aufgelöst, siehe MODELL_RAEUME in comfy-bruecke.py):
  {"name": "salon", "blend": "/…/Step03.blend", "muster": "^AI33_004_", "lichter": ["Light", …],
   "welt": "World", "ort": [x, y, z], "blick": [x, y]}
ort = wo die Füße der Figur stehen (Meter), blick = wohin sie schaut. Die Kamera steht bei winkel 0 vor ihr.
  oder {"name": "halle", "skript": "fabrikhalle"}: ein Bau-Skript in blender/raeume/ baut den Raum um die Figur
  herum (Schnittstelle: bauen(unten, oben, vorne) → {"eigene_lichter": bool, "welt": bool}); es passt sich der
  Größe der Figur selbst an, die Figur bleibt, wo und wie groß sie ist.
"""
import importlib
import math
import os
import re
import sys

import bpy
from mathutils import Matrix, Vector

FIGUR_ROLLEN = ("person", "kleidung", "accessoire")


def _box(objekte):
    dg = bpy.context.evaluated_depsgraph_get()
    ecken = []
    for obj in objekte:
        ev = obj.evaluated_get(dg)
        ecken += [ev.matrix_world @ Vector(c) for c in ev.bound_box]
    if not ecken:
        return None, None
    return (Vector([min(c[i] for c in ecken) for i in range(3)]),
            Vector([max(c[i] for c in ecken) for i in range(3)]))


def massstab_der_figur(hoehe):
    """Faktor auf echte Meter: Zentimeter-Figuren × 0,01, Meter-Figuren bleiben, alles andere auf 1,72 m."""
    if 120 <= hoehe <= 230:
        return 0.01
    if 1.2 <= hoehe <= 2.3:
        return 1.0
    return 1.72 / hoehe


def _materialien_skalieren(netze, k):
    """Werte, die in Welt-Längen zählen, mit der Figur skalieren – sonst streut die Haut 100-fach."""
    gesehen, angepasst = set(), 0

    def baum_skalieren(baum):
        nonlocal angepasst
        for n in baum.nodes:
            for typ, eingang in (("BSDF_PRINCIPLED", "Subsurface Scale"), ("SUBSURFACE_SCATTERING", "Scale"),
                                 ("BUMP", "Distance"), ("DISPLACEMENT", "Scale")):
                if n.type == typ and eingang in n.inputs:
                    sockel = n.inputs[eingang]
                    if sockel.is_linked:
                        # z. B. Skin_M: SSS-Maßstab aus einer Textur → hinter der Verbindung multiplizieren
                        quelle = sockel.links[0].from_socket
                        mal = baum.nodes.new("ShaderNodeMath")
                        mal.operation = "MULTIPLY"
                        mal.inputs[1].default_value = k
                        baum.links.new(quelle, mal.inputs[0])
                        baum.links.new(mal.outputs[0], sockel)
                    else:
                        sockel.default_value *= k
                    angepasst += 1
            if n.type == "GROUP" and n.node_tree and n.node_tree.name not in gesehen:
                gesehen.add(n.node_tree.name)
                baum_skalieren(n.node_tree)

    for mat in {m for o in netze for m in o.data.materials if m and m.use_nodes}:
        if mat.name not in gesehen:
            gesehen.add(mat.name)
            baum_skalieren(mat.node_tree)
    return angepasst


def _texturen_suchen(ordner):
    """Fehlende Bilder des Raums im Ordner seiner .blend suchen (auch in Unterordnern wie textures/)."""
    vorhanden = {}
    for wurzel, _, dateien in os.walk(ordner):
        for datei in dateien:
            vorhanden.setdefault(datei.lower(), os.path.join(wurzel, datei))
    repariert = fehlt = 0
    for bild in bpy.data.images:
        if bild.source not in ("FILE", "SEQUENCE") or bild.packed_file or \
                os.path.isfile(bpy.path.abspath(bild.filepath)):
            continue
        treffer = vorhanden.get(os.path.basename(bild.filepath.replace("\\", "/")).lower())
        if treffer:
            bild.filepath = treffer
            repariert += 1
        else:
            fehlt += 1
    return repariert, fehlt


def _skript_raum(szene, raum, rolle, unten, oben, vorne, melden):
    """Ein Raum aus einem Bau-Skript in blender/raeume/ (z. B. die Fabrikhalle des Einstellungs-Studios)."""
    name = re.sub(r"[^A-Za-z0-9_]", "", str(raum.get("skript") or ""))
    ordner = os.path.join(os.path.dirname(os.path.abspath(__file__)), "raeume")
    if not name or not os.path.isfile(os.path.join(ordner, name + ".py")):
        raise SystemExit(f"Das Bau-Skript „{name}“ fehlt in blender/raeume/.")
    if ordner not in sys.path:
        sys.path.insert(0, ordner)
    for obj in szene.objects:  # Hohlkehle/Boden und Lampen der Figurdatei bleiben draußen
        if rolle(obj) in ("umgebung", "licht", "kamera"):
            obj.hide_render = True
    vorher = {o.name for o in szene.objects}
    antwort = importlib.import_module(name).bauen(unten, oben, vorne) or {}
    neu = [o for o in szene.objects if o.name not in vorher]
    for obj in neu:
        obj["ki_raum"] = True  # rolle() → „raum“: wird nie als Umgebung ausgeblendet
    bericht = {"name": raum.get("name") or name, "skript": name, "objekte": len(neu), "faktor": 1.0}
    melden("[raum] " + str(bericht))
    return {"blick": vorne, "bericht": bericht, "eigene_lichter": bool(antwort.get("eigene_lichter"))}


def einrichten(szene, raum, rolle, unten, oben, vorne, melden=print):
    """Figur auf echte Größe bringen und an den Stellplatz stellen, dann den Raum anhängen (oder bauen lassen).
    Gibt {"blick": Vector, "bericht": {…}, "eigene_lichter": bool} zurück; danach die Figur neu vermessen."""
    if raum.get("skript"):
        return _skript_raum(szene, raum, rolle, unten, oben, vorne, melden)
    pfad = os.path.expanduser(str(raum.get("blend") or ""))
    if not os.path.isfile(pfad):
        raise SystemExit(f"Der Raum „{raum.get('name')}“ fehlt: {pfad}")
    # 1. was zur Figurdatei gehört und nicht Figur ist (Boden/Hohlkehle, Lampen, Kameras), bleibt draußen
    for obj in szene.objects:
        if rolle(obj) in ("umgebung", "licht", "kamera"):
            obj.hide_render = True
    netze = [o for o in szene.objects if o.type == "MESH" and not o.hide_render and rolle(o) in FIGUR_ROLLEN]
    hoehe = oben.z - unten.z
    k = massstab_der_figur(hoehe)
    # 2. alle obersten Objekte unter einen Griff; der Griff skaliert, dreht und stellt die Figur hin
    griff = bpy.data.objects.new("KI-Studio Figur", None)
    szene.collection.objects.link(griff)
    for obj in list(szene.objects):
        if obj is not griff and obj.parent is None:
            obj.parent = griff
            obj.matrix_parent_inverse = Matrix.Identity(4)
    fuss = Vector(((unten.x + oben.x) / 2, (unten.y + oben.y) / 2, unten.z))
    blick = Vector((*(list(raum.get("blick") or (0, -1))[:2]), 0)).normalized()
    drehung = math.atan2(blick.y, blick.x) - math.atan2(vorne.y, vorne.x)
    ort = Vector(list(raum.get("ort") or (0, 0, 0))[:3])
    griff.matrix_world = (Matrix.Translation(ort) @ Matrix.Rotation(drehung, 4, "Z") @ Matrix.Scale(k, 4)
                          @ Matrix.Translation(-fuss))
    angepasst = _materialien_skalieren(netze, k) if k != 1.0 else 0
    szene["ki_echte_groesse"] = True   # kamera_setzen: die Blende braucht keine Umrechnung mehr
    # 3. den Raum anhängen (nur im Speicher) und markieren – rolle() gibt ihm dann „raum“
    muster = re.compile(str(raum.get("muster") or "."))
    lichter = [str(n) for n in raum.get("lichter") or []]
    with bpy.data.libraries.load(pfad, link=False) as (von, zu):
        zu.objects = [n for n in von.objects if muster.search(n)] + [n for n in lichter if n in von.objects]
        if raum.get("welt") in von.worlds:
            zu.worlds = [raum["welt"]]
    sammlung = bpy.data.collections.new("KI-Studio Raum")
    szene.collection.children.link(sammlung)
    raum_objekte = [o for o in zu.objects if o is not None]
    for obj in raum_objekte:
        sammlung.objects.link(obj)
        obj["ki_raum"] = True
    if zu.worlds and zu.worlds[0] is not None:
        szene.world = zu.worlds[0]
    # zusätzliche Lampen des Raums (Meter, fest im Raum), auf den Kopf der Figur gerichtet – z. B. das Fensterlicht des
    # Salons (Brennweiten-Studio): helle Kante an Haar und Schultern, der Raum wirkt wie bei Tageslicht
    kopf = ort + Vector((0, 0, 0.93 * hoehe * k))
    for i, lampe in enumerate(raum.get("lampen") or [], 1):
        daten = bpy.data.lights.new(f"Raumlampe {i}", "AREA")
        daten.shape = "DISK"
        daten.size = float(lampe.get("groesse") or 1.0)
        daten.energy = float(lampe.get("energie") or 100)
        obj = bpy.data.objects.new(f"Raumlampe {i}", daten)
        obj.location = Vector(list(lampe["ort"])[:3])
        obj.rotation_euler = (kopf - obj.location).to_track_quat("-Z", "Y").to_euler()
        obj.visible_camera = False  # keine helle Scheibe im Fenster
        obj["ki_raum"] = True       # gehört zum Raum: an bei Licht „raum“, aus bei allen anderen
        sammlung.objects.link(obj)
        raum_objekte.append(obj)
    bpy.context.view_layer.update()
    # verirrte Teile weit außerhalb des Bodens ausblenden (im Salon liegen Kopien in 100-facher Größe daneben)
    weg = 0
    bu, bo = _box([o for o in raum_objekte if o.type == "MESH" and re.search(r"floor|boden", o.name, re.I)])
    if bu is not None:
        for obj in raum_objekte:
            if obj.type == "MESH":
                u, o_ = _box([obj])
                m = (u + o_) / 2
                if not (bu.x - 1 <= m.x <= bo.x + 1 and bu.y - 1 <= m.y <= bo.y + 1 and -1 <= m.z <= 6):
                    obj.hide_render = True
                    weg += 1
    repariert, fehlt = _texturen_suchen(os.path.dirname(pfad))
    try:
        szene.view_settings.view_transform = "AgX"
        szene.view_settings.look = "None"
    except TypeError:
        pass
    # 4K-Texturen reichen bei 1536 px – spart Grafik- und Arbeitsspeicher
    szene.render.use_simplify = True
    szene.cycles.texture_limit_render = "4096"
    bericht = {"name": raum.get("name"), "objekte": len(raum_objekte), "ausgeblendet": weg,
               "texturen": repariert, "texturen_fehlen": fehlt, "faktor": k, "materialien": angepasst}
    melden("[raum] " + str(bericht))
    return {"blick": blick, "bericht": bericht}


def licht(szene, unten, oben, vorne, augen=None):
    """Licht „raum“: die Lampen des Raums bleiben an (Fenster, Sonne), die der Figurdatei aus. Dazu ein weiches
    Haupt- und ein schwaches Aufhelllicht fürs Gesicht – sonst stünde die Person vor dem hellen Fenster im
    Gegenlicht. Erprobt im Salon (Tiefenschärfe-Studio, 18.11.2026)."""
    for obj in szene.objects:
        if obj.type == "LIGHT" and not obj.name.startswith("KI-Studio"):
            obj.hide_render = not obj.get("ki_raum")
    groesse = oben.z - unten.z
    s = groesse / 1.7
    kopf = augen or Vector(((unten.x + oben.x) / 2, (unten.y + oben.y) / 2, unten.z + 0.93 * groesse))
    rechts = Vector((-vorne.y, vorne.x, 0)) * -1
    for name, (v, r, o), abstand, energie, flaeche in (("Haupt", (0.7, 0.7, 0.45), 2.0, 150, 1.5),
                                                       ("Aufheller", (0.8, -0.6, 0.1), 2.5, 40, 2.0)):
        daten = bpy.data.lights.new("KI-Studio Licht Raum " + name, "AREA")
        daten.shape = "DISK"
        daten.size = flaeche * s
        daten.energy = energie * s * s
        lampe = bpy.data.objects.new("KI-Studio Licht Raum " + name, daten)
        lampe.location = kopf + (vorne * v + rechts * r + Vector((0, 0, o))).normalized() * abstand * s
        lampe.rotation_euler = (kopf - lampe.location).to_track_quat("-Z", "Y").to_euler()
        lampe.visible_camera = False
        szene.collection.objects.link(lampe)
