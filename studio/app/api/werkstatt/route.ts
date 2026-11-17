import { NextResponse } from "next/server"

import {
  auftragOf,
  bridgeFailure,
  failure,
  readBody,
  routeClient,
} from "@/generation/local-route"

/** The Fashion-Werkstatt's calls that answer only when they are done (Gemma: up to two minutes):
    "steckbrief" (Stoff-Steckbrief of a picture), "anprobe-text" (the try-on instruction),
    "mappe" (the tailor's folder as PDF), "sammelordner" (several reference pictures as one
    sheet) and "ansichten" (Gemma describes each 3D view of a photo series). With `auftrag`,
    /api/abbrechen stops them; the bridge
    then answers 400 „Abgebrochen.“. A route, not a server action (see local-route). */
export async function POST(request: Request): Promise<NextResponse> {
  const client = await routeClient(request)
  if (client instanceof NextResponse) return client
  const { aktion, ...body } = await readBody(request)
  const auftrag = auftragOf(body.auftrag)
  try {
    let answer: unknown
    if (aktion === "steckbrief") {
      if (typeof body.url !== "string" || !body.url)
        return failure(400, "Es fehlt das Bild.")
      answer = await client.fabric(body.url, auftrag)
    } else if (aktion === "anprobe-text") {
      if (typeof body.person !== "string" || typeof body.kleidung !== "string")
        return failure(400, "Es fehlen die Bilder.")
      answer = await client.tryOnText({
        person: body.person,
        kleidung: body.kleidung,
        ...(auftrag ? { auftrag } : {}),
      })
    } else if (aktion === "mappe") {
      answer = await client.folder({ ...body, auftrag })
    } else if (aktion === "sammelordner") {
      const urls = Array.isArray(body.urls)
        ? body.urls.filter((url): url is string => typeof url === "string")
        : []
      if (!urls.length) return failure(400, "Im Sammelordner liegt kein Bild.")
      answer = await client.referenceSheet(urls)
    } else if (aktion === "ansichten") {
      const urls = Array.isArray(body.urls)
        ? body.urls.filter((url): url is string => typeof url === "string")
        : []
      if (!urls.length) return failure(400, "Es fehlen die 3D-Ansichten.")
      answer = await client.describeViews({
        urls,
        ...(auftrag ? { auftrag } : {}),
      })
    } else return failure(400, "Unbekannte Aktion.")
    return NextResponse.json(answer, {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (caught) {
    return bridgeFailure(caught)
  }
}
