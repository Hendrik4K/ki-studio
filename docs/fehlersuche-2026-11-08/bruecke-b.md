# Code-Review comfy-bruecke.py, Zeilen 4400 bis Ende (Teil B)

Nur gelesen, nichts geändert. 10 Funde, die wichtigsten zuerst.

---

## 1. Hoch: `publish()` überschreibt bei Namensgleichheit das Original eines anderen Ergebnisses

- **Ort:** comfy-bruecke.py:5230-5235 (`publish`). Aufrufer mit Namen auf Minutengenauigkeit (`stamp[:16]` + Titel): 5621-5622 (Vocals), 5817-5828 (Audio zu Text, .txt/.srt), 5289-5300 (`save_project`: Mappe-PDF/ZIP), 5364-5371 (`make_project`), 7772-7779 (3D).
- **Fehler:** Gibt es den Zielnamen unter Ergebnisse schon, schlägt `os.link` mit EEXIST fehl. Der Ersatzweg `shutil.copy2(source, target)` öffnet dann die vorhandene Datei mit „wb“. Diese Datei ist ein Hardlink auf das Original des **früheren** Ergebnisses (gleiches Dateisystem, geprüft: st_dev 66309 für ComfyUI/output und Ergebnisse). Der Inhalt des früheren Ergebnisses wird also überschrieben.
- **Auslöser:** Derselbe Text wird in derselben Minute zweimal gesprochen, etwa um die Variation zu vergleichen. Take 2 landet dann in `VOCALS_OUT/<stamp1>.wav` und in der Ablage, Take 1 ist weg. Beide Sidecars zeigen auf dieselbe Ablage. Löscht man einen der beiden Einträge, verschwindet auch der andere aus der Liste, weil `list_vocals` die Ablage voraussetzt. Dasselbe passiert, wenn dieselbe Aufnahme zweimal transkribiert wird (Qwen gegen Whisper) oder wenn binnen einer Minute zweimal eine Mappe mit gleichem Titel entsteht: PDF und ZIP von Projekt 1 bekommen dann den Inhalt von Projekt 2, und `drop_project` von Projekt 2 nimmt die Ablage von Projekt 1 mit. Mit einem Python-Nachbau von `publish` im Scratchpad bestätigt: Das Original enthielt danach TAKE2.
- **Behebung:** Einen freien Zielnamen suchen, wie es `musik_publish` (6377-6379) schon tut, und im Ersatzweg nie in eine vorhandene Datei schreiben (in eine temporäre Datei kopieren, dann `os.replace`).
- **Sicherheit:** sicher

## 2. Hoch: Ein Musik-Studio-Projekt löschen löscht alle Medien, die kein gespeichertes Projekt nutzt, endgültig

- **Ort:** comfy-bruecke.py:7033-7043 (`studio_action`, aktion „loeschen“)
- **Fehler:** Laut Kommentar sollen die Medien *dieses* Projekts weg. Tatsächlich entfernt der Code mit `os.remove` (nicht in den Papierkorb) jedes Medium, das in keiner gespeicherten Projekt-JSON vorkommt und keine „aufnahme“ ist, ganz egal, zu welchem Projekt es gehört.
- **Auslöser:** Man macht in Projekt A eine Spurtrennung, eine „Neue Stimme“ (take) oder ein „Meine Stimme“-Umwandeln. Das neue Medium ist noch nicht als Clip gespeichert, oder es liegt nur im Medienpool. Dann löscht man das unbeteiligte Projekt B. Das neue Medium wird endgültig gelöscht. take- und umgewandelt-Medien liegen nur unter `MUSIK_MEDIA`, also gehen minutenlange GPU-Ergebnisse unwiederbringlich verloren. Das trifft auch Medien, die ein noch laufender Auftrag gerade über `media_add` angelegt hat.
- **Behebung:** Nur die Medien prüfen, die als Clip im gelöschten Projekt stehen, also `used` vor dem Löschen aus dessen JSON bilden. Diese dann in den Papierkorb schieben (`to_trash`) statt `os.remove`.
- **Sicherheit:** sicher

## 3. Mittel: Unerwartete Exception in einem `run_*`-Auftrag lässt ihn für immer auf „in_progress“ stehen

- **Ort:** comfy-bruecke.py:6847-6868 (`run_texter`), 6113-6115 + 6336 (`ace_wait`/`run_musik`), 7799 (`run_threed`). Ursache in render_worker 4029-4031: Fehler landen nur in `render_failed`.
- **Fehler:** Die run-Funktionen fangen nur bestimmte Typen (ValueError, OSError, URLError …). `http.client.IncompleteRead` ist eine `HTTPException`, kein OSError, und wird nicht gefangen. render_worker trägt den Fehler nur in `render_failed` ein, aber `musik_status`, `vocals_status` und `threed_status` lesen ihren eigenen Job-Zustand, der nie auf „failed“ wechselt.
- **Auslöser:** Ollama stürzt beim Songtexter mitten im Stream ab (OOM, Neustart). Das Iterieren über die chunked-Antwort wirft dann `IncompleteRead`. Ebenso, wenn ace-server die Verbindung beim Abholen des fertigen Songs (`result=1`, große WAV) mitten im Body schließt. Diesen Fall erwähnt der Kommentar in 6118 ausdrücklich, er wird aber nur für URLError/ConnectionError behandelt. Das Studio zeigt den Auftrag danach endlos als „schreibt“ bzw. „Klang entsteht“.
- **Behebung:** In den run-Funktionen zusätzlich `http.client.HTTPException` fangen, und als Rückfallebene `except Exception` mit Status „failed“. Oder render_worker setzt bei einer Exception aus `job["run"]` den Zustand im passenden `*_jobs`-Dict auf „failed“.
- **Sicherheit:** wahrscheinlich

## 4. Mittel: 3D (TRELLIS/SAM 3D Body) bricht bei kurzer Funkstille von ComfyUI ab, das Ergebnis geht verloren

- **Ort:** comfy-bruecke.py:7723-7729, 7799 (`run_threed`)
- **Fehler:** Ein einziger `comfy()`-Aufruf, der wegen des 15-s-Timeouts (Zeile 140) scheitert, wirft ComfyDown. Der Auftrag wird sofort „failed“, obwohl ComfyUI weiterrechnet. render_worker toleriert für genau diesen Fall bis zu 5 Minuten Stille (4014-4020), weil ComfyUI unter Volllast mit ausgelagertem Speicher nachweislich länger nicht antwortet.
- **Auslöser:** TRELLIS in Qualität „Fein“ auf der 16-GB-Karte; der Speicher wird knapp, `/history` antwortet einmal länger als 15 s. Das Studio meldet „fehlgeschlagen“. Das fertige GLB bleibt unregistriert im ComfyUI-Output, ohne Ablage und ohne Eintrag in der 3D-Liste. Die Grafikkarte war trotzdem minutenlang belegt.
- **Behebung:** Dieselbe Stille-Toleranz wie in render_worker einbauen (ComfyDown in der Schleife abfangen, erst nach etwa 300 s aufgeben).
- **Sicherheit:** wahrscheinlich

## 5. Mittel: `serve_file` liest bei jeder Anfrage die ganze Datei in den Speicher, auch bei Range-Anfragen

- **Ort:** comfy-bruecke.py:8734-8748
- **Fehler:** `fh.read()` lädt die komplette Datei, und `data[start:end+1]` kopiert sie dann noch einmal. Das passiert für jede Range-Anfrage, und ThreadingHTTPServer bedient mehrere Anfragen gleichzeitig.
- **Auslöser:** Ein hochgeladenes Video bis 2 GB (MAX_UPLOAD) wird im Studio abgespielt, etwa für „Bewegung aus Video“, oder ein großes ZIP/.blend wird heruntergeladen. Der Browser schickt beim Spulen mehrere Range-Anfragen, jede belegt kurzzeitig 2 bis 4 GB RAM. Das kann den OOM-Killer auslösen, der dann womöglich ComfyUI oder die Brücke selbst trifft.
- **Behebung:** Nur den angefragten Bereich lesen (`fh.seek(start)`, dann in Blöcken nach `wfile` kopieren) und die Größe aus `os.stat` nehmen.
- **Sicherheit:** sicher (Verhalten); die Speicherfolgen sind wahrscheinlich

## 6. Niedrig: 3D-Abbruch während Vorschaubild und 360°-Drehung wirkt nicht und blockiert die Warteschlange

- **Ort:** comfy-bruecke.py:7755-7770 (`render_preview`/`render_turntable` per `subprocess.run`), 7842-7852 (`cancel_threed`)
- **Fehler:** In dieser Phase gibt es kein `state["blender"]`, und `state["prompt"]` ist noch gesetzt. `cancel_threed` schickt deshalb nur ein wirkungsloses `/interrupt` an ComfyUI, und `run_threed` prüft `canceled` danach nicht mehr.
- **Auslöser:** Man bricht direkt nach der Generierung ab, während Blender die Drehung rendert (Timeout 600 s, dazu 180 s Vorschau). Die GPU-Warteschlange bleibt bis zu 13 Minuten blockiert, danach meldet der Auftrag trotz Abbruch „completed“ und legt die Dateien unter Ergebnisse ab.
- **Behebung:** Vorschau und Drehung mit Popen starten, den Prozess in `state["blender"]` merken und vor bzw. nach jedem Schritt `canceled` prüfen. Außerdem `state["prompt"]` gleich nach dem Ende der ComfyUI-Phase entfernen.
- **Sicherheit:** sicher

## 7. Niedrig: Text zu 3D lädt ein 30B-Sprachmodell an der GPU-Warteschlange vorbei

- **Ort:** comfy-bruecke.py:8313-8320 (`blender_chat_run`), Start in 8372 als eigener Thread
- **Fehler:** Die Ollama-Anfrage (qwen3-coder:30b, `keep_alive` 10m) läuft außerhalb von render_queue. `free_comfy_vram` wird nur aufgerufen, wenn ComfyUI gerade nichts tut (8295). Läuft ein ComfyUI-Auftrag, lädt Ollama trotzdem in die volle Karte. Der Songtexter (6797-6805) läuft dagegen über die Warteschlange.
- **Auslöser:** Während ein 720p-Video oder Z-Image rechnet, schickt man einen Text-zu-3D-Wunsch. Ollama belegt den freien Grafikspeicher, und der laufende ComfyUI-Auftrag scheitert mit „out of memory“ oder liefert Müll (laut Kommentar 3984-3990 ist ROCm hier empfindlich).
- **Behebung:** Den LLM-Schritt als `run`-Job in die render_queue stellen, wie beim Songtexter, oder zumindest warten, bis `comfy_idle()` stimmt und kein Auftrag läuft.
- **Sicherheit:** wahrscheinlich

## 8. Niedrig: HTTP-Routen antworten bei OSError oder SubprocessError gar nicht

- **Ort:** comfy-bruecke.py:8659-8667 (`guarded` fängt nur ComfyDown, LaborDown, ValueError, KeyError). Beispiele: 5333-5335 (`make_folder`: Chrome mit `timeout=90` wirft TimeoutExpired), 6575 (`musik_folder`/umbenennen: `os.rename` auf einen fehlenden Ordner), 7041-7042 (`os.remove` im Rennen mit einer zweiten Löschung), 6538 (mp3: ffmpeg-Timeout).
- **Fehler:** Die Exception verlässt den Handler, der Server druckt den Traceback und schließt die Verbindung ohne HTTP-Antwort.
- **Auslöser:** Headless-Chrome hängt beim Drucken der Mappe länger als 90 s. Das Studio bekommt dann nur einen Netzwerkfehler statt einer Meldung. Laufende Kind-Prozesse von Chrome werden dabei nicht zuverlässig beendet, weil `subprocess.run` nur den Hauptprozess tötet.
- **Behebung:** In `guarded` zusätzlich `OSError` und `subprocess.SubprocessError` fangen und mit 500 und lesbarer Meldung antworten.
- **Sicherheit:** sicher

## 9. Niedrig: ace-server aus einer früheren Brücken-Sitzung wird nie mehr beendet

- **Ort:** comfy-bruecke.py:6011-6015 und 6032-6041 (`ace_start`/`ace_stop`)
- **Fehler:** ace-server läuft mit `start_new_session=True` und überlebt so einen Neustart der Brücke. Danach findet `ace_start` ihn über `ace_alive()` und benutzt ihn, aber `ace_state["proc"]` bleibt None. `ace_stop()` und `ace_stop_if_done()` können ihn dann nicht mehr beenden.
- **Auslöser:** Die Brücke wird neu gestartet, während ein Song rechnet oder bevor `ace_stop_if_done` lief. ace-server läuft dann dauerhaft weiter und hält seinen Vulkan-Kontext auf der RX 7800 XT, die laut Kommentar 5926-5928 danach wieder ComfyUI und Ollama gehören soll.
- **Behebung:** Die PID des Servers in eine Datei schreiben und beim Stoppen bzw. beim Start der Brücke einen fremden Server über diese PID beenden (oder per Port/Prozessname suchen).
- **Sicherheit:** wahrscheinlich

## 10. Niedrig: Versionsbuchstaben eines Songs doppeln sich, nachdem eine Version gelöscht wurde

- **Ort:** comfy-bruecke.py:6225-6230 (`enqueue_musik`)
- **Fehler:** Der nächste Buchstabe ist `chr(65 + taken + index)`, wobei `taken` die *Anzahl* der vorhandenen Versionen zählt und nicht den höchsten vergebenen Buchstaben.
- **Auslöser:** Eine Gruppe hat A, B und C; B wird gelöscht; „Weitere Version“ ergibt taken = 2, also wieder „C“. Die Bibliothek zeigt zwei Versionen C, eine Datei heißt „… C (2).wav“.
- **Behebung:** Den nächsten Buchstaben aus `max(version)` der Gruppe plus 1 bilden, laufende Aufträge eingeschlossen.
- **Sicherheit:** sicher
