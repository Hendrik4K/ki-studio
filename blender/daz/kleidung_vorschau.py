"""Vorschaubilder der Kleidung an einer Puppe für den Kleiderschrank (Hendrik 21.11.2026, Wunsch K2/9).

Ausschnitt nach Art (26.11.2026): Unterwäsche unten → Hüfte/Becken, BH/Top ohne Ärmel → Oberkörper.
Nur ein Stück neu (z. B. nach einer Änderung am Ausschnitt):
  python3 ~/ki-studio/blender/daz/kleidung_vorschau.py --nur "Girl Boxers Genesis 9" --neu

Jedes Kleidungsstück (in der Farbe, mit der es geliefert wird) an derselben Puppe: Genesis-9-Grundfigur mit der
weiblichen Grundform von DAZ („Base Feminine 9“), ganz grau, ohne Brauen und Wimpern, ohne Anatomie – in der
Ruhehaltung (A-Pose), gleiches Licht, heller neutraler Hintergrund, 480 × 600 (4:5 wie die Kacheln). Der Bildausschnitt
hängt an der Kleidungsart (oben, unten, ganz, Schuhe, Zubehör) und wächst, wo das Stück darüber hinausreicht
(langer Mantel, Stiefel) – so ist nie etwas abgeschnitten.

Ergebnis: ~/ki-studio/Bibliothek/DAZ/Vorschau/kleidung/<name>.jpg (Name: daz_bibliothek.kleidung_vorschau_name).
daz_bibliothek.py nimmt das Bild statt des DAZ-Produktbilds, sobald es da ist; fehlt es, bleibt das alte.

Aufruf (normales Python; startet Blender selbst, ein Stück nach dem anderen, nur auf dem Prozessor):
  python3 ~/ki-studio/blender/daz/kleidung_vorschau.py [--nur <Textteil> …] [--neu] [--samples 32]
                                                        [--kontakt <bogen.jpg>] [--threads 4]
  --nur      nur Stücke, deren Pfad einen der Texte enthält (z. B. --nur "Angie Jeans" "CHH Shoes 01")
  --neu      vorhandene Vorschaubilder ersetzen (sonst nur fehlende)
  --kontakt  Kontaktbogen vorher/nachher (DAZ-Bild links, Puppe rechts) der gewählten Stücke schreiben
Soll ein Stück beim DAZ-Bild bleiben: sein Bild in Vorschau/kleidung löschen (oder umbenennen) – dann nimmt
daz_bibliothek.py wieder das DAZ-Produktbild; ohne --neu wird es beim nächsten Lauf aber neu gerendert.

Blender bekommt die Figur über daz_figur.py (gleiche Wege wie im Studio: Schichten, Abstand, Schuh-Fußhaltung,
Materialien) und rendert danach im selben Prozess mit diesem Skript (Blender-Teil unten). Cycles auf dem Prozessor,
nice -n 15, 4 Threads. Die Grafikkarte wird nie benutzt.
"""
import os
import re
import sys

HIER = os.path.dirname(os.path.abspath(__file__))
KI = os.path.expanduser("~/ki-studio")
ZIEL = os.path.join(KI, "Bibliothek", "DAZ", "Vorschau", "kleidung")
OCIO = os.path.join(KI, "kleidung3d", "ocio", "config.ocio")
PUPPE = "People/Genesis 9/Genesis 9.duf"
GROESSE = (480, 600)
HINTERGRUND = (236, 236, 234)

# Kleidungsart → Bildausschnitt (Anteil der Körperhöhe, Fußsohle 0 … Scheitel 1). Der Ausschnitt wächst, wo das Stück
# darüber hinausreicht. „zubehoer“: nur das Stück selbst mit Rand.
# Näher dran (Hendrik 26.11.2026): Unterwäsche unten → Hüfte/Becken, BH und Oberteile ohne Ärmel → Oberkörper,
# Unterwäsche-Sets → Becken bis Kinn. Ob ein Oberteil Ärmel hat, misst der Blender-Teil („oben“ ohne Punkte draußen am
# Oberarm wird „brust“). Oberteile mit Ärmeln behalten „oben“.
AUSSCHNITT = {"ganz": (0.0, 1.0), "oben": (0.42, 1.0), "unten": (0.0, 0.64), "schuhe": (0.0, 0.28), "zubehoer": None,
              "unterwaesche": (0.40, 0.63), "brust": (0.60, 0.87), "waesche_set": (0.40, 0.87)}
ARMEL_GRENZE = 0.12  # Anteil der Körperhöhe seitlich der Mitte: weiter draußen (am Oberarm der A-Pose) = Ärmel
ARTEN = [
    ("waesche_set", r"underwear|lingerie"),  # Unterwäsche-Sets: Oberteil und Höschen – Becken bis Kinn
    ("unterwaesche", r"panty|panties|briefs|boxers|thong|knickers|undies|hipster"),
    ("schuhe", r"shoes?|boots?|footwear|heels|sneakers?|sandals?|pumps"),
    ("zubehoer", r"belt|g[uü]rtel|arm ?guard|bracer|helmet|helm|hat|cap|glasses|necklace|earring|bracelet|jewel|bag|"
                 r"holster|scarf|harness|gloves?"),
    ("ganz", r"dress|kleid|overall|jumpsuit|catsuit|bodysuit|body|outfit|set|!all"),
    ("unten", r"pants?|jeans|trousers|shorts|skirt|bottom|panty|panties|briefs|boxers|leggings?"),
    ("oben", r"shirt|tshirt|t-shirt|top|bra|bralette|coat|jacket|vest|blouse|sweater|pullover|hoodie|cardigan|tank|"
             r"tunic"),
]


def kleidungsart(rel):
    """oben, unten, ganz, schuhe, zubehoer, unterwaesche oder waesche_set – aus dem Dateinamen (ohne Ordner), sonst
    „ganz“. Unten-Teile aus einem Unterwäsche-Ordner (JMR Susane Bottom) sind Unterwäsche."""
    stamm = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", os.path.basename(rel)[:-4]).lower()
    art = next((a for a, muster in ARTEN if re.search(r"(^|[^a-z])(" + muster + r")([^a-z]|$)", stamm)), "ganz")
    if art == "unten" and re.search(r"(^|[^a-z])(underwear|lingerie)([^a-z]|$)", rel.lower()):
        return "unterwaesche"
    return art


try:
    import bpy  # noqa: F401
    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False


# ---------------------------------------------------------------------------------------------------------------
# Teil 1: normales Python – die Liste abarbeiten
# ---------------------------------------------------------------------------------------------------------------
def _treiber():
    import argparse
    import json
    import shutil
    import subprocess
    import tempfile
    import time

    from PIL import Image, ImageDraw, ImageFilter

    sys.path.insert(0, HIER)
    from daz_bibliothek import STANDARD, kleidung_vorschau_name, lesen

    p = argparse.ArgumentParser()
    p.add_argument("--nur", nargs="*", default=[])
    p.add_argument("--neu", action="store_true")
    p.add_argument("--samples", type=int, default=32)
    p.add_argument("--kontakt")
    p.add_argument("--threads", type=int, default=4)
    a = p.parse_args()

    kleidung = lesen(STANDARD)["kleidung"]
    if a.nur:
        kleidung = [e for e in kleidung if any(t.lower() in e["id"].lower() for t in a.nur)]
    os.makedirs(ZIEL, exist_ok=True)
    arbeit = tempfile.mkdtemp(prefix="kleidung-vorschau-")
    print("Arbeitsordner (Protokolle):", arbeit, flush=True)
    start = time.time()
    fertig, fehler = [], []
    for e in kleidung:
        ziel = os.path.join(ZIEL, kleidung_vorschau_name(e["id"]))
        if os.path.isfile(ziel) and not a.neu:
            continue
        art = kleidungsart(e["id"])
        stamm = os.path.join(arbeit, kleidung_vorschau_name(e["id"])[:-4])
        rezept = {"name": "Puppe", "figur": PUPPE, "kleidung": [e["id"]], "haar": [], "gelenkkorrekturen": False}
        with open(stamm + ".rezept.json", "w", encoding="utf-8") as fh:
            json.dump(rezept, fh, ensure_ascii=False)
        # nur Prozessor: Software-OpenGL, damit Blender auch für seinen Start die Grafikkarte nicht anfasst
        befehl = ["nice", "-n", "15", "blender", "--background", "--gpu-backend", "opengl", "--python-exit-code", "1",
                  "--threads", str(a.threads),
                  "--python", os.path.abspath(__file__), "--", stamm + ".rezept.json", stamm + ".blend",
                  stamm + ".png", "art=" + art, "samples=%d" % a.samples, "groesse=%dx%d" % GROESSE]
        t0 = time.time()
        print("[%s] %s (%s) …" % (time.strftime("%H:%M"), e["name"], art), flush=True)
        with open(stamm + ".log", "w") as fh:
            code = subprocess.run(befehl, env=dict(os.environ, OCIO=OCIO, LIBGL_ALWAYS_SOFTWARE="1"), stdout=fh, stderr=subprocess.STDOUT).returncode
        for rest in (stamm + ".blend", stamm + ".blend1"):  # die Figur wird nicht aufgehoben (nur ~10 s Bauzeit)
            if os.path.isfile(rest):
                os.remove(rest)
        if code != 0 or not os.path.isfile(stamm + ".png"):
            print("  fehlgeschlagen (%d) – Protokoll: %s.log" % (code, stamm), flush=True)
            fehler.append(e["name"])
            continue
        bild = Image.open(stamm + ".png").convert("RGBA")
        grund = Image.new("RGBA", bild.size, HINTERGRUND + (255,))
        schatten_datei = stamm + ".schatten.json"
        if os.path.isfile(schatten_datei):  # weicher Kontaktschatten unter den Sohlen
            with open(schatten_datei) as fh:
                s = json.load(fh)
            b, h = bild.size
            mx, breit = (s["x0"] + s["x1"]) / 2 * b, max(0.12 * b, (s["x1"] - s["x0"]) * b * 1.25)
            y = s["y"] * h
            schatten = Image.new("L", bild.size, 0)
            ImageDraw.Draw(schatten).ellipse((mx - breit / 2, y - 0.018 * h, mx + breit / 2, y + 0.018 * h), fill=70)
            schatten = schatten.filter(ImageFilter.GaussianBlur(0.012 * h))
            grund = Image.composite(Image.new("RGBA", bild.size, (120, 120, 118, 255)), grund, schatten)
        Image.alpha_composite(grund, bild).convert("RGB").save(ziel, "JPEG", quality=88)
        fertig.append(e["name"])
        print("  fertig in %.0f s → %s" % (time.time() - t0, ziel), flush=True)
    print("Fertig: %d Bilder, %d Fehler %s, %.0f min" % (len(fertig), len(fehler), fehler, (time.time() - start) / 60),
          flush=True)
    if a.kontakt:
        kontaktbogen(kleidung, a.kontakt)
    if not fehler:
        shutil.rmtree(arbeit, ignore_errors=True)


def kontaktbogen(kleidung, datei, spalten=4):
    """Je Stück: DAZ-Produktbild (links) und Puppenbild (rechts), darunter der Name."""
    from PIL import Image, ImageDraw, ImageFont

    sys.path.insert(0, HIER)
    from daz_bibliothek import bild_von, kleidung_vorschau_name
    from daz_bibliothek import STANDARD

    zelle_b, zelle_h, text_h = 240, 300, 26
    zeilen = (len(kleidung) + spalten - 1) // spalten
    bogen = Image.new("RGB", (spalten * (2 * zelle_b + 16) + 16, zeilen * (zelle_h + text_h + 16) + 16), (40, 40, 42))
    zeichnen = ImageDraw.Draw(bogen)
    try:
        schrift = ImageFont.truetype("/usr/share/fonts/google-noto/NotoSans-Regular.ttf", 15)
    except OSError:
        schrift = ImageFont.load_default()
    for i, e in enumerate(kleidung):
        x = 16 + (i % spalten) * (2 * zelle_b + 16)
        y = 16 + (i // spalten) * (zelle_h + text_h + 16)
        alt = bild_von(os.path.join(STANDARD, e["id"]))
        neu = os.path.join(ZIEL, kleidung_vorschau_name(e["id"]))
        for j, pfad in enumerate((alt, neu)):
            if pfad and os.path.isfile(pfad):
                b = Image.open(pfad).convert("RGB")
                b.thumbnail((zelle_b, zelle_h))
                bogen.paste(b, (x + j * zelle_b + (zelle_b - b.width) // 2, y + (zelle_h - b.height) // 2))
            else:
                zeichnen.text((x + j * zelle_b + 70, y + zelle_h // 2), "(keins)", fill=(160, 160, 160), font=schrift)
        zeichnen.text((x + 4, y + zelle_h + 4), "%s  [%s]" % (e["name"][:44], kleidungsart(e["id"])),
                      fill=(230, 230, 230), font=schrift)
    bogen.save(datei, "JPEG", quality=88)
    print("Kontaktbogen:", datei, flush=True)


# ---------------------------------------------------------------------------------------------------------------
# Teil 2: in Blender – Puppe mit dem Stück bauen (daz_figur.py), grau färben, Licht, Kamera, rendern
# ---------------------------------------------------------------------------------------------------------------
def _blender():
    import json
    import math
    import runpy

    from mathutils import Matrix, Vector

    sys.path.insert(0, HIER)
    import daz_gemeinsam
    from daz_gemeinsam import argumente, cycles_einrichten, log

    args = argumente()
    ausgabe = args[2]
    opt = dict(x.split("=", 1) for x in args[3:] if "=" in x)

    # Die Puppe: Genesis 9 mit der weiblichen Grundform. daz_figur.py lädt Charakterformen über den Regler
    # „<Name>_figure_ctrl_Character“ der Charakter-Datei (charakterformen) – hier wird er der Grundfigur beim Lesen
    # dazugegeben. Die Datei in der Bibliothek bleibt unverändert.
    lesen_alt = daz_gemeinsam.duf_laden

    def duf_laden(pfad):
        d = lesen_alt(pfad)
        if os.path.basename(pfad) == "Genesis 9.duf":
            d.setdefault("scene", {}).setdefault("modifiers", []).append({
                "id": "BaseFeminine_figure_ctrl_Character", "parent": "#Genesis9",
                "url": "/data/Daz%203D/Genesis%209/Base/Morphs/Daz%203D/Base%20Feminine%209/"
                       "BaseFeminine_figure_ctrl_Character.dsf#BaseFeminine_figure_ctrl_Character",
                "channel": {"id": "value", "type": "float", "value": 1, "current_value": 1}})
        return d

    daz_gemeinsam.duf_laden = duf_laden
    runpy.run_path(os.path.join(HIER, "daz_figur.py"), run_name="__main__")

    scene = bpy.context.scene
    rig = next(o for o in scene.objects if o.type == "ARMATURE" and "ki_studio_koerper" in o)
    body = scene.objects[rig["ki_studio_koerper"]]
    formen = [k for k in rig.keys() if k.startswith("BaseFeminine_") and "_bs_" in k]
    log("Puppe: weibliche Grundform", {k: round(float(rig[k]), 2) for k in formen})

    # grau, ohne Gesichtsdetails
    grau = bpy.data.materials.new("KI Puppe Grau")
    grau.use_nodes = True
    bsdf = grau.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.105, 0.105, 0.11, 1)
    bsdf.inputs["Roughness"].default_value = 0.55
    gesicht = [o for o in scene.objects if o.type == "MESH" and o.parent == rig and any(
        t in o.name for t in ("Eyes", "Mouth", "Eyelashes", "Tear", "Eyebrows"))]
    for o in [body] + gesicht:
        if any(t in o.name for t in ("Eyelashes", "Tear", "Eyebrows")):
            o.hide_render = True
            continue
        for slot in o.material_slots:
            slot.material = grau

    # auf den Boden (mit Absatzschuhen: auf die Absätze)
    def punkte(ob):
        dg = bpy.context.evaluated_depsgraph_get()
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        pts = [ob.matrix_world @ v.co for v in me.vertices]
        ev.to_mesh_clear()
        return pts

    bpy.context.view_layer.update()
    sichtbar = [o for o in scene.objects if o.type == "MESH" and not o.hide_render and o.data.polygons]
    zmin = min(min(p.z for p in punkte(o)) for o in sichtbar)
    rig.location.z -= zmin
    bpy.context.view_layer.update()

    # Sicherheitsnetz gegen durchstechende Haut und Ausblenden verdeckter Haut (wie daz_render.py)
    try:
        log("Kleidungs-Netz:", daz_gemeinsam.kleidung_netz(rig, body, log=log))
    except Exception as fehler:  # noqa: BLE001
        log("Kleidungs-Netz übersprungen:", repr(fehler))
    bpy.context.view_layer.update()

    koerper = punkte(body)
    hoehe = max(p.z for p in koerper)
    # alle sichtbaren Netze außer Körper und Gesicht – auch Teile, die an einem anderen Netz hängen (zweiter Schuh)
    stuecke = [o for o in scene.objects if o.type == "MESH" and o.data.polygons and not o.hide_render
               and o is not body and o not in gesicht and not o.get("ki_kollision")]
    # Hilfsteile, die DAZ flach am Boden ablegt (She Is The Boss: „Shirt Button 1 REF“) – nicht ins Bild, nicht in den
    # Ausschnitt (sonst wird aus „oben“ die ganze Figur)
    for o in list(stuecke):
        z = [p.z for p in punkte(o)]
        if re.search(r"\bREF\b", o.name) or max(z) < 0.01:
            o.hide_render = True
            stuecke.remove(o)
            log("Hilfsteil ausgeblendet:", o.name)
    kleid = [p for o in stuecke for p in punkte(o)]
    for o in stuecke:
        z = [p.z for p in punkte(o)]
        log("Stück %s: %d Punkte, Höhe %.2f–%.2f m" % (o.name, len(z), min(z), max(z)))
    log("Körperhöhe %.3f m" % hoehe)

    # Kamera: orthografisch, leicht von links vorn; Ausschnitt = Körper im Bereich der Kleidungsart + das Stück
    art = opt.get("art", "ganz")
    if art == "oben" and kleid and not any(abs(p.x) > ARMEL_GRENZE * hoehe and p.z < 0.84 * hoehe for p in kleid):
        art = "brust"  # BH, Top ohne Ärmel, Weste: nur der Oberkörper (Hendrik 26.11.2026)
        log("Keine Ärmel – Ausschnitt Oberkörper")
    breite, hoch = (int(v) for v in opt.get("groesse", "480x600").split("x"))
    gieren, neigen = math.radians(20), math.radians(12 if art == "schuhe" else 3)
    richtung = Vector((math.sin(gieren), math.cos(gieren), -math.tan(neigen))).normalized()
    drehung = richtung.to_track_quat("-Z", "Y").to_matrix()
    zur_kamera = drehung.inverted()
    bereich = AUSSCHNITT.get(art)
    if not bereich and kleid and max(p.x for p in kleid) - min(p.x for p in kleid) > 0.45:
        # Handschuhe, Armschienen: links und rechts weit auseinander – nur die zur Kamera gewandte Seite (rechts der Figur)
        kleid = [p for p in kleid if p.x < 0] or kleid
    inhalt = list(kleid)
    if bereich:
        unten, oben = bereich[0] * hoehe - 0.01, bereich[1] * hoehe + 0.01
        inhalt += [p for p in koerper if unten <= p.z <= oben]
    if not inhalt:
        inhalt = koerper
    lokal = [zur_kamera @ p for p in inhalt]
    y0, y1 = min(v.y for v in lokal), max(v.y for v in lokal)
    # Breite: das Stück muss ganz hinein, vom Körper nur der Rumpf – die Hände der A-Pose dürfen seitlich angeschnitten
    # sein (oben und unten wird nie etwas abgeschnitten)
    seitlich = [zur_kamera @ p for p in kleid] or lokal
    if bereich:
        seitlich += [v for v in lokal if abs(v.x - (zur_kamera @ Vector((0, 0, 0))).x) < 0.2]
    x0, x1 = min(v.x for v in seitlich), max(v.x for v in seitlich)
    rand = 1.08 if bereich else 1.45
    hoehe_bild = max(y1 - y0, (x1 - x0) * hoch / breite, 0.22 * hoehe if not bereich else 0) * rand
    mitte = drehung @ Vector(((x0 + x1) / 2, (y0 + y1) / 2, 0))
    # die Bildmitte liegt auf der Ebene durch den Inhalt; die Kamera steht 6 m davor
    tiefe = sum((zur_kamera @ p).z for p in inhalt) / len(inhalt)
    mitte += drehung @ Vector((0, 0, tiefe))
    cd = bpy.data.cameras.new("Kamera")
    cd.type = "ORTHO"
    cd.sensor_fit = "VERTICAL"
    cd.ortho_scale = hoehe_bild
    cd.clip_start, cd.clip_end = 0.05, 20
    kam = bpy.data.objects.new("Kamera", cd)
    scene.collection.objects.link(kam)
    kam.matrix_world = Matrix.Translation(mitte - richtung * 6.0) @ drehung.to_4x4()
    scene.camera = kam
    log("Ausschnitt", art, "Höhe %.2f m" % hoehe_bild)

    # Licht: großes weiches Hauptlicht links vorn, Aufheller rechts, Kante hinten, etwas Umgebung
    ziel = bpy.data.objects.new("Lichtziel", None)
    scene.collection.objects.link(ziel)
    ziel.location = (0, 0, 0.55 * hoehe)

    def licht(name, ort, energie, groesse):
        ld = bpy.data.lights.new(name, "AREA")
        ld.shape, ld.size, ld.size_y, ld.energy = "RECTANGLE", groesse[0], groesse[1], energie
        ob = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(ob)
        ob.location = ort
        c = ob.constraints.new("TRACK_TO")
        c.target, c.track_axis, c.up_axis = ziel, "TRACK_NEGATIVE_Z", "UP_Y"

    licht("Hauptlicht", (-2.0, -2.6, 2.6), 380, (1.8, 1.8))
    licht("Aufheller", (2.6, -2.0, 1.4), 120, (2.2, 2.2))
    licht("Kante", (1.2, 2.4, 2.4), 300, (1.0, 1.6))
    welt = scene.world or bpy.data.worlds.new("Welt")
    scene.world = welt
    welt.use_nodes = True
    welt.node_tree.nodes["Background"].inputs["Color"].default_value = (0.8, 0.8, 0.8, 1)
    welt.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.25

    # Kein Boden im Bild (ein Schattenfänger gab einen grauen Streifen mit Kante): die Sohlen werden ins Bild
    # umgerechnet, der Treiber legt darunter einen weichen Kontaktschatten auf den hellen Grund
    from bpy_extras.object_utils import world_to_camera_view
    sohlen = [p for p in kleid + koerper if p.z < 0.025]
    if sohlen:
        bild = [world_to_camera_view(scene, kam, p) for p in sohlen]
        with open(ausgabe[:-4] + ".schatten.json", "w") as fh:
            json.dump({"x0": min(v.x for v in bild), "x1": max(v.x for v in bild),
                       "y": 1 - sum(v.y for v in bild) / len(bild)}, fh)

    cycles_einrichten(scene, samples=int(opt.get("samples", 32)))
    scene.cycles.transparent_max_bounces = 64
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = breite, hoch, 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = ausgabe
    log("Rendere …")
    bpy.ops.render.render(write_still=True)
    log("Fertig:", ausgabe)


if __name__ == "__main__":
    if IN_BLENDER:
        _blender()
    else:
        _treiber()
