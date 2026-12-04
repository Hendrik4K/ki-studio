# Leitfaden: Modell-GIFs fürs README („Die lokalen KI-Modelle“)

Ein GIF je lokalem Modell, alle nach **demselben Ablauf und derselben Gestaltung**. Ein neues oder stärkeres Modell
bekommt nur einen neuen Eintrag in `MODELLE` in `demo_modell.py` und eigene echte Bilder. An der Gestaltung ändert sich nichts.
Die Gestaltung hat Hendrik am 02.12.2026 Schritt für Schritt abgenommen.

## Ablauf (Szenen in `demo_modell.py`, Name für `--nur`)

| # | Szene | Was passiert | Stand |
|---|---|---|---|
| 1 | `titel` | Weißer Untertitel steht von Anfang an da und ist genau so breit wie der fertige Schriftzug. Darüber baut sich der Name Wort für Wort auf („FLUX“ mittig → rutscht links, „3“ dazu → rutscht links, „KLEIN“ dazu). Zügig, kaum stehen lassen. | ✅ |
| 2 | `download` | Gelber Ordner links, rechts groß die GB (weiß, ein grüner Balken läuft durch die Ziffern), darunter der Name in Grün, darunter die Ladeleiste über die ganze Breite. Erst das Modell, dann „Werkzeuge“ (Text-Encoder + VAE zusammen). Kein Kleingedrucktes, keine Summe am Ende. | ✅ |
| 3 | `grafik` | Download rückt nach links, die Grafikkarte erscheint und **bleibt stehen**. Name groß mittig oben, darunter groß „VRAM“ mit Klapptafel + „GB“ und grauer Leiste. Maus zieht den Ordner auf die Karte, er schrumpft zur Mitte; Karte leuchtet grün, Lüfter drehen grün und schnell, solange die Leiste vollläuft. Die VRAM-Zahl klappt hoch bis zum Bedarf (**das Wichtigste für die Leute**). | ✅ |
| 4 | `prompt` | Karte rückt nach links (kleiner), rechts das Prompt-Feld, **genauso hoch wie die Karte**, mit Punkt-Linie verbunden. Prompt wird groß getippt, dann Modell → Sprache → Format → Qualität. Jedes Menü **überblendet das Textfeld**, dabei leuchtet das Feld unter der Maus auf, der gewählte Wert wird grün, danach leuchtet der Wert im Knopf einmal grün. GENERATE unten rechts in Knopfhöhe. | ✅ |
| 5 | `rechnen` | Feld fährt zur Karte ein. Aus „VRAM“ wird „LAST“, der Balken glüht rot mit wandernden Glutpunkten hinter **Milchglas**. Die Kartenumrandung leuchtet dabei **nicht**. Lüfter flackern rot → orange/gelb, zum Schluss grün → langsam grau. Karte wackelt. Bild kommt rechts aus der Karte, Rauschen in groben Pixeln → scharf. **Kein Ladebalken**: Der grüne Rahmen der **ganzen Kachel** läuft ab oben Mitte im Uhrzeigersinn (geschlossen = fertig). Darunter mittig „Zeit [Klapptafel] SEC“, am Ende „Fertig [25] SEC“, gleich groß. Das Bild wird am Ende nicht größer. | ✅ |
| 6 | `bearbeiten` | Schon beim Rechnen (Schritt 5) steht rechts vom Bild ein **grauer** Knopf „Bearbeiten“. Maus fährt drauf → grün, Klick: Bild rutscht nach links, Karte verschwindet, der Knopf wird zum Textfeld mit „ANPASSEN“ rechts. Text tippen (Maus wartet unter dem Feld), Klick auf ANPASSEN: **nur der geänderte Teil** wird in Blöcken grob (Maske = Freistellung mit „Hintergrund entfernen“, sonst Bildvergleich), weicher Übergang, Stufe für Stufe wieder scharf. Rahmen läuft neu, Zeit zählt, dann verschwindet das Feld. | ✅ |
| 7 | `weiter` | Überschrift „Weiter bearbeiten mit …“. Ohne Boxen: drei Bilder nebeneinander. Das Bild aus Schritt 6 wird klein auf Platz 1 (Text und Zeit weg) und verwandelt sich selbst („Kleidung tauschen“). Platz 2 und 3 entstehen neu („Stil ändern“, „Dinge ersetzen“). Unter jedem Bild der Befehl per Schreibmaschine, darunter **klein und mittig nur die Klapptafel mit SEC** (kein „Fertig“, kein Rahmen). Jede Bearbeitung muss **auf den ersten Blick anders** aussehen (Farbe, Ort, Stil). | ✅ |
| 8 | `werkzeuge` | Überschrift wechselt zu „Werkzeuge mit …“. X oben rechts schließt die Bilder (rechts, Mitte, links; X leuchtet beim Darüberfahren). Der linke Platz bleibt als graues Feld mit Upload-Symbol (Hover grün), kurzer Ladebalken, das Foto blendet ein. Werkzeugname getippt („Fashion-Sheet“), Ergebnis entsteht rechts in Blöcken, Klapptafel mit SEC. Dann dasselbe mit dem zweiten Werkzeug („Charakter-Sheet“, breites Ergebnis über zwei Plätze). Zum Schluss alles ausblenden → Schleife zum Titel. | ✅ |
| 6b | `staerken` | Für Modelle **ohne Bearbeiten** (z. B. Krea 2) statt 6–8. Karte und erstes Bild blenden aus. Überschrift aus `staerken_titel` ploppt **Teil für Teil** auf, das Stichwort (`staerken_gruen`) **grün mit Funkeln**. Erst danach drei graue Plätze, einer nach dem anderen: Stärke tippen, **Uhr läuft zuerst allein an**, dann wird das Grau weich zu groben Blöcken, die feiner werden; Uhr und Bild sind zusammen fertig. | 🔄 Krea |
| 6c | `bereiche` | In jede Stärke hinein (`bereiche`, Reihenfolge Licht & Raum → Essen → Menschen; Menschen kennt man schon aus dem Surf-Bild). **Kein Upload** (gehört zu den Werkzeugen, nicht hierher). X an den Kacheln, die Maus klickt **immer von rechts nach links**, die grauen Plätze bleiben stehen. Erster Bereich: sein Bild aus der Übersicht (`anker`) bleibt auf seinem Platz, die neue Überschrift ploppt Teil für Teil auf, dann wird der Name gelöscht und neu getippt (`anker_text`), danach entstehen die freien Plätze von links nach rechts (`mehr`). Weitere Bereiche: alle drei weg, Überschrift, dann entstehen drei **neue** Bilder aus `mehr` von links nach rechts (Tippen → Uhr → Bild) – das Übersichtsbild wird nicht noch einmal gerechnet (Hendrik 03.12.), also hier je drei Einträge in `mehr`. Querformat-Bilder werden für die Hochkant-Kachel mittig auf 3:4 beschnitten. Nach dem letzten Bereich alles ausblenden → Schleife. | 🔄 Krea |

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
  - Klick = grüner Ring. Beim Ziehen klebt sie am Ordner.
  - Neue Klickpunkte einer Szene trägt man in `MausPlan.__init__` ein (Zeitpunkt + Ort).
- **Klapptafel** (`klapp_tafel`) für alle Zahlen, die hochzählen: VRAM, Sekunden. Eine ganze Zahl hat eine Kachel je Stelle.
  Eine Kommazahl hat Kacheln für Ziffern und Komma, z. B. „9,5“ = drei Kacheln. Die Anzahl der Kacheln wechselt beim Zählen nicht.
- Verpixeln statt Fortschrittsbalken: Rauschen und Übergänge in groben Blöcken.
- **Grünes Stichwort mit Funkeln** in Überschriften (`ueberschrift(..., gruen=...)`): das Wort, um das es geht, in Lime.
  Funkel-Art mit `--funkeln glanz|sterne|glitzer|aus` (Standard `glanz`). Funkeln nur im Überschrift-Bereich, sonst wird das GIF groß.
- **Überschriften Teil für Teil** (`ueberschrift`, wie der Titel): erstes Wort ploppt mittig auf, jedes weitere schiebt die Gruppe weich nach links. Grünes Stichwort und Modellname ploppen als Ganzes. Die Animation geht erst weiter, wenn die Überschrift steht (`kopf_dauer`).
- **Bild entsteht ohne Doppel-Blitz** (`kachel_entsteht`): nach dem Tippen erst nur die Uhr (Blick auf die Uhr), dann Grau → Blöcke weich überblenden (Blick aufs Bild).

## Ehrlichkeit (wichtig)

- **Nur echte Ergebnisse** des Modells aus `ComfyUI/output/studio/`, mit echten Zeiten.
  Die Zeiten kommen aus den Dateizeiten aufeinanderfolgender Läufe oder werden gemessen.
- Einstellungen im GIF (Format, Qualität, Sprache) müssen zum gezeigten Bild passen. Sonst **neu rechnen** (nach Hendriks Go, über die Brücke).
  Bei der Qualität die höchste Stufe wählen, die das Modell im Studio anbietet.
- Keine erfundenen Messwerte (z. B. keine Last in Prozent).
- Jede Kachel zeigt **genau einen echten Auftrag**: Zeit vom Abschicken bis fertig (Modell schon geladen), so viele Kacheln in der Klapptafel wie die Endzahl Stellen hat.
- Beim Rechnen über die Brücke: immer nur ein Auftrag; `_uebersetzen: false` mit fertigem englischem Prompt – sonst lädt die Brücke zusätzlich Gemma 4 auf die Grafikkarte (02.12.2026: 15,6 von 16 GB, abgebrochen). Läufe danach im Studio-Verlauf eintragen (`/local/state` upsertRuns).
- Nur zeigen, was das Modell wirklich kann. Beispiel: „Hintergrund entfernen“ macht BiRefNet, nicht FLUX.
- Öffentliches Repo: keine echten Personen, keine Marken-Nachbauten, keine privaten Daten.

## Neues Modell hinzufügen

1. Eintrag in `MODELLE` (`demo_modell.py`): `name`, `titel`, `unterzeile`, `download` (aus `KI-Modelle/Übersicht.txt`),
   `vram` (aus `studio/generation/catalog/models/local-images.ts`), `prompt`, `bild` (Datei, Sekunden), `bearbeiten`,
   `weiter_start`, `weiter` (drei echte Bearbeitungen), `werkzeuge8` (nur Echtes, sonst Szene weglassen),
   `menues` (Werte wie im Studio, gewählter Index).
   Kann das Modell nicht bearbeiten: statt `bearbeiten`/`weiter`/`werkzeuge8` die Szenen `staerken` und `bereiche`
   mit `staerken_titel`, `staerken_gruen`, `staerken` (Datei, Beschriftung, Sekunden) und `bereiche`
   (`titel`, `gruen`, `anker`, `anker_text`, `mehr`); Vorlage: Eintrag `krea2`.
2. Echte Bilder rechnen: über die Brücke, immer nur ein Auftrag, nach Hendriks Go. Zeiten messen und notieren.
3. Szenen einzeln prüfen (Hendrik nimmt Schritt für Schritt ab): `python3 -I docs/demos/demo_modell.py <modell> ziel.gif --nur titel,download,grafik`.
4. Ganzes GIF bauen: `python3 -I docs/demos/demo_modell.py <modell> docs/demos/modelle/<name>.gif`.
   Größe prüfen (Ziel: unter 5 MB; GIF 1050 px breit, 10 Bilder/s, 256 Farben – mit 128 wirkten Haut und Glitzer zerstückelt). Für Farbtests `--bilder <ordner>` behält die Einzelbilder.
5. Beste Bilder verkleinert nach `docs/bilder/modelle/<name>/` und im README einen `<details>`-Block ergänzen (Vorlage: FLUX 3 Klein).

Alles wird auf dem Prozessor gezeichnet (PIL + ffmpeg). Die Grafikkarte wird dafür nicht gebraucht.
