"""Demo-GIF für GitHub: „aus diesem Input wird dieser Output“ – 21:9, Farben und Schrift des KI-Studios.

Ablauf (Schleife): Titel → je Beispiel: Prompt ploppt mittig auf → Computer ploppt auf und wackelt (Prompt rückt
nach links) → Bild entsteht aus Rauschen → fertiges Bild → alles fliegt raus → nächstes Beispiel … → Titel.
Aufruf:  python3 -I docs/demos/demo_gif.py docs/demos/bild.gif
Probe-Einzelbilder:  python3 -I docs/demos/demo_gif.py x --probe 3.0 7.5
Gezeichnet wird in doppelter Größe (glatte Kanten); ffmpeg macht daraus GIF (eine Farbtafel) und MP4."""
import math, os, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, S = 1260, 540, 2           # 21:9
FPS = 15
MEDIA = os.path.expanduser("~/ki-studio/studio/.next/static/media")
FONT = os.path.join(MEDIA, "237858b39a32779d-s.p.2cyn07wtgehh0.woff2")   # Space Grotesk aus dem Studio-Build
AUSGABE = os.path.expanduser("~/ki-studio/ComfyUI/output/")

# Farben aus dem laufenden Studio (getComputedStyle, 28.11.2026)
BG, KARTE, RAND = (19, 20, 22), (28, 30, 33), (52, 56, 62)
TEXT, GRAU, LIME = (255, 255, 255), (130, 130, 130), (209, 254, 23)
PINK, ORANGE = (255, 92, 176), (255, 138, 42)

BEREICH = "BILD"
UNTERZEILE = "Text rein – Bild raus. Lokal auf deinem PC."
# echte Läufe aus dem Studio (Datei, Modell, Schritte, Rechner, Prompt kurz auf Deutsch)
BEISPIELE = [
    ("studio/krea2_00041_.png", "Krea 2 Turbo", 12, "lokal · RX 7800 XT",
     "Kinoszene: winzige Ramen-Bar in Tokio bei Nacht, alter Koch, Dampf, Regen am Fenster, Neonschild „RAMEN“"),
    ("studio/labor/590e5dcf_zimage_00002_.png", "Z-Image-Turbo", 8, "lokal · Labor-PC",
     "Ein Eichhörnchen als Wissenschaftler im Labor, mit Schutzbrille, warmes Licht, sehr detailliert"),
    ("studio/flux2klein_00085_.png", "FLUX.2 Klein", 6, "lokal · RX 7800 XT",
     "Highspeed-Foodfoto: ein reifer Pfirsich klatscht ins Wasser, Tropfen eingefroren, tiefes Petrol"),
]

# Zeitplan je Beispiel (Sekunden ab Beispielbeginn)
B_PC, B_BILD, B_FERTIG, B_RAUS, B_DAUER = 1.5, 2.8, 4.5, 5.9, 6.5
TITEL = 1.9
DAUER = TITEL + B_DAUER * len(BEISPIELE)
N = int(FPS * DAUER)
MITTE, LUECKE = W / 2, 44


def font(px, gewicht="Bold"):
    f = ImageFont.truetype(FONT, int(px * S))
    f.set_variation_by_name(gewicht)
    return f


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def ease_out(t):
    return 1 - (1 - clamp(t)) ** 3


def ease_in(t):
    return clamp(t) ** 3


def ease_back(t):  # leichtes Überschwingen beim Aufploppen
    t = clamp(t); c = 1.70158
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2


def ease_io(t):
    t = clamp(t)
    return 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


def mix(a, b, t):
    return tuple(int(round(x + (y - x) * t)) for x, y in zip(a, b))


# ---------- Hintergrund: Punktraster, nach oben rechts dichter und heller ----------
RASTER = 22


_HINTERGRUND = None


def hintergrund(t):
    """steht still – ein wanderndes Raster würde jedes GIF-Bild komplett ändern (13 MB statt ~5 MB)."""
    global _HINTERGRUND
    if _HINTERGRUND is None:
        _HINTERGRUND = _raster()
    return _HINTERGRUND.copy()


def _raster():
    img = Image.new("RGB", (W * S, H * S), BG)
    d = ImageDraw.Draw(img)
    versatz = 0
    for gy in range(-2, H // RASTER + 3):
        for gx in range(-2, W // RASTER + 3):
            x, y = gx * RASTER + versatz, gy * RASTER - versatz
            k = clamp((x / W) * 0.6 + (1 - y / H) * 0.4)
            farbe = mix(BG, (70, 74, 82), 0.25 + 0.75 * k ** 1.4)
            r = 1.1 + 0.6 * k
            d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S], fill=farbe)
    return img


# ---------- Karten ----------
def verlauf_text(text, px):
    f = font(px)
    l, o, r, u = f.getbbox(text)
    maske = Image.new("L", (r, u), 0)
    ImageDraw.Draw(maske).text((0, 0), text, font=f, fill=255)
    zeile = Image.new("RGB", (r, 1))
    for x in range(r):
        t = x / max(1, r - 1)
        zeile.putpixel((x, 0), mix(PINK, ORANGE, t * 2) if t < 0.5 else mix(ORANGE, LIME, (t - 0.5) * 2))
    farbe = zeile.resize((r, u), Image.NEAREST)
    farbe.putalpha(maske)
    return farbe.crop((l, o, r, u))


def karte(breite, hoehe, glanz=0.0):
    b, h = int(breite * S), int(hoehe * S)
    k = Image.new("RGBA", (b, h), (0, 0, 0, 0))
    ImageDraw.Draw(k).rounded_rectangle([0, 0, b - 1, h - 1], radius=18 * S, fill=KARTE + (255,),
                                        outline=mix(RAND, LIME, glanz) + (255,), width=int((1.5 + 1.5 * glanz) * S))
    return k


def umbruch(text, f, breite):
    zeilen, zeile = [], ""
    for wort in text.split():
        probe = (zeile + " " + wort).strip()
        if f.getlength(probe) <= breite * S:
            zeile = probe
        else:
            zeilen.append(zeile); zeile = wort
    return zeilen + [zeile]


def karte_prompt(prompt, sichtbar):
    k = karte(300, 230)
    d = ImageDraw.Draw(k)
    d.text((22 * S, 18 * S), "PROMPT", font=font(13, "Bold"), fill=LIME)
    f = font(19, "Medium")
    zeilen = umbruch(prompt[: int(len(prompt) * clamp(sichtbar))], f, 256)
    for i, z in enumerate(zeilen):
        d.text((22 * S, (50 + i * 27) * S), z, font=f, fill=TEXT)
    if sichtbar < 1:   # Schreibstrich beim Tippen
        x = 22 * S + f.getlength(zeilen[-1]); y = (50 + (len(zeilen) - 1) * 27) * S
        d.rectangle([x + 3 * S, y + 3 * S, x + 5 * S, y + 23 * S], fill=LIME)
    return k


def karte_computer(modell, geraet, t_lokal, arbeitet):
    k = karte(260, 230, glanz=0.6 if arbeitet else 0.0)
    d = ImageDraw.Draw(k)
    pc = Image.new("RGBA", (150 * S, 110 * S), (0, 0, 0, 0))
    p = ImageDraw.Draw(pc)
    p.rounded_rectangle([0, 0, 100 * S, 68 * S], radius=8 * S, fill=(42, 45, 50, 255), outline=TEXT + (255,), width=3 * S)
    p.rectangle([44 * S, 68 * S, 56 * S, 84 * S], fill=TEXT + (255,))
    p.rounded_rectangle([26 * S, 84 * S, 74 * S, 90 * S], radius=3 * S, fill=TEXT + (255,))
    p.rounded_rectangle([112 * S, 6 * S, 146 * S, 90 * S], radius=6 * S, fill=(42, 45, 50, 255), outline=TEXT + (255,), width=3 * S)
    for i in range(3):   # Lämpchen am Gehäuse
        an = arbeitet and int(t_lokal * 8 + i) % 3 == 0
        p.ellipse([125 * S, (18 + i * 14) * S, 133 * S, (26 + i * 14) * S], fill=(LIME if an else GRAU) + (255,))
    if arbeitet:         # Ladekreis
        w0 = (t_lokal * 500) % 360
        p.arc([35 * S, 19 * S, 65 * S, 49 * S], w0, w0 + 260, fill=LIME + (255,), width=4 * S)
    wackeln = math.sin(t_lokal * 38) * (3.0 if arbeitet else 0) * (0.6 + 0.4 * math.sin(t_lokal * 7))
    pc = pc.rotate(wackeln, resample=Image.BICUBIC)
    k.alpha_composite(pc, (int(55 * S + math.sin(t_lokal * 31) * (2 if arbeitet else 0) * S), 24 * S))
    d.text((22 * S, 156 * S), modell, font=font(20, "Bold"), fill=TEXT)
    d.text((22 * S, 186 * S), geraet, font=font(14, "Regular"), fill=GRAU)
    return k


class Bild:
    """Das echte Ergebnis eines Laufs, dazu ein festes Rauschen für die Entstehung."""
    def __init__(self, datei):
        self.roh = Image.open(os.path.join(AUSGABE, datei)).convert("RGB")
        self.roh.thumbnail((900, 900), Image.LANCZOS)
        w, h = self.roh.size
        kanaele = [Image.effect_noise((w // 4, h // 4), 90).resize((w, h), Image.NEAREST) for _ in range(3)]
        self.rauschen = Image.merge("RGB", kanaele)
        self.mp = round(Image.open(os.path.join(AUSGABE, datei)).size[0] * Image.open(os.path.join(AUSGABE, datei)).size[1] / 1e6, 1)

    def entrauscht(self, f):
        f = clamp(f)
        unscharf = self.roh.filter(ImageFilter.GaussianBlur(28 * (1 - f) ** 1.5))
        return Image.blend(self.rauschen, unscharf, clamp(0.15 + 0.85 * f ** 0.8))


def bild_mass(bild, flaeche):
    """Breite/Höhe des Bildes in der Karte: gleiche Fläche, eigenes Seitenverhältnis."""
    w, h = bild.roh.size
    b = math.sqrt(flaeche * w / h)
    return int(b), int(b * h / w)


def karte_bild(bild, schritte, fortschritt, fertig, wachsen):
    bb, bh = bild_mass(bild, (230 + 60 * wachsen) ** 2 * 1.05)
    k = karte(bb + 30, bh + 72, glanz=fertig)
    inhalt = bild.entrauscht(fortschritt).resize((bb * S, bh * S), Image.LANCZOS)
    m = Image.new("L", inhalt.size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, inhalt.width - 1, inhalt.height - 1], radius=12 * S, fill=255)
    k.paste(inhalt, (15 * S, 15 * S), m)
    d = ImageDraw.Draw(k)
    y = (bh + 30) * S
    if fertig > 0:
        d.text((15 * S, y), "Fertig", font=font(18, "Bold"), fill=mix(TEXT, LIME, fertig))
        d.text((15 * S + font(18).getlength("Fertig  "), y + 3 * S), f"{bild.mp} MP · {schritte} Schritte",
               font=font(13, "Regular"), fill=GRAU)
    else:
        n = min(schritte, 1 + int(fortschritt * schritte))
        d.text((15 * S, y), f"Schritt {n} / {schritte}", font=font(16, "Bold"), fill=TEXT)
        d.rounded_rectangle([15 * S, y + 26 * S, (15 + bb) * S, y + 31 * S], radius=3 * S, fill=(42, 45, 50))
        d.rounded_rectangle([15 * S, y + 26 * S, 15 * S + int(bb * S * clamp(fortschritt)), y + 31 * S],
                            radius=3 * S, fill=LIME)
    return k


BILDER = [Bild(b[0]) for b in BEISPIELE]


def setze(frame, karte_img, cx, cy, skala, alpha):
    if alpha <= 0.01 or skala <= 0.01:
        return
    k = karte_img.resize((max(1, int(karte_img.width * skala)), max(1, int(karte_img.height * skala))), Image.LANCZOS)
    if alpha < 1:
        k.putalpha(k.getchannel("A").point(lambda a: int(a * alpha)))
    frame.alpha_composite(k, (int(cx * S - k.width / 2), int(cy * S - k.height / 2)))


def punkte(frame, x0, x1, y, alpha, t):
    if alpha <= 0.01 or x1 - x0 < 8:
        return
    d = ImageDraw.Draw(frame)
    for i in range(4):   # wandernde Punkte zwischen den Karten
        x = x0 + (x1 - x0) * (((i / 4) + t * 0.8) % 1)
        d.ellipse([(x - 2.6) * S, (y - 2.6) * S, (x + 2.6) * S, (y + 2.6) * S], fill=LIME + (int(255 * alpha),))


def titel(bild, t_lokal, sichtbar):
    if sichtbar <= 0:
        return
    setze(bild, verlauf_text(BEREICH, 120), MITTE, H / 2 - 30, 0.9 + 0.1 * ease_back(t_lokal / 0.6), sichtbar)
    ut = Image.new("RGBA", (W * S, 40 * S), (0, 0, 0, 0))
    f = font(22, "Medium")
    ImageDraw.Draw(ut).text(((W * S - f.getlength(UNTERZEILE)) / 2, 0), UNTERZEILE, font=f, fill=TEXT)
    setze(bild, ut, MITTE, H / 2 + 70 + 10 * (1 - ease_out(t_lokal / 0.7)), 1, sichtbar * clamp((t_lokal - 0.25) / 0.5))


def beispiel(bild, nr, t, cy):
    datei, modell, schritte, geraet, prompt = BEISPIELE[nr]
    starts = [0.0, B_PC, B_BILD]
    karten = [(0, karte_prompt(prompt, (t - 0.25) / 1.1))]
    if t >= B_PC:
        karten.append((1, karte_computer(modell, geraet, t - B_PC, B_PC + 0.3 < t < B_FERTIG)))
    if t >= B_BILD:
        karten.append((2, karte_bild(BILDER[nr], schritte, (t - B_BILD - 0.2) / 1.5,
                                     ease_out((t - B_FERTIG) / 0.4), ease_back((t - B_FERTIG) / 0.5) if t >= B_FERTIG else 0)))
    raus = ease_in((t - B_RAUS) / (B_DAUER - B_RAUS))       # am Ende fliegt alles nach links raus
    # von der neuesten (Mitte) nach links: jede ältere Karte kleiner, blasser, mit Lücke daneben
    x_rechts, plaetze = None, []
    for stufe, img in reversed(karten):
        c = sum(ease_io((t - s) / 0.5) for s in starts[stufe + 1:])          # wie oft schon nach links gerückt
        skala = ease_back((t - starts[stufe]) / 0.45) * (1 - 0.2 * min(c, 1) - 0.18 * max(0, c - 1))
        breite = img.width / S * skala
        mitte_neu = MITTE
        cx = mitte_neu if x_rechts is None else x_rechts - LUECKE - breite / 2
        if x_rechts is not None and c < 1:        # beim Rücken weich von der Mitte zum Platz links
            cx = MITTE + (cx - MITTE) * ease_io(c)
        x_rechts = cx - breite / 2
        alpha = clamp((t - starts[stufe]) / 0.2) * (1 - 0.25 * min(c, 1) - 0.2 * max(0, c - 1)) * (1 - raus)
        plaetze.append((cx, breite, alpha, img, skala))
    plaetze.reverse()
    # passt die Reihe nicht ganz ins Bild (breite Bilder), rückt sie nach rechts, bis links Platz bleibt
    schub = max(0.0, 28 - min(x - b / 2 for x, b, *_ in plaetze)) - 260 * raus
    plaetze = [(x + schub, b, a, img, sk) for x, b, a, img, sk in plaetze]
    for x, b, a, img, sk in plaetze:
        setze(bild, img, x, cy, sk, a)
    for (x0, b0, a0, *_), (x1, b1, a1, *_) in zip(plaetze, plaetze[1:]):
        punkte(bild, x0 + b0 / 2 + 8, x1 - b1 / 2 - 8, cy, min(a0, a1), t)


def frame(t):
    bild = hintergrund(t).convert("RGBA")
    d = ImageDraw.Draw(bild)
    d.ellipse([28 * S, 28 * S, 38 * S, 38 * S], fill=LIME)
    d.text((48 * S, 23 * S), "KI-STUDIO", font=font(15, "Bold"), fill=TEXT)
    titel(bild, t, clamp(t / 0.5) * (1 - clamp((t - TITEL + 0.5) / 0.4)))
    if t >= TITEL:
        nr = min(len(BEISPIELE) - 1, int((t - TITEL) // B_DAUER))
        beispiel(bild, nr, t - TITEL - nr * B_DAUER, H / 2 + 10)
        # kleine Zählpunkte unten: welches Beispiel gerade läuft
        for i in range(len(BEISPIELE)):
            x = MITTE + (i - (len(BEISPIELE) - 1) / 2) * 18
            farbe = LIME if i == nr else (70, 74, 82)
            d.ellipse([(x - 4) * S, (H - 34) * S, (x + 4) * S, (H - 26) * S], fill=farbe)
    return bild.convert("RGB").resize((W, H), Image.LANCZOS)


def main():
    ziel = sys.argv[1] if len(sys.argv) > 1 else "bild.gif"
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(N):
            frame(i / FPS).save(os.path.join(tmp, f"f{i:04d}.png"))
        muster = os.path.join(tmp, "f%04d.png")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-vf",
                        "split[a][b];[a]palettegen=max_colors=224:stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle",
                        "-loop", "0", ziel], check=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", "-crf", "18", os.path.splitext(ziel)[0] + ".mp4"], check=True)
    print(ziel, os.path.getsize(ziel) // 1024, "KB,", N, "Bilder,", DAUER, "s")


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[2] == "--probe":
        for t in map(float, sys.argv[3:]):
            frame(t).save(f"probe-{t:04.1f}.png")
    else:
        main()
