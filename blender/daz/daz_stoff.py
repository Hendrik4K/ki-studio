"""Stoff-Regler je Kleidungsstück (Kleiderschrank K3, Hendrik 21.11.2026).

Was die Regler im Kleiderschrank einstellen, legt dieses Skript auf eine gebaute DAZ-Figur:
  - beim Bauen (daz_figur.py): fest in der .blend der Vorlage, also in jedem Bild, das sie nutzt,
  - als schneller Neubau aus einer schon gebauten Figur mit sonst gleichem Rezept (daz_auftrag.py) – Figur öffnen,
    Regler setzen, unter neuem Namen speichern statt alles neu zu bauen,
  - in der Live-Sitzung (modell_aufnahmen.py „live“): sofort im Nahbild zu sehen, ohne die Figur zu speichern.

stoff = {Kleidungs-.duf: {"hell": -0.5…0.5, "satt": -1…1, "glanz": -1…1, "abstand": -2…6, "formen": {id: wert}}}
  hell     Helligkeit der Stofffarbe (Farbwert × (1 + hell))
  satt     Farbstärke (Sättigung × (1 + satt); -1 = grau)
  glanz    matt (-1) … glänzend (+1): die Rauheit des Stoffs wird um 0,35 × glanz kleiner
  abstand  mm zusätzlich zum Schicht-Abstand des Stücks (Form „KI Abstand“ aus daz_gemeinsam.abstand_setzen und der
           Shrinkwrap-Abstand des Kleidungs-Netzes) – „dicker Stoff“ steht weiter von der Haut bzw. Schicht darunter ab
  formen   die eigenen Formen des Stücks (Weite, Lockern, Ärmel …), nur harmlose: nichts, was Stoff öffnet, kürzt,
           hochzieht, verschiebt oder Körperstellen betont (Hausregel „geschmackvoll“, FORM_NEIN). Durchsichtigkeit
           oder Länge gibt es als Regler nicht – kein Regler kann ein Stück „wegmachen“.

Reines Python (ohne bpy):
  python3 daz_stoff.py formen "<Kleidungs-.duf>"      → JSON-Liste der Formen [{id, name, original, min, max}]
In Blender (Prozessor, eigener Prozess):
  blender -b figur.blend --python daz_stoff.py -- anwenden rezept.json ziel.blend
      legt rezept["stoff"] auf die Figur, schreibt das Rezept in die Figur und speichert sie als ziel.blend
"""
import gzip
import json
import os
import re
import sys
from urllib.parse import unquote

INHALT = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Inhalte")

GRENZEN = {"hell": (-0.5, 0.5), "satt": (-1.0, 1.0), "glanz": (-1.0, 1.0), "abstand": (-2.0, 6.0)}
GLANZ_RAUHEIT = 0.35  # glanz +1: Rauheit 0,35 kleiner (0,5 → 0,15), -1: 0,35 größer
FORMEN_HOECHSTENS = 16
# Stoff-Werte für die Stoffsimulation (daz_stoffsim.py, Runde 6, 26.11.2026): nur gesetzt, wenn von Hand geändert –
# fehlt ein Wert, gilt der Herstellerwert (dForce): steif = Biegen/Knicken 0…1, dichte = Gewicht in g/m², dehnung =
# Dehn-Festigkeit 0…1, reibung 0…1
SIM_GRENZEN = {"steif": (0.0, 1.0, 0.01), "dichte": (20.0, 800.0, 5.0), "dehnung": (0.0, 1.0, 0.01),
               "reibung": (0.0, 1.0, 0.01)}

# Formen eines Stücks: Körperformen (Anpassung an die Figur), Gelenkkorrekturen und HD-Feinheiten sind keine Regler
FORM_KOERPER = re.compile(r"body_|_body|^fid_|pjcm|_cbs|cbs_|_ctrl|ctrl_|_bs_|^base ?(feminine|masculine)|"
                          r"^(victoria|genesis|michael|olivia|amelia)|hd\d", re.I)
# Weite und Sitz: anpassen, lockern, weiten, enger, glätten, Fall …
FORM_JA = re.compile(r"adj|adjust|loosen|loose|expand|expant|inflate|tight|tighen|smooth|drape|stretch|width|wide|"
                     r"squeeze|\bfit\b", re.I)
# Hausregel „geschmackvoll“: nichts öffnen, zeigen, kürzen, hochziehen, verschieben, drehen, schrumpfen; keine
# Brust-, Po- und Schritt-Formen; keine Sitz-/Liege-Formen und Gelenk- oder Figur-Korrekturen
FORM_NEIN = re.compile(r"open|show|down|\bup\b|lift|raise|float|short|length|pull|rotate|move|scale|bend|twist|jcm|"
                       r"spine|bed|chair|ground|sit|fix|crotch|cleav|breast|bust|glute|butt|chest|nipple|center|"
                       r"gone|hide|remove|\bcut|unzip|unbutton|sheer|transparen|slit|split|victoria|female|male|"
                       r"\bbase\b|\bhd\b|wrinkle|^(ly )?(body_bs_)?(expand|loosen) ?all$", re.I)

# deutsche Namen für die Wörter der Hersteller (der englische Name steht im Studio als Hinweis daneben)
WORTE = {
    "sleeve": "Ärmel", "sleeves": "Ärmel", "leftsleeve": "Ärmel links", "rightsleeve": "Ärmel rechts",
    "back": "hinten", "out": "nach außen", "waistband": "Bund", "front": "vorne", "side": "Seite",
    "sides": "Seiten", "waist": "Taille", "collar": "Kragen",
    "colar": "Kragen", "armpit": "Achsel", "armpits": "Achseln", "upper": "oben", "lower": "unten",
    "middle": "Mitte", "left": "links", "l": "links", "right": "rechts", "r": "rechts", "all": "alles",
    "hip": "Hüfte", "thigh": "Oberschenkel", "thighs": "Oberschenkel", "calf": "Wade", "knees": "Knie",
    "knee": "Knie", "elbow": "Ellbogen", "shoulders": "Schultern", "shoulder": "Schulter", "toes": "Zehen",
    "toe": "Zehen", "ankle": "Knöchel", "heel": "Ferse", "counter": "Kappe", "box": "Kappe", "vamp": "Blatt",
    "straps": "Träger", "strap": "Träger", "head": "Kopf", "mask": "Maske", "pockets": "Taschen",
    "abdomen": "Bauch", "neck": "Hals", "cuffs": "Bündchen", "suffs": "Bündchen", "belt": "Bund", "large": "Weite",
    "arms": "Arme", "arm": "Arm", "leg": "Bein", "legs": "Beine", "lowerback": "hinten unten",
    "upperback": "hinten oben", "lowerfront": "vorne unten", "upperfront": "vorne oben", "lowersides": "Seiten unten",
    "uppersides": "Seiten oben", "uppersdes": "Seiten oben", "width": "Breite", "wide": "weit", "drape": "Fall",
}
VERBEN = {"adj": "anpassen", "adjust": "anpassen", "loosen": "lockern", "loose": "locker", "expand": "weiten",
          "expant": "weiten", "inflate": "bauschen", "tighten": "enger", "tighen": "enger", "tight": "enger",
          "smooth": "glätten", "stretch": "strecken", "squeeze": "enger"}
GANZE = {"smooth drape": "Weicher Fall"}


def _laden(pfad):
    with open(pfad, "rb") as fh:
        roh = fh.read()
    if roh[:2] == b"\x1f\x8b":
        roh = gzip.decompress(roh)
    return json.loads(roh.decode("utf-8-sig"))


def _pfad(rel):
    """Relativer DAZ-Pfad → echter Pfad unter INHALT (Groß-/Kleinschreibung egal), sonst None. Nie außerhalb."""
    teile = [t for t in unquote(str(rel)).replace("\\", "/").split("/") if t]
    if not teile or any(t in (".", "..") for t in teile):
        return None
    pfad = INHALT
    for t in teile:
        try:
            treffer = sorted((e for e in os.listdir(pfad) if e.lower() == t.lower()), key=lambda e: e != t)
        except OSError:
            return None
        if not treffer:
            return None
        pfad = os.path.join(pfad, treffer[0])
    return pfad if os.path.realpath(pfad).startswith(os.path.realpath(INHALT) + os.sep) else None


def _name(roh):
    """„Adj LowerBack“ → „Rücken unten anpassen“; unbekannte Wörter bleiben."""
    getrennt = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", roh.replace("_", " ")).strip()
    if getrennt.lower() in GANZE:
        return GANZE[getrennt.lower()]
    roh_woerter = roh.replace("_", " ").split()
    if len(roh_woerter) > 1 and re.fullmatch(r"[A-Z]{2,4}\d*|[A-Z]\d", roh_woerter[0]):  # „M8 …“, „CHT …“: Kürzel
        roh_woerter = roh_woerter[1:]
    woerter = []  # „LowerBack“ als Ganzes, wenn es das Wort gibt – sonst getrennt
    for w in roh_woerter:
        k = w.lower()
        woerter += [w] if k in WORTE or k in VERBEN else re.sub(r"(?<=[a-z])(?=[A-Z])", " ", w).split()
    orte, tun = [], []
    for w in woerter:
        k = w.lower()
        if k in VERBEN:
            if VERBEN[k] not in tun:
                tun.append(VERBEN[k])
        else:
            orte.append(WORTE.get(k, w))
    text = " ".join(orte + tun).strip() or getrennt
    return text[:1].upper() + text[1:]


_formen_merker = {}


def formen_von(rel):
    """Die harmlosen eigenen Formen eines Kleidungsstücks: [{id, name, original, min, max, datei, punkte}].
    Nur Formen, die zu einem Netz des Stücks gehören (parent der Form = Geometrie aus seiner .duf)."""
    if rel in _formen_merker:
        return _formen_merker[rel]
    liste = []
    pfad = _pfad(rel)
    try:
        d = _laden(pfad) if pfad else {}
    except (OSError, ValueError):
        d = {}
    geometrien, ordner = set(), []
    for knoten in d.get("scene", {}).get("nodes", []):
        for g in knoten.get("geometries", []) or []:
            url = unquote(g.get("url", "")).split("#")[0]
            if url:
                geometrien.add(url.lower())
        url = unquote(knoten.get("url", "")).split("#")[0]
        if url.startswith("/data/") and url.lower().endswith(".dsf"):
            geometrien.add(url.lower())
            echt = _pfad(os.path.dirname(url))
            if echt and echt not in ordner:
                ordner.append(echt)
    gesehen = set()
    for o in ordner:
        for wurzel, _u, dateien in sorted(os.walk(os.path.join(o, "Morphs"))):
            for datei in sorted(dateien):
                stamm = datei[:-4]
                if not datei.lower().endswith(".dsf") or FORM_KOERPER.search(stamm):
                    continue
                lesbar = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", stamm.replace("_", " "))
                if not FORM_JA.search(lesbar) or FORM_NEIN.search(lesbar):
                    continue
                schluessel = re.sub(r"[\s_]+", "", stamm.lower())
                if schluessel in gesehen:  # „Expand_Sides“ und „Expand Sides“: eine Form
                    continue
                try:
                    mod = _laden(os.path.join(wurzel, datei))["modifier_library"][0]
                except (OSError, ValueError, KeyError, IndexError):
                    continue
                eltern = unquote(str(mod.get("parent", ""))).split("#")[0].lower()
                morph = mod.get("morph") or {}
                if not morph.get("deltas", {}).get("values") or (geometrien and eltern not in geometrien):
                    continue
                kanal = mod.get("channel") or {}
                try:
                    lo = max(-1.0, min(0.0, float(kanal.get("min", 0))))
                    hi = max(0.0, min(1.0, float(kanal.get("max", 1))))
                except (TypeError, ValueError):
                    lo, hi = 0.0, 1.0
                if hi - lo < 0.05:
                    hi = 1.0
                gesehen.add(schluessel)
                liste.append({"id": stamm[:80], "name": _name(kanal.get("label") or stamm)[:60],
                              "original": str(kanal.get("label") or stamm)[:80], "min": lo, "max": hi,
                              "datei": os.path.join(wurzel, datei), "punkte": morph.get("vertex_count")})
    liste = sorted(liste, key=lambda f: f["name"].lower())[:FORMEN_HOECHSTENS]
    _formen_merker[rel] = liste
    return liste


def _zahl(wert, lo, hi, schritt):
    try:
        w = float(wert)
    except (TypeError, ValueError):
        return 0.0
    if w != w:  # NaN
        return 0.0
    return round(round(max(lo, min(hi, w)) / schritt) * schritt, 3)


def stoff_von(roh, kleidung):
    """Die Stoff-Regler aus dem Studio, geprüft: nur getragene Stücke, Zahlen in ihren Grenzen, nur bekannte Formen,
    nichts Neutrales. Leer → {} (die Figur bleibt dieselbe Datei wie ohne Regler)."""
    if not isinstance(roh, dict):
        return {}
    fertig = {}
    for rel, werte in roh.items():
        if rel not in kleidung or not isinstance(werte, dict):
            continue
        eins = {}
        for feld, (lo, hi) in GRENZEN.items():
            w = _zahl(werte.get(feld), lo, hi, 0.5 if feld == "abstand" else 0.05)
            if w:
                eins[feld] = w
        sim = werte.get("sim")
        if isinstance(sim, dict):
            gewaehlt = {}
            for feld, (lo, hi, schritt) in SIM_GRENZEN.items():
                try:
                    w = float(sim[feld])
                except (KeyError, TypeError, ValueError):
                    continue
                if w == w:
                    gewaehlt[feld] = round(round(max(lo, min(hi, w)) / schritt) * schritt, 3)
            if gewaehlt:
                eins["sim"] = gewaehlt
        formen = werte.get("formen")
        if isinstance(formen, dict) and formen:
            bekannt = {f["id"]: f for f in formen_von(rel)}
            gewaehlt = {}
            for fid, w in formen.items():
                f = bekannt.get(fid)
                if f:
                    w = _zahl(w, f["min"], f["max"], 0.05)
                    if w:
                        gewaehlt[fid] = w
            if gewaehlt:
                eins["formen"] = dict(sorted(gewaehlt.items()))
        if eins:
            fertig[rel] = eins
    return dict(sorted(fertig.items()))


# ---------------------------------------------------------------------------------------------------------------
# Ab hier nur in Blender (bpy erst beim Aufruf)

KI_FARBE = "KI Stoff Farbe"
KI_GLANZ = "KI Stoff Glanz"
KI_FORM = "KI Form "
FARB_BILD = re.compile(r"diffuse|base ?colou?r|albedo|basecolor|_col\b|color", re.I)


def figur():
    """(Rig, Körper) der DAZ-Figur aus der DAZ-Strecke, sonst (None, None)."""
    import bpy
    for ob in bpy.context.scene.objects:
        if ob.type == "ARMATURE" and ob.get("ki_studio_koerper"):
            return ob, bpy.context.scene.objects.get(ob["ki_studio_koerper"])
    return None, None


def _grundname(name):
    return re.sub(r"( mesh)?(\.\d{3})*$", "", name.lower()).strip()


def stueck_objekte(rel):
    """Die Netze eines getragenen Kleidungsstücks in der Szene: zuerst die beim Bauen markierten (ki_kleidung), bei
    älteren Figuren über die Knotennamen der .duf („G9 Base Shorts“ → „G9 Base Shorts Mesh“). Ohne Kleinteile am
    Stück (Reißverschluss, Niete) und ohne die unsichtbaren Kollisions-Kopien."""
    import bpy
    netze = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data.polygons
             and not o.get("ki_kollision") and not (o.parent and o.parent.type == "MESH")]
    markiert = [o for o in netze if o.get("ki_kleidung") == rel]
    if markiert:
        return markiert
    pfad = _pfad(rel)
    try:
        d = _laden(pfad) if pfad else {}
    except (OSError, ValueError):
        return []
    namen = set()
    for knoten in d.get("scene", {}).get("nodes", []):
        if knoten.get("geometries") or "#" in str(knoten.get("url", "")):
            for n in (knoten.get("label"), knoten.get("name")):
                if n:
                    namen.add(_grundname(str(n)))
    return [o for o in netze if _grundname(o.name) in namen and not o.get("ki_kleidung")]


def _eigene_materialien(ob):
    """Jedes Material des Stücks nur für dieses Stück (ein geteiltes wird kopiert) – Farbe und Glanz eines Stücks
    ändern nie ein anderes."""
    for i, mat in enumerate(ob.data.materials):
        if mat is not None and mat.users > 1 and mat.use_nodes:
            kopie = mat.copy()
            ob.data.materials[i] = kopie
    return [m for m in ob.data.materials if m is not None and m.use_nodes and m.node_tree]


def _ki_knoten(baum, name):
    return [n for n in baum.nodes if n.name.startswith(name)]


def _farb_eingaenge(baum):
    """Wo die Stofffarbe hineinläuft: Grundfarbe des Principled BSDF bzw. Farbe des Diffuse BSDF; ohne beide (DAZ-
    Gruppen wie „DAZ Glossy“, „DAZ Thin Wall“) alle Farb-Eingänge, die das Farbbild der Textur speist."""
    ziele = []
    for n in baum.nodes:
        if n.type == "BSDF_PRINCIPLED" and n.inputs.get("Base Color") is not None:
            ziele.append(n.inputs["Base Color"])
        elif n.type == "BSDF_DIFFUSE" and n.inputs.get("Color") is not None:
            ziele.append(n.inputs["Color"])
    if ziele:
        return ziele
    for n in baum.nodes:
        if n.type == "TEX_IMAGE" and FARB_BILD.search(n.name + " " + (n.image.name if n.image else "")):
            for link in n.outputs["Color"].links:
                if link.to_socket.type == "RGBA":
                    ziele.append(link.to_socket)
    return ziele


def _farbe(ob, hell, satt):
    neutral = not hell and not satt
    for mat in ob.data.materials if neutral else _eigene_materialien(ob):
        if mat is None or not mat.node_tree:
            continue
        baum = mat.node_tree
        knoten = _ki_knoten(baum, KI_FARBE)
        if not knoten and not neutral:
            quellen = {}  # ein Knoten je Quelle: ein Farbbild, das drei Eingänge speist, bekommt einen
            for s in _farb_eingaenge(baum):
                q = s.links[0].from_socket if s.is_linked else None
                if q is not None and q.node.name.startswith(KI_FARBE):
                    continue
                hsv = quellen.get(q) if q is not None else None
                if hsv is None:
                    hsv = baum.nodes.new("ShaderNodeHueSaturation")
                    hsv.name = hsv.label = KI_FARBE
                    hsv.location = (s.node.location.x - 220, s.node.location.y)
                    if q is not None:
                        baum.links.new(q, hsv.inputs["Color"])
                        quellen[q] = hsv
                    else:
                        hsv.inputs["Color"].default_value = s.default_value
                    knoten.append(hsv)
                baum.links.new(hsv.outputs["Color"], s)
        for hsv in knoten:
            hsv.inputs["Hue"].default_value = 0.5
            hsv.inputs["Saturation"].default_value = 1.0 + satt
            hsv.inputs["Value"].default_value = 1.0 + hell
            hsv.inputs["Fac"].default_value = 1.0


def _rauheit_eingaenge(baum):
    ziele = []
    for n in baum.nodes:
        if n.type == "BSDF_PRINCIPLED" and n.inputs.get("Roughness") is not None:
            ziele.append(n.inputs["Roughness"])
        elif n.type == "GROUP" and n.node_tree is not None:
            if "Glossy" in n.node_tree.name and n.inputs.get("Roughness") is not None:
                ziele.append(n.inputs["Roughness"])
            elif "Thin Wall" in n.node_tree.name and n.inputs.get("Glossy Roughness") is not None:
                ziele.append(n.inputs["Glossy Roughness"])
    return ziele


def _glanz(ob, glanz):
    neutral = not glanz
    for mat in ob.data.materials if neutral else _eigene_materialien(ob):
        if mat is None or not mat.node_tree:
            continue
        baum = mat.node_tree
        knoten = _ki_knoten(baum, KI_GLANZ)
        if not knoten and not neutral:
            for s in _rauheit_eingaenge(baum):
                q = s.links[0].from_socket if s.is_linked else None
                if q is not None and q.node.name.startswith(KI_GLANZ):
                    continue
                plus = baum.nodes.new("ShaderNodeMath")
                plus.name = plus.label = KI_GLANZ
                plus.operation, plus.use_clamp = "ADD", True
                plus.location = (s.node.location.x - 220, s.node.location.y - 260)
                if q is not None:
                    baum.links.new(q, plus.inputs[0])
                else:
                    plus.inputs[0].default_value = s.default_value
                baum.links.new(plus.outputs[0], s)
                knoten.append(plus)
        for plus in knoten:
            plus.inputs[1].default_value = -GLANZ_RAUHEIT * glanz


def _abstand(ob, extra):
    """Zusätzlicher Abstand in mm: Form „KI Abstand“ und ki_abstand_mm (daraus rechnet das Kleidungs-Netz seinen
    Shrinkwrap-Abstand). Der Abstand vom Bauen bleibt in ki_abstand_basis_mm."""
    keys = ob.data.shape_keys.key_blocks if ob.data.shape_keys else {}
    sk = keys.get("KI Abstand") if keys else None
    je_1 = float(ob.get("ki_abstand_je_1") or 0)
    if sk is None or je_1 <= 0:
        return None
    if ob.get("ki_abstand_basis_mm") is None:
        if not extra:
            return None
        ob["ki_abstand_basis_mm"] = float(ob.get("ki_abstand_mm") or sk.value * je_1)
    ziel = max(0.0, float(ob["ki_abstand_basis_mm"]) + extra)
    sk.slider_max = max(sk.slider_max, 5.0)
    sk.value = max(0.0, min(sk.slider_max, ziel / je_1))
    ob["ki_abstand_mm"] = round(ziel, 2)
    return ziel


def _form(ob, f):
    """Die DAZ-Form f als Formschlüssel „KI Form …“ – nur wenn ihre Punktzahl zum Netz passt."""
    from mathutils import Vector
    name = (KI_FORM + f["id"])[:63]
    keys = ob.data.shape_keys.key_blocks if ob.data.shape_keys else None
    if keys is not None and keys.get(name) is not None:
        return keys[name]
    if f.get("punkte") and int(f["punkte"]) != len(ob.data.vertices):
        return None
    try:
        werte = _laden(f["datei"])["modifier_library"][0]["morph"]["deltas"]["values"]
    except (OSError, ValueError, KeyError, IndexError):
        return None
    if not ob.data.shape_keys:
        ob.shape_key_add(name="Basis", from_mix=False)
    sk = ob.shape_key_add(name=name, from_mix=False)
    basis = ob.data.shape_keys.key_blocks[0]
    n = len(ob.data.vertices)
    for i, x, y, z in werte:
        i = int(i)
        if i < n:
            sk.data[i].co = basis.data[i].co + 0.01 * Vector((x, -z, y))
    sk.slider_min, sk.slider_max = f["min"], f["max"]
    return sk


def _formen(ob, rel, formen):
    gesetzt = []
    keys = ob.data.shape_keys.key_blocks if ob.data.shape_keys else None
    if keys is not None:  # Formen, die nicht mehr gewählt sind: zurück auf 0
        for k in keys:
            if k.name.startswith(KI_FORM) and k.name[len(KI_FORM):] not in (formen or {}):
                k.value = 0.0
    for f in formen_von(rel) if formen else []:
        w = formen.get(f["id"])
        if not w:
            continue
        sk = _form(ob, f)
        if sk is not None:
            sk.value = max(f["min"], min(f["max"], float(w)))
            gesetzt.append("%s %.2f" % (f["id"], sk.value))
    return gesetzt


def netz_nachziehen(rig):
    """Live-Sitzung: das Kleidungs-Netz (daz_gemeinsam.kleidung_netz) ist schon eingerichtet – nur seine Shrinkwrap-
    Abstände auf die neuen Abstände bringen (ohne neu zu messen). Gleiche Formel wie dort."""
    import bpy
    from daz_gemeinsam import _abstand_von
    szene = bpy.context.scene
    for o in szene.objects:
        if o.type != "MESH":
            continue
        quelle = szene.objects.get(o["ki_kollision"]) if o.get("ki_kollision") else o
        if quelle is None:
            continue
        sw = o.modifiers.get("KI Netz Haut")
        if sw is not None:
            sw.offset = max(0.5, _abstand_von(rig, quelle)) / 1000
        if o is not quelle:
            continue
        try:
            paare = json.loads(o.get("ki_netz_paare") or "[]")
        except (TypeError, ValueError):
            paare = []
        for bname in paare:
            m = o.modifiers.get(("KI Netz über " + bname)[:63])
            b = szene.objects.get(bname)
            if m is not None and b is not None:
                m.offset = max(1.0, _abstand_von(rig, o) - _abstand_von(rig, b)) / 1000


def stoff_anwenden(stoff, log=print, netz=False):
    """Die Regler auf alle getragenen Stücke der Figur: gewählte Werte setzen, alles andere zurück auf neutral (so
    gibt dieselbe Wahl immer dasselbe Bild, egal von welcher Figur aus). netz=True: danach die Shrinkwrap-Abstände
    des schon eingerichteten Kleidungs-Netzes nachziehen (Live-Sitzung). Gibt einen kurzen Bericht."""
    rig, _body = figur()
    if rig is None:
        return ["keine DAZ-Figur"]
    try:
        kleidung = json.loads(rig.get("ki_studio_rezept") or "{}").get("kleidung") or []
    except ValueError:
        kleidung = []
    stoff = stoff_von(stoff, kleidung)
    bericht = []
    for rel in kleidung:
        werte = stoff.get(rel) or {}
        for ob in stueck_objekte(rel):
            _farbe(ob, werte.get("hell", 0.0), werte.get("satt", 0.0))
            _glanz(ob, werte.get("glanz", 0.0))
            ziel = _abstand(ob, werte.get("abstand", 0.0))
            formen = _formen(ob, rel, werte.get("formen") or {})
            if werte:
                bericht.append("%s: %s%s%s" % (ob.name, json.dumps({k: v for k, v in werte.items() if k != "formen"}),
                                               " Abstand %.1f mm" % ziel if ziel is not None else "",
                                               (" Formen " + ", ".join(formen)) if formen else ""))
    if netz:
        netz_nachziehen(rig)
    import bpy
    bpy.context.view_layer.update()
    for b in bericht:
        log("Stoff:", b)
    return bericht


def _anwenden_und_speichern(rezept_pfad, ziel):
    """Kommandozeile in Blender: Rezept-Stoff auf die geöffnete Figur, Rezept in die Figur, als ziel speichern."""
    import bpy
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    with open(rezept_pfad, encoding="utf-8") as fh:
        rezept = json.load(fh)
    rig, _body = figur()
    if rig is None:
        raise SystemExit("Keine DAZ-Figur in der Datei.")
    rig["ki_studio_rezept"] = json.dumps(rezept, ensure_ascii=False)
    stoff_anwenden(rezept.get("stoff") or {}, log=lambda *t: print("[stoff]", *t, flush=True))
    os.makedirs(os.path.dirname(os.path.abspath(ziel)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=ziel, compress=True, copy=True)
    print("[stoff] Gespeichert:", ziel, flush=True)


if __name__ == "__main__":
    if "--" in sys.argv:  # in Blender
        befehl, *rest = sys.argv[sys.argv.index("--") + 1:]
        if befehl == "anwenden":
            _anwenden_und_speichern(rest[0], rest[1])
        else:
            raise SystemExit("Unbekannter Befehl: " + befehl)
    elif len(sys.argv) >= 3 and sys.argv[1] == "formen":
        print(json.dumps([{k: f[k] for k in ("id", "name", "original", "min", "max")} for f in formen_von(sys.argv[2])],
                         ensure_ascii=False))
    else:
        raise SystemExit(__doc__)
