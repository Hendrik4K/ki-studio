#!/bin/sh
# Eigenes Claude-App-Fenster; verwendet ausschließlich den lokalen Studio-Dienst.
set -eu
STUDIO_DIR=/home/hendrik/ki-studio/studio
STUDIO_URL=http://127.0.0.1:3000
APP_URL="$STUDIO_URL/claude-konsole"
RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp/ki-studio-$(id -u)}"
APP_PROFILE="${XDG_DATA_HOME:-$HOME/.local/share}/ki-studio/claude-konsole-browser"
mkdir -p "$RUNTIME_DIR"

fehler() {
  /usr/bin/notify-send --app-name="Claude-Konsole" --icon=dialog-error \
    "Claude-Konsole" "$1" || true
  exit 1
}
port_offen() { /usr/bin/ss -H -ltn 'sport = :3000' | /usr/bin/rg -q .; }

[ -x /usr/bin/google-chrome ] || fehler "Google Chrome für das App-Fenster fehlt."
# Beim Mehrfachklick wird nur der bestehende lokale Dienst verwendet.
exec 9>"$RUNTIME_DIR/claude-konsole-start.lock"
/usr/bin/flock -w 60 9 || fehler "Ein anderer Start läuft noch. Bitte kurz warten."
if ! port_offen; then
  if [ "$(/usr/bin/systemctl --user show --property=LoadState --value ki-studio-oberflaeche.service 2>/dev/null || true)" = loaded ]; then
    /usr/bin/systemctl --user start ki-studio-oberflaeche.service || \
      fehler "Der lokale Konsolendienst ließ sich nicht starten. Bitte Ki-studio prüfen lassen."
  else
    # Temporäre Studio-Einheiten verschwinden nach dem Stoppen; nur diese neu anlegen.
    /usr/bin/systemd-run --user --unit=ki-studio-oberflaeche \
      --description="KI-Studio Oberfläche" --collect --working-directory="$STUDIO_DIR" \
      /usr/bin/pnpm --dir "$STUDIO_DIR" start -H 127.0.0.1 || \
      fehler "Der lokale Konsolendienst ließ sich nicht starten. Bitte Ki-studio prüfen lassen."
  fi
fi

VERSUCH=0
until /usr/bin/curl --fail --silent --output /dev/null --max-time 2 "$STUDIO_URL/"; do
  VERSUCH=$((VERSUCH + 1))
  [ "$VERSUCH" -lt 20 ] || fehler "Der lokale Konsolendienst antwortet nicht."
  sleep 1
done
STATUS=$(/usr/bin/curl --silent --output /dev/null --write-out '%{http_code}' --max-time 5 "$APP_URL" || true)
[ "$STATUS" = 200 ] || \
  fehler "Die eigene Claude-App ist noch nicht bereit (HTTP $STATUS). Bitte Ki-studio den neuen Stand bauen lassen."
/usr/bin/flock -u 9
exec 9>&-

# Eigenes Profil und Fenster, ohne bestehende Browser-Anmeldungen zu kopieren.
mkdir -p "$APP_PROFILE"
chmod 700 "$APP_PROFILE"
exec /usr/bin/google-chrome \
  --app="$APP_URL" \
  --user-data-dir="$APP_PROFILE" \
  --class=claude-konsole \
  --no-first-run \
  --no-default-browser-check \
  --window-size=1120,900 \
  >>"$RUNTIME_DIR/claude-konsole-fenster.log" 2>&1
