import { NextResponse } from "next/server"

import { toAuthorizationHeader } from "@/generation/credentials"
import { failure, readBody } from "@/generation/local-route"
import { desktopErlaubt } from "@/lib/studio/zugang-anfrage"

/** The Code-Werkstatt (area "Code" on this PC): a website folder read, reviewed and changed by a small local code
    model – all of it done by the local bridge (~/ki-studio/code-werkstatt.py), never by the browser.
    POST `{ aktion, ...daten }` → the bridge's answer, or `{ error }`. A route, not a server action (see
    local-route): model runs are jobs that are polled, and the folder dialog may stay open for minutes. */
const AKTIONEN = new Set([
  "modelle",
  "zuletzt",
  "oeffnen",
  "stand",
  "datei",
  "verlauf",
  "pruefen",
  "aendern",
  "geruest",
  "auftrag",
  "abbrechen",
  "uebernehmen",
  "verwerfen",
  "rueckgaengig",
  "wiederherstellen",
  "ordner-waehlen",
  "zeigen",
])
/** These open something on the studio PC's own screen – only for whoever sits in front of it (KI-Kiste). */
const AM_PC = new Set(["ordner-waehlen", "zeigen"])
/** Only the bridge on this PC – folders and code never go anywhere else. */
const LOKAL = /^https?:\/\/(127\.0\.0\.[12]|localhost)(:\d+)?(\/|$)/

export async function POST(request: Request): Promise<NextResponse> {
  const origin = request.headers.get("origin")
  if (origin && new URL(origin).host !== request.headers.get("host"))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl || !LOKAL.test(baseUrl))
    return failure(
      503,
      "Die Code-Werkstatt braucht die Brücke auf diesem PC (HF_API_BASE_URL)."
    )
  const { aktion, ...daten } = await readBody(request)
  if (typeof aktion !== "string" || !AKTIONEN.has(aktion))
    return failure(400, "Unbekannte Aktion der Code-Werkstatt.")
  if (AM_PC.has(aktion) && !(await desktopErlaubt()))
    return failure(403, "Das geht nur direkt am PC.")
  try {
    const response = await fetch(
      `${baseUrl.replace(/\/$/, "")}/local/website/${aktion}`,
      {
        method: "POST",
        headers: {
          Authorization: toAuthorizationHeader("lokal"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(daten),
        cache: "no-store",
        // the folder dialog waits for the person at the PC (the bridge gives up after 10 minutes)
        signal: AbortSignal.timeout(
          aktion === "ordner-waehlen" ? 610_000 : 60_000
        ),
      }
    )
    const payload: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const detail =
        payload && typeof payload === "object" && "detail" in payload
          ? String((payload as { detail: unknown }).detail)
          : null
      return failure(
        response.status,
        detail ?? `Die Brücke meldet einen Fehler (${response.status}).`
      )
    }
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (caught) {
    return failure(
      502,
      `Die Brücke antwortet nicht: ${caught instanceof Error ? caught.message : String(caught)}`
    )
  }
}
