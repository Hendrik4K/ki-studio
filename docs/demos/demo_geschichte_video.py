"""Demo-GIF „Video“ als Geschichte: ein Bild wird lebendig.

Je Beispiel: Prompt tippt sich → der Labor-PC rechnet → das Startbild ploppt auf → es löst sich aus der Reihe,
wächst in die Mitte und fängt an, sich zu bewegen (echter LTX-2.5-Clip, teils mit Ton) · Schleife.
Alle Clips sind echte Läufe auf dem Labor-PC (Radeon Pro W7900), nichts ist nachbearbeitet.

Aufruf:  python3 -I docs/demos/demo_geschichte_video.py docs/demos/video.gif <clip-ordner>
Im Clip-Ordner liegen je Beispiel <name>.mp4 (Clip) und <name>.png (Startbild).
Probe-Einzelbilder:  python3 -I docs/demos/demo_geschichte_video.py x <clip-ordner> --probe 3.0 6.5"""
import math, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import demo_gif as dg   # noqa: E402
from demo_gif import (W, H, S, TEXT, GRAU, LIME, clamp, ease_out, ease_in, ease_back, ease_io,  # noqa: E402
                      font, karte, karte_prompt, karte_computer, runde_ecken, setze, punkte, hintergrund, titel)
from PIL import Image, ImageDraw  # noqa: E402

FPS = 10
ORDNER = sys.argv[2] if len(sys.argv) > 2 else "video"
dg.BEREICH, dg.UNTERZEILE = "VIDEO", "Bild rein – Video raus. Lokal gerechnet, auf Wunsch mit Ton."
MITTE, CY = W / 2, H / 2 + 2
GERAET = "Labor-PC · Pro W7900"

# (Datei, Prompt kurz auf Deutsch, Ton?, ab Sekunde im Clip)
BEISPIELE = [
    ("kathedrale", "Die Figur im roten Regenmantel geht langsam durch die Kathedrale, Staub im farbigen Licht, Farne wiegen sich", True, 0.6),
    ("uhr", "Langsame Kamerafahrt um die schwebende Skelettuhr, die Zahnräder drehen sich, feiner Nebel", True, 0.6),
    # ("editorial", "Das Model dreht langsam den Kopf zur Kamera, der Schatten wandert übers Gesicht, der Mantel weht", False, 0.6),
    ("burg", "Langsame Fahrt auf die schwebende Burg zu, Wasserfälle stürzen ins Wolkenmeer, Luftschiffe ziehen vorbei", True, 0.6),
]

# ---------- Zeitplan je Beispiel (Sekunden ab Beispielbeginn) ----------
PROMPT_IN, TIPPEN = 0.0, (0.25, 1.35)
PC_IN, ARBEIT = 1.15, (1.4, 2.45)
START_IN = 2.25
LOS = (2.95, 3.6)          # Startbild löst sich, wächst in die Mitte, Prompt und PC treten zurück
SPIEL = 3.35               # ab hier bewegt sich das Bild
RAUS = (6.55, 7.0)
B = 7.0
TITEL = 1.9
DAUER = TITEL + B * len(BEISPIELE)
N = int(FPS * DAUER)
GROSS = 360                # Höhe des laufenden Videos


def lade_clip(name, ab, sekunden, hoehe):
    """Bilder des Clips (12 fps, auf Zielhöhe), ab Sekunde ab"""
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", str(ab), "-i", os.path.join(ORDNER, name + ".mp4"),
                        "-t", str(sekunden), "-vf", f"fps={FPS},scale=-2:{hoehe * S}", os.path.join(tmp, "c%03d.png")],
                       check=True)
        return [Image.open(os.path.join(tmp, f)).convert("RGB") for f in sorted(os.listdir(tmp))]


class Clip:
    def __init__(self, name, prompt, ton, ab):
        self.prompt, self.ton = prompt, ton
        self.bilder = lade_clip(name, ab, RAUS[1] - SPIEL + 0.2, GROSS)
        start = Image.open(os.path.join(ORDNER, name + ".png")).convert("RGB")
        self.start = start.resize(self.bilder[0].size, Image.LANCZOS)   # gleiche Form wie der Clip
        self.hoch = self.start.height > self.start.width

    def bild(self, t):
        if t < SPIEL:
            return self.start
        return self.bilder[min(len(self.bilder) - 1, int((t - SPIEL) * FPS))]


def karte_film(img, hoehe, f_ton, t, ton):
    """Bild bzw. laufendes Video mit Rahmen; unten Modell-Zeile und, wenn mit Ton, ein Pegel"""
    b = img.resize((int(img.width * hoehe * S / img.height), hoehe * S), Image.LANCZOS).convert("RGBA")
    k = Image.new("RGBA", (b.width + 6 * S, b.height + 6 * S), (0, 0, 0, 0))
    ImageDraw.Draw(k).rounded_rectangle([0, 0, k.width - 1, k.height - 1], radius=16 * S, fill=dg.RAND + (255,))
    k.paste(b, (3 * S, 3 * S), runde_ecken(b, 14 * S))
    if f_ton > 0:
        d = ImageDraw.Draw(k)
        al = int(255 * f_ton)
        breite = 126 if ton else 92
        x0, y0 = 14 * S, k.height - 44 * S
        d.rounded_rectangle([x0, y0, x0 + breite * S, y0 + 30 * S], radius=15 * S, fill=(19, 20, 22, int(200 * f_ton)))
        if ton:
            for i in range(5):   # kleiner Tonpegel
                h = 5 + 9 * abs(math.sin(t * (7 + i * 1.7) + i))
                x = x0 + (14 + i * 7) * S
                d.rounded_rectangle([x, y0 + (15 - h / 2) * S, x + 4 * S, y0 + (15 + h / 2) * S], radius=2 * S,
                                    fill=LIME + (al,))
            d.text((x0 + 56 * S, y0 + 6 * S), "mit Ton", font=font(14, "Bold"), fill=TEXT + (al,))
        else:
            d.text((x0 + 14 * S, y0 + 6 * S), "LTX-2.5", font=font(14, "Bold"), fill=TEXT + (al,))
    return k


def beispiel(bild, clip, t):
    raus = ease_in((t - RAUS[0]) / (RAUS[1] - RAUS[0]))
    los = ease_io((t - LOS[0]) / (LOS[1] - LOS[0]))
    klein = 230 - 6
    kp = karte_prompt(clip.prompt, (t - TIPPEN[0]) / (TIPPEN[1] - TIPPEN[0]))
    kc = karte_computer("LTX-2.5", GERAET, t, ARBEIT[0] <= t < ARBEIT[1])
    breite_film_klein = clip.start.width * klein / clip.start.height + 6
    # Reihe: Prompt – PC – Startbild, zusammen mittig
    bp, bc = kp.width / S, kc.width / S
    gesamt = bp + bc + breite_film_klein + 2 * 44
    x0 = MITTE - gesamt / 2
    xp, xc, xs = x0 + bp / 2, x0 + bp + 44 + bc / 2, x0 + bp + bc + 88 + breite_film_klein / 2
    # Prompt und PC treten zurück (kleiner, blasser, nach links), wenn das Bild loslegt
    zur = 1 - 0.45 * los
    a_reihe = (1 - 0.75 * los) * (1 - raus)
    links = -60 * los - 300 * raus
    sp = ease_back((t - PROMPT_IN) / 0.45) * zur
    sc = ease_back((t - PC_IN) / 0.45) * zur
    setze(bild, kp, xp + links - 90 * los, CY, sp, clamp((t - PROMPT_IN) / 0.2) * a_reihe)
    setze(bild, kc, xc + links - 150 * los, CY, sc, clamp((t - PC_IN) / 0.2) * a_reihe)
    if t >= PC_IN:
        punkte(bild, xp + bp / 2 * sp + 8 + links - 90 * los, xc - bc / 2 * sc - 8 + links - 150 * los, CY,
               min(1, (t - PC_IN) / 0.3) * a_reihe, t)
    if t < START_IN:
        return
    # Startbild: erst klein in der Reihe, dann wächst es in die Mitte und bewegt sich
    hoehe = int(klein + (GROSS - klein) * los)
    cx = xs + ((MITTE + (60 if not clip.hoch else 150)) - xs) * los - 320 * raus
    kf = karte_film(clip.bild(t), hoehe, clamp((t - SPIEL) / 0.4), t, clip.ton)
    setze(bild, kf, cx, CY, ease_back((t - START_IN) / 0.45), clamp((t - START_IN) / 0.2) * (1 - raus))
    if los < 0.5:
        punkte(bild, xc + bc / 2 * sc + 8 + links, cx - kf.width / S / 2 - 8, CY, clamp((t - START_IN) / 0.3) * (1 - 2 * los), t)


CLIPS = []


def frame(t):
    bild = hintergrund(t, FPS).convert("RGBA")
    d = ImageDraw.Draw(bild)
    d.ellipse([28 * S, 28 * S, 38 * S, 38 * S], fill=LIME)
    d.text((48 * S, 23 * S), "KI-STUDIO", font=font(15, "Bold"), fill=TEXT)
    titel(bild, t, clamp(t / 0.5) * (1 - clamp((t - TITEL + 0.5) / 0.4)))
    if t >= TITEL:
        nr = min(len(CLIPS) - 1, int((t - TITEL) // B))
        beispiel(bild, CLIPS[nr], t - TITEL - nr * B)
        for i in range(len(CLIPS)):
            x = MITTE + (i - (len(CLIPS) - 1) / 2) * 18
            d.ellipse([(x - 4) * S, (H - 34) * S, (x + 4) * S, (H - 26) * S], fill=LIME if i == nr else (70, 74, 82))
    return bild.convert("RGB").resize((W, H), Image.LANCZOS)


def main():
    CLIPS.extend(Clip(*b) for b in BEISPIELE)
    if "--probe" in sys.argv:
        for t in map(float, sys.argv[sys.argv.index("--probe") + 1:]):
            frame(t).save(f"probe-video-{t:04.1f}.png")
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
