#!/usr/bin/env python3
"""KI_User-Block für die Live-Anzeige (28.11.2026, Hendrik: „zeig die Live-Daten von KI_User an, dass man ihn
tracken kann“). Nur Metadaten, die jedes Konto sehen kann (/sys/class/kfd, ps) – keine Dateien von KI_User.
Führt nebenbei ein Protokoll seiner GPU-Sitzungen: ki_user.log (Start/Ende/VRAM-Spitze) und ki_user_sitzungen.json."""
import json
import os
import subprocess
import time

import gemeinsam as g

STAND = g.pfad("ki_user_sitzungen.json")
LOG = "ki_user.log"
SCHWELLE_GB = 1.0
ENDE_NACH_S = 60


def ps(pid, felder):
    r = subprocess.run(["ps", "-o", felder, "-p", str(pid)], capture_output=True, text=True)
    return r.stdout.strip()


def dauer(s):
    s = int(s)
    return f"{s // 86400} T {s % 86400 // 3600} h {s % 3600 // 60:02d} min" if s >= 86400 else \
        f"{s // 3600} h {s % 3600 // 60:02d} min"


def main():
    jetzt = time.time()
    st = g.json_datei(STAND, {}) or {}
    procs = [(p, gb) for p, konto, gb in g.gpu_prozesse() if konto == g.FREMDES_KONTO]
    vram = round(sum(gb for _, gb in procs), 1)
    zeilen = []
    for p, gb in procs:
        info = ps(p, "etimes=,pcpu=,rss=,args=").split(None, 3)
        if len(info) < 4:
            continue
        et, cpu, rss, args = info
        zeilen.append(f"  PID {p:<7} läuft {dauer(et):>16}   VRAM {gb:5.1f} GB   CPU {cpu:>5} %   "
                      f"RAM {int(rss) // 1048576} GB   {args[:38]}")
    s = st.get("aktiv")
    if vram >= SCHWELLE_GB:
        st["zuletzt_aktiv"] = jetzt
        if not s:  # neue Sitzung; Start = ältester GPU-Prozess
            start = jetzt - max((int(ps(p, "etimes=") or 0) for p, _ in procs), default=0)
            s = st["aktiv"] = {"start": start, "spitze_gb": vram}
            g.log(LOG, f"KI_User beginnt GPU-Sitzung (Start {time.strftime('%d.%m. %H:%M:%S', time.localtime(start))},"
                       f" {vram} GB)")
        s["spitze_gb"] = max(s["spitze_gb"], vram)
    elif s and jetzt - st.get("zuletzt_aktiv", 0) > ENDE_NACH_S:
        s["ende"] = st["zuletzt_aktiv"]
        st.setdefault("sitzungen", []).append(s)
        st["aktiv"] = s = None
        g.log(LOG, f"KI_User beendet GPU-Sitzung nach {dauer(st['sitzungen'][-1]['ende'] - st['sitzungen'][-1]['start'])}, "
                   f"Spitze {st['sitzungen'][-1]['spitze_gb']} GB")
    json.dump(st, open(STAND, "w"), indent=1)
    # heute (ab 0 Uhr) belegte Stunden
    heute = time.mktime(time.strptime(time.strftime("%Y-%m-%d"), "%Y-%m-%d"))
    alle = st.get("sitzungen", []) + ([{**s, "ende": jetzt}] if s else [])
    heute_h = sum(max(0, x["ende"] - max(x["start"], heute)) for x in alle) / 3600
    print("\033[1;35m◆ KI_User (freier Bereich):\033[0m", end=" ")
    if s:
        print(f"\033[1;31mbelegt die Karte seit {time.strftime('%d.%m. %H:%M', time.localtime(s['start']))}"
              f" = {dauer(jetzt - s['start'])}\033[0m   VRAM jetzt {vram} GB, Spitze {s['spitze_gb']} GB")
    else:
        frei = jetzt - st.get("zuletzt_aktiv", jetzt)
        print(f"\033[1;32mkeine GPU-Nutzung\033[0m" + (f" – seit {dauer(frei)}" if frei > 0 else ""))
    print("\n".join(zeilen) or "  (keine GPU-Prozesse)")
    print(f"  heute belegt: {heute_h:.1f} h   protokollierte Sitzungen: {len(st.get('sitzungen', []))}"
          f"   Protokoll: ~/.local/state/ki-portfolio-auto/ki_user.log")


if __name__ == "__main__":
    main()
