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
    sheet), "licht" (Licht-Studio: a Blender stage's light on its AI photo, under a second),
    "ansichten" (Gemma describes each 3D view of a photo series) and "beschreiben"
    (Gemma improves a Sammelordner's words for the picture model), "charakter-blatt"
    (Charakter-Workflow: fields → sheet + folder). With `auftrag`,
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
    } else if (aktion === "licht") {
      if (typeof body.ki !== "string" || typeof body.vorlage !== "string")
        return failure(400, "Es fehlen das KI-Foto oder das Blender-Bild.")
      answer = await client.transferLight({
        ki: body.ki,
        vorlage: body.vorlage,
        // Lichtstufen fotorealistisch: only the light's broad course (Professor 20.11.2026)
        ...(body.weich === true ? { weich: true } : {}),
        // Kamerapositionen s2/s3 (Runde 6): checked like always, but at most the light's broad course
        ...(body.hoechstensWeich === true ? { hoechstens_weich: true } : {}),
      })
    } else if (aktion === "schaerfe") {
      // Shooting: the room behind the person blurs like a lens would
      if (typeof body.bild !== "string" || typeof body.maske !== "string")
        return failure(400, "Es fehlen das Foto oder die freigestellte Person.")
      answer = await client.depthOfField({
        bild: body.bild,
        maske: body.maske,
        staerke: typeof body.staerke === "number" ? body.staerke : 0,
      })
    } else if (aktion === "ansichten") {
      const urls = Array.isArray(body.urls)
        ? body.urls.filter((url): url is string => typeof url === "string")
        : []
      if (!urls.length) return failure(400, "Es fehlen die 3D-Ansichten.")
      answer = await client.describeViews({
        urls,
        ...(auftrag ? { auftrag } : {}),
      })
    } else if (aktion === "vorschlag") {
      answer = await client.suggestDescription({
        rolle: typeof body.rolle === "string" ? body.rolle : "frei",
        vorher: Array.isArray(body.vorher)
          ? body.vorher.filter((x): x is string => typeof x === "string")
          : [],
        // the prompt field of a block: what belongs in it (English), and whether it is a list
        ...(typeof body.thema === "string" && body.thema.trim()
          ? { thema: body.thema.slice(0, 800), liste: body.liste === true }
          : {}),
        ...(auftrag ? { auftrag } : {}),
      })
    } else if (aktion === "beschreiben") {
      if (typeof body.text !== "string" || !body.text.trim())
        return failure(400, "Es fehlt die Beschreibung.")
      answer = await client.describePicture({
        text: body.text,
        rolle: typeof body.rolle === "string" ? body.rolle : "frei",
        naehe: typeof body.naehe === "number" ? body.naehe : 0.5,
        ...(auftrag ? { auftrag } : {}),
      })
    } else if (aktion === "charakter-blatt") {
      // Charakter-Workflow: die fertigen Felder → Blatt + Ergebnis-Ordner
      if (!body.kacheln || typeof body.kacheln !== "object")
        return failure(400, "Es fehlen die Felder.")
      answer = await client.characterSheet({
        kacheln: body.kacheln,
        startbild: typeof body.startbild === "string" ? body.startbild : "",
        titel: typeof body.titel === "string" ? body.titel : "",
        // the figure's details (d1 …: titel, motiv) – their places on the sheet follow their number
        ...(Array.isArray(body.details) ? { details: body.details } : {}),
        // the workflow it belongs to (a copy of the recipe files its sheets apart)
        ...(typeof body.ablauf === "string" ? { ablauf: body.ablauf } : {}),
        protokoll:
          body.protokoll && typeof body.protokoll === "object"
            ? body.protokoll
            : {},
      })
    } else if (aktion === "charakter-details") {
      // Character Sheet Pro: which details this figure has (Gemma looks at the start picture)
      if (typeof body.startbild !== "string" || !body.startbild)
        return failure(400, "Es fehlt das Startbild.")
      answer = await client.characterDetails({
        startbild: body.startbild,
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
