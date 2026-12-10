"""Erkennt, was in verlinkten DAZ-Ordnern liegt: Figuren, Kleidung, Haare, Posen, Räume.

Körper- und Gesichtsformen (Morph-Pakete) werden bewusst nicht angeboten (Hendrik, 19.11.2026).

Reines Python (kein Blender nötig):
  python3 ~/ki-studio/blender/daz/daz_bibliothek.py ausgabe.json [ordner …]

Ohne Ordner wird ~/ki-studio/Bibliothek/DAZ/Inhalte gelesen. Die Liste ist die Grundlage für den
„Goldenen Workflow“ im Studio; Vorschaubilder sind die, die DAZ neben jede Datei legt (.tip.png / .png) – bei Kleidung
das Bild an der grauen Puppe (Vorschau/kleidung, kleidung_vorschau.py), sobald es gerendert ist.
Für Räume mit vorbereiteter Blender-Datei (~/ki-studio/Bibliothek/DAZ/Blender/<Name>.json) kommen die Zimmer dazu.
"""
import gzip
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import daz_farbzonen as farbzonen  # noqa: E402

STANDARD = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Inhalte")
BLENDER = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Blender")
TYP = re.compile(rb'"type"\s*:\s*"([a-z_]+)"')

# Hausregel: geschmackvoll – Unterwäsche, Bikini und Anatomie-Teile werden nicht angeboten
# Spitzen-Unterwäsche (JMR Susane, SITB Bra) ist seit 20.11.2026 wieder da (Hendrik): Sie zählt nicht als Bedeckung
# (daz_auftrag.py), eine Figur nur in Unterwäsche liegt im Studio unter dem FSK-18-Sticker.
# Seit 09.12.2026 (Hendrik): Bikini, G9 Base Bra und Base Briefs (FSK18_TEILE) werden mit „fsk18“ markiert statt
# weggelassen – das Studio zeigt sie nur bei ausgeschaltetem FSK-18-Schutz, mit festem Schutz (kiste, Professor-Fassung)
# schickt der Server sie gar nicht erst (app/api/goldener-workflow).
FSK18_TEILE = ("bikini", "/g9 base bra", "base briefs",
               # Genesis 8 (09.12.2026), genauso: BH, Slip und Herren-Slip der Basic Wear, dazu das Set „Basic Wear 01“
               "/basic wear bra", "/basic wear panties", "/basic wear briefs", "/basic wear 01.duf")
TABU = ("anatomical", "/anatomy/", "gens", "nipple",
        # durchsichtige Material-Varianten („Opacity“) und „!Full Load“-Sets (alle Teile auf einmal) nicht anbieten
        "opacity", "!full load",
        # dForce-Physik-Testszenen (Fahne, Tuch, Ventilator) sind keine Räume (09.12.2026)
        "/scenes/dforce starter essentials/",
        # Genesis 8 (09.12.2026): Strähnen-Haar-Beispiele (Mohawk) baut der Importer nicht als Netz; Waffen-Posen
        "strand-based hair samples", "/props/")
# Teilposen und gespiegelte Posen bleiben in der Liste, aber in eigenen Gruppen
POSEN_GRUPPEN = [("Space Valkyrie Poses/Base Feminine", "Ganzkörper"), ("01 Full Body", "Ganzkörper"), ("02 Top", "Oberkörper"), ("03 Bottom", "Unterkörper"),
                 ("Arm", "Arme"), ("Leg", "Beine"), ("Head and Neck", "Kopf"), ("Feet", "Füße"), ("Eyes", "Augen"),
                 ("Hand", "Hände"), ("Base Poses", "Grundposen"), ("Expression", "Gesicht")]


# Schicht der Kleidung (21.11.2026): 0 Unterwäsche, 1 eng, 2 normal, 3 darüber, 4 außen/Zubehör. Beim Figurbau wird jedes
# Stück um Schicht × Abstand von der Haut weg aufgebläht (daz_gemeinsam.abstand_setzen) – innen nach außen. Der Vorschlag
# kommt aus dem Namen; das Studio zeigt ihn an jedem gewählten Stück und lässt ihn ändern.
ABSTAND_STANDARD = 2.0  # mm, Regler „Abstand“ im Kleiderschrank (0–5)
SCHICHT_REGELN = [
    (4, r"belt|g[uü]rtel|arm ?guard|bracer|helmet|helm|hat|cap|glasses|necklace|earring|bracelet|jewel|bag|holster|"
        r"scarf|harness"),
    (0, r"underwear|lingerie|bikini|bra|bralette|panty|panties|briefs|boxers|thong|undies|knickers"),
    (3, r"coat|jacket|vest|weste|blazer|sweater|pullover|hoodie|cardigan|cape|cloak|poncho|blouson"),
    # Oberteile wie die Hose (2): Ob ein Shirt über der Hose hängt (G9 Base Shirt, Wikinger-Hemd) oder in ihr steckt
    # (Angie Top), legt der Hersteller fest – gleiche Schicht behält das bei. Gemessen 21.11.2026: Shirt in Schicht 1
    # unter einer Hose in 2 schneidet sich kniend öfter mit ihr (Wikinger 543 statt 437 Flächen, Shorts 246 statt 209).
    (2, r"pants?|jeans|trousers|shorts|skirt|dress|kleid|bottom|blouse|overall|jumpsuit|boots?|shoes?|footwear|heels|"
        r"sneakers?|sandals?|pumps|shirt|tshirt|t-shirt|top|tank|tunic"),
    (1, r"legging|leggings|body|bodysuit|catsuit|socks|stockings|tights|gloves?"),
]


def schicht_vorschlag(rel):
    """Schicht 0–4 eines Kleidungsstücks aus seinem Dateinamen (dann aus dem Ordner), sonst 2 (normal)."""
    # „CHTCoatZipp1“ → „CHT Coat Zipp1“ (Teile eines Sets heißen oft so)
    rel = re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", " ", str(rel))
    teile = rel.replace("\\", "/").lower().split("/")
    if re.search(r"(^|[^a-z])(underwear|lingerie)([^a-z]|$)", "/".join(teile)):
        return 0  # Unterwäsche-Ordner (JMR Susane Underwear: auch „Top“ und „Bottom“ sind Unterwäsche)
    for text in (teile[-1][:-4] if teile[-1].endswith(".duf") else teile[-1], "/".join(teile[:-1])):
        for schicht, muster in SCHICHT_REGELN:
            if re.search(r"(^|[^a-z])(" + muster + r")([^a-z]|$)", text):
                return schicht
    return 2


def typ_von(pfad):
    """asset_info.type aus dem Dateikopf (die Dateien sind oft gzip-gepackt)."""
    try:
        with open(pfad, "rb") as fh:
            kopf = fh.read(2)
            fh.seek(0)
            daten = gzip.open(fh).read(6000) if kopf == b"\x1f\x8b" else fh.read(6000)
    except OSError:
        return ""
    m = TYP.search(daten)
    return m.group(1).decode() if m else ""


def hd_von(wurzel):
    """HD-Stufen: „… HD Apply.duf“ nennt eine Form, zu der unter data/ eine .dhdm liegt → {Presetname: .dsf}."""
    dhdm = {}
    for ordner, _unter, dateien in os.walk(os.path.join(wurzel, "data")):
        for datei in dateien:
            if datei.lower().endswith(".dhdm") and os.path.isfile(os.path.join(ordner, datei[:-5] + ".dsf")):
                dhdm[datei[:-5]] = os.path.relpath(os.path.join(ordner, datei[:-5] + ".dsf"), wurzel).replace(os.sep, "/")
    funde = {}
    formen = os.path.join(wurzel, "People", "Genesis 9", "Shapes")
    for datei in (os.listdir(formen) if os.path.isdir(formen) else []):
        if not datei.endswith("HD Apply.duf"):
            continue
        try:
            with open(os.path.join(formen, datei), "rb") as fh:
                roh = fh.read()
            roh = gzip.decompress(roh) if roh[:2] == b"\x1f\x8b" else roh
        except OSError:
            continue
        for form in re.findall(rb"#([A-Za-z0-9_ ]+):\?value", roh):
            if form.decode() in dhdm:
                funde[datei[:-4]] = dhdm[form.decode()]
    return funde


def farben_von(stamm, alle, geschwister):
    """Die Farben eines Kleidungsstücks aus den Material-Presets seines Produktordners.

    Die Presets heißen je nach Hersteller verschieden („… Coat Black Mat“, „… Top 03“, „… Black“). Darum: was
    alle Presets gemeinsam vorn tragen, fällt weg; beginnt der Rest mit einem Wort, das die Stücke des Produkts
    unterscheidet (Coat, Top, Bottom …), ist das der „teil“. Ein Stück bekommt die Farben seines Teils, ein Set
    (ohne eigene Farben) die aller Teile. „teil“ = „“ heißt: gilt fürs Stück selbst.
    """
    farben = [v for v in alle if v.get("art") == "farbe" and not re.search(r"\b(ON|OFF)$", v["datei"])]
    if not farben:
        return []
    worte = [v["datei"].split(" ") for v in farben]
    gemeinsam = 0
    while len(farben) > 1 and all(len(w) > gemeinsam + 0 and w[gemeinsam] == worte[0][gemeinsam] for w in worte) \
            and gemeinsam < min(len(w) for w in worte) - 1:
        gemeinsam += 1
    alle_worte = [set(g.split(" ")) for g in geschwister]
    unterschied = set().union(*alle_worte) - set.intersection(*alle_worte) if len(alle_worte) > 1 else set()
    eigen = set(stamm.split(" ")) & unterschied
    fertig = []
    for v, w in zip(farben, worte):
        rest = w[gemeinsam:]
        teil = rest.pop(0) if rest and rest[0] in unterschied else ""
        name = re.sub(r"\b(Mat|G9|G8F?|Color)\b", "", " ".join(rest)).replace("- Custom", "").strip()
        fertig.append({"id": v["id"], "bild": v["bild"], "teil": teil, "name": name or "Standard", "standard": not name})
    eigene = [dict(f, teil="") for f in fertig if f["teil"] in eigen]
    if len(eigene) > 1:
        return eigene
    if eigene and not re.search(r"\b(set|outfit)\b|!all", stamm, re.I):
        return []  # nur eine eigene Farbe (Wikinger-Rüstung: „Default“): nichts zu wählen – nie die anderer Teile
    ohne_teil = [f for f in fertig if not f["teil"]]
    if len(ohne_teil) > 1:
        return ohne_teil
    return [f for f in fertig if f["teil"] and f["teil"] not in eigen]  # Set: die Farben seiner Teile


def geschlecht_von(pfad):
    """„w“ oder „m“: welche Grundform die Figur einschaltet (Genesis 9 kennt beide) – sonst „“."""
    try:
        with open(pfad, "rb") as fh:
            roh = fh.read()
        roh = gzip.decompress(roh) if roh[:2] == b"\x1f\x8b" else roh
    except OSError:
        return ""
    w, m = roh.count(b"Feminine"), roh.count(b"Masculine")
    return "w" if w > m else "m" if m > w else ""


def bild_von(pfad):
    for kandidat in (pfad[:-4] + ".tip.png", pfad + ".png", pfad[:-4] + ".png"):
        if os.path.isfile(kandidat):
            return kandidat
    return None


# Kleidung an der grauen Puppe (kleidung_vorschau.py, 21.11.2026): liegt ein solches Bild vor, zeigt die Kachel es statt
# des DAZ-Produktbilds (das oft oben/unten abgeschnitten ist); sonst bleibt das DAZ-Bild.
KLEIDUNG_VORSCHAU = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Vorschau/kleidung")


def kleidung_vorschau_name(rel):
    """„People/Genesis 9/Clothing/Daz Originals/Base Clothing/G9 Base Shirt.duf“ → „daz-originals-base-clothing-g9-base-shirt.jpg“."""
    rel = rel.replace("\\", "/")
    rel = rel.split("/Clothing/", 1)[-1][:-4] if rel.lower().endswith(".duf") else rel
    return re.sub(r"[^a-z0-9]+", "-", rel.lower()).strip("-") + ".jpg"


def kleidung_bild(rel, bild):
    puppe = os.path.join(KLEIDUNG_VORSCHAU, kleidung_vorschau_name(rel))
    return puppe if os.path.isfile(puppe) else bild


# Kürzel einzelner Produkte → lesbare Namen (Hendrik, 20.11.2026). Sets behalten „Set“ im Namen – daran erkennt das
# Studio sie (istSet in blender-modelle-daz.tsx) und bietet nur die Einzelteile an.
NAMEN = [(r"^CHH Shoes 0?(\d+)$", r"High Heels \1"),
         (r"^LVA !All$", "Wikinger-Rüstung Set"), (r"^LVA Arm Guard$", "Wikinger-Rüstung Armschienen"),
         (r"^LVA Belt$", "Wikinger-Rüstung Gürtel"), (r"^LVA Boots$", "Wikinger-Rüstung Stiefel"),
         (r"^LVA Pant$", "Wikinger-Rüstung Hose"), (r"^LVA Shirt$", "Wikinger-Rüstung Hemd"),
         (r"^LVA Vest$", "Wikinger-Rüstung Weste"),
         (r"^Worker Uniform 00 Outfit$", "Arbeitskleidung Set"), (r"^Worker Uniform Overall$", "Arbeitsoverall"),
         (r"^Worker Uniform Tshirt$", "Arbeits-T-Shirt"), (r"^Worker Uniform Boots$", "Arbeitsstiefel"),
         (r"^Worker Uniform Belt$", "Arbeitsgürtel"), (r"^Worker Uniform Helmet$", "Schutzhelm"),
         (r"^Eirgrid Hair G9 with dForce$", "Eirgrid Hair (dForce)"), (r"^Eirgrid Hair G9$", "Eirgrid Hair"),
         (r"^CDI SVP (\w+?)([A-Z])$", r"Valkyrie \1 \2"), (r"^CDI SVE !?", "Valkyrie "),
         (r"^JMR Susane (Bottom|Top|Underwear)$", r"Susane \1"), (r"^M8 SITB ", "She Is The Boss ")]


def schoen(name):
    for weg in ("CHT ", "KLY ", "G9 Base ", "Z MIXMA ", " G9F Martial Art Pose", " for Genesis 9", " 9 Feminine",
                " G9F", "dForce ", "E3D !", "E3D "):
        name = name.replace(weg, " ")
    name = re.sub(r"\s+", " ", name).strip()
    name = re.sub(r" G9$", "", name)
    for muster, ersatz in NAMEN:
        name = re.sub(muster, ersatz, name)
    return name


def raum_daten(name):
    """Zimmer, Lampen und Kameras, wenn der Raum schon als Blender-Datei vorbereitet ist."""
    kurz = re.sub(r"[^A-Za-z0-9]", "", name.replace("The ", ""))
    for datei in (kurz, name):
        j = os.path.join(BLENDER, datei + ".json")
        if os.path.isfile(j) and os.path.isfile(j[:-5] + ".blend"):
            with open(j, encoding="utf-8") as fh:
                d = json.load(fh)
            lampen = [o["name"] for o in d.get("objekte", []) if o.get("leuchtet")]
            for z in d.get("zimmer", []):  # Vorschaubild je Zimmer (daz_zimmerbilder.py)
                bild = "%s-%s.jpg" % (j[:-5], z["name"])
                z["bild"] = bild if os.path.isfile(bild) else None
            return {"blend": j[:-5] + ".blend", "zimmer": d.get("zimmer", []), "lampen": lampen,
                    "kameras": d.get("kameras", []),
                    "moebel": [{"name": o["name"], "umriss": o["umriss"], "zimmer": o.get("zimmer")}
                               for o in d.get("objekte", []) if o.get("umriss")]}
    return None


def familie(rel):
    """„g8f“/„g8m“ für Teile von Genesis 8 Female/Male (People/Genesis 8 Female|Male/…), sonst „g9“ (09.12.2026).
    Kleidung und Haare passen nur auf Figuren derselben Familie (bei Genesis 8 sind Frau und Mann getrennte Figuren),
    Posen auf jede Figur derselben Generation – das Studio zeigt nur die passenden."""
    m = re.search(r"(^|/)People/Genesis 8 (Female|Male)/", rel or "")
    return ("g8f" if m.group(2) == "Female" else "g8m") if m else "g9"


# Grundfiguren von Genesis 8 (09.12.2026): nur die 8.1-Fassungen – die alten 8.0 sehen gleich aus
G8_GRUNDFIGUREN = {"People/Genesis 8 Female/Genesis 8.1 Basic Female.duf": ("Genesis 8.1 Frau (Grundfigur)", "w"),
                   "People/Genesis 8 Male/Genesis 8.1 Basic Male.duf": ("Genesis 8.1 Mann (Grundfigur)", "m")}


def lesen(wurzel):
    wurzel = os.path.abspath(os.path.expanduser(wurzel))
    funde = {k: [] for k in ("figuren", "formen", "kleidung", "haare", "posen", "raeume")}
    varianten = {}  # Ordner eines Produkts → Farb-/Material-Presets
    for ordner, _unter, dateien in os.walk(wurzel):
        rel_ordner = os.path.relpath(ordner, wurzel).replace(os.sep, "/")
        # Genesis 3 passt nicht (Lauren Hair G3 schwebt neben dem Kopf, 20.11.2026) – nicht anbieten. Genesis 8 seit
        # 09.12.2026 als eigene Familie (Feld „familie“, nur mit Genesis-8-Figuren); Genesis 8.1 Toon/Mimic u. Ä. nicht
        if "Genesis 3" in rel_ordner or "Genesis 9 Toon" in rel_ordner \
                or ("Genesis 8" in rel_ordner and not re.match(r"People/Genesis 8 (Female|Male)(/|$)", rel_ordner)) \
                or rel_ordner.startswith(("data", "Runtime")):
            continue
        for datei in sorted(dateien):
            if not datei.lower().endswith(".duf"):
                continue
            rel = (rel_ordner + "/" + datei) if rel_ordner != "." else datei
            klein = "/" + rel.lower()
            if any(t in klein for t in TABU):
                continue
            pfad = os.path.join(ordner, datei)
            eintrag = {"id": rel, "name": schoen(datei[:-4]), "ordner": wurzel, "bild": bild_von(pfad)}
            if any(t in klein for t in FSK18_TEILE):
                eintrag["fsk18"] = True
            if familie(rel) != "g9":
                eintrag["familie"] = familie(rel)
            teile = rel.split("/")
            if "/characters/" in klein:
                # Genesis-8-Charaktere (Millarose) bringen ihre Haut nur als eigenes Material-Preset mit, das der
                # Importer nicht anlegt – sie rendern durchsichtig (09.12.2026). Bis das gelöst ist: nur die Grundfiguren
                if familie(rel) != "g9":
                    continue
                if len(teile) == 4 and typ_von(pfad) in ("character", "figure", "scene_subset", "scene"):
                    # Genesis 8 hat getrennte Figuren für Frau und Mann – der Ordner sagt es
                    g8 = re.match(r"People/Genesis 8 (Female|Male)/", rel)
                    funde["figuren"].append({**eintrag, "geschlecht": ("w" if g8.group(1) == "Female" else "m") if g8
                                             else geschlecht_von(pfad)})
                elif "/materials/" in klein or "/iray/" in klein:
                    varianten.setdefault("/".join(teile[:5]), []).append(eintrag)
            elif rel == "People/Genesis 9/Genesis 9.duf":
                funde["figuren"].append({**eintrag, "name": "Genesis 9 (Grundfigur)"})
            elif rel in G8_GRUNDFIGUREN:
                name, geschlecht = G8_GRUNDFIGUREN[rel]
                funde["figuren"].append({**eintrag, "name": name, "geschlecht": geschlecht})
            elif "/clothing/" in klein or "/hair/" in klein:
                art = "haare" if "/hair/" in klein else "kleidung"
                typ = typ_von(pfad)
                if typ in ("preset_material", "preset_hierarchical_material") or "/styles/" in klein:
                    # Farben und Frisur-Varianten: im Unterordner (Materials, Iray, Styles) des Produkts
                    # der Produktordner liegt vor „Materials“/„Iray“/„Styles“ – auch wenn die Presets noch
                    # einen Unterordner je Teil haben (She Is The Boss: Materials/Shirt/…)
                    schnitt = min((klein.find(t) for t in ("/materials/", "/iray/", "/styles/") if t in klein),
                                  default=-1)
                    produkt = rel[:schnitt - 1] if schnitt > 0 else os.path.dirname(os.path.dirname(rel))
                    varianten.setdefault(produkt, []).append(
                        {**eintrag, "datei": datei[:-4], "art": "stil" if "/styles/" in klein else "farbe"})
                elif typ in ("wearable", "figure", "scene_subset", "prop", "character", "follower"):
                    funde[art].append(eintrag)
            elif "/poses/" in klein:
                # G9B/G9M: Grundform; Freja9: für die Figur Freja angepasste Doppel (Space Valkyrie) – Freja gibt es hier nicht
                if typ_von(pfad) != "preset_pose" or re.search(r" G9[BM]\b| Freja9 ", datei):
                    continue
                gruppe = next((g for schluessel, g in POSEN_GRUPPEN if schluessel.lower() in klein), "Weitere")
                if "mirror" in klein:
                    gruppe += " (gespiegelt)"
                funde["posen"].append({**eintrag, "gruppe": gruppe})
            elif klein.startswith(("/environments/", "/props/", "/scenes/")):
                if " props/" in klein or "/props/" in klein[1:] or "camera" in klein or "render" in klein \
                        or "material" in klein:
                    continue
                if typ_von(pfad) in ("scene", "scene_subset"):
                    daten = raum_daten(datei[:-4])
                    funde["raeume"].append({**eintrag, "name": datei[:-4], **({"bereit": True, **daten} if daten
                                                                                else {"bereit": False})})
    # „… with dForce“ neben der gleichen Frisur ohne: in Blender wird nicht simuliert – beide sehen gleich aus (Eirgrid)
    ohne_dforce = {e["id"] for e in funde["haare"]}
    funde["haare"] = [e for e in funde["haare"] if not (e["id"].endswith(" with dForce.duf") and
                                                        e["id"].replace(" with dForce.duf", ".duf") in ohne_dforce)]
    for art in ("kleidung", "haare", "figuren"):
        for eintrag in funde[art]:
            basis = os.path.dirname(eintrag["id"])
            if art == "figuren":  # Haut, Make-up …: der Ordner trägt den Namen der Figur (Eight, Kat G9 …)
                kurz = eintrag["name"].split(" ")[0].lower()
                passt = lambda ordner: any(t.lower().split(" ")[0] == kurz for t in ordner.split("/")[3:])  # noqa: E731
            else:
                passt = lambda ordner: ordner == basis  # noqa: E731
            alle = [dict(v) for ordner, liste in varianten.items() if passt(ordner) for v in liste]
            if art == "kleidung":
                eintrag["bild"] = kleidung_bild(eintrag["id"], eintrag["bild"])  # an der Puppe, wenn gerendert
                eintrag["schicht"] = schicht_vorschlag(eintrag["id"])
                geschwister = [os.path.basename(e["id"])[:-4] for e in funde[art] if os.path.dirname(e["id"]) == basis]
                farben = farben_von(os.path.basename(eintrag["id"])[:-4], alle, geschwister)
                # nur „Default“-Presets (Wikinger-Weste: Weste + Riemen): keine Wahl, nur die Lieferfarbe
                eintrag["varianten"] = [] if all(re.search(r"\bDefault\b", f["name"]) for f in farben) else farben
                # Material-Zonen (26.11.2026, Girl Boxers): Farbe, Schriftzug, Stitches als getrennte Auswahlen
                eintrag["varianten"] = farbzonen.zonen(eintrag["varianten"], wurzel,
                                                       os.path.basename(eintrag["id"])[:-4],
                                                       unterwaesche=eintrag["schicht"] == 0)
                continue
            if art == "haare":  # „Kin Hair Blue“ → „Blue“
                stamm = eintrag["name"]
                datei_stamm = os.path.basename(eintrag["id"])[:-4]
                # Haar und Bart in einem Ordner (Mavick): die Farben des anderen Stücks gehören nicht dazu
                fremd = [os.path.basename(e["id"])[:-4] for e in funde[art]
                         if os.path.dirname(e["id"]) == basis and e is not eintrag]
                fremd = [f for f in fremd if not datei_stamm.startswith(f) and not f.startswith(datei_stamm)]
                # 3Delight-Presets sind Doppel der Iray-Farben; Posen-, Simulations-, Glanz- und Band-Presets sind
                # keine Haarfarben (Eirgrid)
                iray = any("iray" in v["id"].lower() for v in alle)
                alle = [v for v in alle if not any(f in v.get("datei", v["name"]) for f in fremd)
                        and not (iray and "3delight" in v["id"].lower())
                        and not re.search(r"\b(Posing|Simulate|Shine|Ties)\b|!", v.get("datei", v["name"]))]
                for v in alle:
                    v["name"] = v["name"].replace(stamm, "").replace("Style ", "").strip() or v["name"]
                    # „Eirgrid 10 M BlackRed“ (natürlich) → „Black Red“, „Eirgrid 20 D XBlackBlue“ (gefärbt) →
                    # „Dyed Black Blue“
                    m = re.match(r"^[A-Z][a-z]+ \d+ ([A-Z]) X?(.+)$", v["name"])
                    if m:
                        farbe = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", m.group(2)).replace(" Dk", " Dark")
                        v["name"] = ("Dyed " if m.group(1) == "D" else "") + farbe
            eintrag["varianten"] = alle[:60]
    # Hendriks Reihenfolge: Eight zuerst, die Grundfigur ganz hinten, der Rest wie gefunden
    funde["figuren"].sort(key=lambda e: (0 if e["name"] == "Eight" else 2 if "Grundfigur" in e["name"] else 1))
    # Posen: gespiegelte als eigenes Kennzeichen, die Gruppe heißt wie die ungespiegelte
    for pose in funde["posen"]:
        pose["gespiegelt"] = pose["gruppe"].endswith(" (gespiegelt)")
        pose["gruppe"] = pose["gruppe"].replace(" (gespiegelt)", "")
    for preset, dsf in hd_von(wurzel).items():  # „CHT Eight 9 HD Apply“ gehört zur Figur „Eight“
        for eintrag in funde["figuren"]:
            if eintrag["name"].split(" ")[0] in preset.split(" "):
                eintrag["hd"] = dsf
    return funde


def fremde_raeume():
    """Räume aus fremden .blend-Dateien (rezepte/*.json mit „fremd“, z. B. der Salon des Professors) – hinter den
    DAZ-Räumen. Bereit ist einer, sobald daz_fremdraum.py seine Karte geschrieben hat (Hendrik, 20.11.2026)."""
    rezepte = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rezepte")
    raeume = []
    for datei in sorted(os.listdir(rezepte)) if os.path.isdir(rezepte) else []:
        if not datei.endswith(".json"):
            continue
        try:
            with open(os.path.join(rezepte, datei), encoding="utf-8") as fh:
                r = json.load(fh)
        except (OSError, ValueError):
            continue
        if not r.get("fremd"):
            continue
        blend = os.path.join(os.path.expanduser("~/ki-studio/Bibliothek"), r["fremd"])
        if not os.path.isfile(blend):
            continue  # die Datei des Professors fehlt – dann gibt es den Raum nicht
        kurz = "".join(t[:1].upper() + t[1:] for t in re.split(r"[^A-Za-z0-9]+", datei[:-5]) if t)
        karte = os.path.join(BLENDER, kurz + ".json")
        daten = {}
        if os.path.isfile(karte):
            with open(karte, encoding="utf-8") as fh:
                daten = json.load(fh)
        zimmer = daten.get("zimmer", [])
        for z in zimmer:
            # die Karte trägt den Pfad des Rechners, der sie geschrieben hat (PC: /home/hendrik/…) – auf kiste
            # (hendrik4k) liegt dasselbe Bild unter dem eigenen ki-studio (10.12.2026, sonst fehlte es dort)
            bild = re.sub(r"^/home/[^/]+/ki-studio/", os.path.expanduser("~/ki-studio/"), z.get("bild") or "")
            z["bild"] = bild if bild and os.path.isfile(bild) else None
        raeume.append({"id": "fremd/" + datei, "name": r.get("name") or datei[:-5], "ordner": "",
                       "bild": next((z["bild"] for z in zimmer if z.get("bild")), None), "fremd": True,
                       **({"bereit": True, "blend": blend, "zimmer": zimmer, "lampen": daten.get("lampen", []),
                           "kameras": [], "moebel": daten.get("moebel", [])} if zimmer else {"bereit": False})})
    return raeume


def main():
    ausgabe = sys.argv[1]
    ordner = sys.argv[2:] or [STANDARD]
    alles = {k: [] for k in ("figuren", "formen", "kleidung", "haare", "posen", "raeume")}
    for o in ordner:
        if os.path.isdir(os.path.expanduser(o)):
            for k, v in lesen(o).items():
                alles[k] += v
    alles["raeume"] += fremde_raeume()
    alles["ordner"] = [os.path.abspath(os.path.expanduser(o)) for o in ordner]
    with open(ausgabe, "w", encoding="utf-8") as fh:
        json.dump(alles, fh, ensure_ascii=False)
    print({k: len(v) for k, v in alles.items()})


if __name__ == "__main__":
    main()
