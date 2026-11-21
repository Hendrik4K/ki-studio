"""Feinregler fürs Aussehen der DAZ-Figuren (Kleiderschrank K4, Hendrik 21.11.2026).

Die Regler stehen in aussehen.json unter „feinregler“ (id, bereich, min, max); das Rezept trägt nur, was nicht 0 ist:
  feinregler  {"lippenfuelle": -1…1, "lippenglanz": -1…1, "naegelglanz": -1…1, "hautstruktur": -1…1,
               "wangenroete": 0…1}
daz_figur.py backt sie beim Figurbau fest ein (eigene gw-*.blend je Wahl, wie Make-up und Nagellack):
  lippenfuelle   Genesis-9-Grundformen der Lippendicke (Head Asymmetry, beide Seiten gleich) – über formen_einbacken
  lippenglanz    −1 matt … +1 nasser Glanz, nur auf den Lippen (Maske des Amelia-Lipgloss, Genesis-9-Grund-UV)
  naegelglanz    −1 matt … +1 Hochglanz auf Finger- und Fußnägeln (mit oder ohne Lack)
  hautstruktur   −1 glatt … +1 doppeltes Poren-Relief (Normal-/Detail-Normal-Maps der Haut)
  wangenroete    0 … 1: das Rouge Amelia 03 in seiner Stärke; hat das Make-up schon ein Rouge, wird dieses verstärkt
Pigmente, Sommersprossen oder Unreinheiten gibt es nicht: die Bibliothek hat dafür keine Genesis-9-Ebenen.

Reines Python bis auf anwenden() (braucht bpy) – daz_auftrag.py liest nur werte_von().
"""
import json
import os

AUSSEHEN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "aussehen.json")
# Teile des Körpers mit Haut-Feinstruktur (nicht Nägel, Augen, Mund)
HAUT = ("head", "body", "torso", "arms", "legs", "gens", "face", "ears", "lips")
WANGEN_STAERKE = 1.3  # Regler 1 = das Rouge etwas kräftiger als geliefert


def liste():
    try:
        with open(AUSSEHEN, encoding="utf-8") as fh:
            return json.load(fh).get("feinregler", [])
    except (OSError, ValueError):
        return []


def eintrag(id_):
    return next((e for e in liste() if e.get("id") == id_), None)


def werte_von(wahl):
    """Die Feinregler eines Auftrags, geprüft gegen aussehen.json: unbekannte ids fallen weg, Werte werden auf ihren
    Bereich begrenzt und gerundet, 0 fällt weg. Leer → {}."""
    if not isinstance(wahl, dict):
        return {}
    fertig = {}
    for e in liste():
        try:
            w = float(wahl.get(e["id"]))
        except (TypeError, ValueError):
            continue
        if w != w:  # NaN
            continue
        w = round(max(float(e.get("min", -1)), min(float(e.get("max", 1)), w)), 2)
        if w:
            fertig[e["id"]] = w
    return fertig


def formen(feinregler):
    """Formen der Feinregler (Lippenfülle) → {DAZ-Form: Wert}, für formen_einbacken."""
    werte = {}
    for id_, w in (feinregler or {}).items():
        e = eintrag(id_)
        for form, faktor in ((e or {}).get("morphs") or {}).items():
            werte[form] = max(-1.0, min(1.0, werte.get(form, 0.0) + float(faktor) * float(w)))
    return {k: round(v, 4) for k, v in werte.items() if abs(v) > 1e-4}


def rouge_preset(feinregler, makeup_presets):
    """Wangenröte ohne eigenes Rouge im Make-up: das Rouge-Preset, das unter die anderen Schichten kommt – sonst None."""
    if not (feinregler or {}).get("wangenroete"):
        return None
    flach = []
    for p in makeup_presets or []:
        flach += list(p) if isinstance(p, (list, tuple)) else [p]
    if any("blush" in str(p).lower() for p in flach):
        return None
    return (eintrag("wangenroete") or {}).get("preset")


# ---------------------------------------------------------------- Blender

def _verbinde(nt, quelle, eingang):
    if isinstance(quelle, (int, float)):
        eingang.default_value = quelle
    else:
        nt.links.new(quelle, eingang)


def _mal(nt, a, b):
    m = nt.nodes.new("ShaderNodeMath")
    m.operation = "MULTIPLY"
    m.use_clamp = True
    for i, x in enumerate((a, b)):
        _verbinde(nt, x, m.inputs[i])
    return m.outputs[0]


def _hin_zu(nt, eingang, ziel, faktor):
    """Einen Zahl-Eingang weich auf einen Zielwert ziehen: wert·(1−f) + ziel·f (f: Zahl oder Masken-Ausgabe)."""
    if eingang is None:
        return
    m = nt.nodes.new("ShaderNodeMix")
    m.data_type = "FLOAT"
    m.clamp_factor = True
    m.label = "KI Feinregler"
    if eingang.is_linked:
        nt.links.new(eingang.links[0].from_socket, m.inputs[2])
    else:
        m.inputs[2].default_value = eingang.default_value
    m.inputs[3].default_value = ziel
    _verbinde(nt, faktor, m.inputs[0])
    nt.links.new(m.outputs[0], eingang)


def _eingang(knoten, name):
    return knoten.inputs[name] if name in knoten.inputs else None


def _zwei_keulen(nt):
    """DAZ-Glanzschicht (Dual Lobe) – Gruppen mit „Fac“."""
    return [g for g in nt.nodes if g.type == "GROUP" and g.node_tree and "Dual Lobe" in g.node_tree.name
            and "Fac" in g.inputs]


def _glanz(nt, g, faktor=1.0, coat_rauheit=0.03):
    """g > 0: glänzender (Klarlack darüber, die DAZ-Glanzschicht glatter), g < 0: matter (kein Klarlack, die
    DAZ-Glanzschicht schwächer und rauer) – faktor: Maske (Ausgabe) oder 1. In den gebauten Figuren kommt der Glanz
    der Haut und Nägel aus der Gruppe „DAZ Dual Lobe PBR“ (Fac, Roughness 1/2); der Principled-Glanz ist aus
    (Specular IOR Level 0), der Klarlack (Coat) wirkt trotzdem (CPU-Test 21.11.2026)."""
    staerke = _mal(nt, faktor, abs(g)) if not isinstance(faktor, (int, float)) else abs(g) * faktor
    for b in [n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"]:
        if g > 0:
            _hin_zu(nt, _eingang(b, "Coat Weight"), 1.0, staerke)
            _hin_zu(nt, _eingang(b, "Coat Roughness"), coat_rauheit, staerke)
        else:
            _hin_zu(nt, _eingang(b, "Coat Weight"), 0.0, staerke)
    for k in _zwei_keulen(nt):
        if g > 0:
            for name in ("Roughness 1", "Roughness 2"):
                _hin_zu(nt, _eingang(k, name), 0.18, staerke)
        else:
            _hin_zu(nt, k.inputs["Fac"], 0.0, _mal(nt, staerke, 0.85) if not isinstance(staerke, float)
                    else staerke * 0.85)
            for name in ("Roughness 1", "Roughness 2"):
                _hin_zu(nt, _eingang(k, name), 0.85, staerke)


def _kopf_slot(body):
    return next((s for s in body.material_slots if s.material and s.material.use_nodes
                 and s.material.name.split(".")[0] in ("Head", "KI Head")), None)


def _lippen_maske(nt, log):
    """Die Lippen-Maske (Top-Coat-Maske des Amelia-Lipgloss) als Ausgabe im Kopf-Material – oder None."""
    import bpy
    from daz_gemeinsam import pfad_in_bibliothek, schminke_teile
    pfad = pfad_in_bibliothek((eintrag("lippenglanz") or {}).get("maske", ""))
    if not pfad:
        log("Lippenglanz: Maske fehlt in der Bibliothek")
        return None
    aus = None
    for teil in schminke_teile(pfad):
        for rel, staerke in (teil.get("glanz") or {}).get("maske", []):
            echt = pfad_in_bibliothek(rel)
            if not echt:
                continue
            n = nt.nodes.new("ShaderNodeTexImage")
            n.image = bpy.data.images.load(echt, check_existing=True)
            n.image.colorspace_settings.name = "Non-Color"
            ebene = _mal(nt, _mal(nt, n.outputs["Color"], n.outputs["Alpha"]), float(staerke))
            if aus is None:
                aus = ebene
            else:
                m = nt.nodes.new("ShaderNodeMath")
                m.operation = "MAXIMUM"
                nt.links.new(aus, m.inputs[0])
                nt.links.new(ebene, m.inputs[1])
                aus = m.outputs[0]
    return aus


def anwenden(rig, body, feinregler, log=print, rouge_eigen=False):
    """Die Material-Regler (Lippenglanz, Nagelglanz, Hautstruktur, Wangenröte) fest in die Figur. Nach Nagellack und
    Make-up aufrufen (die Rouge-Schicht legt schminke_setzen, hier wird nur ihre Stärke geregelt; rouge_eigen: das
    Rouge kam nur für den Regler dazu, siehe rouge_preset). Gibt eine Liste dessen, was gesetzt wurde."""
    feinregler = feinregler or {}
    fertig = []

    g = float(feinregler.get("lippenglanz") or 0)
    slot = _kopf_slot(body)
    if g and slot:
        if not slot.material.name.startswith("KI "):
            slot.material = slot.material.copy()
        nt = slot.material.node_tree
        maske = _lippen_maske(nt, log)
        if maske is not None:
            _glanz(nt, g, maske, coat_rauheit=0.08)
            fertig.append("Lippen %s %d %%" % ("glänzend" if g > 0 else "matt", abs(g) * 100))

    g = float(feinregler.get("naegelglanz") or 0)
    if g:
        n = 0
        for s in body.material_slots:
            m = s.material
            if not (m and m.use_nodes and "nail" in m.name.lower()):
                continue
            s.material = m = m.copy()
            _glanz(m.node_tree, g)
            n += 1
        fertig.append("Nägel %s %d %% (%d Materialien)" % ("glänzend" if g > 0 else "matt", abs(g) * 100, n))

    s = float(feinregler.get("hautstruktur") or 0)
    if s:
        f = max(0.0, 1.0 + s)
        n = 0
        for m in {sl.material for sl in body.material_slots if sl.material and sl.material.use_nodes}:
            name = m.name.lower()
            if "nail" in name or not any(h in name for h in HAUT):
                continue
            for k in m.node_tree.nodes:
                staerke = None
                if k.type in ("NORMAL_MAP", "BUMP"):
                    staerke = _eingang(k, "Strength")
                elif k.type == "GROUP" and k.node_tree and any(w in k.node_tree.name for w in ("Normal", "Bump")):
                    staerke = _eingang(k, "Strength")
                if staerke is not None and not staerke.is_linked:
                    staerke.default_value *= f
                    n += 1
        fertig.append("Hautstruktur ×%.2f (%d Regler)" % (f, n))

    w = float(feinregler.get("wangenroete") or 0)
    if w and slot:
        nt = slot.material.node_tree
        n = 0
        for mix in [k for k in nt.nodes if k.type == "MIX" and "Blush" in (k.label or "")]:
            ein = mix.inputs["Factor"]
            if not ein.is_linked:
                continue
            # eigenes Rouge (nur für den Regler) bis WANGEN_STAERKE, ein Rouge aus dem Make-up bis doppelt so kräftig
            faktor = w * WANGEN_STAERKE if rouge_eigen else 1.0 + w
            nt.links.new(_mal(nt, ein.links[0].from_socket, faktor), ein)
            n += 1
        fertig.append("Wangenröte %d %% (%d Schichten)" % (w * 100, n))
    if fertig:
        rig["ki_feinregler"] = json.dumps(feinregler, sort_keys=True)
    return fertig
