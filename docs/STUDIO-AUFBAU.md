# Wie ein Auftrag durchs Studio läuft – Aufbau für spätere Anpassungen

Stand: 29.11.2026 (Code-Stand `ed189c2`). Diese Datei ergänzt `ARCHITEKTUR.md` (die Landkarte: wo was liegt).
Hier geht es um den **Weg eines Auftrags** – vom Modell im Katalog bis zu ComfyUI – und um die Stellen, die
**fest im Code stehen** und bei jedem neuen Modell oder neuer Hardware angefasst werden müssen.

Zeilennummern sind ungefähr („ca.“) – die Brücke ist eine 14 000-Zeilen-Datei und wächst. Am besten per `grep`
nach dem genannten Namen suchen.

---

## 1. Der Weg in einem Bild

```
Browser (Dock „Bild/Video“, Werkstatt-Leinwand)
  │  GenerationPlane { model: "local-flux2-klein-4b", prompt, media, settings, translate, seed }
  ▼
lib/studio/use-runs.ts ─► submitGeneration()            studio/generation/actions.ts  ("use server")
                             │ 1 ensureModel()           auto-/Fähigkeits-Modelle nachladen
                             │ 2 getModel(id)            catalog/index.ts  → MODELS (aus models/*.ts)
                             │ 3 parseSettings()         catalog/parse-settings.ts – verwirft Unbekanntes!
                             │ 4 toPlatform()            generation/to-platform.ts → entry.toPlatform(plane)
                             │      → { path: "local/flux2-klein-4b", body: { prompt, aspect_ratio, … } }
                             │ 5 + _uebersetzen, _fuer, seed, basis_url
                             ▼
                 createPlatformClient().submit()          generation/platform.ts – POST {HF_API_BASE_URL}/<path>
                             │  (Bearer-Schlüssel nur auf dem Server, credentials.ts)
                             ▼
comfy-bruecke.py  Handler.do_POST  (ca. Z. 14030)
   model = "local/flux2-klein-4b"
   ├─ CODE_MODELS?            → submit_code()        (Ollama, nicht ComfyUI)
   ├─ "labor/ltx-2.5-storyboard" → enqueue_storyboard()
   ├─ LABOR_WORKFLOWS + KI_KISTE → enqueue_render(model, body, kiste_bau(...))   ← auf kiste: alle großen Modelle
   ├─ LABOR_WORKFLOWS (PC)    → submit_labor()  (direkt an das ComfyUI auf kiste, über den Tunnel)
   ├─ "local/wan-2.2-5b-kette" → enqueue_keyframes()
   └─ workflow_builder(model) → WORKFLOWS[model]  oder  auto/<id> → AUTO_FAMILIES[familie]["bau"]
                                  → enqueue_render(model, body, build)
                             ▼
enqueue_render()  (ca. Z. 7165)   baut einmal „zur Probe“ (_vorschau) → Fehler sofort im Studio
render_queue  →  render_worker()  (ca. Z. 7227) – EIN Auftrag nach dem anderen:
   1 wartet, bis ComfyUI leer ist
   2 translate_prompt()           (Gemma, nur wenn _uebersetzen)
   3 workflow = build(body)       die *_workflow-Funktion baut den ComfyUI-Graphen (API-Format)
   4 POST /free {unload_models, free_memory}   ← vor JEDEM Auftrag alles ausladen (siehe TUNING-PLAN.md)
   5 free_ollama_vram(), wait_for_memory()   (RAM_FREE_GB = 16)
   6 POST ComfyUI /prompt         mit Herkunft (extra_pnginfo „KI-Studio“)
   7 Fortschritt/Ende abfragen, Dauer merken (dauer.json, für die Zeitschätzung)
                             ▼
ComfyUI (PC: 127.0.0.1:8188 · KI-Kiste: 127.0.0.2:8191, Dienst ki-comfyui)
```

Der Stand eines Auftrags kommt über `getGenerationStatuses()` (actions.ts) → `GET /requests/<id>/status` der
Brücke → `status_of()`; Abbrechen über `cancelGeneration()` → `POST /requests/<id>/cancel`.

---

## 2. Der Katalog (`studio/generation/catalog/`)

| Datei | Aufgabe |
|---|---|
| `models/local-images.ts` | Bildmodelle (`localImageModel(...)`) und Bild-Werkzeuge (`TOOLS` × `Engine`) |
| `models/local-wan.ts` | Videomodelle (Wan 5B, Wan 14B, LTX-2.5) und Video-Werkzeuge (`videoTool(...)`) |
| `models/local-code.ts` | Code-Modelle (Ollama) und „Text zu Blender“ |
| `models.generated.ts`, `models/registry.json` | **erzeugt** von `scripts/sync-models.mjs` – nie von Hand |
| `index.ts` | `MODELS` je Standort (`NEXT_PUBLIC_KI_STANDORT`): PC, `kiste`, `ki-kiste` (`aufKiste()`, `KISTE_OHNE`, `KISTE_LABOR`), dazu `registerAutoModels`, `registerFaehigkeiten` |
| `auto-models.ts` | Einträge für Modelle, die die Brücke selbst gefunden hat (`FAMILY_BASE`: Familie → eingebautes Vorbild) |
| `tuning.ts` | `tuningSettings()` – Regler Schritte/CFG/Sampler/Scheduler/Shift, `tuningBody()` – was davon an die Brücke geht |
| `parse-settings.ts` | prüft jede Einstellung gegen die Modelldatei; **was nicht drinsteht, fällt still weg** |
| `types.ts` | `ModelEntry`, `ModelInfo` (`runsOn`, `vramGb`, `params`, `language`, `unavailable` …) |

Ein Katalog-Eintrag besteht aus vier Teilen, die zusammenpassen müssen:

1. **`id`** – Name im Studio (`local-…`, `labor-…`, `auto-…`). Auf KI-Kiste wird aus `labor-…` „(KI-Kiste)“.
2. **`settings`** – was das Dock zeigt. Nur diese Schlüssel überleben `parseSettings`.
3. **`toPlatform(plane)`** – macht daraus `{ path, body }`. `path` ist der Brückenweg (`local/flux2-klein-4b`).
4. **`info`** – Anzeige: VRAM-Bedarf, Parameterzahl, Stärken, Sprache des Textkodierers.

### Standorte

| `NEXT_PUBLIC_KI_STANDORT` | Was das Studio zeigt |
|---|---|
| leer (PC) | alles außer `NUR_KI_KISTE`; `(Labor)`-Modelle gehen über den Tunnel |
| `kiste` | nur `runsOn: "labor"` |
| `ki-kiste` (Hendriks Konto auf kiste) | `aufKiste()`: `KISTE_LABOR`-Modelle als „(KI-Kiste)“, lokale ohne `KISTE_OHNE`; `~qwen-edit`-Werkzeuge werden auf `labor/tool/…` umgebogen |

---

## 3. Die Brückenseite (`comfy-bruecke.py`)

### Die Tabellen, in denen ein Modell eingetragen sein muss

| Tabelle | ca. Zeile | Weg | Inhalt |
|---|---|---|---|
| `WORKFLOWS` | 813 | `local/<id>` | Bildmodelle auf dem eigenen ComfyUI (Funktion `body → Graph`) |
| `TOOLS` | ca. 3208 | `local/tool/<name>` | Bild-Werkzeuge (Bearbeiten, Charakter, Hochskalieren …) |
| `VIDEO_TOOLS` | ca. 1887 | `labor/tool/<name>` | Video-Werkzeuge |
| `LABOR_WORKFLOWS` | 3306 | `labor/<id>`, `labor/tool/<name>` | große Modelle (FLUX.2 dev, Wan 14B, LTX-2.5 …) – `(Name, Art, Funktion)`; enthält alle `TOOLS` und `VIDEO_TOOLS` noch einmal |
| `CODE_MODELS` | 3392 | `local/code/<id>` | Ollama-Modelle |
| `AUTO_FAMILIES` | 5427 | `auto/<id>` | Familien, die automatisch eingebunden werden können |
| `KNOWN_MODELS` | 5157 | – | Übersicht „KI-Modelle“ (Datei → Bereich, Name); Dateien hier zählen **nicht** als „neu“ für das Auto-Einbinden |
| `KISTE_BEDARF_GB` | 6923 | – | so viel VRAM muss auf kiste frei sein, bevor der Auftrag startet |
| `DEFAULT_SECONDS` | 7118 | – | Zeitschätzung, bevor es echte Läufe gibt |

> `MODELL_RAEUME` (ca. Z. 11475) hat **nichts mit KI-Modellen zu tun**: Das sind die Blender-Räume (Salon,
> Lotus Suite, Fabrikhalle) für die Professor-Studios. Der Name verwirrt leicht.

### Was eine `*_workflow`-Funktion tut (Vorbild `flux2_klein_workflow`, ca. Z. 692)

1. `require_files([(ordner, datei), …], "Name", on_labor)` – fehlt etwas, gibt es sofort eine deutsche Meldung.
2. `image_basics(body, prefix)` – Prompt prüfen, `image_size(body)` (Seitenverhältnis × Megapixel, Vielfache
   von 64), `seed_of(body)`, Speicherknoten.
3. `tuning(body, steps, cfg, sampler, scheduler, shift)` – nimmt Regler aus dem Studio oder die festen Vorgaben.
4. Graph als Python-Dict im ComfyUI-API-Format (`{"knoten": {"class_type": …, "inputs": {…}}}`).
   `numbered()` macht später Zahlen-IDs daraus.

Labor-/kiste-Funktionen haben die Form `f(body, on_labor=True)`; auf KI-Kiste ruft `kiste_bau()` sie mit
`on_labor=True` auf, nachdem `kiste_comfy_bereit()` und `kiste_vram_warten()` gelaufen sind.

### Automatisch eingebundene Modelle (gibt es schon!)

`keep_auto_models()` (ca. Z. 5680) schaut alle 15 s in `KI-Modelle/Bild`, `KI-Modelle/Video` und
`ComfyUI/models/{diffusion_models,checkpoints}`:

`auto_scan` → `safetensors_header` → `detect_family` (FLUX.2 Klein, Z-Image, Krea 2, Wan 5B) → Datei in den
richtigen Ordner → `auto-modelle.json` (Status `test`) → `auto_test_pending` macht ein Probebild über die
normale Warteschlange → Status `bereit` → das Studio holt `/local/models/auto` (`loadAutoModels`, beim Start in
`layouts/studio.tsx`) → `autoModelEntry()` baut den Eintrag nach dem Vorbild der Familie.

Grenzen heute: nur vier Familien, nur Hauptmodelle (keine Text-Encoder/VAE/LoRA), Zusatzdateien fest pro Familie,
kein GGUF, nichts für die großen kiste-Modelle (`labor/…`). Der Entwurf in `docs/MODELL-EINBINDEN.md` setzt genau
dort an.

---

## 4. Werkstatt-Abläufe (Leinwand)

| Teil | Datei |
|---|---|
| Bausteine, Anschlüsse, fertige Abläufe, Konstanten | `studio/lib/studio/fashion-flow.ts` (`BLOCKS`, `BLOCK_ORDER`, `FLOWS`, `presetFlow`, `LICHT_KIS`, `KI_WAHL`, `fluxVeredeln`) |
| Rechnen der Bausteine | `studio/components/studio/fashion-workshop.tsx` (`perform` – ein Fall je Bausteinart) |

Die Werkstatt spricht auf **zwei Wegen** mit der Brücke:

1. **Render-Aufträge** (Bild, Video, Werkzeug) – über `generate(blockId, modelId, media, prompt, translate,
   overrides, seed)` (ca. Z. 1753). Das ist derselbe Weg wie das Dock: Standardwerte aus
   `getModel(modelId).settings`, darüber die `overrides`, dann `submit` → `useRuns` (`lib/studio/use-runs.ts`) →
   `submitGeneration`. Die Modell-IDs stehen **fest im Code**, z. B. `"local-flux2-klein-4b"`,
   `"local-tool-charakter"`, `"local-tool-charakterkachel"`, `"local-krea-2"` (grep in `fashion-workshop.tsx`).
   Stand abfragen: `getGenerationStatuses`.
2. **Sofort-Aufrufe** (Gemma-Texte, Mappe, Sammelordner, Licht übertragen, Charakter-Blatt) – über
   `workshopCall(aktion, body)` (ca. Z. 947) → Route `studio/app/api/werkstatt/route.ts` → `routeClient()` →
   Brückenweg `/local/fabric`, `/local/mappe`, `/local/licht-uebertragen` … Diese warten auf die Antwort (bis zu
   2 Minuten) und laufen deshalb als Route, nicht als Server-Action. Abbrechen: `/api/abbrechen`.

Daneben gibt es eigene Wege für Blender-Modelle, Schnittmuster, Kleidung 3D (`startBlenderModel`,
`startPattern`, `startGarment3d` in `actions.ts` → `/local/modell`, `/local/pattern`, `/local/kleidung3d`).

**Folge für neue Modelle:** Ein neues Modell erscheint automatisch im Dock, aber **nicht** in der Werkstatt.
Die Werkstatt nimmt nur, was in `LICHT_KIS`/`KI_WAHL` bzw. als feste ID in `fashion-workshop.tsx` steht.

---

## 5. Was hart verdrahtet ist

### Modelldateinamen (Brücke)

| Wo | Was |
|---|---|
| `zimage_workflow`, `krea2_workflow`, `qwen_image_workflow` | Unet-, Text-Encoder- und VAE-Namen direkt in der Funktion |
| `KLEIN`, `FLUX2_KLEIN_SCHNELL`, `QWEN21`, `FLUX2_DEV`, `LTX25`, `S2V`, `MMAUDIO`, `FILM` | Dateinamen als Konstanten |
| `WAN_TE`, `WAN_VAE`, `WAN_I2V_INT8`, `wan_files(kind)` | Wan 14B: Dateinamen werden aus Teilen zusammengesetzt (`wan2.2_{kind}_{half}_noise_14B_fp8_scaled…`) |
| `flux2_klein_workflow` | erkennt „alte“ FLUX.2-Klein-Dateien am **Dateinamen** (`startswith("flux-2")`) |
| `kiste/portfolio-auto/minimax.py` | MiniMax-H3-Dateien (`DATEIEN`) – MiniMax gibt es nicht in Brücke/Studio |
| `KNOWN_MODELS`, `MODELLE.md` | Übersicht von Hand gepflegt |

### VRAM-Bedarf

| Wo | Wert |
|---|---|
| Katalog `info.vramGb` | nur Anzeige (z. B. FLUX.2 dev 36, LTX 30, Wan 14B 30) |
| `KISTE_BEDARF_GB` (Brücke) | entscheidet auf kiste, ob gewartet wird: FLUX.2 dev 38, Wan 14B 30, LTX 34, Video freistellen 10, Schärfer 26; alle anderen `labor/tool/…` pauschal 30 |
| `AUTO_FAMILIES[…]["extra_gb"]` | Zuschlag zur Dateigröße bei Auto-Modellen |
| `minimax.py BEDARF_GB = 34` (+8 Puffer) | MiniMax |
| `ki-comfyui.service` | `--reserve-vram 1.5`, `--cache-ram 60`, `MemoryHigh=56G`, `MemoryMax=64G` |
| `RAM_FREE_GB = 16`, `RAM_EMPFOHLEN/RAM_OBERGRENZE` | Arbeitsspeicher-Grenzen der Brücke |

### Auflösungen

| Wo | Was |
|---|---|
| `image_size()` | Megapixel 0,25–4, Vielfache von 64 |
| Katalog `LOCAL_ASPECTS`, `LABOR_ASPECTS`, `resolutions` je Modell | was das Dock anbietet (FLUX.2 dev und Klein bis 4 MP) |
| `WAN_SIZES` (5B), `WAN14_SIZES` (480p/720p), `LTX25_SIZES` (480p/720p/1080p), `TOOL_SIZES`, `WAN_MEGAPIXELS` | feste Pixelgrößen je Stufe |
| `VIDEO_SIZES` in `studio-prompt-box.tsx` | Vorschau-Größen im Studio (müssen zu den Brückentabellen passen) |
| `LICHT_KIS` (`minMp`/`maxMp`), `LICHT_SEITE` | Werkstatt-Lichtstufen |
| `minimax.py FLAECHE = 2048²` | MiniMax |

### Schritte, CFG, Sampler

| Wo | Was |
|---|---|
| `tuning(body, steps, cfg, sampler, …)` in jeder Workflow-Funktion | die Vorgaben (z. B. Klein 16, FLUX.2 dev 28 / Führung 4, Z-Image 8 / Shift 3) |
| Katalog `tuningSettings({ steps: [min, max, default, step] … })` | **dieselben** Vorgaben noch einmal – müssen mit der Brücke übereinstimmen |
| `klein_steps()` | unter 8 Schritten nimmt Klein 16 |
| `WAN14_QUALITAET` | Wan 14B: „Schnell“ 4 / „Fein“ 8 Schritte, Shift 5 |
| `LTX25_SIGMAS` | LTX-2.5: feste Sigmas (8 + 3 Schritte) |
| `qwen_image_workflow`, `qwen_image21_workflow` | Qwen: 4 bzw. 8 feste Schritte (Lightning/ManualSigmas) |
| `fluxVeredeln`, `LICHT_QUALITAETEN` (fashion-flow.ts) | Werkstatt: Schritte je Qualitätsstufe |
| `EDIT_SETTINGS` (local-images.ts) | Bearbeiten-Werkzeuge |

### Doppelt gepflegt (Fehlerquelle)

- Standardwerte: Brücke `tuning(…)` **und** Katalog `tuningSettings(…)`.
- Auflösungen: Brücke `*_SIZES` **und** Studio `VIDEO_SIZES`.
- Familien-Schlüssel: Brücke `AUTO_FAMILIES` **und** Studio `FAMILY_BASE` (auto-models.ts).
- Welche Modelle auf kiste laufen: `KISTE_LABOR`/`KISTE_OHNE` (index.ts) **und** was in kiste-ComfyUI wirklich liegt.

---

## 6. Checkliste „neues Modell von Hand“

1. Dateien nach `~/ki-studio/ComfyUI/models/<ordner>/` (Ordner: `diffusion_models`, `text_encoders`, `vae`, `loras` …).
2. Brücke: `neu_workflow(body, on_labor=False)` nach Vorbild schreiben, `require_files` mit allen Dateien,
   `tuning(…)` mit den Vorgaben; in `WORKFLOWS` (`local/<id>`) oder `LABOR_WORKFLOWS` (`labor/<id>`) eintragen.
3. Bei kiste-Modellen: `KISTE_BEDARF_GB["labor/<id>"]`, ggf. `DEFAULT_SECONDS`.
4. Katalog: Eintrag in `local-images.ts` / `local-wan.ts` mit derselben `path`; `tuningSettings` = Brückenvorgaben.
   Auf KI-Kiste: ID in `KISTE_LABOR` (index.ts).
5. `KNOWN_MODELS` und `MODELLE.md`.
6. Soll die Werkstatt es nutzen: `LICHT_KIS`/`KI_WAHL` oder feste ID in `fashion-workshop.tsx`.
7. Hauptchat: Studio bauen (`pnpm --dir studio build`), Brücke neu starten, Probebild.

Das Werkzeug `modell-einbinden/einbinden.py` (Entwurf: `docs/MODELL-EINBINDEN.md`) erzeugt für die Schritte 2–5
einen fertigen Vorschlag aus den Dateiköpfen.
