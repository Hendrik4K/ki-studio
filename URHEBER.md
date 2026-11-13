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

© 2026 Hendrik Göpel (Hendrik4K). Alle Rechte vorbehalten. Wer Teile prüft, nutzt, weitergibt oder darauf
aufbaut, nennt das KI-Studio und Hendrik Göpel (Hendrik4K) als Urheber.

## Fremdbestandteile – mit Dank an ihre Entwickler

Das KI-Studio verbindet Werkzeuge anderer zu einem Ganzen. Deren Leistung bleibt ihre; es gelten ihre Lizenzen.

| Bestandteil | Wofür | Hinweis |
|---|---|---|
| Studio-Vorlage von Higgsfield | Ausgangspunkt der Oberfläche unter `studio/` | Bedingungen der Vorlage beachten |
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
