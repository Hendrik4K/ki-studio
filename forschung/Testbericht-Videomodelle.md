# Testbericht Videomodelle – 05.11.2026

Testauftrag `videotest.py`, gestartet 06:18, Dauer 27 min. Alle Videos liegen im Verlauf im Projekt „Videotest 05.11.2026“, Bildstreifen in `forschung/videotest/`.

**8 Aufträge: 8 fertig, 0 gescheitert, 0 abgelehnt, 0 mit auffälligem Video.**

| # | Modell | Einstellungen | Bilder | Status | Dauer | VRAM | Video | Befund |
|---|---|---|---|---|---|---|---|---|
| 1 | Wan 2.2 5B (lokal) | 16:9 · 480p · 5 s · steps 20 · cfg 5 · shift 8 · uni_pc · simple | – | fertig | 394 s | 10.0 GB | [832×480, 121 B., 5.04 s](http://127.0.0.1:8189/files/studio/wan_00013_.mp4) |  |
| 2 | Wan 2.2 5B (lokal) | 9:16 · 480p · 3 s · steps 20 · cfg 5 · shift 8 · euler · normal | – | fertig | 186 s | 10.0 GB | [480×832, 73 B., 3.04 s](http://127.0.0.1:8189/files/studio/wan_00014_.mp4) |  |
| 3 | Wan 2.2 5B (lokal) | 1:1 · 480p · 2 s · steps 10 · cfg 1 · shift 1 · dpmpp_2m · beta | – | fertig | 90 s | 12.3 GB | [640×640, 49 B., 2.04 s](http://127.0.0.1:8189/files/studio/wan_00015_.mp4) |  |
| 4 | Wan 2.2 5B (lokal) | 4:3 · 480p · 2 s · steps 40 · cfg 8 · shift 12 · uni_pc · simple | – | fertig | 156 s | 12.6 GB | [640×480, 49 B., 2.04 s](http://127.0.0.1:8189/files/studio/wan_00016_.mp4) |  |
| 5 | Wan 2.2 5B (lokal) | 3:4 · 480p · 1 s · steps 20 · cfg 5 · shift 8 · uni_pc · simple | – | fertig | 55 s | 12.6 GB | [480×640, 25 B., 1.04 s](http://127.0.0.1:8189/files/studio/wan_00017_.mp4) |  |
| 6 | Wan 2.2 5B (lokal) | 21:9 · 480p · 2 s · steps 20 · cfg 5 · shift 8 · uni_pc · simple | – | fertig | 117 s | 12.3 GB | [960×416, 49 B., 2.04 s](http://127.0.0.1:8189/files/studio/wan_00018_.mp4) |  |
| 7 | Wan 2.2 5B (lokal) | 16:9 · 720p · 2 s · steps 20 · cfg 5 · shift 8 · uni_pc · simple | – | fertig | 382 s | 10.0 GB | [1280×704, 49 B., 2.04 s](http://127.0.0.1:8189/files/studio/wan_00019_.mp4) |  |
| 8 | Wan 2.2 5B (lokal) | 16:9 · 480p · 3 s · steps 20 · cfg 5 · shift 8 · uni_pc · simple | stadt1 | fertig | 210 s | 10.2 GB | [832×480, 73 B., 3.04 s](http://127.0.0.1:8189/files/studio/wan_00020_.mp4) |  |

Prüfung: Größe und Bildanzahl wie die Brücke sie rechnet (24 · Sekunden + 1 Bilder, bei einer Kette ohne die doppelten Nahtbilder); sieben gleichmäßig verteilte Bilder je Video auf „fast schwarz“ (Helligkeit < 6), „einfarbig“ (Kontrast < 3) und Rauschen (Nachbarpixel > 0,6 × Kontrast); „eingefroren?“ = keine sichtbare Bewegung zwischen diesen Bildern; Start-/Endbild = mittlere Abweichung des ersten/letzten Videobilds vom Eingangsbild (0–255, über 25 auffällig). VRAM = höchster belegter Grafikspeicher, den ComfyUI gemeldet hat.
