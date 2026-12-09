# Leitfaden: Modell-GIFs fürs README („Die lokalen KI-Modelle“)

Ein GIF je lokalem Modell, alle nach **demselben Ablauf und derselben Gestaltung**. Ein neues oder stärkeres Modell
bekommt nur einen neuen Eintrag in `MODELLE` in `demo_modell.py` und eigene echte Bilder. An der Gestaltung ändert sich nichts.
Die Gestaltung hat Hendrik am 02.12.2026 Schritt für Schritt abgenommen, die Erweiterungen am 03. und 04.12.2026.

**Jedes GIF zeigt die Stärke seines Modells** (Hendrik 04.12.): Der Anfang (Titel bis Rechnen) ist immer gleich, danach
kommt das, was dieses Modell besonders macht. Sonst sehen drei Bildmodelle hintereinander gleich aus.

| Modell (`MODELLE`) | GIF | Szenen nach `rechnen` | zeigt | fps |
|---|---|---|---|---|
| `flux3` | `modelle/flux-3-klein.gif` | `bearbeiten`, `weiter`, `werkzeuge`, `waende` | Bearbeiten und Werkzeuge | 10 |
| `krea2` | `modelle/krea2-turbo.gif` | `tafeln`, `waende` | Fotorealismus, viele Themen | 15 |
| `zimage` | `modelle/z-image-turbo.gif` | `tafeln`, `waende` | Schrift im Bild (Startbild), viele Themen | 15 |
| `trellis2` | `modelle/trellis-2.gif` | `modelle3d` | Foto → 3D-Modell, eigene Modelle | 15 |
| `qwen21` | `modelle/qwen-image-2-1-turbo.gif` | `ebenen`, `bearbeiten3`, `tafeln`, `waende` | transparente Bilder (RGBA) und Bearbeiten | 15 |

## Ablauf (Szenen in `demo_modell.py`, Name für `--nur`)

| # | Szene | Was passiert | Stand |
|---|---|---|---|
| 1 | `titel` | Weißer Untertitel steht von Anfang an da und ist genau so breit wie der fertige Schriftzug. Darüber baut sich der Name Wort für Wort auf („FLUX“ mittig → rutscht links, „3“ dazu → rutscht links, „KLEIN“ dazu). Zügig, kaum stehen lassen. | ✅ |
| 2 | `download` | Gelber Ordner links, rechts groß die GB (weiß, ein grüner Balken läuft durch die Ziffern), darunter der Name in Grün, darunter die Ladeleiste über die ganze Breite. Erst das Modell, dann die Werkzeuge (Text-Encoder, VAE …) je Eintrag in `download`. Kein Kleingedrucktes, keine Summe am Ende. | ✅ |
| 3 | `grafik` | Download rückt nach links, die Grafikkarte erscheint und **bleibt stehen**. Name groß mittig oben, darunter groß „VRAM“ mit Klapptafel + „GB“ und grauer Leiste. Maus zieht den Ordner auf die Karte, er schrumpft zur Mitte; Karte leuchtet grün, Lüfter drehen grün hoch, solange die Leiste vollläuft, danach wieder langsam. Die VRAM-Zahl klappt hoch bis zum Bedarf (**das Wichtigste für die Leute**). | ✅ |
| 4 | `prompt` | Karte rückt nach links (kleiner), rechts das Prompt-Feld, **genauso hoch wie die Karte**, mit Punkt-Linie verbunden. Prompt wird groß getippt, dann Modell → Sprache → Format → Qualität. Jedes Menü **überblendet das Textfeld**, dabei leuchtet das Feld unter der Maus auf, der gewählte Wert wird grün, danach leuchtet der Wert im Knopf einmal grün. GENERATE unten rechts in Knopfhöhe. Bei TRELLIS.2 wird statt zu tippen ein Foto **hereingezogen** (siehe Gestaltungsregeln). | ✅ |
| 5 | `rechnen` | Feld fährt zur Karte ein. Aus „VRAM“ wird „LAST“, der Balken glüht rot mit wandernden Glutpunkten hinter **Milchglas**. Die Kartenumrandung leuchtet dabei **nicht**. Lüfter laufen schnell hoch, flackern rot → orange/gelb, zum Schluss grün → langsam grau. Karte wackelt. Bild kommt rechts aus der Karte, Rauschen in groben Pixeln → scharf. **Kein Ladebalken**: Der grüne Rahmen der **ganzen Kachel** läuft ab oben Mitte im Uhrzeigersinn (geschlossen = fertig). Darunter mittig „Zeit [Klapptafel] SEC“, am Ende „Fertig [25] SEC“, gleich groß. Das Bild wird am Ende nicht größer. Bei TRELLIS.2 dreht sich das Modell (Blender-Drehung) und wird dabei von groben Blöcken zu scharf. | ✅ |
| 6 | `bearbeiten` | Schon beim Rechnen (Schritt 5) steht rechts vom Bild ein **grauer** Knopf „Bearbeiten“. Maus fährt drauf → grün, Klick: Bild rutscht nach links, Karte verschwindet, der Knopf wird zum Textfeld mit „ANPASSEN“ rechts. Text tippen (Maus wartet unter dem Feld), Klick auf ANPASSEN: **nur der geänderte Teil** wird in Blöcken grob (Maske = Freistellung mit „Hintergrund entfernen“, sonst Bildvergleich), weicher Übergang, Stufe für Stufe wieder scharf. Rahmen läuft neu, Zeit zählt, dann verschwindet das Feld. | ✅ FLUX |
| 7 | `weiter` | Überschrift „Weiter bearbeiten mit …“, **„bearbeiten“ grün**. Ohne Boxen: drei Bilder nebeneinander. Das Bild aus Schritt 6 wird klein auf Platz 1 (Text und Zeit weg) und verwandelt sich selbst („Kleidung tauschen“). Platz 2 und 3 entstehen neu („Stil ändern“, „Dinge ersetzen“). Unter jedem Bild der Befehl per Schreibmaschine, darunter **klein und mittig nur die Klapptafel mit SEC** (kein „Fertig“, kein Rahmen). Jede Bearbeitung muss **auf den ersten Blick anders** aussehen (Farbe, Ort, Stil). | ✅ FLUX |
| 8 | `werkzeuge` | Die alte Überschrift blendet aus, „Werkzeuge mit …“ ploppt Teil für Teil neu auf, **„Werkzeuge“ grün**. X oben rechts schließt die Bilder (rechts, Mitte, links; X leuchtet beim Darüberfahren). Der linke Platz bleibt als graues Feld mit Upload-Symbol. **Kein Klick auf Upload:** Die Maus zieht das Foto von unten rechts ins Feld (`foto_ziehen`), es schrumpft beim Ablegen hinein, kurzer Ladebalken. Werkzeugname getippt („Fashion-Sheet“), Ergebnis entsteht rechts in Blöcken, Klapptafel mit SEC. Dann dasselbe mit dem zweiten Foto und Werkzeug („Charakter-Sheet“, breites Ergebnis über zwei Plätze). | ✅ FLUX |
| 9 | `tafeln` | Für Bildmodelle ohne Bearbeiten (Krea 2, Z-Image). Karte und erstes Bild blenden aus, „Alles mit …“ ploppt auf. Links eine Liste grauer Tafeln (2 Spalten, bleibt eine allein, wird sie doppelt breit), die nacheinander ihr Thema zeigen; rechts klappt dazu das große Bild um, darunter fest die echten Sekunden. Einträge: `vielfalt.bilder` (Datei, Thema, Sekunden). | ✅ Krea, Z-Image |
| 10 | `waende` | Überschrift „Eigene Ergebnisse mit …“ (grün: „Eigene Ergebnisse“). Bilderwand mit 30 Plätzen, die Bilder klappen **Kachel für Kachel, Zeile für Zeile von links oben** ein, dann die nächsten 30 darüber, bis alle durch sind. Liste: JSON-Datei mit Dateinamen (`modelle/<modell>-waende.json`). Danach alles ausblenden → Schleife zum Titel. | ✅ FLUX, Krea, Z-Image |
| 12 | `transparent` | Nur Qwen-Image 2.1. „Transparent mit …“ ploppt auf, drei Sticker entstehen wie bei `staerken` auf dem **Studio-Schachbrett**. Danach wischt der Hintergrund hinter allen drei leicht versetzt von links nach rechts weiter: Lime → Foto → zurück zum Schachbrett (`transparent.gruende`). So sieht man, dass der Hintergrund wirklich fehlt und Glas halbdurchsichtig bleibt. | ✅ Qwen |
| 14 | `ebenen` | Qwen-Image 2.1 seit 09.12. (statt `transparent`, Hendrik: „wie Greenscreen, Ebenen sinnvoll platzieren“). „Transparent mit …“ ploppt auf. Je **Film-Einstellung**: links die Ebenen-Karten (Schachbrett, Name, echte Sekunden), rechts das 16:9-Filmbild. Erst steht der leere Hintergrund (Schild „Vorher“, rot), dann fliegen die Ebenen einzeln von ihrer Karte ins Bild (was über den Rand ragt, blendet weich aus), am Ende „Nachher“ (Lime). Weicher Wechsel zur nächsten Einstellung. Unter dem Bild: „Hintergrund · normal · N s“. Liste: `ebenen.shots` (`name`, `grund` = (Datei, s), `ebenen` = (Datei, Name, s, (Mitte x, Unterkante y, Höhe[, Helligkeit[, Farbe]])), wahlweise `vorlage` = (Foto, Text, s): steht vorher im Filmbild und blendet in den Hintergrund; `tausch` = (Datei, Name, s): neuer Hintergrund, wenn alle Ebenen drin sind). Hintergrund normal 16:9, Ebenen transparent; eingesetzt nur mit Position/Größe (dunkle Szene: Ebene abdunkeln). Nur Motive zeigen, bei denen die Ebene sichtbar etwas bringt (Staub war zu schwach → weggelassen). | ✅ Qwen |
| 13 | `bearbeiten3` | „Bearbeiten mit …“ ploppt auf, drei **Ausgangsbilder** blenden ein. Unter jedem wird der Befehl getippt, dann wird nur der geänderte Teil grob und wieder scharf (`Bearbeitung`), Klapptafel mit den echten Sekunden. Liste: `bearbeiten3.liste` (Quelle, Ergebnis, Befehl, Sekunden). | ✅ Qwen |
| 11 | `modelle3d` | Nur TRELLIS.2. „Eigene 3D-Modelle mit …“ ploppt auf. Links Namenstafeln, die nacheinander umklappen (aktuelle mit grünem Rand). In der Mitte dreht sich das Modell und wird dabei von groben Blöcken scharf (`M3_SCHAERFE`), darunter die echte Rechenzeit und Qualität aus dem json-Eintrag. Rechts klappt das Foto, aus dem es entstand, mit Punkt-Linie zum Modell. Liste: `modelle3d.liste`. | ✅ TRELLIS |

Ältere Fassungen bleiben im Skript und lassen sich mit `--nur` noch bauen, sind aber in keinem README-GIF:
`staerken` + `bereiche` (Krea: drei Stärken, dann je drei Bilder pro Bereich), `ratter` + `mehr`, `vielfalt` + `wand`, `alle`, `themen`.
Ausführliche Beschreibung in Hendriks Worten: Drehbuch in den gemeinsamen Notizen (`repoui-drehbuch-flux3.md`).

## Gestaltungsregeln

- **Alles groß und gut lesbar**, der Blick bleibt in der Mitte. **Keine Schrittleiste** unten.
- Farben, Schrift, Karten und Punkt-Linien kommen aus `demo_gif.py` (Studio-Look): Lime als Akzent, Space Grotesk.
- Hintergrund ruhig (Punktraster ohne Funkeln). Ein funkelnder Hintergrund verdoppelt die GIF-Größe.
- **Eine Maus für das ganze GIF** (`MausPlan`), keine eigene Maus je Szene:
  - taucht nach dem Titel klein **unten rechts** auf und blendet am Ende **in derselben Ecke** aus. So passt die Schleife.
  - fährt **im leichten Bogen** zum Ziel (mal links-, mal rechtsherum) und schwingt beim Ankommen minimal nach, also nicht schnurgerade.
  - verlässt nie das Bild. Wird sie länger als gut 2 s nicht gebraucht, wartet sie **klein in der nächsten unteren Ecke**.
  - ist **groß (gut 1,5-fach)** kurz vor und nach einem Klick und beim Ziehen, in der Pause klein.
  - Beim Tippen: erst ins Feld klicken, **während des Tippens weg**, danach an derselben Stelle wieder da.
  - Klick = grüner Ring. Beim Ziehen klebt sie am Ordner bzw. am Foto.
  - Neue Klickpunkte einer Szene trägt man in `MausPlan.__init__` ein (Zeitpunkt + Ort). Zieh-Wege kommen als
    `(start, ende, von, nach)` in `MausPlan.ziehs`.
- **Fotos werden hereingezogen, nicht per Klick hochgeladen** (Hendrik 04.12.): `foto_ziehen(bild, s, foto, (z0, z1), ziel)`.
  Das Foto kommt von `ZIEH_VON` (unten rechts, außerhalb des Bildes), hängt leicht gekippt an der Maus und schrumpft
  beim Ablegen ins Feld. Erst danach läuft der kurze Ladebalken.
- **Lüfter** (`LUEFTER_TEMPO[szene] = tempo(s)`, Werte 0,3 = Leerlauf bis 3,0 = volle Last): Der Winkel wird über die
  ganze Zeit aufsummiert (`luefter_tabelle`), sonst springen die Lüfter bei jedem Tempowechsel. Höchstens ~19° pro Bild
  (`luefter_gps`), sonst sieht man bei 5 Flügeln den Speichen-Effekt (Lüfter scheinen stillzustehen oder rückwärts zu drehen).
  Dazu eine Bewegungsspur aus 4 blassen Kopien. Das gilt auch bei 10 fps, die Grenze richtet sich nach `--fps`.
- **Transparente Bilder** (Alpha unter 200) zeigt `laden` wie das Studio auf dem dunklen Schachbrett; für Hochkant-Kacheln
  wird nicht beschnitten, sondern durchsichtig aufgefüllt. Das Original mit Alpha liegt in `ALPHA` (Hintergrund tauschen).
- Zu lange Namen im Titel werden automatisch kleiner (`Titel`), damit sie ins Bild passen.
- **Klapptafel** (`klapp_tafel`) für alle Zahlen, die hochzählen: VRAM, Sekunden. Eine ganze Zahl hat eine Kachel je Stelle.
  Eine Kommazahl hat Kacheln für Ziffern und Komma, z. B. „9,5“ = drei Kacheln. Die Anzahl der Kacheln wechselt beim Zählen nicht.
- Verpixeln statt Fortschrittsbalken: Rauschen und Übergänge in groben Blöcken (`Ergebnis(bild).entrauscht(lauf)`;
  `stufen[2:]` überspringt die gröbsten Stufen, wenn ein Bild schon erkennbar anfangen soll).
- **Grünes Stichwort mit Funkeln** in Überschriften (`ueberschrift(..., gruen=...)`): das Wort, um das es geht, in Lime.
  Funkel-Art mit `--funkeln glanz|sterne|glitzer|aus` (Standard `glanz`). Funkeln nur im Überschrift-Bereich, sonst wird das GIF groß.
- **Überschriften Teil für Teil** (`ueberschrift`, wie der Titel): erstes Wort ploppt mittig auf, jedes weitere schiebt die Gruppe weich nach links. Grünes Stichwort und Modellname ploppen als Ganzes. Wechselt die Überschrift, blendet die alte aus und die neue ploppt neu auf. Die Animation geht erst weiter, wenn die Überschrift steht (`kopf_dauer`).
- **Bild entsteht ohne Doppel-Blitz** (`kachel_entsteht`): nach dem Tippen erst nur die Uhr (Blick auf die Uhr), dann Grau → Blöcke weich überblenden (Blick aufs Bild).

## Ehrlichkeit (wichtig)

- **Nur echte Ergebnisse** des Modells aus `ComfyUI/output/studio/`, mit echten Zeiten.
  Die Zeiten kommen aus den Dateizeiten aufeinanderfolgender Läufe oder werden gemessen.
- Einstellungen im GIF (Format, Qualität, Sprache) müssen zum gezeigten Bild passen. Sonst **neu rechnen** (nach Hendriks Go, über die Brücke).
  Bei der Qualität die höchste Stufe wählen, die das Modell im Studio anbietet.
- Keine erfundenen Messwerte (z. B. keine Last in Prozent). VRAM im GIF = gemessene Spitze auf der Karte minus das,
  was der Desktop ohnehin belegt (`/sys/class/drm/card1/device/mem_info_vram_used` während der Läufe mitlesen).
- Jede Kachel zeigt **genau einen echten Auftrag**: Zeit vom Abschicken bis fertig (Modell schon geladen), so viele Kacheln in der Klapptafel wie die Endzahl Stellen hat.
  Fehlt bei alten Bildern die Zeit: gleicher Prompt + gleicher Seed noch einmal über die Brücke, Zeit messen. Der erste Lauf
  (Modell lädt noch) zählt nicht. Die Doppel aus dem Zeitmessen danach aus `output/studio` nach `output/zeitmessung/` verschieben,
  damit die Galerie im Studio nicht doppelt ist.
- Beim Rechnen über die Brücke: immer nur ein Auftrag; `_uebersetzen: false` mit fertigem englischem Prompt – sonst lädt die Brücke zusätzlich Gemma 4 auf die Grafikkarte (02.12.2026: 15,6 von 16 GB, abgebrochen). Läufe danach im Studio-Verlauf eintragen (`/local/state` upsertRuns).
- Nur zeigen, was das Modell wirklich kann. Beispiel: „Hintergrund entfernen“ macht BiRefNet, nicht FLUX.
  Kann das **Studio** etwas zusätzlich (z. B. „Bild als Vorlage“ bei Krea 2 und Z-Image), steht das im README-Text
  ausdrücklich als Studio-Funktion und erst, nachdem es mit echten Läufen geprüft ist. Im GIF wird es nicht als Stärke des Modells gezeigt.
- Öffentliches Repo: keine echten Personen, keine Marken-Nachbauten, keine privaten Daten. Auch nicht nebenbei: Qwen malt auf Turnschuhe gern ein echtes Markenzeichen und auf Raumanzüge Flaggen-Aufnäher (auch mit „ohne Logo“) – jedes Bild ansehen, sonst neu rechnen oder weglassen.
- Qwen-Image 2.1 Turbo stellt fertige Fotos nicht frei (nur der Himmel wird durchsichtig) und zieht Personen per Bearbeiten nicht um (09.12., 5 Versuche). Solche Ketten nicht als Qwen zeigen; Figuren gleich transparent erzeugen.
- Vorher/Nachher nur, wo es gemessen stimmt (09.12.: „normal + Hintergrund entfernen“ war bei Glas, Feuer und Leuchten besser als Qwen transparent – solche Vergleiche nicht zeigen).

## Neues Modell hinzufügen

1. Eintrag in `MODELLE` (`demo_modell.py`), Vorlage je nach Stärke:
   - **Grundlage (alle):** `name`, `titel`, `unterzeile`, `download` (aus `KI-Modelle/Übersicht.txt`), `vram` (gemessen),
     `prompt`, `bild` (Datei, Sekunden, Schritte), `menues` (Werte wie im Studio, gewählter Index), `szenen` (Reihenfolge).
   - **Kann bearbeiten** (Vorlage `flux3`): `bearbeiten`, `weiter_start`, `weiter` (drei echte Bearbeitungen),
     `werkzeuge8` (nur Echtes, sonst Szene weglassen) und `waende_eigen` (`waende`, `waende_titel`, `waende_gruen`).
   - **Nur Bilder** (Vorlage `zimage` oder `krea2`): `vielfalt` mit `titel`, `gruen`, `bilder` (Datei, Thema, Sekunden),
     `waende`, `waende_titel`, `waende_gruen`.
   - **Transparent und Bearbeiten** (Vorlage `qwen21`): `ebenen` (`titel`, `gruen`, `shots`; älter: `transparent` mit `bilder`, `gruende`) und
     `bearbeiten3` (`titel`, `gruen`, `liste`), danach wie „Nur Bilder“. Höchstens 4 Menüs; passt eine Pille nicht
     neben GENERATE, das unveränderte Menü weglassen (Qwen: kein Format, bleibt 1:1).
   - **3D** (Vorlage `trellis2`): `foto`, `foto_zeile`, `fest`, `drehung` (id aus `output/studio/3d/`) und `modelle3d.liste`
     (id, Name, Foto). Rechenzeit kommt aus `rechenzeit` im json-Eintrag.
2. Echte Bilder rechnen: über die Brücke, immer nur ein Auftrag, nach Hendriks Go. Zeiten und VRAM-Spitze messen und notieren.
   Die Auswahl (Themenbilder, Wand, Galerie) trifft Hendrik auf einer Auswahlseite.
3. Szenen einzeln prüfen (Hendrik nimmt Schritt für Schritt ab): `python3 -I docs/demos/demo_modell.py <modell> ziel.gif --nur titel,download,grafik`.
4. Ganzes GIF bauen: `python3 -I docs/demos/demo_modell.py <modell> docs/demos/modelle/<name>.gif --fps 15`
   (FLUX wurde mit 10 fps gebaut). GIF 1050 px breit, 256 Farben – mit 128 wirkten Haut und Glitzer zerstückelt.
   Die fünf fertigen GIFs sind 8,8–14,3 MB groß (Stand 09.12.2026, Qwen am größten). Für Farbtests `--bilder <ordner>` behält die Einzelbilder.
5. README-Block (`<details>` je Modell, Deutsch und Englisch): GIF oben, dann ein kurzer Steckbrief in ganzen Sätzen
   (wer, wann, wie groß, VRAM, Download, Tempo, Lizenz, Links) und eine aufklappbare Galerie
   „Die besten Bilder mit Prompt“: Tabelle mit Bild (45 %) links, rechts fetter Titel, Prompt als ```text-Block
   (Zeilen bis 46 Zeichen) und `<sub>Format · MP · Sekunden</sub>`. Bilder vorher ohne Metadaten auf höchstens 720 px
   verkleinern nach `docs/bilder/modelle/<name>/NNN-titel.jpg`. Vorlagen: FLUX 3 Klein, Z-Image Turbo.
   3D-Modelle statt Bildern: kleine Vorschau-GIFs mit `docs/demos/demo_3d_paar.py` (siehe unten), Tabelle mit GIF (62 %).

## Kleines 3D-Vorschau-GIF (`demo_3d_paar.py`)

Links das Foto, drei grüne Punkte, rechts das drehende Modell (644 × 300 px, 48 Bilder à 80 ms). Die Drehung kommt aus
`ComfyUI/output/studio/3d/<id>_drehung.mp4`, die Blender nach jedem TRELLIS-Lauf rendert.

    python3 -I docs/demos/demo_3d_paar.py <id> <foto.png> docs/demos/3d/<name>.gif

Alles wird auf dem Prozessor gezeichnet (PIL + ffmpeg). Die Grafikkarte wird dafür nicht gebraucht.
