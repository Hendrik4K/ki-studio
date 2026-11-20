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


FUSS_KNOCHEN = ("foot", "toe", "metatarsal")


def fusspose_aus_kleidung(kleidung):
    """Die Fußhaltung, die Schuhe mitbringen (High Heels: Fuß 30° gestreckt, Zehen −25°): DAZ setzt sie beim Anziehen
    über „@selection“ auf die Figur, der Blender-Importer übergeht sie. → {"l_foot": {"x": 30, …}, …} oder {}."""
    from urllib.parse import unquote
    fuss = {}
    for rel in kleidung or []:
        pfad = pfad_in_bibliothek(rel)
        if not pfad:
            continue
        try:
            d = duf_laden(pfad)
        except (OSError, ValueError):
            continue
        eigen = {}
        for a in d.get("scene", {}).get("animations", []):
            url = unquote(a.get("url", ""))
            if not url.startswith("name://@selection/") or ":?rotation/" not in url:
                continue
            knochen, rest = url[len("name://@selection/"):].split(":?rotation/", 1)
            achse = rest.split("/")[0]
            wert = (a.get("keys") or [[0, 0]])[0][1]
            if any(t in knochen for t in FUSS_KNOCHEN) and achse in "xyz" and isinstance(wert, (int, float)):
                eigen.setdefault(knochen, {})[achse] = float(wert)
        if any(abs(w) > 0.5 for k in eigen.values() for w in k.values()):
            fuss.update(eigen)  # nur Schuhe, die den Fuß wirklich biegen (flache Schuhe tragen lauter Nullen)
    return fuss


def fusspose_anwenden(rig, fuss):
    """Fußhaltung (aus fusspose_aus_kleidung) auf die Figur – nach der Körperpose, nur Füße und Zehen ändern sich
    (import_pose leert die übrige Pose nicht). Als kleine DAZ-Posen-Datei, damit der Importer die Achsen umrechnet."""
    import tempfile
    if not fuss:
        return False
    anim = [{"url": "%s:/data/Daz%%203D/Genesis%%209/Base/Genesis9.dsf#%s?rotation/%s/value" % (k, k, ax),
             "keys": [[0, werte.get(ax, 0.0)]]} for k, werte in sorted(fuss.items()) for ax in "xyz"]
    daten = {"file_version": "0.6.0.0", "asset_info": {"id": "/KI-Studio/Fusspose.duf", "type": "preset_pose"},
             "scene": {"animations": anim}}
    ordner = tempfile.mkdtemp(prefix="ki-fusspose-")
    datei = os.path.join(ordner, "KI Fusspose.duf")
    try:
        with open(datei, "w", encoding="utf-8") as fh:
            json.dump(daten, fh)
        aktiv(rig)
        r = bpy.ops.daz.import_pose(directory=ordner, files=[{"name": os.path.basename(datei)}])
    finally:
        try:
            os.remove(datei)
            os.rmdir(ordner)
        except OSError:
            pass
    bpy.context.view_layer.update()
    return "FINISHED" in r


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


# --- Gelenkkorrekturen der Kleidung (21.11.2026): Importer-Fehler „Regler hängen auf 1“ (GitHub #125)
# Zwei Fehler, beide mit Kleidung, die eigene Gelenkkorrekturen mitbringt (G9 Base Shorts, Angie Jeans, Arbeitsoverall):
# 1. Die Hilfsregler „l_thigh:CTRLMD_N_ZRotate_90“ (= Oberschenkel-Drehung ÷ 90°) bekommen keinen Knochen-Treiber,
#    sondern einen festen Schieber auf 1 → „body_cbs_thigh_z90n_lr“ der Shorts ist im Stehen voll an, Haut sticht durch.
# 2. Die Korrekturen des Körpers mit gleichem Namen (body_cbs_thigh_z90p_l …) verlieren beim Laden der Kleidung ihren
#    Knochen-Treiber, weil die Kleidung eine Datei ohne Formel mitbringt → beim Beinspreizen fehlt die Korrektur.
import math  # noqa: E402
import re  # noqa: E402

# auch mit Vorsatz der Figur („Genesis9/r_thigh:CTRLMD_N_XRotate_n115“, Number 08 Outfit: „Thighs Bend“ stand fest an)
CTRLMD = re.compile(r"^(?:[^:]*/)?(?P<knochen>[A-Za-z0-9_]+):CTRLMD_N_(?P<achse>[XYZ])Rotate_(?P<neg>n?)(?P<grad>\d+(?:_\d+)?)$")


def _fin_treiber(rig):
    ad = rig.data.animation_data
    return [fc for fc in (ad.drivers if ad else []) if fc.data_path.startswith('["') and fc.data_path.endswith('(fin)"]')]


def _hat_knochen(fc):
    return any(v.type == "TRANSFORMS" for v in fc.driver.variables)


def treiber_merken(rig):
    """Die Knochen-Treiber der Figur (Gelenkkorrekturen), bevor Kleidung dazukommt – für treiber_wiederherstellen."""
    gemerkt = {}
    for fc in _fin_treiber(rig):
        if _hat_knochen(fc):
            gemerkt[fc.data_path] = (fc.driver.expression, [
                (v.name, v.type, [(t.id_type, t.id, t.bone_target, t.transform_type, t.rotation_mode, t.transform_space,
                                   t.data_path) for t in v.targets]) for v in fc.driver.variables])
    return gemerkt


def _treiber_ersetzen(fc, ausdruck, variablen):
    """Ausdruck und Variablen eines Treibers tauschen – die Kurve selbst (Grenzen 0…1) bleibt, wie der Importer sie baut."""
    while fc.driver.variables:
        fc.driver.variables.remove(fc.driver.variables[0])
    for name, art, ziele in variablen:
        v = fc.driver.variables.new()
        v.name, v.type = name, art
        for t, (id_type, id_, knochen, tfm, modus, raum, pfad) in zip(v.targets, ziele):
            if art == "SINGLE_PROP":
                t.id_type = id_type
            t.id = id_
            if art == "TRANSFORMS":
                t.bone_target, t.transform_type, t.rotation_mode, t.transform_space = knochen, tfm, modus, raum
            else:
                t.data_path = pfad
    fc.driver.expression = ausdruck


def treiber_wiederherstellen(rig, gemerkt):
    """Fehler 2: Korrekturen, die vor der Kleidung an einem Knochen hingen und jetzt nur noch an einem Schieber,
    bekommen ihren alten Treiber zurück (wie in DAZ: die Kleidung folgt der Korrektur des Körpers)."""
    fertig = []
    for fc in _fin_treiber(rig):
        alt = gemerkt.get(fc.data_path)
        if alt and not _hat_knochen(fc):
            _treiber_ersetzen(fc, *alt)
            fertig.append(fc.data_path[2:-7])
    return fertig


def ctrlmd_reparieren(rig):
    """Fehler 1: „<knochen>:CTRLMD_N_<Achse>Rotate_<n?><Grad>“ ohne Knochen-Treiber an die Knochendrehung hängen.
    In der DAZ-Formel ist der Wert Drehung × 1/Grad (90° → 1, „n“ = Gegenrichtung). Die Achse rechnet der Importer
    selbst um (getBoneVector), genau wie bei den Oberarm-Reglern, die er richtig baut: clamp(0.637*A,0,1)."""
    import importlib
    lm = importlib.import_module(IMPORTER + ".load_morph")
    dr = importlib.import_module(IMPORTER + ".driver")
    fertig = []
    for fc in _fin_treiber(rig):
        roh = fc.data_path[2:-7]
        m = CTRLMD.match(roh)
        if not m or _hat_knochen(fc):
            continue
        pb = rig.pose.bones.get(m["knochen"])
        if pb is None:
            continue
        faktor = (-1.0 if m["neg"] else 1.0) / float(m["grad"].replace("_", "."))  # je Grad
        uvec = lm.getBoneVector(faktor * 180.0 / math.pi, "XYZ".index(m["achse"]), pb)  # je Bogenmaß, Blender-Achsen
        n = max(range(3), key=lambda i: abs(uvec[i]))
        _treiber_ersetzen(fc, "clamp(%.3f*A,0,1)" % uvec[n], [])
        dr.addTransformVar(fc, "A", "ROT_" + "XYZ"[n], rig, rig, pb.name)
        for ob in (rig, rig.data):  # der alte Schieber (stand fest auf 1) wird nicht mehr gelesen – trotzdem auf 0
            if roh in ob.keys():
                ob[roh] = 0.0
        fertig.append("%s → %s %s" % (roh, fc.driver.expression, "ROT_" + "XYZ"[n]))
    return fertig


# --- Schicht und Abstand der Kleidung (21.11.2026): Stufe A aus dem Expertenbericht
# Jedes Stück bekommt eine Schicht 0–4 (0 Unterwäsche, 1 eng, 2 normal, 3 darüber, 4 außen/Zubehör). Beim Figurbau wird
# es um Schicht × Abstand von der Haut weg aufgebläht – mit der Form „Expand All“ des Herstellers (von Hand gebaut,
# ändert die Form nicht), sonst „Loosen All“, sonst mit einer eigenen Form „von der Haut weg“.
# Abstand von der Haut = Faktor × Abstand: jede Schicht liegt einen halben Abstand weiter außen als die darunter
# (Standard 2 mm: Unterwäsche 1 mm, eng 2 mm, normal 3 mm, darüber 4 mm, außen 5 mm)
SCHICHT_FAKTOR = (0.5, 1.0, 1.5, 2.0, 2.5)
from daz_bibliothek import ABSTAND_STANDARD, schicht_vorschlag  # noqa: E402,F401  (reines Python)
AUFBLAEH_NAMEN = re.compile(r"^(ly )?(body_bs_)?expand ?all\.dsf$", re.I)
LOCKER_NAMEN = re.compile(r"^(ly )?(body_bs_)?loosen ?all\.dsf$", re.I)


def _datenordner(rel):
    """Die data/-Ordner eines Kleidungsstücks (aus den Verweisen seiner .duf)."""
    from urllib.parse import unquote
    pfad = pfad_in_bibliothek(rel)
    if not pfad:
        return []
    try:
        d = duf_laden(pfad)
    except (OSError, ValueError):
        return []
    ordner = []
    for knoten in d.get("scene", {}).get("nodes", []):
        url = unquote(knoten.get("url", "")).split("#")[0]
        if url.startswith("/data/") and url.lower().endswith(".dsf"):
            echt = pfad_in_bibliothek(os.path.dirname(url))
            if echt and echt not in ordner:
                ordner.append(echt)
    return ordner


def _form_dateien(ordner, muster):
    funde = []
    for o in ordner:
        for wurzel, _u, dateien in os.walk(os.path.join(o, "Morphs")):
            funde += [os.path.join(wurzel, f) for f in sorted(dateien) if muster.match(f)]
    return funde


def _deltas(pfad):
    """(Punktzahl, [(index, Vektor in m, Blender-Achsen)]) einer DAZ-Form."""
    from mathutils import Vector
    mod = duf_laden(pfad)["modifier_library"][0]
    morph = mod.get("morph", {})
    werte = [(int(i), 0.01 * Vector((x, -z, y))) for i, x, y, z in morph.get("deltas", {}).get("values", [])]
    return morph.get("vertex_count"), werte


def _neue_form(ob, name, verschiebung):
    if not ob.data.shape_keys:
        ob.shape_key_add(name="Basis", from_mix=False)
    alt = ob.data.shape_keys.key_blocks.get(name)
    if alt:
        ob.shape_key_remove(alt)
    sk = ob.shape_key_add(name=name, from_mix=False)
    basis = ob.data.shape_keys.key_blocks[0]
    for i, v in verschiebung:
        sk.data[i].co = basis.data[i].co + v
    return sk


def _ausgewertet_punkte(ob):
    """Weltkoordinaten der Punkte nach Formen und Skelett, ohne Unterteilung (gleiche Reihenfolge wie das Netz)."""
    subs = [(m, m.show_viewport) for m in ob.modifiers if m.type == "SUBSURF"]
    for m, _s in subs:
        m.show_viewport = False
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    pts = [ob.matrix_world @ v.co for v in me.vertices]
    ev.to_mesh_clear()
    for m, s in subs:
        m.show_viewport = s
    return pts


def koerper_baum(body):
    """BVH-Baum der Haut, wie sie gerade aussieht (Formen und Pose, ohne Unterteilung)."""
    from mathutils.bvhtree import BVHTree
    return BVHTree.FromPolygons(_ausgewertet_punkte(body), [tuple(p.vertices) for p in body.data.polygons])


def _weg_von_haut(ob, baum):
    """Eigene Aufbläh-Form für Stücke ohne „Expand All“: jeder Punkt 1 cm in Richtung der Hautnormale an der nächsten
    Körperstelle (so wandern auch die Innenseiten dicker Stoffe nach außen, nicht in den Körper)."""
    inv = ob.matrix_world.inverted().to_3x3()
    werte = []
    for i, p in enumerate(_ausgewertet_punkte(ob)):
        treffer = baum.find_nearest(p, 0.08)
        if treffer[0] is not None:
            werte.append((i, inv @ (treffer[1].normalized() * 0.01)))
    return werte


def abstand_setzen(stuecke, body, schichten, abstand_mm, log=log, eigene=()):
    """Stufe A: jedes Kleidungsstück um SCHICHT_FAKTOR[Schicht] × Abstand (mm) von der Haut weg.
    stuecke = [(rel, [Objekte])], schichten = {rel: 0…4}; ein Set (eine Datei mit mehreren Stücken, z. B. „Number 08
    Outfit“ = Mantel + Body) bekommt je Teil den Vorschlag nach dessen Namen – außer die Schicht ist von Hand gewählt
    (eigene = die Stücke mit eigener Wahl). Die Form bleibt in der Figur („KI Abstand“, Wert änderbar);
    am Objekt stehen ki_schicht, ki_abstand_mm (Ziel) und ki_abstand_je_1 (mm bei Formwert 1) für spätere Schritte."""
    import statistics
    bericht = []
    baum = None
    for rel, objekte in stuecke:
        ordner = _datenordner(rel)
        ist_set = len(ordner) > 1 and rel not in eigene
        aufblaeh = _form_dateien(ordner, AUFBLAEH_NAMEN) or _form_dateien(ordner, LOCKER_NAMEN)
        for ob in objekte:
            if ob.type != "MESH" or not ob.data.polygons:
                continue
            if ob.parent and ob.parent.type == "MESH":
                continue  # Kleinteil an einem Stück (Reißverschluss, Niete am Punkt des Mantels): wandert mit ihm
            schicht = max(0, min(4, int(schicht_vorschlag(ob.name + ".duf") if ist_set else schichten.get(rel, 2))))
            ziel = abstand_mm * SCHICHT_FAKTOR[schicht]
            n = len(ob.data.vertices)
            quelle, werte = None, None
            for pfad in aufblaeh:
                try:
                    zahl, d = _deltas(pfad)
                except (OSError, ValueError, KeyError, IndexError):
                    continue
                if zahl == n and d:
                    quelle, werte = os.path.basename(pfad), d
                    break
            if werte is None:  # kein passendes „Expand All“: eigene Form von der Haut weg
                baum = baum or koerper_baum(body)
                werte = _weg_von_haut(ob, baum)
                quelle = "eigene Form (von der Haut weg)"
            je_1 = statistics.median(v.length for _i, v in werte) * 1000 if werte else 0
            if not je_1:
                continue
            sk = _neue_form(ob, "KI Abstand", werte)
            sk.slider_max = 3.0
            sk.value = max(0.0, min(3.0, ziel / je_1))
            ob["ki_schicht"], ob["ki_abstand_mm"], ob["ki_abstand_je_1"] = schicht, round(ziel, 2), round(je_1, 3)
            bericht.append("%s: Schicht %d, %.1f mm (%s, 1 = %.1f mm → %.2f)" % (ob.name, schicht, ziel, quelle, je_1,
                                                                                sk.value))
    for b in bericht:
        log("Abstand:", b)
    return bericht
