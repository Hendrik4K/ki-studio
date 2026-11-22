import { spawn } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"

import { NextResponse } from "next/server"

import { failure, readBody } from "@/generation/local-route"

/**
 * Gesichts-Vorschau of the Kleiderschrank's „Aussehen“ (Hendrik 20.11.2026): a small portrait of a DAZ
 * figure with the chosen eyes, eyebrows, lips, make-up, eyeliner and head blend –
 * blender/daz/gesicht_vorschau.py on an already built figure (one without looks of its own).
 *
 * Only the CPU (nice -n 19, 4 threads), never the graphics card. Always one Blender at a time: a new
 * portrait waits for the one being drawn (only the newest waits – an older wish is replaced), the small
 * make-up pictures („klein“) only when no portrait waits. Every picture is kept by what it shows, so
 * coming back to a choice shows it at once.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const KI = path.join(os.homedir(), "ki-studio")
const SKRIPT = path.join(KI, "blender", "daz", "gesicht_vorschau.py")
const AUSSEHEN = path.join(KI, "blender", "daz", "aussehen.json")
const FIGUREN = path.join(KI, "Bibliothek", "DAZ", "Blender")
const BILDER = path.join(KI, "Bibliothek", "DAZ", "Vorschau", "gesicht")
const ARBEIT = path.join(os.tmpdir(), "ki-studio-gesicht-vorschau")
const OCIO = path.join(KI, "kleidung3d", "ocio", "config.ocio")
/** the looks a built figure must not have to serve as the portrait's base */
const AUSSEHEN_FELDER = [
  "augen",
  "brauen",
  "lippen",
  "makeup",
  "lidstrich",
  "grundierung",
  "rouge",
  "lidschatten",
  "kopf",
  "koerper",
]
/** kept pictures – the oldest go beyond this */
const BEHALTEN = 400

type Wahl = {
  figur: string
  augen?: string
  brauen?: string
  lippen?: string
  makeup?: string
  /** an id or a colour of its own "#rrggbb" (22.11.2026) */
  lidstrich?: string
  /** the make-up in its parts (22.11.2026) */
  grundierung?: string
  rouge?: string
  lidschatten?: string
  kopf?: Record<string, number>
  haarfarbe?: string
}
type Auftrag = {
  id: string
  schluessel: string
  wahl: Wahl
  basis: string
  klein: boolean
  stand: "wartet" | "rechnet" | "fertig" | "fehler" | "ersetzt"
  text?: string
}
type Schlange = {
  laeuft: Auftrag | null
  warten: Auftrag[]
  alle: Map<string, Auftrag>
}
const lager = globalThis as unknown as { gesichtVorschau?: Schlange }
const schlange: Schlange = (lager.gesichtVorschau ??= {
  laeuft: null,
  warten: [],
  alle: new Map<string, Auftrag>(),
})

function fremd(request: Request) {
  const origin = request.headers.get("origin")
  return !!origin && new URL(origin).host !== request.headers.get("host")
}

const ID = /^[\w-]{1,40}$/
const bildUrl = (schluessel: string) =>
  `/api/gesicht-vorschau?bild=${schluessel}`

/** Only what the portrait shows, checked: ids, a head blend 0…1, the hair colour (eyebrows „wie Haar“). */
function wahlPruefen(roh: unknown): Wahl | null {
  if (!roh || typeof roh !== "object") return null
  const r = roh as Record<string, unknown>
  if (
    typeof r.figur !== "string" ||
    !r.figur.endsWith(".duf") ||
    r.figur.includes("..") ||
    r.figur.length > 300
  )
    return null
  const wahl: Wahl = { figur: r.figur }
  for (const feld of [
    "augen",
    "brauen",
    "lippen",
    "makeup",
    "lidstrich",
    "grundierung",
    "rouge",
    "lidschatten",
    "haarfarbe",
  ] as const) {
    const v = r[feld]
    if (typeof v === "string" && ID.test(v)) wahl[feld] = v
  }
  // an eyeliner of its own colour (22.11.2026)
  if (typeof r.lidstrich === "string" && /^#[0-9a-f]{6}$/i.test(r.lidstrich))
    wahl.lidstrich = r.lidstrich.toLowerCase()
  if (r.kopf && typeof r.kopf === "object") {
    const kopf: Record<string, number> = {}
    for (const [k, v] of Object.entries(r.kopf as Record<string, unknown>))
      if (ID.test(k) && typeof v === "number" && v > 0.001)
        kopf[k] = Math.round(Math.min(1, v) * 100) / 100
    if (Object.keys(kopf).length) wahl.kopf = kopf
  }
  return wahl
}

/** A built figure of this character without looks of its own (smallest file: quickest to open). */
async function basisFigur(figur: string): Promise<string | null> {
  const dateien = await fs.readdir(FIGUREN).catch(() => [] as string[])
  let beste: { pfad: string; groesse: number } | null = null
  for (const datei of dateien) {
    if (!datei.startsWith("gw-") || !datei.endsWith(".rezept.json")) continue
    try {
      const rezept = JSON.parse(
        await fs.readFile(path.join(FIGUREN, datei), "utf8")
      ) as Record<string, unknown>
      if (rezept.figur !== figur) continue
      if (AUSSEHEN_FELDER.some((f) => rezept[f])) continue
      const blend = path.join(
        FIGUREN,
        datei.replace(/\.rezept\.json$/, ".blend")
      )
      const ist = await fs.stat(blend).catch(() => null)
      if (ist?.isFile() && (!beste || ist.size < beste.groesse))
        beste = { pfad: blend, groesse: ist.size }
    } catch {
      // unreadable recipe: not a base
    }
  }
  return beste?.pfad ?? null
}

async function schluesselVon(wahl: Wahl, basis: string, klein: boolean) {
  const stand = await Promise.all(
    [basis, SKRIPT, AUSSEHEN].map((d) =>
      fs.stat(d).then(
        (s) => s.mtimeMs,
        () => 0
      )
    )
  )
  return createHash("sha1")
    .update(JSON.stringify([wahl, basis, stand, klein]))
    .digest("hex")
    .slice(0, 20)
}

const datei = (schluessel: string) => path.join(BILDER, `${schluessel}.jpg`)
const da = (pfad: string) =>
  fs.stat(pfad).then(
    (s) => s.isFile() && s.size > 0,
    () => false
  )

/** a portrait with a make-up: also that make-up's small picture (until it has one of its own) */
const makeupDatei = (figur: string, makeup: string) =>
  path.join(
    BILDER,
    `makeup-${createHash("sha1").update(figur).digest("hex").slice(0, 10)}-${makeup}.jpg`
  )

async function aufraeumen() {
  const namen = await fs.readdir(BILDER).catch(() => [] as string[])
  if (namen.length <= BEHALTEN) return
  const mit = await Promise.all(
    namen
      .filter((n) => !n.startsWith("makeup-"))
      .map(async (n) => ({
        n,
        t:
          (await fs.stat(path.join(BILDER, n)).catch(() => null))?.mtimeMs ?? 0,
      }))
  )
  mit.sort((a, b) => a.t - b.t)
  for (const { n } of mit.slice(0, namen.length - BEHALTEN))
    await fs.rm(path.join(BILDER, n), { force: true })
}

/** the next one waiting: Blender, on the CPU, at the lowest priority */
function weiter() {
  if (schlange.laeuft) return
  const auftrag = schlange.warten.shift()
  if (!auftrag) return
  schlange.laeuft = auftrag
  auftrag.stand = "rechnet"
  void (async () => {
    try {
      await fs.mkdir(ARBEIT, { recursive: true })
      await fs.mkdir(BILDER, { recursive: true })
      const wahlDatei = path.join(ARBEIT, `${auftrag.id}.json`)
      const neu = path.join(ARBEIT, `${auftrag.id}.jpg`)
      await fs.writeFile(wahlDatei, JSON.stringify(auftrag.wahl))
      const log = await fs.open(path.join(ARBEIT, "letzter.log"), "w")
      const code = await new Promise<number>((fertig) => {
        const kind = spawn(
          "nice",
          [
            "-n",
            "19",
            "blender",
            "--background",
            auftrag.basis,
            "--threads",
            "4",
            "--python",
            SKRIPT,
            "--",
            wahlDatei,
            neu,
            `groesse=${auftrag.klein ? 160 : 384}`,
            `samples=${auftrag.klein ? 12 : 24}`,
          ],
          {
            stdio: ["ignore", log.fd, log.fd],
            env: { ...process.env, OCIO },
          }
        )
        kind.on("error", () => fertig(1))
        kind.on("close", (c) => fertig(c ?? 1))
      })
      await log.close()
      await fs.rm(wahlDatei, { force: true })
      if (code !== 0 || !(await da(neu)))
        throw new Error("Blender hat kein Bild geliefert.")
      await fs.copyFile(neu, datei(auftrag.schluessel))
      const { figur, makeup } = auftrag.wahl
      // its own small picture (only the make-up) always wins over a borrowed portrait
      if (makeup && (auftrag.klein || !(await da(makeupDatei(figur, makeup)))))
        await fs.copyFile(neu, makeupDatei(figur, makeup))
      await fs.rm(neu, { force: true })
      auftrag.stand = "fertig"
      void aufraeumen()
    } catch (caught) {
      auftrag.stand = "fehler"
      auftrag.text = caught instanceof Error ? caught.message : String(caught)
    } finally {
      schlange.laeuft = null
      // finished ones are forgotten after a while
      const alte = [...schlange.alle.values()].filter(
        (a) => a.stand !== "wartet" && a.stand !== "rechnet"
      )
      for (const a of alte.slice(0, -30)) schlange.alle.delete(a.id)
      weiter()
    }
  })()
}

export async function GET(request: Request): Promise<Response> {
  const frage = new URL(request.url).searchParams
  const bild = frage.get("bild")
  if (bild) {
    if (!/^(makeup-[0-9a-f]{10}-[\w-]{1,40}|[0-9a-f]{20})$/.test(bild))
      return failure(400, "Unbekanntes Bild.")
    try {
      const daten = await fs.readFile(path.join(BILDER, `${bild}.jpg`))
      return new Response(new Uint8Array(daten), {
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": bild.startsWith("makeup-")
            ? "no-cache"
            : "public, max-age=31536000, immutable",
        },
      })
    } catch {
      return failure(404, "Dieses Bild gibt es nicht.")
    }
  }
  // the make-ups that already have a small picture of this figure
  const figur = frage.get("makeups")
  if (figur) {
    const roh = JSON.parse(
      await fs.readFile(AUSSEHEN, "utf8").catch(() => "{}")
    ) as {
      makeup?: { id?: string }[]
    }
    const bilder: Record<string, string> = {}
    for (const e of roh.makeup ?? []) {
      if (!e.id || !ID.test(e.id)) continue
      const pfad = makeupDatei(figur, e.id)
      if (await da(pfad))
        bilder[e.id] =
          `/api/gesicht-vorschau?bild=${path.basename(pfad, ".jpg")}`
    }
    return NextResponse.json(bilder, {
      headers: { "Cache-Control": "no-store" },
    })
  }
  const id = frage.get("auftrag")
  const auftrag = id ? schlange.alle.get(id) : undefined
  if (!auftrag) return failure(404, "Diesen Auftrag gibt es nicht mehr.")
  return NextResponse.json(
    {
      stand: auftrag.stand,
      ...(auftrag.stand === "fertig"
        ? { bild: bildUrl(auftrag.schluessel) }
        : {}),
      ...(auftrag.text ? { text: auftrag.text } : {}),
      ...(auftrag.stand === "wartet"
        ? {
            vorher:
              schlange.warten.indexOf(auftrag) + (schlange.laeuft ? 1 : 0),
          }
        : {}),
    },
    { headers: { "Cache-Control": "no-store" } }
  )
}

export async function POST(request: Request): Promise<NextResponse> {
  if (fremd(request))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  const body = await readBody(request)
  const wahl = wahlPruefen(body.auswahl)
  if (!wahl) return failure(400, "Diese Auswahl lässt sich nicht zeigen.")
  const klein = body.klein === true
  const basis = await basisFigur(wahl.figur)
  if (!basis)
    return failure(
      404,
      "Für diese Figur gibt es noch keine gebaute Grundfigur – einmal eine Vorlage speichern."
    )
  const schluessel = await schluesselVon(wahl, basis, klein)
  if (await da(datei(schluessel)))
    return NextResponse.json({ bild: bildUrl(schluessel) })
  // asked again while it waits or is drawn: the same job
  for (const a of schlange.alle.values())
    if (
      a.schluessel === schluessel &&
      (a.stand === "wartet" || a.stand === "rechnet")
    )
      return NextResponse.json({ auftrag: a.id })
  // „nurDa“ (Kleiderschrank 22.11.2026, Live-Render off): only a portrait drawn before – nothing new is drawn
  if (body.nurDa === true) return NextResponse.json({})
  if (klein) {
    // a small make-up picture only when no portrait waits, and only a few at a time
    if (schlange.warten.some((a) => !a.klein) || schlange.warten.length >= 3)
      return NextResponse.json({ spaeter: true })
  }
  const auftrag: Auftrag = {
    id: randomUUID(),
    schluessel,
    wahl,
    basis,
    klein,
    stand: "wartet",
  }
  schlange.alle.set(auftrag.id, auftrag)
  if (!klein) {
    // only the newest portrait waits – an older wish is replaced, small pictures wait behind it
    for (const a of schlange.warten) if (!a.klein) a.stand = "ersetzt"
    schlange.warten = [auftrag, ...schlange.warten.filter((a) => a.klein)]
  } else schlange.warten.push(auftrag)
  weiter()
  return NextResponse.json({ auftrag: auftrag.id })
}
