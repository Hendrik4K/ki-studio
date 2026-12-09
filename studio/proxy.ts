import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

import {
  DEVICE_COOKIE,
  DEVICE_COOKIE_OPTIONS,
  resolveDeviceId,
} from "./generation/device"
import {
  COOKIE_SEKUNDEN,
  cookieAusstellen,
  cookiePruefen,
  einmalPruefen,
  sicheresZiel,
  zugangPflicht,
} from "./lib/studio/zugang"
import {
  ROLLE_COOKIE,
  ROLLE_HEADER,
  ZUGANG_COOKIE,
  type Rolle,
} from "./lib/studio/zugang-namen"

/** Only requests addressed to this PC itself. A web page that points its own domain at 127.0.0.1
    (DNS rebinding) reaches the port, but sends its own name as Host – turned away here.
    127.0.0.2: the studio on the lab PC kiste, on both ends of the tunnel (kiste/LIESMICH.md). */
const LOCAL_HOSTS = new Set(["127.0.0.1", "127.0.0.2", "localhost", "[::1]"])
/** Pages (not the API, built files or images) get the device cookie. */
const DEVICE_PATHS =
  /^\/(?!api|_next\/static|_next\/image|favicon\.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$)/
/** Video 01 (Windows-Rechner über den Tunnel): erstellen und ansehen. Lesen (GET) darf es die Routen, schreiben nur
    diese – alles andere (Werkstatt, Claude-Konsole, Einstellungen, Code …) bleibt Hendrik. Die Brücke prüft
    zusätzlich selbst, was video01 dort darf (Kopfzeile X-KI-Rolle). */
const VIDEO01_POST = /^\/api\/(?:upload|lebenszeichen|abbrechen)$/
const VIDEO01_GESPERRT = /^\/(?:claude-konsole|zuschauer|api\/(?:claude-konsole|code-werkstatt|spiegel))(?:\/|$)/
/** The viewer window on kiste only plays back – it may load nothing else of the studio. */
const ZUSCHAUER_PATHS = /^\/(?:zuschauer$|api\/spiegel$|api\/app-symbol$|_next\/|favicon\.ico$)/

function keinZugang(text: string) {
  return new NextResponse(text, {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  })
}

/** kiste: a one-time code (from ki-studio-dienst) becomes the signed cookie, then on to the studio. */
async function einloesen(request: NextRequest) {
  const rolle = await einmalPruefen(request.nextUrl.searchParams.get("code"))
  if (!rolle)
    return keinZugang(
      "Dieser Zugangscode ist abgelaufen oder schon benutzt. Im KI-Studio auf deinem PC noch einmal „KI-Kiste“ wählen."
    )
  const ziel = new URL(sicheresZiel(request.nextUrl.searchParams.get("ziel")), request.url)
  const antwort = NextResponse.redirect(ziel, 303)
  const gemeinsam = { path: "/", sameSite: "lax" as const, maxAge: COOKIE_SEKUNDEN }
  antwort.cookies.set(ZUGANG_COOKIE, await cookieAusstellen(rolle), { ...gemeinsam, httpOnly: true })
  antwort.cookies.set(ROLLE_COOKIE, rolle, gemeinsam)
  antwort.headers.set("Cache-Control", "no-store")
  return antwort
}

export async function proxy(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").replace(/:\d+$/, "")
  if (!LOCAL_HOSTS.has(host))
    return new NextResponse("Nur lokal erreichbar", { status: 403 })
  // The API is only for the studio's own pages: a request a browser makes from another site (or from a
  // generated page) is refused – no cross-site requests that set the app symbol or wake ComfyUI.
  const site = request.headers.get("sec-fetch-site")
  if (
    request.nextUrl.pathname.startsWith("/api/") &&
    site &&
    site !== "same-origin" &&
    site !== "none"
  )
    return new NextResponse("Nicht erlaubt", { status: 403 })

  // Lab PC kiste (KI_ZUGANG set): every account there reaches 127.0.0.x – only with the signed cookie.
  let rolle: Rolle | null = null
  if (zugangPflicht()) {
    if (request.nextUrl.pathname === "/zugang") return einloesen(request)
    rolle = await cookiePruefen(request.cookies.get(ZUGANG_COOKIE)?.value)
    if (!rolle)
      return keinZugang(
        "Kein Zugang. Das KI-Studio auf kiste öffnet sich über „KI-Kiste“ im Studio auf Hendriks PC oder über „KI-Studio“ auf dem Schreibtisch von kiste."
      )
    if (rolle === "zuschauer" && !ZUSCHAUER_PATHS.test(request.nextUrl.pathname))
      return keinZugang("Das Zuschauerfenster zeigt nur die Live-Ansicht.")
    if (rolle === "video01") {
      const pfad = request.nextUrl.pathname
      if (
        VIDEO01_GESPERRT.test(pfad) ||
        (pfad.startsWith("/api/") &&
          request.method !== "GET" &&
          !VIDEO01_POST.test(pfad))
      )
        return keinZugang("Das ist für Video 01 nicht freigeschaltet – nur Bilder und Videos erstellen und ansehen.")
    }
  }
  const requestHeaders = new Headers(request.headers)
  requestHeaders.delete(ROLLE_HEADER) // never trust one sent along
  if (rolle) requestHeaders.set(ROLLE_HEADER, rolle)
  const response = NextResponse.next({ request: { headers: requestHeaders } })

  if (!DEVICE_PATHS.test(request.nextUrl.pathname)) return response
  const { deviceId, minted } = resolveDeviceId(
    request.cookies.get(DEVICE_COOKIE)?.value
  )
  if (minted) response.cookies.set(DEVICE_COOKIE, deviceId, DEVICE_COOKIE_OPTIONS)
  return response
}

export const config = {
  matcher: ["/((?!_next/static).*)"],
}
