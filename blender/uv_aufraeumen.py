"""UV aufräumen – aus der zerstückelten UV-Karte eines TRELLIS.2-Modells (rund 600 Schnipsel) eine mit wenigen,
erkennbaren Teilen machen, Farbe, Rauheit und Normalen vom Original darauf übertragen.

blender -b --factory-startup --python uv_aufraeumen.py -- <modell.glb> <ziel.glb> <vorher.png> <nachher.png> <werte.json>

Ablauf (verglichen mit Blenders Smart UV Project und PartUV: forschung/uv-prototyp/Vergleich.md):
  1. verschweißen (glTF trennt das Netz an jeder alten UV-Naht auf) und auf 20.000 Flächen verkleinern
  2. Nähte wie von Hand: Flächen nach grober Richtung einteilen, Ringe aufschneiden
  3. jedes Teil verzerrungsarm ausrollen (Blender „Minimum Stretch“), verzogene Teile halbieren, wiederholen
  4. Farbe, Rauheit und Normalen vom Original backen (Cycles, auf der Grafikkarte wenn möglich)
Fortschritt für die Brücke: Zeilen „SCHRITT …“ auf stdout.
"""
import heapq
import json
import sys

import bmesh
import bpy
import numpy as np
from PIL import Image, ImageDraw

QUELLE, ZIEL, BILD_VORHER, BILD_NACHHER, WERTE = sys.argv[sys.argv.index("--") + 1:][:5]
ZIEL_FLAECHEN = 20_000
TEXTUR = 2048
AXEN = np.array([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], dtype=float)


def schritt(text):
    print(f"SCHRITT {text}", flush=True)


def aktiv(obj):
    for o in bpy.context.view_layer.objects:
        o.select_set(o is obj)
    bpy.context.view_layer.objects.active = obj


def verkleinern(hoch):
    niedrig = hoch.copy()
    niedrig.data = hoch.data.copy()
    niedrig.name = "UV aufgeräumt"
    bpy.context.scene.collection.objects.link(niedrig)
    bm = bmesh.new()
    bm.from_mesh(niedrig.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(niedrig.data)
    bm.free()
    if len(niedrig.data.polygons) > ZIEL_FLAECHEN:
        mod = niedrig.modifiers.new("verkleinern", "DECIMATE")
        mod.ratio = ZIEL_FLAECHEN / len(niedrig.data.polygons)
        with bpy.context.temp_override(object=niedrig, active_object=niedrig):
            bpy.ops.object.modifier_apply(modifier=mod.name)
    return niedrig


def naehte_setzen(obj, teil_vorgabe=None, min_anteil=0.015, glaetten=6, abstimmen=12):
    """Flächen nach grober Richtung (6 Seiten) einteilen – vorher die Normalen über die Nachbarn glätten, damit
    das KI-Rauschen nicht zerhackt –, Splitter den Nachbarn zuschlagen, jedes Teil, das ein Ring ist (mehrere
    Ränder), an einer Stelle aufschneiden. Mit teil_vorgabe steht die Einteilung schon (nach dem Halbieren)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    nachbarn = [[l.link_loop_radial_next.face.index for l in f.loops if l.link_loop_radial_next.face is not f]
                for f in bm.faces]
    flaeche = np.array([f.calc_area() for f in bm.faces])
    if teil_vorgabe is not None:
        label = teil_vorgabe.copy()
        min_anteil = 0.002  # nach dem Halbieren dürfen Teile kleiner sein, nur echte Splitter verschwinden
    else:
        n = np.array([f.normal[:] for f in bm.faces])
        for _ in range(glaetten):
            n = np.array([n[i] * flaeche[i] + sum(n[j] * flaeche[j] for j in nb) for i, nb in enumerate(nachbarn)])
            n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
        label = (n @ AXEN.T).argmax(axis=1)
        for _ in range(abstimmen):  # Mehrheit der Nachbarn: glatte Grenzen statt Zacken
            neu = label.copy()
            for i, nb in enumerate(nachbarn):
                neu[i] = np.bincount(label[nb + [i]]).argmax()
            label = neu

    def teile_bilden():
        teil = -np.ones(len(label), dtype=int)
        k = 0
        for s in range(len(label)):
            if teil[s] >= 0:
                continue
            stapel = [s]
            teil[s] = k
            while stapel:
                i = stapel.pop()
                for j in nachbarn[i]:
                    if teil[j] < 0 and label[j] == label[s]:
                        teil[j] = k
                        stapel.append(j)
            k += 1
        return teil, k

    gesamt = flaeche.sum()
    while True:  # Splitter dem häufigsten Nachbarn zuschlagen
        teil, k = teile_bilden()
        groesse = np.bincount(teil, weights=flaeche, minlength=k)
        klein = [t for t in range(k) if groesse[t] < min_anteil * gesamt]
        if not klein:
            break
        t = min(klein, key=lambda t: groesse[t])
        rand = [label[j] for i in np.where(teil == t)[0] for j in nachbarn[i] if teil[j] != t]
        if not rand:
            break
        label[teil == t] = np.bincount(rand).argmax()

    for e in bm.edges:
        e.seam = bool(len(e.link_faces) == 2 and teil[e.link_faces[0].index] != teil[e.link_faces[1].index])

    kanten_von = {}
    for e in bm.edges:
        for f in e.link_faces:
            kanten_von.setdefault(teil[f.index], set()).add(e)
    for t in range(k):  # Ringe aufschneiden: kürzester Weg zwischen zwei Rändern wird Naht
        faces_t = set(np.where(teil == t)[0].tolist())
        innen_punkte = {v.index for i in faces_t for v in bm.faces[i].verts}
        for _ in range(8):
            rand_kanten = [e for e in kanten_von.get(t, ())
                           if len([f for f in e.link_faces if f.index in faces_t]) == 1 or e.seam]
            punkt_zu_kanten = {}
            for e in rand_kanten:
                for v in e.verts:
                    punkt_zu_kanten.setdefault(v.index, []).append(e)
            schleife, nr = {}, 0
            for e in rand_kanten:
                if e.index in schleife:
                    continue
                stapel = [e]
                schleife[e.index] = nr
                while stapel:
                    x = stapel.pop()
                    for v in x.verts:
                        for y in punkt_zu_kanten[v.index]:
                            if y.index not in schleife:
                                schleife[y.index] = nr
                                stapel.append(y)
                nr += 1
            if nr <= 1:
                break
            start = {v.index for e in rand_kanten if schleife[e.index] == 0 for v in e.verts}
            ziel = {v.index for e in rand_kanten if schleife[e.index] != 0 for v in e.verts} - start
            dist, vor = {s: 0.0 for s in start}, {}
            heap = [(0.0, s) for s in start]
            gefunden = None
            while heap:
                d, v = heapq.heappop(heap)
                if v in ziel:
                    gefunden = v
                    break
                if d > dist.get(v, 1e18):
                    continue
                for e in bm.verts[v].link_edges:
                    w = e.other_vert(bm.verts[v]).index
                    if w in innen_punkte and d + e.calc_length() < dist.get(w, 1e18):
                        dist[w], vor[w] = d + e.calc_length(), (v, e)
                        heapq.heappush(heap, (dist[w], w))
            if gefunden is None:
                break
            v = gefunden
            while v in vor:
                v, e = vor[v]
                e.seam = True
    bm.to_mesh(obj.data)
    bm.free()
    return teil, k


def ausrollen(obj):
    aktiv(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="MINIMUM_STRETCH", iterations=30, margin=0.003, fill_holes=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def teil_verzerrung(obj, teil, k):
    """Je Teil: 95. durch 5. Perzentil von UV-Fläche/3D-Fläche – 1 wäre perfekt."""
    uv = obj.data.uv_layers.active.data
    werte = [[] for _ in range(k)]
    for p in obj.data.polygons:
        pts = [uv[i].uv for i in p.loop_indices]
        a = abs(sum(pts[i].x * pts[i - 1].y - pts[i - 1].x * pts[i].y for i in range(len(pts)))) / 2
        if p.area > 0:
            werte[teil[p.index]].append(a / p.area)
    return [float(np.percentile(w, 95) / max(np.percentile(w, 5), 1e-9)) if len(w) > 10 else 1.0 for w in werte]


def abwickeln(obj, grenze=3.0, runden=8):
    teil, k = naehte_setzen(obj)
    zentren = np.array([p.center[:] for p in obj.data.polygons])
    flaeche = np.array([p.area for p in obj.data.polygons])
    for runde in range(runden):
        schritt(f"rollt {k} Teile aus (Runde {runde + 1})")
        ausrollen(obj)
        verz = teil_verzerrung(obj, teil, k)
        schlecht = [t for t in range(k) if verz[t] > grenze and (teil == t).sum() > 60]
        if not schlecht:
            break
        for t in schlecht:  # halbieren: die zwei am weitesten auseinanderliegenden Flächen als Kerne
            idx = np.where(teil == t)[0]
            pts = zentren[idx]
            a = pts[np.argmax(np.linalg.norm(pts - pts.mean(0), axis=1))]
            b = pts[np.argmax(np.linalg.norm(pts - a, axis=1))]
            for _ in range(10):
                naeher_a = np.linalg.norm(pts - a, axis=1) < np.linalg.norm(pts - b, axis=1)
                if naeher_a.all() or (~naeher_a).all():
                    break
                a = np.average(pts[naeher_a], axis=0, weights=flaeche[idx][naeher_a])
                b = np.average(pts[~naeher_a], axis=0, weights=flaeche[idx][~naeher_a])
            teil[idx[~naeher_a]] = k
            k += 1
        teil, k = naehte_setzen(obj, teil_vorgabe=teil)
    aktiv(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def messen(obj):
    """Inseln, und wie viel Fläche in Inseln liegt, die man in der Textur verzerrt sieht (95./5. Perzentil > 3)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv = bm.loops.layers.uv.active
    bm.faces.ensure_lookup_table()

    def key(loop):
        return (round(loop[uv].uv.x, 5), round(loop[uv].uv.y, 5))

    flaeche = np.array([f.calc_area() for f in bm.faces])
    verh = np.full(len(bm.faces), np.nan)
    for f in bm.faces:
        pts = [l[uv].uv for l in f.loops]
        a = abs(sum(pts[i].x * pts[i - 1].y - pts[i - 1].x * pts[i].y for i in range(len(pts)))) / 2
        if flaeche[f.index] > 0:
            verh[f.index] = a / flaeche[f.index]
    insel = -np.ones(len(bm.faces), dtype=int)
    k = 0
    for f in bm.faces:
        if insel[f.index] >= 0:
            continue
        stapel = [f]
        insel[f.index] = k
        while stapel:
            g = stapel.pop()
            for l in g.loops:
                for l2 in l.edge.link_loops:
                    h = l2.face
                    if insel[h.index] < 0 and {key(l), key(l.link_loop_next)} == {key(l2), key(l2.link_loop_next)}:
                        insel[h.index] = k
                        stapel.append(h)
        k += 1
    bm.free()
    verzogen = 0.0
    for i in range(k):
        m = (insel == i) & ~np.isnan(verh)
        if m.sum() > 10 and np.percentile(verh[m], 95) > 3 * max(np.percentile(verh[m], 5), 1e-12):
            verzogen += flaeche[m].sum()
    return {"flaechen": len(flaeche), "inseln": k, "verzogen": round(float(verzogen / flaeche.sum()), 4)}


def bild_von(img):
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return Image.fromarray((np.flipud(px.reshape(h, w, 4))[..., :3].clip(0, 1) * 255).astype("uint8"))


def grundfarbe(obj):
    for m in obj.data.materials:
        bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if m and m.use_nodes else None
        if bsdf and bsdf.inputs["Base Color"].links:
            quelle = bsdf.inputs["Base Color"].links[0].from_node
            if quelle.type == "TEX_IMAGE" and quelle.image:
                return quelle.image
    return None


def layout(obj, datei, textur, groesse=1200):
    """Die UV-Karte über der Textur – so sieht man, was wo liegt."""
    bild = bild_von(textur).resize((groesse, groesse)) if textur else Image.new("RGB", (groesse, groesse), (25, 25, 25))
    zeichnen = ImageDraw.Draw(bild)
    uv = obj.data.uv_layers.active.data
    for p in obj.data.polygons:
        pts = [(uv[i].uv.x * groesse, (1 - uv[i].uv.y) * groesse) for i in p.loop_indices]
        zeichnen.line(pts + [pts[0]], fill=(255, 150, 30), width=1)
    bild.save(datei)


def gpu():
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "HIP"
        prefs.get_devices()
        # der Grafikteil im Ryzen erscheint auch als HIP-Gerät (mit dem Prozessornamen) – auf ihm stürzt das Backen
        # mit „Memory access fault“ ab (07.11.: Taucherhelm und Muschel), also nur die echte Grafikkarte
        prozessoren = {d.name for d in prefs.devices if d.type == "CPU"}
        for d in prefs.devices:
            d.use = d.type == "HIP" and d.name not in prozessoren
        if any(d.use for d in prefs.devices):
            bpy.context.scene.cycles.device = "GPU"
            return "Grafikkarte"
    except TypeError:
        pass
    return "Prozessor"


def backen(hoch, niedrig):
    szene = bpy.context.scene
    szene.render.engine = "CYCLES"
    geraet = gpu()
    szene.cycles.samples = 8
    neu = bpy.data.materials.new(hoch.data.materials[0].name if hoch.data.materials else "Material")
    neu.use_nodes = True
    nodes, links = neu.node_tree.nodes, neu.node_tree.links
    bsdf = nodes["Principled BSDF"]
    texturen, knoten = {}, {}
    for i, art in enumerate(("farbe", "rauheit", "normalen")):
        img = bpy.data.images.new(f"{niedrig.name} {art}", TEXTUR, TEXTUR, alpha=False)
        img.colorspace_settings.name = "sRGB" if art == "farbe" else "Non-Color"
        t = nodes.new("ShaderNodeTexImage")
        t.image, t.location = img, (-600, 300 - i * 300)
        texturen[art], knoten[art] = img, t
    links.new(knoten["farbe"].outputs["Color"], bsdf.inputs["Base Color"])
    links.new(knoten["rauheit"].outputs["Color"], bsdf.inputs["Roughness"])
    nm = nodes.new("ShaderNodeNormalMap")
    links.new(knoten["normalen"].outputs["Color"], nm.inputs["Color"])
    links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    niedrig.data.materials.clear()
    niedrig.data.materials.append(neu)
    for o in bpy.context.view_layer.objects:
        o.select_set(o in (hoch, niedrig))
    bpy.context.view_layer.objects.active = niedrig
    bake = szene.render.bake
    bake.use_selected_to_active = True
    # Abstände im Verhältnis zur Modellgröße (TRELLIS liefert etwa 1 Einheit)
    groesse = max(hoch.dimensions)
    bake.cage_extrusion = 0.01 * groesse
    bake.max_ray_distance = 0.03 * groesse
    bake.margin = 8
    for art, typ in (("farbe", "DIFFUSE"), ("rauheit", "ROUGHNESS"), ("normalen", "NORMAL")):
        schritt(f"überträgt {'die Farbe' if art == 'farbe' else 'Rauheit' if art == 'rauheit' else 'die Normalen'}"
                f" ({geraet})")
        neu.node_tree.nodes.active = knoten[art]
        if typ == "DIFFUSE":
            bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
        else:
            bpy.ops.object.bake(type=typ)
        texturen[art].pack()  # ins GLB, keine losen Bilddateien
    return texturen


schritt("lädt das Modell")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=QUELLE)
hoch = max((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: len(o.data.polygons))
vorher = messen(hoch)
layout(hoch, BILD_VORHER, grundfarbe(hoch))
schritt("verkleinert das Netz")
niedrig = verkleinern(hoch)
schritt("setzt Nähte")
abwickeln(niedrig)
nachher = messen(niedrig)
texturen = backen(hoch, niedrig)
layout(niedrig, BILD_NACHHER, texturen["farbe"])
schritt("speichert")
aktiv(niedrig)
bpy.ops.export_scene.gltf(filepath=ZIEL, use_selection=True, export_image_format="AUTO")
with open(WERTE, "w", encoding="utf-8") as fh:
    json.dump({"vorher": vorher, "nachher": nachher}, fh)
print("FERTIG", json.dumps({"vorher": vorher, "nachher": nachher}), flush=True)
