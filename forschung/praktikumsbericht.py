#!/usr/bin/env python3
"""Praktikumsbericht zum KI-Studio als PDF (A4 hoch, heller Satz, dunkles Deckblatt) – die fortgeschriebene Fassung
des Rückblicks vom 8. November, Stand Version 1.0. Bilder aus Ergebnisse/Praktikum/Portfolio-Material (erst
`python3 -I forschung/portfolio.py sammeln`), die älteren Abbildungen in …/bericht/rb-*.png.

  python3 -I forschung/praktikumsbericht.py   → Ergebnisse/Praktikum/KI-Studio-Praktikumsbericht.pdf
"""
import html
import os
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from portfolio import MATERIAL, SCHRIFT, code_zeilen  # noqa: E402

ZIEL = os.path.join(os.path.dirname(MATERIAL), "KI-Studio-Praktikumsbericht.pdf")


def bild(*teile):
    return "file://" + os.path.join(MATERIAL, *teile)


def abb(datei, text, breite="100%", *teile):
    pfad = bild(*teile, datei) if teile else bild("bericht", datei)
    return (f'<figure style="width:{breite}"><img src="{pfad}"><figcaption>{html.escape(text)}</figcaption></figure>')


CSS = """
@font-face { font-family: "Space Grotesk"; src: url("file://%(schrift)s") format("woff2"); font-weight: 300 700; }
@page { size: A4; margin: 20mm 18mm 18mm;
        @bottom-right { content: counter(page); font: 7.5pt Inter, sans-serif; color: #8a8a8a; }
        @top-left { content: "KI-STUDIO · PRAKTIKUMSBERICHT"; font: 600 6.5pt Inter, sans-serif; letter-spacing: .14em;
                    color: #8a8a8a; } }
@page :first { margin: 0; @bottom-right { content: none; } @top-left { content: none; } }
* { box-sizing: border-box; margin: 0; padding: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Inter, sans-serif; color: #1c1c1e; font-size: 9.6pt; line-height: 1.5; }
h1, h2 { font-family: "Space Grotesk", Inter, sans-serif; font-weight: 700; letter-spacing: -.01em; }
h2 { font-size: 17pt; margin: 0 0 3.5mm; break-after: avoid; }
h2 .nr { color: #7a9a00; margin-right: 2.5mm; }
h3 { font-size: 10.4pt; font-weight: 700; margin: 4.5mm 0 1.5mm; break-after: avoid; }
p { margin-bottom: 2.6mm; text-align: left; hyphens: auto; }
section { break-before: page; }
section.weiter { break-before: auto; margin-top: 8mm; }
ul { margin: 0 0 3mm 4.5mm; } li { margin-bottom: 1.4mm; }
li::marker { color: #7a9a00; }
figure { margin: 3mm 0 4mm; break-inside: avoid; }
figure img { width: 100%%; display: block; border-radius: 1.5mm; }
figcaption { font-size: 7.6pt; color: #6b6b70; margin-top: 1.4mm; line-height: 1.35; }
.reihe { display: flex; gap: 4mm; align-items: flex-start; }
table { width: 100%%; border-collapse: collapse; margin: 2mm 0 4mm; font-size: 8.4pt; break-inside: auto; }
th { text-align: left; font-size: 6.8pt; letter-spacing: .1em; text-transform: uppercase; color: #6b6b70;
     border-bottom: .4mm solid #1c1c1e; padding: 1.4mm 2mm 1.4mm 0; }
td { border-bottom: .2mm solid #dcdcdf; padding: 1.6mm 2.5mm 1.6mm 0; vertical-align: top; }
tr { break-inside: avoid; }
td:first-child { font-weight: 600; }
.zahlen { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2.5mm; margin: 4mm 0; }
.zahlen div { background: #f3f3f1; border-radius: 2mm; padding: 3mm; }
.zahlen b { font-family: "Space Grotesk", Inter, sans-serif; font-size: 17pt; display: block; line-height: 1.1; }
.zahlen span { font-size: 7.4pt; color: #6b6b70; line-height: 1.25; display: block; margin-top: .8mm; }
.kasten { background: #f4f9e1; border-left: 1mm solid #b5d800; padding: 3mm 4mm; border-radius: 1mm; margin: 3mm 0 4mm;
          break-inside: avoid; }
.rollen { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; margin: 3mm 0; }
.rollen div { border: .3mm solid #dcdcdf; border-radius: 2mm; padding: 3mm; break-inside: avoid; }
.rollen b { display: block; margin-bottom: 1mm; }
.deck { height: 297mm; background: #0a0a0b; color: #f2f2f3; padding: 22mm 20mm 18mm; display: flex; flex-direction: column; }
.deck .marke { font-size: 7pt; letter-spacing: .18em; color: #a0a0a6; text-transform: uppercase; }
.deck .marke::before { content: ""; display: inline-block; width: 2mm; height: 2mm; border-radius: 99px;
                       background: #d1fe17; margin-right: 2mm; vertical-align: .2mm; }
.deck h1 { font-size: 40pt; margin-top: 10mm; line-height: 1; }
.deck .unter { font-size: 12.5pt; color: #c8c8cd; margin-top: 4mm; max-width: 140mm; line-height: 1.4; }
.deck .daten { margin-top: auto; display: grid; grid-template-columns: 1fr 1fr; gap: 5mm 10mm; border-top: .3mm solid #2c2c31;
               padding-top: 6mm; font-size: 9pt; }
.deck .daten span { display: block; font-size: 6.6pt; letter-spacing: .14em; color: #8a8a90; text-transform: uppercase; }
.v { display: inline-block; font-size: 7pt; font-weight: 700; background: #d1fe17; color: #0a0a0a; border-radius: 99px;
     padding: .3mm 2.2mm; vertical-align: 1mm; margin-left: 2mm; }
.inhalt { columns: 2; column-gap: 10mm; font-size: 9.4pt; margin-top: 4mm; }
.inhalt div { break-inside: avoid; margin-bottom: 1.8mm; }
.inhalt b { color: #7a9a00; display: inline-block; width: 7mm; }
"""

VERLAUF = [
    ("29.10.", "Linux-Arbeitsplatz mit Windows-gewohnten Tastenkürzeln, Zwischenablage-Verlauf und Systemmonitor. "
               "ComfyUI läuft auf der RX 7800 XT, mit Startsymbol und Ladebalken. Am Abend: Studio-Oberfläche "
               "installiert und per eigener Brücke an ComfyUI angebunden – erstes lokales Bild (SDXL) in 15 s, erstes "
               "Video (Wan 2.2 5B) in gut 6 min. Code-Bereich mit lokalen Sprachmodellen, Projektverwaltung, "
               "Ergebnisordner."),
    ("30.10.", "Anbindung eines Labor-PCs mit 48-GB-Grafikkarte über SSH mit eingeschränktem Schlüssel; Studio-Umbau "
               "mit Bereichen je Rechner; sieben Bild- und mehrere Video-Werkzeuge; „Text zu Blender“ (9 von 9 "
               "Testszenen gelungen); Fortschrittsanzeigen und Mini-Chat zwischen den Rechnern."),
    ("01.11.", "Vorführung vor den Professoren. Bild-Bereich ausgebaut: acht Werkzeuge, Modellliste mit VRAM-Ampel und "
               "Parameterzahl, GPU/CPU-Tacho, Einstellungs-Aufsatz, Drop-in-Pipeline für neue Modelle. "
               "Labor-Anbindung pausiert."),
    ("02.11.", "Automatische Übersetzung DE→EN, Warteliste, Parametertest mit 125 Bildern und 14-seitigem "
               "Vergleichs-PDF. Fashion-Werkstatt als Knoten-Editor; erstes Schnittmuster aus einem Foto "
               "(ChatGarment/GarmentCode), Schneider-Mappe als PDF, Ablauf „Webshop → Anprobe“ mit Video."),
    ("03.11.", "Start- und Endframe-Videos mit Ketten bis zu zehn Bildern; neuer Bereich Vocals (Sprachausgabe, "
               "Stimme beschreiben); 3D-Bereich mit TRELLIS.2 (Bild zu 3D) und SAM 3D Body (Bewegung aus Video); "
               "Blender-Anbindung."),
    ("04.11.", "Rückmeldungen des Professors zur Bedienbarkeit umgesetzt (Ablagefelder, Großansicht, Mehrfachauswahl, "
               "Bibliothek). Videos in 720p, Stimmen klonen, automatische Dateibenennung, Code-Projekte zum "
               "Weiterbauen."),
    ("05.11.", "Modelltest über alle Bildmodelle (58 Bilder) deckt zwei stille Fehler auf. Echte Stoffsimulation für "
               "die Fashion-Werkstatt; automatische UV-Bereinigung für 3D-Objekte; „Audio zu Text“; neuer Musik-Bereich "
               "aus Originalquellen; erste GitHub-Sicherung."),
    ("06.11.", "„Text zu 3D“ mit eigenen Projekten und Szenen; 360°-Vorschau für 3D-Objekte; Feinschliff an Vocals."),
    ("07.11.", "Bild-Benchmark (92 Aufträge, 4 Modelle) und Premium-Galerie. Mehrlagige Kleidung (Hose zuerst, Shirt "
               "darüber) mit 360°-Drehvideo, neues Studiolicht. 3D-Showcase (12 Objekte), drei Mode-Looks, "
               "Video-Galerie mit 17 Clips in 480p und 9 in 720p."),
    ("08.11.", "Systematische Fehlersuche: vier Code-Prüfungen und ein Funktionstest über alle Bereiche, 44 Funde. "
               "Projekte lassen sich anheften, ablegen und auflösen; frei wählbare Speicherorte, Ordner in den Farben "
               "der Bereiche, PC-Status statt Schlüsselfeld, neue Startseite mit Vorschau, Wasserzeichen mit "
               "Modellnamen. Git-Verlauf von privaten Daten bereinigt. Am Abend <b>Version 1.0</b>: alle Funde "
               "behoben, Funktionstest 13 von 13 bestanden. Dazu das Portfolio und dieser Bericht."),
]

KOMPETENZEN = [
    ("Projektmanagement", "Zehn Tage, acht Bereiche: Ziele gesetzt, Aufgaben priorisiert, Feinschliff vor neue "
                          "Funktionen gestellt, Meilensteine (Vorführung, Benchmark, Version 1.0) geplant."),
    ("UX- und Interface-Design", "Oberfläche nach dem Vorbild professioneller Plattformen gestaltet: Farbsystem je "
                                 "Bereich, ein Akzent für Handlungen, Tacho, Ladeanimationen, Rückmeldungen von "
                                 "Professoren in Bedienbarkeit übersetzt."),
    ("Content-Produktion", "Bild, Video, 3D, Mode und Stimme selbst erzeugt und kuratiert – über 200 Ergebnisse, "
                           "daraus eine Premium-Galerie und ein Portfolio mit den stärksten Arbeiten."),
    ("Prompting und Bildsprache", "Gelernt, wie Formulierungen Ergebnisse steuern: Katalogfoto-Stil für 3D, "
                                  "Filmstill-Vokabular für Stimmung, englische Prompts für kleine Modelle."),
    ("Qualitätssicherung", "Benchmarks, Modelltests und Funktionstests beauftragt und ausgewertet, Fehler mit "
                           "genauen Beobachtungen gemeldet, schwache Ergebnisse aussortiert."),
    ("Datenschutz und Kosten", "Bewusst lokal: keine Daten auf fremden Servern, keine Abo-Kosten; private Daten "
                               "aus der Sicherung herausgehalten und den Verlauf bereinigt."),
    ("Präsentation", "Ergebnisse für verschiedene Zielgruppen aufbereitet: Vergleichs-PDFs, Testberichte, "
                     "Portfolio und dieser Bericht."),
    ("Führen von KI-Werkzeugen", "Einen KI-Programmierassistenten wie ein Entwicklungsteam gesteuert: präzise "
                                 "Anforderungen, kritische Prüfung, Gegenprobe bei jeder Änderung."),
]

PROBLEME = [
    ("Absturz der ganzen Sitzung bei einem großen Bildmodell", "20-GB-Modell passte nicht in 16 GB; beim Auslagern "
     "griff ein Kopiervorgang auf freigegebenen Speicher zu", "Sicheren Kopierweg erzwungen, Modell entfernt, "
     "VRAM-Ampel und Grenzwerte eingeführt"),
    ("Zufällige Falschfarben-Bilder", "Dynamisches Auslagern von ComfyUI auf der AMD-Karte",
     "Funktion abgeschaltet: 10 von 10 Bildern sauber, dafür ein Drittel langsamer"),
    ("Rauschen ab dem zweiten Videoabschnitt", "Fehlerhafter Speicherzustand nach geladenem Modell",
     "Jeder Abschnitt als eigener Auftrag mit frisch geladenem Modell, Zusammenschnitt mit ffmpeg"),
    ("720p-Video scheitert beim Dekodieren", "Benötigte 18,6 GB auf einmal",
     "Stückweises Dekodieren in Blöcken von 32 Bildern"),
    ("Stoffsimulation nicht lauffähig", "Vorgesehenes Verfahren braucht NVIDIA-CUDA",
     "Alternative Simulation auf dem Prozessor, angepasst an Python 3.14"),
    ("Hose drückt durchs T-Shirt", "Kleidungsstücke wurden getrennt simuliert",
     "Lagenweise: Hose zuerst, das Shirt fällt darüber"),
    ("Absturz beim Texturbacken", "Blender nutzte auch die schwache Prozessorgrafik",
     "Diese Grafik gezielt ausgeschlossen"),
    ("Bildmodell versteht deutsche Anweisungen nicht", "Kleine Modelle sind auf Englisch trainiert",
     "Automatische Übersetzung und Wiederholung bei unverändertem Ergebnis"),
    ("Falsche Stofffarbe in der 3D-Kleidung", "Sprachmodell nannte eine HTML-Standardfarbe statt der echten "
     "Stofffarbe", "Prompt präzisiert, an allen Looks gegengeprüft"),
    ("Laufende Werkstatt-Schritte brachen ab", "Ein Neustart der Oberfläche unterbrach die Statusabfragen",
     "Aufträge werden gespeichert und nach Neuladen wieder aufgenommen; Abfragen haben drei Minuten Geduld"),
    ("Private Daten in der ersten Sicherung", "Der erste Commit enthielt Labor-Adresse, Profilbild und eine Stimmliste",
     "Verlauf mit sauberem Stand neu begonnen, altes Repository gelöscht, lokale Kopie als Sicherung"),
]

TECHNIK = [
    ("Oberfläche", "Next.js, React, TypeScript, Tailwind, pnpm"),
    ("Brücke & Werkzeuge", "Python 3.14, PyTorch mit ROCm, ComfyUI, Ollama, Blender 5.2, ffmpeg, Chrome (PDF)"),
    ("Bild", "FLUX.2 Klein 4B, Krea 2 Turbo, Z-Image-Turbo, SDXL; BiRefNet, Lucida, SeedVR2, 4x-UltraSharp, RealESRGAN"),
    ("Video", "Wan 2.2 TI2V 5B, Wan 2.2 Fun Inpaint 5B"),
    ("3D", "TRELLIS.2 4B, SAM 3D Body, Qwen3-Coder 30B (Text zu 3D)"),
    ("Mode", "ChatGarment 7B, GarmentCode, NVIDIA Warp (CPU), Gemma 4 26B"),
    ("Stimme & Musik", "Qwen3-TTS, Chatterbox Multilingual V3, Qwen3-ASR, Whisper large-v3-turbo, ACE-Step 1.5 XL, "
                       "Mel-Band RoFormer, Applio"),
    ("Entwicklung", "Claude Code (KI-Programmierassistent), Git, GitHub"),
]


def tabelle(kopf, zeilen):
    k = "".join(f"<th>{html.escape(h)}</th>" for h in kopf)
    z = "".join("<tr>" + "".join(f"<td>{z}</td>" for z in zeile) + "</tr>" for zeile in zeilen)
    return f"<table><thead><tr>{k}</tr></thead><tbody>{z}</tbody></table>"


def dokument():
    zeilen = f"{code_zeilen() // 1000}.000"
    teile = []
    teile.append(f"""<div class="deck">
      <div class="marke">Praxismodul · Praktikumsbericht</div>
      <h1>KI-Studio <span class="v" style="font-size:10pt;vertical-align:5mm">v1.0</span></h1>
      <div class="unter">Ein lokales Kreativstudio für Bild, Video, 3D, Mode und Stimme – entwickelt auf einem eigenen
        Linux-PC mit KI-gestützter Programmierung.</div>
      <img src="{bild("bericht", "rb-000.png")}" style="width:100%;border-radius:2mm;margin-top:12mm">
      <div class="daten">
        <div><span>Verfasser</span>Hendrik Göpel</div>
        <div><span>Studiengang</span>Bachelor Multimedia-Marketing, 5. Semester, Hochschule Schmalkalden</div>
        <div><span>Praktikumsstelle</span>Zentrum für Weiterbildung, Hochschule Schmalkalden</div>
        <div><span>Projektzeitraum</span>29. Oktober bis 8. November 2026 · Stand 8. November 2026, Version 1.0</div>
      </div></div>""")

    kapitel = ["Worum es geht", "Aufbau des Systems", "Verlauf", "Bild und Video", "3D", "Fashion-Werkstatt",
               "Vocals, Musik, Code", "Oberfläche und Gestaltung", "Meine Rolle im Projekt",
               "Was ich gelernt habe", "Probleme und Lösungen", "Ergebnisse und Ausblick"]
    inhalt = "".join(f"<div><b>{i}</b>{k}</div>" for i, k in enumerate(kapitel, 1))
    teile.append(f"""<section style="break-before:page">
      <h2>Inhalt</h2><div class="inhalt">{inhalt}</div>
      <div class="kasten" style="margin-top:8mm"><b>Begleitend:</b> Das <b>Portfolio</b>
        (KI-Studio-Portfolio.pdf) zeigt die besten Ergebnisse groß und in Farbe – Bilder, Videos, 3D-Modelle, die
        Fashion-Werkstatt und Stimmen. Dieser Bericht beschreibt, wie das Studio entstanden ist, was ich dabei getan
        habe und was ich daraus mitnehme.</div>

      <h2 style="margin-top:9mm"><span class="nr">1</span>Worum es geht</h2>
      <p>Ziel des Projekts war ein <b>KI-Studio, das vollständig auf dem eigenen Rechner läuft</b>: ohne Cloud-Abo,
        ohne dass Bilder, Stimmen oder Entwürfe einen fremden Server verlassen. Grundlage ist ein Desktop-PC mit Fedora
        Linux und einer AMD Radeon RX 7800 XT (16 GB Grafikspeicher). Im Browser öffnet sich eine Oberfläche nach dem
        Vorbild professioneller KI-Plattformen; dahinter verteilt eine selbst entwickelte „Brücke“ jeden Auftrag an
        die passenden Open-Source-Modelle.</p>
      <p>In elf Tagen entstand daraus ein Werkzeugkasten mit acht Bereichen – von der Bildgenerierung über Videos und
        3D-Modelle bis zu einer <b>Fashion-Werkstatt</b>, die aus einem einzigen Foto einen Stoff-Steckbrief, ein
        Schnittmuster, eine physikalisch simulierte 3D-Kleidung und eine druckfertige Schneider-Mappe macht. Am letzten
        Tag wurde das Studio systematisch geprüft und als <b>Version 1.0</b> abgeschlossen.</p>
      <div class="zahlen">
        <div><b>8</b><span>Bereiche im Studio</span></div>
        <div><b>47</b><span>lokale KI-Modelle (≈ 200 GB)</span></div>
        <div><b>≈ {zeilen}</b><span>Zeilen eigener Code</span></div>
        <div><b>0 €</b><span>laufende Cloud-Kosten</span></div>
        <div><b>92</b><span>Aufträge im Bild-Benchmark</span></div>
        <div><b>12</b><span>3D-Showcase-Objekte</span></div>
        <div><b>26</b><span>Clips in der Video-Galerie</span></div>
        <div><b>13/13</b><span>Funktionstest bestanden (v1.0)</span></div>
      </div>
      {abb("home.jpg", "Startseite des Studios (Version 1.0): links Bereiche und Projekte, in der Mitte die Kacheln der "
           "Bereiche, darunter die neuesten Ergebnisse. Ein Klick auf „Ideen“ öffnet ein Farbmenü.", "100%", "oberflaeche")}
      <h3>Arbeitsweise</h3>
      <p>Ich habe Linux erst zu Projektbeginn kennengelernt. Programmiert wurde deshalb im Tandem mit dem
        KI-Programmierassistenten <b>Claude Code</b>: Ich habe Ziele, Abläufe und Gestaltung vorgegeben, jede Umsetzung
        im Browser selbst getestet, Fehler gemeldet, Entscheidungen getroffen und Ergebnisse bewertet; der Assistent hat
        recherchiert, Code geschrieben, Modelle eingebunden und technische Ursachen untersucht. Abschnitt 9 beschreibt
        diese Aufgabenteilung genauer.</p>
    </section>""")

    teile.append(f"""<section>
      <h2><span class="nr">2</span>Aufbau des Systems</h2>
      <p>Das Studio besteht aus drei Schichten. Die <b>Oberfläche</b> ist eine Web-App (Next.js, React, TypeScript), die
        auf einer Vorlage der Plattform Higgsfield aufsetzt und auf lokale Modelle umgebaut wurde. Die <b>Brücke</b> ist
        ein eigenes Python-Programm mit einer gemeinsamen Warteschlange für alle Grafikkarten-Aufträge. Darunter
        arbeiten die eigentlichen KI-Werkzeuge: ComfyUI für Bild-, Video- und 3D-Modelle, Ollama für Sprachmodelle
        (Code, Übersetzung, Steckbrief), Blender für 3D-Szenen, UV und Drehansichten sowie eigene Umgebungen für
        Schnittmuster, Stoffsimulation, Stimmen und Musik.</p>
      <h3>Wichtige Grundentscheidungen</h3>
      <ul>
        <li><b>Nur lokal erreichbar:</b> Alle Dienste hören ausschließlich auf 127.0.0.1. Ein früher Test zeigte, dass
          das Studio zunächst aus dem Netzwerk erreichbar war – das wurde sofort geschlossen.</li>
        <li><b>Eine Warteschlange für alles:</b> 16 GB Grafikspeicher reichen nicht für zwei große Modelle gleichzeitig.
          Bild-, Video-, 3D- und Code-Aufträge reihen sich deshalb ein; Modelle werden beim Wechsel aus- und
          eingeladen. Man kann trotzdem frei zwischen den Bereichen wechseln.</li>
        <li><b>Ergebnisse als normale Dateien:</b> Alles landet zusätzlich in Ordnern wie <i>KI-Bilder</i>,
          <i>KI-Videos</i> oder <i>KI-Schneider-Mappen</i> – an frei wählbaren Speicherorten und mit Ordner-Symbolen in
          den Farben der Bereiche. Löschen verschiebt in den Papierkorb statt endgültig zu löschen.</li>
        <li><b>Neue Modelle einfach einlegen:</b> Eine Datei im Modellordner genügt – die Brücke erkennt die
          Modellfamilie am Dateikopf, erzeugt ein Probebild und schaltet das Modell frei.</li>
        <li><b>Deutsch rein, Englisch raus:</b> Kleine Bildmodelle verstehen Deutsch schlecht. Ein lokales Sprachmodell
          (Gemma 4) schreibt deutsche Anweisungen automatisch in präzise englische Prompts um.</li>
      </ul>
      <h3>Hardware</h3>
      {tabelle(("Komponente", "Ausstattung", "Bedeutung für das Projekt"), [
          ("Grafikkarte", "AMD Radeon RX 7800 XT, 16 GB", "Rechnet alle KI-Modelle über ROCm; 16 GB sind die zentrale Grenze"),
          ("Prozessor / RAM", "Ryzen 7 7800X3D, 64 GB", "Stoffsimulation läuft auf dem Prozessor; RAM puffert ausgelagerte Modelle"),
          ("Labor-PC (optional)", "Radeon Pro W7900, 48 GB", "Für 14B-Videomodelle angebunden, inzwischen pausiert (siehe Abschnitt 11)")])}
      <h2 style="margin-top:8mm"><span class="nr">3</span>Verlauf</h2>
      {tabelle(("Datum", "Was entstand"), VERLAUF)}
    </section>""")

    teile.append(f"""<section>
      <h2><span class="nr">4</span>Bild und Video</h2>
      <h3>Bild</h3>
      <p>Vier Bildmodelle stehen zur Wahl, jedes mit seiner Stärke: <b>FLUX.2 Klein</b> (schnell, Produkte und
        Materialien, kann auch bearbeiten), <b>Krea 2 Turbo</b> (Menschen, Licht, filmischer Look, fehlerfreie Schrift),
        <b>Z-Image-Turbo</b> (Hände, Details) und das ältere <b>SDXL</b>. Dazu kommen Werkzeuge: Bild bearbeiten mit bis
        zu drei Vorlagen, Hintergrund entfernen oder tauschen, Person tauschen, Charakter- und Fashion-Sheet sowie
        KI-Hochskalieren. Auf Wunsch tragen Bilder ein dezentes Wasserzeichen mit dem Modellnamen – praktisch zum
        Vergleichen.</p>
      {abb("rb-002.png", "Auswahl aus der Premium-Galerie, vollständig lokal erzeugt (Krea 2 Turbo und FLUX.2 Klein).")}
      <p><b>Bild-Benchmark (07.11.):</b> zehn Motive mit allen vier Modellen, insgesamt 92 Aufträge in 66 Minuten reiner
        Rechenzeit. Krea 2 gewann fünf von zehn Motiven (ca. 61 s pro Bild), FLUX.2 Klein drei (ca. 26 s), Z-Image zwei
        (ca. 53 s), SDXL keines. Ergebnis: Krea 2 liefert die beste Qualität, FLUX.2 Klein das beste Verhältnis aus
        Tempo und Qualität.</p>
      <h3>Video</h3>
      <p>Lokal läuft <b>Wan 2.2 5B</b>: Text oder Bild zu Video, dazu das Werkzeug „Start- und Endframe“, das zwischen
        zwei oder mehr Bildern eine Verwandlung animiert. Ein 5-Sekunden-Clip braucht in 480p etwa 7 Minuten, in 720p
        etwa 38 Minuten. Größere 14B-Modelle (Bewegung übertragen, Person tauschen) brauchen mehr als 16 GB und bleiben
        dem Labor-PC vorbehalten.</p>
      {abb("rb-003.png", "„Tulpe erblüht“: Start- und Endbild wurden erzeugt (das Endbild per Bildbearbeitung aus dem "
           "Startbild), Wan 2.2 animiert die Verwandlung.")}
      <p>Für die Video-Galerie entstanden 17 Clips in drei Gruppen – Verwandlungen, bewegte Galeriebilder und Kunststile
        (Anime, Knete, Papierschnitt, Aquarell, Tinte, 3D-Trickfilm) – und die neun besten noch einmal in 720p.</p>
    </section>""")

    teile.append(f"""<section>
      <h2><span class="nr">5</span>3D</h2>
      <p><b>Bild zu 3D</b> macht aus einem Foto in wenigen Minuten ein texturiertes 3D-Modell (TRELLIS.2). Das Ergebnis
        lässt sich direkt in Blender öffnen; eine 360°-Drehansicht entsteht automatisch, gerendert mit Studiolicht.</p>
      <div class="reihe">{abb("rb-004.png", "Vom generierten Katalogfoto (links) zum 3D-Modell (rechts).", "50%")}
        {abb("rb-005.png", "Automatische UV: die Texturkarte des Taucherhelms vorher (links) und aufgeräumt (rechts).", "50%")}</div>
      <p><b>Automatische UV:</b> Die KI-Modelle liefern Texturkarten aus Hunderten Schnipseln, mit denen man in Blender
        kaum arbeiten kann. Ein eigens entwickelter Blender-Ablauf vereinfacht das Netz, schneidet entlang sinnvoller
        Kanten und rollt die Teile möglichst verzerrungsfrei aus: bei einer Tasse von 610 auf 29 Teile, bei einer
        Porträtbüste von 6.948 auf 2. Verglichen wurde mit dem KI-Verfahren PartUV; die Entscheidung fiel für den
        kompakteren eigenen Ablauf.</p>
      {abb("rb-006.png", "3D-Showcase: zwölf Objekte, jeweils mit automatischer UV und 360°-Drehung. Die Vorlagen sind "
           "mit FLUX.2 Klein erzeugte Katalogfotos.")}
      <p><b>Text zu 3D:</b> Ein lokales Sprachmodell (Qwen3-Coder) schreibt Blender-Skripte aus einer Beschreibung
        („gemütlicher Leseplatz mit Sessel, Lampe und Tisch“); jede Szene ist ein eigenes Projekt, das sich im Gespräch
        weiterbauen lässt.</p>
    </section>""")

    teile.append(f"""<section>
      <h2><span class="nr">6</span>Fashion-Werkstatt</h2>
      <p>Die Fashion-Werkstatt geht auf einen Wunsch des Betreuers zurück und ist der umfangreichste Bereich. Sie ist
        als <b>Knoten-Editor</b> gebaut: Bausteine werden verbunden, laufen nacheinander ab und geben ihre Ergebnisse
        weiter. Jeder Baustein lässt sich einzeln starten, anhalten und fortsetzen. Zwei Vorlagen sind fertig
        eingerichtet, eigene Abläufe sind möglich.</p>
      {abb("rb-007.png", "Ablauf „Foto → Schneiderei“: Foto einer Person, Kleidung herauslösen, Stoff-Steckbrief, "
           "Schnittmuster, 3D-Simulation und Schneider-Mappe.")}
      {tabelle(("Baustein", "Was er macht", "Technik"), [
          ("Kleidung herauslösen", "Alle Kleidungsstücke einzeln, vorne und hinten, ohne Person", "FLUX.2 Klein"),
          ("Stoff-Steckbrief", "Material, Gewicht, Dehnbarkeit, Farbe, Schnittteile, Stoffbedarf", "Gemma 4 (liest Bilder)"),
          ("Schnittmuster", "Schnittteile aus einem Ganzkörperfoto, Zuschnittplan, Druckbögen A4", "ChatGarment + GarmentCode"),
          ("3D-Kleidung simulieren", "Näht die Teile virtuell zusammen und lässt den Stoff auf einen Körper fallen – "
           "mehrlagig, mit Prüfbericht, 360°-Video und großer 3D-Ansicht", "GarmentCode-Simulation, Blender"),
          ("Schneider-Mappe", "PDF für die Schneiderei, dazu ein ZIP mit allen Dateien", "eigene Vorlage, Chrome-Druck"),
          ("Anprobe / Werbe-Szene / Video", "Ein Webshop-Teil an einer echten Person zeigen, neue Szene, kurzer Clip",
           "FLUX.2 Klein, Wan 2.2")])}
      {abb("rb-008.png", "Die sechs Seiten einer automatisch erzeugten Schneider-Mappe (Look „Streetwear“).")}
      <h3>Drei Looks im Vergleich</h3>
      <p>Für den Vergleich erzeugte Krea 2 drei Lookbook-Fotos (Streetwear, Business, Sommerkleid), die anschließend den
        kompletten Ablauf durchliefen.</p>
      <div class="reihe">{abb("rb-009.png", "Eingangsfotos der drei Looks.", "44%")}
        {abb("rb-010.png", "Ergebnis der Stoffsimulation, je vier Ansichten aus der 360°-Drehung.", "40%")}</div>
      <div class="reihe" style="align-items:center"><p style="flex:1">Streetwear und Business liefen sauber durch: kein
        Stoff im Körper, die Kanten dehnen sich im Mittel unter einem Prozent. Beim Sommerkleid erkannte das
        Schnittmuster-Modell „T-Shirt und Hose“ statt eines Kleides – eine Grenze des Modells, nicht der Simulation.</p>
      {abb("rb-011.png", "Fehlerbehebung am Business-Look: Der Rock wurde knallblau statt navy (oben). Ursache war eine "
           "HTML-Standardfarbe im Stoff-Steckbrief; nach der Korrektur stimmt die Farbe (unten).", "48%")}</div>
    </section>""")

    teile.append(f"""<section>
      <h2><span class="nr">7</span>Vocals, Musik, Code</h2>
      <h3>Vocals</h3>
      <ul>
        <li><b>Text zu Sprache</b> mit Qwen3-TTS (Stimme per Beschreibung entwerfen, z. B. „eine tiefe, warme
          Männerstimme um die 50“) und Chatterbox Multilingual V3 (23 Sprachen); V3 brauchte für denselben Satz 3,0 statt
          10,5 Sekunden.</li>
        <li><b>Stimme klonen</b> aus einer kurzen Aufnahme, mit Stimmarchiv; der gesprochene Probetext wird automatisch
          erkannt.</li>
        <li><b>Audio zu Text</b> mit Qwen3-ASR und Whisper, Ausgabe als Text und Untertitel (.srt): eine
          56,6-minütige Aufnahme war in 9,2 Minuten erkannt.</li>
      </ul>
      <h3>Musik (Zusatzmodul)</h3>
      <p>Ein vorhandenes Open-Source-Programm diente als Vorlage: Es wurde dokumentiert, vollständig entfernt (50,9 GB
        frei) und als eigener Bereich aus den Originalquellen neu aufgebaut – Songs mit Gesang (ACE-Step 1.5 XL),
        Songtexter, Spurtrennung in Gesang und Beat und „Meine Stimme“. Der Bereich bleibt ein optionales
        Zusatzmodul.</p>
      <h3>Code</h3>
      <p>Lokale Code-Modelle (u. a. gpt-oss 20B, Qwen3-Coder 30B) bauen Websites, kleine Spiele und Skripte, die direkt
        als bedienbare Vorschau erscheinen und als Projekt weiterentwickelt werden können. Im Vergleich mit derselben
        Aufgabe (ein Breakout-Spiel) war gpt-oss mit 42 s am schnellsten.</p>

      <h2 style="margin-top:9mm"><span class="nr">8</span>Oberfläche und Gestaltung</h2>
      <p>Die Oberfläche soll sich anfühlen wie ein professionelles Werkzeug, aber ohne Einarbeitung funktionieren. Die
        wichtigsten Gestaltungsentscheidungen:</p>
      <ul>
        <li><b>Dunkel, ein Akzent:</b> Schwarzer Grund, damit Bilder und Videos leuchten; ein einziges Neongrün für
          alles, was man drücken soll.</li>
        <li><b>Farbe je Bereich:</b> Bild pink, Video orange, Code türkis, 3D indigo, Vocals lila, Musik gold, Werkstatt
          rot – dieselben Farben tragen die Ergebnisordner auf dem Rechner.</li>
        <li><b>Der Tacho:</b> Grafikkarte und Prozessor als Zeigerinstrumente mit Temperatur und Speicher, live neben
          dem Eingabefeld.</li>
        <li><b>Projekte ordnen:</b> anheften, ablegen und auflösen, ohne Ergebnisse zu verlieren.</li>
        <li><b>Bewegung mit Zweck:</b> Ladeanimationen, aufklappende Schubladen, ein Farbverlauf im Titel – dezent und
          abschaltbar über „Bewegung reduzieren“.</li>
      </ul>
      <div class="reihe" style="align-items:center">{abb("dock.jpg", "Eingabefeld mit Modellwahl, Sprache, Format, "
          "Generate und dem Tacho für Grafikkarte und Prozessor.", "68%", "oberflaeche")}
        {abb("tacho.png", "Der Tacho im Detail.", "32%", "oberflaeche")}</div>
    </section>""")

    rollen = "".join(f"<div><b>{t}</b>{s}</div>" for t, s in (
        ("Konzept und Steuerung", "Bereiche und Abläufe festgelegt (z. B. Fashion-Werkstatt mit „Schneiderei“ und "
                                  "„Anprobe“, Projekte für Code und „Text zu 3D“), Prioritäten gesetzt, Feinschliff vor "
                                  "neue Funktionen gestellt."),
        ("Gestaltung", "Detaillierte Vorgaben zur Oberfläche: Tacho-Anzeigen, Ladeanimationen, Ablagefelder,"
                       " Großansicht, Startseite, Farben und Abstände – so lange nachgebessert, bis es stimmte."),
        ("Test und Qualität", "Jede Funktion im eigenen Browser geprüft, Fehler mit genauen Beobachtungen gemeldet, "
                              "Testläufe und Benchmarks beauftragt, schwache Ergebnisse aussortiert (z. B. erste "
                              "3D-Vorlagen als zu beliebig verworfen)."),
        ("Entscheidungen", "Downloads und Installationen freigegeben, Modelle ausgewählt (z. B. Gemma 4 für die "
                           "Übersetzung, eigener UV-Ablauf statt PartUV), Rücksicht auf geteilte Hardware genommen, "
                           "Sicherung und Version 1.0 veranlasst.")))
    teile.append(f"""<section>
      <h2><span class="nr">9</span>Meine Rolle im Projekt</h2>
      <p>Das Projekt wurde mit einem KI-Programmierassistenten umgesetzt. Den Code habe ich nicht selbst geschrieben –
        mein Anteil lag in den Bereichen, die aus Technik ein brauchbares Produkt machen:</p>
      <div class="rollen">{rollen}</div>
      <div class="kasten">Gelernt habe ich dabei vor allem, wie man einen KI-Assistenten wie ein Entwicklungsteam führt:
        Anforderungen präzise formulieren, Ergebnisse kritisch prüfen statt übernehmen und für jede Änderung eine
        Gegenprobe verlangen.</div>

      <h2 style="margin-top:9mm"><span class="nr">10</span>Was ich gelernt habe</h2>
      <p>Während des Projekts hat sich vieles selbstverständlich angefühlt – erst im Rückblick wird sichtbar, wie viele
        Fähigkeiten aus dem Studium Multimedia-Marketing darin stecken und welche neu dazugekommen sind:</p>
      {tabelle(("Kompetenz", "Wo sie im Projekt gebraucht wurde"), KOMPETENZEN)}
      <p>Besonders wertvoll war die Verbindung von Gestaltung und Technik: Ich musste nicht programmieren können, um ein
        technisches Produkt zu verantworten – aber ich musste genau wissen, was es leisten soll, wie es aussehen soll und
        woran man erkennt, dass es funktioniert. Genau diese Rolle zwischen Idee, Nutzer und Umsetzung ist im Marketing
        und in der Medienproduktion gefragt, und mit KI-Werkzeugen wird sie noch wichtiger.</p>
    </section>""")

    teile.append(f"""<section>
      <h2><span class="nr">11</span>Probleme und Lösungen</h2>
      <p>Die meisten Schwierigkeiten entstanden nicht in einzelnen Funktionen, sondern im Zusammenspiel – vor allem mit
        der AMD-Grafikkarte, deren Software-Unterstützung für KI weniger ausgereift ist als bei NVIDIA.</p>
      <div style="font-size:.93em">{tabelle(("Problem", "Ursache", "Lösung"), PROBLEME)}</div>
      <h3>Lehre aus dem Labor-PC</h3>
      <p>Für große Videomodelle wurde zeitweise ein leistungsstarker Laborrechner der Hochschule angebunden. Eine
        Neuinstallation dort beeinträchtigte die Arbeit einer anderen Person, die denselben Rechner nutzte. Die Anbindung
        wurde daraufhin pausiert; seitdem gilt die Regel, auf geteilten Rechnern nichts ohne vorherige Absprache zu
        verändern.</p>
      <h3>Systematische Fehlersuche vor Version 1.0</h3>
      <p>Am letzten Tag wurde das gesamte Studio geprüft: vier Code-Prüfungen (Brücke, Werkstatt und 3D, übrige
        Oberfläche) und ein Funktionstest mit je einem echten Auftrag pro Bereich. Von 44 Funden wurden zuerst alle
        behoben, die Daten kosten oder Aufträge hängen lassen konnten, danach die übrigen – etwa ein Abbruch, der bei
        3D erst nach Minuten wirkte und jetzt nach einer Sekunde greift. Am Ende bestand der Funktionstest 13 von 13.</p>
    </section>""")

    technik = tabelle(("Bereich", "Technik"), TECHNIK)
    teile.append(f"""<section>
      <h2><span class="nr">12</span>Ergebnisse und Ausblick</h2>
      <h3>Was das Projekt zeigt</h3>
      <ul>
        <li><b>Professionelle KI-Werkzeuge laufen auf einem Gaming-PC:</b> Bild in Sekunden, Video in Minuten,
          3D-Modelle und simulierte Kleidung – ohne Cloud und ohne laufende Kosten.</li>
        <li><b>Die Qualität der Eingabe entscheidet:</b> Konkrete, gut formulierte Prompts im Stil von Katalogfotos
          lieferten deutlich bessere 3D-Modelle als vage Motive.</li>
        <li><b>Testen ist die halbe Arbeit:</b> Systematische Testläufe fanden Fehler, die im Alltag niemand bemerkt
          hätte (z. B. ein Sampler, der Bilder unbemerkt verschlechterte).</li>
        <li><b>Modelle haben Grenzen:</b> Das Schnittmuster-Modell liest Kleider als T-Shirt und Hose, dunkler Satin
          wird in 3D schwarz, Videos morphen bei großen Veränderungen. Das Studio kennzeichnet solche Bausteine als
          „Experimentell“.</li>
      </ul>
      <h3>Sicherung</h3>
      <p>Der gesamte eigene Code liegt in einem privaten GitHub-Repository, der Stand vom 8. November ist als
        <b>v1.0</b> markiert – mit Anleitung zur Wiederherstellung auf einem neuen Rechner (auch unter Windows über
        WSL2), den exakten Paketständen aller Umgebungen und einer Liste aller Modelle. Persönliche Daten,
        Zugangsdaten und fremder Lizenzcode sind bewusst ausgenommen; ein früher Stand mit privaten Daten wurde aus dem
        Verlauf entfernt.</p>
      <h3>Nächste Schritte</h3>
      <ul>
        <li>Musik-Bereich als optionales Zusatzmodul fertigstellen und testen</li>
        <li>Schnittmuster für Kleider und Jacken verbessern, sobald bessere Modelle verfügbar sind</li>
        <li>Labor-PC nur nach Absprache wieder anbinden, um die gesperrten 14B-Videowerkzeuge freizuschalten</li>
        <li>Das Studio anderen zugänglich machen, etwa als Lehrbeispiel für lokale KI im Marketing</li>
      </ul>
      <h3>Eingesetzte Technologien</h3>
      {technik}
    </section>""")
    return "\n".join(teile)


def bauen():
    seite = (f'<!doctype html><html lang="de"><head><meta charset="utf-8"><title>KI-Studio – Praktikumsbericht</title>'
             f'<style>{CSS % {"schrift": SCHRIFT}}</style></head><body>{dokument()}</body></html>')
    with tempfile.TemporaryDirectory() as tmp:
        quelle = os.path.join(tmp, "bericht.html")
        with open(quelle, "w", encoding="utf-8") as fh:
            fh.write(seite)
        shutil.copy(quelle, os.path.join(MATERIAL, "praktikumsbericht.html"))
        subprocess.run(["google-chrome", "--headless=new", "--disable-gpu", "--allow-file-access-from-files",
                        "--no-pdf-header-footer", f"--print-to-pdf={ZIEL}", "--virtual-time-budget=8000",
                        f"--user-data-dir={tmp}/chrome", "file://" + quelle], check=True, capture_output=True)
    print(ZIEL)


if __name__ == "__main__":
    bauen()
