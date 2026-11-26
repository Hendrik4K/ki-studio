"""Material-Zonen eines Kleidungsstücks (Hendrik 26.11.2026, „Girl Boxers Genesis 9“).

Manche Produkte liefern neben vollen Farb-Presets („SwtLove Boxers 01 Cats“: Stoff und Bund ganz neu) auch Presets, die
nur einen Teil der Kanäle setzen: „… 02 Band Friday“ nur den Schriftzug auf dem Bund (Diffuse Overlay), „… 03 Fabric
Ribbed“ nur Struktur und Nähte (Bump, Normal, Glanz). In DAZ Studio legt man sie übereinander. Hier:

- Kleiderschrank (daz_bibliothek.py): die Presets eines Stücks werden in Zonen sortiert – volle Presets in die Farbe,
  Teil-Presets nach den Kanälen, die sie setzen (Schriftzug, Stitches …). Jede Zone ist eine eigene Auswahl im Studio
  („teil“ der Variante, dazu „zone“: True), doppelte Einträge (gleicher Name oder gleiche Bilder) fallen weg.
- Figurbau (daz_figur.py): Teil-Presets werden vor dem Laden in das volle Preset desselben Stücks eingemischt (eine
  neue .duf im Temp-Ordner) – sonst baut der Importer das Material nur aus dem Teil-Preset neu und der Stoff wäre weiß.
  Ist keine Farbe gewählt, wird die Lieferfarbe gesucht (das volle Preset mit den Bildern der Kleidungs-.duf).

Reines Python (kein Blender nötig).
"""
import gzip
import hashlib
import json
import os
import re
import tempfile
from urllib.parse import unquote

VOLL = ("diffuse", "Diffuse Color")  # setzt ein Preset diese Kanäle, ist es ein volles Farb-Preset
# Wort vor den Varianten einer Zone → Name der Auswahl im Studio
ZONEN_NAMEN = {"band": "Schriftzug", "text": "Schriftzug", "logo": "Schriftzug", "fabric": "Stitches",
               "stitches": "Stitches", "stitch": "Stitches", "seams": "Stitches"}
TEMP = os.path.join(tempfile.gettempdir(), "ki-studio-farbzonen")


def laden(pfad):
    with open(pfad, "rb") as fh:
        roh = fh.read()
    if roh[:2] == b"\x1f\x8b":
        roh = gzip.decompress(roh)
    return json.loads(roh.decode("utf-8-sig"))


def _kanal_aus_url(url):
    """„name://@selection#materials/Band:?extra/studio_material_channels/channels/Bump%20Strength/value“ →
    („Band“, „Bump Strength“, Bild-Pfad oder None)."""
    if "#materials/" not in url or ":?" not in url:
        return None, None
    mat, rest = url.split("#materials/", 1)[1].split(":?", 1)
    teile = unquote(rest).split("/")
    kanal = teile[3] if teile[0] == "extra" and len(teile) > 3 else teile[0]
    return unquote(mat), kanal


def kanaele(daten):
    """{Material: {Kanal: Bildname oder None}} – aus den Animationen und den Material-Einträgen."""
    funde = {}
    szene = daten.get("scene", {})
    for a in szene.get("animations", []):
        mat, kanal = _kanal_aus_url(a.get("url", ""))
        if not mat:
            continue
        k = funde.setdefault(mat, {})
        wert = (a.get("keys") or [[0, None]])[0][1]
        if a["url"].endswith("/image_file") and isinstance(wert, str):
            k[kanal] = os.path.basename(wert)
        else:
            k.setdefault(kanal, None)
    for m in szene.get("materials", []):
        mat = (m.get("groups") or [m.get("url", "#").split("#")[-1]])[0]
        k = funde.setdefault(unquote(mat), {})
        if "diffuse" in m:
            k["diffuse"] = os.path.basename(m["diffuse"].get("channel", {}).get("image_file") or "") or None
        for ex in m.get("extra", []):
            for c in ex.get("channels", []) if ex.get("type") == "studio_material_channels" else []:
                kid = c.get("channel", {}).get("id")
                if kid:
                    k[kid] = os.path.basename(c["channel"].get("image_file") or "") or None
    return funde


def ist_voll(k):
    return any(any(v in kanal for v in VOLL) for kanal in k.values())


def diffuse_bilder(k):
    return {b for kanal in k.values() for name, b in kanal.items() if name in VOLL and b}


def _worte(stamm):
    return stamm.split(" ")


def _gemeinsam(staemme):
    """Anzahl der Worte, die alle Namen vorn gemeinsam haben (mindestens eins bleibt jedem)."""
    worte = [_worte(s) for s in staemme]
    n = 0
    while all(len(w) > n + 1 for w in worte) and len({w[n] for w in worte}) == 1:
        n += 1
    return n


def zonen(varianten, wurzel, stamm, unterwaesche=False):
    """Farb-Varianten eines Stücks → in Zonen sortiert (oder unverändert, wenn es keine Teil-Presets gibt).

    varianten: Einträge aus daz_bibliothek (id relativ zu wurzel, bild, teil …). Nur Stücke ohne Teile (teil == "").
    """
    if len(varianten) < 2 or any(v.get("teil") for v in varianten):
        return varianten
    analyse = []
    for v in varianten:
        try:
            k = kanaele(laden(os.path.join(wurzel, v["id"])))
        except (OSError, ValueError):
            return varianten
        analyse.append((v, k))
    if all(ist_voll(k) for _v, k in analyse) or not any(ist_voll(k) for _v, k in analyse):
        return varianten
    gruppen = {}  # Schlüssel → Liste (Variante, Kanäle)
    for v, k in analyse:
        if ist_voll(k):
            schluessel = ""
        else:
            # nach den Kanälen mit Bild (Thursday setzt noch die Overlay-Farbe dazu, gehört aber zum Schriftzug)
            mit_bild = {kanal for kk in k.values() for kanal, b in kk.items() if b}
            schluessel = "|".join(sorted(mit_bild or {kanal for kk in k.values() for kanal in kk}))
        gruppen.setdefault(schluessel, []).append((v, k))
    fertig = []
    farbe = "Unterwäsche-Farbe" if unterwaesche else "Farbe"
    for schluessel in sorted(gruppen, key=lambda s: (s != "", min(os.path.basename(v["id"]) for v, _k in gruppen[s]))):
        liste = gruppen[schluessel]
        dateien = [os.path.basename(v["id"])[:-4] for v, _k in liste]
        if schluessel == "":
            teil = farbe
        else:
            n = _gemeinsam(dateien)
            wort = next((w for w in reversed(_worte(dateien[0])[:n]) if not w.isdigit()), "")
            teil = ZONEN_NAMEN.get(wort.lower(), wort or "Zone %d" % (len(fertig) + 1))
        # Namen: das Gemeinsame je Unterordner (Hersteller) vorn weg, der Name des Stücks auch
        ordner = {}
        for v, _k in liste:
            ordner.setdefault(os.path.dirname(v["id"]), []).append(os.path.basename(v["id"])[:-4])
        gesehen_namen, gesehen_bilder = set(), set()
        for v, k in liste:
            datei = os.path.basename(v["id"])[:-4]
            geschwister = ordner[os.path.dirname(v["id"])]
            name = datei[len(stamm):].strip() if datei.startswith(stamm + " ") else \
                " ".join(_worte(datei)[_gemeinsam(geschwister) if len(geschwister) > 1 else 0:])
            if schluessel and name.lower().startswith(wort.lower() + " "):
                name = name[len(wort) + 1:]
            name = re.sub(r"^\d+ (?=\D)", "", name).strip() or datei
            bilder = tuple(sorted((m, kanal, b) for m, kk in k.items() for kanal, b in kk.items() if b))
            if name.lower() in gesehen_namen or (bilder and bilder in gesehen_bilder):
                continue  # doppelt (Hendrik: keine doppelten Einträge in einer Auswahl)
            gesehen_namen.add(name.lower())
            gesehen_bilder.add(bilder)
            fertig.append({**v, "teil": teil, "name": name, "standard": False, "zone": True})
    return fertig


# ---------------------------------------------------------------------------------------------------------------
# Figurbau: Teil-Presets in das volle Preset einmischen
# ---------------------------------------------------------------------------------------------------------------
def _stueck_von(pfad, kleidung):
    """Die Kleidungs-.duf, in deren Produktordner das Preset liegt (längster passender Ordner)."""
    passend = [k for k in kleidung if pfad.startswith(os.path.dirname(k) + os.sep)]
    return max(passend, key=len) if passend else None


def _bilder_der_datei(pfad):
    try:
        roh = open(pfad, "rb").read()
        roh = gzip.decompress(roh) if roh[:2] == b"\x1f\x8b" else roh
    except OSError:
        return set()
    return {os.path.basename(unquote(b)) for b in re.findall(r'"image_file"\s*:\s*"([^"]+)"', roh.decode("utf-8", "replace"))}


def lieferfarbe(stueck, materialien):
    """Das volle Preset im Produktordner, dessen Farbbilder die Kleidungs-.duf selbst trägt (= wie geliefert)."""
    geliefert = _bilder_der_datei(stueck)
    beste = None
    for ordner, _u, dateien in os.walk(os.path.dirname(stueck)):
        for datei in sorted(dateien):
            if not datei.lower().endswith(".duf") or os.path.join(ordner, datei) == stueck:
                continue
            try:
                k = kanaele(laden(os.path.join(ordner, datei)))
            except (OSError, ValueError):
                continue
            bilder = diffuse_bilder(k)
            if ist_voll(k) and materialien <= set(k) and bilder and bilder <= geliefert:
                if beste is None or len(datei) < len(os.path.basename(beste)):
                    beste = os.path.join(ordner, datei)
    return beste


def _wert(anim, mat, kanal, art="value"):
    for url, a in anim.items():
        if url.endswith("/" + art) and _kanal_aus_url(url) == (mat, kanal):
            return (a.get("keys") or [[0, None]])[0][1]
    return None


def _passende(teil_anim, anim, name, log):
    """Die Animationen eines Teil-Presets ohne Effekte, die der Grund ausgeschaltet hat und deren Farbe das Teil-Preset
    nicht mitbringt: „03 Fabric Ribbed“ schaltet Translucency mit Gewicht 1 ein, aber die Translucency-Farbe kommt aus
    „01 …“ (dunkel) – über einer DAZ-Grundfarbe (Farbe weiß) wäre der Stoff milchig weiß (26.11.2026)."""
    gesetzt = {_kanal_aus_url(a["url"]) for a in teil_anim}
    weg = set()
    for mat, kanal in gesetzt:
        if not kanal or not kanal.endswith(" Weight") or kanal.startswith("Diffuse Overlay"):
            continue
        farbe = kanal[:-len("Weight")] + "Color"
        if (mat, farbe) in gesetzt or _wert(anim, mat, kanal) not in (0, 0.0, None):
            continue
        f = _wert(anim, mat, farbe)
        if (f is None or f == [1, 1, 1]) and not _wert(anim, mat, farbe, "image_file"):
            weg.add((mat, kanal))
    if weg:
        log("Farbzonen:", name, "ohne", sorted("%s/%s" % w for w in weg), "(im Grund aus)")
    return [a for a in teil_anim if _kanal_aus_url(a["url"]) not in weg]


def zusammenlegen(presets, kleidung, log=print):
    """Liste echter Preset-Pfade → Liste zum Laden: Teil-Presets stecken im vollen Preset ihres Stücks.

    kleidung: echte Pfade der getragenen Kleidungs-.duf (für Produktordner und Lieferfarbe)."""
    info = {}
    for p in presets:
        try:
            info[p] = kanaele(laden(p))
        except (OSError, ValueError):
            info[p] = None
    voll = [p for p in presets if info[p] is None or ist_voll(info[p]) or not info[p]]
    teil = [p for p in presets if p not in voll]
    if not teil:
        return list(presets)
    dazu = {}  # volles Preset → Teil-Presets
    ergebnis = list(voll)
    for p in teil:
        stueck = _stueck_von(p, kleidung)
        mats = set(info[p])
        basis = next((v for v in reversed(ergebnis) if info.get(v) and stueck and _stueck_von(v, kleidung) == stueck
                      and mats <= set(info[v])), None)
        if basis is None and stueck:
            basis = lieferfarbe(stueck, mats)
            if basis:
                info[basis] = kanaele(laden(basis))
                ergebnis.insert(0, basis)
                log("Farbzonen: Lieferfarbe", os.path.basename(basis), "als Grund für", os.path.basename(p))
        if basis is None:
            log("Farbzonen: kein volles Preset für", os.path.basename(p), "– allein geladen")
            ergebnis.append(p)
            continue
        dazu.setdefault(basis, []).append(p)
    for basis, teile in dazu.items():
        daten = laden(basis)
        szene = daten.setdefault("scene", {})
        anim = {a["url"]: a for a in szene.get("animations", [])}
        bib = {b.get("id"): b for b in daten.get("image_library", [])}
        for p in teile:
            d = laden(p)
            for a in _passende(d.get("scene", {}).get("animations", []), anim, os.path.basename(p), log):
                # „…/image_file“ ersetzt ein „…/image“ des Grunds (und umgekehrt) – sonst gewinnt das leere Bild
                for alt in (a["url"][:-len("_file")] if a["url"].endswith("/image_file") else
                            a["url"] + "_file" if a["url"].endswith("/image") else None,):
                    if alt:
                        anim.pop(alt, None)
                anim[a["url"]] = a  # der Teil gewinnt
            for b in d.get("image_library", []):
                bib.setdefault(b.get("id"), b)
        szene["animations"] = list(anim.values())
        if bib:
            daten["image_library"] = list(bib.values())
        schluessel = hashlib.sha1("|".join([basis] + teile).encode()).hexdigest()[:10]
        os.makedirs(TEMP, exist_ok=True)
        ziel = os.path.join(TEMP, "%s %s.duf" % (os.path.basename(basis)[:-4], schluessel))
        with open(ziel, "w", encoding="utf-8") as fh:
            json.dump(daten, fh)
        log("Farbzonen:", os.path.basename(basis), "+", [os.path.basename(t) for t in teile], "→", ziel)
        ergebnis[ergebnis.index(basis)] = ziel
    return ergebnis
