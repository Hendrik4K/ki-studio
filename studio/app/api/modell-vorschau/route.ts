import { spawn } from "node:child_process"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"

import { NextResponse } from "next/server"

import { failure } from "@/generation/local-route"
import { fremd } from "@/lib/server/herkunft"
import {
  GALERIE_ORDNER,
  type GalerieBild,
} from "@/lib/studio/modell-galerie-ordner"
import { desktopErlaubt } from "@/lib/studio/zugang-anfrage"

/**
 * Modell-Vorschau (Hendrik 04.12.2026): die festen Beispielbilder je Bildmodell aus
 * `~/ki-studio/Modell-Vorschau/<Modell>/`. Nur lesen – hier wird nichts gelöscht.
 *   GET ?modell=<id>              → die Bilder (nur die, die noch im Ordner liegen)
 *   GET ?modell=<id>&bild=<datei> → ein Bild
 *   POST {modell}                 → den Ordner im Dateimanager zeigen (nur am Bildschirm selbst)
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const WURZEL = path.join(os.homedir(), "ki-studio", "Modell-Vorschau")
const DATEI = /^[\w.-]{1,120}\.(jpe?g|png|webp)$/i
const TYP: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
}

function ordner(modell: string | null) {
  const name = modell ? GALERIE_ORDNER[modell] : undefined
  return name ? path.join(WURZEL, name) : null
}

type Eintrag = Partial<Omit<GalerieBild, "src">> & { datei?: string }

export async function GET(request: Request): Promise<Response> {
  if (fremd(request)) return failure(403, "Nicht erlaubt.")
  const frage = new URL(request.url).searchParams
  const modell = frage.get("modell")
  const dir = ordner(modell)
  if (!dir || !modell) return failure(404, "Für dieses Modell gibt es keine Vorschau.")

  const bild = frage.get("bild")
  if (bild) {
    if (!DATEI.test(bild)) return failure(400, "Unbekanntes Bild.")
    try {
      const daten = await fs.readFile(path.join(dir, bild))
      const endung = bild.split(".").pop()?.toLowerCase() ?? "jpg"
      return new Response(new Uint8Array(daten), {
        headers: {
          "Content-Type": TYP[endung] ?? "image/jpeg",
          "Cache-Control": "public, max-age=86400",
        },
      })
    } catch {
      return failure(404, "Dieses Bild gibt es nicht mehr.")
    }
  }

  const dateien = await fs.readdir(dir).catch(() => [] as string[])
  const da = new Set(dateien.filter((d) => DATEI.test(d)))
  const roh = JSON.parse(
    await fs.readFile(path.join(dir, "liste.json"), "utf8").catch(() => "[]")
  ) as unknown
  const liste = Array.isArray(roh) ? (roh as Eintrag[]) : []
  const bilder: GalerieBild[] = []
  const gesehen = new Set<string>()
  const adresse = (datei: string) =>
    `/api/modell-vorschau?modell=${encodeURIComponent(modell)}&bild=${encodeURIComponent(datei)}`
  // erst in der Reihenfolge der Liste (mit Prompt und Größe) …
  for (const e of liste) {
    if (typeof e.datei !== "string" || !da.has(e.datei)) continue
    gesehen.add(e.datei)
    bilder.push({
      datei: e.datei,
      src: adresse(e.datei),
      breite: Number(e.breite) || 1024,
      hoehe: Number(e.hoehe) || 1024,
      prompt: typeof e.prompt === "string" ? e.prompt : "",
      format: typeof e.format === "string" ? e.format : undefined,
      sekunden: e.sekunden ? String(e.sekunden) : undefined,
      erstellt: typeof e.erstellt === "string" ? e.erstellt : undefined,
      fsk18: e.fsk18 === true,
    })
  }
  // … dann, was Hendrik selbst in den Ordner gelegt hat (ohne Angaben: quadratisch, bis es geladen ist)
  for (const datei of [...da].sort()) {
    if (gesehen.has(datei)) continue
    bilder.push({ datei, src: adresse(datei), breite: 1024, hoehe: 1024, prompt: "" })
  }
  return NextResponse.json(bilder, { headers: { "Cache-Control": "no-store" } })
}

export async function POST(request: Request): Promise<Response> {
  if (fremd(request)) return failure(403, "Nicht erlaubt.")
  if (!(await desktopErlaubt()))
    return failure(403, "Den Ordner öffnen geht nur direkt am Bildschirm.")
  const body = (await request.json().catch(() => ({}))) as { modell?: unknown }
  const dir = ordner(typeof body.modell === "string" ? body.modell : null)
  if (!dir) return failure(404, "Für dieses Modell gibt es keine Vorschau.")
  await fs.mkdir(dir, { recursive: true })
  const uri = `file://${dir.split("/").map(encodeURIComponent).join("/")}`
  const kind = spawn(
    "gdbus",
    [
      "call",
      "--session",
      "--dest",
      "org.freedesktop.FileManager1",
      "--object-path",
      "/org/freedesktop/FileManager1",
      "--method",
      "org.freedesktop.FileManager1.ShowFolders",
      `['${uri}']`,
      "",
    ],
    { stdio: "ignore", detached: true }
  )
  kind.on("error", () => undefined)
  kind.unref()
  return NextResponse.json({ ok: true, ordner: dir })
}
