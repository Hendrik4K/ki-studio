"""Demo-GIF für GitHub: „aus diesem Input wird dieser Output“ – 21:9, Farben und Schrift des KI-Studios.

Ablauf (Schleife): Titel → je Beispiel: Prompt ploppt mittig auf → Computer ploppt auf und wackelt (Prompt rückt
nach links) → Bild entsteht aus Rauschen → fertiges Bild → alles fliegt raus → nächstes Beispiel … → Titel.
Beim Bereich 3D wird statt des Prompts ein Foto eingeworfen; das Modell entsteht als Punkte → Klötzchen (Voxel)
→ mit Textur und dreht sich dabei (Bilder aus dem echten Dreh-Video des Laufs).
Aufruf:  python3 -I docs/demos/demo_gif.py bild docs/demos/bild.gif      (oder: 3d docs/demos/3d.gif)
Galerie-Kacheln 3D:  python3 -I docs/demos/demo_gif.py 3d-galerie docs/demos/3d
Probe-Einzelbilder:  python3 -I docs/demos/demo_gif.py 3d x --probe 3.0 7.5
Gezeichnet wird in doppelter Größe (glatte Kanten); ffmpeg macht daraus GIF (eine Farbtafel) und MP4."""
import json, math, os, subprocess, sys, tempfile
import numpy as np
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
BLENDER = (232, 125, 13)          # Blenders Orange, wie im Studio (BLENDER_ORANGE in licht-stufen-block.tsx)

# echte Läufe aus dem Studio, je Bereich: Titel, Unterzeile, Zeitplan und Beispiele
BEREICHE = {
    "bild": dict(
        titel="BILD", unterzeile="Text rein – Bild raus. Lokal auf deinem PC.",
        # Zeitplan je Beispiel (Sekunden ab Beispielbeginn): Computer, Ergebnis, fertig, raus, Ende
        zeiten=(1.5, 2.8, 4.5, 5.9, 6.5),
        # (Datei, Modell, Schritte, Rechner, Prompt kurz auf Deutsch)
        beispiele=[
            ("studio/krea2_00041_.png", "Krea 2 Turbo", 12, "lokal · RX 7800 XT",
             "Kinoszene: winzige Ramen-Bar in Tokio bei Nacht, alter Koch, Dampf, Regen am Fenster, Neonschild „RAMEN“"),
            ("studio/labor/590e5dcf_zimage_00002_.png", "Z-Image-Turbo", 8, "lokal · Labor-PC",
             "Ein Eichhörnchen als Wissenschaftler im Labor, mit Schutzbrille, warmes Licht, sehr detailliert"),
            ("studio/flux2klein_00085_.png", "FLUX.2 Klein", 6, "lokal · RX 7800 XT",
             "Highspeed-Foodfoto: ein reifer Pfirsich klatscht ins Wasser, Tropfen eingefroren, tiefes Petrol"),
        ]),
    "3d": dict(
        titel="3D", unterzeile="Foto rein – 3D-Modell raus. Lokal auf deinem PC.",
        zeiten=(1.3, 4.2, 6.3, 8.6, 9.2),
        blender=2.6,
        fps=12,               # das Drehen und die UV-Karte kosten viel GIF-Größe, 12 Bilder/s reichen          # dazwischen ploppt Blender auf (orange) und sortiert das Netz
        # (Foto aus ComfyUI/input, Lauf in output/studio/3d, Name, Rechner) – Rechenzeit steht im Lauf
        beispiele=[
            ("flux2klein_00135_.png", "2026-11-07_08-23-10", "Goldene Ananas", "lokal · RX 7800 XT"),
            ("flux2klein_00127_.png", "2026-11-07_07-35-55", "Marmorbüste", "lokal · RX 7800 XT"),
            ("flux2klein_00125_.png", "2026-11-07_07-23-25", "Chesterfield-Sessel", "lokal · RX 7800 XT"),
        ]),
}
NAME = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] in BEREICHE else "bild"
_B = BEREICHE[NAME]
BEREICH, UNTERZEILE, BEISPIELE = _B["titel"], _B["unterzeile"], _B["beispiele"]
B_PC, B_BILD, B_FERTIG, B_RAUS, B_DAUER = _B["zeiten"]
B_BLENDER = _B.get("blender")
FPS = _B.get("fps", FPS)
STARTS = [0.0, B_PC] + ([B_BLENDER] if B_BLENDER else []) + [B_BILD]   # wann welche Karte aufploppt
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
BG_TEILER = 4


_RASTER_CACHE = {}


def _funkeln(ix, iy):
    """feste Zufallswerte je Punkt: funkelt er überhaupt, Takt, Phase"""
    h = (ix * 73856093) ^ (iy * 19349663)
    h = (h ^ (h >> 13)) * 1274126177 & 0xFFFFFFFF
    return (h % 1000) / 1000, 2.6 + (h >> 10) % 400 / 100, (h >> 20) % 1000 / 1000


def hintergrund(t, fps=15):
    """Punktraster, das gleichmäßig nach oben rechts zieht – je Bild genau ein Pixel, so ruckelt nichts –
    nach oben rechts heller; einzelne Punkte funkeln zufällig kurz auf wie Sterne."""
    v = int(t * fps) // BG_TEILER   # alle BG_TEILER Bilder einen Pixel weiter: ruhige Drift, kleines GIF
    rest = v % RASTER
    if rest not in _RASTER_CACHE:
        _RASTER_CACHE[rest] = _raster(rest)
    img = _RASTER_CACHE[rest].copy()
    d = ImageDraw.Draw(img)
    for iy in range((-2 * RASTER + v) // RASTER, (H + 2 * RASTER + v) // RASTER + 1):
        for ix in range((-2 * RASTER - v) // RASTER, (W + 2 * RASTER - v) // RASTER + 1):
            anteil, takt, phase = _funkeln(ix, iy)
            if anteil > 0.045:          # nur einzelne Punkte funkeln
                continue
            q = math.sin(2 * math.pi * (round(t * fps / 2) * 2 / fps / takt + phase))   # Funkeln im 2-Bilder-Takt
            if q < 0.75:
                continue
            q = ((q - 0.75) / 0.25) ** 2
            x, y = ix * RASTER + v, iy * RASTER - v
            k = clamp((x / W) * 0.6 + (1 - y / H) * 0.4)
            grund = mix(BG, (70, 74, 82), 0.25 + 0.75 * k ** 1.4)
            for r, ziel, staerke in ((4.5, (52, 58, 46), 0.5), (2.6, (110, 122, 84), 0.55), (1.5 + 0.5 * k, (214, 232, 170), 0.9)):
                rr = r * (0.6 + 0.4 * q)
                d.ellipse([(x - rr) * S, (y - rr) * S, (x + rr) * S, (y + rr) * S], fill=mix(grund, ziel, staerke * q))
    return img


def _raster(versatz):
    img = Image.new("RGB", (W * S, H * S), BG)
    d = ImageDraw.Draw(img)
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


def karte(breite, hoehe, glanz=0.0, rand=RAND, akzent=LIME):
    b, h = int(breite * S), int(hoehe * S)
    k = Image.new("RGBA", (b, h), (0, 0, 0, 0))
    ImageDraw.Draw(k).rounded_rectangle([0, 0, b - 1, h - 1], radius=18 * S, fill=KARTE + (255,),
                                        outline=mix(rand, akzent, glanz) + (255,), width=int((1.5 + 1.5 * glanz) * S))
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


# ---------- Bereich 3D: Foto rein, sich drehendes Modell raus ----------
EINGABE = os.path.expanduser("~/ki-studio/ComfyUI/input/")
DREH = 400          # Kantenlänge der Drehbilder im Speicher


class Modell:
    """Ein echter TRELLIS.2-Lauf: Eingabefoto, Angaben aus der Lauf-Datei und das Dreh-Video als Einzelbilder."""
    def __init__(self, foto, lauf):
        self.pfad = next((pf for pf in (os.path.join(EINGABE, foto), os.path.join(AUSGABE, "studio", foto))
                          if os.path.exists(pf)), os.path.join(EINGABE, foto))   # hochgeladen oder im Studio erzeugt
        self.foto = Image.open(self.pfad).convert("RGB")
        self.foto.thumbnail((600, 600), Image.LANCZOS)
        ordner = os.path.join(AUSGABE, "studio/3d")
        angaben = json.load(open(os.path.join(ordner, lauf + ".json")))
        self.sekunden, self.flaechen = angaben["rechenzeit"], angaben["flaechen"]
        uv = angaben.get("uv") or {}   # Blenders „UV aufräumen“: Netz verkleinern, Teile sortieren, Textur backen
        if uv:
            self.uv_bilder = [Image.open(os.path.join(ordner, angaben["dateien"][k])).convert("RGB").resize((DREH, DREH), Image.LANCZOS)
                              for k in ("uv_vorher", "uv_nachher")]
            self.teile = (uv["vorher"]["inseln"], uv["nachher"]["inseln"])
            self.flaechen_neu, self.sekunden = uv["nachher"]["flaechen"], self.sekunden + uv["sekunden"]
        video = os.path.join(ordner, angaben["dateien"]["drehung"])
        w, h = map(int, subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                        "stream=width,height", "-of", "csv=p=0", video],
                                       check=True, capture_output=True, text=True).stdout.split(","))
        roh = subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                             check=True, capture_output=True).stdout
        bilder = np.frombuffer(roh, np.uint8).reshape(-1, h, w, 3)
        self.grund = tuple(int(v) for v in bilder[0, 3, 3])
        # enger zuschneiden: Rahmen um alles, was sich in irgendeinem Bild vom Hintergrund abhebt, + etwas Luft
        jemals = (np.abs(bilder.astype(np.int16) - self.grund).sum(-1) > 30).any(0)
        ys, xs = np.nonzero(jemals)
        seite = min(w, h, int(max(ys.max() - ys.min(), xs.max() - xs.min()) * 1.18))
        x0 = int(clamp((xs.min() + xs.max() - seite) / 2, 0, w - seite))
        y0 = int(clamp((ys.min() + ys.max() - seite) / 2, 0, h - seite))
        self.bilder = np.stack([np.asarray(Image.fromarray(b[y0:y0 + seite, x0:x0 + seite]).resize((DREH, DREH), Image.LANCZOS))
                                for b in bilder])
        self.zufall = np.random.default_rng(len(lauf)).random((DREH // 8, DREH // 8))

    def bild(self, t):   # 24 Bilder je Sekunde wie im Video
        return self.bilder[int(t * 24) % len(self.bilder)]

    def aufbau(self, t, f, groesse):
        """f 0…0.4 Punkte erscheinen, 0.4…0.75 Klötzchen werden feiner, 0.75…1 volle Textur."""
        fr = self.bild(t)
        if f < 0.4:
            img = Image.new("RGB", (groesse, groesse), self.grund)
            d = ImageDraw.Draw(img)
            maske = np.abs(fr.astype(int) - self.grund).sum(-1) > 30
            q, k, r = ease_out(f / 0.4), groesse / DREH, groesse / 140
            for gy in range(DREH // 8):
                for gx in range(DREH // 8):
                    y, x = gy * 8 + 4, gx * 8 + 4
                    if maske[y, x] and self.zufall[gy, gx] < q:
                        d.ellipse([x * k - r, y * k - r, x * k + r, y * k + r], fill=tuple(int(v) for v in fr[y, x]))
            return img
        voll = Image.fromarray(fr)
        b = int(round(20 - 16 * ease_io((f - 0.4) / 0.35)))      # Klötzchengröße 20 → 4
        klein = voll.resize((DREH // b, DREH // b), Image.BOX)
        img = klein.resize((groesse, groesse), Image.NEAREST)
        d = ImageDraw.Draw(img, "RGBA")
        schritt = groesse / (DREH // b)
        for i in range(1, DREH // b):   # Fugen zwischen den Klötzchen
            d.line([(i * schritt, 0), (i * schritt, groesse)], fill=self.grund + (110,), width=max(1, S))
            d.line([(0, i * schritt), (groesse, i * schritt)], fill=self.grund + (110,), width=max(1, S))
        if f > 0.75:
            img = Image.blend(img, voll.resize((groesse, groesse), Image.LANCZOS), ease_io((f - 0.75) / 0.25))
        return img


def runde_ecken(img, radius):
    m = Image.new("L", img.size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, img.width - 1, img.height - 1], radius=radius, fill=255)
    return m


def karte_foto(modell, name):
    k = karte(236, 292)
    d = ImageDraw.Draw(k)
    d.text((22 * S, 18 * S), "FOTO", font=font(13, "Bold"), fill=LIME)
    f = modell.foto.resize((206 * S, 206 * S), Image.LANCZOS)
    k.paste(f, (15 * S, 46 * S), runde_ecken(f, 12 * S))
    d.text((22 * S, 260 * S), name, font=font(17, "Medium"), fill=TEXT)
    return k


def karte_modell(modell, t, fortschritt, fertig, wachsen):
    bb = int(236 + 62 * wachsen)
    k = karte(bb + 30, bb + 72, glanz=fertig)
    inhalt = modell.aufbau(t, clamp(fortschritt), bb * S)
    k.paste(inhalt, (15 * S, 15 * S), runde_ecken(inhalt, 12 * S))
    d = ImageDraw.Draw(k)
    y = (bb + 30) * S
    if fertig > 0:
        d.text((15 * S, y), "Fertig", font=font(18, "Bold"), fill=mix(TEXT, LIME, fertig))
        m, s = divmod(modell.sekunden, 60)
        d.text((15 * S + font(18).getlength("Fertig  "), y + 3 * S),
               f"GLB · UV · {round(getattr(modell, 'flaechen_neu', modell.flaechen) / 1000)}k Flächen · {m}:{s:02d} min", font=font(13, "Regular"), fill=GRAU)
    else:
        stufe = "Punkte setzen" if fortschritt < 0.4 else "Form aus Voxeln" if fortschritt < 0.75 else "Textur backen"
        d.text((15 * S, y), stufe, font=font(16, "Bold"), fill=TEXT)
        d.rounded_rectangle([15 * S, y + 26 * S, (15 + bb) * S, y + 31 * S], radius=3 * S, fill=(42, 45, 50))
        d.rounded_rectangle([15 * S, y + 26 * S, 15 * S + int(bb * S * clamp(fortschritt)), y + 31 * S],
                            radius=3 * S, fill=LIME)
    return k


def tausender(n):
    return f"{n:,}".replace(",", " ")


def karte_blender(modell, f, arbeitet):
    """Blender sortiert das Netz: eine Linie fährt über die UV-Karte, dahinter liegen die aufgeräumten Teile."""
    k = karte(252, 300, glanz=0.9 if arbeitet else 0.45, rand=mix(RAND, BLENDER, 0.35), akzent=BLENDER)
    d = ImageDraw.Draw(k)
    d.text((22 * S, 18 * S), "BLENDER", font=font(13, "Bold"), fill=BLENDER)
    seite, f = 222, clamp(f)
    x = int(seite * S * ease_io(f))
    vorher, nachher = (b.resize((seite * S, seite * S), Image.LANCZOS) for b in modell.uv_bilder)
    uv = vorher.copy()
    if x > 0:
        uv.paste(nachher.crop((0, 0, x, seite * S)), (0, 0))
    if 0 < f < 1:
        ImageDraw.Draw(uv).rectangle([x - 2 * S, 0, x + S, seite * S], fill=BLENDER)
    k.paste(uv, (15 * S, 44 * S), runde_ecken(uv, 10 * S))
    q = ease_io(f)
    teile = int(modell.teile[0] + (modell.teile[1] - modell.teile[0]) * q)
    flaechen = int(modell.flaechen + (modell.flaechen_neu - modell.flaechen) * q)
    d.text((22 * S, 274 * S), "Mesh sortiert" if f >= 1 else "Mesh sortieren", font=font(16, "Bold"),
           fill=mix(TEXT, BLENDER, 0.25))
    d.text((22 * S + font(16).getlength("Mesh sortieren  "), 277 * S), f"{tausender(teile)} Teile · {round(flaechen / 1000)}k",
           font=font(12, "Regular"), fill=GRAU)
    return k


if NAME == "3d":
    MODELLE = [Modell(b[0], b[1]) for b in BEISPIELE]
else:
    BILDER = [Bild(b[0]) for b in BEISPIELE]


def karten_von(nr, t):
    """die Karten eines Beispiels zum Zeitpunkt t: Eingabe, Computer, Ergebnis"""
    lauf = (t - B_BILD - 0.2) / (B_FERTIG - B_BILD - 0.2)
    fertig = ease_out((t - B_FERTIG) / 0.4)
    wachsen = ease_back((t - B_FERTIG) / 0.5) if t >= B_FERTIG else 0
    arbeitet = B_PC + 0.3 < t < B_FERTIG
    if NAME == "3d":
        foto, _, name, geraet = BEISPIELE[nr]
        karten = [(0, karte_foto(MODELLE[nr], name))]
        if t >= B_PC:
            karten.append((1, karte_computer("TRELLIS.2", geraet, t - B_PC, B_PC + 0.3 < t < B_BLENDER)))
        if t >= B_BLENDER:
            karten.append((2, karte_blender(MODELLE[nr], (t - B_BLENDER - 0.35) / (B_BILD - B_BLENDER - 0.5),
                                             B_BLENDER + 0.3 < t < B_FERTIG)))
        if t >= B_BILD:
            karten.append((3, karte_modell(MODELLE[nr], t - B_BILD, lauf, fertig, wachsen)))
        return karten
    datei, modell, schritte, geraet, prompt = BEISPIELE[nr]
    karten = [(0, karte_prompt(prompt, (t - 0.25) / 1.1))]
    if t >= B_PC:
        karten.append((1, karte_computer(modell, geraet, t - B_PC, arbeitet)))
    if t >= B_BILD:
        karten.append((2, karte_bild(BILDER[nr], schritte, lauf, fertig, wachsen)))
    return karten


def setze(frame, karte_img, cx, cy, skala, alpha):
    if alpha <= 0.01 or skala <= 0.01:
        return
    k = karte_img.resize((max(1, int(karte_img.width * skala)), max(1, int(karte_img.height * skala))), Image.LANCZOS)
    if alpha < 1:
        k.putalpha(k.getchannel("A").point(lambda a: int(a * alpha)))
    frame.alpha_composite(k, (int(cx * S - k.width / 2), int(cy * S - k.height / 2)))


def punkte(frame, x0, x1, y, alpha, t, fluss=1.0, rueckwaerts=False):
    """gepunktete Verbindung zwischen zwei Karten; fluss > 0: ein Lime-Leuchten wandert gleichmäßig hindurch
    (rueckwaerts: von rechts nach links)"""
    if alpha <= 0.01 or x1 - x0 < 8:
        return
    d = ImageDraw.Draw(frame)
    n = max(2, int((x1 - x0) / 7) + 1)
    abstand = (x1 - x0) / (n - 1)
    kopf = x0 - 14 + ((t * 0.9) % 1.0) * (x1 - x0 + 28)
    if rueckwaerts:
        kopf = x0 + x1 - kopf
    for i in range(n):
        x = x0 + i * abstand
        nah = max(0.0, 1 - abs(x - kopf) / 16) * fluss
        farbe = mix((70, 74, 82), LIME, 0.25 + 0.4 * fluss + 0.35 * nah)
        r = 1.7 + 0.8 * nah
        d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S], fill=farbe + (int(255 * alpha),))


def titel(bild, t_lokal, sichtbar):
    if sichtbar <= 0:
        return
    setze(bild, verlauf_text(BEREICH, 120), MITTE, H / 2 - 30, 0.9 + 0.1 * ease_back(t_lokal / 0.6), sichtbar)
    ut = Image.new("RGBA", (W * S, 40 * S), (0, 0, 0, 0))
    f = font(22, "Medium")
    ImageDraw.Draw(ut).text(((W * S - f.getlength(UNTERZEILE)) / 2, 0), UNTERZEILE, font=f, fill=TEXT)
    setze(bild, ut, MITTE, H / 2 + 70 + 10 * (1 - ease_out(t_lokal / 0.7)), 1, sichtbar * clamp((t_lokal - 0.25) / 0.5))


def beispiel(bild, nr, t, cy):
    starts = STARTS
    karten = karten_von(nr, t)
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


# ---------- 3D-Galerie fürs README: je Modell eine Kachel „Foto → drehendes Modell“ ----------
GALERIE_3D = [   # (Foto, Lauf, Dateiname)
    ("flux2klein_00135_.png", "2026-11-07_08-23-10", "ananas"),
    ("flux2klein_00127_.png", "2026-11-07_07-35-55", "marmorbueste"),
    ("flux2klein_00120_.png", "2026-11-07_07-29-10", "croissant"),
    ("flux2klein_00125_.png", "2026-11-07_07-23-25", "chesterfield-sessel"),
    ("freigestellt_00002_.png", "2026-11-07_00-27-08", "kinderschuh"),
    ("flux2klein_00048_.png", "2026-11-06_16-56-10", "kaffeetasse"),
    ("flux2klein_00425_.png", "2026-11-28_08-17-55", "schreibtisch"),   # für die 3D-Szene im Demo (28.11.)
    ("flux2klein_00426_.png", "2026-11-28_08-21-11", "tischchen"),
]


def galerie_3d(ordner, seite=300):
    os.makedirs(ordner, exist_ok=True)
    for foto, lauf, name in GALERIE_3D:
        m = Modell(foto, lauf)
        roh = Image.open(m.pfad).convert("RGBA")
        hell = Image.new("RGBA", roh.size, (238, 235, 229, 255)); hell.alpha_composite(roh)   # freigestellte Fotos
        q = min(hell.size)                                                                       # mittig quadratisch
        f = hell.crop(((hell.width - q) // 2, (hell.height - q) // 2, (hell.width + q) // 2, (hell.height + q) // 2))
        f = f.convert("RGB").resize((seite, seite), Image.LANCZOS)
        luecke = 44
        with tempfile.TemporaryDirectory() as tmp:
            for i in range(len(m.bilder)):
                k = Image.new("RGB", (seite * 2 + luecke, seite), BG)
                k.paste(f, (0, 0), runde_ecken(f, 14))
                d = Image.fromarray(m.bilder[i]).resize((seite, seite), Image.LANCZOS)
                k.paste(d, (seite + luecke, 0), runde_ecken(d, 14))
                z = ImageDraw.Draw(k)
                for j in range(3):   # drei Punkte als Pfeil
                    x = seite + 12 + j * 9
                    z.ellipse([x - 2.5, seite / 2 - 2.5, x + 2.5, seite / 2 + 2.5], fill=LIME)
                k.save(os.path.join(tmp, f"f{i:04d}.png"))
            ziel = os.path.join(ordner, name + ".gif")
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "24", "-i", os.path.join(tmp, "f%04d.png"),
                            "-vf", "fps=12,split[a][b];[a]palettegen=max_colors=200:stats_mode=full[p];"
                            "[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle", "-loop", "0", ziel], check=True)
        print(ziel, os.path.getsize(ziel) // 1024, "KB")


def frame(t):
    bild = hintergrund(t, FPS).convert("RGBA")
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
    ziel = sys.argv[2] if len(sys.argv) > 2 else NAME + ".gif"
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(N):
            frame(i / FPS).save(os.path.join(tmp, f"f{i:04d}.png"))
        muster = os.path.join(tmp, "f%04d.png")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-vf",
                        "split[a][b];[a]palettegen=max_colors=224:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle",
                        "-loop", "0", ziel], check=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", "-crf", "18", os.path.splitext(ziel)[0] + ".mp4"], check=True)
    print(ziel, os.path.getsize(ziel) // 1024, "KB,", N, "Bilder,", round(DAUER, 1), "s")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "3d-galerie":   # python3 -I demo_gif.py 3d-galerie docs/demos/3d
        galerie_3d(sys.argv[2] if len(sys.argv) > 2 else "3d")
        sys.exit()
    if len(sys.argv) > 3 and sys.argv[3] == "--probe":
        for t in map(float, sys.argv[4:]):
            frame(t).save(f"probe-{t:04.1f}.png")
    else:
        main()
