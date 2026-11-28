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
    teile = [t for t in unquote(rel).replace("\\", "/").split("/") if t]

    def suchen(pfad, rest):
        # gleiche Ordner in zwei Schreibweisen („Runtime/Textures/Daz“ und „…/DAZ“ aus verschiedenen Paketen,
        # 21.11.2026): erst die genaue Schreibweise, dann die anderen – nicht nur die zuletzt gelistete
        if not rest:
            return pfad if os.path.exists(pfad) else None
        try:
            eintraege = os.listdir(pfad)
        except OSError:
            return None
        klein = rest[0].lower()
        for echt in sorted((e for e in eintraege if e.lower() == klein), key=lambda e: e != rest[0]):
            gefunden = suchen(os.path.join(pfad, echt), rest[1:])
            if gefunden:
                return gefunden
        return None

    return suchen(INHALT, teile)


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
        if neu in namen:
            return neu
        # Kleidung mit eigener Schreibweise (XF Sunshine Top: „l_Forearmtwist1“ statt „l_forearmtwist1“, 26.11.2026):
        # der Importer legt dafür einen zweiten Knochen an. Ohne Partner spiegelte er sich selbst → Ärmel als Schlauch.
        klein = neu.lower()
        return next((n for n in sorted(namen) if n.lower() == klein), name)
    if len(name) > 1 and name[0] in "lr" and name[1].isupper():
        neu = ("r" if name[0] == "l" else "l") + name[1:]
        return neu if neu in namen else name
    return name


FUSS_KNOCHEN = ("foot", "toe", "metatarsal")


def fusspose_aus_kleidung(kleidung):
    """Die Fußhaltung, die Schuhe mitbringen (High Heels: Fuß 30° gestreckt, Zehen −25°): DAZ setzt sie beim Anziehen
    über „@selection“ auf die Figur, der Blender-Importer übergeht sie. → {"l_foot": {"x": 30, …}, …} oder {}."""
    from urllib.parse import unquote
    import re
    FLACHE_SCHUHE = re.compile(r"shoes?|boots?|footwear|sneakers?|sandals?|loafers?|slippers?|greaves", re.I)
    fuss = {}
    flach = False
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
        elif "Genesis 9" in rel and FLACHE_SCHUHE.search(os.path.basename(rel)):
            flach = True
    if not fuss and flach:
        # Flache Schuhe (Sneaker, Arbeitsstiefel, Rüstungsschuhe – Hendrik 26.11.2026): Fuß und Zehen gerade stellen.
        # Viele Posen (z. B. Space Valkyrie) strecken den Fuß wie für Absätze – im Sneaker sah das nach High Heels aus.
        fuss = {s + k: {"x": 0.0, "y": 0.0, "z": 0.0} for s in ("l_", "r_") for k in ("foot", "metatarsal", "toes")}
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


def mimik_rezept(mid):
    """Das FACS-Rezept eines Gesichtsausdrucks aus mimik.json (Regler -> Wert). Runde 3 (Hendrik 22.11.2026): Augen und
    Mund lassen sich verbinden – mehrere ids mit „+“ (z. B. „flirtaugen05+flirtmund11“) legen ihre Rezepte zusammen;
    nutzen zwei denselben Regler, gilt der spätere (der Mund). Ein einzelner Ausdruck wie bisher gilt unverändert.
    None, wenn ein Teil unbekannt ist."""
    if not isinstance(mid, str) or not mid:
        return None
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "mimik.json"), encoding="utf-8") as fh:
        rezepte = {a.get("id"): a.get("rezept") or {} for a in json.load(fh).get("ausdruecke", [])}
    zusammen = {}
    for teil in mid.split("+"):
        if teil not in rezepte:
            return None
        zusammen.update(rezepte[teil])
    return zusammen


def aussehen_eintrag(art, id_):
    """Ein Eintrag aus aussehen.json ({"id", "name", …}) oder None."""
    try:
        with open(AUSSEHEN, encoding="utf-8") as fh:
            liste = json.load(fh).get(art, [])
    except (OSError, ValueError):
        return None
    return next((e for e in liste if e.get("id") == id_), None)


# Make-up in Einzelteilen (Kleiderschrank 22.11.2026): Grundierung, Rouge, Lidschatten je für sich, darüber die alten
# Komplett-Sets („makeup“, nur noch für ältere Vorlagen), Lippen und Lidstrich – in dieser Reihenfolge übereinander.
SCHMINK_ARTEN = ("grundierung", "rouge", "lidschatten", "makeup", "lippen", "lidstrich")
# eine eigene Lidstrich-Farbe „#rrggbb“: die Maske des schwarzen Eight-Lidstrichs in dieser Farbe
LIDSTRICH_MASKE = "People/Genesis 9/Characters/Chrryt/Eight/Iray/CHT Eight 9 EyeLiner Black.duf"


def hex_farbe(wert):
    """„#rrggbb“ → [r, g, b] (sRGB 0…1) oder None."""
    if not (isinstance(wert, str) and len(wert) == 7 and wert.startswith("#")):
        return None
    try:
        return [int(wert[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    except ValueError:
        return None


def schminke_schichten(wahl):
    """Die Make-up-Schichten einer Wahl (Rezept oder Gesichts-Vorschau) für schminke_setzen: Presets (auch Listen) und
    für eine eigene Lidstrich-Farbe {"preset": …, "farbe": [r, g, b]}."""
    schichten = []
    for art in SCHMINK_ARTEN:
        wert = wahl.get(art)
        farbe = hex_farbe(wert) if art == "lidstrich" else None
        if farbe:
            schichten.append({"preset": LIDSTRICH_MASKE, "farbe": farbe})
            continue
        e = aussehen_eintrag(art, wert) if wert else None
        if e and e.get("preset"):
            schichten.append(e["preset"])
    return schichten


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


def _lie_ebenen(daten, verweis):
    """Die Bild-Ebenen eines DAZ-Layered-Image („#Makeup Weight_…“ aus image_library): [(Bild, Deckkraft, Modus,
    umkehren)] – ohne die schwarze Hintergrund-Ebene (DAZ legt jedes Teil auf Schwarz)."""
    from urllib.parse import unquote
    name = unquote(str(verweis or "")).lstrip("#")
    lie = next((i for i in daten.get("image_library", []) if i.get("id") == name or i.get("name") == name), None)
    return [(e["url"], float(e.get("transparency", 1)), e.get("operation", "blend_source_over"), bool(e.get("invert")))
            for e in (lie or {}).get("map", []) if e.get("url") and e.get("active", True)]


def schminke_teile(pfad):
    """Ein Make-up-Preset → Liste von Teilen {maske: [(Bild, Stärke)], farbe, farbbild: (Bild, Deckkraft, Modus)|None,
    glanz: {…}|None}. Zwei Arten (21.11.2026):
      - einfache Bilder (Eight): Makeup Weight/image_file × value, Farbbild × Farbe (Modus „multiply“)
      - DAZ-Layered-Image (Amelia 9 HD Makeup Collection, preset_layered_image): Maske und Farbe als Ebenen über
        Schwarz, je mit Deckkraft und Mischmodus; dazu bei „Lips-Glossy“ eine Glanzschicht (Top Coat)."""
    daten = duf_laden(pfad)
    w = schminke_lesen(pfad)
    teile = []
    if w.get("Makeup Enable/value", True) and w.get("Makeup Weight/image_file"):
        teile.append({"art": "eight", "maske": [(w["Makeup Weight/image_file"], float(w.get("Makeup Weight/value", 1)))],
                      "farbe": w.get("Makeup Base Color/value") or [1, 1, 1],
                      "farbbild": ((w["Makeup Base Color/image_file"], 1.0, "blend_multiply")
                                   if w.get("Makeup Base Color/image_file") else None)})
    elif w.get("Makeup Enable/value", True) and w.get("Makeup Weight/image"):
        maske = [(u, t) for u, t, _, umk in _lie_ebenen(daten, w["Makeup Weight/image"]) if not umk]
        farben = _lie_ebenen(daten, w.get("Makeup Base Color/image"))
        if maske:
            teile.append({"art": "lie", "maske": maske, "farbe": w.get("Makeup Base Color/value") or [1, 1, 1],
                          "farbbild": farben[-1][:3] if farben else None})
    if w.get("Top Coat Enable/value") and w.get("Top Coat Weight/image"):
        maske = [(u, t) for u, t, _, umk in _lie_ebenen(daten, w["Top Coat Weight/image"]) if not umk]
        if maske:
            teile.append({"glanz": {"maske": maske, "staerke": float(w.get("Top Coat Weight/value", 1)),
                                    "farbe": w.get("Top Coat Color/value") or [1, 1, 1],
                                    "rauheit": float(w.get("Top Coat Roughness/value", 0)),
                                    "spiegel": float(w.get("Top Coat Reflectivity/value", 0.5))}})
    return teile


# DAZ-Mischmodus der Farb-Ebene → Mischart in Blender. DAZ legt jedes Teil auf Schwarz; „plus“ auf Schwarz ist das Bild
# selbst. Die anderen Modi wirken in DAZ erst, wenn das Make-up-System die Teile in EIN Bild legt (dann über der
# Grundierung) – hier mischen sie mit der Haut darunter, das kommt dem nahe. „color_burn“ als Multiplizieren: Blenders
# Farbig-Nachbelichten macht die Amelia-05-Lippen fast schwarz, im DAZ-Bild sind sie hell nude (CPU-Test 21.11.2026).
LIE_MISCHART = {"blend_source_over": "MIX", "blend_plus": "MIX", "blend_screen": "SCREEN",
                "blend_multiply": "MULTIPLY", "blend_soft_light": "SOFT_LIGHT", "blend_color_burn": "MULTIPLY",
                "blend_overlay": "OVERLAY", "blend_darken": "DARKEN", "blend_lighten": "LIGHTEN"}


def schminke_setzen(rig, body, presets):
    """Make-up-Schichten (Eight: Make-up-Set, Lippen, Lidstrich; Amelia: Grundierung, Rouge, Lidschatten, Lippen,
    Glanz) übereinander auf das Kopf-Material – wie der Nagellack eine Materialkopie: je Schicht mischt Maske × Stärke
    die Farbe (oder das Farbbild) über die Haut. In DAZ hat der Kopf nur eine Make-up-Schicht; hier liegen sie in der
    Reihenfolge der Liste übereinander. Ein Eintrag der Liste darf selbst eine Liste sein (ein Set aus mehreren
    Presets, aussehen.json „preset“: […]). Gibt die Namen der angelegten Schichten."""
    flach = []
    for p in presets or []:
        flach += [x for x in p if x] if isinstance(p, (list, tuple)) else [p] if p else []
    presets = flach  # ein Eintrag {"preset", "farbe"}: das Preset in einer eigenen Farbe (Lidstrich, 22.11.2026)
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

    def bild(rel, nicht_farbe):
        echt = pfad_in_bibliothek(rel)
        if not echt:
            log("Make-up-Bild fehlt:", rel)
            return None
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = bpy.data.images.load(echt, check_existing=True)
        if nicht_farbe:
            n.image.colorspace_settings.name = "Non-Color"
        return n

    def mal(a, b):
        m = nt.nodes.new("ShaderNodeMath")
        m.operation = "MULTIPLY"
        for i, x in enumerate((a, b)):
            if isinstance(x, (int, float)):
                m.inputs[i].default_value = x
            else:
                nt.links.new(x, m.inputs[i])
        return m.outputs[0]

    def maske_von(ebenen, mit_alpha):
        """Maske × Stärke; Layered-Image-Ebenen liegen mit ihrem Alpha über Schwarz (mehrere: übereinander)."""
        aus = None
        for rel, staerke in ebenen:
            n = bild(rel, True)
            if n is None:
                continue
            if not mit_alpha:  # Eight: wie bisher, nur Grauwert × Stärke
                aus = mal(n.outputs["Color"], staerke)
                continue
            deck = mal(n.outputs["Alpha"], staerke)
            if aus is None:
                aus = mal(n.outputs["Color"], deck)
            else:
                m = nt.nodes.new("ShaderNodeMix")
                m.data_type = "FLOAT"
                nt.links.new(deck, m.inputs[0])
                nt.links.new(aus, m.inputs[2])
                nt.links.new(n.outputs["Color"], m.inputs[3])
                aus = m.outputs[0]
        return aus

    for preset in presets:
        eigene_farbe = preset.get("farbe") if isinstance(preset, dict) else None
        preset = preset.get("preset") if isinstance(preset, dict) else preset
        pfad = pfad_in_bibliothek(preset)
        if not pfad:
            log("Make-up fehlt:", preset)
            continue
        name = os.path.basename(pfad)[:-4]
        teile = schminke_teile(pfad)
        if eigene_farbe:  # nur die Maske des Presets, die Farbe eigen (kein Farbbild)
            name += " #" + "".join("%02x" % round(x * 255) for x in eigene_farbe)
            teile = [{**t, "farbe": list(eigene_farbe), "farbbild": None} for t in teile if not t.get("glanz")]
        for teil in teile:
            if teil.get("glanz"):  # Lipgloss (DAZ Top Coat) → Klarlack-Schicht (Coat) des Principled BSDF
                g = teil["glanz"]
                maske = maske_von(g["maske"], True)
                if maske is None:
                    continue
                maske = mal(maske, g["staerke"])
                for b in bsdfs:
                    if "Coat Weight" not in b.inputs:
                        continue
                    ein = b.inputs["Coat Weight"]
                    if ein.is_linked:
                        m = nt.nodes.new("ShaderNodeMath")
                        m.operation = "MAXIMUM"
                        nt.links.new(ein.links[0].from_socket, m.inputs[0])
                        nt.links.new(maske, m.inputs[1])
                        nt.links.new(m.outputs[0], ein)
                    else:
                        m = nt.nodes.new("ShaderNodeMath")
                        m.operation = "MAXIMUM"
                        m.inputs[0].default_value = ein.default_value
                        nt.links.new(maske, m.inputs[1])
                        nt.links.new(m.outputs[0], ein)
                    if not b.inputs["Coat Roughness"].is_linked:
                        b.inputs["Coat Roughness"].default_value = max(0.04, g["rauheit"])
                    if "Coat Tint" in b.inputs and not b.inputs["Coat Tint"].is_linked:
                        b.inputs["Coat Tint"].default_value = (*_srgb_linear(g["farbe"]), 1)
                fertig.append(name + " (Glanz)")
                continue
            lie = teil.get("art") == "lie"
            maske = maske_von(teil["maske"], lie)
            if maske is None:
                continue
            farbe = (*_srgb_linear(teil["farbe"]), 1)
            weiss = all(x > 0.999 for x in teil["farbe"][:3])
            fb = teil["farbbild"]
            fbild = bild(fb[0], False) if fb else None
            farbquelle = fbild.outputs["Color"] if fbild else None
            if fbild is not None and (not lie or not weiss):  # Farbbild × Farbe
                tint = nt.nodes.new("ShaderNodeMix")
                tint.data_type, tint.blend_type = "RGBA", "MULTIPLY"
                tint.inputs["Factor"].default_value = 1.0
                nt.links.new(fbild.outputs["Color"], tint.inputs[6])
                tint.inputs[7].default_value = farbe
                farbquelle = tint.outputs[2]
            deck = mal(fbild.outputs["Alpha"], float(fb[1])) if (fbild is not None and lie) else None
            for b in bsdfs:
                unten = quellen[b.name]
                if deck is not None:  # Layered Image: die Farb-Ebene erst mit ihrem Modus über die Haut
                    ebene = nt.nodes.new("ShaderNodeMix")
                    ebene.data_type = "RGBA"
                    ebene.blend_type = LIE_MISCHART.get(fb[2], "MIX")
                    nt.links.new(deck, ebene.inputs[0])
                    if unten is not None:
                        nt.links.new(unten, ebene.inputs[6])
                    else:
                        ebene.inputs[6].default_value = b.inputs["Base Color"].default_value
                    nt.links.new(farbquelle, ebene.inputs[7])
                    oben = ebene.outputs[2]
                else:
                    oben = farbquelle
                mix = nt.nodes.new("ShaderNodeMix")
                mix.data_type = "RGBA"
                mix.label = "KI Make-up " + name
                nt.links.new(maske, mix.inputs["Factor"])
                if unten is not None:
                    nt.links.new(unten, mix.inputs[6])
                else:
                    mix.inputs[6].default_value = b.inputs["Base Color"].default_value
                if oben is not None:
                    nt.links.new(oben, mix.inputs[7])
                else:
                    mix.inputs[7].default_value = farbe
                quellen[b.name] = mix.outputs[2]
            fertig.append(name)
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
    """Weltkoordinaten der Punkte nach Formen und Skelett, ohne Unterteilung (gleiche Reihenfolge wie das Netz).
    Die Haut-Maske (Stufe C) ist dabei aus, sonst fehlen Punkte."""
    subs = [(m, m.show_viewport) for m in ob.modifiers if m.type in ("SUBSURF", "MULTIRES", "MASK")]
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


# --- Sicherheitsnetz nach der Pose (Stufe B) und verdeckte Haut ausblenden (Stufe C), 21.11.2026
# Stufe B: Jedes Kleidungsstück bekommt hinter dem Skelett einen Shrinkwrap „Außen“ auf den Körper (Abstand = sein
#   Schicht-Abstand aus Stufe A) und, wo es über einem inneren Stück liegt, einen auf dieses Stück (halber Abstand je
#   Schicht dazwischen). „Außen“ schiebt nur Punkte, die zu tief liegen – Falten bleiben. Wirken darf er nur dort, wo
#   das Stück schon in Ruhehaltung eng anliegt (Gewichtsgruppe aus der Abstandsmessung, weicher Übergang), und dort,
#   wo es nach der Pose wirklich in der Haut steckt (plus 3 Ringe Übergang): Rocksaum, Mantelschöße und weite Ärmel
#   behalten ihren Fall, nur ein Saum, in den sich z. B. beim Knien der Oberschenkel schiebt, wird hinausgeschoben.
#   Gleiche Schicht (zwei Unterteile, Hose und Stiefel): außen bleibt, was in Ruhehaltung außen liegt.
#   Ein leichtes Corrective Smooth glättet die Knautschzonen – VOR dem Shrinkwrap, nicht dahinter: gemessen zieht ein
#   Glätten dahinter die hinausgeschobenen Säume wieder hinein (kniend, bis 6 cm tief gezählt: Angie 28 → 88 Punkte
#   in der Haut, Bluse bis 5,2 cm; Wikinger 9 → 58), auch mit einem zweiten Shrinkwrap dahinter.
#   Reihenfolge: Skelett → Glätten → Netz Haut → Netz über … → Unterteilung.
# Stufe C: Körperpunkte, die in Ruhehaltung ganz unter blickdichter, eng anliegender Kleidung liegen, blendet ein
#   Mask-Modifikator aus (um 2 Ringe verkleinert, damit an Säumen nichts aufgeht). Nie: Gesicht, Hände, Füße und Haut
#   unter durchscheinendem Stoff (Spitze, Chiffon, Netz, Angie-Bluse). Wer unsicher ist, bleibt sichtbar.
# Die Shrinkwraps zielen auf unsichtbare Kopien („KI Kollision …“: gleiches Netz, ohne Maske, eine Stufe Unterteilung),
# sonst hätte der Körper dort Löcher, wo die Maske Haut wegnimmt. Alles wirkt beim Rendern/Posen, ohne Neubau.
NETZ_STAND = 3  # erhöhen, wenn sich die Berechnung der Gruppen ändert – dann werden sie neu gemessen
NETZ_HAUT_MM = (10.0, 25.0)  # Ruhehaltung: bis 1 cm von der Haut voll geschützt, ab 2,5 cm frei
NETZ_STOFF_MM = (6.0, 15.0)  # Kleidung auf Kleidung: bis 6 mm über dem inneren Stück voll, ab 1,5 cm frei
NETZ_POSE_TIEFE = 0.06  # m: so tief darf ein Stück nach der Pose in der Haut stecken, um noch erkannt zu werden
NETZ_GLAETTEN = (0.5, 3)
NETZ_STOFF_POSE = False  # Pose-Gewicht auch für Kleidung über Kleidung (gemessen schlechter, siehe _pose_gewichte)  # Corrective Smooth: Stärke, Durchgänge
MASKE_TIEFE_MM = 12.0  # „eng anliegend“: blickdichter Stoff höchstens so weit über der Haut
MASKE_RINGE = 2  # die bedeckte Fläche um so viele Punkt-Ringe verkleinern
NICHT_KLEIDUNG = re.compile(r"hair|haar|beard|bart|brow|lash|eye|tear|mouth|teeth|tongue|kollision", re.I)
DURCHSCHEINEND = re.compile(r"lace|spitze|chiffon|sheer|fishnet|netz|tull|tüll|organza|voile|gauze|mesh ?net|"
                            r"transparent|see.?through|glass|crochet|häkel", re.I)
DURCHSCHEINEND_STUECKE = re.compile(r"angie ?top|bralette|lingerie|stocking|strumpf|tights", re.I)
# Körperstellen, die nie ausgeblendet werden (Knochen-Gruppen, Genesis 9 „l_hand“, Genesis 8 „lHand“)
FREI_KNOCHEN = ("head", "eye", "brow", "centerbrow", "lip", "cheek", "chin", "nostril", "nose", "nasolabial", "jaw",
                "lowerjaw", "upperjaw", "lowerteeth", "upperteeth", "teeth", "tongue", "ear", "squint",
                "infraorbital", "hand", "carpal", "thumb", "index", "mid", "ring", "pinky", "foot", "toe",
                "metatarsal", "bigtoe")
KI_MODS = ("KI Netz", "KI Glätten", "KI Haut")


def _ki_mod(m):
    return m.name.startswith(KI_MODS)


def _punkte_normalen(ob):
    """Wie _ausgewertet_punkte, dazu die Punkt-Normalen (Welt)."""
    aus = [(m, m.show_viewport) for m in ob.modifiers if m.type in ("SUBSURF", "MULTIRES", "MASK")]
    for m, _s in aus:
        m.show_viewport = False
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    rot = ob.matrix_world.to_3x3()
    pts = [ob.matrix_world @ v.co for v in me.vertices]
    nrm = [(rot @ v.normal).normalized() for v in me.vertices]
    ev.to_mesh_clear()
    for m, s in aus:
        m.show_viewport = s
    return pts, nrm


def blickdicht(mat):
    """Ist ein Material sicher blickdicht? Im Zweifel nein (dann bleibt die Haut darunter sichtbar)."""
    if mat is None or DURCHSCHEINEND.search(mat.name):
        return False
    if not mat.use_nodes or not mat.node_tree:
        return True
    for n in mat.node_tree.nodes:
        if n.type in ("BSDF_TRANSPARENT", "BSDF_TRANSLUCENT", "BSDF_REFRACTION", "BSDF_GLASS"):
            return False
        if n.type == "BSDF_PRINCIPLED":
            a, t = n.inputs.get("Alpha"), n.inputs.get("Transmission Weight")
            if a is not None and (a.is_linked or a.default_value < 0.99):
                return False
            if t is not None and (t.is_linked or t.default_value > 0.01):
                return False
        if n.type == "GROUP" and n.node_tree:
            f = n.inputs.get("Fac")
            # DAZ-Gruppen des Importers: „DAZ Transparent“ (Fac = Deckkraft), „DAZ Translucent“ (Fac = Durchleuchten)
            if any(t in n.node_tree.name for t in ("Transparent", "Ray Clip", "Refraction", "Glass")):
                if f is None or f.is_linked or f.default_value < 0.99:
                    return False
            if "Translucent" in n.node_tree.name and f is not None and (f.is_linked or f.default_value > 0.3):
                return False
    return True


def kleidung_stuecke(rig, body):
    """Die Kleidungsstücke an der Figur: Netze mit Skelett-Modifikator am Rig, ohne Körper, Gesicht, Haar und
    Kleinteile an einem Stück (Reißverschluss, Niete)."""
    return [o for o in bpy.context.scene.objects
            if o.type == "MESH" and o is not body and o.data.polygons and not o.get("ki_kollision")
            and not (o.parent and o.parent.type == "MESH") and not NICHT_KLEIDUNG.search(o.name)
            and any(m.type == "ARMATURE" and m.object == rig for m in o.modifiers)]


def _schicht_von(ob):
    try:
        return max(0, min(4, int(ob.get("ki_schicht", schicht_vorschlag(ob.name + ".duf")))))
    except (TypeError, ValueError):
        return 2


def _abstand_von(rig, ob):
    """Schicht-Abstand eines Stücks in mm (aus Stufe A an der Figur, sonst Schicht-Faktor × Regler „Abstand“)."""
    try:
        if ob.get("ki_abstand_mm") is not None:
            return float(ob["ki_abstand_mm"])
        return SCHICHT_FAKTOR[_schicht_von(ob)] * float(rig.get("ki_abstand_mm", ABSTAND_STANDARD))
    except (TypeError, ValueError):
        return 2.0


def _gewicht(d, nah, fern):
    """1 bis „nah“, dann linear auf 0 bei „fern“ (mm)."""
    return 1.0 if d <= nah else 0.0 if d >= fern else (fern - d) / (fern - nah)


def _gruppe_setzen(ob, name, gewichte):
    """Gewichtsgruppe neu füllen: gewichte = {Punkt: Gewicht}."""
    g = ob.vertex_groups.get(name)
    if g is not None:
        ob.vertex_groups.remove(g)
    g = ob.vertex_groups.new(name=name)
    stufen = {}
    for i, w in gewichte.items():
        if w > 0.001:
            stufen.setdefault(round(w, 2), []).append(i)
    for w, idx in stufen.items():
        g.add(idx, w, "REPLACE")
    return g


def _gewichte_lesen(ob, name):
    g = ob.vertex_groups.get(name)
    if g is None:
        return {}
    gi = g.index
    return {v.index: e.weight for v in ob.data.vertices for e in v.groups if e.group == gi}


def _nachbarn(ob):
    n = {}
    for e in ob.data.edges:
        a, b = e.vertices
        n.setdefault(a, []).append(b)
        n.setdefault(b, []).append(a)
    return n


def _gruppe_lesen(ob, name):
    g = ob.vertex_groups.get(name)
    if g is None:
        return set()
    gi = g.index
    return {v.index for v in ob.data.vertices if any(e.group == gi and e.weight > 0.5 for e in v.groups)}


def _an_stelle(ob, mod, index):
    """Modifikator an Platz index schieben (ObjectModifiers.move gibt es in Blender 5.2 nicht)."""
    if list(ob.modifiers).index(mod) != index:
        with bpy.context.temp_override(object=ob, active_object=ob):
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=index)


def _nach_skelett(ob):
    """Platz direkt hinter dem letzten Skelett-Modifikator."""
    idx = [i for i, m in enumerate(ob.modifiers) if m.type == "ARMATURE"]
    return idx[-1] + 1 if idx else 0


def _kollision(ob, rig, body=False):
    """Unsichtbare Kopie als Shrinkwrap-Ziel: gleiches Netz (Formen und Treiber gemeinsam), folgt dem Original per
    Constraint (kein Kind des Rigs, damit sie in keiner Liste der Figur auftaucht). Ohne Maske, ohne HD; der Körper mit
    einer Stufe Unterteilung, Kleidung ohne (wie gemessen wird)."""
    kopie = next((o for o in bpy.data.objects if o.get("ki_kollision") == ob.name), None)
    if kopie is None:
        kopie = ob.copy()  # teilt ob.data
        kopie.name = ("KI Kollision " + ob.name)[:63]
        for c in ob.users_collection:
            c.objects.link(kopie)
        kopie.parent = None
        for k in list(kopie.keys()):
            del kopie[k]
        kopie["ki_kollision"] = ob.name
        for c in list(kopie.constraints):
            kopie.constraints.remove(c)
        c = kopie.constraints.new("COPY_TRANSFORMS")
        c.target = ob
    for m in list(kopie.modifiers):
        if m.type not in ("ARMATURE",) and not (m.name in ("KI Glätten", "KI Netz Haut") and not body):
            kopie.modifiers.remove(m)
    if body and not any(m.type == "SUBSURF" for m in kopie.modifiers):
        s = kopie.modifiers.new("Subsurf", "SUBSURF")
        s.levels = s.render_levels = 1
    kopie.hide_render = True
    try:
        kopie.hide_set(True)
    except RuntimeError:
        pass
    return kopie


def _rand_flaechen(ob):
    """Flächen am Rand eines Stücks (Saum, Ausschnitt): dort ist „innen/außen“ unsicher."""
    zaehl = {}
    for p in ob.data.polygons:
        for k in p.edge_keys:
            zaehl[k] = zaehl.get(k, 0) + 1
    kante = {v for k, z in zaehl.items() if z == 1 for v in k}
    return {p.index for p in ob.data.polygons if kante.intersection(p.vertices)}


def _ringe(gew, tief, nachbarn):
    """Volle Wirkung auf „tief“, 3 Ringe weicher Übergang (0,75 / 0,5 / 0,25), sonst das größere Gewicht."""
    gesehen, ring = set(tief), set(tief)
    for i in tief:
        gew[i] = 1.0
    for w in (0.75, 0.5, 0.25):
        ring = {n for v in ring for n in nachbarn.get(v, ())} - gesehen
        gesehen |= ring
        for i in ring:
            gew[i] = max(gew.get(i, 0.0), w)
    return gew


def _einblenden(objekte):
    """Für die Messung einblenden: Mit hide_viewport (Live-Blender blendet abgelegte Stücke so aus) wertet Blender ein
    Objekt nicht aus, es käme ohne Skelett und Formen. Gibt die Objekte zurück, die danach wieder aus müssen."""
    weg = [o for o in objekte if o.hide_viewport]
    for o in weg:
        o.hide_viewport = False
    return weg


def _ruhe_messen(rig, body, stuecke, log=log):
    """In Ruhehaltung (ohne KI-Modifikatoren) messen und als Gewichtsgruppen speichern (einmal je Figur):
    Kleidung „KI Netz Ruhe“ und „KI Ruhe über <Stück>“, Körper „KI bedeckt <Stück>“."""
    from mathutils.bvhtree import BVHTree
    alt = rig.data.pose_position
    aus = [(m, m.show_viewport) for o in stuecke + [body] for m in o.modifiers if _ki_mod(m)]
    for m, _s in aus:
        m.show_viewport = False
    versteckt = _einblenden(stuecke + [body])
    rig.data.pose_position = "REST"
    bpy.context.view_layer.update()
    try:
        bp, bn = _punkte_normalen(body)
        haut = BVHTree.FromPolygons(bp, [tuple(p.vertices) for p in body.data.polygons])
        ruhe = {o.name: _punkte_normalen(o) for o in stuecke}
        baeume = {o.name: BVHTree.FromPolygons(ruhe[o.name][0], [tuple(p.vertices) for p in o.data.polygons])
                  for o in stuecke}
        # 1) Kleidung an der Haut
        for o in stuecke:
            gew = {}
            for i, p in enumerate(ruhe[o.name][0]):
                ort, _n, _f, d = haut.find_nearest(p, NETZ_HAUT_MM[1] / 1000)
                if ort is not None:
                    gew[i] = _gewicht(d * 1000, *NETZ_HAUT_MM)
            _gruppe_setzen(o, "KI Netz Ruhe", gew)
        # 2) Kleidung über Kleidung: höhere Schicht außen; gleiche Schicht: wer in Ruhe deutlich außen liegt
        for a in stuecke:
            paare = []
            for g in [g for g in a.vertex_groups if g.name.startswith(("KI Netz über ", "KI Ruhe über "))]:
                a.vertex_groups.remove(g)
            for b in stuecke:
                if b is a or _schicht_von(b) > _schicht_von(a):
                    continue
                aussen_min = 0.001 if _schicht_von(b) == _schicht_von(a) else -0.002
                bpts, bnrm = ruhe[b.name]
                # Normalen des inneren Stücks müssen nach außen zeigen, sonst schöbe „Außen“ nach innen
                probe = bpts[::max(1, len(bpts) // 400)]
                richt = []
                for p, n in zip(probe, bnrm[::max(1, len(bpts) // 400)]):
                    t = haut.find_nearest(p, 0.03)
                    if t[0] is not None:
                        richt.append(n.dot(t[1]))
                if not richt or sum(richt) / len(richt) < 0.3:
                    continue
                rand = _rand_flaechen(b)
                gew = {}
                for i, p in enumerate(ruhe[a.name][0]):
                    ort, n, f, d = baeume[b.name].find_nearest(p, NETZ_STOFF_MM[1] / 1000)
                    if ort is None or f in rand or (p - ort).dot(n) < aussen_min:
                        continue
                    gew[i] = _gewicht(d * 1000, *NETZ_STOFF_MM)
                if sum(1 for w in gew.values() if w > 0.5) >= max(20, 0.01 * len(a.data.vertices)):
                    _gruppe_setzen(a, ("KI Ruhe über " + b.name)[:63], gew)
                    paare.append(b.name)
            a["ki_netz_paare"] = json.dumps(paare, ensure_ascii=False)
            a["ki_netz_stand"] = NETZ_STAND
        # 3) Haut unter blickdichter, eng anliegender Kleidung (je Stück, noch nicht verkleinert)
        frei = set()
        gruppen = {g.index for g in body.vertex_groups
                   if re.sub(r"^(?:[lr]_|[lr](?=[A-Z]))", "", g.name).lower().startswith(FREI_KNOCHEN)}
        for v in body.data.vertices:
            if any(e.group in gruppen and e.weight > 0.02 for e in v.groups):
                frei.add(v.index)
        for g in [g for g in body.vertex_groups if g.name.startswith("KI bedeckt ")]:
            body.vertex_groups.remove(g)
        tiefe = MASKE_TIEFE_MM / 1000
        for o in stuecke:
            if DURCHSCHEINEND_STUECKE.search(o.name) or DURCHSCHEINEND.search(o.name.replace(" Mesh", "")):
                continue
            dicht = [blickdicht(o.material_slots[p.material_index].material if p.material_index < len(
                o.material_slots) else None) for p in o.data.polygons]
            if not any(dicht):
                continue
            bedeckt = {}
            for i, (p, n) in enumerate(zip(bp, bn)):
                if i in frei:
                    continue
                ort, fn, f, _d = baeume[o.name].ray_cast(p + n * 0.0002, n, tiefe)
                if ort is not None and dicht[f] and abs(fn.dot(n)) > 0.25:
                    bedeckt[i] = 1.0
            if bedeckt:
                _gruppe_setzen(body, ("KI bedeckt " + o.name)[:63], bedeckt)
        body["ki_netz_stand"] = NETZ_STAND
        body["ki_netz_frei"] = len(frei)
    finally:
        rig.data.pose_position = alt
        for m, s in aus:
            m.show_viewport = s
        for o in versteckt:
            o.hide_viewport = True
        bpy.context.view_layer.update()


def _pose_gewichte(body, stuecke):
    """„KI Netz Haut“ = Ruhe-Gewicht, dazu volle Wirkung, wo das Stück nach der Pose in der Haut steckt (bis 6 cm
    tief – beim Knien steckt ein Saum auch mal 4–5 cm im Oberschenkel), mit 3 Ringen Übergang (0,75 / 0,5 / 0,25).
    „KI Netz über <Stück>“ = Ruhe-Gewicht. Gemessen ohne KI-Modifikatoren."""
    from mathutils.bvhtree import BVHTree
    aus = [(m, m.show_viewport) for o in stuecke + [body] for m in o.modifiers if _ki_mod(m)]
    for m, _s in aus:
        m.show_viewport = False
    versteckt = _einblenden(stuecke + [body])
    bpy.context.view_layer.update()
    gesamt = 0
    try:
        bp = _ausgewertet_punkte(body)
        haut = BVHTree.FromPolygons(bp, [tuple(p.vertices) for p in body.data.polygons])
        posiert = {o.name: _ausgewertet_punkte(o) for o in stuecke}
        for o in stuecke:
            tief = set()
            for i, p in enumerate(posiert[o.name]):
                ort, n, _f, _d = haut.find_nearest(p, NETZ_POSE_TIEFE)
                if ort is not None and (p - ort).dot(n) < 0.0005:
                    tief.add(i)
            gesamt += len(tief)
            nachbarn = _nachbarn(o)
            _gruppe_setzen(o, "KI Netz Haut", _ringe(_gewichte_lesen(o, "KI Netz Ruhe"), tief, nachbarn))
            # Kleidung über Kleidung: nur das Ruhe-Gewicht. Ein Pose-Gewicht wie bei der Haut wurde gemessen und
            # verworfen (21.11.2026): gleiche Schichten schieben sich dann gegenseitig hinaus („Bockspringen“),
            # Sunshine kniend 3055 → 5246 Schnitte, Arbeitskleidung 205 → 263.
            if not NETZ_STOFF_POSE:
                for g in [g.name for g in o.vertex_groups if g.name.startswith("KI Ruhe über ")]:
                    _gruppe_setzen(o, "KI Netz über " + g[len("KI Ruhe über "):], _gewichte_lesen(o, g))
                continue
            try:
                paare = json.loads(o.get("ki_netz_paare") or "[]")
            except ValueError:
                paare = []
            for bname in paare:
                b = bpy.context.scene.objects.get(bname)
                if b is None or bname not in posiert:
                    continue
                baum = BVHTree.FromPolygons(posiert[bname], [tuple(p.vertices) for p in b.data.polygons])
                rand = _rand_flaechen(b)
                tief = set()
                for i, p in enumerate(posiert[o.name]):
                    ort, n, f, _d = baum.find_nearest(p, NETZ_STOFF_MM[1] / 1000)
                    if ort is not None and f not in rand and (p - ort).dot(n) < 0.0005:
                        tief.add(i)
                _gruppe_setzen(o, ("KI Netz über " + bname)[:63],
                               _ringe(_gewichte_lesen(o, ("KI Ruhe über " + bname)[:63]), tief, nachbarn))
    finally:
        for m, s in aus:
            m.show_viewport = s
        for o in versteckt:
            o.hide_viewport = True
        bpy.context.view_layer.update()
    return gesamt


def kleidung_netz(rig, body, sichtbar=None, netz=True, maske=True, log=log):
    """Stufe B und C einrichten oder auf den Stand bringen (nach jeder Pose aufrufen; mehrfach aufrufbar).
    sichtbar(o): wird o gerendert? (Standard: nicht hide_render) – ausgeblendete Stücke schützen und verdecken nichts.
    Gibt einen kurzen Bericht (dict) zurück."""
    sichtbar = sichtbar or (lambda o: not o.hide_render)
    stuecke = kleidung_stuecke(rig, body)
    bericht = {"stuecke": len(stuecke), "netz": [], "maske_punkte": 0}
    if not stuecke:
        return bericht
    if any(o.get("ki_netz_stand") != NETZ_STAND for o in stuecke + [body]) or any(
            o.vertex_groups.get("KI Netz Ruhe") is None for o in stuecke):
        _ruhe_messen(rig, body, stuecke, log=log)
    if netz:
        bericht["tief_nach_pose"] = _pose_gewichte(body, stuecke)
    koerper_ziel = _kollision(body, rig, body=True)
    ziele = {}
    for o in stuecke:
        # Shrinkwrap auf die Haut
        sw = o.modifiers.get("KI Netz Haut") or o.modifiers.new("KI Netz Haut", "SHRINKWRAP")
        sw.wrap_method, sw.wrap_mode, sw.target = "NEAREST_SURFACEPOINT", "OUTSIDE", koerper_ziel
        sw.vertex_group = "KI Netz Haut"
        sw.offset = max(0.5, _abstand_von(rig, o)) / 1000
        sw.show_viewport = sw.show_render = bool(netz)
        # leichtes Corrective Smooth direkt hinter dem Skelett, auf den geschützten Stellen
        cs = o.modifiers.get("KI Glätten") or o.modifiers.new("KI Glätten", "CORRECTIVE_SMOOTH")
        cs.factor, cs.iterations = NETZ_GLAETTEN
        cs.smooth_type, cs.rest_source, cs.use_pin_boundary = "LENGTH_WEIGHTED", "ORCO", True
        cs.vertex_group = "KI Netz Haut"
        cs.show_viewport = cs.show_render = bool(netz)
        stelle = _nach_skelett(o)
        _an_stelle(o, cs, stelle)
        stelle += 1
        _an_stelle(o, sw, stelle)
        # Shrinkwrap auf innere Stücke darunter (nur sichtbare)
        try:
            paare = json.loads(o.get("ki_netz_paare") or "[]")
        except ValueError:
            paare = []
        namen = set()
        for bname in paare:
            b = bpy.context.scene.objects.get(bname)
            gname = ("KI Netz über " + bname)[:63]
            if b is None or o.vertex_groups.get(gname) is None:
                continue
            if bname not in ziele:
                ziele[bname] = _kollision(b, rig)
            m = o.modifiers.get(gname) or o.modifiers.new(gname, "SHRINKWRAP")
            m.wrap_method, m.wrap_mode, m.target, m.vertex_group = "NEAREST_SURFACEPOINT", "OUTSIDE", ziele[bname], gname
            m.offset = max(1.0, _abstand_von(rig, o) - _abstand_von(rig, b)) / 1000
            m.show_viewport = m.show_render = bool(netz) and sichtbar(b)
            stelle += 1
            _an_stelle(o, m, stelle)
            namen.add(gname)
            if m.show_render:
                bericht["netz"].append("%s über %s %.1f mm" % (o.name, bname, m.offset * 1000))
        for m in [m for m in o.modifiers if m.name.startswith("KI Netz über ") and m.name not in namen]:
            o.modifiers.remove(m)
        if o.modifiers.get("KI Netz Haut 2"):  # Zwischenstand vom 21.11.2026 (Glätten dahinter): weg damit
            o.modifiers.remove(o.modifiers["KI Netz Haut 2"])
        if netz:
            bericht["netz"].append("%s: Haut %.1f mm" % (o.name, sw.offset * 1000))
    # Kollisions-Kopien der Kleidung brauchen den Haut-Shrinkwrap mit (sie zeigen, wo das Stück wirklich liegt)
    for bname, kopie in ziele.items():
        b = bpy.context.scene.objects.get(bname)
        stelle = _nach_skelett(kopie)
        for name, typ, felder in (("KI Glätten", "CORRECTIVE_SMOOTH", ("factor", "iterations", "smooth_type",
                                                                         "rest_source", "use_pin_boundary",
                                                                         "vertex_group")),
                                  ("KI Netz Haut", "SHRINKWRAP", ("wrap_method", "wrap_mode", "target",
                                                                  "vertex_group", "offset"))):
            q = b.modifiers.get(name) if b is not None else None
            if q is None:
                continue
            m = kopie.modifiers.get(name) or kopie.modifiers.new(name, typ)
            for feld in felder:
                setattr(m, feld, getattr(q, feld))
            m.show_viewport = m.show_render = bool(netz)
            _an_stelle(kopie, m, stelle)
            stelle += 1
    # Stufe C: Maske aus allen sichtbaren, blickdichten Stücken, um MASKE_RINGE verkleinert
    bedeckt = set()
    if maske:
        for o in stuecke:
            if sichtbar(o):
                bedeckt |= _gruppe_lesen(body, ("KI bedeckt " + o.name)[:63])
        if bedeckt:
            nachbarn = _nachbarn(body)
            for _r in range(MASKE_RINGE):
                bedeckt = {v for v in bedeckt if all(n in bedeckt for n in nachbarn.get(v, ()))}
    _gruppe_setzen(body, "KI verdeckt", {i: 1.0 for i in bedeckt})
    mk = body.modifiers.get("KI Haut verdeckt") or body.modifiers.new("KI Haut verdeckt", "MASK")
    mk.mode, mk.vertex_group, mk.invert_vertex_group, mk.threshold = "VERTEX_GROUP", "KI verdeckt", True, 0.5
    mk.show_viewport = mk.show_render = bool(maske and bedeckt)
    # vor die Unterteilung (spart Rechenzeit); mit HD (Multires) dahinter, Multires verträgt keine Maske davor
    andere = [m for m in body.modifiers if m is not mk]
    sub = [i for i, m in enumerate(andere) if m.type == "SUBSURF"]
    if sub and not any(m.type == "MULTIRES" for m in andere):
        _an_stelle(body, mk, sub[0])
    else:
        _an_stelle(body, mk, len(andere))
    bericht["maske_punkte"] = len(bedeckt)
    bpy.context.view_layer.update()
    log("Kleidungs-Netz: %d Stücke, %d Shrinkwraps, Haut ausgeblendet: %d Punkte"
        % (len(stuecke), len(bericht["netz"]), len(bedeckt)))
    return bericht
