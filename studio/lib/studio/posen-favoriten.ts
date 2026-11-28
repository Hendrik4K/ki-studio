"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"

/**
 * Favoriten bei Posen und Gesichtsausdrücken (Hendrik 26.11.2026, Runde 5 Q5): ein Stern auf der Kachel –
 * die Pose (der Ausdruck) rückt an Platz 1 ihrer Gruppe, oben links; der zuletzt markierte steht vorn.
 * Stern weg: wieder an ihrer normalen Stelle. Gemerkt wird der Pfad der Pose (bei einem Paar L/R der Pfad
 * der nicht gespiegelten) bzw. die Ausdrucks-ID – dauerhaft im Browser, wie der FSK-18-Schalter, in jedem
 * Ablauf und im Kleiderschrank gleich (alle nutzen PosenWahl aus components/studio/blender-model-block.tsx).
 */
type Favoriten = {
  /** newest first */
  liste: string[]
  umschalten: (schluessel: string) => void
}

export const usePosenFavoriten = create<Favoriten>()(
  persist(
    (set) => ({
      liste: [],
      umschalten: (schluessel) =>
        set((s) => ({
          liste: s.liste.includes(schluessel)
            ? s.liste.filter((x) => x !== schluessel)
            : [schluessel, ...s.liste],
        })),
    }),
    {
      name: "ki.posen-favoriten",
      partialize: (s) => ({ liste: s.liste }),
    }
  )
)

/** Favourites first (newest first), the rest in their order. */
export function nachFavoriten<T>(
  eintraege: readonly T[],
  schluessel: (e: T) => string,
  favoriten: readonly string[]
): T[] {
  if (!favoriten.length) return [...eintraege]
  const platz = (e: T) => {
    const i = favoriten.indexOf(schluessel(e))
    return i < 0 ? Number.POSITIVE_INFINITY : i
  }
  return eintraege
    .map((e, i) => ({ e, i, p: platz(e) }))
    .sort((a, b) => (a.p === b.p ? a.i - b.i : a.p < b.p ? -1 : 1))
    .map(({ e }) => e)
}
