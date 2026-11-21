import { NextResponse } from "next/server"

import {
  bridgeFailure,
  failure,
  readBody,
  routeClient,
} from "@/generation/local-route"

/**
 * Eigene Stile der Werkzeuge Charakter-Sheet und Fashion (Hendrik 21.11.2026) – gespeichert von
 * der Brücke in ~/ki-studio/werkzeug-stile.json (change_tool_styles in comfy-bruecke.py).
 *
 * GET: { charakter: { eigene: [{ id, name, text, bilder }], ausgeblendet: [Name] }, fashion: … }
 * POST { werkzeug, aktion: "speichern", name, text } – gleicher Name überschreibt den eigenen Stil
 * POST { werkzeug, aktion: "loeschen", id }
 * POST { werkzeug, aktion: "ausblenden", name } – nur mitgelieferte, nie „Standard“
 * POST { werkzeug, aktion: "wiederherstellen" } – alle ausgeblendeten zurück
 * Jede Antwort ist der neue Stand wie bei GET.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const AKTIONEN = new Set([
  "speichern",
  "loeschen",
  "ausblenden",
  "wiederherstellen",
])

export async function GET(request: Request): Promise<NextResponse> {
  const client = await routeClient(request)
  if (client instanceof NextResponse) return client
  try {
    return NextResponse.json(await client.toolStyles(), {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (caught) {
    return bridgeFailure(caught)
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const client = await routeClient(request)
  if (client instanceof NextResponse) return client
  const body = await readBody(request)
  if (typeof body.werkzeug !== "string" || !body.werkzeug)
    return failure(400, "Es fehlt das Werkzeug.")
  if (typeof body.aktion !== "string" || !AKTIONEN.has(body.aktion))
    return failure(400, "Unbekannte Aktion für die Stile.")
  const change: Record<string, unknown> = {
    werkzeug: body.werkzeug,
    aktion: body.aktion,
  }
  for (const key of ["name", "text", "id"] as const)
    if (typeof body[key] === "string") change[key] = body[key]
  try {
    return NextResponse.json(await client.toolStyles(change), {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (caught) {
    return bridgeFailure(caught)
  }
}
