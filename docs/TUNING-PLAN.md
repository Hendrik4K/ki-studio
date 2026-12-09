# Tuning-Plan für kiste (Radeon Pro W7900 48 GB, 125 GB RAM, Threadripper, ROCm, Fedora)

Stand: 29.11.2026. **Heute wurde nichts auf der GPU gemessen** – alles hier stammt aus vorhandenen Messungen,
Protokollen und dem Code. Die Messreihen unten laufen erst im abgesprochenen GPU-Zeitfenster
(Werkzeug: `kiste/tuning/messreihen.py`).

## 1. Was wir schon wissen

### Gemessene Zeiten

Quellen: `~/ki-studio/dauer.json` (letzte 5 Läufe je Modell/Stufe, Brückenzeit inkl. Laden),
`Ergebnisse/KI-Vergleiche/2026-11-28 Modell-Benchmark (KI-Kiste)/`, `…/2026-11-28 Nachtschicht (KI-Kiste)/`,
Protokoll von `ki-comfyui` („Prompt executed in …“).

| Modell | Stufe | Brücke | ComfyUI | VRAM-Spitze | Hotspot | Format |
|---|---|---|---|---|---|---|
| FLUX 3 Klein | 1 MP | 16,3 s (5×) | 13,3–13,5 s | – | – | int8 (nativ) |
| FLUX 3 Klein | 2 MP | 27–29 s | 26–28 s | 16,3–16,8 GB | 94–100 °C | int8 |
| FLUX.2 dev 32B | 2 MP | 320–351 s | – | – | – | **fp8 (nachgebildet)**, Textkodierer fp8 |
| FLUX.2 dev 32B | 1 MP | **398–422 s** (langsamer als 2 MP!) | – | – | – | fp8 |
| MiniMax H3 | ≈4 MP | ~75–95 s/Bild, davon ~40 s Laden von ~45 GB | – | ~42 GB beim Laden | – | int8 |
| LTX-2.5 22B | 480p | 59–70 s | – | – | – | int8 |
| LTX-2.5 22B | 720p | 157–161 s (zweimal 86 s, vermutl. kürzer) | 156 s | 31,9 GB | 99 °C | int8 |
| LTX-2.5 22B | 1080p | 694–721 s | – | 33,9–36,8 GB | 101–102 °C | int8 |
| Wan 2.2 14B I2V | 480p, 5 s | 451–478 s | 450 s | 23,5 GB | 99 °C | int8 (nativ) |
| Wan 2.2 14B I2V | 720p, 5 s | **4031–4237 s** (67–70 min) | 68:41 min | 27 GB | – | int8 |
| Wan 2.2 14B | 480p, 5 s, mit Ton (FILM + MMAudio) | 486 s | – | – | – | |
| Wan 2.2 14B | 480p, 5 s (ein Lauf) | 859 s – Ausreißer, Ursache unklar (Text zu Video/fp8? Hitze?) | – | – | – | |
| Video schärfer (SeedVR2) | 5 s → 1080p | 593–617 s | – | 24 GB (Schätzwert Brücke) | – | int8 |

### Befunde aus Code und Protokoll (ohne GPU geprüft)

1. **Vor jedem Auftrag wird alles ausgeladen.** `render_worker` schickt vor jedem Auftrag
   `/free {unload_models, free_memory}` und nach dem letzten Auftrag noch einmal. `free_memory` leert auch den
   Ergebnis-Zwischenspeicher von ComfyUI – jedes Modell wird für **jeden** Auftrag neu von der Platte gelesen.
   Grund war ein ROCm-Fehler auf der 16-GB-Karte des PCs (Pixelmüll beim zweiten Bild mit „dynamic VRAM“,
   2.11.2026). Auf kiste läuft ComfyUI mit `--disable-dynamic-vram` und hat 48 GB – ob der Fehler dort auftritt,
   ist nie gemessen worden.
2. **Der RAM-Zwischenspeicher ist auf kiste praktisch aus.** `ki-comfyui.service` hat `--cache-ram 60` und
   `MemoryMax=64G`. Der Kommentar dort sagt, ComfyUI sehe „nur den PC, nicht seine eigene Grenze“. Das stimmt für
   ComfyUI 0.45.4 nicht mehr: Das Protokoll meldet `total RAM 65536 MB`, und `comfy/system_memory.py`
   (`virtual_memory_available`) rechnet „frei“ als `Grenze − eigener Verbrauch`. `--cache-ram 60` heißt also:
   „halte 60 von 64 GB frei“ → ComfyUI darf nur ~4 GB Modelle im RAM halten und wirft nach jedem Knoten die
   älteren raus (`RAMPressureCache.ram_release`). Bei Wan (zwei 15-GB-Hälften), MiniMax (26 + 21 GB) und
   FLUX.2 dev (35 + 18 GB) wird darum innerhalb eines Auftrags nachgeladen.
3. **fp8 wird auf der W7900 nur nachgebildet.** ComfyUI meldet beim Laden: *native ops: w6a8_int8,
   int8_tensorwise, asym_w4a8_int8, convrot_w4a4 – emulated ops: float8_e4m3fn, nvfp4, float8_e5m2, mxfp8*.
   Auf kiste liegen noch als fp8: **FLUX.2 dev** (Modell und Textkodierer), **Wan 2.2 T2V** (Text zu Video und
   Kamerafahrt, mit LoRA), Wan S2V, Qwen-Image-Edit 2511, UMT5 (Wan-Textkodierer), FLUX.2 Klein 4B schnell.
   Die int8-Dateien (FLUX 3 Klein, LTX, Wan I2V, SeedVR2, MiniMax) rechnen nativ.
4. **Attention:** ComfyUI nutzt „pytorch attention“ (SDPA) mit `TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL=1`.
   Weder `flash_attn` noch `sageattention` sind in der venv. Wan 720p braucht 9× so lange wie 480p bei 2,25× so
   vielen Bildpunkten (Tokens 75 600 statt 32 760). Rein quadratische Attention erklärt ~5×, der Rest deutet auf
   einen langsamen Pfad (Rückfall auf die „math“-Attention, Kachelung oder VAE-Dekodierung) – **nicht** auf
   Speichermangel (VRAM-Spitze nur 27 GB).
5. **Die Karte läuft heiß.** Hotspot 94–102 °C, Speicher bis 96 °C bei langen Videos. Ob sie dabei den Takt
   senkt, ist nicht gemessen. (Lüfter/Leistungsgrenze sind Systemeinstellungen – nicht unsere Sache.)
6. **FLUX.2 dev 1 MP langsamer als 2 MP** – passt zu „Laden dominiert“: Modell 35,5 GB + Textkodierer 18 GB,
   `MemoryHigh=56G` bremst ComfyUI beim Laden (kurzzeitig ~50 GB nötig). Die 1-MP-Läufe waren vermutlich die
   ersten nach einem Neustart (kalte Platte).

### Ergebnis GPU-Fenster 30.11.2026 (abgebrochen nach M0-Teil)

KI_User kam um ~00:30 auf die Karte zurück → aufgehört (Absprache). Gemessen: Klein 1 MP 15–16 s, 2 MP 28,5–28,8 s
(ComfyUI), gleicher Seed pixelgleich. Wichtiger ist die neue Auswertung der alten Läufe: `messreihen.comfy_zeiten()`
liest die Sampler-Balken aus dem ComfyUI-Protokoll, Gesamt − Sampler = Laden + Text-Kodierer + VAE:

| Modell | gesamt s | Rechnen s | Rest s |
|---|---|---|---|
| FLUX.2 Klein 4B | 13 | 4 | 9 (69 %) |
| FLUX 3 Klein 2 MP | 28 | 20 | 8 (28 %) |
| LTX-2.5 1080p | 692 | 590 | 100 (14 %) |
| Wan I2V 480p/5 s | 450 | 205 | 250 (55 %) |
| Wan I2V 720p/5 s | 4121 | 2031 | 2090 (51 %) |

- **Wan: Die VAE ist der größte Hebel** (Rest wächst mit der Auflösung, das Laden nicht) → neue Messung M6 unten.
- **Idee A** lohnt vor allem bei den kleinen Bildmodellen (Klein 4B: 9 von 13 s).
- **`ki-comfyui` läuft ständig an `MemoryHigh`:** `memory.events high` = 71 823, `memory.peak` = 56,0 GB.

Einzelheiten: `~/ki-studio/Ergebnisse/KI-Vergleiche/2026-11-30 Tuning-Messreihen (KI-Kiste)/Zusammenfassung.md`.

## 2. Ideen und ehrliche Einschätzung

Nutzen = geschätzte Ersparnis, bevor gemessen wurde. „Risiko“ meint vor allem: zwei Programme auf der Karte
oder Speicher voll (beide Abstürze von kiste, 27. und 28.11., hatten diese Ursache).

| # | Idee | Wo | Nutzen (Schätzung) | Risiko | Aufwand |
|---|---|---|---|---|---|
| A | **Modell zwischen gleichen Aufträgen in der Karte lassen** (nicht `/free` bei gleichem Modell) | Brücke `render_worker` | Klein 1 MP: 16 → ~10 s; FLUX.2 dev: −30…−60 s pro Bild in Serien; LTX: −10…−20 s | mittel: alter Pixelmüll-Fehler (Gegentest mit gleichem Seed) | klein – **Messhilfe schon eingebaut** (`_modell_behalten`) |
| B | **`--cache-ram` als Abstand innerhalb der 64 GB** (z. B. 24, dann 12 statt 60) | `ki-comfyui.service` | Wan: Hälften nicht nachladen; MiniMax: Textmodell nicht neu laden; FLUX.2 dev: −20…−40 s | mittel: näher an `MemoryHigh`/`MemoryMax` (Bremse/OOM) – darum stufenweise und `memory.events` mitschreiben | sehr klein (Schalter) |
| C | **int8 statt fp8** für FLUX.2 dev und Wan T2V | Modelldateien + Brücke | groß, aber unbekannt: fp8 → int8 war bei Wan I2V der Grund für den Wechsel am 21.11. | klein (Rückweg: alte Datei) | Datei besorgen oder umwandeln; prüfen, ob es sie gibt |
| D | **Wan 480p + „Video schärfer“ statt 720p** | Studio-Ablauf | 720p/5 s: ~4100 s → 451 + ~600 s ≈ 1050 s (**beides schon gemessen**) | keins (nur Qualität vergleichen) | klein |
| E | Attention-Verfahren für Wan/LTX | ComfyUI-Start | offen – erst M3/M4 zeigen, ob die Attention der Engpass ist | mittel (Paketinstallation in der venv) | mittel |
| F | MiniMax: alle Prompts zuerst kodieren, dann alle Bilder | `comfy_kopflos.py` / `minimax.py` | ~40 s von ~85 s pro Bild (≈ −45 %) | klein, wenn Textmodell vor dem Bildteil ganz entladen wird | mittel |
| G | Echte Batches (`batch_size` > 1) | Workflows | nur bei kleinen Bildern: Klein 1 MP vielleicht −10…−25 % je Bild; bei 2 MP+ und Video ~0 (Karte schon 75–96 % ausgelastet) | klein | mittel (Brücke kennt nur `batch_size: 1`) |
| H | Übersetzung mit Gemma auf der CPU statt GPU | Ollama-Option `num_gpu: 0` für Übersetzungen | spart das Aus-/Einladen der Karte vor übersetzten Aufträgen; Übersetzungen sind kurz | klein | klein |
| I | Nächstes Modell vorab in den Seiten-Cache lesen (während das jetzige rechnet) | Brücke, CPU/Platte | Laden −5…−20 s bei großen Modellen | RAM wird mit anderen geteilt → nur wenn > 40 GB frei | klein |
| J | Text-Encoder auf der CPU (`CLIPLoader device: "cpu"`) für UMT5 (Wan) | Brücke | gering (spart ~7 GB Hin- und Herschieben) | klein | sehr klein |
| K | `torch.compile` (Knoten `TorchCompileModel`) | Workflows | 10–30 % möglich, Kompilieren dauert Minuten; auf ROCm oft wackelig | mittel | mittel |
| L | GGUF-Gewichte | – | auf 48 GB kein Gewinn (spart nur Speicher, das Entpacken kostet Zeit; ComfyUI-GGUF fehlt ohnehin) | – | – |

**CPU parallel zur GPU** – was der Threadripper realistisch übernehmen kann: Übersetzungen (H), Vorladen (I),
Video-Kodierung/Zusammenfügen (läuft schon auf der CPU), Kontaktbögen/Blätter (schon CPU). Den eigentlichen
Rechenteil (Sampler, VAE) kann die CPU nicht sinnvoll übernehmen – um Größenordnungen zu langsam.

## 3. Messreihen für das GPU-Zeitfenster

Allgemein: Alles über die Brücke von KI-Kiste, fester Seed `20261122`, gleiche Prompts. Vor jeder Gruppe prüft das
Skript wie die Portfolio-Automatik (`gemeinsam.sicher`, „Karte allein“, Abbruch bei fremdem VRAM, Hitze ≥ 104 °C
oder RAM-Not). Ergebnis: `~/ki-studio/Ergebnisse/KI-Vergleiche/<Datum> Tuning (KI-Kiste)/` mit `M?.json` und
`Tuning.md`. Die Automatik (`ki-weiter`, `ki-charakter`) muss im Fenster **aus** sein.

```bash
python3 kiste/tuning/messreihen.py --liste
```

Reihenfolge = vom Risikoärmsten zum Aufwendigsten. Zeitangaben sind grob (aus den Zahlen oben).

### M0 – Grundlinie (≈ 15 min)

Klein 1 MP ×2, Klein 2 MP ×2, LTX 720p/5 s, Wan I2V 480p/5 s – jeder Auftrag einzeln, also kalt wie heute.
Zweck: dieselben Zahlen unter Messbedingungen, dazu ComfyUI-Zeit und RAM-Spitze von `ki-comfyui`.

```bash
python3 kiste/tuning/messreihen.py M0 --startbild <URL eines Studio-Bildes> --notiz "Grundlinie"
```

### M1 – Laden gegen Rechnen (≈ 30 min) · Idee A

Serien desselben Modells, auf einmal eingereiht; ab dem 2. Auftrag `_modell_behalten: true`
(Brücke: `modell_behalten()`, nur auf KI-Kiste, nie bei Werkzeugen/Übersetzung).
Klein 1 MP (1 kalt + 3 warm), Klein 2 MP (1 + 2), FLUX.2 dev 2 MP (1 + 2), LTX 720p/3 s (1 + 1).

- **Messen:** Zeit kalt vs. warm, VRAM-Spitze, ComfyUI-Zeit.
- **Gegentest Pixelmüll:** gleicher Seed, gleicher Prompt → warmes Bild muss dem kalten gleichen. Bilder
  nebeneinanderlegen; bei Abweichung Pixel-Differenz rechnen (Pillow).
- **Entscheidung:** Ist warm deutlich schneller *und* gleich gut → `_modell_behalten` für Serien im Studio
  freigeben (z. B. Fotoserie, Lichtstufen, Seed-Jagd). Wichtig: Die Werkstatt schickt ihre Aufträge heute
  nacheinander, die Warteschlange wird dazwischen leer, und dann lädt die Brücke ohnehin aus – die Serie müsste
  dafür auf einmal eingereiht werden oder das Ausladen am Ende kurz verzögert werden.

### M2 – RAM-Zwischenspeicher (≈ 3 × 20 min, je ein ComfyUI-Neustart) · Idee B

Vorher (Hauptchat/Hendrik, nicht das Skript): Schalter über eine Drop-in-Datei ändern, nicht in der
Dienst-Datei selbst:

```bash
mkdir -p ~/.config/systemd/user/ki-comfyui.service.d
```

```bash
printf '[Service]\nExecStart=\nExecStart=%%h/ki-studio/ComfyUI/venv/bin/python main.py --listen 127.0.0.2 --port 8191 --disable-pinned-memory --disable-async-offload --reserve-vram 1.5 --disable-dynamic-vram --cache-ram 24\n' > ~/.config/systemd/user/ki-comfyui.service.d/tuning.conf
```

```bash
systemctl --user daemon-reload && systemctl --user restart ki-comfyui
```

Dann `M2` mit `--notiz "cache-ram 24"`; danach 12; zum Schluss Drop-in löschen und neu starten (= 60).
FLUX.2 dev-Serie (mit `_modell_behalten`), Wan 480p/2 s, LTX 720p/3 s.

- **Messen:** Zeit, `memory.peak` und `memory.events` (`high`, `oom_kill`) des Dienstes, RAM frei im ganzen PC.
- **Abbruch:** `oom_kill` > 0 oder RAM frei < 16 GB → Stufe verwerfen.
- **Entscheidung:** kleinster Wert ohne `high`-Bremsungen und ohne OOM, mit spürbarer Ersparnis.

### M3 – Wan: wie wächst die Zeit? (≈ 45 min) · Befund 4

Wan I2V (int8) 480p mit 1/3/5 s (17/49/81 Bilder) und 720p mit 1/2 s (17/33 Bilder).
Statt einmal 720p/5 s über eine Stunde: Aus den fünf Punkten sieht man, ob die Zeit quadratisch (Attention) oder
noch schneller wächst. Zusätzlich im ComfyUI-Protokoll: Sekunden pro Schritt (Sampler) gegen VAE-Dekodierung.

- **Entscheidung:** Wächst es deutlich schneller als quadratisch → M4 (Attention) lohnt sich;
  ist die VAE-Dekodierung groß → gekachelte VAE (`VAEDecodeTiled`) testen.

### M4 – Attention-Verfahren (je Variante ≈ 20 min + Neustart) · Idee E

Gleiche drei Aufträge (Klein 2 MP, Wan 480p/2 s, LTX 720p/3 s) je ComfyUI-Start:

1. heute: SDPA mit AOTriton (`TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL=1`)
2. AOTriton aus (`…=0`) – wird es langsamer, ist Flash heute schon aktiv
3. `--use-split-cross-attention`
4. `--use-quad-cross-attention`
5. nur mit Hendriks Ja und in einer **Kopie** der venv: `sageattention` (Triton) bzw. `flash_attn` mit
   `FLASH_ATTENTION_TRITON_AMD_ENABLE=TRUE` → `--use-sage-attention` / `--use-flash-attention`

Bild- und Videoqualität jeweils gegen Variante 1 prüfen (gleicher Seed).

### M5 – Gewichtsformat Wan (≈ 20 min) · Befund 3, Idee C

Wan 480p/2 s als Text zu Video (fp8 + LoRA, nachgebildet) gegen Bild zu Video (int8, nativ). Beide Dateien liegen
schon da. Zeigt, wie viel „fp8 nachgebildet“ kostet – daraus folgt, ob sich int8-Dateien für FLUX.2 dev und Wan
T2V lohnen (Herunterladen nur mit Hendriks Ja).

### M6 – Wan-VAE (≈ 30 min) · Ergebnis 30.11.

Wan 480p/2 s und 720p/1 s: heute gegen `VAEDecodeTiled` (räumlich + zeitlich gekachelt) und gegen
`MIOPEN_FIND_MODE=FAST` (Startschalter, Drop-in). Messen mit `comfy_zeiten()` (Rest-Anteil), Video vergleichen.
Braucht eine kleine Brücken-Option für die gekachelte VAE (noch nicht gebaut).

### Ohne GPU-Fenster entscheidbar

- **Idee D (Wan 480p + Schärfer):** beide Zeiten sind gemessen. Offen ist nur, ob das Ergebnis gut genug aussieht
  – das kann Hendrik an vorhandenen Clips beurteilen (Nachtschicht `clip_burg_wan` + ein Schärfer-Lauf).
- **Idee H (Gemma auf der CPU):** CPU-Zeit einer Übersetzung kann man mit der eigenen Ollama-Instanz messen,
  sobald die Karte nicht gebraucht wird (Port 11434 gehört anderen – nur die eigene `ki-ollama`).

## 4. Was im Code schon vorbereitet ist (dieser Branch)

| Änderung | Datei | Wirkung heute |
|---|---|---|
| `modell_behalten()` + `render_zuletzt` | `comfy-bruecke.py` (vor `render_worker`) | keine: greift nur, wenn ein Auftrag `_modell_behalten: true` schickt – das Studio verwirft das Feld (`parseSettings`), die Automatik schickt es nicht |
| Messreihen M0–M5 | `kiste/tuning/messreihen.py` | keine (nur `--liste`/`--trocken` ohne GPU getestet) |

Nicht angefasst, weil die laufende Automatik sie nutzt: `ki-comfyui.service` (Schalter), Standardwerte der
Workflows, `minimax.py`/`comfy_kopflos.py` (Idee F), `kiste/portfolio-auto/*`.

## 5. Danach (je nach Ergebnis)

- A + B gut → `_modell_behalten` für Studio-Serien (Fotoserie, Lichtstufen, Seed-Jagd), `--cache-ram` dauerhaft.
- C lohnt sich → int8-Fassungen von FLUX.2 dev / Wan T2V besorgen (nur mit Ja), `wan_files("t2v")` wie bei I2V
  auf int8 ohne LoRA umstellen.
- F: MiniMax-Zwei-Phasen-Lauf in `comfy_kopflos.py` (nur wenn die Automatik nicht läuft).
- Hitze: Wenn M3/M4 zeigen, dass der Takt bei > 100 °C fällt, Pausen zwischen langen Videos statt Dauerlast.
