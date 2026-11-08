# Testbericht Bildmodelle – 05.11.2026

Testauftrag `modelltest.py`, gestartet 04:34, Dauer 3 min. Alle Bilder liegen im Verlauf im Projekt „Modelltest 05.11.2026“.

**5 Aufträge: 5 fertig, 0 gescheitert, 1 mit auffälligem Bild.**

| # | Modell | Einstellungen | Status | Dauer | VRAM | Bild | Befund |
|---|---|---|---|---|---|---|---|
| 1 | Z-Image-Turbo (lokal) | 16:9 · 2 MP · steps 8 · cfg 1 · shift 3 · seed 4242 · res_multistep · simple | fertig | 38 s | 13.8 GB | [1920×1088](http://127.0.0.1:8189/files/studio/zimage_00044_.png) |  |
| 2 | Z-Image-Turbo (lokal) | 16:9 · 2 MP · steps 8 · cfg 1 · shift 3 · seed 208590305419196 · res_multistep · simple | fertig | 38 s | 13.8 GB | [1920×1088](http://127.0.0.1:8189/files/studio/zimage_00045_.png) |  |
| 3 | Z-Image-Turbo (lokal) | 16:9 · 2 MP · steps 8 · cfg 1 · shift 3 · seed 1 · res_multistep · simple | fertig | 38 s | 13.8 GB | [1920×1088](http://127.0.0.1:8189/files/studio/zimage_00046_.png) |  |
| 4 | Z-Image-Turbo (lokal) | 16:9 · 2 MP · steps 8 · cfg 1 · shift 3 · seed 2 · res_multistep · simple | fertig | 38 s | 13.8 GB | [1920×1088](http://127.0.0.1:8189/files/studio/zimage_00047_.png) | verwaschen? (Kontrast 11) |
| 5 | Z-Image-Turbo (lokal) | 16:9 · 2 MP · steps 8 · cfg 1 · shift 3 · seed 3 · res_multistep · simple | fertig | 38 s | 13.8 GB | [1920×1088](http://127.0.0.1:8189/files/studio/zimage_00048_.png) |  |

Befund-Prüfung: „fast schwarz“ = mittlere Helligkeit < 6, „einfarbig“ = Kontrast < 3, „Rauschen?“ = Nachbarpixel springen mehr als 0,6 × Bildkontrast (Pixelmüll). VRAM = höchster belegter Grafikspeicher, den ComfyUI während des Bildes gemeldet hat.
