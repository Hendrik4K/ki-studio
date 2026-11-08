#!/usr/bin/env python3
"""Ordner-Symbol mit Live-Größe für Desktop-Verknüpfungen.

Zeichnet auf das Ordner-Symbol ein Schild mit der Gesamtgröße des Inhalts
(Verknüpfungen im Ordner werden verfolgt, jede Datei zählt nur einmal) und
setzt es per gio als eigenes Symbol. Ein neues Bild entsteht nur, wenn sich
die angezeigte Zahl ändert; der Dateiname enthält die Zahl, damit Nemo es
sofort neu lädt.

Aufruf: ordner-icon.py <Desktop-Eintrag> [...]
Läuft, sobald sich im Ordner etwas ändert, über ~/.config/systemd/user/ordner-icon.path.
"""
import glob
import math
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

BASE_ICON = "/usr/share/icons/Mint-Y-Aqua/places/128@2x/folder-download.png"
FONT = "/usr/share/fonts/google-noto/NotoSans-Bold.ttf"
STYLE = 3  # bei Änderungen am Aussehen hochzählen, sonst zeigt Nemo das alte Bild aus dem Cache
CACHE = os.path.expanduser("~/.cache/ki-studio/ordner-icon")


def total_bytes(folder):
    seen, total = set(), 0
    for root, _dirs, files in os.walk(folder, followlinks=True):
        for name in files:
            try:
                st = os.stat(os.path.join(root, name))
            except OSError:
                continue  # Verknüpfung ins Leere
            if (st.st_dev, st.st_ino) not in seen:
                seen.add((st.st_dev, st.st_ino))
                total += st.st_size
    return total


def label(size):
    # dezimal wie in der Übersicht.txt, aber abgerundet: 72,9 GB -> 72 GB
    if size >= 1e12:
        return f"{math.floor(size / 1e11) / 10:.1f} TB".replace(".", ",")
    if size >= 1e9:
        return f"{math.floor(size / 1e9)} GB"
    return f"{math.floor(size / 1e6)} MB"


def render(text, out):
    icon = Image.open(BASE_ICON).convert("RGBA")
    w, h = icon.size
    draw = ImageDraw.Draw(icon)
    # so groß wie möglich, höchstens 80 % der Ordnerbreite
    size = int(h * 0.26)
    while True:
        font = ImageFont.truetype(FONT, size)
        left, top, right, bottom = draw.textbbox((0, 0), text, font=font)
        if right - left <= w * 0.8 or size <= 10:
            break
        size -= 2
    tw, th = right - left, bottom - top
    # schwarz und fett direkt auf dem Ordner; unten rechts bleibt Platz für Nemos Verknüpfungspfeil
    cx, cy = w / 2, h * 0.44
    draw.text((cx - tw / 2 - left, cy - th / 2 - top), text, font=font, fill=(0, 0, 0, 255))
    icon.save(out, "PNG")


def update(entry):
    folder = os.path.realpath(entry)
    text = label(total_bytes(folder))
    slug = os.path.basename(entry).replace(" ", "_")
    out = os.path.join(CACHE, f"{slug}-{text.replace(' ', '').replace(',', '_')}-s{STYLE}.png")
    if not os.path.exists(out):
        os.makedirs(CACHE, exist_ok=True)
        render(text, out + ".tmp")
        os.replace(out + ".tmp", out)
    uri = "file://" + out
    current = subprocess.run(["gio", "info", "-n", "-a", "metadata::custom-icon", entry],
                             capture_output=True, text=True).stdout
    if uri not in current:
        subprocess.run(["gio", "set", "-n", entry, "metadata::custom-icon", uri], check=True)
        # Nemo liest die Metadaten erst neu, wenn sich am Eintrag selbst etwas ändert
        os.utime(entry, follow_symlinks=False)
    for old in glob.glob(os.path.join(CACHE, f"{slug}-*.png")):
        if old != out:
            os.remove(old)
    print(f"{entry}: {text}")


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        update(arg)
