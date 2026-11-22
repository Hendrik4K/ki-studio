"""Vergleichsblätter (00 Vergleich.jpg) mit Pillow: Spalten = Varianten, Zeilen = Blender / KI / Hybrid – 22.11.2026."""
import os

from PIL import Image, ImageDraw, ImageFont

ZELLE = 420
RAND = 16
KOPF = 54
LINKS = 170


def schrift(groesse):
    for p in ("/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf", "/usr/share/fonts/google-noto/NotoSans-Regular.ttf",
              "/usr/share/fonts/liberation-sans/LiberationSans-Regular.ttf"):
        if os.path.isfile(p):
            return ImageFont.truetype(p, groesse)
    return ImageFont.load_default(size=groesse)


def blatt(ziel, titel, zeilen):
    """zeilen = [(Beschriftung, [{"kurz": …, "datei": Pfad oder None}, …]), …] → Pfad oder None.
    Fehlende Bilder bleiben als graue Kachel mit „fehlt“ sichtbar (nichts wird geschönt)."""
    zeilen = [(name, liste) for name, liste in zeilen if liste]
    if not zeilen or not any(x.get("datei") for _n, liste in zeilen for x in liste):
        return None
    spalten = max(len(liste) for _n, liste in zeilen)
    seiten = []
    for _n, liste in zeilen:
        for x in liste:
            if x.get("datei"):
                with Image.open(x["datei"]) as im:
                    seiten.append(im.height / im.width)
    hoehe = int(ZELLE * (max(seiten) if seiten else 1.25))
    breite = LINKS + spalten * (ZELLE + RAND) + RAND
    gesamt = KOPF + 40 + len(zeilen) * (hoehe + RAND) + RAND
    bild = Image.new("RGB", (breite, gesamt), (24, 24, 27))
    d = ImageDraw.Draw(bild)
    d.text((RAND, 12), titel, fill=(240, 240, 240), font=schrift(30))
    kopf = zeilen[0][1]
    for s in range(spalten):
        kurz = kopf[s]["kurz"] if s < len(kopf) else ""
        d.text((LINKS + s * (ZELLE + RAND), KOPF + 8), str(kurz), fill=(200, 200, 200), font=schrift(20))
    for z, (name, liste) in enumerate(zeilen):
        y = KOPF + 40 + z * (hoehe + RAND)
        d.text((RAND, y + hoehe // 2 - 12), name, fill=(220, 220, 220), font=schrift(20))
        for s in range(spalten):
            x = LINKS + s * (ZELLE + RAND)
            eintrag = liste[s] if s < len(liste) else {}
            if eintrag.get("datei"):
                with Image.open(eintrag["datei"]) as im:
                    im = im.convert("RGB")
                    im.thumbnail((ZELLE, hoehe))
                    bild.paste(im, (x + (ZELLE - im.width) // 2, y + (hoehe - im.height) // 2))
            else:
                d.rectangle((x, y, x + ZELLE, y + hoehe), fill=(60, 60, 64))
                d.text((x + 12, y + 12), "fehlt", fill=(230, 120, 120), font=schrift(20))
    basis, endung = os.path.splitext(ziel)
    n = 2
    while os.path.exists(ziel):  # nie überschreiben
        ziel = f"{basis} ({n}){endung}"
        n += 1
    bild.save(ziel, quality=90)
    return ziel
