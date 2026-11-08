# Bildtest 07.11.2026 – Benchmark, Demo-Galerie, alle Werkzeuge

Testauftrag `~/ki-studio/bildtest.py` (Rohdaten `bildtest-ergebnisse.json`, Bewertung `bildtest-bewertung.json`,
Notizen beim Ansehen `bildtest-notizen.md`). PDF: `~/Schreibtisch/KI-Ergebnisse/KI-Vergleiche/Bild-Benchmark-und-Demo-Galerie-2026-11-07.pdf`
(gebaut mit `forschung/bildtest-bericht.py`). Im Studio: Projekte „Bild-Benchmark 07.11.2026“ (40), „Demo-Galerie 2026“ (33),
„Werkzeugtest 07.11.2026“ (19).

**92 Aufträge, alle fertig, kein kaputtes Bild.** Reine Rechenzeit 66 min.

## Benchmark (10 Motive × 4 Modelle, Vorgaben des Studios, Seed 20261107)

| Modell | Siege | Zeit/Bild 1 MP (2 MP) | VRAM | Urteil |
|---|---|---|---|---|
| Krea 2 Turbo | 5 | 61 s (98 s) | 14,1 GB | beste Qualität, fehlerfreie Schrift |
| FLUX.2 Klein 4B | 3 | 26 s (34 s) | 11,9 GB | bestes Tempo/Qualität, Schrift falsch |
| Z-Image-Turbo | 2 | 53 s (94 s) | 12,4 GB | Hände und Objekte sicher, Wörter doppelt |
| SDXL | 0 | 20 s | 7,1 GB | sichtbar älter |

## Befunde

1. **ComfyUI-Absturz durch vollen Arbeitsspeicher** (04:45, Linux-OOM-Killer): ComfyUI hielt 28 GB Modell-Cache im RAM,
   parallel liefen mehrere Codex-Bildaufträge. ComfyUI gibt den Cache erst unter 6 GB freiem RAM frei
   („RAM pressure cache“, Vorgabe 10 % des RAMs). Über das Tray neu gestartet, das eine Bild nachgeholt
   (`bildtest.py benchmark nachholen`). Vorschlag: `--cache-ram` mit größerem Abstand in `comfyui-start.sh` – nicht geändert.
2. **SeedVR2 „4x“** ergibt 2x (Brücke rechnet SeedVR2 fest mit 2x wegen 16 GB), das Studio bietet 4x trotzdem an.
3. **Katalogtext Krea 2** („schwach bei Schrift im Bild“) stimmt nicht mehr: Krea schrieb als einziges Modell das Plakat fehlerfrei.
4. **Fashion-Sheet**: lange Cargohose als Shorts gezeichnet.
5. **Freistellen**: Blaustich in Haarspitzen vor blauem Grund (BiRefNet und Lucida).
6. Prompt-Treue: Pixel-Art (FLUX) nicht als Pixel-Art; Fidget-Spinner-Form falsch; Neon-Schild (Z-Image) „OPEOPEN“.

Einzelurteile zu jedem Bild: `bildtest-notizen.md` und im PDF unter jedem Bild.
