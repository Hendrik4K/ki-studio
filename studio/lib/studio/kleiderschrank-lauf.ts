"use client"

import { create } from "zustand"

/**
 * Runde 6 (Hendrik 26.11.2026): is Blender working for the „Modelle Kleiderschrank“ right now? The
 * sidebar shows an orange turning circle in place of its icon meanwhile (sidebar.tsx).
 * `seite`: the open page waits for Blender (preview, DAZ figure, reading a model, deleting);
 * `hintergrund`: saves running in the background (useSpeicherJobs in blender-modelle.tsx) – these go on
 * after leaving the Kleiderschrank.
 */
export const useKleiderschrankLauf = create<{
  seite: boolean
  hintergrund: number
}>(() => ({ seite: false, hintergrund: 0 }))
