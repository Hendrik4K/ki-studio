#!/usr/bin/env python3
"""Zeigt laufende Downloads als Fortschrittsbalken am Claude-Knopf in der Taskleiste (wie bei Windows).

Jeder Download wird als kleine JSON-Datei in $XDG_RUNTIME_DIR/ki-downloads/ angemeldet:
  {"label": "Bildmodelle", "total": <Bytes>, "files": ["/pfad/zur/datei", ...], "pid": <optional>}
Gezählt wird die Größe jeder Datei – auch halbfertig (Endung .part oder Ollamas -partial).
Der Wächter setzt die Fensterangabe _NET_WM_XAPP_PROGRESS (0–100), die Cinnamons Taskleiste
als Balken zeichnet, und beendet sich, sobald nichts mehr lädt.
"""
import glob
import json
import os
import subprocess
import time

RUNTIME = os.environ.get("XDG_RUNTIME_DIR", "/tmp")
SPEC_DIR = os.path.join(RUNTIME, "ki-downloads")
WINDOW_CLASS = "com.anthropic.claude"
PROP = "_NET_WM_XAPP_PROGRESS"


def file_size(path):
    """Fertige Datei oder halbfertige Varianten (.part, Ollama: -partial, -partial-0 …)."""
    for candidate in [path, path + ".part"] + glob.glob(glob.escape(path) + "-partial*"):
        if os.path.isfile(candidate):
            return os.path.getsize(candidate)
    return 0


def alive(pid):
    if not pid:
        return True
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def read_specs():
    specs = []
    for path in glob.glob(os.path.join(SPEC_DIR, "*.json")):
        try:
            with open(path, encoding="utf-8") as fh:
                spec = json.load(fh)
        except (OSError, ValueError):
            continue
        done = sum(file_size(f) for f in spec.get("files", []))
        finished = done >= spec.get("total", 0) > 0
        if finished or not alive(spec.get("pid")):
            os.remove(path)  # fertig oder abgebrochen: nicht mehr mitzählen
            continue
        specs.append((done, spec["total"]))
    return specs


def claude_windows():
    out = subprocess.run(["wmctrl", "-lx"], capture_output=True, text=True).stdout
    return [line.split()[0] for line in out.splitlines() if WINDOW_CLASS in line.split()[2]]


def set_progress(percent):
    for window in claude_windows():
        if percent is None:
            subprocess.run(["xprop", "-id", window, "-remove", PROP], capture_output=True)
        else:
            subprocess.run(["xprop", "-id", window, "-f", PROP, "32c", "-set", PROP, str(percent)],
                           capture_output=True)


def main():
    os.makedirs(SPEC_DIR, exist_ok=True)
    idle_since = None
    try:
        while True:
            specs = read_specs()
            if specs:
                idle_since = None
                done = sum(d for d, _ in specs)
                total = sum(t for _, t in specs)
                # 1 statt 0, damit der Balken sofort sichtbar ist; 100 erst, wenn wirklich alles fertig ist
                set_progress(min(99, max(1, int(done * 100 / total))))
            else:
                set_progress(None)
                idle_since = idle_since or time.time()
                if time.time() - idle_since > 30:
                    break
            time.sleep(2)
    finally:
        set_progress(None)


if __name__ == "__main__":
    main()
