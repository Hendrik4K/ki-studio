#!/usr/bin/env python3
"""Geheimnis-Check für das öffentliche KI-Studio-Repo.

Sucht in dem, was ins Repo käme, nach Schlüsseln, Passwörtern, Zugangsdaten und privaten Daten.
Gibt nie den gefundenen Wert aus, nur Datei, Zeile und Art des Treffers.

  python3 -I geheimnis-check.py            prüft die zum Commit vorgemerkten Dateien (so läuft der Hook)
  python3 -I geheimnis-check.py --alles    prüft alle Dateien im Repo
  python3 -I geheimnis-check.py --verlauf  prüft jede Fassung jeder Datei im ganzen Git-Verlauf

Hook einrichten (einmal):  ln -sf ../../geheimnis-check-hook.sh .git/hooks/pre-commit
Eigene Sperrwörter (z. B. Adressen, Namen) kommen in .git/info/geheim-muster, eine Zeile pro Wort.
Diese Datei liegt nur auf diesem PC und kommt nie ins Repo.
Rückgabe: 0 = sauber, 1 = Treffer (Commit wird abgebrochen).
"""
import math
import os
import re
import subprocess
import sys
from collections import Counter

TOP = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True).stdout.strip()


def git(*args):
    return subprocess.run(["git", "-C", TOP, *args], capture_output=True).stdout


# Dateinamen, die nie ins Repo gehören
VERBOTENE_NAMEN = re.compile(
    r"(^|/)(\.env(\..*)?|studio-daten[^/]*|.*\.(pem|key|p12|pfx|kdbx|sqlite3?|db)"
    r"|id_(rsa|ed25519|ecdsa|dsa)(\.pub)?|known_hosts|authorized_keys|schluessel\.txt|chat\.json"
    r"|labor-zugang[^/]*|.*credentials\.json|\.netrc|\.npmrc|\.pypirc)$", re.I)

# Inhalte, die auf Geheimnisse oder private Daten hindeuten
MUSTER = [
    # zusammengesetzt, damit dieses Skript sich nicht selbst meldet
    ("privater Schlüssel", re.compile(rb"-----BEGIN[ A-Z]*PRIVATE KEY-----|" + b"b3BlbnNzaC1" + b"rZXktdjE")),
    ("SSH-Schlüssel-Zeile (authorized_keys/known_hosts)",
     re.compile(rb"(?:ssh-(?:ed25519|rsa|dss)|ecdsa-sha2-nistp\d+) AAAA[0-9A-Za-z+/=]{40,}")),
    ("AWS-Schlüssel", re.compile(rb"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("GitHub-Token", re.compile(rb"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})")),
    ("Anthropic-/OpenAI-Schlüssel", re.compile(rb"\bsk-(?:ant-|proj-)?[A-Za-z0-9_\-]{20,}")),
    ("Google-Schlüssel", re.compile(rb"\bAIza[0-9A-Za-z_\-]{30,}")),
    ("Slack-Token", re.compile(rb"\bxox[baprs]-[A-Za-z0-9-]{10,}")),
    ("Hugging-Face-Token", re.compile(rb"\bhf_[A-Za-z0-9]{30,}")),
    ("Replicate-Token", re.compile(rb"\br8_[A-Za-z0-9]{30,}")),
    ("Stripe-Schlüssel", re.compile(rb"\b[sr]k_live_[A-Za-z0-9]{16,}")),
    ("JWT-Token", re.compile(rb"\beyJ[A-Za-z0-9_\-]{10,}\.eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}")),
    ("fal-Schlüssel", re.compile(rb"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{32}\b")),
    ("Adresse mit Passwort", re.compile(rb"[a-z][a-z0-9+.-]*://[^/\s:@\"'<>]+:[^/\s@\"'<>]+@[A-Za-z0-9.-]+")),
    ("E-Mail-Adresse", re.compile(rb"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}\b")),
    ("IP-Adresse", re.compile(rb"(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])")),
    ("Passwort/Schlüssel im Klartext", re.compile(
        rb"(?i)(?:passw(?:or)?d|passwort|kennwort|secret|token|api[_-]?key|apikey|schl(?:ue|\xc3\xbc)ssel)"
        rb"[\"']?\s*[:=]\s*[\"']([^\"'\s]{8,})[\"']")),
    ("sshpass mit Passwort", re.compile(rb"sshpass\s+-p\s*\S+")),
]

# Erlaubt: offensichtliche Test- und Beispielwerte, GitHub-Noreply, CSS-@-Regeln, Bild-@2x
ERLAUBT_WERT = re.compile(r"(?i)test|example|beispiel|dummy|fake|platzhalter|placeholder|x{6,}|\*{3,}|<|\$\{?\w")
ERLAUBT_MAIL = re.compile(r"(?i)noreply@anthropic\.com$|@users\.noreply\.github\.com$|@example\.(com|org|net)$"
                          r"|@\d+x\.|^[^@]+@(media|import|font-face|keyframes|supports|layer|tailwind|apply)")
ERLAUBT_IP = {"127.0.0.1", "0.0.0.0", "255.255.255.255", "1.1.1.1", "8.8.8.8"}


def entropie(s):
    n = len(s)
    return -sum(v / n * math.log2(v / n) for v in Counter(s).values()) if n else 0


def eigene_muster():
    """Sperrwörter aus .git/info/geheim-muster und die Adresse aus dem Git-Filter laboradresse."""
    werte = []
    pfad = os.path.join(TOP, ".git", "info", "geheim-muster")
    if os.path.exists(pfad):
        for zeile in open(pfad, encoding="utf-8"):
            zeile = zeile.strip()
            if zeile and not zeile.startswith("#"):
                werte.append(zeile.encode())
    filt = git("config", "filter.laboradresse.clean").decode()
    for m in re.finditer(r"s/((?:\d+\\\.){3}\d+)/", filt):
        werte.append(m.group(1).replace("\\", "").encode())
    return werte


def ip_harmlos(ip, pfad):
    teile = [int(x) for x in ip.split(".")]
    if any(t > 255 for t in teile) or ip in ERLAUBT_IP:
        return True
    # 127.x.x.x ist immer der eigene PC; 0.x.x.x sind Versionsnummern wie "0.6.0.0"
    if teile[0] in (0, 127):
        return True
    # Versionsnummern und SVG-Pfade sehen wie IPs aus
    return pfad.endswith((".svg", ".lock", ".yaml", "pnpm-lock.yaml")) or "requirements" in pfad or "pip-" in pfad


def pruefe(pfad, daten, eigene):
    treffer = []
    if VERBOTENE_NAMEN.search(pfad):
        treffer.append((0, "verbotener Dateiname"))
    binaer = b"\x00" in daten[:8000]
    zeilen_start = None

    def zeile(pos):
        return daten.count(b"\n", 0, pos) + 1

    for wert in eigene:
        pos = daten.find(wert)
        if pos >= 0:
            treffer.append((zeile(pos), "eigenes Sperrwort (aus .git/info/geheim-muster oder Git-Filter)"))
    muster = MUSTER[:1] if binaer else MUSTER
    for art, rx in muster:
        for m in rx.finditer(daten):
            wert = (m.group(1) if m.groups() else m.group(0)).decode("utf-8", "replace")
            if art == "E-Mail-Adresse" and ERLAUBT_MAIL.search(wert):
                continue
            if art == "IP-Adresse" and ip_harmlos(wert, pfad):
                continue
            if art not in ("privater Schlüssel", "E-Mail-Adresse", "IP-Adresse") and ERLAUBT_WERT.search(wert):
                continue
            if art == "Passwort/Schlüssel im Klartext" and (
                    entropie(wert) < 3.0 or re.fullmatch(r"[a-z_.\-]+|[A-Z_]+|[a-z]+(?:[A-Z][a-z]+){1,3}", wert)):
                continue
            treffer.append((zeile(m.start()), art))
    return treffer


def dateien(modus):
    if modus == "--verlauf":
        gesehen = set()
        for z in git("rev-list", "--all", "--objects").decode("utf-8", "replace").splitlines():
            sha, _, pfad = z.partition(" ")
            if pfad and sha not in gesehen and git("cat-file", "-t", sha).strip() == b"blob":
                gesehen.add(sha)
                yield pfad, sha, git("cat-file", "-p", sha)
    elif modus == "--alles":
        for pfad in git("ls-files", "-z").decode().split("\0"):
            if pfad:
                yield pfad, "", git("show", f":{pfad}")
    else:  # vorgemerkt: genau das, was der Commit enthalten würde (nach dem Git-Filter)
        for pfad in git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z").decode().split("\0"):
            if pfad:
                yield pfad, "", git("show", f":{pfad}")


def main():
    modus = sys.argv[1] if len(sys.argv) > 1 else "--vorgemerkt"
    eigene = eigene_muster()
    alle = []
    for pfad, sha, daten in dateien(modus):
        if len(daten) > 20_000_000:
            alle.append((pfad, sha, 0, "Datei über 20 MB – bitte von Hand prüfen"))
            continue
        for nr, art in pruefe(pfad, daten, eigene):
            alle.append((pfad, sha, nr, art))
    if not alle:
        print("Geheimnis-Check: sauber.")
        return 0
    print("Geheimnis-Check: STOPP – mögliche private Daten gefunden (Werte werden nicht gezeigt):")
    for pfad, sha, nr, art in sorted(set(alle)):
        ort = f"{pfad}:{nr}" if nr else pfad
        print(f"  {ort}{'  (Fassung ' + sha[:8] + ')' if sha else ''}  →  {art}")
    print("Bitte Wert entfernen oder durch einen Platzhalter ersetzen. Nur mit Hendriks Ja:"
          " git commit --no-verify")
    return 1


if __name__ == "__main__":
    sys.exit(main())
