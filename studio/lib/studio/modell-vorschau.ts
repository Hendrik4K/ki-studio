/** Modell-Vorschau (Hendriks Idee vom 02.12.2026): Liegt die Maus im Modell-Menü auf dem Stärken-Fächer
    eines Bildmodells, zeigt die Galerie dahinter so lange die eigenen Bilder dieses Modells. Erst wird
    Kachel für Kachel grau (Zeile für Zeile, von oben links nach unten rechts), dann erscheinen in derselben
    Reihenfolge die Bilder des Modells. Der Fächer setzt das Modell, `layouts/studio.tsx` sucht die Bilder,
    die Galerie spielt die Welle ab (`components/studio/gallery/use-vorschau-welle.ts`). */

import { create } from "zustand"

/** so lange läuft die Welle über alle sichtbaren Kacheln */
export const VORSCHAU_WELLE_MS = 650
/** so lange braucht eine einzelne Kachel zum Grauwerden bzw. Aufdecken */
export const VORSCHAU_KACHEL_MS = 220
/** so lange muss die Maus auf dem Fächer liegen, bevor die Welle startet – kein Flackern beim Vorbeifahren */
export const VORSCHAU_VERZOEGERUNG_MS = 140

export const useModellVorschau = create<{
  modelId: string | null
  /** zählt jedes neue Zeigen – die Welle startet dann auch beim selben Modell wieder von vorn */
  mal: number
  zeigen: (modelId: string) => void
  /** nur lösen, wenn gerade dieses Modell gezeigt wird (der nächste Fächer kann schon gesetzt haben) */
  loesen: (modelId: string) => void
}>((set) => ({
  modelId: null,
  mal: 0,
  zeigen: (modelId) => set((stand) => ({ modelId, mal: stand.mal + 1 })),
  loesen: (modelId) =>
    set((stand) => (stand.modelId === modelId ? { modelId: null } : stand)),
}))
