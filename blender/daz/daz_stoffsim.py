"""Stoffsimulation (Blender Cloth) für dForce-Kleidung – Pilot 26.11.2026.

Warum: Ohne Simulation folgt Kleidung nur dem Skelett (und dem Kleidungs-Netz in daz_gemeinsam). Weite Ärmel (Angie
Top, XF Sunshine) stecken dann bei stark angewinkelten Armen im Unterarm. In DAZ Studio löst das dForce: die Figur fährt
von der Ruhehaltung in die Pose, der Stoff fällt dabei mit dem Körper als Hindernis.

Hier dasselbe mit Blender Cloth – nur beim finalen Render (aufnahmen_rendern mit "stoffsim": true) und nur für Stücke,
die der Hersteller als dForce-Kleidung angelegt hat (dForce-Modifikator in der .duf). Ablauf:
  1. dForce-Werte aus der .duf lesen (Steifigkeit, Dichte, Reibung, Abstand) und die Einfluss-Karte aus der .dsf
     (1 = frei simuliert, 0 = folgt der Haut; wird zur Halte-Gruppe 1 − Einfluss).
  2. Die Pose merken, die Figur in BILDER Bildern von der Ruhehaltung in die Pose fahren, RUHE Bilder halten.
  3. Cloth hinter dem Skelett-Modifikator, Körper (und Kleidung darunter) als Kollision – unsichtbare Kopien ohne Maske.
  4. Bild für Bild rechnen, das Ergebnis im letzten Bild „einfrieren“ (Netz ersetzt, ohne Skelett und Cloth), die
     Pose exakt wiederherstellen und alles Hilfszeug löschen. Das Kleidungs-Netz (Shrinkwrap) bleibt dahinter als
     Sicherheitsnetz, Unterteilung danach wie vorher.
Rückfall: Jeder Fehler lässt das Stück, wie es war (normales Kleidungs-Netz). Nichts wird in der Figur gespeichert.

Rein Python (ohne Blender):  python3 daz_stoffsim.py "<Kleidungs-.duf>"   → dForce-Werte als JSON (oder null)
"""
import gzip
import json
import os
import sys
import time
from urllib.parse import unquote

INHALT = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Inhalte")
BILDER = 30  # Bilder von der Ruhehaltung in die Pose
RUHE = 10  # danach so viele Bilder stillhalten, damit der Stoff sich setzt
QUALITAET = 8  # Cloth-Schritte je Bild
KOLL_QUALITAET = 3
SELBST = True  # Selbstkollision, wenn dForce sie vorsieht: Falten bleiben, Saum ruhig (Angie: +9 s, 26.11.)
# Live-Vorschau (08.12.2026): eine grobe Fassung für die schnelle Antwort – weniger Bilder, weniger Schritte, ohne
# Selbstkollision. Das Studio zeigt sie sofort und lässt danach die volle Rechnung nachkommen.
SCHNELL = {"bilder": 12, "ruhe": 3, "qualitaet": 4, "koll": 2, "selbst": False}
TYP_SIM = "studio/modifier/dynamic_simulation"
TYP_WERTE = "studio/simulation_settings/dynamic_simulation"
# Von-Hand-Werte aus dem Studio (daz_stoff.SIM_GRENZEN) → dForce-Kanal (Runde 6, 26.11.2026)
VON_HAND = {"steif": "Bend Stiffness", "dichte": "Density", "dehnung": "Stretch Stiffness", "reibung": "Friction"}
WERTE = ("Friction", "Collision Offset", "Stretch Stiffness", "Shear Stiffness", "Bend Stiffness",
         "Buckling Stiffness", "Density", "Damping", "Self Collide", "Dynamics Strength")


def log(*t):
    print("[stoffsim]", *t, flush=True)


# --- dForce-Daten lesen (ohne bpy) -------------------------------------------------------------------------------

def _laden(pfad):
    with open(pfad, "rb") as fh:
        roh = fh.read()
    if roh[:2] == b"\x1f\x8b":
        roh = gzip.decompress(roh)
    return json.loads(roh.decode("utf-8-sig"))


def _bibliothek(url):
    """'/data/A%20B/x.dsf#id' → (Pfad, id)."""
    datei, _, anker = url.partition("#")
    return os.path.join(INHALT, unquote(datei).lstrip("/")), unquote(anker)


def dforce_daten(rel):
    """dForce-Daten einer Kleidungs-.duf: {"werte": {Name: Mittel über die Flächen}, "flaechen": [Namen],
    "einfluss": [Gewicht je Punkt] oder None, "punkte": Anzahl} – None, wenn das Stück kein dForce-Stück ist."""
    pfad = rel if os.path.isabs(rel) else os.path.join(INHALT, rel)
    try:
        d = _laden(pfad)
    except (OSError, ValueError):
        return None
    sim_url, flaechen = None, {}
    biblio = {m.get("id"): m for m in d.get("modifier_library", [])}
    for m in d.get("scene", {}).get("modifiers", []):
        typen = [e.get("type") for e in m.get("extra", [])]
        if TYP_SIM in typen:
            sim_url = m.get("url")
        if TYP_WERTE in typen:
            quelle = biblio.get(m.get("url", "").lstrip("#")) or m
            werte = {}
            for e in quelle.get("extra", []):
                for c in e.get("channels", []) if e.get("type") == "studio_modifier_channels" else []:
                    k = c.get("channel", {})
                    if k.get("id") in WERTE:
                        werte[k["id"]] = k.get("current_value", k.get("value"))
            if werte:
                flaechen[m.get("name") or m.get("id")] = werte
    if not sim_url:
        return None
    mittel = {}
    for name in WERTE:
        zahlen = [w[name] for w in flaechen.values() if isinstance(w.get(name), (int, float))]
        if zahlen:
            mittel[name] = sum(zahlen) / len(zahlen)
    einfluss, punkte = None, None
    try:
        dsf, anker = _bibliothek(sim_url)
        for m in _laden(dsf).get("modifier_library", []):
            if m.get("id") == anker:
                for e in m.get("extra", []):
                    karte = e.get("influence_weights")
                    if karte:
                        punkte = int(karte.get("count") or e.get("vertex_count") or 0)
                        einfluss = [0.0] * punkte
                        for i, w in karte.get("values", []):
                            if 0 <= i < punkte:
                                einfluss[i] = float(w)
    except (OSError, ValueError, KeyError, TypeError):
        einfluss = None
    return {"werte": mittel, "flaechen": [n.replace("DZ__SPS_", "") for n in flaechen], "einfluss": einfluss,
            "punkte": punkte}


def cloth_werte(w):
    """dForce → Blender Cloth (Faustregeln, an Blenders Vorlagen geeicht: Baumwolle = Masse 0,3, Zug 15, Biegen 0,5;
    Jeans = 1 / 40 / 10; Seide = 0,15 / 5 / 0,05). dForce: Dichte in g/m² (Baumwolle ~180), Steifigkeiten 0…1."""
    dichte = float(w.get("Density", 180))
    zug = float(w.get("Stretch Stiffness", 0.8))
    scher = float(w.get("Shear Stiffness", 0.2))
    biege = float(w.get("Bend Stiffness", 0.5))
    knick = float(w.get("Buckling Stiffness", 0.05))
    return {
        "mass": max(0.05, 0.3 * dichte / 180.0),
        "tension_stiffness": 5 + 40 * zug,
        "compression_stiffness": 5 + 40 * zug,
        "shear_stiffness": 2 + 20 * scher,
        # Biegen: dForce rechnet Biegen und Knicken getrennt; hier zusammen, quadratisch (Angie 0,5 → 2,6). Gemessen
        # 26.11.: ein Viertel davon (0,65) ließ den Saum wellig zerknittern, ×4 hält Falten und Saum ruhig
        "bending_stiffness": 0.2 + 8.0 * biege ** 2 + 8.0 * knick,
        "air_damping": 1.0 + 5 * float(w.get("Damping", 0.1)),
        # Abstand in cm (DAZ) → m; nie unter 3 mm, sonst rutscht der Stoff bei schneller Bewegung durch
        "abstand": max(0.003, float(w.get("Collision Offset", 0.2)) / 100.0),
        "reibung": 5.0 + 20.0 * float(w.get("Friction", 0.4)),
        "selbst": bool(w.get("Self Collide", False)),
    }


# --- in Blender ---------------------------------------------------------------------------------------------------

WEIT_AB = 0.0  # 26.11.: auch eng anliegende dForce-Stücke simulieren (Hendrik: „dürfen mit rein“); vorher 0.15 = so viel Anteil der Punkte muss in Ruhehaltung > 2,5 cm von der Haut liegen („weites Stück“)


def weite(ob):
    """Anteil der Punkte, die in Ruhehaltung weiter als 2,5 cm von der Haut liegen – aus der Gruppe „KI Netz Ruhe“
    des Kleidungs-Netzes (dort Gewicht 0 bzw. nicht drin). None, wenn noch nicht gemessen."""
    g = ob.vertex_groups.get("KI Netz Ruhe")
    if g is None or not ob.data.vertices:
        return None
    gi = g.index
    nah = sum(1 for v in ob.data.vertices if any(e.group == gi and e.weight > 0.001 for e in v.groups))
    return 1.0 - nah / len(ob.data.vertices)

def _pose_merken(rig):
    return {b.name: (b.location.copy(), b.rotation_quaternion.copy(), b.rotation_euler.copy(),
                     b.rotation_axis_angle[:], b.scale.copy()) for b in rig.pose.bones}


def _pose_setzen(rig, pose):
    for b in rig.pose.bones:
        if b.name in pose:
            loc, quat, eul, aa, sc = pose[b.name]
            b.location, b.rotation_quaternion, b.rotation_euler, b.scale = loc, quat, eul, sc
            b.rotation_axis_angle = aa


def _rot_pfad(b):
    return {"QUATERNION": "rotation_quaternion", "AXIS_ANGLE": "rotation_axis_angle"}.get(b.rotation_mode,
                                                                                           "rotation_euler")


def _fahrt_anlegen(rig, pose, start, ende, halten):
    """Keyframes: start = Ruhehaltung, ende und halten = Pose. Gibt die Aktion zurück (zum Löschen)."""
    import bpy
    getrieben = set()
    if rig.animation_data:
        getrieben = {(f.data_path, f.array_index) for f in rig.animation_data.drivers}
    alt = rig.animation_data.action if rig.animation_data else None
    rig.animation_data_create()
    aktion = bpy.data.actions.new("KI Stoffsim Fahrt")
    rig.animation_data.action = aktion

    def keys(frame):
        for b in rig.pose.bones:
            for pfad in ("location", _rot_pfad(b), "scale"):
                voll = 'pose.bones["%s"].%s' % (b.name, pfad)
                n = 4 if pfad in ("rotation_quaternion", "rotation_axis_angle") else 3
                for i in range(n):
                    if (voll, i) not in getrieben:
                        b.keyframe_insert(pfad, index=i, frame=frame, group=b.name)

    for b in rig.pose.bones:  # Ruhehaltung
        b.location = (0, 0, 0)
        b.rotation_quaternion = (1, 0, 0, 0)
        b.rotation_euler = (0, 0, 0)
        b.rotation_axis_angle = (0, 0, 1, 0)
        b.scale = (1, 1, 1)
    keys(start)
    _pose_setzen(rig, pose)
    keys(ende)
    keys(halten)
    # sanft anfahren und abbremsen (Bézier ist Standard) – nichts weiter nötig
    return aktion, alt


def _kollisions_kopie(ob, rig, dicke):
    """Unsichtbare Kopie nur mit dem Skelett (gleiches Netz, also gleiche Formen/Korrekturen), als Hindernis."""
    import bpy
    kopie = ob.copy()  # teilt ob.data
    kopie.name = ("KI Stoffsim Kollision " + ob.name)[:63]
    for c in ob.users_collection:
        c.objects.link(kopie)
    for k in list(kopie.keys()):
        del kopie[k]
    kopie["ki_stoffsim_hilfe"] = True
    for m in list(kopie.modifiers):
        if not (m.type == "ARMATURE" and m.object == rig):
            kopie.modifiers.remove(m)
    kopie.modifiers.new("KI Stoffsim Kollision", "COLLISION")
    cs = kopie.collision
    cs.thickness_outer = dicke
    cs.thickness_inner = 0.02
    cs.cloth_friction = 5.0
    cs.damping = 0.1
    kopie.hide_render = True
    return kopie


def _einfrieren(ob, sim_mod):
    """Ergebnis bis einschließlich Cloth als festes Netz übernehmen; Skelett und Cloth weg, der Rest (Netz-Shrinkwraps,
    Unterteilung) bleibt dahinter. Formen (Shape Keys) gehen dabei verloren – sie stecken schon im Ergebnis."""
    import bpy
    liste = list(ob.modifiers)
    stelle = liste.index(sim_mod)
    danach = [(m, m.show_viewport) for m in liste[stelle + 1:]]
    for m, _s in danach:
        m.show_viewport = False
    bpy.context.view_layer.update()
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    em = ev.to_mesh()
    punkte = [v.co.copy() for v in em.vertices]
    ev.to_mesh_clear()
    alt = ob.data
    if len(punkte) != len(alt.vertices):
        raise RuntimeError("Punktzahl geändert")
    # Kopie des Original-Netzes (Materialien, UV, Gruppen bleiben genau so), ohne Formen, mit den neuen Punkten
    me = alt.copy()
    me.name = alt.name + " (Stoffsim)"
    ob.data = me
    if me.shape_keys:
        ob.shape_key_clear()
    for v, p in zip(me.vertices, punkte):
        v.co = p
    me.update()
    for m, s in danach:
        m.show_viewport = s
    for m in liste[:stelle + 1]:
        if m.type in ("ARMATURE", "CLOTH", "CORRECTIVE_SMOOTH"):
            ob.modifiers.remove(m)
    for m in [m for m in ob.modifiers if m.name.startswith("KI Glätten")]:
        ob.modifiers.remove(m)  # dahinter: würde gegen die eingefrorene Form glätten
    ob["ki_stoffsim"] = True


def stoffsim(rig, body, sichtbar=None, bilder=BILDER, ruhe=RUHE, nur=None, netz_danach=True, log=log, werte=None,
             qualitaet=QUALITAET, koll=KOLL_QUALITAET, selbst=SELBST):
    """Cloth für die sichtbaren dForce-Stücke an der Figur. Gibt einen Bericht (dict) zurück.
    nur = Liste von .duf-Pfaden (sonst alle dForce-Stücke); netz_danach = Kleidungs-Netz-Shrinkwraps behalten.
    werte = {Stück-.duf: {"steif", "dichte", "dehnung", "reibung"}} von Hand statt Herstellerwerte; ohne Angabe die
    Werte aus dem Stoff-Rezept der Figur (rezept["stoff"][stück]["sim"], Kleiderschrank)."""
    import bpy
    if werte is None:
        try:
            werte = {r: w["sim"] for r, w in (json.loads(rig.get("ki_studio_rezept") or "{}").get("stoff") or {}).items()
                     if isinstance(w, dict) and isinstance(w.get("sim"), dict)}
        except (ValueError, AttributeError):
            werte = {}
    t0 = time.time()
    szene = bpy.context.scene
    sichtbar = sichtbar or (lambda o: not o.hide_render)
    bericht = {"stuecke": [], "sekunden": 0.0, "bilder": bilder + ruhe}
    kandidaten = []
    # ältere Figuren ohne Markierung ki_kleidung: Stücke über das Rezept finden (wie daz_stoff.stueck_objekte)
    zuordnung = {}
    try:
        from daz_stoff import stueck_objekte
        for r in json.loads(rig.get("ki_studio_rezept") or "{}").get("kleidung", []):
            for o in stueck_objekte(r):
                zuordnung.setdefault(o.name, r)
    except (ImportError, ValueError):
        pass
    for ob in szene.objects:
        rel = ob.get("ki_kleidung") or zuordnung.get(ob.name)
        if ob.type != "MESH" or not rel or (nur and rel not in nur) or not sichtbar(ob):
            continue
        if ob.parent and ob.parent.type == "MESH":
            continue
        if not any(m.type == "ARMATURE" and m.object == rig for m in ob.modifiers):
            continue
        daten = dforce_daten(rel)
        if daten is None:
            if not nur:
                continue
            # ausdrücklich gewählt, aber ohne dForce (z. B. XF Sunshine Top): Baumwoll-Werte, ohne Einfluss-Karte
            daten = {"werte": {}, "flaechen": [], "einfluss": None, "punkte": None, "ohne_dforce": True}
        hand = {k: v for k, v in (werte.get(rel) or {}).items() if k in VON_HAND and isinstance(v, (int, float))}
        if hand:
            daten = dict(daten, werte=dict(daten["werte"], **{VON_HAND[k]: float(v) for k, v in hand.items()}))
            log("%s: von Hand geändert: %s" % (ob.name, ", ".join("%s %s" % (k, v) for k, v in hand.items())))
        weit = weite(ob)
        if not nur and weit is not None and weit < WEIT_AB:
            log("%s: dForce, aber eng anliegend (%.0f %% weit) – bleibt beim Kleidungs-Netz" % (ob.name, weit * 100))
            continue
        if daten["punkte"] and daten["punkte"] != len(ob.data.vertices):
            log("%s: Einfluss-Karte passt nicht (%s statt %d Punkte) – ohne Karte" % (ob.name, daten["punkte"],
                                                                                     len(ob.data.vertices)))
            daten["einfluss"] = None
        daten["weite"] = None if weit is None else round(weit, 3)
        kandidaten.append((ob, rel, daten))
    if not kandidaten:
        log("keine dForce-Kleidung sichtbar – nichts zu simulieren")
        return bericht

    pose = _pose_merken(rig)
    frame_alt = szene.frame_current
    start, ende = 1, 1 + bilder
    halten = ende + ruhe
    hilfe, aktion, alt_aktion = [], None, None
    sim_mods = []
    try:
        # Hindernisse: Körper und alle sichtbare Kleidung, die nicht simuliert wird (Schicht darunter oder gleich)
        sim_obs = {k[0] for k in kandidaten}
        hilfe.append(_kollisions_kopie(body, rig, 0.002))
        for o in szene.objects:
            if (o.type == "MESH" and (o.get("ki_kleidung") or o.name in zuordnung) and o not in sim_obs
                    and sichtbar(o)
                    and not (o.parent and o.parent.type == "MESH")
                    and any(m.type == "ARMATURE" and m.object == rig for m in o.modifiers)):
                hilfe.append(_kollisions_kopie(o, rig, 0.0015))
        aktion, alt_aktion = _fahrt_anlegen(rig, pose, start, ende, halten)

        for ob, rel, daten in kandidaten:
            cw = cloth_werte(daten["werte"])
            arm = [i for i, m in enumerate(ob.modifiers) if m.type == "ARMATURE" and m.object == rig][-1]
            # Glätten vor dem Netz stört die Simulation (es zöge den Stoff zur Ruheform) – aus, solange simuliert wird
            for m in ob.modifiers:
                if m.type == "CORRECTIVE_SMOOTH" and m.name.startswith("KI Glätten"):
                    m.show_viewport = m.show_render = False
                if m.name.startswith("KI Netz") and not netz_danach:
                    m.show_viewport = m.show_render = False
            sim = ob.modifiers.new("KI Stoffsim", "CLOTH")
            with bpy.context.temp_override(object=ob, active_object=ob):
                bpy.ops.object.modifier_move_to_index(modifier=sim.name, index=arm + 1)
            s = sim.settings
            s.quality = qualitaet
            s.mass = cw["mass"]
            s.tension_stiffness = s.compression_stiffness = cw["tension_stiffness"]
            s.shear_stiffness = cw["shear_stiffness"]
            s.bending_stiffness = cw["bending_stiffness"]
            s.air_damping = cw["air_damping"]
            s.use_dynamic_mesh = False
            halt = {}
            if daten["einfluss"]:
                halt = {i: 1.0 - w for i, w in enumerate(daten["einfluss"]) if w < 0.999}
            else:
                # ohne passende Einfluss-Karte: was in Ruhehaltung eng an der Haut liegt (Bund, Schultern) hält,
                # sonst rutschte das Stück herunter
                gr = ob.vertex_groups.get("KI Netz Ruhe")
                if gr is not None:
                    gi = gr.index
                    halt = {v.index: e.weight for v in ob.data.vertices for e in v.groups
                            if e.group == gi and e.weight > 0.5}
            if halt:
                g = ob.vertex_groups.get("KI Stoffsim Halt") or ob.vertex_groups.new(name="KI Stoffsim Halt")
                stufen = {}
                for i, w in halt.items():
                    stufen.setdefault(round(w, 2), []).append(i)
                for w, idx in stufen.items():
                    g.add(idx, w, "REPLACE")
                if halt:
                    s.vertex_group_mass = g.name
                    s.pin_stiffness = 1.0
            c = sim.collision_settings
            c.collision_quality = koll
            c.distance_min = cw["abstand"]
            c.use_self_collision = selbst and cw["selbst"]
            c.self_distance_min = 0.002
            c.friction = cw["reibung"]
            sim.point_cache.frame_start = start
            sim.point_cache.frame_end = halten
            sim_mods.append((ob, sim))
            bericht["stuecke"].append({"objekt": ob.name, "datei": rel, "flaechen": daten["flaechen"], "weite": daten["weite"],
                                       "dforce": daten["werte"], "cloth": cw,
                                       "halt_punkte": sum(1 for w in (daten["einfluss"] or []) if w < 0.999)})
            log("%s: Masse %.2f, Zug %.0f, Scher %.0f, Biegen %.2f, Abstand %.1f mm" % (
                ob.name, cw["mass"], cw["tension_stiffness"], cw["shear_stiffness"], cw["bending_stiffness"],
                cw["abstand"] * 1000))

        t_sim = time.time()
        for f in range(start, halten + 1):
            szene.frame_set(f)
            if f % 10 == 0:
                log("Bild %d/%d (%.0f s)" % (f, halten, time.time() - t_sim))
        bericht["sim_sekunden"] = round(time.time() - t_sim, 1)
        for ob, sim in sim_mods:
            _einfrieren(ob, sim)
        bericht["ok"] = True
    except Exception as fehler:  # noqa: BLE001 – Rückfall: das Stück bleibt wie vorher (Kleidungs-Netz)
        log("Fehler, Rückfall auf das Kleidungs-Netz:", repr(fehler))
        bericht["fehler"] = repr(fehler)
        for ob, sim in sim_mods:
            if ob.modifiers.get(sim.name) is not None:
                ob.modifiers.remove(sim)
    finally:
        for ob, _rel, _d in kandidaten:
            for m in ob.modifiers:
                if m.name.startswith(("KI Glätten", "KI Netz")):
                    m.show_viewport = m.show_render = True
        if rig.animation_data is not None:
            rig.animation_data.action = alt_aktion
        if aktion is not None:
            bpy.data.actions.remove(aktion)
        _pose_setzen(rig, pose)
        for o in hilfe:
            bpy.data.objects.remove(o, do_unlink=True)
        szene.frame_set(frame_alt)
        bpy.context.view_layer.update()
    bericht["sekunden"] = round(time.time() - t0, 1)
    log("fertig in %.1f s: %s" % (bericht["sekunden"], ", ".join(s["objekt"] for s in bericht["stuecke"])))
    return bericht


# --- Ergebnis zwischenspeichern und in einer Live-Sitzung wieder auflegen (Runde 6, 26.11.2026) --------------------

SIM_MODIFIER = ("ARMATURE", "CORRECTIVE_SMOOTH")


def netz_speichern(pfad, log=log):
    """Nach stoffsim(): die eingefrorenen Punkte jedes simulierten Stücks (ob["ki_stoffsim"]) in eine .npz – Name des
    Objekts → Punkte (n×3). Gibt die Namen zurück."""
    import bpy
    import numpy as np
    namen, daten = [], {}
    for ob in bpy.context.scene.objects:
        if ob.type == "MESH" and ob.get("ki_stoffsim"):
            n = len(ob.data.vertices)
            feld = np.empty(n * 3, dtype=np.float32)
            ob.data.vertices.foreach_get("co", feld)
            daten[ob.name] = feld.reshape(n, 3)
            namen.append(ob.name)
    tmp = pfad + ".tmp.npz"
    np.savez(tmp, **daten)
    os.replace(tmp, pfad)
    log("Ergebnis gespeichert: %d Stück(e), %s" % (len(namen), pfad))
    return namen


def netz_anwenden(pfad, log=log):
    """Live-Sitzung: das gespeicherte Ergebnis auflegen – Kopie des Original-Netzes mit den Punkten der Simulation,
    Skelett und Glätten ausgeschaltet (nicht gelöscht: netz_zuruecksetzen stellt alles wieder her)."""
    import bpy
    import numpy as np
    geladen = np.load(pfad)
    namen = []
    for name in geladen.files:
        ob = bpy.data.objects.get(name)
        punkte = geladen[name]
        if ob is None or ob.type != "MESH" or ob.get("ki_stoffsim_alt") or len(ob.data.vertices) != len(punkte):
            log("%s: passt nicht – übersprungen" % name)
            continue
        alt = ob.data
        alt.use_fake_user = True
        me = alt.copy()
        me.name = alt.name + " (Stoffsim live)"
        if me.shape_keys:
            ob.data = me
            ob.shape_key_clear()
        me.vertices.foreach_set("co", punkte.astype(np.float32).reshape(-1))
        me.update()
        ob.data = me
        aus = [m.name for m in ob.modifiers if (m.type in SIM_MODIFIER or m.name.startswith("KI Glätten"))
               and (m.show_viewport or m.show_render)]
        for m in aus:
            ob.modifiers[m].show_viewport = ob.modifiers[m].show_render = False
        ob["ki_stoffsim_alt"] = alt.name
        ob["ki_stoffsim_aus"] = json.dumps(aus)
        namen.append(name)
    bpy.context.view_layer.update()
    log("Ergebnis aufgelegt: %s" % ", ".join(namen))
    return namen


def netz_zuruecksetzen(log=log):
    """Das Gegenstück zu netz_anwenden: Original-Netz und ausgeschaltete Modifikatoren zurück."""
    import bpy
    for ob in bpy.context.scene.objects:
        alt = ob.get("ki_stoffsim_alt")
        if not alt:
            continue
        me = ob.data
        if bpy.data.meshes.get(alt) is not None:
            ob.data = bpy.data.meshes[alt]
        for m in json.loads(ob.get("ki_stoffsim_aus") or "[]"):
            if ob.modifiers.get(m) is not None:
                ob.modifiers[m].show_viewport = ob.modifiers[m].show_render = True
        del ob["ki_stoffsim_alt"]
        del ob["ki_stoffsim_aus"]
        if me.users == 0:
            bpy.data.meshes.remove(me)
    bpy.context.view_layer.update()
    log("Ergebnis abgenommen")


if __name__ == "__main__" and "bpy" not in sys.modules:
    for rel in sys.argv[1:]:
        d = dforce_daten(rel)
        if d:
            d["einfluss"] = None if d["einfluss"] is None else "%d Punkte" % len(d["einfluss"])
            d["cloth"] = cloth_werte(d["werte"])
        print(json.dumps(d, ensure_ascii=False, indent=1))
