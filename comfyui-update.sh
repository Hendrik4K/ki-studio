#!/bin/sh
# Aktualisiert ComfyUI auf eine stabile Version (Git-Tag, z. B. v0.43.2).
# Aufruf: comfyui-update.sh v0.43.2   – ComfyUI muss vorher beendet sein (macht das Tray-Symbol).
# Geht etwas schief, kehrt das Skript zur vorherigen Version zurück.
# Von Hand zurück:  git -C ~/ki-studio/ComfyUI checkout <alter Stand aus comfyui-update.log>
#                   ~/ki-studio/ComfyUI/venv/bin/python -m pip install -r ~/ki-studio/ComfyUI/requirements.txt
TAG="$1"
cd "$HOME/ki-studio/ComfyUI" || exit 1
PY=./venv/bin/python

echo "» $(date '+%F %T') – Update auf $TAG"
case "$TAG" in v[0-9]*) ;; *) echo "Ungültige Version: $TAG"; exit 1 ;; esac
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    echo "Abbruch: In ComfyUI wurden Dateien von Hand geändert:"
    git status --short --untracked-files=no
    exit 1
fi
OLD=$(git rev-parse HEAD)
echo "Bisheriger Stand: $OLD ($(sed -n 's/^__version__ = "\(.*\)"/\1/p' comfyui_version.py))"

echo "» Neue Version wird geladen"
git fetch --quiet --depth 1 origin tag "$TAG" || exit 1
git -c advice.detachedHead=false checkout --quiet "$TAG" || exit 1

echo "» Python-Pakete werden angepasst"
if ! "$PY" -m pip install --quiet --disable-pip-version-check -r requirements.txt; then
    echo "» Pakete fehlgeschlagen – zurück zum bisherigen Stand"
    git -c advice.detachedHead=false checkout --quiet "$OLD"
    "$PY" -m pip install --quiet --disable-pip-version-check -r requirements.txt
    exit 1
fi
echo "» Fertig: ComfyUI $TAG"
