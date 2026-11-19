import { NextResponse } from "next/server"

import { KonsoleFehler, konsoleAktion } from "@/lib/server/claude-konsole"

export const runtime = "nodejs"

const antwort = (value: unknown, status = 200) =>
  NextResponse.json(value, {
    status,
    headers: { "Cache-Control": "no-store" },
  })

export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  try {
    if (origin && new URL(origin).host !== request.headers.get("host"))
      return antwort(
        { error: "Anfragen von fremden Seiten sind nicht erlaubt." },
        403
      )
  } catch {
    return antwort({ error: "Ungültige Herkunft der Anfrage." }, 403)
  }
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return antwort(
      { error: "Anfragen von fremden Seiten sind nicht erlaubt." },
      403
    )
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return antwort({ error: "Bitte JSON senden." }, 415)
  // Base64 adds one third to the 10 MB image limit. Bound chunked requests too.
  const reader = request.body?.getReader()
  if (!reader) return antwort({ error: "Leere Anfrage." }, 400)
  try {
    const chunks: Uint8Array[] = []
    let length = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 14 * 1024 * 1024) {
        await reader.cancel()
        return antwort(
          { error: "Die Anfrage ist zu groß (Bilder höchstens 10 MB)." },
          413
        )
      }
      chunks.push(value)
    }
    let data: unknown
    try {
      data = JSON.parse(Buffer.concat(chunks).toString("utf8"))
    } catch {
      return antwort({ error: "Ungültige JSON-Anfrage." }, 400)
    }
    if (!data || typeof data !== "object" || Array.isArray(data))
      return antwort({ error: "Ungültige Anfrage." }, 400)
    return antwort(await konsoleAktion(data as Record<string, unknown>))
  } catch (error) {
    // Filesystem and process errors must never disclose credentials or environment values.
    return antwort(
      {
        error:
          error instanceof KonsoleFehler
            ? error.message
            : "Die Claude-Konsole konnte die Aktion nicht ausführen. Bitte Ordner und Zugriffsrechte prüfen.",
      },
      error instanceof KonsoleFehler ? error.status : 500
    )
  } finally {
    reader.releaseLock()
  }
}
