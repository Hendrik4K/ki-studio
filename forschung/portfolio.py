#!/usr/bin/env python3
"""Portfolio des KI-Studios als PDF (A4 quer, dunkel wie das Studio): die besten Ergebnisse aus Bild, Video, 3D,
Fashion-Werkstatt und Vocals, dazu Oberfläche und Gestaltung.

  python3 -I forschung/portfolio.py sammeln   → Material nach Ergebnisse/Praktikum/Portfolio-Material kopieren
                                                (Bilder, Videobilder, 3D-Ansichten, Mappe, Wellenformen)
  python3 -I forschung/portfolio.py           → PDF bauen: Ergebnisse/Praktikum/KI-Studio-Portfolio.pdf

Sammeln braucht die laufende Brücke (3D-Liste) und ein paar Screenshots im Ordner von SCREENS; danach ist das
Material unabhängig vom Verlauf – auch wenn Bilder im Studio aussortiert werden.
"""
import html
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

STUDIO = os.path.expanduser("~/ki-studio")
AUSGABE = os.path.join(STUDIO, "ComfyUI", "output")
ERGEBNISSE = os.path.join(STUDIO, "Ergebnisse")
MATERIAL = os.path.join(ERGEBNISSE, "Praktikum", "Portfolio-Material")
ZIEL = os.path.join(ERGEBNISSE, "Praktikum", "KI-Studio-Portfolio.pdf")
SCREENS = os.environ.get("PORTFOLIO_SCREENS", "")
SCHRIFT = os.path.join(STUDIO, "studio", ".next", "static", "media", "0c89a48fa5027cee-s.p.2cyn07wtgehh0.woff2")

# Datei unter ComfyUI/output/studio, Titel, Modell, Satz dazu
BILDER = [
    ("krea2_00041_.png", "Ramen-Koch", "Krea 2 Turbo", "Filmstill bei Nacht – das Leuchtschild „RAMEN“ ist fehlerfrei geschrieben."),
    ("krea2_00045_.png", "Unterwasser-Suite", "Krea 2 Turbo", "Ein Buckelwal taucht am Panoramafenster vorbei."),
    ("krea2_00043_.png", "Sternwarte", "Krea 2 Turbo", "Milchstraße über dem Gipfel, Langzeitbelichtungs-Look."),
    ("krea2_00038_.png", "Gewächshaus auf dem Mars", "Krea 2 Turbo", "Science-Fiction mit Astronaut als Gärtner."),
    ("flux2klein_00087_.png", "Doppelbelichtung", "FLUX.2 Klein", "Ein Profil als Silhouette, gefüllt mit Nebelwald und Vögeln."),
    ("krea2_00037_.png", "Goldfisch über der Altstadt", "Krea 2 Turbo", "Surreal wie bei Magritte, im Morgennebel."),
    ("flux2klein_00082_.png", "Low-Poly-Insel", "FLUX.2 Klein", "Schwebende Insel mit Leuchtturm im Spiele-Look."),
    ("krea2_00028_.png", "Chrom-Sneaker", "Krea 2 Turbo", "Flüssiges Chrom, das auf den Boden tropft."),
    ("krea2_00035_.png", "Synthwave", "Krea 2 Turbo", "Sportwagen auf dem Neon-Raster unter Palmen."),
    ("zimage_00061_.png", "Schachzug", "Z-Image-Turbo", "Hände sind die Stärke von Z-Image."),
    ("flux2klein_00101_.png", "Fuchs-Entdecker", "FLUX.2 Klein", "Charakterdesign als 3D-Figur."),
    ("flux2klein_00125_.png", "Chesterfield-Sessel", "FLUX.2 Klein", "Katalogfoto – Vorlage für ein 3D-Modell."),
    ("flux2klein_00105_.png", "Spielzeugauto", "FLUX.2 Klein", "Modellauto mit Rennstreifen, ebenfalls 3D-Vorlage."),
    ("krea2_00029_.png", "Ramen-Diorama", "Krea 2 Turbo", "Isometrische Miniatur auf einem schwebenden Würfel."),
    ("zimage_00047_.png", "Ramen-Diorama", "Z-Image-Turbo", "Derselbe Prompt – Z-Image baut den Laden noch detailreicher."),
    ("sdxl_00004_.png", "Katze als Zeichnung", "SDXL", "Prompt nur: „katze“."),
    ("flux2klein_00003_.png", "Katze", "FLUX.2 Klein", "Prompt: „Eine Katzte“ – Tippfehler inklusive, Ergebnis trotzdem fotoecht."),
    ("krea2_00025_.png", "Plakat „KI STUDIO 2026“", "Krea 2 Turbo", "Schweizer Stil, die Schrift stimmt Buchstabe für Buchstabe."),
    ("flux2klein_00064_.png", "Die große Welle", "FLUX.2 Klein", "Holzschnitt-Stil über einer Neon-Skyline."),
]

# Datei unter Ergebnisse/KI-Videos, Titel, Startbild (ComfyUI/output/studio) oder None, Satz dazu
VIDEOS = [
    ("Neblige Berggipfel Sonnenaufgang W7M.mp4", "Nebel über den Wäldern", "krea2_00057_.png",
     "Drohnenflug über bewaldete Bergrücken, Nebel fließt durch die Täler. Wan 2.2 5B, 720p, aus einem Krea-Bild."),
    ("Rote Tulpe Blüte 7L6.mp4", "Die Tulpe erblüht", "flux2klein_00143_.png",
     "Start- und Endframe: Knospe (FLUX.2) und Blüte (per Bildbearbeitung) – Wan 2.2 animiert die Verwandlung."),
    ("Küstenfahrt im Anime Stil 8GS.mp4", "Küstenfahrt im Anime-Stil", "flux2klein_00145_.png",
     "Ein Mädchen fährt mit dem Fahrrad die Küstenstraße entlang, Blütenblätter wehen. Stil der 90er-Jahre-Animation."),
]

# Name in der 3D-Liste der Brücke, Titel
DREIDE = [("Marmorbüste frontal", "Marmorbüste"), ("freigestellt_00002_", "Kinderschuh"), ("Croissant", "Croissant")]

LOOK = "2026-11-08 02-53 Oversized Hoodie und Cargo-Hose"
ANPROBE = "2026-11-03 00-16 Anprobe – Pariser Café-Terrasse am Morgen, weiches Sonnenlicht, Werbefoto"

# Datei unter Ergebnisse/KI-Vocals, Modell, Stimme (Beschreibung), Text
VOCALS = [
    ("Weltraum Begrüßung Kapitän EGR.wav", "Chatterbox Multilingual V3",
     "Eine warme, ruhige Frauenstimme um die 40, klar und angenehm, wie in einem Hörbuch.",
     "Willkommen im Weltraum, Kapitän. Die Sterne warten schon auf dich."),
    ("2026-11-03 03-25 Willkommen zurück. Schön, dass du wieder da bist.wav", "Qwen3-TTS VoiceDesign",
     "Eine tiefe, warme Männerstimme um die 50, gelassen und freundlich.",
     "Willkommen zurück. Schön, dass du wieder da bist."),
    ("2026-11-03 03-25 Es war einmal ein kleiner Leuchtturm, der nachts ….wav", "Chatterbox Multilingual V3",
     "Eingebaute Erzählstimme", "Es war einmal ein kleiner Leuchtturm, der nachts das ganze Meer erhellte …"),
]


def m(*teile):
    return os.path.join(MATERIAL, *teile)


def _lizenz_fahne():
    """lizenz_fahne.py aus dem Hauptordner (eine Liste für Studio, Brücke und Skripte) – None, wenn sie fehlt."""
    import importlib.util
    pfad = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lizenz_fahne.py")
    if not os.path.isfile(pfad):
        return None
    spec = importlib.util.spec_from_file_location("lizenz_fahne", pfad)
    modul = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modul)
    return modul


LIZENZ_FAHNE = _lizenz_fahne()
# Das Portfolio ist eine Hochschul-Ausgabe: Ergebnisse mit roter Fahne (eingeschränkte Lizenz) bleiben draußen,
# außer PORTFOLIO_MIT_MARKIERTEN=1 ist gesetzt (dann nur eine Warnung).
MIT_MARKIERTEN = os.environ.get("PORTFOLIO_MIT_MARKIERTEN") == "1"


def darf_hinein(quelle):
    if not LIZENZ_FAHNE:
        return True
    treffer, beleg = LIZENZ_FAHNE.fuer_datei(quelle)
    if not treffer:
        return True
    text = f"{quelle}: {LIZENZ_FAHNE.fahnen_text(treffer)} [{beleg}]"
    print(("WARNUNG trotz roter Fahne übernommen – " if MIT_MARKIERTEN else "AUSGELASSEN (rote Fahne) – ") + text,
          file=sys.stderr)
    return MIT_MARKIERTEN


def jpg(quelle, ziel, breite=1400):
    """Als JPEG verkleinert ablegen – hält das PDF schlank."""
    if not darf_hinein(quelle):
        return
    subprocess.run(["magick", quelle, "-resize", f"{breite}x{breite}>", "-quality", "86", ziel], check=True)


def bilder_aus_video(video, ziel_muster, zeiten, breite=900):
    if not darf_hinein(video):
        return
    for i, t in enumerate(zeiten):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", video, "-frames:v", "1",
                        "-vf", f"scale={breite}:-2", "-q:v", "3", ziel_muster % i], check=True)


def dauer(video):
    roh = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video],
                         capture_output=True, text=True, check=True).stdout
    return float(roh.strip())


def sammeln():
    for ordner in ("bilder", "videos", "3d", "werkstatt", "anprobe", "vocals", "oberflaeche"):
        os.makedirs(m(ordner), exist_ok=True)
    for datei, *_ in BILDER:
        jpg(os.path.join(AUSGABE, "studio", datei), m("bilder", datei.replace(".png", ".jpg")))
    for i, (datei, _, start, _) in enumerate(VIDEOS):
        quelle = os.path.join(ERGEBNISSE, "KI-Videos", datei)
        lang = dauer(quelle)
        bilder_aus_video(quelle, m("videos", f"v{i}_%d.jpg"), [round(lang * f, 2) for f in (0.05, 0.35, 0.65, 0.95)])
        if start:
            jpg(os.path.join(AUSGABE, "studio", start), m("videos", f"v{i}_start.jpg"), 900)
    jpg(os.path.join(AUSGABE, "studio", "bearbeiten_00046_.png"), m("videos", "v1_ende.jpg"), 900)

    req = urllib.request.Request("http://127.0.0.1:8189/local/3d", headers={"Authorization": "Bearer studio"})
    with urllib.request.urlopen(req, timeout=30) as antwort:
        liste = json.load(antwort)
    eintraege = {e.get("name"): e for e in (liste.get("ergebnisse") or liste.get("items") or [])}
    info = {}
    for i, (name, titel) in enumerate(DREIDE):
        e = eintraege[name]
        pfad = lambda url: os.path.join(AUSGABE, url.split("/files/", 1)[1])  # noqa: E731
        foto = pfad(e["quelle_url"])
        if not os.path.exists(foto):  # im Studio aussortiert: die Vorlage liegt dann im Papierkorb
            foto = os.path.expanduser("~/.local/share/Trash/files/" + os.path.basename(foto))
        jpg(foto, m("3d", f"d{i}_foto.jpg"), 900)
        bilder_aus_video(pfad(e["links"]["drehung"]), m("3d", f"d{i}_%d.jpg"),
                         [round(dauer(pfad(e["links"]["drehung"])) * f, 2) for f in (0.02, 0.27, 0.52, 0.77)], 700)
        for seite in ("uv_vorher", "uv_nachher"):
            if e["links"].get(seite):
                jpg(pfad(e["links"][seite]), m("3d", f"d{i}_{seite}.jpg"), 700)
        info[titel] = {"rechenzeit": e.get("rechenzeit"), "flaechen": e.get("flaechen"), "uv": e.get("uv"),
                       "qualitaet": e.get("qualitaet")}
    with open(m("3d", "info.json"), "w", encoding="utf-8") as fh:
        json.dump(info, fh, ensure_ascii=False, indent=1)

    mappen = os.path.join(ERGEBNISSE, "KI-Schneider-Mappen")
    with tempfile.TemporaryDirectory() as tmp:
        with zipfile.ZipFile(os.path.join(mappen, LOOK + ".zip")) as z:
            z.extractall(tmp)
        for name, ziel in (("Foto.png", "foto"), ("Kleidung vorne und hinten.png", "kleidung"),
                           ("Zuschnittplan.png", "zuschnitt"), ("3D-Kleidung Ansicht.png", "ansicht"),
                           ("3D-Kleidung Nahaufnahme.png", "nah"), ("3D-Kleidung OBJ/Hoodie_stoff.png", "uv_hoodie"),
                           ("3D-Kleidung OBJ/Hose_stoff.png", "uv_hose")):
            jpg(os.path.join(tmp, name), m("werkstatt", ziel + ".jpg"))
        video = os.path.join(tmp, "3D-Kleidung Drehung.mp4")
        bilder_aus_video(video, m("werkstatt", "dreh_%d.jpg"),
                         [round(dauer(video) * f, 2) for f in (0.02, 0.27, 0.52, 0.77)], 700)
        shutil.copy(os.path.join(tmp, "3D-Kleidung Prüfbericht.txt"), m("werkstatt", "pruefbericht.txt"))
        subprocess.run(["pdftoppm", "-jpeg", "-r", "60", "-l", "6", os.path.join(mappen, LOOK + ".pdf"),
                        m("werkstatt", "mappe")], check=True)
    anprobe = os.path.join(mappen, ANPROBE)
    for name, ziel in (("Foto einer Person.png", "person"), ("Kleidungsstück.png", "teil"),
                       ("Anprobe.png", "anprobe"), ("Werbe-Szene.png", "szene")):
        jpg(os.path.join(anprobe, name), m("anprobe", ziel + ".jpg"), 1000)
    video = os.path.join(anprobe, "Video.mp4")
    bilder_aus_video(video, m("anprobe", "video_%d.jpg"), [round(dauer(video) * f, 2) for f in (0.1, 0.5, 0.9)], 700)

    for i, (datei, *_) in enumerate(VOCALS):
        quelle = os.path.join(ERGEBNISSE, "KI-Vocals", datei)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", quelle, "-filter_complex",
                        "showwavespic=s=1400x180:split_channels=0:colors=#d1fe17", "-frames:v", "1",
                        m("vocals", f"w{i}.png")], check=True)
        with open(m("vocals", f"w{i}.txt"), "w") as fh:
            fh.write(f"{dauer(quelle):.1f}")

    if SCREENS:
        for name in ("home", "farbmenue", "bild", "werkstatt", "3d", "vocals", "video"):
            jpg(os.path.join(SCREENS, name + ".png"), m("oberflaeche", name + ".jpg"), 2200)
        # der Tacho rechts neben dem Eingabefeld, in doppelter Auflösung aufgenommen
        subprocess.run(["magick", os.path.join(SCREENS, "bild.png"), "-crop", "470x240+2275+1500", "+repage",
                        m("oberflaeche", "tacho.png")], check=True)
        subprocess.run(["magick", os.path.join(SCREENS, "bild.png"), "-crop", "2300x320+560+1480", "+repage",
                        "-quality", "88", m("oberflaeche", "dock.jpg")], check=True)
    print("Material in", MATERIAL)


def e(text):
    return html.escape(str(text))


def url(*teile):
    return "file://" + m(*teile)


def code_zeilen():
    """Zeilen im Repository (Python, Shell, TypeScript, CSS) – ohne die shadcn-Bausteine und erzeugte Dateien."""
    dateien = subprocess.run(["git", "-C", STUDIO, "ls-files"], capture_output=True, text=True, check=True).stdout
    zeilen = 0
    for d in dateien.splitlines():
        if d.endswith((".py", ".sh", ".ts", ".tsx", ".css")) and "/components/ui/" not in d and "generated" not in d:
            with open(os.path.join(STUDIO, d), encoding="utf-8", errors="replace") as fh:
                zeilen += sum(1 for _ in fh)
    return zeilen


CSS = """
@font-face { font-family: "Space Grotesk"; src: url("file://%(schrift)s") format("woff2"); font-weight: 300 700; }
@page { size: A4 landscape; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Inter, sans-serif; color: #e8e8ea; background: #09090a; font-size: 10.5pt; line-height: 1.45; }
.seite { width: 297mm; height: 210mm; padding: 14mm 16mm 12mm; position: relative; overflow: hidden;
         page-break-after: always; background: #09090a; display: flex; flex-direction: column; }
.seite:last-child { page-break-after: auto; }
.kopf { display: flex; justify-content: space-between; align-items: baseline; font-size: 7.5pt; letter-spacing: .14em;
        text-transform: uppercase; color: #7c7c84; margin-bottom: 7mm; }
.kopf b { color: #d1fe17; font-weight: 600; }
h1, h2, .gross { font-family: "Space Grotesk", Inter, sans-serif; text-transform: uppercase; font-weight: 700;
                 letter-spacing: -.01em; line-height: .98; }
h2 { font-size: 27pt; margin-bottom: 3mm; }
h3 { font-family: "Space Grotesk", Inter, sans-serif; font-size: 12pt; font-weight: 700; margin-bottom: 1.2mm; }
.lead { color: #a7a7af; max-width: 175mm; font-size: 10.5pt; margin-bottom: 6mm; }
.klein { font-size: 8pt; color: #8b8b93; line-height: 1.35; }
.chip { display: inline-block; font-size: 7pt; padding: .6mm 2.2mm; border-radius: 99px; border: .3mm solid #2c2c31;
        color: #b6b6bd; letter-spacing: .04em; white-space: nowrap; }
.chip.lime { color: #0a0a0a; background: #d1fe17; border-color: #d1fe17; font-weight: 600; }
.verlauf { background: linear-gradient(100deg, #ff5cb0, #ff8a2a 50%%, #d1fe17); -webkit-background-clip: text;
           background-clip: text; color: transparent; }
img { display: block; }
.karte { background: #131315; border: .3mm solid #232327; border-radius: 4mm; overflow: hidden; }
.raster { display: grid; gap: 3.2mm; }
.bild { position: relative; border-radius: 3mm; overflow: hidden; background: #131315; }
.bild img { width: 100%%; height: 100%%; object-fit: cover; }
.bild .unter { position: absolute; left: 0; right: 0; bottom: 0; padding: 7mm 3mm 2.2mm;
               background: linear-gradient(transparent, rgba(0,0,0,.82)); }
.bild .unter b { font-family: "Space Grotesk", Inter, sans-serif; font-size: 9.5pt; display: block; color: #fff; }
.bild .unter span { font-size: 6.8pt; color: #c9c9cf; display: block; line-height: 1.3; }
.bild .modell { position: absolute; top: 2.2mm; left: 2.2mm; font-size: 6.2pt; padding: .4mm 1.8mm; border-radius: 99px;
                background: rgba(0,0,0,.62); color: #e8e8ea; letter-spacing: .03em; }
.streifen { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1.6mm; }
.streifen img { width: 100%%; border-radius: 2mm; }
.streifen.knapp img { aspect-ratio: 4 / 3; object-fit: cover; }
.fuss { position: absolute; left: 16mm; right: 16mm; bottom: 7mm; display: flex; justify-content: space-between;
        font-size: 6.8pt; color: #5d5d64; letter-spacing: .08em; text-transform: uppercase; }
.pfeil { color: #d1fe17; font-weight: 700; font-size: 14pt; align-self: center; }
ul.punkte { list-style: none; display: grid; gap: 2.6mm; }
ul.punkte li { padding-left: 4.5mm; position: relative; }
ul.punkte li:before { content: ""; position: absolute; left: 0; top: 1.6mm; width: 1.8mm; height: 1.8mm; border-radius: 99px;
                      background: #d1fe17; }
.zahl { font-family: "Space Grotesk", Inter, sans-serif; font-size: 30pt; font-weight: 700; line-height: 1; }
"""


# „Ideen“ in Pink → Orange → Neongrün wie auf der Startseite – Buchstabe für Buchstabe, weil Chrome Text mit
# background-clip im PDF mit feinen Kanten druckt
IDEEN = "".join(f'<span style="color:{farbe}">{b}</span>' for b, farbe in
                zip("IDEEN", ("#ff5cb0", "#ff7380", "#ff8a2a", "#e8c420", "#d1fe17")))


def kopf(rubrik, nr):
    return f'<div class="kopf"><span><b>KI-Studio</b> · Portfolio</span><span>{e(rubrik)}</span></div>' \
           f'<div class="fuss"><span>Lokal erzeugt auf einer AMD Radeon RX 7800 XT · ohne Cloud</span><span>{nr:02d}</span></div>'


def bildkachel(datei, titel, modell, satz, hoehe):
    return (f'<div class="bild" style="height:{hoehe}mm"><img src="{url("bilder", datei.replace(".png", ".jpg"))}">'
            f'<span class="modell">{e(modell)}</span><div class="unter"><b>{e(titel)}</b><span>{e(satz)}</span></div></div>')


def seiten():
    s = []
    nr = 0

    def neu(rubrik):
        nonlocal nr
        nr += 1
        return kopf(rubrik, nr)

    # 1 Titel
    collage = "".join(
        f'<div class="bild" style="height:{h}mm"><img src="{url("bilder", d.replace(".png", ".jpg"))}"></div>'
        for d, h in (("krea2_00041_.png", 58), ("flux2klein_00087_.png", 58), ("krea2_00045_.png", 58),
                     ("zimage_00047_.png", 58), ("krea2_00037_.png", 58), ("krea2_00028_.png", 58)))
    s.append(f"""<section class="seite" style="padding:0;flex-direction:row">
      <div style="width:44%;padding:18mm 0 14mm 18mm;display:flex;flex-direction:column">
        <span class="chip lime" style="align-self:flex-start">Portfolio · November 2026</span>
        <h1 style="font-size:58pt;margin-top:16mm">KI-<br>Studio</h1>
        <div class="gross" style="font-size:16pt;margin-top:7mm;line-height:1.15">Aus {IDEEN} werden<br>Bilder, Videos und 3D</div>
        <p class="lead" style="margin-top:8mm">Ein komplettes Kreativstudio, das auf einem einzigen Gaming-PC läuft:
          Bild, Video, 3D, Mode und Stimme – mit Open-Source-Modellen, ohne Cloud und ohne laufende Kosten.
          Diese Mappe zeigt die besten Ergebnisse.</p>
        <div style="margin-top:auto" class="klein">Hendrik Göpel · Bachelor Multimedia-Marketing, Hochschule Schmalkalden<br>
          Praxismodul am Zentrum für Weiterbildung · 29.10.–08.11.2026</div>
      </div>
      <div class="raster" style="width:56%;grid-template-columns:1fr 1fr;padding:12mm 12mm 12mm 0;align-content:center">
        {collage}</div></section>""")

    # 2 Oberfläche
    s.append(f"""<section class="seite">{neu("Oberfläche")}
      <h2>Die Oberfläche</h2>
      <p class="lead">Aufgebaut wie eine professionelle KI-Plattform, aber auf Deutsch und für einen einzelnen PC gedacht:
        links Bereiche und Projekte, in der Mitte die Arbeit, unten das Eingabefeld mit dem Tacho.</p>
      <div style="display:grid;grid-template-columns:1.55fr 1fr;gap:5mm;flex:1;min-height:0">
        <div class="karte"><img src="{url("oberflaeche", "home.jpg")}" style="width:100%"></div>
        <div style="display:flex;flex-direction:column;gap:4mm">
          <div class="karte"><img src="{url("oberflaeche", "farbmenue.jpg")}" style="width:100%"></div>
          <ul class="punkte klein" style="font-size:8.6pt;color:#b9b9c0">
            <li><b style="color:#fff">Home</b> – alle Bereiche als Kacheln, darunter die neuesten Ergebnisse,
              die nach oben weich auslaufen.</li>
            <li><b style="color:#fff">„Ideen“ zum Anklicken</b> – öffnet ein Farbmenü mit Farbkreis, Ausrichtung,
              Laufen oder Drehen und Tempo. Ein kleines Detail, das Spaß macht.</li>
            <li><b style="color:#fff">Projekte</b> – anheften, ablegen, auflösen; jedes Ergebnis landet zusätzlich
              als Datei in farbigen Ordnern.</li>
          </ul></div></div></section>""")

    # 3 Gestaltung und Tacho
    s.append(f"""<section class="seite">{neu("Gestaltung")}
      <h2>Designentscheidungen</h2>
      <p class="lead">Jede Entscheidung folgt einer Frage: Was braucht man, um mit KI ohne Umwege zu arbeiten?</p>
      <div class="karte" style="margin-bottom:5mm"><img src="{url("oberflaeche", "dock.jpg")}" style="width:100%"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr 0.9fr;gap:6mm">
        <div><h3>Dunkel, ein Akzent</h3><p class="klein">Schwarzer Grund, damit Bilder und Videos leuchten.
          Ein einziges Neongrün für alles, was man drücken soll – der Blick findet sofort den nächsten Schritt.</p></div>
        <div><h3>Farbe je Bereich</h3><p class="klein">Bild pink, Video orange, Code türkis, 3D indigo, Vocals lila,
          Musik gold, Werkstatt rot. Dieselben Farben tragen die Ordner auf dem Rechner – man findet alles wieder.</p></div>
        <div><h3>Eine Warteschlange</h3><p class="klein">16 GB Grafikspeicher reichen nicht für zwei große Modelle.
          Alles reiht sich ein, man darf trotzdem frei zwischen den Bereichen wechseln.</p></div>
        <div class="karte" style="padding:3mm;align-self:start"><img src="{url("oberflaeche", "tacho.png")}" style="width:100%">
          <h3 style="margin-top:2.5mm">Der Tacho</h3><p class="klein">Grafikkarte und Prozessor als Zeigerinstrumente, mit
          Temperatur, Grafik- und Arbeitsspeicher – live, damit man sieht, was der PC gerade leistet.</p></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6mm;margin-top:5mm">
        <div><h3>Deutsch rein, Englisch raus</h3><p class="klein">Ein lokales Sprachmodell übersetzt deutsche Prompts
          automatisch ins Englische, das die Bildmodelle besser verstehen.</p></div>
        <div><h3>Nichts geht verloren</h3><p class="klein">Löschen verschiebt in den Papierkorb, Ergebnisse liegen als
          normale Dateien vor, mit Namen aus dem Prompt statt Zahlenkolonnen.</p></div>
        <div><h3>Bewegung mit Zweck</h3><p class="klein">Ladeanimationen, aufklappende Schubladen, ein Verlauf im Titel –
          dezent, und wer „Bewegung reduzieren“ eingestellt hat, sieht alles still.</p></div>
      </div></section>""")

    # 4–5 Bilder
    for teil, (von, bis) in enumerate(((0, 10), (10, 19))):
        auswahl = BILDER[von:bis]
        kacheln = "".join(bildkachel(*b, hoehe=74 if teil == 0 else 74) for b in auswahl)
        spalten = 5
        s.append(f"""<section class="seite">{neu("Bild")}
          <h2>{"Bilder" if teil == 0 else "Bilder – Fortsetzung"}</h2>
          <p class="lead">{"Vier Bildmodelle, jedes mit eigener Stärke: Krea 2 Turbo für Licht und Film-Look, FLUX.2 Klein "
                           "schnell und vielseitig, Z-Image-Turbo für Hände und Details, SDXL als Klassiker. "
                           "Ein Bild dauert 10 bis 70 Sekunden." if teil == 0 else
                           "Gleicher Prompt, anderes Modell – und was aus einem einzigen Wort oder einem Tippfehler wird."}</p>
          <div class="raster" style="grid-template-columns:repeat({spalten},1fr)">{kacheln}</div></section>""")

    # 6 Videos
    zeilen = ""
    for i, (datei, titel, start, satz) in enumerate(VIDEOS):
        vorlage = f'<img src="{url("videos", f"v{i}_start.jpg")}" style="width:100%;border-radius:2mm">'
        if i == 1:
            vorlage = (f'<div style="display:grid;grid-template-columns:1fr 1fr;gap:1.2mm">{vorlage}'
                       f'<img src="{url("videos", "v1_ende.jpg")}" style="width:100%;height:100%;object-fit:cover;'
                       f'border-radius:2mm"></div>')
        bilder = "".join(f'<img src="{url("videos", f"v{i}_{k}.jpg")}">' for k in range(4))
        zeilen += f"""<div style="display:grid;grid-template-columns:42mm 1fr 58mm;gap:4mm;align-items:center">
          <div>{vorlage}<div class="klein" style="margin-top:1mm">{"Start- und Endbild" if i == 1 else "Startbild"}</div></div>
          <div class="streifen">{bilder}</div>
          <div><h3>{e(titel)}</h3><p class="klein">{e(satz)}</p>
            <a class="klein" style="color:#d1fe17;text-decoration:none" href="file://{e(os.path.join(ERGEBNISSE, "KI-Videos", datei))}">▶ {e(datei)}</a></div></div>"""
    s.append(f"""<section class="seite">{neu("Video")}
      <h2>Videos</h2>
      <p class="lead">Wan 2.2 5B macht aus Text oder einem Bild einen Clip – oder animiert die Verwandlung zwischen zwei
        Bildern. Fünf Sekunden brauchen in 480p etwa 7 Minuten, in 720p etwa 38. Je vier Bilder aus dem Clip:</p>
      <div style="display:grid;gap:6mm">{zeilen}</div></section>""")

    # 7 3D
    with open(m("3d", "info.json"), encoding="utf-8") as fh:
        info = json.load(fh)
    zeilen = ""
    for i, (_, titel) in enumerate(DREIDE):
        d = info[titel]
        bilder = "".join(f'<img src="{url("3d", f"d{i}_{k}.jpg")}">' for k in range(4))
        uv = d.get("uv") or {}
        zeilen += f"""<div style="display:grid;grid-template-columns:34mm 8mm 1fr 52mm;gap:3mm;align-items:center">
          <img src="{url("3d", f"d{i}_foto.jpg")}" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:2mm">
          <span class="pfeil">→</span>
          <div class="streifen knapp">{bilder}</div>
          <div><h3>{e(titel)}</h3><p class="klein">{e(d["rechenzeit"])} s Rechenzeit, {e(f'{d["flaechen"]:,}'.replace(",", "."))}
            Flächen, Qualität „{e(d["qualitaet"])}“.{f' UV-Karte von {uv["vorher"]["inseln"]} auf {uv["nachher"]["inseln"]} Teile aufgeräumt.' if uv else ""}</p></div></div>"""
    s.append(f"""<section class="seite">{neu("3D")}
      <h2>Vom Foto zum 3D-Modell</h2>
      <p class="lead">Links das Foto, rechts das fertige Modell aus der 360°-Drehung: TRELLIS.2 baut in wenigen Minuten
        ein texturiertes 3D-Objekt, Blender rendert es im Studiolicht und öffnet es auf Knopfdruck.</p>
      <div style="display:grid;gap:3.5mm">{zeilen}</div>
      <div style="display:grid;grid-template-columns:34mm 34mm 1fr;gap:4mm;margin-top:4mm;align-items:center">
        <img src="{url("3d", "d0_uv_vorher.jpg")}" style="width:100%;height:30mm;object-fit:cover;border-radius:2mm">
        <img src="{url("3d", "d0_uv_nachher.jpg")}" style="width:100%;height:30mm;object-fit:cover;border-radius:2mm">
        <div><h3>Automatische UV</h3><p class="klein">KI-Modelle liefern Texturkarten aus Hunderten Schnipseln (links),
          mit denen man in Blender kaum arbeiten kann. Ein eigener Ablauf schneidet entlang sinnvoller Kanten und rollt die
          Teile sauber aus (rechts) – so lässt sich das Modell weiterbearbeiten.</p></div></div></section>""")

    # 8 Werkstatt-Ablauf
    schritte = [("foto", "Foto", "Ein Ganzkörperfoto – hier mit Krea 2 erzeugt."),
                ("kleidung", "Kleidung herauslösen", "Jedes Teil einzeln, vorne und hinten (FLUX.2)."),
                ("zuschnitt", "Schnittmuster", "Schnittteile und Zuschnittplan (ChatGarment + GarmentCode)."),
                ("ansicht", "3D-Simulation", "Die Teile werden virtuell genäht und fallen als Stoff auf einen Körper."),
                ("mappe-1", "Schneider-Mappe", "PDF mit Steckbrief, Maßen und A4-Druckbögen.")]
    karten = ""
    for k, (datei, titel, satz) in enumerate(schritte):
        quelle = url("werkstatt", datei + ".jpg")
        karten += (f'<div class="karte" style="display:flex;flex-direction:column"><div style="height:52mm;background:#fff">'
                   f'<img src="{quelle}" style="width:100%;height:100%;object-fit:{"cover" if datei in ("foto", "ansicht") else "contain"}"></div>'
                   f'<div style="padding:3mm"><span class="chip">{k + 1}</span><h3 style="margin-top:1.5mm">{e(titel)}</h3>'
                   f'<p class="klein">{e(satz)}</p></div></div>')
    s.append(f"""<section class="seite">{neu("Fashion-Werkstatt")}
      <h2>Fashion-Werkstatt</h2>
      <p class="lead">Der umfangreichste Bereich: ein Knoten-Editor, in dem Bausteine nacheinander laufen. Aus einem
        einzigen Foto entstehen Stoff-Steckbrief, Schnittmuster, eine physikalisch simulierte 3D-Kleidung und eine
        druckfertige Mappe für die Schneiderei.</p>
      <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:3.5mm">{karten}</div>
      <div style="display:grid;grid-template-columns:1.3fr 1fr;gap:5mm;margin-top:5mm;align-items:center">
        <div class="karte" style="height:46mm"><img src="{url("oberflaeche", "werkstatt.jpg")}" style="width:100%;height:100%;object-fit:cover;object-position:top"></div>
        <p class="klein" style="font-size:8.6pt">So sieht der Ablauf im Studio aus: Bausteine links, Verbindungen in der
          Mitte, jeder Baustein zeigt sein Ergebnis und lässt sich einzeln starten, anhalten und fortsetzen. Ein Stoff-
          Steckbrief beschreibt Material, Gewicht, Dehnbarkeit und Farbe – geschrieben von Gemma 4, das Bilder lesen
          kann.</p></div></section>""")

    # 9 Werkstatt 3D, UV, Schnitt
    with open(m("werkstatt", "pruefbericht.txt"), encoding="utf-8") as fh:
        bericht = [z.strip() for z in fh if z.strip()][:6]
    dreh = "".join(f'<img src="{url("werkstatt", f"dreh_{k}.jpg")}">' for k in range(4))
    mappe = "".join(f'<img src="{url("werkstatt", f"mappe-{k}.jpg")}" style="width:100%;border-radius:1.5mm">'
                    for k in range(1, 7) if os.path.exists(m("werkstatt", f"mappe-{k}.jpg")))
    s.append(f"""<section class="seite">{neu("Fashion-Werkstatt")}
      <h2>3D-Kleidung, UV und Schnitt</h2>
      <div style="display:grid;grid-template-columns:1.25fr 1fr;gap:6mm">
        <div>
          <h3>360°-Drehung</h3><div class="streifen">{dreh}</div>
          <p class="klein" style="margin-top:1.5mm">Mehrlagig simuliert: die Hose zuerst, der Hoodie fällt darüber.
            Gerendert in Blender mit Studiolicht, als Video in einem Durchgang.</p>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:3mm;margin-top:4mm">
            <div><img src="{url("werkstatt", "nah.jpg")}" style="width:100%;border-radius:2mm">
              <p class="klein" style="margin-top:1mm">Nahaufnahme: Stofffalten und Nähte</p></div>
            <div><img src="{url("werkstatt", "uv_hoodie.jpg")}" style="width:100%;border-radius:2mm;background:#fff">
              <p class="klein" style="margin-top:1mm">UV-Mesh Hoodie: die Schnittteile als Texturkarte</p></div>
            <div><img src="{url("werkstatt", "uv_hose.jpg")}" style="width:100%;border-radius:2mm;background:#fff">
              <p class="klein" style="margin-top:1mm">UV-Mesh Hose</p></div></div>
        </div>
        <div>
          <h3>Zuschnittplan</h3>
          <img src="{url("werkstatt", "zuschnitt.jpg")}" style="width:100%;border-radius:2mm;background:#fff;max-height:62mm;object-fit:contain">
          <h3 style="margin-top:4mm">Die Schneider-Mappe</h3>
          <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:1.5mm">{mappe}</div>
          <h3 style="margin-top:4mm">Prüfbericht der Simulation</h3>
          <p class="klein" style="font-family:'IBM Plex Mono',monospace;font-size:6.8pt">{"<br>".join(e(z) for z in bericht)}</p>
        </div></div></section>""")

    # 10 Anprobe
    video = "".join(f'<img src="{url("anprobe", f"video_{k}.jpg")}" style="width:100%;height:44mm;object-fit:cover;object-position:center 12%;border-radius:2mm">' for k in range(3))
    s.append(f"""<section class="seite">{neu("Fashion-Werkstatt")}
      <h2>Webshop → Anprobe</h2>
      <p class="lead">Der zweite Ablauf: ein Kleidungsstück aus dem Webshop an einer echten Person zeigen, in eine neue
        Szene setzen und daraus einen kurzen Werbeclip machen.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr 6mm 1.15fr 1.15fr;gap:3.5mm;align-items:center">
        <div><img src="{url("anprobe", "person.jpg")}" style="width:100%;height:68mm;object-fit:cover;border-radius:2mm"><p class="klein" style="margin-top:1mm">Foto der Person</p></div>
        <div><img src="{url("anprobe", "teil.jpg")}" style="width:100%;height:68mm;object-fit:contain;border-radius:2mm;background:#fff"><p class="klein" style="margin-top:1mm">Teil aus dem Webshop</p></div>
        <span class="pfeil">→</span>
        <div><img src="{url("anprobe", "anprobe.jpg")}" style="width:100%;height:68mm;object-fit:cover;border-radius:2mm"><p class="klein" style="margin-top:1mm">Anprobe: Person trägt das Teil</p></div>
        <div><img src="{url("anprobe", "szene.jpg")}" style="width:100%;height:68mm;object-fit:cover;border-radius:2mm"><p class="klein" style="margin-top:1mm">Werbe-Szene: Pariser Café am Morgen</p></div>
      </div>
      <h3 style="margin-top:5mm">Der Werbeclip</h3>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:3mm">{video}</div></section>""")

    # 11 Vocals
    zeilen = ""
    for i, (datei, modell, stimme, text) in enumerate(VOCALS):
        with open(m("vocals", f"w{i}.txt")) as fh:
            sek = fh.read().replace(".", ",")
        zeilen += f"""<div class="karte" style="padding:4mm 5mm;display:grid;grid-template-columns:62mm 1fr;gap:5mm;align-items:center">
          <div><span class="chip lime">{e(modell)}</span><h3 style="margin-top:2mm">„{e(text)}“</h3>
            <p class="klein">Stimme: {e(stimme)} · {sek} s</p></div>
          <img src="{url("vocals", f"w{i}.png")}" style="width:100%;height:20mm;object-fit:fill"></div>"""
    s.append(f"""<section class="seite">{neu("Vocals")}
      <h2>Vocals</h2>
      <p class="lead">Text zu Sprache, komplett lokal: Eine Stimme lässt sich in Worten beschreiben („tief, warm, um die
        50“), aus einer kurzen Aufnahme klonen oder aus 23 Sprachen wählen. Dazu Audio zu Text mit Untertiteln.</p>
      <div style="display:grid;grid-template-columns:2.1fr 1fr;gap:6mm">
        <div style="display:grid;gap:3.5mm">{zeilen}</div>
        <div>
          <div class="karte"><img src="{url("oberflaeche", "vocals.jpg")}" style="width:100%"></div>
          <ul class="punkte klein" style="margin-top:4mm;font-size:8.4pt;color:#b9b9c0">
            <li><b style="color:#fff">Stimme beschreiben</b> mit Qwen3-TTS VoiceDesign</li>
            <li><b style="color:#fff">23 Sprachen</b> mit Chatterbox Multilingual V3 – 3,0 statt 10,5 s für denselben Satz</li>
            <li><b style="color:#fff">Stimme klonen</b> aus einer kurzen Probe, mit Stimmarchiv</li>
            <li><b style="color:#fff">Audio zu Text</b>: 56,6 Minuten Aufnahme in 9,2 Minuten erkannt</li>
          </ul></div></div></section>""")

    # 12 Zahlen
    zeilen_code = code_zeilen()
    werte = [("8", "Bereiche im Studio"), ("47", "lokale KI-Modelle"), (f"{zeilen_code // 1000}.000+", "Zeilen eigener Code"),
             ("0 €", "laufende Kosten"), ("13/13", "Funktionstest grün (v1.0)"), ("16 GB", "Grafikspeicher genügen")]
    farben = ("#ff5cb0", "#ff8a2a", "#d1fe17")
    kacheln = "".join(f'<div class="karte" style="padding:5mm"><div class="zahl" style="color:{farben[k % 3]}">{e(z)}</div>'
                      f'<div class="klein" style="margin-top:1.5mm">{e(t)}</div></div>' for k, (z, t) in enumerate(werte))
    s.append(f"""<section class="seite">{neu("Ergebnis")}
      <h2>Was dahinter steckt</h2>
      <p class="lead">Next.js-Oberfläche, eine eigene Python-Brücke mit gemeinsamer Warteschlange, darunter ComfyUI,
        Ollama, Blender und eigene Umgebungen für Schnittmuster, Stoffsimulation, Stimmen und Musik – alles auf
        127.0.0.1, nichts verlässt den Rechner.</p>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4mm">{kacheln}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6mm;margin-top:7mm">
        <div><h3>Gebaut im Tandem mit KI</h3><p class="klein" style="font-size:8.6pt">Ziele, Abläufe und Gestaltung habe
          ich vorgegeben und jede Funktion selbst im Browser getestet; der KI-Programmierassistent Claude Code hat
          recherchiert, programmiert und Ursachen gesucht. Gelernt habe ich vor allem, eine KI wie ein Entwicklungsteam
          zu führen: präzise Anforderungen, kritische Prüfung, Gegenprobe bei jeder Änderung.</p></div>
        <div><h3>Version 1.0</h3><p class="klein" style="font-size:8.6pt">Am 8. November 2026 als v1.0 gesichert:
          alle bekannten Fehler behoben, Funktionstest über alle Bereiche bestanden, Quellcode in einem privaten
          GitHub-Repository mit Anleitung zum Wiederherstellen auf einem neuen Rechner.</p></div></div></section>""")
    return s


def bauen():
    seiten_html = "\n".join(seiten())
    dokument = (f'<!doctype html><html lang="de"><head><meta charset="utf-8"><title>KI-Studio – Portfolio</title>'
                f'<style>{CSS % {"schrift": SCHRIFT}}</style></head><body>{seiten_html}</body></html>')
    with tempfile.TemporaryDirectory() as tmp:
        quelle = os.path.join(tmp, "portfolio.html")
        with open(quelle, "w", encoding="utf-8") as fh:
            fh.write(dokument)
        shutil.copy(quelle, m("portfolio.html"))
        subprocess.run(["google-chrome", "--headless=new", "--disable-gpu", "--allow-file-access-from-files",
                        "--no-pdf-header-footer", f"--print-to-pdf={ZIEL}", "--virtual-time-budget=8000",
                        f"--user-data-dir={tmp}/chrome", "file://" + quelle],
                       check=True, capture_output=True)
    print(ZIEL)


if __name__ == "__main__":
    if sys.argv[1:] == ["sammeln"]:
        sammeln()
    else:
        bauen()
