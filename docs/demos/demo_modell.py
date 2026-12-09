"""Modell-GIF fürs README (Bereich „Die lokalen KI-Modelle“): eine kurze Geschichte je lokalem Modell.

Szenen (Name für --nur): titel → download → grafik → prompt → rechnen, danach je Modell seine Stärke:
                         FLUX 3 Klein: bearbeiten → weiter → werkzeuge → waende
                         Krea 2 / Z-Image: tafeln → waende      TRELLIS.2: modelle3d
                         Qwen-Image 2.1: transparent → bearbeiten3 → tafeln → waende
                         (Reihenfolge steht in MODELLE[…]["szenen"], ältere Fassungen siehe Leitfaden).
Gestaltung, Regeln und „Neues Modell hinzufügen“: docs/demos/modell-gif-leitfaden.md
Alle Bilder sind echte Ergebnisse aus ComfyUI/output/studio, alle Zeiten echt gemessen.

Ganzes GIF:     python3 -I docs/demos/demo_modell.py flux3 ziel.gif              (macht auch ziel.mp4)
Nur Szenen:     python3 -I docs/demos/demo_modell.py flux3 ziel.gif --nur titel,download
Gezeichnet wird auf dem Prozessor (PIL, ffmpeg) – keine Grafikkarte."""
import math, os, random, subprocess, sys, tempfile
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import demo_gif as dg   # noqa: E402
from demo_gif import (W, H, S, ORANGE, TEXT, GRAU, LIME, RAND, clamp, ease_out, ease_in, ease_back,  # noqa: E402
                      ease_io, mix, font, karte, setze, punkte, umbruch, runde_ecken)
from PIL import Image, ImageDraw, ImageFilter, ImageOps  # noqa: E402

FPS = int(sys.argv[sys.argv.index("--fps") + 1]) if "--fps" in sys.argv else 10
STUDIO = os.path.join(dg.AUSGABE, "studio")
MITTE, CY = W / 2, H / 2 + 2
FELD = (36, 38, 42)              # Eingabefeld im Prompt-Feld
KNOPF = (196, 222, 40)           # GENERATE-Knopf (Lime, etwas gedämpft wie im Studio)
DUNKEL = (19, 20, 22)
BREITE = 1050                    # GIF-Breite: GitHub zeigt das README ohnehin schmaler, spart ~1 MB
# ruhiger Hintergrund ohne Funkeln und Ziehen: sonst ändert sich jedes Bild ganz (GIF 7,9 statt 4,2 MB)
_RUHIG = dg._raster(0)

# Die vier lokalen Bildmodelle im Modell-Menü (Name, VRAM in GB) – aus local-images.ts

MODELLE = {
    "trellis2": dict(
        name="TRELLIS.2", titel="TRELLIS.2",
        unterzeile="Microsoft · macht aus einem Bild ein 3D-Modell · lokal auf deinem PC",
        # KI-Modelle (MODELLE.md): Modell 4B int8 5,3 GB; Werkzeuge = DINOv3 1,2 + Form-VAE 1,1 + Textur-VAE 0,9 GB
        download=[("Modell", 5.3), ("Bildmerkmale", 1.2), ("Form-VAE", 1.1), ("Textur-VAE", 0.9)],
        vram=9,            # gemessen 04.12. (Tischchen, Fein): Spitze 10,4 GB auf der ganzen Karte minus 1,7 GB Desktop
        # Bild zu 3D: statt Tippen wird ein Foto hochgeladen; Ergebnis = Blender-Drehung (360°-Vorschau) aus
        # ComfyUI/output/studio/3d/<id>_drehung.mp4, Zeit = „rechenzeit“ im Eintrag <id>.json (nur TRELLIS.2)
        prompt="",
        foto=("flux2klein_00127_.png", "Marmorbüste"),
        foto_zeile="ein einziges Foto reicht",
        fest=[0],          # Modell ist schon gewählt, die Maus klickt es nicht an
        drehung="2026-11-07_07-35-55",
        bild=(None, 189, 0),
        menues=[("Modell", ["TRELLIS.2", "SAM 3D Body"], 0, "TRELLIS.2"),
                ("Art", ["Bild zu 3D", "Bewegung", "Text zu 3D"], 0, "Bild zu 3D"),
                ("Qualität", ["Schnell", "Fein"], 1, "Schnell")],
        # Schritt 6: alle eigenen 3D-Modelle (id, Tafel-Name, Foto, Qualität) – Zeit aus dem json-Eintrag
        modelle3d=dict(titel="Eigene 3D-Modelle mit TRELLIS.2", gruen="3D-Modelle",
                       liste=[("2026-11-07_07-29-10", "Croissant", "flux2klein_00120_.png"),
                              ("2026-11-07_08-23-10", "Ananas", "flux2klein_00135_.png"),
                              ("2026-11-07_07-35-55", "Büste", "flux2klein_00127_.png"),
                              ("2026-11-07_07-23-25", "Sessel", "flux2klein_00125_.png"),
                              ("2026-11-07_00-27-08", "Kinderschuh", "freigestellt_00002_.png"),
                              ("2026-11-06_16-56-10", "Kaffeetasse", "flux2klein_00048_.png"),
                              ("2026-11-28_08-17-55", "Schreibtisch", "gif:schreibtisch"),
                              ("2026-12-04_02-22-34", "Tischchen", "flux2klein_00687_.png")]),
        szenen=["titel", "download", "grafik", "prompt", "rechnen", "modelle3d"],
    ),
    "flux3": dict(
        name="FLUX 3 Klein", titel="FLUX 3 KLEIN",
        unterzeile="Black Forest Labs · erzeugt und bearbeitet · lokal auf deinem PC",
        # KI-Modelle/Übersicht.txt (02.12.2026): Modell, Text-Encoder (Qwen3-VL 4B), VAE (FLUX.2)
        download=[("Modell", 5.8), ("Text-Encoder", 4.9), ("VAE", 0.3)],
        vram=8,
        # neu gerechnet 02.12.2026 (RepoUI-Chat über die Brücke, ein Auftrag nach dem anderen): flux2klein_00677_.png,
        # 3:4, 4 MP (1792 × 2368), 16 Schritte, 94 s vom Abschicken bis fertig (Modell warm). Gesendet wurde die
        # englische Fassung (die Brücke hatte „Modefoto“ als „Photo mode“ übersetzt).
        prompt="Ganzkörper-Modefoto: junge Frau mit platinblondem Bob und runder oranger Sonnenbrille, kurze weiße "
               "Bomberjacke, schwarze Cargohose, weiße Sneaker, helles Studio",
        bild=("flux2klein_00677_.png", 94, 16),
        # bearbeiten_00059_.png: Bild bearbeiten, 2 MP, mit dem alten Mondbild (00416) als Vorlage für den Hintergrund
        # (Erde oben links), 178 s. Maske: freigestellt_00021_.png (BiRefNet auf 00677) – die Frau bleibt scharf.
        bearbeiten=dict(text="Stell sie auf den Mond – hinter ihr geht die Erde auf.", datei="bearbeiten_00059_.png",
                        sekunden=178, maske="freigestellt_00021_.png", vorlage="flux2klein_00416_.png"),
        # Schritt 7 „Weiter bearbeiten“: (Datei, Befehl, echte Sekunden = Abstand zum Lauf davor, 28.11.2026).
        # Kegel: 00428 statt 00427 – gleicher Befehl direkt danach, nur dort ist die Zeit sauber messbar (41 s).
        # Hendrik 02.12.: drei Plätze. Platz 1 = das Mondbild selbst verwandelt sich (Kleidung tauschen),
        # Platz 2 = aus dem Mondbild eine Papierfigur auf neuem Hintergrund (Stil ändern), Platz 3 = daraus Kegel.
        # (Datei, Befehl, echte Sekunden, Quelle: "mond" oder "vorige").
        weiter_start="Auf den Mond",
        # neu gerechnet 02.12.2026, je 2 MP, Zeit vom Abschicken bis fertig:
        # roter Panda (aus dem Mondbild) 98 s · Papierfigur aus dem Schulheft (aus dem Mondbild) 94 s ·
        # Kegel natürlich im Mondboden + Bowlingkugel mit Licht wie die Erde (ein Auftrag aus dem Mondbild) 94 s
        weiter=[("bearbeiten_00060_.png", "Kleidung tauschen", 98, "mond"),
                ("bearbeiten_00063_.png", "Stil ändern", 94, "mond"),
                ("bearbeiten_00071_.png", "Dinge ersetzen", 94, "mond")],
        # Schritt 8: (Befehl, Foto zum Hochladen, Ergebnis, echte Sekunden = Abstand zum Lauf davor)
        # Fashion: 28.11. 17:54:23 → 17:55:15 (52 s, inkl. Modellwechsel von Krea); Charakter: 30.11. 01:16:25 → 01:17:07
        werkzeuge8=[("Fashion-Sheet", "krea2_00259_.png", "fashion_00001_.png", 52),
                    ("Charakter-Sheet", "krea2_00295_.png", "charakter_00005_.png", 42)],
        # Schritt 4: was im Prompt-Feld gewählt wird (Werte wie im Studio, local-images.ts)
        menues=[("Modell", ["FLUX 3 Klein", "Krea 2 Turbo", "Z-Image-Turbo"], 0, "Modell wählen"),
                ("Sprache", ["DE", "EN"], 0, "EN"),
                ("Format", ["1:1", "4:3", "3:4", "16:9", "9:16"], 2, "1:1"),
                ("Qualität", ["1 MP", "2 MP", "4 MP"], 2, "1 MP")],
        # Hendrik 04.12.: am Ende wie bei Krea alle eigenen Favoriten als Bilderwand (Auswahlseite, ohne das Startbild)
        waende_eigen=dict(waende="modelle/flux3-waende.json", waende_titel="Eigene Ergebnisse mit FLUX 3 Klein",
                          waende_gruen="Eigene Ergebnisse"),
        szenen=["titel", "download", "grafik", "prompt", "rechnen", "bearbeiten", "weiter", "werkzeuge", "waende"],
    ),
    "krea2": dict(
        name="Krea 2 Turbo", titel="KREA 2 TURBO",
        unterzeile="Krea · Fotos, die echt aussehen · lokal auf deinem PC",   # Hendrik 03.12.
        # KI-Modelle/Übersicht.txt: Modell 13,1 GB, Qwen3-VL 4B Text-Encoder (für Krea 2) 5,2 GB, Qwen-Image VAE 0,3 GB
        download=[("Modell", 13.1), ("Text-Encoder", 5.2), ("VAE", 0.3)],
        vram=13,
        # Startbild (Hendrik 03.12.: Surferin statt Modefoto); 3:4, 2 MP (höchste Stufe im Studio), 8 Schritte.
        # Gesendet wurde die englische Fassung (_uebersetzen: false), siehe Studio-Verlauf.
        prompt="Junge Surferin in einer brechenden Welle zur goldenen Stunde, die tiefe Sonne scheint durch das "
               "türkise Wasser, Gischt und Tropfen leuchten, Wasser auf der Haut, Actionfoto",
        # gerechnet 03.12.2026 über die Brücke (je ein Auftrag, Modell warm, Zeit vom Abschicken bis fertig)
        bild=("krea2_00542_.png", 118, 8),
        # Krea kann nicht nach Anweisung bearbeiten → statt Schritt 6–8: drei echte Bilder zu seinen Stärken
        # (Datei, Beschriftung, echte Sekunden) – Hendrik 03.12.: Vitiligo, Tänzerin, Ramen
        staerken_titel="Fotorealismus mit Krea 2 Turbo",   # Hendrik 03.12.
        staerken_gruen="Fotorealismus",                     # dieses Wort grün mit Funkeln (Hendrik 03.12.)
        staerken=[("krea2_00545_.png", "Haut & Porträt", 105),
                  ("krea2_00543_.png", "Licht & Raum", 104),
                  ("krea2_00558_.png", "Essen", 108)],     # Hendrik 03.12.: Pfannkuchen statt Ramen (Pho folgt im Bereich)
        menues=[("Modell", ["Krea 2 Turbo", "FLUX 3 Klein", "Z-Image-Turbo"], 0, "Modell wählen"),
                ("Sprache", ["DE", "EN"], 0, "EN"),
                ("Format", ["1:1", "4:3", "3:4", "16:9", "9:16"], 2, "1:1"),
                ("Qualität", ["1 MP", "2 MP"], 1, "1 MP")],
        # danach in jeden Bereich hinein (Licht & Raum, Essen, Menschen – Menschen kennt man schon von der Surferin):
        # je drei echte Krea-Bilder (alle 2 MP, 3:4, Zeit mit geladenem Modell); erster Bereich behält sein Übersichtsbild
        bereiche=[dict(titel="Fotorealistisches Licht & Raum", gruen="Licht & Raum", anker=1, anker_text="Lichtstrahlen",
                       mehr=[("krea2_00556_.png", "Architektur", 146), ("krea2_00544_.png", "Landschaft", 120)]),
                  # ab hier drei neue Bilder, kein Übersichtsbild noch einmal (Hendrik 03.12.); Pho und Torte sind
                  # 4:3 / 1 MP vom 1.12. (Hendriks Wahl) – Zeit mit gleichem Seed nachgemessen, Querformat mittig beschnitten
                  dict(titel="Fotorealistisches Essen", gruen="Essen", anker=2, anker_text="Dunkel & Dampf",
                       mehr=[("krea2_00531_.png", "Warm & dampfend", 60), ("krea2_00557_.png", "Grillfeuer", 96),
                             ("krea2_00499_.png", "Hell & Frisch", 58)]),
                  dict(titel="Fotorealistische Haut & Porträt", gruen="Haut & Porträt", anker=0, anker_text="Fensterlicht",
                       mehr=[("krea2_00560_.png", "Regen", 97), ("krea2_00555_.png", "Festival", 121),
                             ("krea2_00540_.png", "Alter", 119)])],
        # Hendrik 04.12.: die README-Fassung („Alles mit …“ als Tafeln, dann die Wände mit allen eigenen Bildern).
        # Die Fotorealismus-Fassung bleibt im Skript: --nur titel,download,grafik,prompt,rechnen,staerken,bereiche
        szenen=["titel", "download", "grafik", "prompt", "rechnen", "tafeln", "waende"],
        # Fassung „Rattern“ (Hendrik 03.12. abends, --nur …,ratter,mehr): statt je einem Bild rattern viele echte
        # Krea-Bilder aus Hendriks README-Auswahl durch, 3 Bilder/s, die Uhr zählt bis zum Durchschnitt (Ø) hoch.
        # (Datei, echte Sekunden): Benchmark-Läufe vom 30.11./1.12. (1 MP, Dauerlauf-Liste) + die 2-MP-Bilder vom 3.12.
        # Ø = Mittel genau dieser Bilder. Das letzte Bild jeder Liste ist das, auf dem die Übersicht stehen bleibt.
        ratter=dict(
            themen={
                "Haut & Porträt": [("krea2_00528_.png", 55), ("krea2_00510_.png", 70), ("krea2_00494_.png", 65),
                                   ("krea2_00478_.png", 50), ("krea2_00424_.png", 91), ("krea2_00407_.png", 45),
                                   ("krea2_00387_.png", 51), ("krea2_00369_.png", 55), ("krea2_00349_.png", 60),
                                   ("krea2_00331_.png", 55), ("krea2_00560_.png", 97), ("krea2_00540_.png", 119),
                                   ("krea2_00559_.png", 95), ("krea2_00545_.png", 105)],
                "Licht & Raum": [("krea2_00530_.png", 65), ("krea2_00527_.png", 65), ("krea2_00509_.png", 55),
                                 ("krea2_00493_.png", 50), ("krea2_00463_.png", 45), ("krea2_00457_.png", 45),
                                 ("krea2_00441_.png", 55), ("krea2_00428_.png", 50), ("krea2_00404_.png", 55),
                                 ("krea2_00385_.png", 55), ("krea2_00330_.png", 50), ("krea2_00368_.png", 55),
                                 ("krea2_00423_.png", 66), ("krea2_00482_.png", 50), ("krea2_00556_.png", 146),
                                 ("krea2_00544_.png", 120), ("krea2_00543_.png", 104)],
                "Essen": [("krea2_00531_.png", 65), ("krea2_00517_.png", 60), ("krea2_00499_.png", 65),
                          ("krea2_00483_.png", 45), ("krea2_00430_.png", 50), ("krea2_00414_.png", 45),
                          ("krea2_00395_.png", 50), ("krea2_00355_.png", 119), ("krea2_00335_.png", 55),
                          ("krea2_00374_.png", 60), ("krea2_00448_.png", 45), ("krea2_00465_.png", 45),
                          ("krea2_00557_.png", 96), ("krea2_00558_.png", 108)],
            },
            uebersicht=["Haut & Porträt", "Licht & Raum", "Essen"],
            mehr=["Licht & Raum", "Essen", "Haut & Porträt"],
        ),
        # Fassung „Alles“ (Hendrik 03.12. nachts, --nur …,vielfalt,wand): eine große Karte, die Bilder wechseln wie
        # eine Anzeigetafel mit vielen kleinen Klappen (2/s), Thema-Schild und echte Sekunden klappen mit;
        # danach baut sich eine Wand aus 30 Bildern auf. Alle aus Hendriks README-Auswahl, Zeiten echt
        # (Benchmark/Showcase-Lauf 30.11./1.12., 1 MP, Dauerlauf-Liste).
        # Fassung „Alle“ (Hendrik 03.12. nachts, --nur …,alle): links eine breite Klapptafel (16 × 9 Felder) zeigt jedes
        # Bild in seinem Format, freie Felder bleiben grau; rechts füllt sich Zeile für Zeile die Wand mit allen
        # Bildern; erst langsam, dann Zeitraffer. Liste: modelle/krea2-alle.json (Datei, Thema, echte Sekunden, Größe).
        alle=dict(titel="Alles mit Krea 2 Turbo", gruen="Alles", datei="modelle/krea2-alle.json"),
        themen=dict(      # Fassung „Themen“ (Hendrik 03.12.): links Thema als Abfahrtstafel, rechts 3 Bilder
            titel="Alles mit Krea 2 Turbo", gruen="Alles",
            liste=[("ESSEN", ["krea2_00557_.png", "krea2_00558_.png", "krea2_00538_.png"]),
                   ("ROBOTERCAFÉ", ["krea2_00418_.png", "krea2_00492_.png", "krea2_00523_.png"]),
                   ("TIERE", ["krea2_00283_.png", "krea2_00381_.png", "krea2_00454_.png"]),
                   ("PORTRÄT", ["krea2_00545_.png", "krea2_00560_.png", "krea2_00540_.png"]),
                   ("BERGE", ["krea2_00544_.png", "krea2_00290_.png", "krea2_00367_.png"]),
                   ("FANTASY", ["krea2_00323_.png", "krea2_00313_.png", "krea2_00446_.png"]),
                   ("MODE", ["krea2_00539_.png", "krea2_00294_.png", "krea2_00262_.png"]),
                   ("SPORT", ["krea2_00542_.png", "krea2_00543_.png", "krea2_00487_.png"])],
            sek={"krea2_00557_.png": 96, "krea2_00558_.png": 108, "krea2_00418_.png": 65, "krea2_00492_.png": 90,
                 "krea2_00523_.png": 75, "krea2_00381_.png": 55, "krea2_00454_.png": 51, "krea2_00545_.png": 105,
                 "krea2_00560_.png": 97, "krea2_00540_.png": 119, "krea2_00544_.png": 120, "krea2_00367_.png": 110,
                 "krea2_00323_.png": 65, "krea2_00446_.png": 55, "krea2_00542_.png": 118, "krea2_00543_.png": 104,
                 "krea2_00487_.png": 55},
        ),
        vielfalt=dict(
            titel="Alles mit Krea 2 Turbo", gruen="Alles",
            # Hendrik 04.12.: seine 14 ★ Themenbilder aus der Auswahlseite (Reihenfolge = seine). Sekunden aus
            # krea_zeiten; 00306 und 00294 ohne Messung -> typischer Krea-Wert bei 1 MP (Median 55 s).
            bilder=[("krea2_00557_.png", "Essen", 96), ("krea2_00379_.png", "Fahrzeuge", 50),
                    ("krea2_00491_.png", "Produkte", 65), ("krea2_00532_.png", "Stadt", 55),
                    ("krea2_00380_.png", "Schrift", 50), ("krea2_00475_.png", "Fantasy", 61),
                    ("krea2_00381_.png", "Tiere", 55), ("krea2_00306_.png", "Natur", 55),
                    ("krea2_00294_.png", "Mode", 55), ("krea2_00533_.png", "Berge", 45),
                    ("krea2_00424_.png", "Porträt", 91), ("krea2_00329_.png", "Weltraum", 55),
                    ("krea2_00556_.png", "Architektur", 146), ("krea2_00542_.png", "Sport", 118)],
            waende="modelle/krea2-waende.json",
            # Hendrik 04.12.: über der Bilderwand eine eigene Überschrift, damit klar ist: alles selbst gerechnet
            waende_titel="Eigene Ergebnisse mit Krea 2 Turbo", waende_gruen="Eigene Ergebnisse",      # Fassung 3b: alle Favoriten als Folge von 30er-Wänden
            wand=["krea2_00366_.png", "krea2_00454_.png", "krea2_00544_.png", "krea2_00494_.png", "krea2_00327_.png",
                  "krea2_00510_.png", "krea2_00463_.png", "krea2_00441_.png", "krea2_00479_.png", "krea2_00487_.png",
                  "krea2_00417_.png", "krea2_00314_.png", "krea2_00351_.png", "krea2_00492_.png", "krea2_00485_.png",
                  "krea2_00556_.png", "krea2_00545_.png", "krea2_00354_.png", "krea2_00352_.png", "krea2_00423_.png",
                  "krea2_00374_.png", "krea2_00326_.png", "krea2_00425_.png", "krea2_00413_.png", "krea2_00529_.png",
                  "krea2_00289_.png", "krea2_00436_.png", "krea2_00419_.png", "krea2_00501_.png", "krea2_00358_.png"],
        ),
    ),
    "zimage": dict(
        name="Z-Image Turbo", titel="Z-IMAGE TURBO",
        unterzeile="Tongyi-MAI (Alibaba) · Fotos und Schrift im Bild · lokal auf deinem PC",
        # KI-Modelle/Übersicht.txt: Modell 12,3 GB, Qwen3 4B Text-Encoder (für Z-Image) 8,0 GB, Z-Image VAE 0,3 GB
        download=[("Modell", 12.3), ("Text-Encoder", 8.0), ("VAE", 0.3)],
        # gemessen 04.12. (33 Läufe über die Brücke): Spitze 11,1–14,5 GB auf der ganzen Karte, Desktop ~1,3 GB
        vram=13,
        # Startbild (Hendrik 04.12.: Schrift im Bild, Z-Images Stärke): 3:4, 2 MP, 8 Schritte, Seed 20261204,
        # gesendet wurde die englische Fassung (_uebersetzen: false); 55 s vom Abschicken bis fertig (Modell warm)
        prompt="Gemütliches Eckcafé an einer regennassen Straße zur blauen Stunde, über der Tür ein handbemaltes "
               "Holzschild mit dem Text „KLEINE PAUSE“, warmes Licht aus den Fenstern, Spiegelungen auf dem Pflaster",
        bild=("zimage_00288_.png", 55, 8),
        menues=[("Modell", ["Z-Image Turbo", "FLUX 3 Klein", "Krea 2 Turbo"], 0, "Modell wählen"),
                ("Sprache", ["DE", "EN"], 0, "EN"),
                ("Format", ["1:1", "4:3", "3:4", "16:9", "9:16"], 2, "1:1"),
                ("Qualität", ["1 MP", "2 MP"], 1, "1 MP")],
        # Hendriks 14 Themenbilder (Auswahlseite, seine Reihenfolge); Sekunden = gleicher Prompt + Seed am 04.12.
        # noch einmal über die Brücke gerechnet (Abschicken bis fertig, Modell warm)
        vielfalt=dict(
            titel="Alles mit Z-Image Turbo", gruen="Alles",
            bilder=[
                    ("zimage_00228_.png", "Tiere", 60),
                    ("zimage_00067_.png", "Essen", 56),
                    ("zimage_00200_.png", "Produkte", 30),
                    ("zimage_00223_.png", "Stadt", 56),
                    ("zimage_00161_.png", "Fahrzeuge", 30),
                    ("zimage_00249_.png", "Natur", 24),
                    ("zimage_00243_.png", "Mode", 24),
                    ("zimage_00167_.png", "Architektur", 26),
                    ("zimage_00203_.png", "Porträt", 24),
                    ("zimage_00130_.png", "Schrift", 26),
                    ("zimage_00247_.png", "Weltraum", 26),
                    ("zimage_00086_.png", "Alter", 29),
                    ("zimage_00071_.png", "Makro", 28),
                    ("zimage_00070_.png", "Sport", 34)],
            waende="modelle/zimage-waende.json",
            waende_titel="Eigene Ergebnisse mit Z-Image Turbo", waende_gruen="Eigene Ergebnisse",
            wand=["zimage_00108_.png", "zimage_00155_.png", "zimage_00207_.png", "zimage_00058_.png", "zimage_00157_.png", "zimage_00109_.png", "zimage_00255_.png", "zimage_00140_.png", "zimage_00065_.png", "zimage_00098_.png", "zimage_00153_.png", "zimage_00074_.png", "zimage_00129_.png", "zimage_00107_.png", "zimage_00253_.png", "zimage_00133_.png", "zimage_00199_.png", "zimage_00219_.png", "zimage_00231_.png", "zimage_00092_.png", "zimage_00208_.png", "zimage_00043_.png", "zimage_00111_.png", "zimage_00251_.png", "zimage_00176_.png", "zimage_00189_.png", "zimage_00193_.png", "zimage_00100_.png", "zimage_00188_.png", "zimage_00075_.png"],
        ),
        szenen=["titel", "download", "grafik", "prompt", "rechnen", "tafeln", "waende"],
    ),
    "qwen21": dict(
        name="Qwen-Image 2.1 Turbo", titel="QWEN-IMAGE 2.1 TURBO",
        unterzeile="Qwen (Alibaba) · transparente Bilder und Bearbeiten · lokal auf deinem PC",
        # KI-Modelle/Übersicht.txt: Modell 7,3 GB (int8), Qwen3-VL 8B Text-Encoder 9,4 GB, VAE 0,7 GB
        download=[("Modell", 7.3), ("Text-Encoder", 9.4), ("VAE", 0.7)],
        # gemessen 04.12. (19 Läufe über die Brücke, bis 2 MP): Spitze 15,0 GB auf der ganzen Karte, Desktop ~1,4 GB
        vram=14,
        # Startbild (Hendrik 09.12.): der Astronaut, der in Schritt 6e auf dem Mond landet. Schalter „Transparent“, 3:4,
        # 1 MP, Seed 20261204, Prompt genau so gesendet (die Brücke übersetzt Qwen-Bilder nicht); 33 s (warm, 09.12.).
        prompt="Ein Astronaut in einem schlichten weißen Raumanzug ohne Aufnäher, mit Helm und goldenem Visier, steht "
               "aufrecht rechts neben einer Fahnenstange mit einer schlichten hellgrünen Fahne, hält die Stange mit einer "
               "Hand und hält die andere Hand grüßend an den Helm, ganze Figur, von der Seite leicht schräg",
        bild=("qwenimage21_00208_.png", 33, 8),
        menues=[("Modell", ["Qwen-Image 2.1 Turbo", "FLUX 3 Klein", "Z-Image Turbo"], 0, "Modell wählen"),
                # Format ohne eigene Pille, sonst verdeckt GENERATE „Transparent“
                ("Qualität", ["1 MP", "2 MP"], 0, "1 MP"),
                ("Transparent", ["Normal", "Transparent"], 1, "Normal")],
        # Schritt 6e (Hendrik 09.12.): Film-Einstellungen aus Ebenen, alles nur Qwen (kein Studio-Werkzeug). Hintergrund
        # normal, Ebenen transparent, 1 MP, Seed 20261204, echte Zeiten vom Abschicken bis fertig (09.12., Brücke, warm).
        # Ebene: (Datei, Name, Sekunden, (Mitte x, Unterkante y, Höhe – Anteile des Filmbilds[, Helligkeit[, Farbe]]))
        # vorlage = Foto vorher (Hochformat, im Filmbild mittig); tausch = neuer Hintergrund, wenn die Ebenen drin sind.
        # Qwen kann fertige Fotos nicht freistellen und zog dem Mann keinen Raumanzug an (5 Versuche, 09.12.): darum malt
        # Qwen den Astronauten in derselben Pose neu, und das Kind entsteht gleich transparent.
        ebenen=dict(
            titel="Transparent mit Qwen-Image 2.1 Turbo", gruen="Transparent",
            shots=[dict(name="Mondlandung im Vorgarten", vorlage=("qwenimage21_00195_.png", "Foto · normal", 28),
                        grund=("qwenimage21_00197_.png", 34),
                        ebenen=[("qwenimage21_00208_.png", "Astronaut", 33, (.52, .95, .80))]),
                   dict(name="Film noir: Gasse bei Nacht", grund=("qwenimage21_00184_.png", 31),
                        ebenen=[("qwenimage21_00160_.png", "Dampf", 28, (.33, .99, .72)),
                                ("qwenimage21_00185_.png", "Detektiv", 28, (.60, .98, .62))]),
                   dict(name="Seifenblasen: vom Parkplatz ins Kornfeld", grund=("qwenimage21_00210_.png", 34),
                        ebenen=[("qwenimage21_00209_.png", "Kind mit Blasen", 39, (.5, 1.0, .92))],
                        tausch=("qwenimage21_00199_.png", "Kornfeld", 33)),
                   dict(name="Strand bei Sonnenuntergang", grund=("qwenimage21_00200_.png", 32),
                        ebenen=[("qwenimage21_00211_.png", "Möwen", 28, (.56, .56, .40)),
                                ("qwenimage21_00201_.png", "Muscheln", 33, (.30, 1.0, .30, .62, (1.08, .86, .72)))])]),
        bearbeiten3=dict(
            titel="Bearbeiten mit Qwen-Image 2.1 Turbo", gruen="Bearbeiten",
            liste=[("krea2_00556_.png", "bearbeiten_00073_.png", "Mach Nacht daraus", 92),
                   # Hendrik 09.12.: Frau statt Drache (Porträt Qwen 1 MP, Mütze 91 s vom Abschicken bis fertig)
                   ("qwenimage21_00206_.png", "bearbeiten_00077_.png", "Rote Mütze auf", 91),
                   ("qwenimage21_00049_.png", "bearbeiten_00075_.png", "Text: MORGENROT", 90)]),
        # Hendriks 10 Themenbilder (Auswahlseite, seine Reihenfolge); Sekunden = gleicher Prompt + Seed am 04.12.
        vielfalt=dict(
            titel="Alles mit Qwen-Image 2.1 Turbo", gruen="Alles",
            bilder=[("qwenimage21_00020_.png", "Tiere", 34),
                    ("qwenimage21_00066_.png", "Essen", 30),
                    ("qwenimage21_00101_.png", "Produkte", 31),
                    ("qwenimage21_00049_.png", "Schrift", 30),
                    ("qwenimage21_00072_.png", "Nacht", 31),
                    ("qwenimage21_00093_.png", "Porträt", 28),
                    ("qwenimage21_00115_.png", "Architektur", 32),
                    ("qwenimage21_00006_.png", "Poster", 32),
                    ("qwenimage21_00108_.png", "Hände", 30),
                    ("qwenimage21_00117_.png", "Skizze", 30)],
            waende="modelle/qwenimage21-waende.json",
            waende_titel="Eigene Ergebnisse mit Qwen-Image 2.1 Turbo", waende_gruen="Eigene Ergebnisse"),
        szenen=["titel", "download", "grafik", "prompt", "rechnen", "ebenen", "bearbeiten3", "tafeln", "waende"],
    ),
}
KEY = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] in MODELLE else "flux3"
M = MODELLE[KEY]


def gb(x):
    return f"{x:.1f}".replace(".", ",")


def schicht(bild, alpha, zeichnen):
    """Zeichnet auf eine eigene Ebene und blendet sie mit alpha ein (ImageDraw überschreibt sonst nur)"""
    if alpha <= 0.01:
        return
    ebene = Image.new("RGBA", bild.size, (0, 0, 0, 0))
    zeichnen(ebene)
    ebene.putalpha(ebene.getchannel("A").point(lambda v: int(v * alpha)))
    bild.alpha_composite(ebene)


SCHACH = ((38, 38, 42), (58, 58, 64))   # Studio-Schachbrett (q-checker: #26262a / #3a3a40)
ALPHA = {}                                # (Datei, hoch) → durchsichtiges Bild in Kachelgröße (Hintergrund tauschen)


def schachbrett(w, h, zelle=None):
    zelle = zelle or max(8, round(max(w, h) / 24))
    yy, xx = np.indices((h, w))
    a = ((xx // zelle + yy // zelle) % 2).astype(bool)
    arr = np.where(a[..., None], np.array(SCHACH[1], np.uint8), np.array(SCHACH[0], np.uint8))
    return Image.fromarray(arr.astype(np.uint8), "RGB")


def auf_grund(rgba, grund):
    """durchsichtiges Bild auf Schachbrett, Farbe (r, g, b) oder Foto (Image) setzen"""
    if isinstance(grund, Image.Image):
        z = min(grund.width / rgba.width, grund.height / rgba.height)
        g = grund.resize((round(grund.width / z + 0.5), round(grund.height / z + 0.5)), Image.LANCZOS)
        x0, y0 = (g.width - rgba.width) // 2, (g.height - rgba.height) // 2
        g = g.crop((x0, y0, x0 + rgba.width, y0 + rgba.height)).convert("RGBA")
    elif grund == "schach":
        g = schachbrett(*rgba.size).convert("RGBA")
    else:
        g = Image.new("RGBA", rgba.size, (*grund, 255))
    g.alpha_composite(rgba)
    return g.convert("RGB")


def laden(datei, rand=900, hoch=False):
    img = Image.open(os.path.join(STUDIO, datei))
    if img.mode in ("RGBA", "LA", "PA") and img.convert("RGBA").getextrema()[3][0] < 200:   # 248–255 = deckend
        # wirklich durchsichtig (Qwen „transparent“): wie im Studio auf dem Schachbrett; in eine Hochkant-Kachel
        # wird nicht beschnitten, sondern durchsichtig aufgefüllt (das Schachbrett geht einfach weiter)
        img = img.convert("RGBA")
        if hoch and img.width / img.height > R7_BB / R7_HOEHE:
            neu = Image.new("RGBA", (img.width, round(img.width * R7_HOEHE / R7_BB)), (0, 0, 0, 0))
            neu.alpha_composite(img, (0, (neu.height - img.height) // 2))
            img = neu
        img.thumbnail((rand, rand), Image.LANCZOS)
        ALPHA[(datei, hoch)] = img
        return auf_grund(img, "schach")
    img = img.convert("RGB")
    if hoch and img.width > img.height:         # Querformat in eine Hochkant-Kachel: mittig auf 3:4 beschneiden
        b = round(img.height * 3 / 4)
        x0 = (img.width - b) // 2
        img = img.crop((x0, 0, x0 + b, img.height))
    img.thumbnail((rand, rand), Image.LANCZOS)
    return img


class Ergebnis:
    """Echtes Bild, das sich aus seinen eigenen Farben aufbaut: erst ganz wenige große Blöcke,
    dann Stufe für Stufe feiner (Blöcke halbieren sich), bis das Bild scharf ist – kein buntes Rauschen (Hendrik)."""
    def __init__(self, datei, hoch=False):
        self.roh = datei.copy() if isinstance(datei, Image.Image) else laden(datei, hoch=hoch)
        w, h = self.roh.size
        self.stufen = []
        n = 2                                  # Start: 2 Blöcke breit (Hochformat 2 × 3, Querformat 3 × 2)
        while n < w / 2:
            self.stufen.append(n); n *= 2
        self.cache = {}

    def mosaik(self, n):
        if n not in self.cache:
            w, h = self.roh.size
            klein = self.roh.resize((n, max(1, round(n * h / w))) if w <= h else (max(1, round(n * w / h)), n), Image.BOX)
            self.cache[n] = klein.resize((w, h), Image.NEAREST)
        return self.cache[n]

    def entrauscht(self, f):
        if f >= 1:
            return self.roh
        return self.mosaik(self.stufen[min(len(self.stufen) - 1, int(clamp(f) * len(self.stufen)))])


# ---------- kleine Zeichen ----------


def grafikkarte(d, x, y, t, tempo, farbe=None):
    """einfache Grafikkarte (ohne Marke): Platine, zwei Lüfter, Kontakte"""
    b, h = 210, 78
    d.rounded_rectangle([x * S, y * S, (x + b) * S, (y + h) * S], radius=10 * S, fill=(42, 45, 50),
                        outline=TEXT, width=int(2.6 * S))
    for i in range(int(b / 12) - 3):   # goldene Kontakte unten
        xx = x + 26 + i * 12
        d.rectangle([xx * S, (y + h + 2) * S, (xx + 7) * S, (y + h + 10) * S], fill=(196, 160, 70))
    for j in range(2):                  # Lüfter
        cx, cy, r = x + 58 + j * 94, y + h / 2, 29
        d.ellipse([(cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S], fill=(30, 32, 36), outline=GRAU,
                  width=int(1.6 * S))
        w0 = luefter_winkel(t, tempo) + j * 40
        col = farbe or mix(GRAU, LIME, clamp(tempo / 3))
        weg = luefter_gps(tempo) / FPS                 # so weit drehen sich die Flügel bis zum nächsten Bild
        for spur in (0.75, 0.5, 0.25, 0.0):            # Bewegungsunschärfe: blasse Spur hinter jedem Flügel
            c_ = mix((30, 32, 36), col, 1 - spur * 0.85) if spur else col
            for k in range(5):
                w = math.radians(w0 - spur * weg + k * 72)
                d.line([cx * S, cy * S, (cx + math.cos(w) * (r - 5)) * S, (cy + math.sin(w) * (r - 5)) * S],
                       fill=c_, width=int(5 * S))
        d.ellipse([(cx - 6) * S, (cy - 6) * S, (cx + 6) * S, (cy + 6) * S], fill=(60, 64, 70))


def balken(d, x, y, b, anteil, farbe=LIME, h=8):
    d.rounded_rectangle([x * S, y * S, (x + b) * S, (y + h) * S], radius=h / 2 * S, fill=(46, 49, 55))
    if anteil > 0.005:
        d.rounded_rectangle([x * S, y * S, (x + max(h, b * clamp(anteil))) * S, (y + h) * S], radius=h / 2 * S,
                            fill=farbe)


class D:   # geladene Bilder (einmal je Lauf)
    bild = bearb = None
    weiter, w8, staerken, bereiche = [], [], [], []


# ---------- 1 Titel ----------
LOGO_PX = 132


class Titel:
    """fertiger Schriftzug einmal im Ganzen (Farbverlauf über alles), die Wörter sind Ausschnitte davon"""
    def __init__(self, text, unterzeile):
        px = LOGO_PX              # lange Namen (Qwen-Image 2.1 Turbo) werden kleiner, damit sie ins Bild passen
        while font(px).getlength(text) / S > W - 160:
            px -= 2
        self.voll = dg.verlauf_text(text, px)
        f = font(px)
        woerter, self.teile, x = text.split(" "), [], 0.0
        start = f.getbbox(text)[0]
        for i, w in enumerate(woerter):
            vor = " ".join(woerter[:i]) + (" " if i else "")
            a = f.getlength(vor) - start if i else 0
            b = f.getlength(vor + w) - start
            self.teile.append((int(a), int(min(self.voll.width, b))))
        self.breite = self.voll.width / S
        # Untertitel: weiß, so groß, dass er genau so breit ist wie der Schriftzug
        px = 10.0
        while font(px + 0.5, "Medium").getlength(unterzeile) / S < self.breite:
            px += 0.5
        fu = font(px, "Medium")
        self.unter = Image.new("RGBA", (int(fu.getlength(unterzeile)) + 2 * S, int(px * 1.4 * S)), (0, 0, 0, 0))
        ImageDraw.Draw(self.unter).text((0, 0), unterzeile, font=fu, fill=TEXT)

    def wort(self, i):
        a, b = self.teile[i]
        return self.voll.crop((a, 0, b, self.voll.height))

    def mitte_von(self, i):   # Mitte von Wort i, gemessen vom linken Rand des fertigen Schriftzugs
        a, b = self.teile[i]
        return (a + b) / 2 / S


TITEL_TAKT = [0.1, 0.5, 0.9]      # wann FLUX, 3, KLEIN erscheinen (Hendrik: noch etwas schneller)
TITEL_DAUER = 1.65   # nach KLEIN kaum stehen lassen, im selben Takt weiter (Hendrik)


def szene_titel(bild, s, t, T):
    raus = ease_in((s - (TITEL_DAUER - 0.3)) / 0.3)
    y_logo, y_unter = CY - 48, CY + 62
    # Untertitel steht von Anfang an
    setze(bild, T.unter, MITTE, y_unter, 1, clamp(s / 0.25) * (1 - raus))
    # Verschiebung der Gruppe: erst FLUX mittig, dann FLUX 3 mittig, dann alles
    links = MITTE - T.breite / 2
    def versatz(n):   # n Wörter sichtbar: Gruppe mittig
        a = T.teile[0][0] / S; b = T.teile[n - 1][1] / S
        return MITTE - (links + (a + b) / 2)
    v = versatz(1)
    for n in range(2, len(T.teile) + 1):
        v += (versatz(n) - versatz(n - 1)) * ease_io((s - TITEL_TAKT[n - 1] + 0.05) / 0.35)
    for i, st in enumerate(TITEL_TAKT[:len(T.teile)]):
        if s < st:
            continue
        cx = links + T.mitte_von(i) + v
        setze(bild, T.wort(i), cx, y_logo + 8 * (1 - ease_out((s - st) / 0.3)), ease_back((s - st) / 0.35),
              clamp((s - st) / 0.15) * (1 - raus))


def grundbild():
    bild = _RUHIG.convert("RGBA")
    d = ImageDraw.Draw(bild)
    d.ellipse([28 * S, 28 * S, 38 * S, 38 * S], fill=LIME)
    d.text((48 * S, 23 * S), "KI-STUDIO", font=font(15, "Bold"), fill=TEXT)
    return bild


NEUE_SZENEN = {"titel": (szene_titel, TITEL_DAUER)}
VORHER = {}             # Szene → Szene direkt davor (in nur() gesetzt)


def nur(szene, ziel):
    """die genannten Szenen (mit Komma getrennt) als GIF + MP4, mit durchgehender Maus"""
    T = Titel(M["titel"], M["unterzeile"])
    if D.bild is None:
        D.bild = Ergebnis(drehung(M["drehung"])[0] if M.get("drehung") else M["bild"][0])
        if M.get("modelle3d"):
            NEUE_SZENEN["modelle3d"] = (szene_modelle3d, m3_dauer())
        global KNOPF_L5
        D.bild_karte_b = int(372 * D.bild.roh.width / D.bild.roh.height) + 28
        KNOPF_L5 = MITTE + D.bild_karte_b / 2 + 44
        if M.get("bearbeiten"):
            D.bearb = Ergebnis(M["bearbeiten"]["datei"])
            D.wechsel = Bearbeitung(D.bild, D.bearb, M["bearbeiten"].get("maske"))
        if M.get("weiter"):
            vorher, D.weiter = D.bearb, []
            for datei, _, _, quelle in M["weiter"]:
                neu_e = Ergebnis(datei)
                D.weiter.append(Bearbeitung(D.bearb if quelle == "mond" else vorher, neu_e))
                vorher = neu_e
            NEUE_SZENEN["weiter"] = (szene_weiter, w7_dauer())
        if M.get("werkzeuge8"):
            D.w8 = [Ergebnis(erg) for _, _, erg, _ in M["werkzeuge8"]]
        if M.get("transparent"):
            D.transparent = [Ergebnis(datei, hoch=True) for datei, _, _ in M["transparent"]["bilder"]]
            NEUE_SZENEN["transparent"] = (szene_transparent, tr_dauer())
        if M.get("ebenen"):
            eb_laden()
            NEUE_SZENEN["ebenen"] = (szene_ebenen, eb_dauer())
        if M.get("bearbeiten3"):
            D.bearbeiten3 = [Bearbeitung(Ergebnis(q, hoch=True), Ergebnis(e, hoch=True))
                             for q, e, _, _ in M["bearbeiten3"]["liste"]]
            NEUE_SZENEN["bearbeiten3"] = (szene_bearbeiten3, b3_dauer())
        if M.get("staerken"):
            D.staerken = [Ergebnis(datei, hoch=True) for datei, _, _ in M["staerken"]]
            NEUE_SZENEN["staerken"] = (szene_staerken, st_dauer())
        if M.get("bereiche"):
            D.bereiche = [[Ergebnis(m[0], hoch=True) for m in b["mehr"]] for b in M["bereiche"]]
            NEUE_SZENEN["bereiche"] = (szene_bereiche, bz_dauer())
        if M.get("alle"):
            NEUE_SZENEN["alle"] = (szene_alle, al_dauer())
        if M.get("themen"):
            NEUE_SZENEN["themen"] = (szene_themen, th_dauer())
        if M.get("vielfalt"):
            NEUE_SZENEN["vielfalt"] = (szene_vielfalt, vf_dauer())
            NEUE_SZENEN["wand"] = (szene_wand, wd_dauer())
            NEUE_SZENEN["tafeln"] = (szene_tafeln, tf_dauer())
            NEUE_SZENEN["waende"] = (szene_waende, wn_dauer())
        if M.get("waende_eigen"):
            NEUE_SZENEN["waende"] = (szene_waende, wn_dauer())
        if M.get("ratter"):
            NEUE_SZENEN["ratter"] = (szene_ratter, rt_uebersicht_dauer())
            NEUE_SZENEN["mehr"] = (szene_mehr, mehr_dauer())
    namen = szene.split(",")
    VORHER.update({n: v for v, n in zip([None] + namen, namen)})
    folge = [NEUE_SZENEN[x] for x in namen]
    gesamt = sum(d for _, d in folge)
    starts, t0 = {}, 0.0
    for name, (_, d) in zip(namen, folge):
        starts[name] = t0; t0 += d
    maus = MausPlan(starts, gesamt)
    luefter_tabelle(namen, folge, starts)
    n = int(FPS * (gesamt + 0.4))
    behalten = sys.argv[sys.argv.index("--bilder") + 1] if "--bilder" in sys.argv else None   # Einzelbilder behalten (Farbtests)
    with tempfile.TemporaryDirectory() as tmp:
        if behalten:
            os.makedirs(behalten, exist_ok=True); tmp = behalten
        for i in range(n):
            s = i / FPS
            bild = grundbild()
            for fn, dauer in folge:
                if s < dauer:
                    fn(bild, s, i / FPS, T)
                    break
                s -= dauer
            maus.zeichne(bild, i / FPS)
            bild.convert("RGB").resize((W, H), Image.LANCZOS).save(os.path.join(tmp, f"f{i:04d}.png"))
        muster = os.path.join(tmp, "f%04d.png")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-vf",
                        f"scale={BREITE}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];"   # 256 Farben: Glitzer/Haut nicht zerstückelt (Hendrik 03.12.)
                        "[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle", "-loop", "0", ziel], check=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", muster, "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", "-crf", "18", os.path.splitext(ziel)[0] + ".mp4"], check=True)
    print(ziel, os.path.getsize(ziel) // 1024, "KB,", n, "Bilder")


# ---------- 2 Download: Ordner, große GB-Zahl mit grünem Balken darin, Ladeleiste ----------
GELB, GELB_D = (240, 190, 70), (205, 150, 45)    # klassischer Ordner


def ordner(b, h, voll=0.0):
    """Ordner-Symbol b×h (logisch), leer; voll leuchtet der Rand grün"""
    k = Image.new("RGBA", (int(b * S), int(h * S)), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    r = 10 * S
    tab = [(0, 0.06 * h), (0.36 * b, 0.06 * h), (0.44 * b, 0.2 * h), (b, 0.2 * h)]
    d.rounded_rectangle([0, 0, 0.42 * b * S, 0.3 * h * S], radius=r, fill=GELB_D)               # Reiter
    d.rounded_rectangle([0, 0.14 * h * S, b * S - 1, h * S - 1], radius=r, fill=GELB_D)         # Rückwand
    d.rounded_rectangle([0, 0.3 * h * S, b * S - 1, h * S - 1], radius=r, fill=GELB,
                        outline=mix(GELB, LIME, voll), width=int((0.01 + 3 * voll) * S) or 1)   # Vorderseite
    d.line([0.08 * b * S, 0.42 * h * S, 0.92 * b * S, 0.42 * h * S], fill=(250, 214, 120), width=int(2 * S))
    return k


def gross_gb(text, anteil, px=92):
    """große weiße GB-Zahl; ein grüner Balken läuft von links nach rechts durch die Buchstaben"""
    f = font(px, "Bold")
    l, o, r, u = f.getbbox(text)
    maske = Image.new("L", (r, u), 0)
    ImageDraw.Draw(maske).text((0, 0), text, font=f, fill=255)
    weiss = Image.new("RGBA", (r, u), TEXT + (0,)); weiss.putalpha(maske)
    if anteil > 0:
        gruen = Image.new("RGBA", (r, u), LIME + (0,))
        m2 = maske.copy()
        ImageDraw.Draw(m2).rectangle([l + int((r - l) * clamp(anteil)), 0, r, u], fill=0)
        gruen.putalpha(m2)
        weiss.alpha_composite(gruen)
    return weiss.crop((0, o, r, u))


def text_bild(text, px, farbe, gewicht="Bold"):
    f = font(px, gewicht)
    l, o, r, u = f.getbbox(text)
    k = Image.new("RGBA", (r, u + int(px * 0.25 * S)), (0, 0, 0, 0))
    ImageDraw.Draw(k).text((0, 0), text, font=f, fill=farbe)
    return k.crop((0, 0, r, k.height))


DL_DAUER = 2.55
NAME_PX = 40          # „FLUX 3 Klein“ / „Werkzeuge“ unter der Zahl (Hendrik: groß, ohne Kleingedrucktes)


def download_plan():
    """(Schriftzug, GB, Start, Ende): erst das Modell, dann die Werkzeuge (Text-Encoder + VAE) – danach geht's weiter"""
    teile = M["download"]
    rest = round(sum(g for _, g in teile[1:]), 1)
    return [(M["name"], teile[0][1], 0.2, 1.05), ("Werkzeuge", rest, 1.3, 2.15)]


def gb_text(g):
    return f"{gb(g).removesuffix(',0')} GB"


def download_lage():
    """Mitte des Ordners, linke Kante des Texts, y der Ladeleiste, rechte Kante – Ordner (170) + Lücke + breitester
    Text stehen zusammen mittig (gemeinsam für Szene 2 und 3)"""
    tb = max([gross_gb(gb_text(g), 0).width / S for _, g, *_ in download_plan()]
             + [text_bild(n, NAME_PX, LIME).width / S for n, *_ in download_plan()])
    links = MITTE - (170 + 24 + tb) / 2
    return links + 85, links + 194, CY + 84, links + 194 + tb


def download_gruppe(bild, nr, f, q, a, dx=0.0, a_text=1.0, ordner_xy=None, ordner_sk=1.0, ordner_a=1.0, voll=0.0):
    ox, tx, by, rechts = download_lage()
    name, g, *_ = download_plan()[nr]
    oxy = ordner_xy or (ox + dx, CY - 20)
    zahl = gross_gb(gb_text(g), f)
    hz = zahl.height / S
    y0 = CY - 80
    setze(bild, zahl, tx + dx + zahl.width / S / 2, y0 + hz / 2 + 10 * (1 - q), 1, a * q * a_text)
    nm = text_bild(name, NAME_PX, LIME)
    setze(bild, nm, tx + dx + nm.width / S / 2, y0 + hz + 36 + 10 * (1 - q), 1, a * q * a_text)
    links = ox - 85
    leiste = Image.new("RGBA", (int((rechts - links) * S), 14 * S), (0, 0, 0, 0))
    balken(ImageDraw.Draw(leiste), 0, 0, rechts - links, f, h=12)
    setze(bild, leiste, (links + rechts) / 2 + dx, by + 24, 1, a * a_text)
    setze(bild, ordner(170, 136, voll=voll), oxy[0], oxy[1], ordner_sk, a * ordner_a)


def szene_download(bild, s, t, T):
    plan = download_plan()
    a = clamp(s / 0.2)
    wechsel = plan[1][2] - 0.15
    nr = 0 if s < wechsel else 1
    _, _, st, en = plan[nr]
    f = ease_io((s - st) / (en - st))
    q = clamp(abs(s - wechsel) / 0.1)         # beim Wechsel kurz weg und wieder da
    # alles poppt am Anfang zusammen auf
    ebene = Image.new("RGBA", bild.size, (0, 0, 0, 0))
    download_gruppe(ebene, nr, f, q, 1.0, voll=ease_out((s - en) / 0.3) if nr == 1 else 0)
    sk = ease_back(s / 0.3)
    if sk < 0.999:
        ebene = ebene.resize((max(1, int(ebene.width * sk)), max(1, int(ebene.height * sk))), Image.LANCZOS)
    setze(bild, ebene, MITTE, H / 2, 1, a)


NEUE_SZENEN["download"] = (szene_download, DL_DAUER)


# ---------- 3 Grafikkarte: Ordner auf die Karte ziehen, Karte leuchtet, VRAM zählt hoch ----------
GPU_B, GPU_H = 420, 376
GPU_DAUER = 3.9
KLAPP_GRUND, KLAPP_FUGE = (40, 43, 48), (19, 20, 22)


def _klapp_kachel(z, b, h, px):
    k = Image.new("RGBA", (int(b * S), int(h * S)), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    d.rounded_rectangle([0, 0, k.width - 1, k.height - 1], radius=7 * S, fill=KLAPP_GRUND)
    f = font(px, "Bold")
    l, o, r, u = f.getbbox(z)
    d.text(((k.width - (r - l)) / 2 - l, (k.height - (u - o)) / 2 - o), z, font=f, fill=TEXT)
    d.rectangle([0, k.height // 2 - S, k.width, k.height // 2 + S], fill=KLAPP_FUGE)
    return k


def klapp_ziffer(alt, neu, p, b=62, h=84, px=64):
    """eine Kachel der Klapptafel: p 0…1 klappt von alt nach neu (obere Klappe fällt, dann die untere)"""
    neu_k = _klapp_kachel(neu, b, h, px)
    if p >= 1 or alt == neu:
        return neu_k
    alt_k = _klapp_kachel(alt, b, h, px)
    m = neu_k.height // 2
    k = Image.new("RGBA", neu_k.size, (0, 0, 0, 0))
    k.paste(neu_k.crop((0, 0, neu_k.width, m)), (0, 0))          # oben schon das Neue
    k.paste(alt_k.crop((0, m, alt_k.width, alt_k.height)), (0, m))  # unten noch das Alte
    if p < 0.5:      # obere Klappe (alt) fällt nach unten zusammen
        hh = max(1, int(m * (1 - 2 * p)))
        klappe = alt_k.crop((0, 0, alt_k.width, m)).resize((alt_k.width, hh))
        k.alpha_composite(klappe, (0, m - hh))
    else:            # untere Klappe (neu) klappt herunter auf
        hh = max(1, int((neu_k.height - m) * (2 * p - 1)))
        klappe = neu_k.crop((0, m, neu_k.width, neu_k.height)).resize((neu_k.width, hh))
        k.alpha_composite(klappe, (0, m))
    return k


def klapp_tafel(alt, neu, p, **mass):
    """mehrere Kacheln nebeneinander (gleich viele Zeichen in alt und neu)"""
    kacheln = [klapp_ziffer(a, n, p, **mass) for a, n in zip(alt, neu)]
    luecke = 5 * S
    k = Image.new("RGBA", (sum(x.width for x in kacheln) + luecke * (len(kacheln) - 1), kacheln[0].height), (0, 0, 0, 0))
    x = 0
    for kk in kacheln:
        k.alpha_composite(kk, (x, 0)); x += kk.width + luecke
    return k


def vram_tafel(f):
    """VRAM zählt auf der Klapptafel bis zum Bedarf: ganze Zahl → eine Kachel, sonst drei (z. B. 9,5)"""
    ziel = M["vram"]
    ganz = float(ziel).is_integer()
    schritte = int(ziel) if ganz else int(round(ziel * 10))
    pos = clamp(f) * schritte
    n = min(schritte, int(pos))
    p = 1.0 if n >= schritte else clamp((pos - n) / 0.6)    # jede Zahl klappt zügig um und bleibt kurz stehen
    def text(i):
        return str(i) if ganz else f"{i // 10},{i % 10}"
    if n >= schritte:
        return klapp_tafel(text(schritte), text(schritte), 1)
    return klapp_tafel(text(n), text(n + 1), p) if p > 0 else klapp_tafel(text(n), text(n), 1)


# Lüfter (Hendrik 04.12.: standen still oder sprangen): Winkel = aufsummierte Drehzahl über die ganze GIF-Zeit,
# nicht Zeit × aktuelle Drehzahl. Sichtbar höchstens ~0,8 Umdrehungen/s, sonst dreht ein Flügel je Bild fast
# genau 72° weiter und das Rad scheint zu stehen (Wagenrad-Effekt). Schneller wirkt es über die Unschärfe-Spur.
LUEFTER_TEMPO = {}     # Szene -> tempo(s); andere Szenen: Leerlauf 0,3
LUEFTER_TAB = None     # (Schritt, aufsummierte Winkel in Grad)


def luefter_gps(tempo):
    schnell = min(0.8, 19.2 * FPS / 360)          # je Bild höchstens ~19° weiter (15 fps: 0,8 U/s, 10 fps: 0,53 U/s)
    return 360 * (0.3 + (schnell - 0.3) * clamp((tempo - 0.3) / 2.7))


def luefter_tabelle(namen, folge, starts):
    global LUEFTER_TAB
    dt = 1 / (FPS * 8)
    ende = sum(d for _, d in folge) + 1.0
    winkel, w, u = [], 0.0, 0.0
    while u < ende:
        winkel.append(w)
        name = next((n for n, (_, d) in zip(namen, folge) if starts[n] <= u < starts[n] + d), None)
        tempo = LUEFTER_TEMPO[name](u - starts[name]) if name in LUEFTER_TEMPO else 0.3
        w += luefter_gps(tempo) * dt
        u += dt
    LUEFTER_TAB = (dt, winkel)


def luefter_winkel(t, tempo):
    if LUEFTER_TAB is None:
        return t * luefter_gps(tempo)
    dt, winkel = LUEFTER_TAB
    return winkel[min(len(winkel) - 1, int(round(t / dt)))]


def gpu_bild(t, tempo, skala=1.5, farbe=None):
    k = Image.new("RGBA", (232 * S, 104 * S), (0, 0, 0, 0))
    grafikkarte(ImageDraw.Draw(k), 10, 6, t, tempo, farbe)
    return k.resize((int(k.width * skala), int(k.height * skala)), Image.LANCZOS)


ROT, GLUT_HELL = (232, 52, 36), (255, 214, 120)


def glut_balken(b, h, t, staerke=1.0):
    """glühender Balken wie Lagerfeuer: dunkelrote Glut, darin wandernde, flackernde Glutpunkte und kurze Funken"""
    bw, bh = int(b * S), int(h * S)
    x = np.linspace(0, 1, bw)
    hitze = np.full(bw, 0.35)
    rng = np.random.default_rng(7)
    for k in range(7):     # Glutnester ziehen langsam hin und her und flackern
        mitte = (rng.random() + 0.06 * math.sin(t * (0.9 + rng.random()) + k * 2.1) + 0.03 * t * (rng.random() - 0.5)) % 1
        breit = 0.04 + 0.05 * rng.random()
        flacker = 0.55 + 0.45 * math.sin(t * (6 + 5 * rng.random()) + k) * math.sin(t * (2.3 + rng.random()) + 1.7 * k)
        hitze += 0.65 * max(0.0, flacker) * np.exp(-((x - mitte) / breit) ** 2)
    funken = np.random.default_rng(int(t * 10) + 99)   # je Bild ein paar kurze Funken
    for _ in range(3):
        hitze += 0.5 * funken.random() * np.exp(-((x - funken.random()) / 0.012) ** 2)
    hitze = np.clip(hitze, 0, 1) * staerke
    farben = np.array([(70, 12, 8), ROT, (255, 120, 40), GLUT_HELL], float)
    stufe = hitze * 3
    i0 = np.clip(stufe.astype(int), 0, 2)
    u = (stufe - i0)[:, None]
    zeile = farben[i0] * (1 - u) + farben[i0 + 1] * u
    img = Image.fromarray(np.repeat(zeile[None, :, :], bh, 0).astype(np.uint8)).convert("RGBA")
    maske = Image.new("L", (bw, bh), 0)
    ImageDraw.Draw(maske).rounded_rectangle([0, 0, bw - 1, bh - 1], radius=bh / 2, fill=255)
    # Milchglas: Glut weich verwischt, darüber eine milchige Schicht und ein feiner Glanzstrich
    img = img.convert("RGB").filter(ImageFilter.GaussianBlur(3 * S))
    img = Image.blend(img, Image.new("RGB", img.size, (236, 226, 222)), 0.22).convert("RGBA")
    ImageDraw.Draw(img).line([bh / 2, bh * 0.28, bw - bh / 2, bh * 0.28], fill=(255, 245, 240), width=max(1, int(1.2 * S)))
    img.putalpha(maske)
    schein = img.filter(ImageFilter.GaussianBlur(5 * S))
    schein.putalpha(schein.getchannel("A").point(lambda v: int(v * 0.6)))
    rand = 8 * S
    k = Image.new("RGBA", (bw + 2 * rand, bh + 2 * rand), (0, 0, 0, 0))
    k.alpha_composite(schein, (rand, rand)); k.alpha_composite(img, (rand, rand))
    return k


def karte_grafik(t, tempo=0.3, glanz=0.0, vram_f=0.0, last=0.0, last_a=0.0, luefter=None, glanz_farbe=LIME):
    """Grafikkarte groß: Name mittig oben, Karte, darunter groß VRAM mit Klapptafel und Leiste.
    last_a 0…1 tauscht die Zeile gegen „LAST“ mit glühendem Balken (beim Rechnen)."""
    k = karte(GPU_B, GPU_H, glanz=glanz, akzent=glanz_farbe)
    d = ImageDraw.Draw(k)
    f = font(32, "Bold")
    d.text(((GPU_B / 2) * S - f.getlength("RX 7800 XT") / 2, 22 * S), "RX 7800 XT", font=f, fill=TEXT)
    g = gpu_bild(t, tempo, farbe=luefter)
    k.alpha_composite(g, (int((GPU_B * S - g.width) / 2), 72 * S))
    a_vram = 1 - clamp(last_a)
    e = Image.new("RGBA", k.size, (0, 0, 0, 0))
    de = ImageDraw.Draw(e)
    de.text((26 * S, 254 * S), "VRAM", font=font(46, "Bold"), fill=TEXT)
    fg = font(46, "Bold")
    gb_b = fg.getlength("GB")
    de.text(((GPU_B - 26) * S - gb_b, 254 * S), "GB", font=fg, fill=TEXT)
    tafel = vram_tafel(vram_f)
    e.alpha_composite(tafel, (int((GPU_B - 26 - 12) * S - gb_b - tafel.width), 240 * S))
    balken(de, 26, 344, GPU_B - 52, vram_f, h=12)
    if a_vram < 1:
        e.putalpha(e.getchannel("A").point(lambda v: int(v * a_vram)))
    k.alpha_composite(e)
    if last_a > 0.01:
        e = Image.new("RGBA", k.size, (0, 0, 0, 0))
        ImageDraw.Draw(e).text((26 * S, 254 * S), "LAST", font=font(46, "Bold"), fill=TEXT)
        gl = glut_balken(GPU_B - 52, 16, t, staerke=0.6 + 0.4 * clamp(last))
        e.alpha_composite(gl, (int(26 * S) - 8 * S, int(342 * S) - 8 * S))
        e.putalpha(e.getchannel("A").point(lambda v: int(v * clamp(last_a))))
        k.alpha_composite(e)
    return k


def leuchten(bild, cx, cy, b, h, staerke, farbe=LIME):
    """grüner Schein um eine Karte (einmal aufleuchten)"""
    if staerke <= 0.01:
        return
    rand = 40
    e = Image.new("RGBA", (int((b + 2 * rand) * S), int((h + 2 * rand) * S)), (0, 0, 0, 0))
    ImageDraw.Draw(e).rounded_rectangle([rand * S, rand * S, (rand + b) * S, (rand + h) * S], radius=22 * S,
                                        outline=farbe + (255,), width=int(16 * S))
    e = e.filter(ImageFilter.GaussianBlur(12 * S))
    setze(bild, e, cx, cy, 1, clamp(staerke))


def maus_gross(bild, x, y, klick=0.0, alpha=1.0, skala=1.5):
    """Mauszeiger (skala-fach), klick 0…1 lässt einen Ring aufgehen"""
    def zeichnen(e):
        d = ImageDraw.Draw(e)
        pts = [(0, 0), (0, 19), (5, 15), (9, 23), (12, 21), (8, 14), (14, 13)]
        d.polygon([((x + a * skala) * S, (y + b * skala) * S) for a, b in pts], fill=TEXT, outline=DUNKEL)
        if 0 < klick < 1:
            r = 8 + 14 * klick
            d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S], outline=LIME + (int(255 * (1 - klick)),),
                      width=int(2.5 * S))
    schicht(bild, alpha, zeichnen)


X_GPU3 = MITTE + 265


def grafik_glanz(s):
    return ease_out((s - 1.5 - 0.1) / 0.25) * (1 - ease_in((s - 3.1) / 0.5))


LUEFTER_TEMPO["grafik"] = lambda s: 0.3 + 2.7 * grafik_glanz(s)


def szene_grafik(bild, s, t, T):
    """Karte bleibt an ihrem Platz: Ordner drauf → leuchtet, Lüfter grün und schnell, VRAM zählt, Leiste läuft voll"""
    ox, tx, *_ = download_lage()
    dx = -265 * ease_io(s / 0.4)                          # Download rückt nach links, Platz für die Karte
    gx = X_GPU3
    o0 = (ox - 265, CY - 20)
    greifen, ablegen, ziel = 0.75, 1.5, (X_GPU3, CY - 40)
    zieh = ease_io((s - 0.85) / (ablegen - 0.85))
    if s < 0.85:
        oxy = (ox + dx, CY - 20)
    else:
        oxy = (o0[0] + (ziel[0] - o0[0]) * zieh, o0[1] + (ziel[1] - o0[1]) * zieh - math.sin(zieh * math.pi) * 40)
    schrumpf = ease_in((s - ablegen) / 0.3)
    a_text = 1 - clamp((s - 0.9) / 0.3)
    download_gruppe(bild, 1, 1.0, 1.0, 1.0, dx=dx, a_text=a_text, ordner_xy=oxy,
                    ordner_sk=(1.06 if greifen < s < ablegen else 1.0) * (1 - 0.9 * schrumpf), ordner_a=1 - schrumpf,
                    voll=1.0)
    # Karte: leuchtet ab dem Ablegen und so lange die Leiste vollläuft, dann klingt es ab
    laden_f = ease_io((s - 1.75) / 1.35)
    glanz = grafik_glanz(s)
    if s > 0.15:
        leuchten(bild, gx, CY, GPU_B, GPU_H, glanz)
        k = karte_grafik(t, tempo=0.3 + 2.7 * glanz, glanz=glanz, vram_f=laden_f)
        setze(bild, k, gx, CY, ease_back((s - 0.15) / 0.35), clamp((s - 0.15) / 0.15))
        if 0.85 <= s < ablegen + 0.3:     # der gezogene Ordner liegt über der Karte
            setze(bild, ordner(170, 136, voll=1.0), oxy[0], oxy[1], 1.06 * (1 - 0.9 * schrumpf), 1 - schrumpf)
    # Maus
    if 0.3 < s < 2.3:
        start = (MITTE + 60, H - 30)
        hin = ease_io((s - 0.3) / 0.45)
        if s < 0.85:
            mx, my = start[0] + (oxy[0] + 20 - start[0]) * hin, start[1] + (oxy[1] + 10 - start[1]) * hin
        elif s < ablegen + 0.05:
            mx, my = oxy[0] + 20, oxy[1] + 10
        else:
            weg = ease_io((s - ablegen - 0.05) / 0.6)
            mx, my = ziel[0] + 20 + 220 * weg, ziel[1] + 10 + 160 * weg


NEUE_SZENEN["grafik"] = (szene_grafik, GPU_DAUER)


# ---------- 4 Prompt-Feld: Prompt tippen, dann Modell, Sprache, Format, Qualität wählen, GENERATE ----------


def passende_px(texte, breite, hoehe, start=96):
    px = start
    while px > 14 and (max(font(px, "Bold").getlength(t) for t in texte) / S > breite or px * 0.75 > hoehe):
        px -= 2
    return px


# Ablauf: (Start Menü, Dauer) je Menü nach dem Tippen
PF_TIPP = (0.55, 1.75)
PF_MENUE = [2.45, 3.5, 4.45, 5.4]     # Maus klickt den Knopf; Menü dauert 0,95 s
PF_GEN = 6.35
PF_DAUER = 7.0
if len(M["menues"]) < len(PF_MENUE):            # z. B. TRELLIS.2 mit drei Menüs: GENERATE kommt früher
    PF_MENUE = PF_MENUE[:len(M["menues"])]
    PF_GEN = PF_MENUE[-1] + 0.95
    PF_DAUER = PF_GEN + 0.65
FOTO_ZIEH = None
if M.get("foto"):     # Hendrik 04.12.: Maus wartet unten rechts, holt das Foto von draußen und zieht es ins Upload-Feld
    FOTO_ZIEH = (1.3, 2.3)
    PF_TIPP = (FOTO_ZIEH[1], 1.0)          # nach dem Ablegen: Ladebalken, dann blendet das Foto ein
    PF_MENUE, _st = [], FOTO_ZIEH[1] + 1.05
    for _nr in range(len(M["menues"])):
        if _nr in M.get("fest", ()):
            PF_MENUE.append(None)          # vorgewählt: kein Klick, kein Menü
        else:
            PF_MENUE.append(_st); _st += 1.0
    PF_GEN = _st - 0.05
    PF_DAUER = PF_GEN + 0.65


def pf_zustand(s):
    """Werte der Knöpfe und welches Menü offen ist (nr, Anteil im Menü) zum Zeitpunkt s"""
    werte = [m[3] for m in M["menues"]]
    offen = None
    for nr, st in enumerate(PF_MENUE):
        if st is None:
            continue
        if s >= st + 0.62:
            werte[nr] = M["menues"][nr][1][M["menues"][nr][2]]
        if st <= s < st + 0.75:
            offen = (nr, s - st)
    return werte, offen


def maus_ort(pkt, s):
    if s <= pkt[0][0]:
        return pkt[0][1:]
    for (t0, x0, y0), (t1, x1, y1) in zip(pkt, pkt[1:]):
        if s <= t1:
            u = ease_io((s - t0) / max(0.01, t1 - t0))
            return x0 + (x1 - x0) * u, y0 + (y1 - y0) * u
    return pkt[-1][1:]


# ---------- 4b Prompt-Feld groß (Hendrik 02.12.): Menüs erscheinen IM Textfeld, GENERATE unten rechts ----------
GPU_SK4 = 0.78                          # Grafikkarte in Schritt 4 (links, kleiner)
PF2_B, PF2_H = 800, round(GPU_H * GPU_SK4)   # Prompt-Feld genauso hoch wie die Karte (Hendrik)
X_PF2 = 1240 - PF2_B / 2 - 10           # rechts neben der Grafikkarte
TA = (16, 16, PF2_B - 16, PF2_H - 70)   # Textfeld (logisch, in der Karte)
PILL_Y = (PF2_H - 56, PF2_H - 14)


def pillen_lage2(werte):
    x, lage = 16, []
    for i, txt in enumerate(werte):
        b = font(20, "Medium").getlength(txt) / S + (64 if i == 0 else 44)
        lage.append((x, x + b)); x += b + 12
    return lage


def menue_inhalt(nr, b, h, hover=None, gewaehlt=None, glanz=0.0):
    """Menü als Inhalt des Textfelds (b×h logisch). Modell: links „Modell wählen“, rechts die Modelle untereinander;
    sonst gleich große Felder mit großen Werten."""
    titel_, werte, _, _ = M["menues"][nr]
    k = Image.new("RGBA", (int(b * S), int(h * S)), FELD + (255,))
    d = ImageDraw.Draw(k)
    if nr == 0:
        links = 250
        f = font(40, "Bold")
        d.text((26 * S, (h / 2 - 48) * S), "Modell", font=f, fill=GRAU)
        d.text((26 * S, (h / 2 + 2) * S), "wählen", font=f, fill=GRAU)
        d.line([links * S, 20 * S, links * S, (h - 20) * S], fill=RAND, width=int(1.5 * S))
        zh = (h - 20) / len(werte)
        for i, w in enumerate(werte):
            y = 10 + i * zh
            an = hover is not None and abs(hover - i) < 0.5
            if an:
                d.rounded_rectangle([(links + 14) * S, (y + 4) * S, (b - 12) * S, (y + zh - 4) * S], radius=12 * S,
                                    fill=(48, 52, 40), outline=LIME, width=int(1.5 * S))
            fz = font(40, "Bold")
            l, o, r, u = fz.getbbox(w)
            farbe = mix(TEXT, LIME, glanz) if gewaehlt == i else (TEXT if an or i == 0 else GRAU)
            d.text(((links + 34) * S, (y + zh / 2) * S - (u - o) / 2 - o), w, font=fz, fill=farbe)
        return k
    n = len(werte); bz = b / n
    px = passende_px(werte, bz * 0.8, h - 40, start=110)
    for i, w in enumerate(werte):
        x0 = bz * i
        an = hover is not None and abs(hover - i) < 0.5
        if an:
            d.rounded_rectangle([(x0 + 6) * S, 10 * S, (x0 + bz - 6) * S, (h - 10) * S], radius=14 * S, fill=(48, 52, 40),
                                outline=LIME, width=int(1.5 * S))
        elif i:
            d.line([x0 * S, 30 * S, x0 * S, (h - 30) * S], fill=RAND, width=int(1.5 * S))
        f = font(px, "Bold")
        l, o, r, u = f.getbbox(w)
        farbe = mix(TEXT, LIME, glanz) if gewaehlt == i else (TEXT if an else mix(GRAU, TEXT, 0.4))
        d.text(((x0 + bz / 2) * S - (r - l) / 2 - l, h / 2 * S - (u - o) / 2 - o), w, font=f, fill=farbe)
    return k


def promptfeld2(text, sichtbar, werte, glanz_pillen=(0, 0, 0, 0), hover_pille=None, gedrueckt=0.0, menue=None):
    """großes Prompt-Feld: oben das Textfeld (großer Text); ein offenes Menü überblendet das Textfeld;
    unten links die Knöpfe Modell · Sprache · Format · Qualität, unten rechts GENERATE in gleicher Höhe.
    menue = (nr, sichtbar 0…1, hover, gewaehlt, glanz)"""
    k = karte(PF2_B, PF2_H)
    d = ImageDraw.Draw(k)
    x0, y0, x1, y1 = TA
    d.rounded_rectangle([x0 * S, y0 * S, x1 * S, y1 * S], radius=14 * S, fill=FELD, outline=RAND, width=int(1.5 * S))
    # der Prompt ist das Wichtigste: so groß wie möglich, aber der ganze Text muss ins Feld passen
    px = 32
    while px > 18 and len(umbruch(text, font(px, "Medium"), x1 - x0 - 44)) * px * 1.4 > (y1 - y0 - 20):
        px -= 1
    f, zh = font(px, "Medium"), px * 1.4
    if M.get("foto"):
        foto_ins_feld(k, sichtbar)
    elif sichtbar <= 0:
        d.text(((x0 + 22) * S, (y0 + 18) * S), "Beschreibe, was entstehen soll …", font=f, fill=GRAU)
    else:
        zeilen = umbruch(text[: int(len(text) * clamp(sichtbar))], f, x1 - x0 - 44)
        for i, z in enumerate(zeilen):
            d.text(((x0 + 22) * S, (y0 + 14 + i * zh) * S), z, font=f, fill=TEXT)
        if sichtbar < 1:
            x = (x0 + 22) * S + f.getlength(zeilen[-1]); y = (y0 + 14 + (len(zeilen) - 1) * zh) * S
            d.rectangle([x + 4 * S, y + 5 * S, x + 7 * S, y + (px + 6) * S], fill=LIME)
    if menue and menue[1] > 0.01:
        nr, auf, hov, gew, gl = menue
        m = menue_inhalt(nr, x1 - x0 - 4, y1 - y0 - 4, hov, gew, gl)
        m.putalpha(m.getchannel("A").point(lambda v: int(v * auf)))
        maske = runde_ecken(m, 12 * S)
        ebene = Image.new("RGBA", m.size, (0, 0, 0, 0)); ebene.paste(m, (0, 0), maske)
        k.alpha_composite(ebene, ((x0 + 2) * S, (y0 + 2) * S))
    py0, py1 = PILL_Y
    for i, ((a, b), txt) in enumerate(zip(pillen_lage2(werte), werte)):
        g = glanz_pillen[i]; hv = hover_pille == i
        d.rounded_rectangle([a * S, py0 * S, b * S, py1 * S], radius=12 * S, fill=mix(FELD, (52, 58, 40), 1 if hv else g),
                            outline=mix(RAND, LIME, max(g, 0.7 if hv else 0)), width=int(1.5 * S))
        tx = a + (40 if i == 0 else 16)
        if i == 0:
            d.rounded_rectangle([(a + 13) * S, (py0 + 12) * S, (a + 32) * S, (py0 + 28) * S], radius=3 * S, outline=TEXT,
                                width=int(1.7 * S))
            d.ellipse([(a + 19) * S, (py0 + 15) * S, (a + 26) * S, (py0 + 22) * S], outline=TEXT, width=int(1.5 * S))
        d.text((tx * S, (py0 + 9) * S), txt, font=font(20, "Medium"), fill=mix(TEXT, LIME, g))
        ax = b - 19
        d.line([(ax - 5) * S, (py0 + 18) * S, ax * S, (py0 + 23) * S, (ax + 5) * S, (py0 + 18) * S], fill=GRAU, width=int(1.7 * S))
    q = math.sin(clamp(gedrueckt) * math.pi); e = 3 * q
    gb0 = PF2_B - 16 - 200
    d.rounded_rectangle([(gb0 + e) * S, (py0 + e) * S, (PF2_B - 16 - e) * S, (py1 - e) * S], radius=12 * S,
                        fill=mix(KNOPF, LIME, q))
    fk = font(21, "Bold")
    d.text(((gb0 + 100) * S - fk.getlength("GENERATE") / 2, (py0 + 9) * S), "GENERATE", font=fk, fill=DUNKEL)
    return k


X_GPU4B = 210


# ---------- 3D (TRELLIS.2): Foto hochladen, Drehung aus Blender ----------
COMFY = os.path.dirname(dg.AUSGABE.rstrip("/"))
DREH_FPS = 24
_3D = {}


def foto_laden(name):
    """Eingabefoto eines 3D-Laufs: aus output/studio oder input; fehlt es dort, linke Hälfte des alten Demo-GIFs"""
    if name not in _3D:
        if name.startswith("gif:"):
            g = Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "3d", name[4:] + ".gif"))
            g.seek(0)
            im = g.convert("RGB").crop((10, 10, 290, 290))
        else:
            pfad = next(p for p in (os.path.join(STUDIO, name), os.path.join(COMFY, "input", name)) if os.path.exists(p))
            im = Image.open(pfad).convert("RGB")
        _3D[name] = im
    return _3D[name]


def drehung(id_):
    """alle Bilder der 360°-Drehung (Blender, 24 Bilder/s) als Liste"""
    if id_ not in _3D:
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run(["ffmpeg", "-loglevel", "error", "-i",
                            os.path.join(STUDIO, "3d", f"{id_}_drehung.mp4"), os.path.join(tmp, "d%03d.png")], check=True)
            _3D[id_] = [Image.open(os.path.join(tmp, f)).convert("RGB") for f in sorted(os.listdir(tmp))]
    return _3D[id_]


def lauf3d(id_):
    import json
    return json.load(open(os.path.join(STUDIO, "3d", f"{id_}.json"), encoding="utf-8"))


def dreh_bild(id_, sek):
    b = drehung(id_)
    return b[int(sek * DREH_FPS) % len(b)]


def foto_ins_feld(k, sichtbar):
    """Upload im Textfeld: Symbol (grün, sobald die Maus da ist) → Ladebalken → Foto blendet ein, daneben der Name"""
    x0, y0, x1, y1 = TA
    b, h = x1 - x0, y1 - y0
    d = ImageDraw.Draw(k)
    leer = 1 - clamp((sichtbar - 0.45) / 0.25)
    if leer > 0.01:
        u = upload_feld(b - 8, h - 8, hover=clamp((sichtbar + 0.2) / 0.2),
                        laden=clamp(sichtbar / 0.45) if sichtbar > 0 else None)
        u.putalpha(u.getchannel("A").point(lambda v: int(v * leer)))
        k.alpha_composite(u, (int((x0 + 4) * S), int((y0 + 4) * S)))
    a = clamp((sichtbar - 0.45) / 0.35)
    if a > 0:
        datei, name = M["foto"]
        fh = h - 24
        im = foto_laden(datei).copy()
        im.thumbnail((int(fh * 1.4 * S), int(fh * S)), Image.LANCZOS)
        im = im.convert("RGBA")
        im.putalpha(runde_ecken(im, 10 * S).point(lambda v: int(v * a)))
        k.alpha_composite(im, (int((x0 + 12) * S), int((y0 + 12) * S)))
        tx = x0 + 12 + im.width / S + 28
        f1, f2 = font(44, "Bold"), font(22, "Medium")
        lage = Image.new("RGBA", k.size, (0, 0, 0, 0))
        dl = ImageDraw.Draw(lage)
        dl.text((tx * S, (y0 + h / 2 - 44) * S), name, font=f1, fill=TEXT)
        dl.text((tx * S, (y0 + h / 2 + 14) * S), M.get("foto_zeile", "Foto · ein Objekt, frei stehend"), font=f2, fill=GRAU)
        lage.putalpha(lage.getchannel("A").point(lambda v: int(v * a)))
        k.alpha_composite(lage)


def ta_absolut():
    """Textfeld in Bildkoordinaten: links, oben, Breite, Höhe (Inhalt des Menüs)"""
    return (X_PF2 - PF2_B / 2 + TA[0] + 2, CY - PF2_H / 2 + TA[1] + 2, TA[2] - TA[0] - 4, TA[3] - TA[1] - 4)


def menue_zellen2(nr):
    """Mittelpunkte der wählbaren Felder im Menü (Bildkoordinaten)"""
    l, o, b, h = ta_absolut()
    werte = M["menues"][nr][1]
    if nr == 0:
        zh = (h - 20) / len(werte)
        return [(l + 250 + 180, o + 10 + zh * (i + 0.5)) for i in range(len(werte))]
    bz = b / len(werte)
    return [(l + bz * (i + 0.5), o + h / 2) for i in range(len(werte))]


def pf_mauspunkte2():
    pkt = [(PF_TIPP[0] + PF_TIPP[1] - 0.2, X_PF2 + 60, CY + PF2_H / 2 + 90)]
    links = X_PF2 - PF2_B / 2
    py = CY - PF2_H / 2 + (PILL_Y[0] + PILL_Y[1]) / 2
    for nr, st in enumerate(PF_MENUE):
        if st is None:
            continue
        werte, _ = pf_zustand(st - 0.01)
        x0, x1 = pillen_lage2(werte)[nr]
        pkt.append((st - 0.05, links + (x0 + x1) / 2, py))
        zx, zy = menue_zellen2(nr)[M["menues"][nr][2]]
        pkt.append((st + 0.45, zx, zy))
        pkt.append((st + 0.55, zx, zy))
    pkt.append((PF_GEN - 0.05, X_PF2 + PF2_B / 2 - 16 - 100, py))
    pkt.append((PF_GEN + 0.6, X_PF2 + PF2_B / 2 - 60, CY + PF2_H / 2 + 80))
    return pkt


def szene_prompt2(bild, s, t, T):
    rueck = ease_io(s / 0.5)
    gx = X_GPU3 + (X_GPU4B - X_GPU3) * rueck
    sk = 1 - (1 - GPU_SK4) * rueck
    setze(bild, karte_grafik(t, vram_f=1.0), gx, CY, sk, 1)
    werte, offen = pf_zustand(s)
    glanz = [0.0 if st is None else math.sin(clamp((s - st - 0.62) / 0.6) * math.pi) for st in PF_MENUE]
    pkt = pf_mauspunkte2()
    mx, my = maus_ort(pkt, s)
    menue, hover_pille = None, None
    if offen:
        nr, u = offen
        hover_pille = nr if u < 0.2 else None
        hov = None
        l, o, b, h = ta_absolut()
        for i, (zx, zy) in enumerate(menue_zellen2(nr)):    # Feld unter der Maus leuchtet
            if nr == 0 and mx > l + 250 and abs(my - zy) < (h - 20) / len(M["menues"][0][1]) / 2:
                hov = i
            if nr > 0 and abs(mx - zx) < b / len(M["menues"][nr][1]) / 2 and o < my < o + h:
                hov = i
        gew = M["menues"][nr][2] if u >= 0.55 else None
        auf = ease_out(u / 0.15) * (1 - ease_in((u - 0.62) / 0.13))
        menue = (nr, auf, hov, gew, ease_out((u - 0.55) / 0.1))
    kp = promptfeld2(M["prompt"], (s - PF_TIPP[0]) / PF_TIPP[1], werte, glanz, hover_pille=hover_pille,
                     gedrueckt=(s - PF_GEN) / 0.3, menue=menue)
    a = clamp((s - 0.3) / 0.2)
    setze(bild, kp, X_PF2, CY, ease_back((s - 0.3) / 0.4), a)
    punkte(bild, gx + GPU_B * sk / 2 + 8, X_PF2 - PF2_B / 2 - 8, CY, a, t, fluss=0.6)
    if FOTO_ZIEH:
        foto_an_maus(bild, s)


ZIEH_VON = (W + 80, H + 70)            # außerhalb des Bildes, unten rechts


def zieh_ziel():
    l_, o_, b_, h_ = ta_absolut()
    return l_ + b_ / 2, o_ + h_ / 2


def zieh_ort(u, a, b):
    """gleiche Bahn wie die Maus beim Ziehen (leichter Bogen nach oben)"""
    q = ease_io(u)
    return a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q - math.sin(q * math.pi) * 40


def foto_an_maus(bild, s):
    foto_ziehen(bild, s, foto_laden(M["foto"][0]), FOTO_ZIEH, zieh_ziel())


def foto_ziehen(bild, s, foto, fenster, ziel):
    """das Foto hängt beim Hereinziehen an der Maus, leicht gekippt; beim Ablegen schrumpft es ins Feld"""
    z0, z1 = fenster
    if not z0 <= s <= z1 + 0.25:
        return
    u = clamp((s - z0) / (z1 - z0))
    mx, my = zieh_ort(u, ZIEH_VON, ziel)
    f = foto.copy()
    f.thumbnail((170 * S, 170 * S), Image.LANCZOS)
    f = f.convert("RGBA")
    f.putalpha(runde_ecken(f, 12 * S))
    rand = Image.new("RGBA", (f.width + 6 * S, f.height + 6 * S), (0, 0, 0, 0))
    ImageDraw.Draw(rand).rounded_rectangle([0, 0, rand.width - 1, rand.height - 1], radius=14 * S, fill=TEXT + (255,))
    rand.alpha_composite(f, (3 * S, 3 * S))
    ab = ease_in((s - z1) / 0.25)                # Ablegen
    rand = rand.rotate(-7 * (1 - u) * (1 - ab), resample=Image.BICUBIC, expand=True)
    setze(bild, rand, mx - 14, my - 14, 1 - 0.45 * ab, 0.95 * (1 - ab))


NEUE_SZENEN["prompt"] = (szene_prompt2, PF_DAUER)


# ---------- 5 Rechnen: Feld fährt ein, Karte rumpelt mit LAST, Bild kommt rechts heraus, „Fertig · 25 s“ ----------
GEN_DAUER = 4.6
GEN_LAUF = (0.75, 3.0)     # Bild entsteht von … bis
if M.get("drehung"):       # 3D (Hendrik 04.12.): ruhiger, doppelt so lange; danach dreht es sich noch eine halbe Runde
    GEN_LAUF = (0.75, 5.25)
    GEN_DAUER = GEN_LAUF[1] + 2.0 + 0.3


def zeit_tafel(sek, wert, p, fertig, breite):
    """Zeile unter dem Bild, mittig: „Zeit“ (am Ende „Fertig“, gleich groß) · Klapptafel · „s“ – ohne Ladebalken"""
    f = font(24, "Bold")
    mass = dict(b=34, h=46, px=34)
    stellen = max(2, len(str(sek)))        # so viele Kacheln wie die Endzahl hat – ändert sich beim Zählen nicht
    def zwei(v):
        return f"{v:{stellen}d}"
    alt, neu = max(0, wert - 1), wert
    tafel = klapp_tafel(zwei(alt), zwei(neu), p, **mass) if p < 1 else klapp_tafel(zwei(neu), zwei(neu), 1, **mass)
    k = Image.new("RGBA", (int(breite * S), tafel.height), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    mitte = k.width / 2
    k.alpha_composite(tafel, (int(mitte - tafel.width / 2), 0))
    y = (tafel.height - f.getbbox("Zg")[3]) / 2
    wort = "Fertig" if fertig > 0.5 else "Zeit"
    d.text((mitte - tafel.width / 2 - 12 * S - f.getlength(wort), y), wort, font=f,
           fill=mix(TEXT, LIME, fertig) if fertig > 0.5 else TEXT)
    d.text((mitte + tafel.width / 2 + 10 * S, y), "SEC", font=f, fill=TEXT)
    return k


def rahmen_lauf(b, h, r, anteil):
    """Punkte eines abgerundeten Rechtecks, ab oben Mitte im Uhrzeigersinn, bis zum Anteil 0…1 (logische Maße)"""
    pts = [(b / 2, 0), (b - r, 0)]
    def bogen(cx, cy, w0):
        return [(cx + r * math.cos(math.radians(w0 + i * 9)), cy + r * math.sin(math.radians(w0 + i * 9))) for i in range(11)]
    pts += bogen(b - r, r, -90) + [(b, h - r)] + bogen(b - r, h - r, 0) + [(r, h)] + bogen(r, h - r, 90) + [(0, r)]
    pts += bogen(r, r, 180) + [(b / 2, 0)]
    laengen = [math.dist(a, c) for a, c in zip(pts, pts[1:])]
    ziel = sum(laengen) * clamp(anteil)
    aus = [pts[0]]
    for (a, c), l in zip(zip(pts, pts[1:]), laengen):
        if ziel <= 0:
            break
        if l <= ziel:
            aus.append(c); ziel -= l
        else:
            u = ziel / l
            aus.append((a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u)); break
    return aus


def karte_ergebnis(erg, fortschritt, fertig, sekunden, hoehe=372, zeit=None, rahmen=None, bild=None):
    """Ergebnis-Karte: Bild entsteht aus Rauschen; ein grüner Rahmen läuft ab oben Mitte im Uhrzeigersinn ums Bild
    (rahmen 0…1, geschlossen = fertig); darunter mittig Zeit mit Klapptafel (zeit = (wert, p))"""
    w, h = erg.roh.size
    bb = int(hoehe * w / h)
    k = karte(bb + 28, hoehe + 80)
    inhalt = (bild or erg.entrauscht(fortschritt)).resize((bb * S, hoehe * S), Image.LANCZOS)
    k.paste(inhalt, (14 * S, 14 * S), runde_ecken(inhalt, 12 * S))
    r = rahmen if rahmen is not None else fortschritt
    if r > 0.002:      # der Rahmen der ganzen Kachel lädt im Uhrzeigersinn, ab oben Mitte
        ein = 1.6
        kb, kh = k.width / S - 2 * ein, k.height / S - 2 * ein
        pts = [((ein + x) * S, (ein + y) * S) for x, y in rahmen_lauf(kb, kh, 17, r)]
        if len(pts) > 1:
            ImageDraw.Draw(k).line(pts, fill=LIME, width=int(3.2 * S), joint="curve")
    wert, p = zeit if zeit else (sekunden, 1.0)
    z = zeit_tafel(sekunden, wert, p, fertig, bb)
    k.alpha_composite(z, (14 * S, (hoehe + 24) * S))
    return k


GELB_GLUT = (255, 196, 60)


def luefter_farbe(s, l0, l1, t=0.0):
    """grau → grün → rot (beim Rechnen, flackert dabei Richtung Orange/Gelb) → grün (zum Schluss) → langsam grau"""
    if s < 0.25:
        return None
    flacker = max(0.0, math.sin(t * 9.3) * math.sin(t * 3.7 + 1.1))          # 0…1, unregelmäßig
    glut = mix(ROT, mix(ORANGE, GELB_GLUT, flacker), 0.35 + 0.65 * flacker)
    if s < 0.45:
        return mix(GRAU, LIME, (s - 0.25) / 0.2)
    if s < 0.85:
        return mix(LIME, glut, ease_io((s - 0.45) / 0.4))
    if s < l1 - 0.45:
        return glut
    if s < l1:
        return mix(glut, LIME, ease_io((s - (l1 - 0.45)) / 0.45))
    return mix(LIME, GRAU, ease_io((s - l1) / 0.8))


def rechnen_tempo(s):
    """Lüfter beim Rechnen: hochdrehen, unter Last schnell, nach dem Bild sanft auslaufen (ohne Sprung)"""
    l1 = GEN_LAUF[1]
    hoch = ease_io((s - 0.25) / 0.4)
    runter = ease_io((s - l1) / 1.1)
    return 0.3 + 2.7 * hoch * (1 - runter)


LUEFTER_TEMPO["rechnen"] = rechnen_tempo


def szene_rechnen2(bild, s, t, T):
    datei, sek, _ = M["bild"]
    ein = ease_in(s / 0.45)                 # Prompt-Feld fährt zur Karte hin ein
    if ein < 1:
        kp = promptfeld2(M["prompt"], 1, [m[1][m[2]] for m in M["menues"]])
        bb = max(1, int(kp.width * (1 - ein)))
        kp = kp.resize((bb, kp.height), Image.LANCZOS)
        setze(bild, kp, X_PF2 - PF2_B / 2 + bb / S / 2, CY, 1, 1 - ein)
    l0, l1 = GEN_LAUF
    lauf = ease_io((s - l0) / (l1 - l0))
    rumpeln = clamp((s - 0.25) / 0.25) * (1 - clamp((s - l1) / 0.3))
    last_a = clamp((s - 0.25) / 0.25) * (1 - clamp((s - l1 - 0.1) / 0.35))
    farbe = luefter_farbe(s, l0, l1, t)
    tempo = rechnen_tempo(s)
    glanz_farbe = LIME
    glanz = 0.0          # Karte selbst leuchtet beim Rechnen nicht – nur Lüfter und Glut-Balken (Hendrik)
    gx = X_GPU4B + math.sin(t * 47) * 2.6 * rumpeln
    gy = CY + math.cos(t * 39) * 1.8 * rumpeln
    kg = karte_grafik(t, tempo=tempo, glanz=glanz, vram_f=1.0, last=rumpeln, last_a=last_a, luefter=farbe, glanz_farbe=glanz_farbe)
    if rumpeln > 0.05:
        kg = kg.rotate(math.sin(t * 53) * 0.7 * rumpeln, resample=Image.BICUBIC)
    setze(bild, kg, gx, gy, GPU_SK4, 1)
    if s > 0.6:                              # Bild kommt rechts aus der Karte und wandert in die Mitte
        fertig = ease_out((s - l1) / 0.3)
        pos = sek * clamp((s - l0) / (l1 - l0))
        wert = min(sek, int(pos))
        p = 1.0 if wert >= sek else clamp((pos - wert) / 0.5)
        dreh = None
        if M.get("drehung"):             # das sich schon drehende Objekt bekommt Stufe für Stufe mehr Auflösung
            dreh = dreh_bild(M["drehung"], max(0.0, s - l0))
            if lauf < 1:
                e = Ergebnis(dreh)
                e.stufen = e.stufen[2:]      # die gröbsten Stufen wären nur graue Flächen
                dreh = e.entrauscht(lauf)
        ke = karte_ergebnis(D.bild, lauf, fertig, sek, zeit=(wert, p), rahmen=clamp((s - l0) / (l1 - l0)), bild=dreh)
        raus = ease_out((s - 0.6) / 0.6)
        start = X_GPU4B + GPU_B * GPU_SK4 / 2
        x = start + (MITTE - start) * raus
        setze(bild, ke, x, CY, 0.3 + 0.7 * raus, clamp((s - 0.6) / 0.2))     # wird am Ende nicht größer
        punkte(bild, X_GPU4B + GPU_B * GPU_SK4 / 2 + 8, x - ke.width / S / 2 * (0.3 + 0.7 * raus) - 8, CY,
               clamp((s - 0.9) / 0.3), t, fluss=1 - fertig * 0.7)
    if s > 1.0 and M.get("bearbeiten"):      # rechts daneben wartet schon „Bearbeiten“ – grau
        a = clamp((s - 1.0) / 0.3)
        knopf_bearbeiten(bild, KNOPF_L5, CY, karte_bearbeiten(0, "", 0, grau=1.0), a)
        punkte(bild, MITTE + D.bild_karte_b / 2 + 8, KNOPF_L5 - 8, CY, a * 0.6, t, fluss=0.0)


KNOPF_L5 = None    # linke Kante des Bearbeiten-Knopfs in Schritt 5 (hängt von der Bildbreite ab, siehe knopf_lage)


def knopf_bearbeiten(bild, links, cy, kb, alpha, skala=1.0):
    setze(bild, kb, links + kb.width / S / 2, cy, skala, alpha)


NEUE_SZENEN["rechnen"] = (szene_rechnen2, GEN_DAUER)


# ---------- 6 Bearbeiten: „Bearbeiten“ → Text tippen → „Anpassen“ → nur der geänderte Teil wird grob und wieder scharf ----------
class Bearbeitung:
    """Übergang alt → neu: nur wo sich die Bilder unterscheiden (Maske), werden Blöcke grob, gehen weich ineinander über
    und werden wieder fein. Alles andere bleibt scharf. maske_datei: fertige Freistellung (Person = bleibt scharf)."""
    STUFEN = [48, 24, 12]              # von fein nach grob (Blöcke über die Breite)

    def __init__(self, alt, neu, maske_datei=None):
        self.alt, self.neu = alt, neu
        w, h = alt.roh.size
        if neu.roh.size != (w, h):
            neu.roh = neu.roh.resize((w, h), Image.LANCZOS); neu.cache = {}
        if maske_datei:   # freigestellte Person: Alpha 255 = Person → bleibt scharf
            a = Image.open(os.path.join(STUDIO, maske_datei)).getchannel("A").resize((w, h), Image.LANCZOS)
            m = a.point(lambda v: 255 - v)
        else:             # Unterschied der beiden Bilder
            A = np.asarray(alt.roh.filter(ImageFilter.GaussianBlur(5))).astype(int)
            B = np.asarray(neu.roh.filter(ImageFilter.GaussianBlur(5))).astype(int)
            m = Image.fromarray(((np.abs(A - B).sum(-1) > 60) * 255).astype(np.uint8))
            m = m.filter(ImageFilter.MedianFilter(9)).filter(ImageFilter.MaxFilter(15))
        self.maske = m.filter(ImageFilter.GaussianBlur(8))

    def bild(self, u):
        """u 0…1: 0–0,4 alt wird grob · 0,4–0,6 weicher Übergang grob alt → grob neu · 0,6–1 neu wird fein"""
        if u <= 0:
            return self.alt.roh
        if u >= 1:
            return self.neu.roh
        st = self.STUFEN
        if u < 0.4:
            n = st[min(len(st) - 1, int(u / 0.4 * len(st)))]
            grob, scharf = self.alt.mosaik(n), self.alt.roh
        elif u < 0.6:
            q = ease_io((u - 0.4) / 0.2)
            grob = Image.blend(self.alt.mosaik(st[-1]), self.neu.mosaik(st[-1]), q)
            scharf = Image.blend(self.alt.roh, self.neu.roh, q)
        else:
            n = st[::-1][min(len(st) - 1, int((u - 0.6) / 0.4 * len(st)))]
            grob, scharf = self.neu.mosaik(n), self.neu.roh
        return Image.composite(grob, scharf, self.maske)


X_E6, X_BEARB_L = 420, 632
BEARB_DAUER = 6.6
B_KLICK, B_TIPP, B_ANPASSEN, B_LAUF = 0.75, (1.35, 1.5), 3.1, (3.25, 5.7)


def karte_bearbeiten(e, text, sichtbar, druck=0.0, hover=0.0, grau=0.0, vorlage=None, vorlage_a=0.0):
    """e 0: kleiner Knopf „Bearbeiten“ (grau = noch nicht dran, beim Darüberfahren grün); e 1: breites Feld mit Text
    und Knopf „ANPASSEN“ rechts"""
    b, h = 228 + (560 - 228) * e, 72 + (196 - 72) * e
    k = karte(b, h, glanz=(1 - e) * hover)
    if e < 0.999:   # kleiner Knopf: Stift + „Bearbeiten“
        kl = Image.new("RGBA", k.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(kl)
        x, y = 24, h / 2
        an = max(hover, 1 - grau)
        stift, schrift = mix(GRAU, LIME, an), mix(GRAU, TEXT, an)
        d.line([(x) * S, (y + 10) * S, (x + 16) * S, (y - 8) * S], fill=stift, width=int(4 * S))
        d.polygon([(x - 2) * S, (y + 14) * S, (x + 3) * S, (y + 12) * S, (x - 1) * S, (y + 8) * S], fill=stift)
        d.text(((x + 30) * S, (y - 16) * S), "Bearbeiten", font=font(28, "Bold"), fill=schrift)
        kl.putalpha(kl.getchannel("A").point(lambda v: int(v * (1 - e))))
        k.alpha_composite(kl)
    if e > 0.001:
        gr = Image.new("RGBA", k.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(gr)
        d.text((18 * S, 12 * S), "Bearbeiten", font=font(17, "Bold"), fill=LIME)
        tb = b - 18 - 150
        d.rounded_rectangle([16 * S, 40 * S, tb * S, (h - 16) * S], radius=12 * S, fill=FELD, outline=RAND, width=int(1.5 * S))
        f = font(25, "Medium")
        if sichtbar > 0:
            zeilen = umbruch(text[: int(len(text) * clamp(sichtbar))], f, tb - 50 - (84 if vorlage else 0))[-3:]
            for i, z in enumerate(zeilen):
                d.text((32 * S, (54 + i * 34) * S), z, font=f, fill=TEXT)
            if sichtbar < 1:
                x = 32 * S + f.getlength(zeilen[-1]); y = (54 + (len(zeilen) - 1) * 34) * S
                d.rectangle([x + 4 * S, y + 4 * S, x + 7 * S, y + 30 * S], fill=LIME)
        q = math.sin(clamp(druck) * math.pi); r = 3 * q
        d.rounded_rectangle([(tb + 14 + r) * S, (40 + r) * S, (b - 16 - r) * S, (h - 16 - r) * S], radius=12 * S,
                            fill=mix(KNOPF, LIME, max(q, hover * 0.6)))
        fk = font(20, "Bold")
        d.text((((tb + 14 + b - 16) / 2) * S - fk.getlength("ANPASSEN") / 2, (h / 2 + 2) * S), "ANPASSEN", font=fk, fill=DUNKEL)
        if vorlage is not None and vorlage_a > 0.01:   # echtes Vorlagebild, das beim Rechnen mitlief
            vb, vh = 58, 76
            vk = deckend(vorlage, int(vb * S), int(vh * S))
            ebene = Image.new("RGBA", gr.size, (0, 0, 0, 0))
            vx, vy = tb - 14 - vb, 50
            ebene.paste(vk, (int(vx * S), int(vy * S)), runde_ecken(vk, 8 * S))
            ImageDraw.Draw(ebene).rounded_rectangle([vx * S, vy * S, (vx + vb) * S, (vy + vh) * S], radius=8 * S,
                                                    outline=LIME, width=int(1.5 * S))
            fv = font(13, "Bold")
            ImageDraw.Draw(ebene).text(((vx + vb / 2) * S - fv.getlength("+ Vorlage") / 2, (vy + vh + 4) * S), "+ Vorlage",
                                       font=fv, fill=LIME)
            ebene.putalpha(ebene.getchannel("A").point(lambda v: int(v * clamp(vorlage_a))))
            gr.alpha_composite(ebene)
        gr.putalpha(gr.getchannel("A").point(lambda v: int(v * e)))
        k.alpha_composite(gr)
    return k


def szene_bearbeiten2(bild, s, t, T):
    """Start wie Ende von Schritt 5: Karte links, Bild in der Mitte, grauer Knopf rechts. Maus fährt drauf (grün), Klick:
    Bild rutscht nach links, Karte verschwindet, der Knopf wird zum Textfeld mit ANPASSEN."""
    e_ = M["bearbeiten"]
    sek0 = M["bild"][1]
    rueck = ease_io((s - B_KLICK - 0.05) / 0.5)
    if rueck < 1:
        setze(bild, karte_grafik(t, vram_f=1.0), X_GPU4B - 160 * rueck, CY, GPU_SK4, 1 - rueck)
    xb = MITTE + (X_E6 - MITTE) * rueck
    l0, l1 = B_LAUF
    if s < l0:
        ke = karte_ergebnis(D.bild, 1, 1, sek0, zeit=(sek0, 1), rahmen=1)
    else:
        u = clamp((s - l0) / (l1 - l0))
        pos = e_["sekunden"] * u
        wert = min(e_["sekunden"], int(pos))
        p = 1.0 if wert >= e_["sekunden"] else clamp((pos - wert) / 0.5)
        ke = karte_ergebnis(D.bild, 1, ease_out((s - l1) / 0.3), e_["sekunden"], zeit=(wert, p), rahmen=u,
                            bild=D.wechsel.bild(ease_io(u)))
    setze(bild, ke, xb, CY, 1, 1)
    # Knopf → Feld
    auf = ease_io((s - B_KLICK - 0.1) / 0.45)
    zu = ease_in((s - l1 - 0.15) / 0.4)
    hover = clamp((s - (B_KLICK - 0.3)) / 0.15)
    hover_anp = clamp((s - (B_ANPASSEN - 0.25)) / 0.2) * (1 - clamp((s - B_ANPASSEN - 0.3) / 0.2))
    kb = karte_bearbeiten(auf, e_["text"], (s - B_TIPP[0]) / B_TIPP[1], druck=(s - B_ANPASSEN) / 0.3,
                          hover=hover * (1 - auf) + hover_anp * auf, grau=1.0)
    # (Vorschau „+ Vorlage“ im Feld möglich – vorlage=D.vorlage –, Hendrik 02.12.: lieber ohne)
    links = KNOPF_L5 + (X_BEARB_L - KNOPF_L5) * rueck
    a = 1 - zu
    knopf_bearbeiten(bild, links, CY, kb, a, skala=1 - 0.1 * zu)
    punkte(bild, xb + ke.width / S / 2 + 8, links - 8, CY, a * (0.6 + 0.4 * hover), t, fluss=0.5 * hover)
    # Maus: auf den Knopf (wird grün), klicken; dann zu ANPASSEN, klicken; weg
    kl = KNOPF_L5 + 120
    pkt = [(0.15, kl + 180, CY + 200), (B_KLICK - 0.05, kl, CY + 6), (B_KLICK + 0.55, X_BEARB_L + 230, CY + 140),
           (B_ANPASSEN - 0.35, X_BEARB_L + 230, CY + 140),   # beim Tippen unter dem Feld, nicht im Text (B_ANPASSEN - 0.05, X_BEARB_L + 560 - 90, CY + 10),
           (B_ANPASSEN + 0.6, X_BEARB_L + 560 - 40, CY + 170)]
    if 0.05 < s < B_ANPASSEN + 0.6:
        mx, my = maus_ort(pkt, s)


NEUE_SZENEN["bearbeiten"] = (szene_bearbeiten2, BEARB_DAUER)


# ---------- 7 Weiter bearbeiten: drei Bilder, darunter der getippte Befehl und klein die Klapptafel ----------


R7_HOEHE = 356                          # drei Plätze nebeneinander (Hendrik 02.12.): größer als bei vier
R7_BB = int(R7_HOEHE * 7 / 9)


def rahmen7(erg_bild, befehl, sichtbar, zeit=None, rahmen=1.0, leer=False, x_hover=None, schnitt=False, **_):
    """ohne Box (Hendrik): Bild mit runden Ecken (leer: grauer Platz), darunter der Befehl per Schreibmaschine,
    darunter klein und mittig nur der Zähler (Klapptafel + SEC)"""
    bb, hh = R7_BB, R7_HOEHE
    k = Image.new("RGBA", (bb * S, (hh + 92) * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    if leer or erg_bild is None:
        d.rounded_rectangle([0, 0, bb * S - 1, hh * S], radius=14 * S, fill=(30, 32, 36), outline=RAND, width=int(1.5 * S))
    else:
        inhalt = erg_bild.resize((bb * S, hh * S), Image.LANCZOS)
        k.paste(inhalt, (0, 0), runde_ecken(inhalt, 14 * S))
    if x_hover is not None:
        schliessen_x(d, bb - 24, 24, x_hover)
    f = font(24, "Bold")
    if befehl and sichtbar > 0:
        txt = befehl[: int(len(befehl) * clamp(sichtbar))]
        breite = f.getlength(befehl)
        x0 = (bb * S - breite) / 2
        d.text((x0, (hh + 12) * S), txt, font=f, fill=TEXT)
        if sichtbar < 1:
            x = x0 + f.getlength(txt)
            d.rectangle([x + 3 * S, (hh + 15) * S, x + 6 * S, (hh + 40) * S], fill=LIME)
    if zeit is not None:
        wert, p = zeit[:2]
        st_ = max(2, len(str(zeit[2] if len(zeit) > 2 else wert)))
        mass = dict(b=24, h=32, px=24)
        tafel = (klapp_tafel(f"{max(0, wert - 1):{st_}d}", f"{wert:{st_}d}", p, **mass) if p < 1
                 else klapp_tafel(f"{wert:{st_}d}", f"{wert:{st_}d}", 1, **mass))
        fz = font(16, "Bold")
        sec_b = fz.getlength(" SEC")
        fo = font(22, "Bold")
        o_b = fo.getlength("Ø ") if schnitt else 0     # Durchschnitt (Hendrik 03.12.)
        x = (bb * S - tafel.width - sec_b + o_b) / 2
        ty = int((hh + 52) * S)
        if schnitt:
            d.text((x - o_b, ty + (tafel.height - fo.getbbox("Ø")[3]) / 2), "Ø", font=fo, fill=GRAU)
        k.alpha_composite(tafel, (int(x), ty))
        d.text((x + tafel.width + 6 * S, ty + (tafel.height - fz.getbbox("Zg")[3]) / 2), "SEC", font=fz, fill=GRAU)
    return k


# ----- Schritt 7 als Animation -----
W7_START = 0.9          # danach: je Bild tippen, dann Übergang
W7_TAKT = 2.5           # je Bearbeitung
W7_TIPP, W7_LAUF = 0.55, 1.5


def r7_plaetze(n=None):
    n = n or len(M.get("weiter") or M.get("staerken"))
    luecke = 40
    gesamt = n * R7_BB + (n - 1) * luecke
    links = MITTE - gesamt / 2
    return [links + R7_BB / 2 + i * (R7_BB + luecke) for i in range(n)]


Y_R7 = CY + 34          # Mitte der Kacheln (Bild + Befehl + Zähler)


def w7_dauer():
    return W7_START + W7_TAKT * len(M["weiter"]) + 0.7


def szene_weiter(bild, s, t, T):
    """Das Mondbild wird klein auf Platz 1 (ohne Text und Zeit), verwandelt sich dort selbst („Kleidung tauschen“);
    rechts daneben entstehen die nächsten Bilder mit ihren Befehlen und echten Zeiten."""
    plaetze = r7_plaetze()
    ueberschrift(bild, f"Weiter bearbeiten mit {M['name']}", 1, s, gruen="bearbeiten")   # Hendrik 04.12.: grün
    # Übergang aus Schritt 6: Karte (mit Text und Zeit) blendet aus, das Bild gleitet klein auf Platz 1
    u = ease_io(s / 0.6)
    y_bild = Y_R7 - (R7_HOEHE + 92) / 2 + R7_HOEHE / 2
    start_y = CY - (372 + 80) / 2 + 14 + 186
    if u < 1:
        ke = karte_ergebnis(D.bearb, 1, 1, M["bearbeiten"]["sekunden"], zeit=(M["bearbeiten"]["sekunden"], 1), rahmen=1)
        setze(bild, ke, X_E6 + (plaetze[0] - X_E6) * u, CY + (y_bild - start_y) * u, 1 - (1 - R7_HOEHE / 372) * u, 1 - u)
    for i, (datei, befehl, sek, quelle) in enumerate(M["weiter"]):
        st = W7_START + i * W7_TAKT
        lauf = clamp((s - st - W7_TIPP) / W7_LAUF)
        tipp = clamp((s - st) / W7_TIPP) if s > st else 0
        wechsel = D.weiter[i]
        zeit = None
        if s >= st + W7_TIPP:
            pos = sek * lauf
            wert = min(sek, int(pos))
            zeit = (wert, 1.0 if wert >= sek else clamp((pos - wert) / 0.5), sek)
        if i == 0:            # Platz 1: das Mondbild selbst
            k = rahmen7(wechsel.bild(ease_io(lauf)), befehl, tipp, zeit=zeit)
            setze(bild, k, plaetze[0], Y_R7, 1, clamp((s - 0.35) / 0.25))
            continue
        a_leer = clamp((s - 0.4 - 0.1 * i) / 0.3)
        if s < st + W7_TIPP:
            setze(bild, rahmen7(None, befehl, tipp, leer=True), plaetze[i], Y_R7, 1, a_leer)
        else:
            setze(bild, rahmen7(wechsel.bild(ease_io(lauf)), befehl, 1, zeit=zeit), plaetze[i], Y_R7, 1, 1)


NEUE_SZENEN["weiter"] = (szene_weiter, None)


# ---------- 8 Werkzeuge: Bilder schließen (X), Foto hochladen, Fashion-Sheet / Charakter-Sheet ----------
def deckend(img, b, h):
    """Bild füllt b×h ganz aus (mittig beschnitten)"""
    w0, h0 = img.size
    f = max(b / w0, h / h0)
    gross = img.resize((max(1, int(w0 * f)), max(1, int(h0 * f))), Image.LANCZOS)
    x, y = (gross.width - b) // 2, (gross.height - h) // 2
    return gross.crop((x, y, x + b, y + h))


def schliessen_x(d, cx, cy, hover):
    r = 15
    d.ellipse([(cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S], fill=mix((28, 30, 33), (60, 20, 20), hover),
              outline=mix(TEXT, (255, 90, 90), hover), width=int(2 * S))
    for sx in (-1, 1):
        d.line([(cx - 6) * S, (cy - 6 * sx) * S, (cx + 6) * S, (cy + 6 * sx) * S], fill=TEXT, width=int(2.6 * S))


def upload_feld(b, h, hover=0.0, laden=None):
    """grauer Platz mit Upload-Symbol (weiß, beim Darüberfahren grün), darunter „Upload“; laden 0…1: Ladebalken"""
    k = Image.new("RGBA", (int(b * S), int(h * S)), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    d.rounded_rectangle([0, 0, k.width - 1, k.height - 1], radius=14 * S, fill=(30, 32, 36), outline=mix(RAND, LIME, hover),
                        width=int((1.5 + 1.5 * hover) * S))
    cx, cy = b / 2, h / 2 - 22
    farbe = mix(TEXT, LIME, hover)
    d.line([cx * S, (cy - 26) * S, cx * S, (cy + 14) * S], fill=farbe, width=int(5 * S))
    d.line([(cx - 16) * S, (cy - 10) * S, cx * S, (cy - 27) * S, (cx + 16) * S, (cy - 10) * S], fill=farbe, width=int(5 * S),
           joint="curve")
    d.line([(cx - 30) * S, (cy + 8) * S, (cx - 30) * S, (cy + 26) * S, (cx + 30) * S, (cy + 26) * S, (cx + 30) * S, (cy + 8) * S],
           fill=farbe, width=int(5 * S), joint="curve")
    f = font(24, "Bold")
    d.text((cx * S - f.getlength("Upload") / 2, (cy + 44) * S), "Upload", font=f, fill=TEXT)
    if laden is not None:
        balken(d, 30, h - 46, b - 60, laden, h=10)
    return k


def kachel8(inhalt, b, h, befehl="", sichtbar=1.0, zeit=None, x_hover=None):
    """wie rahmen7, aber beliebiges Format; inhalt = Bild (wird deckend eingepasst) oder fertige RGBA-Fläche"""
    k = Image.new("RGBA", (int(b * S), int((h + 92) * S)), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    if isinstance(inhalt, Image.Image) and inhalt.mode == "RGBA" and inhalt.size == (int(b * S), int(h * S)):
        k.alpha_composite(inhalt, (0, 0))
    elif inhalt is not None:
        bildchen = deckend(inhalt.convert("RGB"), int(b * S), int(h * S))
        k.paste(bildchen, (0, 0), runde_ecken(bildchen, 14 * S))
    if x_hover is not None:
        schliessen_x(d, b - 24, 24, x_hover)
    f = font(24, "Bold")
    if befehl and sichtbar > 0:
        txt = befehl[: int(len(befehl) * clamp(sichtbar))]
        x0 = (b * S - f.getlength(befehl)) / 2
        d.text((x0, (h + 12) * S), txt, font=f, fill=TEXT)
        if sichtbar < 1:
            x = x0 + f.getlength(txt)
            d.rectangle([x + 3 * S, (h + 15) * S, x + 6 * S, (h + 40) * S], fill=LIME)
    if zeit is not None:
        wert, p = zeit[:2]
        st_ = max(2, len(str(zeit[2] if len(zeit) > 2 else wert)))
        mass = dict(b=24, h=32, px=24)
        tafel = (klapp_tafel(f"{max(0, wert - 1):{st_}d}", f"{wert:{st_}d}", p, **mass) if p < 1
                 else klapp_tafel(f"{wert:{st_}d}", f"{wert:{st_}d}", 1, **mass))
        fz = font(16, "Bold")
        x = (b * S - tafel.width - fz.getlength(" SEC")) / 2
        ty = int((h + (52 if befehl else 12)) * S)     # ohne Befehl (Ergebnis): Zeit in der Befehlszeile
        k.alpha_composite(tafel, (int(x), ty))
        d.text((x + tafel.width + 6 * S, ty + (tafel.height - fz.getbbox("Zg")[3]) / 2), "SEC", font=fz, fill=GRAU)
    return k


# ----- Schritt 8 als Animation -----
W8 = dict(  # Zeitplan (Sekunden ab Szenenbeginn)
    x3=0.75, x2=1.35, x1=1.95,              # Klicks auf die X (rechts, Mitte, links)
    # Hendrik 04.12.: kein Klick auf „Upload“ – das Foto wird von unten rechts (von draußen) hereingezogen
    zieh1=(2.7, 3.5), up1=3.5, lade1=(3.55, 4.05), tipp1=(4.3, 0.5), lauf1=(4.85, 1.3),
    xe=7.05, xf=7.65,                       # Ergebnis und Foto schließen
    zieh2=(8.4, 9.2), up2=9.2, lade2=(9.25, 9.7), tipp2=(9.95, 0.55), lauf2=(10.55, 1.3),
    aus=12.6, dauer=13.2)


def w8_lage():
    pl = r7_plaetze()
    b, h = R7_BB, R7_HOEHE
    oben = Y_R7 - (h + 92) / 2
    breit = 2 * b + 40
    hb = int(breit * 768 / 1344)
    return pl, b, h, oben, breit, hb


def w8_ablage():
    """wo das hereingezogene Foto abgelegt wird: Mitte des Upload-Felds (Platz 1)"""
    pl, b, h, oben, *_ = w8_lage()
    return pl[0], oben + h / 2 - 22


def szene_werkzeuge8(bild, s, t, T):
    pl, b, h, oben, breit, hb = w8_lage()
    z = W8
    (fb, ffoto, ferg, fsek), (cb, cfoto, cerg, csek) = M["werkzeuge8"]
    aus = 1 - ease_in((s - z["aus"]) / 0.5)
    # Überschrift wechselt zu „Werkzeuge mit …“, sobald hochgeladen wird
    # Hendrik 04.12.: „Werkzeuge“ grün, ploppt mittig auf, „mit FLUX 3 Klein“ kommt dazu und schiebt nach links
    ueberschrift(bild, f"Weiter bearbeiten mit {M['name']}", 1 - clamp((s - 1.85) / 0.2), w7_dauer() + s,
                 gruen="bearbeiten")
    ueberschrift(bild, f"Werkzeuge mit {M['name']}", aus, s - 2.1, gruen="Werkzeuge")
    # Maus-Wegpunkte
    xpos = [(pl[i] + b / 2 - 24, oben + 24) for i in range(3)]
    upos = (pl[0], oben + h / 2 - 22)
    xe_pos = (pl[1] + b / 2 - 24, oben + 24)
    pkt = [(0.1, MITTE + 200, H - 20), (z["x3"] - 0.05, *xpos[2]), (z["x2"] - 0.05, *xpos[1]), (z["x1"] - 0.05, *xpos[0]),
           (z["zieh1"][0], *ZIEH_VON), (z["up1"], *upos), (z["up1"] + 0.6, upos[0] + 60, oben + h + 120),
           (z["xe"] - 0.3, upos[0] + 60, oben + h + 120), (z["xe"] - 0.05, *xe_pos), (z["xf"] - 0.05, *xpos[0]),
           (z["zieh2"][0], *ZIEH_VON), (z["up2"], *upos), (z["up2"] + 0.6, upos[0] + 60, oben + h + 120)]
    mx, my = maus_ort(pkt, s)
    def nah(p):
        return 1.0 if math.dist((mx, my), p) < 22 else 0.0
    def ueber(cx, bb, hh):
        return abs(mx - cx) < bb / 2 and oben < my < oben + hh
    # Kacheln aus Schritt 7: rechts und Mitte verschwinden, links bleibt der graue Platz mit Upload
    for i in (2, 1):
        klick = z["x3"] if i == 2 else z["x2"]
        weg = ease_in((s - klick - 0.05) / 0.3)
        if weg >= 1:
            continue
        _, befehl, sek, _ = M["weiter"][i]
        k = kachel8(D.weiter[i].neu.roh, b, h, befehl, zeit=(sek, 1, sek),
                    x_hover=nah(xpos[i]) if ueber(pl[i], b, h) else None)
        setze(bild, k, pl[i], Y_R7, 1 - 0.15 * weg, 1 - weg)
    # Platz 1: erst Panda, dann leer mit Upload, dann Foto (Fashion), dann wieder leer, dann Foto (Charakter)
    if s < z["x1"] + 0.05:
        _, befehl, sek, _ = M["weiter"][0]
        k = kachel8(D.weiter[0].neu.roh, b, h, befehl, zeit=(sek, 1, sek), x_hover=nah(xpos[0]) if ueber(pl[0], b, h) else None)
        setze(bild, k, pl[0], Y_R7, 1, 1)
    elif s < z["xf"] + 0.05:
        if s < z["lade1"][1] + 0.25:      # leer, Upload, Laden
            hv = 1.0 if math.dist((mx, my), upos) < 60 else 0.0
            lade = clamp((s - z["lade1"][0]) / (z["lade1"][1] - z["lade1"][0])) if s >= z["lade1"][0] else None
            feld = upload_feld(b, h, hover=max(hv, 1.0 if lade is not None else 0), laden=lade)
            setze(bild, kachel8(feld, b, h), pl[0], Y_R7, 1, clamp((s - z["x1"] - 0.05) / 0.2))
            if s > z["lade1"][1]:   # Foto blendet weich ein
                setze(bild, kachel8(laden(ffoto, 700), b, h), pl[0], Y_R7, 1, clamp((s - z["lade1"][1]) / 0.25))
        else:
            k = kachel8(laden(ffoto, 700), b, h, fb, sichtbar=(s - z["tipp1"][0]) / z["tipp1"][1],
                        x_hover=nah(xpos[0]) if ueber(pl[0], b, h) and s > z["xe"] else None)
            weg = ease_in((s - z["xf"] - 0.05) / 0.25) if s > z["xf"] else 0
            setze(bild, k, pl[0], Y_R7, 1, 1 - weg)
    else:
        if s < z["lade2"][1] + 0.25:
            hv = 1.0 if math.dist((mx, my), upos) < 60 else 0.0
            lade = clamp((s - z["lade2"][0]) / (z["lade2"][1] - z["lade2"][0])) if s >= z["lade2"][0] else None
            feld = upload_feld(b, h, hover=max(hv, 1.0 if lade is not None else 0), laden=lade)
            setze(bild, kachel8(feld, b, h), pl[0], Y_R7, 1, 1)
            if s > z["lade2"][1]:
                setze(bild, kachel8(laden(cfoto, 700), b, h), pl[0], Y_R7, 1, clamp((s - z["lade2"][1]) / 0.25))
        else:
            k = kachel8(laden(cfoto, 700), b, h, cb, sichtbar=(s - z["tipp2"][0]) / z["tipp2"][1])
            setze(bild, k, pl[0], Y_R7, 1, aus)
    # Ergebnisse: entstehen in Blöcken, die Klapptafel rattert auf die echte Zeit
    def ergebnis(erg, sek, lauf, cx, bb, hh, alpha, x_h=None):
        lauf_ = clamp(lauf)
        pos = sek * lauf_
        wert = min(sek, int(pos))
        k = kachel8(erg.entrauscht(ease_io(lauf_)), bb, hh, zeit=(wert, 1.0 if wert >= sek else clamp((pos - wert) / 0.5), sek),
                    x_hover=x_h)
        setze(bild, k, cx, oben + (hh + 92) / 2, 1, alpha)
    l1, d1 = z["lauf1"]
    if l1 <= s < z["xe"] + 0.35:
        weg = ease_in((s - z["xe"] - 0.05) / 0.3) if s > z["xe"] else 0
        ergebnis(D.w8[0], fsek, (s - l1) / d1, pl[1], b, h, clamp((s - l1) / 0.2) * (1 - weg),
                 x_h=nah(xe_pos) if ueber(pl[1], b, h) and s > l1 + d1 else None)
    l2, d2 = z["lauf2"]
    if s >= l2:
        ergebnis(D.w8[1], csek, (s - l2) / d2, (pl[1] + pl[2]) / 2, breit, hb, clamp((s - l2) / 0.2) * aus)
    foto_ziehen(bild, s, laden(ffoto, 700), z["zieh1"], w8_ablage())     # Frau fürs Fashion-Sheet
    foto_ziehen(bild, s, laden(cfoto, 700), z["zieh2"], w8_ablage())     # Katze fürs Charakter-Sheet


NEUE_SZENEN["werkzeuge"] = (szene_werkzeuge8, W8["dauer"])
REIHENFOLGE = M["szenen"]


# ---------- 6b Stärken (für Modelle ohne Bearbeiten, z. B. Krea 2): drei echte Bilder zu dem, was es gut kann ----------
ST_AUS = 0.6            # am Ende alles ausblenden → Schleife zum Titel


def st_titel():
    return M.get("staerken_titel", f"Mehr von {M['name']}")


# Bild entsteht (Hendrik 03.12.): erst tippen, dann läuft nur die Uhr an (Blick auf die Uhr), dann wird der graue
# Platz weich zu groben Blöcken (Blick aufs Bild), die Blöcke werden feiner – Uhr und Bild sind zusammen fertig.
W7_WARTE, W7_EIN = 0.4, 0.55
ST_START = 0.25         # nach der Überschrift: leere Plätze, dann das erste Tippen
ST_TAKT = 2.85          # je Bild; ein Bild ist fertig, bevor das nächste getippt wird


def kachel_entsteht(erg, text_, sek, u):
    """u = Sekunden seit Beginn des Tippens (≤ 0: leerer grauer Platz)"""
    if u < W7_TIPP:
        return rahmen7(None, text_, clamp(u / W7_TIPP), leer=True)
    r = u - W7_TIPP
    pos = sek * clamp(r / (W7_WARTE + W7_LAUF))
    wert = min(sek, int(pos))
    zeit = (wert, 1.0 if wert >= sek else clamp((pos - wert) / 0.5), sek)
    if r < W7_WARTE:
        return rahmen7(None, text_, 1, zeit=zeit, leer=True)
    ein = clamp((r - W7_WARTE) / W7_EIN)
    halte = 0.6 * W7_EIN                       # gröbste Stufe steht, solange das Grau weicht
    bildchen = erg.entrauscht(ease_io(clamp((r - W7_WARTE - halte) / (W7_LAUF - halte))))
    if ein < 1:
        bildchen = Image.blend(Image.new("RGB", bildchen.size, (30, 32, 36)), bildchen, ease_io(ein))
    return rahmen7(bildchen, text_, 1, zeit=zeit)


def st_dauer():
    n = len(M["staerken"])
    return st_kopf() + ST_START + ST_TAKT * n + 0.3 + (ST_AUS if not M.get("bereiche") else 0.0)


def st_kopf():
    return kopf_dauer(st_titel(), M.get("staerken_gruen"))


def szene_staerken(bild, s, t, T):
    """Karte und erstes Bild blenden aus; die Überschrift ploppt Wort für Wort auf; danach drei graue Plätze,
    je: Stärke tippen, Uhr läuft an, Bild entsteht weich aus Blöcken."""
    plaetze = r7_plaetze(len(M["staerken"]))
    dauer = st_dauer()
    aus = 1 - ease_in((s - (dauer - ST_AUS)) / ST_AUS) if not M.get("bereiche") else 1.0
    ueberschrift(bild, st_titel(), aus, s, gruen=M.get("staerken_gruen"))
    weg = ease_io(s / 0.5)                    # Grafikkarte und erstes Bild aus Schritt 5 blenden aus
    if weg < 1:
        sek = M["bild"][1]
        kg = karte_grafik(t, tempo=0.3, vram_f=1.0, luefter=None)
        setze(bild, kg, X_GPU4B - 60 * weg, CY, GPU_SK4, 1 - weg)
        ke = karte_ergebnis(D.bild, 1, 1, sek, zeit=(sek, 1), rahmen=1)
        setze(bild, ke, MITTE, CY, 1 - 0.1 * weg, 1 - weg)
    b0 = st_kopf()
    for i, (datei, text_, sek) in enumerate(M["staerken"]):
        a_leer = clamp((s - b0 + 0.15 - 0.1 * i) / 0.3) * aus
        u = s - (b0 + ST_START + i * ST_TAKT)
        setze(bild, kachel_entsteht(D.staerken[i], text_, sek, max(0.0, u)), plaetze[i], Y_R7, 1, a_leer)


# ---------- 6t Transparent (Qwen-Image 2.1, Hendrik 04.12.): drei Sticker entstehen auf dem Schachbrett, danach
# wechselt der Hintergrund hinter allen dreien (grün, Foto, wieder Schachbrett) – so sieht man, dass er wirklich fehlt
TR_HALTE = 0.7          # nach dem letzten Sticker, bevor der Hintergrund wechselt
TR_WISCH, TR_STEHT = 0.55, 1.15
TR_VERSATZ = 0.12       # die drei Kacheln wischen leicht nacheinander


def tr_kopf():
    V = M["transparent"]
    return kopf_dauer(V["titel"], V["gruen"])


def tr_wechsel_start():
    return tr_kopf() + ST_START + ST_TAKT * len(M["transparent"]["bilder"]) + TR_HALTE


def tr_dauer():
    return tr_wechsel_start() + len(M["transparent"]["gruende"]) * (TR_WISCH + TR_STEHT) + ST_AUS


def tr_gruende():
    if "gruende" not in D.__dict__:
        D.gruende = [laden(g) if isinstance(g, str) and g.endswith(".png") else g for g in M["transparent"]["gruende"]]
    return D.gruende


def tr_bild(i, s):
    """Sticker i mit dem Hintergrund zum Zeitpunkt s (Wisch von links nach rechts in den nächsten Grund)"""
    rgba = ALPHA[(M["transparent"]["bilder"][i][0], True)]
    gruende = ["schach"] + tr_gruende()
    r = s - tr_wechsel_start() - i * TR_VERSATZ
    if r <= 0:
        return D.transparent[i].roh
    k = min(int(r // (TR_WISCH + TR_STEHT)), len(gruende) - 2)
    u = clamp((r - k * (TR_WISCH + TR_STEHT)) / TR_WISCH)
    alt, neu = auf_grund(rgba, gruende[k]), auf_grund(rgba, gruende[k + 1])
    if u >= 1:
        return neu
    if u <= 0:
        return alt
    m = Image.new("L", alt.size, 0)
    kante = ease_io(u) * (alt.width + 60) - 30
    if kante > 0:
        ImageDraw.Draw(m).rectangle([0, 0, kante, alt.height], fill=255)
    return Image.composite(neu, alt, m.filter(ImageFilter.GaussianBlur(12)))


def szene_transparent(bild, s, t, T):
    V = M["transparent"]
    plaetze = r7_plaetze(len(V["bilder"]))
    dauer = tr_dauer()
    aus = 1 - ease_in((s - (dauer - ST_AUS)) / ST_AUS)
    ueberschrift(bild, V["titel"], aus, s, gruen=V["gruen"])
    weg = ease_io(s / 0.5)                    # Grafikkarte und Startbild aus Schritt 5 blenden aus
    if weg < 1:
        sek = M["bild"][1]
        kg = karte_grafik(t, tempo=0.3, vram_f=1.0, luefter=None)
        setze(bild, kg, X_GPU4B - 60 * weg, CY, GPU_SK4, 1 - weg)
        ke = karte_ergebnis(D.bild, 1, 1, sek, zeit=(sek, 1), rahmen=1)
        setze(bild, ke, MITTE, CY, 1 - 0.1 * weg, 1 - weg)
    b0 = tr_kopf()
    for i, (datei, text_, sek) in enumerate(V["bilder"]):
        a_leer = clamp((s - b0 + 0.15 - 0.1 * i) / 0.3) * aus
        u = s - (b0 + ST_START + i * ST_TAKT)
        if s < tr_wechsel_start():
            k = kachel_entsteht(D.transparent[i], text_, sek, max(0.0, u))
        else:
            k = rahmen7(tr_bild(i, s), text_, 1, zeit=(sek, 1.0, sek))
        setze(bild, k, plaetze[i], Y_R7, 1, a_leer)


# ---------- 6e Ebenen (Qwen-Image 2.1, Hendrik 09.12.: „wie Greenscreen, Ebenen sinnvoll platzieren“): je Einstellung
# erst der leere Hintergrund (Vorher), dann fliegen die durchsichtigen Ebenen einzeln von links ins Bild, am Ende steht
# die fertige Einstellung (Nachher). Alle Ebenen echte Qwen-Läufe (Hintergrund normal, Ebenen transparent, 1 MP);
# eingesetzt wird nur mit Position und Größe (dunkle Szenen: Ebene etwas abgedunkelt), wie in jedem Bildprogramm.
EB_W, EB_H = 640, 360                     # Filmbild 16:9
EB_KB, EB_KH = 176, 118                   # Ebenen-Karte links
EB_LUECKE = 46
EB_X = MITTE + (EB_KB + EB_LUECKE) / 2    # Mitte Filmbild
EB_KX = EB_X - EB_W / 2 - EB_LUECKE - EB_KB / 2
EB_Y = 304
EB_START = 0.2
EB_WECHSEL, EB_VORHER = 0.45, 0.75        # Hintergrund weich wechseln, dann steht er kurz allein
EB_VORLAGE, EB_VORLAGE_AUS = 1.5, 0.55    # Foto vorher stehen lassen, dann weich in den neuen Hintergrund
EB_KARTE, EB_FLUG, EB_PAUSE = 0.3, 0.75, 0.2
EB_TAUSCH_PAUSE, EB_TAUSCH = 0.5, 0.8     # Hintergrund tauschen, wenn alle Ebenen drin sind
EB_NACHHER = 1.3


def eb_kopf():
    V = M["ebenen"]
    return kopf_dauer(V["titel"], V["gruen"])


def eb_zeiten(e):
    """Zeitpunkte in einer Einstellung (ab ihrem Beginn): leerer Hintergrund steht, Ebenen beginnen, Tausch, Ende"""
    z = {"grund": EB_WECHSEL + ((EB_VORLAGE + EB_VORLAGE_AUS) if e.get("vorlage") else 0)}
    z["ebenen"] = z["grund"] + EB_VORHER
    z["tausch"] = z["ebenen"] + len(e["ebenen"]) * (EB_KARTE + EB_FLUG + EB_PAUSE) + EB_TAUSCH_PAUSE
    z["ende"] = (z["tausch"] + EB_TAUSCH if e.get("tausch") else z["tausch"] - EB_TAUSCH_PAUSE) + EB_NACHHER
    return z


def eb_takt(e):
    return eb_zeiten(e)["ende"]


def eb_dauer():
    return eb_kopf() + EB_START + sum(eb_takt(e) for e in M["ebenen"]["shots"]) + ST_AUS


def eb_grund(datei):
    return Image.open(os.path.join(STUDIO, datei)).convert("RGB").resize((EB_W * S, EB_H * S), Image.LANCZOS)


def eb_laden():
    """je Einstellung: Hintergrund (Filmbild-Größe ×S), Ebenen (RGBA, auf ihren Inhalt beschnitten, schon auf
    Zielgröße) mit Zielposition, dazu Foto vorher (Hochformat mittig auf unscharfem, dunklem Grund) und Tausch-Grund"""
    from PIL import ImageEnhance, ImageFilter
    D.ebenen = []
    for e in M["ebenen"]["shots"]:
        bg = eb_grund(e["grund"][0])
        lagen = []
        for datei, _, _, (cx, unten, hoehe, *hell) in e["ebenen"]:
            m = Image.open(os.path.join(STUDIO, datei)).convert("RGBA")
            m = m.crop(m.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())
            if hell:                          # an das Licht der Szene anpassen: dunkler und leicht eingefärbt
                al = m.getchannel("A")
                rgb = ImageEnhance.Brightness(m.convert("RGB")).enhance(hell[0])
                farbe = hell[1] if len(hell) > 1 else (0.85, 0.92, 1.1)
                rgb = Image.merge("RGB", [c.point(lambda v, k=k: min(255, int(v * k))) for c, k in zip(rgb.split(), farbe)])
                m = rgb.convert("RGBA"); m.putalpha(al)
            h = round(EB_H * S * hoehe); w = round(m.width * h / m.height)
            m = m.resize((w, h), Image.LANCZOS)
            lagen.append((m, EB_W * S * cx - w / 2, EB_H * S * unten - h))      # Bild, x, y im Filmbild (×S)
        vorlage = None
        if e.get("vorlage"):
            foto = Image.open(os.path.join(STUDIO, e["vorlage"][0])).convert("RGB")
            vorlage = ImageEnhance.Brightness(
                eb_grund(e["vorlage"][0]).filter(ImageFilter.GaussianBlur(18 * S))).enhance(0.45)
            fw = round(foto.width * EB_H * S / foto.height)
            vorlage.paste(foto.resize((fw, EB_H * S), Image.LANCZOS), ((EB_W * S - fw) // 2, 0))
        tausch = eb_grund(e["tausch"][0]) if e.get("tausch") else None
        D.ebenen.append(dict(bg=bg, lagen=lagen, vorlage=vorlage, tausch=tausch))


def eb_filmbild(nr, n_drin, grund=None):
    """Hintergrund mit den ersten n_drin Ebenen"""
    E = D.ebenen[nr]
    g = (grund or E["bg"]).convert("RGBA")
    for m, x, y in E["lagen"][:n_drin]:
        e = Image.new("RGBA", g.size, (0, 0, 0, 0)); e.paste(m, (int(x), int(y)), m)
        g = Image.alpha_composite(g, e)
    return g


def eb_ende(nr):
    E = D.ebenen[nr]
    return eb_filmbild(nr, len(E["lagen"]), E["tausch"])


def eb_karte(m, name, sek, hervor, deckend=False):
    """Ebenen-Karte: Schachbrett mit der Ebene (deckend: Bild füllt die Karte), darunter Name und echte Zeit"""
    k = Image.new("RGBA", (EB_KB * S, (EB_KH + 30) * S), (0, 0, 0, 0))
    feld = schachbrett(EB_KB * S, EB_KH * S, 11 * S).convert("RGBA")
    if deckend:
        feld = ImageOps.fit(m.convert("RGBA"), feld.size, Image.LANCZOS)
    else:
        d0 = m.copy(); d0.thumbnail(((EB_KB - 16) * S, (EB_KH - 14) * S), Image.LANCZOS)
        feld.alpha_composite(d0, ((feld.width - d0.width) // 2, (feld.height - d0.height) // 2))
    k.paste(feld, (0, 0), runde_ecken(feld, 10 * S))
    d = ImageDraw.Draw(k)
    d.rounded_rectangle([0, 0, EB_KB * S - 1, EB_KH * S - 1], radius=10 * S, outline=mix(RAND, LIME, hervor),
                        width=int(2 * S))
    f = font(15, "Bold")
    txt = f"{name} · {sek} s"
    d.text(((EB_KB * S - f.getlength(txt)) / 2, (EB_KH + 7) * S), txt, font=f, fill=mix(GRAU, TEXT, hervor))
    return k


def eb_schild(text_, farbe):
    f = font(15, "Bold")
    b = f.getlength(text_) + 22 * S
    k = Image.new("RGBA", (int(b), 28 * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    d.rounded_rectangle([0, 0, k.width - 1, k.height - 1], radius=14 * S, fill=(16, 17, 19, 215))
    d.text((11 * S, 5 * S), text_, font=f, fill=farbe)
    return k


def eb_zeile(text_, farbe, gr=15):
    fz = font(gr, "Bold")
    gt = Image.new("RGBA", (int(fz.getlength(text_)) + 8 * S, (gr + 11) * S), (0, 0, 0, 0))
    ImageDraw.Draw(gt).text((4 * S, 3 * S), text_, font=fz, fill=farbe)
    return gt


def szene_ebenen(bild, s, t, T):
    V = M["ebenen"]
    dauer = eb_dauer()
    aus = 1 - ease_in((s - (dauer - ST_AUS)) / ST_AUS)
    ueberschrift(bild, V["titel"], aus, s, gruen=V["gruen"])
    weg = ease_io(s / 0.5)                    # Grafikkarte und Startbild aus Schritt 5 blenden aus
    if weg < 1:
        sek = M["bild"][1]
        kg = karte_grafik(t, tempo=0.3, vram_f=1.0, luefter=None)
        setze(bild, kg, X_GPU4B - 60 * weg, CY, GPU_SK4, 1 - weg)
        ke = karte_ergebnis(D.bild, 1, 1, sek, zeit=(sek, 1), rahmen=1)
        setze(bild, ke, MITTE, CY, 1 - 0.1 * weg, 1 - weg)
    r = s - eb_kopf() - EB_START
    if r < 0:
        return
    shots = V["shots"]
    nr = 0
    while nr < len(shots) - 1 and r >= eb_takt(shots[nr]):
        r -= eb_takt(shots[nr]); nr += 1
    e, E, z = shots[nr], D.ebenen[nr], eb_zeiten(shots[nr])
    n = len(e["ebenen"])
    a = clamp((s - eb_kopf() - EB_START) / 0.4) * aus
    # Ablauf in dieser Einstellung
    r_eb = r - z["ebenen"]
    schritt = EB_KARTE + EB_FLUG + EB_PAUSE
    drin = 0 if r_eb < 0 else min(n, int((r_eb + EB_PAUSE) // schritt))
    flug_i, flug_p = None, 0.0
    if 0 <= r_eb < n * schritt:
        j = int(r_eb // schritt); u = r_eb - j * schritt
        if EB_KARTE <= u < EB_KARTE + EB_FLUG:
            flug_i, flug_p = j, ease_io((u - EB_KARTE) / EB_FLUG)
        drin = j if u < EB_KARTE + EB_FLUG else j + 1
    tausch_p = ease_io((r - z["tausch"]) / EB_TAUSCH) if e.get("tausch") else 0
    vorlage_p = None                           # 1 = Foto vorher voll zu sehen
    if E["vorlage"] is not None and r < z["grund"]:
        vorlage_p = 1 - ease_io((r - (z["grund"] - EB_VORLAGE_AUS)) / EB_VORLAGE_AUS)
    if vorlage_p == 1:
        film = E["vorlage"].convert("RGBA")
    else:
        film = eb_filmbild(nr, drin)
        if vorlage_p is not None:
            film = Image.blend(E["vorlage"].convert("RGBA"), film, 1 - vorlage_p)
        if tausch_p > 0:
            film = Image.blend(film, eb_ende(nr), tausch_p)
    if nr > 0 and r < EB_WECHSEL:              # weich aus der fertigen vorigen Einstellung in die neue
        film = Image.blend(eb_ende(nr - 1), film, ease_io(r / EB_WECHSEL))
    rahmen = Image.new("RGBA", film.size, (0, 0, 0, 0))
    rahmen.paste(film, (0, 0), runde_ecken(film, 14 * S))
    setze(bild, rahmen, EB_X, EB_Y, 1, a)
    # Name der Einstellung, Vorher/Nachher-Schild, Zeile unter dem Bild
    fertig = drin >= n and (not e.get("tausch") or tausch_p >= 1)
    a_t = a * (ease_io(r / EB_WECHSEL) if nr > 0 else 1)
    titel = eb_zeile(e["name"], TEXT, 20)
    setze(bild, titel, EB_X - EB_W / 2 + titel.width / S / 2 - 4, EB_Y - EB_H / 2 - 20, 1, a_t)
    schild = eb_schild("Nachher" if fertig else "Vorher", LIME if fertig else ROT)
    setze(bild, schild, EB_X - EB_W / 2 + 14 + schild.width / S / 2, EB_Y - EB_H / 2 + 26, 1, a)
    if vorlage_p is not None and vorlage_p > 0.5:
        unten = f"{e['vorlage'][1]} · {e['vorlage'][2]} s"
    elif tausch_p > 0.5:
        unten = f"Neuer Hintergrund · normal · {e['tausch'][2]} s"
    else:
        unten = f"Hintergrund · normal · {e['grund'][1]} s"
    gt = eb_zeile(unten, GRAU)
    setze(bild, gt, EB_X + EB_W / 2 - gt.width / S / 2 + 4, EB_Y + EB_H / 2 + 18, 1, a_t)
    # Karten links (untereinander mittig): Ebenen, beim Tausch dazu der neue Hintergrund; die aktuelle leuchtet
    karten = [(E["lagen"][j][0], name, sek, z["ebenen"] + j * schritt, flug_i == j or (j == drin - 1 and not fertig
              and not tausch_p), False) for j, (_, name, sek, _) in enumerate(e["ebenen"])]
    if e.get("tausch"):
        karten.append((E["tausch"], e["tausch"][1], e["tausch"][2], z["tausch"] - EB_KARTE, 0 < tausch_p < 1, True))
    hoch = EB_KH + 30 + 22
    y0 = EB_Y - (len(karten) * hoch - 22) / 2 + (EB_KH + 30) / 2
    for j, (m, name, sek, st, an, deckend) in enumerate(karten):
        ein = clamp((r - st) / EB_KARTE)
        if ein <= 0:
            continue
        k = eb_karte(m, name, sek, 1.0 if an else 0.35, deckend)
        setze(bild, k, EB_KX, y0 + j * hoch, 0.96 + 0.04 * ease_out(ein), a * ease_out(ein))
    if flug_i is not None:
        m, x, y = E["lagen"][flug_i]
        kx, ky = EB_KX, y0 + flug_i * hoch - 15             # Mitte des Schachbretts der Karte
        k_sk = min((EB_KB - 16) * S / m.width, (EB_KH - 14) * S / m.height)
        zx = EB_X - EB_W / 2 + (x + m.width / 2) / S
        zy = EB_Y - EB_H / 2 + (y + m.height / 2) / S
        cx, cy = kx + (zx - kx) * flug_p, ky + (zy - ky) * flug_p - 40 * math.sin(math.pi * flug_p)
        sk = k_sk + (1 - k_sk) * flug_p
        mm = m.resize((max(1, int(m.width * sk)), max(1, int(m.height * sk))), Image.LANCZOS)
        ebene = Image.new("RGBA", bild.size, (0, 0, 0, 0))
        ebene.paste(mm, (int(cx * S - mm.width / 2), int(cy * S - mm.height / 2)), mm)
        # was beim Landen über den Rand des Filmbilds ragt, blendet weich aus
        maske = Image.new("L", bild.size, int(255 * (1 - flug_p) ** 2))
        ImageDraw.Draw(maske).rounded_rectangle([(EB_X - EB_W / 2) * S, (EB_Y - EB_H / 2) * S,
                                                 (EB_X + EB_W / 2) * S - 1, (EB_Y + EB_H / 2) * S - 1],
                                                radius=14 * S, fill=255)
        al = Image.fromarray((np.asarray(ebene.getchannel("A"), np.uint16) * np.asarray(maske, np.uint16) // 255
                              * a).astype(np.uint8))
        ebene.putalpha(al)
        bild.alpha_composite(ebene)


# ---------- 6q Bearbeiten (Qwen-Image 2.1): drei Ausgangsbilder stehen da; unter jedem wird der Befehl getippt,
# dann wird nur der geänderte Teil grob und wieder scharf (wie bei FLUX „Weiter bearbeiten“), echte Zeiten
B3_START = 1.6          # nach der Überschrift: Ausgangsbilder stehen erst eine Weile (Hendrik 04.12.: „mehr Tag lassen“)


def b3_kopf():
    V = M["bearbeiten3"]
    return kopf_dauer(V["titel"], V["gruen"])


def b3_dauer():
    return b3_kopf() + B3_START + W7_TAKT * len(M["bearbeiten3"]["liste"]) + 0.6 + ST_AUS


def szene_bearbeiten3(bild, s, t, T):
    V = M["bearbeiten3"]
    plaetze = r7_plaetze(len(V["liste"]))
    dauer = b3_dauer()
    aus = 1 - ease_in((s - (dauer - ST_AUS)) / ST_AUS)
    ueberschrift(bild, V["titel"], aus, s, gruen=V["gruen"])
    b0 = b3_kopf()
    for i, (_, _, befehl, sek) in enumerate(V["liste"]):
        a = clamp((s - b0 + 0.2 - 0.12 * i) / 0.35) * aus
        if a <= 0:
            continue
        st = b0 + B3_START + i * W7_TAKT
        tipp = clamp((s - st) / W7_TIPP) if s > st else 0
        lauf = clamp((s - st - W7_TIPP) / W7_LAUF)
        zeit = None
        if s >= st + W7_TIPP:
            pos = sek * lauf
            wert = min(sek, int(pos))
            zeit = (wert, 1.0 if wert >= sek else clamp((pos - wert) / 0.5), sek)
        k = rahmen7(D.bearbeiten3[i].bild(ease_io(lauf)), befehl, tipp, zeit=zeit)
        setze(bild, k, plaetze[i], Y_R7, 0.97 + 0.03 * ease_out(a), a)


# ---------- 6c In die Bereiche hinein (Hendrik 03.12.): Kacheln per X wegklicken, Aufhänger links hochladen ----------
# Ablauf je Bereich (Sekunden ab Bereichsbeginn): X rechts, Mitte, links → leerer Platz mit Upload → Aufhänger lädt
# hoch → neue Überschrift (Stichwort grün mit Funkeln) → zwei weitere echte Bilder entstehen daneben.
BZ_KLICK0, BZ_KLICK_TAKT = 0.45, 0.5   # X-Klicks, immer von rechts nach links; graue Plätze bleiben stehen
BZ_UMBENENNEN = (0.35, 0.5)              # erster Bereich: alten Namen löschen, neuen tippen
FUNKELN = sys.argv[sys.argv.index("--funkeln") + 1] if "--funkeln" in sys.argv else "glanz"


def bz_plan(nr):
    """Ablauf eines Bereichs (Hendrik 03.12., ohne Upload):
    erster Bereich – sein Bild aus der Übersicht bleibt auf seinem Platz, die anderen werden weggeklickt, die neue
    Überschrift ploppt auf, das Bild bekommt einen neuen Namen, dann entstehen die freien Plätze von links nach rechts;
    weitere Bereiche – alle drei weg, Überschrift, dann entstehen drei neue Bilder (`mehr`) von links nach rechts."""
    b = M["bereiche"][nr]
    ai = b["anker"]
    anker = (("st", ai), b["anker_text"], M["staerken"][ai][2])
    mehr = [(("mehr", nr, j), txt, sek) for j, (_, txt, sek) in enumerate(b["mehr"])]
    if nr == 0:
        bleibt = ai
        slots = [None] * 3
        slots[bleibt] = anker
        frei = [i for i in range(3) if i != bleibt]
        for i, m in zip(frei, mehr):
            slots[i] = m
    else:          # drei neue Bilder (Hendrik 03.12.: das Übersichtsbild nicht noch einmal rechnen lassen)
        bleibt, slots, frei = None, (mehr if len(mehr) >= 3 else [anker] + mehr)[:3], [0, 1, 2]
    weg = [i for i in (2, 1, 0) if i != bleibt]
    klicks = [BZ_KLICK0 + k * BZ_KLICK_TAKT for k in range(len(weg))]
    kopf = klicks[-1] + 0.4
    nach_kopf = kopf + kopf_dauer(b["titel"], b.get("gruen"))
    umb = nach_kopf if bleibt is not None else None
    start = (nach_kopf + sum(BZ_UMBENENNEN) + 0.15 if umb is not None else nach_kopf) + ST_START
    return dict(bleibt=bleibt, slots=slots, fuellen=[(i, slots[i]) for i in frei], weg=weg, klicks=klicks,
                kopf=kopf, umb=umb, start=start, dauer=start + ST_TAKT * len(frei) + 0.3)


def erg_von(ref):
    return D.staerken[ref[1]] if ref[0] == "st" else D.bereiche[ref[1]][ref[2]]


def bz_dauer_eins(nr):
    return bz_plan(nr)["dauer"]


def bz_beginn(nr):
    return sum(bz_dauer_eins(i) for i in range(nr))


def bz_dauer():
    return bz_beginn(len(M["bereiche"])) + ST_AUS


def bz_lage():
    pl = r7_plaetze(3)
    oben = Y_R7 - (R7_HOEHE + 92) / 2
    return pl, oben


def bz_klickpunkte(nr):
    """(Zeit ab Bereichsbeginn, Ort) für die Maus: die X der weggeklickten Plätze"""
    pl, oben = bz_lage()
    P = bz_plan(nr)
    return [(t_, (pl[i] + R7_BB / 2 - 24, oben + 24)) for i, t_ in zip(P["weg"], P["klicks"])]


def _stern(d, cx, cy, r, farbe):
    """vierzackiger Funkelstern (Mitte cx, cy in Bildpunkten der Fläche)"""
    k = r * 0.22
    d.polygon([(cx, cy - r), (cx + k, cy - k), (cx + r, cy), (cx + k, cy + k), (cx, cy + r), (cx - k, cy + k),
               (cx - r, cy), (cx - k, cy - k)], fill=farbe)


def funkeln(n, wx0, wx1, ty, th, seit, art):
    """Funkeln über dem grünen Wort (wx0…wx1, ty…ty+th in Bildpunkten der Fläche n); seit = Sekunden seit Einblenden"""
    if seit is None or art == "aus":
        return
    if art == "glanz":            # breiter heller Streifen mit Schein fährt schräg über das Wort (alle 3,2 s), am Ende
        # ein Stern; Hendrik 03.12.: etwas stärker und minimal langsamer
        u = ((seit - 0.25) % 3.2) / 1.15 if seit > 0.25 else 9
        if u <= 1:
            mitte = wx0 - 50 * S + (wx1 - wx0 + 100 * S) * ease_io(u)
            yy, xx = np.mgrid[0:n.height, 0:n.width]
            abst = (xx - mitte - (ty + th - yy) * 0.45) / (36 * S)
            band = (np.clip(1 - np.abs(abst), 0, 1) ** 0.9 * 255).astype(np.float32)
            a = band * (np.asarray(n.getchannel("A"), np.float32) / 255)
            weiss = Image.new("RGBA", n.size, (255, 255, 245, 0))
            weiss.putalpha(Image.fromarray(a.astype(np.uint8)))
            n.alpha_composite(weiss.filter(ImageFilter.GaussianBlur(5 * S)))   # Schein um die Buchstaben
            n.alpha_composite(weiss)
        v = ((seit - 1.3) % 3.2) / 0.65 if seit > 1.3 else 9
        if v <= 1:
            gr = math.sin(math.pi * v) * 19 * S
            d = ImageDraw.Draw(n)
            _stern(d, wx1 - 2 * S, ty - 2 * S, gr, (255, 255, 240, 255))
            _stern(d, wx1 - 2 * S, ty - 2 * S, gr * 0.4, LIME + (255,))
        return
    if art == "sterne":           # fünf Sterne ploppen nacheinander am Wort auf, im Takt von 1,8 s
        orte = [(0.02, -0.15, 17), (0.98, -0.05, 21), (0.55, 1.05, 13), (0.30, -0.35, 11), (0.80, 1.15, 10)]
        hof = Image.new("RGBA", n.size, (0, 0, 0, 0))
        dh, d = ImageDraw.Draw(hof), ImageDraw.Draw(n)
        sterne = []
        for i, (fx, fy, r) in enumerate(orte):
            u = ((seit - 0.15 - 0.28 * i) % 1.8) / 0.7 if seit > 0.15 + 0.28 * i else 9
            if u > 1:
                continue
            gr = math.sin(math.pi * u) * r * S
            cx, cy = wx0 + (wx1 - wx0) * fx, ty + th * fy
            dh.ellipse([cx - gr * 0.8, cy - gr * 0.8, cx + gr * 0.8, cy + gr * 0.8], fill=LIME + (int(150 * math.sin(math.pi * u)),))
            sterne.append((cx, cy, gr))
        n.alpha_composite(hof.filter(ImageFilter.GaussianBlur(5 * S)))
        for cx, cy, gr in sterne:
            _stern(d, cx, cy, gr, (255, 255, 240, 255))
            _stern(d, cx, cy, gr * 0.4, LIME + (255,))
        return
    if art == "glitzer":          # weiches Leuchten hinter dem Wort, darin viele kleine funkelnde Punkte
        hof = Image.new("RGBA", n.size, (0, 0, 0, 0))
        dh = ImageDraw.Draw(hof)
        punkte_ = []
        for i in range(18):
            zf = random.Random(i * 31 + 7)
            fx, fy = zf.random(), zf.random()
            ph = (seit * 0.9 + i * 0.37) % 1.0
            st_ = math.sin(math.pi * ph / 0.5) if ph < 0.5 else 0.0
            if st_ < 0.05:
                continue
            cx, cy = wx0 + (wx1 - wx0) * fx, ty - th * 0.25 + th * 1.5 * fy
            punkte_.append((cx, cy, st_))
            r = 7 * S * st_
            dh.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 220, int(140 * st_)))
        n.alpha_composite(hof.filter(ImageFilter.GaussianBlur(3 * S)))
        d = ImageDraw.Draw(n)
        for cx, cy, st_ in punkte_:
            r = (1.6 + 1.6 * st_) * S
            d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 245, 255))
            if st_ > 0.55:
                _stern(d, cx, cy, r * 3.2, (255, 255, 245, 255))


# Überschrift Teil für Teil (Hendrik 03.12.): wie der Titel am Anfang – erstes Wort ploppt mittig auf, rückt nach
# links, das nächste kommt dazu … Grünes Stichwort und Modellname ploppen jeweils als Ganzes („Krea 2 Turbo“ – bumm).
KOPF_TAKT = 0.4
KOPF_POP = 0.35


def kopf_teile(text_, gruen=None):
    ganz = [g for g in (gruen, M["name"]) if g and g in text_]
    teile, rest = [], text_.strip()
    while rest:
        treffer = next((g for g in ganz if rest.startswith(g)), None)
        teil = treffer or rest.split(" ", 1)[0]
        teile.append(teil)
        rest = rest[len(teil):].strip()
    return teile


def kopf_dauer(text_, gruen=None):
    return KOPF_TAKT * (len(kopf_teile(text_, gruen)) - 1) + KOPF_POP + 0.15


def _kopf_stueck(teil, ist_gruen, seit):
    f = font(30, "Bold")
    rand = 22
    n = Image.new("RGBA", (int(f.getlength(teil)) + 2 * rand * S, (44 + 2 * rand) * S), (0, 0, 0, 0))
    x0, y0 = rand * S, rand * S
    if not ist_gruen:
        ImageDraw.Draw(n).text((x0, y0), teil, font=f, fill=TEXT)
        return n
    wx0, wx1 = x0, x0 + f.getlength(teil)
    if FUNKELN == "glitzer":       # Leuchten hinter dem Wort
        glow = Image.new("RGBA", n.size, (0, 0, 0, 0))
        ImageDraw.Draw(glow).text((wx0, y0), teil, font=f, fill=LIME + (int(200 + 55 * math.sin(seit * 3)),))
        g = glow.filter(ImageFilter.GaussianBlur(6 * S))
        n.alpha_composite(g); n.alpha_composite(g)
    wort = Image.new("RGBA", n.size, (0, 0, 0, 0))
    ImageDraw.Draw(wort).text((wx0, y0), teil, font=f, fill=LIME)
    top, unten = f.getbbox(teil)[1], f.getbbox(teil)[3]
    funkeln(wort, wx0, wx1, y0 + top, unten - top, seit, FUNKELN if FUNKELN != "glitzer" else "aus")
    n.alpha_composite(wort)
    if FUNKELN == "glitzer":
        funkeln(n, wx0, wx1, y0 + top, unten - top, seit, "glitzer")
    return n


def ueberschrift(bild, text_, a, s, gruen=None):
    """Überschrift oben mittig; s = Sekunden seit Beginn. Die sichtbaren Teile stehen immer mittig, jeder neue Teil
    ploppt auf und schiebt die Gruppe weich nach links. Das grüne Stichwort funkelt (--funkeln glanz|sterne|glitzer|aus)."""
    if a <= 0.01 or s < 0:
        return
    f = font(30, "Bold")
    teile = kopf_teile(text_, gruen)
    lage, pos = [], 0
    for tl in teile:
        i = text_.index(tl, pos)
        lage.append((f.getlength(text_[:i]) / S, f.getlength(text_[:i + len(tl)]) / S))
        pos = i + len(tl)

    def versatz(n):          # n Teile sichtbar: deren Mitte liegt auf MITTE
        return MITTE - (lage[0][0] + lage[n - 1][1]) / 2

    v = versatz(1)
    for n in range(2, len(teile) + 1):
        v += (versatz(n) - versatz(n - 1)) * ease_io((s - KOPF_TAKT * (n - 1) + 0.05) / 0.35)
    for i, tl in enumerate(teile):
        st = KOPF_TAKT * i
        if s < st:
            continue
        stueck = _kopf_stueck(tl, tl == gruen, s - st)
        setze(bild, stueck, v + (lage[i][0] + lage[i][1]) / 2, 42 + 8 * (1 - ease_out((s - st) / 0.3)),
              ease_back((s - st) / KOPF_POP), clamp((s - st) / 0.15) * a)


def fertige_kachel(erg, text_, sek, x_hover=None, sichtbar=1.0):
    return rahmen7(erg.roh, text_, sichtbar, zeit=(sek, 1, sek), x_hover=x_hover)


def szene_bereiche(bild, s, t, T):
    pl, oben = bz_lage()
    nr = 0
    while nr < len(M["bereiche"]) - 1 and s >= bz_beginn(nr + 1):
        nr += 1
    b = M["bereiche"][nr]
    P = bz_plan(nr)
    s1 = s - bz_beginn(nr)
    aus = 1 - ease_in((s - (bz_dauer() - ST_AUS)) / ST_AUS)
    # was vorher stand: die Übersicht bzw. der vorige Bereich
    if nr == 0:
        vorher = [(("st", i), txt, sek) for i, (_, txt, sek) in enumerate(M["staerken"])]
        alt, alt_g, alt_s = st_titel(), M.get("staerken_gruen"), st_dauer() + s1
    else:
        VP, vb = bz_plan(nr - 1), M["bereiche"][nr - 1]
        vorher = VP["slots"]
        alt, alt_g, alt_s = vb["titel"], vb.get("gruen"), VP["dauer"] - VP["kopf"] + s1
    # alte Überschrift bleibt, bis weggeklickt ist; dann ploppt die neue Wort für Wort auf
    ueberschrift(bild, alt, 1 - clamp((s1 - P["klicks"][-1] - 0.1) / 0.25), alt_s, gruen=alt_g)
    ueberschrift(bild, b["titel"], aus, s1 - P["kopf"], gruen=b.get("gruen"))
    weg_t = dict(zip(P["weg"], P["klicks"]))
    # freie Plätze: grau, bis dort getippt wird; dann Uhr, dann Bild (wie in der Übersicht), links → rechts
    for k, (i, (ref, txt, sek)) in enumerate(P["fuellen"]):
        if s1 > weg_t[i] + 0.05:
            u = s1 - (P["start"] + k * ST_TAKT)
            setze(bild, kachel_entsteht(erg_von(ref), txt, sek, max(0.0, u)), pl[i], Y_R7, 1, aus)
    # erster Bereich: das Bild bleibt stehen und bekommt einen neuen Namen (alten löschen, neuen tippen)
    if P["bleibt"] is not None:
        i = P["bleibt"]
        ref, txt, sek = P["slots"][i]
        r, (d0, d1) = s1 - P["umb"], BZ_UMBENENNEN
        if r < 0:
            k = fertige_kachel(erg_von(ref), vorher[i][1], sek)
        elif r < d0:
            k = fertige_kachel(erg_von(ref), vorher[i][1], sek, sichtbar=1 - r / d0)
        else:
            k = fertige_kachel(erg_von(ref), txt, sek, sichtbar=(r - d0) / d1)
        setze(bild, k, pl[i], Y_R7, 1, aus)
    # die alten Bilder obendrauf: X erscheint, Maus klickt, Bild verschwindet, der graue Platz bleibt
    for i in P["weg"]:
        klick = weg_t[i]
        weg = ease_in((s1 - klick - 0.05) / 0.3)
        if weg >= 1:
            continue
        ref, txt, sek = vorher[i]
        x_h = (1.0 if s1 > klick - 0.12 else 0.0) if s1 > klick - 0.45 else None
        setze(bild, fertige_kachel(erg_von(ref), txt, sek, x_hover=x_h), pl[i], Y_R7, 1 - 0.06 * weg, 1 - weg)


# ---------- 6d Fassung „Rattern“ (Hendrik 03.12. abends) ----------
# Übersicht: je Thema tippen, dann zählt die Uhr bis Ø hoch und dabei rattern echte Bilder durch (3/s), das letzte
# bleibt kurz stehen, dann grau mit Pause-Zeichen; danach das nächste Thema rechts daneben.
# Danach je Thema „Mehr …“: Überschrift, drei Karten rattern wie ein Spielautomat, große Ø-Uhr darunter, ausblenden.
RT_TEMPO = 3            # Bilder pro Sekunde (Hendrik: 3 fühlt sich am besten an)
RT_LAUF = 3.0           # so lange zählt die Uhr bis Ø hoch, so lange rattert es
RT_HALT, RT_GRAU = 0.45, 0.3
RT_TAKT = W7_TIPP + RT_LAUF + RT_HALT + RT_GRAU + 0.1
MEHR_WEG = 0.45         # Übersicht ausblenden
MEHR_HALT, MEHR_AUS = 0.8, 0.35
_RT = {}


def rt_bild(datei, grau=0.0):
    """Kachelbild 7:9 (mittig beschnitten); grau = 0..1 ausgegraut"""
    if datei not in _RT:
        im = Image.open(os.path.join(STUDIO, datei)).convert("RGB")
        z = R7_BB / R7_HOEHE
        if im.width / im.height > z:
            b = round(im.height * z); x0 = (im.width - b) // 2; im = im.crop((x0, 0, x0 + b, im.height))
        else:
            h = round(im.width / z); y0 = (im.height - h) // 2; im = im.crop((0, y0, im.width, y0 + h))
        im = im.resize((R7_BB * S, R7_HOEHE * S), Image.LANCZOS)
        g = im.convert("L").convert("RGB")
        g = Image.blend(Image.new("RGB", im.size, (30, 32, 36)), g, 0.45)
        _RT[datei] = (im, g)
    farbe, g = _RT[datei]
    return farbe if grau <= 0 else (g if grau >= 1 else Image.blend(farbe, g, grau))


def rt_schnitt(thema):
    z = [sek for _, sek in M["ratter"]["themen"][thema]]
    return round(sum(z) / len(z))


def rt_folge(thema, karte=0, karten=1, ende=None):
    """Reihenfolge der durchratternden Bilder; ende = Bild, auf dem es stehen bleibt"""
    alle = [d for d, _ in M["ratter"]["themen"][thema]]
    n = int(RT_LAUF * RT_TEMPO)
    if ende is not None:
        rest = [d for d in alle if d != ende]
        random.Random(thema).shuffle(rest)
        return rest[:n - 1] + [ende]
    random.Random(thema + "mehr").shuffle(alle)
    versatz = karte * len(alle) // karten
    return [alle[(versatz + k) % len(alle)] for k in range(n)]


def rt_zeit(sek, u):
    pos = sek * clamp(u / RT_LAUF)
    wert = min(sek, int(pos))
    return (wert, 1.0 if wert >= sek else clamp((pos - wert) / 0.5), sek)


def pause_zeichen(k, a):
    """zwei Balken ohne Kreis (Hendrik) mittig aufs Bild der Kachel"""
    if a <= 0:
        return
    d = ImageDraw.Draw(k)
    cx, cy, bb, hh, luecke = R7_BB * S / 2, R7_HOEHE * S / 2, 16 * S, 62 * S, 16 * S
    for x in (cx - luecke / 2 - bb, cx + luecke / 2):
        d.rounded_rectangle([x, cy - hh / 2, x + bb, cy + hh / 2], radius=5 * S, fill=(235, 235, 235, int(235 * a)))


def rt_uebersicht_dauer():
    return st_kopf() + ST_START + RT_TAKT * len(M["ratter"]["uebersicht"]) + 0.3


def rt_kachel_uebersicht(thema, u):
    """u = Sekunden seit Beginn des Tippens"""
    sek = rt_schnitt(thema)
    if u < W7_TIPP:
        return rahmen7(None, thema, clamp(u / W7_TIPP), leer=True)
    r = u - W7_TIPP
    folge = rt_folge(thema, ende=M["ratter"]["themen"][thema][-1][0])
    datei = folge[min(len(folge) - 1, int(r * RT_TEMPO))]
    grau = clamp((r - RT_LAUF - RT_HALT) / RT_GRAU)
    k = rahmen7(rt_bild(datei, ease_io(grau)), thema, 1, zeit=rt_zeit(sek, r), schnitt=True)
    pause_zeichen(k, ease_out(grau))
    return k


def szene_ratter(bild, s, t, T):
    """Übersicht: Überschrift wie bisher, dann je Thema rattern → grau + Pause"""
    themen = M["ratter"]["uebersicht"]
    plaetze = r7_plaetze(len(themen))
    ueberschrift(bild, st_titel(), 1.0, s, gruen=M.get("staerken_gruen"))
    weg = ease_io(s / 0.5)                    # Grafikkarte und erstes Bild aus Schritt 5 blenden aus
    if weg < 1:
        sek = M["bild"][1]
        kg = karte_grafik(t, tempo=0.3, vram_f=1.0, luefter=None)
        setze(bild, kg, X_GPU4B - 60 * weg, CY, GPU_SK4, 1 - weg)
        ke = karte_ergebnis(D.bild, 1, 1, sek, zeit=(sek, 1), rahmen=1)
        setze(bild, ke, MITTE, CY, 1 - 0.1 * weg, 1 - weg)
    b0 = st_kopf()
    for i, thema in enumerate(themen):
        a_leer = clamp((s - b0 + 0.15 - 0.1 * i) / 0.3)
        u = s - (b0 + ST_START + i * RT_TAKT)
        setze(bild, rt_kachel_uebersicht(thema, max(0.0, u)), plaetze[i], Y_R7, 1, a_leer)


def mehr_thema_dauer(thema):
    return kopf_dauer("Mehr " + thema, thema) + 0.25 + RT_LAUF + MEHR_HALT + MEHR_AUS


def mehr_dauer():
    return MEHR_WEG + sum(mehr_thema_dauer(th) for th in M["ratter"]["mehr"])


def gross_schnitt(wert, p, sek):
    """große Ø-Uhr unter den Karten: Ø  [Klapptafel]  SEC"""
    st_ = max(2, len(str(sek)))
    tafel = (klapp_tafel(f"{max(0, wert - 1):{st_}d}", f"{wert:{st_}d}", p, b=30, h=42, px=32) if p < 1
             else klapp_tafel(f"{wert:{st_}d}", f"{wert:{st_}d}", 1, b=30, h=42, px=32))
    fo, fz = font(30, "Bold"), font(20, "Bold")
    ob, sb = fo.getlength("Ø "), fz.getlength(" SEC")
    k = Image.new("RGBA", (int(ob + tafel.width + sb + 8 * S), tafel.height), (0, 0, 0, 0))
    d = ImageDraw.Draw(k)
    d.text((0, (tafel.height - fo.getbbox("Ø")[3]) / 2), "Ø", font=fo, fill=GRAU)
    k.alpha_composite(tafel, (int(ob), 0))
    d.text((ob + tafel.width + 6 * S, (tafel.height - fz.getbbox("Zg")[3]) / 2), "SEC", font=fz, fill=GRAU)
    return k


def szene_mehr(bild, s, t, T):
    themen = M["ratter"]["mehr"]
    plaetze = r7_plaetze(3)
    # Übersicht (alles grau mit Pause) blendet aus
    if s < MEHR_WEG:
        a = 1 - ease_in(s / MEHR_WEG)
        s0 = rt_uebersicht_dauer() + s
        ueberschrift(bild, st_titel(), a, s0, gruen=M.get("staerken_gruen"))
        for i, th in enumerate(M["ratter"]["uebersicht"]):
            setze(bild, rt_kachel_uebersicht(th, 99.0), plaetze[i], Y_R7, 1 - 0.04 * (1 - a), a)
        return
    s1, nr = s - MEHR_WEG, 0
    while nr < len(themen) - 1 and s1 >= mehr_thema_dauer(themen[nr]):
        s1 -= mehr_thema_dauer(themen[nr]); nr += 1
    thema = themen[nr]
    titel = "Mehr " + thema
    kd = kopf_dauer(titel, thema)
    dauer = mehr_thema_dauer(thema)
    aus = 1 - ease_in((s1 - (dauer - MEHR_AUS)) / MEHR_AUS)
    ueberschrift(bild, titel, aus, s1, gruen=thema)
    r = s1 - kd - 0.25                       # ab hier zählt die Uhr und es rattert
    ein = clamp((s1 - kd + 0.1) / 0.3) * aus
    if ein <= 0:
        return
    for j in range(3):
        folge = rt_folge(thema, j, 3)
        datei = folge[min(len(folge) - 1, max(0, int(r * RT_TEMPO)))]
        k = rahmen7(rt_bild(datei), None, 0)
        setze(bild, k, plaetze[j], Y_R7, 1, ein)
    sek = rt_schnitt(thema)
    uhr = gross_schnitt(*rt_zeit(sek, max(0.0, r)))
    oben = Y_R7 - (R7_HOEHE + 92) / 2
    setze(bild, uhr, MITTE, oben + R7_HOEHE + 40, 1, ein)


# ---------- 6e Fassung „Alles“ (Hendrik 03.12. nachts): Anzeigetafel mit vielen kleinen Klappen, dann Bilderwand ----------
VF_B, VF_H = 300, 386       # große Karte
VF_TOP = 74
VF_TAKT, VF_KLAPP, VF_STUFE = 0.5, 0.3, 0.03     # 2 Bilder/s; eine Klappe 0,3 s; Welle von oben links nach unten rechts
VF_SP, VF_ZE = 4, 5
VF_HALT = 0.7
WD_SP, WD_ZE, WD_B, WD_LUECKE, WD_TOP = 10, 3, 100, 10, 88     # unten rechts bleibt Platz für die Maus
WD_H = round(WD_B * 9 / 7)
WD_START, WD_WELLE, WD_HALT = 0.15, 0.05, 1.6
FUGE = (10, 10, 12)
_VF = {}


def zuschnitt(datei, b, h):
    """Bild mittig auf b:h beschnitten, in S-Pixeln"""
    if (datei, b) not in _VF:
        im = Image.open(os.path.join(STUDIO, datei)).convert("RGB")
        z = b / h
        if im.width / im.height > z:
            bb = round(im.height * z); x0 = (im.width - bb) // 2; im = im.crop((x0, 0, x0 + bb, im.height))
        else:
            hh = round(im.width / z); y0 = (im.height - hh) // 2; im = im.crop((0, y0, im.width, y0 + hh))
        _VF[(datei, b)] = im.resize((b * S, h * S), Image.LANCZOS)
    return _VF[(datei, b)]


def _dunkel(im, f):
    return Image.eval(im, lambda v: int(v * (1 - f))) if f > 0.005 else im


def klappe(alt, neu, p, fuge=True):
    """eine Fallblatt-Klappe: die obere Hälfte des alten Bildes kippt nach unten, dahinter liegt das neue"""
    w, h = alt.size
    m = h // 2
    p = clamp(p)
    if p <= 0 or p >= 1:
        out = (alt if p <= 0 else neu).copy()
    else:
        out = Image.new("RGB", (w, h))
        c = math.cos(math.pi * p)
        out.paste(_dunkel(neu.crop((0, 0, w, m)), 0.45 * max(0.0, c)), (0, 0))
        out.paste(_dunkel(alt.crop((0, m, w, h)), 0.35 * max(0.0, -c)), (0, m))
        fh = max(1, int(m * abs(c)))
        if p < 0.5:
            out.paste(_dunkel(alt.crop((0, 0, w, m)).resize((w, fh)), 0.5 * (1 - c)), (0, m - fh))
        else:
            out.paste(_dunkel(neu.crop((0, m, w, h)).resize((w, fh)), 0.5 * (1 + c)), (0, m))
    if fuge:
        ImageDraw.Draw(out).rectangle([0, m - 1, w, m + 1], fill=FUGE)
    return out


def klapp_gitter(alt, neu, u):
    """viele kleine Klappen (Hendrik 03.12.): 4 × 5 Felder, Welle von oben links nach unten rechts"""
    w, h = alt.size
    out = Image.new("RGB", (w, h))
    for r in range(VF_ZE):
        for c in range(VF_SP):
            box = (w * c // VF_SP, h * r // VF_ZE, w * (c + 1) // VF_SP, h * (r + 1) // VF_ZE)
            p = (u - (r + c) * VF_STUFE) / VF_KLAPP
            out.paste(klappe(alt.crop(box), neu.crop(box), p), box[:2])
    d = ImageDraw.Draw(out)
    for c in range(1, VF_SP):
        d.rectangle([w * c // VF_SP - 1, 0, w * c // VF_SP + 1, h], fill=FUGE)
    return out


def vf_schild(text_):
    f = font(24, "Bold")
    b = Image.new("RGB", (200 * S, 44 * S), (36, 38, 42))
    ImageDraw.Draw(b).text((b.width / 2 - f.getlength(text_) / 2, (b.height - f.getbbox("Zg")[3]) / 2), text_,
                           font=f, fill=TEXT)
    return b


def vf_kopf():
    return kopf_dauer(M["vielfalt"]["titel"], M["vielfalt"]["gruen"])


def vf_dauer():
    n = len(M["vielfalt"]["bilder"])
    return vf_kopf() + 0.1 + 0.6 + (n - 1) * VF_TAKT + VF_KLAPP + VF_STUFE * (VF_SP + VF_ZE - 2) + VF_HALT


def vf_karte(s):
    """große Karte + Zeile darunter (Thema-Schild, Sekunden) zum Zeitpunkt s der Szene"""
    B = M["vielfalt"]["bilder"]
    r = s - (vf_kopf() + 0.1 + 0.6)
    k = int(math.floor(r / VF_TAKT)) + 1 if r >= 0 else 0      # k-ter Wechsel (1 …) läuft oder ist durch
    k = min(k, len(B) - 1)
    u = r - (k - 1) * VF_TAKT if k > 0 else -1.0
    alt, neu = B[max(0, k - 1)], B[k]
    a_img, n_img = zuschnitt(alt[0], VF_B, VF_H), zuschnitt(neu[0], VF_B, VF_H)
    bild = klapp_gitter(a_img, n_img, u) if k > 0 else n_img
    breit = (VF_B + 140) * S                    # Platz für Schild + Sekunden unter der Karte
    karte = Image.new("RGBA", (breit, (VF_H + 70) * S), (0, 0, 0, 0))
    karte.paste(bild, ((breit - bild.width) // 2, 0), runde_ecken(bild.convert("RGBA"), 16 * S))
    p = (u - 0.05) / VF_KLAPP if k > 0 else 1.0
    sch = klappe(vf_schild(alt[1]), vf_schild(neu[1]), p)
    st_ = 3 if max(x[2] for x in B) >= 100 else 2
    tafel = klapp_tafel(f"{alt[2]:{st_}d}", f"{neu[2]:{st_}d}", clamp(p), b=26, h=36, px=28)
    fz = font(18, "Bold")
    zeile = sch.width + 18 * S + tafel.width + fz.getlength(" SEC")
    x0 = (karte.width - zeile) / 2
    y0 = (VF_H + 20) * S
    karte.paste(sch, (int(x0), y0), runde_ecken(sch.convert("RGBA"), 6 * S))
    tx = int(x0 + sch.width + 18 * S)
    karte.alpha_composite(tafel, (tx, y0 + (sch.height - tafel.height) // 2))
    ImageDraw.Draw(karte).text((tx + tafel.width + 6 * S, y0 + (sch.height - fz.getbbox("Zg")[3]) / 2), "SEC",
                               font=fz, fill=GRAU)
    return karte


def szene_vielfalt(bild, s, t, T):
    V = M["vielfalt"]
    ueberschrift(bild, V["titel"], 1.0, s, gruen=V["gruen"])
    weg = ease_io(s / 0.5)                    # Grafikkarte und Surferin aus Schritt 5 blenden aus
    if weg < 1:
        sek = M["bild"][1]
        kg = karte_grafik(t, tempo=0.3, vram_f=1.0, luefter=None)
        setze(bild, kg, X_GPU4B - 60 * weg, CY, GPU_SK4, 1 - weg)
        ke = karte_ergebnis(D.bild, 1, 1, sek, zeit=(sek, 1), rahmen=1)
        setze(bild, ke, MITTE, CY, 1 - 0.1 * weg, 1 - weg)
    ein = clamp((s - vf_kopf() + 0.1) / 0.35)
    if ein > 0:
        k = vf_karte(s)
        setze(bild, k, MITTE, VF_TOP + k.height / S / 2, 0.96 + 0.04 * ease_out(ein), ein)


def wd_dauer():
    return WD_START + WD_WELLE * (WD_SP + WD_ZE - 2) + VF_KLAPP + WD_HALT + ST_AUS


def szene_wand(bild, s, t, T):
    V = M["vielfalt"]
    aus = 1 - ease_in((s - (wd_dauer() - ST_AUS)) / ST_AUS)
    ueberschrift(bild, V["titel"], aus, vf_dauer() + s, gruen=V["gruen"])
    a = 1 - ease_in(s / 0.35)                 # große Karte geht
    if a > 0:
        k = vf_karte(vf_dauer())
        setze(bild, k, MITTE, VF_TOP + k.height / S / 2, 1 - 0.05 * (1 - a), a)
    breite = WD_SP * WD_B + (WD_SP - 1) * WD_LUECKE
    x0 = MITTE - breite / 2
    leer = Image.new("RGB", (WD_B * S, WD_H * S), (30, 32, 36))
    for i, datei in enumerate(V["wand"][:WD_SP * WD_ZE]):
        r, c = divmod(i, WD_SP)
        p = (s - WD_START - (r + c) * WD_WELLE) / VF_KLAPP
        if p <= -0.6:
            continue
        kb = klappe(leer, zuschnitt(datei, WD_B, WD_H), p, fuge=p < 1)
        kk = Image.new("RGBA", kb.size, (0, 0, 0, 0))
        kk.paste(kb, (0, 0), runde_ecken(kb.convert("RGBA"), 8 * S))
        setze(bild, kk, x0 + c * (WD_B + WD_LUECKE) + WD_B / 2, WD_TOP + r * (WD_H + WD_LUECKE) + WD_H / 2, 1,
              clamp((p + 0.6) / 0.6) * aus)


# ---------- 6e2 Fassung 3b (Hendrik 03.12. spät): links eine Liste grauer Tafeln, die nacheinander das Thema zeigen,
# rechts klappt das große Bild mit, darunter fest die Sekunden; danach mehrere 30er-Wände, bis alle Favoriten durch sind
TF_SP, TF_ZE = 2, 7                     # Tafeln: 2 Spalten × 7 Zeilen (13 Themen)
TF_B, TF_H, TF_L = 160, 48, 8
TF_ABSTAND = 40                         # zwischen Liste und Karte
TF_HALT = 1.3
_TF_LISTE_B = TF_SP * TF_B + (TF_SP - 1) * TF_L
TF_X = MITTE - (_TF_LISTE_B + TF_ABSTAND + VF_B) / 2
TF_KX = TF_X + _TF_LISTE_B + TF_ABSTAND


def tf_y(n):
    """oberer Rand der Liste: mittig zur Bildhöhe daneben (Hendrik 04.12.: auch bei weniger Themen, z. B. Qwen mit 10)"""
    ze = min(TF_ZE, -(-n // TF_SP))
    return VF_TOP + (VF_H - (ze * TF_H + (ze - 1) * TF_L)) / 2


def tf_platz(i, n):
    """Tafel i von n: zeilenweise links/rechts; bleibt am Ende eine allein, wird sie so breit wie beide (Hendrik)"""
    r, c = divmod(i, TF_SP)
    if n % TF_SP and i == n - 1:
        return _TF_LISTE_B, TF_X + _TF_LISTE_B / 2, tf_y(n) + r * (TF_H + TF_L) + TF_H / 2
    return TF_B, TF_X + c * (TF_B + TF_L) + TF_B / 2, tf_y(n) + r * (TF_H + TF_L) + TF_H / 2


def tf_schild(text_, breite=TF_B):
    f = font(21, "Bold")
    b = Image.new("RGB", (int(breite * S), TF_H * S), (36, 38, 42))
    if text_:
        ImageDraw.Draw(b).text((b.width / 2 - f.getlength(text_) / 2, (b.height - f.getbbox("Zg")[3]) / 2), text_,
                               font=f, fill=TEXT)
    return b


def tf_start():
    return vf_kopf() + 0.1 + 0.5


def tf_dauer():
    n = len(M["vielfalt"]["bilder"])
    return tf_start() + (n - 1) * VF_TAKT + VF_KLAPP + VF_STUFE * (VF_SP + VF_ZE - 2) + TF_HALT


def tf_zustand(s):
    """k = laufender Wechsel (0 = erstes Bild klappt aus dem Grau), u = Sekunden seit dessen Beginn"""
    r = s - tf_start()
    if r < 0:
        return -1, -1.0
    k = min(int(r // VF_TAKT), len(M["vielfalt"]["bilder"]) - 1)
    return k, r - k * VF_TAKT


def tf_bild(s, a, skala=1.0):
    """Liste + Karte + Sekunden zum Zeitpunkt s in das Bild a (Deckkraft) setzen"""
    B = M["vielfalt"]["bilder"]
    k, u = tf_zustand(s)
    n = min(len(B), TF_SP * TF_ZE)
    for i, (_, name, _) in enumerate(B[:n]):
        breite, x, y = tf_platz(i, n)
        leer_s = tf_schild("", breite)
        p = (u - 0.04) / VF_KLAPP if i == k else (1.0 if i < k else 0.0)
        sch = klappe(leer_s, tf_schild(name, breite), p, fuge=p < 1) if p > 0 else leer_s   # fertig: Text ohne Fuge
        kk = Image.new("RGBA", sch.size, (0, 0, 0, 0))
        kk.paste(sch, (0, 0), runde_ecken(sch.convert("RGBA"), 7 * S))
        setze(bild_ziel[0], kk, x, y, skala, a)
    leer = Image.new("RGB", (VF_B * S, VF_H * S), (30, 32, 36))
    if k < 0:
        karte = leer
    else:
        alt = zuschnitt(B[k - 1][0], VF_B, VF_H) if k > 0 else leer
        karte = klapp_gitter(alt, zuschnitt(B[k][0], VF_B, VF_H), u)
    kk = Image.new("RGBA", karte.size, (0, 0, 0, 0))
    kk.paste(karte, (0, 0), runde_ecken(karte.convert("RGBA"), 16 * S))
    setze(bild_ziel[0], kk, TF_KX + VF_B / 2, VF_TOP + VF_H / 2, skala, a)
    # Sekunden fest unter dem Bild (kein Hochzählen), wechseln mitten im Umklappen
    j = k if (k >= 0 and u >= VF_KLAPP * 0.5) else k - 1
    if j >= 0:
        fz, fe = font(30, "Bold"), font(18, "Bold")
        zahl, einheit = str(B[j][2]), " SEC"
        z = Image.new("RGBA", (int(fz.getlength(zahl) + fe.getlength(einheit)) + 6 * S, 40 * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(z)
        d.text((2 * S, 2 * S), zahl, font=fz, fill=TEXT)
        d.text((2 * S + fz.getlength(zahl), 2 * S + fz.getbbox("0")[3] - fe.getbbox("0")[3]), einheit, font=fe, fill=GRAU)
        setze(bild_ziel[0], z, TF_KX + VF_B / 2, VF_TOP + VF_H + 30, skala, a)


bild_ziel = [None]


def szene_tafeln(bild, s, t, T):
    V = M["vielfalt"]
    ueberschrift(bild, V["titel"], 1.0, s, gruen=V["gruen"])
    weg = ease_io(s / 0.5)                    # Grafikkarte und Surferin aus Schritt 5 blenden aus
    if weg < 1 and VORHER.get("tafeln", "rechnen") == "rechnen":     # nur wenn die Karte direkt davor stand
        sek = M["bild"][1]
        kg = karte_grafik(t, tempo=0.3, vram_f=1.0, luefter=None)
        setze(bild, kg, X_GPU4B - 60 * weg, CY, GPU_SK4, 1 - weg)
        ke = karte_ergebnis(D.bild, 1, 1, sek, zeit=(sek, 1), rahmen=1)
        setze(bild, ke, MITTE, CY, 1 - 0.1 * weg, 1 - weg)
    ein = clamp((s - vf_kopf() + 0.1) / 0.35)
    if ein > 0:
        bild_ziel[0] = bild
        tf_bild(s, ein, 0.96 + 0.04 * ease_out(ein))


WN_SCHRITT = 0.07          # Hendrik 04.12.: Kachel für Kachel, Zeile für Zeile von links oben, dann wieder von vorn
WN_START, WN_HALT = 0.9, 1.6          # Wand startet, wenn „Eigene Ergebnisse“ steht
WN_KOPF = 0.35            # ab hier ploppt „Eigene Ergebnisse mit …“ auf
_WN = {}


def wn_v():
    """Wand-Einstellungen: bei Krea Teil von „vielfalt“ (nach den Tafeln), bei FLUX eigene (nach den Werkzeugen)"""
    return M.get("vielfalt") or M["waende_eigen"]


def wn_liste():
    if "l" not in _WN:
        import json
        _WN["l"] = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), wn_v()["waende"]),
                                  encoding="utf-8"))
    return _WN["l"]


def wn_dauer():
    return WN_START + len(wn_liste()) * WN_SCHRITT + VF_KLAPP + WN_HALT + ST_AUS


def szene_waende(bild, s, t, T):
    V = wn_v()
    L = wn_liste()
    n_pl = WD_SP * WD_ZE
    aus = 1 - ease_in((s - (wn_dauer() - ST_AUS)) / ST_AUS)
    if "titel" not in V:                      # ohne Tafeln davor: nur die neue Überschrift
        ueberschrift(bild, V["waende_titel"], aus, s - WN_KOPF, gruen=V.get("waende_gruen"))
    elif V.get("waende_titel"):                 # alte Überschrift blendet aus, die neue ploppt Teil für Teil auf
        ueberschrift(bild, V["titel"], 1 - ease_in(s / 0.3), tf_dauer() + s, gruen=V["gruen"])
        ueberschrift(bild, V["waende_titel"], aus, s - WN_KOPF, gruen=V.get("waende_gruen"))
    else:
        ueberschrift(bild, V["titel"], aus, tf_dauer() + s, gruen=V["gruen"])
    a = 1 - ease_in(s / 0.35)                 # Liste und große Karte gehen
    if a > 0 and "titel" in V:
        bild_ziel[0] = bild
        tf_bild(tf_dauer(), a, 1 - 0.05 * (1 - a))
    breite = WD_SP * WD_B + (WD_SP - 1) * WD_LUECKE
    x0 = MITTE - breite / 2
    leer = Image.new("RGB", (WD_B * S, WD_H * S), (30, 32, 36))
    r_ = s - WN_START
    for platz in range(n_pl):
        # Bilder an diesem Platz: platz, platz+30, platz+60 … ; welches läuft gerade bzw. war zuletzt dran?
        j = platz
        while j + n_pl < len(L) and r_ >= (j + n_pl) * WN_SCHRITT:
            j += n_pl
        p = (r_ - j * WN_SCHRITT) / VF_KLAPP
        alt = zuschnitt(L[j - n_pl], WD_B, WD_H) if j >= n_pl else leer
        if j < n_pl and p <= -0.6:
            continue
        if j >= len(L):
            continue
        kb = klappe(alt, zuschnitt(L[j], WD_B, WD_H), p, fuge=0 < p < 1)
        kk = Image.new("RGBA", kb.size, (0, 0, 0, 0))
        kk.paste(kb, (0, 0), runde_ecken(kb.convert("RGBA"), 8 * S))
        sichtbar = clamp((p + 0.6) / 0.6) if j < n_pl else 1.0
        r, c = divmod(platz, WD_SP)
        setze(bild, kk, x0 + c * (WD_B + WD_LUECKE) + WD_B / 2, WD_TOP + r * (WD_H + WD_LUECKE) + WD_H / 2, 1,
              sichtbar * aus)
    # grüner Ladebalken unter der Wand (Hendrik 04.12. statt Zähler); ist er voll, steht einmal die Bildzahl da
    gezeigt = clamp((r_ + VF_KLAPP * 0.5) / (len(L) * WN_SCHRITT)) if r_ >= 0 else 0.0
    by = WD_TOP + WD_ZE * (WD_H + WD_LUECKE) + 2
    bb, bh = breite, 4
    leiste = Image.new("RGBA", (int(bb * S), bh * S), (0, 0, 0, 0))
    dl = ImageDraw.Draw(leiste)
    dl.rounded_rectangle([0, 0, leiste.width - 1, leiste.height - 1], radius=bh * S // 2, fill=(40, 42, 47, 255))
    if gezeigt > 0:
        dl.rounded_rectangle([0, 0, max(bh * S, int((leiste.width - 1) * gezeigt)), leiste.height - 1],
                             radius=bh * S // 2, fill=LIME + (255,))
    setze(bild, leiste, MITTE, by + bh / 2, 1, aus * clamp(r_ / 0.3 + 1))
    voll = clamp((r_ - (len(L) * WN_SCHRITT + VF_KLAPP * 0.5)) / 0.35)
    if voll > 0:
        f = font(20, "Bold")
        text_ = f"{len(L)} Bilder"
        tz = Image.new("RGBA", (int(f.getlength(text_)) + 4 * S, 32 * S), (0, 0, 0, 0))
        ImageDraw.Draw(tz).text((2 * S, 3 * S), text_, font=f, fill=TEXT)
        setze(bild, tz, MITTE, by + 22, 0.9 + 0.1 * ease_back(voll), voll * aus)


# ---------- 6f Fassung „Alle“ (Hendrik 03.12. nachts): breite Klapptafel links, alle Bilder füllen rechts die Wand ----------
AL_SP, AL_ZE, AL_Z = 16, 9, 40          # Tafel: 16 × 9 Felder à 40 px → 640 × 360 (16:9)
AL_X, AL_Y = 40, 84
AL_WX0, AL_WX1 = 724, 1220              # Wand rechts
AL_LANGSAM, AL_LANGSAM_N = 0.6, 6       # die ersten Bilder in Ruhe, danach Zeitraffer
AL_SCHNELL, AL_FAKTOR = 1 / 15, 0.82
AL_HALT = 2.0
GRAU_FELD = (36, 38, 42)
_AL = {}


def al_liste():
    if "liste" not in _AL:
        import json
        _AL["liste"] = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), M["alle"]["datei"]),
                                      encoding="utf-8"))
    return _AL["liste"]


def al_plan():
    """Startzeit jedes Bildes (Sekunden ab Szenenbeginn) und Dauer seines Wechsels"""
    if "plan" not in _AL:
        t = kopf_dauer(M["alle"]["titel"], M["alle"]["gruen"]) + 0.5
        plan = []
        for i in range(len(al_liste())):
            takt = AL_LANGSAM if i < AL_LANGSAM_N else max(AL_SCHNELL, AL_LANGSAM * AL_FAKTOR ** (i - AL_LANGSAM_N + 1))
            plan.append((t, takt))
            t += takt
        _AL["plan"] = plan
    return _AL["plan"]


def al_dauer():
    t, takt = al_plan()[-1]
    return t + takt + AL_HALT + ST_AUS


def al_felder(x):
    """welche Spalten das Bild auf der Tafel belegt (alle 9 Zeilen; Breite nach Format)"""
    n = max(1, min(AL_SP, round(AL_ZE * x["b"] / x["h"])))
    a = (AL_SP - n) // 2
    return a, a + n


def al_tafelbild(i):
    """ganze Tafel für Bild i (i < 0: alles grau), in S-Pixeln"""
    if i not in _AL:
        if len([k for k in _AL if isinstance(k, int)]) > 6:
            for k in [k for k in _AL if isinstance(k, int)][:3]:
                del _AL[k]
        b = Image.new("RGB", (AL_SP * AL_Z * S, AL_ZE * AL_Z * S), GRAU_FELD)
        if i >= 0:
            x = al_liste()[i]
            a, e = al_felder(x)
            b.paste(zuschnitt(x["datei"], (e - a) * AL_Z, AL_ZE * AL_Z), (a * AL_Z * S, 0))
        _AL[i] = b
    return _AL[i]


def al_tafel(i, u, kl, stufe):
    """Wechsel von Bild i-1 zu Bild i, u Sekunden nach Beginn"""
    alt, neu = al_tafelbild(i - 1), al_tafelbild(i)
    fa = al_felder(al_liste()[i - 1]) if i > 0 else (0, 0)
    fn = al_felder(al_liste()[i])
    out = neu.copy() if u >= kl + stufe * (AL_SP + AL_ZE) else alt.copy()
    z = AL_Z * S
    if u < kl + stufe * (AL_SP + AL_ZE):
        for c in range(AL_SP):
            if not (fa[0] <= c < fa[1] or fn[0] <= c < fn[1]):
                continue                         # bleibt grau → klappt nicht
            for r in range(AL_ZE):
                box = (c * z, r * z, (c + 1) * z, (r + 1) * z)
                p = (u - (r + c) * stufe) / kl
                out.paste(klappe(alt.crop(box), neu.crop(box), p), box[:2])
    d = ImageDraw.Draw(out)
    for c in range(1, AL_SP):
        d.rectangle([c * z - 1, 0, c * z + 1, out.height], fill=FUGE)
    for r in range(1, AL_ZE):
        d.rectangle([0, r * z - 1, out.width, r * z + 1], fill=FUGE)
    return out


def al_wand_mass():
    n = len(al_liste())
    breite, hoehe = AL_WX1 - AL_WX0, AL_ZE * AL_Z
    best = None
    for sp in range(4, 40):
        ze = -(-n // sp)
        t = min(breite / sp, hoehe / ze)
        if best is None or t > best[0]:
            best = (t, sp, ze)
    t, sp, ze = best
    return int(t), sp, ze


def al_kachel(datei, t):
    k = ("w", datei, t)
    if k not in _AL:
        im = Image.open(os.path.join(STUDIO, datei)).convert("RGB")
        m = min(im.size)
        im = im.crop(((im.width - m) // 2, (im.height - m) // 2, (im.width + m) // 2, (im.height + m) // 2))
        _AL[k] = im.resize((t * S, t * S), Image.LANCZOS)
    return _AL[k]


def szene_alle(bild, s, t, T):
    A, L, P = M["alle"], al_liste(), al_plan()
    aus = 1 - ease_in((s - (al_dauer() - ST_AUS)) / ST_AUS)
    ueberschrift(bild, A["titel"], aus, s, gruen=A["gruen"])
    weg = ease_io(s / 0.5)                    # Grafikkarte und Surferin aus Schritt 5 blenden aus
    if weg < 1:
        sek = M["bild"][1]
        kg = karte_grafik(t, tempo=0.3, vram_f=1.0, luefter=None)
        setze(bild, kg, X_GPU4B - 60 * weg, CY, GPU_SK4, 1 - weg)
        ke = karte_ergebnis(D.bild, 1, 1, sek, zeit=(sek, 1), rahmen=1)
        setze(bild, ke, MITTE, CY, 1 - 0.1 * weg, 1 - weg)
    ein = clamp((s - kopf_dauer(A["titel"], A["gruen"]) + 0.2) / 0.4) * aus
    if ein <= 0:
        return
    # aktuelles Bild
    i = -1
    while i + 1 < len(P) and s >= P[i + 1][0]:
        i += 1
    if i >= 0:
        t0, takt = P[i]
        kl = min(0.32, 0.7 * takt)
        stufe = max(0.0, min(0.025, (0.95 * takt - kl) / (AL_SP + AL_ZE)))
        tafel = al_tafel(i, s - t0, kl, stufe)
    else:
        tafel = al_tafelbild(-1)
    tk = Image.new("RGBA", tafel.size, (0, 0, 0, 0))
    tk.paste(tafel, (0, 0), runde_ecken(tafel.convert("RGBA"), 14 * S))
    setze(bild, tk, AL_X + AL_SP * AL_Z / 2, AL_Y + AL_ZE * AL_Z / 2, 1, ein)
    # Zeile unter der Tafel: Thema-Schild + echte Sekunden (klappen mit)
    if i >= 0:
        x, xa = L[i], (L[i - 1] if i > 0 else None)
        p = clamp((s - t0 - 0.03) / kl)
        sch = klappe(vf_schild(xa["name"]) if xa else vf_schild(""), vf_schild(x["name"]), p)
        st_ = 3 if max(y["sek"] for y in L) >= 100 else 2
        ta = klapp_tafel(f"{(xa or x)['sek']:{st_}d}", f"{x['sek']:{st_}d}", p if xa else 1, b=26, h=36, px=28)
        fz = font(18, "Bold")
        zeile = Image.new("RGBA", (int(sch.width + 18 * S + ta.width + fz.getlength(" SEC") + 4 * S), sch.height),
                          (0, 0, 0, 0))
        zeile.paste(sch, (0, 0), runde_ecken(sch.convert("RGBA"), 6 * S))
        zeile.alpha_composite(ta, (sch.width + 18 * S, (sch.height - ta.height) // 2))
        ImageDraw.Draw(zeile).text((sch.width + 24 * S + ta.width, (sch.height - fz.getbbox("Zg")[3]) / 2), "SEC",
                                   font=fz, fill=GRAU)
        setze(bild, zeile, AL_X + AL_SP * AL_Z / 2, AL_Y + AL_ZE * AL_Z + 36, 1, ein)
    # Wand rechts: leere Plätze, jedes Bild klappt auf, sobald es links erscheint
    kt, sp, ze = al_wand_mass()
    luecke = max(2, kt // 12)
    kb = kt - luecke
    x0 = AL_WX0 + (AL_WX1 - AL_WX0 - sp * kt) / 2
    y0 = AL_Y + (AL_ZE * AL_Z - ze * kt) / 2
    wand = Image.new("RGBA", (int(sp * kt * S), int(ze * kt * S)), (0, 0, 0, 0))
    leer = Image.new("RGB", (kb * S, kb * S), (30, 32, 36))
    for j, x in enumerate(L):
        r, c = divmod(j, sp)
        tj, takt = P[j]
        p = (s - tj) / min(0.25, takt)
        kk = klappe(leer, al_kachel(x["datei"], kb), p, fuge=False) if p > 0 else leer
        wand.paste(kk, (c * kt * S, r * kt * S), runde_ecken(kk.convert("RGBA"), max(2, kb // 8) * S))
    setze(bild, wand, x0 + sp * kt / 2, y0 + ze * kt / 2, 1, ein)
    # Zähler unter der Wand: Bilder und echte Rechenzeit (Summe der gezeigten)
    n = i + 1
    summe = sum(y["sek"] for y in L[:n])
    f = font(20, "Bold")
    dauer_ = (f"{summe // 3600} Std {summe % 3600 // 60:02d} Min" if summe >= 3600 else f"{summe // 60} Min")
    text_ = f"{n} / {len(L)} Bilder  ·  {dauer_} Rechenzeit"
    tz = Image.new("RGBA", (int(f.getlength(text_)) + 4 * S, 34 * S), (0, 0, 0, 0))
    ImageDraw.Draw(tz).text((2 * S, 4 * S), text_, font=f, fill=GRAU)
    setze(bild, tz, x0 + sp * kt / 2, AL_Y + AL_ZE * AL_Z + 36, 1, ein)


# ---------- 6g Fassung „Themen“ (Hendrik 03.12.): links das Thema als Abfahrtstafel, rechts klappen 3 Bilder ----------
TH_ZEICHEN, TH_ZB, TH_ZH, TH_ZPX = 11, 28, 46, 30      # Buchstaben-Kacheln der Tafel
TH_X, TH_Y = 40, 92
TH_KB, TH_KH, TH_KL = 248, 322, 20                    # drei Bildkarten rechts
TH_KX = W - 40 - (3 * TH_KB + 2 * TH_KL)
TH_TAKT = 2.4                                         # so lange steht ein Thema
TH_RATTER, TH_SCHRITT, TH_WELLE = 3, 0.075, 0.035     # Zwischenbuchstaben je Kachel, je Klapp-Schritt, Versatz
TH_BILD_START, TH_BILD_VERSATZ = 0.12, 0.14
_TH_ZUFALL = "ABCDEFGHIJKLMNOPRSTUVWZ"


def th_dauer():
    A = M["themen"]
    return kopf_dauer(A["titel"], A["gruen"]) + 0.4 + len(A["liste"]) * TH_TAKT + ST_AUS


def th_text(name):
    return name.center(TH_ZEICHEN)


def th_buchstabe(alt, neu, u, k, nr):
    """eine Kachel rattert über ein paar Zufallsbuchstaben vom alten zum neuen Zeichen (wie eine Abfahrtstafel)"""
    if alt == neu:
        return _klapp_kachel(neu, TH_ZB, TH_ZH, TH_ZPX)
    rnd = random.Random(k * 100 + nr)
    folge = [alt] + [rnd.choice(_TH_ZUFALL) for _ in range(TH_RATTER)] + [neu]
    x = u / TH_SCHRITT
    if x <= 0:
        return _klapp_kachel(alt, TH_ZB, TH_ZH, TH_ZPX)
    j = int(x)
    if j >= len(folge) - 1:
        return _klapp_kachel(neu, TH_ZB, TH_ZH, TH_ZPX)
    return klapp_ziffer(folge[j], folge[j + 1], x - j, b=TH_ZB, h=TH_ZH, px=TH_ZPX)


def th_tafel(alt, neu, u, k):
    a, n = th_text(alt), th_text(neu)
    kacheln = [th_buchstabe(a[i], n[i], u - i * TH_WELLE, k, i) for i in range(TH_ZEICHEN)]
    luecke = 5 * S
    t = Image.new("RGBA", (sum(x.width for x in kacheln) + luecke * (TH_ZEICHEN - 1), kacheln[0].height), (0, 0, 0, 0))
    x = 0
    for kk in kacheln:
        t.alpha_composite(kk, (x, 0)); x += kk.width + luecke
    return t


def th_schnitt(dateien):
    z = [M["themen"]["sek"].get(d) for d in dateien]
    z = [x for x in z if x]
    return round(sum(z) / len(z)) if z else None


def szene_themen(bild, s, t, T):
    A = M["themen"]
    L = A["liste"]
    aus = 1 - ease_in((s - (th_dauer() - ST_AUS)) / ST_AUS)
    ueberschrift(bild, A["titel"], aus, s, gruen=A["gruen"])
    weg = ease_io(s / 0.5)                    # Grafikkarte und Surferin aus Schritt 5 blenden aus
    if weg < 1:
        sek = M["bild"][1]
        kg = karte_grafik(t, tempo=0.3, vram_f=1.0, luefter=None)
        setze(bild, kg, X_GPU4B - 60 * weg, CY, GPU_SK4, 1 - weg)
        ke = karte_ergebnis(D.bild, 1, 1, sek, zeit=(sek, 1), rahmen=1)
        setze(bild, ke, MITTE, CY, 1 - 0.1 * weg, 1 - weg)
    start = kopf_dauer(A["titel"], A["gruen"])
    ein = clamp((s - start + 0.2) / 0.4) * aus
    if ein <= 0:
        return
    r = s - (start + 0.4)
    k = min(len(L) - 1, int(math.floor(r / TH_TAKT))) if r >= 0 else -1
    u = r - k * TH_TAKT if k >= 0 else -1.0
    alt_name, alt_b = (L[k - 1] if k > 0 else ("", [None] * 3))
    neu_name, neu_b = (L[k] if k >= 0 else ("", [None] * 3))
    # links: kleines „THEMA“, die Buchstaben-Tafel, darunter Ø-Sekunden
    tafel = th_tafel(alt_name, neu_name, u, max(k, 0))
    tb = tafel.width / S
    mitte_y = TH_Y + TH_KH / 2
    fz = font(16, "Bold")
    etikett = Image.new("RGBA", (int(fz.getlength("THEMA")) + 4 * S, 26 * S), (0, 0, 0, 0))
    ImageDraw.Draw(etikett).text((2 * S, 2 * S), "THEMA", font=fz, fill=GRAU)
    setze(bild, etikett, TH_X + etikett.width / S / 2, mitte_y - TH_ZH / 2 - 26, 1, ein)
    setze(bild, tafel, TH_X + tb / 2, mitte_y, 1, ein)
    za, zn = th_schnitt(alt_b) if k > 0 else None, th_schnitt(neu_b) if k >= 0 else None
    if zn:
        p = clamp((u - 0.2) / 0.3)
        ta = klapp_tafel(f"{(za or zn):3d}", f"{zn:3d}", p if za else 1, b=26, h=36, px=28)
        fz2 = font(18, "Bold")
        zeile = Image.new("RGBA", (int(fz2.getlength("Ø ")) + ta.width + int(fz2.getlength(" SEC")) + 14 * S,
                                   ta.height), (0, 0, 0, 0))
        dz = ImageDraw.Draw(zeile)
        y_t = (ta.height - fz2.getbbox("Zg")[3]) / 2
        dz.text((0, y_t), "Ø", font=fz2, fill=GRAU)
        x_t = int(fz2.getlength("Ø ")) + 4 * S
        zeile.alpha_composite(ta, (x_t, 0))
        dz.text((x_t + ta.width + 6 * S, y_t), "SEC", font=fz2, fill=GRAU)
        setze(bild, zeile, TH_X + zeile.width / S / 2, mitte_y + TH_ZH / 2 + 34, 1, ein)
    # rechts: drei Bildkarten, jede klappt in kleinen Feldern, leicht versetzt von links nach rechts
    leer = Image.new("RGB", (TH_KB * S, TH_KH * S), (30, 32, 36))
    for j in range(3):
        a_img = zuschnitt(alt_b[j], TH_KB, TH_KH) if alt_b[j] else leer
        n_img = zuschnitt(neu_b[j], TH_KB, TH_KH) if neu_b[j] else leer
        uj = u - TH_BILD_START - j * TH_BILD_VERSATZ
        kb = klapp_gitter(a_img, n_img, uj) if k >= 0 else leer
        kk = Image.new("RGBA", kb.size, (0, 0, 0, 0))
        kk.paste(kb, (0, 0), runde_ecken(kb.convert("RGBA"), 14 * S))
        setze(bild, kk, TH_KX + j * (TH_KB + TH_KL) + TH_KB / 2, TH_Y + TH_KH / 2, 1, ein)


# ---------- Eine Maus für das ganze GIF (Hendrik 02.12.): Bogen statt gerade, Pause in der Ecke, beim Tippen weg ----------
ECKEN = {"rechts": (W - 70, H - 52), "links": (70, H - 52)}


# ---------- 6 (3D) Eigene 3D-Modelle: links Tafeln mit den Namen, rechts klappt das drehende Modell um,
# oben links im Bild das Foto, aus dem es entstand; darunter die echte Zeit und die Qualität ----------
M3_TAKT, M3_KLAPP = 2.2, 0.3           # je Modell gut eine halbe Drehung
M3_HALT = 1.4
M3_SCHAERFE = 1.3                      # so lange wird jedes Modell beim Drehen schärfer
M3_K = 386                             # quadratische Karte
M3_SP, M3_ZE, M3_B, M3_H, M3_L = 2, 4, 170, 52, 10
M3_FB, M3_VERB, M3_ABST = 290, 60, 36  # Foto-Feld rechts, Verbindung dorthin, Abstand Liste → Modell


def m3_lage():
    """links oben der Liste, deren y, linke Kante des Modells, linke Kante des Foto-Felds"""
    liste_b = M3_SP * M3_B + (M3_SP - 1) * M3_L
    x = MITTE - (liste_b + M3_ABST + M3_K + M3_VERB + M3_FB) / 2
    y = VF_TOP + (M3_K - (M3_ZE * M3_H + (M3_ZE - 1) * M3_L)) / 2
    kx = x + liste_b + M3_ABST
    return x, y, kx, kx + M3_K + M3_VERB


def m3_kopf():
    return kopf_dauer(M["modelle3d"]["titel"], M["modelle3d"]["gruen"])


def m3_start():
    return m3_kopf() + 0.6


def m3_dauer():
    return m3_start() + len(M["modelle3d"]["liste"]) * M3_TAKT + M3_HALT + ST_AUS


def m3_inhalt(nr, sek):
    """drehendes Modell (Karte in S-Pixeln)"""
    return dreh_bild(M["modelle3d"]["liste"][nr][0], sek).resize((M3_K * S, M3_K * S), Image.LANCZOS)


def m3_foto(nr):
    """das Foto, aus dem Modell nr entstand, quadratisch für das Feld rechts"""
    f = foto_laden(M["modelle3d"]["liste"][nr][2])
    z = min(f.size)
    f = f.crop(((f.width - z) // 2, (f.height - z) // 2, (f.width + z) // 2, (f.height + z) // 2))
    return f.resize((M3_FB * S, M3_FB * S), Image.LANCZOS)


def runde_karte(img, r):
    kk = Image.new("RGBA", img.size, (0, 0, 0, 0))
    kk.paste(img, (0, 0), runde_ecken(img.convert("RGBA"), r * S))
    return kk


def szene_modelle3d(bild, s, t, T):
    V = M["modelle3d"]
    L = V["liste"]
    dauer = m3_dauer()
    aus = 1 - ease_in((s - (dauer - ST_AUS)) / ST_AUS)
    ueberschrift(bild, V["titel"], aus, s, gruen=V["gruen"])
    weg = ease_io(s / 0.5)                    # Grafikkarte und erstes Modell aus Schritt 5 blenden aus
    if weg < 1:
        sek = M["bild"][1]
        kg = karte_grafik(t, tempo=0.3, vram_f=1.0, luefter=None)
        setze(bild, kg, X_GPU4B - 60 * weg, CY, GPU_SK4, 1 - weg)
        ke = karte_ergebnis(D.bild, 1, 1, sek, zeit=(sek, 1), rahmen=1,
                            bild=dreh_bild(M["drehung"], GEN_DAUER - GEN_LAUF[0] + s))
        setze(bild, ke, MITTE, CY, 1 - 0.1 * weg, 1 - weg)
    ein = clamp((s - m3_kopf() + 0.1) / 0.35)
    if ein <= 0:
        return
    a = ein * aus
    sk = 0.96 + 0.04 * ease_out(ein)
    r = s - m3_start()
    k = -1 if r < 0 else min(int(r // M3_TAKT), len(L) - 1)
    u = r - k * M3_TAKT
    x, y, kx, fx = m3_lage()
    for i, (_, name, _) in enumerate(L):
        zr, c = divmod(i, M3_SP)
        leer_s = tf_schild("", M3_B)
        p = (u - 0.04) / M3_KLAPP if i == k else (1.0 if i < k else 0.0)
        sch = klappe(leer_s, tf_schild(name, M3_B), p, fuge=p < 1) if p > 0 else leer_s
        kk = Image.new("RGBA", sch.size, (0, 0, 0, 0))
        kk.paste(sch, (0, 0), runde_ecken(sch.convert("RGBA"), 7 * S))
        setze(bild, kk, x + c * (M3_B + M3_L) + M3_B / 2, y + zr * (M3_H + M3_L) + M3_H / 2, sk, a)
        if i == k and p >= 1:              # aktuelle Tafel: grüner Rand
            ring = Image.new("RGBA", sch.size, (0, 0, 0, 0))
            ImageDraw.Draw(ring).rounded_rectangle([0, 0, ring.width - 1, ring.height - 1], radius=7 * S, outline=LIME,
                                                   width=int(2 * S))
            setze(bild, ring, x + c * (M3_B + M3_L) + M3_B / 2, y + zr * (M3_H + M3_L) + M3_H / 2, sk, a)
    leer = Image.new("RGB", (M3_K * S, M3_K * S), (36, 37, 42))
    if k < 0:
        karte_ = leer
    else:
        karte_ = m3_inhalt(k, u)
        lauf = clamp(u / M3_SCHAERFE)          # Hendrik 04.12.: wie beim Rechnen, drehend von grob zu scharf
        if lauf < 1:
            e = Ergebnis(karte_); e.stufen = e.stufen[2:]
            karte_ = e.entrauscht(lauf)
    setze(bild, runde_karte(karte_, 16), kx + M3_K / 2, VF_TOP + M3_K / 2, sk, a)
    # rechts: Verbindung zum Foto, aus dem das Modell entstand (klappt im selben Takt um)
    leer_f = Image.new("RGB", (M3_FB * S, M3_FB * S), (36, 37, 42))
    if k < 0:
        foto_ = leer_f
    else:
        foto_ = klapp_gitter(m3_foto(k - 1) if k > 0 else leer_f, m3_foto(k), u) \
            if u < VF_KLAPP + VF_STUFE * (VF_SP + VF_ZE) else m3_foto(k)
    cy_ = VF_TOP + M3_K / 2
    punkte(bild, kx + M3_K + 8, fx - 8, cy_, a, t, fluss=0.6, rueckwaerts=True)   # vom Foto zum Modell
    setze(bild, runde_karte(foto_, 14), fx + M3_FB / 2, cy_, sk, a)
    j = k if (k >= 0 and u >= M3_KLAPP * 0.5) else k - 1
    if j >= 0:
        lauf = lauf3d(L[j][0])
        fz, fe = font(30, "Bold"), font(18, "Bold")
        zahl, einheit = str(lauf["rechenzeit"]), " SEC · " + ("FEIN" if lauf["qualitaet"] == "fein" else "SCHNELL")
        z = Image.new("RGBA", (int(fz.getlength(zahl) + fe.getlength(einheit)) + 6 * S, 40 * S), (0, 0, 0, 0))
        d = ImageDraw.Draw(z)
        d.text((2 * S, 2 * S), zahl, font=fz, fill=TEXT)
        d.text((2 * S + fz.getlength(zahl), 2 * S + fz.getbbox("0")[3] - fe.getbbox("0")[3]), einheit, font=fe, fill=GRAU)
        setze(bild, z, kx + M3_K / 2, VF_TOP + M3_K + 30, sk, a)


class MausPlan:
    """Ereignisse in GIF-Zeit: Klicks (Ziel + Ring), Ziehen (folgt dem Ordner), Tippen (Maus aus an der Klickstelle),
    Pausen (nächste untere Ecke, kleiner). Erscheint nach dem Titel unten rechts, blendet am Ende dort aus."""
    def __init__(self, starts, gesamt):
        self.p = []          # (Zeit, x, y, Art) Art: klick / punkt / ecke
        self.tippen = []     # (von, bis): Maus unsichtbar an ihrem Platz
        self.ziehs = []      # (von, bis, a, b): Maus folgt einem gezogenen Ding
        self.klicks = []
        st = starts
        ecke = ECKEN["rechts"]
        self.an = st.get("download", 0.0) + 0.2 if "download" in st else 0.2
        self.aus = gesamt - 0.6
        self.p.append((self.an - 0.01, *ecke, "ecke"))
        if "grafik" in st:
            g = st["grafik"]
            ox = download_lage()[0]
            a0, a1 = (ox - 265 + 20, CY - 20 + 10), (X_GPU3 + 20, CY - 40 + 10)
            self.klick(g + 0.75, *a0)
            self.ziehs.append((g + 0.85, g + 1.5, a0, a1))
            self.p.append((g + 1.5, *a1, "punkt")); self.klicks.append(g + 1.5)
        if "prompt" in st:
            pz = st["prompt"]
            tx, ty = X_PF2 - PF2_B / 2 + TA[0] + 40, CY - PF2_H / 2 + TA[1] + 30
            if FOTO_ZIEH:            # wartet unten rechts, bis das Feld da ist, holt das Foto von draußen, legt es ab
                z0, z1 = FOTO_ZIEH
                self.p.append((pz + 0.75, *ECKEN["rechts"], "ecke"))
                self.p.append((pz + z0 - 0.05, *ZIEH_VON, "punkt"))
                self.ziehs.append((pz + z0, pz + z1, ZIEH_VON, zieh_ziel()))
                self.p.append((pz + z1, *zieh_ziel(), "punkt")); self.klicks.append(pz + z1)
            else:
                self.klick(pz + PF_TIPP[0] - 0.08, tx, ty)
                self.tippen.append((pz + PF_TIPP[0], pz + PF_TIPP[0] + PF_TIPP[1] + 0.05))
            links = X_PF2 - PF2_B / 2
            py = CY - PF2_H / 2 + (PILL_Y[0] + PILL_Y[1]) / 2
            for nr, stm in enumerate(PF_MENUE):
                if stm is None:
                    continue
                werte, _ = pf_zustand(stm - 0.01)
                x0, x1 = pillen_lage2(werte)[nr]
                self.klick(pz + stm, links + (x0 + x1) / 2, py)
                self.klick(pz + stm + 0.55, *menue_zellen2(nr)[M["menues"][nr][2]])
            self.klick(pz + PF_GEN, X_PF2 + PF2_B / 2 - 16 - 100, py)
        if "bearbeiten" in st:
            bz = st["bearbeiten"]
            kx, ky = KNOPF_L5 + 120, CY + 6
            self.klick(bz + B_KLICK, kx, ky)
            # nach dem Aufklappen ins Textfeld klicken, beim Tippen weg, danach zu ANPASSEN
            fx, fy = X_BEARB_L + 60, CY + 10
            self.klick(bz + B_TIPP[0] - 0.08, fx, fy)
            self.tippen.append((bz + B_TIPP[0], bz + B_TIPP[0] + B_TIPP[1] + 0.05))
            self.klick(bz + B_ANPASSEN, X_BEARB_L + 560 - 90, CY + 10)
        if "werkzeuge" in st:
            kz = st["werkzeuge"]
            pl, b, h, oben, breit, hb = w8_lage()
            z = W8
            xpos = [(pl[i] + b / 2 - 24, oben + 24) for i in range(3)]
            upos = (pl[0], oben + h / 2 - 22)
            for t_, pos in ((z["x3"], xpos[2]), (z["x2"], xpos[1]), (z["x1"], xpos[0]),
                            (z["xe"], (pl[1] + b / 2 - 24, oben + 24)), (z["xf"], xpos[0])):
                self.klick(kz + t_, *pos)
            for z0, z1 in (z["zieh1"], z["zieh2"]):      # Foto von unten rechts (draußen) aufs Upload-Feld ziehen
                self.p.append((kz + z0 - 0.05, *ZIEH_VON, "punkt"))
                self.ziehs.append((kz + z0, kz + z1, ZIEH_VON, upos))
                self.p.append((kz + z1, *upos, "punkt")); self.klicks.append(kz + z1)
        if "bereiche" in st:
            for nr in range(len(M["bereiche"])):
                for t_, pos in bz_klickpunkte(nr):
                    self.klick(st["bereiche"] + bz_beginn(nr) + t_, *pos)
        self.p.sort()
        # Pausen: zwischen weit auseinander liegenden Klicks in die nächste untere Ecke (am Ende immer rechts)
        mit = [self.p[0]]
        for a, b_ in zip(self.p, self.p[1:]):
            if b_[0] - a[0] > 2.2 and a[3] != "ecke":
                e = ECKEN["links"] if a[1] < W / 2 else ECKEN["rechts"]
                mit.append((a[0] + 0.25 + self.dauer(a[1:3], e), *e, "ecke"))
            mit.append(b_)
        letzter = mit[-1]
        if letzter[3] != "ecke":
            mit.append((min(self.aus - 0.1, letzter[0] + 0.3 + self.dauer(letzter[1:3], ECKEN["rechts"])),
                        *ECKEN["rechts"], "ecke"))
        self.p = mit

    def klick(self, t, x, y):
        self.p.append((t, x, y, "klick")); self.klicks.append(t)

    @staticmethod
    def dauer(a, b):
        return clamp(math.dist(a, b) / 1100 + 0.25, 0.3, 0.7)

    def ort(self, t):
        for t0, t1, a, b in self.ziehs:      # Ziehen: genau wie das gezogene Ding (Bogen nach oben)
            if t0 <= t <= t1:
                return (*zieh_ort((t - t0) / (t1 - t0), a, b), False)
        vor = self.p[0]
        for i, nach in enumerate(self.p[1:]):
            if t < nach[0]:
                d = self.dauer(vor[1:3], nach[1:3])
                start = max(vor[0] + 0.05, nach[0] - d)
                for z in self.ziehs:
                    if abs(vor[0] - z[1]) < 1e-6:
                        start = max(start, z[1] + 0.05)
                if t <= start:
                    return vor[1], vor[2], vor[3] == "ecke"
                u = clamp((t - start) / max(0.05, nach[0] - start))
                q = ease_io(u)
                q = q + 0.04 * math.sin(math.pi * clamp((u - 0.75) / 0.25))   # kleines Nachschwingen beim Ankommen
                (x0, y0), (x1, y1) = vor[1:3], nach[1:3]
                lang = math.dist((x0, y0), (x1, y1))
                seite = 1 if (i * 7919) % 3 else -1                             # mal links-, mal rechtsherum
                nx, ny = (-(y1 - y0) / max(lang, 1), (x1 - x0) / max(lang, 1))
                bogen = math.sin(math.pi * clamp(q)) * lang * 0.14 * seite
                return x0 + (x1 - x0) * q + nx * bogen, y0 + (y1 - y0) * q + ny * bogen, False
            vor = nach
        return vor[1], vor[2], vor[3] == "ecke"

    def zeichne(self, bild, t):
        if t < self.an - 0.01 or t > self.aus + 0.4:
            return
        x, y, ruht = self.ort(t)
        alpha = clamp((t - self.an) / 0.3) * (1 - clamp((t - self.aus) / 0.35))
        for von, bis in self.tippen:                        # beim Tippen an der Klickstelle aus- und wieder einblenden
            if von - 0.05 <= t <= bis + 0.25:
                alpha *= 1 - clamp((t - von + 0.05) / 0.15) * (1 - clamp((t - bis) / 0.25))
        # groß beim Benutzen, klein in der Pause
        naechster = min([abs(t - k) for k in self.klicks] + [9])
        aktiv = 1 - clamp((naechster - 0.6) / 0.5)
        if any(z[0] - 0.3 <= t <= z[1] + 0.3 for z in self.ziehs):
            aktiv = 1
        skala = 1.05 + 0.5 * aktiv if not ruht else 1.05
        klick = max([0] + [(t - k) / 0.3 for k in self.klicks if 0 <= t - k < 0.3])
        if alpha > 0.01:
            maus_gross(bild, x, y, klick=klick, alpha=alpha, skala=skala)


if __name__ == "__main__":
    # python3 -I docs/demos/demo_modell.py flux3 ziel.gif               (ganzes GIF + ziel.mp4)
    # python3 -I docs/demos/demo_modell.py flux3 ziel.gif --nur titel   (nur einzelne Szenen, mit Komma getrennt)
    auswahl = sys.argv[sys.argv.index("--nur") + 1] if "--nur" in sys.argv else ",".join(REIHENFOLGE)
    nur(auswahl, sys.argv[2])
