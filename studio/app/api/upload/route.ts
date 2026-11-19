import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import {
  decodeCredentials,
  PLATFORM_KEY_COOKIE,
} from "@/generation/credentials"
import { createPlatformClient, PlatformError } from "@/generation/platform"
import { requireUploadContentType } from "@/generation/upload-contract"

export async function POST(request: Request): Promise<NextResponse> {
  // Compare with the Host the browser addressed: behind `next start -H 127.0.0.1`, request.url
  // reports "localhost", so comparing against it rejected every upload from http://127.0.0.1:3000.
  const origin = request.headers.get("origin")
  if (origin && new URL(origin).host !== request.headers.get("host"))
    return failure(403, "Uploads von fremden Seiten sind nicht erlaubt.")

  let contentType: string
  try {
    const body: unknown = await request.json()
    contentType = requireUploadContentType(
      body && typeof body === "object" && "contentType" in body
        ? body.contentType
        : null
    )
  } catch (error) {
    return failure(
      400,
      error instanceof SyntaxError
        ? "Ungültige Upload-Anfrage."
        : "Dieser Dateityp geht nicht. Möglich sind JPEG, PNG, WebP, GIF, MP4 und WAV."
    )
  }

  const jar = await cookies()
  // The bridge on this PC or the lab PC (KI_STANDORT=kiste) ignores the key, so none is needed there.
  const local =
    process.env.KI_STANDORT === "kiste" ||
    /^https?:\/\/(127\.0\.0\.[12]|localhost)(:\d+)?(\/|$)/.test(
      process.env.HF_API_BASE_URL ?? ""
    )
  const credentials =
    decodeCredentials(jar.get(PLATFORM_KEY_COOKIE)?.value) ??
    (local ? { apiKey: "lokal" } : null)
  if (!credentials)
    return failure(
      401,
      "Für Uploads in die Higgsfield-Cloud fehlt der Schlüssel – in der Seitenleiste unten eintragen."
    )
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl)
    return failure(
      503,
      "Uploads sind nicht eingerichtet: HF_API_BASE_URL fehlt auf dem Server."
    )

  try {
    const ticket = await createPlatformClient({
      ...credentials,
      baseUrl,
    }).createUpload(contentType)
    return NextResponse.json(ticket, {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (error) {
    const status = error instanceof PlatformError ? error.status : 502
    console.error("[upload] Could not prepare reference upload", { status })
    if (status === 401 || status === 403)
      return failure(
        status,
        "Higgsfield hat den Schlüssel abgelehnt. Trag ihn in der Seitenleiste neu ein und versuch es noch einmal."
      )
    if (status === 429)
      return failure(
        429,
        "Zu viele Uploads auf einmal. Warte kurz und versuch es noch einmal."
      )
    return failure(
      502,
      "Der Upload ließ sich nicht vorbereiten. Versuch es noch einmal."
    )
  }
}

function failure(status: number, error: string): NextResponse {
  return NextResponse.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } }
  )
}
