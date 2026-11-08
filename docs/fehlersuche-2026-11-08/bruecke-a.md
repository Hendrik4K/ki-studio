# Review comfy-bruecke.py, Zeilen 1–4400 (Teil A)

Nur gelesen, nichts geändert. 12 Funde, die wichtigsten zuerst.

## 1. Warteschlange hängt für immer, wenn ComfyUI den Auftrag nicht mehr kennt
- **Schwere:** hoch
- **Ort:** comfy-bruecke.py:4010-4027 (render_worker), gleiches Muster in :331-335 (run_keyframes) und :4373-4379 (run_extend)
- **Fehler:** Die Schleife fragt `/history/<prompt_id>` ohne Zeitlimit ab, solange ComfyUI antwortet. Wenn der Eintrag nie kommt, bleibt der einzige render_worker-Thread darin stecken. Damit stehen alle Aufträge danach still: Bild, Video, Code, Vocals, Musik, ChatGarment.
- **Auslöser:** (a) ComfyUI stürzt bei einem 720p-Video ab (ROCm/OOM). Der Nutzer startet es innerhalb von 5 Minuten neu. Das neue ComfyUI antwortet auf `/history/<alte id>` mit `{}`, also kein ComfyDown, und `silent_since` greift nicht → Endlosschleife. Die Meldung „wurde ComfyUI neu gestartet?“ in status_of (:4115) gibt es für genau diesen Fall, aber der Worker hängt trotzdem. (b) Der eigene Prompt liegt bei ComfyUI noch in `queue_pending`, weil gerade ein Probebild von auto_test oder eine retry_edit-Wiederholung läuft. Bricht der Nutzer jetzt ab, ruft cancel() `/queue delete` auf (:4135). Der Prompt kommt nie in die History → Endlosschleife.
- **Behebung:** In der Schleife zusätzlich `/queue` prüfen. Ist die prompt_id weder in running noch in pending und gibt es keinen History-Eintrag, dann nach wenigen Durchläufen als gescheitert bzw. abgebrochen beenden. Zusätzlich `request_id in canceled` abfragen und ein großzügiges Gesamtlimit setzen.
- **Sicherheit:** sicher

## 2. Läuft ComfyUI nicht, steht die ganze Warteschlange, auch Aufträge ohne ComfyUI
- **Schwere:** mittel
- **Ort:** comfy-bruecke.py:3967-3972
- **Fehler:** `comfy_idle()` wirft bei ausgeschaltetem ComfyUI ComfyDown. Der Worker schläft dann 3 s und macht `continue`, ohne den Auftrag je herauszunehmen.
- **Auslöser:** ComfyUI ist aus (es wird laut Meldung über das Desktop-Symbol gestartet). Der Nutzer startet einen Code-Auftrag (nur Ollama), Vocals, Musik oder ein Schnittmuster → bleibt für immer „queued“. Ein normaler Bildauftrag bleibt ebenfalls ohne Fehlermeldung auf Platz 1 stehen, statt mit „ComfyUI läuft nicht“ (:4029) zu scheitern.
- **Behebung:** Bei `job.get("run")` das Warten auf ComfyUI überspringen, oder ComfyDown hier nur für ComfyUI-Aufträge als „warten“ werten. Für ComfyUI-Aufträge nach einer Frist render_failed setzen.
- **Sicherheit:** sicher

## 3. Probebild für neue Auto-Modelle läuft an der Warteschlange vorbei
- **Schwere:** mittel
- **Ort:** comfy-bruecke.py:3025-3045 (auto_test_pending), :2992-3003 (auto_test)
- **Fehler:** Der Hintergrund-Thread prüft nur, ob ComfyUIs eigene Queue leer ist, nicht `render_running`/`render_lock`. Dann ruft er `free_ollama_vram()` auf und schickt einen ComfyUI-Prompt ab.
- **Auslöser:** Der Nutzer legt eine neue .safetensors in KI-Modelle/Bild, während der Worker einen „run“-Auftrag rechnet: Code mit einem 19-GB-Ollama-Modell, ChatGarment mit 13 GB oder Vocals. ComfyUI ist leer, also startet das Probebild. Es entlädt das gerade benutzte Sprachmodell bzw. lädt ein Bild-/Videomodell zusätzlich auf die 16-GB-Karte. Folge: OOM, der laufende Auftrag scheitert („Grafikspeicher dreimal vollgelaufen“) oder das neue Modell wird dauerhaft mit Status „fehler“ abgelehnt.
- **Behebung:** Den Test als `run`-Job in `render_queue` einreihen, statt ihn direkt abzuschicken. Mindestens aber nur testen, wenn `render_running["id"] is None` und `render_queue` leer ist (unter render_lock geprüft).
- **Sicherheit:** sicher (Race), Auswirkung wahrscheinlich

## 4. Abbrechen während des Speicher-Freiräumens wird ignoriert
- **Schwere:** mittel
- **Ort:** comfy-bruecke.py:3986-4006 mit cancel() :4125-4127
- **Fehler:** `canceled` wird nur direkt nach dem Bauen geprüft. Danach folgen `/free`, `free_ollama_vram()` (bis ca. 15 s Warten plus Entlade-Aufrufe) und `/prompt`. In diesem Fenster ist `render_ids` noch leer, also kehrt cancel() sofort zurück, und der Worker schickt den Auftrag trotzdem ab.
- **Auslöser:** Der Nutzer klickt „Abbrechen“ in den ersten Sekunden nach dem Start eines 720p-Videos (Ollama war geladen) → das Video rechnet trotzdem minutenlang, alle anderen Aufträge warten. status_of meldet es danach sogar als „completed“.
- **Behebung:** Unter render_lock direkt vor dem `/prompt` und direkt nach dem Setzen von `render_ids` noch einmal `job["id"] in canceled` prüfen. Ist der Auftrag schon abgeschickt, sofort `/queue delete` bzw. `/interrupt` senden.
- **Sicherheit:** sicher

## 5. Start-/Endframe-Kette mit „auto“: jedes Teilstück hat ein eigenes Format, ffmpeg scheitert am Ende
- **Schwere:** mittel
- **Ort:** comfy-bruecke.py:244-253 (wan_keyframes_workflow), :327 (run_keyframes), :355-366 (concat)
- **Fehler:** Bei `aspect_ratio` „auto“ bestimmt jeder Aufruf das Format neu aus seinem ersten Bild, also `frames[i]` je Teilstück. Ist Bild 1 quer und Bild 2 hoch, liefert Teil 1 832×480 und Teil 2 480×832. Der `concat`-Filter braucht aber gleiche Größen.
- **Auslöser:** Drei Keyframes gemischter Ausrichtung mit „auto“ → alle Teilstücke werden gerechnet (mehrere GPU-Minuten), dann „ffmpeg konnte die Abschnitte nicht zusammenfügen“, und der Auftrag ist verloren. Die Teilvideos bleiben verwaist in output/studio liegen.
- **Behebung:** Das Format einmal in run_keyframes bzw. enqueue_keyframes aus `frames[0]` bestimmen und als festes `aspect_ratio` in jeden Teil-Body schreiben.
- **Sicherheit:** sicher

## 6. sync_results löscht vom Nutzer bearbeitete Dateien unter Ergebnisse endgültig
- **Schwere:** mittel
- **Ort:** comfy-bruecke.py:2534-2540 und :2529-2531
- **Fehler:** Ob eine Datei der Brücke gehört, wird nur am Pfad im Manifest erkannt, nicht am Inode. Ist sie nicht mehr dieselbe Datei wie die Quelle, folgt ein `os.remove(path)`, also endgültig gelöscht, nicht in den Papierkorb.
- **Auslöser:** Der Nutzer öffnet Ergebnisse/KI-Bilder/„X 7K3.png“ in GIMP oder Krita und speichert darüber. Diese Programme schreiben eine neue Datei und benennen sie um, also entsteht ein neuer Inode. Beim nächsten `change_state` (jede Aktion im Studio) ist `samefile` falsch, die bearbeitete Datei wird gelöscht und durch das Original ersetzt. Dasselbe passiert, wenn das Ergebnis danach gelöscht oder umbenannt wird (:2529).
- **Behebung:** Vor dem Entfernen prüfen, ob `os.stat(path).st_nlink > 1` ist bzw. ob sie dieselbe Datei wie eine bekannte Quelle ist. Eine fremde oder geänderte Datei in den Papierkorb legen (`to_trash`) oder liegen lassen und den Link unter neuem Namen anlegen.
- **Sicherheit:** wahrscheinlich

## 7. Veralteter Studio-Tab setzt fertige Ergebnisse auf „running“ oder „failed“ zurück
- **Schwere:** mittel
- **Ort:** comfy-bruecke.py:2174-2178, :2183
- **Fehler:** Für schon fertige Runs übernimmt change_state `urls`, `modelLabel` und `titel` von der Brücke. `status` und `error` kommen aber aus der eingehenden Kopie. Das Studio schickt bei jeder Änderung alle bis zu 400 Runs (studio/lib/studio/history.ts:49-50).
- **Auslöser:** Tab B wurde geöffnet, während Run R lief. Tab A bekommt R fertig. Tab B startet etwas Neues und schickt seine alte Liste mit R als „running“. In studio-daten.json steht R danach wieder als „running“, und sync_results nimmt seine Datei aus Ergebnisse/. Pollt B danach nach einem ComfyUI-Neustart, wird R mit „ComfyUI kennt diesen Auftrag nicht“ dauerhaft „failed“, obwohl die Datei existiert.
- **Behebung:** Für ids in `known` auch `status` auf „completed“ halten und `error` verwerfen. Am einfachsten wird der gespeicherte fertige Eintrag nur um neutrale Felder (Projekt, aspect …) ergänzt.
- **Sicherheit:** wahrscheinlich

## 8. Erweitern-Auftrag bleibt bei unerwarteten Fehlern für immer „in_progress“
- **Schwere:** niedrig
- **Ort:** comfy-bruecke.py:4401 (run_extend)
- **Fehler:** Abgefangen werden nur `ValueError`, `OSError` und `ComfyDown`. Jede andere Exception landet im generischen Handler des Workers (`render_failed`). `extend_status` liest aber nur `extend_jobs`, und dort bleibt „in_progress“ stehen.
- **Auslöser:** Das Bild wird im Studio gelöscht (delete_upload), während der Erweitern-Auftrag wartet. Dann gibt `url_to_path` None zurück, `Image.open(None)` wirft AttributeError, und das Studio zeigt endlos „malt die Ränder weiter“. Die Datei `padded` bleibt außerdem im Arbeitsmaterial liegen.
- **Behebung:** `except Exception` verwenden (wie run_keyframes und run_pattern), zu Beginn `path` auf None prüfen und `padded` in `finally` entfernen.
- **Sicherheit:** sicher

## 9. Abgebrochene, noch wartende Bilderkette meldet ewig „queued, Platz 1“
- **Schwere:** niedrig
- **Ort:** comfy-bruecke.py:4118-4124 (cancel) mit :375-382 (chain_status)
- **Fehler:** cancel() nimmt den Auftrag aus `render_queue`, setzt aber `chain_jobs[id]["status"]` nicht. chain_status findet ihn nicht mehr in der Queue und gibt `(None or 0) + 1`, also Position 1 zurück.
- **Auslöser:** Eine Start-/Endframe-Kette wird abgebrochen, solange sie noch wartet → `/requests/<id>/status` liefert dauerhaft „queued“ statt „canceled“.
- **Behebung:** In cancel() (oder in chain_status, wenn `request_id in canceled`) den Status auf „canceled“ setzen.
- **Sicherheit:** sicher (Code). Ob es sichtbar wird, hängt davon ab, ob das Studio nach dem Abbrechen weiter pollt.

## 10. SDXL-Auto-Modelle scheitern ohne SDXL-Basis-Checkpoint
- **Schwere:** niedrig
- **Ort:** comfy-bruecke.py:155
- **Fehler:** Geprüft wird die feste Datei `SDXL_CHECKPOINT` statt `ckpt` (`model_file`). `ckpt` hat require_files in :151 schon geprüft.
- **Auslöser:** Der Nutzer legt einen SDXL-Finetune in KI-Modelle/Bild, sd_xl_base_1.0 ist nicht installiert. Dann wirft auto_test „Das SDXL-Modell fehlt noch“, und das Modell bekommt dauerhaft Status „fehler“, obwohl es laufen würde.
- **Behebung:** Zeilen 155-156 entfernen oder `ckpt` prüfen lassen.
- **Sicherheit:** sicher

## 11. Stoff-Steckbrief und Anprobe scheitern, wenn ComfyUI aus ist
- **Schwere:** niedrig
- **Ort:** comfy-bruecke.py:3699 (fabric_profile), :3769 (tryon_instruction)
- **Fehler:** `comfy_idle()` wirft ComfyDown, wenn ComfyUI nicht läuft. guarded meldet dann 503 „ComfyUI läuft nicht“, obwohl nur Ollama gebraucht wird.
- **Auslöser:** ComfyUI ist aus, der Nutzer klickt in der Fashion-Werkstatt auf „Stoff-Steckbrief“ → Fehler statt Ergebnis.
- **Behebung:** Den Aufruf in `try: … except ComfyDown: pass` einpacken (ist ComfyUI aus, ist auch kein Speicher freizugeben).
- **Sicherheit:** sicher

## 12. Wiederholung beim Bearbeiten: ein paralleler Status-Abruf liefert „completed“ mit schon gelöschten Dateien
- **Schwere:** niedrig
- **Ort:** comfy-bruecke.py:4094-4099 mit retry_edit :3892-3895
- **Fehler:** `request_id not in edit_retries` und `failed_edit` laufen außerhalb des Locks. retry_edit löscht die Ergebnisdateien, bevor `edit_retries[request_id]` gesetzt ist. Ein zweiter Abruf in diesem Fenster öffnet die gelöschte Datei, bekommt OSError, wertet das als „nicht missraten“ und meldet „completed“ mit toten URLs.
- **Auslöser:** Zwei Tabs (oder schnelle Wiederholungen) pollen dasselbe missratene Bearbeiten-Ergebnis gleichzeitig. Das Studio zeigt ein Ergebnis, dessen Datei nicht mehr existiert. Die Wiederholung läuft außerdem an der Warteschlange vorbei, ohne `/free` davor.
- **Behebung:** Prüfen und Wiederholen komplett unter `edit_retries_lock` machen und nach einem negativen `failed_edit` unter dem Lock erneut auf `edit_retries` prüfen. Die Wiederholung besser als Job in `render_queue` einreihen.
- **Sicherheit:** wahrscheinlich
