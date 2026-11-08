import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import {
  decodeCredentials,
  PLATFORM_KEY_COOKIE,
  toAuthorizationHeader,
} from "@/generation/credentials"

/** Live values of this PC (graphics card, processor, memory) from the local bridge.
    A route instead of a server action: Next runs server actions one at a time per
    client, so polling these every second would queue ahead of Generate. */
export async function GET(): Promise<NextResponse> {
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl)
    return NextResponse.json(
      { error: "HF_API_BASE_URL fehlt auf dem Server" },
      { status: 500 }
    )
  const jar = await cookies()
  // The local bridge ignores the key's value, so the gauges work before one is saved.
  const apiKey =
    decodeCredentials(jar.get(PLATFORM_KEY_COOKIE)?.value)?.apiKey ?? "lokal"
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/local/system`, {
      headers: { Authorization: toAuthorizationHeader(apiKey) },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    })
    if (!response.ok)
      return NextResponse.json(
        { error: "Die Brücke meldet einen Fehler" },
        { status: 502 }
      )
    return NextResponse.json(await response.json(), {
      headers: { "Cache-Control": "no-store" },
    })
  } catch {
    return NextResponse.json(
      { error: "Die Brücke antwortet nicht" },
      { status: 502 }
    )
  }
}
