import { NextResponse } from "next/server"

import {
  bridgeFailure,
  readBody,
  routeClient,
} from "@/generation/local-route"

/** Lebenszeichen of a window that runs a Fashion-Werkstatt workflow (see
    lib/studio/werkstatt-speicher.ts): POST `{ fenster, fertig? }`. Another window that sees it
    alive does not take up the run's jobs as if they were left over from a reload. */
export async function POST(request: Request): Promise<NextResponse> {
  const client = await routeClient(request)
  if (client instanceof NextResponse) return client
  const { fenster, fertig } = await readBody(request)
  try {
    return NextResponse.json(
      await client.workshopRunner({
        fenster: typeof fenster === "string" ? fenster.slice(0, 20) : "",
        fertig: fertig === true,
      }),
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (caught) {
    return bridgeFailure(caught)
  }
}
