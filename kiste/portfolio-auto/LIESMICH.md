# Portfolio-Automatik (kiste)

Lokaler GPU-Wächter für die Portfolio-Testreihen aus `PORTFOLIO-TESTPLAN.md`. Kein Sprachmodell, keine Kosten.

| Datei | Aufgabe |
|---|---|
| `waechter.py` | jede Minute 12 Proben: GPU < 5 %, KI_User < 3 s CPU/min, eigene Warteschlangen leer, ohne fremde Prozesse ≥ 30 GB VRAM frei; nach 60 Minuten am Stück startet er `ablauf.py` genau einmal |
| `ablauf.py` | Vorbereitungen prüfen → kein Doppellauf → Fassung `kiste-20261124-69b9f55` einspielen (Home zeigt KI-Vergleiche) (mit Sicherung und Rückweg) → Dienste prüfen → Reihen 1–4, 7 → Reihe 6 (`portfolio.py`) → MiniMax H3 (`minimax.py`) → Vergleich |
| `minimax.py` | MiniMax H3 Image lokal (ohne Brücke, wie der Bildvergleich vom 19.11.): Spalte in Reihe 6 + Showcase-Reihe 9 (6 Portfolio-Motive × 2 Seeds, ≈2048² Fläche); braucht ~42 GB freien VRAM, sonst übersprungen |
| `reihen.py` | Blender-Render (`/local/modell`), KI (`/local/tool/veredeln`, FLUX Klein), Hybrid (`/local/licht-uebertragen`) |
| `reihen-dump.mjs` | liest die Reihen-Werte direkt aus `studio/lib/studio/*.ts` |
| `vergleich.py` | `00 Vergleich.jpg` (Zeilen Blender / KI / Hybrid) |
| `bericht.py` | schreibt `AUTONOMER-ARBEITSBERICHT.md` im Projektordner |

Zustand und Protokolle: `~/.local/state/ki-portfolio-auto/` (`waechter.log`, `ablauf.log`, `reihen.log`, `status.json`).
Ergebnisse: `~/ki-studio/Ergebnisse/KI-Vergleiche/<Datum> Portfolio-Automatik (KI-Kiste)/`.

```bash
systemctl --user status ki-portfolio-auto
tail -f ~/.local/state/ki-portfolio-auto/waechter.log
touch ~/.local/state/ki-portfolio-auto/STOP && systemctl --user stop ki-portfolio-auto   # anhalten
systemctl --user disable ki-portfolio-auto                                                # ganz aus
```

Simulation (ohne zu warten): `PA_SIM=zustaende.json PA_MINUTE=0.001 PA_STATE=/tmp/x PA_AKTION="echo ok" python3 waechter.py`.
Neu scharf schalten (nach einem Lauf): Merker `FERTIG`/`FEHLER` in `~/.local/state/ki-portfolio-auto/` löschen.
