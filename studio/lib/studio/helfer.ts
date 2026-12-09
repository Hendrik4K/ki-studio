/**
 * Kleine Helfer, die vorher wortgleich in mehreren Bausteinen standen (Aufräumen 28.11.2026).
 * Nur Dinge ohne eigenen Zustand; alles mit Oberfläche oder Speicher gehört in eine eigene Datei.
 */

import type { SyntheticEvent } from "react"

/** eine Weile warten (z. B. zwischen zwei Abfragen bei der Brücke) */
export const warte = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Fehlertext aus einem abgefangenen Fehler (`catch (caught)`): die Meldung, sonst der Wert als Text */
export const fehlerText = (caught: unknown) =>
  caught instanceof Error ? caught.message : String(caught)

/** eine Zahl in die Grenzen min … max zwingen */
export const grenze = (w: number, min: number, max: number) =>
  Math.min(max, Math.max(min, w))

/** Ergebnisse dieses PCs (oder von kiste über den Tunnel): Dateien der Brücke unter /files/ –
    Cloud-Ergebnisse gibt es nur online. */
export function isLocalFile(url: string) {
  return /^http:\/\/(127\.0\.0\.[12]|localhost):(8189|8199)\/files\//.test(url)
}

/** eine Liste von Texten aus dem Speicher dieses Browsers (localStorage, als JSON) – leer, wenn es
    keine gibt oder sie kaputt ist; nur im Browser aufrufen */
export function textListeLesen(key: string): string[] {
  try {
    const roh = window.localStorage.getItem(key)
    const liste: unknown = roh ? JSON.parse(roh) : []
    return Array.isArray(liste)
      ? liste.filter((x): x is string => typeof x === "string")
      : []
  } catch {
    return []
  }
}

/** Es spielt nur eine Aufnahme auf einmal: wer anfängt (onPlay eines <audio>), hält alle anderen an. */
export function andereAudiosPausieren(event: SyntheticEvent<HTMLAudioElement>) {
  document.querySelectorAll("audio").forEach((audio) => {
    if (audio !== event.currentTarget) audio.pause()
  })
}
