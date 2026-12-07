# Urheber

**KI-Studio** – konzipiert, gestaltet, getestet und verantwortet von **Hendrik Göpel (Hendrik4K)**,
programmiert im Tandem mit dem KI-Programmierassistenten **Claude** (Claude Code, Anthropic).
Entstanden vom 29. Oktober bis 8. November 2026 im Praxismodul des Bachelorstudiengangs Multimedia-Marketing an
der Hochschule Schmalkalden; Version 1.0 vom 8. November 2026.

Der Nachweis liegt im Git-Verlauf dieses Repositorys (Hendrik4K/ki-studio): jeder Stand mit Datum, Autor
Hendrik4K und dem Vermerk „Co-Authored-By: Claude“.

## Was zum KI-Studio gehört

Alles in diesem Repository, was nicht unten als Fremdbestandteil genannt ist – insbesondere die Brücke
(`comfy-bruecke.py`), die Fashion-Werkstatt (Abläufe, Schneider-Mappe, Stoff-Steckbrief, Anbindung von
Schnittmuster und Stoffsimulation, `kleidung3d/`, `chatgarment/*.py`), die Bereiche 3D, Vocals und Musik,
die Blender-Abläufe (`blender/`), die Werkzeuge und Skripte sowie die Umgestaltung der Oberfläche unter
`studio/`.

## Lizenz

© 2026 Hendrik Göpel (Hendrik4K). Das KI-Studio ist freie Software unter der **GNU Affero General Public
License, Version 3** (AGPL-3.0, Text in [`LICENSE`](LICENSE)). Du darfst es nutzen, untersuchen, verändern
und weitergeben. Veränderte Fassungen, auch als Webdienst, müssen ebenfalls unter der AGPL-3.0 mit ihrem
Quellcode bereitstehen. Wer darauf aufbaut, nennt das KI-Studio und Hendrik Göpel (Hendrik4K) als Urheber.

Die AGPL-3.0 gilt für die eigenen Teile des KI-Studios. Sie gilt **nicht** für die Fremdbestandteile unten,
insbesondere nicht für die übernommenen Teile der Higgsfield-Vorlage unter `studio/`.

## Fremdbestandteile – mit Dank an ihre Entwickler

Das KI-Studio verbindet Werkzeuge anderer zu einem Ganzen. Deren Leistung bleibt ihre; es gelten ihre Lizenzen.

| Bestandteil | Wofür | Hinweis |
|---|---|---|
| Studio-Vorlage von Higgsfield ([higgsfield-ai/app-templates](https://github.com/higgsfield-ai/app-templates)) | Ausgangspunkt der Oberfläche unter `studio/`, vor allem Design-Token `studio/styles/quanta/`, Grundbausteine, Modell-Symbole | Von Higgsfield öffentlich als Vorlage zum Einbauen veröffentlicht, aber ohne Lizenzangabe. Die Rechte an diesen Teilen bleiben bei Higgsfield, sie stehen nicht unter der AGPL-3.0. |
| ComfyUI | Bild-, Video- und 3D-Modelle ausführen | eigene Lizenz (GPL) |
| GarmentCode / GarmentCodeData | Schnittteile, Nähte und Stoffsimulation | Forschungsprojekt, eigene Lizenz |
| ChatGarment | Schnittmuster aus einem Foto | Forschungsprojekt, eigene Lizenz |
| NVIDIA Warp (GarmentCode-Fork) | Löser der Stoffsimulation | NVIDIA Source Code License, nur Forschung und nichtkommerziell |
| Blender, Ollama, ffmpeg | 3D, Sprachmodelle, Video | jeweils eigene Lizenzen |
| KI-Modelle | siehe `MODELLE.md` | jeweils eigene Lizenzen |

Die Schnittmuster und die Stoffsimulation der Fashion-Werkstatt stammen aus diesen Forschungsprojekten; das
KI-Studio macht sie in einem Ablauf nutzbar, prüft die Ergebnisse (Prüfbericht) und bereitet sie als
Schneider-Mappe auf. Es ist keine professionelle Schnitt- oder Mode-Software: Alle Angaben sind aus einem Foto
geschätzt, die Simulation nutzt Standardkörper und Standardstoffwerte.
