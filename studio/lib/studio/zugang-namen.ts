/**
 * Namen und Rollen für den Zugang zum KI-Studio auf kiste – ohne Server-Code, auch im Browser nutzbar.
 * Die Prüfung selbst steht in zugang.ts (nur auf dem Server).
 */

/** video01: der Windows-Rechner „Video 01“ über seinen eigenen SSH-Tunnel – erstellen und ansehen, eigene
    Ergebnisse unter „…/Video 01/“, Hendriks Bestand nur ansehen und herunterladen. */
export const ROLLEN = ["fern", "zuschauer", "vor-ort", "video01"] as const
export type Rolle = (typeof ROLLEN)[number]

export const ZUGANG_COOKIE = "ki_zugang"
/** Nur zur Anzeige im Browser (nicht HttpOnly) – geprüft wird immer ZUGANG_COOKIE. */
export const ROLLE_COOKIE = "ki_rolle"
/** Vom Proxy gesetzte Anfrage-Kopfzeile mit der geprüften Rolle (eine mitgeschickte wird überschrieben). */
export const ROLLE_HEADER = "x-ki-rolle"
/** So heißt die Rolle video01 in der Oberfläche und als Unterordner unter Ergebnisse. */
export const VIDEO01_NAME = "Video 01"

/** Studio auf dem Labor-PC kiste (im Build festgelegt). */
export const AUF_KISTE = process.env.NEXT_PUBLIC_KI_STANDORT === "ki-kiste"
/** So erreicht man die Studios: das auf kiste über den Tunnel, das auf Hendriks PC direkt. */
export const KISTE_STUDIO = "http://127.0.0.2:3100"
export const PC_STUDIO = "http://127.0.0.1:3000"

export function istRolle(wert: string | null | undefined): wert is Rolle {
  return wert != null && (ROLLEN as readonly string[]).includes(wert)
}
