"""Kleines 3D-Vorschau-GIF wie in docs/demos/3d/: links das Foto, drei grüne Punkte, rechts das drehende Modell.
Nur Prozessor (PIL + ffmpeg). Die Drehung kommt aus ComfyUI/output/studio/3d/<id>_drehung.mp4 (Blender, 360°).

Aufruf:  python3 -I docs/demos/demo_3d_paar.py <id> <foto.png> <ziel.gif>
Beispiel: python3 -I docs/demos/demo_3d_paar.py 2026-12-04_02-22-34 flux2klein_00687_.png docs/demos/3d/tischchen.gif
"""
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw

HIER = os.path.dirname(os.path.abspath(__file__))
STUDIO = os.path.join(HIER, "..", "..", "ComfyUI", "output", "studio")
W, H, K = 644, 300, 300            # Bildgröße, Kartenseite (Foto links bei x=0, Modell rechts bei x=344)
GRUND, LIME, R = (19, 20, 22), (209, 254, 23), 16
BILDER, MS = 48, 80                 # 48 Bilder à 80 ms = eine ganze Drehung in knapp 4 s (wie die anderen)


def rund(img, r=R):
    """runde Ecken (vierfach gerechnet, damit die Kante glatt ist)"""
    m = Image.new("L", (img.width * 4, img.height * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, m.width - 1, m.height - 1], radius=r * 4, fill=255)
    return m.resize(img.size, Image.LANCZOS)


def quadrat(img):
    z = min(img.size)
    return img.crop(((img.width - z) // 2, (img.height - z) // 2, (img.width + z) // 2, (img.height + z) // 2))


def main(id_, foto, ziel):
    pfad = next(p for p in (os.path.join(STUDIO, foto), os.path.join(STUDIO, "..", "..", "input", foto))
                if os.path.exists(p))
    f = quadrat(Image.open(pfad).convert("RGB")).resize((K, K), Image.LANCZOS)
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["ffmpeg", "-loglevel", "error", "-i", os.path.join(STUDIO, "3d", f"{id_}_drehung.mp4"),
                        os.path.join(tmp, "d%03d.png")], check=True)
        dreh = sorted(os.listdir(tmp))
        schritt = len(dreh) / BILDER
        for i in range(BILDER):
            m = quadrat(Image.open(os.path.join(tmp, dreh[int(i * schritt)])).convert("RGB")).resize((K, K), Image.LANCZOS)
            b = Image.new("RGB", (W, H), GRUND)
            b.paste(f, (0, 0), rund(f))
            b.paste(m, (W - K, 0), rund(m))
            d = ImageDraw.Draw(b)
            for x in (309, 318, 327):
                d.rectangle([x, 147, x + 5, 152], fill=LIME)
            b.save(os.path.join(tmp, f"f{i:03d}.png"))
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(1000 / MS), "-i", os.path.join(tmp, "f%03d.png"),
                        "-vf", "split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=5",
                        "-loop", "0", ziel], check=True)
    print(ziel, os.path.getsize(ziel) // 1024, "KB")


if __name__ == "__main__":
    main(*sys.argv[1:4])
