# KI-Studio – Ideen und offene Punkte

Sammelliste für spätere Ausbaustufen. Erledigtes wird gestrichen oder gelöscht.

## Modelle einfach „reinwerfen“ (Drop-in-Modelle)

**Idee:** Ein neues Modell herunterladen, in den Modellordner legen – und es taucht von selbst
im Studio auf (Bild erzeugen, Ampel, Parameterzahl, Workflow).

**Warum es nicht ganz von allein geht:** ComfyUI findet neue Dateien sofort. Aber jede
Modellfamilie braucht ihren eigenen Workflow: anderen Lader, eigenen Text-Encoder und VAE,
andere Sampler-Werte (FLUX.2 ≠ Z-Image ≠ SDXL ≠ Wan). Das hat bisher jedes Mal jemand
von Hand in die Brücke (`comfy-bruecke.py`) und den Katalog (`studio/generation/catalog/models/`)
eingetragen.

**Möglicher Weg (Pipeline):**
1. Die Brücke beobachtet `ComfyUI/models/…` (bzw. einen Eingangsordner „Neue Modelle“).
2. Neue `.safetensors`-Datei → Dateikopf lesen (geht ohne Laden, siehe Parameterzählung):
   Tensor-Namen verraten die Familie (z. B. `double_blocks` → FLUX, `model.diffusion_model.input_blocks` → SDXL).
   Parameterzahl, Größe und VRAM-Bedarf ergeben sich gleich mit.
3. **Bekannte Familie:** Workflow-Vorlage der Familie nehmen, Katalogeintrag automatisch anlegen
   (Name aus Dateiname/Metadaten, Ampel aus dem VRAM). Fehlende Text-Encoder/VAE melden.
4. **Unbekannte Familie:** Hinweis im Studio „neues Modell gefunden – Workflow fehlt“. Dann
   entweder ein KI-Agent (Claude Code/Codex) schreibt Workflow + Katalogeintrag und testet mit
   einem Probebild, oder man lädt einen fertigen ComfyUI-Workflow dazu.
5. Erst nach erfolgreichem Probebild in der Modellliste freischalten.

**Stand (01.11.2026): eingebaut für bekannte Familien** – SDXL-Checkpoints, Z-Image, Krea 2,
FLUX.2 Klein (mit Qwen3-4B-Encoder) und Wan 2.2 5B. Datei in KI-Modelle/Bild oder /Video legen →
die Brücke erkennt die Familie, sortiert ein, macht ein Probebild und schaltet frei (auto-modelle.json).
Unbekannte Familien erscheinen als „Nicht eingebunden“ in der Modellliste.

**Noch offen:** Schritt 4 für unbekannte Familien – ein KI-Agent schreibt den Workflow. Bis dahin:
Datei liegen lassen und im Chat mit Claude einbinden lassen. Fehlende Text-Encoder/VAE lädt die
Brücke nicht selbst nach (sie meldet nur, was fehlt).

## Stand Werkzeug-Modelle (01.11.2026, Pause)

- Fertig: Bearbeiten-Parameter (Auflösung, Schritte, CFG, Sampler), Lucida bei „Hintergrund entfernen“
  (getestet), SeedVR2 3B bei „Hochskalieren“ (getestet: 2-fach in 18 s, 13,8 GB VRAM-Spitze).
- Die Brücke rechnet SeedVR2 immer 2-fach auf ~1 MP Ausgangsgröße (Schutz vor VRAM-Überlauf).
- Offen: Im Studio zeigt SeedVR2 noch die Auswahl 4x an (wird ignoriert) – eigene Einstellungen je
  Modell im Katalog ergänzen; Ampel-VRAM für SeedVR2 auf 14 GB setzen; im Studio-Browser ansehen.

## Ablage

- **Vergleiche und Testberichte** (z. B. Modellvergleich als PDF) kommen nach `Ergebnisse/KI-Vergleiche/`
  (auf dem Schreibtisch: KI-Ergebnisse → KI-Vergleiche), Dateiname mit Datum.

## Weitere offene Punkte

- **Update-Anzeige für Modelle:** Aktualisieren-Symbol und X neben dem Modell, wenn es eine neue
  Fassung (Update) oder ein Nachfolgemodell (Aktualisieren) gibt; X erinnert erst wieder beim
  nächsten Modell oder nach einem halben Jahr. Prüfung über Hugging-Face-Prüfsummen bzw. Ollama.
- **Generierungszeiten mitmessen** und als „⌀ 9 s“ in der Modellliste anzeigen (echte Werte dieses PCs).
- **Code-Vergleich wiederholen** für Qwen3.6 und Gemma 4 unter ruhigen Bedingungen.
- **Zweiter PC-Absturz** (beim Einrichten von kiste, 30.10.) im Systemprotokoll untersuchen.
- **CPU-Temperatur:** 84–88 °C schon fast im Leerlauf (Grenze 89 °C) – Kühler, Wärmeleitpaste,
  Lüfterkurve prüfen.
- **Leerlauf-Last durch ROCm:** ein CPU-Kern dauerhaft auf 100 %, sobald ComfyUI die GPU nutzt.
- **Blender / 3D** auf diesem PC einrichten (Hunyuan3D, Bereich „3D“).
- **Labor-PC kiste** ist pausiert (Absprache mit den Professoren); Wiedereinschalten siehe
  `sicherungen/labor-pausiert/`.
- **Fashion-Werkstatt (02.11.2026):** Bausteine, Verbindungen, Herauslösen, Stoff-Steckbrief (Gemma 4),
  Anprobe, Werbe-Szene laufen. **Schnittmuster mit ChatGarment läuft** (Schalter „Experimentell“):
  `chatgarment/` (eigene Python-Umgebung, nutzt das PyTorch von ComfyUI mit; Modell von Hugging Face
  sy000/chatgarment_extrafiles, Stand „…1float_upd“, weil der Original-Link des Autors kaputt ist –
  GitHub-Issue #30). ⌀ 90 s, Zuschnittplan (140 cm) + A4-PDF + Originalgröße.
  Seit dem Abend dazu: Schneider-Mappe als PDF (Ergebnisse/KI-Schneider-Mappen, gedruckt vom installierten
  Chrome), eigene Körpermaße (Größe, Brust, Taille, Hüfte) und Nahtzugabe (0/1/1,5 cm) am Schnittmuster,
  Video-Baustein (Wan 2.2 5B animiert das Werbebild, 5 s), Fortschritt der Werkstatt in der Seitenleiste.
  Ablage als Projekt: Mappe (PDF) und ZIP mit gleichem Namen unter Ergebnisse/KI-Schneider-Mappen (der Ordner
  KI-Schnittmuster entfällt); in der Werkstatt Ergebnis-Kopf rechts vom letzten Baustein, „Letzte Projekte“ unter
  den Bausteinen und „Alle Projekte“ statt der Arbeitsfläche.
  Offen: schneller schreiben (jetzt ~9 Token/s), neueres Modell „…v4_final“, falls der Autor es wieder
  bereitstellt; größerer Video-Bereich (was genau, noch klären).
  Grenzen: keine Jacken/Mäntel/Taschen/Knöpfe; Chinos wurden einmal als Rock erkannt.

## Video und Vocals (3.11.2026)
- Video auf diesem PC: Werkzeugleiste „Video erzeugen“ (Wan 2.2 5B), „Start- und Endframe“ (Wan 2.2 Fun Inpaint 5B,
  bis 10 Bilder als Kette, jeder Abschnitt ein eigener frischer ComfyUI-Auftrag, ffmpeg hängt sie an).
  Gesperrt mit Schloss (ab 24 GB VRAM): Bewegung übertragen (Wan Animate 2), Person tauschen (SCAIL-2),
  Hintergrund tauschen (Wan VACE) – laufen auf dem Labor-PC kiste, sobald er wieder erreichbar ist.
  Offen: Endframe direkt in „Video erzeugen“ anbieten; eigener Text je Abschnitt der Kette.
- Vocals (neuer Bereich): Qwen3-TTS 1,7B (VoiceDesign + Base) in vocals/ mit eigener Umgebung. Sprache erzeugen
  (Stimme beschreiben, Sprechstil, Tempo, Helligkeit, Lebendigkeit), Stimme klonen (Datei oder Aufnahme),
  Meine Stimmen. Ergebnisse unter Ergebnisse/KI-Vocals. Gesperrt: Video sprechen lassen (Wan 2.2 S2V, 14B).

## Musik (5.11.2026)
- Neu gebaut nach dem „Music Generator“ von EdgeBird-Lab (MIT); das fremde Programm ist vollständig entfernt.
  Doku: docs/musik/musik-bereich.md, Vorlage: docs/musik/vorlage.md, Einrichtung: musik/einrichten.sh.
- Song erzeugen (ACE-Step 1.5 XL über acestep.cpp, Vulkan), Songtexter (gemma4:26b-a4b), Studio (Spurtrennung mit
  Mel-Band RoFormer + htdemucs_ft, Neue Stimme, Export), Meine Stimme (Applio 3.7.1). Ergebnisse unter
  Ergebnisse/KI-Musik, Modelle unter KI-Modelle/Musik.
- Offen: optional XL-turbo (5,3 GB) für schnelle Entwürfe; Cooperative Matrix auf Mesa 26.2 noch einmal testen
  (schneller, war in der Vorlage kaputt); MiniMax Music 3 als zweites Song-Modell testen, falls Deutsch klappt;
  „Meine Stimme beim Erzeugen“ (Gesang gleich nach dem Song umwandeln) aus der Vorlage noch nicht übernommen.
- Lizenzen vor Weitergabe prüfen: htdemucs_ft-Gewichte ohne klare Lizenz, Trainingsdaten des RoFormer unklar.
