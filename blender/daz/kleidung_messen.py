"""Misst, wie weit Kleidung durch die Haut und durch andere Kleidung sticht (21.11.2026, Schicht und Abstand).

Aufruf (nur Prozessor, ohne Bild, ändert und speichert die Figur nicht):
  nice -n 15 blender -b figur.blend --threads 4 --python ~/ki-studio/blender/daz/kleidung_messen.py -- \
      ergebnis.json [pose=<Posen-.duf>] [abstand=0,2,3] [ctrlmd=reparieren] [schicht=Name:2;Name:1] [netz=1] [maske=0]

  pose      DAZ-Pose (relativ zur DAZ-Bibliothek), sonst stehend in Ruhehaltung
  abstand   Liste von Abständen in mm: die Form „KI Abstand“ jedes Stücks wird dafür umgestellt (wie beim Figurbau,
            Schicht-Faktor × Abstand); ohne: so, wie die Figur gebaut ist
  schicht   Schicht einzelner Stücke nur für diese Messung ändern (Objektname-Anfang:Schicht, mit ; getrennt)
  ctrlmd    „reparieren“: alte Figuren (vor dem 21.11.2026) nur im Speicher reparieren – zum Vergleich vorher/nachher
  netz      „1“: Sicherheitsnetz nach der Pose (Stufe B, Shrinkwrap) und Haut-Maske (Stufe C) wie beim Rendern;
            maske=0 nur das Netz. Dann zählt „haut“ zusätzlich „sichtbar“: Durchstiche an Haut, die nicht ausgeblendet ist
  tiefe     Messtiefe „Haut“ in cm (Standard 3); beim Knien stecken Säume auch 4–5 cm tief, dafür tiefe=6

Gemessen wird ohne Unterteilung (Subsurf aus), mit Pose und allen Formen:
  Haut     Ein Kleidungspunkt liegt unter der Haut, wenn er hinter der nächsten Körperfläche liegt (gegen ihre Normale,
           höchstens 3 cm tief).
  Schnitte Flächen zweier Stücke, die sich schneiden (BVH-Überlappung) – hängt nicht von der Schicht-Wahl ab.
  Schicht  Ein Punkt eines inneren Stücks sticht durch ein äußeres, wenn ein Strahl von ihm zur Haut hin das äußere Stück
           trifft (höchstens 1,5 cm) – dann liegt das äußere Stück zwischen ihm und der Haut.
"""
import json
import os
import sys

import bpy
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from daz_gemeinsam import (SCHICHT_FAKTOR, _ausgewertet_punkte, _gruppe_lesen, aktiv, argumente,  # noqa: E402
                           ctrlmd_reparieren, fusspose_anwenden, importer, kleidung_netz, log, pfad_in_bibliothek)

SETTINGS, API, _M = importer()
GESICHT = ("Eyes", "Mouth", "Eyelashes", "Tear", "Eyebrows")


def baum_von(ob):
    pts = _ausgewertet_punkte(ob)
    return pts, BVHTree.FromPolygons(pts, [tuple(p.vertices) for p in ob.data.polygons])


TIEFE = 0.03


def unter_haut(pts, haut, versteckt=frozenset()):
    """Tiefen aller Durchstiche und der sichtbaren (Fläche nicht von der Haut-Maske ausgeblendet)."""
    tiefen, sichtbar = [], []
    for p in pts:
        ort, normale, i, abstand = haut.find_nearest(p, TIEFE)
        if ort is not None and (p - ort).dot(normale) < 0:
            tiefen.append(abstand * 1000)
            if i not in versteckt:
                sichtbar.append(abstand * 1000)
    return tiefen, sichtbar


def durch_stueck(pts, haut, aussen):
    tiefen = []
    for p in pts:
        ort, normale, _i, abstand = haut.find_nearest(p, 0.05)
        if ort is None or abstand < 1e-5:
            continue
        richtung = (ort - p).normalized()  # zur Haut hin
        treffer = aussen.ray_cast(p + richtung * 1e-5, richtung, min(0.015, abstand))
        if treffer[0] is not None:
            tiefen.append(treffer[3] * 1000)
    return tiefen


def zusammen(tiefen, n):
    tiefen = sorted(tiefen)
    return {"punkte": len(tiefen), "anteil_prozent": round(100 * len(tiefen) / max(1, n), 2),
            "tiefster_mm": round(tiefen[-1], 1) if tiefen else 0.0,
            "p95_mm": round(tiefen[int(0.95 * (len(tiefen) - 1))], 1) if tiefen else 0.0}


def main():
    args = argumente()
    ausgabe = args[0]
    opt = dict(a.split("=", 1) for a in args[1:] if "=" in a)
    global TIEFE
    TIEFE = float(opt.get("tiefe", 3)) / 100
    rig = next((o for o in bpy.data.objects if o.type == "ARMATURE" and "ki_studio_koerper" in o), None) or next(
        o for o in bpy.data.objects if o.type == "ARMATURE")
    body = bpy.data.objects.get(rig.get("ki_studio_koerper", "")) or max(
        (o for o in bpy.data.objects if o.type == "MESH" and o.parent == rig), key=lambda o: len(o.data.vertices))
    stuecke = [o for o in bpy.data.objects if o.type == "MESH" and o != body and o.data.polygons
               and not o.get("ki_kollision") and not any(g in o.name for g in GESICHT)
               and any(m.type == "ARMATURE" for m in o.modifiers)]
    ergebnis = {"figur": os.path.basename(bpy.data.filepath), "pose": opt.get("pose", "stehend"), "messungen": [],
                "tiefe_cm": TIEFE * 100}
    if opt.get("ctrlmd") == "reparieren":
        ergebnis["ctrlmd"] = ctrlmd_reparieren(rig)
        log("CTRLMD im Speicher repariert:", ergebnis["ctrlmd"])
    API.update_drivers(rig)
    if opt.get("pose"):
        p = pfad_in_bibliothek(opt["pose"])
        aktiv(rig)
        log("Pose", bpy.ops.daz.import_pose(directory=os.path.dirname(p), files=[{"name": os.path.basename(p)}]))
        try:
            fusspose_anwenden(rig, json.loads(rig.get("ki_fusspose") or "null") or {})
        except ValueError:
            pass
    bpy.context.view_layer.update()
    for ob in [rig] + stuecke + [body]:
        API.update_drivers(ob)
    bpy.context.view_layer.update()
    versteckt = frozenset()
    if opt.get("netz") == "1":  # Stufe B und C wie beim Rendern (nach der Pose)
        ergebnis["netz"] = kleidung_netz(rig, body, maske=opt.get("maske", "1") != "0", log=log)
        weg = _gruppe_lesen(body, "KI verdeckt") if opt.get("maske", "1") != "0" else set()
        versteckt = frozenset(p.index for p in body.data.polygons if weg.intersection(p.vertices))
        ergebnis["haut_ausgeblendet_flaechen"] = len(versteckt)
    ergebnis["formwerte"] = {o.name: {k.name: round(k.value, 3) for k in o.data.shape_keys.key_blocks
                                      if "thigh_z90" in k.name and k.value > 0.001}
                             for o in stuecke + [body] if o.data.shape_keys}

    for wahl in [w for w in opt.get("schicht", "").split(";") if ":" in w]:  # „Name:2“ – Schicht nur zum Vergleich
        name, n = wahl.rsplit(":", 1)
        for o in stuecke:
            if o.name.startswith(name):
                o["ki_schicht"] = int(n)
    abstaende = [float(a) for a in opt["abstand"].split(",")] if opt.get("abstand") else [None]
    _pb, haut = baum_von(body)
    for abstand in abstaende:
        if abstand is not None:
            for o in stuecke:
                k = o.data.shape_keys.key_blocks.get("KI Abstand") if o.data.shape_keys else None
                if k and o.get("ki_abstand_je_1"):
                    k.value = min(3.0, SCHICHT_FAKTOR[int(o["ki_schicht"])] * abstand / float(o["ki_abstand_je_1"]))
            bpy.context.view_layer.update()
        punkte = {o.name: _ausgewertet_punkte(o) for o in stuecke}
        messung = {"abstand_mm": abstand, "haut": {}, "schichten": {}}
        for o in stuecke:
            alle, sichtbar = unter_haut(punkte[o.name], haut, versteckt)
            messung["haut"][o.name] = {"schicht": o.get("ki_schicht"), **zusammen(alle, len(punkte[o.name])),
                                       "sichtbar": zusammen(sichtbar, len(punkte[o.name]))}
        # jedes Paar in beide Richtungen: „A → B“ = Punkte von A, die B zwischen sich und der Haut haben
        baeume = {o.name: BVHTree.FromPolygons(punkte[o.name], [tuple(p.vertices) for p in o.data.polygons])
                  for o in stuecke}
        for innen in stuecke:
            for aussen in stuecke:
                if innen == aussen:
                    continue
                si, sa = innen.get("ki_schicht"), aussen.get("ki_schicht")
                t = durch_stueck(punkte[innen.name], haut, baeume[aussen.name])
                if t:  # mit Schicht: „sticht durch“ nur, wenn das innere Stück außen über dem äußeren liegt
                    art = "" if si is None or sa is None else " (sticht durch)" if si < sa else \
                        " (gleiche Schicht)" if si == sa else " (liegt richtig drüber)"
                    messung["schichten"]["%s → %s%s" % (innen.name, aussen.name, art)] = \
                        zusammen(t, len(punkte[innen.name]))
        # Schnitte: Flächenpaare zweier Stücke, die sich wirklich schneiden (unabhängig von der Schicht-Wahl) – je Paar
        # der Anteil der Flächen des kleineren Stücks, die an einem Schnitt beteiligt sind
        messung["schnitte"] = {}
        for i, a in enumerate(stuecke):
            for b in stuecke[i + 1:]:
                paare = baeume[a.name].overlap(baeume[b.name])
                if paare:
                    fa, fb = {p[0] for p in paare}, {p[1] for p in paare}
                    klein, f = (a, fa) if len(a.data.polygons) <= len(b.data.polygons) else (b, fb)
                    messung["schnitte"]["%s × %s" % (a.name, b.name)] = {
                        "flaechenpaare": len(paare), "anteil_prozent": round(100 * len(f) / len(klein.data.polygons), 2)}
        ergebnis["messungen"].append(messung)
        log("Abstand", abstand, json.dumps(messung, ensure_ascii=False))
    with open(ausgabe, "w", encoding="utf-8") as fh:
        json.dump(ergebnis, fh, ensure_ascii=False, indent=1)
    log("Gespeichert:", ausgabe)


main()
