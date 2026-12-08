"use client"

import { useEffect, useSyncExternalStore } from "react"

/** Vivix-Kontostand aus der Brücke (über /api/vivix). Ein gemeinsamer Stand für Knopf und Wechsler;
    neu geholt beim Öffnen, alle 30 s und nach jedem fertigen Vivix-Auftrag (vivixGuthabenNeu). */
export type VivixGuthaben = { schluessel?: boolean; W?: number; A?: number; fehler?: string }

let stand: VivixGuthaben | null = null
let laeuft = false
const hoerer = new Set<() => void>()

export function vivixGuthabenNeu(): void {
  if (laeuft) return
  laeuft = true
  void fetch("/api/vivix", { cache: "no-store" })
    .then((antwort) => antwort.json() as Promise<VivixGuthaben & { error?: string }>)
    .then((daten) => {
      stand = daten.error ? { ...stand, fehler: daten.error } : daten
    })
    .catch(() => {
      stand = { ...stand, fehler: "Die Brücke antwortet nicht." }
    })
    .finally(() => {
      laeuft = false
      hoerer.forEach((h) => h())
    })
}

/** Neuen Stand direkt setzen (nach Löschen oder Eintragen des Schlüssels im Rechner-Menü). */
export function vivixGuthabenSetzen(neu: VivixGuthaben): void {
  stand = neu
  hoerer.forEach((h) => h())
}

function abonnieren(h: () => void) {
  hoerer.add(h)
  return () => hoerer.delete(h)
}

/** `aktiv` = false: nichts holen (z. B. kein Vivix-Modell gewählt) */
export function useVivixGuthaben(aktiv = true): VivixGuthaben | null {
  useEffect(() => {
    if (!aktiv) return
    vivixGuthabenNeu()
    const uhr = window.setInterval(vivixGuthabenNeu, 30_000)
    return () => window.clearInterval(uhr)
  }, [aktiv])
  return useSyncExternalStore(
    abonnieren,
    () => stand,
    () => null
  )
}
