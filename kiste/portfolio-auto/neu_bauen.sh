#!/bin/bash
# Vorgebaute Figuren neu bauen (30.11.2026: Textur-Suche repariert). Je Name: neu bauen nach <name>.neu.blend, nur bei
# Erfolg die alte .blend ersetzen. Nur Prozessor, nice 15, 4 gleichzeitig.  neu_bauen.sh liste.txt
B=$HOME/ki-studio/Bibliothek/DAZ/Blender; L=$HOME/.local/state/ki-portfolio-auto/vorbau
eins() {
  n="$1"; [ -f "$B/$n.rezept.json" ] || return
  OCIO=$HOME/ki-studio/kleidung3d/ocio/config.ocio nice -n 15 blender --background --threads 8 \
    --python "$HOME/ki-studio/blender/daz/daz_figur.py" -- "$B/$n.rezept.json" "$B/$n.neu.blend" > "$L/$n.neu.log" 2>&1
  if [ $? -eq 0 ] && [ -s "$B/$n.neu.blend" ]; then mv "$B/$n.neu.blend" "$B/$n.blend"; rm -f "$B/$n.neu.blend1"
    echo "$(date +%H:%M) $n neu, fehlende Texturen: $(grep -c 'Textur fehlt' "$L/$n.neu.log")"
  else rm -f "$B/$n.neu.blend" "$B/$n.neu.blend1"; echo "$(date +%H:%M) $n FEHLER (alte Figur bleibt)"; fi
}
export -f eins; export B L
xargs -a "$1" -P 4 -I{} bash -c 'eins {}'
echo "$(date +%H:%M) Neubau fertig"
