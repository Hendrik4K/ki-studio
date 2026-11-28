# `layouts/studio.tsx` – der ganze Bildschirm

`studio.tsx` setzt das Studio zusammen. Die Arbeit selbst steckt in den Bereichs-Dateien unter
`components/studio/`; hier wird nur entschieden, was gerade zu sehen ist. Neue Logik gehört nicht hierher.

## Teile

1. **Seitenleiste** (`StudioSidebar` aus `components/studio/sidebar.tsx`): Home, Alle Ergebnisse, die Bereiche
   je Maschine (dieser PC, kiste), die Abläufe der Werkstatt, Projekte. Einklappbar.
2. **Home**: Hintergrund (`HERO_GLOW`, `HERO_DOTS`, `HERO_DOTS_MASK`), die drei neuesten Ergebnisse (bis dahin
   die Zeichnungen `HERO_FALLBACKS` aus `public/presets/`), die Kacheln der Bereiche (`AREA_TEXT`) und das Dock.
3. **Dock** (`StudioPromptBox`): Prompt, Modell, Einstellungen, Bilder als Vorlage, Erzeugen/Abbrechen. Home
   zeigt es eingebettet, die Ergebnis-Ansichten schwebend über dem unteren Rand.
4. **Ergebnisse** (`UserGenerations`): randlos, virtualisiert, Blocksatz-Zeilen; laufende und fehlgeschlagene
   Kacheln bleiben sichtbar.
5. **Bereiche**: eine Weiche nach `view.kind` (`StudioView` in `sidebar.tsx`) – Werkstatt/Abläufe
   (`FashionWorkshop`), Übersetzung, Modelltraining, Speicher, Musik, Vocals, Home, Alle, Projekt.

## Regeln

- Randlos: kein `max-w-*`-Rahmen um die ganze Seite.
- Ein gemeinsamer Zustand für das Dock (Prompt, Bilder, aktives Modell, Einstellungen), den Home und
  Ergebnis-Ansichten teilen. Die Art des Auftrags aus den Bildern ableiten, den Zustand nicht verdoppeln.
- Eine Projekt-Ansicht filtert `galleryItems` nach `projectId` – keinen zweiten Verlauf führen.
- Ein neuer Bereich: Art in `StudioView` (sidebar.tsx), Zeile in der Seitenleiste, hier ein Fall in der Weiche,
  die Arbeit in einer eigenen Datei (siehe `../../ARCHITEKTUR.md`, „So kommt etwas Neues dazu“).
- Die Datei ist schon über 2 000 Zeilen lang: Teile, die wachsen, in eigene Dateien auslagern.
