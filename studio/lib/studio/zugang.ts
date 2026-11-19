import { istRolle, type Rolle } from "./zugang-namen"

/**
 * Zugang zum KI-Studio auf dem Labor-PC kiste (Profil „ki-kiste“).
 *
 * kiste ist ein Mehrbenutzer-PC: Jedes Konto dort erreicht 127.0.0.x. Deshalb verlangt das Studio dort ein
 * signiertes Cookie. Der Schlüssel (KI_ZUGANG, aus ~/.config/ki-studio/zugang.env) verlässt kiste nie;
 * Browser bekommen nur „v1.<rolle>.<ablauf>.<hmac>“ – über einen Einmal-Code, den
 * ~/.local/bin/ki-studio-dienst ausstellt (kiste/ki-studio-dienst im Repo, gleiches Format).
 *
 * Rollen: fern (Hendriks PC über den Tunnel), zuschauer (das Fenster auf kiste), vor-ort (jemand am
 * Bildschirm von kiste). Brücke und ComfyUI prüfen dasselbe Cookie selbst.
 *
 * Auf Hendriks PC ist KI_ZUGANG nicht gesetzt: dann bleibt alles wie bisher.
 */

export const COOKIE_SEKUNDEN = 12 * 60 * 60

const encoder = new TextEncoder()
let keyPromise: Promise<CryptoKey> | null = null

function schluessel(): string | null {
  const wert = process.env.KI_ZUGANG?.trim()
  return wert && wert.length >= 32 ? wert : null
}

/** true auf kiste (Profil ki-kiste mit gesetztem Schlüssel). */
export function zugangPflicht(): boolean {
  return Boolean(process.env.KI_ZUGANG)
}

function hmacKey(): Promise<CryptoKey> {
  const wert = schluessel()
  if (!wert) throw new Error("KI_ZUGANG fehlt oder ist zu kurz")
  keyPromise ??= crypto.subtle.importKey(
    "raw",
    encoder.encode(wert),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )
  return keyPromise
}

async function hmacHex(text: string): Promise<string> {
  const signatur = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(),
    encoder.encode(text)
  )
  return Array.from(new Uint8Array(signatur), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("")
}

/** Vergleich in konstanter Zeit (gleich lange Hex-Zeichenketten). */
function gleich(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let unterschied = 0
  for (let i = 0; i < a.length; i++)
    unterschied |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return unterschied === 0
}

export async function cookieAusstellen(rolle: Rolle): Promise<string> {
  const ablauf = Math.floor(Date.now() / 1000) + COOKIE_SEKUNDEN
  return `v1.${rolle}.${ablauf}.${await hmacHex(`cookie.${rolle}.${ablauf}`)}`
}

export async function cookiePruefen(
  wert: string | undefined
): Promise<Rolle | null> {
  if (!wert || !schluessel()) return null
  const teile = wert.split(".")
  if (
    teile.length !== 4 ||
    teile[0] !== "v1" ||
    !istRolle(teile[1]) ||
    !/^\d+$/.test(teile[2])
  )
    return null
  if (Number(teile[2]) < Date.now() / 1000) return null
  const rolle = teile[1]
  return gleich(await hmacHex(`cookie.${rolle}.${teile[2]}`), teile[3])
    ? rolle
    : null
}

/** Benutzte Einmal-Codes (Zufallsteil -> Ablauf), damit jeder Code nur einmal gilt. */
const benutzt = new Map<string, number>()

export async function einmalPruefen(code: string | null): Promise<Rolle | null> {
  if (!code || !schluessel()) return null
  const teile = code.split(".")
  if (
    teile.length !== 5 ||
    teile[0] !== "v1" ||
    !istRolle(teile[1]) ||
    !/^\d+$/.test(teile[2]) ||
    !/^[0-9a-f]{24}$/.test(teile[3])
  )
    return null
  const jetzt = Date.now() / 1000
  const ablauf = Number(teile[2])
  if (ablauf < jetzt || ablauf > jetzt + 120) return null
  for (const [zufall, bis] of benutzt) if (bis < jetzt) benutzt.delete(zufall)
  if (benutzt.has(teile[3])) return null
  const rolle = teile[1]
  const soll = await hmacHex(`einmal.${rolle}.${teile[2]}.${teile[3]}`)
  if (!gleich(soll, teile[4])) return null
  benutzt.set(teile[3], ablauf)
  return rolle
}

/** Nur Pfade innerhalb des Studios als Ziel nach dem Einlösen (keine Weiterleitung nach außen). */
export function sicheresZiel(ziel: string | null): string {
  return ziel && /^\/(?![/\\])[\w\-./?=&%]*$/.test(ziel) ? ziel : "/"
}
