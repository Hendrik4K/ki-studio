import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"

import { NextResponse } from "next/server"

import { failure, readBody } from "@/generation/local-route"

/**
 * Eigene Namen für die DAZ-Posen (Hendrik 19.11.2026): die Dateien der Posen bleiben, wie sie sind –
 * nur das Studio zeigt einen anderen Namen. Eine kleine Datei in ~/ki-studio, für alle Fenster und
 * Abläufe gleich (siehe lib/studio/posen-namen.ts).
 *
 * GET: { namen: { "<Pfad der .duf>": "Name" } }
 * POST { schluessel, name }: setzt einen Namen (leer oder null: zurück zum Namen der Datei). Es wird
 * immer nur dieser eine Eintrag geändert – zwei Fenster überschreiben sich nicht gegenseitig.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const DATEI = path.join(os.homedir(), "ki-studio", "posen-namen.json")
const MAX_EINTRAEGE = 5000
const NAME_LAENGE = 40

type Namen = Record<string, string>

function fremd(request: Request) {
  const origin = request.headers.get("origin")
  return !!origin && new URL(origin).host !== request.headers.get("host")
}

/** ein Pfad zu einer Pose-Datei, wie ihn die Brücke liefert („…/Pose.duf“) */
function schluesselOk(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length <= 400 &&
    v.toLowerCase().endsWith(".duf") &&
    !v.includes("..")
  )
}

/** der Name ohne „gespiegelt“ am Ende – das hängt das Studio bei der gespiegelten Pose selbst an */
function nameSaeubern(v: unknown): string {
  return typeof v === "string"
    ? v
        .replace(/\s+/g, " ")
        .trim()
        .replace(/\s*gespiegelt$/i, "")
        .slice(0, NAME_LAENGE)
        .trim()
    : ""
}

async function lesen(): Promise<Namen> {
  try {
    const roh = JSON.parse(await fs.readFile(DATEI, "utf8")) as {
      namen?: unknown
    }
    const namen: Namen = {}
    if (roh.namen && typeof roh.namen === "object")
      for (const [k, v] of Object.entries(roh.namen).slice(0, MAX_EINTRAEGE)) {
        const name = nameSaeubern(v)
        if (schluesselOk(k) && name) namen[k] = name
      }
    return namen
  } catch {
    return {}
  }
}

/** one change at a time: read, change one name, write whole, then rename – a crash never leaves half
    a file */
let kette: Promise<unknown> = Promise.resolve()
function aendern(schluessel: string, name: string): Promise<Namen> {
  const naechste = kette.then(async () => {
    const namen = await lesen()
    if (name) namen[schluessel] = name
    else delete namen[schluessel]
    const teil = `${DATEI}.${process.pid}.teil`
    await fs.writeFile(teil, JSON.stringify({ namen }, null, 1))
    await fs.rename(teil, DATEI)
    return namen
  })
  kette = naechste.catch(() => undefined)
  return naechste
}

export async function GET(request: Request): Promise<Response> {
  if (fremd(request))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  return NextResponse.json(
    { namen: await lesen() },
    { headers: { "Cache-Control": "no-store" } }
  )
}

export async function POST(request: Request): Promise<Response> {
  if (fremd(request))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  const { schluessel, name } = await readBody(request)
  if (!schluesselOk(schluessel)) return failure(400, "Unbekannte Pose.")
  try {
    return NextResponse.json({
      namen: await aendern(schluessel, nameSaeubern(name)),
    })
  } catch (caught) {
    return failure(
      500,
      caught instanceof Error ? caught.message : String(caught)
    )
  }
}
