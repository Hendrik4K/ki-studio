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

## Offen (nach Schwere)

**Mittel**
- Werkstatt: „Anhalten“ während Steckbrief/Mappe/Gemma-Anweisung wirkt erst, wenn Gemma fertig ist (bis ~2 min).
- Werkstatt: Einzelschritt angehalten → „Fortsetzen“ startet den ganzen Ablauf.
- Werkstatt: Foto in der Pause geändert → „Fortsetzen“ mischt alte und neue Ergebnisse.
- Werkstatt und 3D: Poll-Fehler oder Neuladen vergessen laufende Brücken-Aufträge (laufen ungesehen weiter).
- 3D: Wechsel des Werkzeugs verliert den laufenden Auftrag aus der Anzeige.
- Probebild neuer Auto-Modelle läuft an der Warteschlange vorbei.
- Veralteter zweiter Studio-Tab kann fertige Ergebnisse auf „läuft“ zurücksetzen.
- Ohne Higgsfield-Schlüssel-Cookie (zweiter Browser, nach 30 Tagen) gehen Generate, Uploads und Projekt-Löschen nicht.
- „Erweiterung generieren“ überschreibt inzwischen geänderte Medien im Dock.
- `serve_file` liest große Dateien bei jeder Range-Anfrage ganz in den Speicher.

**Niedrig**
- 3D-Abbruch während Vorschau/Drehung wirkt nicht; Text zu 3D lädt das Sprachmodell an der Warteschlange vorbei.
- Abgebrochene wartende Bildkette meldet „queued“; Bearbeiten-Wiederholung mit Rennen zwischen zwei Tabs.
- ace-server aus früherer Brücken-Sitzung wird nicht beendet; Song-Versionsbuchstaben doppeln sich nach Löschen.
- Doppelklick auf „3D-Objekt bauen“ startet zwei Aufträge; Mappe-Einzelschritt nimmt Ergebnisse ausgeschalteter Bausteine.
- Auto-Modell-Wahl geht beim Neuladen verloren; Umbenennen-Dialog beim zweiten Öffnen leer; alter Musik-Fehler erscheint erneut.
- X in der Seitenleiste entfernt den Lauf auch, wenn der Abbruch scheitert.
- Weitere englische Texte der Vorlage (Schlüssel-Zeile, Fehlermeldungen, Projekt-Dialoge, Leerzustände), Platzhalterbilder.

Die vollständigen Berichte mit Zeilennummern (Stand vor den Korrekturen) und Auslöse-Szenarien: `docs/fehlersuche-2026-11-08/`.
