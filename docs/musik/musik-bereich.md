# Musik-Bereich im KI-Studio

Stand 05.11.2026. Neu gebaut nach der Vorlage „Music Generator“ von EdgeBird-Lab (MIT, siehe [vorlage.md](vorlage.md)).
Alles läuft auf diesem PC; nichts geht bei der Arbeit ins Netz.

## Was er kann

| Reiter | Funktion |
|---|---|
| Song erzeugen | Prompt, Stil (Stil-Karten), Titel, Länge (10 s – 10 min), Tempo, Versionen A, B, C …, Gesang oder instrumental, Sprache (10), Würfel für Titel, Prompt und Stil, **Melodie summen** (Mikrofon: Tempo, Tonart, Beschreibung), **Song als Vorlage** (Datei ablegen: Stil, Tempo, Tonart, Takt, Länge), **Stimme verwenden** (Klangfarbe eines Songs für neue Songs), Erweitert (Schritte, Varianz, Tonart, Takt, Seed, Höhen ausgleichen, Download als MP3). Warteschlange mit Fortschritt (auch in der Seitenleiste, mit Abbrechen). Bibliothek mit Ordnern (= Unterordner von `Ergebnisse/KI-Musik`), Favoriten, Auswahl, Details mit Text und allen Einstellungen, Titel ändern, „Weitere Version“, „Übernehmen“, Download als WAV oder MP3, Löschen in den Papierkorb. Leeres Textfeld bei Gesang: der Songtexter schreibt den Text vorher selbst. |
| Songtexter | gemma4:26b-a4b über Ollama, 12 Genre-Familien mit 118 Genres, Stimmungen, Perspektive, Reimschema, Aufbau per Ziehen umsortieren, Kreativität, Zusatzwünsche. „Normal“ (jugendfrei) und „Ohne Filter“ (vier Härtegrade). Der Text erscheint live; danach Abschnitte einzeln neu schreiben, ganzen Text mit einem Wunsch überarbeiten, Zurück, Kopieren, „In den Generator“. Nachkontrolle: unerwünschte Wörter im Modus Normal und abgedroschene Reime, mit „Glätten“. |
| Studio | Mehrspur-Editor im Browser: Projekte (aus einem Song oder leer), Spuren mit Lautstärke, Panorama, Stumm, Solo, Hall und Echo (Achtel im Projekttempo), Clips verschieben, kürzen, teilen, verdoppeln, löschen, Einrasten am Takt und an Clip-Kanten, Bereich markieren (Loop, Bereich herausschneiden), Rückgängig/Wiederholen, Tempo aus dem Ton gemessen. **Gesang \| Beat** und **4 Spuren** (Gesang, Schlagzeug, Bass, Instrumente), **Neue Stimme** (neuer Text über den Beat, taktgenau angelegt), **Meine Stimme** (Gesang umwandeln), Aufnehmen, Datei oder Song als Spur, **Als Song speichern** (Abmischung → neuer Song der Bibliothek). |
| Meine Stimme | Aufnahmen machen oder hinzufügen, auswählen (mindestens 30 s, besser 10–20 min), Stimm-Modell trainieren (schnell/gut/beste = 100/200/400 Durchgänge) mit Fortschritt und Abbrechen, Modelle verwalten. Hinweis auf die Nutzungsbedingungen von Applio und Bestätigung „meine Stimme oder mit Erlaubnis“. |

## Bausteine (eingerichtet mit `musik/einrichten.sh`)

| Baustein | Version / Quelle | Lizenz |
|---|---|---|
| acestep.cpp (ace-server) | github.com/ServeurpersoCom/acestep.cpp, Commit `de858d8` (16.10.2026), mit Vulkan gebaut | MIT |
| ACE-Step 1.5 | huggingface.co/Serveurperso/ACE-Step-1.5-GGUF, Revision `666ac70`: Sprachmodell 4B Q8_0, Klangmodell XL-sft Q8_0, Qwen3-Embedding 0,6B Q8_0, VAE BF16 (10,9 GB, SHA-256 geprüft) | MIT (Code und Gewichte); Trainingsdaten laut Modellkarte lizenziert, gemeinfrei, synthetisch |
| Mel-Band RoFormer (Gesang/Beat) | huggingface.co/KimberleyJSN/melbandroformer, Revision `ac9b061` (913 MB); Architektur BS-RoFormer 0.3.10 (lucidrains) | Gewichte MIT-Kennzeichnung, Herkunft der Trainingsdaten unklar; BS-RoFormer MIT |
| htdemucs_ft (Schlagzeug, Bass, Rest) | huggingface.co/adefossez/HTDemucs-ft, Revision `d74ac89`; demucs 4.1.0 | Code MIT; **Gewichte laut Autor ohne klare Lizenz – nur privat** |
| Applio (Meine Stimme) | github.com/IAHispano/Applio 3.7.1 = Commit `6f69726`; vortrainierte Teile (HiFi-GAN 40k, RMVPE, ContentVec) von huggingface.co/IAHispano/Applio, Revision `3ff370b` | MIT + Nutzungsbedingungen (nur eigene Stimme oder mit Erlaubnis) |
| Songtexter | gemma4:26b-a4b (schon vorhanden) | Apache 2.0 |
| Python-Pakete | `musik/pakete-trennung.txt` (53) und `musik/pakete-stimme.txt` (91), feste Versionen mit SHA-256 von PyPI | je Paket |
| PyTorch | 2.15.0+rocm10.0 von ComfyUI, als Verknüpfungen in `musik/comfy-torch` (kein eigener Download) | BSD |
| Genre-Profile, Prompts, Klang-Formeln | aus dem „Music Generator“ | MIT (EdgeBird-Lab, ALPHATESTER), Hinweis in `musik/LIZENZ-music-generator.txt` |

Nicht übernommen: **audio-separator** (lädt bei jedem Modellstart Listen und Modelle über Spiegel von Dritten nach),
**Seed-VC** (archiviert, GPL-3.0), **YuE2** (nicht-kommerziell), **LeVo 2** (nicht-kommerziell, 22 GB), wavesurfer.js
(nicht nötig: der Editor zeichnet die Wellenformen selbst).

`einrichten.sh` darf beliebig oft laufen (zweiter Lauf: 6 s, nichts zu tun) und kann einzelne Teile: `songs`, `trennung`,
`stimme`, `alles`. Fedora-Pakete müssen da sein (gcc-c++, cmake, git, curl, vulkan-headers, vulkan-loader-devel, glslc,
spirv-headers-devel).

## Ablage

| Was | Wo |
|---|---|
| Songs (lesbarer Name, Ordner = Bibliotheksordner) | `Ergebnisse/KI-Musik/` (Verknüpfung `~/Schreibtisch/KI-Musik`) |
| abgetrennte Spuren | `Ergebnisse/KI-Musik/Spuren/` |
| Songs + Steckbriefe (JSON) für das Studio | `ComfyUI/output/studio/musik/<Datum_Zeit>.wav/.json` (harte Links, kein doppelter Platz) |
| Studio-Medien | `ComfyUI/output/studio/musik/medien/` |
| Studio-Projekte | `musik/studio/<id>.json` |
| Stimm-Referenzen („Stimme verwenden“) | `musik/stimmen/` |
| Stimm-Modelle („Meine Stimme“) | `musik/stimm-modelle/<id>/model.pth` |
| Modelle | `musik/modelle/`, `musik/applio/rvc/models/`, sichtbar unter `KI-Modelle/Musik` |
| Protokoll des Modellservers | `musik/ace-server.log` |

## Technik

- **Brücke** (`comfy-bruecke.py`, Abschnitt „Musik“): Routen unter `/local/musik…`; alle Aufträge (Songs, Analyse,
  Songtexter, Trennen, Neue Stimme, Training, Umwandeln) laufen in **derselben Warteschlange** wie Bilder, Videos und
  Vocals – nie zwei Modelle zugleich auf der 16-GB-Karte. Vor jedem Musik-Auftrag: Ollama-Modelle entladen
  (`keep_alive: 0`), ComfyUI leeren, warten, bis der Speicher der RX 7800 XT (card1) wirklich frei ist.
- **ace-server** startet nur für Musik-Aufträge (`127.0.0.1:8085`, `--device Vulkan0`, `DRI_PRIME=0`,
  `GGML_VK_VISIBLE_DEVICES=0`, Cooperative Matrix aus) und wird beendet, wenn kein Musik-Auftrag mehr wartet.
  Speicherpolitik STRICT: immer nur ein Modul im Grafikspeicher.
- **Klang-Werkzeuge** `musik/klang.py` (Höhen ausgleichen, Stimm-Referenz, Tempo, Platzieren, Mischen, Grundton,
  Oktave) und **Spurtrennung** `musik/trennen.py` laufen in `musik/venv` auf der Grafikkarte.
- **Studio** (Next.js): `components/studio/music-*.tsx`, Job-Speicher `lib/studio/music-job.ts`, Aufrufe in
  `generation/platform.ts` und `generation/actions.ts`.

## Gemessen auf diesem PC (RX 7800 XT, Vulkan bzw. ROCm)

| Auftrag | Zeit |
|---|---|
| Song 30 s mit Gesang (eigener Text), XL-sft 50 Schritte | 21–26 s (Sprachmodell 2,5–5 s, Klangmodell 11,3–11,8 s, VAE 0,8 s) |
| Song 60 s mit Text vom Songtexter, 2 Versionen | je 34–35 s |
| Songtext (Pop, 10 Abschnitte) | ca. 20 s plus 12 s Laden |
| Spurtrennung 30 s, 4 Spuren | 21 s inkl. Laden der Modelle; 2 Spuren 10 s |
| Neue Stimme über 30 s Beat | ca. 45 s |

Die Vorlage brauchte für einen 190-s-Song mit dem kleineren Klangmodell 84 s.
