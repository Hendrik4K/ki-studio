"""HDRI-Umgebungen (Hendrik 21.11.2026): kleine Vorschaubilder und eine leichte Fassung für die Live-Vorschau.

Hendriks HDRI-Pakete (z. B. „HDRI Starter Pack“, „Iray HDR Outdoor Environments“) liegen in der DAZ-Bibliothek unter
Runtime/Textures/… – .hdr (8k, ~100 MB) oder .exr (8k, ~380 MB). Zum Auswählen im Studio braucht jedes ein Bild,
und die Live-Vorschau soll nicht jedes Mal Hunderte MB laden. Je HDRI entstehen in Bibliothek/DAZ/Vorschau/hdri/:
  <id>.jpg      Panorama 640 × 320, automatisch belichtet (zum Auswählen)
  <id>-2k.hdr   2048 × 1024, Radiance (Live-Vorschau; das fertige Bild nimmt das Original)
id = Dateiname ohne Endung, klein, nur a–z, 0–9 und „-“ (dieselbe Regel in app/api/goldener-workflow/route.ts).

Aufruf (nur Prozessor, keine Grafikkarte – Bildrechnen ohne Rendern; ein großes EXR braucht kurz ~3 GB Speicher):
  OCIO=~/ki-studio/kleidung3d/ocio/config.ocio nice -n 15 blender -b --factory-startup \
      --python ~/ki-studio/blender/daz/hdri_vorschau.py -- [neu=1]
Was schon da und neuer als das HDRI ist, bleibt (neu=1 macht alles neu).
"""
import math
import os
import re
import sys

import bpy
import numpy as np

INHALT = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Inhalte")
ZIEL = os.path.expanduser("~/ki-studio/Bibliothek/DAZ/Vorschau/hdri")
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
NEU = "neu=1" in args


def hdri_id(datei):
    stamm = os.path.splitext(os.path.basename(datei))[0].lower()
    return re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9]+", "-", stamm))


def hdris():
    wurzel = os.path.join(INHALT, "Runtime", "Textures")
    for ordner, _, dateien in os.walk(wurzel):
        for datei in sorted(dateien):
            if datei.lower().endswith((".hdr", ".exr")):
                yield os.path.join(ordner, datei)


def neuer(ziel, quelle):
    return not NEU and os.path.isfile(ziel) and os.path.getmtime(ziel) >= os.path.getmtime(quelle)


def kleiner(px, breite, hoehe):
    """Flächenmittel (Kasten) auf breite × hoehe – genau genug für Licht und Vorschau, ohne Treppen."""
    h, w = px.shape[:2]
    if h < hoehe or w < breite:  # nie vergrößern
        return px
    fy, fx = h // hoehe, w // breite
    px = px[:hoehe * fy, :breite * fx]
    return px.reshape(hoehe, fy, breite, fx, px.shape[2]).mean(axis=(1, 3))


def bild_von(px, name, float_buffer):
    h, w = px.shape[:2]
    bild = bpy.data.images.new(name, w, h, alpha=True, float_buffer=float_buffer)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = px[..., :3]
    bild.pixels.foreach_set(rgba.ravel())
    return bild


os.makedirs(ZIEL, exist_ok=True)
szene = bpy.context.scene
for quelle in hdris():
    hid = hdri_id(quelle)
    jpg, klein = os.path.join(ZIEL, hid + ".jpg"), os.path.join(ZIEL, hid + "-2k.hdr")
    if neuer(jpg, quelle) and neuer(klein, quelle):
        print(f"[hdri] {hid}: schon da", flush=True)
        continue
    print(f"[hdri] {hid}: lese {os.path.basename(quelle)} …", flush=True)
    original = bpy.data.images.load(quelle, check_existing=False)
    w, h = original.size
    px = np.empty(w * h * 4, dtype=np.float32)
    original.pixels.foreach_get(px)
    bpy.data.images.remove(original)
    px = px.reshape(h, w, 4)[..., :3]
    px = np.nan_to_num(px, nan=0.0, posinf=0.0, neginf=0.0).clip(0, None)
    # die leichte Fassung: 2048 × 1024 als Radiance-HDR (Helligkeit bleibt wie im Original)
    zwei_k = kleiner(px, 2048, 1024)
    del px
    bild = bild_von(zwei_k, hid + "-2k", True)
    bild.filepath_raw = klein
    bild.file_format = "HDR"
    bild.save()
    bpy.data.images.remove(bild)
    # das Vorschaubild: Belichtung aus dem mittleren Grau der Helligkeit (log-Mittel), weiche Lichter, sRGB
    vor = kleiner(zwei_k, 640, 320)
    lum = 0.2126 * vor[..., 0] + 0.7152 * vor[..., 1] + 0.0722 * vor[..., 2]
    mittel = math.exp(float(np.log(lum + 1e-4).mean()))
    x = vor * (0.22 / max(mittel, 1e-4))
    x = x / (1.0 + x / 4.0)  # Lichter weich zusammendrücken, statt sie abzuschneiden
    # linear in ein Float-Bild, Blender rechnet beim Speichern mit „Standard“ nach sRGB um (OCIO wie im Studio nötig)
    bild = bild_von(x.astype(np.float32), hid, True)
    ansicht = szene.view_settings
    ansicht.view_transform, ansicht.look, ansicht.exposure, ansicht.gamma = "Standard", "None", 0.0, 1.0
    szene.render.image_settings.file_format = "JPEG"
    szene.render.image_settings.color_mode = "RGB"
    szene.render.image_settings.quality = 88
    bild.save_render(jpg, scene=szene)
    bpy.data.images.remove(bild)
    print(f"[hdri] {hid}: {w}×{h} → {os.path.basename(jpg)}, {os.path.basename(klein)}", flush=True)
print("[hdri] fertig", flush=True)
