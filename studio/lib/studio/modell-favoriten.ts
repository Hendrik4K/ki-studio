/** Hendriks Favoriten je Bildmodell (Auswahlseite der RepoUI-Sitzung, 03.12.2026): Die Modell-Vorschau
    (`modell-vorschau.ts`) zeigt nur diese Bilder. Die nicht gewählten Renders liegen im Papierkorb –
    ihre Einträge im Verlauf bleiben, werden in der Vorschau aber übersprungen. Neue Favoriten: Dateinamen
    in `modell-favoriten.json` unter dem Namensanfang der Datei (krea2, zimage, qwenimage21, flux2klein). */

import favoriten from "./modell-favoriten.json"

const FAVORITEN = new Set<string>(Object.values(favoriten).flat())

/** Dateiname aus einer Bild-Adresse (…/files/studio/krea2_00560_.png?… → krea2_00560_.png) */
function dateiname(url: string): string {
  const pfad = url.split(/[?#]/)[0] ?? ""
  try {
    return decodeURIComponent(pfad.slice(pfad.lastIndexOf("/") + 1))
  } catch {
    return pfad.slice(pfad.lastIndexOf("/") + 1)
  }
}

/** Nur die Favoriten – hat ein Modell (noch) keine, bleibt die Liste wie sie ist. */
export function nurFavoriten<T extends { src: string }>(items: T[]): T[] {
  const auswahl = items.filter((item) => FAVORITEN.has(dateiname(item.src)))
  return auswahl.length ? auswahl : items
}
