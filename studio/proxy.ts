import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

import {
  DEVICE_COOKIE,
  DEVICE_COOKIE_OPTIONS,
  resolveDeviceId,
} from "./generation/device"

/** Only requests addressed to this PC itself. A web page that points its own domain at 127.0.0.1
    (DNS rebinding) reaches the port, but sends its own name as Host – turned away here. */
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"])
/** Pages (not the API, built files or images) get the device cookie. */
const DEVICE_PATHS =
  /^\/(?!api|_next\/static|_next\/image|favicon\.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$)/

export function proxy(request: NextRequest) {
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
  if (!DEVICE_PATHS.test(request.nextUrl.pathname)) return NextResponse.next()
  const { deviceId, minted } = resolveDeviceId(
    request.cookies.get(DEVICE_COOKIE)?.value
  )
  if (!minted) return NextResponse.next()
  const response = NextResponse.next()
  response.cookies.set(DEVICE_COOKIE, deviceId, DEVICE_COOKIE_OPTIONS)
  return response
}

export const config = {
  matcher: ["/((?!_next/static).*)"],
}
