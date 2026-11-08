# Modelltest Bildmodelle – 05.11.2026 (Zusammenfassung)

Testauftrag `~/ki-studio/modelltest.py`: schickt Aufträge genau wie das Studio an die Brücke und trägt jedes
Ergebnis in den Verlauf ein (Projekt „Modelltest 05.11.2026“). Getestet: die vier lokalen Bildmodelle
(FLUX.2 Klein 4B, Z-Image-Turbo, Krea 2 Turbo, SDXL) mit Grenzwerten aller Regler, 1/2/4 MP, eigenen
Seitenverhältnissen (21:9), „Bild als Vorlage“ und deutschen Prompts. Das Labor (kiste) ist pausiert und
wurde nicht getestet.

Insgesamt 58 Bilder in vier Läufen. **Kein Absturz:** ComfyUI, Brücke und Grafikkarte liefen durchgehend,
kein Auftrag ist gescheitert. Es gab aber zwei Fehler, die Bilder kaputt machten, ohne dass irgendetwas
eine Fehlermeldung zeigte.

## Fehler 1: Z-Image mit 2 MP – zufälliger Falschfarben-Müll

- Bilder blass-bunt, nur noch Kanten zu sehen (Test 5, 9; Eingrenzung E6) – **auch mit den
  Standardwerten**, also bei ganz normaler Nutzung mit „2 MP“.
- Gleicher Seed und gleiche Einstellungen lieferten mal ein heiles, mal ein kaputtes Bild: E1 heil,
  dieselbe Einstellung 30 Minuten später in der Gegenprobe kaputt. Je länger ComfyUI lief, desto
  öfter: zuletzt **5 von 5 kaputt**.
- 1 MP war immer heil; FLUX.2 Klein (3,9 GB) und SDXL waren selbst mit 4 MP nie betroffen.
- Ursache: ComfyUIs „dynamic VRAM“ auf ROCm. Z-Image (12,3 GB) passt mit den Zwischenergebnissen von
  2 MP nicht mehr ganz in die 16-GB-Karte; beim Auslagern mitten im Bild kommt derselbe Pixelmüll
  heraus wie beim Fehler vom 2.11. (dort beim zweiten Bild mit schon geladenem Modell).
- **Behoben:** `--disable-dynamic-vram` in `comfyui-start.sh` (Sicherung:
  `sicherungen/comfyui-start.sh.vor-dynamic-vram`). Danach **10 von 10** Bildern mit 2 MP heil,
  dieselben fünf Seeds zweimal hintereinander, dazwischen Krea und FLUX mit 4 MP. Gleicher Seed ergab
  jetzt jedes Mal exakt dasselbe Bild.
- Preis: etwa ein Drittel langsamer (Z-Image 2 MP 38 s → 50–70 s, Krea 2 MP 68 s → 107 s,
  FLUX 4 MP 36 s → 50 s).
- ⚠ ComfyUI 0.43 warnt, dass der Schalter „bald entfernt“ wird. Nach einem ComfyUI-Update prüfen, ob
  ComfyUI noch startet, und gegentesten mit `python3 -I ~/ki-studio/modelltest.py nachher`.

## Fehler 2: Sampler dpmpp_2m bei Krea 2 und Z-Image

- Krea 2: mit dpmpp_2m verbrannt und überbelichtet (Test 10, E7, E8), mit „normal“ und „beta“,
  bei 1 MP genauso wie bei 2 MP, auch nach dem Neustart; mit 8 Schritten noch krümelig (E9).
  euler und res_multistep waren immer sauber.
- Z-Image: mit dpmpp_2m überschärft und übersättigt, mit Lichthöfen (E4 mit 1 MP; Nachher-Probe
  Nr. 16 mit 2 MP).
- FLUX.2 Klein: dpmpp_2m sauber (Test 8 mit 4 MP), dort bleibt er.
- **Behoben:** dpmpp_2m aus der Sampler-Auswahl von Krea 2 und Z-Image genommen
  (`studio/generation/catalog/models/local-images.ts`). Eine im Browser noch gespeicherte, nicht mehr
  angebotene Auswahl fällt jetzt auf die Vorgabe zurück, statt „Invalid sampler“ zu melden
  (`studio/generation/catalog/parse-settings.ts`). Studio neu gebaut und neu gestartet.

## Ohne Befund

- **FLUX.2 Klein 4B:** alle 7 Fälle sauber, auch 4 MP in 9:16, 16:9 und 21:9, 2 bis 12 Schritte,
  CFG bis 2.
- **SDXL:** alle 6 Sampler/Scheduler sauber, 10 bis 60 Schritte. CFG 1 (unteres Reglerende) ergibt ein
  flaues, kontrastarmes Bild – kein Fehler, nur eine schwache Einstellung.
- **Krea 2** mit euler/res_multistep: sauber, auch 2 MP und 21:9.
- **„Bild als Vorlage“** (Z-Image, Krea; Stärke 0,2 bis 0,9): läuft ohne Fehler.
- **Deutsche Prompts:** werden übersetzt und richtig umgesetzt.

## Nebenbei bemerkt

- Die Vorlage für die Vorlage-Tests war fest als `krea2_00025_.png` eingetragen. Diese Datei war aber im
  Studio gelöscht worden und lag im Papierkorb; ComfyUI vergab ihren Namen an ein Testbild neu. Bestehende
  Verlaufseinträge sind davon nicht betroffen (geprüft: kein Eintrag teilt sich eine Datei, keiner zeigt
  ins Leere). Das Skript nimmt die Vorlage inzwischen aus dem aktuellen Verlauf.
- Das Bäckerei-Bild aus Test 2 wurde im Studio aus dem Verlauf gelöscht und liegt im Papierkorb
  (`zimage_00032_.png`).
- Die automatische Bildprüfung im Skript erkannte die Falschfarben-Bilder anfangs nicht (sie suchte nur
  schwarz, einfarbig und Rauschen). Jetzt meldet sie auch „verwaschen“ (Kontrast unter 15; heile Bilder
  lagen bei 27 bis 72, kaputte bei 10 bis 11). Verbrannte, überbelichtete Bilder wie die von Krea mit
  dpmpp_2m erkennt sie weiterhin nicht – Bilder ansehen bleibt nötig.

## Läufe und Einzelberichte

| Lauf | Aufruf | Bericht |
|---|---|---|
| Hauptlauf, 25 Fälle | `modelltest.py` | [Testbericht-Bildmodelle.md](Testbericht-Bildmodelle.md) |
| Eingrenzung, 12 | `modelltest.py eingrenzen` | [Testbericht-Bildmodelle-Eingrenzung.md](Testbericht-Bildmodelle-Eingrenzung.md) |
| Gegenprobe vorher, 5 | `modelltest.py gegenprobe` | [Testbericht-Bildmodelle-Gegenprobe.md](Testbericht-Bildmodelle-Gegenprobe.md) |
| Nachher-Probe, 16 | `modelltest.py nachher` | [Testbericht-Bildmodelle-Nachher.md](Testbericht-Bildmodelle-Nachher.md) |

Hinweis: Im Hauptbericht steht bei den kaputten Bildern noch „ok“ (alte Prüfung), und einige Links zeigen
auf wiederverwendete Dateinamen – die gültigen Bilder stehen im Verlauf.
