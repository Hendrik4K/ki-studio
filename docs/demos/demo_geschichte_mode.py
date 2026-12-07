"""Demo-GIF „Mode“ als Geschichte: vom Foto eines T-Shirts bis zum fertigen Shirt am Körper.

1 Foto: das echte Vorlagefoto aus der Fashion-Werkstatt geht in den PC.
2 Schnittmuster: die Teile (Vorderteil, Rückenteil, zwei Ärmel, Halsbündchen) legen sich aufs Papier.
3 Ausdrucken: der Drucker gibt Seite für Seite A4 aus, die Seiten setzen sich zum Schnittmuster zusammen.
4 Nähen: aus Papier wird Stoff, die Teile wandern zusammen, die Nadel näht die Nähte.
5 Verschicken: das Shirt wird gefaltet, kommt in ein Paket und geht auf die Reise.
6 Anziehen: Paket auf, Shirt an – passt.
Die Fashion-Werkstatt gibt wirklich ein A4-Schnittmuster zum Ausdrucken und einen Zuschnittplan aus; die Teile
sind hier vereinfacht gezeichnet (Fußnote im GIF).

Aufruf:  python3 -I docs/demos/demo_geschichte_mode.py docs/demos/mode.gif <Vorlagefoto.png>
Probe-Einzelbilder:  python3 -I docs/demos/demo_geschichte_mode.py x <foto> --probe 4.0 9.0"""
import math, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import demo_gif as dg   # noqa: E402
from demo_gif import (W, H, S, TEXT, GRAU, LIME, KARTE, clamp, ease_out, ease_in, ease_back, ease_io, mix,  # noqa: E402
                      font, karte, karte_computer, setze, punkte, hintergrund, titel, runde_ecken)
from demo_geschichte_sprache import gesicht, ringe  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

FPS = 10
dg.BEREICH, dg.UNTERZEILE = "MODE", "Foto rein – Schnittmuster raus. Ausdrucken, nähen, anziehen."
MITTE, CY = W / 2, H / 2 + 4
LINKS, RECHTS = MITTE - 380, MITTE + 380
FOTO = sys.argv[2] if len(sys.argv) > 2 else "Foto.png"
PAPIER, LINIE = (244, 243, 238), (40, 42, 46)
STOFF, STOFF_RAND = (238, 238, 234), (150, 150, 146)
PAKET, PAKET_D = (198, 152, 104), (160, 118, 76)
JEANS = (52, 84, 140)

TITEL = 1.9
SZENEN = [("Foto", 3.0), ("Schnittmuster", 3.3), ("Ausdrucken", 3.8), ("Nähen", 4.2), ("Verschicken", 3.2),
          ("Anziehen", 3.6)]
STARTS = []
_t = TITEL
for _, dauer in SZENEN:
    STARTS.append(_t); _t += dauer
DAUER = _t
N = int(FPS * DAUER)


# ---------- Formen ----------
def bez(p0, p1, p2, n=10):
    return [((1 - u) ** 2 * p0[0] + 2 * (1 - u) * u * p1[0] + u * u * p2[0],
             (1 - u) ** 2 * p0[1] + 2 * (1 - u) * u * p1[1] + u * u * p2[1]) for u in (i / n for i in range(n + 1))]


def rumpf(hals):
    return (bez((0.30, 0.02), (0.5, hals), (0.70, 0.02)) + [(0.98, 0.10)]
            + bez((0.98, 0.10), (0.84, 0.20), (0.88, 0.34)) + [(0.90, 1.0), (0.10, 1.0)]
            + bez((0.12, 0.34), (0.16, 0.20), (0.02, 0.10)))


TEILE = {   # Name: (Form in 0…1, Breite, Höhe, Lage auf dem Papier links oben)
    "Vorderteil": (rumpf(0.24), 150, 170, (34, 52)),
    "Rückenteil": (rumpf(0.08), 150, 170, (204, 52)),
    "Ärmel": (bez((0, 0.8), (0.5, -0.3), (1, 0.8)) + [(0.88, 1.0), (0.12, 1.0)], 128, 82, (378, 52)),
    "Ärmel ": (bez((0, 0.8), (0.5, -0.3), (1, 0.8)) + [(0.88, 1.0), (0.12, 1.0)], 128, 82, (378, 146)),
    "Halsbündchen": ([(0, 0), (1, 0), (1, 1), (0, 1)], 236, 20, (34, 250)),
}
PAPIER_B, PAPIER_H = 540, 292


def teil_bild(name, stoff=False, alpha=1.0):
    form, b, h, _ = TEILE[name]
    k = Image.new("RGBA", ((b + 16) * S, (h + 16) * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    pts = [((8 + x * b) * S, (8 + y * h) * S) for x, y in form]
    a = int(255 * alpha)
    if stoff:
        d.polygon(pts, fill=STOFF + (a,), outline=STOFF_RAND + (a,))
    else:
        cx, cy = (8 + b / 2) * S, (8 + h / 2) * S   # Nahtzugabe gestrichelt außen
        aussen = [(cx + (x - cx) * 1.06, cy + (y - cy) * (1.06 if h > 40 else 1.4)) for x, y in pts]
        for i in range(len(aussen)):
            p, q = aussen[i], aussen[(i + 1) % len(aussen)]
            n = max(1, int(math.dist(p, q) / (7 * S)))
            for j in range(0, n, 2):
                d.line([(p[0] + (q[0] - p[0]) * j / n, p[1] + (q[1] - p[1]) * j / n),
                        (p[0] + (q[0] - p[0]) * (j + 1) / n, p[1] + (q[1] - p[1]) * (j + 1) / n)],
                       fill=(120, 120, 120, a), width=int(1.2 * S))
        d.polygon(pts, fill=(255, 255, 255, a), outline=LINIE + (a,), width=int(2 * S))
        if h > 40:   # Fadenlauf
            x = (8 + b / 2) * S
            d.line([x, (8 + h * 0.42) * S, x, (8 + h * 0.84) * S], fill=LINIE + (a,), width=int(1.4 * S))
            for s in (-1, 1):
                d.line([x, (8 + h * 0.42) * S, x + s * 4 * S, (8 + h * 0.42 + 6) * S], fill=LINIE + (a,), width=int(1.4 * S))
    f = font(12 if h > 40 else 10, "Bold")
    t = name.strip()
    ty = (8 + h * (0.62 if name.startswith("Ärmel") else 0.30)) * S if h > 40 else (8 + 3) * S
    d.text(((8 + b / 2) * S - f.getlength(t) / 2, ty), t, font=f, fill=(LINIE if not stoff else (110, 110, 110)) + (a,))
    return k


def papier(sichtbar=None, raster=0.0, klebe=0.0):
    """Schnittmusterbogen; sichtbar: {Name: Anteil}; raster: A4-Linien; klebe: Klebestreifen"""
    k = Image.new("RGBA", (PAPIER_B * S, PAPIER_H * S), (0, 0, 0, 0))
    ImageDraw.Draw(k).rounded_rectangle([0, 0, k.width - 1, k.height - 1], radius=10 * S, fill=PAPIER + (255,))
    for name, (_, b, h, (x, y)) in TEILE.items():
        v = 1.0 if sichtbar is None else sichtbar.get(name, 0.0)
        if v <= 0:
            continue
        tb = teil_bild(name, alpha=clamp(v * 3))
        if v < 1:
            sk = 0.6 + 0.4 * ease_back(v)
            tb = tb.resize((max(1, int(tb.width * sk)), max(1, int(tb.height * sk))), Image.LANCZOS)
        k.alpha_composite(tb, (int((x + b / 2 + 8) * S - tb.width / 2), int((y + h / 2 + 8) * S - tb.height / 2)))
    d = ImageDraw.Draw(k)
    if raster > 0:
        a = int(255 * raster)
        for i in range(1, 4):
            x = PAPIER_B * i / 4 * S
            for y in range(0, PAPIER_H * S, 10 * S):
                d.line([x, y, x, y + 5 * S], fill=(120, 130, 150, a), width=int(1.2 * S))
        y = PAPIER_H / 2 * S
        for x in range(0, PAPIER_B * S, 10 * S):
            d.line([x, y, x + 5 * S, y], fill=(120, 130, 150, a), width=int(1.2 * S))
    if klebe > 0:
        for i in range(1, 4):
            for j in range(2):
                cx, cy = PAPIER_B * i / 4, PAPIER_H * (0.25 + 0.5 * j)
                if klebe * 6 > (i - 1) + j * 3:
                    d.rectangle([(cx - 7) * S, (cy - 16) * S, (cx + 7) * S, (cy + 16) * S], fill=(230, 220, 160, 150))
    return k


def shirt_punkte(cx, cy, b):
    """T-Shirt-Umriss (fertig genäht), Mittelpunkt cx, cy, Breite b – Bildpunkte mal S"""
    form = (bez((34, 3), (50, 18), (66, 3)) + [(86, 8), (100, 32), (86, 41), (78, 31), (78, 100), (22, 100), (22, 31),
                                                (14, 41), (0, 32), (14, 8)])
    h = b * 1.0
    return [((cx + (x / 100 - 0.5) * b) * S, (cy + (y / 100 - 0.5) * h) * S) for x, y in form]


NAEHTE = [[(34, 3), (14, 8)], [(66, 3), (86, 8)], [(20, 6), (22, 31)], [(80, 6), (78, 31)], [(22, 31), (22, 100)],
          [(78, 31), (78, 100)]]


def zeichne_shirt(bild, cx, cy, b, alpha=1.0, naht=0.0, nadel=False):
    if alpha < 0.999:
        return schicht(bild, alpha, lambda e: zeichne_shirt(e, cx, cy, b, 1.0, naht, nadel))
    d = ImageDraw.Draw(bild)
    a = int(255 * alpha)
    pts = shirt_punkte(cx, cy, b)
    d.polygon(pts, fill=STOFF + (a,), outline=STOFF_RAND + (a,), width=int(2 * S))
    # Halsbündchen
    hals = [((cx + (x / 100 - 0.5) * b) * S, (cy + (y / 100 - 0.5) * b) * S) for x, y in bez((34, 3), (50, 18), (66, 3))]
    d.line(hals, fill=(205, 205, 200, a), width=int(5 * S), joint="curve")
    nadel_pos = None
    for i, (p, q) in enumerate(NAEHTE):   # Stiche laufen Naht für Naht
        anteil = clamp(naht * len(NAEHTE) - i)
        if anteil <= 0:
            continue
        p0 = ((cx + (p[0] / 100 - 0.5) * b), (cy + (p[1] / 100 - 0.5) * b))
        q0 = ((cx + (q[0] / 100 - 0.5) * b), (cy + (q[1] / 100 - 0.5) * b))
        laenge = math.dist(p0, q0)
        n = int(laenge / 6)
        for j in range(int(n * anteil)):
            u0, u1 = j / n, (j + 0.55) / n
            d.line([((p0[0] + (q0[0] - p0[0]) * u0) * S, (p0[1] + (q0[1] - p0[1]) * u0) * S),
                    ((p0[0] + (q0[0] - p0[0]) * u1) * S, (p0[1] + (q0[1] - p0[1]) * u1) * S)],
                   fill=(120, 170, 0, a), width=int(2.2 * S))
        if 0 < anteil < 1:
            nadel_pos = (p0[0] + (q0[0] - p0[0]) * anteil, p0[1] + (q0[1] - p0[1]) * anteil)
    if nadel and nadel_pos:
        x, y = nadel_pos
        d.line([(x + 4) * S, (y - 34) * S, x * S, y * S], fill=(210, 214, 220), width=int(3 * S))
        d.ellipse([(x + 2) * S, (y - 36) * S, (x + 7) * S, (y - 29) * S], outline=(80, 84, 90), width=int(1.4 * S))
        d.line([(x + 5) * S, (y - 33) * S, (x + 30) * S, (y - 46) * S, (x + 44) * S, (y - 38) * S], fill=LIME,
               width=int(2 * S))


def schicht(bild, alpha, zeichnen):
    """Zeichnet auf eine eigene Ebene und blendet sie mit alpha ein (ImageDraw überschreibt sonst nur)"""
    if alpha <= 0.01:
        return
    ebene = Image.new("RGBA", bild.size, (0, 0, 0, 0))
    zeichnen(ebene)
    ebene.putalpha(ebene.getchannel("A").point(lambda v: int(v * alpha)))
    bild.alpha_composite(ebene)


# ---------- Karten ----------
def karte_foto(bild, zeile1, zeile2):
    hoch = 190
    b = bild.resize((int(bild.width * hoch * S / bild.height), hoch * S), Image.LANCZOS).convert("RGBA")
    breite = b.width / S + 28
    k = karte(breite, 270)
    k.alpha_composite(b, (14 * S, 14 * S)) if False else k.paste(b, (14 * S, 14 * S), runde_ecken(b, 10 * S))
    d = ImageDraw.Draw(k)
    d.text((18 * S, 214 * S), zeile1, font=font(18, "Bold"), fill=TEXT)
    d.text((18 * S, 240 * S), zeile2, font=font(13, "Regular"), fill=GRAU)
    return k


def karte_drucker(t, druckt):
    k = karte(200, 230, glanz=0.6 if druckt else 0.0)
    d = ImageDraw.Draw(k)
    wack = math.sin(t * 40) * (1.5 if druckt else 0)
    x0, y0 = 40 * S, (48 + wack) * S
    d.rectangle([x0 + 22 * S, y0 - 22 * S, x0 + 98 * S, y0 + 4 * S], fill=PAPIER, outline=TEXT, width=int(2 * S))
    d.rounded_rectangle([x0, y0, x0 + 120 * S, y0 + 62 * S], radius=10 * S, fill=(42, 45, 50), outline=TEXT, width=int(3 * S))
    d.rectangle([x0 + 18 * S, y0 + 40 * S, x0 + 102 * S, y0 + 48 * S], fill=(19, 20, 22))
    d.ellipse([x0 + 98 * S, y0 + 14 * S, x0 + 108 * S, y0 + 24 * S], fill=LIME if druckt and int(t * 6) % 2 else GRAU)
    d.text((20 * S, 160 * S), "Drucker", font=font(20, "Bold"), fill=TEXT)
    d.text((20 * S, 190 * S), "A4 · bei 100 %", font=font(14, "Regular"), fill=GRAU)
    return k


def paket(bild, cx, cy, b, deckel, alpha=1.0, schrift=True):
    """Paket; deckel 0 = offen (Klappen hoch), 1 = zu"""
    if alpha < 0.999:
        return schicht(bild, alpha, lambda e: paket(e, cx, cy, b, deckel, 1.0, schrift))
    d = ImageDraw.Draw(bild)
    a = int(255 * alpha)
    h = b * 0.62
    x0, y0, x1, y1 = (cx - b / 2) * S, (cy - h / 2) * S, (cx + b / 2) * S, (cy + h / 2) * S
    klappe = (1 - deckel) * 0.45 * b * S
    d.polygon([(x0, y0), (x0 - klappe * 0.3, y0 - klappe), (cx * S - 4 * S, y0 - klappe), (cx * S, y0)], fill=PAKET_D + (a,))
    d.polygon([(x1, y0), (x1 + klappe * 0.3, y0 - klappe), (cx * S + 4 * S, y0 - klappe), (cx * S, y0)], fill=PAKET_D + (a,))
    d.rectangle([x0, y0, x1, y1], fill=PAKET + (a,))
    if deckel > 0.9:
        d.rectangle([cx * S - 9 * S, y0, cx * S + 9 * S, y1], fill=(225, 205, 160, a))
        if schrift:
            f = font(12, "Bold")
            d.text((x0 + 12 * S, y1 - 24 * S), "KI-STUDIO", font=f, fill=(90, 62, 36, a))


def figur(bild, cx, cy, laune, mund, alpha=1.0, shirt=1.0):
    """Figur mit Jeans und (shirt=1) dem neuen T-Shirt"""
    if alpha < 0.999:
        return schicht(bild, alpha, lambda e: figur(e, cx, cy, laune, mund, 1.0, shirt))
    d = ImageDraw.Draw(bild)
    a = int(255 * alpha)
    for s in (-1, 1):   # Beine
        d.rounded_rectangle([(cx + s * 22 - 17) * S, (cy + 50) * S, (cx + s * 22 + 17) * S, (cy + 150) * S], radius=8 * S,
                            fill=JEANS + (a,))
    for s in (-1, 1):   # Arme
        d.line([(cx + s * 62) * S, (cy - 34) * S, (cx + s * 78) * S, (cy + 58) * S], fill=TEXT + (a,), width=int(20 * S))
        d.line([(cx + s * 62) * S, (cy - 34) * S, (cx + s * 78) * S, (cy + 58) * S], fill=(42, 45, 50, a), width=int(14 * S))
    d.rounded_rectangle([(cx - 44) * S, (cy - 70) * S, (cx + 44) * S, (cy + 60) * S], radius=14 * S, fill=(42, 45, 50, a),
                        outline=TEXT + (a,), width=int(3 * S))
    if shirt > 0:
        zeichne_shirt(bild, cx, cy, 150 * (0.9 + 0.1 * ease_back(shirt)), alpha=alpha * clamp(shirt * 2))
    g = gesicht(96, laune=laune, alter=0.3, mund=mund, rand=TEXT)
    if alpha < 1:
        g.putalpha(g.getchannel("A").point(lambda v: int(v * alpha)))
    bild.alpha_composite(g, (int((cx - 48) * S), int((cy - 165) * S)))


# ---------- Szenen ----------
class Daten:
    foto = None


def zeile(bild, text, y=H - 66):
    f = font(15, "Medium")
    n = Image.new("RGBA", (int(f.getlength(text)) + 4, 24 * S), (0, 0, 0, 0))
    ImageDraw.Draw(n).text((0, 0), text, font=f, fill=GRAU)
    return n


def szene_foto(bild, s, t):
    raus = ease_in((s - 2.6) / 0.4)
    kf = karte_foto(Daten.foto, "Ein T-Shirt", "Foto als Vorlage")
    setze(bild, kf, LINKS + 80 - 200 * raus, CY, ease_back(s / 0.45), clamp(s / 0.2) * (1 - raus))
    if s > 0.6:
        kc = karte_computer("Fashion-Werkstatt", "lokal · RX 7800 XT", t, 1.0 <= s < 2.5)
        setze(bild, kc, MITTE + 120 - 200 * raus, CY, ease_back((s - 0.6) / 0.45), clamp((s - 0.6) / 0.2) * (1 - raus))
        punkte(bild, LINKS + 80 + kf.width / S / 2 + 8 - 200 * raus, MITTE + 120 - 138 - 200 * raus, CY,
               clamp((s - 0.6) / 0.3) * (1 - raus), t)


PX = MITTE + 70   # Mitte des Papiers in Szene 2 und 3


def szene_schnitt(bild, s, t):
    kc = karte_computer("Fashion-Werkstatt", "lokal · RX 7800 XT", t, s < 2.4)
    weg = ease_in((s - 2.7) / 0.5)
    setze(bild, kc, LINKS - 30 - 100 * weg, CY, 0.8, 1 - weg)
    namen = list(TEILE)
    sicht = {n: clamp((s - 0.4 - i * 0.35) / 0.4) for i, n in enumerate(namen)}
    setze(bild, papier(sicht), PX, CY, ease_back(s / 0.4), clamp(s / 0.2))
    punkte(bild, LINKS - 30 + 104 - 100 * weg, PX - PAPIER_B / 2 - 8, CY, clamp(s / 0.3) * (1 - weg), t)
    n = zeile(bild, "Vorderteil, Rückenteil, 2 Ärmel, Halsbündchen – mit Nahtzugabe")
    setze(bild, n, PX, CY + PAPIER_H / 2 + 26, 1, clamp((s - 1.6) / 0.4))


def szene_drucken(bild, s, t):
    raus = ease_in((s - 3.4) / 0.4)
    xd = LINKS - 30
    seiten = 8
    fertig = [clamp((s - 0.5 - i * 0.26) / 0.34) for i in range(seiten)]
    druckt = 0.4 < s < 0.5 + seiten * 0.26 + 0.2
    setze(bild, karte_drucker(t, druckt), xd - 150 * raus, CY, ease_back(s / 0.4), clamp(s / 0.2) * (1 - raus))
    voll = papier(raster=1.0, klebe=clamp((s - 3.0) / 0.4))
    # leerer Platz, auf dem sich die Seiten sammeln
    rahmen = Image.new("RGBA", voll.size, (0, 0, 0, 0))
    ImageDraw.Draw(rahmen).rounded_rectangle([0, 0, voll.width - 1, voll.height - 1], radius=10 * S,
                                             outline=(70, 74, 82, 255), width=int(2 * S))
    setze(bild, rahmen, PX, CY, 1, 1 - fertig[0] * 0.999)
    bw, bh = PAPIER_B / 4, PAPIER_H / 2
    for i in range(seiten):
        if fertig[i] <= 0:
            continue
        sx, sy = i % 4, i // 4
        stueck = voll.crop((int(sx * bw * S), int(sy * bh * S), int((sx + 1) * bw * S), int((sy + 1) * bh * S)))
        zx, zy = PX - PAPIER_B / 2 + (sx + 0.5) * bw, CY - PAPIER_H / 2 + (sy + 0.5) * bh
        u = ease_io(fertig[i])
        x = xd + 10 + (zx - xd - 10) * u
        y = CY - 30 + (zy - CY + 30) * u - math.sin(u * math.pi) * 60
        setze(bild, stueck, x, y, 0.55 + 0.45 * u, 1)
    n = zeile(bild, "Seite für Seite auf A4 – zusammenkleben, ausschneiden")
    setze(bild, n, PX, CY + PAPIER_H / 2 + 26, 1, clamp((s - 2.4) / 0.4) * (1 - raus))


def szene_naehen(bild, s, t):
    """Teile werden Stoff und wandern zusammen, dann näht die Nadel"""
    zusammen = ease_io((s - 0.3) / 1.1)
    cx, cy, b = MITTE, CY - 10, 300
    ziele = {"Vorderteil": (cx, cy + 18, 0), "Rückenteil": (cx, cy + 18, 0), "Ärmel": (cx - 118, cy - 48, 32),
             "Ärmel ": (cx + 118, cy - 48, -32), "Halsbündchen": (cx, cy - 140, 0)}
    if s < 0.6:
        bogen = papier(raster=1.0, klebe=1.0)
        bogen = Image.new("RGBA", bogen.size, (0, 0, 0, 0)); ImageDraw.Draw(bogen).rounded_rectangle([0, 0, bogen.width - 1, bogen.height - 1], radius=10 * S, fill=PAPIER + (255,))
        setze(bild, bogen, PX, CY, 1, 1 - clamp(s / 0.5))
    if s < 1.7:
        for name, (_, tb, th, (x, y)) in TEILE.items():
            sx = PX - PAPIER_B / 2 + x + tb / 2 + 8   # aus der Lage am Ende von Szene 3
            sy = CY - PAPIER_H / 2 + y + th / 2 + 8
            zx, zy, dreh = ziele[name]
            img = teil_bild(name, stoff=zusammen > 0.15)
            if dreh:
                img = img.rotate(dreh * zusammen, resample=Image.BICUBIC, expand=True)
            setze(bild, img, sx + (zx - sx) * zusammen, sy + (zy - sy) * zusammen, 1 + 0.25 * zusammen,
                  1 - clamp((s - 1.3) / 0.4))
    if s > 1.3:
        zeichne_shirt(bild, cx, cy, b, alpha=clamp((s - 1.3) / 0.4), naht=clamp((s - 1.7) / 2.0), nadel=s < 3.75)
        n = zeile(bild, "Leute nähen es zusammen")
        setze(bild, n, MITTE, H - 70, 1, clamp((s - 1.7) / 0.4))


def szene_verschicken(bild, s, t):
    cx, cy = MITTE, CY - 10
    falten = ease_io(s / 0.8)          # Shirt schrumpft und fällt ins Paket
    zu = ease_io((s - 0.9) / 0.4)
    fahrt = ease_io((s - 1.5) / 1.4)
    px = cx + (RECHTS - cx) * fahrt
    py = cy + 70 - math.sin(fahrt * math.pi) * 40
    if s < 1.0:
        paket(bild, cx, cy + 70, 200, 0.0, alpha=clamp(s / 0.2))
        zeichne_shirt(bild, cx, cy + (60 - 0) * falten, 300 * (1 - 0.6 * falten), alpha=1 - clamp((s - 0.7) / 0.25))
    else:
        if fahrt > 0:
            d = ImageDraw.Draw(bild)
            for i in range(int((px - cx) / 14)):
                x = cx + i * 14
                y = cy + 70 + 75
                d.ellipse([(x - 2) * S, (y - 2) * S, (x + 2) * S, (y + 2) * S], fill=mix((70, 74, 82), LIME, 0.5))
        paket(bild, px, py, 200 - 40 * fahrt, zu)
    n = zeile(bild, "wird verschickt")
    setze(bild, n, MITTE, H - 70, 1, clamp((s - 1.5) / 0.4) * (1 - clamp((s - 2.8) / 0.3)))


def szene_anziehen(bild, s, t):
    raus = ease_in((s - 3.2) / 0.4)
    auf = ease_out(s / 0.4)
    paket(bild, RECHTS, CY + 70, 160, 1 - auf, alpha=1 - clamp((s - 1.3) / 0.4))
    flug = ease_io((s - 0.5) / 0.7)
    an = clamp((s - 1.2) / 0.3)
    a_fig = clamp(s / 0.3) * (1 - raus)
    setze_fig = ease_back(s / 0.45)
    figur(bild, MITTE, CY + 10 + 20 * (1 - setze_fig), laune=0.1 + 0.9 * an, mund=0.5 * an, alpha=a_fig, shirt=an)
    if 0.5 < s < 1.25:   # Shirt fliegt aus dem Paket
        x = RECHTS + (MITTE - RECHTS) * flug
        y = CY + 40 + (CY + 10 - CY - 40) * flug - math.sin(flug * math.pi) * 90
        zeichne_shirt(bild, x, y, 90 + 60 * flug)
    ringe(bild, MITTE, CY - 10, (s - 1.2) / 0.9, 150)
    if s > 1.4:
        n = zeile(bild, "und du ziehst es an. Passt!")
        setze(bild, n, MITTE, H - 66, 1, clamp((s - 1.4) / 0.4) * (1 - raus))


SZENE_FN = [szene_foto, szene_schnitt, szene_drucken, szene_naehen, szene_verschicken, szene_anziehen]


def frame(t):
    bild = hintergrund(t, FPS).convert("RGBA")
    d = ImageDraw.Draw(bild)
    d.ellipse([28 * S, 28 * S, 38 * S, 38 * S], fill=LIME)
    d.text((48 * S, 23 * S), "KI-STUDIO", font=font(15, "Bold"), fill=TEXT)
    titel(bild, t, clamp(t / 0.5) * (1 - clamp((t - TITEL + 0.5) / 0.4)))
    if t >= TITEL:
        nr = max(i for i, st in enumerate(STARTS) if t >= st)
        SZENE_FN[nr](bild, t - STARTS[nr], t)
        f = font(14, "Bold")
        teile = [f"{i + 1}  {name}" for i, (name, _) in enumerate(SZENEN)]
        breiten = [f.getlength(x) / S for x in teile]
        x = MITTE - (sum(breiten) + 30 * (len(teile) - 1)) / 2
        for i, (txt, b) in enumerate(zip(teile, breiten)):
            d.text((x * S, (H - 36) * S), txt, font=f, fill=LIME if i == nr else (90, 94, 102))
            x += b + 30
        if 1 <= nr <= 2:
            fn = font(12, "Regular")
            notiz = "Die Fashion-Werkstatt gibt ein A4-Schnittmuster und einen Zuschnittplan aus · Teile hier vereinfacht gezeichnet"
            d.text((W / 2 * S - fn.getlength(notiz) / 2, 22 * S), notiz, font=fn, fill=GRAU)
    return bild.convert("RGB").resize((W, H), Image.LANCZOS)


def main():
    roh = Image.open(FOTO).convert("RGB")
    w, h = roh.size   # nur das Shirt: ohne Kopf und Beine
    Daten.foto = roh.crop((int(w * 0.24), int(h * 0.17), int(w * 0.76), int(h * 0.55)))
    if "--probe" in sys.argv:
        for t in map(float, sys.argv[sys.argv.index("--probe") + 1:]):
            frame(t).save(f"probe-mode-{t:04.1f}.png")
        return
    ziel = sys.argv[1]
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(N):
            frame(i / FPS).save(os.path.join(tmp, f"f{i:04d}.png"))
        muster = os.path.join(tmp, "f%04d.png")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-vf",
                        "split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",
                        "-loop", "0", ziel], check=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", "-crf", "18", os.path.splitext(ziel)[0] + ".mp4"], check=True)
    print(ziel, os.path.getsize(ziel) // 1024, "KB,", N, "Bilder,", round(DAUER, 1), "s")


if __name__ == "__main__":
    main()
