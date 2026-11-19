"use client"

import { useSyncExternalStore } from "react"

import { istRolle, ROLLE_COOKIE, type Rolle } from "./zugang-namen"

function leseRolle(): Rolle | null {
  for (const teil of document.cookie.split(";")) {
    const [name, wert] = teil.trim().split("=")
    if (name === ROLLE_COOKIE) return istRolle(wert) ? wert : null
  }
  return null
}

const ohneAenderung = () => () => {}

/** Die Rolle dieses Browsers im Studio auf kiste: fern (Hendriks PC über den Tunnel), zuschauer, vor-ort –
    null auf Hendriks PC. Ändert sich nur durch Neuladen (/zugang setzt das Cookie). */
export function useRolle(): Rolle | null {
  return useSyncExternalStore(ohneAenderung, leseRolle, () => null)
}

/** Fernansicht oder Zuschauerfenster: Aktionen, die etwas auf dem Bildschirm von kiste öffnen würden
    (Nemo, Blender, Ordner wählen), ausblenden – Downloads laufen ohnehin über diesen Browser. */
export function useFernansicht(): boolean {
  const rolle = useRolle()
  return rolle === "fern" || rolle === "zuschauer"
}

/** Ohne Hook (für Listen von Aktionen, die beim Rendern entstehen): Fernansicht oder Zuschauerfenster?
    Auf dem Server immer false. */
export function istFernansicht(): boolean {
  if (typeof document === "undefined") return false
  const rolle = leseRolle()
  return rolle === "fern" || rolle === "zuschauer"
}
