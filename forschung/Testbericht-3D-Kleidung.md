# Testbericht: 3D-Kleidung aus Schnittmustern (Fashion-Werkstatt)

Stand: 5. November 2026 · getestet auf diesem PC (Ryzen 7 7800X3D, Radeon RX 7800 XT 16 GB, Fedora 44, Python 3.14)

## Das Wichtigste in Kürze

- **Eine echte Stoffsimulation läuft auf deinem PC.** Sie nimmt dieselben Schnittdaten wie die Druck-PDFs (Schnittteile, Kanten, Nähte), näht die Teile zusammen und lässt den Stoff mit Schwerkraft auf einen Körper fallen. Das ist keine nur geometrische Ansicht.
- **Der Weg führt nicht über ContourCraft-CG.** ContourCraft-CG läuft auf AMD nicht, die Gründe stehen unten. Stattdessen läuft **GarmentCodes eigene Stoffsimulation**. Genau diese Simulation erzeugt auch die Eingabe, die ContourCraft-CG erwartet. Sie rechnet auf dem **Prozessor**, Blender rendert auf der **Grafikkarte**.
- **In der Werkstatt** gibt es den neuen Baustein **„3D-Kleidung simulieren“**. Er liefert eine Drehansicht, ein Renderbild, eine Nahaufnahme, GLB, OBJ, die Blender-Szene und einen Prüfbericht. Alles landet auch im ZIP bzw. in der Schneider-Mappe.
- **Dauer** für Pullover und Rock zusammen: etwa 4,5 Minuten Simulation (beide gleichzeitig) plus etwa 1 Minute Blender.
- **Lizenz:** Der Simulationskern (NVIDIA-Warp-Fork von GarmentCode) und Triangle (Vernetzung) sind **nur für Forschung, Evaluation und nicht-kommerzielle Nutzung** freigegeben.

---

## 1. Recherche: ChatGarment und ContourCraft-CG

### Wie Schnittmuster und Nähte gespeichert sind

ChatGarment (LLaVA-7B) schreibt aus dem Foto einen GarmentCode-Entwurf. GarmentCodeRC (Python-Paket `pygarment`) zeichnet daraus je Kleidungsstück eine Datei `valid_garment_<upper|lower|wholebody>_specification.json`:

- `pattern.panels`: je Schnittteil die Ecken in cm (2D), die Kanten (gerade, Kreisbogen, Bézier), eine Beschriftung (z. B. `left_collar`) und die **Lage im Raum** um den Körper (`translation`, `rotation`).
- `pattern.stitches`: die **Nähte** als Paare `{Teil, Kante}` ↔ `{Teil, Kante}`.
- dazu `body_measurements.yaml` (der Körper, für den gezeichnet wurde) und `design.yaml`.

Das Studio legt diese Dateien schon heute unter `ComfyUI/output/studio/schnittmuster/<Zeit>/` ab. Auch alle älteren Schnittmuster haben sie. Eine Rekonstruktion aus dem PDF war deshalb nicht nötig.

### Wie aus Schnittteilen eine Simulation wird (GarmentCode, `pygarment.meshgen`)

1. **Vernetzen:** Jedes Teil wird in Dreiecke von etwa 1 cm zerlegt. Die Randpunkte entlang der Nähte bekommen auf beiden Seiten gleich viele Punkte.
2. **Nähen:** Die Nahtpunkte beider Teile werden zu einem Punkt zusammengelegt. Es entsteht das Ausgangsnetz (`_boxmesh.obj`): Die Teile liegen flach um den Körper und sind an den Nähten schon verbunden.
3. **Simulieren:** Der XPBD-Löser im Warp-Fork von GarmentCodeData rechnet mit Dehn- und Biegesteifigkeit, Schwerkraft, Körper- und Selbstkollision. Bund bzw. Kragen werden 400 Simulationsbilder lang am Körper festgehalten. Die Rechnung läuft, bis der Stoff ruht (`_sim.obj`).

### ContourCraft-CG

- **Zweck:** ein neuronaler Simulator (Graph-Netz), der **bereits genähte** Kleidung auf einem **bewegten** SMPL-X-Körper animiert, also Kleidung zu einer Bewegungssequenz.
- **Eingabe:** `<name>_sim.obj` aus der GarmentCode-Simulation (siehe `generate_new_garments/try_inference_garmentcode.py`), dazu ein SMPL-X-Körper, eine Bewegung (`.npz`) und die trainierten Gewichte `contourcraft.pth`.
- **Ausgabe:** ein OBJ je Bild. Blender-Render-Skripte sind dabei (`blender_rendering.py`, für Blender 3.6).
- **Braucht:** `CCCollisions` (eigene CUDA-Kernel, `.cu`), `pytorch3d` (muss kompiliert werden), `torch_geometric`/`torch_scatter`, `smplx` mit den **SMPL-X-Modelldateien** (Registrierung, nicht kommerziell), die Gewichte (Google Drive) und **RAPIDS cuDF/cuGraph** (nur NVIDIA).
- **Datensätze** Dress4D und CloSe: nur für die Auswertung im Paper, nicht nötig.

**Ergebnis:** Auf dieser Maschine nicht lauffähig. Es fehlen CUDA, RAPIDS gibt es nicht für AMD, und zum Bauen fehlt ein Compiler. Für ein *ruhendes*, gezeichnetes Kleidungsstück ist es auch nicht nötig. Den Teil, auf dem ContourCraft-CG aufbaut (die GarmentCode-Simulation), habe ich lauffähig gemacht.

### Lizenzen

| Teil | Lizenz | Bedeutung für dich |
|---|---|---|
| ChatGarment | Apache-2.0 | frei |
| GarmentCodeRC (`pygarment`) | MIT | frei |
| ContourCraft-CG | MIT | frei (aber hier nicht lauffähig) |
| **Warp 1.0.0-beta.6 + GarmentCode-Fork** (Simulation) | NVIDIA Source Code License | **nur Forschung und Evaluation, nicht kommerziell** |
| Warp 1.0.0 von PyPI (zuerst geladen, nicht mehr benutzt) | NVIDIA Software License (proprietär) | – |
| Warp ab 1.7 | Apache-2.0 | GarmentCodes Änderungen gibt es dafür nicht |
| libigl 2.6.3 (Kern) | MPL-2.0 | frei |
| **Triangle** (in libigl, für die Vernetzung) | eigene Lizenz | **ohne Lizenz nicht in kommerziellen Produkten** |
| trimesh 5.2.0 | MIT | frei |
| GarmentCodes Körper (`mean_all` u. a.) | laut GarmentCode auf SMPL-Grundlage, CC BY 4.0 | Namensnennung |
| SMPL-X (nur für ContourCraft-CG, nicht geladen) | Registrierung, nicht kommerziell | – |

**Korrektur zu meiner Download-Frage:** Ich hatte Warp 1.0.0 als „Apache-2.0“ angegeben. Das war falsch, richtig ist die proprietäre NVIDIA Software License. Ich habe es bemerkt, dir gesagt, und mit deiner Erlaubnis die offiziellen beta.6-Dateien geladen. Die passen lizenzrechtlich zum Fork.

---

## 2. Der vorhandene Ablauf bleibt unverändert

- Schnittmuster und Druck-PDFs entstehen weiter mit `chatgarment/schnittmuster.py`. Im Ordner `chatgarment/` ist **keine Datei geändert**. Zwei Python-Cache-Ordner, die meine ersten Tests dort angelegt hatten, habe ich wieder entfernt, und der Adapter legt keine mehr an.
- Die 3D-Funktion liest nur die vorhandenen Spezifikationen. Sie findet sie über die Adresse des Zuschnittplans.

---

## 3. AMD-Kompatibilität: was getestet wurde

| Baustein | braucht | auf der RX 7800 XT | Ergebnis |
|---|---|---|---|
| GarmentCode-Simulation (Warp) | CUDA **oder** CPU | Warp hat kein ROCm/HIP | ✅ läuft auf dem **Prozessor** |
| ContourCraft-CG | CUDA-Kernel, RAPIDS, pytorch3d | kein CUDA, kein RAPIDS | ❌ nicht lauffähig |
| Blender Cycles | CUDA/HIP/CPU | HIP | ✅ rendert auf der **Grafikkarte** |

**Tests in Reihenfolge**, alle mit Ergebnis, Testdateien unter `~/ki-studio/forschung/`:

1. Warp-Kernel und die Fork-Funktion `mesh_query_edge` auf der CPU (`tests/warp_cpu_test.py`): ✅
2. Vernetzen und Nähen eines Rocks (10 Teile, 18 Nähte): ✅ in 0,6 s
3. Komplette Simulation Rock, Pullover, beide zusammen: ✅ (Zahlen in Abschnitt 4)
4. Blender-Render, Export und Prüfung der Dateien: ✅

**Probleme unterwegs: Ursache und Lösung**

| # | Problem | Ursache | Lösung |
|---|---|---|---|
| 1 | GarmentCode vernetzt mit CGAL | kein CGAL-Paket für Python 3.14 | im Adapter ersetzt durch **Triangle** (über libigl). Die Randpunkte bleiben unverändert und in derselben Reihenfolge, die Nähte zeigen auf sie (geprüft) |
| 2 | Der Warp-Fork muss eigentlich selbst gebaut werden | kein C++-Compiler installiert | die **offiziellen Binärdateien derselben Basis** (1.0.0-beta.6) plus Python-Code und Header des Forks. Die Änderungen des Forks stecken nur in Headern, die beim Übersetzen der Kernel eingebunden werden (geprüft per `diff`) |
| 3 | Python 3.14 kennt `ast.Num` u. a. nicht mehr | alter Warp-Code | kleine Brücke in `warp/codegen.py` |
| 4 | Warp-Structs hatten „keine Felder“ | Python 3.14 legt Klassen-Annotationen nicht mehr in `__dict__` ab (PEP 649) | `inspect.get_annotations` (2 Stellen) |
| 5 | `np.array(copy=False)` bricht ab | NumPy 2 hat die Bedeutung geändert | `copy=None` (4 Stellen) |
| 6 | `facet_components` liefert ein Tupel | libigl 2.6 hat die Rückgabe geändert | Ausgleich im Adapter |
| 7 | Nähte erschienen als offene Ränder | trimesh teilt Punkte an UV-Kanten auf | eigener OBJ-Leser für die Prüfung |
| 8 | Blender stürzte auf der Grafikkarte ab | der Grafikteil des Ryzen wird auch als HIP-Gerät gemeldet | nur echte Grafikkarten verwenden |
| 9 | Bilder ohne Farbmanagement (ausgebrannt) | Fedoras Blender liefert ein OCIO-2.5-Profil, kann aber nur 2.4 lesen | Kopie des Profils mit Versionszeile 2.4, nur für diesen Render-Aufruf |
| 10 | Drehansicht 18 s pro Bild | Cycles baute die Szene für jedes Bild neu auf | „Persistent Data“: **0,5 s** pro Bild |
| 11 | Durchschnittskörper als „angepasst“ erkannt | GarmentCode speichert Maße gerundet | Toleranz 1 % |
| 12 | Im GLB war das erste Kleidungsstück schwarz | mit „Persistent Data“ kannte das erste Backen das neue Bildziel nicht (gefunden, weil die Textur nur 12 KB groß war) | vor dem Backen ausschalten. Danach geprüft: Streifen-Textur mit 9 981 Farben, beide Texturen im GLB |
| 13 | Zwei Aufträge in derselben Sekunde schrieben in denselben Ordner | der Ordnername war nur die Uhrzeit auf die Sekunde | jeder Auftrag legt seinen Ordner selbst an, notfalls mit der nächsten freien Sekunde (mit 4 gleichzeitigen Aufträgen geprüft). Der Testordner `2026-11-05_02-50-36` enthält deshalb Dateien zweier Läufe, er ist nur Testmaterial |

---

## 4. Die echte 3D-Simulation: Ergebnisse

Schnittmuster `2026-11-02_23-01-50` (Pullover und Rock, Durchschnittsmaße). Simulation einzeln auf dem Prozessor:

| | Rock | Pullover |
|---|---|---|
| Schnittteile / Nähte | 10 / 18 | 16 / 40 |
| Netz | 9 827 Punkte, 19 406 Dreiecke | 6 264 Punkte, 12 342 Dreiecke |
| Simulation | 405 Bilder, 281 s, Stoff ruht | 405 Bilder, 184 s, Stoff ruht |
| Durchdringungen (GarmentCodes Prüfung) | Körper 0, Stoff in sich 0 | Körper 0, Stoff in sich 0 |
| Abstand zur Körperoberfläche | min. 0,35 cm, Median 4,1 cm | min. 0,33 cm, Median 0,6 cm |
| Stoffpunkte im Körper | 0 | 0 |
| Stofffläche flacher Schnitt → drapiert | 1,110 → 1,115 m² | 0,694 → 0,709 m² |
| Dehnung der Kanten gegenüber dem Schnitt | Median 0,3 %, 95 % unter 1,8 % | Median 0,8 %, 95 % unter 6,1 % |
| offene Ränder / kaputte Kanten | nur Bund und Saum / 0 | nur Ausschnitt, Ärmel, Saum / 0 |

Beide zusammen über die Brücke: Die Simulationen laufen gleichzeitig, der Pullover in 187 s und der Rock in 269 s. Blender braucht nach der Beschleunigung (Problem 10) etwa eine Minute.

**Echte Simulation oder geometrische Ansicht?** Das *Ausgangsnetz* wäre die rein geometrische Variante: flache Teile im Raum, ohne Fall. Ausgeliefert wird nur das **simulierte** Netz. Belegt ist das durch die Prüfwerte: Der Stoff liegt außerhalb des Körpers, die Fläche bleibt erhalten, die Dehnung ist klein, und der Stoff kommt zur Ruhe. Weil die echte Simulation läuft, war eine geometrische Ersatzlösung nicht nötig.

**Eigene Körpermaße:** GarmentCode bringt nur Durchschnittskörper mit. Ist ein Schnitt für eigene Maße gezeichnet, streckt der Adapter den Durchschnittskörper zonenweise:

- die Höhen von Hüfte, Taille, Brust, Hals und Scheitel genau,
- die Weiten über das Verhältnis der Umfänge.

Getestet an `2026-11-02_21-11-38`: Größe 172 → 180 cm, Taillenumfang 84,0 → 87,6 cm (Ziel 88). Das ist eine **Näherung** und wird so angezeigt.

**Weitere Kleidungsstücke**, komplett simuliert und gerendert:

| | Hoodie (eigene Maße) | Hose (eigene Maße) | Kleid (Durchschnitt) |
|---|---|---|---|
| Schnittteile / Nähte | 16 / 50 | 12 / 30 | 18 / 48 |
| Simulation | 405 Bilder, 218 s | 405 Bilder, 240 s | 405 Bilder, 392 s |
| Stoffpunkte im Körper | 0 (tiefster Punkt 0,23 cm innerhalb der Kollisionsdicke) | **2** (bis 0,48 cm) | 0 |
| Stofffläche Schnitt → drapiert | 0,831 → 0,864 m² | 0,930 → 0,939 m² | 1,381 → 1,384 m² |
| Dehnung Median / 95 % | 1,1 % / 9,2 % | 0,4 % / 4,3 % | 0,3 % / 2,1 % |
| GarmentCodes Hinweis | „stellenweise im Körper“ | „stellenweise im Körper“ | – |

Die Kapuze legt sich über den Kopf, das Kleid zeigt V-Ausschnitt, Taillennaht und Schlitz. Bei eigenen Maßen passt der angenäherte Körper nicht perfekt zum Schnitt. GarmentCode meldet das, und der Baustein zeigt den Hinweis am Kleidungsstück an, statt ihn zu verschweigen.

Bilder: `forschung/bilder/` (Outfit, Nahaufnahme, Drehansicht, Kleid und eigene Maße, Mappe-Seite).

**Lauf über die Studio-Oberfläche** (Test-Browser, Baustein „3D-Kleidung simulieren“, Pullover gestreift und Rock kariert):

- Pullover 183 s und Rock 271 s, gleichzeitig.
- Blender 73 s für Ansicht, Nahaufnahme, 12 Ansichten der Drehansicht, Backen, `.blend`, GLB und OBJ.
- **Gesamt 346 s.** Die Prüfwerte sind dieselben wie in der Tabelle.
- Alle Dateien liefert die Brücke aus (HTTP 200).
- Die `.blend` öffnet sich in Blender: Kamera, Cycles 1024 × 1280, Körper, „Pullover“ mit Streifenstoff, „Rock“ mit Karostoff (jeweils mit Stoffdicke und Glättung), Boden, drei Lichter.
- Die Drehansicht reagiert auf Ziehen und auf die Pfeiltasten.
- Danach hat die Mappe mit Eingang „3D-Kleidung“ ein PDF erzeugt: 3 Seiten, die dritte ist „3D-Kleidung (simuliert)“. Dazu kommt ein ZIP mit 14 Dateien: `Ergebnisse/KI-Schneider-Mappen/2026-11-05 02-50 Pullover und Rock` (als Beispiel aufgehoben).
- Ein erster Durchgang dieser Mappe (02-40) hatte noch den Texturfehler aus Problem 12. Ich habe ihn über die Löschfunktion des Studios in den **Papierkorb** gelegt, von dort ist er wiederherstellbar.
- **Nicht verfügbar** geprüft: Kurz `kleidung3d/drapieren.py` umbenannt. Die Brücke meldete „fehlt“, der Baustein war in der Liste ausgegraut und ohne Startknopf. Danach habe ich die Datei sofort zurückbenannt.
- **Abbrechen** geprüft: Der Status wird „abgebrochen“, und der Rechenprozess ist danach beendet.

---

## 5. Einbindung in die Fashion-Werkstatt

**Baustein „3D-Kleidung simulieren“** (Symbol: 3D-Würfel mit Drehpfeil):

- **Eingang „Schnitt“:** an den Ausgang eines „Schnittmuster“-Bausteins. Er nimmt dessen Schnittdaten, nicht das Bild.
- **Stoff-Zeile:** je Kleidungsstück Muster (Uni, Karo, Streifen, Jeans) und Farbe. Das Muster folgt dem Fadenlauf jedes Schnittteils.
- **Schalter „Experimentell“** mit Erklärung zu Forschungscode, Lizenz, Körper und Stoffwerten.
- **Während des Laufs:** Fortschritt je Kleidungsstück („Pullover 190, Rock 130 von etwa 405 Bildern“), die Zeit und der Balken in der Seitenleiste. „Anhalten“ beendet die Rechenprozesse wirklich (getestet).
- **Ergebnis:**
  - eine **Drehansicht**: ziehen oder Pfeiltasten drehen, ein Klick öffnet das große Bild
  - der Hinweis **„Echte Stoffsimulation“** mit Prüfwerten je Kleidungsstück
  - Knöpfe für GLB, Blender-Datei, Nahaufnahme, Ordner und „In Blender öffnen“
- **Ausgang „Bild“:** das Renderbild. Es kann z. B. in die Mappe, eine Werbe-Szene oder ein Video weiter.
- **Fehler:** Scheitert ein Kleidungsstück, wird das andere trotzdem gerendert, und der Fehler steht am Baustein. Scheitert Blender auf der Grafikkarte, rendert es auf dem Prozessor.
- **Nicht verfügbar:** Fehlt auf einem PC die Umgebung (oder Blender), fragt die Werkstatt das beim Öffnen ab. Der Baustein ist dann in der Liste ausgegraut („fehlt“) und nennt, was fehlt. Ein vorhandener Baustein bietet keinen Start an.

**Im Ablauf „Foto → Schneiderei“** steht der Baustein zwischen Schnittmuster und Mappe, ist aber **ausgeschaltet**, weil er Minuten kostet. Das gilt nur, wenn der Ablauf neu angelegt oder zurückgesetzt wird. Deine gespeicherten Abläufe bleiben, wie sie sind. In jeden Ablauf kommt er auch über die Bausteinliste links.

**ZIP und Mappe:**

- Hat das Schnittmuster ein eigenes Projekt-ZIP, kommen die 3D-Dateien dort hinein (`3D-Kleidung Ansicht.png`, `… Nahaufnahme.png`, `3D-Kleidung.glb`, `3D-Kleidung.blend`, Ordner `3D-Kleidung OBJ/`, `3D-Kleidung Prüfbericht.txt`). Die „Lies mich.txt“ erklärt jede Datei.
- Die **Schneider-Mappe** hat einen neuen Eingang **„3D-Kleidung“**. Dazu kommen eine PDF-Seite „3D-Kleidung (simuliert)“ mit Ansicht, Nahaufnahme und Prüfwerten und alle 3D-Dateien in ihrem ZIP.

**Wo die Dateien liegen:** `~/ki-studio/ComfyUI/output/studio/kleidung3d/<Zeit>/`, dazu `protokoll.txt` (alles, was Simulation und Blender ausgegeben haben).

---

## 6. Grenzen und mögliche nächste Schritte

- **Körper:** GarmentCodes Durchschnittskörper in A-Haltung. Bei eigenen Maßen ist er angenähert, ein echtes Körpermodell zu beliebigen Maßen fehlt (dafür bräuchte es SMPL-X mit Registrierung).
- **Stoffwerte:** GarmentCodes Standardstoff für alle Teile. Möglicher nächster Schritt: Werte aus dem Stoff-Steckbrief (Gewicht, Dehnbarkeit) auf die Simulation übertragen.
- **Ober- und Unterteil** werden getrennt simuliert und erst in Blender zusammengesetzt. Der Rockbund liegt dann außen (wie eingesteckt).
- **Keine Bewegung:** Animation wäre ContourCraft-CGs Aufgabe und braucht NVIDIA.
- **Rechenzeit:** etwa 3 bis 7 Minuten je Kleidungsstück auf dem Prozessor. Mehrere Kleidungsstücke laufen gleichzeitig, jedes auf einem Kern, mit niedriger Priorität.
- **Nicht angeklickt:** „In Blender öffnen“ und „Ordner“. Sie hätten nachts Fenster auf deinem Bildschirm geöffnet. Sie nutzen dieselben Wege wie die 3D-Seite. Neu ist nur, dass eine `.blend`-Szene als Datei geöffnet wird; dass sie sich laden lässt, ist geprüft.

---

## 7. Was geändert wurde und wie du es rückgängig machst

**Neu:**

- `~/ki-studio/kleidung3d/` (≈ 320 MB): Adapter `drapieren.py`, `blender_kleidung.py`, `sim_cpu.yaml`, Profilkopie `ocio/`, eigene Python-Umgebung `venv/`, Kernel- und Python-Cache. **Rückgängig:** den Ordner löschen. Der Baustein meldet dann „fehlt“.
- `~/ki-studio/forschung/` (Testbereich, ≈ 2,9 GB): Klone von ContourCraft-CG, NvidiaWarp-GarmentCode und Warp beta.6, Testumgebung `kleidung-venv/`, Tests, `downloads/`, `sicherung-warp-mischung-1.0.0/`, `sim-test/`, dieser Bericht. **Rückgängig:** den Ordner löschen, das Studio braucht ihn nicht.
- Ergebnisse: `~/ki-studio/ComfyUI/output/studio/kleidung3d/`.

**Geändert, mit Sicherung in `~/ki-studio/sicherungen/vor-vocals-design/`:**

| Datei | Änderung | Sicherung |
|---|---|---|
| `comfy-bruecke.py` | Abschnitt „3D-Kleidung“, Routen `/local/kleidung3d…`, Mappe-Eingang und PDF-Seite, ZIP-Texte, `start_blender` öffnet `.blend` | `comfy-bruecke.vor-kleidung3d.py` |
| `studio/lib/studio/fashion-flow.ts` | Baustein, Typen, Mappe-Eingang, Vorlage | `fashion-flow.vor-kleidung3d.ts` |
| `studio/components/studio/fashion-workshop.tsx` | Ablauf, Stoffwahl, Drehansicht, Ergebnis-Anzeige | `fashion-workshop.vor-kleidung3d.tsx` |
| `studio/generation/actions.ts`, `studio/generation/platform.ts` | je fünf neue Funktionen für die Brücke (nur ergänzt) | – |

**Alles zurück** (danach Studio neu bauen und Brücke und Studio neu starten):

```bash
cp ~/ki-studio/sicherungen/vor-vocals-design/comfy-bruecke.vor-kleidung3d.py ~/ki-studio/comfy-bruecke.py
```

```bash
cp ~/ki-studio/sicherungen/vor-vocals-design/fashion-flow.vor-kleidung3d.ts ~/ki-studio/studio/lib/studio/fashion-flow.ts
```

```bash
cp ~/ki-studio/sicherungen/vor-vocals-design/fashion-workshop.vor-kleidung3d.tsx ~/ki-studio/studio/components/studio/fashion-workshop.tsx
```

Die neuen Funktionen in `actions.ts` und `platform.ts` stören ohne den Baustein nicht.

In `forschung/sicherung-warp-mischung-1.0.0/` und `forschung/warp-1.0.0-original/` liegt noch die zuerst geladene, proprietäre Warp-1.0.0 (nicht mehr benutzt). Beide Ordner kannst du löschen.

---

## 8. Downloads (alle mit deiner Erlaubnis, nur offizielle Quellen)

| Datei | Größe | Quelle |
|---|---|---|
| `warp_lang-1.0.0-py3-none-manylinux2014_x86_64.whl` | 55,0 MB | PyPI (nicht mehr in Gebrauch) |
| `libigl-2.6.3-cp312-abi3-manylinux_2_27_x86_64.whl` | 13,9 MB | PyPI |
| `trimesh-5.2.0-py3-none-any.whl` | 0,8 MB | PyPI |
| `warp_lang-1.0.0b6-py3-none-manylinux2014_x86_64.whl` | 53,2 MB | NVIDIA/warp auf GitHub, Release v1.0.0-beta.6. Größe aufs Byte geprüft, der Python-Code ist identisch mit dem offiziellen Git-Stand |

Dazu Git-Klone (öffentliche Repositories): ContourCraft-CG, NvidiaWarp-GarmentCode, NVIDIA/warp (Tag v1.0.0-beta.6).
