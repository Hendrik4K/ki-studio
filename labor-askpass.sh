#!/bin/sh
# Von ssh aufgerufen (SSH_ASKPASS): zeigt Passwort-/Rückfrage-Fenster der Labor-Zentrale.
exec python3 -I "$HOME/ki-studio/labor-zentrale.py" --askpass "$1"
