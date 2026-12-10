# Architektur – wo was liegt

Eine Landkarte für Menschen und KI-Helfer: welcher Bereich in welcher Datei steckt, welche Wege die Brücke
anbietet und wo man etwas Neues einträgt. Stand: 28.11.2026. Hausregeln: `AGENTS.md` (im Hauptordner, nicht in
git). Kurzer Einstieg für neue Sitzungen: `HANDOFF.md`. Was beim Aufräumen gefunden wurde: `AUFRAEUMEN.md`.
Weg eines Auftrags und fest verdrahtete Stellen: `docs/STUDIO-AUFBAU.md`. Tempo auf kiste: `docs/TUNING-PLAN.md`.
Neue Modelle erkennen und einbinden: `docs/MODELL-EINBINDEN.md` (Werkzeug `modell-einbinden/einbinden.py`).

## Das Ganze in einem Bild

```
Browser ── Studio (Next.js, studio/, Port 3000) ──► Next-Routen studio/app/api/* und Server-Actions
                                                     studio/generation/actions.ts
                                                          │  (HTTP, Bearer-Schlüssel, nur 127.0.0.1)
                                                          ▼
                                    Brücke comfy-bruecke.py (Port 8189, eine Datei, ~14 000 Zeilen)
                                     ├─ ComfyUI 8188  (Bild, Video, 3D – alles über EINE Warteschlange render_queue)
                                     ├─ Ollama 11434  (Gemma: Beschreiben, Übersetzen; Code-Modelle)
                                     ├─ Blender       (blender/*.py, blender/daz/*.py – Szenen, DAZ-Figuren, Render)
                                     ├─ code-werkstatt.py, modelltraining/bruecke_training.py (werden importiert)
                                     └─ eigene Umgebungen: chatgarment/, kleidung3d/, vocals/, musik/
```

Dienste (systemd, Benutzer): `ki-studio-bruecke` (Brücke) und `ki-studio-oberflaeche` (Studio). Start über das
Desktop-Symbol: `ki-studio-start.sh`. Bauen und neu starten macht nur der Hauptchat.

## Die Oberfläche (`studio/`)

| Ordner / Datei | Inhalt |
|---|---|
| `app/page.tsx`, `app/layout.tsx` | Einstieg; zeigt `layouts/studio.tsx` |
| `layouts/studio.tsx` | der ganze Bildschirm: Seitenleiste, Home, welcher Bereich gerade offen ist |
| `components/studio/sidebar.tsx` | die Seitenleiste mit allen Bereichen |
| `components/studio/*.tsx` | die Bausteine und Bereiche (Liste unten) |
| `components/ui/` | Grundbausteine (shadcn/Base UI): Knöpfe, Dialoge, Menüs |
| `app/api/*/route.ts` | kleine Server-Wege des Studios; fast alle reichen nur an die Brücke weiter |
| `generation/actions.ts` | Server-Actions („use server“): Aufträge abschicken, Stand holen, Blender-Modelle … |
| `generation/local-route.ts` | Brücken-Aufrufe als Route statt Server-Action (lange Gemma-Aufrufe blockieren sonst alles) |
| `generation/platform.ts` | der HTTP-Kunde zur Brücke (Auftrag, Stand, Abbrechen) |
| `generation/catalog/` | der Modellkatalog: `models/*.ts` (eine Datei je Modellfamilie), `registry.json`, `models.generated.ts` (wird erzeugt, nie von Hand ändern) |
| `generation/stores/` | kleine Zustands-Speicher (zustand): aktives Modell, Einstellungen, Dock … |
| `lib/studio/` | Ablauf-Logik ohne Oberfläche: `fashion-flow.ts` (Leinwand-Bausteine und Abläufe), Shots, Licht, Kamera, Ergebnisnamen, Verlauf |
| `lib/server/` | nur auf dem Server: Claude-Konsole (eigenes Programm, siehe unten) |
| `proxy.ts` | Schutz: nur Anfragen an diesen PC, Geräte-Cookie, Zuschauerfenster auf kiste |
| `scripts/*.test.mjs` | Tests (nur mit Testdaten): `node scripts/<name>.test.mjs` |

### Bereiche und ihre Hauptdateien

| Bereich (wie in der Seitenleiste) | Hauptdatei(en) |
|---|---|
| Werkstatt-Leinwand (Abläufe: Fashion-Werkstatt, Lichtstudio, AI Studio, Charakter-Sheet, Vergleichs-Studios) | `components/studio/fashion-workshop.tsx`, Bausteine/Abläufe in `lib/studio/fashion-flow.ts` |
| Lichtstufen / Lichtstudio-Realismus | `components/studio/licht-stufen-block.tsx`, `licht-panel.tsx`, `lib/studio/licht-*.ts` |
| AI Studio: Shots | `components/studio/shots-block.tsx`, `lib/studio/shots-ki.ts` |
| Brennweite, Schärfentiefe, Kameraposition | `components/studio/studio-reihe-block.tsx`, `lib/studio/studio-reihen.ts`, `lib/studio/reihen/*` |
| Charakter-Sheet (Leinwand) | `components/studio/charakter-bausteine.tsx`, Felder in `lib/studio/charakter-workflow.ts` |
| Blender Studio („Goldener Workflow“) | `components/studio/goldener-workflow.tsx`, `lib/studio/goldener-workflow.ts`, Route `app/api/goldener-workflow` |
| Modelle Kleiderschrank / Blender-Modelle | `components/studio/blender-modelle*.tsx`, `blender-model-block.tsx`, `lib/studio/blender-vorlagen.ts` |
| Bild / Video (Dock mit Prompt-Feld) | `components/studio/studio-prompt-box.tsx`, `tool-stage.tsx`, `edit-stage.tsx`, `keyframe-stage.tsx` |
| 3D | `components/studio/threed-workspace.tsx`, `lib/studio/threed-job.ts` |
| Vocals | `components/studio/vocals-workspace.tsx`, `lib/studio/vocals-job.ts` |
| Musik | `components/studio/music-*.tsx`, `lib/studio/music-job.ts` |
| Modelltraining | `components/studio/model-training.tsx`, `generation/modelltraining.ts`, Brückenteil `modelltraining/bruecke_training.py` |
| Code-Werkstatt | `components/studio/code-werkstatt.tsx`, Route `app/api/code-werkstatt`, Brückenteil `code-werkstatt.py` |
| Claude-Konsole (eigenes Programm, eigenes Fenster – gehört nicht ins Studio-Menü) | `app/claude-konsole/`, `components/studio/claude-konsole*.tsx`, `lib/server/claude-konsole*.ts`, Start `scripts/claude-konsole-start.sh` |
| Labor-PC kiste (Fernansicht, Zuschauer) | `components/studio/pc-wechsler.tsx`, `fern-spiegel.tsx`, `zuschauer.tsx`, Routen `app/api/kiste`, `app/api/spiegel`, `lib/studio/zugang*.ts` |

## Die Brücke (`comfy-bruecke.py`)

Eine einzige Python-Datei ohne Fremdpakete außer Pillow. Grob von oben nach unten:

| Zeilen (ca.) | Thema |
|---|---|
| 1–260 | Einstellungen (Ports, Ordner, Standort PC/kiste), Fehlerklassen, HTTP-Kunde zu ComfyUI |
| 260–840 | Bild-Workflows (Wan 5B, Z-Image, Krea, Qwen, FLUX.2 Klein …) und die Tabelle `WORKFLOWS` |
| 840–1900 | Video: Wan 14B, LTX-2.5, Storyboard, Video-Werkzeuge `VIDEO_TOOLS` |
| 1900–3220 | Bild-Werkzeuge: Prompts `TOOL_PROMPTS`/`TOOL_PROMPT_PRESETS`, Stile, Übersetzung, Charakter-Sheet `CHARAKTER_KACHELN`, Licht `LICHT_VERFAHREN`, `edit_workflow`, Tabelle `TOOLS` |
| 3220–3770 | Text zu Blender, Labor-PC (`LABOR_WORKFLOWS`), Code-Aufträge (`CODE_MODELS`, `SYSTEM_PROMPTS`), Code-Werkstatt laden |
| 3770–5100 | Sammelblatt, Projekte, Werkstatt-Abläufe, Einstellungen, Ordner, Symbole, Ergebnisnamen |
| 5100–5900 | Modell-Übersicht `KNOWN_MODELS`, automatisch gefundene Modelle `AUTO_FAMILIES`, Uploads, Systemwerte |
| 5900–7000 | Workflow-Vorschau, Gemma-Aufrufe (`gemma_chat`, Beschreiben, Vorschläge), Leerlauf |
| 7000–7320 | **Warteschlange**: `render_queue`, `enqueue_render`, `render_worker`, `status_of`, `cancel` |
| 7320–9260 | Fashion: ChatGarment, Erweitern, Kleidung 3D, Mappe/PDF/ZIP |
| 9260–11320 | Vocals und Musik |
| 11320–13490 | Blender-Modelle, DAZ, Szenen-Kopie, Live-Blender, Stoffsimulation, 3D (TRELLIS), Blender-Chat |
| 13490–14060 | `class Handler`: die Weiche für alle HTTP-Wege |
| ab 14060 | Modelltraining einbinden, Start (`__main__`) |

Wichtig für Änderungen: `modelltraining/bruecke_training.py` greift direkt auf Namen der Brücke zu
(`render_queue`, `enqueue_render`, `gemma_chat`, `url_to_path`, `flux2_klein_workflow` …). Diese Namen nicht
umbenennen.

### Die Wege der Brücke

Die Weiche ist `Handler.do_GET` / `do_POST` (lange `if path == …`-Ketten; feste Wege müssen **vor** den Mustern
`/local/<bereich>/<id>` stehen). Jeder Weg prüft zuerst Host und Schlüssel (`addressed_here`, `trusted`).

**GET**

| Weg | Zweck |
|---|---|
| `/files/<pfad>` | fertige Dateien ausliefern (mit Studio-Cookie statt Schlüssel) |
| `/workflow/aktuell` | aktueller Workflow für die ComfyUI-Erweiterung |
| `/requests/<id>/status` | Stand eines Auftrags (Code, Kette oder Render) |
| `/local/state`, `/local/einstellungen`, `/local/symbole`, `/local/app-symbole`, `/local/app-symbol-bild` | Zustand, Einstellungen, Symbole |
| `/local/system`, `/local/leerlauf`, `/local/queue`, `/labor/status` | Systemwerte, Leerlauf (für `comfyui-tray.py`), Warteschlange, Labor-PC |
| `/local/models/auto`, `/local/translation`, `/local/tool-prompts`, `/local/tool-styles`, `/local/info` | Modelle, Übersetzung, Werkzeug-Prompts und -Stile, Infos zu einem Ergebnis |
| `/local/projekte`, `/local/werkstatt-ablaeufe`, `/local/raeume`, `/local/szenen`, `/local/szene-kopie` | Projekte, gespeicherte Abläufe, Räume, Blender-Szenen |
| `/local/vocals`, `/local/vocals/texte`, `/local/stimmen`, `/local/musik`, `/local/musik/texter`, `/local/musik/studio` | Vocals und Musik |
| `/local/3d`, `/local/blender`, `/local/kleidung3d`, `/local/modelltraining[/<id>]` | 3D, Blender, Kleidung 3D, Modelltraining |
| `/local/<bereich>/<id>` | Stand eines Auftrags für `musik`, `3d`, `erweitern`, `vocals`, `pattern`, `modell`, `live`, `kleidung3d` |

**POST**

| Weg | Zweck |
|---|---|
| `/local/<modell>` (z. B. `local/flux-2-klein`, `local/tool/bearbeiten`, `auto/…`, `labor/…`) | Auftrag annehmen; Reihenfolge: `CODE_MODELS` → Storyboard → `LABOR_WORKFLOWS` → Wan-Kette → `workflow_builder` (`WORKFLOWS` + `AUTO_FAMILIES`) |
| `/requests/<id>/cancel`, `/local/<bereich>/<id>/cancel` | abbrechen |
| `/local/lebenszeichen`, `/local/werkstatt-laeufer` | „Seite ist noch offen“ |
| `/local/state`, `/local/einstellungen[/ordner-waehlen]`, `/local/app-symbole`, `/local/translation`, `/local/tool-prompts`, `/local/tool-styles`, `/local/stimmen` | Einstellungen ändern |
| `/local/fabric`, `/local/mappe`, `/local/anprobe-text`, `/local/ansichten`, `/local/charakter-details`, `/local/beschreiben`, `/local/vorschlag`, `/local/prompt-verbessern` | Gemma-Textaufträge (warten auf die Antwort) |
| `/local/zuschneiden`, `/local/erweitern`, `/local/show`, `/local/sammelordner`, `/local/charakter-blatt`, `/local/licht-uebertragen` | Bilder bearbeiten / zusammensetzen |
| `/local/projekte`, `/local/projekt`, `/local/werkstatt-ablaeufe` | Projekte und Abläufe speichern |
| `/local/pattern`, `/local/kleidung3d[-aktion]`, `/local/modell`, `/local/modell-pruefen`, `/local/modell-sammlung`, `/local/modell-ordner-waehlen`, `/local/daz-posen` | Fashion und Blender-Modelle |
| `/local/vocals[-aktion]`, `/local/vocals/texte[-aktion]`, `/local/musik…` | Vocals und Musik |
| `/local/3d[-aktion]`, `/local/blender/chat`, `/local/blender-aktion`, `/local/szene-kopie`, `/local/live`, `/local/live/<id>/bild`, `/local/live/<id>/ende` | 3D, Blender, Live-Blender |
| `/local/modelltraining`, `/local/website/<aktion>` | Modelltraining, Code-Werkstatt |
| `/local/workflow`, `/local/workflow/save`, `/local/workflow/zuletzt`, `/local/models/open` | Workflow-Vorschau, ComfyUI-Rohform |
| `/local/upload/delete`, `/files/generate-upload-url` | Uploads |
| `/labor/start`, `/labor/stop` | Labor-PC |

**PUT** `/uploads/<ticket>` (Datei hochladen), **OPTIONS** (CORS-Vorabfrage dafür).

## Wo Regeln und Texte stehen

| Was | Wo |
|---|---|
| Bildmodelle für ComfyUI (Workflow-Bau) | `comfy-bruecke.py`: `*_workflow`-Funktionen und Tabelle `WORKFLOWS`; Werkzeuge in `TOOLS` |
| Modelle im Studio (Name, Einstellungen, Reihenfolge) | `studio/generation/catalog/models/local-images.ts`, `local-wan.ts`, `local-code.ts` |
| Modelldateien und wohin sie gehören | `MODELLE.md`, Übersicht in der Brücke: `KNOWN_MODELS` |
| Werkzeug-Prompts (Bearbeiten, Charakter, Fashion …) | `comfy-bruecke.py`: `TOOL_PROMPTS`, `TOOL_PROMPT_PRESETS`, `CHARAKTER_KACHELN`, `LICHT_VERFAHREN`; eigene Stile in `~/ki-studio/werkzeug-stile.json` |
| Gemma-Systemtexte | `comfy-bruecke.py`: `FABRIC_SYSTEM`, `TRYON_SYSTEM`, `DESCRIBE_*`, `VIEW_SYSTEM`, `REWRITE_*`, `NAME_SYSTEM` … |
| Leinwand-Bausteine und fertige Abläufe | `studio/lib/studio/fashion-flow.ts` (`BLOCK_KINDS`, `STUDIO_PRESETS`, `RETIRED_BLOCKS`) |
| Bildgrößen | Brücke: `WAN_SIZES`, `WAN14_SIZES`, `LTX25_SIZES`, `TOOL_SIZES`; Studio: `VIDEO_SIZES` in `studio-prompt-box.tsx` |
| Speichergrenzen (RAM/VRAM) | Brücke: `RAM_EMPFOHLEN`, `KISTE_BEDARF_GB`, `RAM_FREE_GB`, `COMFY_IDLE_VRAM`, `MODELL_RAUM_RAM_GB` … |
| Modelle mit Lizenz-Einschränkung (rote Fahne) | nur `studio/lib/studio/eingeschraenkte-modelle.json`; gelesen von `studio/lib/studio/lizenz-fahne.ts` (Studio) und `lizenz_fahne.py` (Brücke, Code-Werkstatt, `forschung/portfolio.py`); auf kiste liegen beide Dateien als Kopie neben der Brücke |

## So kommt etwas Neues dazu

**Ein neues Bildmodell (ComfyUI):**
0. Erst `python3 -I modell-einbinden/einbinden.py <Datei>` laufen lassen: erkennt Familie, Format und
   Zusatzdateien und schreibt die Bausteine für die Schritte 1–3 vor.
1. Brücke: eine Funktion `neues_workflow(body, model_file=None)` schreiben (Vorbild: `flux2_klein_workflow`),
   mit `require_files(...)` für die Modelldateien, und in `WORKFLOWS` als `"local/<id>"` eintragen.
2. Studio: in `studio/generation/catalog/models/local-images.ts` einen Eintrag mit derselben `local/<id>` anlegen.
   Jeder neue Parameter muss dort auch stehen, sonst verwirft der Server ihn still.
3. Modelldatei in `MODELLE.md` und `KNOWN_MODELS` aufnehmen.
4. Hauptchat baut das Studio und startet die Brücke neu.

**Ein neues Werkzeug (Bild rein, Bild raus):** Eintrag in `TOOLS` (Brücke), dann ist es als
`local/tool/<name>` erreichbar; Prompt in `TOOL_PROMPTS`.

**Ein neuer Leinwand-Baustein:** Art in `lib/studio/fashion-flow.ts` eintragen (`BlockKind`, `BLOCKS` mit
Anschlüssen, `BLOCK_ORDER`), das Rechnen in `fashion-workshop.tsx` (`perform`, ein Fall je Art), die Anzeige
in einer eigenen `*-block.tsx`-Datei (Vorbild: `kamera-bogen-block.tsx`) statt in `fashion-workshop.tsx`.

**Ein neuer eingebauter Ablauf (Eintrag in der Seitenleiste wie Lichtstudio, Blender Studio, Kleiderschrank):**
in `lib/studio/fashion-flow.ts` den Eintrag anlegen (`FLOWS`, `STUDIO_ENTRIES` bzw. eigener `*_ENTRY`,
Platz in `ENTRY_ORDER`, Bausteine in `presetFlow`), das Symbol in `components/studio/workshop-entries.tsx`
(`ENTRY_ICONS`) – und **die Version von `useFashionFlows` erhöhen und in `migrate` nachtragen**, sonst sehen
gespeicherte Browser den Eintrag nicht. Einträge, die eine eigene Seite statt der Leinwand zeigen
(Kleiderschrank, Blender Studio), werden in `fashion-workshop.tsx` (`FashionWorkshop`) und `sidebar.tsx`
abgezweigt. „AI Studio“ ist kein eingebauter Eintrag, sondern ein umbenannter eigener Ablauf (Preset
`fotoserie`, siehe `migrate`).

**Ein neuer Bereich in der Seitenleiste (wie Vocals, Musik):** in `components/studio/sidebar.tsx` eine neue
Art `{ kind: "…" }` in `StudioView` aufnehmen und die Zeile in der Leiste anlegen; in `layouts/studio.tsx` die
Anzeige in der Weiche `view.kind === "…" ? <…/> : …` ergänzen (und, falls es eine Arbeitsfläche je Maschine ist
wie Bild/Video, `WORK_SURFACES` in sidebar.tsx und die Home-Kachel `AREA_TEXT`). Die Arbeit selbst in eine
eigene Datei unter `components/studio/`; Aufträge an die Brücke über `generation/actions.ts` oder eine Route in
`studio/app/api/`.

**Ein neuer fester Prompt der Oberfläche:** in `studio/lib/studio/prompt-texte.ts`, nicht im Baustein.
Prompts, die die Brücke baut, in `comfy-bruecke.py` bei ihren Geschwistern (`TOOL_PROMPTS` …).

## Gemeinsame Helfer (bitte benutzen statt neu schreiben)

| Helfer | Datei |
|---|---|
| `warte(ms)`, `isLocalFile(url)`, `textListeLesen(key)` | `studio/lib/studio/helfer.ts` |
| `fremd(request)` – Herkunftsprüfung in Routen | `studio/lib/server/herkunft.ts` |
| `routeClient`, `failure`, `readBody` – Route zur Brücke | `studio/generation/local-route.ts` |
| Herunterladen | `studio/lib/studio/download-media.ts` |
| Dateien beim Ziehen erkennen (`carriesMedia`) | `studio/lib/studio/file-drag.ts` |
| KI-Auswahl der Kopfzeilen (`KI_WAHL`, `LICHT_KIS`) | `studio/lib/studio/fashion-flow.ts` |
| Brücke: JSON speichern (`write_json`), Gemma fragen (`gemma_chat`), Auftrag einreihen (`enqueue_render`) | `comfy-bruecke.py` |
