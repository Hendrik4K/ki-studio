#!/bin/sh
# Git-Hook vor jedem Commit: bricht ab, wenn private Daten im Commit stecken würden.
# Einrichten: ln -sf ../../geheimnis-check-hook.sh .git/hooks/pre-commit
exec python3 -I "$(git rev-parse --show-toplevel)/geheimnis-check.py"
