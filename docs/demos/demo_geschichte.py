"""Demo-GIF „Bild“ als Geschichte – ein Bild entsteht und wird Schritt für Schritt weiter bearbeitet.

Prompt → PC → Person · Mauszeiger zieht das Bild vor den Prompt (Ergebnis wird zum Ladering) · „Hintergrund: Mond“
→ Person auf dem Mond · Bildfeld schließen (X erscheint erst beim Darüberfahren) · „Plüschiger Panda-Raumanzug“ → nur
der Anzug ändert sich · Show: Ergebnis in die Mitte, wackelt → Papierfigur → Graswiese → Bowlingkegel · Pause,
Schleife. Karten, die gerade nicht dran sind, werden grau.
Alle Bilder sind echte Läufe (FLUX 3 Klein mit Vorlagebild, 28.11.2026, im Studio unter „Tests von Claude“).
Bausteine (Karten, Schrift, Raster) aus demo_gif.py.

Aufruf:  python3 -I docs/demos/demo_geschichte.py docs/demos/bild.gif
Probe-Einzelbilder:  python3 -I docs/demos/demo_geschichte.py x --probe 7.5 16.0"""
import math, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import demo_gif as dg   # noqa: E402
from demo_gif import (W, H, S, BG, TEXT, GRAU, LIME, RAND, clamp, ease_out, ease_in, ease_back, ease_io, mix,  # noqa: E402
                      font, karte, karte_prompt, karte_computer, runde_ecken, setze, punkte, Bild)
from PIL import Image, ImageDraw, ImageFilter  # noqa: E402
import numpy as np  # noqa: E402

FPS = 12
MITTE, CY, LUECKE = W / 2, H / 2 + 6, 40
dg.BEREICH, dg.UNTERZEILE = "BILD", "Text rein – Bild raus. Und dann einfach weiter bearbeiten."
MODELL = "FLUX 3 Klein"


def lauf(n):
    return Bild(f"studio/flux2klein_{n:05d}_.png")


PERSON, MOND, PANDA, PAPIER, WIESE, KEGEL = (lauf(n) for n in (413, 416, 417, 421, 424, 427))

PROMPTS = ["Coole Frau mit platinblondem Bob, orange Sonnenbrille, weiße Bomberjacke",
           "Hintergrund: Mond, Landschaft",
           "Gib ihr einen plüschigen Raumanzug, der aussieht wie ein Panda"]

# ---------- Zeitplan (Sekunden) ----------
TITEL = 1.9
P_IN, TIPP1, PC_IN, ARBEIT1, ERG_IN, GEN1 = 1.9, (2.15, 3.2), 3.3, (3.6, 5.8), 4.4, (4.6, 5.8)
MAUS1, GREIF, ZIEH, AB = (6.3, 7.0), 7.05, (7.2, 8.2), 8.2          # Zeiger holt das Bild und legt es vor den Prompt
LOESCH1, TIPP2, ARBEIT2, GEN2 = (8.3, 8.7), (8.8, 9.9), (10.0, 11.8), (10.4, 11.8)
MAUS2, KLICK, ZU, LOESCH2 = (12.2, 12.9), 13.0, (13.1, 13.6), (13.2, 13.6)  # Bildfeld schließen
TIPP3, ARBEIT3, WECHSEL3 = (13.7, 15.1), (15.2, 16.8), (15.5, 16.8)
SHOW = (17.4, 18.2)                                                    # Rest blendet aus, Ergebnis in die Mitte
WACKLER = [(18.8, PAPIER, "Variante: Papierfigur"), (20.6, WIESE, "Hintergrund: Graswiese"),
           (22.4, KEGEL, "Und jetzt: ein Bowlingkegel")]
ENDE = (24.8, 25.4)
DAUER = 26.4          # danach kurz Pause (nur Hintergrund), dann von vorn
N = int(FPS * DAUER)


def p(t, ab):
    return clamp((t - ab[0]) / (ab[1] - ab[0]))


# ---------- Bildwechsel nur dort, wo sich etwas ändert ----------
_MASKEN = {}


def maske(a, b):
    """weiche Maske der Stellen, an denen sich zwei Läufe unterscheiden (Anzug bzw. Hintergrund)"""
    if (id(a), id(b)) not in _MASKEN:
        x, y = np.asarray(a.roh, np.int16), np.asarray(b.roh.resize(a.roh.size), np.int16)
        m = Image.fromarray(((np.abs(x - y).sum(-1) > 75) * 255).astype(np.uint8))
        # kleine Unterschiede (Sterne, Mondstaub) weg, große Flächen (Anzug, Hintergrund) schließen
        m = m.filter(ImageFilter.MinFilter(7)).filter(ImageFilter.MaxFilter(15)).filter(ImageFilter.GaussianBlur(6))
        rauschen = Image.effect_noise(a.roh.size, 60).filter(ImageFilter.GaussianBlur(10))
        _MASKEN[(id(a), id(b))] = (np.asarray(m, np.float32) / 255, np.asarray(rauschen, np.float32) / 255)
    return _MASKEN[(id(a), id(b))]


def wechsel(a, b, f):
    """a wird zu b – aber nur in der Maske, und dort wie aus Rauschen entstehend"""
    if f <= 0:
        return a.roh
    if f >= 1:
        return b.roh.resize(a.roh.size)
    m, r = maske(a, b)
    q = np.clip((f * 1.35 - (r - 0.5) * 0.7 - 0.1) / 0.35, 0, 1) * m
    x, y = np.asarray(a.roh, np.float32), np.asarray(b.roh.resize(a.roh.size), np.float32)
    rand = (np.clip(1 - np.abs(q - 0.5) * 2, 0, 1) * m)[..., None]   # an der Wechselkante kurz körnig
    korn = np.asarray(a.rauschen, np.float32)
    bild = x * (1 - q[..., None]) + y * q[..., None]
    bild = bild * (1 - 0.45 * rand) + korn * 0.45 * rand
    return Image.fromarray(np.clip(bild, 0, 255).astype(np.uint8))


# ---------- Karten ----------
def lade_ring(d, cx, cy, r, t, farbe=LIME):
    w0 = (t * 420) % 360
    d.arc([(cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S], 0, 360, fill=(52, 56, 62), width=int(4 * S))
    d.arc([(cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S], w0, w0 + 100, fill=farbe, width=int(4 * S))


def karte_ergebnis(inhalt, bw, unten, glanz=0.0, fortschritt=None, t=0.0):
    """inhalt: PIL-Bild oder None (leer → Ladering); unten: (fett, grau) Zeile unter dem Bild"""
    bh = int(bw * 4 / 3)
    k = karte(bw + 30, bh + 64, glanz=glanz)
    d = ImageDraw.Draw(k)
    if inhalt is None:
        d.rounded_rectangle([15 * S, 15 * S, (15 + bw) * S, (15 + bh) * S], radius=12 * S, fill=(36, 38, 42))
        lade_ring(d, 15 + bw / 2, 15 + bh / 2, 22, t)
    else:
        b = inhalt.resize((bw * S, bh * S), Image.LANCZOS)
        k.paste(b, (15 * S, 15 * S), runde_ecken(b, 12 * S))
    y = (bh + 28) * S
    fett, grau = unten
    d.text((15 * S, y), fett, font=font(17, "Bold"), fill=mix(TEXT, LIME, glanz))
    if grau:
        d.text((15 * S + font(17).getlength(fett + "  "), y + 3 * S), grau, font=font(13, "Regular"), fill=GRAU)
    if fortschritt is not None:
        d.rounded_rectangle([15 * S, y + 26 * S, (15 + bw) * S, y + 30 * S], radius=2 * S, fill=(42, 45, 50))
        d.rounded_rectangle([15 * S, y + 26 * S, 15 * S + int(bw * S * clamp(fortschritt)), y + 30 * S],
                            radius=2 * S, fill=LIME)
    return k


def karte_feld(bild, hover, offen_leer):
    """das Bildfeld vor dem Prompt; offen_leer: noch leer, wartet auf das Bild (gestrichelt wirkender Lime-Rand)"""
    k = karte(150, 230, glanz=1.0 if offen_leer else 0.0)
    d = ImageDraw.Draw(k)
    d.text((18 * S, 16 * S), "BILD", font=font(13, "Bold"), fill=LIME)
    if bild is None:
        d.rounded_rectangle([15 * S, 42 * S, 135 * S, 202 * S], radius=10 * S, fill=(36, 38, 42))
        d.text((38 * S, 112 * S), "hier rein", font=font(13, "Medium"), fill=GRAU)
    else:
        b = bild.resize((120 * S, 160 * S), Image.LANCZOS)
        k.paste(b, (15 * S, 42 * S), runde_ecken(b, 10 * S))
    if hover > 0:   # X erscheint nur beim Darüberfahren
        a = int(255 * hover)
        d.ellipse([112 * S, 8 * S, 140 * S, 36 * S], fill=(60, 64, 70, a), outline=(255, 255, 255, a), width=S * 2)
        for s1, s2 in (((119, 15), (133, 29)), ((133, 15), (119, 29))):
            d.line([(s1[0] * S, s1[1] * S), (s2[0] * S, s2[1] * S)], fill=(255, 255, 255, a), width=int(2.5 * S))
    return k


def zeiger(frame, x, y, gedrueckt=False, alpha=1.0):
    if alpha <= 0:
        return
    s = 1.35 * (0.86 if gedrueckt else 1.0)
    pkt = [(0, 0), (0, 17), (4.5, 13), (7.5, 20), (10, 19), (7, 12.5), (12.5, 12.5)]
    poly = [((x + px * s) * S, (y + py * s) * S) for px, py in pkt]
    lage = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(lage)
    d.polygon([(a + 2 * S, b + 3 * S) for a, b in poly], fill=(0, 0, 0, int(110 * alpha)))
    d.polygon(poly, fill=(255, 255, 255, int(255 * alpha)), outline=(10, 10, 12, int(255 * alpha)), width=int(1.6 * S))
    if gedrueckt:
        d.ellipse([(x - 9) * S, (y - 9) * S, (x + 9) * S, (y + 9) * S], outline=LIME + (int(200 * alpha),), width=2 * S)
    frame.alpha_composite(lage)


def bahn(a, b, f):
    """Zeigerweg mit leichtem Bogen"""
    f = ease_io(f)
    return a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - math.sin(math.pi * f) * 40


# ---------- Reihe: Bildfeld · Prompt · PC · Ergebnis, mittig, Karten wachsen hinein und schrumpfen heraus ----------
def reihe(t):
    """(Schlüssel, Karte, Gewicht 0…1, Skala) in Reihenfolge – Gewicht = Platz in der Reihe"""
    karten = []
    # Bildfeld
    feld_auf = ease_io(p(t, (ZIEH[0], ZIEH[0] + 0.6))) * (1 - ease_io(p(t, ZU)))
    if feld_auf > 0:
        hover = clamp((t - (MAUS2[1] - 0.2)) / 0.2) if t < ZU[0] else 1.0
        karten.append(("feld", karte_feld(PERSON.roh if t >= AB else None, hover if t >= MAUS2[0] else 0, t < AB),
                       feld_auf, 1.0))
    # Prompt: tippen, löschen, neu tippen
    raus = 1 - ease_io(p(t, SHOW))
    if t >= P_IN:
        if t < LOESCH1[0]:
            text, f = PROMPTS[0], p(t, TIPP1)
        elif t < TIPP2[0]:
            text, f = PROMPTS[0], 1 - p(t, LOESCH1)
        elif t < LOESCH2[0]:
            text, f = PROMPTS[1], p(t, TIPP2)
        elif t < TIPP3[0]:
            text, f = PROMPTS[1], 1 - p(t, LOESCH2)
        else:
            text, f = PROMPTS[2], p(t, TIPP3)
        karten.append(("prompt", karte_prompt(text, f), ease_io((t - P_IN) / 0.45) * raus, ease_back((t - P_IN) / 0.45)))
    if t >= PC_IN:
        arbeitet = any(a[0] < t < a[1] for a in (ARBEIT1, ARBEIT2, ARBEIT3))
        karten.append(("pc", karte_computer(MODELL, "lokal · RX 7800 XT", t - PC_IN, arbeitet),
                       ease_io((t - PC_IN) / 0.45) * raus, ease_back((t - PC_IN) / 0.45)))
    if t >= ERG_IN:
        karten.append(("erg", ergebnis(t), ease_io((t - ERG_IN) / 0.45), ease_back((t - ERG_IN) / 0.45)))
    return karten


def ergebnis(t):
    bw = int(192 + 90 * ease_io(p(t, SHOW)))
    if t < AB:
        f = p(t, GEN1)
        if t < GEN1[1]:
            return karte_ergebnis(PERSON.entrauscht(f), bw, (f"Schritt {min(16, 1 + int(f * 16))} / 16", ""),
                                  fortschritt=f)
        return karte_ergebnis(PERSON.roh, bw, ("Fertig", MODELL), glanz=ease_out((t - GEN1[1]) / 0.4))
    if t < GEN2[0]:
        return karte_ergebnis(None, bw, ("Wartet …", ""), t=t)
    if t < LOESCH2[0] or t < WECHSEL3[0]:
        f = p(t, GEN2)
        if t < GEN2[1]:
            return karte_ergebnis(MOND.entrauscht(f), bw, (f"Schritt {min(16, 1 + int(f * 16))} / 16", ""), fortschritt=f)
        return karte_ergebnis(MOND.roh, bw, ("Fertig", "Hintergrund neu"), glanz=ease_out((t - GEN2[1]) / 0.4))
    if t < WECHSEL3[1]:
        f = p(t, WECHSEL3)
        return karte_ergebnis(wechsel(MOND, PANDA, f), bw, (f"Schritt {min(16, 1 + int(f * 16))} / 16", "nur der Anzug"),
                              fortschritt=f)
    # Show: Panda, dann Varianten – jedes Mal nur der veränderte Teil
    aktuell, vorher, unten, glanz = PANDA, None, ("Fertig", "Plüsch-Panda-Raumanzug"), ease_out((t - WECHSEL3[1]) / 0.4)
    for start, neu, text in WACKLER:
        if t >= start + 0.1:
            vorher, aktuell, unten = aktuell, neu, ("Fertig", text)
            glanz = ease_out((t - start - 0.8) / 0.3)
            stand = (start + 0.1, start + 0.8)
    if vorher is None:
        return karte_ergebnis(PANDA.roh, bw, unten, glanz=glanz)
    return karte_ergebnis(wechsel(vorher, aktuell, p(t, stand)), bw, unten, glanz=glanz)


def wackeln(t):
    for start, *_ in WACKLER:
        if start <= t < start + 0.55:
            q = (t - start) / 0.55
            return math.sin(q * math.pi * 5) * 4.5 * (1 - q)
    return 0.0


def grau(t, name):
    """0 = farbig, 1 = ausgegraut: nach dem Ziehen bzw. Schließen warten PC und Ergebnis grau, bis sie dran sind"""
    for start, ende in {"pc": ((AB, ARBEIT2[0]), (KLICK, ARBEIT3[0])),
                        "erg": ((AB, GEN2[0]), (KLICK, WECHSEL3[0]))}.get(name, ()):
        if start <= t < ende + 0.3:
            return clamp((t - start) / 0.3) * (1 - clamp((t - ende) / 0.3))
    return 0.0


def ausgrauen(k, f):
    if f <= 0:
        return k
    alpha = k.getchannel("A")
    farbig = k.convert("RGB")
    grau_bild = farbig.convert("L").convert("RGB")
    dunkel = Image.new("RGB", k.size, dg.KARTE)
    k = Image.blend(Image.blend(farbig, grau_bild, f), dunkel, 0.5 * f)   # farblos und dunkler, aber deckend
    k.putalpha(alpha)
    return k


def plaetze(karten, skala=1.0):
    """Mitte jeder Karte: die Reihe steht mittig, jede Karte nimmt ihr Gewicht an Breite ein"""
    breiten = [k.width / S * g * skala for _, k, g, _ in karten]
    gesamt = sum(breiten) + sum(LUECKE * g for _, _, g, _ in karten[1:])
    x = MITTE - gesamt / 2
    lagen = {}
    for i, ((name, k, g, sk), b) in enumerate(zip(karten, breiten)):
        if i:
            x += LUECKE * g
        lagen[name] = (x + b / 2, k, g, sk, b)
        x += b
    return lagen


def punkte_reihe(bild, lagen, t, alpha=1.0, grau_von=lambda t, name: 0.0):
    """gepunktete Verbindung zwischen den Karten; fließt nur, wenn die Karte rechts davon nicht grau ist"""
    folge = list(lagen.items())
    for (n0, (x0, _, g0, _, b0)), (n1, (x1, _, g1, _, b1)) in zip(folge, folge[1:]):
        punkte(bild, x0 + b0 / 2 + 8, x1 - b1 / 2 - 8, CY, min(g0, g1) * alpha, t, fluss=1 - grau_von(t, n1))


def frame(t):
    bild = dg.hintergrund(t, FPS).convert("RGBA")
    d = ImageDraw.Draw(bild)
    d.ellipse([28 * S, 28 * S, 38 * S, 38 * S], fill=LIME)
    d.text((48 * S, 23 * S), "KI-STUDIO", font=font(15, "Bold"), fill=TEXT)
    dg.titel(bild, t, clamp(t / 0.5) * (1 - clamp((t - TITEL + 0.5) / 0.4)))
    if t >= P_IN:
        ende = 1 - ease_in(p(t, ENDE))
        lagen = plaetze(reihe(t))
        punkte_reihe(bild, lagen, t, ende, grau)
        for name, (x, k, g, sk, b) in lagen.items():
            k = ausgrauen(k, grau(t, name))
            if name == "erg" and wackeln(t):
                k = k.rotate(wackeln(t), resample=Image.BICUBIC, expand=True)
            setze(bild, k, x, CY, sk * (0.6 + 0.4 * g), g * ende)
        maus(bild, t, lagen)
    return bild.convert("RGB").resize((W, H), Image.LANCZOS)


def maus(bild, t, lagen):
    draussen = (W + 40, H + 40)
    erg, feld = lagen.get("erg"), lagen.get("feld")
    if MAUS1[0] <= t < LOESCH1[1] and erg:
        ziel_erg = (erg[0], CY - 20)
        if t < MAUS1[1]:
            zeiger(bild, *bahn(draussen, ziel_erg, p(t, MAUS1)))
        elif t < ZIEH[0]:
            zeiger(bild, *ziel_erg, gedrueckt=t >= GREIF)
        elif t < AB:   # Bild hängt am Zeiger und wandert vor den Prompt
            ziel = (feld[0], CY - 20) if feld else (MITTE - 300, CY)
            x, y = bahn(ziel_erg, ziel, p(t, ZIEH))
            daumen = PERSON.roh.resize((96 * S, 128 * S), Image.LANCZOS).convert("RGBA")
            daumen.putalpha(runde_ecken(daumen, 10 * S))
            daumen = daumen.rotate(-6 * math.sin(math.pi * p(t, ZIEH)), resample=Image.BICUBIC, expand=True)
            bild.alpha_composite(daumen, (int((x - 40) * S), int((y - 50) * S)))
            zeiger(bild, x, y, gedrueckt=True)
        else:
            ziel = (feld[0], CY - 20) if feld else (MITTE - 300, CY)
            zeiger(bild, *bahn(ziel, draussen, p(t, (AB + 0.1, LOESCH1[1] + 0.3))))
    if MAUS2[0] <= t < ZU[1] + 0.5:
        x_feld = feld[0] if feld else MITTE - 380
        knopf = (x_feld + 51, CY - 115 + 22)          # das X oben rechts am Bildfeld
        if t < MAUS2[1]:
            zeiger(bild, *bahn(draussen, knopf, p(t, MAUS2)))
        elif t < ZU[0]:
            zeiger(bild, *knopf, gedrueckt=KLICK <= t)
        else:
            zeiger(bild, *bahn(knopf, draussen, p(t, (ZU[0], ZU[1] + 0.5))))


def main():
    ziel = sys.argv[1] if len(sys.argv) > 1 else "bild.gif"
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(N):
            frame(i / FPS).save(os.path.join(tmp, f"f{i:04d}.png"))
        muster = os.path.join(tmp, "f%04d.png")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-vf",
                        "split[a][b];[a]palettegen=max_colors=192:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle",
                        "-loop", "0", ziel], check=True)
    print(ziel, os.path.getsize(ziel) // 1024, "KB,", N, "Bilder,", DAUER, "s")


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[2] == "--probe":
        for t in map(float, sys.argv[3:]):
            frame(t).save(f"probe-{t:04.1f}.png")
    else:
        main()
