"""Baustein „Blender-Modell“ der Fashion-Werkstatt: feste Aufnahmen einer fertigen Figur aus einer .blend.

Die Datei des Nutzers bleibt, wie sie ist – das Skript öffnet sie, ändert nur im Speicher Kamera, Licht und
Sichtbarkeit und speichert sie nie (nur eine Kopie der Szene unter neuem Namen, siehe szene_sichern). Weil jedes
Bild aus demselben 3D-Modell kommt, passen Gesicht, Figur und Kleidung in allen Aufnahmen genau zusammen; die KI
(z. B. „Fotoserie veredeln“) macht danach nur noch Fotos daraus.

  blender -b MODELL.blend --python modell_aufnahmen.py -- pruefen ERGEBNIS.json VORSCHAU.png
      sortiert die Objekte (Person, Kleidung, Accessoire, Umgebung, Steuerung), sucht fehlende Texturen im Ordner,
      und rendert ein kleines Vorschaubild (vorne, ganze Figur, Studiolicht)
  blender -b MODELL.blend --python modell_aufnahmen.py -- rendern AUFTRAG.json
      AUFTRAG.json: {"ordner": Zielordner, "aufnahmen": [{"winkel": 0, "hoehe": "auge", "abstand": "ganz",
      "licht": "studio"}], "hintergrund": "datei"|"grau"|"transparent", "ausblenden": [Objektnamen],
      "aufloesung": [1024, 1280], "qualitaet": "schnell"|"fein", "gpu": true}
      DAZ-Figuren: nah/portraet/closeup richten sich am Kopf aus, Augenkontakt (Auftrag "augenkontakt": false = aus)
      schreibt je Aufnahme ein PNG und meldet „BILD i n Pfad“, am Ende „ERGEBNIS {…}“
      Mit "raum": {blend, muster, lichter, welt, ort, blick} (von der Brücke, MODELL_RAEUME) steht die Figur in echter
      Größe in einem angehängten Raum – siehe studio_raum.py; Licht "raum" nutzt dessen Lampen.

Maßstab: Figuren aus Rig-Baukästen sind oft in Zentimetern gebaut (1,71 m = 171 Einheiten). Kamera, Licht und
Lichtstärken richten sich deshalb nach der Höhe der Figur, nicht nach festen Metern.
"""
import json
import math
import os
import re
import shutil
import sys
import time

import bpy
from mathutils import Matrix, Vector

befehl, *argumente = sys.argv[sys.argv.index("--") + 1:]
szene = bpy.context.scene

# Rollen nach dem Objektnamen – das letzte passende Wort entscheidet nicht, sondern die Reihenfolge hier:
# Steuerung vor Accessoire vor Kleidung vor Person (ein „EyeGluss“ ist eine Brille, kein Auge).
ROLLEN = [
    ("steuerung", re.compile(r"^cs_|gui|_txt|widget|ctrl|control|rig|ref.?(circle|shape)|^misc\d", re.I)),
    ("accessoire", re.compile(r"ear.?ring|neck.?l|necklace|ring|gluss|glass|brille|watch|uhr|band|bag|tasche|"
                              r"hat|hut|cap|schmuck|jewel", re.I)),
    ("kleidung", re.compile(r"coat|outfit|suit|anzug|jacke|jacket|blazer|shirt|hemd|blouse|bluse|pant|hose|trouser|"
                            r"skirt|rock|dress|kleid|shoe|schuh|boot|sock|bra|panty|underwear|cloth|kleidung|"
                            r"garment|vest|weste|sweater|pullover|hoodie|top\b|jeans|tie|krawatte|belt|guertel|"
                            r"glove|scarf|schal", re.I)),
    ("person", re.compile(r"body|koerper|skin|haut|head|kopf|face|gesicht|hair|haar|eye|auge|lash|wimper|brow|"
                          r"teeth|tooth|zahn|zaehne|tongue|toung|zunge|jaw|nail|female|male|girl|boy|woman|man\b|"
                          r"character|figur", re.I)),
]

# Aufnahme-Bausteine: Abstand = welcher Teil der Figur das Bild füllt (Anteil der Höhe von unten) und Brennweite
ABSTAENDE = {
    "ganz": (0.0, 1.0, 50),        # ganze Figur
    "halbnah": (0.45, 1.0, 70),    # ab der Hüfte
    "nah": (0.70, 1.0, 85),        # Brust und Kopf
    "detail": (0.55, 0.85, 100),   # Oberkörper/Kleidung ohne Kopf – Stoff, Knöpfe, Revers
    "portraet": (0.72, 1.0, 85),   # Kopf und Schultern (Licht-Studio)
    "closeup": (0.85, 1.0, 105),   # nur der Kopf, knapp bis zum Hals (Licht-Studio)
}
HOEHEN = {"auge": 0.0, "oben": 22.0, "unten": -14.0}
LICHTER = ("datei", "studio", "hdr", "seitenlicht", "gegenlicht", "stufe1", "stufe2", "stufe3", "stufe4", "portraet",
           "raum")
# Tiefenschärfe-Studio u. a.: "raum" = die Lampen des angehängten Raums + weiches Haupt-/Aufhelllicht (studio_raum.py)
# Positions-Studio: "portraet" = Lichtstufe 3 + Reflektor auf Kniehöhe (hellt Kinn und Hals von unten auf)
# Licht-Studio: die klassische Lichtreihe der Porträtfotografie, ein Licht kommt je Stufe dazu –
# 1 Führungslicht, 2 + Aufhelllicht, 3 + Streiflicht (Kante von hinten), 4 + Hintergrundlicht (auf der Wand)


def melden(text):
    print(text, flush=True)


# ---------------------------------------------------------------------------------------------- Bestandsaufnahme

def gerendert(obj):
    """Wird das Objekt im fertigen Bild zu sehen sein? (In der Szene, nicht für das Rendern ausgeblendet, keine
    ausgeblendete Sammlung auf dem Weg dorthin.)"""
    if obj.name not in szene.objects or obj.hide_render:
        return False
    def sammlung_an(layer):
        if layer.exclude or layer.collection.hide_render:
            return None
        if obj.name in layer.collection.objects:
            return True
        for kind in layer.children:
            if sammlung_an(kind):
                return True
        return None
    return bool(sammlung_an(bpy.context.view_layer.layer_collection))


# DAZ-Figuren: Teile der Figur selbst (Genesis-Netze, Brauen, Wimpern, Haar) – alles andere am Rig ist Kleidung
DAZ_PERSON = re.compile(r"genesis ?\d|^g\d ?(eye|tear|mouth|teeth|brow|lash)|eyebrow|eyelash|\beyes?\b|tear|mouth|"
                        r"teeth|tongue|(?<!c)hair|haar", re.I)
DAZ_HAARSCHMUCK = re.compile(r"hair.?(band|clip|pin|tie|bow|ribbon)|haar.?(band|spange|klammer)", re.I)
_daz = {}


def daz_rig():
    """Das DAZ-Rig der Datei (einmal ermittelt, die Knochen ändern sich nicht) oder None."""
    if "rig" not in _daz:
        _daz["rig"] = daz_figur()[0]
    return _daz["rig"]


def am_rig(obj, rig):
    """Hängt das Objekt (auch über Zwischenobjekte wie Reißverschluss-Leere) am Rig oder hat es den Armatur-Modifikator?"""
    kette = obj
    for _ in range(16):
        if kette is None:
            break
        if kette == rig:
            return True
        kette = kette.parent
    return any(m.type == "ARMATURE" and m.object == rig for m in getattr(obj, "modifiers", []))


def daz_rolle(obj, rig):
    """Rolle eines Objekts an einer DAZ-Figur – oder None, dann gelten die Namensregeln. Person = der Körper
    (ki_studio_koerper), die Genesis-Teile (Augen, Mund, Brauen, Wimpern) und das Haar; „Hair“ schlägt „cap“.
    Alles andere am Rig (Outfit-Körper „CHT Number 08 Body“, Reißverschlüsse, Schuhe) ist Kleidung oder Accessoire."""
    name = obj.name
    koerper = rig.get("ki_studio_koerper")
    if koerper and name == koerper:
        return "person"
    if DAZ_PERSON.search(name) and not DAZ_HAARSCHMUCK.search(name):
        return "person"
    if obj.type == "CURVES":
        return "person"  # Haarkurven
    if not koerper:
        return None  # ohne bekannten Körper kein Raten – Namensregeln
    return "accessoire" if ROLLEN[1][1].search(name) else "kleidung"


def rolle(obj):
    if obj.get("ki_raum"):
        return "raum"  # Teil eines angehängten Raums (studio_raum.py) – „chair“ ist kein „hair“
    if obj.type in ("FONT", "CURVE", "EMPTY", "ARMATURE"):
        return "steuerung"
    if obj.type == "LIGHT":
        return "licht"
    if obj.type == "CAMERA":
        return "kamera"
    if obj.type in ("MESH", "CURVES") and not ROLLEN[0][1].search(obj.name):
        rig = daz_rig()
        if rig is not None and am_rig(obj, rig):
            gefunden = daz_rolle(obj, rig)
            if gefunden:
                return gefunden
    for name, muster in ROLLEN:
        if muster.search(obj.name):
            return name
    # unbenannte Netze an der Figur (am Rig) zählen zur Person, alles andere ist Umgebung
    return "person" if obj.parent and obj.parent.type == "ARMATURE" else "umgebung"


# Unterwäsche und Bikini werden nie ausgeblendet – Inhaltsregel des Studios (geschmackvoll, keine Nacktheit).
# Dazu alles, was die Datei selbst als „immer an“ markiert (ki_immer_an, siehe professorin_teilen.py).
UNTERWAESCHE = re.compile(r"panty|panties|underwear|unterw(ae|ä)sche|bikini|lingerie|(^|[_\W])bra([_\W]|$)", re.I)


def immer_an(obj):
    if obj.get("ki_pflicht_ohne"):  # bedeckt nur bedingt – siehe pflicht_an
        return False
    return bool(obj.get("ki_immer_an")) or (obj.type in ("MESH", "CURVES") and bool(UNTERWAESCHE.search(obj.name)))


def pflicht_an(ausblenden):
    """ki_pflicht_ohne „A,B“ (professorin_teilen.py): ein Stück, das nur abgelegt werden darf, solange A und B getragen
    werden. Bei der Professorin (21.11.2026) gegenseitig: Bikini-Oberteil nur mit Jacke ablegbar, Jacke nur mit
    Bikini-Oberteil – oben bleibt immer eins an; sind beide in der Liste, bleiben beide an. Fehlt eines davon
    (ausgeblendet oder nicht in der Datei), bleibt es an. Gibt die Ausblend-Liste ohne solche Stücke."""
    bleibt = set()
    for o in szene.objects:
        namen = [n for n in str(o.get("ki_pflicht_ohne") or "").split(",") if n]
        if namen and any(n not in szene.objects or n in ausblenden for n in namen):
            bleibt.add(o.name)
    return {n for n in ausblenden if n not in bleibt}


def ausblend_regeln(liste):
    """Was wirklich ausgeblendet wird – die Inhaltsregel gilt hier, egal was das Studio schickt: „immer an“ (das
    Bikini-Unterteil, Unterwäsche) nie; „pflicht ohne“ (pflicht_an) nur, solange das Bedeckende getragen wird; ein
    Stück, das nur mit einem anderen wirkt (ki_nur_mit: der Blusen-Einsatz unter der Jacke), geht mit ihm."""
    aus = {n for n in liste if not (n in szene.objects and immer_an(szene.objects[n]))}
    aus = pflicht_an(aus)
    aus |= {o.name for o in szene.objects if o.get("ki_nur_mit") in aus and not immer_an(o)}
    return aus


def teile_ausblenden(liste):
    """Abgelegte Stücke für Ansicht UND Render aus (hide_viewport + hide_render – Hendrik 21.11.2026), Rig-Griffe und
    Gesichts-Regler nie ins Bild; die Formvarianten der inneren Stücke danach (unter_formen). Nur in der geöffneten
    Kopie im Speicher – die Datei wird nie gespeichert. Gibt die Ausblend-Liste nach den Regeln."""
    aus = ausblend_regeln(liste)
    for obj in szene.objects:
        if obj.name in aus:
            obj.hide_render = True
            obj.hide_viewport = True
        elif rolle(obj) == "steuerung" and obj.type in ("FONT", "CURVE", "MESH"):
            obj.hide_render = True
    unter_formen(aus)
    return aus


FARBE = re.compile(r"^#[0-9a-fA-F]{6}$")


def stueck_farben(obj):
    """Die zusätzlichen Farben eines Stücks aus der Datei (ki_farben, höchstens drei): [{name, farbe}]."""
    try:
        liste = json.loads(obj.get("ki_farben") or "[]")
    except (TypeError, ValueError):
        return []
    return [{"name": str(f.get("name") or f.get("farbe"))[:40], "farbe": f["farbe"].lower()}
            for f in liste if isinstance(f, dict) and FARBE.match(str(f.get("farbe") or ""))][:3]


def toenen(obj, farbe):
    """Färbt ein Stück beim Rendern um (nur im Speicher): die Grundfarbe wird zur gewählten Farbe, die Helligkeit
    der Textur (Nadelstreifen, Falten) bleibt als leichtes Muster erhalten. Jedes Material bekommt dafür eine eigene
    Kopie – die anderen Stücke mit demselben Material bleiben, wie sie sind. Gibt eine Funktion zum Zurücksetzen."""
    if obj.type != "MESH" or not FARBE.match(str(farbe or "")):
        return lambda: None
    srgb = [int(farbe[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    mittel = float(obj.get("ki_mittel") or 0) or None
    vorher = list(obj.data.materials)
    for i, mat in enumerate(vorher):
        if not mat or not mat.node_tree:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        eingang = bsdf.inputs.get("Base Color") if bsdf else None
        if eingang is None:
            continue
        kopie = mat.copy()
        kopie.name = f"{mat.name} (KI-Studio {farbe})"
        baum = kopie.node_tree
        bsdf = next(n for n in baum.nodes if n.type == "BSDF_PRINCIPLED")
        eingang = bsdf.inputs["Base Color"]
        quelle = eingang.links[0].from_socket if eingang.links else None
        mix = baum.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs[6].default_value = (*linear, 1.0)  # A: die neue Farbe
        if quelle is not None and mittel:
            # Muster: Helligkeit / Mittel des Stücks, abgeschwächt (0,7 + 0,3 · Verhältnis) und begrenzt
            grau = baum.nodes.new("ShaderNodeRGBToBW")
            baum.links.new(quelle, grau.inputs[0])
            teilen = baum.nodes.new("ShaderNodeMath")
            teilen.operation = "DIVIDE"
            teilen.inputs[1].default_value = mittel
            baum.links.new(grau.outputs[0], teilen.inputs[0])
            muster = baum.nodes.new("ShaderNodeMath")
            muster.operation = "MULTIPLY_ADD"
            muster.inputs[1].default_value = 0.3
            muster.inputs[2].default_value = 0.7
            baum.links.new(teilen.outputs[0], muster.inputs[0])
            grenze = baum.nodes.new("ShaderNodeMath")
            grenze.operation = "MINIMUM"
            grenze.inputs[1].default_value = 1.8
            baum.links.new(muster.outputs[0], grenze.inputs[0])
            baum.links.new(grenze.outputs[0], mix.inputs[7])
        else:
            mix.inputs[7].default_value = (1.0, 1.0, 1.0, 1.0)
        baum.links.new(mix.outputs[2], eingang)
        obj.data.materials[i] = kopie

    def zurueck():
        for i, mat in enumerate(vorher):
            kopie = obj.data.materials[i]
            obj.data.materials[i] = mat
            if kopie is not mat and kopie is not None and kopie.users == 0:
                bpy.data.materials.remove(kopie)
    return zurueck


def unter_formen(ausblenden, nur=None):
    """Formvarianten „ki_unter_<Stück>“ (professorin_teilen.py): ein inneres Stück liegt etwas tiefer, wenn das äußere
    getragen wird (der Bikini unter der Jacke sticht sonst durch). An, wenn das Stück im Bild ist; nur=Objekt: allein
    gerendert (Kachelbild) – dann sind alle aus."""
    for obj in szene.objects:
        formen = obj.data.shape_keys if obj.type == "MESH" and obj.data.shape_keys else None
        if not formen:
            continue
        for form in formen.key_blocks:
            if form.name.startswith("ki_unter_"):
                partner = szene.objects.get(form.name[len("ki_unter_"):])
                form.value = 1.0 if nur is None and partner is not None and partner.name not in ausblenden and \
                    gerendert(partner) else 0.0


def objekte():
    liste = []
    for obj in szene.objects:
        if obj.type not in ("MESH", "CURVE", "CURVES", "FONT", "LIGHT", "CAMERA") or not gerendert(obj):
            continue
        eintrag = {"name": obj.name, "typ": obj.type.lower(), "rolle": rolle(obj)}
        # Angaben fürs Studio aus der Datei (professorin_teilen.py): Kachel-Name, Farben, immer an
        if isinstance(obj.get("ki_titel"), str):
            eintrag["titel"] = obj["ki_titel"]
        farben = stueck_farben(obj)
        if farben:
            eintrag["farben"] = farben
        if immer_an(obj):
            eintrag["immer_an"] = True
        if isinstance(obj.get("ki_nur_mit"), str):
            eintrag["nur_mit"] = obj["ki_nur_mit"]
        if isinstance(obj.get("ki_pflicht_ohne"), str):
            eintrag["pflicht_ohne"] = [n for n in obj["ki_pflicht_ohne"].split(",") if n]
        if obj.type == "MESH":
            eintrag["punkte"] = len(obj.data.vertices)
            eintrag["materialien"] = [m.name for m in obj.data.materials if m]
        elif obj.type == "CURVES":  # Haarkurven (Blender-Haar, z. B. DAZ-Pixie)
            eintrag["punkte"] = len(obj.data.points)
            eintrag["materialien"] = [m.name for m in obj.data.materials if m]
        liste.append(eintrag)
    return liste


def ordner_der_datei():
    return os.path.dirname(bpy.data.filepath)


def texturen_reparieren():
    """Fehlende Bilder im Ordner der .blend suchen – Groß-/Kleinschreibung egal, auch mit Vorsilbe („PHair_Alpha“
    → „Hair_Alpha“). Nur im Speicher: die Datei bleibt unverändert. Gibt (repariert, fehlt) zurück."""
    ordner = ordner_der_datei()
    vorhanden = {}
    for wurzel, _, dateien in os.walk(ordner):
        for datei in dateien:
            vorhanden.setdefault(datei.lower(), os.path.join(wurzel, datei))
    repariert, fehlt = [], []
    for bild in bpy.data.images:
        if bild.source not in ("FILE", "SEQUENCE") or bild.packed_file:
            continue
        pfad = bpy.path.abspath(bild.filepath)
        if os.path.isfile(pfad):
            continue
        name = os.path.basename(bild.filepath.replace("\\", "/")).lower()
        treffer = vorhanden.get(name)
        if not treffer:
            kandidaten = [p for n, p in vorhanden.items() if len(n) > 4 and (name.endswith(n) or n.endswith(name))]
            treffer = kandidaten[0] if len(kandidaten) == 1 else None
        if treffer:
            bild.filepath = treffer
            bild.reload()
            repariert.append({"bild": bild.name, "war": name, "jetzt": os.path.relpath(treffer, ordner)})
        else:
            fehlt.append(os.path.basename(bild.filepath.replace("\\", "/")))
    return repariert, fehlt


# ---------------------------------------------------------------------------------------------- Figur vermessen

def figur_rahmen(ausblenden=()):
    """Unterkante, Oberkante und Mitte von Person und Kleidung (mit der Pose des Rigs) sowie die Blickrichtung."""
    dg = bpy.context.evaluated_depsgraph_get()
    ecken = []
    for obj in szene.objects:
        if obj.type not in ("MESH", "CURVES") or not gerendert(obj) or obj.name in ausblenden:
            continue
        if rolle(obj) not in ("person", "kleidung", "accessoire"):
            continue
        ev = obj.evaluated_get(dg)
        ecken += [ev.matrix_world @ Vector(c) for c in ev.bound_box]
    if not ecken:
        raise SystemExit("In der Datei ist keine Figur zu finden (kein Netz mit Person oder Kleidung).")
    unten = Vector((min(c.x for c in ecken), min(c.y for c in ecken), min(c.z for c in ecken)))
    oben = Vector((max(c.x for c in ecken), max(c.y for c in ecken), max(c.z for c in ecken)))
    return unten, oben, blickrichtung(unten, oben, dg)


def blickrichtung(unten, oben, dg):
    """Wohin die Figur schaut (waagerecht, normiert): von der Körpermitte zu den Augen. Ohne Augen: Blenders
    Konvention, Vorderseite nach -Y."""
    rig = daz_rig()
    pb = rig.pose.bones.get("head") if rig else None
    if pb is not None:
        # DAZ-Figur: von der Kopf-Gelenk-Mitte zu den Augen (bei Drehung der Figur oder erhobenem Arm sagt die Umriss-
        # Mitte nichts über die Blickrichtung). Nur nahe einer Achse (≤ 15°) wird auf sie gerundet.
        augen_m = augen_mitte()
        if augen_m is not None:
            richtung = Vector((augen_m.x, augen_m.y, 0)) - Vector(((rig.matrix_world @ pb.head).x,
                                                                    (rig.matrix_world @ pb.head).y, 0))
            if richtung.length > 1e-6:
                richtung.normalize()
                for achse in (Vector((0, -1, 0)), Vector((0, 1, 0)), Vector((1, 0, 0)), Vector((-1, 0, 0))):
                    if richtung.dot(achse) > math.cos(math.radians(15)):
                        return achse
                return richtung
    augen = [o for o in szene.objects if o.type == "MESH" and re.search(r"eye", o.name, re.I)
             and not re.search(r"gluss|glass|lash|brow", o.name, re.I) and gerendert(o)]
    if augen:
        punkte = []
        for auge in augen:
            ev = auge.evaluated_get(dg)
            punkte += [ev.matrix_world @ Vector(c) for c in ev.bound_box]
        mitte_augen = sum(punkte, Vector()) / len(punkte)
        mitte = (unten + oben) / 2
        richtung = Vector((mitte_augen.x - mitte.x, mitte_augen.y - mitte.y, 0))
        # nur die Achse, die klar heraussticht – die Augen liegen vorne, aber nie genau mittig
        if richtung.length > 1e-6:
            if abs(richtung.y) >= abs(richtung.x):
                return Vector((0, math.copysign(1, richtung.y), 0))
            return Vector((math.copysign(1, richtung.x), 0, 0))
    return Vector((0, -1, 0))


# ---------------------------------------------------------------------------------------------- Kamera und Licht

def augen_mitte():
    """Die Mitte zwischen den Augen (mit der Pose des Rigs) – dorthin zielt die Schärfe. None ohne Augen."""
    dg = bpy.context.evaluated_depsgraph_get()
    punkte = []
    for obj in szene.objects:
        if obj.type == "MESH" and re.search(r"eye", obj.name, re.I) and \
                not re.search(r"gluss|glass|lash|brow|liner|shadow", obj.name, re.I) and gerendert(obj):
            ev = obj.evaluated_get(dg)
            punkte += [ev.matrix_world @ Vector(c) for c in ev.bound_box]
    return sum(punkte, Vector()) / len(punkte) if punkte else None


KOPF_ABSTAENDE = ("nah", "portraet", "closeup")


def kopf_punkt():
    """Mitte der Augen (mit Pose) – ohne Augen die Mitte des Knochens „head“ (DAZ). None ohne beides."""
    punkt = augen_mitte()
    if punkt is not None:
        return punkt
    rig = daz_rig()
    pb = rig.pose.bones.get("head") if rig else None
    if pb is None:
        return None
    return rig.matrix_world @ ((pb.head + pb.tail) / 2)


def kopf_rahmen(unten, oben, ausblenden):
    """DAZ-Figuren: der Ausschnitt für nah/portraet/closeup hängt am Kopf, nicht am Anteil der Umriss-Höhe (bei einem
    erhobenen Arm, im Sitzen oder in der Hocke stimmt der Umriss nicht). Gibt eine „gedachte stehende Figur“
    zurück: gleiche Größe wie in der Grundpose (Rest-Pose des Rigs), Kopf an der Stelle des echten Kopfes – die
    Anteile aus ABSTAENDE passen dann wieder. Ohne DAZ-Rig oder Kopf-Info: None (altes Verhalten)."""
    rig = daz_rig()
    if rig is None:
        return None
    kopf = kopf_punkt()
    if kopf is None:
        return None
    if "rest" not in _daz:
        # Maße der Figur in der Grundpose (Arme unten) – einmal messen, Pose danach zurück
        alt = rig.data.pose_position
        try:
            rig.data.pose_position = "REST"
            bpy.context.view_layer.update()
            r_unten, r_oben, _ = figur_rahmen(ausblenden)
            r_kopf = kopf_punkt()
        finally:
            rig.data.pose_position = alt
            bpy.context.view_layer.update()
        _daz["rest"] = (r_oben.z - r_unten.z, (r_oben.z - r_kopf.z) if r_kopf is not None else None)
    hoehe, ueber_kopf = _daz["rest"]
    if not ueber_kopf or hoehe <= 0:
        return None
    v_oben = Vector((kopf.x, kopf.y, kopf.z + ueber_kopf))
    v_unten = Vector((kopf.x, kopf.y, v_oben.z - hoehe))
    return v_unten, v_oben


def ausschnitt_am_kopf(aufnahme):
    """Soll diese Aufnahme am Kopf ausgerichtet werden (nah, Porträt, Close-up oder ein Rahmen ab 70 % der Höhe)?"""
    rahmen = aufnahme.get("rahmen")
    if isinstance(rahmen, (list, tuple)) and len(rahmen) == 2:
        return float(rahmen[0]) >= 0.7
    return aufnahme.get("abstand") in KOPF_ABSTAENDE


AUGEN_KNOCHEN = (("l_eye", "r_eye"), ("lEye", "rEye"))  # Genesis 9, Genesis 8


def augenkontakt(kamera, an):
    """DAZ-Figuren: die Augen-Knochen blicken in die Kamera (wie „augenkontakt“ in daz/daz_render.py: gedämpftes
    Verfolgen, Einfluss 0,85) – ohne das schaut Eight im Porträt zur Seite nach oben. an=False nimmt es wieder weg
    (nur im Speicher, gilt je Aufnahme). Gibt zurück, ob etwas gesetzt wurde."""
    rig = daz_rig()
    if rig is None:
        return False
    getan = False
    for paar in AUGEN_KNOCHEN:
        for name in paar:
            pb = rig.pose.bones.get(name)
            if pb is None:
                continue
            for c in [c for c in pb.constraints if c.name == "KI-Studio Blick"]:
                pb.constraints.remove(c)
            if an:
                c = pb.constraints.new("DAMPED_TRACK")
                c.name = "KI-Studio Blick"
                c.target, c.track_axis, c.influence = kamera, "TRACK_Y", 0.85
                getan = True
    bpy.context.view_layer.update()
    return getan


# Kamera-Ziel für Nahaufnahmen außerhalb der Körpermitte: Knochennamen je Rig-Baukasten (Auto-Rig Pro, Rigify,
# DAZ Genesis 8/9, Mixamo). Links/rechts aus Sicht der Figur.
ZIEL_KNOCHEN = {
    "hand_links": ("hand.l", "hand.L", "DEF-hand.L", "lHand", "l_hand", "mixamorig:LeftHand"),
    "hand_rechts": ("hand.r", "hand.R", "DEF-hand.R", "rHand", "r_hand", "mixamorig:RightHand"),
    "fuss_links": ("foot.l", "foot.L", "DEF-foot.L", "lFoot", "l_foot", "mixamorig:LeftFoot"),
    "fuss_rechts": ("foot.r", "foot.R", "DEF-foot.R", "rFoot", "r_foot", "mixamorig:RightFoot"),
}
ZIEL_PAARE = {"haende": ("hand_links", "hand_rechts"), "fuesse": ("fuss_links", "fuss_rechts")}


def ziel_punkt(name):
    """Weltpunkt für aufnahme["ziel"] (hand_links, hand_rechts, fuss_links, fuss_rechts, haende, fuesse) in der
    aktuellen Pose – oder None, wenn kein Rig den Knochen hat. Hand: Mitte der Finger (halbe Handknochenlänge hinter
    dem Knochenende), Fuß: Mitte des Fußknochens auf Höhe des Ballens. Paare: Mitte zwischen beiden."""
    if name in ZIEL_PAARE:
        punkte = [ziel_punkt(n) for n in ZIEL_PAARE[name]]
        return (punkte[0] + punkte[1]) / 2 if all(punkte) else None
    namen = ZIEL_KNOCHEN.get(name)
    if not namen:
        return None
    for rig in [o for o in szene.objects if o.type == "ARMATURE"]:
        for knochen in namen:
            pb = rig.pose.bones.get(knochen)
            if pb is not None:
                if name.startswith("hand"):
                    lokal = pb.tail + (pb.tail - pb.head) * 0.5  # Mitte der Finger
                else:
                    lokal = (pb.head + pb.tail) / 2
                    lokal.z = pb.tail.z  # Höhe des Fußballens: Schuh samt Sohle bleibt im Bild
                return rig.matrix_world @ lokal
    return None


def kamera_setzen(aufnahme, unten, oben, vorne, breite_zu_hoehe):
    """Eine eigene Kamera für die Aufnahme: winkel 0 = von vorne, 90 = von der rechten Seite der Figur
    (im Uhrzeigersinn um sie herum, von oben gesehen), hoehe = Blick von Augenhöhe, von oben oder von unten.

    Studio-Reihen (Brennweite, Einstellung, Tiefenschärfe, Position) geben einzeln vor:
      rahmen [von, bis]  – welcher Teil der Figur das Bild füllt (Anteil der Höhe von unten), statt abstand
      brennweite (mm)    – der Rahmen bleibt gleich, die Kamera rückt nach (Perspektive ändert sich)
      kamera_fest (mm)   – die Kamera steht, wo sie mit dieser Brennweite für den Rahmen stünde; eine andere
                           brennweite ändert dann nur den Ausschnitt (wie Zoomen am selben Standort)
      neigung (Grad)     – + von oben, − von unten, statt hoehe; die Kamera kreist um die Bildmitte
      kamera_hoehe       – "augen": die Kamera steht auf Augenhöhe und neigt sich nur zur Mitte des Rahmens
      fahrt (m)          – Mausrad (Hendrik 08.12.2026): so weit fährt die Kamera danach entlang ihres Blicks vor
                           (+) oder zurück (−), in Metern bei 1,7 m Figur; der Blick bleibt, sie darf auch durch
                           die Figur hindurch
      blende (f-Zahl)    – Schärfentiefe mit Fokus auf die Augen, umgerechnet auf die echte Größe der Figur
                           (Rig-Baukästen bauen oft in Zentimetern, Blender rechnet die Unschärfe in Metern)"""
    groesse = oben.z - unten.z
    von, bis, brennweite = ABSTAENDE.get(aufnahme.get("abstand"), ABSTAENDE["ganz"])
    rahmen = aufnahme.get("rahmen")
    if isinstance(rahmen, (list, tuple)) and len(rahmen) == 2:
        von, bis = float(rahmen[0]), float(rahmen[1])
    if aufnahme.get("brennweite"):
        brennweite = float(aufnahme["brennweite"])
    z0, z1 = unten.z + von * groesse, unten.z + bis * groesse
    ziel = Vector(((unten.x + oben.x) / 2, (unten.y + oben.y) / 2, (z0 + z1) / 2))
    spanne = (z1 - z0) * 1.12  # etwas Luft über dem Kopf und unter den Füßen
    if aufnahme.get("ziel"):
        # Nahaufnahme von Hand oder Fuß: die Bildmitte sitzt auf dem Knochen, der Rahmen gibt nur die Größe vor
        # (Anteil der Figurhöhe; ohne Rahmen 15 %)
        punkt = ziel_punkt(str(aufnahme["ziel"]))
        if punkt is not None:
            ziel = punkt.copy()
            if not (isinstance(rahmen, (list, tuple)) and len(rahmen) == 2):
                spanne = 0.15 * groesse * 1.12
        else:
            print(f"Kamera-Ziel „{aufnahme['ziel']}“ nicht gefunden – Rahmen um die Körpermitte.")

    def abstand_fuer(linse):
        halb = math.atan(18.0 / linse)  # halber Bildwinkel über die eingepasste Seite
        # die Figur muss in die Höhe passen – im Querformat ist die Höhe die kürzere Seite
        halb_hoch = halb if breite_zu_hoehe <= 1 else math.atan(math.tan(halb) / breite_zu_hoehe)
        return (spanne / 2) / math.tan(halb_hoch)

    daten = bpy.data.cameras.new("KI-Studio Kamera")
    daten.lens = brennweite
    daten.sensor_fit = "VERTICAL" if breite_zu_hoehe <= 1 else "HORIZONTAL"
    daten.sensor_height = daten.sensor_width = 36.0
    fest = aufnahme.get("kamera_fest")
    abstand = abstand_fuer(float(fest) if fest else brennweite)
    if aufnahme.get("drehpunkt") == "augen":
        # Positions-Studio: die Kamera kreist um die Mitte zwischen den Augen, immer abstand_m (echte Meter)
        # entfernt – der Kopf bleibt in jeder Höhe gleich groß; „drittel“ legt die Augen per Objektiv-
        # Verschiebung (Shift) aufs obere Bilddrittel, die optische Achse bleibt dabei auf den Augen
        ziel = augen_mitte() or Vector((ziel.x, ziel.y, unten.z + 0.925 * groesse))
        abstand = float(aufnahme.get("abstand_m") or 1.4) * groesse / 1.7
        if aufnahme.get("drittel"):
            daten.shift_y = -1 / 6 if breite_zu_hoehe <= 1 else -(1 / 6) / breite_zu_hoehe

    winkel = math.radians(float(aufnahme.get("winkel") or 0))
    if aufnahme.get("neigung") is not None:
        neigung = math.radians(max(-89.0, min(89.0, float(aufnahme["neigung"]))))
    else:
        neigung = math.radians(HOEHEN.get(aufnahme.get("hoehe"), 0.0))
    # vorne um die senkrechte Achse drehen: positiv = im Uhrzeigersinn von oben, also zur rechten Seite der Figur
    rechts = Vector((-vorne.y, vorne.x, 0)) * -1
    waagerecht = vorne * math.cos(winkel) + rechts * math.sin(winkel)
    richtung = waagerecht * math.cos(neigung) + Vector((0, 0, math.sin(neigung)))
    kamera = bpy.data.objects.new("KI-Studio Kamera", daten)
    kamera.location = ziel + richtung * abstand
    if aufnahme.get("kamera_hoehe") == "augen" and aufnahme.get("drehpunkt") != "augen":
        # Einstellungs-Studio: die Kamera steht auf Augenhöhe der Figur (Normalsicht, nicht auf Höhe der Bildmitte)
        # und neigt sich nur so weit, dass der Rahmen mittig sitzt; der Abstand gilt entlang der Blickachse
        auge = augen_mitte()
        hoehe = (auge.z if auge else unten.z + 0.925 * groesse) - ziel.z
        flach = math.sqrt(max(abstand * abstand - hoehe * hoehe, (0.05 * abstand) ** 2))
        kamera.location = ziel + waagerecht * flach + Vector((0, 0, hoehe))
    kamera.rotation_euler = (ziel - kamera.location).to_track_quat("-Z", "Y").to_euler()
    daten.clip_start = abstand * 0.01
    fahrt = float(aufnahme.get("fahrt") or 0)
    if fahrt:
        blick = (ziel - kamera.location).normalized()
        kamera.location = kamera.location + blick * (fahrt * groesse / 1.7)
        daten.clip_start = 0.01 * groesse / 1.7  # ganz nah an oder in der Figur: 1 cm
    daten.clip_end = max(abstand * 20, 60 * groesse / 1.7)  # Räume: die Halle ist 50 m lang
    blende = aufnahme.get("blende")
    if blende:
        fokus = augen_mitte() or Vector((ziel.x, ziel.y, unten.z + 0.93 * groesse))
        daten.dof.use_dof = True
        # Fokus-Objekt vorne auf den Augen (Hornhaut, ≈ 1,2 cm vor der Augenmitte): Blender misst dann wie ein
        # Objektiv entlang der Blickachse – die Luftlinie zur Augenmitte lag bei f/1.4 bis 3 cm hinter den Augen
        punkt = bpy.data.objects.get("KI-Studio Fokus") or bpy.data.objects.new("KI-Studio Fokus", None)
        if punkt.name not in szene.collection.objects:
            szene.collection.objects.link(punkt)
        punkt.location = fokus + vorne * (0.007 * groesse)
        daten.dof.focus_object = punkt
        # Maßstab der Figur in echten Metern: eine 1,71 m große Figur aus 171 Einheiten wäre für Blender 171 m
        # groß und fast ohne Unschärfe – die Blende wird um diesen Faktor geöffnet (im Raum: schon echte Größe)
        massstab = 1.0 if szene.get("ki_echte_groesse") else \
            groesse * (szene.unit_settings.scale_length or 1.0) / 1.7
        daten.dof.aperture_fstop = max(float(blende) / max(massstab, 1e-6), 1e-4)
    szene.collection.objects.link(kamera)
    szene.camera = kamera
    return kamera


def eigene_lichter_aus(an):
    for obj in szene.objects:
        if obj.type == "LIGHT" and not obj.name.startswith("KI-Studio"):
            obj.hide_render = not an


# Live-Sitzung (live_sitzung): Lampen, Wand und Welt vom letzten Bild weiterverwenden statt neu bauen – Cycles behält
# mit „Persistent Data“ die Szene nur, wenn keine Objekte und Materialien dazukommen oder wegfallen.
LIVE_WIEDER = False
LIVE_BENUTZT = set()


def _wieder(name, typ):
    """Live-Sitzung: die Lampe namens `name` vom letzten Bild (oder None – dann wird sie gebaut)."""
    if not LIVE_WIEDER:
        return None
    obj = szene.objects.get(name)
    if obj is not None and obj.type == "LIGHT" and obj.data.type == typ:
        LIVE_BENUTZT.add(obj.name)
        return obj
    return None


def flaechenlicht(name, richtung, ziel, abstand, energie, groesse, farbe=(1, 1, 1)):
    obj = _wieder(name, "AREA")
    if obj is None:
        obj = bpy.data.objects.new(name, bpy.data.lights.new(name, "AREA"))
        szene.collection.objects.link(obj)
        LIVE_BENUTZT.add(obj.name)
    licht = obj.data
    licht.shape = "DISK"
    licht.size = groesse
    licht.energy = energie
    licht.color = farbe
    obj.location = ziel + richtung.normalized() * abstand
    obj.rotation_euler = (ziel - obj.location).to_track_quat("-Z", "Y").to_euler()
    # Hendrik 08.12.2026: die runden Leuchtflächen spiegelten sich als „Softboxen“ in der Brille – die Lampen
    # leuchten weiter, erscheinen aber in keiner Spiegelung mehr (Cycles: Sichtbarkeit, EEVEE: Glanzanteil)
    if hasattr(obj, "visible_glossy"):
        obj.visible_glossy = False
    if hasattr(licht, "specular_factor"):
        licht.specular_factor = 0.0
    return obj


def welt_setzen(farbe=None, staerke=1.0, hdr=None):
    if LIVE_WIEDER and not hdr:  # Live-Sitzung: dieselbe Welt, nur Farbe und Stärke neu
        welt = bpy.data.worlds.get("KI-Studio Welt Live")
        if welt is not None:
            grund = welt.node_tree.nodes["Background"]
            grund.inputs["Strength"].default_value = staerke
            grund.inputs["Color"].default_value = (*(farbe or (0.18, 0.18, 0.19)), 1)
            szene.world = welt
            return
    welt = bpy.data.worlds.new("KI-Studio Welt Live" if LIVE_WIEDER and not hdr else "KI-Studio Welt")
    welt.use_nodes = True
    knoten, links = welt.node_tree.nodes, welt.node_tree.links
    grund = knoten["Background"]
    grund.inputs["Strength"].default_value = staerke
    if hdr:
        bild = knoten.new("ShaderNodeTexEnvironment")
        bild.image = bpy.data.images.load(hdr, check_existing=True)
        links.new(bild.outputs["Color"], grund.inputs["Color"])
    else:
        grund.inputs["Color"].default_value = (*(farbe or (0.18, 0.18, 0.19)), 1)
    szene.world = welt


def licht_setzen(art, unten, oben, vorne, merker):
    """Lichtaufbau relativ zur Figur – er dreht sich NICHT mit der Kamera: wie in einem echten Studio bleibt
    das Licht stehen, wenn die Fotografin um das Model herumgeht. So passen die Bilder einer Serie zusammen."""
    if not LIVE_WIEDER:  # die Live-Sitzung räumt selbst auf, was nicht mehr gebraucht wird
        for obj in list(szene.objects):
            if obj.name.startswith("KI-Studio Licht"):
                bpy.data.objects.remove(obj, do_unlink=True)
    if merker.get("welt") is not None:
        szene.world = merker["welt"]
    if art == "datei":
        eigene_lichter_aus(True)
        return
    if art == "raum":
        if os.path.dirname(os.path.abspath(__file__)) not in sys.path:
            sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import studio_raum
        studio_raum.licht(szene, unten, oben, vorne, augen_mitte())
        return
    eigene_lichter_aus(False)
    groesse = oben.z - unten.z
    ziel = Vector(((unten.x + oben.x) / 2, (unten.y + oben.y) / 2, unten.z + 0.62 * groesse))
    rechts = Vector((-vorne.y, vorne.x, 0)) * -1
    oben_v = Vector((0, 0, 1))
    # Lichtstärke wächst mit dem Quadrat der Entfernung – die Figur ist eventuell in Zentimetern gebaut
    s = groesse / 1.7
    e = s * s
    if art == "studio":
        welt_setzen(staerke=0.35)
        flaechenlicht("KI-Studio Licht Führung", vorne - rechts * 0.9 + oben_v * 0.7, ziel, 2.6 * s, 600 * e, 2.0 * s)
        flaechenlicht("KI-Studio Licht Aufheller", vorne + rechts * 1.1 + oben_v * 0.2, ziel, 3.0 * s, 300 * e, 2.4 * s)
        flaechenlicht("KI-Studio Licht Kante", -vorne + rechts * 0.6 + oben_v * 0.9, ziel, 2.4 * s, 700 * e, 0.8 * s)
    elif art == "seitenlicht":
        welt_setzen(staerke=0.08)
        flaechenlicht("KI-Studio Licht Seite", -rechts + vorne * 0.15 + oben_v * 0.25, ziel, 2.2 * s, 1400 * e,
                      1.0 * s, (1.0, 0.93, 0.85))
    elif art == "gegenlicht":
        welt_setzen(staerke=0.25)
        flaechenlicht("KI-Studio Licht Gegen", -vorne + oben_v * 0.6, ziel, 2.5 * s, 1800 * e, 1.2 * s,
                      (1.0, 0.9, 0.78))
        flaechenlicht("KI-Studio Licht Aufheller", vorne + oben_v * 0.1, ziel, 3.5 * s, 160 * e, 3.0 * s)
    elif art.startswith("stufe"):
        lichtstufe(int(art[-1]), unten, oben, vorne, rechts, oben_v, s)
    elif art == "portraet":
        # Positions-Studio: steht die Kamera am Boden, wäre das Gesicht ohne Licht von unten fast schwarz
        lichtstufe(3, unten, oben, vorne, rechts, oben_v, s)
        kopf = augen_mitte() or Vector(((unten.x + oben.x) / 2, (unten.y + oben.y) / 2, unten.z + 0.9 * groesse))
        flaechenlicht("KI-Studio Licht Reflektor", vorne * 0.9 - oben_v, kopf, 1.6 * s, 25 * e, 1.0 * s)
    elif art == "hdr":
        hdr = merker.get("hdr")
        if hdr:
            welt_setzen(staerke=1.0, hdr=hdr)
        else:
            welt_setzen(staerke=1.0)


# Licht-Studio: wo das Führungslicht steht – Grad von vorne zur linken Seite der Figur (im Bild rechts) und Grad
# über den Augen. Die klassischen Lichtsetzungen der Porträtfotografie unterscheiden sich nur darin.
LICHTSETZUNGEN = {
    "loop": (40, 35),       # Standard: der Nasenschatten fällt als kleine Schlaufe Richtung Mundwinkel
    "rembrandt": (55, 45),  # ein kleines Lichtdreieck unter dem Auge auf der Schattenseite
    "butterfly": (0, 45),   # von vorne oben, Aufheller von unten: ein Schatten wie ein Schmetterling unter der Nase
    "split": (90, 5),       # genau von der Seite: eine Gesichtshälfte hell, die andere dunkel
}
LICHT_ZIEL = 0.5  # Belichtungsmesser: so hell (linear) wird die Wange im Führungslicht
_belichtung = {}
# Licht-Panel im Studio: je Lampe Drehung (Grad von vorne, + zur linken Seite der Figur = im Bild rechts), Abstand
# (Meter bei einer 1,70 m großen Figur), Höhe (Grad über den Augen), Weichheit (0–1, 0,5 = Standard) und Helligkeit
# (Blenden, 0 = Standard). Fehlt etwas, gilt der Standard – genau der Aufbau von vorher.
LICHT_STANDARD = {
    "fuehrung": {"winkel": 40, "abstand": 1.5, "hoehe": 35},
    "aufheller": {"winkel": -35, "abstand": 2.2, "hoehe": 28},
    "streif": {"winkel": -150, "abstand": 1.6, "hoehe": 50},
    "hintergrund": {"winkel": 180, "abstand": 0.9, "hoehe": -30},
}
LICHT_PLAN = {}  # aus dem Auftrag („lichter“), gesetzt in aufnahmen_rendern


def licht_wert(rolle, name, standard):
    """Ein Wert aus dem Licht-Panel – oder der Standard."""
    try:
        return float((LICHT_PLAN.get(rolle) or {}).get(name, standard))
    except (TypeError, ValueError):
        return standard


def spot(name, ort, ziel, energie, kegel, radius, blend=0.7):
    """Eine Lampe mit Lichtkegel. Mit großem Radius wie eine Softbox mit Wabe: weiche Schatten, aber kaum Licht
    auf der Wand dahinter. (Flächenlichter mit „spread“ gehen nicht: EEVEE ignoriert den Wert – gemessen 18.11.2026.)"""
    lampe = _wieder(name, "SPOT")
    if lampe is None:
        lampe = bpy.data.objects.new(name, bpy.data.lights.new(name, "SPOT"))
        szene.collection.objects.link(lampe)
        LIVE_BENUTZT.add(lampe.name)
    daten = lampe.data
    daten.energy = energie
    daten.spot_size = math.radians(kegel)
    daten.spot_blend = blend
    daten.shadow_soft_size = radius
    lampe.location = ort
    lampe.rotation_euler = (ziel - ort).to_track_quat("-Z", "Y").to_euler()
    return lampe


def belichtung_messen(augen, vorne, s):
    """Belichtungsmesser wie beim Fotografen: ein winziges Bild nur mit dem Führungslicht, gemessen auf der hellen
    Wange. Daraus die Belichtung in Blendenstufen, die alle vier Stufen behalten – so sind helle und dunkle
    Haut-Texturen gleich gut belichtet, und man sieht trotzdem, was jedes weitere Licht ausmacht."""
    import numpy as np
    from bpy_extras.object_utils import world_to_camera_view
    links_v = Vector((-vorne.y, vorne.x, 0))
    daten = bpy.data.cameras.new("KI-Studio Messkamera")
    daten.lens, daten.sensor_fit, daten.sensor_height = 85, "VERTICAL", 36.0
    abstand = 0.2 * s / (18.0 / 85)  # das Gesicht füllt das Messbild
    daten.clip_start, daten.clip_end = abstand * 0.01, abstand * 20
    kamera = bpy.data.objects.new("KI-Studio Messkamera", daten)
    kamera.location = augen + vorne * abstand
    kamera.rotation_euler = (augen - kamera.location).to_track_quat("-Z", "Y").to_euler()
    szene.collection.objects.link(kamera)
    r, einst = szene.render, szene.render.image_settings
    vorher = (szene.camera, r.resolution_x, r.resolution_y, r.resolution_percentage, einst.file_format,
              einst.color_depth)
    # gemessen wird immer die echte Haut nur im Führungslicht (21.11.2026): in der Live-Sitzung stehen sonst noch
    # Ton- oder Drahtgitter-Material (Ansicht „Clay“/„Mesh“) und die Lampen vom letzten Bild – das Messbild wurde
    # dadurch ~1 Blende zu hell und alle weiteren Bilder zu dunkel (gemessen −1,16 → −2,50 Blenden)
    schicht = bpy.context.view_layer
    override = schicht.material_override
    schicht.material_override = None
    andere = [o for o in szene.objects if o.type == "LIGHT" and o.name.startswith("KI-Studio Licht")
              and o.name != "KI-Studio Licht Messung" and not o.hide_render]
    for o in andere:
        o.hide_render = True
    pfad = os.path.join(bpy.app.tempdir or "/tmp", f"ki-studio-messung-{os.getpid()}.exr")
    werte = []
    engine_vorher = szene.render.engine
    if engine_vorher == "BLENDER_WORKBENCH":  # Live „grau“/„flach“ als erstes Bild: gemessen wird mit EEVEE
        szene.render.engine = "BLENDER_EEVEE"
    try:
        szene.camera, r.resolution_x, r.resolution_y, r.resolution_percentage = kamera, 96, 120, 100
        bpy.ops.render.render()
        einst.file_format, einst.color_depth = "OPEN_EXR", "32"
        bpy.data.images["Render Result"].save_render(filepath=pfad, scene=szene)
        bild = bpy.data.images.load(pfad, check_existing=False)
        px = np.array(bild.pixels[:], dtype=np.float32).reshape(bild.size[1], bild.size[0], bild.channels)
        bpy.data.images.remove(bild)
        dg = bpy.context.evaluated_depsgraph_get()
        for seite, tiefe in ((0.04, 0.035), (0.03, 0.05), (0.045, 0.01)):  # Wange, weiter unten, Jochbein
            punkt = augen + links_v * (seite * s) - Vector((0, 0, tiefe * s))
            treffer, ort, *_ = szene.ray_cast(dg, kamera.location, (punkt - kamera.location).normalized())
            v = world_to_camera_view(szene, kamera, ort if treffer else punkt)
            x, y = int(v.x * 96), int(v.y * 120)
            if 1 <= x < 95 and 1 <= y < 119:
                f = px[y - 1:y + 2, x - 1:x + 2, :3].reshape(-1, 3).mean(0)
                werte.append(float(0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]))
    except Exception as fehler:  # noqa: BLE001 – ohne Messung bleibt die Belichtung, wie sie ist
        melden(f"[licht] Belichtungsmesser: {fehler}")
    finally:
        engine_setzen(engine_vorher)
        szene.camera, r.resolution_x, r.resolution_y, r.resolution_percentage, einst.file_format, \
            einst.color_depth = vorher
        schicht.material_override = override
        for o in andere:
            o.hide_render = False
        bpy.data.objects.remove(kamera, do_unlink=True)
        if os.path.exists(pfad):
            os.remove(pfad)
    wert = sorted(werte)[len(werte) // 2] if werte else 0.0
    if wert <= 1e-4:
        return 0.0
    blenden = max(-2.5, min(2.5, math.log2(LICHT_ZIEL / wert)))
    melden(f"[licht] Belichtungsmesser: Wange {wert:.3f} -> {blenden:+.2f} Blenden")
    return blenden


HDRI_VORSCHAU = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Vorschau/hdri")


def hdri_finden(rel, klein):
    """HDRI aus der DAZ-Bibliothek (Pfad wie „Runtime/Textures/…/X.hdr“) → Datei. klein: die leichte 2k-Fassung aus
    blender/daz/hdri_vorschau.py, wenn es sie gibt (Live-Bilder – ein 8k-EXR hat ~380 MB). None, wenn nicht da."""
    if not isinstance(rel, str) or not rel.lower().endswith((".hdr", ".exr")):
        return None
    ordner = os.path.join(os.path.dirname(os.path.abspath(__file__)), "daz")
    if ordner not in sys.path:
        sys.path.insert(0, ordner)
    from daz_gemeinsam import pfad_in_bibliothek
    echt = pfad_in_bibliothek(rel)
    if not echt or not os.path.isfile(echt):
        return None
    if klein:
        stamm = re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9]+", "-", os.path.splitext(os.path.basename(echt))[0].lower()))
        datei = os.path.join(HDRI_VORSCHAU, stamm + "-2k.hdr")
        if os.path.isfile(datei):
            return datei
    return echt


def umgebung_setzen(umgebung, wand, vorne):
    """Tutorial Licht (Hendrik 21.11.2026): ein HDRI als natürliches Umgebungslicht zu den Lampen – die Welt in
    Blender. umgebung = {"datei", "staerke", "drehung", "hintergrund"} aus dem Licht-Panel (lichter_lesen in der
    Brücke). Drehung 0°: die Mitte des Panoramas liegt hinter der Figur (dreht mit der Figur, wie die Lampen).
    hintergrund: die graue Wand weg, man sieht das HDRI hinter der Figur. Ohne HDRI bleibt alles wie vorher."""
    wand.hide_render = False
    if not isinstance(umgebung, dict) or not umgebung.get("datei"):
        return
    datei = hdri_finden(umgebung["datei"], klein=LIVE_WIEDER)
    if not datei:
        melden(f"[licht] HDRI nicht gefunden: {umgebung['datei']}")
        return
    welt = bpy.data.worlds.get("KI-Studio Welt HDRI")
    if welt is None:  # einmal gebaut – die Live-Sitzung tauscht nur Bild, Stärke und Drehung
        welt = bpy.data.worlds.new("KI-Studio Welt HDRI")
        welt.use_nodes = True
        nt = welt.node_tree
        koord, abbild = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeMapping")
        abbild.name = "KI Drehung"
        bild = nt.nodes.new("ShaderNodeTexEnvironment")
        bild.name = "KI HDRI"
        nt.links.new(koord.outputs["Generated"], abbild.inputs["Vector"])
        nt.links.new(abbild.outputs["Vector"], bild.inputs["Vector"])
        nt.links.new(bild.outputs["Color"], nt.nodes["Background"].inputs["Color"])
    nt = welt.node_tree
    bild = nt.nodes["KI HDRI"]
    if bild.image is None or os.path.realpath(bpy.path.abspath(bild.image.filepath)) != os.path.realpath(datei):
        bild.image = bpy.data.images.load(datei, check_existing=True)
    try:
        staerke = max(0.0, min(10.0, float(umgebung.get("staerke", 1))))
        drehung = float(umgebung.get("drehung", 0))
    except (TypeError, ValueError):
        staerke, drehung = 1.0, 0.0
    # die Mitte des Panoramas (in Blender die Richtung +X) hinter die Figur, also nach −vorne
    basis = -math.atan2(-vorne.y, -vorne.x)
    nt.nodes["KI Drehung"].inputs["Rotation"].default_value = (0, 0, basis + math.radians(drehung))
    nt.nodes["Background"].inputs["Strength"].default_value = staerke
    szene.world = welt
    wand.hide_render = bool(umgebung.get("hintergrund"))
    melden(f"[licht] HDRI: {os.path.basename(datei)} Stärke {staerke:.2f}, Drehung {drehung:.0f}°")


def belichtung_ort(augen):
    """Wofür der Belichtungsmesser einmal misst: wo der Kopf steht – nicht, wohin die Augen schauen. Der
    Augenkontakt dreht die Augen-Knochen zur Kamera; dabei wandert die Mitte der Augäpfel (augen_mitte) ein wenig,
    der Drehpunkt der Augen (Kopf der Augen-Knochen) bleibt. Ohne DAZ-Rig: die Augenmitte wie bisher."""
    rig = daz_rig()
    if rig is not None:
        punkte = [rig.matrix_world @ rig.pose.bones[n].head for paar in AUGEN_KNOCHEN for n in paar
                  if n in rig.pose.bones]
        if punkte:
            augen = sum(punkte, Vector()) / len(punkte)
    return tuple(round(c, 3) for c in augen)


def lichtstufe(stufe, unten, oben, vorne, rechts, oben_v, s, setzung="loop"):
    """Licht-Studio: Stufe 1 bis 4 der Lichtreihe nach der Porträt-Lichtlehre. Alles zielt auf die Augen; hinter
    der Figur steht eine dunkelgraue Studiowand, fast ohne Umgebungslicht – was hell ist, kommt von den Lampen.
      1 Führungslicht: gebündelte Softbox (≈ 1 m) etwa 45° seitlich-oben, im Bild rechts (je nach Lichtsetzung)
      2 + Aufhelllicht: große weiche Fläche von der Gegenseite, über Augenhöhe (spiegelt sich nicht in einer
          Brille) – etwa 3 : 1 zwischen heller und dunkler Wange
      3 + Streiflicht: schmale Streifen-Softbox schräg hinten-oben auf der Schattenseite – eine helle Kante an
          Haar, Wange und Schulter
      4 + Hintergrundlicht: Spot hinter der Figur auf die Wand – ein heller Schein hinter Kopf und Schultern
    Die Belichtung stellt ein Belichtungsmesser einmal im Führungslicht ein; alle vier Stufen behalten sie."""
    e = s * s
    groesse = oben.z - unten.z
    augen = augen_mitte() or Vector(((unten.x + oben.x) / 2, (unten.y + oben.y) / 2, unten.z + 0.93 * groesse))
    links_v = -rechts  # die linke Seite der Figur: dort steht das Führungslicht

    def richtung(seitlich, hoch):
        """seitlich: Grad von vorne zur linken Seite der Figur (negativ: zur rechten), hoch: Grad nach oben"""
        a, h = math.radians(seitlich), math.radians(hoch)
        return (vorne * math.cos(a) + links_v * math.sin(a)) * math.cos(h) + oben_v * math.sin(h)

    # Farben wie ein Foto: Khronos PBR Neutral zeigt Hauttöne natürlich – die Modelle bringen sonst „Standard“
    # oder „Filmic“ mit, und gleiche Lampen sähen verschieden aus
    ansicht = szene.view_settings
    # DAZ-Figuren (Hendriks Eight u. a., 28.11.2026): ihre Haut streut stark rot unter der Oberfläche – Khronos PBR
    # Neutral überzeichnet das zu glühend roten Gesichtern, AgX (wie in den Räumen) zeigt sie natürlich
    try:
        ansicht.view_transform, ansicht.look = ("AgX" if daz_rig() is not None else "Khronos PBR Neutral"), "None"
    except TypeError:
        ansicht.view_transform = "AgX"
    ansicht.gamma = 1.0
    welt_setzen(farbe=(0.18, 0.18, 0.19), staerke=0.03)
    # die Wand: eine große dunkelgraue Fläche hinter der Figur, zur Figur gedreht
    wand = szene.objects.get("KI-Studio Licht Wand") if LIVE_WIEDER else None
    if wand is None:
        netz = bpy.data.meshes.new("KI-Studio Licht Wand")
        w = 4.0 * s
        netz.from_pydata([(-w, -w, 0), (w, -w, 0), (w, w, 0), (-w, w, 0)], [], [(0, 1, 2, 3)])
        stoff = bpy.data.materials.new("KI-Studio Wand")
        stoff.use_nodes = True
        grund = stoff.node_tree.nodes.get("Principled BSDF")
        if grund:
            grund.inputs["Base Color"].default_value = (0.09, 0.09, 0.095, 1)
            grund.inputs["Roughness"].default_value = 0.95
        netz.materials.append(stoff)
        wand = bpy.data.objects.new("KI-Studio Licht Wand", netz)
        szene.collection.objects.link(wand)
    LIVE_BENUTZT.add(wand.name)
    wand.location = augen - vorne * (2.4 * s)
    wand.rotation_euler = vorne.to_track_quat("Z", "Y").to_euler()
    k_az, k_el = LICHTSETZUNGEN.get(setzung, LICHTSETZUNGEN["loop"])
    # der Belichtungsmesser misst immer das Standard-Führungslicht: so sieht man, was eine verschobene, hellere
    # oder weichere Lampe ausmacht (sonst würde die Messung jede Änderung wieder ausgleichen)
    schluessel = (belichtung_ort(augen), setzung)
    if schluessel not in _belichtung:
        mess = spot("KI-Studio Licht Messung", augen + richtung(k_az, k_el) * (1.5 * s), augen, 700 * e, 70, 0.5 * s)
        _belichtung[schluessel] = belichtung_messen(augen, vorne, s)
        bpy.data.objects.remove(mess, do_unlink=True)
    ansicht.exposure = _belichtung[schluessel]
    # erst nach der Messung: das HDRI kommt wie eine weitere Lampe dazu (die Messung gleicht es nicht aus)
    umgebung_setzen(LICHT_PLAN.get("umgebung"), wand, vorne)

    def lampe_werte(rolle, az, el, abst):
        """Richtung, Abstand, Faktor für die Größe (Weichheit) und für die Energie (Helligkeit) einer Lampe"""
        if setzung == "loop" or rolle not in ("fuehrung", "aufheller"):  # andere Setzungen: deren Standard
            az = licht_wert(rolle, "winkel", az)
            el = licht_wert(rolle, "hoehe", el)
        abst = max(0.3, min(6.0, licht_wert(rolle, "abstand", abst)))
        weich = max(0.0, min(1.0, licht_wert(rolle, "weich", 0.5)))
        hell = max(-3.0, min(3.0, licht_wert(rolle, "hell", 0.0)))
        return richtung(az, max(-80, min(85, el))), abst * s, 2 ** ((weich - 0.5) * 3), 2 ** hell

    r, a, g, h = lampe_werte("fuehrung", k_az, k_el, 1.5)
    spot("KI-Studio Licht Führung", augen + r * a, augen, 700 * e * h, 70, 0.5 * s * g)
    if stufe >= 2:
        f_az, f_el = (0, -20) if setzung == "butterfly" else (-35, 28)  # Butterfly: Aufheller von unten
        r, a, g, h = lampe_werte("aufheller", f_az, f_el, 2.2)
        flaechenlicht("KI-Studio Licht Aufheller", r, augen, a, 68 * e * h, 1.8 * s * g)
    if stufe >= 3:
        r, a, g, h = lampe_werte("streif", -150, 50, 1.6)
        lampe = flaechenlicht("KI-Studio Licht Streiflicht", r, augen, a, 110 * e * h, 0.25 * s * g)
        lampe.data.shape = "RECTANGLE"
        lampe.data.size, lampe.data.size_y = 0.25 * s * g, 0.6 * s * g
    if stufe >= 4:
        # hinter der Figur, auf die Wand gerichtet: der Schein wandert mit, wenn man die Lampe zur Seite dreht
        r, a, g, h = lampe_werte("hintergrund", 180, -30, 0.9)
        ort = augen + r * a
        seite = links_v * (ort - augen).dot(links_v)
        spot("KI-Studio Licht Hintergrund", ort, augen - vorne * (2.4 * s) - oben_v * (0.1 * s) + seite * 1.5,
             200 * e * h, 50, 0.1 * s * g)


def hintergrund_setzen(art):
    szene.render.film_transparent = art == "transparent"
    for obj in szene.objects:
        if obj.type == "MESH" and rolle(obj) == "umgebung" and not obj.name.startswith("KI-Studio"):
            if art in ("grau", "transparent", "hohlkehle"):
                obj.hide_render = True


def hohlkehle(unten, oben, vorne, abstand=3.5, radius=1.5, hoehe=30.0, breite=40.0, vorn=25.0, grau=0.14):
    """Positions-Studio: eine große graue Studio-Hohlkehle (Boden, Rundung, Wand) hinter der Figur, Maße in echten
    Metern. Von oben sieht man den Boden mit dem Schatten, von unten die Wand – 30 m hoch, damit auch die
    Froschperspektive keine Oberkante zeigt."""
    s = (oben.z - unten.z) / 1.7
    quer = Vector((-vorne.y, vorne.x, 0))
    fuss = Vector(((unten.x + oben.x) / 2, (unten.y + oben.y) / 2, unten.z))
    profil = [(-vorn, 0.0), (abstand - radius, 0.0)]
    for k in range(1, 16):
        phi = math.radians(90 * k / 16)
        profil.append((abstand - radius + radius * math.sin(phi), radius * (1 - math.cos(phi))))
    profil.append((abstand, hoehe))
    n = len(profil)
    netz = bpy.data.meshes.new("KI-Studio Hohlkehle")
    netz.from_pydata([fuss + (-vorne * t + quer * x + Vector((0, 0, z))) * s for x in (-breite / 2, breite / 2)
                      for t, z in profil], [], [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)])
    for f in netz.polygons:
        f.use_smooth = True
    stoff = bpy.data.materials.new("KI-Studio Hohlkehle")
    stoff.use_nodes = True
    grund = stoff.node_tree.nodes.get("Principled BSDF")
    if grund:
        grund.inputs["Base Color"].default_value = (grau, grau, grau * 1.03, 1)
        grund.inputs["Roughness"].default_value = 0.9
    netz.materials.append(stoff)
    szene.collection.objects.link(bpy.data.objects.new("KI-Studio Hohlkehle", netz))


def arme_knochen(rig):
    """Name der Oberarm-Knochen („{seite}“ = l/r): Auto-Rig Pro oder DAZ Genesis 9 – sonst None."""
    if "c_arm_fk.l" in rig.pose.bones:
        return "c_arm_fk.{seite}"
    if "l_upperarm" in rig.pose.bones:
        return "{seite}_upperarm"
    return None


def arme_anlegen(vorne, ziel_grad=8.0):
    """Positions-Studio: A- oder T-Pose → die Arme hängen locker, ziel_grad vom Lot (nur im Speicher, Auto-Rig Pro:
    FK-Oberarm c_arm_fk.l/.r; DAZ Genesis 9: l_upperarm/r_upperarm, reines FK – je gedreht um die Vorwärtsachse
    der Figur). Ohne solches Rig bleibt alles, wie es ist."""
    rigs = [o for o in szene.objects if o.type == "ARMATURE" and arme_knochen(o)]
    if not rigs:
        return
    rig = rigs[0]
    knochen = arme_knochen(rig)
    # die Datei kann ihren eigenen Winkel nennen (die Professorin: 12°, sonst drücken die Hände in die Hose)
    try:
        ziel_grad = float(rig.get("ki_arme_grad", ziel_grad))
    except (TypeError, ValueError):
        pass
    achse = (rig.matrix_world.inverted().to_3x3() @ -vorne).normalized()
    quer = Vector((-vorne.y, vorne.x, 0)).normalized()
    for seite, vorzeichen in (("l", 1), ("r", -1)):
        hand = rig.pose.bones.get(f"c_hand_ik.{seite}")
        if hand is not None and "ik_fk_switch" in hand.keys():
            hand["ik_fk_switch"] = 1.0  # FK: Unterarm und Hand folgen dem Oberarm
        pb = rig.pose.bones.get(knochen.format(seite=seite))
        if not pb:
            continue
        bpy.context.view_layer.update()
        d = rig.matrix_world.to_3x3() @ (pb.tail - pb.head)
        drehung = math.degrees(math.atan2(abs(d.dot(quer)), -d.z)) - ziel_grad  # 0 = hängt senkrecht
        if abs(drehung) > 0.5:
            kopf = pb.head.copy()
            pb.matrix = Matrix.Translation(kopf) @ Matrix.Rotation(math.radians(vorzeichen * drehung), 4, achse) @ \
                Matrix.Translation(-kopf) @ pb.matrix
    bpy.context.view_layer.update()


# ---------------------------------------------------------------------------------------------- Rendern

def geraet_waehlen(gpu):
    """Cycles auf der AMD-Karte (HIP), sonst Prozessor – wie kleidung3d/blender_kleidung.py."""
    szene.cycles.device = "CPU"
    if not gpu:
        return "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "HIP"
        prefs.get_devices()
        prozessoren = {d.name for d in prefs.devices if d.type == "CPU"}
        karten = [d for d in prefs.devices if d.type == "HIP" and d.name not in prozessoren]
        for d in prefs.devices:
            d.use = d in karten
        if karten:
            szene.cycles.device = "GPU"
            return "GPU (HIP): " + ", ".join(sorted({d.name for d in karten}))
    except Exception as fehler:  # noqa: BLE001 – dann eben die CPU
        melden(f"[modell] HIP nicht nutzbar: {fehler}")
    return "CPU"


def render_einrichten(aufloesung, qualitaet, gpu):
    if daz_rig() is not None:
        # DAZ-Haar aus vielen durchsichtigen Flächen (z. B. ein Pony): mit zu wenigen Durchgängen wird die Stelle schwarz
        szene.cycles.transparent_max_bounces = 128
    szene.render.resolution_x, szene.render.resolution_y = aufloesung
    szene.render.resolution_percentage = 100
    szene.render.image_settings.file_format = "PNG"
    szene.render.image_settings.color_mode = "RGBA"
    if qualitaet == "vorschau":
        # die kleine Vorschau beim Prüfen läuft außerhalb der Warteschlange der Brücke – also nie auf der
        # Grafikkarte (GPU-Regel 18.11.2026: kein eigener GPU-Prozess neben der Warteschlange)
        szene.render.engine = "CYCLES"
        geraet_waehlen(False)
        szene.cycles.samples = 16
        szene.cycles.use_denoising = True
        return "Cycles · CPU (Vorschau)"
    if qualitaet == "fein":
        szene.render.engine = "CYCLES"
        geraet = geraet_waehlen(gpu)
        szene.cycles.samples = 64
        szene.cycles.use_denoising = True
        return "Cycles · " + geraet
    szene.render.engine = "BLENDER_EEVEE"
    szene.eevee.taa_render_samples = 32
    try:
        szene.eevee.use_raytracing = True
    except AttributeError:
        pass
    return "EEVEE"


def hdr_im_ordner():
    ordner = ordner_der_datei()
    for datei in sorted(os.listdir(ordner)):
        if datei.lower().endswith((".hdr", ".exr")):
            return os.path.join(ordner, datei)
    return None


def daz_figur():
    """DAZ-Figur aus der DAZ-Strecke (Hendrik4K's Eight …): (Rig, "Genesis 9"/"Genesis 8") – sonst (None, None).
    Erkannt an den Knochennamen des DAZ-Rigs."""
    for obj in szene.objects:
        if obj.type != "ARMATURE":
            continue
        knochen = obj.pose.bones
        if "pelvis" in knochen and "l_thigh" in knochen:
            return obj, "Genesis 9"
        if "pelvis" in knochen and "lThighBend" in knochen:
            return obj, "Genesis 8"
    return None, None


def daz_pose_setzen(rel):
    """Eine Pose (.duf) aus der DAZ-Bibliothek auf die DAZ-Figur – mit dem DAZ Importer wie in daz_render.py.
    rel: Pfad unter Bibliothek/DAZ/Inhalte. Ohne DAZ-Figur oder Datei bleibt die Figur, wie sie ist."""
    rig, _ = daz_figur()
    if rig is None:
        melden("[modell] DAZ-Pose übersprungen: keine DAZ-Figur in der Datei")
        return False
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "daz"))
    from daz_gemeinsam import aktiv, importer, pfad_in_bibliothek, pose_spiegeln, pose_teilen
    # „…duf#gespiegelt“: die rechte Seite einer Pose ohne eigene Spiegel-Datei (Hendrik 19.11.2026)
    rel, gespiegelt = pose_teilen(rel)
    pfad = pfad_in_bibliothek(rel)
    if not pfad or not os.path.isfile(pfad):
        melden(f"[modell] DAZ-Pose nicht gefunden: {rel}")
        return False
    importer()
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    aktiv(rig)
    bpy.ops.daz.import_pose(directory=os.path.dirname(pfad), files=[{"name": os.path.basename(pfad)}])
    bpy.context.view_layer.update()
    if gespiegelt:
        pose_spiegeln(rig)
        bpy.context.view_layer.update()
    # Fußhaltung der Schuhe (High Heels) nach jeder Pose, wie in daz_render.py (20.11.2026)
    from daz_gemeinsam import fusspose_anwenden, fusspose_aus_kleidung
    try:
        fuss = json.loads(rig.get("ki_fusspose") or "null") or fusspose_aus_kleidung(
            json.loads(rig.get("ki_studio_rezept") or "{}").get("kleidung", []))
    except ValueError:
        fuss = {}
    if fuss and fusspose_anwenden(rig, fuss):
        bpy.context.view_layer.update()
    melden(f"[modell] DAZ-Pose: {os.path.basename(pfad)}{' (gespiegelt)' if gespiegelt else ''}")
    return True


def daz_kleidung_netz():
    """DAZ-Figuren nach Pose, Mimik und Ausblenden (21.11.2026, Kleidung Stufe B/C, daz_gemeinsam.kleidung_netz):
    Shrinkwrap „Außen“ hält eng anliegende Kleidung über der Haut; Haut ganz unter blickdichter, eng anliegender
    Kleidung wird ausgeblendet – nur unter Stücken, die gerendert werden. Dazu die Haut der DAZ-Original-Figuren
    (Matt: Iray-Weg des Importers) auf Subsurface wie bei Eight (daz_materialien.haut_reparieren). Nur Figuren aus der
    DAZ-Strecke (ki_studio_koerper). Ein Fehler hält das Bild nie auf."""
    rig, _ = daz_figur()
    body = szene.objects.get(rig.get("ki_studio_koerper", "")) if rig is not None else None
    if body is None:
        return False
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "daz"))
    try:  # Mavick-Stoppeln (Hair4) ohne Glanz, auch bei schon gebauten Figuren – unabhängig vom DAZ-Add-on
        from daz_materialien import stoppel_matt
        stoppel_matt(log=lambda *t: melden("[modell] " + " ".join(map(str, t))))
    except Exception as fehler:  # noqa: BLE001
        melden(f"[modell] Stoppel-Fix übersprungen: {fehler!r}")
    try:
        from daz_gemeinsam import importer, kleidung_netz
        importer()
        if bpy.context.object and bpy.context.object.mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")
        log = lambda *t: melden("[modell] " + " ".join(map(str, t)))  # noqa: E731
        from daz_materialien import haut_reparieren
        haut_reparieren(body, log=log)
        kleidung_netz(rig, body, sichtbar=gerendert, log=log)
        return True
    except Exception as fehler:  # noqa: BLE001
        melden(f"[modell] Kleidungs-Netz übersprungen: {fehler!r}")
        return False


def daz_stoffsim(auftrag):
    """Pilot 26.11.2026 (daz_stoffsim.py): dForce-Kleidung der DAZ-Figur fällt mit Blender Cloth in die Pose – nur
    auf Wunsch ("stoffsim": true), nie in der Vorschau. Ein Fehler hält das Bild nie auf (Rückfall: Kleidungs-Netz)."""
    rig, _ = daz_figur()
    body = szene.objects.get(rig.get("ki_studio_koerper", "")) if rig is not None else None
    if body is None:
        return None
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "daz"))
    try:
        from daz_stoffsim import stoffsim
        if bpy.context.object and bpy.context.object.mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")
        log = lambda *t: melden("[modell] Stoffsim: " + " ".join(map(str, t)))  # noqa: E731
        wahl = auftrag.get("stoffsim")
        hand = auftrag.get("stoffsim_werte")
        # Live-Vorschau (08.12.2026): „schnell“ = die grobe Fassung (daz_stoffsim.SCHNELL) für die erste Antwort
        from daz_stoffsim import SCHNELL
        grob = SCHNELL if auftrag.get("stoffsim_schnell") else {}
        return stoffsim(rig, body, sichtbar=gerendert, nur=wahl if isinstance(wahl, list) else None, log=log,
                        werte=hand if isinstance(hand, dict) else None, **grob)
    except Exception as fehler:  # noqa: BLE001
        melden(f"[modell] Stoffsimulation übersprungen: {fehler!r}")
        return {"fehler": repr(fehler)}


def mimik_setzen(mid):
    """Ein Gesichtsausdruck aus blender/daz/mimik.json (Hendrik 20.11.2026, wie mimik=<id> in daz_render.py): die
    FACS-Regler der DAZ-Figur laden, ihre Formen auf Brauen, Wimpern und Tränenfilm übertragen (eigene Netze, sonst
    bleiben sie stehen) und die Regler des Rezepts setzen. Ohne DAZ-Figur, ohne bekannte id oder bei „neutral“
    (leeres Rezept) bleibt das Gesicht, wie es ist."""
    if not isinstance(mid, str) or not mid:
        return False
    rig, _ = daz_figur()
    if rig is None:
        melden("[modell] Mimik übersprungen: keine DAZ-Figur in der Datei")
        return False
    ordner = os.path.join(os.path.dirname(os.path.abspath(__file__)), "daz")
    sys.path.insert(0, ordner)
    # ein Ausdruck – oder Augen und Mund verbunden („flirtaugen05+flirtmund11“, Runde 3 22.11.2026)
    from daz_gemeinsam import mimik_rezept
    rezept = mimik_rezept(mid)
    if rezept is None:
        melden(f"[modell] Mimik unbekannt: {mid}")
        return False
    if not rezept:
        return False
    kinder = [o for o in szene.objects if o.type == "MESH" and o.parent == rig and o.data.polygons]
    body = szene.objects.get(rig.get("ki_studio_koerper", "")) or max(kinder, key=lambda o: len(o.data.vertices),
                                                                       default=None)
    if body is None:
        melden("[modell] Mimik übersprungen: kein Körper an der DAZ-Figur")
        return False
    import importlib
    from daz_gemeinsam import aktiv, importer
    importer()
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    aktiv(body)
    bpy.ops.daz.import_facs()
    formen = [k.name for k in body.data.shape_keys.key_blocks if k.name.startswith("facs")] \
        if body.data.shape_keys else []
    ziele = [o for o in kinder if o != body and any(t in o.name for t in ("Eyebrows", "Eyelashes", "Tear"))]
    if formen and ziele:
        importlib.import_module("bl_ext.user_default.import_daz.morphing").transferShapesToMeshes(
            bpy.context, body, ziele, formen, useDrivers=True, useOverwrite=False)
    fehlen = []
    for regler, wert in rezept.items():
        if regler in rig.keys():
            rig[regler] = float(wert)
        else:
            fehlen.append(regler)
    bpy.context.view_layer.update()
    melden(f"[modell] Mimik: {mid}" + (f" (Regler fehlen: {', '.join(fehlen)})" if fehlen else ""))
    return True


def engine_setzen(name):
    """Render-Art nur umstellen, wenn sie sich wirklich ändert (08.12.2026): schon das Setzen auf denselben Wert wirft
    in Blender die gemerkten Render-Daten weg (Persistent Data). Dann baut jedes Live-Bild Szene und Unterteilung der
    Figur auf dem Prozessor neu auf (gemessen ~10 s je Bild, auch auf der Grafikkarte)."""
    if szene.render.engine != name:
        szene.render.engine = name


def ansicht_setzen(ansicht):
    """Live-Blender im Licht-Studio (Hendrik 19.11.2026): wie die Figur aussieht – "clay" grau wie Ton (das Licht
    der Lampen gut zu sehen), "mesh" ihr Drahtgitter, "flach" nur die Farben ohne Licht (Workbench, sehr schnell);
    sonst wie sie ist. Gibt den Namen der Render-Art, wenn sie sich ändert."""
    if ansicht == "flach":
        engine_setzen("BLENDER_WORKBENCH")
        szene.display.shading.light = "FLAT"
        szene.display.shading.color_type = "TEXTURE"
        return "Workbench (ohne Licht)"
    if ansicht == "grau":  # Kleiderschrank „Schnell“ (08.12.2026): grau schattiert ohne Stoffe, Workbench
        engine_setzen("BLENDER_WORKBENCH")
        schatten = szene.display.shading
        schatten.light, schatten.color_type = "STUDIO", "SINGLE"
        schatten.single_color = (0.62, 0.6, 0.58)
        schatten.show_cavity = schatten.show_shadows = False
        szene.display.render_aa = "FXAA"
        return "Workbench (grau)"
    if ansicht not in ("clay", "mesh"):
        if bpy.context.view_layer.material_override is not None:
            bpy.context.view_layer.material_override = None
        return None
    vorhanden = bpy.data.materials.get(f"KI-Studio {ansicht}")
    if vorhanden is not None:  # die Live-Sitzung wechselt hin und her
        if bpy.context.view_layer.material_override != vorhanden:
            bpy.context.view_layer.material_override = vorhanden
        return None
    stoff = bpy.data.materials.new(f"KI-Studio {ansicht}")
    stoff.use_nodes = True
    knoten = stoff.node_tree.nodes
    knoten.clear()
    ausgang = knoten.new("ShaderNodeOutputMaterial")
    if ansicht == "clay":
        ton = knoten.new("ShaderNodeBsdfPrincipled")
        ton.inputs["Base Color"].default_value = (0.62, 0.6, 0.58, 1.0)
        ton.inputs["Roughness"].default_value = 0.55
        stoff.node_tree.links.new(ton.outputs[0], ausgang.inputs["Surface"])
    else:
        draht = knoten.new("ShaderNodeWireframe")
        draht.use_pixel_size = True
        draht.inputs[0].default_value = 1.0
        grund = knoten.new("ShaderNodeBsdfDiffuse")
        grund.inputs["Color"].default_value = (0.16, 0.16, 0.18, 1.0)
        linie = knoten.new("ShaderNodeEmission")
        linie.inputs["Color"].default_value = (0.85, 0.87, 0.92, 1.0)
        mischen = knoten.new("ShaderNodeMixShader")
        stoff.node_tree.links.new(draht.outputs[0], mischen.inputs[0])
        stoff.node_tree.links.new(grund.outputs[0], mischen.inputs[1])
        stoff.node_tree.links.new(linie.outputs[0], mischen.inputs[2])
        stoff.node_tree.links.new(mischen.outputs[0], ausgang.inputs["Surface"])
    bpy.context.view_layer.material_override = stoff
    melden(f"[modell] Ansicht: {ansicht}")
    return None


# Szene als Kopie (Professor 20.11.2026: „kommen die Lichtbilder wirklich aus Blender?“): die Szene, wie sie für das
# Bild stand – Figur, graue Wand, Lampen, Kamera – als eigene .blend. Nie die Vorlage selbst: copy=True schreibt nur
# die neue Datei, die geöffnete .blend bleibt, wie sie ist. Texturen bis PACKEN_MAX werden eingepackt, größere
# (DAZ-Figuren, Hunderte MB) bleiben, wo sie sind – mit festen Pfaden, damit die Kopie auch aus einem ZIP heraus
# auf diesem PC ihre Texturen findet.
PACKEN_MAX = 64 * 1024 * 1024


def szene_sichern(ziel, kamera):
    ziel = os.path.abspath(ziel)
    if bpy.data.filepath and os.path.realpath(ziel) == os.path.realpath(bpy.data.filepath):
        raise RuntimeError("Die Kopie darf nicht die Vorlage selbst sein.")
    start = time.time()
    szene.camera = kamera
    # Grafikkarte nur über die Warteschlange der Brücke: wer in der Kopie rendert (F12), rendert auf der CPU
    szene.cycles.device = "CPU"
    szene.cycles.samples = max(szene.cycles.samples, 64)  # die kleine Vorschau-Stufe rauscht bei F12 sonst sichtbar
    # im Fenster wie im Bild: was nicht gerendert wird (Rig-Griffe, ausgeblendete Stücke), ist auch nicht zu sehen
    for obj in szene.objects:
        if obj.hide_render:
            try:
                obj.hide_set(True)
            except RuntimeError:
                pass
    # Blender öffnet die Kopie durch die Kamera, mit den Lampen und der Welt der Szene (Material-Vorschau)
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in (s for s in area.spaces if s.type == "VIEW_3D"):
                space.shading.type = "MATERIAL"
                space.shading.use_scene_lights = True
                space.shading.use_scene_world = True
                if space.region_3d is not None:
                    space.region_3d.view_perspective = "CAMERA"
    bpy.ops.file.make_paths_absolute()
    dateien = set()
    for bild in bpy.data.images:
        if bild.source in ("FILE", "SEQUENCE") and not bild.packed_file:
            pfad = bpy.path.abspath(bild.filepath)
            if os.path.isfile(pfad):
                dateien.add(os.path.realpath(pfad))
    texturen = sum(os.path.getsize(p) for p in dateien)
    gepackt = texturen <= PACKEN_MAX
    if gepackt and dateien:
        bpy.ops.file.pack_all()
    os.makedirs(os.path.dirname(ziel), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=ziel, copy=True, relative_remap=False, compress=True)
    melden(f"[modell] Szene gesichert: {ziel} ({os.path.getsize(ziel) / 1e6:.0f} MB, Texturen "
           f"{texturen / 1e6:.0f} MB {'eingepackt' if gepackt else 'mit festen Pfaden'}, "
           f"{time.time() - start:.1f} s)")
    return {"datei": ziel, "mb": round(os.path.getsize(ziel) / 1e6, 1), "texturen_mb": round(texturen / 1e6, 1),
            "gepackt": gepackt}


def aufnahmen_rendern(auftrag):
    repariert, fehlt = texturen_reparieren()
    # abgelegte Stücke aus (Regeln: ausblend_regeln) – Rig-Griffe und Gesichts-Regler gehören nie ins Bild
    ausblenden = teile_ausblenden(auftrag.get("ausblenden") or [])
    # Farben der Vorlage: {Objektname: "#rrggbb"} – nur Farben, die das Stück selbst anbietet (ki_farben)
    for name, farbe in (auftrag.get("farben") or {}).items():
        obj = szene.objects.get(name)
        if obj is not None and any(f["farbe"] == str(farbe).lower() for f in stueck_farben(obj)):
            toenen(obj, str(farbe).lower())
            melden(f"[modell] Farbe {farbe} für {name}")
    unten, oben, vorne = figur_rahmen(ausblenden)
    if auftrag.get("pose") == "locker":  # Positions-Studio: Arme anlegen, dann neu vermessen
        arme_anlegen(vorne)
        unten, oben, vorne = figur_rahmen(ausblenden)
    if auftrag.get("daz_pose") and daz_pose_setzen(auftrag["daz_pose"]):  # DAZ-Figuren: Pose, neu vermessen
        unten, oben, vorne = figur_rahmen(ausblenden)
    mimik_setzen(auftrag.get("mimik"))  # DAZ-Figuren: Gesichtsausdruck (mimik.json)
    daz_kleidung_netz()  # DAZ-Figuren: Kleidung über der Haut halten, verdeckte Haut ausblenden (21.11.2026)
    stoffsim = None
    if auftrag.get("stoffsim") and (auftrag.get("qualitaet") or "schnell") != "vorschau":
        stoffsim = daz_stoffsim(auftrag)  # Pilot 26.11.2026: dForce-Kleidung mit Blender Cloth in die Pose fallen
    raum = None
    if auftrag.get("raum"):  # Professor-Studios: Raum anhängen, Figur in echter Größe an den Stellplatz
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import studio_raum
        raum = studio_raum.einrichten(szene, auftrag["raum"], rolle, unten, oben, vorne, melden)
        unten, oben, _ = figur_rahmen(ausblenden)
        vorne = raum["blick"]  # genau die Blickrichtung des Stellplatzes (figur_rahmen rundet auf die Achsen)
    aufloesung = [int(x) for x in (auftrag.get("aufloesung") or [1024, 1280])][:2]
    geraet = render_einrichten(aufloesung, auftrag.get("qualitaet") or "schnell", auftrag.get("gpu", True))
    hintergrund_setzen(auftrag.get("hintergrund") or "datei")
    if auftrag.get("hintergrund") == "hohlkehle":
        hohlkehle(unten, oben, vorne)
    geraet = ansicht_setzen(auftrag.get("ansicht")) or geraet
    merker = {"welt": szene.world, "hdr": hdr_im_ordner()}
    ordner = auftrag["ordner"]
    os.makedirs(ordner, exist_ok=True)
    aufnahmen = auftrag.get("aufnahmen") or [{"winkel": 0, "hoehe": "auge", "abstand": "ganz", "licht": "studio"}]
    LICHT_PLAN.clear()
    LICHT_PLAN.update(auftrag.get("lichter") or {})
    # die Szene als Kopie: auf Wunsch („Blend“-Knopf im Licht-Baustein, szene_speichern = Zielpfad) und bei jeder
    # Lichtreihe (Tutorial Licht: mehrere Aufnahmen, nur Stufen-Licht) als szene.blend neben den Bildern – mit dem
    # Licht der letzten Aufnahme (Stufe 4: alle Lampen)
    lichtreihe = len(aufnahmen) > 1 and all(str(a.get("licht") or "").startswith("stufe") for a in aufnahmen)
    # (eine DAZ-Figur macht die Kopie ~365 MB groß – bei knappem Plattenplatz bleibt sie weg)
    platz = shutil.disk_usage(ordner).free > 20 * 1024 ** 3
    sichern = auftrag.get("szene_speichern") or (os.path.join(ordner, "szene.blend") if lichtreihe and platz else None)
    gesichert = None
    bilder = []
    start = time.time()
    for i, aufnahme in enumerate(aufnahmen, 1):
        licht = aufnahme.get("licht") if aufnahme.get("licht") in LICHTER else "studio"
        u_auf, o_auf = unten, oben  # DAZ: Kopf-Aufnahmen richten sich am Kopf aus, nicht am Umriss
        if ausschnitt_am_kopf(aufnahme) and not raum:
            kopf = kopf_rahmen(unten, oben, ausblenden)
            if kopf:
                u_auf, o_auf = kopf
        if not (raum and raum.get("eigene_lichter")):  # Bau-Skript-Räume bringen ihr Licht mit (Halle)
            licht_setzen(licht, u_auf, o_auf, vorne, merker)
        if auftrag.get("hintergrund") == "hohlkehle":  # die Wand der Lichtstufen stünde vor der Hohlkehle
            for obj in [o for o in szene.objects if o.name.startswith("KI-Studio Licht Wand")]:
                bpy.data.objects.remove(obj, do_unlink=True)
        kamera = kamera_setzen(aufnahme, u_auf, o_auf, vorne, aufloesung[0] / aufloesung[1])
        blick = False
        if auftrag.get("augenkontakt", True) and ausschnitt_am_kopf(aufnahme):
            blick = augenkontakt(kamera, True)  # nur DAZ; auf Wunsch aus: "augenkontakt": false
        name = f"{i:02d}_{int(aufnahme.get('winkel') or 0):03d}grad_{aufnahme.get('abstand') or 'ganz'}_" \
               f"{aufnahme.get('hoehe') or 'auge'}_{licht}.png"
        ziel = os.path.join(ordner, name)
        szene.render.filepath = ziel
        if not auftrag.get("nur_szene"):  # „Blend“-Knopf: die Szene nur aufbauen, nicht rendern
            bpy.ops.render.render(write_still=True)
        if sichern and i == len(aufnahmen):
            try:
                gesichert = szene_sichern(sichern, kamera)
            except Exception as fehler:  # noqa: BLE001 – die Bilder sind wichtiger als die Kopie der Szene
                melden(f"[modell] Szene nicht gesichert: {fehler}")
                if auftrag.get("nur_szene"):
                    raise
        if blick:
            augenkontakt(kamera, False)
        bpy.data.objects.remove(kamera, do_unlink=True)
        bilder.append({"datei": ziel, **{k: aufnahme.get(k) for k in ("winkel", "hoehe", "abstand")}, "licht": licht})
        melden(f"BILD {i} {len(aufnahmen)} {ziel}")
    return {"bilder": bilder, "geraet": geraet, "sekunden": round(time.time() - start, 1),
            "groesse": round(oben.z - unten.z, 3), "vorne": list(vorne), "repariert": repariert, "fehlt": fehlt,
            **({"raum": raum["bericht"]} if raum else {}), **({"szene_blend": gesichert} if gesichert else {}),
            **({"stoffsim": stoffsim} if stoffsim else {})}


TEIL_ROLLEN = ("kleidung", "accessoire", "umgebung")
TEIL_FARBEN = {}


def teile_vorschau(ordner, vorne, namen):
    """Je Kleidungsstück, Accessoire und Umgebungsteil ein kleines Bild davon allein (256 × 256, Cycles auf der
    CPU wie die Vorschau, im Studiolicht der Vorschau) – im Studio wählt man damit aus, was ins Bild kommt.
    Von vorne, etwas von oben, ohne Perspektive, auf das Teil eingepasst. namen: die Teile aus der Liste von vor
    der Vorschau (deren grauer Hintergrund hat die Umgebung ausgeblendet). Gibt {Objektname: Dateiname}; die Bilder
    der zusätzlichen Farben (ki_farben) kommen nach farb_dateien: {Objektname: {"#rrggbb": Dateiname}}."""
    farb_dateien = TEIL_FARBEN
    teile = [szene.objects[n] for n in namen if n in szene.objects]
    if not teile:
        return {}
    vorher = {o.name: o.hide_render for o in szene.objects}
    szene.render.resolution_x = szene.render.resolution_y = 256
    daten = bpy.data.cameras.new("KI-Studio Teil-Kamera")
    daten.type = "ORTHO"
    kamera = bpy.data.objects.new("KI-Studio Teil-Kamera", daten)
    szene.collection.objects.link(kamera)
    szene.camera = kamera
    hoch = math.radians(20)
    blick = -(Vector((vorne.x, vorne.y, 0)).normalized() * math.cos(hoch) + Vector((0, 0, 1)) * math.sin(hoch))
    rechts = blick.cross(Vector((0, 0, 1))).normalized()
    oben_ = rechts.cross(blick).normalized()
    graph = bpy.context.evaluated_depsgraph_get()
    dateien = {}
    for i, teil in enumerate(teile, 1):
        for obj in szene.objects:
            if obj.type in ("MESH", "CURVE", "CURVES", "FONT"):
                obj.hide_render = obj is not teil
        unter_formen((), nur=teil)  # allein: in seiner eigenen Form
        ecken = [teil.matrix_world @ Vector(e) for e in teil.evaluated_get(graph).bound_box]
        mitte = sum(ecken, Vector()) / len(ecken)
        breite = max(e.dot(rechts) for e in ecken) - min(e.dot(rechts) for e in ecken)
        hoehe = max(e.dot(oben_) for e in ecken) - min(e.dot(oben_) for e in ecken)
        tiefe = max((e - mitte).length for e in ecken)
        daten.ortho_scale = max(breite, hoehe, 1e-4) * 1.2
        daten.clip_start = tiefe * 0.01
        daten.clip_end = tiefe * 4 + 1
        kamera.location = mitte - blick * (tiefe * 2 + 0.1)
        kamera.rotation_euler = blick.to_track_quat("-Z", "Y").to_euler()
        datei = f"teil-{i:02d}.png"
        szene.render.filepath = os.path.join(ordner, datei)
        bpy.ops.render.render(write_still=True)
        dateien[teil.name] = datei
        # die zusätzlichen Farben des Stücks (ki_farben): je ein Bild, gleiche Kamera
        for j, f in enumerate(stueck_farben(teil), 1):
            zurueck = toenen(teil, f["farbe"])
            datei_f = f"teil-{i:02d}-farbe-{j}.png"
            szene.render.filepath = os.path.join(ordner, datei_f)
            bpy.ops.render.render(write_still=True)
            zurueck()
            farb_dateien.setdefault(teil.name, {})[f["farbe"]] = datei_f
    bpy.data.objects.remove(kamera, do_unlink=True)
    for obj in szene.objects:
        if obj.name in vorher:
            obj.hide_render = vorher[obj.name]
    return dateien


LAMPEN_ROLLEN = {"KI-Studio Licht Führung": "fuehrung", "KI-Studio Licht Aufheller": "aufheller",
                 "KI-Studio Licht Streiflicht": "streif", "KI-Studio Licht Hintergrund": "hintergrund"}
TEILE_KOPF = 2  # die Teile liegen 2 Blenden dunkler in 8 Bit – so brennt nichts aus, das Studio rechnet es zurück


def neuer_auftrag_wartet():
    """Liegt schon der nächste Live-Auftrag an? Dann sind die Teile von gestern."""
    import select
    try:
        return bool(select.select([sys.stdin], [], [], 0)[0])
    except (OSError, ValueError):
        return False


def live_teile(nummer, ordner):
    """Helligkeit ohne Warten (Hendrik 20.11.2026, docs/live-blender-plan.md): jede Lampe der Stufe einmal allein
    und einmal alles ohne Lampen („rest“: Welt, Wand im Umgebungslicht). Licht addiert sich, also mischt das
    Studio daraus jede andere Helligkeit selbst – Lampe × 2^(neue − alte Helligkeit), dann Khronos PBR Neutral wie
    hier. Gespeichert linear-nah: Farbumwandlung „Standard“ (nur sRGB), Belichtung TEILE_KOPF Blenden tiefer.
    Kommt dazwischen ein neuer Auftrag, hört es auf und gibt None."""
    lampen = {LAMPEN_ROLLEN[o.name]: o for o in szene.objects if o.type == "LIGHT" and o.name in LAMPEN_ROLLEN}
    if not lampen:
        return None
    energie = {r: o.data.energy for r, o in lampen.items()}
    welt = szene.world
    grund = next((n for n in welt.node_tree.nodes if n.type == "BACKGROUND"), None) \
        if welt is not None and welt.node_tree else None
    welt_staerke = grund.inputs["Strength"].default_value if grund else None
    ansicht = szene.view_settings
    vorher = (ansicht.view_transform, ansicht.look, ansicht.exposure)
    dither = szene.render.dither_intensity
    dateien = {}
    try:
        # ohne Körnung: sie schlägt bei fast Schwarz nur nach oben aus, und das Studio rechnet die Teile ×4 hoch
        szene.render.dither_intensity = 0.0
        ansicht.view_transform, ansicht.look = "Standard", "None"
        ansicht.exposure = vorher[2] - TEILE_KOPF
        for teil in [*lampen, "rest"]:
            if neuer_auftrag_wartet():
                for datei in dateien.values():
                    os.remove(datei)
                return None
            for r, o in lampen.items():
                o.data.energy = energie[r] if r == teil else 0.0
            if grund:
                grund.inputs["Strength"].default_value = welt_staerke if teil == "rest" else 0.0
            ziel = os.path.join(ordner, f"teil-{nummer:05d}-{teil}.png")
            szene.render.filepath = ziel
            bpy.ops.render.render(write_still=True)
            dateien[teil] = ziel
    finally:
        for r, o in lampen.items():
            o.data.energy = energie[r]
        if grund:
            grund.inputs["Strength"].default_value = welt_staerke
        ansicht.view_transform, ansicht.look, ansicht.exposure = vorher
        szene.render.dither_intensity = dither
    return dateien


# Fortschritt des Live-Bilds (Hendrik 21.11.2026): „7 von 16“ unter dem Kreis im Studio. Blender meldet die Samples
# über render_stats („Sample 7/16“ bei Cycles, „Rendering 1 / 16 samples“ bei EEVEE – EEVEE nur beim 1., jedem 25.
# und letzten Sample, gemessen 21.11.). Dazu „je“: Sekunden je Sample beim letzten Bild mit denselben Einstellungen –
# damit zählt das Studio zwischen zwei Meldungen weiter (geschätzt, nie bis zum Ende).
LIVE_FORTSCHRITT = {"nummer": None, "art": None, "zuletzt": None, "erstes": None, "je": {}}
FORTSCHRITT_MUSTER = re.compile(r"(?:Sample|Rendering) (\d+) ?/ ?(\d+)")


def live_fortschritt(*args):
    """render_stats-Handler: meldet „FORTSCHRITT {nummer, x, y, je}“, nur während des eigentlichen Live-Bilds."""
    f = LIVE_FORTSCHRITT
    if f["nummer"] is None:
        return
    treffer = FORTSCHRITT_MUSTER.search(next((a for a in args if isinstance(a, str)), ""))
    if not treffer:
        return
    x, y = int(treffer.group(1)), int(treffer.group(2))
    if y < 1 or (x, y) == f["zuletzt"]:
        return
    f["zuletzt"] = (x, y)
    jetzt = time.time()
    if f["erstes"] is None and x >= 1:
        f["erstes"] = (x, jetzt)
    elif f["erstes"] is not None and x >= y and x > f["erstes"][0]:  # fertig: so schnell war ein Sample
        f["je"][f["art"]] = (jetzt - f["erstes"][1]) / (x - f["erstes"][0])
    je = f["je"].get(f["art"])
    melden("FORTSCHRITT " + json.dumps({"nummer": f["nummer"], "x": x, "y": y,
                                        **({"je": round(je, 4)} if je else {})}))


DAZ_ORDNER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "daz")


def live_gedreht(vorne, drehung):
    """vorne um drehung Grad im Uhrzeigersinn (von oben) gedreht – wie „winkel“ in kamera_setzen."""
    w = math.radians(float(drehung or 0) % 360)
    rechts = Vector((vorne.y, -vorne.x, 0))
    return (vorne * math.cos(w) + rechts * math.sin(w)).normalized()


def live_stoff(stoff, vorher):
    """Kleiderschrank (K3, Hendrik 21.11.2026): die Stoff-Regler je Stück auf die Figur der Live-Sitzung
    (daz/daz_stoff.py: Farbe, Glanz, Abstand, eigene Formen) – nur wenn sie sich geändert haben; danach die Shrinkwrap-
    Abstände des Kleidungs-Netzes nachziehen. Gibt den neuen Stand (zum Vergleich beim nächsten Auftrag)."""
    jetzt = json.dumps(stoff, sort_keys=True)
    if jetzt == vorher:
        return vorher
    if DAZ_ORDNER not in sys.path:
        sys.path.insert(0, DAZ_ORDNER)
    from daz_stoff import stoff_anwenden
    stoff_anwenden(stoff, log=lambda *t: melden("[modell] " + " ".join(map(str, t))), netz=True)
    return jetzt


def live_kamera_kleid(wahl, unten, oben, vorne, seiten):
    """Kleiderschrank (K3, Hendrik 21.11.2026): die Kamera auf die ganze Figur ({"art": "ganz"}) oder nah auf ein
    getragenes Stück ({"art": "teil", "teil": Kleidungs-.duf}: eingepasst in seinen Begrenzungsrahmen nach der Pose,
    etwas von oben). "drehung" (Grad): die Kamera kreist im Uhrzeigersinn um die Figur. Trägt die gebaute Figur das
    Stück nicht, zeigt sie die ganze Figur. Gibt (Kamera, Hinweis oder None)."""
    vorne_d = live_gedreht(vorne, wahl.get("drehung"))
    netze, hinweis = [], None
    if wahl.get("art") == "teil" and wahl.get("teil"):
        if DAZ_ORDNER not in sys.path:
            sys.path.insert(0, DAZ_ORDNER)
        from daz_stoff import stueck_objekte
        netze = [o for o in stueck_objekte(str(wahl["teil"])) if gerendert(o)]
        if not netze:
            hinweis = "Die gebaute Figur trägt dieses Stück noch nicht – „Anpassung anzeigen“ zieht es ihr an."
    if not netze:
        return kamera_setzen({"winkel": 0, "hoehe": "auge", "abstand": "ganz"}, unten, oben, vorne_d, seiten), hinweis
    dg = bpy.context.evaluated_depsgraph_get()
    ecken = [ev.matrix_world @ Vector(c) for o in netze for ev in [o.evaluated_get(dg)] for c in ev.bound_box]
    mitte = sum(ecken, Vector()) / len(ecken)
    rechts = Vector((vorne_d.y, -vorne_d.x, 0))
    groesse = oben.z - unten.z
    breite = max(e.dot(rechts) for e in ecken) - min(e.dot(rechts) for e in ecken)
    hoehe = max(e.z for e in ecken) - min(e.z for e in ecken)
    tiefe = max(e.dot(vorne_d) for e in ecken) - min(e.dot(vorne_d) for e in ecken)
    spanne_h = max(hoehe, 0.12 * groesse) * 1.18  # etwas Luft; ein kleines Stück wird nicht riesig
    spanne_b = max(breite, 0.12 * groesse) * 1.18
    daten = bpy.data.cameras.new("KI-Studio Kamera")
    daten.lens = 70
    daten.sensor_fit = "VERTICAL" if seiten <= 1 else "HORIZONTAL"
    daten.sensor_height = daten.sensor_width = 36.0
    halb = math.atan(18.0 / daten.lens)
    halb_v = halb if seiten <= 1 else math.atan(math.tan(halb) / seiten)
    halb_h = math.atan(math.tan(halb) * seiten) if seiten <= 1 else halb
    abstand = max((spanne_h / 2) / math.tan(halb_v), (spanne_b / 2) / math.tan(halb_h)) + tiefe / 2
    neigung = math.radians(8.0)
    kamera = bpy.data.objects.new("KI-Studio Kamera", daten)
    kamera.location = mitte + (vorne_d * math.cos(neigung) + Vector((0, 0, math.sin(neigung)))) * abstand
    kamera.rotation_euler = (mitte - kamera.location).to_track_quat("-Z", "Y").to_euler()
    daten.clip_start = abstand * 0.01
    daten.clip_end = max(abstand * 20, 60 * groesse / 1.7)
    szene.collection.objects.link(kamera)
    szene.camera = kamera
    return kamera, hinweis


def live_sitzung(auftrag):
    """Live-Blender im Licht-Studio (Hendrik 19.11.2026, docs/live-blender-plan.md): die Figur wird EINMAL geladen,
    dann liest Blender Aufträge zeilenweise von stdin – {"nummer", "lichter", "licht", "ansicht", "aufloesung",
    "samples"} oder {"ende": true} – und rendert je eins. Cycles mit „Persistent Data“: die Figur bleibt zwischen den
    Bildern auf der Grafikkarte, nur die Lampen kommen neu. Meldet „BEREIT …“, je Bild „BILD {json}“ oder
    „FEHLER {json}“, am Schluss „ENDE“. Die Kamera: das Gesicht von vorne auf Augenhöhe, mit Blick in sie.
    Kleiderschrank (K3, 21.11.2026), nur wenn im Auftrag: "kamera" {"art": "ganz"|"teil", "teil": Kleidungs-.duf,
    "drehung": Grad} oder Shot-Planer (08.12.2026) {"art": "shot", winkel, neigung, rahmen, brennweite, ziel} (über
    kamera_setzen) statt des Gesichts (live_kamera_kleid; die Lampen drehen mit), "stoff" die Stoff-Regler je Stück
    (live_stoff) – BILD meldet dann ggf. einen "hinweis"."""
    texturen_reparieren()
    ausblenden = teile_ausblenden(auftrag.get("ausblenden") or [])
    for name, farbe in (auftrag.get("farben") or {}).items():
        obj = szene.objects.get(name)
        if obj is not None and any(f["farbe"] == str(farbe).lower() for f in stueck_farben(obj)):
            toenen(obj, str(farbe).lower())
    unten, oben, vorne = figur_rahmen(ausblenden)
    if auftrag.get("pose") == "locker":
        arme_anlegen(vorne)
        unten, oben, vorne = figur_rahmen(ausblenden)
    if auftrag.get("daz_pose") and daz_pose_setzen(auftrag["daz_pose"]):
        unten, oben, vorne = figur_rahmen(ausblenden)
    mimik_setzen(auftrag.get("mimik"))  # DAZ-Figuren: Gesichtsausdruck (mimik.json)
    daz_kleidung_netz()  # DAZ-Figuren: Kleidung über der Haut halten, verdeckte Haut ausblenden (21.11.2026)
    aufloesung = [int(x) for x in (auftrag.get("aufloesung") or [640, 512])][:2]
    geraet = render_einrichten(aufloesung, "fein", auftrag.get("gpu", True))  # Cycles (Karte oder Prozessor)
    szene.render.use_persistent_data = True
    # EEVEE lässt Licht unter dieser Schwelle weg: eine gedimmte Lampe reicht dann nicht bis zur Wand. Fast null,
    # damit sich Licht sauber addiert – die Lampen-Teile (live_teile) mischen sich sonst nicht wie das echte Bild
    szene.eevee.light_threshold = 0.0001
    hintergrund_setzen(auftrag.get("hintergrund") or "grau")
    merker = {"welt": szene.world, "hdr": hdr_im_ordner()}
    ordner = auftrag["ordner"]
    os.makedirs(ordner, exist_ok=True)
    aufnahme = {"winkel": 0, "hoehe": "auge", "abstand": "closeup"}
    u_auf, o_auf = unten, oben
    if ausschnitt_am_kopf(aufnahme):
        kopf = kopf_rahmen(unten, oben, ausblenden)
        if kopf:
            u_auf, o_auf = kopf
    # DAZ-HD: der Körper hat einen Multires-Regler auf Stufe 4 (25 000 → 6,4 Mio. Punkte, gemessen 19.11.) – für
    # Live reicht Stufe 2 (0,4 Mio.), nur „Fein“ rendert mit allen Stufen
    multires = [(m, m.render_levels) for o in szene.objects if o.type == "MESH"
                for m in o.modifiers if m.type == "MULTIRES"]
    kamera, seiten = None, None
    kamera_fuer, stoff_fuer, hinweis = None, None, None  # Kleiderschrank (K3): Kamera-Wahl und Stoff-Regler
    netz_fuer = None  # Stoffsimulation (Runde 6): welches zwischengespeicherte Ergebnis gerade aufliegt
    teile_fuer, teile_dateien = None, {}  # wofür die Lampen-Teile zuletzt gerendert wurden (ohne Helligkeit)
    global LIVE_WIEDER
    LIVE_WIEDER = True
    bpy.app.handlers.render_stats.append(live_fortschritt)
    melden(f"BEREIT {geraet}")
    for zeile in sys.stdin:
        zeile = zeile.strip()
        if not zeile:
            continue
        try:
            befehl_ = json.loads(zeile)
        except ValueError:
            continue
        if befehl_.get("ende"):
            break
        start = time.time()
        try:
            aufl = [int(x) for x in (befehl_.get("aufloesung") or aufloesung)][:2]
            if not all(64 <= x <= 2048 for x in aufl):
                raise ValueError("Größe außerhalb von 64 bis 2048 Pixeln")
            szene.render.resolution_x, szene.render.resolution_y = aufl
            samples = max(1, min(256, int(befehl_.get("samples") or 12)))
            # Live rendert immer mit Cycles (08.12.2026, alle Studios mit Live-Blender): EEVEE und Workbench bauen in
            # Blender vor JEDEM Bild Szene und Unterteilung der Figur auf dem Prozessor neu (~10 s, auch auf der
            # Grafikkarte); Cycles mit Persistent Data behält die Figur auf der Karte, nur Kamera/Lampen kommen neu
            # (gemessen Eight 400×500: EEVEE/Workbench 10,4–11 s, Cycles 4 Samples 1 s, 32 Samples 2,5–3,5 s).
            # Früher (19.11.) war Cycles 16–24 s – da wurde render.engine je Bild neu gesetzt (engine_setzen).
            wahl = befehl_.get("kamera") if isinstance(befehl_.get("kamera"), dict) else None
            engine = "CYCLES"
            ansicht_wunsch = befehl_.get("ansicht")
            if ansicht_wunsch == "grau":  # Kleiderschrank „Schnell“: grau wie Ton, in Cycles (statt Workbench)
                ansicht_wunsch = "clay"
            for mod, voll in multires:
                stufe_ = voll if samples >= 32 else min(voll, 2)
                if mod.render_levels != stufe_:
                    mod.render_levels = stufe_
            szene.cycles.samples = samples
            szene.eevee.taa_render_samples = samples
            LICHT_PLAN.clear()
            LICHT_PLAN.update(befehl_.get("lichter") or {})
            licht = befehl_.get("licht") if befehl_.get("licht") in LICHTER else "stufe1"
            # gleich die endgültige Render-Art („flach“/„grau“: Workbench) und nur bei Wechsel – sonst wirft Blender
            # die gemerkten Render-Daten weg und rechnet Szene und Unterteilung je Bild neu (engine_setzen)
            engine_setzen("BLENDER_WORKBENCH" if ansicht_wunsch in ("flach", "grau") else engine)
            # Kleiderschrank (K3): ganze Figur oder ein Stück, gedreht – die Lampen drehen mit; ohne "kamera" wie
            # bisher das Gesicht mit den Lampen dafür (wahl steht oben)
            # Stoffsimulation (Runde 6, 26.11.2026): die Brücke rechnet sie einmal im Hintergrund (Befehl „stoffsim“) und
            # schickt den Pfad des fertigen Ergebnisses; ohne Pfad (noch nicht fertig, Wert geändert) das Netz wie vorher
            netz_wunsch = befehl_.get("stoffsim_netz") or None
            if netz_wunsch != netz_fuer:
                try:
                    if DAZ_ORDNER not in sys.path:
                        sys.path.insert(0, DAZ_ORDNER)
                    import daz_stoffsim
                    if netz_fuer:
                        daz_stoffsim.netz_zuruecksetzen(log=lambda *t: melden("[modell] Stoffsim: " + " ".join(map(str, t))))
                    netz_fuer, netz_neu = None, netz_wunsch
                except Exception as fehler:  # noqa: BLE001
                    melden(f"[modell] Stoffsim zurücksetzen: {fehler!r}")
                    netz_neu = None
            else:
                netz_neu = None
            if isinstance(befehl_.get("stoff"), dict):
                stoff_fuer = live_stoff(befehl_["stoff"], stoff_fuer)
            if netz_neu:
                try:
                    daz_stoffsim.netz_anwenden(netz_neu, log=lambda *t: melden("[modell] Stoffsim: " + " ".join(map(str, t))))
                    netz_fuer = netz_neu
                except Exception as fehler:  # noqa: BLE001 – ohne Ergebnis weiter wie bisher
                    melden(f"[modell] Stoffsim auflegen: {fehler!r}")
            LIVE_BENUTZT.clear()
            if wahl:  # Shot-Planer: keine "drehung" – die Lampen bleiben an der Figur, nur die Kamera wandert
                licht_setzen(licht, unten, oben, live_gedreht(vorne, wahl.get("drehung")), merker)
            else:
                licht_setzen(licht, u_auf, o_auf, vorne, merker)
            for obj in list(szene.objects):  # Lampen, die diese Stufe nicht hat, kommen weg
                if obj.name.startswith("KI-Studio Licht") and obj.name not in LIVE_BENUTZT:
                    bpy.data.objects.remove(obj, do_unlink=True)
            ansicht_setzen(ansicht_wunsch)  # "flach"/"grau" schalten für dieses Bild auf Workbench
            wahl_key = json.dumps(wahl, sort_keys=True) if wahl else None
            if seiten != aufl[0] / aufl[1] or kamera_fuer != wahl_key:  # neue Seitenverhältnisse/Wahl: neue Kamera
                if kamera is not None:
                    augenkontakt(kamera, False)
                    alte_daten = kamera.data
                    bpy.data.objects.remove(kamera, do_unlink=True)
                    if alte_daten is not None and alte_daten.users == 0:  # keine Kamera-Daten ansammeln
                        bpy.data.cameras.remove(alte_daten)
                seiten = aufl[0] / aufl[1]
                kamera_fuer = wahl_key
                if wahl and wahl.get("art") == "shot":
                    # Shot-Planer (08.12.2026): freie Kamera wie eine Aufnahme – winkel, neigung, rahmen, brennweite,
                    # ziel (Hand/Fuß); Rahmen über die ganze Figur, nicht den Kopf-Ausschnitt
                    # fahrt: Mausrad (Hendrik 09.12.2026) – fehlte hier, das Live-Bild sprang auf die Kamera ohne Zoom zurück
                    shot = {k: wahl[k] for k in ("winkel", "neigung", "rahmen", "brennweite", "ziel", "fahrt")
                            if k in wahl}
                    kamera, hinweis = kamera_setzen(shot, unten, oben, vorne, seiten), None
                    if shot.get("ziel") and ziel_punkt(str(shot["ziel"])) is None:
                        hinweis = "Diese Figur hat keinen passenden Knochen – der Rahmen sitzt auf der Körpermitte."
                elif wahl:
                    kamera, hinweis = live_kamera_kleid(wahl, unten, oben, vorne, seiten)
                else:
                    kamera, hinweis = kamera_setzen(aufnahme, u_auf, o_auf, vorne, seiten), None
                    if auftrag.get("augenkontakt", True):
                        augenkontakt(kamera, True)
            nummer = int(befehl_.get("nummer") or 0)
            ziel = os.path.join(ordner, f"live-{nummer:05d}.png")
            szene.render.filepath = ziel
            LIVE_FORTSCHRITT.update(nummer=nummer, zuletzt=None, erstes=None,
                                    art=json.dumps([szene.render.engine, aufl, samples, befehl_.get("ansicht")]))
            try:
                bpy.ops.render.render(write_still=True)
            finally:
                LIVE_FORTSCHRITT["nummer"] = None  # Messbild und Lampen-Teile melden nichts
            alt = os.path.join(ordner, f"live-{nummer - 5:05d}.png")  # nur die letzten Bilder behalten
            if nummer > 5 and os.path.exists(alt):
                os.remove(alt)
            melden("BILD " + json.dumps({"nummer": nummer, "datei": ziel, "sekunden": round(time.time() - start, 2),
                                         **({"hinweis": hinweis} if hinweis else {})}))
            # die Lampen einzeln – nur wenn sich mehr als die Helligkeit geändert hat (die rechnet das Studio)
            if befehl_.get("teile") and befehl_.get("ansicht") in (None, "textur", "clay"):
                fuer = json.dumps([licht, aufl, samples, befehl_.get("ansicht"),
                                   {r: {k: v for k, v in w.items() if k != "hell"}
                                    for r, w in (befehl_.get("lichter") or {}).items()}], sort_keys=True)
                if fuer != teile_fuer:
                    t_teile = time.time()
                    neu = live_teile(nummer, ordner)
                    if neu is not None:
                        for datei in teile_dateien.values():
                            if os.path.exists(datei):
                                os.remove(datei)
                        teile_fuer, teile_dateien = fuer, neu
                        hell = {r: max(-3.0, min(3.0, licht_wert(r, "hell", 0.0))) for r in neu if r != "rest"}
                        melden("TEILE " + json.dumps({"nummer": nummer, "dateien": neu, "hell": hell,
                                                      "kopf": TEILE_KOPF,
                                                      "sekunden": round(time.time() - t_teile, 2)}))
        except Exception as fehler:  # noqa: BLE001 – die Sitzung bleibt offen, das Studio zeigt den Fehler
            melden("FEHLER " + json.dumps({"nummer": befehl_.get("nummer"), "text": str(fehler)},
                                          ensure_ascii=False))
    melden("ENDE")


# ---------------------------------------------------------------------------------------------- Speed-Vorschau

GLB_DREIECKE = 140_000  # Ziel: unter ~150k Dreiecke, die Datei unter ~15 MB (der Browser zeichnet sie mit three.js)


def glb_export(auftrag):
    """Shot-Planer „Speed“ (08.12.2026): die sichtbare Figur einmal als GLB, damit der Browser die Kamera mit 60 fps
    bewegt. Dieselbe Auswahl wie die Live-Sitzung (ausblenden, pose „locker“, daz_pose, mimik), Modifier und Pose
    angewandt, vereinfacht (Decimate), ohne Materialien, Texturen, Lichter und Kameras – im Browser wird sie Clay.
    Daneben ein JSON mit allem, was der Browser für dieselbe Kamera wie kamera_setzen braucht: unten, oben, vorne
    (wie live_sitzung sie misst) und die Weltpunkte der Ziele – in Blender-Koordinaten (Z oben). Das GLB ist Y oben:
    Blender (x, y, z) → GLB (x, z, −y)."""
    start = time.time()
    ausblenden = teile_ausblenden(auftrag.get("ausblenden") or [])
    unten, oben, vorne = figur_rahmen(ausblenden)
    if auftrag.get("pose") == "locker":
        arme_anlegen(vorne)
        unten, oben, vorne = figur_rahmen(ausblenden)
    if auftrag.get("daz_pose") and daz_pose_setzen(auftrag["daz_pose"]):
        unten, oben, vorne = figur_rahmen(ausblenden)
    mimik_setzen(auftrag.get("mimik"))
    daz_kleidung_netz()
    bpy.context.view_layer.update()
    ziele = {}
    for name in (*ZIEL_KNOCHEN, *ZIEL_PAARE):
        punkt = ziel_punkt(name)
        if punkt is not None:
            ziele[name] = [round(v, 5) for v in punkt]

    # die Netze, wie sie im Bild stehen (Pose, Modifier, Formen), als neue Objekte ohne Materialien und UVs
    dg = bpy.context.evaluated_depsgraph_get()
    sammlung = bpy.data.collections.new("KI-Studio GLB")
    szene.collection.children.link(sammlung)
    neu, dreiecke = [], 0
    for obj in list(szene.objects):
        if obj.type != "MESH" or not gerendert(obj) or obj.name in ausblenden:
            continue
        if rolle(obj) not in ("person", "kleidung", "accessoire"):
            continue
        ev = obj.evaluated_get(dg)
        netz = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=False, depsgraph=dg)
        if not netz.polygons:
            bpy.data.meshes.remove(netz)
            continue
        netz.transform(ev.matrix_world)
        netz.materials.clear()
        while netz.uv_layers:
            netz.uv_layers.remove(netz.uv_layers[0])
        while netz.color_attributes:
            netz.color_attributes.remove(netz.color_attributes[0])
        teil = bpy.data.objects.new(obj.name, netz)
        sammlung.objects.link(teil)
        neu.append(teil)
        dreiecke += sum(len(p.vertices) - 2 for p in netz.polygons)
    if not neu:
        raise RuntimeError("In der Datei ist keine sichtbare Figur zu finden.")
    anteil = min(1.0, int(auftrag.get("dreiecke") or GLB_DREIECKE) / max(dreiecke, 1))
    if anteil < 1.0:
        for teil in neu:
            mod = teil.modifiers.new("KI-Studio vereinfachen", "DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = anteil
            mod.use_collapse_triangulate = True
    # nur die neuen Objekte auswählen und exportieren
    for obj in bpy.context.view_layer.objects:
        obj.select_set(False)
    for teil in neu:
        teil.select_set(True)
    bpy.context.view_layer.objects.active = neu[0]
    ziel = auftrag["ziel"]
    os.makedirs(os.path.dirname(ziel), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=ziel, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_materials="NONE", export_texcoords=False,
                              export_normals=True, export_cameras=False, export_lights=False,
                              export_animations=False, export_skins=False, export_morph=False,
                              export_extras=False)
    dg = bpy.context.evaluated_depsgraph_get()
    fertig = 0
    for teil in neu:
        ev = teil.evaluated_get(dg)
        fertig += sum(len(p.vertices) - 2 for p in ev.data.polygons)
    info = {
        "version": 1,
        # kamera_setzen rechnet in Blender-Koordinaten (Z oben); das GLB ist Y oben: (x, y, z) → (x, z, −y)
        "achsen": {"blender": "z-oben", "glb": "y-oben", "glb_aus_blender": ["x", "z", "-y"]},
        "unten": [round(v, 5) for v in unten],
        "oben": [round(v, 5) for v in oben],
        "vorne": [round(v, 5) for v in vorne],
        "ziele": ziele,
        "dreiecke": fertig,
        "dreiecke_vorher": dreiecke,
        "teile": [t.name for t in neu],
        "sekunden": round(time.time() - start, 1),
    }
    with open(auftrag["info"], "w") as fh:
        json.dump(info, fh, ensure_ascii=False, indent=1)
    return {**info, "datei": ziel, "mb": round(os.path.getsize(ziel) / 1e6, 2)}


if befehl == "pruefen":
    ziel_json, vorschau = argumente[:2]
    liste = objekte()
    unten, oben, vorne = figur_rahmen()
    hdr = hdr_im_ordner()
    ergebnis = {
        "datei": bpy.data.filepath,
        "blender": bpy.app.version_string,
        "objekte": liste,
        "kameras": [o["name"] for o in liste if o["typ"] == "camera" and not ROLLEN[0][1].search(o["name"])],
        "hdr": os.path.basename(hdr) if hdr else None,
        "groesse": round(oben.z - unten.z, 3),
        "einheit": szene.unit_settings.length_unit,
        "massstab": szene.unit_settings.scale_length,
        "vorne": list(vorne),
        "rig": any(o.type == "ARMATURE" for o in szene.objects),
        "aktionen": [a.name for a in bpy.data.actions],
        # Auto-Rig Pro oder DAZ Genesis 9: die Arme lassen sich anlegen (Pose „locker“, arme_anlegen)
        "arme_locker": any(o.type == "ARMATURE" and arme_knochen(o) for o in szene.objects),
        # DAZ-Figur: Posen aus der DAZ-Bibliothek passen (Genesis 9 / Genesis 8)
        "daz": daz_figur()[1],
    }
    # die Vorschau rendert mit den reparierten Texturen – so sieht man sofort, ob die Figur vollständig ist
    auftrag = {"ordner": os.path.dirname(vorschau), "aufloesung": [512, 640], "qualitaet": "vorschau",
               "hintergrund": "grau", "aufnahmen": [{"winkel": 0, "hoehe": "auge", "abstand": "ganz",
                                                      "licht": "studio"}]}
    gerendert_ = aufnahmen_rendern(auftrag)
    os.replace(gerendert_["bilder"][0]["datei"], vorschau)
    ergebnis["teile"] = teile_vorschau(os.path.dirname(vorschau), Vector(gerendert_["vorne"]),
                                       [o["name"] for o in liste if o["typ"] == "mesh" and o["rolle"] in TEIL_ROLLEN])
    if TEIL_FARBEN:
        ergebnis["teile_farben"] = TEIL_FARBEN
    ergebnis.update(repariert=gerendert_["repariert"], fehlt=gerendert_["fehlt"])
    with open(ziel_json, "w") as fh:
        json.dump(ergebnis, fh, ensure_ascii=False, indent=1)
    melden("ERGEBNIS " + json.dumps({"ok": True}))
elif befehl == "rendern":
    with open(argumente[0]) as fh:
        auftrag = json.load(fh)
    melden("ERGEBNIS " + json.dumps(aufnahmen_rendern(auftrag), ensure_ascii=False))
elif befehl == "live":
    with open(argumente[0]) as fh:
        live_sitzung(json.load(fh))
elif befehl == "glb":
    # Shot-Planer „Speed“ (08.12.2026): Auftrag {ausblenden, pose, daz_pose, mimik, ziel: .glb, info: .json}
    with open(argumente[0]) as fh:
        auftrag = json.load(fh)
    try:
        melden("ERGEBNIS " + json.dumps(glb_export(auftrag), ensure_ascii=False))
    except Exception as fehler:  # noqa: BLE001
        melden("FEHLER " + json.dumps({"text": str(fehler)[:300]}, ensure_ascii=False))
        raise SystemExit(2)
elif befehl == "stoffsim":
    # Runde 6 (26.11.2026): die Stoffsimulation allein, auf der CPU, für die Live-Vorschau – Auftrag {daz_pose,
    # ausblenden, stoffsim_werte, ziel}; das Ergebnis (Punkte der simulierten Stücke) kommt als .npz nach "ziel"
    with open(argumente[0]) as fh:
        auftrag = json.load(fh)
    try:
        texturen_reparieren()
        teile_ausblenden(auftrag.get("ausblenden") or [])
        if not (auftrag.get("daz_pose") and daz_pose_setzen(auftrag["daz_pose"])):
            raise RuntimeError("keine DAZ-Pose gesetzt")
        daz_kleidung_netz()
        bericht = daz_stoffsim({"stoffsim": True, "stoffsim_werte": auftrag.get("stoffsim_werte"),
                                "stoffsim_schnell": auftrag.get("schnell") is True})
        if not bericht or bericht.get("fehler") or not bericht.get("stuecke"):
            raise RuntimeError(str((bericht or {}).get("fehler") or "keine dForce-Kleidung sichtbar"))
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "daz"))
        from daz_stoffsim import netz_speichern
        netz_speichern(auftrag["ziel"], log=lambda *t: melden("[modell] Stoffsim: " + " ".join(map(str, t))))
        melden("ERGEBNIS " + json.dumps({"ok": True, "sekunden": bericht.get("sekunden"),
                                         "stuecke": [x["objekt"] for x in bericht["stuecke"]]}, ensure_ascii=False))
    except Exception as fehler:  # noqa: BLE001
        melden("FEHLER " + json.dumps({"text": repr(fehler)[:300]}, ensure_ascii=False))
        raise SystemExit(2)
else:
    raise SystemExit(f"Unbekannter Befehl: {befehl}")
