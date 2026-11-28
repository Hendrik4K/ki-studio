#!/bin/bash
# Kette der Nachtschicht (28.11.2026): läuft ohne Rückfragen durch; jeder Schritt hat seine eigenen Schutzregeln.
set -u
HIER=$(cd "$(dirname "$0")" && pwd); cd "$HIER"
LIVE=~/.local/state/ki-live.txt; LOG=~/.local/state/ki-portfolio-auto/kette.log
NS="$HOME/ki-studio/Ergebnisse/KI-Vergleiche/2026-11-28 Nachtschicht (KI-Kiste)"; mkdir -p "$NS"
log() { echo "$(date '+%F %T') $*" >> "$LOG"; echo "$*" > "$LIVE"; }
log "Kette: warte auf das Ende des Benchmarks"
while systemctl --user is-active -q ki-benchmark; do sleep 20; done
# 1. neue Fassung (PC-Stand 650d8b3 + kiste) – nur bei zweimal leerer Warteschlange
ID=kiste-20261128-37f0dba
for i in 1 2 3 4 5 6; do
  if python3 -c "import gemeinsam as g,sys,time; a=g.warteschlangen()[0]; time.sleep(20); sys.exit(0 if a and g.warteschlangen()[0] else 1)"; then
    log "Spiele neue Studio-Fassung $ID ein"
    T=$(date +%Y%m%d-%H%M); mkdir -p ~/ki-studio/sicherungen/vor-$ID-$T
    cp -a ~/ki-studio/comfy-bruecke.py ~/ki-studio/blender ~/ki-studio/sicherungen/vor-$ID-$T/
    readlink ~/ki-studio-app/current > ~/ki-studio/sicherungen/vor-$ID-$T/vorherige-fassung.txt
    echo $ID > ~/ki-studio-app/bau/neue-fassung.txt
    bash ~/ki-studio-app/bau/einspielen-$ID.sh >> "$LOG" 2>&1 && log "Fassung $ID läuft" || log "FEHLER beim Einspielen von $ID"
    sleep 15; break
  fi
  sleep 60
done
# 2. Seed-Jagd MiniMax (4 Motive × 6 Seeds)
log "Seed-Jagd MiniMax: Editorial, Uhr, Architektur, Kathedrale × 6 Seeds"
PA_MM_MOTIVE=01,02,03,05 PA_MM_SEEDS=11,23,42,101,777,2027 PA_MM_ORDNER="10 Seed-Jagd MiniMax" \
  python3 -u minimax.py "$NS" >> "$LOG" 2>&1; log "Seed-Jagd Rückgabe $?"
# 3. Clips, Render vs. KI, Drehteller
log "Nachtschicht: Showcase-Clips (LTX/Wan), Render vs. KI, 3D-Drehteller"
python3 -u nachtschicht.py "$NS" clips render drehteller >> "$LOG" 2>&1; log "Nachtschicht Rückgabe $?"
log "Kette fertig – Claude sichtet, wählt die Gewinner, macht Druckfassungen und trägt den Verlauf ein"
