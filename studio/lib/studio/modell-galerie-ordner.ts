/** Modell-Vorschau als feste Beispielgalerie (Hendrik 04.12.2026): je Bildmodell Hendriks beste
    Benchmark-Bilder, als JPG-Kopien in `~/ki-studio/Modell-Vorschau/<Ordner>/` mit einer `liste.json`
    (Datei, Größe, Prompt …). Die App zeigt sie nur – löschen geht nur im Ordner selbst. Der Ordner liegt
    außerhalb des Repos (nichts davon wird committet). Gemeinsam für Server (Route) und Seite. */

/** Modell-ID aus dem Katalog → Ordnername unter ~/ki-studio/Modell-Vorschau */
export const GALERIE_ORDNER: Readonly<Record<string, string>> = {
  "local-krea-2": "Krea 2 Turbo",
  "local-z-image-turbo": "Z-Image Turbo",
  "local-qwen-image-2.1": "Qwen-Image 2.1 Turbo",
  "local-flux2-klein-4b": "FLUX 3 Klein",
}

/** ein Bild der Galerie, wie die Route es liefert */
export type GalerieBild = {
  datei: string
  /** Adresse zum Laden (über die Route) */
  src: string
  breite: number
  hoehe: number
  prompt: string
  format?: string
  sekunden?: string
  erstellt?: string
  /** abdecken, solange der FSK-18-Schutz an ist */
  fsk18?: boolean
}
