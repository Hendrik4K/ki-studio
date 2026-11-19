"use client"

import { useEffect, useMemo } from "react"
import { create } from "zustand"

/**
 * Eigene Namen für die DAZ-Posen (Hendrik 19.11.2026): Die Dateien der Posen bleiben, wie sie sind –
 * gespeicherte Abläufe, Vorschaubilder und die Paare L/R hängen an ihnen. Nur der Name, den das Studio
 * zeigt, kommt aus app/api/posen-namen (~/ki-studio/posen-namen.json), in jedem Fenster und Ablauf
 * gleich.
 *
 * Ein Paar (Pose und ihre gespiegelte Fassung) hat einen Namen: er steht unter dem Pfad der nicht
 * gespiegelten Pose; die gespiegelte heißt dann „<Name> gespiegelt“ – so finden sich die Paare weiter.
 */

/** die Felder, die eine Pose hier braucht (DazPose in blender-model-block.tsx) */
type Pose = { gruppe: string; name: string; pfad: string }

const API = "/api/posen-namen"
const GESPIEGELT = / gespiegelt$/

type State = {
  namen: Record<string, string>
  geladen: boolean
  laden: () => Promise<void>
  /** ein eigener Name (leer: wieder der Name der Datei); gibt false zurück, wenn das Speichern scheitert */
  setzen: (schluessel: string, name: string) => Promise<boolean>
}

let laedt: Promise<void> | null = null

export const usePosenNamen = create<State>()((set) => ({
  namen: {},
  geladen: false,
  laden: () => {
    laedt ??= fetch(API, { cache: "no-store" })
      .then((antwort) => (antwort.ok ? antwort.json() : null))
      .then((daten: { namen?: Record<string, string> } | null) =>
        set({ namen: daten?.namen ?? {}, geladen: true })
      )
      .catch(() => set({ geladen: true }))
      .finally(() => {
        laedt = null
      })
    return laedt
  },
  setzen: async (schluessel, name) => {
    try {
      const antwort = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schluessel, name }),
      })
      if (!antwort.ok) return false
      const daten = (await antwort.json()) as { namen?: Record<string, string> }
      set({ namen: daten.namen ?? {} })
      return true
    } catch {
      return false
    }
  },
}))

/** Unter welchem Pfad der Name einer Pose steht: bei einem Paar der der nicht gespiegelten Pose. */
function schluesselVon(p: Pose, posen: readonly Pose[]): string {
  if (!GESPIEGELT.test(p.name)) return p.pfad
  const basis = p.name.replace(GESPIEGELT, "")
  return (
    posen.find(
      (q) => q.gruppe === p.gruppe && q.name === basis && q.pfad !== p.pfad
    )?.pfad ?? p.pfad
  )
}

/** Die Posen mit ihren eigenen Namen. Jede bekommt `schluessel` (wo ihr Name steht) und `urname` (der
    Name aus der Datei, ohne „gespiegelt“). */
export function mitEigenenNamen<P extends Pose>(
  posen: readonly P[],
  namen: Record<string, string>
): (P & { schluessel: string; urname: string })[] {
  return posen.map((p) => {
    const schluessel = schluesselVon(p, posen)
    const eigen = namen[schluessel]
    const gespiegelt = GESPIEGELT.test(p.name)
    return {
      ...p,
      schluessel,
      urname: p.name.replace(GESPIEGELT, ""),
      name: eigen ? `${eigen}${gespiegelt ? " gespiegelt" : ""}` : p.name,
    }
  })
}

/** Die Posen, wie die Brücke sie liefert → mit den eigenen Namen (lädt sie beim ersten Mal). */
export function useEigenePosen<P extends Pose>(posen: P[]) {
  const namen = usePosenNamen((s) => s.namen)
  const geladen = usePosenNamen((s) => s.geladen)
  const laden = usePosenNamen((s) => s.laden)
  useEffect(() => {
    if (!geladen && posen.length) void laden()
  }, [geladen, laden, posen.length])
  return useMemo(() => mitEigenenNamen(posen, namen), [posen, namen])
}
