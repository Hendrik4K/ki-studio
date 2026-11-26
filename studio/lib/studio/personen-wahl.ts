"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"

/**
 * Runde 5d (Hendrik 26.11.2026): which Vorlage (Style) a Blender-Modell block last took for each person – per flow
 * and block. A person's tile shows and takes exactly that one again; switching to another person and back no
 * longer falls back to another Style. Kept in the browser like the favourites (only ids, nothing else).
 */
type Wahl = {
  /** "<flow>:<block>" → person → Vorlage id */
  je: Record<string, Record<string, string>>
  merken: (block: string, person: string, vorlage: string) => void
}

export const usePersonenWahl = create<Wahl>()(
  persist(
    (set) => ({
      je: {},
      merken: (block, person, vorlage) =>
        set((s) =>
          s.je[block]?.[person] === vorlage
            ? s
            : { je: { ...s.je, [block]: { ...s.je[block], [person]: vorlage } } }
        ),
    }),
    { name: "ki.blender-personen-wahl", partialize: (s) => ({ je: s.je }) }
  )
)
