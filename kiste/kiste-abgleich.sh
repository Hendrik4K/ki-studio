#!/bin/bash
# KI-Kiste: bringt das KI-Studio auf den Labor-PC kiste (Konto hendrik4k) – immer mindestens der Stand dieses PCs.
#
#   kiste-abgleich.sh                 committeten Stand (git HEAD) bauen und einspielen
#   kiste-abgleich.sh --wenn-neu      nur, wenn sich HEAD seit dem letzten Abgleich geändert hat (Timer)
#   kiste-abgleich.sh --quelle DIR    einen vorbereiteten ki-studio-Ordner einspielen (Probe vor dem Commit): mit
#                                     studio/ samt eigenständigem Build, comfy-bruecke.py, comfyui-erweiterung/,
#                                     kiste/, app-symbole/, blender/, ordner-symbole.py, kleidung3d/ (Skripte), modelltraining/ (Skripte)
#
# Gebaut wird HIER (nicht auf kiste: der PC wird geteilt, und dort braucht es kein npm). Die Oberfläche kommt als
# eigenständige Fassung nach ~/ki-studio-app/releases/<stand> auf kiste; umgeschaltet wird über den Verweis
# „current“ – nur wenn der Build geklappt hat und kiste gerade nichts rechnet. Die letzten drei Fassungen bleiben.
# Daten (Ergebnisse, Verlauf, Modelle in ~/ki-studio) werden nie angefasst.
set -euo pipefail
REPO="$HOME/ki-studio"
KISTE=kiste-hendrik
CACHE="$HOME/.cache/ki-studio"
ZULETZT="$CACHE/kiste-abgleich-stand"
mkdir -p "$CACHE"
log() { echo "[kiste-abgleich] $*"; }

QUELLE=""; WENN_NEU=0
while [ $# -gt 0 ]; do
    case "$1" in
        --quelle) QUELLE="$2"; shift 2 ;;
        --wenn-neu) WENN_NEU=1; shift ;;
        *) echo "Unbekannt: $1" >&2; exit 2 ;;
    esac
done

STAND=$(git -C "$REPO" rev-parse --short HEAD)
if [ "$WENN_NEU" = 1 ] && [ -z "$QUELLE" ] && [ "$(cat "$ZULETZT" 2>/dev/null)" = "$STAND" ]; then
    exit 0  # nichts Neues
fi

ARBEIT=$(mktemp -d "${TMPDIR:-/tmp}/kiste-abgleich.XXXXXX")
trap 'rm -rf "$ARBEIT"' EXIT

if [ -n "$QUELLE" ]; then
    Q="$(cd "$QUELLE" && pwd)"
    STUDIO="$Q/studio"
    ID="probe-$(date +%Y%m%d-%H%M)"
    [ -f "$STUDIO/.next/standalone/server.js" ] || { log "In $STUDIO fehlt der eigenständige Build"; exit 1; }
else
    # Code ohne Daten, immer aus dem committeten Stand: Studio, Brücke, Hilfsordner, ComfyUI-Erweiterung, kiste-Skripte
    Q="$ARBEIT/quelle"
    mkdir -p "$Q"
    TEILE="studio comfy-bruecke.py code-werkstatt.py app-symbole blender ordner-symbole.py comfyui-erweiterung kiste kleidung3d"
    # Modelltraining: nur, wenn es committet ist (venv, Modelle und Trainingsdaten sind nie im Repo)
    git -C "$REPO" ls-files --error-unmatch modelltraining/training.py >/dev/null 2>&1 && TEILE="$TEILE modelltraining"
    git -C "$REPO" archive HEAD $TEILE | tar -x -C "$Q"
    STUDIO="$Q/studio"
    ID="$STAND-$(date +%Y%m%d-%H%M)"
    printf 'HF_API_BASE_URL=http://127.0.0.2:8199\nNEXT_PUBLIC_KI_STANDORT=ki-kiste\nNEXT_PUBLIC_COMFY_URL=http://127.0.0.2:8191\n' \
        > "$STUDIO/.env.production.local"
    log "baue Stand $STAND …"
    ( cd "$STUDIO" && pnpm install --frozen-lockfile --prefer-offline >/dev/null \
        && KI_STANDALONE=1 nice -n 10 pnpm build >"$ARBEIT/build.log" 2>&1 ) \
        || { log "Build fehlgeschlagen – kiste bleibt auf dem bisherigen Stand (siehe Protokoll):"; tail -20 "$ARBEIT/build.log"; exit 1; }
fi

# Fassung zusammenstellen: eigenständiger Server + statische Dateien
R="$ARBEIT/release/$ID/studio"
mkdir -p "$R/.next"
cp -a "$STUDIO/.next/standalone/." "$R/"
cp -a "$STUDIO/.next/static" "$R/.next/static"
cp -a "$STUDIO/public" "$R/public"
# Hendriks Profilbild ist privat und darum nicht im Repo – aus dem PC-Ordner dazulegen (sonst fehlt es auf kiste)
if [ -f "$REPO/studio/public/profilbild.jpg" ]; then cp -a "$REPO/studio/public/profilbild.jpg" "$R/public/"; fi
log "übertrage Fassung $ID …"
ssh "$KISTE" "mkdir -p ~/ki-studio-app/releases"
nice -n 10 rsync -a --bwlimit=60000 "$ARBEIT/release/$ID" "$KISTE:ki-studio-app/releases/"

# Rechnet kiste gerade? Dann nicht umschalten (ein Neustart würde laufende Aufträge abbrechen)
BESCHAEFTIGT=$(ssh "$KISTE" 'curl -s -m 5 -H "X-KI-Zugang: $(cat ~/.config/ki-studio/zugang)" http://127.0.0.2:8191/queue 2>/dev/null' \
    | python3 -c 'import json,sys
try:
    q = json.load(sys.stdin); print("ja" if q.get("queue_running") or q.get("queue_pending") else "nein")
except ValueError:
    print("nein")')
if [ "$BESCHAEFTIGT" = ja ]; then
    log "kiste rechnet gerade – Fassung liegt bereit, umgeschaltet wird beim nächsten Abgleich"
    exit 0
fi

for teil in comfy-bruecke.py comfyui-erweiterung/ki-studio-workflow kiste/ki-studio-dienst kiste/systemd-kiste; do
    [ -e "$Q/$teil" ] || { log "In der Quelle fehlt $teil – nichts umgeschaltet"; exit 1; }
done
python3 -m py_compile "$Q/comfy-bruecke.py"
grep -q 'KI_KISTE = STANDORT == "ki-kiste"' "$Q/comfy-bruecke.py" \
    || { log "Die Brücke in der Quelle kennt das Profil ki-kiste nicht – nichts umgeschaltet"; exit 1; }
scp -q "$Q/comfy-bruecke.py" "$KISTE:ki-studio/comfy-bruecke.py"
# Website-Werkstatt (Bereich Code → „Website-Ordner“): die Brücke lädt sie seit 09.12.2026 auch auf ki-kiste
if [ -f "$Q/code-werkstatt.py" ]; then python3 -m py_compile "$Q/code-werkstatt.py" && scp -q "$Q/code-werkstatt.py" "$KISTE:ki-studio/code-werkstatt.py"; fi
# augen.json/aussehen.json tragen auf kiste die Pfade des Kontos hendrik4k – nicht mit den PC-Pfaden überschreiben
rsync -a --exclude daz/augen.json --exclude daz/aussehen.json --exclude __pycache__ \
    "$Q/app-symbole" "$Q/blender" "$Q/ordner-symbole.py" "$KISTE:ki-studio/"
# 3D-Kleidung: nur die Skripte; venv/ (eigene Umgebung) und ocio/ (Verknüpfung auf das Farbprofil) bleiben auf kiste
if [ -f "$Q/kleidung3d/drapieren.py" ]; then
    rsync -a --exclude venv --exclude ocio --exclude pycache --exclude __pycache__ "$Q/kleidung3d/" "$KISTE:ki-studio/kleidung3d/"
fi
if [ -f "$Q/modelltraining/training.py" ]; then
    # Skripte des Modelltrainings (und musubi-tuner/hf, falls dabei); venv/ und modelle/ werden auf kiste einmal
    # eingerichtet (siehe LIESMICH.md) und hier nie angefasst
    rsync -a --exclude venv --exclude modelle --exclude __pycache__ --exclude '*.neu' \
        "$Q/modelltraining/" "$KISTE:ki-studio/modelltraining/"
fi
rsync -a --delete --exclude=__pycache__ "$Q/comfyui-erweiterung/ki-studio-workflow/" \
    "$KISTE:ki-studio/ComfyUI/custom_nodes/ki-studio-workflow/"
scp -q "$Q/kiste/ki-studio-dienst" "$KISTE:.local/bin/ki-studio-dienst"
scp -q "$Q/kiste/ki-gpu-verlauf" "$KISTE:.local/bin/ki-gpu-verlauf"
rsync -a "$Q/kiste/systemd-kiste/" "$KISTE:.config/systemd/user/"
ssh "$KISTE" "set -e
chmod 755 ~/.local/bin/ki-studio-dienst ~/.local/bin/ki-gpu-verlauf
systemctl --user daemon-reload
systemctl --user enable --now ki-gpu-verlauf.service >/dev/null 2>&1 || true
systemctl --user restart ki-gpu-verlauf.service || true
ln -sfn ~/ki-studio-app/releases/$ID ~/ki-studio-app/current
systemctl --user daemon-reload
for d in ki-studio-bruecke ki-studio-web; do systemctl --user is-active --quiet \$d && systemctl --user restart \$d || true; done
# nur die letzten drei Fassungen behalten
ls -1dt ~/ki-studio-app/releases/* | tail -n +4 | xargs -r rm -rf"
[ -n "$QUELLE" ] || echo "$STAND" > "$ZULETZT"
log "kiste läuft jetzt mit $ID"
