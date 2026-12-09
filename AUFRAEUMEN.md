# Aufräumen – Befund und Plan (28.11.2026)

Ein Durchgang wie ein erfahrener Entwickler: Was ist doppelt, was wird nicht mehr benutzt, welche Dateien sind
zu lang, welche Regeln stehen verstreut im Code? Ziel: weniger und klarerer Code, den andere KI-Helfer leicht
ändern können – ohne dass das Studio anders funktioniert.

Gemacht wurden nur Dinge **ohne Risiko** (Verhalten Byte für Byte gleich). Alles Größere steht unten als
Vorschlag, sortiert nach Nutzen und Risiko. Die Landkarte des Projekts steht in `ARCHITEKTUR.md`.

## Wie geprüft wurde

- Unbenutzter Code: ein Prüfskript mit dem TypeScript-Compiler (welche Datei importiert wen, welche
  Ausfuhr benutzt niemand), danach jede Fundstelle per Suche über das **ganze** Projekt (auch Python, Skripte,
  Doku) gegengeprüft. Für die Brücke: Python-`ast` plus Suche, inklusive `bruecke_training.py`, das Namen der
  Brücke direkt benutzt.
- Danach jedes Mal: `tsc --noEmit` (auch mit `--noUnusedLocals`), `pnpm lint`, `pnpm build`,
  `python3 -m py_compile`, und die drei Tests unter `studio/scripts/*.test.mjs`. Alles grün.

## Was erledigt ist (jeder Commit einzeln übernehmbar)

| Commit | Was | Zeilen |
|---|---|---|
| alte Charakter-Workflow-Seite | `components/studio/charakter-workflow.tsx` wurde von keiner Datei mehr eingebunden (das Charakter-Sheet läuft seit 27.11. auf der Leinwand). Aus `lib/studio/charakter-workflow.ts` bleibt nur, was die Leinwand braucht. | −1 132 |
| NO-FAB-Pinguin | `no-fab.tsx` und sein Bild – seit 26.11. nicht mehr angezeigt. | −198 |
| Reste der Higgsfield-Vorlage | `theme-provider.tsx`, `hero-composition.tsx`, `generation/plane.ts`, `generation/stores/media.ts`, `prompt.ts` – nirgends benutzt. | −195 |
| unbenutzte Funktionen | 17 Funktionen/Konstanten ohne einen einzigen Aufrufer (z. B. `findBlenderModel`, `useFernansicht`, `MyProjects`, `useMakeupBild`, `AufdeckenAuge`). | −291 |
| Brücke ohne SDXL | `sdxl_workflow` + Größen/Negativ-Prompt (seit 19.11. nicht mehr erreichbar); Kopfbeschreibung der Brücke auf heutigen Stand. | −27 |
| `fremd()` einmal | Herkunftsprüfung stand wortgleich in 5 Routen → `studio/lib/server/herkunft.ts`. | −9 |
| Prompt „genau wie die Vorlage“ einmal | stand wortgleich 3× (Lichtstufen, AI-Studio-Shots, Vergleiche) → `studio/lib/studio/prompt-texte.ts`. | +12 (davon 10 Kommentar) |
| KI-Auswahl einmal | „FLUX.2 Klein / FLUX 3 Klein / Krea 2“ stand 3× → `KI_WAHL` in `fashion-flow.ts`. | −4 |
| kleine Helfer einmal | `warte()` 3×, `isLocalFile()` 2×, Liste aus dem Browser-Speicher lesen 2× → `studio/lib/studio/helfer.ts`. | −2 (dafür eine Stelle statt sieben) |
| Kopfbeschreibungen | kurze Beschreibung oben in den 17 größten Dateien (was drin ist, grobe Gliederung, wo die Daten liegen). | +110 |
| Doku | `ARCHITEKTUR.md` (neu), diese Datei, Hinweise in `README.md` und `studio/README.md`. | |
| Cloud-Modelle raus (Hendriks Ja, 28.11.) | 28 Modelldateien der Higgsfield-Vorlage, die lokal nie liefen, dazu `defaults.ts`, `tokens.ts` und die Seedance-Umrechner. Alle 53 lokalen Modelle bleiben. | −1 568 (davon ~790 erzeugte Katalogliste) |
| `next-themes` raus (Hendriks Ja) | Paket aus `package.json` und `pnpm-lock.yaml` (offline, nichts heruntergeladen). | −15 |
| Regeln für KI-Helfer neu (Hendriks Ja) | `studio/AGENTS.md`, `studio/layouts/AGENTS.md`, `studio/components/studio/AGENTS.md` beschreiben jetzt das echte KI-Studio statt der Vorlage, auf Deutsch, mit den Aufräum-Regeln („erst suchen, dann schreiben“, Prompts nach `prompt-texte.ts`, Neues in eigene Dateien). Die Blender-Menü-Regeln blieben wörtlich. | |
| Schlüssel-Dialog raus (Hendriks Ja) | Higgsfield-Schlüssel-Dialog `key-dialog.tsx`, der kleine Schlüssel-Knopf unten in der Seitenleiste und die Server-Actions zum Speichern/Löschen. Alle Einstellungen (dieser PC 127.0.0.1, kiste 127.0.0.2) sind lokal; der Zugang zu kiste läuft über das eigene signierte Cookie (`zugang.ts`). Ein noch gespeicherter alter Schlüssel wird weiter gelesen. Dazu der Kopfkommentar in `layouts/studio.tsx` neu. | −235 |

Zusammen im Code (TypeScript und Python): **2 985 Zeilen weg, 240 dazu – gut 2 700 Zeilen weniger** (das
Dazugekommene sind fast nur Kommentare und die zwei kleinen gemeinsamen Dateien). Dazu schrumpfen die erzeugte
Katalogliste `registry.json` und die Lock-Datei um gut 800 Zeilen. Rückweg für jeden Schritt: den einzelnen Commit mit `git revert <commit>` zurücknehmen.

In `studio/layouts/studio.tsx` (Hauptchat arbeitet dort) nur kleine Löschungen für den Schlüssel-Dialog und der
Kopfkommentar – keine Umbauten.

## Was nach dem Übernehmen zu tun ist

- Studio neu bauen (`pnpm --dir studio build`) und den Dienst `ki-studio-oberflaeche` neu starten.
- Vorher einmal `pnpm --dir studio install --offline` (wegen `next-themes`; lädt nichts herunter).
- Brücke neu starten (`ki-studio-bruecke`) – nur nötig für den SDXL-Commit; die Brücke verhält sich gleich.
- Der Schalter `NEXT_PUBLIC_CLOUD_MODELLE` hat keine Wirkung mehr (es gibt keine Cloud-Modelle mehr).
- Im Browser bleiben drei alte Einträge im Speicher liegen, die nichts mehr liest (`ki.charakter-workflow.v1`,
  `hf.imagePrompt.v1`/`hf.videoPrompt.v1`, `hf.imageMedia.v1`/`hf.videoMedia.v1`). Sie schaden nicht.

---

## Vorschläge (noch nicht gemacht) – nach Nutzen und Risiko

Legende: Nutzen ★★★ hoch … ★ klein · Risiko niedrig / mittel / hoch.

### A. Regeln und Texte an eine Stelle (Hendriks Wunsch: nichts verstreut fest im Code)

1. **Prompts der Oberfläche nach `lib/studio/prompt-texte.ts` ziehen** – ★★★, Risiko niedrig.
   Noch verstreut: `LICHT_PROMPT` und `KREA_ECHT` (`licht-stufen-block.tsx`), `GW_PROMPT`
   (`goldener-workflow.tsx`), in `fashion-workshop.tsx` `STUFEN_TEXT`, `LICHT_TEXT`, `SERIES_WORDS`, `TRY_ON`,
   `SCENE_DEFAULT`, `CLIP_DEFAULT` und der Satz fürs Kleidungsblatt, `PRUEF_AUFTRAG` (`claude-konsole.tsx`).
   Nur verschieben, Texte unverändert. Gut als nächster kleiner Schritt.
2. **Modell-Kennungen der Oberfläche als Konstanten** – ★★, niedrig. `"local-krea-2"`,
   `"local-flux2-klein-4b"`, `"local-wan-2.2-5b"`, `local-tool-charakter*` stehen 18× in `fashion-workshop.tsx`,
   dazu in `goldener-workflow.tsx`, `licht-stufen-block.tsx`, `modell-merkmale.ts`, `shots-ki.ts`. Eine Datei
   `lib/studio/modell-ids.ts`.
3. **Krea-Stärke aus „Realismus“ an einer Stelle** – ★★, mittel. `0.15 + 0.35·r` steht in `fashion-flow.ts`
   (`kreaOfRealismus`) und noch einmal in `shots-ki.ts`; die Umkehrung in `studio-reihen.ts` und
   `studio-reihe-block.tsx`; `licht-stufen-block.tsx` rechnet bewusst anders (`0.15 + 0.55·r`). Zusammenlegen,
   aber die Lichtstufen-Formel getrennt lassen – erst klären, ob der Unterschied gewollt ist.
4. **Regeln aus Bausteinen in `lib/` verschieben** – ★★, niedrig–mittel. `naeheOfRealismus`, `lichtKrea*`,
   `kiModell` liegen in `licht-stufen-block.tsx` (einer Anzeige-Datei), werden aber von drei anderen Bausteinen
   importiert. Licht-Presets und Rollenfarben aus `licht-panel.tsx` gehören zu `lib/studio/licht-setup.ts`.
   Werkzeug-Regeln (`TOOL_PICTURE_USE`, `TOOL_SLOT_TEXT`, `STAGES`, `EDITABLE_PROMPTS`, `STYLE_TOOLS`) passen in
   die Modell-Dateien des Katalogs.
5. **Blender-Orange `#e87d0d` als eine Farbe** – ★, niedrig. 7× als eigene Konstante, dazu viele
   Tailwind-Stellen `text-[#e87d0d]`. Am saubersten als CSS-Variable/Tailwind-Farbe `blender`.
6. **Brücke: Modelldateinamen nur einmal** – ★★★, mittel. Jeder Dateiname steht zweimal im Workflow
   (`require_files` und der Ladeknoten) und noch einmal in `KNOWN_MODELS`; `flux2-vae` 6×, `qwen_image_vae` 6×,
   `qwen_3_4b` 5×, `qwen3-coder:30b` 5×, `gemma4:26b-a4b` 3×. Eine Tabelle `MODELL_DATEIEN` oben in der Brücke,
   die Workflows und `KNOWN_MODELS` benutzen. Später mit Neustart der Brücke testen.
7. **Brücke: Prompts/Systemtexte in eine eigene Datei** – ★★, mittel. `TOOL_PROMPTS`, `TOOL_PROMPT_PRESETS`,
   `CHARAKTER_*`, `LICHT_VERFAHREN`, `SYSTEM_PROMPTS`, `FABRIC_SYSTEM`, `TRYON_SYSTEM`, `DESCRIBE_*`,
   `VIEW_SYSTEM`, `BLENDER_SYSTEM`, `MUSIK_LYRICS_PROMPT`, `TEXTER_SYSTEM` … nach `bruecke_prompts.py` (oder JSON).
   Achtung: `comfy-bruecke.py` hat einen Bindestrich im Namen und wird per Datei geladen – ein Import-Weg muss
   erst festgelegt werden.
8. **Brücke: Wartezeiten und Speichergrenzen benennen** – ★, niedrig. Zeitlimits stehen als nackte Zahlen
   (300 ×15, 60 ×11, 600 ×10 …), RAM/VRAM-Grenzen teils inline (`1.5*2**30`, `3*2**30`). Benannte Konstanten oben.
9. **Ports nur einmal** – ★, niedrig. 8188/8189/11434 stehen auch in `comfyui-tray.py`, `bildtest.py`,
   `modelltest.py`, `videotest.py`, `code-werkstatt.py`; `ACE_URL` 8085 einmal als Konstante, einmal als Zahl;
   `BLENDER_PORT` auch in `blender/ki_studio_blender.py`. `COMFY_ORIGINS` nicht aus `COMFY` abgeleitet.
10. **`STORYBOARD_UEBERGAENGE` benutzen** – ★, niedrig. Die Liste in der Brücke wird nie benutzt, ihre Texte
    stehen an vier Stellen von Hand.

### B. Doppelte Logik zusammenlegen

1. **Brücke: Warteschlangen-Bausteine** – ★★★, mittel. Viermal dasselbe Muster für Vocals, Musik, 3D, Modell,
   Kleidung 3D, Pattern, Erweitern: Auftrag anlegen (≈20×), Stand abfragen inkl. Platz in der Schlange (9×),
   abbrechen (6×), aus der Schlange nehmen (11×). Drei Helfer `einreihen()`, `stand_von()`, `abbrechen()`
   würden einige hundert Zeilen sparen. Braucht echte Tests mit laufender Brücke.
2. **Brücke: Weiche als Tabelle** – ★★, mittel. Die Status-Wege (`/local/<x>/<id>`) und Abbrechen-Wege sind
   dasselbe Muster → eine Tabelle `{bereich: (status_fn, cancel_fn)}`. CORS-Köpfe 3× und Query-Auswertung 4×
   gleich.
3. **Brücke: „JSON lesen oder Ersatz“** – ★★, niedrig. ~40 Kopien von `try: open/json.load except (OSError,
   ValueError)`; dazu 4× eigenes atomares Schreiben trotz `write_json`. Ein Helfer `lies_json(pfad, ersatz)`
   (gibt es schon in `bruecke_training.py`). ffprobe-Dauer 7×, Seitenverhältnis aus Bild 4×, Zufalls-Seed 12×
   statt `seed_of`, Ollama-Aufrufe 5× von Hand neben `gemma_chat`.
4. **Oberfläche: Abfrage-Schleifen** – ★★★, mittel. „Blender-Auftrag starten und warten, bis ein Bild da ist“
   steht 3× (`licht-panel.tsx`, `blender-modelle.tsx`, `fashion-workshop.tsx` `modelJobRun`) mit demselben
   Fehlertext; die Live-Blender-Sitzung 2× und schon auseinandergelaufen (`licht-panel.tsx` und
   `blender-modelle-stoff.tsx`). Ein Hook `useLiveBlender`/eine Funktion `blenderBildHolen()` in `lib/studio/`.
5. **Oberfläche: Auftrags-Speicher Musik/Vocals/3D** – ★★, mittel. `music-job.ts`, `vocals-job.ts`,
   `threed-job.ts` haben dasselbe `end/poll/watch`; eine gemeinsame Fabrik.
6. **Oberfläche: „einmal laden“-Speicher** – ★★, niedrig. 6× derselbe zustand-Speicher, der
   `/api/goldener-workflow?X=1` lädt (Augen, Aussehen, Mimik, Schutz, HDRI, Make-ups) → eine Fabrik.
7. **Oberfläche: fetch-Helfer** – ★★, niedrig. `ruf`, `gwRuf`, `bestellen`, `workshopCall`, `vorschlagHolen`
   … alle „JSON schicken, Fehlertext werfen“. Ein `jsonRuf()` in `lib/studio/helfer.ts`.
8. **Oberfläche: Formatierer** – ★, niedrig. Fehlertext aus `caught` (8 benannte + ~60 eingebaute Kopien),
   Dauer `seconds()`/`clock()` 6×, Dezimalkomma 4×, Bildseitenverhältnis 7×, ID-Erzeuger 7×.
   Achtung: viele unterscheiden sich in Kleinigkeiten (Rundung) – nur gleiche zusammenlegen.
9. **Doppelte Bausteine** – ★★, niedrig–mittel. `pauseOthers` und `Slider` (Musik = Vocals), `LanguagePicker`
   (Vocals hat „auto“ mehr), `RealismusRegler` und `Picture` (Lichtstufen und Vergleich), Home-Kacheln in
   `layouts/studio.tsx` wiederholen die Zeilen der Seitenleiste.
10. **Herkunftsprüfung in `routeClient`** – ★, niedrig. `generation/local-route.ts` prüft dasselbe wie `fremd()`
    eingebaut; könnte `fremd()` benutzen. Ebenso `lesen/schreiben/pruefen` in `blender-vorlagen` und
    `licht-presets`.

### C. Zu lange Dateien aufteilen

Größtes Hindernis für KI-Helfer: Sie müssen riesige Dateien lesen und verlieren dabei den Überblick.

1. **`fashion-workshop.tsx` (≈10 100 Zeilen)** – ★★★, Risiko hoch (in Schritten mittel).
   Reihenfolge vom Einfachen zum Schweren:
   1. reine Helfer und Texte (Zeilen ~340–1000) → `lib/studio/workshop-helfer.ts` (niedrig);
   2. Eingaben (`SourceSwitch`, `DescribeInput`, `ShapeSelects`, `ManyImagesInput`, `ScenePoses`,
      `FabricDialog`, ~9070–10100) → `fashion-eingaben.tsx` (niedrig);
   3. Dialoge (~7480–8700) → `fashion-dialoge.tsx` (niedrig);
   4. `BlockCard` (~6070–7480) → `block-card.tsx` (mittel);
   5. die Läufe je Baustein (`shotsRun`, `lightStagesRun`, `reiheRun`, Charakter … im 4 800-Zeilen-Bauteil
      `Workshop`) → `workshop-laeufe/*.ts` mit einem Kontext-Objekt statt Closures (hoch);
   6. Leinwand bearbeiten (Ziehen, Verbinden, Rückgängig) → Hook `useLeinwand` (hoch).
2. **`lib/studio/fashion-flow.ts` (≈2 840)** – ★★, niedrig–mittel. `BLOCKS`-Tabelle → `flow-bloecke.ts`,
   Konstanten → `flow-konstanten.ts`, `presetFlow`/`with*` → `flow-vorlagen.ts`, `migrate` (v1→24) →
   `flow-migration.ts`. Die Ausfuhren über `fashion-flow.ts` weiterreichen, dann ändert sich kein Import.
3. **`studio-prompt-box.tsx` (≈2 760)** – ★★, niedrig. `PillSelect`, `FitRing`/`modelFit`, `ModelsFolderRow`
   werden schon von fünf anderen Bereichen benutzt → eigene Dateien; Bildplatz-Regeln → `lib/studio/media-slots.ts`.
4. **`licht-panel.tsx` (≈2 700)** – ★★, mittel. Live-Blender (Hook + Anzeige) → `licht-live.tsx`, zusammen
   mit B4; `PresetLeiste`, `LichtPlan`, `QualitaetsRegler` je eigene Datei.
5. **`blender-modelle-daz.tsx` (≈2 800)** – ★★, niedrig. Bedeckungs-/FSK-Logik → `lib/studio/daz-kleidung.ts`
   (wird von Leinwand und Blender Studio importiert), gemeinsame Kleiderschrank-Bausteine (`Kachel`, `Leiste`,
   `ZugeschnittenBild`, `useRutschen`) → `kleiderschrank-ui.tsx`.
6. **`comfy-bruecke.py` (≈14 100)** – ★★★, hoch. Nach Bereichen in ein Paket teilen (Workflows Bild/Video,
   Werkzeuge+Prompts, Warteschlange, Fashion, Vocals/Musik, Blender/3D, Weiche). Vorher klären:
   Seiteneffekte beim Laden (Zeilen ~99, ~236, ~2553, ~3220, ~3775, ~14090) und dass `bruecke_training.py`
   rund 30 Namen direkt aus der Brücke liest. Erst nach A6/A7/B1–B3.

### D. Toter oder zweifelhafter Code, der eine Entscheidung braucht

1. ~~Cloud-Modelle der Higgsfield-Vorlage~~ und ~~Schlüssel-Dialog~~ – erledigt (28.11.). Übrig: das Lesen des
   alten Cookies `api_key` in einigen Routen (Rückfall auf „lokal“) – könnte später ganz auf „lokal“ vereinfacht
   werden, berührt aber ~10 Server-Dateien. Die Marken-Logos unter `public/model-icons/` bleiben:
   man kann sie in der Symbol-Auswahl jedem Modell geben.
2. ~~`next-themes`~~ – erledigt (28.11.).
   Ebenfalls klein: `components/studio/no-models.tsx` (nur sichtbar, wenn gar kein Modell da ist – kommt nie vor)
   empfiehlt noch Befehle der Higgsfield-Vorlage; Text anpassen oder die Datei samt Abfrage in `app/page.tsx` streichen.
3. **`components/ui/label.tsx`, `tabs.tsx`** und mehrere unbenutzte Teile von `dropdown-menu`, `dialog`,
   `select` sind shadcn-Grundbausteine – stören nicht, können bei Bedarf weg.
4. **`KNOWN_MODELS["sd_xl_base_1.0.safetensors"]`** in der Brücke zeigt SDXL noch in der Modellübersicht,
   obwohl es keinen Ablauf mehr gibt – Anzeige-Änderung, darum nicht hier gemacht.
5. ~~Brückenweg `/local/modell-suchen`~~ – 09.12.2026 aus der Brücke entfernt (kein Aufrufer mehr, ebenso
   `/files/delete`). Übrig in `studio/generation/platform.ts`: die Methode `modelFind`, die niemand aufruft – kann dort weg.
6. **Ausfuhren ohne Nutzer außerhalb ihrer Datei** (~90 Stück, z. B. viele Typen und Helfer in
   `fashion-flow.ts`, `licht-stufen-block.tsx`, `blender-model-block.tsx`): das `export` ist überflüssig,
   der Code wird in der Datei aber benutzt. Kleiner Gewinn an Klarheit, viel Diff – nur nebenbei mitnehmen.
7. **Bilder unter `public/`** (`beispiele/stile/*`, `model-icons/*`), die per Suche nicht auftauchen, werden
   wohl über zusammengesetzte Pfade geladen – nicht löschen ohne Prüfung im Browser.

### E. Doku

1. ~~`studio/AGENTS.md` und `studio/layouts/AGENTS.md` neu schreiben~~ – erledigt (28.11.), samt
   `components/studio/AGENTS.md`.
2. **`HANDOFF.md`** sagt noch „fashion-workshop.tsx > 9000 Zeilen“ und „letzter großer Commit Runde 5–6“ –
   beim nächsten Stand mit aktualisieren und auf `ARCHITEKTUR.md` verweisen.
3. **`docs/fehlersuche-2026-11-08*`** ist ein alter Bericht (erwähnt z. B. SDXL) – als „historisch“ markieren
   oder nach `docs/archiv/`.

---

## Zweiter Durchgang (09.12.2026) – erledigt

Gemacht im getrennten Zweig `aufraeumen-2026-12`, geprüft (tsc, eslint, Tests, py_compile) und nach `main` übernommen. Gesamt etwa 500 Zeilen weniger.

- Oberfläche: toter Code raus (u. a. `ui/label.tsx`, `ui/tabs.tsx`, Server-Action `deleteGenerationFiles`, `platform.modelFind`/`deleteFiles`, `mappers.ts` mit `paths`).
- A1 erledigt: feste Prompts nach `lib/studio/prompt-texte.ts`. A2 erledigt: Modell-Kennungen in `lib/studio/modell-ids.ts` (nur die Dateien mit Fashion-Werkstatt, Goldener Workflow, Lichtstufen, Shots, KI-Bild; die großen Tabellen `modell-merkmale.ts` u. a. blieben).
- Doppelte Helfer zusammengelegt in `lib/studio/helfer.ts` (`fehlerText`, `grenze`, `andereAudiosPausieren`, `warte`).
- Brücke: Wege `/local/modell-suchen` und `/files/delete` entfernt (kein Aufrufer mehr), `ffprobe_dauer()` statt 5 Kopien, `download-fortschritt.py`, `labor-check.sh`, `bildtest.py`, `modelltest.py`, `videotest.py` entfernt (Hendriks Ja, 09.12.).
- Bewusst nicht angefasst: Code-Werkstatt (wird getestet), Claude-Konsole, `next.config.ts`, `package.json`, Lock-Datei.
- Veraltet in diesem Text oben: D3 (`label`/`tabs` sind weg) und D5 (`modelFind` ist weg).

Noch offen (Hendrik entscheidet): `no-models.tsx` mit Higgsfield-Befehlen; Meldungstexte zur entfernten Schlüssel-Eingabe in `app/api/upload/route.ts` und `generation/local-route.ts`; Wort „Higgsfield-Cloud“ in `studio-prompt-box.tsx`/`types.ts`; `local/qwen-image-2512`, `/labor/start|stop` und SDXL-Eintrag in `KNOWN_MODELS`; Aufteilung der Brücke (15.400 Zeilen), Vorschlag steht im Bericht des Python-Helfers (Reihenfolge: Prompts/Daten, Vocals, Musik, Vivix, Blender-Modell, zuletzt Warteschlange und Handler; Risiko hoch, braucht Neustart und Probeläufe).
