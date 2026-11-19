"use client"

import { create } from "zustand"

import type { LichtRolle, LichtSetup } from "@/lib/studio/licht-setup"

/**
 * Beleuchtung (Tutorial Licht, Hendrik 19.11.2026): presets made by hand, the „Custom“ slot and the
 * names given to the lamps – kept by app/api/licht-presets in ~/ki-studio/licht-presets.json, the
 * same in every workflow and window.
 */
export type EigenesPreset = { id: string; name: string; setup: LichtSetup }

type Daten = {
  presets: EigenesPreset[]
  /** the last setting made by hand – „Custom“ goes back to it */
  custom: LichtSetup | null
  /** the lamps' names given by hand (Führung → „Fenster“ …) */
  namen: Partial<Record<LichtRolle, string>>
  /** the preset clicked last ("x", a built-in name, "c:<id>", "custom") – two presets may light
      the same: the bar marks the one clicked, not the first that fits */
  wahl: string | null
  /** the built-in presets as changed by hand (Hendrik 19.11.2026: every preset can be renamed and
      overwritten, the built-in ones go back to how they came with „Zurücksetzen“) – by their
      original name */
  fest: Record<string, { name?: string; setup?: LichtSetup }>
  /** Live-Blender: the step of the quality slider */
  liveQualitaet: number | null
}

type State = Daten & {
  geladen: boolean
  laden: () => Promise<void>
  aendern: (patch: Partial<Daten>) => void
}

const API = "/api/licht-presets"

let senden = 0
export const useLichtPresets = create<State>()((set, get) => ({
  presets: [],
  custom: null,
  namen: {},
  wahl: null,
  fest: {},
  liveQualitaet: null,
  geladen: false,
  laden: async () => {
    try {
      const antwort = await fetch(API, { cache: "no-store" })
      if (!antwort.ok) throw new Error(String(antwort.status))
      const daten = (await antwort.json()) as Daten
      set({ ...daten, geladen: true })
    } catch {
      set({ geladen: true })
    }
  },
  // shown at once, written a moment later (a slider drag is one write, not hundreds)
  aendern: (patch) => {
    set(patch)
    window.clearTimeout(senden)
    senden = window.setTimeout(() => {
      const { presets, custom, namen, wahl, fest, liveQualitaet } = get()
      void fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          presets,
          custom,
          namen,
          wahl,
          fest,
          liveQualitaet,
        }),
      }).catch(() => undefined)
    }, 600)
  },
}))

/** „Custom 01“, „Custom 02“ … – the next number nobody uses. */
export function naechsterName(presets: EigenesPreset[]): string {
  const nummern = presets
    .map((p) => /^Custom (\d+)$/.exec(p.name)?.[1])
    .filter((n): n is string => !!n)
    .map(Number)
  const n = (nummern.length ? Math.max(...nummern) : 0) + 1
  return `Custom ${String(n).padStart(2, "0")}`
}
