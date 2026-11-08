# Testbericht Videomodelle – 05.11.2026

Testauftrag `videotest.py`, gestartet 06:04, Dauer 9 min. Alle Videos liegen im Verlauf im Projekt „Videotest 05.11.2026“, Bildstreifen in `forschung/videotest/`.

**3 Aufträge: 0 fertig, 3 gescheitert, 0 abgelehnt, 0 mit auffälligem Video.**

| # | Modell | Einstellungen | Bilder | Status | Dauer | VRAM | Video | Befund |
|---|---|---|---|---|---|---|---|---|
| 1 | Wan 2.2 5B (lokal) | 16:9 · 480p · 5 s · steps 20 · cfg 5 · shift 8 · uni_pc · simple | – | fehler | 374 s | 10.1 GB |  | ComfyUI-Fehler: CUDA out of memory. Tried to allocate 6.33 GiB. GPU 0 has a total capacity of 15.98 GiB of which 2.82 GiB is free. Of the allocated memory 9.31 GiB is allocated by PyTorch, and 3.15 GiB is reserved by PyTorch but unallocated. If reserved but unallocated memory is large try setting PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True to avoid fragmentation.  See documentation for Memory Management  (https://docs.pytorch.org/docs/stable/notes/cuda.html#optimizing-memory-usage-with-pytorch-cuda-alloc-conf)
This error means you ran out of memory on your GPU.

TIPS: If the workflow worked before you might have accidentally set the batch_size to a large number. |
| 2 | Wan 2.2 5B (lokal) | 9:16 · 480p · 3 s · steps 20 · cfg 5 · shift 8 · euler · normal | – | fehler | 160 s | 10.5 GB |  | ComfyUI-Fehler: CUDA out of memory. Tried to allocate 6.33 GiB. GPU 0 has a total capacity of 15.98 GiB of which 2.80 GiB is free. Of the allocated memory 9.31 GiB is allocated by PyTorch, and 3.15 GiB is reserved by PyTorch but unallocated. If reserved but unallocated memory is large try setting PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True to avoid fragmentation.  See documentation for Memory Management  (https://docs.pytorch.org/docs/stable/notes/cuda.html#optimizing-memory-usage-with-pytorch-cuda-alloc-conf)
This error means you ran out of memory on your GPU.

TIPS: If the workflow worked before you might have accidentally set the batch_size to a large number. |
| 3 | Wan 2.2 5B (lokal) | 1:1 · 480p · 2 s · steps 10 · cfg 1 · shift 1 · dpmpp_2m · beta | – | fehler | 36 s | 12.3 GB |  | ComfyUI-Fehler: CUDA out of memory. Tried to allocate 6.75 GiB. GPU 0 has a total capacity of 15.98 GiB of which 2.64 GiB is free. Of the allocated memory 9.28 GiB is allocated by PyTorch, and 3.35 GiB is reserved by PyTorch but unallocated. If reserved but unallocated memory is large try setting PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True to avoid fragmentation.  See documentation for Memory Management  (https://docs.pytorch.org/docs/stable/notes/cuda.html#optimizing-memory-usage-with-pytorch-cuda-alloc-conf)
This error means you ran out of memory on your GPU.

TIPS: If the workflow worked before you might have accidentally set the batch_size to a large number. |

Prüfung: Größe und Bildanzahl wie die Brücke sie rechnet (24 · Sekunden + 1 Bilder, bei einer Kette ohne die doppelten Nahtbilder); sieben gleichmäßig verteilte Bilder je Video auf „fast schwarz“ (Helligkeit < 6), „einfarbig“ (Kontrast < 3) und Rauschen (Nachbarpixel > 0,6 × Kontrast); „eingefroren?“ = keine sichtbare Bewegung zwischen diesen Bildern; Start-/Endbild = mittlere Abweichung des ersten/letzten Videobilds vom Eingangsbild (0–255, über 25 auffällig). VRAM = höchster belegter Grafikspeicher, den ComfyUI gemeldet hat.
