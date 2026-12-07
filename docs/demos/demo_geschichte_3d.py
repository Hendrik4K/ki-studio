"""Demo-GIF „3D“ als Geschichte – vom Foto einer echten Figur bis zur kleinen 3D-Szene.

Polaroid (Blitz, entwickelt sich) → TRELLIS.2 → Blender sortiert das Netz (orange) → Modell dreht sich · Zeiger
löscht Ergebnisse und Foto (X erst beim Darüberfahren), an der Stelle des Fotos erscheint ein Textfeld:
„Sofasessel …“ → der PC malt erst ein Bild → TRELLIS.2 → Blender → Sessel dreht sich · Show: kleiner Raum, Sessel,
Tischchen, Croissant, Schreibtisch und Büste ploppen nacheinander hinein · Schleife.
Alle Modelle sind echte Läufe aus dem Studio; die Szene rendert docs/demos/szene_3d.py (Blender, nur CPU).

Aufruf:  python3 -I docs/demos/demo_geschichte_3d.py docs/demos/3d.gif <szenen-ordner>
Probe-Einzelbilder:  python3 -I docs/demos/demo_geschichte_3d.py x <szenen-ordner> --probe 7.5 16.0"""
import math, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import demo_gif as dg   # noqa: E402
from demo_gif import (W, H, S, TEXT, GRAU, LIME, clamp, ease_out, ease_in, ease_back, ease_io, mix,  # noqa: E402
                      font, karte, karte_computer, karte_blender, karte_modell, runde_ecken, setze, Modell, Bild)
from demo_geschichte import zeiger, bahn, plaetze, punkte_reihe, ausgrauen, p  # noqa: E402
from PIL import Image, ImageDraw, ImageFilter  # noqa: E402
import numpy as np  # noqa: E402

FPS = 12
MITTE, CY = W / 2, H / 2 + 6
SZENE = sys.argv[2] if len(sys.argv) > 2 else "szene"
dg.BEREICH, dg.UNTERZEILE = "3D", "Foto rein – 3D-Modell raus. Und am Ende eine ganze Szene."
GERAET = "lokal · RX 7800 XT"

BUESTE = Modell("flux2klein_00127_.png", "2026-11-07_07-35-55")
SESSEL = Modell("flux2klein_00125_.png", "2026-11-07_07-23-25")
SESSEL_BILD = Bild("studio/flux2klein_00125_.png")
PROMPT = "Sofasessel, braunes Leder, Chesterfield-Stil"

# ---------- Zeitplan (Sekunden) ----------
TITEL = 1.9
FOTO, BLITZ, ENTWICKELN = 1.9, (2.0, 2.35), (2.1, 3.0)
PC1, ARBEIT1 = 3.3, (3.6, 4.7)
BL1, SORT1 = 4.6, (4.95, 6.0)
MOD1, BAU1 = 6.1, (6.3, 8.0)
# Zeiger löscht: Modell, Blender, Foto – an die Stelle des Fotos kommt ein Textfeld
LOESCHEN = [("mod", 9.7), ("bl", 10.5), ("ein", 11.3)]
MAUS_IN, MAUS_RAUS = 9.1, (11.5, 12.0)
PROMPT_IN, TIPPEN = 11.55, (11.9, 12.9)
MALEN, ARBEIT_MALEN = (13.2, 14.5), (13.0, 14.5)          # FLUX malt das Bild ins Feld
ARBEIT2 = (14.7, 15.5)                                    # dann TRELLIS.2
BL2, SORT2 = 15.4, (15.75, 16.8)
MOD2, BAU2 = 16.9, (17.1, 18.6)
SHOW = (20.2, 20.8)
RAUM = 20.8
PLOPP = [21.3, 21.9, 22.5, 23.1, 23.7, 24.3]              # Teppich, Sessel, Tischchen, Croissant, Schreibtisch, Büste
ENDE = (26.6, 27.2)
DAUER = 27.4
N = int(FPS * DAUER)


# ---------- Karten ----------
def karte_polaroid(modell, name, entwickelt, hover=0.0):
    k = Image.new("RGBA", (236 * S, 290 * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    d.rounded_rectangle([0, 0, k.width - 1, k.height - 1], radius=6 * S, fill=(244, 241, 234, 255))
    foto = modell.foto.resize((206 * S, 206 * S), Image.LANCZOS)
    milchig = Image.new("RGB", foto.size, (214, 211, 200))
    foto = Image.blend(milchig, foto, ease_io(entwickelt))          # das Polaroid entwickelt sich
    k.paste(foto, (15 * S, 15 * S))
    d.text((18 * S, 238 * S), name, font=font(19, "Medium"), fill=(60, 60, 64))
    d.text((18 * S, 262 * S), "Foto · echte Figur", font=font(12, "Regular"), fill=(130, 128, 122))
    return k


def karte_eingang_text(text, sichtbar, bild=None, f=0.0):
    """Textfeld an der Stelle des Fotos; beim Malen erscheint das Bild darin"""
    k = karte(236, 290, glanz=0.0)
    d = ImageDraw.Draw(k)
    d.text((22 * S, 18 * S), "PROMPT", font=font(13, "Bold"), fill=LIME)
    fnt = font(18, "Medium")
    zeilen = dg.umbruch(text[: int(len(text) * clamp(sichtbar))], fnt, 196)
    for i, z in enumerate(zeilen):
        d.text((22 * S, (46 + i * 25) * S), z, font=fnt, fill=TEXT)
    if sichtbar < 1:
        x = 22 * S + fnt.getlength(zeilen[-1]); y = (46 + (len(zeilen) - 1) * 25) * S
        d.rectangle([x + 3 * S, y + 3 * S, x + 5 * S, y + 22 * S], fill=LIME)
    if bild is not None and f > 0:   # das gemalte Bild schiebt sich unter den Text
        oben = 46 + len(zeilen) * 25 + 8
        h = 290 - 15 - oben
        roh = bild.entrauscht(f)
        q = min(roh.width, roh.height)
        roh = roh.crop(((roh.width - q) // 2, (roh.height - q) // 2 + q // 10, (roh.width + q) // 2, (roh.height + q) // 2))
        b = roh.resize((206 * S, h * S), Image.LANCZOS)
        m = runde_ecken(b, 10 * S)
        if f < 0.15:
            m = m.point(lambda a: int(a * f / 0.15))
        k.paste(b, (15 * S, oben * S), m)
    return k


def x_knopf(bild, x, y, a):
    if a <= 0:
        return
    d = ImageDraw.Draw(bild)
    al = int(255 * a)
    d.ellipse([(x - 13) * S, (y - 13) * S, (x + 13) * S, (y + 13) * S], fill=(60, 64, 70, al),
              outline=(255, 255, 255, al), width=2 * S)
    for (a1, b1), (a2, b2) in (((-6, -6), (6, 6)), ((6, -6), (-6, 6))):
        d.line([((x + a1) * S, (y + b1) * S), ((x + a2) * S, (y + b2) * S)], fill=(255, 255, 255, al), width=int(2.5 * S))


# ---------- Reihe ----------
def weg(t, key):
    """1 → 0, wenn diese Karte per X gelöscht wird (und für Runde 2 wieder neu aufploppt)"""
    for k, zeit in LOESCHEN:
        if k == key and zeit <= t:
            return 1 - ease_io((t - zeit - 0.1) / 0.4)
    return 1.0


def reihe(t):
    karten = []
    runde2 = t >= LOESCHEN[2][1] + 0.1
    # Eingang: Polaroid, später Textfeld mit gemaltem Bild
    if not runde2:
        g = ease_io((t - FOTO) / 0.45) * weg(t, "ein")
        karten.append(("ein", karte_polaroid(BUESTE, "Marmorbüste", p(t, ENTWICKELN)), g, ease_back((t - FOTO) / 0.45)))
    else:
        g = ease_io((t - PROMPT_IN) / 0.45)
        karten.append(("ein", karte_eingang_text(PROMPT, p(t, TIPPEN), SESSEL_BILD, p(t, MALEN)), g,
                       ease_back((t - PROMPT_IN) / 0.45)))
    if t >= PC1:
        malt = ARBEIT_MALEN[0] - 0.4 <= t < ARBEIT2[0]
        name = "FLUX 3 Klein" if malt else "TRELLIS.2"
        arbeitet = any(a[0] < t < a[1] for a in (ARBEIT1, ARBEIT_MALEN, ARBEIT2))
        karten.append(("pc", karte_computer(name, GERAET, t - PC1, arbeitet), ease_io((t - PC1) / 0.45),
                       ease_back((t - PC1) / 0.45)))
    for key, start1, start2, sort1, sort2 in (("bl", BL1, BL2, SORT1, SORT2),):
        if t >= start1:
            zwei = t >= start2
            start, sort, modell = (start2, sort2, SESSEL) if zwei else (start1, sort1, BUESTE)
            if zwei or weg(t, key) > 0:
                g = (ease_io((t - start) / 0.45) if zwei else weg(t, key))
                arbeitet = start + 0.3 < t < (MOD2 if zwei else MOD1) + 1.2
                karten.append((key, karte_blender(modell, p(t, sort), arbeitet), g, ease_back((t - start) / 0.45)))
    if t >= MOD1:
        zwei = t >= MOD2
        start, bau, modell = (MOD2, BAU2, SESSEL) if zwei else (MOD1, BAU1, BUESTE)
        if zwei or weg(t, "mod") > 0:
            g = (ease_io((t - start) / 0.45) if zwei else weg(t, "mod"))
            k = karte_modell(modell, t - start, p(t, bau), ease_out((t - bau[1]) / 0.4),
                             ease_back((t - bau[1]) / 0.5) * 0.35 if t >= bau[1] else 0)
            karten.append(("mod", k, g, ease_back((t - start) / 0.45)))
    return karten


def grau(t, name):
    """der PC wartet grau, vom ersten Löschen bis er das Sessel-Bild malt"""
    if name == "pc" and LOESCHEN[0][1] <= t < ARBEIT_MALEN[0] + 0.3:
        return clamp((t - LOESCHEN[0][1]) / 0.3) * (1 - clamp((t - ARBEIT_MALEN[0]) / 0.3))
    return 0.0


# ---------- Show-Szene ----------
class Szene:
    def __init__(self, ordner):
        self.stufen = [Image.open(os.path.join(ordner, f"stufe_{i}.png")).convert("RGBA") for i in range(len(PLOPP) + 1)]
        alpha = np.maximum.reduce([np.asarray(s.getchannel("A")) for s in self.stufen])
        ys, xs = np.nonzero(alpha > 8)
        rand = 12
        box = (max(0, xs.min() - rand), max(0, ys.min() - rand), xs.max() + rand, ys.max() + rand)
        self.stufen = [s.crop(box) for s in self.stufen]
        bw, bh = self.stufen[0].size
        f = min(1080 * S / bw, 470 * S / bh)
        self.stufen = [s.resize((int(bw * f), int(bh * f)), Image.LANCZOS) for s in self.stufen]
        # je Stufe: was neu dazukommt (Teil + Schatten), sein Mittelpunkt und Fußpunkt
        self.neu = []
        for a, b in zip(self.stufen, self.stufen[1:]):
            x, y = np.asarray(a, np.int16), np.asarray(b, np.int16)
            m = Image.fromarray(((np.abs(x - y).sum(-1) > (150 if not self.neu else 24)) * 255).astype(np.uint8))
            # Teppich: nur starke Änderung zählt, seine schwache Spiegelung in der Glaskante kommt erst mit dem Ende
            # Glasrauschen an den Bodenkanten ist dünn: Kern des neuen Teils suchen, alles weit davon weg verwerfen
            kern = np.nonzero(np.asarray(m.filter(ImageFilter.MinFilter(9))) > 128)
            if len(kern[0]):
                rand = int(30 * S)
                weg_maske = np.zeros(m.size[::-1], np.uint8)
                weg_maske[max(0, kern[0].min() - rand):kern[0].max() + rand, max(0, kern[1].min() - rand):kern[1].max() + rand] = 1
                m = Image.fromarray(np.asarray(m) * weg_maske)
            duenn = 5 if not self.neu else 3
            m = m.filter(ImageFilter.MinFilter(duenn)).filter(ImageFilter.MaxFilter(duenn + 6)).filter(ImageFilter.GaussianBlur(3))
            ys, xs = np.nonzero(np.asarray(m) > 128)
            teil = b.copy()
            teil.putalpha(Image.fromarray(np.minimum(np.asarray(m), np.asarray(b.getchannel("A")))))
            # Teppich (flach, erstes Teil) wächst aus seiner Mitte, Möbel aus dem Fußpunkt
            self.neu.append((teil, (xs.mean(), ys.mean() if not self.neu else ys.max())))

    def bild(self, t):
        """die Szene zum Zeitpunkt t (Größe wie gerendert, durchsichtig)"""
        stand = sum(1 for s in PLOPP if t >= s + 0.35)
        grund = self.stufen[stand].copy()
        for i, s in enumerate(PLOPP):
            if s <= t < s + 0.35:   # gerade ploppt Teil i: auf der vorigen Stufe wachsen lassen
                teil, (fx, fy) = self.neu[i]
                q = ease_back((t - s) / 0.35)
                k = max(0.05, q)
                gross = teil.resize((max(1, int(teil.width * k)), max(1, int(teil.height * k))), Image.LANCZOS)
                grund.alpha_composite(gross, (int(fx - fx * k), int(fy - fy * k)))
        return grund


SZENE_OBJ = None


def show(bild, t):
    global SZENE_OBJ
    if SZENE_OBJ is None:
        SZENE_OBJ = Szene(SZENE)
    sz = SZENE_OBJ.bild(t)
    auf = ease_back((t - RAUM) / 0.5)
    a = clamp((t - RAUM) / 0.3) * (1 - ease_in(p(t, ENDE)))
    k = sz.resize((max(1, int(sz.width * (0.85 + 0.15 * auf))), max(1, int(sz.height * (0.85 + 0.15 * auf)))),
                  Image.LANCZOS)
    if a < 1:
        k.putalpha(k.getchannel("A").point(lambda v: int(v * a)))
    x0, y0 = int(MITTE * S - k.width / 2), int((CY - 8) * S - k.height / 2)
    bild.alpha_composite(k, (x0, y0))
    if t >= PLOPP[-1] + 0.6:   # Unterzeile
        txt = "Fünf KI-Modelle, ein Raum – alles lokal gerechnet"
        f = font(18, "Medium")
        al = int(255 * clamp((t - PLOPP[-1] - 0.6) / 0.4) * (1 - ease_in(p(t, ENDE))))
        ImageDraw.Draw(bild).text(((W * S - f.getlength(txt)) / 2, (H - 40) * S), txt, font=f, fill=TEXT + (al,))


# ---------- Bild für Bild ----------
def frame(t):
    bild = dg.hintergrund(t, FPS).convert("RGBA")
    d = ImageDraw.Draw(bild)
    d.ellipse([28 * S, 28 * S, 38 * S, 38 * S], fill=LIME)
    d.text((48 * S, 23 * S), "KI-STUDIO", font=font(15, "Bold"), fill=TEXT)
    dg.titel(bild, t, clamp(t / 0.5) * (1 - clamp((t - TITEL + 0.5) / 0.4)))
    if BLITZ[0] <= t < BLITZ[1]:   # Kamerablitz beim Foto
        bild.alpha_composite(Image.new("RGBA", bild.size, (255, 255, 255, int(200 * (1 - p(t, BLITZ))))))
    if FOTO <= t < SHOW[1]:
        lagen = plaetze(reihe(t), 0.9)
        punkte_reihe(bild, lagen, t, 1 - ease_io(p(t, SHOW)), grau)
        for name, (x, k, g, sk, b) in lagen.items():
            aus = 1 - ease_io(p(t, SHOW))     # zur Show blenden die Karten an ihrem Platz aus
            setze(bild, ausgrauen(k, grau(t, name)), x, CY, 0.9 * sk * (0.6 + 0.4 * g) * (0.94 + 0.06 * aus), g * aus)
        maus(bild, t, lagen)
    if t >= RAUM:
        show(bild, t)
    return bild.convert("RGB").resize((W, H), Image.LANCZOS)


def maus(bild, t, lagen):
    draussen = (W + 40, H + 40)
    if not MAUS_IN <= t < MAUS_RAUS[1]:
        return
    ziele = []
    for key, zeit in LOESCHEN:   # X-Knopf oben rechts an der Karte
        lage = lagen.get(key)
        if lage:
            x, k, g, sk, b = lage
            ziele.append((zeit, (x + b / 2 - 16, CY - k.height / S * 0.9 * sk / 2 + 16), key))
    pos, gedrueckt = draussen, False
    vorher_zeit, vorher_pos = MAUS_IN, draussen
    for zeit, knopf, key in ziele:
        if t < zeit:
            anfang = max(vorher_zeit, zeit - 0.6)
            pos = bahn(vorher_pos, knopf, clamp((t - anfang) / (zeit - anfang)))
            if t > zeit - 0.25:
                x_knopf(bild, *knopf, clamp((t - zeit + 0.25) / 0.15))
            break
        if t < zeit + 0.15:
            pos, gedrueckt = knopf, True
            x_knopf(bild, *knopf, 1)
            break
        vorher_zeit, vorher_pos = zeit + 0.15, knopf
    else:
        pos = bahn(vorher_pos, draussen, p(t, MAUS_RAUS))
    zeiger(bild, *pos, gedrueckt=gedrueckt)


def main():
    ziel = sys.argv[1]
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(N):
            frame(i / FPS).save(os.path.join(tmp, f"f{i:04d}.png"))
        muster = os.path.join(tmp, "f%04d.png")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-vf",
                        "split[a][b];[a]palettegen=max_colors=192:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle",
                        "-loop", "0", ziel], check=True)
    print(ziel, os.path.getsize(ziel) // 1024, "KB,", N, "Bilder,", DAUER, "s")


if __name__ == "__main__":
    if len(sys.argv) > 3 and sys.argv[3] == "--probe":
        for t in map(float, sys.argv[4:]):
            frame(t).save(f"probe-{t:04.1f}.png")
    else:
        main()
