# Review Fashion-Werkstatt & 3D – Funde

Geprüft: studio/components/studio/fashion-workshop.tsx, studio/lib/studio/fashion-flow.ts,
studio/components/studio/threed-workspace.tsx (dazu use-runs.ts, layouts/studio.tsx, generation/actions.ts).
Die neue Stoff-Rücksetzung in patchBlock (Fotowechsel → stoffe der 3D-Bausteine weg) ist wie gewollt umgesetzt; kein Fehler darin.

## 1. Das X in der Seitenleiste bricht Studio-Jobs der Werkstatt nie ab
- Schwere: hoch
- Ort: studio/components/studio/fashion-workshop.tsx:731 (`stop: halt`) und :937 (`cancel(job.current)`), Ursache in studio/lib/studio/use-runs.ts:199-202
- Fehler: `run()` legt beim Start das `halt` aus dem damaligen Render in `useWorkshopRun` ab. Dieses `halt` hält das damalige `cancel` aus useRuns fest, und das sucht in der damaligen `records`-Liste, in der die erst während des Ablaufs eingereichten Jobs fehlen. Deshalb endet `cancel` ohne Wirkung (`!record → return`).
- Auslöser: „Webshop → Anprobe“ starten → bei „Video“ (Wan 2.2, mehrere Minuten) in der Seitenleiste auf das X der Fashion-Werkstatt klicken → der Ablauf meldet „angehalten“, aber der Video-Job rechnet in der Brücke weiter und belegt die Grafikkarte. Das verstößt gegen AGENTS.md („Cancel reaches the platform“). Der Knopf „Anhalten“ in der Werkstatt selbst ist nicht betroffen, er nutzt das aktuelle `halt`.
- Behebung: `stop` als stabile Funktion ablegen, die über Refs arbeitet (z. B. `haltRef.current()`, oder `cancelRef` mit dem jeweils aktuellen `cancel`). Alternativ in `generate` die RunRecord-`requestId` merken und direkt `cancelGeneration` aufrufen.
- Sicherheit: sicher

## 2. „Anhalten“ kurz vor dem Job-Start: Der Job startet trotzdem und wird nie abgebrochen
- Schwere: hoch
- Ort: fashion-workshop.tsx:534-549 (Anprobe: `tryOnText`, dann `tool`), :495-507 (`submit`, dann erst `job.current`), :393-398 und :428-431 (`startPattern`/`startGarment3d`, dann erst die Job-Refs)
- Fehler: `halt` bricht nur Jobs ab, deren ID schon in `job`/`patternJob`/`garmentJob` steht. Ein Job, der während oder nach dem Halt-Klick gestartet wird, läuft weiter: `perform` prüft `stop.current` nicht vor dem Start, und `waitFor` oder die Poll-Schleife wirft nur „Angehalten“, ohne abzubrechen.
- Auslöser: In „Anprobe“ steht „Gemma schaut sich beide Bilder an“ → „Anhalten“ klicken → `tryOnText` kommt zurück, `tool("bearbeiten")` reicht den Bildjob trotzdem ein, `waitFor` wirft sofort, der Job rechnet ungestoppt zu Ende. Genauso beim Schnittmuster: „Anhalten“, während `startPattern` noch läuft → ChatGarment läuft weiter, und ComfyUI/Ollama bleiben pausiert.
- Behebung: Nach jedem `await` vor einem Start `if (stop.current) throw …` prüfen. Direkt nach dem Start gilt: Ist `stop.current` schon gesetzt, die neue ID sofort abbrechen (`cancel`/`cancelPattern`/`cancelGarment3d`).
- Sicherheit: sicher

## 3. „Anhalten“ während Stoff-Steckbrief, Mappe oder Gemma-Anweisung zeigt minutenlang keine Wirkung
- Schwere: mittel
- Ort: fashion-workshop.tsx:683 (`describeFabric`), :651 (`makeFolder`), :537 (`tryOnText`), Halt-Logik :935-942
- Fehler: Für diese Brückenaufrufe gibt es weder eine Abbruch-Möglichkeit noch ein Abort-Signal. `halt` setzt nur `stop.current`. Der Baustein bleibt auf „läuft …“, und der Knopf heißt weiter „Anhalten“, bis Gemma fertig ist (Schätzwert 120 s). Weil Next die Server Actions nacheinander abarbeitet, warten in dieser Zeit wahrscheinlich auch andere Server-Action-Aufrufe der Oberfläche.
- Auslöser: „Foto → Schneiderei“ starten → während „Stoff-Steckbrief“ läuft, „Anhalten“ klicken → bis zu ca. 2 Minuten passiert sichtbar nichts. Der Nutzer klickt erneut oder lädt neu, wodurch der Gemma-Aufruf verwaist.
- Behebung: Den Baustein bei `stop.current` sofort als „paused“ markieren und den laufenden Aufruf verwerfen (z. B. `Promise.race` mit einem Stop-Promise). Besser zusätzlich in der Brücke einen Abbruch-Endpunkt für fabric und try-on anbieten.
- Sicherheit: sicher (Hängen), wahrscheinlich (Server-Action-Stau)

## 4. Nach „Nur diesen Schritt ausführen“ und Anhalten startet „Fortsetzen“ den ganzen Ablauf
- Schwere: mittel
- Ort: fashion-workshop.tsx:291-292 (`paused` auch aus Baustein-Status abgeleitet), :895 (`setPaused` nur ohne `only`), :1675 (`run(undefined, true)`)
- Fehler: Ein angehaltener Einzelschritt bekommt den Status „paused“. Daraus leitet die Oberfläche „Fortsetzen“ ab, und das startet den Ablauf mit `resume = true` vollständig: alle noch nicht fertigen Bausteine laufen.
- Auslöser: Bei „Schnittmuster“ auf ▶ (nur diesen Schritt) klicken → „Anhalten“ → es erscheint „Fortsetzen“ → klicken → Herauslösen, Steckbrief, Schnittmuster, 3D (3–5 min je Teil) und Mappe starten, obwohl nur ein Schritt gewollt war.
- Behebung: Merken, ob der Lauf ein Einzelschritt war (z. B. `pausedOnly: blockId`), und „Fortsetzen“ dann als `run(blockId)` ausführen. Alternativ bei Einzelschritten nicht „paused“, sondern „idle“ mit Hinweis setzen.
- Sicherheit: sicher

## 5. Foto oder Text während einer Pause geändert: „Fortsetzen“ mischt alte und neue Ergebnisse
- Schwere: mittel
- Ort: fashion-workshop.tsx:740 (`resume && status === "done"` → überspringen), :2091-2097 (Fotowechsel setzt nur das Eingabe-Modul auf idle), studio/lib/studio/fashion-flow.ts:627-649
- Fehler: Beim Fortsetzen werden fertige Bausteine nie neu berechnet. Ein Wechsel des Fotos (oder des Szenen-/Video-Prompts) in der Pause entwertet die nachgelagerten „fertig“-Ergebnisse nicht. Nur die Stoffwahl der 3D-Bausteine wird zurückgesetzt.
- Auslöser: „Foto → Schneiderei“ starten → nach Herauslösen und Steckbrief beim Schnittmuster „Anhalten“ → anderes Foto einsetzen (die Bildauswahl ist in der Pause aktiv) → „Fortsetzen“ → das Schnittmuster entsteht vom neuen Foto, Fashion-Sheet und Steckbrief stammen vom alten. Die Schneider-Mappe beschreibt zwei verschiedene Outfits.
- Behebung: Bei Änderungen an `image` oder `prompt` alle nachgelagerten Bausteine (über die Links erreichbar) auf idle setzen und ihr `result` löschen, am besten in derselben patchBlock-Logik wie die Stoff-Rücksetzung.
- Sicherheit: sicher

## 6. Fehlgeschlagene Status-Abfrage oder Neuladen: Brücken-Jobs verwaisen
- Schwere: mittel
- Ort: fashion-workshop.tsx:402 und :434 (ein Fehler in `loadPatternStatus`/`loadGarment3dStatus` beendet den Schritt), `finally` :417-419/:450-452, fashion-flow.ts:672-681 (merge setzt „running“ auf idle); threed-workspace.tsx:382-385
- Fehler: Ein einzelner Poll-Fehler (Brücke kurz ausgelastet oder neu gestartet) macht den Baustein rot, bricht den Job aber nicht ab und vergisst seine ID. Nach einem Neuladen setzt `merge` den Baustein auf idle, der Job läuft weiter. In beiden Fällen gibt es keinen Abbrechen-Weg mehr, und ein Neustart reiht einen zweiten Job ein.
- Auslöser: 3D-Kleidung läuft (Minuten) → Seite neu laden → der Baustein steht auf „idle“, und „Ablauf starten“ startet Schnittmuster und Simulation erneut, während die alten Jobs CPU und GPU noch belegen. Ebenso in „Bild zu 3D“: Ein Netzfehler beim Poll setzt `job` auf null, TRELLIS rechnet weiter, „Abbrechen“ ist verschwunden.
- Behebung: Poll-Fehler einige Male wiederholen, statt sofort abzubrechen. Beim endgültigen Scheitern den Job abbrechen. Job-IDs mit dem Baustein persistieren (z. B. `block.jobId`), damit nach dem Neuladen weiter abgefragt oder abgebrochen werden kann.
- Sicherheit: wahrscheinlich

## 7. 3D „Bild zu 3D“/„Bewegung“: Ein Wechsel des Werkzeugs oder der Ansicht verliert den laufenden Job
- Schwere: mittel
- Ort: studio/components/studio/threed-workspace.tsx:297-303 (`<MakeThreeD key={tool}>`), :340 (`job` nur als lokaler State), :366-388; dasselbe für `uvJobs` :424
- Fehler: Der laufende Job lebt nur im Komponenten-State. Wechsel auf ein anderes Werkzeug oder Verlassen der 3D-Ansicht hängt die Komponente aus. Beim Zurückkommen fehlen Fortschritt und „Abbrechen“, und es gibt keine Abfrage laufender Jobs beim Einhängen.
- Auslöser: „3D-Objekt bauen“ klicken → auf „Bewegung aus Video“ und zurück auf „Bild zu 3D“ wechseln → der Fortschritt ist weg, „Abbrechen“ fehlt, „3D-Objekt bauen“ ist wieder aktiv. Ein zweiter Klick reiht einen weiteren TRELLIS-Job ein. Das Ergebnis taucht erst nach erneutem Einhängen auf.
- Behebung: Den laufenden Job (und die UV-Jobs) in einem kleinen zustand-Store außerhalb der Komponente halten, wie bei Vocals und Musik (`useVocalsJob`/`resumeVocals`). Oder beim Einhängen laufende Jobs von der Brücke abfragen.
- Sicherheit: sicher

## 8. Strg+Z bei offener Verbindungslinie lässt die Werkstatt abstürzen
- Schwere: mittel
- Ort: fashion-workshop.tsx:1011-1021 (globales Strg+Z ruft `undo()`), :1548 (`outPoint(byId.get(linking.from)!)`)
- Fehler: Nimmt Rückgängig den Baustein weg, von dem gerade eine Linie gezogen wird, ist `byId.get(linking.from)` undefined. `outPoint` greift dann auf `undefined.x` zu, und der Render bricht mit einem TypeError ab.
- Auslöser: Baustein aus der Liste anklicken (wird hinzugefügt) → auf seinen Ausgangspunkt klicken (die Linie folgt der Maus) → Strg+Z → der Baustein wird entfernt, die Werkstatt crasht (weißer Bereich bzw. Fehlerseite).
- Behebung: In `undo` (und `removeBlock`) `setLinking(null)` aufrufen und beim Zeichnen absichern (`const from = byId.get(linking.from); if (!from) …`).
- Sicherheit: sicher

## 9. Einzelschritt „Schneider-Mappe“ übernimmt Ergebnisse ausgeschalteter Bausteine
- Schwere: niedrig
- Ort: fashion-workshop.tsx:657-658 (`sources.schnitt?.result?.pattern`, `sources.drei_d?.result?.kleidung3d`), :1990-1992 (Ausschalten behält `result`)
- Fehler: `valueOf` beachtet `off`, aber die Mappe liest Schnitt und 3D direkt aus `sources[…].result`. Ausschalten setzt nur Status und Fehler zurück, das alte Ergebnis bleibt.
- Auslöser: Ablauf mit eingeschalteter 3D-Kleidung durchlaufen lassen → 3D-Kleidung ausschalten → bei „Schneider-Mappe“ ▶ „Nur diesen Schritt ausführen“ → die PDF enthält die 3D-Kleidung trotzdem (beim Schnittmuster genauso).
- Behebung: In `perform` für die Mappe `sources.x?.off` prüfen (oder `sources` beim Aufbau für ausgeschaltete Bausteine auf undefined setzen). Alternativ beim Ausschalten auch `result` löschen.
- Sicherheit: sicher

## 10. 3D: Doppelklick auf „3D-Objekt bauen“ startet zwei Jobs, einer ist danach nicht abbrechbar
- Schwere: niedrig
- Ort: threed-workspace.tsx:390-406 (`running` wird erst nach der Antwort von `startThreeD` wahr), :748-752
- Fehler: Zwischen Klick und Antwort ist der Knopf nicht gesperrt. Ein zweiter Klick startet einen zweiten Job, `setJob` überschreibt die erste ID, und „Abbrechen“ trifft nur den zweiten.
- Auslöser: Bild wählen → „3D-Objekt bauen“ schnell doppelt klicken → zwei TRELLIS-Läufe in der Warteschlange, „Abbrechen“ stoppt nur einen, der andere rechnet ungesehen weiter.
- Behebung: Vor dem Aufruf einen `starting`-State setzen (oder `setJob({ id: "" })`), der den Knopf sperrt und `start()` früh verlässt.
- Sicherheit: sicher
