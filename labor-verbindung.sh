#!/bin/sh
# Verbindung zum Labor-PC "kiste" für das KI-Studio (benutzt von Brücke und Labor-Zentrale).
#
#   labor-verbindung.sh tunnel-an       Tunnel 127.0.0.1:8288 -> kiste:127.0.0.1:8190 (Studio-ComfyUI) aufbauen
#   labor-verbindung.sh tunnel-aus      Tunnel schließen
#   labor-verbindung.sh tunnel-status   an | aus
#   labor-verbindung.sh start|stop|status|werte|modelle   Studio-ComfyUI auf kiste steuern bzw. Werte/Modelle lesen
#   labor-verbindung.sh antwort "<Text>" | gelesen       Mini-Chat: auf die Nachricht aus dem SSH-Kontrollfenster antworten
#   labor-verbindung.sh trennen | verbinden              Tunnel bewusst trennen (nichts baut ihn wieder auf) bzw. wieder erlauben
#
# Der Dienst-Schlüssel ~/.ssh/labor_dienst darf auf kiste NUR diesen Tunnel öffnen und
# ~/studio-comfy/labor-dienst.sh mit einem dieser vier Befehle aufrufen – sonst nichts.
# Pausiert (Absprache mit den Professoren, 01.11.2026): solange es diese Datei gibt, verbindet sich nichts mit kiste.
# Wieder erlauben: rm ~/ki-studio/LABOR-PAUSIERT (und die Schlüssel aus sicherungen/labor-pausiert/ssh zurücklegen)
if [ -e "$HOME/ki-studio/LABOR-PAUSIERT" ]; then
    echo "Labor-PC ist pausiert (~/ki-studio/LABOR-PAUSIERT)" >&2
    exit 1
fi
HOST=LABOR-PC-ADRESSE
USER=KI_User
SOCK="${XDG_RUNTIME_DIR:-/tmp}/labor-tunnel.sock"
# Gibt es diese Datei, bleibt kiste getrennt – bis „verbinden“ oder bis zum Neustart (liegt im Arbeitsspeicher)
GETRENNT="${XDG_RUNTIME_DIR:-/tmp}/labor-getrennt"
OPTS="-i $HOME/.ssh/labor_dienst -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=8
      -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes"

tunnel_an() {
    [ -e "$GETRENNT" ] && { echo "Labor-PC bewusst getrennt (labor-verbindung.sh verbinden)" >&2; return 1; }
    ssh -S "$SOCK" -O check "$USER@$HOST" 2>/dev/null && return 0
    # -f: läuft im Hintergrund weiter, auch wenn Brücke oder Labor-Zentrale neu starten
    # shellcheck disable=SC2086
    ssh -M -S "$SOCK" -f -N -L 127.0.0.1:8288:127.0.0.1:8190 $OPTS "$USER@$HOST" </dev/null >/dev/null 2>&1
    ssh -S "$SOCK" -O check "$USER@$HOST" 2>/dev/null || { echo "Labor-PC nicht erreichbar" >&2; return 1; }
}

case "$1" in
    tunnel-an) tunnel_an ;;
    tunnel-aus) ssh -S "$SOCK" -O exit "$USER@$HOST" 2>/dev/null; echo aus ;;
    trennen) touch "$GETRENNT"; ssh -S "$SOCK" -O exit "$USER@$HOST" 2>/dev/null; echo getrennt ;;
    verbinden) rm -f "$GETRENNT"; tunnel_an && echo an ;;
    tunnel-status) ssh -S "$SOCK" -O check "$USER@$HOST" 2>/dev/null && echo an || echo aus ;;
    # nach dem Start ein Zeichen für die Labor-Zentrale: sie fragt dann sofort nach statt erst nach bis zu 30 s
    # shellcheck disable=SC2086
    start) tunnel_an && ssh -S "$SOCK" $OPTS "$USER@$HOST" start; rc=$?
           touch "${XDG_RUNTIME_DIR:-/tmp}/labor-gestartet"; exit $rc ;;
    # shellcheck disable=SC2086
    stop|status|werte|modelle|gelesen) tunnel_an && ssh -S "$SOCK" $OPTS "$USER@$HOST" "$1" ;;
    # Antwort auf die Nachricht aus dem SSH-Kontrollfenster: der Text ist auf kiste nur Daten
    # shellcheck disable=SC2086
    antwort) tunnel_an && ssh -S "$SOCK" $OPTS "$USER@$HOST" "antwort $2" ;;
    *) echo "Aufruf: $0 tunnel-an|tunnel-aus|tunnel-status|start|stop|status|werte|modelle|antwort <Text>|gelesen|trennen|verbinden" >&2; exit 2 ;;
esac
