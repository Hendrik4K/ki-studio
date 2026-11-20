"""DAZ-Umgebung (z. B. The Lotus Suite) nach Blender holen und als .blend speichern.

Aufruf (Prozessor):
  OCIO=~/ki-studio/kleidung3d/ocio/config.ocio blender --background --threads 8 \
      --python ~/ki-studio/blender/daz/daz_raum.py -- <Szene.duf relativ zur Bibliothek | rezept.json> ausgabe.blend [kameras.duf]

Legt neben der .blend eine .json mit Objekten, Lampen, Kameras und Umrissen ab (für die Raumkarte im Studio).
Ein Rezept (z. B. rezepte/lotus-suite.json) kann zusätzlich Zimmer als Grundriss-Rechtecke nennen; Objekte und
Kameras werden dann nach ihrer Mitte den Zimmern zugeordnet.
"""
import json
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from daz_gemeinsam import argumente, importer, log, pfad_in_bibliothek  # noqa: E402

SETTINGS, _API, _MORPH = importer()
LS = SETTINGS.LS


def importiere(pfad):
    vorher = set(bpy.data.objects)
    LS.message = ""
    r = bpy.ops.daz.easy_import_daz(directory=os.path.dirname(pfad), files=[{"name": os.path.basename(pfad)}],
                                    fitMeshes="UNIQUE")
    neu = [o for o in bpy.data.objects if o not in vorher]
    log("Import", os.path.basename(pfad), r, "→", len(neu), "Objekte", ("| " + LS.message[:200]) if LS.message else "")
    return neu


def umriss(ob):
    from mathutils import Vector
    pts = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
    return [[round(min(p[i] for p in pts), 3) for i in range(3)], [round(max(p[i] for p in pts), 3) for i in range(3)]]


def lichter_setzen(lampen):
    """Lichter aus dem Rezept für Räume ohne eigene Lampen (Level 19, 20.11.2026) – gleiches Format wie in
    daz_fremdraum.py: {"name", "art": "lampe"|"fenster"|"decke", "orte": [[x, y, z], …] | "ort", "ziel",
    "energie", "radius"|"flaeche", "farbe"}. „decke“ = Flächenlicht, das nach unten strahlt."""
    from mathutils import Vector
    fertig = []
    for lampe in lampen:
        orte = lampe.get("orte") or [lampe["ort"]]
        for i, ort in enumerate(orte):
            name = lampe["name"] + ("" if len(orte) == 1 else " %d" % (i + 1))
            if lampe.get("art") in ("fenster", "decke"):
                ld = bpy.data.lights.new(name, "AREA")
                ld.shape, ld.size = "DISK", float(lampe.get("flaeche", 1.5))
            else:
                ld = bpy.data.lights.new(name, "POINT")
                ld.shadow_soft_size = float(lampe.get("radius", 0.05))
            ld.energy = float(lampe.get("energie", 50))
            ld.color = lampe.get("farbe", (1, 1, 1))
            ob = bpy.data.objects.new(name, ld)
            ob.location = ort
            if lampe.get("ziel"):
                ob.rotation_euler = (Vector(lampe["ziel"]) - Vector(ort)).to_track_quat("-Z", "Y").to_euler()
            if lampe.get("art") in ("fenster", "decke"):
                ob.visible_camera = False  # keine helle Scheibe im Bild
            ob["ki_lampe"], ob["ki_art"], ob["ki_raum"] = lampe["name"], lampe.get("art", "lampe"), True
            ob["ki_energie"] = ld.energy
            bpy.context.scene.collection.objects.link(ob)
            fertig.append(ob)
    return fertig


def main():
    args = argumente()
    szene_rel, ausgabe = args[0], args[1]
    rezept = {}
    if szene_rel.endswith(".json"):
        with open(szene_rel, encoding="utf-8") as fh:
            rezept = json.load(fh)
        szene_rel = rezept["szene"]
    kameras_rel = args[2] if len(args) > 2 else rezept.get("kameras")
    bpy.ops.wm.read_homefile(use_empty=True)
    importiere(pfad_in_bibliothek(szene_rel))
    if kameras_rel and pfad_in_bibliothek(kameras_rel):
        importiere(pfad_in_bibliothek(kameras_rel))  # mitgelieferte Kameras
    info = {"szene": szene_rel, "name": rezept.get("name"), "zimmer": rezept.get("zimmer", []),
            "objekte": [], "lampen": [], "kameras": []}
    eigene = lichter_setzen(rezept.get("lampen") or [])
    for ob in bpy.data.objects:
        if ob.type == "CAMERA":
            info["kameras"].append({"name": ob.name, "ort": [round(x, 3) for x in ob.matrix_world.translation],
                                    "brennweite": round(ob.data.lens, 1)})
        elif ob.type == "LIGHT":
            info["lampen"].append({"name": ob.name, "art": ob.data.type, "energie": round(ob.data.energy, 1),
                                   "ort": [round(x, 3) for x in ob.matrix_world.translation]})
        elif ob.type == "MESH":
            leuchtet = any(m and m.use_nodes and any(n.type == "EMISSION" or (n.type == "BSDF_PRINCIPLED" and (
                n.inputs["Emission Strength"].default_value > 0 and (n.inputs["Emission Color"].is_linked or any(
                    c > 0 for c in n.inputs["Emission Color"].default_value[:3])))) for n in m.node_tree.nodes)
                for m in ob.data.materials)
            info["objekte"].append({"name": ob.name, "umriss": umriss(ob), "flaechen": len(ob.data.polygons),
                                    "leuchtet": bool(leuchtet)})
        elif ob.type == "EMPTY" and ob.instance_type == "COLLECTION":
            info["objekte"].append({"name": ob.name, "umriss": None, "instanz": ob.instance_collection.name
                                    if ob.instance_collection else None})
    # eigene Lichter: als „Lampe“ in der Karte (hoch oben, wird nicht als Möbel gezeichnet) – das Studio schaltet sie
    # wie die leuchtenden Teile, daz_render.py regelt sie über ki_lampe/ki_energie
    for name in dict.fromkeys(ob["ki_lampe"] for ob in eigene):
        orte = [ob.matrix_world.translation for ob in eigene if ob["ki_lampe"] == name]
        mx, my = sum(p.x for p in orte) / len(orte), sum(p.y for p in orte) / len(orte)
        info["objekte"].append({"name": name, "umriss": [[round(mx - 0.1, 3), round(my - 0.1, 3), 9.0],
                                                         [round(mx + 0.1, 3), round(my + 0.1, 3), 9.2]],
                                "flaechen": 0, "leuchtet": True})

    def zimmer_von(x, y):
        for z in info["zimmer"]:
            if z["x"][0] <= x <= z["x"][1] and z["y"][0] <= y <= z["y"][1]:
                return z["name"]
        return None

    for eintrag in info["objekte"]:
        if eintrag.get("umriss"):
            (x0, y0, _), (x1, y1, _) = eintrag["umriss"]
            eintrag["zimmer"] = zimmer_von((x0 + x1) / 2, (y0 + y1) / 2)
    for eintrag in info["kameras"] + info["lampen"]:
        eintrag["zimmer"] = zimmer_von(eintrag["ort"][0], eintrag["ort"][1])
    for z in info["zimmer"]:
        z["kameras"] = [k["name"] for k in info["kameras"] if k.get("zimmer") == z["name"]]
        z["objekte"] = sum(1 for o in info["objekte"] if o.get("zimmer") == z["name"])

    os.makedirs(os.path.dirname(os.path.abspath(ausgabe)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=ausgabe, compress=True)
    with open(os.path.splitext(ausgabe)[0] + ".json", "w", encoding="utf-8") as fh:
        json.dump(info, fh, ensure_ascii=False, indent=1)
    log("Gespeichert:", ausgabe, "|", len(info["objekte"]), "Objekte,", len(info["lampen"]), "Lampen,",
        len(info["kameras"]), "Kameras")


main()
