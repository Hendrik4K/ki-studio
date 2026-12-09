import { NextResponse } from "next/server"

import { readBody, routeClient } from "@/generation/local-route"
import {
  istProfessorinDatei,
  profAusblenden,
} from "@/lib/studio/professorin-kleidung"
import { anatomieFigurPruefen } from "@/lib/server/fsk18-figur"
import { desktopErlaubt } from "@/lib/studio/zugang-anfrage"

/**
 * Live-Blender und das Prüfen einer Blender-Datei als Route statt als Server-Action (08.12.2026):
 * Next führt Server-Actions eines Fensters nacheinander aus – das Live-Bild (alle paar hundert ms)
 * und „Blender schaut in die Datei“ hielten sonst z. B. die Personenliste auf. Die Antworten sind
 * dieselben wie bei den alten Actions: bei einem Fehler `{ fehler }`.
 *
 * Shot-Planer „Speed“ (08.12.2026): `art: "glb"` holt die Figur als GLB für three.js (die Brücke
 * exportiert sie einmal auf der CPU und antwortet bis dahin `{ status: "laeuft" }`).
 *
 * Shot-Planer „Blatt fertigstellen“ (08.12.2026): `art: "blatt"` reiht den Auftrag in die Warteschlange der Brücke
 * (veredeln, freistellen, Blatt), `"blatt-status"` liest seinen Stand, `"blatt-abbrechen"` bricht ihn ab.
 *
 * POST { art: "start" | "bild" | "status" | "ende" | "pruefen" | "glb" | "blatt" | "blatt-status"
 *        | "blatt-abbrechen", id?, body? }
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** FSK-18-Schutz fest (Professor-Fassung, kiste) – wie in generation/actions.ts */
const SCHUTZ_FEST =
  Boolean(process.env.KI_ZUGANG) || process.env.KI_SCHUTZ_FEST === "1"

/** Die Professorin: was sie weglässt, folgt ihren Regeln, bevor Blender es bekommt (wie actions.ts).
    FSK-18 (09.12.2026): eine Figur mit Anatomie-Teilen nur bei ausgeschaltetem Schutz. */
async function mitKleidungsRegeln(body: Record<string, unknown>) {
  await anatomieFigurPruefen(body.blend)
  if (!istProfessorinDatei(body.blend) || !Array.isArray(body.ausblenden))
    return body
  const liste = body.ausblenden.filter(
    (n): n is string => typeof n === "string"
  )
  return { ...body, ausblenden: profAusblenden(liste, SCHUTZ_FEST) }
}

function objekt(wert: unknown): Record<string, unknown> {
  if (!wert || typeof wert !== "object" || Array.isArray(wert))
    throw new Error("Ungültige Angaben")
  return wert as Record<string, unknown>
}

function idVon(wert: unknown): string {
  if (typeof wert !== "string" || !/^[\w.-]{1,120}$/.test(wert))
    throw new Error("Ungültige ID")
  return wert
}

const antwort = (daten: unknown) =>
  NextResponse.json(daten ?? null, { headers: { "Cache-Control": "no-store" } })

export async function POST(request: Request) {
  const client = await routeClient(request) // prüft auch die Herkunft
  if (client instanceof NextResponse) return client
  const daten = await readBody(request)
  try {
    const art = daten.art
    if (art === "glb") {
      if (!(await desktopErlaubt()))
        throw new Error(
          "Die Speed-Vorschau geht nur direkt am Bildschirm von kiste."
        )
      return antwort(
        await client.modelGlb(await mitKleidungsRegeln(objekt(daten.body)))
      )
    }
    if (art === "start" || art === "pruefen") {
      if (!(await desktopErlaubt()))
        throw new Error(
          "Das geht nur direkt am Bildschirm von kiste. Die Ergebnisse liegen dort unter ~/ki-studio/Ergebnisse – herunterladen geht von hier."
        )
      return antwort(
        art === "start"
          ? await client.liveStart(await mitKleidungsRegeln(objekt(daten.body)))
          : await client.modelCheck(objekt(daten.body))
      )
    }
    if (art === "blatt")
      return antwort(await client.shotSheet(objekt(daten.body)))
    if (art === "blatt-status")
      return antwort(await client.shotSheetStatus(idVon(daten.id)))
    if (art === "blatt-abbrechen")
      return antwort(await client.cancelShotSheet(idVon(daten.id)))
    if (art === "bild")
      return antwort(await client.liveBild(idVon(daten.id), objekt(daten.body)))
    if (art === "status")
      return antwort(await client.liveStatus(idVon(daten.id)))
    if (art === "ende") return antwort(await client.liveEnde(idVon(daten.id)))
    throw new Error("Unbekannte Art")
  } catch (caught) {
    return antwort({
      fehler: caught instanceof Error ? caught.message : String(caught),
    })
  }
}
