# Bausteine des Studios (`components/studio/`)

Vorhandene Bausteine benutzen – nicht kopieren und nicht nachbauen. Fehlt eine Eigenschaft, den Baustein hier
rückwärtskompatibel erweitern. Wo welcher Bereich liegt: `../../../ARCHITEKTUR.md`.

## Gemeinsame Bausteine

- **`PromptBox`** (`prompt-box.tsx`): die Grundteile des Prompt-Feldes (`Root / ModeRail / Mode / Body / Field /
  Actions / Pill / Uploads / Upload / Generate`). `StudioPromptBox` (`studio-prompt-box.tsx`) ist das fertige
  Dock darauf. Eine gemischte Bildauswahl mit kleinen Vorschauen; die Art des Auftrags ergibt sich aus den
  Anhängen. Jeder Anhang bleibt sichtbar und entfernbar; unpassende werden abgewiesen.
- **`PillSelect`, `FitRing`, `ModelsFolderRow`** (`studio-prompt-box.tsx`): Modellwahl mit „passt“-Ring – auch
  in Musik, Vocals, 3D und Sprache zu Text benutzen, nicht neu bauen.
- **`AssetLibraryModal`** (`asset-library.tsx`) hinter jedem „+“ zum Hinzufügen von Bildern/Videos/Audio.
- **`SettingsDialog`** (`settings-dialog.tsx`) zeigt jedes Feld aus `model.settings` des Katalogs (Auswahl →
  Select, Bereich → Slider, ja/nein → Schalter). Neue Einstellungen in der Modelldatei anlegen, nicht hier.
- **`GenerationTile`** (`generation-card.tsx`) ist die einzige Anzeige eines Ergebnisses (Galerie, Home,
  Werkstatt). Läuft = `state="generating"`, Fehler = `state="failed"`, groß = `GenerationDetailModal`,
  Knöpfe = `CardActions` (höchstens 3 sichtbar, der Rest im ⋯-Menü).
- **`UserGenerations`** ist die einzige Ergebnis-Galerie; `gallery/` ist ihr Innenleben – nicht direkt importieren.
- **`ScreenEmptyState`** für jeden leeren Bildschirm.
- **`ProjectCreateModal`, `ProjectActions`** (`project-dialogs.tsx`) für alles rund um Projekte.
- **`KeyDialog`** ist die einzige Stelle, die einen Schlüssel für die Brücke abfragt.
- **FSK-18-Schutz**: jede neue Bildanzeige mit `Fsk18` / `Fsk18Ergebnis` (`fsk18.tsx`).
- **Regler**: `ZonenRegler` (`zonen-regler.tsx`, farbige Bereiche wie „Realismus der Figur“) und `PunkteLeiste`
  (`punkte-leiste.tsx`, Stufen wie Brennweite/Blende).
- **Kleine Helfer** nicht in Bausteinen neu schreiben: `warte`, `isLocalFile`, `textListeLesen` aus
  `@/lib/studio/helfer`; feste Prompt-Texte aus `@/lib/studio/prompt-texte`; die KI-Auswahl `KI_WAHL` aus
  `@/lib/studio/fashion-flow`.

## Leinwand-Bausteine

Ein neuer Baustein der Werkstatt-Leinwand bekommt seine eigene Datei `*-block.tsx` (Vorbilder:
`kamera-bogen-block.tsx`, `studio-reihe-block.tsx`) – nicht noch mehr in `fashion-workshop.tsx`. Daten und
Regeln des Bausteins gehören nach `lib/studio/` (Art und Anschlüsse in `fashion-flow.ts`).

## Aussehen

Dunkles Design. Die Akzentfarbe `bg-primary` nur für den Erzeugen-Knopf und aktive Zustände; normale Aktionen
mit `ghost`/`outline`-Knöpfen. Symbole aus `lucide-react`. Blender-Orange: `EINSTELL_ORANGE` aus
`punkte-leiste.tsx`. Jede sichtbare Schaltfläche funktioniert bis zum Ende.

## Blender-Menüs (KI-Studio, 19.11.2026)

Every place that picks a figure or a DAZ pose uses the same building blocks from
`blender-model-block.tsx`, so all flows show one state — never copy or rebuild them:
`BlenderModelInput` (the Blender-Modell block with figure, Vorlage and pose),
`PosenReiter` (pose groups as tabs), `PosenWahl` (the pose tiles; `quer` on the canvas,
`breit` in the library), `PoseGross` (the big pose card with its name and pencil, size via
`groesse`), `PoseBild` and `PoseName` (`pose-name.tsx`). Change them there; every flow gets it.
