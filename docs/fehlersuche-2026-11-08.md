# Fehlersuche 08.11.2026

Vier Code-Reviews (Brücke in zwei Hälften, Fashion-Werkstatt/3D, übriges Studio) und ein Funktionstest mit je
einem echten Auftrag pro Bereich (Bild mit vier Modellen, drei Werkzeuge, Code, Stoff-Steckbrief, zwei Stimmen,
3D, Video). 44 Funde; behoben ist, was Daten kosten oder Aufträge hängen lassen konnte, dazu kleine sichere Punkte.

## Behoben

| Fund | Wo | Was jetzt passiert |
|---|---|---|
| Warteschlange hing für immer, wenn ComfyUI einen Auftrag nicht mehr kannte (Neustart, Abbruch) | `comfy-bruecke.py` `comfy_entry` | nach drei Blicken in Verlauf und Warteschlange: Fehler statt Endlosschleife (Bild, Video, Ketten, Erweitern, 3D) |
| `publish()` überschrieb bei gleichem Namen das Original eines früheren Ergebnisses | `publish` | neuer Name „… (2)“, nie in eine vorhandene Datei schreiben; Vocals, Audio zu Text, Mappe, Projekt, 3D übernehmen den Namen |
| Musik-Projekt löschen löschte fremde, ungespeicherte Medien endgültig | `studio_action` „loeschen“ | nur Medien dieses Projekts, in den Papierkorb |
| ComfyUI aus: ganze Warteschlange stand, auch Code/Vocals/Musik | `render_worker` | Aufträge ohne ComfyUI laufen; ComfyUI-Aufträge scheitern nach 90 s mit Meldung |
| Steckbrief, Anprobe, Vocals, Musik scheiterten ohne laufendes ComfyUI | `comfy_idle_to_free` | ohne ComfyUI gibt es nichts freizugeben – kein Fehler |
| Abbruch in den ersten Sekunden wurde ignoriert | `render_worker` | Abbruch wird direkt vor und nach dem Abschicken geprüft |
| Unerwartete Fehler ließen Vocals/Musik/3D/Erweitern ewig „laufen“ | `render_worker` | Auftrag wird zentral auf „fehlgeschlagen“ gesetzt |
| 3D brach nach 15 s Funkstille von ComfyUI ab | `run_threed` | 5 Minuten Toleranz wie bei Bild/Video |
| Bearbeitete Dateien unter Ergebnisse wurden beim Abgleich endgültig gelöscht | `sync_results` | ersetzte Dateien bleiben bzw. kommen in den Papierkorb |
| HTTP-Routen antworteten bei Datei-/Prozessfehlern gar nicht | `guarded` | Antwort 500 mit Meldung |
| Bildkette „auto“ mit quer und hoch scheiterte am Ende an ffmpeg | `run_keyframes` | Format einmal nach dem ersten Bild |
| SDXL-Varianten ohne SDXL-Basis abgelehnt | `sdxl_workflow` | prüft die eigene Datei |
| Ein einziger Status-Fehler beendete jede laufende Generierung | `studio/generation/poll.ts` | erst drei Fehler in Folge |
| Aufträge liefen nach 30 Minuten ab Erstellung ab (auch wartende) | `poll.ts` | Frist läuft neu bei jedem „wartet/läuft“ |
| Studio vor der Brücke gestartet: Verlauf der Sitzung nie gespeichert | `studio/lib/studio/use-runs.ts` | Laden wird wiederholt, Listen werden zusammengeführt |
| Vocals-Aufträge nach Brücken-Neustart endlos abgefragt | `studio/lib/studio/vocals-job.ts` | „kennt die Brücke nicht“ beendet den Auftrag |
| Werkstatt: X in der Seitenleiste brach Aufträge nicht ab | `fashion-workshop.tsx` | immer die aktuelle Abbruch-Funktion |
| Werkstatt: Anhalten kurz vor einem Start ließ den Auftrag laufen | `fashion-workshop.tsx` | Prüfung vor und direkt nach jedem Start |
| Werkstatt: Strg+Z bei offener Verbindungslinie stürzte ab | `fashion-workshop.tsx` | Linie wird verworfen |
| Werkstatt: Stoffwahl blieb nach Fotowechsel hängen | `fashion-flow.ts` | neues Foto setzt sie zurück |
| Stoff-Steckbrief nannte HTML-Standardfarben (Navy → knallblau) | Steckbrief-Prompt | echte, gedeckte Stofffarben; Name und Code getrennt |
| Englische Überschrift der Vorlage auf der Startseite | `studio/layouts/studio.tsx` | deutsch |

## Behoben für v1.0 (08.11.2026, abends)

Alle bisher offenen Punkte sind erledigt. Geprüft mit Typecheck, Lint, Build, dem vollen Funktionstest (13/13) und
gezielten Abbruch-Tests.

- Werkstatt: „Anhalten“ hält sofort an, auch bei Steckbrief, Mappe und Anprobe-Text. Die Gemma-Aufrufe und der
  Abbruch laufen über API-Routen (`/api/werkstatt`, `/api/abbrechen`) statt über Server-Actions, die Next
  nacheinander ausführt. Die Brücke streamt Gemma und bricht zwischen den Blöcken ab: im Test 10 s nach dem
  Abbruch, das Laden des Modells läuft noch zu Ende.
- Werkstatt: „Fortsetzen“ nach einem Einzelschritt rechnet nur diesen Schritt. Ändert sich das Foto, werden alle
  nachgelagerten Ergebnisse verworfen. Die Mappe nimmt nichts mehr von ausgeschalteten Bausteinen. Die Drehvorschau
  öffnet schon beim ersten Klick.
- Werkstatt, 3D, Vocals, Musik: Laufende Aufträge überstehen Abfragefehler (3 min Geduld) und Neuladen
  (Auftrags-ID gespeichert). Status-Abfragen geben Fehler als Wert zurück, so kommt „kennt die Brücke nicht“ auch
  im Produktions-Build an.
- 3D: Ein Werkzeugwechsel behält den laufenden Auftrag. Ein Doppelklick startet nur einen Auftrag. Ein Abbruch
  während Vorschau oder Drehung beendet Blender: im Test nach 1 s, ohne Ergebnis.
- Brücke:
  - Probebild und Text zu 3D laufen über die Warteschlange.
  - `serve_file` streamt nur den angefragten Bereich.
  - Ein alter ace-server wird über eine PID-Datei beendet.
  - Song-Buchstaben doppeln sich nicht mehr.
  - Eine abgebrochene Bildkette meldet „canceled“.
  - Ein fertiger Lauf bleibt fertig, auch wenn ein alter Tab ihn als „läuft“ meldet.
  - Bearbeiten-Prüfung läuft unter einem Lock.
  - Erweitern räumt auf.
- Studio:
  - Ein veralteter Tab setzt nichts mehr zurück, nur Änderungen werden gespeichert.
  - Ohne Schlüssel-Cookie geht lokal alles.
  - „Erweiterung generieren“ ersetzt nur das gemeinte Bild.
  - Das Auto-Modell bleibt nach dem Neuladen gewählt.
  - Der Umbenennen-Dialog ist beim zweiten Öffnen gefüllt.
  - Ein alter Musik-Fehler kommt nicht wieder.
  - Das X entfernt den Lauf nur, wenn der Abbruch klappt.
  - Englische Texte der Vorlage sind deutsch, die Platzhalterbilder ersetzt.
  - Das Log enthält nur noch Statuszeilen.

Bewusst so gelassen: Die Bearbeiten-Wiederholung (`retry_edit`) läuft weiter an der Warteschlange vorbei, ein Umbau
wäre riskanter als der Nutzen. Ein Abbruch in den ersten Millisekunden, bevor die Brücke den Text-Auftrag kennt,
geht verloren.

Die vollständigen Berichte mit Zeilennummern (Stand vor den Korrekturen) und Auslöse-Szenarien: `docs/fehlersuche-2026-11-08/`.
