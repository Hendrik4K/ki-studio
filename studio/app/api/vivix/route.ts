import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import {
  decodeCredentials,
  PLATFORM_KEY_COOKIE,
  toAuthorizationHeader,
} from "@/generation/credentials"

/** Vivix-Guthaben (W- und A-Credits) für den Generieren-Knopf und den Rechner-Wechsler – nur lesen,
    der Schlüssel bleibt in der Brücke. Eine Route statt einer Server-Action (die würde Generieren aufhalten). */
export async function GET(): Promise<NextResponse> {
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl)
    return NextResponse.json({ error: "HF_API_BASE_URL fehlt auf dem Server" }, { status: 500 })
  const jar = await cookies()
  const apiKey = decodeCredentials(jar.get(PLATFORM_KEY_COOKIE)?.value)?.apiKey ?? "lokal"
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/local/vivix/guthaben`, {
      headers: { Authorization: toAuthorizationHeader(apiKey) },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok)
      return NextResponse.json({ error: "Die Brücke meldet einen Fehler" }, { status: 502 })
    return NextResponse.json(await response.json(), { headers: { "Cache-Control": "no-store" } })
  } catch {
    return NextResponse.json({ error: "Die Brücke antwortet nicht" }, { status: 502 })
  }
}
