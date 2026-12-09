#!/bin/sh
# Startet ComfyUI auf der RX 7800 XT (nur lokal erreichbar: http://127.0.0.1:8188)
cd "$HOME/ki-studio/ComfyUI" || exit 1
export HIP_VISIBLE_DEVICES=0   # nur die RX 7800 XT, nicht die Prozessorgrafik
# schnelle Attention (Flash) für RX-7000-Karten freischalten, ohne sie ist Video-KI viel langsamer
export TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL=1
# Dauerlast vermeiden (Befund 07.11.2026): torch lädt den ROCm-Profiler immer mit; angemeldet lässt er einen
# ROCm-Thread pausenlos einen CPU-Kern belegen (Leerlauf ~31 K wärmer, ~6,5 W mehr). Abschalten kostet kein
# Tempo, nur GPU-Profiling (torch.profiler, rocprofv3) geht dann nicht. Die Variable ist nicht offiziell
# dokumentiert: nach torch-/ROCm-Updates prüfen (rocm_thread_test.py), Befund und Test:
# ~/Schreibtisch/Linux Tune/CPU-Kühlung/ROCM-DAUERLAST.md
export ROCPROFILER_REGISTER_ENABLED=0
# Stabilität: Am 30.10. hat das Auslagern großer Modelle (Qwen-Image, 20 GB) über gepinnten Speicher
# einen Grafikkarten-Absturz ausgelöst (SDMA page fault -> GPU-Reset -> Desktop weg). Deshalb:
#   --disable-pinned-memory / --disable-async-offload: sicherer Kopierweg zwischen RAM und Grafikkarte
#   --reserve-vram 5: 5 GB Grafikspeicher bleiben immer für den Bildschirm frei (26.11.: mit 1,5 GB zweimal
#     Desktop-Absturz „amdgpu: Not enough memory for command submission“ bei FLUX 3 Klein / Krea 2;
#     30.11.: mit 3 GB dieselbe Meldung bei Wan-2.2-5B-Videos, danach PC eingefroren; 02.12.: mit 4 GB
#     dieselbe Meldung bei FLUX 3 Klein mit Referenzbildern (Shots), danach PC eingefroren)
#   --disable-dynamic-vram: Modelltest 5.11.: Z-Image (12 GB) mit 2 MP lieferte mit „dynamic VRAM“ zufällig
#     Falschfarben-Müll, auch mit den Standardwerten – gleicher Seed mal heil, mal kaputt, je länger ComfyUI
#     lief, desto öfter (zuletzt 5 von 5). Ohne: 10 von 10 heil, gleicher Seed = gleiches Bild; dafür etwa
#     ein Drittel langsamer. ComfyUI 0.43 warnt, dass der Schalter „bald entfernt“ wird – nach einem Update
#     prüfen, ob er noch angenommen wird (sonst startet ComfyUI nicht) und Z-Image mit 2 MP gegentesten:
#     (das Testskript modelltest.py ist entfernt, steht aber im git-Verlauf vor 0dd936a)
#   --cache-ram 16: Bildtest 7.11.: Linux hat ComfyUI wegen vollem Arbeitsspeicher beendet (ComfyUI hielt 28 GB
#     Modelle im RAM, dazu liefen andere Programme). ComfyUI gibt seinen Zwischenspeicher nach jedem Rechenschritt
#     frei, sobald weniger als so viele GB RAM frei sind – Vorgabe wären 6 GB (10 %), jetzt 16 GB Abstand.
exec ./venv/bin/python main.py --listen 127.0.0.1 --port 8188 \
    --disable-pinned-memory --disable-async-offload --reserve-vram 5 --disable-dynamic-vram --cache-ram 16 "$@"
