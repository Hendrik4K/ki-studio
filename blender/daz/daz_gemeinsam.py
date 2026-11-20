"""Gemeinsame Helfer für die DAZ-Skripte des KI-Studios (laufen in Blender, eigener Prozess).

Die DAZ-Inhalte (Hendriks Käufe) liegen in ~/ki-studio/Bibliothek/DAZ/ – nie im Git, nie hochladen.
Importiert wird mit dem Blender-Zusatz „DAZ Importer“ von Diffeomorphic (GPL, als Blender-Erweiterung
installiert, nicht Teil dieses Projekts).

Alles hier ist Prozessorarbeit. Gerendert wird mit Cycles auf dem Prozessor, die Grafikkarte nur über die
Warteschlange der Brücke (GPU-Regel vom 18.11.2026).
"""
import gzip
import json
import os
import time

import bpy

BIBLIOTHEK = os.path.expanduser("~/ki-studio/Bibliothek/DAZ")
INHALT = os.path.join(BIBLIOTHEK, "Inhalte")
BLEND_ORDNER = os.path.join(BIBLIOTHEK, "Blender")
IMPORTER = "bl_ext.user_default.import_daz"

_start = time.time()


def log(*teile):
    print("[daz %.1fs]" % (time.time() - _start), *teile, flush=True)


def argumente():
    import sys
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def importer():
    """Prüft, ob der DAZ Importer aktiv ist, und gibt seine Module zurück."""
    if IMPORTER not in bpy.context.preferences.addons:
        bpy.ops.preferences.addon_enable(module=IMPORTER)
    import importlib
    return (importlib.import_module(IMPORTER + ".settings"), importlib.import_module(IMPORTER + ".api"),
            importlib.import_module(IMPORTER + ".morphing"))


def aktiv(ob, auch=()):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    for o in auch:
        o.select_set(True)


def duf_laden(pfad):
    with open(pfad, "rb") as fh:
        roh = fh.read()
    if roh[:2] == b"\x1f\x8b":
        roh = gzip.decompress(roh)
    return json.loads(roh.decode("utf-8-sig"))


def pfad_in_bibliothek(rel):
    """Relativer DAZ-Pfad („People/…“ oder „/data/…“) → echter Pfad, ohne Rücksicht auf Groß-/Kleinschreibung."""
    from urllib.parse import unquote
    pfad = INHALT
    for teil in [t for t in unquote(rel).replace("\\", "/").split("/") if t]:
        try:
            eintraege = {e.lower(): e for e in os.listdir(pfad)}
        except OSError:
            return None
        echt = eintraege.get(teil.lower())
        if echt is None:
            return None
        pfad = os.path.join(pfad, echt)
    return pfad if os.path.exists(pfad) else None


def cycles_einrichten(scene, samples=64, gpu=False):
    """Cycles; standardmäßig Prozessor. GPU nur, wenn der Auftrag aus der Warteschlange der Brücke kommt."""
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    if gpu:
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = "HIP"
            prefs.get_devices()
            cpus = {d.name for d in prefs.devices if d.type == "CPU"}
            karten = [d for d in prefs.devices if d.type == "HIP" and d.name not in cpus]
            for d in prefs.devices:
                d.use = d in karten
            if karten:
                scene.cycles.device = "GPU"
        except Exception as fehler:  # noqa: BLE001 – dann eben der Prozessor
            log("HIP nicht nutzbar:", fehler)
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 8
    scene.cycles.transparent_max_bounces = 32
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        log("AgX fehlt – Blender ohne lesbare OCIO-Konfiguration gestartet (OCIO=… setzen)")
    return scene.cycles.device


# --- gespiegelte Posen (Hendrik 19.11.2026): jede Pose auch als rechte Seite, auch ohne eigene Spiegel-Datei
SPIEGEL_ZUSATZ = "#gespiegelt"


def pose_teilen(rel):
    """„…/Pose.duf#gespiegelt“ → („…/Pose.duf“, True): die rechte Seite einer Pose, die keine eigene Spiegel-Datei
    hat (alle Grundposen). Sonst (rel, False)."""
    if isinstance(rel, str) and rel.endswith(SPIEGEL_ZUSATZ):
        return rel[: -len(SPIEGEL_ZUSATZ)], True
    return rel, False


def _spiegel_partner(name, namen):
    """l_thigh ↔ r_thigh (Genesis 9), lThighBend ↔ rThighBend (Genesis 8); Knochen der Mitte bleiben."""
    if name[:2] in ("l_", "r_"):
        neu = ("r_" if name[0] == "l" else "l_") + name[2:]
        return neu if neu in namen else name
    if len(name) > 1 and name[0] in "lr" and name[1].isupper():
        neu = ("r" if name[0] == "l" else "l") + name[1:]
        return neu if neu in namen else name
    return name


def pose_spiegeln(rig):
    """Spiegelt die Pose der Figur links ↔ rechts: Jeder Knochen bekommt die gespiegelte Bewegung seines Partners
    (Knochen der Mitte ihre eigene). Gerechnet im Raum des Skeletts, darum egal, wie die Achsen der einzelnen
    Knochen liegen – nur die Grundhaltung muss symmetrisch sein (bei DAZ-Figuren ist sie das)."""
    from mathutils import Matrix
    S = Matrix.Diagonal((-1.0, 1.0, 1.0, 1.0))  # Spiegel an der Mitte der Figur (x = 0 im Skelett)
    knochen = rig.pose.bones
    namen = {k.name for k in knochen}
    jetzt = {k.name: k.matrix.copy() for k in knochen}
    ruhe = {k.name: k.bone.matrix_local.copy() for k in knochen}
    # wo jeder Knochen hin soll: die Bewegung des Partners (jetzt · ruhe⁻¹), gespiegelt, auf die eigene Ruhelage
    ziel = {}
    for k in knochen:
        q = _spiegel_partner(k.name, namen)
        ziel[k.name] = S @ jetzt[q] @ ruhe[q].inverted() @ S @ ruhe[k.name]
    # daraus die eigene Drehung/Verschiebung jedes Knochens gegenüber seinem Eltern-Knochen
    for k in knochen:
        if k.parent:
            p = k.parent.name
            k.matrix_basis = (ruhe[p].inverted() @ ruhe[k.name]).inverted() @ ziel[p].inverted() @ ziel[k.name]
        else:
            k.matrix_basis = ruhe[k.name].inverted() @ ziel[k.name]


IRIS = "Runtime/Textures/DAZ/Characters/Genesis9/Base/Eyes/Split/Genesis9_Eyes_Iris_%s%s.png"


def augen_setzen(rig, augen):
    """Augenfarbe: Iris-Bild der Genesis-9-Augen tauschen (id 01–16 aus augen.json). Gibt die Anzahl getauschter Bilder."""
    nr = "%02d" % int(augen)
    getauscht = 0
    for ob in bpy.data.objects:
        if ob.type != "MESH" or ob.parent != rig or "Eyes" not in ob.name:
            continue
        for slot in ob.material_slots:
            m = slot.material
            if not (m and m.use_nodes):
                continue
            for n in m.node_tree.nodes:
                if n.type != "TEX_IMAGE" or not n.image or "_Eyes_Iris_" not in n.image.filepath:
                    continue
                neu = pfad_in_bibliothek(IRIS % (nr, "_NM" if "_NM" in n.image.filepath else ""))
                if neu:
                    farbraum = n.image.colorspace_settings.name
                    n.image = bpy.data.images.load(neu, check_existing=True)
                    n.image.colorspace_settings.name = farbraum
                    getauscht += 1
    rig["ki_augen"] = nr
    return getauscht


def naegel_hex(wert):
    """'#rrggbb' → 'rrggbb' (klein) oder '' bei leer/ungültig."""
    h = str(wert or "").strip().lstrip("#").lower()
    return h if len(h) == 6 and all(c in "0123456789abcdef" for c in h) else ""


def naegel_setzen(rig, body, wert):
    """Nagellack: Farbe deckend + leichter Glanz auf Finger- und Fußnägel (Materialkopie). Gibt die Materialnamen."""
    h = naegel_hex(wert)
    if not h:
        return []
    lack = [((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (0, 2, 4)]  # sRGB → linear
    fertig = []
    for slot in body.material_slots:
        m = slot.material
        if not (m and m.use_nodes and "nail" in m.name.lower()):
            continue
        slot.material = m = m.copy()
        for bsdf in [n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"]:
            eingang = bsdf.inputs["Base Color"]
            if eingang.is_linked:
                mix = m.node_tree.nodes.new("ShaderNodeMix")
                mix.data_type = "RGBA"
                mix.inputs["Factor"].default_value = 1.0  # deckender Lack
                m.node_tree.links.new(eingang.links[0].from_socket, mix.inputs[6])
                mix.inputs[7].default_value = (*lack, 1)
                m.node_tree.links.new(mix.outputs[2], eingang)
            else:
                eingang.default_value = (*lack, 1)
            for name, w in (("Roughness", 0.25), ("Coat Weight", 0.3), ("Coat Roughness", 0.08)):
                if name in bsdf.inputs and not bsdf.inputs[name].is_linked:
                    bsdf.inputs[name].default_value = w
            if "Subsurface Weight" in bsdf.inputs and not bsdf.inputs["Subsurface Weight"].is_linked:
                bsdf.inputs["Subsurface Weight"].default_value = 0.0
        for g in m.node_tree.nodes:  # DAZ-Glanzschicht (Dual Lobe) legt sonst weißen Glanz voll über den Lack
            if g.type == "GROUP" and g.node_tree and "Dual Lobe" in g.node_tree.name and "Fac" in g.inputs:
                g.inputs["Fac"].default_value = 0.25
        fertig.append(m.name)
    rig["ki_naegel"] = h
    return fertig


# --- Aussehen (Hendrik 20.11.2026): Brauenfarbe, Lippen, Make-up, Lidstrich, Kopf-Mischung, Größe/Proportionen.
# Die Auswahl steht in aussehen.json; daz_figur.py backt alles beim Figurbau fest ein (eigene gw-*.blend je Wahl).
AUSSEHEN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "aussehen.json")
ASYMMETRIE = "data/Daz 3D/Genesis 9/Base/Morphs/Daz 3D/Head Asymmetry"
PROPORTION = "data/Daz 3D/Genesis 9/Base/Morphs/Daz 3D/Base Proportion"
GROESSE_SKALA = 0.08  # Größe ±1 = ±8 %: DAZ skaliert dafür die ganze Figur (Genesis9 scale), dazu „Proportion Height“
GROESSE_FORM = 0.32  # passender Wert für die Form „body_bs_ProportionHeight“ (DAZ: 1 = +25 % Größe)


def aussehen_eintrag(art, id_):
    """Ein Eintrag aus aussehen.json ({"id", "name", …}) oder None."""
    try:
        with open(AUSSEHEN, encoding="utf-8") as fh:
            liste = json.load(fh).get(art, [])
    except (OSError, ValueError):
        return None
    return next((e for e in liste if e.get("id") == id_), None)


def _formeln(pfad):
    """Mischform von Genesis 9 (z. B. Kat Head): {Form: Faktor} aus den Formeln der .dsf."""
    from urllib.parse import unquote
    out = {}
    for m in duf_laden(pfad).get("modifier_library", []):
        for f in m.get("formulas", []):
            ziel = unquote(f.get("output", "")).split("#")[-1].split("?")[0]
            ops = f.get("operations", [])
            faktor = next((o["val"] for o in ops if o.get("op") == "push" and "val" in o), None)
            if ziel and faktor is not None and any(o.get("op") == "mult" for o in ops):
                out[ziel] = out.get(ziel, 0.0) + float(faktor)
    return out


def _form_datei(name):
    for ordner in (ASYMMETRIE, PROPORTION):
        pfad = pfad_in_bibliothek(ordner + "/" + name + ".dsf")
        if pfad:
            return pfad
    return None


def formen_werte(kopf, koerper):
    """Kopf-Mischung ({"kat": 0.5}) und Körper ({"groesse": 0.5, "beine": 0.3}) → ({Form: Wert}, Skala der Figur).

    Die Kopf-Mischungen der Genesis-9-Figuren sind Rezepte aus den Asymmetrie- und Proportions-Formen; sie werden
    hier zusammengezählt und auf den erlaubten Bereich der Form begrenzt."""
    werte = {}
    for id_, w in (kopf or {}).items():
        e = aussehen_eintrag("kopf", id_)
        pfad = pfad_in_bibliothek(e["datei"]) if e else None
        if not pfad:
            continue
        for form, faktor in _formeln(pfad).items():
            if form.startswith(("head_bs_Asymmetry", "body_bs_Proportion")):
                werte[form] = werte.get(form, 0.0) + faktor * float(w)
    skala = 1.0
    for id_, w in (koerper or {}).items():
        if id_ == "groesse":
            skala = 1.0 + GROESSE_SKALA * float(w)
            werte["body_bs_ProportionHeight"] = werte.get("body_bs_ProportionHeight", 0.0) + GROESSE_FORM * float(w)
            continue
        e = aussehen_eintrag("koerper", id_)
        if e and e.get("morph"):
            werte[e["morph"]] = werte.get(e["morph"], 0.0) + float(e.get("faktor", 1)) * float(w)
    fertig = {}
    for form, w in werte.items():
        pfad = _form_datei(form)
        if not pfad:
            continue
        kanal = duf_laden(pfad)["modifier_library"][0].get("channel", {})
        w = max(float(kanal.get("min", -1)), min(float(kanal.get("max", 1)), w))
        if abs(w) > 1e-4:
            fertig[form] = round(w, 4)
    return fertig, skala


def _punkte(ob):
    """Punkte nach Formen und Skelett (die Figur steht in der Ruhelage) im Raum des Netzes."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    pts = [v.co.copy() for v in me.vertices]
    ev.to_mesh_clear()
    return pts


def _treiber_aktualisieren(rig, netze, api):
    for _ in range(3):  # Ketten: Regler → (fin) → HdOffset / Formen
        api.update_drivers(rig)
        for m in netze:
            if m.data.shape_keys:
                api.update_drivers(m)
        bpy.context.view_layer.update()


def formen_einbacken(rig, body, werte, skala=1.0, log=log):
    """DAZ-Formen fest in die Figur: laden (Importer), auf Kleidung/Gesichtsteile übertragen, Regler setzen – und das
    Skelett mitführen, damit Gelenke, Haare (am Kopfknochen) und Posen stimmen.

    Das Skelett: Jede Form mit Gelenk-Verschiebung (DAZ „ERC“, center_point) treibt beim Importer mit
    ercMethod=ARMATURE_ALL den Knochen-Wert HdOffset. Die Ruhelage wird um die Änderung von HdOffset verschoben
    (nicht um den ganzen Wert – der Charakter selbst steckt schon in der Ruhelage, daz.morph_armature würde ihn
    doppelt rechnen). Knochen ohne eigene DAZ-Formel (Twist-Knochen, Augen, Zunge, Brustmuskel) folgen ihren
    Netzpunkten, Knochen ganz ohne Punkte ihrem Elternknochen."""
    from mathutils import Vector
    settings, api, morphing = importer()
    settings.GS.ercMethod = "ARMATURE_ALL"
    werte = dict(werte or {})
    if werte:
        fehlen = [n for n in werte if n not in rig.keys()]
        ordner = {}
        for n in fehlen:
            pfad = _form_datei(n)
            if pfad:
                ordner.setdefault(os.path.dirname(pfad), []).append(os.path.basename(pfad))
        vorher = {k.name for k in body.data.shape_keys.key_blocks} if body.data.shape_keys else set()
        for verz, dateien in ordner.items():
            aktiv(rig)
            r = bpy.ops.daz.import_custom_morphs(directory=verz, files=[{"name": f} for f in sorted(dateien)])
            log("Formen geladen:", os.path.basename(verz), len(dateien), r)
        neu = [k.name for k in body.data.shape_keys.key_blocks if k.name not in vorher]
        uebertragen = [n for n in werte if n in body.data.shape_keys.key_blocks]
        andere = [o for o in bpy.data.objects if o.type == "MESH" and o != body and o.data.polygons and (
            o.parent == rig or (o.parent and o.parent.parent == rig))
            and any(m.type == "ARMATURE" and m.object == rig for m in o.modifiers)]
        morphing.transferShapesToMeshes(bpy.context, body, andere, uebertragen, useDrivers=True, useOverwrite=False)
        log("Formen übertragen:", len(uebertragen), "auf", [o.name for o in andere], "| neu:", len(neu))
        netze = [body] + andere
        _treiber_aktualisieren(rig, netze, api)

        gesteuert = {fc.data_path.split('"')[1] for fc in (rig.animation_data.drivers if rig.animation_data else [])
                     if fc.data_path.endswith(".HdOffset")}
        h0 = {pb.name: Vector(pb.HdOffset) for pb in rig.pose.bones}
        vor = {o.name: _punkte(o) for o in netze}
        for n, w in werte.items():
            if n in rig.keys():
                rig[n] = w
            else:
                log("Form fehlt:", n)
        _treiber_aktualisieren(rig, netze, api)
        h1 = {pb.name: Vector(pb.HdOffset) for pb in rig.pose.bones}
        nach = {o.name: _punkte(o) for o in netze}

        # Verschiebung je Knochen im Raum des Skeletts
        massstab = 0.01  # DAZ-cm → m, wie runtime/morph_armature.py (DazScale)
        zum_skelett = rig.matrix_world.inverted()

        gruppen = {}  # Netz → {Gruppenindex: [Punkte mit Gewicht > 0,5]}
        for o in netze:
            g = gruppen[o.name] = {}
            for v in o.data.vertices:
                for e in v.groups:
                    if e.weight > 0.5:
                        g.setdefault(e.group, []).append(v.index)

        def aus_netz(name):
            summe, anzahl = Vector(), 0
            for o in netze:
                vg = o.vertex_groups.get(name)
                if not vg or vg.index not in gruppen[o.name]:
                    continue
                m3 = (zum_skelett @ o.matrix_world).to_3x3()
                a, b = vor[o.name], nach[o.name]
                for i in gruppen[o.name][vg.index]:
                    summe += m3 @ (b[i] - a[i])
                    anzahl += 1
            return summe / anzahl if anzahl else None

        versatz = {}
        reihe, offen = [], [pb for pb in rig.pose.bones if not pb.parent]
        while offen:  # Eltern vor ihren Kindern
            pb = offen.pop(0)
            reihe.append(pb)
            offen += list(pb.children)
        for pb in reihe:
            if pb.name in gesteuert:
                d = h1[pb.name] - h0[pb.name]
                versatz[pb.name] = massstab * Vector((d[0], -d[2], d[1]))
            else:
                d = aus_netz(pb.name)
                versatz[pb.name] = d if d is not None else (versatz.get(pb.parent.name, Vector()) if pb.parent else Vector())
        groesst = max(versatz.items(), key=lambda kv: kv[1].length)
        log("Skelett mitgeführt: %d Knochen, größte Verschiebung %s %.1f cm" % (
            sum(1 for v in versatz.values() if v.length > 1e-5), groesst[0], groesst[1].length * 100))
        aktiv(rig)
        modus = rig.mode
        bpy.ops.object.mode_set(mode="EDIT")
        for eb in rig.data.edit_bones:
            d = versatz.get(eb.name)
            if d is not None and d.length > 1e-7:
                eb.head += d
                eb.tail += d
        for eb in rig.data.edit_bones:
            if eb.use_connect and eb.parent:
                eb.parent.tail = eb.head.copy()
        bpy.ops.object.mode_set(mode=modus if modus != "EDIT" else "OBJECT")
        bpy.context.view_layer.update()
        rig["ki_formen"] = json.dumps(werte, sort_keys=True)
    if abs(skala - 1.0) > 1e-4:
        rig.scale = (rig.scale[0] * skala, rig.scale[1] * skala, rig.scale[2] * skala)
        rig["ki_skala"] = skala
        log("Größe: Figur × %.3f" % skala)
    return werte


def _srgb_linear(c):
    return [(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c]


def schminke_lesen(pfad):
    """Make-up-Preset (DAZ PBRSkin „Makeup“-Kanal, Material Head) → {Kanal: Wert}."""
    from urllib.parse import unquote
    werte = {}
    for a in duf_laden(pfad).get("scene", {}).get("animations", []):
        u = unquote(a.get("url", ""))
        if "#materials/Head:" in u and "image_modification" not in u:
            werte[u.split("channels/")[-1]] = a["keys"][0][1]
    return werte


def schminke_setzen(rig, body, presets):
    """Make-up-Schichten (Eight: Make-up-Set, Lippen, Lidstrich) übereinander auf das Kopf-Material – wie der
    Nagellack eine Materialkopie: je Schicht mischt Maske × Stärke die Farbe (oder das Farbbild × Farbe) über die
    Haut. In DAZ hat der Kopf nur eine Make-up-Schicht; hier liegen sie in der Reihenfolge der Liste übereinander.
    Gibt die Namen der angelegten Schichten."""
    slot = next((s for s in body.material_slots if s.material and s.material.use_nodes
                 and (s.material.name.split(".")[0] in ("Head", "KI Head"))), None)
    if slot is None or not presets:
        return []
    slot.material = m = slot.material.copy()
    nt = m.node_tree
    bsdfs = [n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"]
    quellen = {}
    for b in bsdfs:
        e = b.inputs["Base Color"]
        quellen[b.name] = e.links[0].from_socket if e.is_linked else None
    fertig = []
    for preset in presets:
        pfad = pfad_in_bibliothek(preset)
        if not pfad:
            log("Make-up fehlt:", preset)
            continue
        w = schminke_lesen(pfad)
        if not w.get("Makeup Enable/value", True) or not w.get("Makeup Weight/image_file"):
            continue
        maske_pfad = pfad_in_bibliothek(w["Makeup Weight/image_file"])
        if not maske_pfad:
            continue
        maske = nt.nodes.new("ShaderNodeTexImage")
        maske.image = bpy.data.images.load(maske_pfad, check_existing=True)
        maske.image.colorspace_settings.name = "Non-Color"
        staerke = nt.nodes.new("ShaderNodeMath")
        staerke.operation = "MULTIPLY"
        staerke.inputs[1].default_value = float(w.get("Makeup Weight/value", 1))
        nt.links.new(maske.outputs["Color"], staerke.inputs[0])
        farbe = (*_srgb_linear(w.get("Makeup Base Color/value") or [1, 1, 1]), 1)
        farbbild = None
        if w.get("Makeup Base Color/image_file") and pfad_in_bibliothek(w["Makeup Base Color/image_file"]):
            bild = nt.nodes.new("ShaderNodeTexImage")
            bild.image = bpy.data.images.load(pfad_in_bibliothek(w["Makeup Base Color/image_file"]), check_existing=True)
            tint = nt.nodes.new("ShaderNodeMix")
            tint.data_type, tint.blend_type = "RGBA", "MULTIPLY"
            tint.inputs["Factor"].default_value = 1.0
            nt.links.new(bild.outputs["Color"], tint.inputs[6])
            tint.inputs[7].default_value = farbe
            farbbild = tint.outputs[2]
        for b in bsdfs:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.label = "KI Make-up " + os.path.basename(pfad)[:-4]
            nt.links.new(staerke.outputs[0], mix.inputs["Factor"])
            if quellen[b.name] is not None:
                nt.links.new(quellen[b.name], mix.inputs[6])
            else:
                mix.inputs[6].default_value = b.inputs["Base Color"].default_value
            if farbbild is not None:
                nt.links.new(farbbild, mix.inputs[7])
            else:
                mix.inputs[7].default_value = farbe
            quellen[b.name] = mix.outputs[2]
        fertig.append(os.path.basename(pfad)[:-4])
    for b in bsdfs:
        if quellen[b.name] is not None:
            nt.links.new(quellen[b.name], b.inputs["Base Color"])
    rig["ki_schminke"] = json.dumps(fertig, ensure_ascii=False)
    return fertig
