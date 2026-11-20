"""Räume aus fremden .blend-Dateien (z. B. der Salon des Professors) für den „Goldenen Workflow“.

Die .blend des Professors bleibt, wie sie ist: der Raum wird nur im Speicher angehängt, nie gespeichert, nie kopiert
(Step03.blend enthält ein gekauftes Evermotion-Modell – nur per Pfad nutzen). Ein Rezept in rezepte/ beschreibt ihn:

  {"name": …, "fremd": <.blend relativ zu ~/ki-studio/Bibliothek>, "muster": <Regex der Raum-Objekte>,
   "draussen": <Regex: Bild hinter dem Fenster>, "drehung": <Grad – damit die Wände an den Achsen liegen>,
   "zimmer": <Name des einen Zimmers>, "gruppen": {englischer Namensteil: deutscher Name},
   optional (Secret Garden, 20.11.2026): "massstab" <Dateieinheit in m>, "boden" <Regex der Bodenteile>,
   "boden_z" <Bodenhöhe in m>, "boden_ebene" {"groesse", "farbe"}, "zimmer_art" "aussen",
   "moebel_muster" <Regex mit (Art)(Nummer)>; Orte der Lampen bleiben in Dateieinheiten.
   "lampen": [{"name", "art": "lampe"|"fenster", "bei": <Regex: Licht in der Mitte dieser Teile> | "ort": [x, y, z],
               "energie", "radius"|"flaeche", "farbe", "ziel"}]}

Der Raum hat oft keine leuchtenden Lampen – die Lichter aus dem Rezept werden beim Rendern dazugesetzt (Hendrik,
20.11.2026: „lieber Lichter einbauen“). Alle Orte im Rezept gelten in der ungedrehten Datei.

1. Karte (einmal, Prozessor):
     blender --background --factory-startup --python daz_fremdraum.py -- rezepte/professor-salon.json
   schreibt ~/ki-studio/Bibliothek/DAZ/Blender/<Kurzname>.json (Zimmer, Möbel, Lampen) und ein Vorschaubild daneben.
2. Rendern: daz_render.py ruft laden() (fremdraum=<rezept.json>).
"""
import json
import math
import os
import re
import sys

import bpy
from mathutils import Matrix, Vector

KI = os.path.expanduser("~/ki-studio")
BLENDER_ORDNER = os.path.join(KI, "Bibliothek", "DAZ", "Blender")


def rezept_lesen(pfad):
    with open(pfad, encoding="utf-8") as fh:
        return json.load(fh)


def kurzname(rezept_pfad):
    """professor-salon.json → ProfessorSalon (so heißt die Karte in Bibliothek/DAZ/Blender)."""
    stamm = os.path.splitext(os.path.basename(rezept_pfad))[0]
    return "".join(t[:1].upper() + t[1:] for t in re.split(r"[^A-Za-z0-9]+", stamm) if t)


def _umriss(objekte):
    pts = [o.matrix_world @ Vector(c) for o in objekte for c in o.bound_box]
    if not pts:
        return None, None
    return (Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)]))


def _texturen_suchen(ordner):
    """Fehlende Bilder im Ordner der .blend suchen (auch in Unterordnern wie textures/)."""
    vorhanden = {}
    for wurzel, _, dateien in os.walk(ordner):
        for datei in dateien:
            vorhanden.setdefault(datei.lower(), os.path.join(wurzel, datei))
    repariert = 0
    for bild in bpy.data.images:
        if bild.source not in ("FILE", "SEQUENCE") or bild.packed_file or os.path.isfile(bpy.path.abspath(bild.filepath)):
            continue
        treffer = vorhanden.get(os.path.basename(bild.filepath.replace("\\", "/")).lower())
        if treffer:
            bild.filepath = treffer
            repariert += 1
    return repariert


def laden(rezept_pfad, scene, log=print):
    """Den Raum im Speicher anhängen, gerade drehen, Lichter dazusetzen.
    Gibt {"objekte": [...], "lichter": [...], "draussen": [...]} zurück. Lichter tragen ki_lampe (Name) und ki_art."""
    r = rezept_lesen(rezept_pfad)
    pfad = os.path.join(KI, "Bibliothek", r["fremd"])
    if not os.path.isfile(pfad):
        raise SystemExit("Der Raum „%s“ fehlt: %s" % (r.get("name"), pfad))
    muster = re.compile(r["muster"])
    with bpy.data.libraries.load(pfad, link=False) as (von, zu):
        zu.objects = [n for n in von.objects if muster.search(n)]
    samml = bpy.data.collections.new("KI-Studio Fremdraum")
    scene.collection.children.link(samml)
    objekte = [o for o in zu.objects if o is not None]
    for ob in objekte:
        samml.objects.link(ob)
        ob["ki_raum"] = True
    bpy.context.view_layer.update()
    # verirrte Teile weit außerhalb des Bodens ausblenden (im Salon liegen Kopien in 100-facher Größe daneben)
    mass = float(r.get("massstab", 1))  # Dateieinheit in Metern (Secret Garden: Zoll = 0,0254)
    boden = [o for o in objekte if o.type == "MESH" and re.search(r.get("boden", r"floor|boden"), o.name, re.I)]
    bu, bo = _umriss(boden)
    weg = 0
    if bu is not None:
        for ob in objekte:
            if ob.type != "MESH":
                continue
            u, o_ = _umriss([ob])
            m = (u + o_) / 2
            if not (bu.x - 1 / mass <= m.x <= bo.x + 1 / mass and bu.y - 1 / mass <= m.y <= bo.y + 1 / mass
                    and -1 / mass <= m.z <= 6 / mass):
                ob.hide_render = ob.hide_viewport = True
                weg += 1
    draussen = re.compile(r["draussen"]) if r.get("draussen") else None
    for ob in objekte:
        if draussen and draussen.search(ob.name):
            ob["ki_draussen"] = True
    # Lichter aus dem Rezept – Orte in der ungedrehten Datei
    lichter = []
    for lampe in r.get("lampen") or []:
        orte = []
        if lampe.get("bei"):
            bei = re.compile(lampe["bei"])
            for ob in objekte:
                if bei.search(ob.name) and not ob.hide_render:
                    u, o_ = _umriss([ob])
                    orte.append((u + o_) / 2 * mass)
        elif lampe.get("ort"):
            orte.append(Vector(lampe["ort"]) * mass)
        for i, ort in enumerate(orte):
            name = lampe["name"] + ("" if len(orte) == 1 else " %d" % (i + 1))
            if lampe.get("art") == "fenster":
                ld = bpy.data.lights.new(name, "AREA")
                ld.shape, ld.size = "DISK", float(lampe.get("flaeche", 1.5))
            else:
                ld = bpy.data.lights.new(name, "POINT")
                ld.shadow_soft_size = float(lampe.get("radius", 0.05))
            ld.energy = float(lampe.get("energie", 50))  # je Licht (der Kronleuchter hat eines je Kerze)
            ld.color = lampe.get("farbe", (1, 1, 1))
            ob = bpy.data.objects.new(name, ld)
            ob.location = ort
            if lampe.get("ziel"):
                ob.rotation_euler = (Vector(lampe["ziel"]) * mass - ort).to_track_quat("-Z", "Y").to_euler()
            if lampe.get("art") == "fenster":
                ob.visible_camera = False  # keine helle Scheibe im Fenster
            ob["ki_lampe"], ob["ki_art"], ob["ki_raum"] = lampe["name"], lampe.get("art", "lampe"), True
            ob["ki_energie"] = ld.energy
            samml.objects.link(ob)
            lichter.append(ob)
    # Boden ringsum (Secret Garden: die Pergola steht sonst im Leeren) – in Metern, knapp unter dem Boden der Datei
    if r.get("boden_ebene"):
        ebene = r["boden_ebene"]
        g = float(ebene.get("groesse", 40)) / 2
        me = bpy.data.meshes.new("KI-Studio Boden")
        me.from_pydata([(-g, -g, 0), (g, -g, 0), (g, g, 0), (-g, g, 0)], [], [(0, 1, 2, 3)])
        mat = bpy.data.materials.new("KI-Studio Boden")
        mat.use_nodes = True
        bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Base Color"].default_value = (*ebene.get("farbe", (0.2, 0.22, 0.15)), 1)
        bsdf.inputs["Roughness"].default_value = 0.95
        me.materials.append(mat)
        boden_ob = bpy.data.objects.new("KI-Studio Boden", me)
        boden_ob.location.z = (bu.z if bu is not None else 0) * mass - 0.003
        boden_ob["ki_raum"] = True
        samml.objects.link(boden_ob)
    # gerade drehen: alles Oberste unter einen Griff im Ursprung; die Raumteile darunter mit dem Maßstab (Lichter und
    # Boden sind schon in Metern)
    griff = bpy.data.objects.new("KI-Studio Fremdraum Griff", None)
    samml.objects.link(griff)
    traeger = griff
    if mass != 1:
        traeger = bpy.data.objects.new("KI-Studio Fremdraum Maßstab", None)
        samml.objects.link(traeger)
        traeger.parent = griff
        traeger.scale = (mass, mass, mass)
    for ob in objekte + lichter:
        if ob.parent is None or ob.parent not in objekte:
            ob.parent = traeger if ob in objekte else griff
            ob.matrix_parent_inverse = Matrix.Identity(4)
    griff.rotation_euler.z = math.radians(float(r.get("drehung", 0)))
    bpy.context.view_layer.update()
    repariert = _texturen_suchen(os.path.dirname(pfad))
    log("Fremdraum", r.get("name"), "|", len(objekte), "Teile,", weg, "ausgeblendet,", len(lichter), "Lichter,",
        repariert, "Texturen gefunden")
    return {"objekte": objekte, "lichter": lichter, "rezept": r}


def karte(rezept_pfad):
    """Zimmer, Möbel und Lampen für die Karte im Studio – dazu ein Vorschaubild. Speichert keine .blend."""
    bpy.ops.wm.read_homefile(use_empty=True)
    scene = bpy.context.scene
    raum = laden(rezept_pfad, scene)
    r = raum["rezept"]
    sichtbar = [o for o in raum["objekte"] if o.type == "MESH" and not o.hide_render]
    boden = [o for o in sichtbar if re.search(r.get("boden", r"floor|boden"), o.name, re.I)] or sichtbar
    # der Boden ist nach dem Drehen ein Rechteck an den Achsen – etwas Rand für die Wände weg
    bu, bo = _umriss(boden)
    # „zimmer_art“: aussen für Gärten; „boden_z“ (Meter), wenn der Boden kein eigenes Teil ist (Pergola mit Dach)
    zimmer = {"name": r.get("zimmer") or "Raum", "art": r.get("zimmer_art", "innen"),
              "x": [round(bu.x + 0.1, 2), round(bo.x - 0.1, 2)], "y": [round(bu.y + 0.1, 2), round(bo.y - 0.1, 2)],
              "boden": float(r["boden_z"]) if "boden_z" in r else round(bo.z, 3), "kameras": []}
    # Möbel: die Teile eines Stücks (chair_001_00 … chair_001_19) zu einem Rechteck
    stuecke = {}
    for ob in sichtbar:
        m = re.match(r.get("moebel_muster") or (r["muster"].lstrip("^") + r"([a-z]+)_(\d+)"), ob.name)
        if not m or m.group(1) in ("floor", "building", "environment"):
            continue
        stuecke.setdefault((m.group(1), m.group(2)), []).append(ob)
    zaehler, moebel = {}, []
    for (art, nr), teile in sorted(stuecke.items()):
        deutsch = (r.get("gruppen") or {}).get(art, art)
        zaehler[deutsch] = zaehler.get(deutsch, 0) + 1
        u, o_ = _umriss(teile)
        moebel.append({"name": "%s %d" % (deutsch, zaehler[deutsch]), "umriss": [[round(v, 3) for v in u], [round(v, 3) for v in o_]],
                       "zimmer": zimmer["name"]})
    # gleichnamige ohne Nummer, wenn es nur eines gibt („Kamin“ statt „Kamin 1“)
    for m in moebel:
        stamm = m["name"].rsplit(" ", 1)[0]
        if zaehler.get(stamm) == 1:
            m["name"] = stamm
    # Lampen: je Name ein kleiner Punkt in der Karte (hoch oben – wird nicht als Möbel gezeichnet)
    lampen = []
    for name in dict.fromkeys(ob["ki_lampe"] for ob in raum["lichter"]):
        orte = [ob.matrix_world.translation for ob in raum["lichter"] if ob["ki_lampe"] == name]
        mx, my = sum(p.x for p in orte) / len(orte), sum(p.y for p in orte) / len(orte)
        lampen.append(name)
        moebel.insert(0, {"name": name, "umriss": [[round(mx - 0.1, 3), round(my - 0.1, 3), 9.0],
                                                   [round(mx + 0.1, 3), round(my + 0.1, 3), 9.2]], "zimmer": zimmer["name"]})
    ziel = os.path.join(BLENDER_ORDNER, kurzname(rezept_pfad))
    os.makedirs(BLENDER_ORDNER, exist_ok=True)
    bild = vorschaubild(scene, zimmer, ziel + "-%s.jpg" % zimmer["name"])
    info = {"name": r.get("name"), "fremd": os.path.abspath(rezept_pfad), "zimmer": [dict(zimmer, bild=bild)],
            "lampen": lampen, "kameras": [], "moebel": moebel}
    with open(ziel + ".json", "w", encoding="utf-8") as fh:
        json.dump(info, fh, ensure_ascii=False, indent=1)
    print("Karte gespeichert:", ziel + ".json", "|", len(moebel), "Möbel,", lampen)


def vorschaubild(scene, zimmer, pfad):
    """Blick von der unteren Wand in die Mitte – derselbe Standpunkt, mit dem die Kamera im Studio startet."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from daz_gemeinsam import cycles_einrichten
    (x0, x1), (y0, y1) = zimmer["x"], zimmer["y"]
    welt = bpy.data.worlds.new("Welt")
    scene.world = welt
    welt.use_nodes = True
    welt.node_tree.nodes["Background"].inputs["Color"].default_value = (0.55, 0.62, 0.72, 1)
    cd = bpy.data.cameras.new("Vorschau")
    cd.lens, cd.sensor_width, cd.clip_start = 17, 36, 0.05
    kam = bpy.data.objects.new("Vorschau", cd)
    scene.collection.objects.link(kam)
    kam.location = ((x0 + x1) / 2, y0 + (y1 - y0) * 0.12, zimmer["boden"] + 1.5)
    kam.rotation_euler = (Vector(((x0 + x1) / 2, y0 + (y1 - y0) * 0.6, zimmer["boden"] + 1.0)) - kam.location
                          ).to_track_quat("-Z", "Y").to_euler()
    scene.camera = kam
    cycles_einrichten(scene, samples=48)
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 800, 450, 100
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 86
    scene.render.filepath = pfad
    bpy.ops.render.render(write_still=True)
    return pfad


if __name__ == "__main__":
    karte(sys.argv[sys.argv.index("--") + 1])
