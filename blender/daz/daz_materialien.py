"""Ersatz für DAZ-Materialien, die der Diffeomorphic-Importer leer anlegt (nur Principled ohne Texturen).

Das passiert bei Material-Presets mit geschichteten Bildern (DAZ „Layered Image“: Lederhaut + Iris) –
also bei Augen, Hornhaut, Wimpern, Brauen. Dieses Modul liest die Kanäle direkt aus den Presets (.duf)
und baut daraus einfache, saubere Materialien für Cycles und EEVEE.
"""
import os
from urllib.parse import unquote

import bpy

from daz_gemeinsam import INHALT, duf_laden

_ordner = {}


def datei_finden(url, wurzel=INHALT):
    """DAZ-Pfad (/Runtime/Textures/…) ohne Rücksicht auf Groß-/Kleinschreibung in der Bibliothek finden.

    30.11.2026 (kiste): gleiche Ordner in zwei Schreibweisen („Runtime/Textures/Daz“ und „…/DAZ“ aus verschiedenen
    Paketen) – erst die genaue Schreibweise, dann die anderen, wie pfad_in_bibliothek. Vorher merkte sich die Suche je
    Schreibweise nur einen Ordner, und die Texturen im anderen (Genesis-9-Augen, Brauen, Wimpern …) „fehlten“."""
    if not url:
        return None
    teile = [t for t in unquote(url).replace("\\", "/").split("/") if t]

    def suchen(pfad, i):
        if i == len(teile):
            return pfad if os.path.isfile(pfad) else None
        eintraege = _ordner.get(pfad)
        if eintraege is None:
            try:
                eintraege = {}
                for e in os.listdir(pfad):
                    eintraege.setdefault(e.lower(), []).append(e)
            except OSError:
                eintraege = {}
            _ordner[pfad] = eintraege
        for echt in sorted(eintraege.get(teile[i].lower(), []), key=lambda e: e != teile[i]):
            treffer = suchen(os.path.join(pfad, echt), i + 1)
            if treffer:
                return treffer
        return None

    return suchen(wurzel, 0)


def _schichten(wert, bibliothek):
    """Bildwert → Liste von Schichten {url, farbe, deckkraft} (unterste zuerst)."""
    if isinstance(wert, str) and wert.startswith("#"):
        eintrag = bibliothek.get(unquote(wert[1:]))
        if not eintrag:
            return None
        # map_size = Leinwand des DAZ-Layered-Image; kleinere Schichten liegen oben links und werden nicht gestreckt
        return [{"url": s.get("url"), "farbe": s.get("color", [1, 1, 1]), "deckkraft": s.get("transparency", 1),
                 "leinwand": eintrag.get("map_size")}
                for s in eintrag.get("map", []) if s.get("active", True)]
    if isinstance(wert, str) and wert:
        return [{"url": wert, "farbe": [1, 1, 1], "deckkraft": 1}]
    return None


def _ohne_nummer(name):
    name = unquote(name)
    if "-" in name and name.rsplit("-", 1)[1].isdigit():
        return name.rsplit("-", 1)[0]
    return name


def preset_lesen(pfad):
    """{Materialname: {Kanal: {"wert": …, "bild": [Schichten]|None}}} aus Material-Einträgen und Animationen."""
    d = duf_laden(pfad)
    bib = {e["id"]: e for e in d.get("image_library", [])}
    szene = d.get("scene", {})
    mats = {}

    def setze(mname, kanal, art, wert):
        k = mats.setdefault(mname, {}).setdefault(kanal, {"wert": None, "bild": None})
        if art == "value":
            k["wert"] = wert
        else:
            k["bild"] = _schichten(wert, bib)

    for m in szene.get("materials", []):
        mname = _ohne_nummer(m.get("id", ""))
        kanaele = []
        if "diffuse" in m:
            kanaele.append(m["diffuse"].get("channel", {}))
        for ex in m.get("extra", []):
            if ex.get("type") == "studio_material_channels":
                kanaele += [c.get("channel", {}) for c in ex.get("channels", [])]
        for c in kanaele:
            kid = c.get("id")
            if not kid:
                continue
            if "current_value" in c or "value" in c:
                setze(mname, kid, "value", c.get("current_value", c.get("value")))
            if c.get("image_file"):
                setze(mname, kid, "image_file", c["image_file"])
            elif c.get("image"):
                setze(mname, kid, "image", c["image"])

    for a in szene.get("animations", []):
        url = a.get("url", "")
        if "#materials/" not in url or ":?" not in url:
            continue
        mname = unquote(url.split("#materials/")[1].split(":?")[0])
        rest = unquote(url.split(":?")[1]).replace("extra/studio_material_channels/channels/", "")
        if "/" not in rest or "image_modification" in rest:
            continue
        kanal, art = rest.rsplit("/", 1)
        if art not in ("value", "image", "image_file"):
            continue
        wert = a.get("keys", [[0, None]])[0][1]
        if art != "value" and wert is None:
            continue
        setze(mname, kanal, art, wert)
    return mats


def _lin(c):
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c[:3])


def _wert(k, name, standard):
    v = (k.get(name) or {}).get("wert")
    return standard if v is None else v


def _bild(k, name):
    b = (k.get(name) or {}).get("bild")
    return b if b and any(s.get("url") for s in b) else None


class _Bauer:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.nt = self.mat.node_tree
        for n in list(self.nt.nodes):
            self.nt.nodes.remove(n)
        self.out = self.nt.nodes.new("ShaderNodeOutputMaterial")
        self.x = -300

    def neu(self, typ):
        n = self.nt.nodes.new(typ)
        n.location = (self.x, 0)
        self.x -= 220
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def textur(self, url, nicht_farbe):
        datei = datei_finden(url)
        if not datei:
            print("[daz-material] Textur fehlt:", url)
            return None
        img = bpy.data.images.load(datei, check_existing=True)
        img.colorspace_settings.name = "Non-Color" if nicht_farbe else "sRGB"
        tex = self.neu("ShaderNodeTexImage")
        tex.image = img
        return tex

    def auf_leinwand(self, tex, leinwand):
        """Schicht kleiner als die Leinwand (z. B. Iris 4096×2048 auf Lederhaut 4096×4096): wie in DAZ oben links
        platzieren statt strecken; außerhalb durchsichtig."""
        if not leinwand or len(leinwand) != 2:
            return
        w, h = tex.image.size[:]
        lw, lh = leinwand
        if not w or not h or (w, h) == (lw, lh):
            return
        uv = self.neu("ShaderNodeTexCoord")
        mp = self.neu("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (lw / w, lh / h, 1)
        mp.inputs["Location"].default_value = (0, 1 - lh / h, 0)
        self.link(uv.outputs["UV"], mp.inputs["Vector"])
        self.link(mp.outputs["Vector"], tex.inputs["Vector"])
        tex.extension = "CLIP"

    def schichten(self, schichten, nicht_farbe=False):
        """Geschichtetes Bild wie im DAZ-Layered-Image-Editor: jede Schicht deckt per Alpha die darunter ab."""
        aktuell = None
        for s in schichten:
            if not s.get("url"):
                rgb = self.neu("ShaderNodeRGB")
                farbe = s.get("farbe") or [1, 1, 1]
                rgb.outputs[0].default_value = (*(farbe[:3] if nicht_farbe else _lin(farbe)), 1)
                aktuell = rgb.outputs[0]
                continue
            tex = self.textur(s["url"], nicht_farbe)
            if tex is None:
                continue
            self.auf_leinwand(tex, s.get("leinwand"))
            if aktuell is None:
                aktuell = tex.outputs["Color"]
                continue
            mix = self.neu("ShaderNodeMix")
            mix.data_type = "RGBA"
            deck = float(s.get("deckkraft", 1))
            if s["url"].lower().endswith((".png", ".tif", ".tiff", ".tga")):
                if deck < 1:
                    mul = self.neu("ShaderNodeMath")
                    mul.operation = "MULTIPLY"
                    self.link(tex.outputs["Alpha"], mul.inputs[0])
                    mul.inputs[1].default_value = deck
                    self.link(mul.outputs[0], mix.inputs[0])
                else:
                    self.link(tex.outputs["Alpha"], mix.inputs[0])
            else:
                mix.inputs[0].default_value = deck
            self.link(aktuell, mix.inputs[6])
            self.link(tex.outputs["Color"], mix.inputs[7])
            aktuell = mix.outputs[2]
        return aktuell


def hornhaut(name):
    """Hornhaut/Augenfeuchte: durchsichtig mit Glanz, wirft keinen Schatten aufs Auge."""
    b = _Bauer(name)
    lp = b.neu("ShaderNodeLightPath")
    tr = b.neu("ShaderNodeBsdfTransparent")
    tr2 = b.neu("ShaderNodeBsdfTransparent")
    gl = b.neu("ShaderNodeBsdfGlossy")
    gl.inputs["Roughness"].default_value = 0.015
    fr = b.neu("ShaderNodeFresnel")
    fr.inputs["IOR"].default_value = 1.376
    mix = b.neu("ShaderNodeMixShader")
    b.link(fr.outputs[0], mix.inputs[0])
    b.link(tr.outputs[0], mix.inputs[1])
    b.link(gl.outputs[0], mix.inputs[2])
    schatten = b.neu("ShaderNodeMixShader")
    b.link(lp.outputs["Is Shadow Ray"], schatten.inputs[0])
    b.link(mix.outputs[0], schatten.inputs[1])
    b.link(tr2.outputs[0], schatten.inputs[2])
    b.link(schatten.outputs[0], b.out.inputs["Surface"])
    b.mat.surface_render_method = "DITHERED"
    return b.mat


def material_bauen(name, k):
    """Einfaches PBR-Material aus DAZ-Kanälen (Iray Uber / PBR Skin)."""
    if float(_wert(k, "Refraction Weight", 0) or 0) >= 0.9:
        return hornhaut(name)
    b = _Bauer(name)
    bsdf = b.neu("ShaderNodeBsdfPrincipled")
    b.link(bsdf.outputs[0], b.out.inputs["Surface"])
    farbe = _wert(k, "diffuse", [1, 1, 1])
    if not isinstance(farbe, (list, tuple)):
        farbe = [farbe] * 3
    basis = b.schichten(_bild(k, "diffuse")) if _bild(k, "diffuse") else None
    if basis is not None and any(abs(c - 1) > 0.01 for c in farbe[:3]):
        mul = b.neu("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs[0].default_value = 1.0
        b.link(basis, mul.inputs[6])
        mul.inputs[7].default_value = (*_lin(farbe), 1)
        basis = mul.outputs[2]
    if basis is not None:
        b.link(basis, bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = (*_lin(farbe), 1)
    rau = _wert(k, "Glossy Roughness", None)
    if rau is None:
        rau = _wert(k, "Specular Lobe 1 Roughness", 0.5)
    rau_bild = _bild(k, "Specular Lobe 1 Roughness") or _bild(k, "Glossy Roughness")
    rb = b.schichten(rau_bild, nicht_farbe=True) if rau_bild else None
    # Stoff ohne Glanz (Hendrik 26.11.2026, XF Sunshine in Cotton Top sah in Blender aus wie Latex): Glanzfarbe
    # schwarz bzw. kein Glanz-Anteil heißt in Iray „matt“ – in Blender sonst Rauheit 0,25 aus dem Bild + voller Glanz.
    gfarbe = _wert(k, "Glossy Color", None)
    matt = (isinstance(gfarbe, (list, tuple)) and max(gfarbe[:3]) < 0.02) or (
        float(_wert(k, "Glossy Layered Weight", 1) or 0) == 0 and float(_wert(k, "Glossy Weight", 0) or 0) == 0
        and _wert(k, "Glossy Layered Weight", None) is not None)
    matt = matt and float(_wert(k, "Metallic Weight", 0) or 0) < 0.5  # Nieten und Knöpfe aus Metall bleiben
    if rb is not None and matt:
        mr = b.neu("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = 0.7, 0.95
        b.link(rb, mr.inputs["Value"])
        rb = mr.outputs[0]
    if matt:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25
        bsdf.inputs["Sheen Weight"].default_value = 0.3
    if rb is not None:
        b.link(rb, bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = max(0.7 if matt else 0.15, min(0.85, float(rau)))
    nb = _bild(k, "Normal Map")
    if nb:
        ntex = b.schichten(nb, nicht_farbe=True)
        if ntex is not None:
            nm = b.neu("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = float(_wert(k, "Normal Map", 1) or 1)
            b.link(ntex, nm.inputs["Color"])
            b.link(nm.outputs[0], bsdf.inputs["Normal"])
    ob = _bild(k, "Cutout Opacity")
    if ob:
        op = b.schichten(ob, nicht_farbe=True)
        if op is not None:
            b.link(op, bsdf.inputs["Alpha"])
            b.mat.surface_render_method = "DITHERED"
    elif float(_wert(k, "Cutout Opacity", 1) or 1) < 0.999:
        bsdf.inputs["Alpha"].default_value = float(_wert(k, "Cutout Opacity", 1))
        b.mat.surface_render_method = "DITHERED"
    tl = float(_wert(k, "Translucency Weight", 0) or 0)
    if tl > 0:
        bsdf.inputs["Subsurface Weight"].default_value = min(0.25, 0.2 * tl)
        bsdf.inputs["Subsurface Scale"].default_value = 0.003
    bsdf.inputs["IOR"].default_value = 1.4
    return b.mat


def ist_leer(mat):
    if not mat or not mat.use_nodes:
        return True
    return {n.type for n in mat.node_tree.nodes} <= {"BSDF_PRINCIPLED", "OUTPUT_MATERIAL", "TEX_COORD"}


def grundname(name):
    n = name
    if n.startswith("KI "):
        n = n[3:]
    if "." in n and n.rsplit(".", 1)[1].isdigit():
        n = n.rsplit(".", 1)[0]
    return _ohne_nummer(n)


def leere_reparieren(objekte, presets, ersatz=None, log=print):
    """Leere Materialien der Objekte aus den Presets (erste Fundstelle gewinnt) neu bauen.

    ersatz: {Materialname: Presetpfad} – erzwingt ein bestimmtes Preset (z. B. Brauenfarbe), auch wenn
    das Material nicht leer ist.
    """
    gelesen = []
    for p in presets:
        try:
            gelesen.append(preset_lesen(p))
        except (OSError, ValueError) as fehler:
            log("[daz-material] Preset nicht lesbar:", p, fehler)
    erzw = {}
    for m, p in (ersatz or {}).items():
        try:
            erzw[m] = preset_lesen(p).get(m)
        except (OSError, ValueError) as fehler:
            log("[daz-material] Ersatz nicht lesbar:", p, fehler)
    gebaut = {}
    for ob in objekte:
        if ob.type != "MESH":
            continue
        for i, mat in enumerate(ob.data.materials):
            if mat is None:
                continue
            gname = grundname(mat.name)
            if not (ist_leer(mat) or erzw.get(gname)):
                continue
            quelle = erzw.get(gname)
            if quelle is None:
                quelle = next((mats[gname] for mats in gelesen if gname in mats), None)
            if quelle is None:
                log("[daz-material] keine Quelle für", ob.name, gname)
                continue
            if gname not in gebaut:
                gebaut[gname] = material_bauen("KI " + gname, quelle)
            ob.data.materials[i] = gebaut[gname]
            log("[daz-material] neu gebaut:", ob.name, "|", gname)
    return gebaut


def stoppel_matt(objekte=None, log=print):
    """Mavick-Haar mit rasierter Seite (Ty, Eight – Bizzy): Die kurzen Stoppel-Karten (Material „Hair4“) stehen schräg
    zum Licht, der Importer setzt Specular 2,0 – sie spiegeln das Studiolicht und die Seite wird weiß (Befund 30.11.2026,
    CPU-Testrender). Nur diese Karten: Specular 0, Rauheit 1 → helle Kopfhaut mit dunklem Stoppelrand. Nur an Objekten
    mit „Mavick“ im Namen und nur am Material „Hair4“; alle anderen Haare bleiben, wie sie sind. Gibt die Zahl der
    geänderten Materialien zurück (zweimal ausführen schadet nicht)."""
    geaendert = 0
    gesehen = set()
    for ob in (objekte if objekte is not None else bpy.data.objects):
        if ob.type != "MESH" or "mavick" not in ob.name.lower():
            continue
        for mat in ob.data.materials:
            if not mat or mat.name in gesehen or not mat.use_nodes or grundname(mat.name) != "Hair4":
                continue
            gesehen.add(mat.name)
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if not bsdf:
                continue
            for name, wert in (("Specular IOR Level", 0.0), ("Roughness", 1.0)):
                for l in list(bsdf.inputs[name].links):
                    mat.node_tree.links.remove(l)
                bsdf.inputs[name].default_value = wert
            geaendert += 1
    if geaendert:
        log("Mavick-Stoppeln (Hair4) matt:", geaendert, "Material(ien)")
    return geaendert


def haar_material(farbe="blond"):
    """Physikalisches Haarmaterial (Principled Hair, Melanin-Modell) für Blender-Haarkurven."""
    werte = {
        "blond": (0.22, 0.45), "hellblond": (0.12, 0.35), "dunkelblond": (0.38, 0.5),
        "braun": (0.65, 0.4), "schwarz": (0.95, 0.15), "rot": (0.45, 0.95), "grau": (0.05, 0.1),
    }
    melanin, rot = werte.get(farbe, werte["blond"])
    mat = bpy.data.materials.new("KI Haar " + farbe)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    hb = nt.nodes.new("ShaderNodeBsdfHairPrincipled")
    hb.parametrization = "MELANIN"
    hb.inputs["Melanin"].default_value = melanin
    hb.inputs["Melanin Redness"].default_value = rot
    hb.inputs["Roughness"].default_value = 0.28
    hb.inputs["Radial Roughness"].default_value = 0.35
    hb.inputs["Coat"].default_value = 0.08
    hb.inputs["Random Color"].default_value = 0.12
    hb.inputs["Random Roughness"].default_value = 0.15
    nt.links.new(hb.outputs[0], out.inputs["Surface"])
    return mat


# --- Haut der DAZ-Original-Figuren (Matt u. a.), 21.11.2026
# Bei Matt (Genesis 9 Masculine) baut der Importer die Haut über den „Iray“-Weg: 85 % der Oberfläche sind ein reiner
# Durchscheinen-Shader („DAZ Translucent“, Farbe = das blasse _SSS_-Bild), Subsurface steht auf 0, das Hautbild
# (_D_) trägt nur 15 % bei → blass und grau, ohne Hautzeichnung. Grund: seine Hautwerte erkennt unsere Importer-Fassung
# nicht als „volumetrische Haut“ (isVoluSkinMaterial), bei Eight schon – obwohl beide in DAZ dieselben Werte haben
# (Translucency 0,85, Transmitted Color 0,98/0,48/0,35, Abstand 0,1). Die neue Fassung („Volume Skin Color“, PR #127)
# rechnet diese Haut anders um; ohne Update stellen wir hier auf Eights Aufbau um: Principled mit Subsurface
# (Random Walk Skin, Gewicht = Durchscheinen-Anteil, Radius und Maßstab wie bei Eight, weil die DAZ-Werte gleich sind),
# Grundfarbe = Hautbild, zu 35 % gemischt mit dem _SSS_-Bild hoch 3,5 (so mischt der Importer bei Eight, dort 85 %).
# Gemessen an der Wange gegen DAZs eigene Vorschaubilder (Eight trifft ihres in unserem Licht: 0,82 gegen 0,81):
#   Ty 185/129/114 (DAZ 183/128/107, vorher 138/85/75), Matt 186/136/122 (DAZ 195/155/142, vorher 129/83/73),
#   Amala 140/83/70 (DAZ 127/75/63, vorher 82/51/46). Nur Hautbild (0) war für Amala zu hell/orange, 0,85 für Matt zu
# dunkel. Eights Materialien haben keinen „DAZ Translucent“ vor einem Principled ohne Subsurface und bleiben unberührt.
# Wirkt beim Rendern, ohne Neubau.
HAUT_RADIUS = (1.0, 0.212, 0.107)  # Eight (aus derselben Transmitted Color berechnet)
HAUT_MASSSTAB = 0.0019
HAUT_MISCHUNG = 0.35  # Anteil des _SSS_-Bilds (hoch 3,5) in der Grundfarbe (Importer bei Eight: 0,85; 0 = nur Hautbild)


def haut_reparieren(body, log=print, mischung=None):
    """Haut-Materialien auf dem Iray-Weg (DAZ Translucent + Principled ohne Subsurface) auf Subsurface umstellen.
    Gibt die Namen der umgestellten Materialien zurück (schon umgestellte zählen nicht noch einmal)."""
    mischung = HAUT_MISCHUNG if mischung is None else mischung
    fertig = []
    for slot in body.material_slots:
        m = slot.material
        if not (m and m.use_nodes and m.node_tree) or m.get("ki_haut_sss"):
            continue
        nt = m.node_tree
        for tr in [n for n in nt.nodes if n.type == "GROUP" and n.node_tree and "Translucent" in n.node_tree.name]:
            ein = tr.inputs.get("BSDF")
            p = ein.links[0].from_node if ein is not None and ein.links else None
            fac = tr.inputs.get("Fac")
            farbe = tr.inputs.get("Color")
            bild = farbe.links[0].from_node if farbe is not None and farbe.links else None
            if (p is None or p.type != "BSDF_PRINCIPLED" or fac is None or fac.is_linked or fac.default_value < 0.3
                    or p.inputs["Subsurface Weight"].is_linked or p.inputs["Subsurface Weight"].default_value > 0.01
                    or bild is None or bild.type != "TEX_IMAGE" or not bild.image
                    or "_sss" not in bild.image.name.lower()):
                continue
            gewicht = fac.default_value
            for l in list(tr.outputs["BSDF"].links):  # Durchscheinen-Gruppe überbrücken
                nt.links.new(p.outputs["BSDF"], l.to_socket)
            nt.nodes.remove(tr)
            p.subsurface_method = "RANDOM_WALK_SKIN"
            p.inputs["Subsurface Weight"].default_value = gewicht
            p.inputs["Subsurface Radius"].default_value = HAUT_RADIUS
            p.inputs["Subsurface Scale"].default_value = HAUT_MASSSTAB
            for name, wert in (("Subsurface IOR", 1.4), ("Subsurface Anisotropy", 0.8)):
                if name in p.inputs:
                    p.inputs[name].default_value = wert
            basis = p.inputs["Base Color"]
            if mischung > 0 and basis.is_linked:  # wie der Importer bei Eight: Hautbild mit SSS-Bild^3,5 mischen
                gamma = nt.nodes.new("ShaderNodeGamma")
                gamma.inputs["Gamma"].default_value = 3.5
                nt.links.new(bild.outputs["Color"], gamma.inputs["Color"])
                mix = nt.nodes.new("ShaderNodeMix")
                mix.data_type = "RGBA"
                mix.inputs[0].default_value = mischung
                nt.links.new(basis.links[0].from_socket, mix.inputs[6])
                nt.links.new(gamma.outputs["Color"], mix.inputs[7])
                nt.links.new(mix.outputs[2], basis)
            m["ki_haut_sss"] = 1
            fertig.append(m.name)
            break
    if fertig:
        log("Haut auf Subsurface umgestellt (Iray-Weg des Importers):", ", ".join(fertig))
    return fertig
