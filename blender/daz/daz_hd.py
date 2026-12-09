"""DAZ-HD-Morph (.dhdm) ohne DAZ Studio auf eine fertige Figur legen – als Multires-Modifikator.

Aufruf (nur Prozessor):
  OCIO=~/ki-studio/kleidung3d/ocio/config.ocio blender --background --threads 8 figur.blend \
      --python ~/ki-studio/blender/daz/daz_hd.py -- ausgabe.blend "hd=<rel. Pfad zur HD-.dsf>" \
      [stufe=4] [staerke=1.0] [pruefen=1]

Was passiert:
  1. Die .dhdm-Datei wird direkt gelesen (Format nach dem GPL-Werkzeug „dhdm“ von Eelco Dolstra,
     github.com/edolstra/dhdm – hier neu in Python geschrieben, es wird nichts Fremdes ausgeführt).
  2. Das Grundnetz wird wie in DAZ (Catmull-Clark, gleiche Reihenfolge wie OpenSubdiv) unterteilt, auf jeder
     Stufe kommen die HD-Verschiebungen dazu.
  3. Der Körper bekommt statt „Subsurf“ einen „Multires“-Modifikator (hinter dem Skelett), der genau diese
     Feinform trägt. Posen, Formen und Gelenkkorrekturen laufen weiter wie vorher.

Im Bildfenster bleibt Multires auf Stufe 0 (schnell), gerendert wird mit der vollen Stufe.
Die DAZ-Inhalte sind Hendriks Käufe: Ergebnis nie hochladen, nie ins Git.
"""
import os
import struct
import sys
import time

import bpy
import numpy as np
from mathutils import kdtree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from daz_gemeinsam import aktiv, argumente, duf_laden, log, pfad_in_bibliothek  # noqa: E402


# ---------------------------------------------------------------- .dhdm lesen
def dhdm_lesen(pfad):
    """Liefert je Stufe ein dict mit flaeche, teil (Unterfläche), ecke (0–3) und xyz (Verschiebung in cm)."""
    with open(pfad, "rb") as fh:
        roh = fh.read()
    magie1, stufen, magie2, stufen2 = struct.unpack_from("<IIII", roh, 0)
    if magie1 != 0xD0D0D0D0 or magie2 != 0x3F800000 or stufen != stufen2:
        raise RuntimeError("keine gültige .dhdm-Datei: " + pfad)
    pos, ergebnis = 16, []
    kurz = np.dtype([("x", "<f4"), ("b1", "u1"), ("b2", "u1"), ("y", "<f4"), ("z", "<f4")])
    lang = np.dtype([("x", "<f4"), ("b1", "u1"), ("b2", "u1"), ("b3", "u1"), ("b4", "u1"), ("y", "<f4"), ("z", "<f4")])
    for stufe in range(1, stufen + 1):
        flaechen, nummer, anzahl, groesse = struct.unpack_from("<IIII", roh, pos)
        pos += 16
        if nummer != stufe:
            raise RuntimeError("falscher Stufenkopf in .dhdm")
        ende, typ = pos + groesse, (kurz if stufe < 4 else lang)
        teile, koepfe = [], []
        while pos < ende:
            fl, n = struct.unpack_from("<II", roh, pos)
            pos += 8
            teile.append(np.frombuffer(roh, typ, n, pos))
            koepfe.append((fl, n))
            pos += n * typ.itemsize
        alle = np.concatenate(teile) if teile else np.zeros(0, typ)
        if len(alle) != anzahl:
            raise RuntimeError("Anzahl der Verschiebungen passt nicht (Stufe %d)" % stufe)
        k = np.array(koepfe, dtype=np.int64).reshape(-1, 2)
        if stufe < 4:
            idx = alle["b1"].astype(np.uint32) << 8
            marke = alle["b2"]
        else:
            idx = (alle["b3"].astype(np.uint32) << 8) | alle["b2"]
            marke = alle["b4"]
        if len(alle) and not (marke == (stufe + 1) * 16).all():
            raise RuntimeError("unbekannte Kennung in .dhdm (Stufe %d)" % stufe)
        ergebnis.append({
            "flaechen": flaechen,
            "flaeche": np.repeat(k[:, 0], k[:, 1]),
            "teil": (idx >> (16 - stufe * 2)).astype(np.int64),
            "ecke": ((idx >> (14 - stufe * 2)) & 3).astype(np.int64),
            "xyz": np.stack([alle["x"], alle["y"], alle["z"]], axis=1).astype(np.float64),
        })
    return ergebnis


# ---------------------------------------------------------------- Catmull-Clark wie OpenSubdiv
def summe(idx, werte, n):
    return np.stack([np.bincount(idx, weights=werte[:, i], minlength=n) for i in range(3)], axis=1)


def unterteile(P, F):
    """Ein Catmull-Clark-Schritt für reine Vierecksnetze. Kind-Fläche 4*f+j liegt an Ecke j der Fläche f und
    hat ihre Punkte in der Reihenfolge von OpenSubdiv (Eckpunkt an Stelle j)."""
    V, nf = len(P), len(F)
    a, b = F.ravel(), np.roll(F, -1, axis=1).ravel()
    schluessel = np.minimum(a, b).astype(np.int64) * V + np.maximum(a, b)
    einzig, inv, wie_oft = np.unique(schluessel, return_inverse=True, return_counts=True)
    inv = inv.ravel()
    E = len(einzig)
    e0, e1 = einzig // V, einzig % V
    fk = inv.reshape(nf, 4)  # Kante j der Fläche (Ecke j → Ecke j+1)
    fp = P[F].mean(axis=1)
    fp4 = np.repeat(fp, 4, axis=0)
    mitte = (P[e0] + P[e1]) * 0.5
    rand = wie_oft == 1
    ep = np.where(rand[:, None], mitte, (mitte * 2 + summe(inv, fp4, E)) / 4)
    nfl = np.bincount(a, minlength=V)
    val = np.bincount(np.concatenate([e0, e1]), minlength=V)
    Q = summe(a, fp4, V)
    R = summe(e0, mitte, V) + summe(e1, mitte, V)
    n = np.maximum(val, 1)[:, None]
    vp = (Q / np.maximum(nfl, 1)[:, None] + 2 * R / n + (n - 3) * P) / n
    randmitte = np.where(rand[:, None], mitte, 0.0)
    RB = summe(e0, randmitte, V) + summe(e1, randmitte, V)
    randpunkt = (np.bincount(e0, weights=rand, minlength=V) + np.bincount(e1, weights=rand, minlength=V)) > 0
    vp = np.where(randpunkt[:, None], 0.5 * P + 0.25 * RB, vp)
    vp = np.where((val == 0)[:, None], P, vp)
    neu = np.concatenate([vp, ep, fp])
    K = np.empty((nf, 4, 4), dtype=np.int64)
    mittelpunkt = V + E + np.arange(nf)
    for j in range(4):
        K[:, j, j] = F[:, j]
        K[:, j, (j + 1) % 4] = V + fk[:, j]
        K[:, j, (j + 2) % 4] = mittelpunkt
        K[:, j, (j + 3) % 4] = V + fk[:, (j - 1) % 4]
    return neu, K.reshape(nf * 4, 4)


def rahmen(P, F):
    """Bezugssystem je Fläche und Ecke wie in DAZ: x zur vorigen Ecke, y = Flächennormale, z = −(Normale × x)."""
    v = P[F]
    z = np.cross(v[:, 1] - v[:, 0], v[:, 3] - v[:, 0])
    z /= np.linalg.norm(z, axis=1)[:, None]
    M = np.empty((len(F), 4, 3, 3))
    for i in range(4):
        x = v[:, (i - 1) % 4] - v[:, i]
        x /= np.linalg.norm(x, axis=1)[:, None]
        y = np.cross(z, x)
        y /= np.linalg.norm(y, axis=1)[:, None]
        M[:, i, :, 0], M[:, i, :, 1], M[:, i, :, 2] = x, z, -y
    return M


def hd_form(P0, F0, stufen, bis, skala, staerke=1.0, bericht=None):
    """Unterteilt bis Stufe „bis“; mit stufen=None ohne HD. Gibt Punkte und Flächen der letzten Stufe zurück."""
    P, F = P0.copy(), F0
    M = rahmen(P0, F0) if stufen else None
    for s in range(1, bis + 1):
        P, F = unterteile(P, F)
        if stufen and s <= len(stufen):
            d = stufen[s - 1]
            fl = d["flaeche"] * 4 ** s + d["teil"]
            punkt = F[fl, d["ecke"]]
            ecke0 = d["teil"] // 4 ** (s - 1)
            w = np.einsum("nij,nj->ni", M[d["flaeche"], ecke0], d["xyz"]) * (skala * staerke)
            dazu = summe(punkt, w, len(P))
            P += dazu
            if bericht is not None:
                lae = np.linalg.norm(dazu, axis=1) / skala * 10  # mm
                bericht.append((s, len(d["xyz"]), float(lae.mean()), float(np.percentile(lae, 99)), float(lae.max())))
    return P, F


# ---------------------------------------------------------------- Blender
def punkte(me):
    a = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", a)
    return a.reshape(-1, 3).astype(np.float64)


def ausgewertete_punkte(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    return punkte(ob.evaluated_get(dg).data)


def zuordnung(von, nach):
    """Für jeden Punkt in „nach“ die Nummer des gleichen Punkts in „von“.
    Schnell (08.12.2026, 14 s → ~3 s bei 6,4 Mio. Punkten): beide auf ein 10-µm-Raster gerundet und über das Raster
    gefunden (Zellnummer als eine Zahl, darum schnell sortierbar). Nur sichere Treffer zählen: näher als 1 µm, Zelle
    nur einmal belegt, kein anderer Punkt mit demselben Treffer. Der Rest (~1 %) wie früher über den KD-Baum, der
    aber nur die Punkte der Nachbarzellen eines 20-µm-Rasters enthält. Ergebnis wie beim KD-Baum über alles: der nächste
    Punkt und sein Abstand, solange er näher als 20 µm liegt (weiter weg bricht hauptteil ohnehin ab)."""
    raster, grob, rand = 1e-5, 2e-5, 2
    unten = np.minimum(von.min(axis=0), nach.min(axis=0))

    def schluessel(p, zelle):
        q = np.floor((p - unten) / zelle).astype(np.int64) + rand if zelle == grob else \
            np.round((p - unten) / zelle).astype(np.int64) + rand
        if q.max() >= (1 << 21) - rand:
            return None
        return (q[:, 0] << 42) | (q[:, 1] << 21) | q[:, 2]

    k_von, k_nach = schluessel(von, raster), schluessel(nach, raster)
    if k_von is None or k_nach is None:  # Figur größer als 20 m – kann nicht sein, sicherheitshalber alles einzeln
        sicher = np.zeros(len(nach), dtype=bool)
        nummer = np.full(len(nach), -1, dtype=np.int64)
        abstand = np.full(len(nach), np.inf)
    else:
        reihe = np.argsort(k_von)
        sortiert = k_von[reihe]
        doppelt = np.zeros(len(sortiert), dtype=bool)
        gleich = sortiert[1:] == sortiert[:-1]
        doppelt[1:] |= gleich
        doppelt[:-1] |= gleich
        stelle = np.clip(np.searchsorted(sortiert, k_nach), 0, len(sortiert) - 1)
        getroffen = (sortiert[stelle] == k_nach) & ~doppelt[stelle]
        nummer = np.where(getroffen, reihe[stelle], -1).astype(np.int64)
        abstand = np.full(len(nach), np.inf)
        abstand[getroffen] = np.linalg.norm(nach[getroffen] - von[nummer[getroffen]], axis=1)
        # echte Paare liegen < 0,6 µm auseinander, manche Nachbarpunkte der Figur nur ~5 µm
        sicher = getroffen & (abstand <= 1e-6)
        wie_oft = np.bincount(nummer[sicher], minlength=len(von))
        sicher &= wie_oft[np.maximum(nummer, 0)] == 1
    rest = np.flatnonzero(~sicher)
    if len(rest):
        g_von, g_rest = schluessel(von, grob), schluessel(nach[rest], grob)
        if g_von is None or g_rest is None:
            kandidaten = np.arange(len(von))
        else:
            versatz = np.array([(dx << 42) + (dy << 21) + dz
                                for dx in (-1, 0, 1) for dy in (-1, 0, 1) for dz in (-1, 0, 1)], dtype=np.int64)
            nachbarn = np.unique((g_rest[:, None] + versatz[None, :]).ravel())
            kandidaten = np.flatnonzero(np.isin(g_von, nachbarn))
        baum = kdtree.KDTree(max(len(kandidaten), 1))
        for i, p in zip(kandidaten.tolist(), von[kandidaten].tolist()):
            baum.insert(p, i)
        baum.balance()
        finde = baum.find
        for i, p in zip(rest.tolist(), nach[rest].tolist()):
            _, n, d = finde(p)
            if n is None:
                nummer[i], abstand[i] = 0, np.inf
            else:
                nummer[i], abstand[i] = n, d
    log("Zuordnung: %d über das Raster, %d einzeln" % (len(nach) - len(rest), len(rest)))
    return nummer, abstand


def multires_anlegen(ob, stufe, glaettung=None):
    aktiv(ob)
    mod = ob.modifiers.new("HD Multires", "MULTIRES")
    if glaettung:
        mod.uv_smooth, mod.boundary_smooth = glaettung
    for _ in range(stufe):
        bpy.ops.object.multires_subdivide(modifier=mod.name, mode="CATMULL_CLARK")
    return mod


def hauptteil():
    args = argumente()
    ausgabe = os.path.abspath(os.path.expanduser(args[0]))
    opt = dict(a.split("=", 1) for a in args[1:] if "=" in a)
    stufe = int(opt.get("stufe", 4))
    staerke = float(opt.get("staerke", 1.0))
    dsf_pfad = pfad_in_bibliothek(opt["hd"])
    if not dsf_pfad:
        raise SystemExit("HD-Datei nicht gefunden: " + opt["hd"])
    t0 = time.time()
    scene = bpy.context.scene
    rig = next((o for o in scene.objects if o.type == "ARMATURE" and "ki_studio_koerper" in o), None)
    body = scene.objects[rig["ki_studio_koerper"]]
    me = body.data
    if any(m.type == "MULTIRES" for m in body.modifiers):
        raise SystemExit("Die Figur hat schon einen Multires-Modifikator.")

    # Grundnetz: Ruhehaltung MIT den Charakterformen (Eight …), ohne Unterteilung. Multires rechnet relativ
    # zu genau dieser verformten Grundform (alles, was im Stapel vor Multires steht).
    alte_haltung = rig.data.pose_position
    rig.data.pose_position = "REST"
    for m in body.modifiers:
        if m.type == "SUBSURF":
            m.show_viewport = False
    P0 = ausgewertete_punkte(body)
    if len(P0) != len(me.vertices):
        raise SystemExit("Ein Modifikator ändert die Punktzahl – Abbruch.")
    if any(len(p.vertices) != 4 for p in me.polygons):
        raise SystemExit("Das Netz hat nicht nur Vierecke – dieser Weg ist nur für Genesis 9 gebaut.")
    F0 = np.empty(len(me.polygons) * 4, dtype=np.int32)
    me.polygons.foreach_get("vertices", F0)
    F0 = F0.reshape(-1, 4).astype(np.int64)
    hoehe = P0[:, 2].max() - P0[:, 2].min()
    skala = 0.01 if hoehe < 10 else 1.0
    log("Körper: %d Punkte, %d Flächen, Höhe %.2f, Maßstab %s" % (len(P0), len(F0), hoehe, skala))

    # HD-Daten
    morph = duf_laden(dsf_pfad)["modifier_library"][0]["morph"]
    if morph["vertex_count"] not in (-1, len(P0)):
        raise SystemExit("HD-Morph passt nicht zu diesem Netz (%s Punkte)" % morph["vertex_count"])
    dhdm_pfad = pfad_in_bibliothek(morph["hd_url"])
    stufen = dhdm_lesen(dhdm_pfad)
    if stufen[0]["flaechen"] != len(F0):
        raise SystemExit("Flächenzahl der .dhdm passt nicht zum Netz")
    log(".dhdm gelesen: %d Stufen, %s Verschiebungen" % (len(stufen), [len(s["xyz"]) for s in stufen]))
    stufe = min(stufe, len(stufen))
    P0hd = P0.copy()
    delta = np.array(morph["deltas"]["values"], dtype=np.float64).reshape(-1, 4)
    if len(delta):
        i = delta[:, 0].astype(np.int64)
        P0hd[i] += np.stack([delta[:, 1], -delta[:, 3], delta[:, 2]], axis=1) * (skala * staerke)
        lae = np.linalg.norm(delta[:, 1:], axis=1) * 10
        log("Stufe 0 (Grundnetz): %d Punkte, Mittel %.3f mm, größte %.3f mm" % (len(delta), lae.mean(), lae.max()))

    glatt, _ = hd_form(P0, F0, None, stufe, skala)
    bericht = []
    fein, _ = hd_form(P0hd, F0, stufen, stufe, skala, staerke, bericht)
    for s, n, mittel, p99, groesste in bericht:
        log("Stufe %d: %d Verschiebungen, je Punkt Mittel %.3f mm, 99 %% unter %.3f mm, größte %.3f mm"
            % (s, n, mittel, p99, groesste))
    unterschied = np.linalg.norm(fein - glatt, axis=1) / skala * 10
    log("HD gesamt gegen glatt: Mittel %.3f mm, 99 %% unter %.3f mm, größte %.3f mm"
        % (unterschied.mean(), np.percentile(unterschied, 99), unterschied.max()))

    # Hilfsfigur ohne Formen: liefert Blenders Punkt-Reihenfolge nach der Unterteilung
    alt = next((m for m in body.modifiers if m.type == "SUBSURF"), None)
    hilf = body.copy()
    hilf.data = me.copy()
    hilf.name = "HD Hilfsnetz"
    scene.collection.objects.link(hilf)
    hilf.parent = None
    hilf.matrix_world = body.matrix_world
    if hilf.data.shape_keys:
        hilf.shape_key_clear()
    hilf.data.vertices.foreach_set("co", P0.astype(np.float32).ravel())
    hilf.modifiers.clear()
    sub = hilf.modifiers.new("Sub", "SUBSURF")
    sub.levels, sub.use_limit_surface = stufe, False
    glaettung = (alt.uv_smooth, alt.boundary_smooth) if alt is not None else None
    if glaettung:
        sub.uv_smooth, sub.boundary_smooth = glaettung
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    ziel_me = bpy.data.meshes.new_from_object(hilf.evaluated_get(dg), depsgraph=dg)
    blender_glatt = punkte(ziel_me)
    log("Blender-Unterteilung: %d Punkte (eigene: %d)" % (len(blender_glatt), len(glatt)))
    if len(blender_glatt) != len(glatt):
        raise SystemExit("Punktzahl nach der Unterteilung passt nicht")
    nummer, abstand = zuordnung(glatt, blender_glatt)
    eindeutig = bool((np.bincount(nummer, minlength=len(glatt)) <= 1).all())  # schneller als np.unique
    log("Abgleich eigene Unterteilung ↔ Blender: größter Abstand %.2e m, eindeutig: %s" % (abstand.max(), eindeutig))
    if abstand.max() > 2e-5 or not eindeutig:
        raise SystemExit("Eigene Unterteilung weicht von Blender ab – Abbruch, nichts gespeichert.")
    ziel_punkte = fein[nummer]
    del glatt, fein
    ziel_me.vertices.foreach_set("co", ziel_punkte.astype(np.float32).ravel())
    ziel_me.update()
    ziel = bpy.data.objects.new("HD Zielform", ziel_me)
    scene.collection.objects.link(ziel)
    ziel.matrix_world = body.matrix_world

    # Probe an der Hilfsfigur: Multires übernimmt die Zielform genau?
    if opt.get("pruefen", "1") == "1":
        hilf.modifiers.clear()
        mod = multires_anlegen(hilf, stufe, glaettung)
        aktiv(hilf, auch=[ziel])
        log("Probe-Reshape:", bpy.ops.object.multires_reshape(modifier=mod.name))
        mod.levels = stufe
        fehler = np.linalg.norm(ausgewertete_punkte(hilf) - ziel_punkte, axis=1)
        log("Probe: Multires gegen Zielform – größter Fehler %.2e m, Mittel %.2e m" % (fehler.max(), fehler.mean()))
        if fehler.max() > 5e-5:
            raise SystemExit("Multires übernimmt die Form nicht genau – Abbruch, nichts gespeichert.")
    bpy.data.objects.remove(hilf)

    # Echter Körper: Subsurf → Multires (gleiche Stelle, hinter dem Skelett)
    if alt is not None:
        body.modifiers.remove(alt)
    mod = multires_anlegen(body, stufe, glaettung)
    aktiv(body, auch=[ziel])
    log("Reshape Körper:", bpy.ops.object.multires_reshape(modifier=mod.name))
    mod.levels = stufe
    fehler = np.linalg.norm(ausgewertete_punkte(body) - ziel_punkte, axis=1)
    log("Körper mit Formen: Multires gegen Zielform – größter Fehler %.2e m, Mittel %.2e m" % (fehler.max(), fehler.mean()))
    if fehler.max() > 5e-5:
        raise SystemExit("Multires am Körper trifft die Zielform nicht – Abbruch, nichts gespeichert.")
    rig.data.pose_position = alte_haltung
    mod.levels, mod.sculpt_levels, mod.render_levels = 0, stufe, stufe
    bpy.data.objects.remove(ziel)
    bpy.data.meshes.remove(ziel_me)
    body["ki_studio_hd"] = os.path.relpath(dsf_pfad, os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Inhalte"))
    body["ki_studio_hd_stufe"] = stufe
    aktiv(rig)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=ausgabe, compress=True)
    log("Gespeichert: %s (%.0f MB), Dauer %.0f s" % (ausgabe, os.path.getsize(ausgabe) / 1e6, time.time() - t0))


if __name__ == "__main__":
    hauptteil()
