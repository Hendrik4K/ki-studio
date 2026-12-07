# Neues Modell einfach einbinden – Entwurf und Prototyp

Stand: 29.11.2026. Prototyp: `modell-einbinden/` (läuft, getestet). Ziel: Modelldatei in den Modellordner legen,
ein Werkzeug laufen lassen – es erkennt **ohne KI** aus dem Dateikopf, was die Datei ist, und schlägt Katalog-Eintrag,
Brücken-Workflow und Standardwerte vor.

## Was es heute schon gibt

Die Brücke hat ein Auto-Einbinden (`comfy-bruecke.py`, „Neue Modelle automatisch einbinden“, ca. Z. 5417):
Datei nach `KI-Modelle/Bild|Video` → `detect_family` liest den safetensors-Kopf → Probebild → `auto-…` im Studio.

Grenzen:

- nur vier Familien (FLUX.2 Klein, Z-Image, Krea 2, Wan 5B) – alle für den PC gedacht;
- die großen kiste-Modelle (FLUX.2 dev, LTX, Wan 14B, Qwen-Image, MiniMax) können nicht automatisch dazukommen,
  weil ihre Workflow-Funktionen keine andere Datei annehmen (`model_file` fehlt);
- nur Hauptmodelle; Textkodierer, VAE und LoRAs werden nicht erkannt, Zusatzdateien sind fest je Familie;
- kein GGUF; Erkennungsregeln und Familien stehen doppelt (Brücke `AUTO_FAMILIES`, Studio `FAMILY_BASE`).

## Der Entwurf in drei Schichten

```
 1 ERKENNEN (ohne GPU, ohne KI)        2 BESCHREIBEN (Daten)                 3 FREISCHALTEN (mit GPU, später)
 Dateikopf safetensors/GGUF        →   Familie = ein Datensatz:          →   Probelauf über die Warteschlange,
 Regeln in familien.py                 Zusatzdateien, Vorgaben, Größen,       VRAM-Spitze + Zeit messen,
 → Rolle, Familie, Variante,           VRAM-Puffer, Brücken-Vorlage,          Schätzwerte ersetzen
   Format (int8/fp8/…), Parameter      Katalog-Vorbild                        (auto-modelle.json, dauer.json)
```

**Stabil wird es durch eine Regel:** Jede Workflow-Funktion nimmt `model_file=None` (wie heute schon
`flux2_klein_workflow`, `zimage_workflow`, `krea2_workflow`, `wan_workflow`). Dann ist jede neue Datei einer
**bekannten** Architektur reine Daten: Familie + Dateiname. Nur eine wirklich neue Architektur braucht noch Code
(eine neue `*_workflow`-Funktion und eine Regel in `familien.py`).

### Schicht 1 – Erkennen (`modell-einbinden/familien.py`)

Regeln je Rolle, festgemacht an den echten Dateien auf kiste (alle 57 Dateiköpfe gelesen):

| Rolle | Merkmal im Kopf (Beispiele) |
|---|---|
| FLUX.2 Klein / dev | `double_stream_modulation_img.lin.weight`; Breite von `txt_in.weight`: 7680 = Klein (Qwen3 4B), 15360 = dev (Mistral) |
| FLUX 3 Klein | `content_mode_blocks.image.*` + `txt_mode_blocks.*` |
| Wan 2.2 | `patch_embedding.weight` `[Breite, Eingang, …]`: 3072 = 5B; 5120 = 14B, Eingang 16 = Text→Video, 36 = Bild→Video; `audio_injector` = S2V; `img_emb` = Animate |
| LTX | Metadaten `config` mit `AVTransformer3DModel` |
| MiniMax H3 | Metadaten `config` mit `pdd_steps` |
| Qwen-Image | `transformer_blocks…add_k_proj`, `img_in` 64 breit; `__index_timestep_zero__` = Edit |
| Textkodierer | Qwen3 4B (`embed_tokens` 2560), Qwen3-VL (`language_model` + `visual`), Qwen2.5-VL, Mistral (`tekken_model`), UMT5 (`encoder.block` + `shared`), Gemma 4 12B/E2B (Breite 3840/1536) |
| VAE | FLUX.2 (`bn.running_mean`), Wan/Qwen (3D-Faltung, 16 oder 48 Kanäle), SeedVR2 (3D, Diffusers-Aufbau), LTX Bild/Ton, MiniMax |
| LoRA | `lora_down`/`lora_up` bzw. `lora_A`/`lora_B`; Ziel aus den Schlüsseln (Wan, Qwen, FLUX) |
| Format | Typ der meisten Gewichte: int8 (nativ auf der W7900), fp8 (nur nachgebildet – Warnung), bf16/fp16, GGUF-Typ |

Was die Datei nicht verrät, sagt das Werkzeug ehrlich: Destilliert oder Basis-Modell sieht man am Aufbau nicht
(nur am Namen „base“ – dann andere Vorgaben: 50 Schritte, CFG 4).

### Schicht 2 – Beschreiben (`FAMILIEN` in `familien.py`)

Je Familie: Name, Art, Weg (`local` bzw. `labor`), Brücken-Vorlage und ob sie `model_file` kennt, Zusatzdateien
(Ordner, Kennung, heutiger Name, `clip_type`), Vorgaben (gleiche Form wie `tuningSettings` im Katalog), Auflösungen,
Referenzbilder, VRAM-Puffer, Katalog-Vorbild (`KATALOG_BASIS`) und eine „Achtung“-Zeile für Stolperfallen
(z. B. „FLUX.2 Klein wird am Dateinamen `flux-2…` erkannt“).

### Schicht 3 – Freischalten (später, braucht GPU)

Der Probelauf existiert schon (`auto_test_pending` → `run_auto_test`, über die Warteschlange). Ausbau:
VRAM-Spitze und Zeit messen und in `auto-modelle.json` schreiben – dann stimmen `vramGb` im Studio und
`KISTE_BEDARF_GB` ohne Schätzung.

## Der Prototyp

```bash
python3 -I modell-einbinden/einbinden.py --alle
```

```bash
python3 -I modell-einbinden/einbinden.py ~/ki-studio/ComfyUI/models/diffusion_models/NEUE_DATEI.safetensors
```

```bash
python3 -I modell-einbinden/test_einbinden.py
```

- `--alle`: alle Dateien im Modellordner – Rolle, Familie, Format, und ob Brücke oder Automatik sie nennen.
- `DATEI …`: Bericht je Datei mit Zusatzdateien (da/fehlt, auch unter anderem Namen), VRAM-Schätzung, Warnungen
  und fertigen Bausteinen für `WORKFLOWS`/`LABOR_WORKFLOWS` + `KISTE_BEDARF_GB`, den Katalog
  (`localImageModel(…)` bzw. „Variante von …“ für Videos), `KNOWN_MODELS` und `MODELLE.md`.
- `--vorschlag ORDNER`: dasselbe als Dateien (`vorschlag.json`, `bruecke.py`, `katalog.ts`).
- `--json`: maschinenlesbar.

Es liest nur die Dateiköpfe (alle 57 Dateien auf kiste in 0,2 s), braucht nur die Python-Standardbibliothek und
ändert nichts – die Bausteine übernimmt der Hauptchat von Hand.

### Was die Inventur auf kiste gefunden hat (29.11.2026)

- **Drei Dateien liegen da, aber nichts nutzt sie:** `flux-2-klein-base-4b` (FLUX.2 Klein, nicht destilliert,
  7,8 GB), `gemma4_e2b_it_int8_convrot` (kleiner Gemma-4-Textkodierer, 5,2 GB), `flux3-klein-vae-bfl` (zweite
  FLUX-VAE). Kandidaten zum Einbinden oder Aufräumen.
- **fp8 (nur nachgebildet):** FLUX.2 dev + Mistral-Textkodierer, Wan T2V (beide Hälften), Wan I2V fp8 (Ersatz für
  int8), Wan S2V, Qwen-Image-Edit 2511, UMT5, FLUX.2 Klein 4B schnell, SeedVR2 fp8 (int8 liegt daneben und wird
  bevorzugt). Siehe `docs/TUNING-PLAN.md`, Messreihe M5.

### Grenzen des Prototyps

- Neue Architekturen erkennt er nicht – er meldet einen „Fingerabdruck“ (Hauptschlüssel, `_class_name`,
  `modelspec.title`), damit man weiß, wonach man sucht.
- Für LTX, Wan 14B, FLUX.2 dev, Qwen-Image fehlt den Brücken-Funktionen noch `model_file`; der Vorschlag sagt das.
- Wan 14B braucht immer zwei Hälften (high/low) – der Vorschlag erinnert daran, setzt sie aber nicht zusammen.
- VRAM ist eine grobe Schätzung (Modell + Textkodierer + VAE + Puffer); der Probelauf ersetzt sie.
- Die Werkstatt bekommt ein neues Modell nicht automatisch (feste IDs in `fashion-workshop.tsx`, `LICHT_KIS`).

## Nächste Schritte (in dieser Reihenfolge)

1. **`model_file` für die großen Funktionen** – `flux2_dev_workflow`, `ltx25_workflow`, `qwen_image_workflow`
   (je eine Zeile: `unet = model_file or …`), bei `wan14b_workflow` ein Paar `(high, low)`. Kein anderes Verhalten.
2. **Labor-Familien ins Auto-Einbinden** – `AUTO_FAMILIES` um `"weg": "labor"` erweitern; `workflow_builder`
   bzw. der `LABOR_WORKFLOWS`-Zweig nimmt `auto/<id>` dann über `kiste_bau`. Studio: `FAMILY_BASE` in
   `auto-models.ts` um `flux2-dev`, `ltx2`, `wan22-14b`, `flux3-klein` ergänzen (das Muster „Variante eines
   Basis-Eintrags“ gibt es dort schon).
3. **Eine Regelquelle** – die Brücke importiert `modell-einbinden/familien.py` statt `detect_family` (die Brücke
   lädt schon `code-werkstatt.py` und `modelltraining/` so); Zusatzdateien vor dem Probebild prüfen →
   klare Meldung „es fehlt der Textkodierer X“ statt eines ComfyUI-Fehlers.
4. **Probelauf misst** VRAM-Spitze und Zeit und schreibt sie zurück (Schicht 3).
5. Optional: unbekannte Architekturen mit der Erkennung von ComfyUI selbst prüfen (`comfy/model_detection.py`
   mit „meta“-Tensoren aus dem Kopf). Achtung: `import comfy` legt ein GPU-Gerät an – nur mit
   `HIP_VISIBLE_DEVICES=""` und nur im abgesprochenen Fenster ausprobieren.

## Ideen mit lokaler KI (nur festgehalten, nicht gebaut)

**Ollama beim Einbinden.** Nützlich wäre es für das, was im Dateikopf *nicht* steht: aus der mitgeladenen
Modellkarte (`README.md` von Hugging Face) empfohlene Schritte, CFG, Auflösung und einen Satz „Stärken“
herauslesen. Ehrlich: Struktur und Zusatzdateien erkennt das Werkzeug schon sicherer als ein Sprachmodell;
Zahlen aus einer Modellkarte kann ein Sprachmodell falsch abschreiben. Darum höchstens als **Vorschlag neben**
dem Bericht, nie automatisch. Nur die eigene `ki-ollama` (127.0.0.2) – Port 11434 gehört anderen – und nur, wenn
die Karte frei ist (Gemma lädt sonst ~18 GB neben ComfyUI) oder auf der CPU.

**Hilfe-Bot fürs Studio (niedrige Priorität).** Ein Gemma, das Fragen wie „Wo stelle ich die Schritte für Wan
ein?“ aus `ARCHITEKTUR.md`, `STUDIO-AUFBAU.md` und `HANDOFF.md` beantwortet. Ehrliche Einschätzung:

- Nutzen klein: Die Doku ist überschaubar (eine Handvoll Dateien), und für Code-Fragen gibt es Claude Code, das
  den echten Code liest und nicht nur die Doku.
- Kosten real: Jede Frage lädt Gemma in die geteilte Karte und wirft dabei Bildmodelle aus (→ langsamere Aufträge,
  Absturzmuster „zwei Programme auf der Karte“); Antworten veralten mit der Doku; Pflege.
- Wenn überhaupt: nur auf der CPU, nur lesend, nur Doku-Antworten mit Fundstelle, keine Aktionen im Studio.
  Bis dahin ist eine gute Suche über die Doku die billigere Lösung.
