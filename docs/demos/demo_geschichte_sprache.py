"""Demo-GIF „Sprache“ als Geschichte – rein gezeichnet, ohne Ton (ein GIF ist stumm).

1 Aufnehmen: eine Figur plappert „bla bla bla“, eine zweite nimmt mit dem Mikro auf.
2 Lernen: die Aufnahme geht in die Maschine, ein Spiegelbild der Stimme entsteht.
3 Speichern: Klick auf „Stimme speichern“, die Figuren verschwinden, die Stimme liegt als Karte bereit.
4 Neuer Text: Text tippen, mit der gespeicherten Stimme verbinden, rechnen – Boom, die Figur spricht ihn.
5 Regler: Gefühl, Alter, Tempo – das Gesicht daneben ändert sich mit.
Gefühl und Tempo sind echte Regler von Chatterbox (exaggeration, cfg_weight), das Alter geht über die
Stimmbeschreibung (Qwen3-TTS VoiceDesign). So steht es auch als Fußnote im GIF.

Aufruf:  python3 -I docs/demos/demo_geschichte_sprache.py docs/demos/sprache.gif
Probe-Einzelbilder:  python3 -I docs/demos/demo_geschichte_sprache.py x --probe 4.0 9.0"""
import math, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import demo_gif as dg   # noqa: E402
from demo_gif import (W, H, S, TEXT, GRAU, LIME, KARTE, clamp, ease_out, ease_in, ease_back, ease_io, mix,  # noqa: E402
                      font, karte, umbruch, karte_computer, setze, punkte, hintergrund, titel)
from PIL import Image, ImageDraw  # noqa: E402

FPS = 10
dg.BEREICH, dg.UNTERZEILE = "SPRACHE", "Stimme aufnehmen, lernen lassen, neuen Text sprechen. Lokal gerechnet."
MITTE, CY = W / 2, H / 2 + 8
GERAET = "Labor-PC · Pro W7900"
ROT = (255, 77, 77)
DUNKEL = (42, 45, 50)

# ---------- Zeitplan ----------
TITEL = 1.9
SZENEN = [("Aufnehmen", 3.2), ("Stimme lernen", 3.0), ("Speichern", 2.2), ("Neuer Text", 4.6), ("Regler", 6.6)]
STARTS = []
_t = TITEL
for _, dauer in SZENEN:
    STARTS.append(_t); _t += dauer
DAUER = _t
N = int(FPS * DAUER)
TEXT_NEU = "Hallo! Gleiche Stimme, aber ein ganz neuer Text."


# ---------- Bausteine ----------
def gesicht(px, laune=0.0, alter=0.3, mund=0.0, rand=TEXT, haar=(92, 64, 48)):
    """Gesicht im Stil der Studio-Symbole. laune −1 (traurig) … 1 (fröhlich), alter 0 … 1, mund 0 … 1 (offen)"""
    g = Image.new("RGBA", (px * S, px * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(g)
    u = px * S / 100
    P = lambda x, y: (x * u, y * u)   # noqa: E731
    d.ellipse([*P(18, 12), *P(82, 92)], fill=DUNKEL + (255,), outline=rand + (255,), width=int(3 * S))
    haarfarbe = mix(haar, (205, 205, 210), clamp(alter * 1.25 - 0.2))
    d.chord([*P(19, 13), *P(81, 64)], 192, 348, fill=haarfarbe + (255,))
    if alter > 0.5:   # Falten auf der Stirn und an den Augen
        a = int(255 * clamp((alter - 0.5) * 2.5))
        for y in (31, 36):
            d.arc([*P(36, y), *P(64, y + 6)], 200, 340, fill=GRAU + (a,), width=int(1.6 * S))
        for x in (24, 70):
            d.line([*P(x, 47), *P(x + 5, 50)], fill=GRAU + (a,), width=int(1.4 * S))
    if alter < 0.3:   # rote Bäckchen, junge Stimme
        a = int(150 * clamp((0.3 - alter) / 0.2))
        for x in (31, 69):
            d.ellipse([*P(x - 5, 60), *P(x + 5, 66)], fill=(255, 110, 140, a))
    for x in (38, 62):
        d.ellipse([*P(x - 3.4, 45), *P(x + 3.4, 52)], fill=TEXT + (255,))
        if alter > 0.75:  # Brille
            a = int(255 * clamp((alter - 0.75) * 5))
            d.ellipse([*P(x - 9, 41), *P(x + 9, 56)], outline=TEXT + (a,), width=int(1.8 * S))
    if alter > 0.75:
        d.line([*P(47, 48), *P(53, 48)], fill=TEXT + (int(255 * clamp((alter - 0.75) * 5)),), width=int(1.8 * S))
    for x0, x1 in ((31, 44), (69, 56)):   # Augenbrauen: traurig innen hoch, fröhlich gleichmäßig hoch
        d.line([*P(x0, 38 - 1.5 * max(laune, 0) + 1.5 * min(laune, 0)), *P(x1, 38 + 4 * min(laune, 0) - 1 * max(laune, 0))],
               fill=TEXT + (255,), width=int(2.6 * S))
    oben, unten = [], []
    for i in range(13):
        x = 38 + i * 2
        k = 1 - ((x - 50) / 12) ** 2
        y = 70 + laune * 6 * k - laune * 3
        oben.append(P(x, y)); unten.append(P(x, y + mund * 10 * k + 0.01))
    if mund > 0.05:
        d.polygon(oben + unten[::-1], fill=(16, 17, 19, 255), outline=TEXT + (255,))
    d.line(oben, fill=TEXT + (255,), width=int(2.6 * S), joint="curve")
    return g


def welle(d, x0, x1, y, hoehe, t, tempo=1.0, farbe=LIME, alpha=1.0, aktiv=1.0):
    """Tonwelle aus Balken (Koordinaten in Bildpunkten mal S)"""
    n = int((x1 - x0) / (6 * S))
    for i in range(n):
        x = x0 + i * 6 * S
        a = abs(math.sin(i * 0.71 + t * 9 * tempo)) * abs(math.sin(i * 0.23 - t * 5 * tempo))
        h = hoehe * (0.12 + 0.88 * a * aktiv)
        d.rounded_rectangle([x, y - h / 2, x + 3 * S, y + h / 2], radius=1.5 * S, fill=farbe + (int(255 * alpha),))


def plappern(t, tempo=1.0):
    return clamp(0.5 + 0.5 * math.sin(t * 17 * tempo) * math.sin(t * 5.3 * tempo + 1))


def karte_person(zeile1, zeile2, t, laune=0.0, alter=0.3, spricht=False, tempo=1.0, glanz=0.0, rand=TEXT,
                 haar=(92, 64, 48), mikro=False, rec=None, breite=240, hoehe=250):
    k = karte(breite, hoehe, glanz=glanz)
    d = ImageDraw.Draw(k)
    gp = 120
    g = gesicht(gp, laune, alter, plappern(t, tempo) if spricht else 0.0, rand=rand, haar=haar)
    k.alpha_composite(g, (int((breite - gp) / 2 * S), int(14 * S)))
    if mikro:   # Mikro rechts unten am Gesicht
        mx, my = (breite / 2 + 58) * S, 104 * S
        d.line([mx, my, mx - 14 * S, my + 30 * S], fill=TEXT, width=int(5 * S))
        d.rounded_rectangle([mx - 9 * S, my - 22 * S, mx + 9 * S, my + 4 * S], radius=9 * S, fill=GRAU, outline=TEXT,
                            width=int(2 * S))
    if rec is not None:
        if int(t * 2.5) % 2 == 0:
            d.ellipse([20 * S, 18 * S, 32 * S, 30 * S], fill=ROT)
        d.text((38 * S, 14 * S), f"REC 0:{int(rec):02d}", font=font(14, "Bold"), fill=ROT)
    welle(d, 26 * S, (breite - 26) * S, 158 * S, 26 * S, t, tempo, aktiv=1.0 if spricht or rec is not None else 0.0)
    d.text((22 * S, (hoehe - 72) * S), zeile1, font=font(19, "Bold"), fill=TEXT)
    d.text((22 * S, (hoehe - 44) * S), zeile2, font=font(14, "Regular"), fill=GRAU)
    return k


def blase(text, akzent=TEXT, breite=None):
    f = font(17, "Bold")
    b = breite or int(f.getlength(text) / S) + 32
    zeilen = umbruch(text, f, b - 32) if breite else [text]
    h = 22 + 24 * len(zeilen)
    k = Image.new("RGBA", (b * S, (h + 14) * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    d.rounded_rectangle([0, 0, b * S - 1, h * S], radius=16 * S, fill=KARTE + (255,), outline=akzent + (255,), width=int(2 * S))
    d.polygon([(22 * S, h * S - 2), (40 * S, h * S - 2), (18 * S, (h + 13) * S)], fill=KARTE + (255,))
    d.line([(22 * S, h * S), (18 * S, (h + 13) * S), (40 * S, h * S)], fill=akzent + (255,), width=int(2 * S))
    for i, z in enumerate(zeilen):
        d.text((16 * S, (10 + i * 24) * S), z, font=f, fill=akzent + (255,))
    return k


def karte_aufnahme(t):
    k = karte(240, 250)
    d = ImageDraw.Draw(k)
    d.text((22 * S, 18 * S), "AUFNAHME", font=font(13, "Bold"), fill=LIME)
    welle(d, 22 * S, 218 * S, 110 * S, 70 * S, t, 0.6)
    d.text((22 * S, 178 * S), "10 Sekunden", font=font(19, "Bold"), fill=TEXT)
    d.text((22 * S, 206 * S), "frei gesprochen", font=font(14, "Regular"), fill=GRAU)
    return k


def chip_stimme(gespeichert=1.0, druck=0.0):
    """Knopf „Stimme speichern“, der sich in die Stimm-Karte verwandelt"""
    b, h = 250, 52
    k = Image.new("RGBA", (b * S, h * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    fuell = mix(LIME, KARTE, gespeichert)
    d.rounded_rectangle([0, 0, b * S - 1, h * S - 1], radius=26 * S, fill=mix(fuell, (150, 190, 10), druck) + (255,),
                        outline=LIME + (255,), width=int(2 * S))
    if gespeichert < 0.5:
        f = font(18, "Bold")
        d.text(((b * S - f.getlength("Stimme speichern")) / 2, 13 * S), "Stimme speichern", font=f, fill=(19, 20, 22))
    else:
        d.ellipse([12 * S, 10 * S, 44 * S, 42 * S], fill=LIME)
        d.line([(20 * S, 26 * S), (26 * S, 33 * S), (37 * S, 19 * S)], fill=(19, 20, 22), width=int(3.5 * S))
        d.text((56 * S, 6 * S), "Meine Stimme", font=font(17, "Bold"), fill=TEXT)
        d.text((56 * S, 28 * S), "gespeichert", font=font(13, "Regular"), fill=GRAU)
    return k


def karte_text(sichtbar):
    k = karte(320, 230)
    d = ImageDraw.Draw(k)
    d.text((22 * S, 18 * S), "TEXT", font=font(13, "Bold"), fill=LIME)
    f = font(21, "Medium")
    zeilen = umbruch(TEXT_NEU[: int(len(TEXT_NEU) * clamp(sichtbar))], f, 276)
    for i, z in enumerate(zeilen):
        d.text((22 * S, (52 + i * 30) * S), z, font=f, fill=TEXT)
    if sichtbar < 1:
        x = 22 * S + f.getlength(zeilen[-1]); y = (52 + (len(zeilen) - 1) * 30) * S
        d.rectangle([x + 3 * S, y + 3 * S, x + 5 * S, y + 25 * S], fill=LIME)
    return k


REGLER = [("Gefühl", "ruhig", "fröhlich"), ("Alter", "jung", "alt"), ("Tempo", "langsam", "schnell")]


def karte_regler(werte, aktiv):
    k = karte(360, 270)
    d = ImageDraw.Draw(k)
    d.text((22 * S, 18 * S), "REGLER", font=font(13, "Bold"), fill=LIME)
    for i, ((name, links, rechts), v) in enumerate(zip(REGLER, werte)):
        y = 56 + i * 70
        an = aktiv == i
        d.text((22 * S, y * S), name, font=font(18, "Bold"), fill=LIME if an else TEXT)
        x0, x1, ty = 120 * S, 336 * S, (y + 12) * S
        d.rounded_rectangle([x0, ty - 3 * S, x1, ty + 3 * S], radius=3 * S, fill=(52, 56, 62))
        xk = x0 + (x1 - x0) * v
        d.rounded_rectangle([x0, ty - 3 * S, xk, ty + 3 * S], radius=3 * S, fill=LIME if an else (150, 160, 120))
        r = (11 if an else 9) * S
        d.ellipse([xk - r, ty - r, xk + r, ty + r], fill=TEXT, outline=LIME, width=int(3 * S))
        f = font(12, "Regular")
        d.text((x0, ty + 14 * S), links, font=f, fill=GRAU)
        d.text((x1 - f.getlength(rechts), ty + 14 * S), rechts, font=f, fill=GRAU)
    return k


def zeiger(bild, x, y, druck=0.0):
    d = ImageDraw.Draw(bild)
    s = (1 - 0.15 * druck) * S
    pkt = [(0, 0), (0, 24), (6, 18), (11, 29), (15, 27), (10, 17), (18, 17)]
    pts = [(x * S + px * s, y * S + py * s) for px, py in pkt]
    d.polygon(pts, fill=TEXT, outline=(19, 20, 22))
    if druck > 0:
        r = (8 + 18 * druck) * S
        d.ellipse([x * S - r, y * S - r, x * S + r, y * S + r], outline=LIME + (int(200 * (1 - druck)),), width=int(2 * S))


def ringe(bild, x, y, f, groesse=170):
    """„Boom“: Lime-Ringe laufen nach außen"""
    if not 0 < f < 1:
        return
    d = ImageDraw.Draw(bild)
    for j in range(3):
        g = clamp(f * 1.4 - j * 0.18)
        if g <= 0 or g >= 1:
            continue
        r = (groesse * 0.6 + groesse * 0.9 * ease_out(g)) * S
        d.ellipse([x * S - r, y * S - r, x * S + r, y * S + r], outline=LIME + (int(230 * (1 - g)),), width=int(4 * S))


def wert_bei(t, stuetz):
    """lineare Kurve mit sanften Übergängen durch (zeit, wert)-Punkte"""
    if t <= stuetz[0][0]:
        return stuetz[0][1]
    for (t0, v0), (t1, v1) in zip(stuetz, stuetz[1:]):
        if t <= t1:
            return v0 + (v1 - v0) * ease_io((t - t0) / (t1 - t0))
    return stuetz[-1][1]


# ---------- Szenen (s = Sekunden ab Szenenbeginn) ----------
LINKS, RECHTS = MITTE - 370, MITTE + 370


def szene_aufnehmen(bild, s, t):
    raus = ease_in((s - 2.85) / 0.35)
    xa, xb = MITTE - 190, MITTE + 190
    spricht = 0.2 < s < 2.95
    ka = karte_person("Jemand plappert", "ganz normal, frei", t, laune=0.3, alter=0.35, spricht=spricht)
    setze(bild, ka, xa - 200 * raus, CY, ease_back(s / 0.45), clamp(s / 0.2) * (1 - raus))
    if s > 0.3:
        worte = " ".join(["bla"] * min(3, 1 + int((s - 0.3) / 0.45)))
        wack = math.sin(t * 9) * 2
        setze(bild, blase(worte), xa + 60 - 200 * raus, CY - 170 + wack, ease_back((s - 0.3) / 0.4), (1 - raus))
    if s > 0.9:
        kb = karte_person("Jemand nimmt auf", "Mikro an, 10 Sekunden", t, laune=0.0, alter=0.3, haar=(40, 40, 46),
                          mikro=True, rec=clamp((s - 1.1) / 1.8) * 10, glanz=0.5)
        setze(bild, kb, xb - 200 * raus, CY, ease_back((s - 0.9) / 0.45), clamp((s - 0.9) / 0.2) * (1 - raus))
        punkte(bild, xa + 128 - 200 * raus, xb - 128 - 200 * raus, CY, clamp((s - 1.1) / 0.3) * (1 - raus), t)


def szene_lernen(bild, s, t):
    raus_rest = ease_in((s - 2.6) / 0.4)   # Aufnahme und PC treten am Ende ab, das Spiegelbild bleibt
    setze(bild, karte_aufnahme(t), LINKS - 150 * raus_rest, CY, ease_back(s / 0.45), clamp(s / 0.2) * (1 - raus_rest))
    arbeitet = 0.55 <= s < 1.75
    kc = karte_computer("Chatterbox", GERAET, t, arbeitet)
    if s > 0.3:
        setze(bild, kc, MITTE - 150 * raus_rest, CY, ease_back((s - 0.3) / 0.45), clamp((s - 0.3) / 0.2) * (1 - raus_rest))
        punkte(bild, LINKS + 128 - 150 * raus_rest, MITTE - 138 - 150 * raus_rest, CY, clamp((s - 0.3) / 0.3) * (1 - raus_rest), t)
    if s > 1.7:
        ringe(bild, RECHTS, CY, (s - 1.7) / 0.9, 120)
        km = karte_person("Stimme gelernt", "das Spiegelbild klingt gleich", t, laune=0.3, alter=0.35, spricht=s > 1.9,
                          rand=LIME, glanz=1.0)
        setze(bild, km, RECHTS, CY, ease_back((s - 1.7) / 0.45), clamp((s - 1.7) / 0.2))
        punkte(bild, MITTE + 138 - 150 * raus_rest, RECHTS - 128, CY, clamp((s - 1.7) / 0.3) * (1 - raus_rest), t)


def szene_speichern(bild, s, t):
    weg = ease_in((s - 1.05) / 0.35)
    km = karte_person("Stimme gelernt", "das Spiegelbild klingt gleich", t, laune=0.3, alter=0.35, spricht=s < 0.9,
                      rand=LIME, glanz=1.0)
    setze(bild, km, RECHTS, CY - 30 * ease_out(s / 0.4), 1 - 0.3 * weg, 1 - weg)
    # Zeiger fährt zum Knopf und klickt
    kx, ky = RECHTS, CY + 140
    flug = ease_io((s - 1.05) / 0.55)                 # danach fliegt die Stimm-Karte nach links unter den Text
    gespeichert = clamp((s - 1.0) / 0.15)
    druck = clamp(1 - abs(s - 0.95) / 0.12)
    cx_chip = kx + (LINKS - kx) * flug
    cy_chip = ky + ((CY + 150) - ky) * flug
    setze(bild, chip_stimme(gespeichert, druck), cx_chip, cy_chip, ease_back((s - 0.15) / 0.4) * (1 - 0.06 * druck),
          clamp((s - 0.15) / 0.2))
    if s < 1.4:
        z = ease_io((s - 0.3) / 0.6)
        zx, zy = MITTE + 80 + (kx + 30 - MITTE - 80) * z, H - 20 + (ky + 6 - H + 20) * z
        zeiger(bild, zx, zy, druck)


def szene_text(bild, s, t):
    raus = ease_in((s - 4.2) / 0.4)
    links = -260 * raus
    setze(bild, karte_text((s - 0.2) / 1.3), LINKS + links, CY - 25, ease_back(s / 0.45), clamp(s / 0.2) * (1 - raus))
    setze(bild, chip_stimme(1.0), LINKS + links, CY + 150, 1, 1 - raus)
    arbeitet = 1.5 <= s < 2.55
    if s > 0.9:
        kc = karte_computer("Chatterbox", GERAET, t, arbeitet)
        setze(bild, kc, MITTE + links, CY, ease_back((s - 0.9) / 0.45), clamp((s - 0.9) / 0.2) * (1 - raus))
        punkte(bild, LINKS + 162 + links, MITTE - 138 + links, CY, clamp((s - 0.9) / 0.3) * (1 - raus), t)
    if s > 2.5:
        ringe(bild, RECHTS + links, CY, (s - 2.5) / 0.9, 130)
        kf = karte_person("Spricht deinen Text", "mit der gespeicherten Stimme", t, laune=0.5, alter=0.35,
                          spricht=2.7 < s < 4.3, rand=LIME, glanz=1.0)
        setze(bild, kf, RECHTS + links, CY, ease_back((s - 2.5) / 0.4), clamp((s - 2.5) / 0.15) * (1 - raus))
        punkte(bild, MITTE + 138 + links, RECHTS - 128 + links, CY, clamp((s - 2.5) / 0.3) * (1 - raus), t)
        if s > 2.75:
            setze(bild, blase(TEXT_NEU, LIME, 250), RECHTS + 40 + links, CY - 185, ease_back((s - 2.75) / 0.4), 1 - raus)


GEFUEHL = [(0.6, 0.5), (1.6, 1.0), (2.6, 0.0), (3.1, 0.5)]
ALTER = [(3.1, 0.15), (4.1, 1.0), (5.7, 1.0), (6.1, 0.3)]
TEMPO = [(4.3, 0.5), (4.9, 1.0), (5.5, 0.1), (5.9, 0.5)]


def szene_regler(bild, s, t):
    raus = ease_in((s - 6.2) / 0.4)
    g, a, te = wert_bei(s, GEFUEHL), wert_bei(s, ALTER), wert_bei(s, TEMPO)
    aktiv = 0 if s < 3.1 else (1 if s < 4.3 else 2)
    if s > 5.9:
        aktiv = 1
    xr, xg = MITTE - 210, MITTE + 230
    kr = karte_regler((g, a, te), aktiv)
    setze(bild, kr, xr - 200 * raus, CY - 10, ease_back(s / 0.45), clamp(s / 0.2) * (1 - raus))
    tempo = 0.35 + 1.5 * te
    stimmung = "fröhlich" if g > 0.7 else ("ruhig" if g < 0.3 else "neutral")
    alt = "alt" if a > 0.7 else ("jung" if a < 0.35 else "mittel")
    tem = "schnell" if te > 0.75 else ("langsam" if te < 0.25 else "normal")
    kf = karte_person(f"{stimmung} · {alt}", f"Tempo: {tem}", t, laune=(g - 0.5) * 2, alter=a, spricht=True,
                      tempo=tempo, rand=LIME, glanz=0.6, breite=250, hoehe=270)
    setze(bild, kf, xg + 200 * raus, CY - 10, ease_back((s - 0.25) / 0.45), clamp((s - 0.25) / 0.2) * (1 - raus))
    if 0.3 < s < 6.2:   # Zeiger am Knopf des aktiven Reglers
        v = (g, a, te)[aktiv]
        zx = xr - 180 + 120 + 216 * v + 4
        zy = CY - 10 - 135 + 56 + aktiv * 70 + 12 + 6
        zeiger(bild, zx - 200 * raus, zy, 0.25)
    if s > 0.5:   # ehrliche Fußnote
        f = font(13, "Regular")
        notiz = "Gefühl und Tempo: echte Regler von Chatterbox · Alter: über die Stimmbeschreibung (Qwen3-TTS)"
        n = Image.new("RGBA", (int(f.getlength(notiz)) + 4, 20 * S), (0, 0, 0, 0))
        ImageDraw.Draw(n).text((0, 0), notiz, font=f, fill=GRAU)
        setze(bild, n, MITTE, H - 58, 1, clamp((s - 0.5) / 0.4) * (1 - raus))


SZENE_FN = [szene_aufnehmen, szene_lernen, szene_speichern, szene_text, szene_regler]


def frame(t):
    bild = hintergrund(t, FPS).convert("RGBA")
    d = ImageDraw.Draw(bild)
    d.ellipse([28 * S, 28 * S, 38 * S, 38 * S], fill=LIME)
    d.text((48 * S, 23 * S), "KI-STUDIO", font=font(15, "Bold"), fill=TEXT)
    titel(bild, t, clamp(t / 0.5) * (1 - clamp((t - TITEL + 0.5) / 0.4)))
    if t >= TITEL:
        nr = max(i for i, st in enumerate(STARTS) if t >= st)
        SZENE_FN[nr](bild, t - STARTS[nr], t)
        # Schritte unten: 1 Aufnehmen · 2 Stimme lernen · …
        f = font(14, "Bold")
        teile = [f"{i + 1}  {name}" for i, (name, _) in enumerate(SZENEN)]
        breiten = [f.getlength(x) / S for x in teile]
        x = MITTE - (sum(breiten) + 34 * (len(teile) - 1)) / 2
        for i, (txt, b) in enumerate(zip(teile, breiten)):
            d.text((x * S, (H - 36) * S), txt, font=f, fill=LIME if i == nr else (90, 94, 102))
            x += b + 34
    return bild.convert("RGB").resize((W, H), Image.LANCZOS)


def main():
    if "--probe" in sys.argv:
        for t in map(float, sys.argv[sys.argv.index("--probe") + 1:]):
            frame(t).save(f"probe-sprache-{t:04.1f}.png")
        return
    ziel = sys.argv[1]
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(N):
            frame(i / FPS).save(os.path.join(tmp, f"f{i:04d}.png"))
        muster = os.path.join(tmp, "f%04d.png")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-vf",
                        "split[a][b];[a]palettegen=max_colors=96:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",
                        "-loop", "0", ziel], check=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", "-crf", "18", os.path.splitext(ziel)[0] + ".mp4"], check=True)
    print(ziel, os.path.getsize(ziel) // 1024, "KB,", N, "Bilder,", round(DAUER, 1), "s")


if __name__ == "__main__":
    main()
