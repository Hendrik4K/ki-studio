"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"

/**
 * Live-Blender: only ONE live preview at a time (Hendrik 19.11.2026). Switching one on switches the
 * others off – they pause and cost no computing time. Leaving a workflow switches its live
 * preview off; what was set last (which block, quality, view) stays kept per workflow, and
 * switching on again brings it back. Shared by the Goldener Workflow and – when the Licht-Studio
 * takes it over – the Tutorial Licht.
 */
export type LiveZuletzt = {
  /** the block that was live last */
  block?: string
  /** the quality step of the live picture */
  qualitaet?: number
  /** how Blender shows it (e.g. "draht", "solid", "farbe") */
  ansicht?: string
}

type LiveVorschauState = {
  /** the one live preview running – null: none */
  an: { flow: string; block: string } | null
  /** per workflow: the live settings of last time */
  zuletzt: Record<string, LiveZuletzt>
  /** switch this block's live preview on – every other one goes off */
  einschalten: (flow: string, block: string) => void
  /** switch off – only this workflow's (when given) or whatever runs */
  ausschalten: (flow?: string) => void
  /** keep a setting for this workflow (quality, view) */
  merke: (flow: string, teil: LiveZuletzt) => void
}

export const useLiveVorschau = create<LiveVorschauState>()(
  persist(
    (set) => ({
      an: null,
      zuletzt: {},
      einschalten: (flow, block) =>
        set((s) => ({
          an: { flow, block },
          zuletzt: { ...s.zuletzt, [flow]: { ...s.zuletzt[flow], block } },
        })),
      ausschalten: (flow) =>
        set((s) => (!s.an || (flow && s.an.flow !== flow) ? s : { an: null })),
      merke: (flow, teil) =>
        set((s) => ({ zuletzt: { ...s.zuletzt, [flow]: { ...s.zuletzt[flow], ...teil } } })),
    }),
    {
      name: "ki.live-vorschau.v1",
      version: 1,
      // a new page starts with every live preview off – only the settings are kept
      partialize: (s) => ({ zuletzt: s.zuletzt }),
    }
  )
)

/** Is this block's live preview the one running? */
export function useLiveAn(flow: string, block: string) {
  return useLiveVorschau((s) => s.an?.flow === flow && s.an.block === block)
}
