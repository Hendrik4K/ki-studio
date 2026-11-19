import { headers } from "next/headers"

import { zugangPflicht } from "./zugang"
import { istRolle, ROLLE_HEADER, type Rolle } from "./zugang-namen"

/* Für Server-Actions und Routen (nicht für proxy.ts): die Rolle, die der Proxy geprüft hat. */

/** Die vom Proxy geprüfte Rolle dieser Anfrage (null auf Hendriks PC). */
export async function anfrageRolle(): Promise<Rolle | null> {
  if (!zugangPflicht()) return null
  const rolle = (await headers()).get(ROLLE_HEADER)
  return istRolle(rolle) ? rolle : null
}

/** Dinge auf dem Bildschirm des Studio-PCs öffnen (Nemo, Blender, Ordner wählen …): nur, wer davor sitzt. */
export async function desktopErlaubt(): Promise<boolean> {
  if (!zugangPflicht()) return true
  return (await anfrageRolle()) === "vor-ort"
}
