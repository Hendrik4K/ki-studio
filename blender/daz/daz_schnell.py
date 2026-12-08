"""Schnellere Formübertragung beim Figurbau (30.11.2026, Messung auf kiste).

Beim Bau einer Figur (daz_figur.py) überträgt der DAZ-Importer die Körperformen auf Kleidung und Haare. Für Stücke mit
DAZ-„Rigidity“ (Haare: Eirgrid 260 000 Flächen) ruft er für jede übertragene Form correctForRigidity auf – und rechnet
dort jedes Mal dieselbe Knochen-Tabelle (affected_bones) neu, Punkt für Punkt in Python, obwohl sie gar nicht von der
Form abhängt. Gemessen: 146 von 170 s Bauzeit nur für die Haare.

Diese Fassung rechnet dieselbe Mathematik (gleiche Formeln, gleiche Reihenfolge der Gruppen), aber
  - die Knochen-Tabelle einmal je Objekt und Rigidity-Gruppe statt einmal je Form,
  - die Punkte der Gruppe mit numpy statt in einer Python-Schleife.
Das Ergebnis ist dasselbe wie beim Importer (Vergleich aller Formen Punkt für Punkt: daz_schnell_pruefen.py).

  import daz_schnell; daz_schnell.einschalten()   – nach importer()
"""
import numpy as np

_masken = {}  # (Objekt, Gruppe, Masken-Gruppe, …) → Punkte, doppelt?, Indizes, Gewichte
_tabellen = {}  # (Objektname, Gruppen-Index) → [(Knochenname, Gewicht oder None)]


def _knochen_gewichte(ob, rig, rigidity_table, gruppe):
    """Wie affectBoneRigidity im Importer – für alle Knochen-Gruppen des Objekts auf einmal."""
    schluessel = (ob.name, gruppe, len(ob.data.vertices))
    if schluessel not in _tabellen:
        starr = rigidity_table[gruppe]
        liste = []
        for name in [vx for vx in ob.vertex_groups.keys() if vx in rig.data.bones]:
            vertex_group_weight = 0
            rigidity_map_weight_sum = 0
            for vn, gewicht in rigidity_table[ob.vertex_groups[name].index].items():
                w = starr.get(vn)
                if w is not None:
                    rigidity_map_weight_sum += gewicht * w
                    vertex_group_weight += gewicht
            liste.append((name, rigidity_map_weight_sum / vertex_group_weight if vertex_group_weight > 0 else None))
        _tabellen[schluessel] = liste
    return _tabellen[schluessel]


# Schneller Lese-/Schreibweg (08.12.2026, PC): foreach_get/-set in float64 nimmt in Blender den langsamen Weg Punkt für
# Punkt (300 000 Punkte: 36 ms), in float32 über ShapeKey.points bzw. das Attribut „position“ kopiert Blender den Speicher
# am Stück (0,1 ms). Die Werte sind dieselben (Blender speichert float32); gerechnet wird danach wie bisher in float64.
def punkte_lesen(ob):
    """Grundform-Punkte als float64 (n, 3) – wie vertices.foreach_get("co") in float64."""
    n = len(ob.data.vertices)
    roh = np.empty(3 * n, dtype=np.float32)
    attr = ob.data.attributes.get("position")
    if attr is not None and attr.data_type == "FLOAT_VECTOR" and len(attr.data) == n:
        attr.data.foreach_get("vector", roh)
    else:
        ob.data.vertices.foreach_get("co", roh)
    return roh.astype(np.float64).reshape((n, 3))


def form_lesen(skey, typ=np.float64):
    """Form-Punkte (n, 3) – wie skey.data.foreach_get("co")."""
    n = len(skey.data)
    roh = np.empty(3 * n, dtype=np.float32)
    (getattr(skey, "points", None) or skey.data).foreach_get("co", roh)
    return (roh if typ is np.float32 else roh.astype(typ)).reshape((n, 3))


def form_schreiben(skey, werte):
    """Wie skey.data.foreach_set("co", werte) – gerundet auf float32 wie Blender selbst."""
    (getattr(skey, "points", None) or skey.data).foreach_set("co", np.ascontiguousarray(werte, dtype=np.float32).ravel())


def einschalten():
    import importlib
    from mathutils import Matrix, Vector

    from daz_gemeinsam import IMPORTER
    transfer = importlib.import_module(IMPORTER + ".transfer")
    klasse = transfer.DAZ_OT_TransferShapekeys
    if getattr(klasse, "_ki_schnell", False):
        return
    dazRna, GS, ES, reportError = transfer.dazRna, transfer.GS, transfer.ES, transfer.reportError

    def correctForRigidity(self, ob, skey, rigidity_groups, rigidity_table):
        obverts = ob.data.vertices
        basis = punkte_lesen(ob)
        form = form_lesen(skey)
        geaendert = False

        def zurueck():
            if geaendert:
                form_schreiben(skey, form)

        for rgroup, refverts, maskverts in rigidity_groups:
            if GS.verbosity >= 3 and not ES.easy:
                print("Rigidity group: %s" % rgroup.id)
            ref = np.asarray(refverts, dtype=np.int64)
            base_coords = basis[ref]
            shapekey_coords = form[ref]
            base_center_coords = np.average(base_coords, axis=0)
            shapekey_center_coords = np.average(shapekey_coords, axis=0)
            diff = base_center_coords - shapekey_center_coords
            dist = np.sum(np.abs(diff))
            if dist < self.eps and dazRna(ob.data).DazFullyRigid:
                zurueck()
                return True

            rotmode = rgroup.rotation_mode
            if rotmode != "none":
                reportError("Not yet implemented: Rigidity rotmode = %s\nObject: %s\nShapekey: %s\n"
                            % (rotmode, ob.name, skey.name), trigger=(3, 5))
            scalemodes = rgroup.scale_modes.split(" ")
            S1 = np.linalg.svd(base_coords - base_center_coords, compute_uv=False)
            if len(S1) < 3:
                continue
            S2 = np.linalg.svd(shapekey_coords - shapekey_center_coords, compute_uv=False)
            skala = S2 / S1
            ref_dim = [["X", S1[0], skala[0]], ["Y", S1[1], skala[1]], ["Z", S1[2], skala[2]]]
            ref_dim.sort(key=lambda x: -x[1])
            ziel_dim = [["X", ob.dimensions.x, 1], ["Y", ob.dimensions.y, 1], ["Z", ob.dimensions.z, 1]]
            ziel_dim.sort(key=lambda x: -x[1])
            for i, smode in enumerate(scalemodes):
                if smode == "primary":
                    ziel_dim[i][2] = ref_dim[0][2]
                elif smode == "secondary":
                    ziel_dim[i][2] = ref_dim[1][2]
                elif smode == "tertiary":
                    ziel_dim[i][2] = ref_dim[2][2]
            ziel_dim.sort(key=lambda x: x[0])
            smat = Matrix.Identity(3)
            base_center_vector = Vector((0, 0, 0))
            shapekey_center_vector = Vector((0, 0, 0))
            for i in range(3):
                base_center_vector[i] = base_center_coords[i]
                shapekey_center_vector[i] = shapekey_center_coords[i]
            for i in range(3):
                smat[i][i] = ziel_dim[i][2]

            if "Rigidity" in ob.vertex_groups.keys():
                gruppe = ob.vertex_groups["Rigidity"].index
                starr = rigidity_table[gruppe]
                # wie die Schleife „for vn in maskverts … for g in v.groups“: nur Punkte in der Rigidity-Gruppe
                mk = (ob.name, gruppe, rgroup.mask_vertices, len(maskverts), len(obverts))
                if mk not in _masken:
                    m = [vn for vn in maskverts if vn in starr]
                    _masken[mk] = (m, len(set(m)) != len(m), np.asarray(m, dtype=np.int64),
                                   np.fromiter((starr[vn] for vn in m), dtype=float, count=len(m))[:, None])
                maske, doppelt, idx, w = _masken[mk]
                if doppelt:  # doppelte Punkte: Reihenfolge zählt → wie der Importer, einzeln
                    for vn in maske:
                        w = starr[vn]
                        hart = np.array(smat) @ (basis[vn] - np.array(base_center_vector)) + np.array(shapekey_center_vector)
                        form[vn] = (hart * w + (1 - w) * form[vn]).astype(np.float32)
                elif maske:
                    hart = (basis[idx] - np.array(base_center_vector)) @ np.array(smat).T + np.array(shapekey_center_vector)
                    form[idx] = (hart * w + (1 - w) * form[idx]).astype(np.float32)
                geaendert = geaendert or bool(maske)

                parent, rig = ob.parent, None
                while parent:
                    if parent.type == "ARMATURE":
                        rig = parent
                        break
                    parent = parent.parent
                if rig:
                    faktoren = dazRna(rig.data).DazRigidityScaleFactors
                    if ob.name in faktoren:
                        rigidity_group = faktoren[ob.name]
                    else:
                        rigidity_group = faktoren.add()
                        rigidity_group.name = ob.name
                        rigidity_group.base_center_coord = base_center_vector
                    rigidity_group.affected_bones.clear()
                    for name, gewicht in _knochen_gewichte(ob, rig, rigidity_table, gruppe):
                        eintrag = rigidity_group.affected_bones.add()
                        eintrag.name = name
                        if gewicht is not None:
                            eintrag.weight = gewicht
                    if skey.name in rigidity_group.shapekeys:
                        sf = rigidity_group.shapekeys[skey.name]
                    else:
                        sf = rigidity_group.shapekeys.add()
                        sf.name = skey.name
                    sf.shapekey_center_coord = shapekey_center_vector
                    sf.scale = [smat[j][i] for i in range(len(smat)) for j in range(len(smat))]
        zurueck()
        return False

    original = klasse.correctForRigidity

    def sicher(self, ob, skey, rigidity_groups, rigidity_table):
        # Formdaten sichern: scheitert die schnelle Fassung mittendrin, rechnet der Importer vom selben Stand aus
        vorher = form_lesen(skey, np.float32)
        try:
            return correctForRigidity(self, ob, skey, rigidity_groups, rigidity_table)
        except Exception as fehler:  # noqa: BLE001
            print("[daz_schnell] Rückfall auf den Importer:", type(fehler).__name__, fehler, flush=True)
            form_schreiben(skey, vorher)
            return original(self, ob, skey, rigidity_groups, rigidity_table)

    klasse.correctForRigidity = sicher
    _gruppen_schneller(transfer, klasse)
    _uebertragen_schneller(transfer, klasse)
    klasse._ki_schnell = True


_gruppen_cache = {}


def _uebertragen_schneller(transfer, klasse):
    """autoTransferFace und computeShapeBox des Importers mit dem schnellen Lese-/Schreibweg (08.12.2026, PC: zusammen
    ~7 s von 48 s Figurbau). Gleiche Rechnung wie im Importer; passt dessen Fassung nicht (Namen fehlen), bleibt alles
    beim Original."""
    original_face = getattr(klasse, "autoTransferFace", None)
    original_box = getattr(klasse, "computeShapeBox", None)
    add_shapekey = getattr(transfer, "addShapekey", None)
    if original_face is None or original_box is None or add_shapekey is None:
        return False

    def autoTransferFace(self, src, trg, hskey):
        if self.useSelectedOnly:  # selten (nur ausgewählte Punkte): wie der Importer
            return original_face(self, src, trg, hskey)
        tskey = src.data.shape_keys.key_blocks[hskey.name] if self.transferMethod == "SELECTED" else hskey
        hcos = form_lesen(tskey)
        cverts = punkte_lesen(trg)
        tris, w, offsets = self.match
        tcos = hcos[tris]
        ccos = np.sum(tcos * w[:, :, None], axis=1) + offsets
        dists = np.sum(np.abs(ccos - cverts), axis=1)
        dmax = np.max(dists)
        if dmax < self.eps:
            return False
        cskey = add_shapekey(trg, hskey)
        form_schreiben(cskey, ccos)
        return True

    def computeShapeBox(self, src, hskey):
        # wie der Importer: Punkte, die die Form um mehr als eps verschiebt (Länge in float32 wie mathutils), davon die
        # Grenzen der Grundform je Achse
        basis = punkte_lesen(src).astype(np.float32)
        form = form_lesen(hskey, np.float32)
        d = form - basis
        laenge = np.sqrt(d[:, 0] * d[:, 0] + d[:, 1] * d[:, 1] + d[:, 2] * d[:, 2])
        bewegt = basis[laenge > self.eps]
        if not len(bewegt):
            return [(0, 0)] * 3
        return [(float(bewegt[:, j].min()), float(bewegt[:, j].max())) for j in range(3)]

    klasse.autoTransferFace = autoTransferFace
    klasse.computeShapeBox = computeShapeBox
    return True


def _gruppen(ob):
    """{Gruppen-Index: [Punkt-Indizes aufsteigend]} in einem Durchgang – statt einem Durchgang je Gruppe."""
    schluessel = (ob.as_pointer(), len(ob.data.vertices), len(ob.vertex_groups))
    if schluessel not in _gruppen_cache:
        _gruppen_cache.clear()
        tab = {}
        for v in ob.data.vertices:
            for g in v.groups:
                tab.setdefault(g.group, []).append(v.index)
        _gruppen_cache[schluessel] = tab
    return _gruppen_cache[schluessel]


def _gruppen_schneller(transfer, klasse):
    """transferMorphs sucht die Punkte jeder Rigidity-Gruppe mit einem eigenen Durchgang über alle Punkte (Haare: 28 ×
    260 000 Punkte ≈ 15 s). Dieselbe Methode, nur diese eine Zeile ersetzt – passt der Text nicht (andere
    Importer-Fassung), bleibt alles beim Original."""
    import inspect
    import textwrap
    besitzer = next((c for c in klasse.__mro__ if "transferMorphs" in c.__dict__), None)
    if besitzer is None:
        return False
    try:
        quelle = textwrap.dedent(inspect.getsource(besitzer.__dict__["transferMorphs"]))
    except (OSError, TypeError):
        return False
    alt = "verts = [v.index for v in ob.data.vertices for g in v.groups if g.group == idx]"
    if quelle.count(alt) != 1:
        return False
    quelle = quelle.replace(alt, "verts = list(_ki_gruppen(ob).get(idx, []))")
    namen = dict(transfer.__dict__)
    namen["_ki_gruppen"] = _gruppen
    exec(compile(quelle, transfer.__file__, "exec"), namen)
    besitzer.transferMorphs = namen["transferMorphs"]
    return True


def haar_bausteine(namen=("Set Hair Curve Profile", "Duplicate Hair Curves")):
    """Die Haar-Knotengruppen aus Blenders mitgelieferten Assets vorab in die Datei holen (30.11.2026, kiste).

    make_hair (Strähnen-Haar: Matt, Ty, Fabrice) holt sie sonst selbst über modifier_add_node_group – das klappt mit
    Fedoras Blender 5.1 im Hintergrund nicht („Unable to create node group“), der Figurbau bricht ab. Liegt die Gruppe
    schon in bpy.data, nimmt der Importer sie (hair_nodes.addHairNodeGroup)."""
    import os

    import bpy
    fehlen = [n for n in namen if n not in bpy.data.node_groups]
    if not fehlen:
        return []
    for wurzel in (bpy.utils.system_resource("DATAFILES"), "/usr/share/blender/%d.%d/datafiles" % bpy.app.version[:2]):
        datei = os.path.join(wurzel or "", "assets", "nodes", "procedural_hair_node_assets.blend")
        if os.path.isfile(datei):
            with bpy.data.libraries.load(datei, link=False) as (quelle, ziel):
                ziel.node_groups = [n for n in fehlen if n in quelle.node_groups]
            return fehlen
    return []
