# Testbericht Bildmodelle – 05.11.2026

Testauftrag `modelltest.py`, gestartet 04:27, Dauer 7 min. Alle Bilder liegen im Verlauf im Projekt „Modelltest 05.11.2026“.

**12 Aufträge: 12 fertig, 0 gescheitert, 0 mit auffälligem Bild.**

| # | Modell | Einstellungen | Status | Dauer | VRAM | Bild | Befund |
|---|---|---|---|---|---|---|---|
| 1 | Z-Image-Turbo (lokal) | 16:9 · 2 MP · steps 8 · cfg 1 · shift 3 · seed 208590305419196 · res_multistep · simple | fertig | 38 s | 13.8 GB | [1920×1088](http://127.0.0.1:8189/files/studio/zimage_00038_.png) |  |
| 2 | Z-Image-Turbo (lokal) | 16:9 · 1 MP · steps 8 · cfg 1 · shift 3 · seed 208590305419196 · res_multistep · simple | fertig | 18 s | 14.4 GB | [1344×768](http://127.0.0.1:8189/files/studio/zimage_00039_.png) |  |
| 3 | Z-Image-Turbo (lokal) | 16:9 · 1.5 MP · steps 8 · cfg 1 · shift 3 · seed 208590305419196 · res_multistep · simple | fertig | 30 s | 13.8 GB | [1664×960](http://127.0.0.1:8189/files/studio/zimage_00040_.png) |  |
| 4 | Z-Image-Turbo (lokal) | 16:9 · 1 MP · steps 4 · cfg 1 · shift 1 · seed 208590305419196 · dpmpp_2m · normal | fertig | 12 s | 14.4 GB | [1344×768](http://127.0.0.1:8189/files/studio/zimage_00041_.png) |  |
| 5 | Z-Image-Turbo (lokal) | 16:9 · 1 MP · steps 16 · cfg 2.5 · shift 6 · seed 208590305419196 · euler · beta | fertig | 54 s | 14.2 GB | [1344×768](http://127.0.0.1:8189/files/studio/zimage_00042_.png) |  |
| 6 | Z-Image-Turbo (lokal) | 16:9 · 2 MP · steps 8 · cfg 1 · shift 3 · seed 4242 · res_multistep · simple | fertig | 38 s | 13.9 GB | [1920×1088](http://127.0.0.1:8189/files/studio/zimage_00043_.png) |  |
| 7 | Krea 2 Turbo (lokal) | 9:16 · 2 MP · steps 4 · seed 208590305419196 · dpmpp_2m · normal | fertig | 36 s | 13.2 GB | [1088×1920](http://127.0.0.1:8189/files/studio/krea2_00030_.png) |  |
| 8 | Krea 2 Turbo (lokal) | 9:16 · 1 MP · steps 4 · seed 208590305419196 · dpmpp_2m · normal | fertig | 18 s | 13.8 GB | [768×1344](http://127.0.0.1:8189/files/studio/krea2_00031_.png) |  |
| 9 | Krea 2 Turbo (lokal) | 9:16 · 2 MP · steps 8 · seed 208590305419196 · dpmpp_2m · normal | fertig | 68 s | 13.2 GB | [1088×1920](http://127.0.0.1:8189/files/studio/krea2_00032_.png) |  |
| 10 | Krea 2 Turbo (lokal) | 9:16 · 2 MP · steps 4 · seed 208590305419196 · dpmpp_2m · simple | fertig | 34 s | 13.4 GB | [1088×1920](http://127.0.0.1:8189/files/studio/krea2_00033_.png) |  |
| 11 | Krea 2 Turbo (lokal) | 9:16 · 2 MP · steps 4 · seed 208590305419196 · euler · normal | fertig | 36 s | 13.3 GB | [1088×1920](http://127.0.0.1:8189/files/studio/krea2_00034_.png) |  |
| 12 | Krea 2 Turbo (lokal) | 9:16 · 2 MP · steps 4 · seed 208590305419196 · euler · simple | fertig | 34 s | 13.7 GB | [1088×1920](http://127.0.0.1:8189/files/studio/krea2_00035_.png) |  |

Befund-Prüfung: „fast schwarz“ = mittlere Helligkeit < 6, „einfarbig“ = Kontrast < 3, „Rauschen?“ = Nachbarpixel springen mehr als 0,6 × Bildkontrast (Pixelmüll). VRAM = höchster belegter Grafikspeicher, den ComfyUI während des Bildes gemeldet hat.
