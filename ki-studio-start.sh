#!/bin/sh
# Startet das KI-Studio: Brücke, Ollama und Studio im Hintergrund, ComfyUI mit Ladebalken und Symbol
# im Infobereich. Sobald ComfyUI bereit ist, öffnet sich das Studio im Browser.
# Mit --autostart (Anmeldung, ~/.config/autostart/comfyui.desktop): alles still starten, kein Browser.
DIR="$HOME/ki-studio"
RUN="${XDG_RUNTIME_DIR:-/tmp}"
laeuft() { ss -ltn "sport = :$1" | grep -q LISTEN; }

laeuft 8189 || setsid python3 -I "$DIR/comfy-bruecke.py" >"$RUN/comfy-bruecke.log" 2>&1 &
# Ollama für die Code-Modelle, nur lokal und nur auf der RX 7800 XT.
# Die offizielle Version in ~/.local/opt/ollama ist neuer als die von Fedora (für neue Modelle nötig).
OLLAMA="$HOME/.local/opt/ollama/bin/ollama"
[ -x "$OLLAMA" ] || OLLAMA=ollama
laeuft 11434 || HIP_VISIBLE_DEVICES=0 OLLAMA_HOST=127.0.0.1:11434 setsid "$OLLAMA" serve >"$RUN/ollama.log" 2>&1 &
# -H 127.0.0.1: nur von diesem PC aus erreichbar, nicht aus dem Netzwerk
laeuft 3000 || setsid pnpm --dir "$DIR/studio" start -H 127.0.0.1 >"$RUN/ki-studio.log" 2>&1 &

# höchstens 15 Sekunden warten, bis das Studio antwortet
i=0
while ! laeuft 3000 && [ $i -lt 30 ]; do sleep 0.5; i=$((i + 1)); done

export COMFYUI_OPEN_URL=http://127.0.0.1:3000
exec python3 -I "$DIR/comfyui-tray.py" "$@"
