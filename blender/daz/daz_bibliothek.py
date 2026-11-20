"""Erkennt, was in verlinkten DAZ-Ordnern liegt: Figuren, Kleidung, Haare, Posen, Räume.

Körper- und Gesichtsformen (Morph-Pakete) werden bewusst nicht angeboten (Hendrik, 19.11.2026).

Reines Python (kein Blender nötig):
  python3 ~/ki-studio/blender/daz/daz_bibliothek.py ausgabe.json [ordner …]

Ohne Ordner wird ~/ki-studio/Bibliothek/DAZ/Inhalte gelesen. Die Liste ist die Grundlage für den
„Goldenen Workflow“ im Studio; Vorschaubilder sind die, die DAZ neben jede Datei legt (.tip.png / .png).
Für Räume mit vorbereiteter Blender-Datei (~/ki-studio/Bibliothek/DAZ/Blender/<Name>.json) kommen die Zimmer dazu.
"""
import gzip
import json
import os
import re
import sys

STANDARD = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Inhalte")
BLENDER = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Blender")
TYP = re.compile(rb'"type"\s*:\s*"([a-z_]+)"')

# Hausregel: geschmackvoll – Unterwäsche, Bikini und Anatomie-Teile werden nicht angeboten
# Spitzen-Unterwäsche (JMR Susane, SITB Bra) ist seit 20.11.2026 wieder da (Hendrik): Sie zählt nicht als Bedeckung
# (daz_auftrag.py), eine Figur nur in Unterwäsche liegt im Studio unter dem FSK-18-Sticker.
TABU = ("bikini", "/g9 base bra", "base briefs", "anatomical", "/anatomy/", "gens", "nipple",
        # durchsichtige Material-Varianten („Opacity“) und „!Full Load“-Sets (alle Teile auf einmal) nicht anbieten
        "opacity", "!full load")
# Teilposen und gespiegelte Posen bleiben in der Liste, aber in eigenen Gruppen
POSEN_GRUPPEN = [("01 Full Body", "Ganzkörper"), ("02 Top", "Oberkörper"), ("03 Bottom", "Unterkörper"),
                 ("Arm", "Arme"), ("Leg", "Beine"), ("Head and Neck", "Kopf"), ("Feet", "Füße"), ("Eyes", "Augen"),
                 ("Hand", "Hände"), ("Base Poses", "Grundposen"), ("Expression", "Gesicht")]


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
        name = re.sub(r"\b(Mat|G9|G8F?)\b", "", " ".join(rest)).replace("- Custom", "").strip()
        fertig.append({"id": v["id"], "bild": v["bild"], "teil": teil, "name": name or "Standard", "standard": not name})
    eigene = [dict(f, teil="") for f in fertig if f["teil"] in eigen]
    if len(eigene) > 1:
        return eigene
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


def schoen(name):
    for weg in ("CHT ", "KLY ", "G9 Base ", "Z MIXMA ", " G9F Martial Art Pose", " for Genesis 9", " 9 Feminine",
                " G9F", "dForce ", "E3D !", "E3D "):
        name = name.replace(weg, " ")
    return re.sub(r"\s+", " ", name).strip()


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


def lesen(wurzel):
    wurzel = os.path.abspath(os.path.expanduser(wurzel))
    funde = {k: [] for k in ("figuren", "formen", "kleidung", "haare", "posen", "raeume")}
    varianten = {}  # Ordner eines Produkts → Farb-/Material-Presets
    for ordner, _unter, dateien in os.walk(wurzel):
        rel_ordner = os.path.relpath(ordner, wurzel).replace(os.sep, "/")
        if "Genesis 8" in rel_ordner or "Genesis 9 Toon" in rel_ordner or rel_ordner.startswith(("data", "Runtime")):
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
            teile = rel.split("/")
            if "/characters/" in klein:
                if len(teile) == 4 and typ_von(pfad) in ("character", "figure", "scene_subset", "scene"):
                    funde["figuren"].append({**eintrag, "geschlecht": geschlecht_von(pfad)})
                elif "/materials/" in klein or "/iray/" in klein:
                    varianten.setdefault("/".join(teile[:5]), []).append(eintrag)
            elif rel == "People/Genesis 9/Genesis 9.duf":
                funde["figuren"].append({**eintrag, "name": "Genesis 9 (Grundfigur)"})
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
                if typ_von(pfad) != "preset_pose" or re.search(r" G9[BM]\b", datei):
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
                geschwister = [os.path.basename(e["id"])[:-4] for e in funde[art] if os.path.dirname(e["id"]) == basis]
                eintrag["varianten"] = farben_von(os.path.basename(eintrag["id"])[:-4], alle, geschwister)
                continue
            if art == "haare":  # „Kin Hair Blue“ → „Blue“
                stamm = eintrag["name"]
                for v in alle:
                    v["name"] = v["name"].replace(stamm, "").replace("Style ", "").strip() or v["name"]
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
            z["bild"] = z.get("bild") if z.get("bild") and os.path.isfile(z["bild"]) else None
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
