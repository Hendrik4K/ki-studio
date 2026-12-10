import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"

import { failure } from "@/generation/local-route"
import { fremd } from "@/lib/server/herkunft"

/**
 * Lokale Vorschau (Hendrik 10.12.2026): Beispielbilder von Modellen, deren Lizenz die kommerzielle
 * Nutzung an eine Umsatzgrenze bindet (Krea 2 Turbo, FLUX 3 Klein), gehören nicht ins öffentliche Repo.
 * Sie liegen nur auf dem Rechner unter `~/ki-studio/Lokale-Vorschau/` (außerhalb von Git) mit denselben
 * Pfaden wie früher unter `public/`. next.config.ts leitet `/modell-staerken/*` und `/beispiele/*` hierher
 * um, wenn die Datei nicht in `public/` liegt. Fehlt sie auch hier, gibt es 404 – das Studio blendet das
 * Bild dann aus. Nur lesen.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const WURZEL = path.join(os.homedir(), "ki-studio", "Lokale-Vorschau")
const BEREICHE = new Set(["modell-staerken", "beispiele"])
const TEIL = /^[\w-][\w.-]{0,119}$/
const TYP: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  json: "application/json; charset=utf-8",
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ pfad: string[] }> }
): Promise<Response> {
  if (fremd(request)) return failure(403, "Nicht erlaubt.")
  const { pfad } = await params
  const endung = pfad.at(-1)?.split(".").pop()?.toLowerCase() ?? ""
  if (
    pfad.length < 2 ||
    pfad.length > 5 ||
    !BEREICHE.has(pfad[0]!) ||
    !pfad.every((teil) => TEIL.test(teil)) ||
    !TYP[endung]
  )
    return failure(404, "Unbekannte Datei.")
  try {
    const daten = await fs.readFile(path.join(WURZEL, ...pfad))
    return new Response(new Uint8Array(daten), {
      headers: {
        "Content-Type": TYP[endung]!,
        "Cache-Control": endung === "json" ? "no-store" : "public, max-age=86400",
      },
    })
  } catch {
    return failure(404, "Diese Vorschau liegt nicht auf diesem Rechner.")
  }
}
