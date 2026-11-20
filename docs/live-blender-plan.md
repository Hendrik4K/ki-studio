# Plan: echter Live-Blender (Licht-Studio)

Stand 19.11.2026, Licht-Studio-Chat. Noch nichts davon ist gebaut.

## Wo die Zeit heute hingeht

Gemessen an den Protokollen in `ComfyUI/output/studio/blendermodell/`, DAZ-Figur „Eight HD“:

| Schritt | Zeit |
|---|---|
| Warten in der Warteschlange | 0 s bis mehrere Minuten (wenn die Grafikkarte belegt ist) |
| Blender starten, Figur öffnen, DAZ-Pose setzen, Belichtung messen | etwa 16 s |
| Das eine Bild rendern | etwa 10 s (egal ob 384 px oder 1408 px) |
| **Zusammen pro Änderung** | **etwa 28 s** |

Bei jeder Änderung startet Blender ganz neu. Das ist der größte Teil der Wartezeit.

## Messung 19.11.2026, 22:37 (über die Warteschlange)

Ein Blender, fünf gleiche Bilder hintereinander (Führungslicht, Gesicht, 320 × 256, EEVEE):

| Figur | erstes Bild | jedes weitere Bild |
|---|---|---|
| Eight HD (108 MB) | 21,7 s | **7,4 s** |
| Eight ohne HD (18 MB) | 17,9 s | **4,6 s** |

Was das heißt:
- Blender offen lassen spart den Start (etwa 14 s). Aber jedes Bild kostet trotzdem noch 4 bis 7 Sekunden.
- Der Grund: Jeder Render-Befehl schickt die ganze Szene neu an die Grafikkarte, mit allen Millionen Punkten der Figur. Die Pixelzahl spielt kaum eine Rolle.
- Die Figur ohne HD ist etwa 40 % schneller.
- Deshalb wird der Plan geändert (siehe „Wie es wirklich schnell wird“).

## Wie es wirklich schnell wird

- **Cycles mit „Persistent Data“:** Diese Blender-Einstellung behält die Szene zwischen zwei Bildern auf der Grafikkarte. Dann wird nur noch geschickt, was sich geändert hat, also die Lampen.
- Dazu wenige Samples (8 bis 16) mit Entrauschen. Das sieht ordentlich aus und nicht billig.
- EEVEE kann das nicht.
- Zusätzlich die **Figur ohne HD** für die Live-Ansicht. Für die echten Lichtstufen bleibt HD.
- Erwartung: nach dem ersten Bild etwa 1 bis 2 Sekunden pro Änderung. Das wird in Schritt 1 gemessen, bevor das Studio umgebaut wird.

## Die Idee: Blender bleibt offen

Solange der Live-Blender-Schalter an ist, läuft **ein** Blender im Hintergrund weiter. Die Figur ist darin schon geladen.

1. Eine Änderung an einer Lampe schickt nur die neuen Zahlen an diesen Blender.
2. Blender verschiebt die vorhandenen Lampen, statt sie neu anzulegen.
3. Blender rendert ein Bild und meldet den Dateinamen zurück.

Erwartung: das erste Bild wie heute (etwa 26 s), danach **einige Sekunden pro Änderung** statt 28. Wie viele genau, misst Schritt 1.

## Regeln, die dabei gelten

- **Grafikkarte nur über die Warteschlange.** Die Live-Sitzung ist selbst ein Auftrag in der Warteschlange der Brücke.
- **Sie gibt die Karte frei:**
  - sobald ein anderer Auftrag wartet (nach dem aktuellen Bild),
  - nach 60 Sekunden ohne Änderung,
  - sobald der Schalter aus ist oder die Seite zu ist.

  Danach beendet sich Blender, und der Speicher ist wieder frei.
- **Vorher macht die Sitzung Platz:** Bevor sie startet, lädt sie ComfyUI aus (`free_comfy_vram`). Sonst ist die Karte voll wie beim Fehlschlag um 22:17.
- Auf kiste läuft nichts davon.

## Schritte

1. **Messen mit Cycles „Persistent Data“** (gemessen ist bisher nur EEVEE, siehe oben):
   - `live_licht.py` zuerst als Mess-Skript bauen.
   - Damit 5 Bilder mit verschobener Führungslampe rendern, einmal mit und einmal ohne HD.
   - Das geht nur über die Warteschlange, also braucht die Brücke dafür schon den neuen Auftrag aus Schritt 3.
2. **Blender-Skript `blender/live_licht.py`**:
   - Es lädt Figur, Pose und Belichtung einmal.
   - Dann liest es Aufträge Zeile für Zeile (Lampen, Stufe, Ansicht, Größe, Qualität), rendert und meldet `BILD <pfad>`.
   - Die Lampen werden bewegt statt neu gebaut, die Kamera bleibt stehen.
   - Für Live: Cycles auf der Grafikkarte mit Persistent Data, 8 bis 16 Samples und Entrauschen. Die Figur ohne HD, wenn es sie gibt.
3. **Brücke**:
   - Neue Endpunkte für die Live-Sitzung: starten, Auftrag schicken, Bild holen, beenden.
   - Die Sitzung läuft als `run`-Auftrag im `render_worker`, damit die Warteschlange gilt.
   - Zeitlimit und Freigabe wie oben.
   - Das ist Arbeit an `comfy-bruecke.py`. Neustart macht der Hauptchat.
4. **Studio** (`licht-panel.tsx`):
   - Der Schalter startet die Sitzung, jede Änderung schickt nur noch einen Auftrag.
   - Ein kleiner Punkt zeigt, ob Blender bereit ist.
   - Fällt die Sitzung weg (anderer Auftrag), geht es beim nächsten Regler von vorne los.
5. **Prüfen und Bericht.** Erst ein Test mit der Professorin (schnell), dann mit der DAZ-Figur.

## Stand 19.11.2026, 22:50

Schritt 1 bis 4 sind gebaut. Es fehlen noch der Neustart der Brücke durch den Hauptchat und die Messung auf der Grafikkarte.

- `blender/modell_aufnahmen.py`: Befehl `live` (live_sitzung). Auf der CPU getestet:
  - FemaleBase: 1,2 s pro Bild.
  - Eight ohne HD: 9 s pro Bild.
- `comfy-bruecke.py`: Live-Sitzung in der Warteschlange, mit den Wegen `/local/live`, `/local/live/<id>/bild`, `/local/live/<id>/ende` und `GET /local/live/<id>`.
- Studio: Rendern über die Sitzung. Ein Punkt am Schalter zeigt grün „bereit“ und orange „startet“. Ohne neue Brücke weicht es auf den alten Weg aus (ein Blender pro Bild).
- Die Figur ohne HD hat andere Haare als die HD-Figur. Darum bleibt Live bei der Figur aus dem Ablauf.

## Messung mit der offenen Sitzung (19.11.2026, 22:48–23:15, Grafikkarte, PC stark ausgelastet)

DAZ-Figur Eight HD, Gesicht, über die Warteschlange. Zum Vergleich vorher: 28 s pro Änderung.

| Fassung | erstes Bild | Lampe 1° drehen | Clay | Stufe wechseln |
|---|---|---|---|---|
| Cycles, Persistent Data | 22–33 s | – | 10,6 s | 14–24 s |
| EEVEE, Lampen wiederverwendet | 23 s | 7,1 s | 3,8 s | 6,9 s |
| **EEVEE + Multires-Stufe 2** (320 px) | 9,6 s | **1,6 s** (im Studio etwa 2 s) | – | – |

Was das zeigt:
- **Cycles bringt hier nichts.** Mit der HD-Figur und durchsichtigen Haaren ist es langsamer als EEVEE.
- **Die Bremse war das Detail des Körpers.** Der Körper hat einen Multires-Regler, der beim Rendern auf Stufe 4 steht: aus 25.000 werden 6,4 Millionen Punkte. Für Live reicht Stufe 2 (0,4 Millionen). Nur „Fein“ rendert mit allen Stufen, und die echten Lichtstufen bleiben unverändert.
- **Ansicht wechseln (Textur ↔ Clay) kostet extra**, weil die Materialien neu übersetzt werden.

Danach eingestellt:
- Live rendert mit EEVEE, nur „Fein“ mit Cycles.
- Samples pro Stufe: 10, 12, 16, 24 (vorher 6 bis 16, das war körnig).
- Leerlauf 5 Minuten statt 60 s: Wer das Bild ansieht und überlegt, soll danach nicht wieder 25 s auf den Start warten. Wartet ein anderer Auftrag, gibt die Sitzung die Karte sofort frei.

## Messung 20.11.2026, 22:06 (echtes Studio, Grafikkarte)

DAZ-Figur aus Tutorial Licht mit Mimik „fierce“, 640 px, 16 Samples (die Stufe mit dem grünen Bereich):

| Schritt | Blender | im Studio, bis das Bild da ist |
|---|---|---|
| Start (Figur, Pose, Mimik, Belichtung) | 6,5 s für das erste Bild | etwa 20 s |
| Lampe 1° drehen | 1,6 s | 2,5 s |
| Ansicht „Ohne Licht“ (Workbench) | 1,2 s | 2,0 s |

- 640 px kostet nicht mehr als 320 px (beide 1,6 s): Die Zeit steckt in der Figur, nicht in den Pixeln.
- „Ohne Licht“ funktioniert auf der Grafikkarte. Die Augen sehen darin etwas seltsam aus (nur Farben, kein Licht).
- Die gut 0,8 s zwischen Blender und Studio sind die Wartezeit nach dem Regler (250 ms) und das Abholen alle 400 ms.

## Helligkeit ohne Warten (gebaut 20.11.2026)

- Nach einem Live-Bild, bei dem sich eine Lampe bewegt hat, rendert Blender jede Lampe der Stufe einmal allein und einmal alles ohne Lampen („rest“). Das macht `live_teile` in `blender/modell_aufnahmen.py`.
  - Die Teile werden mit der Farbumwandlung „Standard“ gespeichert, 2 Blenden dunkler, damit nichts ausbrennt.
  - Kommt währenddessen ein neuer Auftrag, hört Blender sofort auf.
- Die Brücke gibt die Teile als `teile` im Status der Sitzung weiter.
- Das Studio rechnet so (`TeileMix` in `licht-panel.tsx`):
  - Jedes Teil wird mit 4 × 2^(neue − alte Helligkeit) gewichtet. Der Faktor 4 macht die 2 Blenden wieder gut.
  - Alle Teile werden zusammengezählt.
  - Danach kommt dieselbe Farbumwandlung wie in Blender: Khronos PBR Neutral, dann sRGB.
  - Das Ergebnis liegt sofort über dem Bild, bis das echte Bild da ist.
- Ändert sich nur die Helligkeit, rendert Blender keine neuen Teile.
- Wichtig: Live setzt `eevee.light_threshold` auf 0,0001. Sonst lässt EEVEE das Licht gedimmter Lampen ab einer Entfernung weg, und die Mischung wird zu dunkel.
- Geprüft auf der CPU (Software-Grafik llvmpipe) mit der Professorin, 320 px:
  - Das gemischte und das echte Bild weichen im Mittel um 3,3 von 255 ab, das ist Rauschen.
  - Die mittlere Helligkeit: echt 137,2, gemischt 135,6.

## Was danach noch schneller ginge (später)

- **Leichtere Figur nur für Live:** die DAZ-Figur ohne HD-Stufe. Ihre Haare sind aber andere (siehe oben).

## Rückweg

Jeder Schritt bekommt eine Sicherung unter `~/ki-studio/sicherungen/`. Der heutige Live-Blender (ein Blender-Start pro Bild) bleibt als Ersatz da, falls die Sitzung nicht startet.
