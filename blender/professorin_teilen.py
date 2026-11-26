"""Die Professorin (ProfessionalGirl) mit einzeln wählbarer Kleidung – eine abgeleitete Kopie ihrer Datei.

In der Originaldatei ist der ganze Anzug EIN Netz („CoatPaintOutfit“, 11 lose Teile). Dieses Skript öffnet das
Original nur zum Lesen, trennt den Anzug nach losen Teilen und fügt sie zu vier Stücken zusammen:

  Jacket_Geo  Jacke (mit Knöpfen und Revers)   Blouse_Geo  Bluse (der helle Einsatz vorn, mit Kragen)
  Pants_Geo   Hose                             Shoes_Geo   beide Schuhe (mit Absätzen)

Den Bikini („BraPanty_Geo“) trennt es ebenso: Bra_Geo (Oberteil) und Panty_Geo (Unterteil).

Jedes Stück behält Material, Gewichte und den Armature-Modifier. Dazu bekommt jedes Kleidungs- und Schmuckstück
Angaben für das Studio (Eigenschaften am Objekt, gelesen von modell_aufnahmen.py beim Prüfen):

  ki_titel     der deutsche Name der Kachel („Jacke“, „Brille“ …)
  ki_immer_an  wird nie ausgeblendet (Inhaltsregel des Studios)
  ki_pflicht_ohne  „A,B“: bleibt an, sobald eines dieser Stücke fehlt – Paare: Bikini-Oberteil ↔ Jacke,
               Bikini-Unterteil ↔ Hose, von jedem Paar bleibt immer eins an
  ki_farben    bis zu drei zusätzliche Farben (JSON: [{"name": "Marine", "farbe": "#1e2c4c"}, …]) – beim Rendern
               als Material-Tönung (farben im Auftrag)
  ki_nur_mit   nur zusammen mit diesem Stück (die Bluse ist ein Einsatz unter der Jacke)
  ki_unter_X   Formvariante (Shape Key) am inneren Stück, an, wenn das Stück X getragen wird (Bikini unter Jacke/Hose)
  ki_arme_grad (am Rig) der Armwinkel für „Arme locker“ – 12°, sonst drücken die Hände in die Hose
  ki_mittel    die mittlere Helligkeit (linear) der Textur auf dem Stück – damit die Tönung die Muster behält

Gespeichert wird neben dem Original (gleicher Ordner, die Texturen bleiben relativ): „ProfessionalGirl-Teile.blend“.
Das Original wird nie gespeichert.

  blender -b -t 8 ".../ProfessionalGirl(AutoRig).blend" --python professorin_teilen.py -- ZIEL.blend
"""
import json
import os
import sys

import bmesh
import bpy
import numpy as np

ziel = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
quelle = os.path.abspath(bpy.data.filepath)
if ziel == quelle:
    raise SystemExit("Das Original wird nie überschrieben – bitte einen anderen Dateinamen angeben.")

ANZUG = "CoatPaintOutfit"
anzug = bpy.data.objects.get(ANZUG)
if anzug is None or anzug.type != "MESH":
    raise SystemExit(f"In der Datei fehlt „{ANZUG}“.")


def lose_teile(obj):
    """Die losen Teile des Netzes: [(Punkt-Indizes, z_min, z_max)] in Weltkoordinaten."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    gesehen = set()
    teile = []
    for v in bm.verts:
        if v.index in gesehen:
            continue
        stapel, teil = [v], []
        gesehen.add(v.index)
        while stapel:
            x = stapel.pop()
            teil.append(x.index)
            for kante in x.link_edges:
                w = kante.other_vert(x)
                if w.index not in gesehen:
                    gesehen.add(w.index)
                    stapel.append(w)
        zs = [(obj.matrix_world @ bm.verts[i].co).z for i in teil]
        teile.append((teil, min(zs), max(zs)))
    bm.free()
    return teile


def textur_helligkeit(obj, groesse=512):
    """Die Grundfarben-Textur des Stücks als Feld linearer Helligkeiten (groesse × groesse) – oder None."""
    mat = obj.active_material
    if not mat or not mat.node_tree:
        return None
    bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    eingang = bsdf.inputs.get("Base Color") if bsdf else None
    if not eingang or not eingang.links or eingang.links[0].from_node.type != "TEX_IMAGE":
        return None
    bild = eingang.links[0].from_node.image
    if bild is None:
        return None
    klein = bild.copy()
    klein.scale(groesse, groesse)
    px = np.empty(groesse * groesse * 4, dtype=np.float32)
    klein.pixels.foreach_get(px)
    bpy.data.images.remove(klein)
    px = px.reshape(groesse, groesse, 4)[..., :3]
    lin = np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)
    return lin @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def helligkeit_bei(textur, uv):
    n = textur.shape[0] - 1
    return float(textur[min(max(int((uv[1] % 1.0) * n), 0), n), min(max(int((uv[0] % 1.0) * n), 0), n)])


teile = lose_teile(anzug)
hoehe = max(t[2] for t in teile) - min(t[1] for t in teile)
unten = min(t[1] for t in teile)
gruppen = {"Jacket_Geo": [], "Blouse_Geo": [], "Pants_Geo": [], "Shoes_Geo": []}
oberteile = []
for punkte, z0, z1 in teile:
    a0, a1 = (z0 - unten) / hoehe, (z1 - unten) / hoehe  # Anteil der Anzughöhe
    if a1 < 0.15:
        gruppen["Shoes_Geo"].append(punkte)      # Schuhe und Absätze
    elif a0 < 0.15 and a1 > 0.5:
        gruppen["Pants_Geo"].append(punkte)      # die Hose reicht vom Knöchel bis zur Hüfte
    elif len(punkte) < 80:
        gruppen["Jacket_Geo"].append(punkte)     # die Knöpfe vorn an der Jacke
    else:
        oberteile.append((punkte, z0, z1))
# oben: das größte Teil ist die Jacke, alles andere (Bluse, Kragen) gehört zur Bluse
oberteile.sort(key=lambda t: -len(t[0]))
if oberteile:
    gruppen["Jacket_Geo"].append(oberteile[0][0])
    for punkte, _, _ in oberteile[1:]:
        gruppen["Blouse_Geo"].append(punkte)
for name, liste in gruppen.items():
    print(f"[teilen] {name}: {len(liste)} Teile, {sum(len(p) for p in liste)} Punkte", flush=True)
    if not liste:
        raise SystemExit(f"„{name}“ wurde nicht gefunden – die Datei ist anders als erwartet.")
if sum(len(p) for liste in gruppen.values() for p in liste) != len(anzug.data.vertices):
    raise SystemExit("Nicht alle Teile des Anzugs wurden zugeordnet.")

# Die „Bluse“ des Modells ist keine ganze Bluse, sondern ein Einsatz: das weiße V vorne und die gestreiften Revers
# der Jacke in einem Stück. Die dunklen Flächen (Revers) kommen zur Jacke – so färbt eine Jackenfarbe auch die Revers,
# und die Bluse ist nur noch das helle V (sie wirkt nur unter der Jacke; das Studio wählt sie nur mit ihr).
punkt_gruppe = {i: name for name, liste in gruppen.items() for p in liste for i in p}
textur = textur_helligkeit(anzug)
uv = anzug.data.uv_layers.active
flaeche_gruppe = {}
revers = 0
for f in anzug.data.polygons:
    gruppe = punkt_gruppe[f.vertices[0]]
    if gruppe == "Blouse_Geo" and textur is not None and uv is not None:
        hell = np.mean([helligkeit_bei(textur, uv.data[i].uv) for i in f.loop_indices])
        if hell < 0.05:
            gruppe = "Jacket_Geo"
            revers += 1
    flaeche_gruppe[f.index] = gruppe
print(f"[teilen] Revers: {revers} Flächen von der Bluse zur Jacke", flush=True)

neu = {}
for name in gruppen:
    obj = anzug.copy()
    obj.data = anzug.data.copy()
    obj.name = name
    obj.data.name = name.replace("_Geo", "_Mesh")
    for sammlung in anzug.users_collection:
        sammlung.objects.link(obj)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if flaeche_gruppe[f.index] != name], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    neu[name] = obj
    print(f"[teilen] {name}: {len(obj.data.polygons)} Flächen", flush=True)
bpy.data.objects.remove(anzug, do_unlink=True)

# Der Bikini (Hendrik 20.11.2026): Oberteil und Unterteil als zwei Stücke. Im Original ist er EIN Netz
# („BraPanty_Geo“, 7 lose Teile): Träger, Körbchen und Band liegen über der Taille, das Unterteil darunter.
BIKINI = "BraPanty_Geo"
bikini = bpy.data.objects.get(BIKINI)
if bikini is None or bikini.type != "MESH":
    raise SystemExit(f"In der Datei fehlt „{BIKINI}“.")
b_teile = lose_teile(bikini)
b_unten, b_oben = min(t[1] for t in b_teile), max(t[2] for t in b_teile)
mitte = b_unten + 0.5 * (b_oben - b_unten)
b_gruppe = {}
for punkte, _z0, z1 in b_teile:
    for i in punkte:
        b_gruppe[i] = "Panty_Geo" if z1 < mitte else "Bra_Geo"
for name in ("Bra_Geo", "Panty_Geo"):
    obj = bikini.copy()
    obj.data = bikini.data.copy()
    obj.name = name
    obj.data.name = name.replace("_Geo", "_Mesh")
    for sammlung in bikini.users_collection:
        sammlung.objects.link(obj)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if b_gruppe[v.index] != name], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    if not obj.data.polygons:
        raise SystemExit(f"„{name}“ ist leer – der Bikini ist anders als erwartet.")
    print(f"[teilen] {name}: {len(obj.data.polygons)} Flächen", flush=True)
bpy.data.objects.remove(bikini, do_unlink=True)


def mittlere_helligkeit(obj):
    """Mittlere lineare Helligkeit der Grundfarben-Textur dort, wo das Stück liegt (über seine UVs)."""
    textur = textur_helligkeit(obj)
    uv = obj.data.uv_layers.active
    if textur is None or uv is None:
        return None
    koord = np.empty(len(uv.data) * 2, dtype=np.float32)
    uv.data.foreach_get("uv", koord)
    koord = np.mod(koord.reshape(-1, 2), 1.0)
    n = textur.shape[0] - 1
    x = np.clip((koord[:, 0] * n).astype(int), 0, n)
    y = np.clip((koord[:, 1] * n).astype(int), 0, n)
    return round(float(max(textur[y, x].mean(), 1e-4)), 5)


# ---------------------------------------------------------------------------------------- Durchstöße beheben
# Schon im Original sticht der Bikini an der Brust bis 2 cm durch die Jacke (gepunktete Flecken auf dem Jackenstoff)
# und der Bikini-Bund an der Hüfte durch die Hose. Die äußeren Stücke
# bleiben, wie sie sind (Revers und Schnitt der Jacke). Das innere Stück bekommt stattdessen eine Formvariante
# (Shape Key) „ki_unter_<äußeres Stück>“: dort, wo es durchsticht, liegt es etwas tiefer (Abstand + RAND, weicher
# Übergang). modell_aufnahmen.py schaltet sie nur ein, wenn das äußere Stück im Bild ist – ohne Jacke sitzt der
# Bikini wie im Original. Gemessen in der Pose der Datei; die Verschiebung gilt in der Grundform.
from mathutils import Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

RAND = 0.3  # cm Luft zwischen innen und außen
UNTER = [("Bra_Geo", "Jacket_Geo"), ("Panty_Geo", "Jacket_Geo"), ("Panty_Geo", "Pants_Geo")]


def netz_welt(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    e = obj.evaluated_get(dg)
    m = e.to_mesh()
    mw = obj.matrix_world
    verts = [mw @ v.co for v in m.vertices]
    nrm = [(mw.to_3x3() @ v.normal).normalized() for v in m.vertices]
    polys = [tuple(p.vertices) for p in m.polygons]
    e.to_mesh_clear()
    return verts, nrm, polys


def nach_aussen_richtungen(innen):
    """Je Punkt des inneren Stücks: die Richtung weg vom Körper (Normale der nächsten Körperfläche) – die Normalen
    des Bikinis selbst zeigen teils nach innen (Innenseite der Körbchen). Dazu der Baum des Körpers."""
    vb, _, pb = netz_welt(bpy.data.objects["Body_Geo"])
    koerper = BVHTree.FromPolygons(vb, pb)
    vi, _, _ = netz_welt(innen)
    richtungen = []
    for p in vi:
        ort, n, _, _ = koerper.find_nearest(p)
        richtungen.append(n.normalized() if ort is not None else Vector((0, 0, 1)))
    return vi, richtungen, koerper


def durchstiche(innen, aussen):
    """{Index eines Punkts von innen: wie tief außen unter ihm liegt (cm)} – also wie weit er durchsticht. Ein Punkt
    sticht durch, wenn zwischen ihm und dem Körper das äußere Stück liegt und über ihm keine Lage davon mehr."""
    vi, richtungen, koerper = nach_aussen_richtungen(innen)
    va, _, pa = netz_welt(aussen)
    baum = BVHTree.FromPolygons(va, pa)
    ist_koerper = innen.name == "Body_Geo"
    tief = {}
    for i, (p, n) in enumerate(zip(vi, richtungen)):
        hit, _, _, d = baum.ray_cast(p + n * 0.02, -n, 4.0)
        if hit is None or d <= 0.02:
            continue
        if not ist_koerper:
            haut = koerper.ray_cast(p + n * 0.02, -n, 4.0)
            if haut[0] is not None and haut[3] < d:
                continue  # erst kommt die Haut: das äußere Stück liegt dahinter, nicht dazwischen
        drueber = baum.ray_cast(p + n * 0.02, n, 6.0)
        if drueber[0] is not None:
            continue  # außen liegt noch Stoff darüber (Revers): bedeckt
        tief[i] = d
    return tief, richtungen


def unter_form(innen, aussen):
    """Die Formvariante ki_unter_<aussen> am inneren Stück: durchstechende Punkte zum Körper hin."""
    m = innen.data
    if m.shape_keys is None:
        innen.shape_key_add(name="Basis", from_mix=False)
    form = innen.shape_key_add(name=f"ki_unter_{aussen.name}", from_mix=False)
    nachbarn = [[] for _ in m.vertices]
    for k in m.edges:
        a, b = k.vertices
        nachbarn[a].append(b)
        nachbarn[b].append(a)
    zurueck = innen.matrix_world.inverted().to_3x3()
    basis = [v.co.copy() for v in m.vertices]
    weg = np.zeros(len(m.vertices))
    form.value = 1.0
    for runde in range(4):
        bpy.context.view_layer.update()
        tief, richtungen = durchstiche(innen, aussen)
        print(f"[teilen] {innen.name} unter {aussen.name}, Runde {runde + 1}: {len(tief)} Punkte stechen durch"
              + (f", bis {max(tief.values()):.2f} cm" if tief else ""), flush=True)
        if not tief:
            break
        if runde == 0:
            innen_richtung = [(zurueck @ n).normalized() for n in richtungen]
        neu = np.zeros(len(m.vertices))
        for i, d in tief.items():
            neu[i] = d + RAND
        for _ in range(2):  # weicher Übergang zu den Nachbarn
            neu = np.maximum(neu, np.array([0.5 * max((neu[k] for k in nb), default=0.0) for nb in nachbarn]))
        weg = np.minimum(weg + neu, 3.0)  # nie mehr als 3 cm
        for i, w in enumerate(weg):
            form.data[i].co = basis[i] - innen_richtung[i] * float(w)
    form.value = 0.0  # gespeichert aus – Blender schaltet sie beim Rendern ein (modell_aufnahmen.py)
    return form


for innen, aussen in UNTER:
    unter_form(bpy.data.objects[innen], bpy.data.objects[aussen])

# „Arme locker“ (Positions-Studio, arme_anlegen in modell_aufnahmen.py): mit 8° vom Lot drücken die Finger bis 2,5 cm
# in die Hose – ab 12° sind die Hände frei
for rig in [o for o in bpy.data.objects if o.type == "ARMATURE"]:
    rig["ki_arme_grad"] = 12.0

# Kacheln im Studio: Titel, Farben – das Bikini-Unterteil bleibt immer an
STUECKE = {
    "Jacket_Geo": ("Jacke", [("Marine", "#141d33"), ("Bordeaux", "#3f121b"), ("Camel", "#6b4d2e")]),
    "Blouse_Geo": ("Bluse", [("Hellblau", "#3d6aa8"), ("Rosé", "#9c5560"), ("Schwarz", "#121212")]),
    "Pants_Geo": ("Hose", [("Marine", "#141d33"), ("Bordeaux", "#3f121b"), ("Camel", "#6b4d2e")]),
    "Shoes_Geo": ("Schuhe", [("Braun", "#36200f"), ("Bordeaux", "#3f121b"), ("Nude", "#a88a6c")]),
    "Bra_Geo": ("Bikini-Oberteil", [("Marine", "#141d33"), ("Bordeaux", "#3f121b"), ("Sand", "#9c7f5e")]),
    "Panty_Geo": ("Bikini-Unterteil", [("Marine", "#141d33"), ("Bordeaux", "#3f121b"), ("Sand", "#9c7f5e")]),
    "EyeGluss_Geo": ("Brille", []),
    "Neckless_Geo": ("Kette", []),
    "EarRing_Geo": ("Ohrringe", []),
}
for name, (titel, farben) in STUECKE.items():
    obj = bpy.data.objects.get(name)
    if obj is None:
        raise SystemExit(f"„{name}“ fehlt in der Datei.")
    obj["ki_titel"] = titel
    if farben:
        obj["ki_farben"] = json.dumps([{"name": n, "farbe": f} for n, f in farben], ensure_ascii=False)
        mittel = mittlere_helligkeit(obj)
        if mittel:
            obj["ki_mittel"] = mittel
    print(f"[teilen] {name}: {titel}, Mittel {obj.get('ki_mittel')}", flush=True)
# Inhaltsregel „geschmackvoll“ (Hendrik 21.11./26.11.2026): zwei Paare, von jedem bleibt immer eins an – Bikini-
# Oberteil ODER Jacke, Bikini-Unterteil ODER Hose. Ein Stück ist nur ablegbar, solange sein Gegenstück getragen wird
# (ki_pflicht_ohne – modell_aufnahmen.py); das Studio zieht beim Ablegen des letzten das Gegenstück an.
bpy.data.objects["Bra_Geo"]["ki_pflicht_ohne"] = "Jacket_Geo"
bpy.data.objects["Jacket_Geo"]["ki_pflicht_ohne"] = "Bra_Geo"
bpy.data.objects["Panty_Geo"]["ki_pflicht_ohne"] = "Pants_Geo"
bpy.data.objects["Pants_Geo"]["ki_pflicht_ohne"] = "Panty_Geo"
for paar_name in ("Panty_Geo", "Pants_Geo"):
    if "ki_immer_an" in bpy.data.objects[paar_name]:
        del bpy.data.objects[paar_name]["ki_immer_an"]
# der Blusen-Einsatz wirkt nur unter der Jacke: ohne Jacke bleibt er weg (modell_aufnahmen.py, Studio)
bpy.data.objects["Blouse_Geo"]["ki_nur_mit"] = "Jacket_Geo"

bpy.context.scene["ki_abgeleitet_von"] = os.path.basename(quelle)
os.makedirs(os.path.dirname(ziel), exist_ok=True)
bpy.context.preferences.filepaths.save_version = 0  # keine .blend1 neben der abgeleiteten Datei
bpy.ops.wm.save_as_mainfile(filepath=ziel, relative_remap=True, compress=True)
print(f"[teilen] gespeichert: {ziel}", flush=True)
