"use client"

import { create } from "zustand"

/**
 * Wo die Anschlüsse eines Bausteins wirklich sitzen, wenn sie neben seinem Inhalt stehen statt in
 * eigenen Zeilen unter dem Kopf (Hendrik 19.11.2026: der Vergleich wird flacher, die Eingänge stehen
 * mittig neben ihren Bildzeilen; die Kameraposition hat ihren Ausgang neben „Aufnahmen“).
 *
 * Der Inhalt markiert die Stellen mit `data-port-anker="<Eingang>"` (oder „@aus“ für den Ausgang);
 * der Baustein misst sie nach jedem Zeichnen und legt die Höhe hier ab – in Punkten der Leinwand
 * ab seiner Oberkante. Die Punkte und die Verbindungslinien lesen beide von hier, so kommen die
 * Linien genau an den Punkten an.
 */
export type PortLagen = Record<string, number>

type State = {
  lagen: Record<string, PortLagen>
  setzen: (blockId: string, lagen: PortLagen) => void
}

export const usePortLagen = create<State>()((set, get) => ({
  lagen: {},
  setzen: (blockId, neu) => {
    const alt = get().lagen[blockId]
    const gleich =
      !!alt &&
      Object.keys(alt).length === Object.keys(neu).length &&
      Object.entries(neu).every(([k, v]) => alt[k] === v)
    if (gleich || (!alt && !Object.keys(neu).length)) return
    set((s) => ({ lagen: { ...s.lagen, [blockId]: neu } }))
  },
}))

/** Misst die markierten Stellen in einem Baustein (`root` = sein äußerer Rahmen, auch gezoomt). */
export function portLagenMessen(root: HTMLElement): PortLagen {
  const rahmen = root.getBoundingClientRect()
  const zoom = root.offsetHeight ? rahmen.height / root.offsetHeight : 1
  const lagen: PortLagen = {}
  root.querySelectorAll<HTMLElement>("[data-port-anker]").forEach((anker) => {
    const id = anker.dataset.portAnker
    const r = anker.getBoundingClientRect()
    if (!id || !r.height || id in lagen) return
    lagen[id] = Math.round((r.top + r.height / 2 - rahmen.top) / (zoom || 1))
  })
  return lagen
}
