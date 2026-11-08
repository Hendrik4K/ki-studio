# Vorlage für den Musik-Bereich: „Music Generator“ von EdgeBird-Lab

Stand 05.11.2026. Dokumentiert, bevor `~/MusicGenerator` entfernt wird. Grundlage ist der Code (Version 1.1.0,
Commit `6f31879`, github.com/edgebird-lab/music-generator), die Datenbank und die Logs der Installation vom
05.11.2026 (16:48–17:38 Uhr) auf diesem PC.

**Lizenz:** MIT. Copyright (c) 2026 EdgeBird-Lab, Copyright (c) 2026 ALPHATESTER (ursprüngliches Projekt
„music-generator“). Der vollständige Lizenztext liegt in [LIZENZ-music-generator.txt](LIZENZ-music-generator.txt).
Übernommen wurden:

| Datei in KI-Studio | Herkunft | Lizenz |
|---|---|---|
| `musik/songtexter.json` (12 Genre-Familien, 118 Genres, Abschnitte, Stimmungen, Perspektiven, Reimschemata, Härtegrade) | `app/songtexter.json`, unverändert (SHA-256 `4bebe38d…454f67`) | MIT, Hinweis in `musik/LIZENZ-music-generator.txt` |
| `docs/musik/bilder/*.png` (Screenshots) | `docs/bilder/app.png`, `docs/anleitung/form.png`, `row.png`, `folders.png` | MIT |
| Prompts des Songtexters, Formeln für Stimm-Referenz, Oktav-Automatik, Höhen-Ausgleich, Beat-Raster | als Beschreibung in diesem Dokument; wird Code daraus übernommen, kommt der MIT-Hinweis in die Datei | MIT |

Bewusst **nicht** übernommen: der Updater (`app/updater.py`, holt Releases von GitHub und spielt sie ein),
`bootstrap.sh`, die Installer (`install.sh`, `arch_linux.sh`, Windows/Mac) und das Branding.

![Generator](bilder/generator.png)

---

## 1. Aufbau

| Teil | Technik | Adresse |
|---|---|---|
| Web-App | FastAPI + Uvicorn (Python 3.12, `.venv` von uv), Oberfläche in reinem HTML/JS, wavesurfer.js (Version im Bundle nicht vermerkt) | 127.0.0.1:8765 |
| Modellserver | `ace-server` aus acestep.cpp (C++/GGML, Vulkan), Commit `b7ba6d9` (24.09.2026) | 127.0.0.1:8085 (Modus „single“) bzw. 8086 für ein Sprachmodell auf der CPU (Modus „split“) |
| Songtexter | Ollama (schon vorhanden) | 127.0.0.1:11434 |
| Spurtrennung | Demucs 4.1.0 (`htdemucs`) in eigener Umgebung `engine/stems`, **nur CPU** (torch 2.5.1+cpu) | Unterprozess |
| Meine Stimme | Applio (RVC) Commit `140404b` in `engine/vc`, PyTorch 2.9.1+rocm6.4 | Unterprozess |
| Daten | SQLite `data/music.db` (Songs, Ordner, Einstellungen, Studio-Projekte, Medien, Stimm-Modelle), WAV-Dateien in `data/songs`, `data/studio`, `data/voices`, `data/voice_models` | – |

Gestartet wurde alles über `musik start` (→ `install.sh --start` → `arch_linux.sh --start`): Ollama starten, falls
nötig, dann `ace-server`, dann Uvicorn, dann Browser. `musik stop` beendet die Prozesse auf den Ports und entlädt
alle Ollama-Modelle (`ollama stop`).

Startbefehl des Modellservers (Modus single):

```
DRI_PRIME=0 GGML_VK_VISIBLE_DEVICES=0 HIP_VISIBLE_DEVICES=0 GGML_VK_DISABLE_COOPMAT=1 GGML_VK_DISABLE_COOPMAT2=1 \
  ace-server --host 127.0.0.1 --port 8085 --models engine/acestep.cpp/models --max-batch 1 [--vae-chunk N]
```

Gebaut mit `cmake -DCMAKE_BUILD_TYPE=Release -DGGML_CPU_ALL_VARIANTS=OFF -DGGML_VULKAN=ON` (Fedora-Pakete: gcc,
gcc-c++, cmake, ninja-build, git, curl, pkgconf-pkg-config, libcurl-devel, vulkan-headers, vulkan-loader-devel, glslc,
spirv-headers-devel, mesa-vulkan-drivers). Der Bau liefert auch `mp3-codec` (WAV → MP3 für den Download).

Der Installer wählte für diesen PC (16 GB Grafikspeicher, 64 GB RAM): Sprachmodell 4B, Klangmodell SFT + XL (Q8),
Decoder-Kachel voll (1024), Songtexter-Stufe „mittel“ (`gemma4:12b` für Normal, `huihui_ai/qwen3-abliterated:14b`
für Ohne Filter, weil er 4 GB für den Modellserver abzieht). Ergebnis in `data/engine.conf`:
`MODE=single, LM_FILE=acestep-5Hz-lm-4B-Q8_0.gguf, BACKEND=vulkan`.

---

## 2. Funktionen und Abläufe

### 2.1 Generator

Felder: **Titel**, **Prompt** (Idee), **Stil** (englische Genre-Tags, Stil-Karten zum Anklicken), **Länge**
(Regler; 0 = das Modell entscheidet, höchstens 600 s), **BPM** (ganz links = Auto, 50–200), **Lyrics** (eingeklappt
= instrumental), **Sprache** des Gesangs (10 Sprachen), **Erweitert**: Iterationen (10–100, App-Standard 80, Modell 50),
Varianz = `lm_temperature` (0,3–1,5, Standard 0,85), Tonart, Takt (4/4, 3/4, 6/8, 2/4), Seed. **Versionen** (1–10).

Aus `style` und `prompt` wird die `caption` gebaut: `"<Stil>, <Prompt>"`. `instrumental` setzt `lyrics = "[Instrumental]"`.
`keep_caption` (Standard an) sendet `use_cot_caption: false`, damit das Sprachmodell den Text nicht umschreibt.

- **Würfel** (nur im Browser): Prompt aus sechs Bauformen (Stimmung, Szene, Besetzung, Zusatz), Stil aus den Stil-Karten
  (1 Genre + 0–2 Extras), Titel aus Adjektiv + Substantiv. Lyrics-Würfel = Feld leeren, das Modell schreibt selbst.
- **Melodie summen** (Mikrofon-Knopf, 5–30 s): Die Aufnahme wird im Browser gemessen (YIN-Tonhöhe, Tonumfang, Töne pro
  Sekunde, Richtung, Bindung) und daraus eine Beschreibung gebaut. Dazu geht sie als WAV an `/api/analyze`
  (→ `/understand` des Modellservers); übernommen werden nur **Tempo, Tonart, Takt** und Stimmungswörter. Grund: ACE-Step
  kann keine Melodie als Vorgabe verarbeiten, und `/understand` hält Summen für Glockenspiel (getestet Okt. 2026).
- **Song als Vorlage** (Datei auf das Logo ziehen, WAV/MP3/FLAC/M4A/OGG bis 60 MB): `/understand` liefert Beschreibung,
  Tempo, Tonart, Takt, Sprache, Länge. Das Formular übernimmt Stil-Tags aus der Beschreibung, BPM, Tonart, Takt, Länge.
  Hat der Song Gesang, wird nicht der erkannte Text übernommen, sondern das Modell schreibt neu.
- **Versionen A, B, C:** `variants = N` legt N Aufträge in einer Gruppe an. Seed fest → `seed, seed+1, …`, sonst
  zufällig (wird gespeichert). In der Bibliothek heißen Versionen derselben Gruppe in Entstehungsreihenfolge A, B, C …
  „Weitere Version“ hängt eine an die Gruppe an (neuer Seed, gleiche Parameter).
- **Stimme verwenden:** Aus einem fertigen Song (oder einer Studio-Aufnahme) wird eine Klangfarben-Referenz geschnitten
  und unter `data/voices/<id>.wav` gespeichert: die **drei 10-s-Stellen mit der meisten Stimme** (Pegel 200–4000 Hz in der
  Stereo-Mitte minus Seite, gleitend über 10 s gemittelt, Abstand ≥ 12 s). Neue Songs schicken sie als `ref_audio`
  (multipart) an `/synth`. Ohne Referenz ändert sich die Stimme bei jedem Song, weil das Sprachmodell neu würfelt
  (gemessen: Stimmabdruck 0,91 mit gleichem Seed, 0,96 mit Referenz).
- **Warteschlange:** strikt nacheinander, eine GPU, ein Auftrag (`status`: queued → running → done | error | cancelled).
  Anzeige der laufenden Zeit (m:ss). Nach einem Absturz werden „running“-Aufträge beim Start wieder eingereiht.
  Abbrechen eines laufenden Songs schickt `POST /job?id=…&cancel=1` an den Modellserver. „Nochmal“ für Fehler.
- **Bibliothek:** Suche (Titel, Caption, Lyrics), Favoriten, Ordner (anlegen, umbenennen, löschen → Songs werden
  unsortiert), Song in Ordner verschieben, Titel ändern, löschen. Speicherplatz-Anzeige.
- **Download:** einzeln oder als ZIP (Ansicht: alle/unsortiert/Ordner, ohne Kompression, lesbare Namen
  „Titel A.wav“). Format WAV (wie erzeugt, 48 kHz/16 Bit) oder MP3 (192 kbit/s, mit `mp3-codec` aus acestep.cpp, als
  Zwischenspeicher in `data/export`). Die Bibliothek behält immer das WAV.
- **Höhen ausgleichen** (Einstellung, Standard aus): Der VAE von ACE-Step 1.5 verliert über 16 kHz rund 8 dB und
  zwischen 8 und 16 kHz knapp 3 dB („klingt wie Kassette“). Ausgleich danach: High-Shelf +6 dB ab 12 kHz (Steilheit 0,7,
  Biquad nach RBJ-Cookbook, wie ffmpeg `treble=g=6:f=12000:t=s:w=0.7`), dann Spitze auf 0,95.
- **Meine Stimme beim Erzeugen:** Mit gewähltem Stimm-Modell wird der fertige Song getrennt (Demucs, 2 Spuren), der
  Gesang mit Applio umgewandelt (Oktave automatisch oder 0/±12) und wieder abgemischt. Das Original bleibt als eigene
  Version derselben Gruppe erhalten (eine Sekunde früher datiert).

Einstellungen (Zahnrad): Server-Adressen, Sprachmodell nur CPU, Timeout (Standard 30 min), Klangmodell (Standard/XL/XL BF16),
Texter-Modell für leere Lyrics, Höhen ausgleichen, Exportformat, Song-Ordner (verschiebt vorhandene Songs), Anordnung,
Updates, Server stoppen.

### 2.2 Songtexter (Ollama)

Dialog über dem Generator. Auswahl: **Genre-Familie → Genre** (oder eigenes Genre), **Stimmungen** (16), **Perspektive**,
**Reimschema**, **Aufbau** (Abschnitts-Chips, per Drag-and-drop umsortierbar, Vorschlag aus der Familie), Titel,
Zusatzwünsche, Kreativität (= Temperatur 0–2, Standard 0,8), Sprache, Modell.

Zwei Betriebsarten:

- **Normal** (`tone: clean`): jugendfrei und radiotauglich, jedes installierte Modell, Standard `gemma4:26b`
  (vom Installer hier `gemma4:12b`).
- **Ohne Filter** (`tone: explicit`): nur Modelle, deren Name `abliterat|uncensored|heretic|dolphin|decensored`
  enthält, mit vier Härtegraden (Radiotauglich, Direkt, Explizit, Ohne Filter). Absolute Grenze im System-Prompt:
  keine sexuellen Inhalte mit Minderjährigen.

Drei Aufträge (`mode`): `new` (neuer Song), `revise` (ganzer Text nach Wunsch, z. B. „Klischees raus“, „stärkere Hook“),
`section` (nur ein Abschnitt neu). Ausgabe gestreamt (NDJSON), mit Rückgängig. Format der Antwort:

```
Titel: <Songtitel>
Stil: <6–10 englische Stil-Tags>

[Verse 1]
…
```

„Übernehmen“ schreibt Titel, Stil und Lyrics ins Formular (Sprache wird mitgesetzt, Instrumental aus).

Der System-Prompt (gekürzt): Profi-Songwriter; konkrete Bilder statt Floskeln; Zeilenenden reimen paarweise oder über
Kreuz, Reime müssen beim Sprechen klingen, keine verbogene Satzstellung, keine erfundenen Wörter; natürliches Deutsch,
nur Abschnittsmarken englisch; ähnliche Silbenzahl je Abschnitt; Strophen wiederholen sich nicht, Refrain bleibt Wort
für Wort gleich und wird jedes Mal ausgeschrieben; keine Reime wie Herz/Schmerz, Nacht/Macht, Licht/Gesicht; **keine
Regieanweisungen in Klammern** (würden mitgesungen). Die Haltung (Normal bzw. Härtegrad) steht im System-Prompt
**und** noch einmal im Auftrag, sonst schreiben die Modelle zu brav (getestet Nov. 2026). Pro Abschnitt kommt eine
Zeile aus `sections` in den Auftrag („[Chorus]: …“), pro Genre die Hinweise aus Familie und Genre.

Ollama-Aufruf: `POST /api/chat`, `stream: true`, `think: false`, `keep_alive: "10m"`,
`options: {num_ctx: 8192 (fest, sonst lädt Ollama neu), num_predict: 3000, temperature, repeat_penalty: 1.0}`.
`huihui_ai/gemma-4-abliterated:26b` ist gesperrt: zerfällt auf Deutsch zu Wortmüll.

Zusätzlich schreibt beim Erzeugen ein Ollama-Modell (`lyrics_model`) die Lyrics, wenn das Feld leer ist und Gesang
gewünscht wird (englischer Kurz-Prompt mit Sprache, Länge und Abschnittsliste je nach Dauer; `keep_alive: 0`).
Klappt das nicht, erfindet das ACE-Step-Sprachmodell den Text.

### 2.3 Studio (Mehrspur-Editor im Browser)

Ein Projekt ist JSON: `{bpm, beat0, tracks: [{id, name, volume, pan, mute, solo}], clips: [{id, asset, track, start,
offset, length, gain, fadeIn, fadeOut}], lyrics}`. Geschnitten, abgespielt und gemischt wird im Browser (Web Audio);
der Server hält nur Medien und Rechenaufträge. Medien sind eigene Dateien unter `data/studio` (Hardlink auf den Song,
wo möglich), ein Projekt überlebt also das Löschen des Songs.

- **Song öffnen:** legt ein Projekt mit dem Song auf Spur 1 an und misst **Tempo und ersten Schlag** aus dem Ton
  (Einsatzkurve aus spektralem Fluss, Viertel-Raster 0,94–1,06 × Metadaten-Tempo). Das Tempo aus den Metadaten lag in
  Stichproben gut 1 % daneben; das reicht, damit zwei Spuren in 45 s eine halbe Sekunde auseinanderlaufen.
- **Spurtrennung (Demucs `htdemucs`):** 2 Spuren (Gesang, Beat = Song minus Gesang, beide zusammen ergeben wieder genau
  den Song) oder 4 Spuren (Gesang, Schlagzeug, Bass, Instrumente). Rechnet auf der CPU: `apply_model(…, shifts=0,
  split=True, overlap=0.25)`, Eingang normiert (Mittelwert/Std der Mono-Summe). Ergebnis wird wiederverwendet, wenn es
  die Spuren schon gibt. Auf diesem PC rund 40 s für einen 190-s-Song (2 Spuren; geschätzt aus 55–58 Abfragen im
  Abstand von 0,7 s im Log).
- **Schneiden:** Clips verschieben, trimmen, teilen, kopieren, einfügen, duplizieren, löschen, Bereich herausschneiden,
  Einrasten am Takt-Raster und an Clip-Kanten, Rückgängig/Wiederholen, Zoom, Übersicht unten, Loop über einen Bereich.
- **Effekte im Tempo:** Hall (Faltung mit erzeugter Impulsantwort) und Echo (Delay mit Rückkopplung, Zeit aus dem
  Projekt-Tempo). Export rendert denselben Klanggraph mit `OfflineAudioContext` → WAV → `POST /projects/{id}/export`
  → neuer Song in der Bibliothek.
- **Neue Stimme** („take“): neuer Text über den vorhandenen Beat. Weg, der im Test (Nov. 2026) verlässlich den neuen Text
  singt und im Takt bleibt: (1) Tempo des Beats messen, (2) einen frischen Song mit diesem Tempo, den Lyrics, Stil,
  Tonart und optional einer Stimm-Referenz erzeugen (80 Schritte), (3) dessen Gesang abtrennen, (4) über den eigenen
  Beat des neuen Songs auf den vorhandenen ausrichten: Tempoverhältnis (höchstens 3 % strecken, sonst unverändert
  anlegen), Versatz per Kreuzkorrelation der Einsatzkurven innerhalb eines Takts (kleinster Versatz unter den Lagen
  ≥ 90 % des Maximums). Güte < 0,1 → am Bereichsanfang anlegen. `lego`, `repaint` und `cover` singen den Text nicht
  oder unzuverlässig.
- **Aufnehmen:** Mikrofon im Browser, als WAV hochgeladen (`kind = recording`); Aufnahmen bleiben, auch wenn kein
  Projekt sie nutzt (Rohmaterial für Meine Stimme).

### 2.4 Meine Stimme (Applio, RVC)

- **Training** aus mindestens 30 s (empfohlen 10–20 min) eigener Aufnahmen. Nutzungsbedingungen von Applio: nur die
  eigene Stimme oder mit Erlaubnis. Qualität: schnell 100, gut 200, beste 400 Epochen. Ablauf mit `core.py`:
  - `preprocess --sample-rate 40000 --cpu-cores <Kerne-2> --cut-preprocess Automatic --chunk-len 3.0 --overlap-len 0.3 --normalization-mode post`
  - `extract --f0-method rmvpe --gpu 0 --embedder-model contentvec --include-mutes 2`
  - `train --vocoder HiFi-GAN --total-epoch N --save-every-epoch min(N,100) --save-only-latest --batch-size 8 --gpu 0 --pretrained --index-algorithm Auto`
  - danach nur `model.pth` + `.index` behalten (Zwischenstände kosten über 1 GB). Restzeit aus `epoch=… | step=… | time=` im Log.
  - Umgebungsvariable `APPLIO_LOGS_DIR` zeigt auf den eigenen Modellordner; dort Verknüpfungen auf `logs/mute*` und `logs/reference`.
  - Gemessen (RX 7900 XTX des Autors): 0,6 s je Schritt, 8 Ausschnitte je Schritt, ein Ausschnitt ≈ 2,2 s Aufnahme.
- **Umwandeln:** `infer --pitch P --index-rate 0.5 --protect 0.33 --volume-envelope 0.0 --f0-method rmvpe --export-format WAV --embedder-model contentvec`.
- **Oktave automatisch:** Median-Grundton (YIN, 16 kHz, Fenster 64 ms, Schritt 10 ms, 70–1000 Hz, Schwelle 0,15) der
  Trainingsaufnahmen gegen den des Gesangs: `Halbtöne = 12·log2(f0_Stimme/f0_Gesang) + 5`, auf ganze Oktaven gerundet,
  begrenzt auf −12…+12 (gesungen liegt eine Stimme rund 7 Halbtöne über dem Sprechen; zu hoch klingt gepresst).
- **Abmischen:** umgewandelten Gesang auf die Rate des Beats bringen, Pegel per RMS an den Originalgesang angleichen
  (höchstens ±12 dB), addieren, Spitze auf 0,98 begrenzen.
- Gemessen (Autor, Song 3:44): Trennen 39 s CPU, Umwandeln 26 s GPU, Mischen 1 s.

---

## 3. Aufrufe an den Modellserver (acestep.cpp `ace-server`)

Asynchron: Jeder POST liefert `{"id": …}`, dann wird abgefragt.

| Aufruf | Zweck |
|---|---|
| `POST /lm` (JSON) | Sprachmodell: ergänzt Metadaten (BPM, Dauer, Tonart, Takt, Sprache), schreibt bei leeren Lyrics den Text, erzeugt die Audio-Codes (5 je Sekunde) |
| `POST /synth` (JSON, oder multipart mit `request` = JSON und `ref_audio` = WAV) | DiT + VAE rendern Audio |
| `POST /understand` (multipart, Feld `audio`) | Song → Beschreibung, BPM, Tonart, Takt, Sprache, Lyrics, Dauer |
| `POST /vae` (multipart) | nur VAE: kodieren oder dekodieren (von der Vorlage nicht genutzt) |
| `GET /job?id=X` | `{"status": …}` (`done`, sonst läuft; `err`/`fail`/`cancel` = gescheitert) |
| `GET /job?id=X&result=1` | Ergebnis: `/lm` JSON-Array, `/synth` und `/understand` multipart/mixed (Audio- bzw. JSON-Teil + Latent) |
| `POST /job?id=X&cancel=1` | Abbruch |
| `GET /health` | `{"status":"ok"}` |
| `GET /props` | Modelle, Server-Konfiguration, Standardwerte |

Ablauf eines Songs (`AceStepCpp.generate`):

1. Request aus den Feldern `caption, lyrics, bpm, duration, keyscale, timesignature, vocal_language, seed,
   lm_temperature, lm_cfg_scale, inference_steps, guidance_scale, use_cot_caption` (leere Werte weglassen), dazu
   `output_format: "wav16"` (48 kHz/16 Bit), `peak_clip: 0`, `synth_model: "acestep-v15-sft-Q8_0.gguf"` (bzw. XL),
   `lm_model: "acestep-5Hz-lm-4B-Q8_0.gguf"`.
2. An `/lm` geht `vocal_language` als ausgeschriebener Name („German“), nicht als Code. Erfindet das LM den Text,
   höchstens `lm_temperature: 0.85`.
3. `/lm` abfragen (alle 1,5 s). Liefert es bei bestelltem Gesang nur `[Instrumental]`, bis zu 2× neu würfeln.
4. Ergebnis (erstes Element) übernehmen; `vocal_language` wieder als Code; `audio_codes` auf `Dauer × 5` kürzen
   (höchstens 3000 = 600 s); `output_format`, `peak_clip`, `synth_model` wieder setzen.
5. `POST /synth` mit dem angereicherten Request (mit Stimme: multipart), abfragen, Audio-Teil aus multipart/mixed lesen.
6. Metadaten speichern: `bpm, duration, keyscale, timesignature, vocal_language, lyrics, caption`.

Wichtige Felder (Standard → Vorlage): `inference_steps` 0=auto (SFT 50) → **80**; `guidance_scale` 0=auto (1,0);
`shift` 0=auto (SFT 1,0); `lm_temperature` 0,85; `lm_cfg_scale` 2,0; `lm_top_p` 0,9; `use_cot_caption` true → **false**;
`output_format` mp3 → **wav16**; `peak_clip` 10 → **0**; `solver` euler. `task_type` text2music (weitere: cover,
cover-nofsq, repaint, lego, extract, complete; lego/extract/complete nur mit dem Base-Modell).

Server-Optionen: `--models <dir>` (Pflicht), `--keep-loaded` (alles im Grafikspeicher lassen), `--vae-chunk N`
(Latent-Frames je Kachel, Standard 1024), `--vae-overlap N` (64), `--mp3-bitrate`, `--host`, `--port`, `--max-batch`
(1), `--max-seq` (8192), `--adapters <dir>` (LoRA).

Gemessen auf diesem PC (RX 7800 XT, Vulkan, Modus single, LM 4B + DiT SFT Q8, 80 Schritte), Song mit 190 s:

| Schritt | Zeit |
|---|---|
| Sprachmodell (948 Codes, ~86 Token/s) | 13,3 s |
| Text-, Bedingungs-Encoder, Detokenizer | ~1 s |
| DiT (80 Schritte) | 47,4 s |
| VAE-Dekodierung (6 Kacheln à 1024) | 12,1 s |
| **gesamt (Einreihen bis fertig)** | **84 s** (zweiter Song: 79 s) |

---

## 4. Umgang mit dem Grafikspeicher

- **Ein Auftrag zur Zeit.** Ein gemeinsames Schloss (`texter.gpu`) für Songs, Analyse, Neue Stimme, Training und
  Songtexter. Laufen Ollama und ACE-Step gleichzeitig, läuft der Grafikspeicher über, die GPU verliert den Kontext, und
  der Desktop stürzt mit ab.
- **Vor jedem Song Ollama entladen:** `POST /api/generate {"model": m, "keep_alive": 0}` für jedes geladene Modell, bis
  `/api/ps` leer ist, dann warten, bis der belegte Grafikspeicher (`/sys/class/drm/card*/device/mem_info_vram_used`)
  wieder höchstens 1 GiB über dem Stand vor dem Laden liegt: `/api/ps` ist schon leer, während der Speicher noch belegt
  ist (gemessen 19 GiB für 0,2 s).
- **Songtexter-Fenster offen** = Modell bleibt geladen (`keep_alive 10m`, Server-Sent-Events auf `/presence` halten es
  am Leben). Fenster zu → nach 5 s entladen. Startet ein Song, wird vorher entladen; der Texter wartet, solange ein Song
  rechnet.
- **Modellserver:** Speicherpolitik STRICT (Standard): Immer nur ein Modul im Grafikspeicher (LM, Text-Encoder,
  Bedingungs-Encoder, Detokenizer, DiT, VAE nacheinander, jedes danach entladen). Belegt gemessen: LM 4B 4,2 GB
  Gewichte + 2,3 GB KV-Cache; DiT SFT Q8 1,6 GB; Text-Encoder 0,7 GB; VAE 0,16 GB + Aktivierungen (ungekachelt 6,7 GB
  für 30 s, daher Kacheln). Kachelgröße nach Grafikspeicher: < 8 GB → 128, < 12 GB → 256, < 16 GB → 512, sonst 1024.
- **Grafikkarte festlegen:** `DRI_PRIME=0`, `GGML_VK_VISIBLE_DEVICES=0` (sonst sieht Vulkan auch die Prozessorgrafik als
  Gerät 1), `HIP_VISIBLE_DEVICES=0`.
- **Spurtrennung auf der CPU**, damit sie der GPU nicht in die Quere kommt. Training und Umwandlung (Applio) laufen auf
  der GPU unter demselben Schloss, in eigener Prozessgruppe, damit ein Abbruch sie sicher beendet.

---

## 5. Fehler und ihre Lösungen

| Problem | Lösung in der Vorlage / bei der Installation |
|---|---|
| Mit `DRI_PRIME=1` stürzte der Modellserver ab (Vulkan-Fehler); der Selbsttest sah zwei Vulkan-Geräte (RX 7800 XT und Ryzen-Grafik) | `DRI_PRIME=0` und `GGML_VK_VISIBLE_DEVICES=0` (lokal in `arch_linux.sh` geändert); danach meldet das Log nur noch die RX 7800 XT |
| `shaderc-devel` gibt es unter Fedora 44 nicht | weglassen, `glslc` reicht (lokal in `install.sh` geändert) |
| `dnf install` scheiterte an schon installierten Paketen | nur fehlende Pakete installieren (`rpm -q` vorher, lokal geändert) |
| Sprachmodell liefert auf Mesa/RADV mit Cooperative Matrix unbrauchbare Ausgaben | `GGML_VK_DISABLE_COOPMAT=1`, `GGML_VK_DISABLE_COOPMAT2=1` |
| Knacken in lauten Stellen | `peak_clip: 0` (sonst Normierung aufs 99,999. Perzentil mit hartem Abschneiden) |
| Erfundene Lyrics in fremder Sprache (z. B. Türkisch statt Deutsch) oder zerfallen in fremde Zeichen | Sprache ausgeschrieben an `/lm`, `lm_temperature ≤ 0,85` |
| LM liefert bei Gesang nur `[Instrumental]` | bis zu 2× neu (Seed des LM ist intern zufällig) |
| LM liefert mehr Codes als bestellt → Synthese bricht ab | Codes auf Dauer × 5 kürzen, höchstens 3000 |
| Song länger als 10 min | Log enthält `exceeds silence_latent` → verständliche Meldung |
| Grafikspeicher reicht nicht | Log enthält `out of memory` / `failed to allocate` / `outofdevicememory` → Meldung (kürzerer Song) |
| Verbindung reißt beim Abholen des Ergebnisses ab | bis zu 4 Versuche mit frischer Verbindung, das Ergebnis liegt weiter auf dem Server |
| Ollama und ACE-Step gleichzeitig → Desktop-Absturz | Schloss, Entladen, auf freien Grafikspeicher warten (Abschnitt 4) |
| Abgebrochener Song ließ den Texter weiterlaufen | vor jedem Song warten, bis der Texter-Auftrag fertig/entladen ist |
| Regieanweisungen in Klammern werden mitgesungen | Zeilen, die nur aus `( … )` bestehen, entfernen; im System-Prompt verbieten |
| `huihui_ai/gemma-4-abliterated:26b` schreibt deutschen Wortmüll | von der Modellauswahl ausgeschlossen |
| Songtexter zu brav | Haltung im System-Prompt und im Auftrag wiederholen |
| ACE-Step nimmt keine Melodie an; Analyse hält Summen für Glockenspiel | Idee aus eigenen Messungen beschreiben, nur Tempo/Tonart übernehmen |
| Tempo aus den Metadaten ~1 % daneben | Tempo aus der Einsatzkurve messen |
| `lego`/`repaint` singen den neuen Text nicht, `cover` unzuverlässig | „Neue Stimme“ über frischen Song + Trennung + Ausrichtung |
| VAE verliert Höhen | High-Shelf danach (Abschnitt 2.1) |
| Uvicorn beendet sich nicht, solange `/presence` offen ist | Signal-Handler setzt Stopp-Flag |
| Training/Umwandlung überlebte das Beenden der App und belegte den Grafikspeicher | eigene Prozessgruppen, beim Beenden `killpg(SIGKILL)` |
| Applio-Zwischenstände > 1 GB | nur Endstand behalten |
| `uv` fehlte | Installer lud `astral.sh/uv/install.sh` (uv 0.13.7 nach `~/.local/bin`) |
| Ollama nicht erreichbar beim Entladen (im Log einmal am 05.11.) | als Warnung behandelt: dann belegt es auch nichts |

---

## 6. Modelldateien und Prüfsummen

acestep.cpp: `https://github.com/ServeurpersoCom/acestep.cpp`, Commit `b7ba6d9ce2f19ca7627fb8f340032c3ebe8ae253`
(24.09.2026, MIT). GGUF-Modelle von `https://huggingface.co/Serveurperso/ACE-Step-1.5-GGUF`, feste Revision
`666ac70204440867d8c01ba4b119cc79c95b370a`, Download über `…/resolve/<Revision>/<Datei>`, danach SHA-256 geprüft
(aus `scripts/common.sh`):

| Datei | Größe (MB) | SHA-256 | geladen? |
|---|---:|---|---|
| `vae-BF16.gguf` | 340 | `0599862ac5d15cd308e1d2e368373aea6c02e25ebd1737ad4a4562a0901b0ef8` | ja |
| `Qwen3-Embedding-0.6B-Q8_0.gguf` | 780 | `972f23255e46adfe744a0eb9a0039f3c63988f65753b0968d776e8b27168c321` | ja |
| `acestep-v15-sft-Q8_0.gguf` | 2550 | `17f1984e48aaab27b3eb8ccbf0b754a6656e677884c60ea7003845cfc0059b70` | ja |
| `acestep-v15-xl-sft-Q8_0.gguf` | 5060 | `d7b06fadab214375ef5ebcfa44bf4a10489ea364b119f5b9ecbcd870408bdab9` | ja |
| `acestep-v15-xl-sft-BF16.gguf` | 9980 | `c998effb0c3b447202c49242fd9ebf55ea7afccf766d4b4dd4ecedaed92bcbbb` | nein (ab 20 GB) |
| `acestep-5Hz-lm-0.6B-Q8_0.gguf` | 710 | `bdaf9e292d4470f31c19cafeaca1b74936a114667e3a85e5d33b65247e9908ec` | nein |
| `acestep-5Hz-lm-1.7B-Q8_0.gguf` | 1980 | `726f99a82f050b32ebc5c5e36acaa9d7acd06bfe5e579a62b00e0d0d6d0b7ec6` | nein |
| `acestep-5Hz-lm-4B-Q8_0.gguf` | 4460 | `972f91147a167f0c041f1b158d67985a82c0f6a852e68cdf70e46030cf08b1bc` | ja |

Auf der Platte lagen 13,4 GB (vae 337 MB, Embedding 784 MB, SFT 2,55 GB, XL 5,31 GB, LM 4B 4,46 GB).

Weitere Bausteine:

| Baustein | Version / Quelle | Größe |
|---|---|---|
| Demucs | `demucs` 4.1.0 (PyPI), torch/torchaudio 2.5.1+cpu, soundfile 0.14.0, numpy 1.26.4, huggingface_hub 2.4.0 | Umgebung 0,9 GB |
| htdemucs-Gewichte | `huggingface.co/adefossez/HTDemucs`, Revision `cbc8a9b1a87023b7fd74e7b3412e6321c0eab003`, `htdemucs.yaml` (models: `955717e8`) + `955717e8.safetensors` | 84 MB, SHA-256 `d9fa14133cfcc034a6758923bb3a8ca9f8dfd0b582134643bbf83f72c17576dd` |
| Applio | `github.com/IAHispano/Applio`, Commit `140404bda545cbb3a7c438bf2c77209d11cee242` (02.11.2026), MIT + Nutzungsbedingungen | Repo + vortrainierte Modelle 1,9 GB |
| Applio-Modelle (`core.py prerequisites --pretraineds-hifigan --models`) | contentvec (378 MB), rmvpe (181 MB), fcpe (43 MB), HiFi-GAN f0G/f0D 32k/40k/48k, RefineGAN 24k/32k | 1,9 GB |
| Applio-Umgebung | Python 3.12 (uv), torch/torchaudio 2.9.1+rocm6.4, pytorch-triton-rocm 3.5.1, Pakete aus `requirements-engine.txt` ohne nvidia-*, onnxruntime-gpu, sounddevice, edge-tts, uvicorn, fastapi, websockets | 16 GB |
| Web-App | Python 3.12: fastapi ≥ 0.115, uvicorn ≥ 0.30, httpx ≥ 0.27, python-multipart ≥ 0.0.9, numpy ≥ 1.26 | 72 MB |
| wavesurfer.js | `static/vendor/wavesurfer.min.js` (BSD-3) | – |
| Ollama-Modelle | `gemma4:12b` (8,0 GB), `huihui_ai/qwen3-abliterated:14b` (9,0 GB) | 17 GB |
| uv | 0.13.7 über `astral.sh/uv/install.sh` | 38 MB + Pythons 3.11.18/3.12.16 (183 MB) |

---

## 7. Was am 05.11.2026 entstand (Inhalt der Bibliothek)

- Zwei Versionen „Aktenzeichen Eins“ (German Rap, 190 s, 88 BPM, Lyrics vom Songtexter, Seeds 1313809359 und
  1695234626), 17:26 und 17:30 Uhr, je 36 MB WAV.
- Studio: beide Songs importiert und in Gesang/Beat getrennt (6 WAV, zusammen 219 MB, teils Hardlinks auf die Songs),
  ein Projekt „Neues Projekt“ (89,05 BPM). Keine Stimm-Modelle trainiert.
