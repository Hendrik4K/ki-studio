import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { decodeCredentials, PLATFORM_KEY_COOKIE } from "./credentials"
import { createPlatformClient, PlatformError } from "./platform"
import { anfrageRolle } from "../lib/studio/zugang-anfrage"

/**
 * Bridge calls as routes instead of server actions: Next runs server actions one at a time per
 * client, so a Gemma call of two minutes would hold up every other action – and a cancel sent as
 * an action would only arrive once the call it cancels is over. Signed in like /api/upload: the
 * key cookie, or none at all for the bridge on this PC (or the lab PC).
 */
export async function routeClient(
  request: Request
): Promise<ReturnType<typeof createPlatformClient> | NextResponse> {
  // the Host the browser addressed (see /api/upload): only the studio's own pages may call
  const origin = request.headers.get("origin")
  if (origin && new URL(origin).host !== request.headers.get("host"))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl)
    return failure(
      503,
      "Die Brücke ist nicht eingerichtet: HF_API_BASE_URL fehlt auf dem Server."
    )
  const jar = await cookies()
  const local =
    process.env.KI_STANDORT === "kiste" ||
    /^https?:\/\/(127\.0\.0\.[12]|localhost)(:\d+)?(\/|$)/.test(baseUrl)
  const credentials =
    decodeCredentials(jar.get(PLATFORM_KEY_COOKIE)?.value) ??
    (local ? { apiKey: "lokal" } : null)
  if (!credentials)
    return failure(
      401,
      "Es fehlt der Schlüssel – in der Seitenleiste unten eintragen."
    )
  return createPlatformClient({
    ...credentials,
    baseUrl,
    rolle: await anfrageRolle(),
  })
}

/** The bridge's own reason (it answers in German) with its status – "Abgebrochen." stays 400. */
export function bridgeFailure(caught: unknown): NextResponse {
  if (caught instanceof PlatformError)
    return failure(caught.status, caught.message)
  return failure(
    502,
    `Die Brücke antwortet nicht: ${caught instanceof Error ? caught.message : String(caught)}`
  )
}

export function failure(status: number, error: string): NextResponse {
  return NextResponse.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } }
  )
}

/** A body read as an object – anything else counts as empty. */
export async function readBody(
  request: Request
): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null)
  return body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {}
}

/** A caller's own id for a call it may stop: 1–80 of [0-9A-Za-z_-], else none. */
export function auftragOf(value: unknown): string | undefined {
  return typeof value === "string" && /^[0-9A-Za-z_-]{1,80}$/.test(value)
    ? value
    : undefined
}
