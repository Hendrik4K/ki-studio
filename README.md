# KI-Studio

Von **Hendrik Göpel (Hendrik4K)**, entwickelt mit Claude (Anthropic) – Urheber und Fremdbestandteile: [URHEBER.md](URHEBER.md).

Ein lokales KI-Studio für einen Linux-PC mit AMD-Grafikkarte (Radeon RX 7800 XT, 16 GB): Bilder, Videos, 3D-Modelle,
Mode (Schnittmuster und Stoffsimulation), Stimmen und Code – alles auf dem eigenen Rechner, ohne Cloud-Abo.
Eine Oberfläche im Browser, dahinter eine Brücke, die die Aufträge auf ComfyUI, Ollama, Blender und eigene
Python-Werkzeuge verteilt.

## So sieht's aus

### Bild – Text rein, Bild raus

<p align="center"><img src="docs/demos/bild.gif" alt="Demo: aus einem Prompt wird auf dem eigenen PC ein Bild" width="100%"></p>

<details>
<summary><b>Bildergebnisse ansehen</b> – 15 Bilder, alle lokal erzeugt</summary>

<table>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/ramen-bar.jpg" alt="Ramen-Bar in Tokio" width="100%"><br><sub><b>Ramen-Bar in Tokio</b> · Krea 2 Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/eichhoernchen-labor.jpg" alt="Eichhörnchen im Labor" width="100%"><br><sub><b>Eichhörnchen im Labor</b> · Z-Image-Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/synthwave.jpg" alt="Synthwave-Roadtrip" width="100%"><br><sub><b>Synthwave-Roadtrip</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/pfirsich.jpg" alt="Pfirsich im Wasser" width="100%"><br><sub><b>Pfirsich im Wasser</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/cafe-lumiere.jpg" alt="Art-déco-Plakat" width="100%"><br><sub><b>Art-déco-Plakat</b> · Krea 2 Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/sternwarte.jpg" alt="Sternwarte unter der Milchstraße" width="100%"><br><sub><b>Sternwarte unter der Milchstraße</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/fahrrad-werkstatt.jpg" alt="Isometrische Fahrradwerkstatt" width="100%"><br><sub><b>Isometrische Fahrradwerkstatt</b> · Krea 2 Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/doppelbelichtung.jpg" alt="Doppelbelichtung" width="100%"><br><sub><b>Doppelbelichtung</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/goldfisch.jpg" alt="Goldfisch über der Altstadt" width="100%"><br><sub><b>Goldfisch über der Altstadt</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/holo-makeup.jpg" alt="Holo-Make-up-Porträt" width="100%"><br><sub><b>Holo-Make-up-Porträt</b> · Z-Image-Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/tautropfen.jpg" alt="Tautropfen im Spinnennetz" width="100%"><br><sub><b>Tautropfen im Spinnennetz</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/ramen-diorama.jpg" alt="Cyberpunk-Ramen-Diorama" width="100%"><br><sub><b>Cyberpunk-Ramen-Diorama</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/parfuem.jpg" alt="Parfümflakon" width="100%"><br><sub><b>Parfümflakon</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/katze-tusche.jpg" alt="Katze in Tusche" width="100%"><br><sub><b>Katze in Tusche</b> · SDXL</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/cappuccino.jpg" alt="Cappuccino" width="100%"><br><sub><b>Cappuccino</b> · Bild bearbeiten</sub></td>
</tr>
</table>

</details>


```
Browser ── Studio (Next.js, Port 3000) ── Brücke comfy-bruecke.py (Port 8189) ─┬─ ComfyUI (8188): Bild, Video, 3D
                                                                               ├─ Ollama (11434): Sprachmodelle
                                                                               ├─ Blender: 3D-Szenen, UV, Drehansichten
                                                                               └─ eigene Umgebungen: ChatGarment,
                                                                                  GarmentCode-Simulation, Vocals, Musik
```

## Bereiche

| Bereich | Was er kann | Wichtigste Dateien |
|---|---|---|
| Bild | Text zu Bild (FLUX.2 Klein, Krea 2, Z-Image, SDXL), Bearbeiten, Hintergrund entfernen/tauschen, Hochskalieren | `comfy-bruecke.py`, `studio/` |
| Video | Wan 2.2 5B: Text/Bild zu Video, Start- und Endframe-Ketten | `comfy-bruecke.py` |
| 3D | Bild zu 3D (TRELLIS.2) mit automatischer UV und 360°-Drehung, Blender-Anbindung | `blender/`, `comfy-bruecke.py` |
| Fashion-Werkstatt | Foto → Stoff-Steckbrief (Gemma 4), Schnittmuster (ChatGarment + GarmentCode), echte Stoffsimulation, Schneider-Mappe als PDF | `chatgarment/`, `kleidung3d/`, `studio/components/studio/fashion-workshop.tsx` |
| Vocals | Text zu Sprache, Stimmen klonen, Audio zu Text | `vocals/` |
| Musik | Songs mit Gesang (ACE-Step), eigene Stimme (RVC) – vorerst als Zusatz („DLC“) | `musik/`, `docs/musik/` |
| Code | lokale Code-Modelle über Ollama | `comfy-bruecke.py` |
| Labor-PC | optionaler zweiter Rechner für große Modelle (derzeit pausiert) | `labor-*.sh`, `labor-zentrale.py` |

## Starten

Das Desktop-Symbol „KI-Studio“ (`ki-studio-start.sh`) startet Brücke, Ollama und Studio im Hintergrund und
ComfyUI mit Symbol im Infobereich; danach öffnet sich das Studio unter http://127.0.0.1:3000. Alles hört nur auf
127.0.0.1 und ist aus dem Netzwerk nicht erreichbar.

## Weitere Unterlagen

- [ARCHITEKTUR.md](ARCHITEKTUR.md) – wo was im Code liegt, alle Wege der Brücke, wie ein neues Modell oder ein neuer Bereich dazukommt
- [AUFRAEUMEN.md](AUFRAEUMEN.md) – was beim Aufräumen am 28.11.2026 gefunden und erledigt wurde, und was noch vorgeschlagen ist
- [WIEDERHERSTELLEN.md](WIEDERHERSTELLEN.md) – das Studio auf einem neuen Rechner aufbauen (auch: Windows)
- [MODELLE.md](MODELLE.md) – welche Modelldateien wohin gehören
- [IDEEN.md](IDEEN.md) – offene Punkte und Ausbauideen
- `forschung/` – Testberichte zu Bild-, Video- und 3D-Kleidungsmodellen
- `umgebungen/` – exakte Paketstände aller Python-Umgebungen, Fremdprojekte und Systemversionen
