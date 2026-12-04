import { NextResponse } from "next/server"

import { bridgeFailure, routeClient } from "@/generation/local-route"

/** Home: the folders under ~/ki-studio/Ergebnisse/KI-Vergleiche (model comparisons, the portfolio
    automation's runs), newest first, each with its pictures grouped by subfolder. Read-only. */
export async function GET(request: Request): Promise<NextResponse> {
  const client = await routeClient(request)
  if (client instanceof NextResponse) return client
  try {
    return NextResponse.json(await client.comparisons(), {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (caught) {
    return bridgeFailure(caught)
  }
}
