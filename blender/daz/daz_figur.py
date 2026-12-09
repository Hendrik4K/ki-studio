"""DAZ-Figur (Genesis 9) ohne DAZ Studio nach Blender holen und als .blend speichern.

Aufruf (Prozessor, keine Grafikkarte nötig):
  OCIO=~/ki-studio/kleidung3d/ocio/config.ocio blender --background \
      --python ~/ki-studio/blender/daz/daz_figur.py -- rezept.json ausgabe.blend

Das Rezept (JSON) nennt Pfade relativ zur DAZ-Bibliothek ~/ki-studio/Bibliothek/DAZ/Inhalte:
  figur              Charakter-Datei (.duf), z. B. „People/Genesis 9/Characters/CHT Eight 9 Feminine.duf“
  kleidung           Liste von Kleidungs-.duf (Outfit, Schuhe …)
  haar               Liste von Haar-.duf
  haarfarbe          blond, hellblond, dunkelblond, braun, schwarz, rot, grau (optional)
  material_ersatz    {Materialname: Preset-.duf} – z. B. Brauenfarbe (optional)
  augen              Augenfarbe, id aus augen.json ("01"–"16", optional) – wird fest eingebacken
  naegel             Nagellack "#rrggbb" (optional) – wird fest eingebacken
  kleidung_farbe     Liste von Material-Presets (.duf) für Kleidung – jede Farbe landet auf den Teilen, die ihre
                     Materialnamen tragen (optional; ohne: die Farbe, mit der das Stück geliefert wird)
  brauen             Augenbrauenfarbe, id aus aussehen.json („brauen“) – ersetzt die an die Haarfarbe gekoppelte (optional)
  lippen, makeup, lidstrich   ids aus aussehen.json – Make-up-Schichten übereinander auf dem Kopf (optional);
                     lidstrich darf auch "#rrggbb" sein (eigene Farbe)
  grundierung, rouge, lidschatten   Make-up in Einzelteilen, ids aus aussehen.json (22.11.2026, optional)
  brauenform         Brauen-Stil, id aus aussehen.json („brauenform“) – ersetzt die Brauen der Figur (optional)
  feinregler         {"lippenfuelle", "lippenglanz", "naegelglanz", "hautstruktur", "wangenroete": Wert} – siehe
                     daz_feinregler.py (optional)
  kopf               Kopf-Mischung {"kat": 0…1, "amala": …, "laura": …} (optional)
  koerper            {"groesse": -1…1, "beine": 0…1, "schultern": 0…1, "oberkoerper": 0…1} (optional) – mit Skelett
  schichten          {Kleidungs-.duf: 0…4} – Schicht je Stück (0 Unterwäsche … 4 außen); fehlt ein Stück: Vorschlag aus
                     dem Namen (daz_bibliothek.schicht_vorschlag). Importiert wird von innen nach außen (optional)
  abstand_mm         Abstand der Schichten in mm (0–5, Standard 2): jedes Stück wird um Schicht-Faktor × Abstand von
                     der Haut weg aufgebläht – mit der Form „Expand All“ des Herstellers (optional)
  stoff              {Kleidungs-.duf: {hell, satt, glanz, abstand, formen}} – Stoff-Regler je Stück aus dem
                     Kleiderschrank, siehe daz_stoff.py (optional)
  anatomie           Liste von Anatomie-.duf (Geografts, z. B. „People/Genesis 9/Anatomy/Chrryt/CHT Eight 9 Anatomical
                     Elements Female.duf“) – nur bei ausgeschaltetem FSK-18-Schutz (daz_auftrag.anatomie_teile, optional)
  gelenkkorrekturen  true/false – Genesis-9-JCMs für natürliche Gelenke, auch für Finger und Zehen, dazu die
                     eigenen Korrekturen des Charakters (z. B. Eight: CHTCBS…/CHTMCM…) (Standard: true)

Augen, Mund, Wimpern, Tränenfilm und Brauen holt das Skript selbst aus der Charakter-Datei
(DAZ lädt sie dort per Nachladeskript, das der Importer nicht kennt).
"""
import json
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from daz_gemeinsam import (ABSTAND_STANDARD, INHALT, abstand_setzen, aktiv, argumente, augen_setzen,  # noqa: E402
                           aussehen_eintrag, ctrlmd_reparieren, duf_laden, formen_einbacken, formen_werte,
                           fusspose_anwenden, fusspose_aus_kleidung, importer, log, naegel_setzen, pfad_in_bibliothek,
                           schicht_vorschlag, schminke_schichten, schminke_setzen, treiber_merken,
                           treiber_wiederherstellen)
import daz_materialien  # noqa: E402
import daz_feinregler  # noqa: E402  (Kleiderschrank K4)
import daz_farbzonen  # noqa: E402  (Material-Zonen: Schriftzug, Stitches – 26.11.2026)

SETTINGS, API, MORPHING = importer()
if os.environ.get("KI_DAZ_SCHNELL", "1") != "0":  # 30.11.2026: Haare 146 s → wenige s, gleiches Ergebnis
    import daz_schnell
    daz_schnell.einschalten()
GS, LS = SETTINGS.GS, SETTINGS.LS

# Importer-Fehler (morphing.py, CustomMorphLoader.findPropGroup): getattr(self.obj, "DazFacs") statt
# getattr(dazRna(self.obj), …) → Fabrices Charakterform verweist auf FACS-Formen und der Import bricht ab (21.11.2026).
_prop_gruppe_finden = MORPHING.CustomMorphLoader.findPropGroup


def _prop_gruppe(self, prop, asset):
    if self.obj is not None and self.morphset != "Custom":
        return getattr(MORPHING.dazRna(self.obj), "Daz%s" % self.morphset)
    return _prop_gruppe_finden(self, prop, asset)


MORPHING.CustomMorphLoader.findPropGroup = _prop_gruppe


def importiere(pfad, aktives=None, **opt):
    vorher = set(bpy.data.objects)
    if aktives:
        aktiv(aktives)
    LS.message = ""
    r = bpy.ops.daz.easy_import_daz(directory=os.path.dirname(pfad), files=[{"name": os.path.basename(pfad)}],
                                    fitMeshes="MORPHED", **opt)
    neu = [o for o in bpy.data.objects if o not in vorher]
    log("Import", os.path.basename(pfad), r, "→", len(neu), "Objekte", ("| " + LS.message[:140]) if LS.message else "")
    return neu


def nachladeteile(figur_duf):
    """Augen, Mund, Wimpern … aus dem DAZ-Nachladeskript (Character Addon Loader) der Charakter-Datei."""
    teile, presets = [], []
    for ex in figur_duf.get("scene", {}).get("extra", []):
        addons = ex.get("settings", {}).get("PostLoadAddons", {}).get("value", {})
        for eintrag in addons.values():
            v = eintrag.get("value", {})
            if v.get("AssetFile"):
                teile.append(v["AssetFile"])
            mat = v.get("Presets", {}).get("value", {}).get("Mat", {}).get("value", {}).get("PresetFile")
            if mat:
                presets.append(mat)
    return teile, presets


# Standard-Ordner von Genesis 9, die der Importer selbst lädt (JCMs, Flexionen, FACS …) – dort nicht suchen
STANDARD_MORPHORDNER = {"base correctives", "base feminine 9", "base masculine 9", "base flexions", "base pose",
                        "base pose details", "facs", "facs details", "facs plus", "facsexpressions", "powerpose"}


def eigene_korrekturen(figur_duf):
    """Eigene Korrekturformen des Charakters (Eight: CHTCBS…, CHTMCM…) – Gelenk- und Lid-Korrekturen, die DAZ
    automatisch mitlädt. Gesucht wird in den Morph-Ordnern, die die Charakter-Datei selbst nennt; „Baked Correctives“
    des Importers findet sie nicht (er kennt nur Namen wie body_cbs/pJCM)."""
    from urllib.parse import unquote
    ordner = set()
    for m in figur_duf.get("scene", {}).get("modifiers", []):
        url = unquote(m.get("url", "").split("#")[0])
        if "/Morphs/" in url and os.path.basename(os.path.dirname(url)).lower() not in STANDARD_MORPHORDNER:
            ordner.add(os.path.dirname(url))
    funde = {}
    for rel in sorted(ordner):
        pfad = pfad_in_bibliothek(rel)
        if not pfad or not os.path.isdir(pfad):
            continue
        dateien = sorted(f for f in os.listdir(pfad) if f.lower().endswith(".dsf") and not f.lower().startswith(
            ("body_cbs", "basefeminine", "basemasculine", "facs")) and ("CBS" in f.upper() or "MCM" in f.upper()))
        if dateien:
            funde[pfad] = dateien
    return funde


def charakter_praefixe(figur_duf):
    """„Fabrice_“ aus dem Regler „Fabrice_figure_ctrl_Character“ der Charakter-Datei."""
    return [m["url"].split("#")[-1][:-len("figure_ctrl_Character")] for m in figur_duf.get("scene", {}).get("modifiers", [])
            if m.get("url", "").endswith("_figure_ctrl_Character")]


def charakterformen(figur_duf):
    """DAZ-Original-Figuren (Amala, Kat, Laura, Fabrice, Matt, Ty): der Importer legt nur den Regler
    „<Name>_figure_ctrl_Character“ an, nicht die Formen <Name>_body_bs_body / <Name>_head_bs_Head (die hängen per Formel
    in der eigenen Datei am Regler) → ohne sie sieht die Figur aus wie die Grundfigur. Gesucht wird im Ordner des Reglers.
    Aus der Hülle des Kleidungs-Shootings übernommen (21.11.2026)."""
    from urllib.parse import unquote
    funde = {}
    for m in figur_duf.get("scene", {}).get("modifiers", []):
        url = unquote(m.get("url", "").split("#")[0])
        if not url.endswith("_figure_ctrl_Character.dsf"):
            continue
        praefix = os.path.basename(url)[:-len("figure_ctrl_Character.dsf")]
        pfad = pfad_in_bibliothek(os.path.dirname(url))
        if pfad and os.path.isdir(pfad):
            dateien = sorted(f for f in os.listdir(pfad)
                             if f.lower().endswith(".dsf") and f.startswith(praefix) and "_bs_" in f)
            if dateien:
                funde.setdefault(pfad, []).extend(dateien)
    return funde


def charakterformen_an(rig, figur_duf):
    """Die mitgeladenen Charakterformen auf 1 stellen (DAZ: die Figur steht mit voller Charakterform da)."""
    an = []
    for p in charakter_praefixe(figur_duf):
        for k in list(rig.keys()):
            if k.startswith(p) and "_bs_" in k and not k.endswith("(fin)"):
                rig[k] = 1.0
                an.append(k)
    bpy.context.view_layer.update()
    return an


def haut_farbbild(body, log=print):
    """Haut grau: ohne DAZs PBRSkin-Shader lässt der Importer die Farbtextur (…_D_…) weg. Sie liegt neben der
    Streutextur (…_SSS_…) – in jedes Haut-Material an „Base Color“ stecken. (Die Skin-MAT-Vorlage über
    import_daz_materials zu laden zerstört die Material-Plätze des Körpers.) Aus der Hülle des Kleidungs-Shootings."""
    for slot in body.material_slots:
        m = slot.material
        if not (m and m.use_nodes):
            continue
        nt = m.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        sss = next((n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image and "_SSS_" in n.image.filepath), None)
        if not bsdf or not sss or bsdf.inputs["Base Color"].is_linked:
            continue
        pfad = bpy.path.abspath(sss.image.filepath.replace("_SSS_", "_D_"))
        if not os.path.isfile(pfad):
            log("Haut-Farbbild fehlt:", pfad)
            continue
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(pfad, check_existing=True)
        tex.location = (sss.location.x, sss.location.y + 300)
        if sss.inputs["Vector"].is_linked:  # gleiche UV-Kachel wie die Streutextur
            nt.links.new(sss.inputs["Vector"].links[0].from_socket, tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        log("Haut-Farbbild:", m.name, "←", os.path.basename(pfad))


def knochen_an_netz(rig, log=print):
    """Figuren mit eigener Größe: stehen die Knochen um mehr als 2 % neben dem Netz (Maß: Augenknochen gegen Mitte
    des Augen-Netzes), alle Knochen um den Fußboden zurückskalieren – sonst schwenken die Augen beim Blick in die
    Kamera aus dem Kopf. Am Knochen hängende Teile (Haar) bleiben, wo sie sind. Aus der Hülle des Kleidungs-Shootings."""
    augen = next((o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith("Genesis 9 Eyes")), None)
    if not augen or "l_eye" not in rig.data.bones:
        return None
    dg = bpy.context.evaluated_depsgraph_get()
    ev = augen.evaluated_get(dg)
    me = ev.to_mesh()
    z = sum((augen.matrix_world @ v.co).z for v in me.vertices) / len(me.vertices)
    ev.to_mesh_clear()
    f = z / (rig.matrix_world @ rig.data.bones["l_eye"].head_local).z
    if abs(f - 1) < 0.02:
        return round(f, 3)
    am_knochen = [(o, o.matrix_world.copy()) for o in bpy.data.objects if o.parent == rig and o.parent_type == "BONE"]
    aktiv(rig)
    bpy.ops.object.mode_set(mode="EDIT")
    for eb in rig.data.edit_bones:
        eb.head *= f
        eb.tail *= f
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()
    for o, welt in am_knochen:
        o.matrix_world = welt
    bpy.context.view_layer.update()
    log("Knochen um Faktor %.3f an das Netz angepasst" % f)
    return round(f, 3)


def regler_aus_datei(figur_duf):
    """Werte der Charakter-Regler (z. B. CTRLCHTEight = 1) aus den Modifikatoren der Charakter-Datei."""
    werte = {}
    for m in figur_duf.get("scene", {}).get("modifiers", []):
        kanal = m.get("channel") or {}
        wert = kanal.get("current_value", kanal.get("value"))
        if isinstance(wert, (int, float)) and wert:
            frag = m.get("url", "").split("#")[-1]
            werte[m.get("id", frag)] = (frag, float(wert))
    return werte


def regler_setzen(rig, werte):
    """Der Importer legt Regler mit DAZ-Endung an (CTRLCHTEight-0xa63e39d) und setzt den Wert unter dem
    Kurznamen – hier wird der Wert auf die echte Eigenschaft übertragen."""
    gesetzt = []
    for kurz, (frag, wert) in werte.items():
        for k in list(rig.keys()):
            if k in (frag,) or (k.startswith(kurz + "-") and not k.endswith("(fin)")):
                if abs(float(rig[k]) - wert) > 1e-6:
                    rig[k] = wert
                    gesetzt.append((k, wert))
    return gesetzt


def massstab_festhalten(rig):
    """Manche Charaktere (Fabrice: „General Scale“ +6 %) vergrößern in DAZ die ganze Figur. Der Importer macht daraus
    Treiber auf den Maßstab des Skeletts – damit kommen zwei seiner Schritte nicht klar: merge_rigs vergrößert den
    Körper ein zweites Mal (1,06² statt 1,06), make_hair setzt die Regler auf 0 → Maßstab Y = 0 → „matrix does not
    have an inverse“ (21.11.2026). Darum: Treiber entfernen, bei Maßstab 1 bauen wie jede andere Figur und den Wert
    erst am Ende fest aufs Skelett legen. Gibt den DAZ-Maßstab zurück (None, wenn das Skelett keine solchen Treiber hat)."""
    treiber = [fc for fc in (rig.animation_data.drivers if rig.animation_data else []) if fc.data_path == "scale"]
    if not treiber:
        return None
    bpy.context.view_layer.update()
    massstab = tuple(rig.scale)
    for fc in list(treiber):
        rig.driver_remove("scale", fc.array_index)
    rig.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()
    return massstab


def zusatzform(ob, dsf_pfad, wert):
    """DAZ-Morph (.dsf) direkt als feste Form auf ein Kleidungsstück legen (z. B. „Legging Bootooth Fix“)."""
    d = duf_laden(dsf_pfad)
    mod = d["modifier_library"][0]
    werte = mod.get("morph", {}).get("deltas", {}).get("values", [])
    if not ob.data.shape_keys:
        ob.shape_key_add(name="Basis", from_mix=False)
    name = "KI " + (mod.get("channel", {}).get("label") or mod.get("id"))
    sk = ob.shape_key_add(name=name, from_mix=False)
    basis = ob.data.shape_keys.key_blocks[0]
    n = len(ob.data.vertices)
    for idx, x, y, z in werte:
        idx = int(idx)
        if idx < n:
            sk.data[idx].co = basis.data[idx].co + 0.01 * __import__("mathutils").Vector((x, -z, y))
    sk.value = wert
    return name


def dual_lobe_farbe(objekte, pfad):
    """DAZ-Haar mit dem „Blended Dual Lobe Hair“-Shader (Mavick): die Farbe steht in „Hair Root/Tip Color“, die der
    Importer nicht übernimmt – ohne das blieben alle Farben gleich hell. Die Wurzelfarbe (80 %, wie DAZs „Root To Tip
    Bias“) wird mit dem vorhandenen Strähnenbild multipliziert. Gibt die Zahl der gefärbten Materialien zurück."""
    werte = daz_materialien.preset_lesen(pfad)
    gefaerbt = 0
    for ob in objekte:
        for mat in ob.data.materials:
            k = werte.get(daz_materialien.grundname(mat.name)) if mat else None
            wurzel = ((k or {}).get("Hair Root Color") or {}).get("wert")
            if not wurzel or not mat.use_nodes:
                continue
            spitze = (k.get("Hair Tip Color") or {}).get("wert") or wurzel
            farbe = [0.8 * w + 0.2 * t for w, t in zip(daz_materialien._lin(wurzel), daz_materialien._lin(spitze))]
            baum = mat.node_tree
            bsdf = next((n for n in baum.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if not bsdf:
                continue
            eingang = bsdf.inputs["Base Color"]
            alt = baum.nodes.get("KI Haarfarbe")
            if alt:  # zweite Farbe auf dasselbe Haar: nur den Wert tauschen
                alt.inputs[2].default_value = (*farbe, 1)
            elif eingang.is_linked:
                quelle = eingang.links[0].from_socket
                mix = baum.nodes.new("ShaderNodeMixRGB")
                mix.name = mix.label = "KI Haarfarbe"
                mix.blend_type, mix.inputs[0].default_value = "MULTIPLY", 1.0
                mix.inputs[2].default_value = (*farbe, 1)
                baum.links.new(quelle, mix.inputs[1])
                baum.links.new(mix.outputs[0], eingang)
            else:
                eingang.default_value = (*farbe, 1)
            gefaerbt += 1
    return gefaerbt


def anatomie_anfuegen(body, netze):
    """Geografts (Anatomie-Teile) an den Körper: über Geometry Nodes (useGeoNodes), damit das Körper-Netz seine
    Punkte behält – die HD-Feinform (daz_hd.py) und die Formen passen dann weiter. Klappt das nicht, bleiben die
    Teile eigene Netze am Skelett (sichtbar, nur ohne verdeckte Körperflächen) – die Figur wird trotzdem fertig."""
    try:
        aktiv(body, netze)
        r = bpy.ops.daz.merge_geografts(useGeoNodes=True)
        log("Anatomie-Teile angefügt:", [o.name for o in netze], r)
    except Exception as fehler:  # noqa: BLE001 – ohne Anfügen geht es weiter
        log("Anatomie-Teile bleiben eigene Netze:", fehler)


def main():
    args = argumente()
    rezept_pfad, ausgabe = args[0], args[1]
    with open(rezept_pfad, encoding="utf-8") as fh:
        rezept = json.load(fh)
    jcms = rezept.get("gelenkkorrekturen", True)

    GS.ercMethod = "ARMATURE_ALL"  # Charakterformen verschieben auch die Gelenke
    bpy.ops.wm.read_homefile(use_empty=True)

    figur_pfad = pfad_in_bibliothek(rezept["figur"])
    figur_duf = duf_laden(figur_pfad)
    teile, mat_presets = nachladeteile(figur_duf)
    form = aussehen_eintrag("brauenform", rezept.get("brauenform"))  # K4: ein anderer Brauen-Stil statt der eigenen
    if form and pfad_in_bibliothek(form["preset"]):
        teile = [t for t in teile if "eyebrows" not in t.lower()] + [form["preset"]]
        log("Brauenform:", form["name"])
    log("Nachladeteile:", [os.path.basename(t) for t in teile])

    # ignoreFingers=False: auch die Finger- und Zehen-JCMs (Importer-Standard lässt sie weg → flache Knöchel)
    neu = importiere(figur_pfad, useJcms=jcms, useFeminine=jcms, ignoreFingers=False)
    rig = next(o for o in neu if o.type == "ARMATURE")
    body = next(o for o in neu if o.type == "MESH" and o.parent == rig)
    daz_massstab = massstab_festhalten(rig)
    if daz_massstab:
        log("Figuren-Maßstab aus DAZ (General Scale), erst am Ende aufs Skelett:", daz_massstab)
    for ordner, dateien in charakterformen(figur_duf).items():  # Amala, Fabrice …: Körper- und Kopfform
        aktiv(rig)
        r = bpy.ops.daz.import_custom_morphs(directory=ordner, files=[{"name": f} for f in dateien])
        log("Charakterformen:", dateien, r, "an:", charakterformen_an(rig, figur_duf))
    if jcms:  # eigene Korrekturen des Charakters, vor dem Übertragen auf die Kleidung
        for ordner, dateien in eigene_korrekturen(figur_duf).items():
            aktiv(rig)
            r = bpy.ops.daz.import_custom_morphs(directory=ordner, files=[{"name": f} for f in dateien])
            log("Eigene Korrekturen:", os.path.basename(ordner), len(dateien), r)
    alle_formen = [k.name for k in body.data.shape_keys.key_blocks[1:]] if body.data.shape_keys else []
    gemerkt = treiber_merken(rig)  # Gelenkkorrekturen des Körpers, bevor Kleidung sie überschreiben kann

    # Kleidung von innen nach außen (Schicht 0 … 4), gleiche Schicht in der Reihenfolge des Rezepts
    schichten = {rel: schicht_vorschlag(rel) for rel in rezept.get("kleidung", [])}
    schichten.update({k: int(v) for k, v in (rezept.get("schichten") or {}).items() if k in schichten})
    kleidung = sorted(rezept.get("kleidung", []), key=lambda rel: schichten[rel])
    stuecke = []  # (rel, [neue Objekte]) – für den Abstand
    # FSK-18-Schutz aus (09.12.2026): Anatomie-Teile wie die Nachladeteile ans Skelett, vor der Kleidung
    anatomie = list(rezept.get("anatomie") or [])
    anatomie_netze = []
    for rel in teile + anatomie + kleidung + rezept.get("haar", []):
        pfad = pfad_in_bibliothek(rel)
        if pfad:
            neu_teil = importiere(pfad, rig)
            if rel in anatomie:
                anatomie_netze += [o for o in neu_teil if o.type == "MESH"]
                for o in anatomie_netze:
                    o["ki_anatomie"] = rel
            if rel in schichten:
                stuecke.append((rel, [o for o in neu_teil if o.type == "MESH"]))
                for o in stuecke[-1][1]:  # welches Stück das Netz ist – für die Stoff-Regler (daz_stoff.py, K3)
                    o["ki_kleidung"] = rel
        else:
            log("FEHLT in der Bibliothek:", rel)

    andere = [o for o in bpy.data.objects if o.type == "ARMATURE" and o != rig]
    if andere:
        aktiv(rig, andere)
        bpy.ops.daz.merge_rigs(useOnlySelected=True, useMergeNonConforming="ALL_RIGS")
    log("Skelette:", [o.name for o in bpy.data.objects if o.type == "ARMATURE"])

    # Formen übertragen: Gesichtsteile nur die Charakterform, Kleidung zusätzlich die Gelenkkorrekturen
    figurform = [n for n in alle_formen if not n.startswith(("body_cbs", "pJCM", "facs_cbs")) and "CBS" not in n]
    gesicht = [o for o in bpy.data.objects if o.type == "MESH" and any(
        s in o.name for s in ("Eyes", "Mouth", "Eyelashes", "Tear", "Eyebrows"))]
    rest = [o for o in bpy.data.objects if o.type == "MESH" and o != body and o not in gesicht
            and len(o.data.polygons) > 0]
    # Figuren mit eigener Größe: landet die Größe beim Zusammenlegen der Skelette zusätzlich im Körper-Netz, überträgt
    # der Importer keine Formen („Apply object transformations first“) → Körper-Netz auf 1, die Größe trägt das Skelett
    netz_korrigiert = any(abs(v - 1) > 1e-4 for v in body.scale)
    if netz_korrigiert:
        log("Körper-Netz-Größe", tuple(round(v, 3) for v in body.scale), "→ 1")
        if body.animation_data:
            for fc in [f for f in body.animation_data.drivers if f.data_path == "scale"]:
                body.animation_data.drivers.remove(fc)
        body.scale = (1, 1, 1)
        bpy.context.view_layer.update()
    MORPHING.transferShapesToMeshes(bpy.context, body, gesicht, figurform, useDrivers=True, useOverwrite=False)
    MORPHING.transferShapesToMeshes(bpy.context, body, rest, alle_formen, useDrivers=True, useOverwrite=False)
    log("Formen übertragen:", len(figurform), "aufs Gesicht,", len(alle_formen), "auf", len(rest), "Kleidungsteile")
    if anatomie_netze:
        anatomie_anfuegen(body, anatomie_netze)

    for z in rezept.get("zusatzformen", []):
        ob = next((o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith(z["objekt"])), None)
        pfad = pfad_in_bibliothek(z["datei"])
        if ob and pfad:
            log("Zusatzform:", ob.name, "←", zusatzform(ob, pfad, float(z.get("wert", 1))))
        else:
            log("Zusatzform nicht gefunden:", z)

    # Importer-Fehler #125 (21.11.2026): Gelenkkorrekturen, die die Kleidung vom Knochen abgehängt hat, wieder anhängen
    log("Gelenkkorrekturen des Körpers zurück:", treiber_wiederherstellen(rig, gemerkt))
    log("Kleidungs-Regler an die Knochen (CTRLMD):", ctrlmd_reparieren(rig))

    log("Regler:", regler_setzen(rig, regler_aus_datei(figur_duf)))
    API.update_drivers(rig)
    for m in bpy.data.objects:
        if m.type == "MESH" and m.data.shape_keys:
            API.update_drivers(m)
    bpy.context.view_layer.update()
    aktiv(rig)
    # Fußhaltung der Schuhe (High Heels): DAZ setzt sie beim Anziehen, der Importer nicht – sonst steht der Fuß
    # flach im Absatzschuh (Hendrik, 20.11.2026). Gemerkt in der Figur, daz_render.py setzt sie nach jeder Pose neu.
    fuss = fusspose_aus_kleidung(rezept.get("kleidung", []))
    if fuss:
        rig["ki_fusspose"] = json.dumps(fuss)
        log("Fußhaltung der Schuhe:", {k: v for k, v in fuss.items() if any(abs(w) > 0.5 for w in v.values())},
            fusspose_anwenden(rig, fuss))
    # Kein bpy.ops.daz.morph_armature() hier: der Import passt das Skelett schon an die Figur an. Ein zweiter
    # Aufruf verschiebt die Gelenke doppelt (Eight: Finger 6 cm neben dem Netz, Streifen beim Biegen).

    # Haar: dForce-Linien → Blender-Haarkurven, am Kopf befestigt
    straehnen = [o for o in bpy.data.objects if o.type == "MESH" and not o.data.polygons and o.data.edges]
    if straehnen:
        import daz_schnell
        log("Haar-Bausteine geladen:", daz_schnell.haar_bausteine())
    for haar in straehnen:
        kappe = next((o for o in bpy.data.objects if o.type == "MESH" and o.parent == rig and o.data.polygons
                      and ("Cap" in o.name or "Scalp" in o.name)), body)
        aktiv(haar, [kappe])
        r = bpy.ops.daz.make_hair(strandType="LINE", output="HAIR_CURVES", useHeadParent=True, keepMaterial=True)
        log("Haar umgewandelt:", haar.name, "→", r)
        if haar.name in bpy.data.objects:
            bpy.data.objects.remove(haar)
    if rezept.get("haarfarbe"):
        hm = daz_materialien.haar_material(rezept["haarfarbe"])
        for o in bpy.data.objects:
            if o.type == "CURVES":
                o.data.materials.clear()
                o.data.materials.append(hm)

    # Kopf-Mischung, Größe und Proportionen: Formen fest einbacken, Skelett mitführen (nach dem Haar – das hängt am
    # Kopfknochen und wandert so mit)
    lippenform = daz_feinregler.formen(rezept.get("feinregler"))  # K4: Lippenfülle
    if rezept.get("kopf") or rezept.get("koerper") or lippenform:
        werte, skala = formen_werte(rezept.get("kopf"), rezept.get("koerper"))
        for form_name, w in lippenform.items():
            werte[form_name] = max(-1.0, min(1.0, werte.get(form_name, 0.0) + w))
        log("Formen:", werte, "Skala", skala)
        formen_einbacken(rig, body, werte, skala, log=log)

    # Schicht und Abstand: jedes Stück von der Haut weg aufblähen (nach den Körperformen, die Haut steht dann fest)
    abstand = max(0.0, min(5.0, float(rezept.get("abstand_mm", ABSTAND_STANDARD))))
    bpy.context.view_layer.update()
    abstand_setzen(stuecke, body, schichten, abstand, log=log, eigene=set(rezept.get("schichten") or {}))
    rig["ki_abstand_mm"] = abstand

    # Materialien: Presets der Nachladeteile, danach leere Materialien selbst bauen
    for preset in mat_presets:
        pfad = pfad_in_bibliothek(preset)
        if not pfad:
            continue
        ziele = [o for o in bpy.data.objects if o.type == "MESH" and (o == body or o in gesicht)
                 and "Eyebrows" not in o.name]
        aktiv(body if body in ziele else ziele[0], ziele)
        bpy.ops.daz.import_daz_materials(directory=os.path.dirname(pfad), files=[{"name": os.path.basename(pfad)}])
    haut_farbbild(body, log=log)
    presets = [p for p in (pfad_in_bibliothek(x) for x in mat_presets) if p]
    for teil in teile:  # die Standard-MAT-Presets der Nachladeteile als Rückfall
        mat = pfad_in_bibliothek(teil.replace(".duf", " MAT.duf"))
        if mat:
            presets.append(mat)
    ersatz = {m: pfad_in_bibliothek(p) for m, p in rezept.get("material_ersatz", {}).items() if pfad_in_bibliothek(p)}
    brauen = aussehen_eintrag("brauen", rezept.get("brauen"))  # eigene Brauenfarbe statt der zur Haarfarbe
    if brauen and pfad_in_bibliothek(brauen["preset"]):
        ersatz.update({"Eyebrows_Primary": pfad_in_bibliothek(brauen["preset"]),
                       "Eyebrows_Secondary": pfad_in_bibliothek(brauen["preset"])})
        log("Brauenfarbe:", brauen["name"])
    daz_materialien.leere_reparieren([o for o in bpy.data.objects if o.type == "MESH"], presets, ersatz, log=log)

    # Farben der Kleidung: das Preset auf die Teile, deren Materialien es nennt
    farb_pfade = []
    for preset in rezept.get("kleidung_farbe", []):
        pfad = pfad_in_bibliothek(preset)
        if not pfad:
            log("Farbe fehlt:", preset)
            continue
        farb_pfade.append(pfad)
    # Teil-Presets (nur Schriftzug, nur Stitches) in das volle Preset ihres Stücks einmischen – sonst baut der Importer
    # das Material nur aus dem Teil neu (26.11.2026, Girl Boxers)
    kleid_pfade = [p for p in (pfad_in_bibliothek(k) for k in rezept.get("kleidung", [])) if p]
    try:
        farb_pfade = daz_farbzonen.zusammenlegen(farb_pfade, kleid_pfade, log=log)
    except Exception as fehler:  # noqa: BLE001 – lieber wie bisher laden als gar nicht
        log("Farbzonen übersprungen:", repr(fehler))
    for pfad in farb_pfade:
        namen = set(daz_materialien.preset_lesen(pfad))
        def anteil(o):  # wie viele Materialien des Teils das Preset nennt
            alle = [daz_materialien.grundname(m.name) for m in o.data.materials if m]
            return sum(n in namen for n in alle) / len(alle) if alle else 0
        kandidaten = {o: anteil(o) for o in bpy.data.objects if o.type == "MESH" and o != body and o not in gesicht}
        # nur Teile, deren Materialien das Preset überwiegend nennt: Angie-Jeans und -Top haben beide ein „Yoke“ –
        # sonst färbt die Top-Farbe die Jeans mit (20.11.2026)
        bester = max(kandidaten.values(), default=0)
        ziele = [o for o, a in kandidaten.items() if a > 0 and a >= min(0.5, bester)]
        if not ziele:
            log("Farbe passt auf kein Teil:", os.path.basename(pfad))
            continue
        aktiv(ziele[0], ziele)
        r = bpy.ops.daz.import_daz_materials(directory=os.path.dirname(pfad), files=[{"name": os.path.basename(pfad)}])
        log("Farbe", os.path.basename(pfad), "→", [o.name for o in ziele], r)
        # Teile, bei denen der Importer einen Teil der Materialien leer lässt (z. B. Haare aus Flächen): alle
        # Materialien des Presets einheitlich selbst bauen – sonst bleibt ein Teil (der Pony) in der alten Farbe
        gemischt = [o for o in ziele if any(m and daz_materialien.ist_leer(m) for m in o.data.materials)]
        daz_materialien.leere_reparieren(gemischt, [pfad], {n: pfad for n in namen} if gemischt else None, log=log)
        daz_materialien.leere_reparieren([o for o in ziele if o not in gemischt], [pfad], log=log)
        n = dual_lobe_farbe(ziele, pfad)
        if n:
            log("Haarfarbe (Dual Lobe) aus", os.path.basename(pfad), "auf", n, "Materialien")
        daz_materialien.stoppel_matt(ziele, log=log)  # rasierte Seite nicht weiß (Mavick „Hair4“)

    # Augenfarbe und Nagellack fest in die Figur (dann haben sie alle Abläufe, die die .blend nutzen)
    if rezept.get("augen"):
        log("Augenfarbe Iris", rezept["augen"], ":", augen_setzen(rig, rezept["augen"]), "Bilder getauscht")
    if rezept.get("naegel"):
        log("Nagellack", rezept["naegel"], "auf", naegel_setzen(rig, body, rezept["naegel"]))
    schichten = schminke_schichten(rezept)  # 22.11.2026: Grundierung, Rouge, Lidschatten, (Set), Lippen, Lidstrich
    rouge = daz_feinregler.rouge_preset(rezept.get("feinregler"), schichten)  # K4: Wangenröte ohne eigenes Rouge
    if rouge:
        schichten.insert(0, rouge)
    if schichten:
        log("Make-up:", schminke_setzen(rig, body, schichten))
    if rezept.get("feinregler"):  # K4: Lippen- und Nagelglanz, Hautstruktur, Wangenröte
        log("Feinregler:", daz_feinregler.anwenden(rig, body, rezept["feinregler"], log=log, rouge_eigen=bool(rouge)))
    if netz_korrigiert:  # nur dann stehen die Knochen falsch (bei Kat misst das 7 %, obwohl die Knochen stimmen)
        log("Knochen gegen Augen-Netz, Faktor:", knochen_an_netz(rig, log=log))
    if daz_massstab:  # ganze Figur gleichmäßig: Körper, Kleidung und Haar hängen am Skelett
        rig.scale = tuple(s * m for s, m in zip(rig.scale, daz_massstab))
        log("Skelett-Maßstab:", tuple(round(s, 4) for s in rig.scale))
    rig.name = rezept.get("name", rig.name)
    rig["ki_studio_rezept"] = json.dumps(rezept, ensure_ascii=False)
    rig["ki_studio_koerper"] = body.name
    if rezept.get("stoff"):  # Stoff-Regler je Stück (Kleiderschrank K3): Farbe, Glanz, Abstand, eigene Formen
        from daz_stoff import stoff_anwenden
        stoff_anwenden(rezept["stoff"], log=log)
    os.makedirs(os.path.dirname(os.path.abspath(ausgabe)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=ausgabe, compress=True)
    log("Gespeichert:", ausgabe)


main()
