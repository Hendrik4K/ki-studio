"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"

/**
 * Markierte Styles (Hendrik 09.12.2026): im „Modelle Kleiderschrank“ ein Stern oben links auf dem Style –
 * gelb heißt markiert. Markierte Styles stehen in der Modellwahl der Blender-Bausteine ganz vorne, also unter
 * den ersten 4 sichtbaren Kacheln: die Person rückt nach vorn und ihre Kachel zeigt den markierten Style.
 * Gemerkt wird die ID der Vorlage, dauerhaft in diesem Browser (wie die Posen-Favoriten), der zuletzt
 * markierte steht vorn.
 */
type StyleFavoriten = {
  /** newest first */
  liste: string[]
  umschalten: (vorlageId: string) => void
}

export const useStyleFavoriten = create<StyleFavoriten>()(
  persist(
    (set) => ({
      liste: [],
      umschalten: (vorlageId) =>
        set((s) => ({
          liste: s.liste.includes(vorlageId)
            ? s.liste.filter((x) => x !== vorlageId)
            : [vorlageId, ...s.liste],
        })),
    }),
    {
      name: "ki.style-favoriten",
      partialize: (s) => ({ liste: s.liste }),
    }
  )
)
