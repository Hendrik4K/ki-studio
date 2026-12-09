# KI-Studio – Regeln für die Oberfläche (`studio/`)

Diese Datei gilt für jeden KI-Helfer, der in `studio/` arbeitet. Zuerst gelten immer die Hausregeln
`~/ki-studio/AGENTS.md` (Deutsch und einfache Worte für Hendrik, Bauen/Neustarten/Committen nur im Hauptchat,
Grafikkarte nur über die Warteschlange der Brücke, keine Schlüssel/`.env`/`labor`/`studio-daten` lesen).

Die Oberfläche ist kein Vorlagen-Projekt mehr: Sie ist Hendriks lokales KI-Studio und spricht nur mit der
Brücke `../comfy-bruecke.py` (Port 8189). Wo was liegt und wie Neues dazukommt: `../ARCHITEKTUR.md`.
Einstieg für neue Sitzungen: `../HANDOFF.md`. Offene Aufräum-Vorschläge: `../AUFRAEUMEN.md`.

## Ordner

- `app/` – Next.js App Router: `page.tsx`, `layout.tsx`, `globals.css`, kleine Server-Wege `api/*/route.ts`
  (meist nur Weiterleitung an die Brücke), eigene Seiten (`claude-konsole/`, `zuschauer/`).
- `layouts/studio.tsx` – der ganze Bildschirm. Vor Umbauten `layouts/AGENTS.md` lesen.
- `components/studio/` – die Bausteine und Bereiche. Vor dem Zusammensetzen `components/studio/AGENTS.md` lesen.
- `components/ui/` – Grundbausteine (shadcn auf Base UI). Neue mit `pnpm dlx shadcn@latest add <name>`;
  kein zweites UI-System von Hand.
- `generation/` – Verbindung zur Brücke: Server-Actions `actions.ts`, HTTP-Kunde `platform.ts`, Routen-Helfer
  `local-route.ts`, Modellkatalog `catalog/`, kleine Zustands-Speicher `stores/`.
- `lib/studio/` – Logik ohne Oberfläche (Abläufe der Leinwand `fashion-flow.ts`, Shots, Licht, Kamera, Verlauf,
  Projekte), dazu die gemeinsamen Helfer `helfer.ts`, die festen Prompts `prompt-texte.ts` und die Modell-Kennungen `modell-ids.ts`.
- `lib/server/` – Code nur für den Server (Herkunftsprüfung `herkunft.ts`, Claude-Konsole).

## Grenzen, die bleiben müssen

- Server-Grenzen sind `generation/actions.ts` („use server“) und die Routen unter `app/api/`. Den Schlüssel
  für die Brücke setzt nur der Server (`toAuthorizationHeader` in `generation/credentials.ts`, auf kiste
  `KI_ZUGANG`); `HF_API_BASE_URL` wird nur auf dem Server gelesen. Aufrufe an die Brücke bleiben auf dem Server.
  Der Zugang zu kiste läuft über das signierte Cookie aus `lib/studio/zugang.ts`.
- Jede Route, die etwas ändert, prüft die Herkunft mit `fremd()` aus `lib/server/herkunft.ts` bzw. über
  `routeClient()` aus `generation/local-route.ts`.
- Erzeugen und Abbrechen erreichen beide die Brücke (`submitGeneration`, `cancelGeneration`). Abbrechen nie
  durch „nicht mehr nachfragen“ ersetzen.
- Lange Brücken-Aufrufe (Gemma, bis zu zwei Minuten) laufen über Routen (`local-route.ts`), nicht über
  Server-Actions – Next führt Server-Actions eines Fensters nacheinander aus.
- Während des Server-Renderns und auf Modulebene nie `window`, `document`, `navigator` oder Speicher anfassen.
  Bausteine für den Browser tragen `"use client"`.
- Die Galerie ist zeilenweise virtualisiert. Geladene Bilder nie wegen schnellem Scrollen entfernen;
  fehlgeschlagene Aufträge, die man schon laufen sah, nicht ausblenden.
- Jede neue Bildanzeige braucht den FSK-18-Schutz (`Fsk18`, `Fsk18Ergebnis` in `components/studio/fsk18.tsx`).
- Die Claude-Konsole ist ein eigenes Programm mit eigenem Fenster (`/claude-konsole`) – nicht ins
  Studio-Menü einbauen.

## Modelle

- Modelle kommen nur aus `generation/catalog/`. Eine Datei je Modellfamilie in `generation/catalog/models/`
  (heute `local-images.ts`, `local-wan.ts`, `local-code.ts`); `scripts/sync-models.mjs` erzeugt daraus beim
  Start `models.generated.ts` und `models/registry.json` – diese beiden nie von Hand ändern.
- Jedes Modell braucht sein Gegenstück in der Brücke (`WORKFLOWS`, `TOOLS`, `LABOR_WORKFLOWS` oder
  `CODE_MODELS`). Jeder neue Parameter muss auch in der Modelldatei stehen, sonst verwirft der Server ihn still.
- Cloud-Modelle gibt es nicht mehr (am 28.11.2026 entfernt). Keine neuen einbauen ohne Hendriks Ja.

## So bleibt der Code klein

- **Erst suchen, dann schreiben.** Bevor du einen Helfer, eine Abfrage-Schleife oder einen Baustein neu
  schreibst: `grep` nach einem vorhandenen. Gemeinsame Helfer stehen in `../ARCHITEKTUR.md` („Gemeinsame Helfer“).
- **Keine Regeln verstreut.** Feste Prompts der Oberfläche gehören nach `lib/studio/prompt-texte.ts`,
  Konstanten und Listen der Leinwand nach `lib/studio/fashion-flow.ts` (oder eine eigene Datei in `lib/studio/`),
  nicht mitten in einen Baustein. Prompts, die die Brücke baut, stehen in `comfy-bruecke.py`.
- **Neues in eigene Dateien.** `fashion-workshop.tsx` (≈10 000 Zeilen), `studio-prompt-box.tsx`,
  `licht-panel.tsx` und `blender-modelle-daz.tsx` nicht weiter wachsen lassen: neue Bausteine als eigene
  `*-block.tsx` bzw. eigene Datei, Logik nach `lib/studio/`.
- **Was nicht mehr gebraucht wird, löschen** – mit Suche über das ganze Projekt geprüft, git behält es.
- Große Dateien nur gezielt mit `grep`/`sed` lesen, nicht ganz.

## Fertig heißt

- Jede sichtbare Schaltfläche tut, was sie sagt; keine leeren Menüs oder `onClick={() => {}}`.
- Texte auf Deutsch und passend zum KI-Studio.
- `pnpm --dir studio exec tsc --noEmit`, `pnpm --dir studio lint` und `pnpm --dir studio build` laufen durch,
  ohne TypeScript aufzuweichen (`any`, `@ts-ignore`, `@ts-expect-error` sind keine Lösung).
- Wenn betroffen: die Tests unter `scripts/*.test.mjs` (`node scripts/<name>.test.mjs`).
- Am Ende ein kurzer Bericht für Hendrik: was geändert wurde und was gebaut oder neu gestartet werden muss.
