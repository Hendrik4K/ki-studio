"""Ein Auftrag des „Goldenen Workflows“: Auswahl aus dem Studio → Figur (einmal bauen) → Bild aus Blender.

Reines Python; startet Blender als eigenen Prozess (Prozessor, höchstens 8 Threads):
  python3 ~/ki-studio/blender/daz/daz_auftrag.py auftrag.json stand.json

auftrag.json (vom Studio geschrieben):
  art          "vorschau" (grob, wenige Sekunden), "render" oder "vorlage" (Figur bauen + kleines Bild der ganzen
               Figur im Fotostudio, 512 px, für die Blender-Vorlagen des Licht-Studios; rechnet mit 4 Threads,
               damit es neben einer Vorschau laufen darf)
  figur        Charakter-.duf (relativ zur DAZ-Bibliothek), kleidung [..], haar [..], haarfarbe
  kleidung_farbe  [Material-Presets] – die gewählten Farben der Kleidung
  hd           HD-.dsf der Figur (aus daz_bibliothek.py) – nur beim Render, die Vorschau bleibt schnell
  pose         Posen-.duf oder leer
  mimik        Gesichtsausdruck aus blender/daz/mimik.json (id, z. B. "smize") oder leer
  augen        Augenfarbe, id aus blender/daz/augen.json ("01"–"16") oder leer (wie die Figur)
  naegel       Nagellack als "#rrggbb" oder leer (natürlich)
  brauen, lippen, makeup, lidstrich   ids aus blender/daz/aussehen.json oder leer (wie bisher); lidstrich auch "#rrggbb"
  grundierung, rouge, lidschatten     Make-up in Einzelteilen, ids aus aussehen.json oder leer (22.11.2026)
  kopf         Kopf-Mischung {"kat": 0…1, "amala": …, "laura": …} oder leer
  koerper      {"groesse": -1…1, "beine": 0…1, "schultern": 0…1, "oberkoerper": 0…1} oder leer
  schichten    {Kleidungs-.duf: 0…4} – Schicht je Stück, nur wo sie vom Vorschlag abweicht (daz_bibliothek.py)
  abstand_mm   Abstand der Kleidungsschichten in mm (0–5), leer: Standard 2
  stoff        {Kleidungs-.duf: {hell, satt, glanz, abstand, formen}} – Stoff-Regler je Stück (Kleiderschrank K3,
               daz_stoff.py); nur sie anders: die Figur entsteht schnell aus der schon gebauten (öffnen, setzen, speichern)
               – alles Aussehen wird in die Figur eingebacken (eigene .blend je Wahl); ungültige Werte fallen weg
  raum         Pfad der vorbereiteten Raum-.blend – leer: Fotostudio mit Hohlkehle
  ort [x, y], drehung, hoehe                    Figur
  kamera {ort [x, y, z], blick, neigung, brennweite, blende}   blick leer: Kamera schaut auf die Figur; blende: Schärfentiefe
  draht        nur Vorschau: Drahtgitter statt Farben
  augenkontakt, farben, qualitaet 0…1, format "16:9"
  licht {vorlage, haupt, tag, lampen, einzeln {Objekt: Faktor}}
               hdri (Pfad unter der DAZ-Bibliothek, .hdr/.exr), hdriStaerke, hdriDrehung (Grad): HDRI-Umgebung
  ausgabe      Ziel-.png

stand.json wird laufend überschrieben: {"stand": "figur"|"render"|"fertig"|"fehler", "text", "bild", "figur", "sekunden"}
(figur = Pfad der gebauten Figur-.blend, beim Render mit HD die HD-Datei)
"""
import hashlib
import json
import os
import subprocess
import sys
import time

HIER = os.path.dirname(os.path.abspath(__file__))
INHALT = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Inhalte")
BLENDER = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Blender")
OCIO = os.path.expanduser("~/ki-studio/kleidung3d/ocio/config.ocio")
BRAUEN = "People/Genesis 9/Anatomy/Daz Originals/Base Anatomy/Eyebrows Card/Materials/G9 Eyebrows Color %s.duf"
BRAUEN_FARBE = {"blond": "Blond", "hellblond": "Blond", "dunkelblond": "Brown", "braun": "Brown", "schwarz": "Black",
                "rot": "Red", "grau": "Grey"}
BOOT_FIX = "data/Chrryt/Number 08 Outfit/CHT Number 08 Body/Morphs/Chrryt/Number 08 Outfit/CHTBodyBootFix.dsf"
KERN = ("figur", "kleidung", "haar", "haarfarbe", "kleidung_farbe", "augen", "naegel",  # was eine gebaute Figur ausmacht
        "brauen", "lippen", "makeup", "lidstrich", "kopf", "koerper", "schichten", "abstand_mm", "stoff",
        "brauenform", "feinregler",  # K4 (21.11.2026): Brauen-Stil, Feinregler (daz_feinregler.py)
        "grundierung", "rouge", "lidschatten",  # 22.11.2026: Make-up in Einzelteilen
        "anatomie")  # 09.12.2026: Anatomie-Teile bei ausgeschaltetem FSK-18-Schutz (anatomie_teile)
AUSSEHEN = os.path.join(HIER, "aussehen.json")
START = time.time()


def fremdraum_rezept(raum):
    """Das Rezept eines Raums aus einer fremden .blend (rezepte/*.json mit „fremd“, z. B. der Salon des Professors) –
    None für vorbereitete DAZ-Räume. Der fremde Raum wird nie geöffnet oder gespeichert, nur angehängt."""
    try:
        echt = os.path.realpath(raum)
    except OSError:
        return None
    ordner = os.path.join(HIER, "rezepte")
    for datei in sorted(os.listdir(ordner)) if os.path.isdir(ordner) else []:
        if not datei.endswith(".json"):
            continue
        try:
            with open(os.path.join(ordner, datei), encoding="utf-8") as fh:
                fremd = json.load(fh).get("fremd")
        except (OSError, ValueError, AttributeError):
            continue
        if fremd and os.path.realpath(os.path.join(os.path.expanduser("~/ki-studio/Bibliothek"), fremd)) == echt:
            return os.path.join(ordner, datei)
    return None


HDRI_VORSCHAU = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Vorschau/hdri")


def hdri_datei(rel, vorschau):
    """HDRI-Umgebung (21.11.2026): Pfad unter der DAZ-Bibliothek (Runtime/Textures/…) → echte Datei, nur .hdr/.exr in
    der Bibliothek. Die Vorschau nimmt die leichte 2k-Fassung aus hdri_vorschau.py, wenn es sie gibt (ein 8k-EXR
    hat ~380 MB), das fertige Bild immer das Original. None, wenn etwas nicht passt."""
    if not isinstance(rel, str) or not rel.lower().endswith((".hdr", ".exr")):
        return None
    basis = os.path.realpath(INHALT)
    echt = os.path.realpath(os.path.join(basis, rel.lstrip("/")))
    if not echt.startswith(basis + os.sep) or not os.path.isfile(echt):
        return None
    if vorschau:
        stamm = re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9]+", "-", os.path.splitext(os.path.basename(echt))[0].lower()))
        klein = os.path.join(HDRI_VORSCHAU, stamm + "-2k.hdr")
        if os.path.isfile(klein):
            return klein
    return echt


def stand(datei, **werte):
    werte["sekunden"] = round(time.time() - START, 1)
    with open(datei + ".neu", "w", encoding="utf-8") as fh:
        json.dump(werte, fh, ensure_ascii=False)
    os.replace(datei + ".neu", datei)


# 30.11.2026: nach dem Rechner – kiste (64 Threads) rechnet mit 16 statt 8 bzw. 4 (Vorlagenbild 32 s → 16 s, gleiches
# Bild); kleinere Rechner bleiben bei 8 bzw. 4 wie bisher
_GROSS = (os.cpu_count() or 8) >= 64
THREADS = "16" if _GROSS else "8"
THREADS_VORLAGE = "16" if _GROSS else "4"


def blender(argumente, protokoll, fortschritt=None):
    """fortschritt(x, y): daz_render.py meldet „FORTSCHRITT 7 16“ – die Samples des Bilds (21.11.2026)."""
    umgebung = dict(os.environ, OCIO=OCIO)
    argumente = [THREADS if a == "8" and i and argumente[i - 1] == "--threads" else a for i, a in enumerate(argumente)]
    with open(protokoll, "w", encoding="utf-8") as fh:
        if fortschritt is None:
            return subprocess.run(["blender", "--background", *argumente], stdout=fh, stderr=subprocess.STDOUT,
                                  env=umgebung, check=False).returncode
        proc = subprocess.Popen(["blender", "--background", *argumente], stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, env=umgebung, text=True, encoding="utf-8",
                                errors="replace", bufsize=1)
        for zeile in proc.stdout:
            fh.write(zeile)
            if zeile.startswith("FORTSCHRITT "):
                try:
                    x, y = (int(z) for z in zeile.split()[1:3])
                    fortschritt(x, y)
                except (ValueError, OSError):
                    pass
        return proc.wait()


# Hausregel „geschmackvoll“ (19.11.2026): eine Figur trägt immer Kleidung für Oberkörper UND Hüfte – ein Body, Kleid oder
# Outfit deckt beides, sonst ein Oberteil und ein Unterteil. Unterwäsche zählt nicht, Schuhe, Handschuhe und Gürtel auch
# nicht (nur Stiefel wären sonst „angezogen“). Nach dem Dateinamen; die gleiche Regel steht im Studio
# (dazBedeckung in components/studio/blender-modelle-daz.tsx). „tshirt“ und „pant“ seit 20.11.2026 (Arbeitskleidung,
# Wikinger-Rüstung).
import re  # noqa: E402

DAZ_UNTERWAESCHE = re.compile(r"underwear|lingerie|bikini|panty|panties|briefs|thong|(^|[^a-z])bra([^a-z]|$)")
DAZ_GANZ = re.compile(r"(^|[^a-z])(body|bodysuit|outfit|dress|kleid|jumpsuit|overall|catsuit)([^a-z]|$)")
DAZ_OBEN = re.compile(r"(^|[^a-z])(shirt|tshirt|top|coat|jacket|blouse|sweater|pullover|hoodie|vest|blazer)([^a-z]|$)")
DAZ_UNTEN = re.compile(r"(^|[^a-z])(shorts|bottom|skirt|pant|pants|trousers|jeans|leggings)([^a-z]|$)")


def bedeckung_fehlt(kleidung):
    """Was der Figur fehlt: [] oder ["Oberkörper"], ["Hüfte"], beides."""
    oben = unten = False
    for rel in kleidung:
        pfad = str(rel).lower()
        if DAZ_UNTERWAESCHE.search(pfad):
            continue
        name = os.path.basename(pfad)
        if DAZ_GANZ.search(name):
            oben = unten = True
        oben = oben or bool(DAZ_OBEN.search(name))
        unten = unten or bool(DAZ_UNTEN.search(name))
    return [t for t, da in (("Oberkörper", oben), ("Hüfte", unten)) if not da]


def letzte_zeilen(protokoll, n=6):
    try:
        with open(protokoll, encoding="utf-8", errors="replace") as fh:
            zeilen = [z.strip() for z in fh if z.strip() and not z.startswith("Fra:")]
    except OSError:
        return ""
    return " | ".join(zeilen[-n:])[-600:]


def aussehen_liste():
    try:
        with open(AUSSEHEN, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def aussehen_von(auftrag):
    """Die Aussehen-Felder des Auftrags, geprüft gegen aussehen.json: unbekannte ids und Werte fallen weg,
    Regler werden auf ihren Bereich begrenzt. Leer → {} (die Figur bleibt wie bisher, gleicher Zwischenspeicher)."""
    liste = aussehen_liste()
    fertig = {}
    for art in ("brauen", "grundierung", "rouge", "lidschatten", "lippen", "makeup", "lidstrich", "brauenform"):
        wert = auftrag.get(art)
        if isinstance(wert, str) and any(e.get("id") == wert for e in liste.get(art, [])):
            fertig[art] = wert
        # eine eigene Lidstrich-Farbe (22.11.2026): "#rrggbb"
        elif art == "lidstrich" and isinstance(wert, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", wert):
            fertig[art] = wert.lower()
    for art in ("kopf", "koerper"):
        wahl = auftrag.get(art)
        if not isinstance(wahl, dict):
            continue
        regler = {}
        for e in liste.get(art, []):
            try:
                w = float(wahl.get(e["id"]))
            except (TypeError, ValueError):
                continue
            if w != w:  # NaN
                continue
            w = round(max(float(e.get("min", 0)), min(float(e.get("max", 1)), w)), 2)
            if w:
                regler[e["id"]] = w
        if regler:
            fertig[art] = regler
    from daz_feinregler import werte_von
    fein = werte_von(auftrag.get("feinregler"))  # K4: Lippenfülle, Glanz, Hautstruktur, Wangenröte
    if fein:
        fertig["feinregler"] = fein
    return fertig


def schichten_von(auftrag, kleidung):
    """Schicht und Abstand (21.11.2026): nur was vom Vorschlag bzw. Standard abweicht – so bleibt eine Figur mit den
    Vorschlägen dieselbe Datei wie vorher. Ungültiges fällt weg."""
    from daz_bibliothek import ABSTAND_STANDARD, schicht_vorschlag
    fertig = {}
    wahl = auftrag.get("schichten")
    if isinstance(wahl, dict):
        schichten = {}
        for rel, wert in wahl.items():
            if rel in kleidung and isinstance(wert, (int, float)) and not isinstance(wert, bool) and 0 <= wert <= 4 \
                    and int(wert) != schicht_vorschlag(rel):
                schichten[rel] = int(wert)
        if schichten:
            fertig["schichten"] = schichten
    try:
        abstand = round(max(0.0, min(5.0, float(auftrag.get("abstand_mm")))) * 2) / 2  # halbe Millimeter
    except (TypeError, ValueError):
        abstand = None
    if abstand is not None and abstand == abstand and abstand != ABSTAND_STANDARD:
        fertig["abstand_mm"] = abstand
    return fertig


# FSK-18-Schutz aus (09.12.2026, Hendrik): die Figur bekommt ihre Anatomie-Teile (Geografts von Genesis 9), soweit die
# Bibliothek sie hat – erst die eigenen der Figur (Eight: „CHT Eight 9 Anatomical Elements Female“), sonst die
# allgemeinen von DAZ („Genesis 9 Anatomical Elements …“), passend zur Grundform. Ein Teil zählt nur, wenn auch seine
# Geometrie (data/…/*.dsf) da ist – sonst bleibt die Figur glatt und dieselbe Datei wie mit Schutz. Mit Schutz (und
# immer in der Professor-Fassung und auf kiste) kommt nichts davon ins Rezept. Gebaute Figuren mit Anatomie heißen
# „…-a18.blend“ (auch „…-a18-HD.blend“): das Studio gibt sie bei eingeschaltetem Schutz nicht heraus.
ANATOMIE = "People/Genesis 9/Anatomy"
ANATOMIE_MARKE = "-a18"


def bibliothek_datei(rel):
    """Relativer DAZ-Pfad (auch „/data/Daz%203D/…“) → echte Datei, Groß-/Kleinschreibung egal; None, wenn sie fehlt."""
    from urllib.parse import unquote
    pfad = os.path.realpath(INHALT)
    for teil in [t for t in unquote(rel).replace("\\", "/").split("/") if t]:
        if teil == "..":
            return None
        try:
            treffer = [e for e in os.listdir(pfad) if e.lower() == teil.lower()]
        except OSError:
            return None
        if not treffer:
            return None
        pfad = os.path.join(pfad, teil if teil in treffer else treffer[0])
    return pfad if os.path.isfile(pfad) else None


def duf_lesen(pfad):
    import gzip
    try:
        with open(pfad, "rb") as fh:
            roh = fh.read()
        return json.loads(gzip.decompress(roh) if roh[:2] == b"\x1f\x8b" else roh)
    except (OSError, ValueError):
        return None


def geometrie_da(duf):
    """Hat die Bibliothek die Geometrie, die die .duf lädt? (Formen, UV-Sätze und Texturen zählen nicht.)"""
    daten = duf_lesen(duf)
    if not isinstance(daten, dict):
        return False
    urls = {str(n.get("url", "")).split("#")[0] for n in daten.get("scene", {}).get("nodes", []) if isinstance(n, dict)}
    netze = [u for u in urls if u.lower().startswith("/data/") and u.lower().endswith(".dsf")]
    return bool(netze) and all(bibliothek_datei(u) for u in netze)


def anatomie_teile(figur_rel):
    """Die Anatomie-.duf für diese Figur (relativ zur Bibliothek) – [] wenn keine vollständig da ist."""
    figur = bibliothek_datei(figur_rel)
    wurzel = os.path.join(INHALT, ANATOMIE)
    if not figur or not os.path.isdir(wurzel):
        return []
    from daz_bibliothek import geschlecht_von
    geschlecht = geschlecht_von(figur)
    stamm = os.path.basename(figur)[:-4].lower()
    for weg in (" feminine", " masculine", " for genesis 9"):
        stamm = stamm.replace(weg, "")
    kandidaten = []
    for ort, unter, dateien in os.walk(wurzel):
        unter[:] = [u for u in unter if u.lower() != "materials"]  # Material-Presets sind keine Teile
        kandidaten += [os.path.join(ort, d) for d in sorted(dateien)
                       if d.lower().endswith(".duf") and "anatomical elements" in d.lower()]

    def passt(pfad):
        name = os.path.basename(pfad).lower()
        art = "w" if "female" in name or "feminine" in name else "m" if "male" in name or "masculine" in name else ""
        return not geschlecht or not art or art == geschlecht

    eigene = [k for k in kandidaten if os.path.basename(k).lower().startswith(stamm + " ") and passt(k)]
    allgemein = [k for k in kandidaten if os.path.basename(k).lower().startswith("genesis 9 ") and passt(k)]
    for gruppe in (eigene, allgemein):
        da = [k for k in gruppe if geometrie_da(k)]
        if da:
            return [os.path.relpath(k, INHALT).replace(os.sep, "/") for k in da]
    return []


# Genesis 8 (09.12.2026): Make-up, Augenfarben, Brauen, Kopf- und Körperformen, Mimik, HD und Anatomie dieses Studios
# sind für Genesis 9 gebaut (andere UV-Karten, Knochen und Formen) – bei einer Genesis-8-Figur fallen sie weg. Kleidung,
# Haare und Posen der anderen Familie auch (das Studio bietet sie gar nicht erst an; alte Entwürfe könnten sie noch haben).
NUR_GENESIS9 = ("augen", "brauen", "grundierung", "rouge", "lidschatten", "lippen", "makeup", "lidstrich", "brauenform",
                "kopf", "koerper", "feinregler", "anatomie", "mimik", "hd")


def genesis8_angleichen(auftrag):
    from daz_bibliothek import familie
    fam = familie(auftrag.get("figur"))
    for feld in ("kleidung", "haar"):
        if isinstance(auftrag.get(feld), list):
            auftrag[feld] = [x for x in auftrag[feld] if familie(x) == fam]
    if auftrag.get("pose") and familie(str(auftrag["pose"]))[:2] != fam[:2]:  # Posen: G8F-Posen auch für G8M
        auftrag.pop("pose")
    if fam != "g9":
        for feld in NUR_GENESIS9:
            auftrag.pop(feld, None)


def rezept_von(auftrag):
    """Das Rezept für daz_figur.py – mit den Kniffen, die bekannte Kombinationen brauchen."""
    kleidung = list(auftrag.get("kleidung") or [])
    rezept = {"name": os.path.basename(auftrag["figur"])[:-4], "figur": auftrag["figur"], "kleidung": kleidung,
              "haar": list(auftrag.get("haar") or []), "gelenkkorrekturen": True}
    if auftrag.get("kleidung_farbe"):
        rezept["kleidung_farbe"] = sorted(auftrag["kleidung_farbe"])
    if auftrag.get("augen"):  # Augenfarbe und Nagellack werden in die Figur eingebacken (eigene Datei je Wahl)
        rezept["augen"] = "%02d" % int(auftrag["augen"])
    nagel = str(auftrag.get("naegel") or "").strip().lstrip("#").lower()
    if len(nagel) == 6 and all(c in "0123456789abcdef" for c in nagel):
        rezept["naegel"] = "#" + nagel
    rezept.update(aussehen_von(auftrag))  # Brauen, Lippen, Make-up, Lidstrich, Kopf, Körper – nur was gewählt ist
    rezept.update(schichten_von(auftrag, kleidung))  # Schicht je Stück und Abstand – nur was vom Vorschlag abweicht
    from daz_stoff import stoff_von
    stoff = stoff_von(auftrag.get("stoff"), kleidung)  # Stoff-Regler je Stück (K3) – nur was nicht neutral ist
    if stoff:
        rezept["stoff"] = stoff
    farbe = auftrag.get("haarfarbe")
    if farbe and rezept["haar"]:
        rezept["haarfarbe"] = farbe
        brauen = BRAUEN % BRAUEN_FARBE.get(farbe, "Brown")  # Brauen-Material von Genesis 9
        if os.path.isfile(os.path.join(INHALT, brauen)) and "/Genesis 8 " not in auftrag["figur"]:
            rezept["material_ersatz"] = {"Eyebrows_Primary": brauen, "Eyebrows_Secondary": brauen}
    if auftrag.get("anatomie") is True and auftrag.get("bedeckung_frei") is True:
        teile = anatomie_teile(auftrag["figur"])
        if teile:
            rezept["anatomie"] = teile
    hose = any("Number 08 Body" in k or "Number 08 Outfit" in k for k in kleidung)
    if hose and any("Bootooth" in k for k in kleidung) and os.path.isfile(os.path.join(INHALT, BOOT_FIX)):
        rezept["zusatzformen"] = [{"objekt": "CHT Number 08 Body", "datei": BOOT_FIX, "wert": 1}]  # Hose in die Stiefel
    return rezept


def figur_datei(auftrag, stand_datei, protokoll):
    rezept = rezept_von(auftrag)
    # schon gebaute Figuren: jede .blend hat ihr Rezept daneben – gleiche Auswahl, gleiche Datei
    kern = json.dumps({k: rezept.get(k) for k in KERN}, sort_keys=True)
    ohne_stoff = json.dumps({k: rezept.get(k) for k in KERN if k != "stoff"}, sort_keys=True)
    basis = None  # eine gebaute Figur, die sich nur in den Stoff-Reglern unterscheidet (K3)
    for datei in sorted(os.listdir(BLENDER)):
        if datei.endswith(".rezept.json") and os.path.isfile(os.path.join(BLENDER, datei[:-12] + ".blend")):
            with open(os.path.join(BLENDER, datei), encoding="utf-8") as fh:
                alt = json.load(fh)
            if json.dumps({k: alt.get(k) for k in KERN}, sort_keys=True) == kern:
                return os.path.join(BLENDER, datei[:-12] + ".blend")
            if basis is None and json.dumps({k: alt.get(k) for k in KERN if k != "stoff"}, sort_keys=True) == ohne_stoff:
                basis = os.path.join(BLENDER, datei[:-12] + ".blend")
    name = "gw-" + "".join(c for c in rezept["name"] if c.isalnum())[:24] + "-" + hashlib.sha1(kern.encode()).hexdigest()[:8] \
        + (ANATOMIE_MARKE if rezept.get("anatomie") else "")
    ziel = os.path.join(BLENDER, name + ".blend")
    rezept_pfad = os.path.join(BLENDER, name + ".rezept.json")
    with open(rezept_pfad, "w", encoding="utf-8") as fh:
        json.dump(rezept, fh, ensure_ascii=False, indent=1)
    if basis:  # nur die Stoff-Regler anders: die gebaute Figur öffnen, Regler setzen, neu speichern (statt Minuten)
        stand(stand_datei, stand="figur", text="Die Stoff-Regler kommen in die Figur …")
        code = blender([basis, "--threads", "8", "--python", os.path.join(HIER, "daz_stoff.py"), "--", "anwenden",
                        rezept_pfad, ziel], protokoll)
        if code == 0 and os.path.isfile(ziel):
            return ziel
    stand(stand_datei, stand="figur", text="Die Figur wird einmalig für Blender gebaut – das dauert ein paar Minuten.")
    code = blender(["--threads", "8", "--python", os.path.join(HIER, "daz_figur.py"), "--", rezept_pfad, ziel], protokoll)
    if code != 0 or not os.path.isfile(ziel):
        os.remove(rezept_pfad)
        raise RuntimeError("Die Figur ließ sich nicht bauen: " + letzte_zeilen(protokoll))
    return ziel


def hd_datei(figur, dsf, stand_datei, protokoll):
    """Die Figur mit HD-Feinform (Multires) – einmal gerechnet, dann neben der Figur aufgehoben."""
    if not os.path.isfile(os.path.join(INHALT, dsf)) or not dsf.endswith(".dsf") or ".." in dsf:
        raise RuntimeError("Die HD-Datei dieser Figur fehlt in der Bibliothek.")
    ziel = figur[:-6] + "-HD.blend"
    if os.path.isfile(ziel) and os.path.getmtime(ziel) >= os.path.getmtime(figur):
        return ziel
    stand(stand_datei, stand="figur", text="Die HD-Feinform wird einmalig gerechnet – etwa 2 Minuten.")
    code = blender([figur, "--threads", "8", "--python", os.path.join(HIER, "daz_hd.py"), "--", ziel, "hd=" + dsf,
                    "stufe=4"], protokoll)
    if code != 0 or not os.path.isfile(ziel):
        raise RuntimeError("Die HD-Feinform ließ sich nicht rechnen: " + letzte_zeilen(protokoll))
    return ziel


def main():
    auftrag_datei, stand_datei = sys.argv[1], sys.argv[2]
    protokoll = os.path.splitext(stand_datei)[0] + ".log"
    with open(auftrag_datei, encoding="utf-8") as fh:
        a = json.load(fh)
    try:
        if not a.get("figur"):
            raise RuntimeError("Bitte zuerst eine Person wählen.")
        genesis8_angleichen(a)
        # FSK-18-Schutz (20.11.2026): nur wenn das Studio-Backend es erlaubt (Hendriks PC), darf Kleidung fehlen –
        # die Bilder deckt dann das Studio ab. Auf kiste und in der Fassung für den Professor bleibt es Pflicht.
        frei = a.get("bedeckung_frei") is True
        if not a.get("kleidung") and not frei:
            raise RuntimeError("Bitte Kleidung wählen – die Figur ist im Studio immer angezogen.")
        fehlt = bedeckung_fehlt(a.get("kleidung") or [])
        if fehlt and not frei:
            raise RuntimeError(f"Die Figur braucht noch Kleidung für {' und '.join(fehlt)} – im Studio ist sie immer "
                               "angezogen (Unterwäsche, Schuhe und Handschuhe zählen nicht).")
        global THREADS
        vorlage = a.get("art") == "vorlage"
        if vorlage:
            THREADS = THREADS_VORLAGE
        figur = figur_datei(a, stand_datei, protokoll)
        vorschau = a.get("art") == "vorschau"
        if vorlage:  # ganze Figur im Fotostudio, ohne Raum und Kamera; HD: die Datei der Vorlage ist die HD-Figur
            datei = hd_datei(figur, a["hd"], stand_datei, protokoll) if a.get("hd") else figur
            stand(stand_datei, stand="render", text="Blender zeichnet das Vorlagenbild …", figur=datei)
            opt = ["aufloesung=512x640", "samples=32", "ausschnitt=ganz"] + (["pose=" + a["pose"]] if a.get("pose") else []) \
                + (["mimik=" + str(a["mimik"])] if a.get("mimik") else []) \
                + (["augen=" + str(a["augen"])] if a.get("augen") else []) \
                + (["naegel=" + str(a["naegel"])] if a.get("naegel") else [])
            os.makedirs(os.path.dirname(a["ausgabe"]), exist_ok=True)
            # K4 (21.11.2026): die Samples als Fortschritt – der Ladekreis im Kleiderschrank zeigt sie
            code = blender([figur, "--threads", "8", "--python", os.path.join(HIER, "daz_render.py"), "--",
                            a["ausgabe"], *opt], protokoll,
                           fortschritt=lambda x, y: stand(stand_datei, stand="render", figur=datei,
                                                          text=f"Blender zeichnet das Vorlagenbild … Sample {x} von {y}"))
            if code != 0 or not os.path.isfile(a["ausgabe"]):
                raise RuntimeError("Blender hat kein Bild geliefert: " + letzte_zeilen(protokoll))
            stand(stand_datei, stand="fertig", text="Fertig.", bild=a["ausgabe"], figur=datei)
            return
        if a.get("hd") and not vorschau:
            figur = hd_datei(figur, a["hd"], stand_datei, protokoll)
        q = max(0.0, min(1.0, float(a.get("qualitaet", 0.5))))
        b, h = (int(x) for x in str(a.get("format", "16:9")).split(":"))
        # die Vorschau: Größe und Samples aus dem Qualitätsregler am Live-Blender-Schalter (Standard 640 px, 8)
        v_lang = max(160, min(1280, int(a.get("vorschau_lang") or 640)))
        v_samples = max(1, min(128, int(a.get("vorschau_samples") or 8)))
        lang = v_lang if vorschau else (1280, 1600, 1920)[min(2, int(q * 3))]
        breite, hoehe = (lang, round(lang * h / b / 2) * 2) if b >= h else (round(lang * b / h / 2) * 2, lang)
        opt = ["aufloesung=%dx%d" % (breite, hoehe), "samples=%d" % (v_samples if vorschau else round(24 + q * 104))]
        if a.get("pose"):
            opt.append("pose=" + a["pose"])
        if a.get("mimik"):
            opt.append("mimik=" + str(a["mimik"]))
        if a.get("augen"):
            opt.append("augen=" + str(a["augen"]))
        if a.get("naegel"):
            opt.append("naegel=" + str(a["naegel"]))
        if a.get("augenkontakt"):
            opt.append("augenkontakt=1")
        if vorschau:
            opt += ["vorschau=1", "farben=%d" % (1 if a.get("farben", True) else 0)]
            if a.get("draht"):
                opt.append("draht=1")
        if (a.get("kamera") or {}).get("blende"):
            opt.append("blende=%.1f" % float(a["kamera"]["blende"]))
        raum = a.get("raum")
        if raum:
            ort = a.get("ort") or [0, 0]
            kam = a.get("kamera") or {}
            fremd = fremdraum_rezept(raum)
            # ein fremder Raum (Salon des Professors) kommt zur Figur dazu – sonst die Figur in den Raum
            opt += ["fremdraum=" + fremd if fremd else "figur=" + figur, "ort=%.3f,%.3f" % (ort[0], ort[1]),
                    "drehung=%.1f" % float(a.get("drehung", 0)), "hoehe=%.3f" % float(a.get("hoehe", 0))]
            if kam.get("ort"):
                opt += ["kamera_ort=%.3f,%.3f,%.3f" % tuple(kam["ort"]), "brennweite=%.1f" % float(kam.get("brennweite", 28))]
                if kam.get("blick") is not None:
                    opt += ["kamera_blick=%.1f" % float(kam["blick"]), "kamera_neigung=%.1f" % float(kam.get("neigung", 0))]
            licht = a.get("licht") or {}
            opt += ["lichtvorlage=" + str(licht.get("vorlage", "tag")), "licht=%.0f" % float(licht.get("haupt", 160)),
                    "tageslicht=%.2f" % float(licht.get("tag", 1)), "lampen=%.2f" % float(licht.get("lampen", 1))]
            einzeln = {k: v for k, v in (licht.get("einzeln") or {}).items() if float(v) != 1}
            if einzeln:
                opt.append("lampe=" + "|".join("%s:%.2f" % (k, float(v)) for k, v in einzeln.items()))
            hdri = hdri_datei(licht.get("hdri"), vorschau)  # HDRI-Umgebung statt Himmel und Sonne (21.11.2026)
            if hdri:
                opt += ["hdri=" + hdri, "hdri_staerke=%.2f" % max(0.0, min(10.0, float(licht.get("hdriStaerke", 1)))),
                        "hdri_drehung=%.1f" % (float(licht.get("hdriDrehung", 0)) % 360)]
            start_datei = figur if fremd else raum
        else:
            start_datei = figur
            # HDRI als Hintergrund ohne Raum (Testchat 28.11.2026): nur wenn der Auftrag es ausdrücklich verlangt
            licht = a.get("licht") or {}
            hdri = hdri_datei(licht.get("hdri"), vorschau) if licht.get("hdriHintergrund") else None
            if hdri:
                kam = a.get("kamera") or {}
                opt += ["hdri=" + hdri, "hdri_hintergrund=1",
                        "hdri_staerke=%.2f" % max(0.0, min(10.0, float(licht.get("hdriStaerke", 1)))),
                        "hdri_drehung=%.1f" % (float(licht.get("hdriDrehung", 0)) % 360)]
                if kam.get("ort"):
                    opt += ["kamera_ort=%.3f,%.3f,%.3f" % tuple(kam["ort"]),
                            "brennweite=%.1f" % float(kam.get("brennweite", 50))]
        text = "Blender zeichnet die Vorschau …" if vorschau else "Blender rendert das Bild …"
        stand(stand_datei, stand="render", text=text)
        os.makedirs(os.path.dirname(a["ausgabe"]), exist_ok=True)
        # „… Sample 7 von 16“: das Studio zeigt die Zahlen unter dem Kreis (goldener-workflow.tsx, Fortschritt)
        code = blender([start_datei, "--threads", "8", "--python", os.path.join(HIER, "daz_render.py"), "--",
                        a["ausgabe"], *opt], protokoll,
                       fortschritt=lambda x, y: stand(stand_datei, stand="render", text=f"{text} Sample {x} von {y}"))
        if code != 0 or not os.path.isfile(a["ausgabe"]):
            raise RuntimeError("Blender hat kein Bild geliefert: " + letzte_zeilen(protokoll))
        stand(stand_datei, stand="fertig", text="Fertig.", bild=a["ausgabe"], figur=figur)
    except Exception as fehler:  # noqa: BLE001 – der Grund geht ans Studio
        stand(stand_datei, stand="fehler", text=str(fehler))
        sys.exit(1)


if __name__ == "__main__":
    main()
