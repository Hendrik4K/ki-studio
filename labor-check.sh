#!/bin/sh
# Liest nur aus, ändert nichts: Grafikkarte, System, Speicher, Netzwerk.
# Das Ergebnis landet als labor-check-ergebnis.txt neben diesem Skript (also auf dem USB-Stick).
cd "$(dirname "$0")" || exit 1
{
  echo "=== Rechner ===";       hostname; date
  echo "=== System ===";        grep PRETTY_NAME /etc/os-release; uname -r
  echo "=== Desktop ===";       echo "$XDG_CURRENT_DESKTOP ($XDG_SESSION_TYPE)"
  echo "=== Grafikkarten ===";  lspci | grep -i -E "vga|3d|display"
  echo "=== ROCm ===";          command -v rocm-smi >/dev/null && rocm-smi --showproductname --showmeminfo vram 2>&1 | grep -v "^=*$" || echo "rocm-smi nicht installiert"
  for d in /sys/class/drm/card*/device; do
    [ -r "$d/mem_info_vram_total" ] && echo "$(basename "$(dirname "$d")"): VRAM $(( $(cat "$d/mem_info_vram_total") / 1048576 )) MB"
  done
  echo "=== GPU-Zugriff ===";   ls -l /dev/kfd /dev/dri/renderD* 2>&1; id -nG
  echo "=== Prozessor ===";     lscpu | grep -E "Model name|Modellname|^CPU\(s\)"
  echo "=== RAM ===";           free -h | head -2
  echo "=== Festplatte ===";    df -h "$HOME" | tail -1
  echo "=== Python ===";        python3 --version 2>&1
  echo "=== SSH ===";           systemctl is-active sshd 2>&1; systemctl is-active ssh 2>&1
  echo "=== Netzwerk ===";      hostname -I
  echo "=== GPU gerade belegt? ==="; for d in /sys/class/drm/card*/device; do
    [ -r "$d/gpu_busy_percent" ] && echo "$(basename "$(dirname "$d")"): Last $(cat "$d/gpu_busy_percent") %, VRAM belegt $(( $(cat "$d/mem_info_vram_used") / 1048576 )) MB"
  done
} > labor-check-ergebnis.txt 2>&1
echo "Fertig! Ergebnis: $(pwd)/labor-check-ergebnis.txt"
