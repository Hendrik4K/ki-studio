import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"

import { NextResponse } from "next/server"

import { failure, readBody } from "@/generation/local-route"
import { LICHT_BEREICH, LICHT_ROLLEN } from "@/lib/studio/licht-setup"
import type { LichtSetup, LichtWerte } from "@/lib/studio/licht-setup"

/**
 * Beleuchtung (Tutorial Licht, Hendrik 19.11.2026): the presets made by hand, the „Custom“ slot
 * (the last setting made by hand, it is always there to go back to) and the names given to the
 * four lamps. One small file in ~/ki-studio, on this PC only – see lib/studio/licht-presets.ts.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const DATEI = path.join(os.homedir(), "ki-studio", "licht-presets.json")

type Preset = { id: string; name: string; setup: LichtSetup }
type Daten = {
  presets: Preset[]
  custom: LichtSetup | null
  namen: Partial<Record<string, string>>
  /** the preset clicked last – two presets may light the same */
  wahl: string | null
  /** the built-in presets renamed or overwritten by hand, by their original name */
  fest: Record<string, { name?: string; setup?: LichtSetup }>
  /** Live-Blender: the step of the quality slider */
  liveQualitaet: number | null
}

function fremd(request: Request) {
  const origin = request.headers.get("origin")
  return !!origin && new URL(origin).host !== request.headers.get("host")
}

/** Only the lamps' numbers, inside the sliders' ranges. */
function setupPruefen(roh: unknown): LichtSetup {
  const out: LichtSetup = {}
  if (!roh || typeof roh !== "object") return out
  for (const rolle of LICHT_ROLLEN) {
    const werte = (roh as Record<string, unknown>)[rolle]
    if (!werte || typeof werte !== "object") continue
    const lampe: Partial<LichtWerte> = {}
    for (const k of Object.keys(LICHT_BEREICH) as (keyof LichtWerte)[]) {
      const v = (werte as Record<string, unknown>)[k]
      const b = LICHT_BEREICH[k]
      if (typeof v === "number" && Number.isFinite(v))
        lampe[k] = Math.min(b.max, Math.max(b.min, v))
    }
    if (Object.keys(lampe).length) out[rolle] = lampe
  }
  return out
}

const name = (v: unknown, laenge = 40) =>
  typeof v === "string" ? v.trim().slice(0, laenge) : ""

function pruefen(roh: Record<string, unknown>): Daten {
  const presets = Array.isArray(roh.presets)
    ? roh.presets
        .filter(
          (p): p is Record<string, unknown> => !!p && typeof p === "object"
        )
        .slice(0, 100)
        .map((p) => ({
          id: name(p.id, 60) || randomUUID(),
          name: name(p.name) || "Custom",
          setup: setupPruefen(p.setup),
        }))
    : []
  const namen: Daten["namen"] = {}
  if (roh.namen && typeof roh.namen === "object")
    for (const rolle of LICHT_ROLLEN) {
      const n = name((roh.namen as Record<string, unknown>)[rolle], 24)
      if (n) namen[rolle] = n
    }
  const fest: Daten["fest"] = {}
  if (roh.fest && typeof roh.fest === "object")
    for (const [k, v] of Object.entries(
      roh.fest as Record<string, unknown>
    ).slice(0, 30)) {
      if (!v || typeof v !== "object" || !name(k)) continue
      const e = v as Record<string, unknown>
      const eintrag: Daten["fest"][string] = {}
      if (name(e.name)) eintrag.name = name(e.name)
      if (e.setup) eintrag.setup = setupPruefen(e.setup)
      if (Object.keys(eintrag).length) fest[name(k)] = eintrag
    }
  const q = Number(roh.liveQualitaet)
  return {
    presets,
    custom: roh.custom ? setupPruefen(roh.custom) : null,
    namen,
    wahl: name(roh.wahl, 80) || null,
    fest,
    liveQualitaet:
      roh.liveQualitaet != null && Number.isInteger(q) && q >= 0 && q <= 9
        ? q
        : null,
  }
}

async function lesen(): Promise<Daten> {
  try {
    return pruefen(JSON.parse(await fs.readFile(DATEI, "utf8")))
  } catch {
    return {
      presets: [],
      custom: null,
      namen: {},
      wahl: null,
      fest: {},
      liveQualitaet: null,
    }
  }
}

/** one write at a time; written whole, then renamed – a crash never leaves half a file */
let kette: Promise<unknown> = Promise.resolve()
function schreiben(daten: Daten): Promise<void> {
  const naechste = kette.then(async () => {
    const teil = `${DATEI}.${process.pid}.teil`
    await fs.writeFile(teil, JSON.stringify(daten, null, 1))
    await fs.rename(teil, DATEI)
  })
  kette = naechste.catch(() => undefined)
  return naechste
}

export async function GET(request: Request): Promise<Response> {
  if (fremd(request))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  return NextResponse.json(await lesen(), {
    headers: { "Cache-Control": "no-store" },
  })
}

/** POST: the whole state (presets, custom slot, names), replacing the saved one. */
export async function POST(request: Request): Promise<Response> {
  if (fremd(request))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  const daten = pruefen(await readBody(request))
  try {
    await schreiben(daten)
    return NextResponse.json(daten)
  } catch (caught) {
    return failure(
      500,
      caught instanceof Error ? caught.message : String(caught)
    )
  }
}
