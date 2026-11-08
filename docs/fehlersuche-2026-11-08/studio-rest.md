# Code-Review studio (ohne Fashion-Werkstatt und 3D)

Nur gelesen, nichts geändert. Jeder Fund ist gegen den Code geprüft (Frontend und, wo nötig, comfy-bruecke.py).

## 1. Ein einziger Fehlschlag beim Status-Abruf beendet jede laufende Generierung endgültig
- **Schwere:** hoch
- **Ort:** studio/generation/poll.ts:93 (mit studio/generation/actions.ts:100-110 und studio/lib/studio/use-runs.ts:66-72, 102)
- **Fehler:** `getGenerationStatuses` fängt Fehler je Auftrag ab und liefert `{error}` zurück. `deliver()` lehnt den Waiter dann sofort ab, und `MAX_MISSES` greift nie, weil die Server-Action selbst nicht scheitert. Der Auftrag wird „failed“, `saveHistory` schreibt das in die Brücke, und danach fragt niemand mehr nach.
- **Szenario:** Ein Bild oder Video rechnet. Die Brücke wird neu gestartet (Tray, ki-studio-start.sh oder ein Absturz), oder ein Status-Aufruf wirft kurz eine Exception (z. B. `ComfyDown` bei einem Auftrag, der nicht `render_running` ist). In der nächsten 4-s-Runde kommt „fetch failed“ zurück, und alle laufenden Kacheln zeigen „Generation unavailable“. ComfyUI rechnet aber weiter, und das fertige Ergebnis erscheint nie im Verlauf. `sync_results` (comfy-bruecke.py:2461) legt nur „completed“-Läufe unter Ergebnisse ab, also fehlt es auch dort.
- **Behebung:** Fehler je Auftrag genauso wie verpasste Runden zählen (mehrere Runden hintereinander) und erst danach ablehnen. Echte Endzustände der Brücke („failed“ mit Begründung, „kennt diesen Auftrag nicht“) weiter sofort übernehmen.
- **Sicherheit:** sicher

## 2. Lokale Aufträge in der Warteschlange laufen nach 30 Minuten ab Erstellung ab
- **Schwere:** hoch
- **Ort:** studio/lib/studio/use-runs.ts:64 mit studio/generation/poll.ts:9 und 108-110
- **Fehler:** Die Frist ist `createdAt + 30 min`. Lokale Aufträge laufen in der Warteschlange der Brücke aber nacheinander, und Generate bleibt währenddessen frei. Die Wartezeit zählt also mit, und nach Ablauf wird der Auftrag als „failed“ in die Brücke geschrieben.
- **Szenario:** Vier Wan-720p-Videos nacheinander starten (laut Kommentar je „well over 10“ Minuten). Der dritte und vierte Auftrag wechseln nach 30 Minuten auf „timed out waiting for the platform“, obwohl sie noch warten oder rechnen. Das spätere Ergebnis landet weder im Verlauf noch unter Ergebnisse. Dasselbe passiert nach einem Neuladen der Seite mit einem Auftrag, der älter als 30 Minuten ist und noch läuft.
- **Behebung:** Die Frist erst ab „in_progress“ zählen oder bei jeder Antwort „queued“/„in_progress“ verlängern. Ein Ablauf sollte die Kachel nur lokal markieren und nicht als „failed“ in die Brücke schreiben.
- **Sicherheit:** sicher

## 3. Startet das Studio vor der Brücke, wird der Verlauf der ganzen Sitzung nie gespeichert
- **Schwere:** mittel
- **Ort:** studio/lib/studio/use-runs.ts:77-103 und 135-136
- **Fehler:** Scheitert `loadHistory()` einmal, bleibt `loaded` für immer false. Es gibt keinen neuen Versuch. Das Speichern (`if (loaded) saveHistory`) und der 15-s-Abgleich bleiben dauerhaft aus.
- **Szenario:** Den Browser bzw. das Studio öffnen, während die Brücke noch startet oder neu startet. Im Dock steht „Verlauf konnte nicht geladen werden“. Die Brücke ist bald wieder da, man generiert weiter, Bilder entstehen. Nach F5 fehlen alle Läufe dieser Sitzung im Verlauf und in den Projekten, und die Ergebnisse stehen auch nicht unter Ergebnisse.
- **Behebung:** `loadHistory` mit Backoff wiederholen, bis es gelingt, und lokal entstandene Läufe danach zusammenführen, oder Submit bis dahin sperren.
- **Sicherheit:** sicher

## 4. Vocals-Aufträge werden nach einem Neustart der Brücke endlos abgefragt
- **Schwere:** mittel
- **Ort:** studio/lib/studio/vocals-job.ts:135
- **Fehler:** `poll()` schluckt jeden Fehler. Die Brücke meldet einen unbekannten Auftrag mit „Diesen Vocals-Auftrag kennt die Brücke nicht (mehr)“ (comfy-bruecke.py:5670), und das wird nie ausgewertet. music-job.ts:302-305 behandelt diesen Fall dagegen.
- **Szenario:** Unter „Sprache erzeugen“ einen Text sprechen lassen und währenddessen die Brücke neu starten. Der Balken in der Seitenleiste und die wartende Karte bleiben für immer stehen, und alle 1,2 s läuft ein Server-Action-Aufruf, bis man selbst auf X klickt. Dasselbe gilt für „Audio zu Text“.
- **Behebung:** Wie in music-job.ts bei „kennt die Brücke nicht“ `end({...job, status: "failed", fehler})` aufrufen.
- **Sicherheit:** sicher

## 5. Ohne Higgsfield-Schlüssel-Cookie gehen Generate, Uploads und Projekt-Löschen nicht
- **Schwere:** mittel
- **Ort:** studio/generation/actions.ts:165-170 (readCredentials für submitGeneration/deleteGenerationFiles), studio/app/api/upload/route.ts:36-43, studio/layouts/studio.tsx:841, studio/generation/credentials.ts:8
- **Fehler:** Auf diesem PC (kein `KI_STANDORT=kiste`) verlangen Submit, Upload und `deleteGenerationFiles` ein gespeichertes Schlüssel-Cookie. Die Brücke ignoriert den Wert aber. Das Cookie gilt pro Browser und läuft nach 30 Tagen ab.
- **Szenario:** Das Studio in einem zweiten Browser öffnen oder 30 Tage warten. Generate öffnet dann „Connect API key – Paste the API key copied from open.higgsfield.ai“. Ein Upload in Vocals oder Musik scheitert mit „Connect your Higgsfield API key in the sidebar before uploading.“. Projekt löschen bricht mit „Connect your Higgsfield API key“ ab, und das Projekt bleibt bestehen.
- **Behebung:** Für eine lokale `HF_API_BASE_URL` wie in `readStatusCredentials` auf „lokal“ zurückfallen, auch in readCredentials und der Upload-Route. Den Schlüssel-Dialog und die Sperre in handleGenerate nur noch für Cloud-Modelle verwenden.
- **Sicherheit:** sicher

## 6. Eine fertige „Erweiterung generieren“ überschreibt die Medien, die man inzwischen im Dock geändert hat
- **Schwere:** mittel
- **Ort:** studio/components/studio/aspect-fix.tsx:121-129 mit studio/layouts/studio.tsx:1126 ff.
- **Fehler:** Die Abfrageschleife läuft ohne Abbruch weiter, auch wenn die Blase unmountet (der Key wechselt mit dem Seitenverhältnis). Am Ende ruft sie `onReplace` aus dem Render beim Klick auf. Dessen `onMediaAdd` rechnet mit dem damaligen `media`/`model` und setzt `setMedia(next)` absolut.
- **Szenario:** Bei Video Start-/Endbild ein unpassendes Startbild ablegen und „Erweiterung generieren“ klicken. Während es rechnet, ein Endbild oder eine Referenz hinzufügen oder entfernen, oder das Format oder Modell wechseln. Ist die Erweiterung fertig, stellt das Dock den alten Medienstand wieder her: Neu hinzugefügte Bilder verschwinden, entfernte kehren zurück.
- **Behebung:** Die Schleife beim Unmount abbrechen (Ref/AbortController). Das Ersetzen funktional machen (`setMedia(current => …)`), sodass nur das eine Start- oder Endbild getauscht wird.
- **Sicherheit:** wahrscheinlich

## 7. Ein selbst eingebundenes Auto-Modell wird bei jedem Neuladen auf das Standardmodell zurückgesetzt
- **Schwere:** niedrig
- **Ort:** studio/generation/stores/active.ts:49-57
- **Fehler:** `onRehydrateStorage` läuft beim Laden des Moduls, also bevor `loadAutoModels()` die `auto-…`-Modelle in MODELS registriert hat. `getModel` wirft, und der Code speichert dauerhaft das Standardmodell.
- **Szenario:** Eine Modelldatei nach KI-Modelle/Bild legen und das Probebild abwarten (Status „bereit“). Dann das Auto-Modell im Dock wählen und F5 drücken. Gewählt ist wieder das erste Video-Modell, nicht das Auto-Modell.
- **Behebung:** Unbekannte `auto-`-IDs beim Rehydrieren behalten und erst nach der ersten Antwort von `loadAutoModels` prüfen bzw. zurückfallen.
- **Sicherheit:** sicher (sobald es Auto-Modelle gibt; auto-modelle.json ist im Moment leer)

## 8. Der Umbenennen-Dialog ist beim zweiten Öffnen leer
- **Schwere:** niedrig
- **Ort:** studio/components/studio/project-dialogs.tsx:46 und 55
- **Fehler:** `NameDialog` bleibt gemountet, `useState(initial)` liest den Namen nur einmal ein, und nach dem Absenden setzt `setName("")` das Feld leer.
- **Szenario:** In der Seitenleiste ⋯ → Rename → absenden. Danach erneut ⋯ → Rename: Das Feld ist leer statt mit dem aktuellen Namen gefüllt. Wird ein Projekt in einem anderen Browser umbenannt, zeigt der Dialog weiter den alten Namen.
- **Behebung:** Das Feld beim Öffnen (`open` wechselt auf true) auf `initial` setzen und beim Umbenennen nicht leeren.
- **Sicherheit:** sicher

## 9. Musik zeigt einen alten Fehler bei jedem Zurückkehren wieder an
- **Schwere:** niedrig
- **Ort:** studio/components/studio/music-workspace.tsx:225-233
- **Fehler:** `seen` startet bei jedem Mount mit 0. `useMusicJob.ended` steht aber modulweit, also wird das zuletzt beendete Ereignis bei jedem Betreten von Musik erneut verarbeitet.
- **Szenario:** Ein Song schlägt fehl, und der Fehler wird angezeigt. Man wechselt zu Bild und wieder zurück zu Musik: Dieselbe Fehlermeldung erscheint erneut, auch Stunden später. Vocals hat das Problem nicht, dort wird `subscribe` benutzt.
- **Behebung:** `seen` mit `useMusicJob.getState().ended?.count ?? 0` vorbelegen oder wie bei Vocals `subscribe` verwenden.
- **Sicherheit:** sicher

## 10. Wird eine Generierung über das X in der Seitenleiste gestoppt, löscht das den Lauf auch, wenn der Abbruch scheitert
- **Schwere:** niedrig
- **Ort:** studio/layouts/studio.tsx:1062 (mit studio/lib/studio/use-runs.ts:201-212)
- **Fehler:** `runs.cancel` fängt jeden Fehler selbst ab und wird immer erfüllt. Danach läuft `runs.remove`, das den Lauf in der Brücke als gelöscht markiert (`deletedRuns`), obwohl der Auftrag weiterläuft.
- **Szenario:** Das X am laufenden Bereich in der Seitenleiste klicken, während die Brücke den Abbruch ablehnt (z. B. eine Exception im Cancel-Handler). Die Kachel verschwindet, ComfyUI rechnet weiter, und das Ergebnis kann wegen `deletedRuns` nie mehr im Verlauf erscheinen.
- **Behebung:** `cancel` soll einen Erfolg oder Misserfolg zurückgeben (oder werfen), und `remove` läuft nur nach erfolgreichem Abbruch.
- **Sicherheit:** wahrscheinlich

## 11. Startseite: englische Werbezeile der Vorlage und Platzhalterbilder
- **Schwere:** niedrig
- **Ort:** studio/layouts/studio.tsx:535 (Standardwert `headline`, app/page.tsx übergibt nichts) und 146-150 (`HERO_FALLBACKS` = /presets/placeholder-1..3.svg), dazu studio/app/layout.tsx:29
- **Fehler:** Die Startseite zeigt als H1 „TURN ANY IDEA INTO IMAGES AND VIDEO“. Solange es weniger als drei fertige Bilder gibt, zeigt die Hero-Komposition (auch der leere Feed) die Farbverlauf-Platzhalter der Vorlage. Die Meta-Beschreibung lautet „…with Higgsfield models“.
- **Szenario:** Studio öffnen → Home. Mit leerem Verlauf (oder nach dem Löschen bis auf weniger als drei Bilder) erscheinen Platzhalter-SVGs und die englische Zeile.
- **Behebung:** Eine deutsche Überschrift übergeben und eigene Beispielbilder unter public/ verwenden. Danach public/presets/placeholder-*.svg löschen; template-picker.tsx wird nirgends importiert und kann mit weg.
- **Sicherheit:** sicher

## 12. Weitere englische Reste der Vorlage in sichtbaren Texten und Fehlermeldungen
- **Schwere:** niedrig
- **Ort:**
  - studio/components/studio/sidebar.tsx:585 und 598 („Connect API key“ / „API key saved“, Schlüssel-Zeile mit rotem Punkt)
  - studio/components/studio/key-dialog.tsx:77-128
  - studio/components/studio/generation-card.tsx:150 („Generation unavailable“)
  - studio/lib/studio/use-runs.ts:207 und 268-272 („Canceled“, „Blocked by the content filter“, „The generation did not produce media“)
  - studio/generation/poll.ts:110 („timed out waiting for the platform“)
  - studio/layouts/studio.tsx:462-466 und 1557 („All Generations“, „No generations yet“, „Describe an idea below…“)
  - studio/components/studio/project-dialogs.tsx („New project“, „Rename“, „Delete“, „Cancel“, „Project name“)
  - sidebar.tsx:575 („No projects yet.“)
- **Fehler:** In der sonst deutschen lokalen Oberfläche stehen englische Higgsfield-Texte. Unten in der Seitenleiste wirbt eine Schlüssel-Zeile mit rotem Punkt für einen Cloud-Schlüssel, den die Brücke gar nicht braucht.
- **Szenario:** Eine Generierung abbrechen oder fehlschlagen lassen: Die Kachel zeigt „Generation unavailable / Canceled“. Die Ansicht „Alle“ ist leer: englischer Leerzustand. Projekt ⋯: englisches Menü.
- **Behebung:** Die Texte eindeutschen. Die Schlüssel-Zeile und den KeyDialog nur zeigen, wenn Cloud-Modelle eingeblendet sind (`NEXT_PUBLIC_CLOUD_MODELLE=1`).
- **Sicherheit:** sicher
