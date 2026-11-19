"""Raum-Bauskript „Fabrikhalle“ (Einstellungs-Studio, lizenzfrei – alles aus einfachen Formen und prozeduralen
Materialien, keine Bilddateien): ein Fotostudio in einer alten Fabrikhalle, 16 × 53 m, 6,8 m hoch, Ziegelwände,
Sprossenfenster, Stahlstützen und -träger, Oberlichter, Betonboden; hinter der Figur eine graue Hohlkehle, davor drei
Softboxen auf Stativen (sie sind das Licht der Figur) und Tageslicht (Himmel mit Sonne) durch die Fenster.

Schnittstelle für modell_aufnahmen.py (Feld raum = {"skript": "fabrikhalle"}):
    import fabrikhalle
    info = fabrikhalle.bauen(unten, oben, vorne)      # Figur-Rahmen und Blickrichtung wie figur_rahmen()
    → baut alles in die Sammlung „KI-Studio Halle“, setzt szene.world (Himmel), gibt
      {"eigene_lichter": True, "welt": True, "render": {...}} zurück. Danach KEIN licht_setzen (die Halle
      bringt ihr Licht mit), keine Umgebung ausblenden, Kamera-clip_end ≥ 60 m · s.
Empfohlen: Cycles („fein“), AgX „Medium High Contrast“, Weißabgleich 7200 K (Innenlicht vom Himmel ist bläulich).
Maßstab: s = Figurhöhe / 1,73 – passt auch für Figuren in Zentimetern.
"""
import math

import bpy
from mathutils import Vector

szene = bpy.context.scene


def stoff(name, farbe, rau=0.6, metall=0.0, emission=None, staerke=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*farbe, 1)
    p.inputs["Roughness"].default_value = rau
    p.inputs["Metallic"].default_value = metall
    if emission:
        p.inputs["Emission Color"].default_value = (*emission, 1)
        p.inputs["Emission Strength"].default_value = staerke
    return m


def beton(name, s, hell=0.32):
    """Geschliffener Betonboden: Farbe und Glanz schwanken großflächig, feine Poren."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    p = n["Principled BSDF"]
    geo = n.new("ShaderNodeNewGeometry")
    skal = n.new("ShaderNodeVectorMath")
    skal.operation = "SCALE"
    skal.inputs["Scale"].default_value = 1.0 / s
    l.new(geo.outputs["Position"], skal.inputs[0])
    gross = n.new("ShaderNodeTexNoise")
    gross.inputs["Scale"].default_value = 0.35
    gross.inputs["Detail"].default_value = 6
    l.new(skal.outputs[0], gross.inputs["Vector"])
    fein = n.new("ShaderNodeTexNoise")
    fein.inputs["Scale"].default_value = 40
    fein.inputs["Detail"].default_value = 8
    l.new(skal.outputs[0], fein.inputs["Vector"])
    rampe = n.new("ShaderNodeValToRGB")
    rampe.color_ramp.elements[0].color = (hell * 0.72, hell * 0.71, hell * 0.69, 1)
    rampe.color_ramp.elements[1].color = (hell * 1.18, hell * 1.16, hell * 1.12, 1)
    l.new(gross.outputs["Fac"], rampe.inputs["Fac"])
    l.new(rampe.outputs["Color"], p.inputs["Base Color"])
    rau = n.new("ShaderNodeMapRange")
    rau.inputs["To Min"].default_value = 0.28
    rau.inputs["To Max"].default_value = 0.62
    l.new(gross.outputs["Fac"], rau.inputs["Value"])
    l.new(rau.outputs["Result"], p.inputs["Roughness"])
    beule = n.new("ShaderNodeBump")
    beule.inputs["Strength"].default_value = 0.08
    beule.inputs["Distance"].default_value = 0.002 * s
    l.new(fein.outputs["Fac"], beule.inputs["Height"])
    l.new(beule.outputs["Normal"], p.inputs["Normal"])
    return m


def ziegel(name, s, farbe1, farbe2, fuge):
    """Gestrichene Ziegelwand: (x + y, z) in Metern – passt für Wände in beiden Richtungen."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    p = n["Principled BSDF"]
    geo = n.new("ShaderNodeNewGeometry")
    teil = n.new("ShaderNodeSeparateXYZ")
    l.new(geo.outputs["Position"], teil.inputs[0])
    summe = n.new("ShaderNodeMath")
    summe.operation = "ADD"
    l.new(teil.outputs["X"], summe.inputs[0])
    l.new(teil.outputs["Y"], summe.inputs[1])
    vec = n.new("ShaderNodeCombineXYZ")
    for eingang, quelle in (("X", summe.outputs[0]), ("Y", teil.outputs["Z"])):
        teilen = n.new("ShaderNodeMath")
        teilen.operation = "DIVIDE"
        teilen.inputs[1].default_value = s
        l.new(quelle, teilen.inputs[0])
        l.new(teilen.outputs[0], vec.inputs[eingang])
    z = n.new("ShaderNodeTexBrick")
    z.inputs["Scale"].default_value = 1.0
    z.inputs["Brick Width"].default_value = 0.25
    z.inputs["Row Height"].default_value = 0.0775
    z.inputs["Mortar Size"].default_value = 0.010
    z.inputs["Color1"].default_value = (*farbe1, 1)
    z.inputs["Color2"].default_value = (*farbe2, 1)
    z.inputs["Mortar"].default_value = (*fuge, 1)
    z.offset = 0.5
    l.new(vec.outputs[0], z.inputs["Vector"])
    l.new(z.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = 0.85
    beule = n.new("ShaderNodeBump")
    beule.inputs["Strength"].default_value = 0.35
    beule.inputs["Distance"].default_value = 0.004 * s
    beule.invert = True
    l.new(z.outputs["Fac"], beule.inputs["Height"])
    l.new(beule.outputs["Normal"], p.inputs["Normal"])
    return m


class Bau:
    """Baut in einem Koordinatensystem der Figur: f = nach vorne (zur Kamera), r = rechts der Figur,
    u = nach oben; alles in Metern, umgerechnet mit s (Figuren aus Rig-Baukästen sind oft in cm gebaut)."""

    def __init__(self, ursprung, vorne, s):
        self.o, self.F, self.U, self.s = ursprung, vorne, Vector((0, 0, 1)), s
        self.R = Vector((-vorne.y, vorne.x, 0)) * -1
        self.sammlung = bpy.data.collections.new("KI-Studio Halle")
        szene.collection.children.link(self.sammlung)

    def p(self, f, r, u):
        return self.o + (self.F * f + self.R * r + self.U * u) * self.s

    def netz(self, name, punkte, flaechen, material, glatt=False):
        netz = bpy.data.meshes.new(name)
        netz.from_pydata(punkte, [], flaechen)
        netz.materials.append(material)
        if glatt:
            for poly in netz.polygons:
                poly.use_smooth = True
        obj = bpy.data.objects.new(name, netz)
        self.sammlung.objects.link(obj)
        return obj

    def kiste(self, name, f0, f1, r0, r1, u0, u1, material):
        ecken = [self.p(f, r, u) for f in (f0, f1) for r in (r0, r1) for u in (u0, u1)]
        obj = self.netz(name, ecken, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4),
                                      (1, 5, 7, 3)], material)
        obj.data.update()
        mitte = sum(ecken, Vector()) / 8
        for poly in obj.data.polygons:  # Normalen nach außen (die Achsen können spiegeln)
            if poly.normal.dot(poly.center - mitte) < 0:
                poly.flip()
        return obj

    def stab(self, name, a, b, radius, material):
        """Dünnes Rohr von Punkt a nach b (je (f, r, u))."""
        pa, pb = self.p(*a), self.p(*b)
        laenge = (pb - pa).length
        punkte, flaechen = [], []
        for i in range(10):
            w = 2 * math.pi * i / 10
            for z in (0, laenge):
                punkte.append(Vector((radius * self.s * math.cos(w), radius * self.s * math.sin(w), z)))
        for i in range(10):
            i0, i1 = 2 * i, 2 * ((i + 1) % 10)
            flaechen.append((i0, i1, i1 + 1, i0 + 1))
        obj = self.netz(name, punkte, flaechen, material, glatt=True)
        obj.location = pa
        obj.rotation_euler = (pb - pa).to_track_quat("Z", "Y").to_euler()
        return obj


def hohlkehle(bau, breite, hoehe, radius, f_wand, f_vorne, material):
    """Fotostudio-Hohlkehle: Wand, Viertelkreis, Boden – ohne Kante, damit der Hintergrund nahtlos wirkt."""
    profil = [(f_wand, hoehe)]
    for i in range(13):
        w = math.pi / 2 * i / 12
        profil.append((f_wand + radius - radius * math.cos(w), radius - radius * math.sin(w)))
    profil.append((f_vorne, 0.0))
    punkte, flaechen = [], []
    for f, u in profil:
        punkte += [bau.p(f, -breite / 2, u + 0.004), bau.p(f, breite / 2, u + 0.004)]
    for i in range(len(profil) - 1):
        a = 2 * i
        flaechen.append((a, a + 2, a + 3, a + 1))
    obj = bau.netz("KI-Studio Hohlkehle", punkte, flaechen, material, glatt=True)
    obj.data.update()
    for poly in obj.data.polygons:  # Vorderseite zur Figur
        if poly.normal.dot(bau.F + bau.U) < 0:
            poly.flip()
    return obj


def softbox(bau, name, f, r, u, ziel, breite, hoehe, energie, materialien):
    """Ein Studiolicht auf Stativ: Flächenlicht (das eigentliche Licht) + sichtbare Softbox + Stativ."""
    stahl, stoff_schwarz, weiss = materialien
    pos = bau.p(f, r, u)
    licht = bpy.data.lights.new(name, "AREA")
    licht.shape = "RECTANGLE"
    licht.size, licht.size_y = breite * bau.s, hoehe * bau.s
    licht.energy = energie * bau.s * bau.s
    try:
        licht.spread = math.radians(70)
    except AttributeError:
        pass
    lampe = bpy.data.objects.new(name, licht)
    lampe.location = pos
    lampe.rotation_euler = (ziel - pos).to_track_quat("-Z", "Y").to_euler()
    bau.sammlung.objects.link(lampe)
    # Softbox als Kasten hinter dem Licht (Front weiß, Rest schwarzer Stoff)
    hb, hh, t = breite / 2 * bau.s, hoehe / 2 * bau.s, 0.45 * bau.s
    vorne_eck = [(-hb, -hh, 0), (hb, -hh, 0), (hb, hh, 0), (-hb, hh, 0)]
    hinten_eck = [(x * 0.35, y * 0.35, t) for x, y, _ in vorne_eck]
    box = bau.netz(name + " Box", [Vector(v) for v in vorne_eck + hinten_eck],
                   [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], weiss)
    box.data.materials.append(stoff_schwarz)
    for i, poly in enumerate(box.data.polygons):
        poly.material_index = 0 if i == 0 else 1
    box.location = pos + (pos - ziel).normalized() * 0.02 * bau.s
    box.rotation_euler = lampe.rotation_euler
    box.visible_shadow = False
    bau.stab(name + " Stativ", (f, r, 0.55), (f, r, u - 0.15), 0.018, stahl)
    for i in range(3):
        w = 2 * math.pi * i / 3 + 0.4
        bau.stab(name + f" Bein {i}", (f, r, 0.6), (f + 0.55 * math.cos(w), r + 0.55 * math.sin(w), 0.0), 0.012,
                 stahl)
    return lampe


def halle_bauen(unten, oben, vorne, licht_an=True):
    """Fotostudio in einer alten Fabrikhalle (lizenzfrei, alles aus einfachen Formen): 16 m breit, 6,8 m hoch,
    über 40 m tief, damit auch die Weit-Einstellung mit derselben Brennweite in den Raum passt und man dabei
    Seitenwände, Fenster und Träger in der Flucht sieht. Hinter der Figur eine graue Hohlkehle, davor drei
    Studiolichter auf Stativen – sie sind auch das Licht für die Figur."""
    H = oben.z - unten.z
    s = H / 1.73
    bau = Bau(Vector(((unten.x + oben.x) / 2, (unten.y + oben.y) / 2, unten.z)), vorne, s)

    boden_m = beton("KI-Studio Beton", s)
    wand_m = ziegel("KI-Studio Ziegel", s, (0.52, 0.50, 0.47), (0.45, 0.43, 0.41), (0.36, 0.35, 0.34))
    stahl = stoff("KI-Studio Stahl", (0.035, 0.037, 0.04), rau=0.45, metall=0.7)
    decke_m = stoff("KI-Studio Decke", (0.08, 0.08, 0.085), rau=0.8)
    kehle_m = stoff("KI-Studio Hohlkehle", (0.42, 0.42, 0.42), rau=0.9)
    schwarz = stoff("KI-Studio Softbox", (0.015, 0.015, 0.015), rau=0.7)
    weiss = stoff("KI-Studio Diffusor", (0.9, 0.9, 0.9), rau=0.9, emission=(1, 0.98, 0.95), staerke=6.0)
    lampe_m = stoff("KI-Studio Leuchte", (0.9, 0.9, 0.9), emission=(1, 0.97, 0.92),
                    staerke=2.0)

    hinten, vorn, breit, hoch = -7.0, 46.0, 8.0, 6.8
    f_unten, f_oben, f_breit, raster = 2.4, 6.0, 3.6, 6.0   # Fenster: Brüstung, Sturz, Breite, Achsabstand
    bau.kiste("KI-Studio Boden", hinten, vorn, -breit, breit, -0.3, 0.0, boden_m)
    bau.kiste("KI-Studio Rückwand", hinten - 0.5, hinten, -breit - 0.5, breit + 0.5, 0.0, hoch + 0.3, wand_m)
    fenster_mitten = list(range(-4, 44, int(raster)))
    for seite in (-1, 1):
        r0, r1 = (breit, breit + 0.5) if seite > 0 else (-breit - 0.5, -breit)
        bau.kiste(f"KI-Studio Wand unten {seite}", hinten, vorn, r0, r1, 0.0, f_unten, wand_m)
        bau.kiste(f"KI-Studio Wand oben {seite}", hinten, vorn, r0, r1, f_oben, hoch + 0.3, wand_m)
        kanten = [hinten] + [x for fm in fenster_mitten for x in (fm - f_breit / 2, fm + f_breit / 2)] + [vorn]
        for a, b in zip(kanten[::2], kanten[1::2]):
            if b > a:
                bau.kiste(f"KI-Studio Pfeiler {seite} {a}", a, b, r0, r1, f_unten, f_oben, wand_m)
        rr = r0 + 0.25 if seite > 0 else r1 - 0.25
        for fm in fenster_mitten:
            for k in range(5):  # Sprossen senkrecht
                ff = fm - f_breit / 2 + k * f_breit / 4
                bau.kiste(f"KI-Studio Sprosse {seite} {fm} {k}", ff - 0.03, ff + 0.03, rr - 0.03, rr + 0.03,
                          f_unten, f_oben, stahl)
            for k in range(5):  # Sprossen waagerecht
                uu = f_unten + k * (f_oben - f_unten) / 4
                bau.kiste(f"KI-Studio Riegel {seite} {fm} {k}", fm - f_breit / 2, fm + f_breit / 2, rr - 0.03,
                          rr + 0.03, uu - 0.03, uu + 0.03, stahl)
    for fm in fenster_mitten:  # Stahlstützen vor den Pfeilern und Träger unter der Decke
        fs = fm + raster / 2
        if fs >= vorn:
            continue
        for seite in (-1, 1):
            rs = seite * (breit - 0.4)
            bau.kiste(f"KI-Studio Stütze {seite} {fs}", fs - 0.14, fs + 0.14, rs - 0.025, rs + 0.025, 0, hoch,
                      stahl)
            for d in (-1, 1):
                bau.kiste(f"KI-Studio Flansch {d} {seite} {fs}", fs + d * 0.14 - 0.02, fs + d * 0.14 + 0.02,
                          rs - 0.13, rs + 0.13, 0, hoch, stahl)
        bau.kiste(f"KI-Studio Träger {fs}", fs - 0.12, fs + 0.12, -breit, breit, hoch - 0.55, hoch, stahl)
    bau.kiste("KI-Studio Decke", hinten, vorn, -breit, breit, hoch, hoch + 0.3, decke_m)
    for fm in fenster_mitten:  # Oberlichter: Lichtbänder in der Mitte jedes Feldes
        bau.kiste(f"KI-Studio Oberlicht {fm}", fm - 0.9, fm + 0.9, -4.5, 4.5, hoch - 0.04, hoch - 0.01, lampe_m)
    hohlkehle(bau, 7.0, 4.0, 1.2, -3.2, 2.6, kehle_m)   # 7 m breit, 4 m hoch, Figur 3,2 m vor der Wand
    # Studiolichter: Führung links vorne (im Bild rechts), Aufheller rechts, Streiflicht hinten rechts –
    # so gestellt, dass sie in der Totalen ganz im Bild sind und ab der Halbtotalen draußen bleiben
    kopf = bau.p(0, 0, 1.45)
    if licht_an:
        softbox(bau, "KI-Studio Licht Führung", 1.6, -2.2, 2.2, kopf, 0.8, 1.1, 230, (stahl, schwarz, weiss))
        softbox(bau, "KI-Studio Licht Aufheller", 2.1, 2.3, 1.6, kopf, 0.9, 1.2, 80, (stahl, schwarz, weiss))
        softbox(bau, "KI-Studio Licht Streiflicht", -1.5, 3.6, 2.5, kopf, 0.3, 1.1, 190, (stahl, schwarz, weiss))
    return bau


def welt_himmel(staerke):
    """Tageslicht von draußen: Himmel mit Sonne (Nishita), fällt durch die Fenster und Oberlichter."""
    welt = bpy.data.worlds.new("KI-Studio Himmel")
    welt.use_nodes = True
    n, l = welt.node_tree.nodes, welt.node_tree.links
    himmel = n.new("ShaderNodeTexSky")
    typen = himmel.bl_rna.properties["sky_type"].enum_items.keys()
    # Blender 5 nennt den Nishita-Himmel „Multiple Scattering“ (vorher „NISHITA“)
    himmel.sky_type = next(t for t in ("MULTIPLE_SCATTERING", "NISHITA", "HOSEK_WILKIE") if t in typen)
    himmel.sun_elevation = math.radians(38)
    himmel.sun_rotation = math.radians(115)
    himmel.altitude = 200
    l.new(himmel.outputs["Color"], n["Background"].inputs["Color"])
    n["Background"].inputs["Strength"].default_value = staerke
    szene.world = welt


def bauen(unten, oben, vorne, licht=True):
    halle_bauen(unten, oben, vorne, licht_an=licht)
    welt_himmel(0.25)
    try:
        szene.view_settings.view_transform = "AgX"
        szene.view_settings.look = "AgX - Medium High Contrast"
        szene.view_settings.use_white_balance = True
        szene.view_settings.white_balance_temperature = 7200
    except (AttributeError, TypeError):
        pass
    return {"eigene_lichter": licht, "welt": True,
            "render": {"engine": "CYCLES", "look": "AgX - Medium High Contrast", "weissabgleich_k": 7200}}
