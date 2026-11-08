"""Druckfassungen eines GarmentCode-Schnittmusters (…_print_pattern.svg, Maße in cm).

Jedes Teil bekommt auf Wunsch eine Nahtzugabe: außen die durchgezogene Schnittkante, innen gestrichelt
die Nahtlinie. Die Teile werden eng gepackt (wie auf einem Zuschnittplan) und
  * auf A4-Seiten verteilt: eine Übersichtsseite mit Seitenraster und 5-cm-Prüfquadrat, danach nur die
    Seiten, auf denen etwas liegt – jede mit Seitennamen (A1, A2 … B1 …) und Schnittrahmen,
  * als Zuschnittplan auf 140 cm breitem Stoff gezeigt (PNG) – daraus ergibt sich der Stoffbedarf,
  * je Kleidungsstück als eine Seite in Originalgröße (PDF) für Plotter oder Copyshop.

Aufruf:  python a4_bogen.py ZIELORDNER TITEL NAHTZUGABE_CM SVG [SVG …]
Schreibt ZIELORDNER/schnittmuster-a4.pdf, zuschnittplan.png, originalgroesse-N.pdf und zuschnittplan.json.
"""
import io
import json
import os
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

import cairosvg
import svgpathtools
from PIL import Image

SEITE_B, SEITE_H, RAND = 21.0, 29.7, 1.0  # A4 hochkant, cm
FELD_B, FELD_H = SEITE_B - 2 * RAND, SEITE_H - 2 * RAND
LUECKE = 2.0  # zwischen den Teilen
STOFFBREITE = 140.0
SCHRIFT = "Inter, DejaVu Sans, sans-serif"
SVG_NS = "http://www.w3.org/2000/svg"
WOERTER = {
    "left": "links", "right": "rechts", "l": "links", "r": "rechts", "sleeve": "Ärmel", "sl": "Ärmel",
    "ftorso": "Vorderteil", "btorso": "Rückenteil", "f": "vorne", "b": "hinten", "front": "vorne",
    "back": "hinten", "skirt": "Rock", "pant": "Hose", "pants": "Hose", "wb": "Bund", "cuff": "Bündchen",
    "collar": "Kragen", "hood": "Kapuze", "lapel": "Revers", "top": "oben", "bottom": "unten",
    "turtle": "Rollkragen", "godet": "Keil", "level": "Stufe", "volant": "Volant",
}
SEITEN = ("links", "rechts")


def deutsch(name):
    """„pant_r_cuff_skirt_f“ → „Hose Volant vorne rechts“: GarmentCode-Teilenamen für die Schneiderei."""
    woerter = [WOERTER.get(w, w) for w in name.replace("cuff_skirt", "volant").replace("-", "_").split("_") if w]
    return " ".join([w for w in woerter if w not in SEITEN] + [w for w in woerter if w in SEITEN])


def meter(cm):
    return f"{cm / 100:.2f}".replace(".", ",")


def zahl(wert):
    return f"{wert:g}".replace(".", ",")


def naht_text(naht):
    return f"mit {zahl(naht)} cm Nahtzugabe" if naht else "ohne Nahtzugabe"


def teile_aus(pfad, naht=0.0):
    """Jedes Schnittteil einer Druck-SVG: Umriss (Pfad) und Name; die Texte folgen den Pfaden in gleicher Folge.
    Maße (b, h, x0, y0) samt Nahtzugabe ringsum – so wird gepackt."""
    root = ET.parse(pfad).getroot()
    pfade = [el.get("d") for el in root if el.tag.endswith("path")]
    namen = [el.text or "" for el in root if el.tag.endswith("text")]
    teile = []
    for i, d in enumerate(pfade):
        x0, x1, y0, y1 = svgpathtools.parse_path(d).bbox()
        if not d.rstrip().upper().endswith("Z"):
            d += " Z"  # endet am Anfangspunkt, aber offen: sonst fehlt dort an der Schnittkante die Ecke
        teile.append({"d": d, "name": deutsch(namen[i]) if i < len(namen) else "", "naht": naht,
                      "x0": x0 - naht, "y0": y0 - naht, "b": x1 - x0 + 2 * naht, "h": y1 - y0 + 2 * naht})
    return teile


def packen(teile, breite):
    """Regalweise packen: höchste Teile zuerst, Reihe für Reihe bis zur Breite."""
    x = y = reihe = 0.0
    lage = []
    for teil in sorted(teile, key=lambda t: -t["h"]):
        if x > 0 and x + teil["b"] > breite:
            x, y, reihe = 0.0, y + reihe + LUECKE, 0.0
        lage.append((teil, x, y))
        x += teil["b"] + LUECKE
        reihe = max(reihe, teil["h"])
    return lage, max(x + t["b"] for t, x, _ in lage), y + reihe


def zeichnung(lage, strich=0.08, beschriften=True):
    gruppen = []
    for teil, x, y in lage:
        # so groß wie möglich, aber innerhalb des Teils (Zeichenbreite ≈ 0,55 × Schriftgröße)
        groesse = max(0.35, min(3.0, 0.2 * teil["h"], 0.9 * teil["b"] / (0.55 * max(len(teil["name"]), 1))))
        mitte_x, mitte_y = x + teil["b"] / 2, y + teil["h"] / 2
        lage_d = f'd="{teil["d"]}" transform="translate({x - teil["x0"]} {y - teil["y0"]})"'
        if teil["naht"]:
            # Nahtzugabe: ein Strich der Breite 2 × Zugabe reicht genau so weit nach außen; ein weißer, etwas
            # schmalerer darüber lässt nur seine Außenkante stehen – die Schnittkante. Innen deckt das weiße
            # Teil ab, und dessen Rand wird gestrichelt zur Nahtlinie.
            breit = 2 * teil["naht"]
            gruppen.append(f'<path {lage_d} fill="none" stroke="#111" stroke-width="{breit + strich}" '
                           'stroke-linejoin="round"/>')
            gruppen.append(f'<path {lage_d} fill="none" stroke="#fff" stroke-width="{breit - strich}" '
                           'stroke-linejoin="round"/>')
            gruppen.append(f'<path {lage_d} fill="#fff" stroke="#555" stroke-width="{strich * 0.6}" '
                           f'stroke-dasharray="{4 * strich} {3 * strich}"/>')
        else:
            gruppen.append(f'<path {lage_d} fill="none" stroke="#111" stroke-width="{strich}"/>')
        if beschriften and teil["name"]:
            gruppen.append(text(mitte_x, mitte_y, teil["name"], groesse, "#333", anker="middle"))
    return "".join(gruppen)


def text(x, y, inhalt, groesse, farbe="#111", gewicht="normal", anker="start"):
    return (f'<text x="{x}" y="{y}" font-family="{SCHRIFT}" font-size="{groesse}" fill="{farbe}" '
            f'font-weight="{gewicht}" text-anchor="{anker}" dominant-baseline="middle">{inhalt}</text>')


def name(zeile, spalte):
    return f"{chr(65 + zeile)}{spalte + 1}"


def seite_svg(inhalt, x0, y0, beschriftung):
    return "".join([
        f'<svg xmlns="{SVG_NS}" width="{SEITE_B}cm" height="{SEITE_H}cm" viewBox="0 0 {SEITE_B} {SEITE_H}">',
        '<rect width="100%" height="100%" fill="white"/>',
        f'<clipPath id="feld"><rect x="{RAND}" y="{RAND}" width="{FELD_B}" height="{FELD_H}"/></clipPath>',
        f'<g clip-path="url(#feld)"><g transform="translate({RAND - x0} {RAND - y0})">{inhalt}</g></g>',
        f'<rect x="{RAND}" y="{RAND}" width="{FELD_B}" height="{FELD_H}" fill="none" stroke="#999" '
        'stroke-width="0.03" stroke-dasharray="0.3 0.2"/>',
        text(SEITE_B - RAND, RAND / 2, beschriftung, 0.45, "#555", anker="end"),
        "</svg>",
    ])


def hat_inhalt(svg):
    png = cairosvg.svg2png(bytestring=svg.encode(), output_width=210)
    bild = Image.open(io.BytesIO(png)).convert("L")
    rand = int(210 * RAND / SEITE_B) + 2  # Rahmen und Beschriftung nicht mitzählen
    return bild.crop((rand, rand, bild.width - rand, bild.height - rand)).getextrema()[0] < 200


def uebersicht_svg(inhalt, breite, hoehe, spalten, zeilen, belegt, titel, naht):
    links_b = SEITE_H - 2 * RAND - 7.0  # rechts bleibt Platz für das Prüfquadrat
    platz_h = SEITE_B - 2 * RAND - 3.2
    massstab = min(links_b / (spalten * FELD_B), platz_h / (zeilen * FELD_H))
    raster = []
    for z in range(zeilen):
        for s in range(spalten):
            farbe = "#2563eb" if (z, s) in belegt else "#ccc"
            raster.append(f'<rect x="{s * FELD_B}" y="{z * FELD_H}" width="{FELD_B}" height="{FELD_H}" '
                          f'fill="none" stroke="{farbe}" stroke-width="{0.05 / massstab}"/>')
            raster.append(text(s * FELD_B + 1, z * FELD_H + 2, name(z, s), 1.8, farbe, "bold"))
    qx = SEITE_H - RAND - 5.5
    return "".join([
        f'<svg xmlns="{SVG_NS}" width="{SEITE_H}cm" height="{SEITE_B}cm" viewBox="0 0 {SEITE_H} {SEITE_B}">',
        '<rect width="100%" height="100%" fill="white"/>',
        text(RAND, RAND + 0.4, titel, 0.7, gewicht="bold"),
        text(RAND, RAND + 1.3, f"Schnittmuster in Originalgröße ({breite:.0f} × {hoehe:.0f} cm), {naht_text(naht)} – "
             f"{len(belegt)} A4-Seiten bei 100 % drucken, nicht „an Seite anpassen“.", 0.4, "#333"),
        text(RAND, RAND + 2.0, "Blaue Seiten an den gestrichelten Rahmen beschneiden und nach dem Raster "
             "aneinanderkleben." + (" Durchgezogen: Schnittkante, gestrichelt: Nahtlinie." if naht else ""),
             0.4, "#333"),
        f'<g transform="translate({RAND} {RAND + 3.2}) scale({massstab})">{inhalt}{"".join(raster)}</g>',
        f'<rect x="{qx}" y="{SEITE_B - RAND - 5}" width="5" height="5" fill="none" stroke="#c00" '
        'stroke-width="0.05"/>',
        text(qx, SEITE_B - RAND - 6.6, "Prüfquadrat:", 0.4, "#c00", "bold"),
        text(qx, SEITE_B - RAND - 6.0, "muss 5 × 5 cm messen", 0.4, "#c00"),
        text(RAND, SEITE_B - RAND / 2, "Erstellt mit ChatGarment und GarmentCode – aus einem Foto geschätzt, "
             "vor dem Zuschneiden an echten Körpermaßen prüfen.", 0.32, "#777"),
        "</svg>",
    ])


def a4_pdf(teile, ziel, titel, naht):
    spalten = 4  # 76 cm breit packen – passt gut auf A4-Seiten
    lage, breite, hoehe = packen(teile, spalten * FELD_B)
    inhalt = zeichnung(lage)
    spalten, zeilen = int(-(-breite // FELD_B)), int(-(-hoehe // FELD_H))
    seiten, belegt = [], set()
    for z in range(zeilen):
        for s in range(spalten):
            svg = seite_svg(inhalt, s * FELD_B, z * FELD_H, f"{titel} · Seite {name(z, s)}")
            if hat_inhalt(svg):
                belegt.add((z, s))
                seiten.append(svg)
    with tempfile.TemporaryDirectory() as tmp:
        pdfs = []
        uebersicht = uebersicht_svg(inhalt, breite, hoehe, spalten, zeilen, belegt, titel, naht)
        for i, svg in enumerate([uebersicht] + seiten):
            pfad = os.path.join(tmp, f"{i:03}.pdf")
            cairosvg.svg2pdf(bytestring=svg.encode(), write_to=pfad)
            pdfs.append(pfad)
        subprocess.run(["pdfunite", *pdfs, ziel], check=True)
    return len(seiten)


def zuschnittplan(teile, ziel, naht):
    """Die Teile auf 140 cm breitem Stoff – die Länge ist der Stoffbedarf."""
    lage, _, laenge = packen(teile, STOFFBREITE - 2 * LUECKE)
    rand, oben = 12.0, 14.0
    b, h = STOFFBREITE + 2 * rand, laenge + 2 * LUECKE + oben + rand
    svg = "".join([
        f'<svg xmlns="{SVG_NS}" width="{b * 10}" height="{h * 10}" viewBox="0 0 {b} {h}">',
        '<rect width="100%" height="100%" fill="white"/>',
        text(rand, 5, "Zuschnittplan", 4, gewicht="bold"),
        text(rand, 10, f"Stoffbreite {STOFFBREITE:.0f} cm · Stoffbedarf ca. {meter(laenge + 2 * LUECKE)} m "
             f"({naht_text(naht)})", 2.6, "#444"),
        f'<rect x="{rand}" y="{oben}" width="{STOFFBREITE}" height="{laenge + 2 * LUECKE}" fill="#f1ecf9" '
        'stroke="#a08ec8" stroke-width="0.3"/>',
        f'<g transform="translate({rand + LUECKE} {oben + LUECKE})">{zeichnung(lage, strich=0.35)}</g>',
        "</svg>",
    ])
    cairosvg.svg2png(bytestring=svg.encode(), write_to=ziel, output_width=1400)
    return round((laenge + 2 * LUECKE) / 100, 2)


def originalgroesse(teile, ziel, titel, naht):
    """Ein Kleidungsstück auf einer Seite in Originalgröße (bis 90 cm breit – passt auf Plotterrollen)."""
    lage, breite, hoehe = packen(teile, 90.0)
    b, h = breite + 2 * RAND, hoehe + 2 * RAND + 1.5
    svg = "".join([
        f'<svg xmlns="{SVG_NS}" width="{b}cm" height="{h}cm" viewBox="0 0 {b} {h}">',
        '<rect width="100%" height="100%" fill="white"/>',
        text(RAND, RAND, f"{titel} – Originalgröße, {naht_text(naht)}", 0.6, gewicht="bold"),
        f'<g transform="translate({RAND} {RAND + 1.5})">{zeichnung(lage)}</g>',
        "</svg>",
    ])
    cairosvg.svg2pdf(bytestring=svg.encode(), write_to=ziel)


def druckfassungen(ordner, titel, svgs, naht=0.0):
    je_stueck = [teile_aus(pfad, naht) for pfad in svgs]
    teile = [teil for stueck in je_stueck for teil in stueck]
    seiten = a4_pdf(teile, os.path.join(ordner, "schnittmuster-a4.pdf"), titel, naht)
    stoff = zuschnittplan(teile, os.path.join(ordner, "zuschnittplan.png"), naht)
    gross = []
    for i, stueck in enumerate(je_stueck):
        pfad = os.path.join(ordner, f"originalgroesse-{i + 1}.pdf")
        originalgroesse(stueck, pfad, titel, naht)
        gross.append(pfad)
    info = {"a4_seiten": seiten, "stoffbedarf_m": stoff, "schnittteile": [t["name"] for t in teile],
            "originalgroesse": gross, "nahtzugabe_cm": naht}
    with open(os.path.join(ordner, "zuschnittplan.json"), "w") as fh:
        json.dump(info, fh, ensure_ascii=False)
    return info


def main():
    print(json.dumps(druckfassungen(sys.argv[1], sys.argv[2], sys.argv[4:], float(sys.argv[3])), ensure_ascii=False))


if __name__ == "__main__":
    main()
