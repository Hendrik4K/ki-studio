#!/bin/bash
# 29.11.2026: nach der Nachtschicht (ki-weiter) die Charakter-Sheets aus Hendriks Vorlagen – bis PA_ENDE.
cd "$(dirname "$0")"
L=~/.local/state/ki-portfolio-auto/weiter.log
until grep -qE "^2026-11-(29|30) .*(Nachtschicht komplett|Zeitfenster bis|Runden noch offen)" "$L"; do sleep 30; done
grep -qE "^2026-11-(29|30) .*Zeitfenster bis" "$L" && exit 0
exec /usr/bin/python3 -u charakter.py "$HOME/ki-studio/Ergebnisse/KI-Vergleiche/2026-11-29 Charakter-Sheets (KI-Kiste)"
