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

/** Rechner-Menü (Hendrik 08.12.2026): Schlüssel löschen ({loeschen: true}) oder neu eintragen ({schluessel}).
    Nur vom Studio selbst (gleiche Herkunft), nie von fremden Seiten; der Schlüssel kommt nie zurück. */
export async function POST(request: Request): Promise<NextResponse> {
  if (request.headers.get("sec-fetch-site") !== "same-origin")
    return NextResponse.json({ error: "Nicht erlaubt" }, { status: 403 })
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl)
    return NextResponse.json({ error: "HF_API_BASE_URL fehlt auf dem Server" }, { status: 500 })
  let daten: { loeschen?: unknown; schluessel?: unknown }
  try {
    daten = (await request.json()) as typeof daten
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage" }, { status: 400 })
  }
  const body =
    daten.loeschen === true
      ? { loeschen: true }
      : typeof daten.schluessel === "string"
        ? { schluessel: daten.schluessel }
        : null
  if (!body) return NextResponse.json({ error: "Ungültige Anfrage" }, { status: 400 })
  const jar = await cookies()
  const apiKey = decodeCredentials(jar.get(PLATFORM_KEY_COOKIE)?.value)?.apiKey ?? "lokal"
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/local/vivix/schluessel`, {
      method: "POST",
      headers: { Authorization: toAuthorizationHeader(apiKey), "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    })
    const antwort = (await response.json().catch(() => ({}))) as Record<string, unknown>
    if (!response.ok)
      return NextResponse.json(
        { error: typeof antwort.detail === "string" ? antwort.detail : "Die Brücke meldet einen Fehler" },
        { status: response.status }
      )
    return NextResponse.json(antwort, { headers: { "Cache-Control": "no-store" } })
  } catch {
    return NextResponse.json({ error: "Die Brücke antwortet nicht" }, { status: 502 })
  }
}
