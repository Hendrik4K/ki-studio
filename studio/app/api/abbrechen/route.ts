import { NextResponse } from "next/server"

import {
  bridgeFailure,
  failure,
  readBody,
  routeClient,
} from "@/generation/local-route"

/** Stops a job in the bridge – a queued request, or a call of the workshop sent with its own
    `auftrag` (Steckbrief, folder, try-on text). A route, not a server action: it must not wait
    behind the call it stops (see local-route). */
export async function POST(request: Request): Promise<NextResponse> {
  const client = await routeClient(request)
  if (client instanceof NextResponse) return client
  const { auftrag } = await readBody(request)
  if (typeof auftrag !== "string" || !auftrag || auftrag.length > 200)
    return failure(400, "Ungültige Auftragsnummer.")
  try {
    await client.cancel(auftrag)
    return NextResponse.json(
      { status: "canceled" },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (caught) {
    return bridgeFailure(caught)
  }
}
