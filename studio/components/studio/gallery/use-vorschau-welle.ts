"use client"

import { useEffect, useState } from "react"

import {
  VORSCHAU_KACHEL_MS,
  VORSCHAU_WELLE_MS,
} from "@/lib/studio/modell-vorschau"

/** Ablauf der Modell-Vorschau in der Galerie (siehe `lib/studio/modell-vorschau.ts`):
    „aus“ – die eigenen Bilder; „grau“ – die Welle deckt sie grau ab; „auf“ – die Welle deckt die
    Vorschau-Bilder auf; „zeigen“ – die Vorschau steht. Bei „weniger Bewegung“ sofort „zeigen“. */
export type WellenPhase = "aus" | "grau" | "auf" | "zeigen"

const DAUER = VORSCHAU_WELLE_MS + VORSCHAU_KACHEL_MS

export function useVorschauWelle(
  schluessel: string | null,
  still: boolean
): WellenPhase {
  // welche Vorschau gerade läuft und wie weit ihre Welle ist
  const [stand, setStand] = useState<{
    schluessel: string | null
    phase: WellenPhase
  }>({ schluessel: null, phase: "aus" })

  useEffect(() => {
    if (!schluessel || still) return
    const auf = window.setTimeout(
      () => setStand({ schluessel, phase: "auf" }),
      DAUER
    )
    const fertig = window.setTimeout(
      () => setStand({ schluessel, phase: "zeigen" }),
      2 * DAUER
    )
    return () => {
      window.clearTimeout(auf)
      window.clearTimeout(fertig)
    }
  }, [schluessel, still])

  if (!schluessel) return "aus"
  if (still) return "zeigen"
  // eine neue Vorschau beginnt immer mit dem Grauwerden
  return stand.schluessel === schluessel ? stand.phase : "grau"
}
