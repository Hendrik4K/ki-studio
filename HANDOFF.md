# HANDOFF – KI-Studio (Stand 22.11.2026)

Kurzer Einstieg für eine neue Claude-Sitzung (Abo oder API). Hausregeln: `AGENTS.md` (gilt immer).
Sparsam lesen: gezielt mit grep/sed, keine ganzen Riesendateien (fashion-workshop.tsx > 9000 Zeilen).

## Stand
- Letzter Commit: `022751c` (Studios Runde 1–3). **Runde 4 ist eingebaut, gebaut, läuft – aber noch nicht committet.**
- Wunschlisten der letzten Runden (mit Status): `~/.config/Claude/side-session-notes/local_181247ab-1d7c-474e-a3bb-557d7efbace2/wuensche-2026-11-22*.md`
- kiste (Labor-PC) läuft noch auf einem älteren Stand; wird **schubweise** aktualisiert (nicht nach jeder Änderung).

## Wichtigste Ordner
| Pfad | Inhalt |
|---|---|
| `studio/` | Next.js 16 Oberfläche (Port 3000, Dienst `ki-studio-oberflaeche`, `pnpm build` + Neustart) |
| `studio/components/studio/` | UI-Bausteine; `AGENTS.md` dort beachten |
| `studio/lib/studio/` | Ablauf-Definitionen (`fashion-flow.ts`), Shots, Modell-Werte, Ergebnisnamen |
| `studio/generation/` | Modellkatalog (`catalog/models/*.ts`), Server-Actions |
| `comfy-bruecke.py` | Brücke Studio ↔ ComfyUI/Blender, Port 8189 (Dienst `ki-studio-bruecke`), Warteschlange `/local/queue` |
| `blender/`, `blender/daz/` | Blender-/DAZ-Skripte (Figuren, Mimik `mimik.json`, Aussehen `aussehen.json`, Render) |
| `ComfyUI/` | ComfyUI (143 GB, nicht durchsuchen) |
| `Bibliothek/` | gekaufte Assets, DAZ (46 GB, nie committen/löschen) |
| `Ergebnisse/` | Ergebnisse, `KI-Vergleiche/<Bereich>/` für Testbilder |
| `sicherungen/` | Sicherungen vor Änderungen |
| `kiste/`, `labor-kiste/` | Labor-PC kiste (ssh `kiste-hendrik`, Brücke 127.0.0.2:8199) |

## Architektur / Schnittstellen
- Browser → Next.js-Routen (`studio/app/api/*`) → Brücke (Bearer `studio`) → ComfyUI (GPU, eine Warteschlange) bzw. Blender (CPU/GPU-Jobs).
- Bildmodelle lokal: FLUX.2 Klein, FLUX 3 Klein, Krea 2 (Turbo), Qwen-Image; Video: Wan 2.2, LTX-2.5; auf kiste zusätzlich int8-Varianten, SeedVR2, MMAudio, S2V.
- Abläufe (Werkstatt-Leinwand, `fashion-workshop.tsx`): Lichtstudio, Brennweiten-, Schärfentiefe-, Kamerapositionsstudio (Vergleich-Bausteine), AI Studio (Raum/Kleidung/Person + Shots), Blender Studio (`goldener-workflow.tsx`: Kamera, Beleuchtung, Render), Charakter-Sheet, Fashion-Werkstatt, Kleiderschrank (`blender-modelle*.tsx`).
- Ergebnisse jedes Ablaufs: Projektordner + ZIP, Dateinamen mit Modell, `00 Vergleich.jpg` (Brücke setzt es mit Pillow zusammen).
- Claude-Konsole (eigenes App-Fenster, `studio/scripts/claude-konsole-start.sh`, Seite `/claude-konsole`, Server `studio/lib/server/claude-konsole.ts`): startet `claude -p`, Abo oder API („API vorzeitig nutzen“), Kostenbuch `~/.config/ki-studio/claude-konsole.json`, Schlüssel `~/.config/ki-studio/anthropic-api-key` (600, nie ausgeben).

## Bekannte Probleme
- **API-Schlüssel in der Konsole wird abgelehnt (401 invalid x-api-key, 22.11.)** → Hendrik muss in der Konsole einen gültigen Schlüssel eintragen.
- Ungetestet mit echten Läufen: Shots mit Krea 2/FLUX.2, Vergleiche mit FLUX, Augen+Mund-Mimik, Blender-Studio-Render mit AI, `00 Vergleich.jpg`.
- kiste: int8 (Wan, SeedVR2) gleich gut, aber 2–3× langsamer gemessen – Karte war fremd ausgelastet; FILM brach ab (VRAM 100 °C).
- FSK-18-Schutz muss in jeder neuen Bildanzeige greifen (`Fsk18Ergebnis`/`Fsk18Bereich`).

## Offen / nächste Schritte
1. Runde 4 von Hendrik ansehen lassen, dann committen (Datenschutz-Prüfung, nie `Bibliothek/`, `labor-*`, `.env`, `studio-daten*`).
2. Beleuchtung im Blender Studio: Schalter „Licht | Person“ braucht einen Grundriss – mit Hendrik klären.
3. Probeläufe der neuen Modellwege (GPU nur über die Brücken-Warteschlange).
4. int8 vs. fp8 auf kiste fair messen (bei freier Karte) → dann Standard festlegen (`WAN_INT8_AN`, `SEEDVR2_MODELS`).
5. Nächster kiste-Schub mit allem seit `pc-20261121-2314` (Brücke, `blender/daz/*`, Studio-Build).
