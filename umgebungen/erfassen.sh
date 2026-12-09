#!/bin/bash
# Erfasst den Stand dieses Rechners für WIEDERHERSTELLEN.md: Programmversionen, Ollama-Modelle,
# Fremdprojekte mit Commit und die Paketlisten aller Python-Umgebungen. Liest nur, ändert nichts außer
# den Dateien in umgebungen/. Aufruf: ~/ki-studio/umgebungen/erfassen.sh
set -u
KI="$HOME/ki-studio"
U="$KI/umgebungen"
cd "$KI" || exit 1
heute=$(date +%F)

# --- System ---
OLLAMA="$HOME/.local/opt/ollama/bin/ollama"; [ -x "$OLLAMA" ] || OLLAMA=ollama
. /etc/os-release
{
  echo "# System beim Erfassen ($heute)"
  echo "Betriebssystem: $PRETTY_NAME · Kernel $(uname -r)"
  echo "Grafikkarte: $(lspci | grep -iE 'vga|display' | cut -d: -f3- | sed 's/^ //' | paste -sd ';')"
  echo "Arbeitsspeicher: $(free -g | awk '/Mem/{print $2}') GB"
  echo "Blender: $(blender --version 2>/dev/null | head -1)"
  m="$HOME/.config/blender/5.2/extensions/user_default/import_daz/blender_manifest.toml"
  [ -f "$m" ] && echo "DAZ-Importer (Diffeomorphic, Blender-Erweiterung import_daz): $(grep -E '^version' "$m" | cut -d'"' -f2)"
  echo "Python (System): $(python3 --version 2>&1) · Pillow und NumPy aus Fedora: $(rpm -q python3-pillow python3-numpy 2>/dev/null | paste -sd ' ')"
  echo "Node: $(node --version) · pnpm $(pnpm --version)"
  echo "ffmpeg: $(ffmpeg -version 2>/dev/null | head -1 | cut -d' ' -f3)"
  echo "Ollama: $("$OLLAMA" --version 2>/dev/null | grep -o '[0-9][0-9.]*' | head -1)"
  echo "PyTorch in ComfyUI: $(ComfyUI/venv/bin/python -c 'import torch;print(torch.__version__)' 2>/dev/null)"
  echo
  echo "## Ollama-Modelle"
  "$OLLAMA" list 2>/dev/null | awk 'NR>1{print $1"  ("$3" "$4")"}'
} > "$U/system.txt"

# --- Fremdprojekte (Git-Ordner unter ki-studio, ohne Archiv/Sicherungen/Tests) ---
{
  echo "# Fremdprojekte: Ordner · Quelle · Commit ($heute)"
  find . -mindepth 2 -maxdepth 4 -name .git \
    -not -path './.git' -not -path './Archiv/*' -not -path './sicherungen/*' -not -path './forschung/partuv-test/*' \
    -printf '%h\n' | sed 's|^\./||' | sort | while read -r d; do
      url=$(git -C "$d" remote get-url origin 2>/dev/null) || continue
      n=$(git -C "$d" status --porcelain 2>/dev/null | grep -vc '^??')
      echo "$d · $url · $(git -C "$d" rev-parse HEAD) · $n geänderte Dateien"
    done
} > "$U/fremdprojekte.txt"

# --- Python-Umgebungen ---
find . -mindepth 2 -maxdepth 3 -name pyvenv.cfg \
  -not -path './Archiv/*' -not -path './sicherungen/*' -not -path './forschung/partuv-test/*' \
  -printf '%h\n' | sed 's|^\./||' | sort | while read -r v; do
    ziel="$U/pip-${v//\//-}.txt"
    { echo "# $v · $("$v/bin/python" --version 2>&1)"; "$v/bin/python" -m pip freeze --all 2>/dev/null | grep -vE '^(pip|setuptools|wheel)=='; } > "$ziel"
    echo "erfasst: $v"
  done
echo "Fertig. Geänderte Listen mit 'git -C $KI diff --stat umgebungen' ansehen."
