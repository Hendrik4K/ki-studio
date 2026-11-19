import { NextResponse } from "next/server"

import {
  bridgeFailure,
  failure,
  readBody,
  routeClient,
} from "@/generation/local-route"

/** The Fashion-Werkstatt's workflows, kept by the bridge in ~/ki-studio/werkstatt-ablaeufe.json
    (see lib/studio/werkstatt-speicher.ts). GET: `{ daten }` (null before the first save);
    POST `{ daten }`: the whole state, replacing the saved one. */
export async function GET(request: Request): Promise<NextResponse> {
  const client = await routeClient(request)
  if (client instanceof NextResponse) return client
  try {
    return NextResponse.json(await client.workshopFlows(), {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (caught) {
    return bridgeFailure(caught)
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const client = await routeClient(request)
  if (client instanceof NextResponse) return client
  const { daten, fenster, basis, entfernt } = await readBody(request)
  if (!daten || typeof daten !== "object" || Array.isArray(daten))
    return failure(400, "Es fehlen die Werkstatt-Abläufe.")
  try {
    return NextResponse.json(
      await client.saveWorkshopFlows({
        daten,
        fenster: typeof fenster === "string" ? fenster.slice(0, 20) : "",
        basis: typeof basis === "number" ? basis : null,
        entfernt: Array.isArray(entfernt)
          ? entfernt.filter((id): id is string => typeof id === "string")
          : [],
      }),
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (caught) {
    return bridgeFailure(caught)
  }
}
