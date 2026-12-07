"""Testbild einer DAZ-Figur im Fotostudio: Pose laden, auf den Boden stellen, Hocker unterschieben, Licht, Kamera.

Aufruf (rechnet mit Cycles auf dem Prozessor):
  OCIO=~/ki-studio/kleidung3d/ocio/config.ocio blender --background figur.blend \
      --python ~/ki-studio/blender/daz/daz_render.py -- ausgabe.png [pose=<rel. .duf>] [ausschnitt=ganz|nah]
      [samples=64] [hocker=1] [szene=<speichern.blend>] [nur_szene=1] [winkel=28]

Raum-Modus (Blender öffnet die Raum-.blend, figur=<Figur.blend> kommt dazu) – Goldener Workflow:
  ort=x,y drehung=<Grad> hoehe=<m über dem Boden>   Figur; steht immer auf dem Boden unter dem Punkt
  kamera_ort=x,y,z brennweite=<mm>                   Kamera; ohne kamera_blick schaut sie auf die Figur
  kamera_blick=<Grad> kamera_neigung=<Grad>          freie Blickrichtung (0 = Richtung +y, im Uhrzeigersinn)
  licht=<Watt> tageslicht=<Faktor> lichtvorlage=tag|abend|nacht|studio
  hdri=<.hdr/.exr> hdri_staerke=<Faktor> hdri_drehung=<Grad>   HDRI als Umgebungslicht statt Himmel und Sonne
  lampen=<Faktor> lampe=<Objekt>:<Faktor>|…          leuchtende Teile des Raums heller, dunkler oder aus (0)
  vorschau=1 [farben=0] [draht=1]                    schnelle, grobe Vorschau (Live-Link), auf Wunsch einfarbig oder als Drahtgitter
  mimik=<id>                                         Gesichtsausdruck aus mimik.json (smize, strahlend, …)
  augen=<01–16>                                      Augenfarbe (Genesis-9-Iris, siehe augen.json); leer = wie die Figur
  naegel=#rrggbb                                     Nagellack auf Finger- und Fußnägeln; leer = natürlich
  blende=<f-Zahl>                                    Schärfentiefe wie ein Foto: scharf auf die Augen, davor und dahinter unscharf
  netz=0 haut_maske=0                                Sicherheitsnetz gegen durchstechende Kleidung bzw. das Ausblenden
                                                     verdeckter Haut abschalten (Standard: beides an, 21.11.2026)
  haut=0 [haut_mischung=0.85]                        Haut der DAZ-Original-Figuren (Matt) NICHT auf Subsurface umstellen
                                                     bzw. das SSS-Bild in die Grundfarbe mischen (daz_materialien.py)

GPU nur über die Warteschlange der Brücke (dann mit gpu=1) – nie direkt nebenher.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from daz_gemeinsam import (aktiv, argumente, augen_setzen, cycles_einrichten, importer, log, naegel_hex,  # noqa: E402
                           naegel_setzen, pfad_in_bibliothek)

importer()
args = argumente()
AUSGABE = args[0]
OPT = dict(a.split("=", 1) for a in args[1:] if "=" in a)
scene = bpy.context.scene

# Raum-Modus: Blender öffnet die Raumdatei, die Figur wird aus ihrer .blend dazugeholt
# – oder (fremdraum=<rezept.json>, z. B. der Salon des Professors) Blender öffnet die Figur und hängt den Raum an
RAUM = bool(OPT.get("figur") or OPT.get("fremdraum"))
if OPT.get("fremdraum"):
    from daz_fremdraum import laden as fremdraum_laden
    fremdraum_laden(OPT["fremdraum"], scene, log)
elif RAUM:
    with bpy.data.libraries.load(os.path.expanduser(OPT["figur"]), link=False) as (quelle, ziel_daten):
        ziel_daten.objects = list(quelle.objects)
    for ob in ziel_daten.objects:
        if ob is not None and ob.name not in scene.collection.objects:
            scene.collection.objects.link(ob)
rig = next((o for o in scene.objects if o.type == "ARMATURE" and "ki_studio_koerper" in o), None) or next(
    o for o in scene.objects if o.type == "ARMATURE")
body = scene.objects.get(rig.get("ki_studio_koerper", "")) or max(
    (o for o in scene.objects if o.type == "MESH" and o.parent == rig), key=lambda o: len(o.data.vertices))

# Pose
if OPT.get("pose"):
    # „…duf#gespiegelt“: die rechte Seite einer Pose ohne eigene Spiegel-Datei (Hendrik 19.11.2026)
    from daz_gemeinsam import pose_spiegeln, pose_teilen
    pose_rel, pose_gespiegelt = pose_teilen(OPT["pose"])
    p = pfad_in_bibliothek(pose_rel)
    aktiv(rig)
    log("Pose", os.path.basename(p), bpy.ops.daz.import_pose(directory=os.path.dirname(p), files=[{"name": os.path.basename(p)}]))
    if pose_gespiegelt:
        bpy.context.view_layer.update()
        pose_spiegeln(rig)
        log("Pose gespiegelt")
bpy.context.view_layer.update()
# Fußhaltung der Schuhe (High Heels) nach der Pose – auch für Figuren, die vor dem 20.11.2026 gebaut wurden (aus dem
# Rezept in der Figur)
from daz_gemeinsam import fusspose_anwenden, fusspose_aus_kleidung  # noqa: E402
try:
    _fuss = json.loads(rig.get("ki_fusspose") or "null") or fusspose_aus_kleidung(
        json.loads(rig.get("ki_studio_rezept") or "{}").get("kleidung", []))
except ValueError:
    _fuss = {}
if _fuss:
    log("Fußhaltung der Schuhe:", fusspose_anwenden(rig, _fuss))


def ausgewertet(ob):
    """Punkte nach Pose und Formen, ohne Unterteilung (gleiche Reihenfolge wie das Original-Mesh)."""
    subs = [m for m in ob.modifiers if m.type in ("SUBSURF", "MASK")]
    zust = [(m, m.show_viewport) for m in subs]
    for m in subs:
        m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    pts = [ob.matrix_world @ v.co for v in me.vertices]
    ev.to_mesh_clear()
    for m, s in zust:
        m.show_viewport = s
    return pts


boden = 0.0
if RAUM:  # Boden unter dem Standort per Strahl nach unten suchen – die Figur steht nie in der Luft
    x, y = (float(v) for v in OPT.get("ort", "0,0").split(","))
    rig.location = (0, 0, -50)
    bpy.context.view_layer.update()
    treffer, punkt, *_ = scene.ray_cast(bpy.context.evaluated_depsgraph_get(), Vector((x, y, 2.2)), Vector((0, 0, -1)))
    boden = punkt.z if treffer else 0.0
    rig.location = (x, y, 0)
    rig.rotation_euler.z = math.radians(float(OPT.get("drehung", 0)))
    bpy.context.view_layer.update()
    log("Standort (%.2f, %.2f), Boden %.3f m" % (x, y, boden))

meshes = [o for o in scene.objects if o.type == "MESH" and o.visible_get() and o.parent == rig]
_punkte = [ausgewertet(o) for o in meshes]
zmin = min(min(p.z for p in pts) for pts in _punkte)
figur_hoehe = max(max(p.z for p in pts) for pts in _punkte) - zmin  # für den Ganzkörper-Ausschnitt (große Figuren)
rig.location.z += boden - zmin  # Sohle auf den Boden
rig.location.z += max(0.0, min(3.0, float(OPT.get("hoehe", 0))))  # z. B. auf dem Bett: nie unter den Boden
bpy.context.view_layer.update()

# Sitzfläche: tiefster Punkt im Gesäßbereich (Ruhelage 42–58 % der Körperhöhe, hinten = +Y)
zur_figur = rig.matrix_world.inverted()  # Ruhelage im Koordinatensystem der Figur (unabhängig von Ort/Drehung)
rest_body = [zur_figur @ (body.matrix_world @ v.co) for v in body.data.vertices]
hoehe = max(p.z for p in rest_body) - min(p.z for p in rest_body)
sitz = []
for ob in meshes:
    if len(ob.data.vertices) > 40000:
        continue
    rest = [zur_figur @ (ob.matrix_world @ v.co) for v in ob.data.vertices]
    unterkante = min(p.z for p in rest_body)
    for r_, e in zip(rest, ausgewertet(ob)):
        if 0.42 * hoehe < r_.z - unterkante < 0.58 * hoehe and r_.y > 0.0 and abs(r_.x) < 0.1 * hoehe:
            sitz.append(e)
sitz.sort(key=lambda p: p.z)
unten = sitz[: max(10, len(sitz) // 40)]
mitte = sum(unten, Vector()) / len(unten) if unten else rig.location.copy()
sitzhoehe = mitte.z
log("Sitzhöhe %.2f m" % sitzhoehe)


def material(name, farbe, rau):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*farbe, 1)
    b.inputs["Roughness"].default_value = rau
    return m


def haende_aufs_knie():
    """Beide Hände auf das obere Knie legen (IK auf Unterarm/Oberarm, danach fest übernommen)."""
    def welt(name, ende=False):
        pb = rig.pose.bones[name]
        return rig.matrix_world @ (pb.tail if ende else pb.head)

    oben = "l" if welt("l_shin").z > welt("r_shin").z else "r"
    unten = "r" if oben == "l" else "l"
    huefte, knie = welt(oben + "_thigh"), welt(oben + "_shin")
    # Hand der oberen Seite aufs Knie, die andere seitlich neben der Hüfte auf die Sitzfläche
    # (nie quer über den Körper und nie in den Schoß)
    aussen = Vector((0.13 if unten == "l" else -0.13, 0.02, 0))
    sitz_hand = welt(unten + "_thigh") + aussen
    sitz_hand.z = sitzhoehe + 0.045
    ziele = {oben: huefte.lerp(knie, 0.86) + Vector((0, 0, 0.08)), unten: sitz_hand}
    for seite, z in list(ziele.items()):  # nie weiter als 95 % der Armlänge
        sch = welt(seite + "_upperarm")
        laenge = (rig.data.bones[seite + "_upperarm"].length + rig.data.bones[seite + "_forearm"].length) * 0.95
        if (z - sch).length > laenge:
            ziele[seite] = sch + (z - sch).normalized() * laenge
    aktiv(rig)
    bpy.ops.object.mode_set(mode="POSE")
    hilfen = []
    for seite, ziel_pos in ziele.items():
        for name in (seite + "_upperarm", seite + "_forearm", seite + "_hand"):
            rig.pose.bones[name].rotation_quaternion = (1, 0, 0, 0)
            rig.pose.bones[name].rotation_euler = (0, 0, 0)
            for c in rig.pose.bones[name].constraints:  # DAZ-Gelenkgrenzen würden die IK-Lösung zurückstutzen
                if c.type in ("LIMIT_ROTATION", "LIMIT_LOCATION"):
                    c.mute = True
        bpy.context.view_layer.update()
        schulter = welt(seite + "_upperarm")
        ziel_ob = bpy.data.objects.new("IK Ziel " + seite, None)
        pol_ob = bpy.data.objects.new("IK Pol " + seite, None)
        for o in (ziel_ob, pol_ob):
            scene.collection.objects.link(o)
            hilfen.append(o)
        ziel_ob.location = ziel_pos
        aussen = 1 if seite == "l" else -1
        pol_ob.location = schulter + Vector((aussen * 0.35, 0.45, -0.35))
        c = rig.pose.bones[seite + "_forearm"].constraints.new("IK")
        c.target, c.pole_target, c.chain_count = ziel_ob, pol_ob, 2
        c.pole_angle = math.radians(-90 if seite == "l" else -90)
    bpy.context.view_layer.update()
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.pose.visual_transform_apply()
    for seite in ziele:
        pb = rig.pose.bones[seite + "_forearm"]
        for c in list(pb.constraints):
            if c.type == "IK":
                pb.constraints.remove(c)
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in hilfen:
        bpy.data.objects.remove(o)
    bpy.context.view_layer.update()
    log("Hände aufs Knie (%s oben)" % oben)


if OPT.get("haende") == "knie":
    haende_aufs_knie()

if OPT.get("hocker", "0") == "1" and sitzhoehe > 0.3:
    holz = material("KI Hocker Holz", (0.20, 0.11, 0.055), 0.45)
    teile = []
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=0.19, depth=0.045,
                                        location=(mitte.x, mitte.y, sitzhoehe - 0.018))
    teile.append(bpy.context.object)
    bev = teile[-1].modifiers.new("Rundung", "BEVEL")
    bev.width, bev.segments = 0.01, 4
    for i in range(4):
        w = math.radians(45 + 90 * i)
        h = sitzhoehe - 0.04
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.016, depth=h,
                                            location=(mitte.x + 0.13 * math.cos(w), mitte.y + 0.13 * math.sin(w), h / 2))
        teile.append(bpy.context.object)
    if sitzhoehe > 0.5:
        bpy.ops.mesh.primitive_torus_add(major_radius=0.155, minor_radius=0.011, location=(mitte.x, mitte.y, 0.24),
                                         major_segments=64, minor_segments=12)
        teile.append(bpy.context.object)
    for i, t in enumerate(teile):
        t.name = "Hocker %d" % i
        t.data.materials.append(holz)
        for poly in t.data.polygons:
            poly.use_smooth = True

# HDRI als sichtbarer Hintergrund statt Hohlkehle (Testchat 28.11.2026, nur mit hdri_hintergrund=1 – das Studio
# schickt es nicht von selbst): die Figur steht auf einem unsichtbaren Schattenfänger, hinter ihr das Panorama
HDRI_HINTERGRUND = not RAUM and OPT.get("hdri_hintergrund") == "1" and os.path.isfile(OPT.get("hdri", ""))
if HDRI_HINTERGRUND:
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
    boden = bpy.context.object
    boden.name = "Schattenfänger"
    boden.is_shadow_catcher = True
elif not RAUM:  # Hohlkehle (nahtloser Studiohintergrund)
    prof =[(-6.0 + i * 0.5, 0.0) for i in range(13)]
    prof += [(1.6 * math.sin(math.radians(90 * i / 16)), 1.6 * (1 - math.cos(math.radians(90 * i / 16))))
             for i in range(1, 17)]
    prof += [(1.6, 1.6 + i * 0.6) for i in range(1, 8)]
    verts, faces = [], []
    for y, z in prof:
        verts += [(-7.0, y + 2.2, z), (7.0, y + 2.2, z)]
    for i in range(len(prof) - 1):
        faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    me = bpy.data.meshes.new("Hohlkehle")
    me.from_pydata(verts, [], faces)
    for poly in me.polygons:
        poly.use_smooth = True
    kehle = bpy.data.objects.new("Studio Hohlkehle", me)
    scene.collection.objects.link(kehle)
    me.materials.append(material("KI Studio Grau", (0.20, 0.20, 0.21), 0.85))

kopf = rig.matrix_world @ rig.pose.bones["head"].head
ziel = bpy.data.objects.new("Studio Ziel", None)
scene.collection.objects.link(ziel)
ziel.location = (mitte.x, mitte.y - 0.05, kopf.z * 0.52)
if RAUM:
    # Wohin die Kamera schaut: von weit auf die Körpermitte, von nah auf Brust und Kopf (sonst fehlt der Kopf im Bild)
    anteil = 0.55
    if OPT.get("kamera_ort"):
        kx, ky, _kz = (float(v) for v in OPT["kamera_ort"].split(","))
        weit = math.hypot(kx - kopf.x, ky - kopf.y)
        anteil = 0.55 + 0.33 * max(0.0, min(1.0, (4.0 - weit) / 2.2))
    mitte_x, mitte_y = (rig.location.x + kopf.x) / 2, (rig.location.y + kopf.y) / 2
    ziel.location = (mitte_x, mitte_y, boden + (kopf.z - boden) * anteil)


def flaechenlicht(name, pos, energie, groesse, farbe=(1, 1, 1)):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = "RECTANGLE"
    ld.size, ld.size_y = groesse
    ld.energy = energie
    ld.color = farbe
    ob = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(ob)
    ob.location = pos
    c = ob.constraints.new("TRACK_TO")
    c.target, c.track_axis, c.up_axis = ziel, "TRACK_NEGATIVE_Z", "UP_Y"
    return ob


welt = scene.world or bpy.data.worlds.new("Welt")
scene.world = welt
welt.use_nodes = True
if not RAUM:
    flaechenlicht("Hauptlicht", (-2.3, -2.4, 2.7), 420, (1.6, 1.2), (1.0, 0.97, 0.93))
    flaechenlicht("Aufheller", (2.8, -1.8, 1.5), 90, (2.2, 2.2), (0.95, 0.97, 1.0))
    flaechenlicht("Kante", (1.4, 2.2, 2.6), 380, (0.8, 1.6), (1.0, 0.98, 0.95))
    flaechenlicht("Hintergrund", (0.0, 1.2, 0.2), 45, (4.0, 1.0))
    welt.node_tree.nodes["Background"].inputs["Color"].default_value = (0.03, 0.03, 0.035, 1)
else:
    # Raum: Tageslicht durch die Fenster, die Lampen des Raums leuchten selbst; dazu ein weiches Hauptlicht
    hg = welt.node_tree.nodes["Background"]
    # Lichtvorlagen: (Himmelsfarbe, Himmel, Sonne, Sonnenfarbe, Sonnenhöhe°, Lampen ×, Hauptlicht ×, Hauptlichtfarbe)
    vorlage = {
        "tag": ((0.55, 0.62, 0.72), 1.0, 2.5, (1, 1, 1), 50, 1.0, 1.0, (1.0, 0.95, 0.88)),
        "abend": ((0.75, 0.42, 0.30), 0.45, 1.6, (1.0, 0.55, 0.28), 78, 2.5, 0.7, (1.0, 0.80, 0.62)),
        "nacht": ((0.03, 0.05, 0.10), 0.25, 0.0, (1, 1, 1), 50, 4.0, 0.35, (0.75, 0.84, 1.0)),
        "studio": ((0.5, 0.5, 0.5), 0.35, 0.0, (1, 1, 1), 50, 0.6, 2.2, (1.0, 0.98, 0.95)),
    }.get(OPT.get("lichtvorlage", "tag"), None)
    if vorlage is None:
        vorlage = ((0.55, 0.62, 0.72), 1.0, 2.5, (1, 1, 1), 50, 1.0, 1.0, (1.0, 0.95, 0.88))
    himmel, himmel_st, sonne_st, sonne_farbe, sonne_winkel, lampen_mal, haupt_mal, haupt_farbe = vorlage
    tag = max(0.0, min(4.0, float(OPT.get("tageslicht", 1))))
    hg = welt.node_tree.nodes["Background"]
    hg.inputs["Color"].default_value = (*himmel, 1)
    hg.inputs["Strength"].default_value = himmel_st * tag
    sd = bpy.data.lights.new("Sonne", "SUN")
    sd.energy, sd.angle, sd.color = sonne_st * tag, math.radians(3), sonne_farbe
    sonne = bpy.data.objects.new("Sonne", sd)
    scene.collection.objects.link(sonne)
    sonne.rotation_euler = (math.radians(sonne_winkel), 0, math.radians(35))
    s = rig.location
    watt = max(0.0, min(2000.0, float(OPT.get("licht", 160)))) * haupt_mal
    flaechenlicht("Hauptlicht", (s.x - 1.4, s.y - 1.6, boden + 2.4), watt, (1.2, 1.2), haupt_farbe)
    flaechenlicht("Kante", (s.x + 1.2, s.y + 1.3, boden + 2.2), watt * 0.6, (0.6, 1.0), (0.9, 0.95, 1.0))

    # Lampen des Raums: leuchtende Materialien heller, dunkler oder aus – je Objekt eine eigene Kopie,
    # damit eine Nachttischlampe nicht die andere mitschaltet
    einzeln = dict(t.rsplit(":", 1) for t in OPT.get("lampe", "").split("|") if ":" in t)
    alle = max(0.0, min(10.0, float(OPT.get("lampen", 1)))) * lampen_mal
    # das Bild hinter dem Fenster (fremder Raum) und sein Fensterlicht gehen mit dem Tageslicht – im Quadrat, sonst
    # bliebe der Salon auch nachts taghell (das Bild umschließt den ganzen Raum und leuchtet stark)
    draussen = (tag * himmel_st) ** 2
    for ob in scene.objects:
        # Lichter, die ein fremder Raum mitbringt (daz_fremdraum.py): Lampen mit „Lampen“, Fensterlicht mit dem Tag
        if ob.type == "LIGHT" and ob.get("ki_lampe"):
            eigen = max(0.0, min(10.0, float(einzeln.get(ob["ki_lampe"], 1))))
            ob.data.energy = float(ob["ki_energie"]) * eigen * (draussen if ob.get("ki_art") == "fenster" else alle)
            continue
        if ob.type != "MESH" or ob.parent == rig:
            continue
        if ob.get("ki_draussen"):
            mal = draussen
        else:
            mal = alle * max(0.0, min(10.0, float(einzeln[ob.name]))) if ob.name in einzeln else alle
        if mal == 1.0:
            continue
        for slot in ob.material_slots:
            m = slot.material
            if not (m and m.use_nodes):
                continue
            leuchten = [n for n in m.node_tree.nodes if (n.type == "EMISSION" and n.inputs["Strength"].default_value > 0)
                        or (n.type == "BSDF_PRINCIPLED" and n.inputs["Emission Strength"].default_value > 0)]
            if not leuchten:
                continue
            slot.material = m = m.copy()
            for n in m.node_tree.nodes:
                if n.type == "EMISSION":
                    n.inputs["Strength"].default_value *= mal
                elif n.type == "BSDF_PRINCIPLED":
                    n.inputs["Emission Strength"].default_value *= mal

# HDRI-Umgebung (Hendrik 21.11.2026): ein Panorama aus Hendriks HDRI-Paketen als natürliches Umgebungslicht – statt
# Himmelsfarbe und Sonne der Lichtvorlage (das HDRI bringt seinen eigenen Himmel und seine Sonne mit). Durch die
# Fenster sieht man es auch. Hauptlicht und Lampen des Raums bleiben, wie sie eingestellt sind.
if OPT.get("hdri") and os.path.isfile(OPT["hdri"]):
    nt = welt.node_tree
    hg = next((n for n in nt.nodes if n.type == "BACKGROUND"), None) or nt.nodes.new("ShaderNodeBackground")
    ausgang = next((n for n in nt.nodes if n.type == "OUTPUT_WORLD"), None) or nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(hg.outputs["Background"], ausgang.inputs["Surface"])
    koord, abbild = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeMapping")
    umgebung = nt.nodes.new("ShaderNodeTexEnvironment")
    umgebung.image = bpy.data.images.load(OPT["hdri"], check_existing=True)
    # 0° = wie das HDRI gespeichert ist; positiv dreht es von oben gesehen gegen den Uhrzeigersinn
    abbild.inputs["Rotation"].default_value = (0, 0, math.radians(float(OPT.get("hdri_drehung", 0))))
    nt.links.new(koord.outputs["Generated"], abbild.inputs["Vector"])
    nt.links.new(abbild.outputs["Vector"], umgebung.inputs["Vector"])
    nt.links.new(umgebung.outputs["Color"], hg.inputs["Color"])
    hg.inputs["Strength"].default_value = max(0.0, min(10.0, float(OPT.get("hdri_staerke", 1))))
    for ob in scene.objects:
        if ob.type == "LIGHT" and ob.data.type == "SUN" and ob.name.startswith("Sonne"):
            ob.data.energy = 0.0
    log("HDRI-Umgebung:", os.path.basename(OPT["hdri"]), "Stärke", hg.inputs["Strength"].default_value)

cd = bpy.data.cameras.new("Kamera")
cd.lens, cd.sensor_width = 70, 36
kam = bpy.data.objects.new("Kamera", cd)
scene.collection.objects.link(kam)
wink = math.radians(float(OPT.get("winkel", 28)))
blick = ziel
abst, hoch = 3.6, 1.0
if OPT.get("ausschnitt") == "nah":
    blick = bpy.data.objects.new("Studio Nahziel", None)
    scene.collection.objects.link(blick)
    blick.location = kopf + Vector((0, 0, 0.02))
    cd.lens, abst, hoch = 105, 1.25, kopf.z + 0.04
elif not RAUM and (rig.get("ki_formen") or rig.get("ki_skala")):
    # Ganzkörper: Figuren mit eingebackener Größe/Proportion (Aussehen, 20.11.2026) passen noch ganz ins Bild;
    # alle anderen behalten den gewohnten Ausschnitt
    _b, _h = (int(x) for x in OPT.get("aufloesung", "1080x1350").split("x"))
    _halb = math.atan(18 / cd.lens) if _h >= _b else math.atan(18 * _h / _b / cd.lens)
    _noetig = 1.03 * (boden + figur_hoehe + 0.05 - ziel.location.z) / math.tan(_halb)
    if _noetig > abst:
        abst = _noetig
        log("Ganzkörper: Kamera weiter weg (%.2f m) für %.2f m Figur" % (abst, figur_hoehe))
kam.location = (blick.location.x - abst * math.sin(wink), blick.location.y - abst * math.cos(wink), hoch)
if OPT.get("kamera_ort"):  # Kamera frei setzen (Raum-Modus)
    kam.location = Vector([float(v) for v in OPT["kamera_ort"].split(",")])
    cd.lens = float(OPT.get("brennweite", 24))
if OPT.get("kamera_blick") not in (None, ""):  # freie Blickrichtung: 0° = +y, im Uhrzeigersinn; Neigung + = nach oben
    kam.rotation_euler = (math.radians(90 + max(-80.0, min(80.0, float(OPT.get("kamera_neigung", 0))))), 0,
                          -math.radians(float(OPT["kamera_blick"])))
else:
    c = kam.constraints.new("TRACK_TO")
    c.target, c.track_axis, c.up_axis = blick, "TRACK_NEGATIVE_Z", "UP_Y"
cd.clip_start = 0.05
scene.camera = kam

# Augenfarbe und Nagellack (in der Figur schon eingebacken? dann nichts tun – siehe daz_figur.py)
if OPT.get("augen") and rig.get("ki_augen") != "%02d" % int(OPT["augen"]):
    log("Augenfarbe Iris", OPT["augen"], ":", augen_setzen(rig, OPT["augen"]), "Bilder getauscht")
if OPT.get("naegel"):
    if not naegel_hex(OPT["naegel"]):
        log("Nagellack ungültig (erwartet #rrggbb):", OPT["naegel"])
    elif rig.get("ki_naegel") != naegel_hex(OPT["naegel"]):
        log("Nagellack", OPT["naegel"], "auf", naegel_setzen(rig, body, OPT["naegel"]))

if OPT.get("mimik"):  # Gesichtsausdruck aus mimik.json (DAZ-FACS-Regler), z. B. mimik=smize oder Augen+Mund
    import importlib
    from daz_gemeinsam import mimik_rezept
    rezept = mimik_rezept(OPT["mimik"])
    if rezept is None:
        log("Mimik unbekannt:", OPT["mimik"])
    elif rezept:
        aktiv(body)
        log("FACS:", bpy.ops.daz.import_facs())
        # Brauen, Wimpern und Tränenfilm sind eigene Netze: die Gesichtsformen mitnehmen, sonst bleiben sie stehen
        formen = [k.name for k in body.data.shape_keys.key_blocks if k.name.startswith("facs")]
        ziele = [o for o in scene.objects if o.type == "MESH" and o != body and o.data.polygons and o.parent == rig
                 and any(t in o.name for t in ("Eyebrows", "Eyelashes", "Tear"))]
        importlib.import_module("bl_ext.user_default.import_daz.morphing").transferShapesToMeshes(
            bpy.context, body, ziele, formen, useDrivers=True, useOverwrite=False)
        for regler, wert in rezept.items():
            if regler in rig.keys():
                rig[regler] = float(wert)
            else:
                log("Mimik: Regler fehlt", regler)
        bpy.context.view_layer.update()
        log("Mimik:", OPT["mimik"])

if OPT.get("augenkontakt") == "1":  # Augen schauen in die Kamera
    for name in ("l_eye", "r_eye"):
        pb = rig.pose.bones.get(name)
        if pb:
            c = pb.constraints.new("DAMPED_TRACK")
            c.target, c.track_axis = kam, "TRACK_Y"
            c.influence = 0.85
    log("Augenkontakt an")

if OPT.get("blende"):  # Schärfentiefe: scharf auf die Augen (Mitte der Augenknochen), Blende als f-Zahl
    augen = [rig.matrix_world @ rig.pose.bones[n].head for n in ("l_eye", "r_eye") if n in rig.pose.bones]
    fokus = sum(augen, Vector()) / len(augen) if augen else kopf
    cd.dof.use_dof = True
    cd.dof.aperture_fstop = max(0.5, float(OPT["blende"]))
    cd.dof.focus_distance = (kam.location - fokus).length
    log("Schärfentiefe: f/%.1f, scharf in %.2f m" % (cd.dof.aperture_fstop, cd.dof.focus_distance))

# Haut der DAZ-Original-Figuren (Matt: blass und grau, Iray-Weg des Importers) auf Subsurface wie bei Eight (21.11.2026)
if OPT.get("haut", "1") != "0":
    from daz_materialien import haut_reparieren  # noqa: E402
    try:
        haut_reparieren(body, log=log, mischung=float(OPT["haut_mischung"]) if OPT.get("haut_mischung") else None)
    except Exception as fehler:  # noqa: BLE001
        log("Haut-Umstellung übersprungen:", repr(fehler))

# Kleidung nach der Pose (21.11.2026, Stufe B/C): Shrinkwrap „Außen“ hält eng anliegende Kleidung über der Haut, Haut
# ganz unter blickdichter, eng anliegender Kleidung wird ausgeblendet (daz_gemeinsam.kleidung_netz). Nie bildentscheidend:
# geht etwas schief, wird ohne gerendert.
if OPT.get("netz", "1") != "0" or OPT.get("haut_maske", "1") != "0":
    from daz_gemeinsam import kleidung_netz  # noqa: E402
    try:
        kleidung_netz(rig, body, netz=OPT.get("netz", "1") != "0", maske=OPT.get("haut_maske", "1") != "0", log=log)
    except Exception as fehler:  # noqa: BLE001
        log("Kleidungs-Netz übersprungen:", repr(fehler))

geraet = cycles_einrichten(scene, samples=int(OPT.get("samples", 64)), gpu=OPT.get("gpu") == "1")
# Haare aus vielen durchsichtigen Flächen (z. B. ein Pony): mit zu wenigen Durchgängen wird die Stelle schwarz
scene.cycles.transparent_max_bounces = 128
b, h = (int(x) for x in OPT.get("aufloesung", "1080x1350").split("x"))
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = b, h, 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.filepath = AUSGABE
if OPT.get("vorschau") == "1":  # Live-Link: grob und schnell – keine Unterteilung, wenige Strahlen, kleine Texturen
    scene.render.use_simplify = True
    scene.render.simplify_subdivision_render = 0
    scene.render.simplify_child_particles_render = 0.1
    scene.cycles.texture_limit_render = "512"
    scene.cycles.samples = int(OPT.get("samples", 8))
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.max_bounces = 3
    scene.cycles.transparent_max_bounces = 48
    if OPT.get("farben") == "0":  # einfarbig: am schnellsten, zeigt nur Raum, Haltung und Blickwinkel
        ton = bpy.data.materials.new("KI Vorschau Ton")
        ton.use_nodes = True
        ton.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.62, 0.60, 0.57, 1)
        bpy.context.view_layer.material_override = ton
    elif OPT.get("draht") == "1":  # Drahtgitter wie Blenders Wireframe-Ansicht: helle Kanten auf dunklen Flächen
        gitter = bpy.data.materials.new("KI Vorschau Draht")
        gitter.use_nodes = True
        nt = gitter.node_tree
        nt.nodes.clear()
        kante = nt.nodes.new("ShaderNodeWireframe")
        kante.use_pixel_size, kante.inputs["Size"].default_value = True, 1.0
        dunkel, hell = nt.nodes.new("ShaderNodeEmission"), nt.nodes.new("ShaderNodeEmission")
        dunkel.inputs["Color"].default_value = (0.035, 0.037, 0.04, 1)
        hell.inputs["Color"].default_value = (0.85, 0.85, 0.85, 1)
        mix = nt.nodes.new("ShaderNodeMixShader")
        aus = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(kante.outputs["Fac"], mix.inputs["Fac"])
        nt.links.new(dunkel.outputs["Emission"], mix.inputs[1])
        nt.links.new(hell.outputs["Emission"], mix.inputs[2])
        nt.links.new(mix.outputs["Shader"], aus.inputs["Surface"])
        bpy.context.view_layer.material_override = gitter
if OPT.get("szene"):
    bpy.ops.wm.save_as_mainfile(filepath=OPT["szene"], copy=True, compress=True)
    log("Szene gespeichert:", OPT["szene"])
if OPT.get("nur_szene") != "1":
    log("Rendere mit", geraet, scene.cycles.samples, "Samples …")
    # „FORTSCHRITT 7 16“: daz_auftrag.py zeigt daraus „7 von 16“ unter dem Kreis im Studio (21.11.2026)
    import re
    _fortschritt = {"zuletzt": None}

    def _fortschritt_melden(*args):
        t = re.search(r"(?:Sample|Rendering) (\d+) ?/ ?(\d+)", next((a for a in args if isinstance(a, str)), ""))
        if t and t.groups() != _fortschritt["zuletzt"]:
            _fortschritt["zuletzt"] = t.groups()
            print("FORTSCHRITT %s %s" % t.groups(), flush=True)

    bpy.app.handlers.render_stats.append(_fortschritt_melden)
    bpy.ops.render.render(write_still=True)
    log("Fertig:", AUSGABE)
