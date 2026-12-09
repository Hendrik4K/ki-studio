import { spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"

import { NextResponse } from "next/server"

import { failure, readBody } from "@/generation/local-route"
import { anatomieErlaubt } from "@/lib/server/fsk18-figur"
import { fremd } from "@/lib/server/herkunft"

/**
 * The "Goldener Workflow": Hendrik's bought DAZ assets → Blender. This route only hands over:
 * the library is read by blender/daz/daz_bibliothek.py, a picture is made by
 * blender/daz/daz_auftrag.py, which starts Blender as its own process (CPU, 8 threads). Blender
 * and the assets stay outside the studio's code; nothing here leaves this PC.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const HOME = os.homedir()
const KI = path.join(HOME, "ki-studio")
const SKRIPTE = path.join(KI, "blender", "daz")
const STANDARD_ORDNER = path.join(KI, "Bibliothek", "DAZ", "Inhalte")
const EINSTELLUNG = path.join(KI, "Bibliothek", "goldener-workflow.json")
const AUSGABE = path.join(KI, "ComfyUI", "output", "studio", "goldener-workflow")
const ARBEIT = path.join(os.tmpdir(), "ki-studio-goldener-workflow")
/** FSK-18-Schutz fixed (figures always dressed, no switch): on kiste (KI_ZUGANG set) and in the
    Professor's copy (KI_SCHUTZ_FEST=1) – on Hendrik's PC it may be switched off (Hendrik 20.11.2026). */
const SCHUTZ_FEST =
  Boolean(process.env.KI_ZUGANG) || process.env.KI_SCHUTZ_FEST === "1"
/** the Licht-Studio's Blender templates: one lasting picture per template (art "vorlage") */
const VORLAGEN = path.join(KI, "ComfyUI", "output", "studio", "blender-vorlagen")
/** prepared rooms and built figures; the rooms' preview pictures lie there */
const RAEUME = path.join(KI, "Bibliothek", "DAZ", "Blender")
/** the round iris pictures of blender/daz/augen.json (Kleidungs-Shooting, 20.11.2026) */
const AUGEN_BILDER = path.join(KI, "Bibliothek", "DAZ", "Vorschau", "augen")
/** the make-up pictures of blender/daz/aussehen.json (20.11.2026) */
const AUSSEHEN_BILDER = path.join(KI, "Bibliothek", "DAZ", "Vorschau", "aussehen")
/** the small portraits of blender/daz/mimik.json, <id>.jpg (blender/daz/mimik_vorschau.py, 20.11.2026) */
const MIMIK_BILDER = path.join(KI, "Bibliothek", "DAZ", "Vorschau", "mimik")
/** HDRI environments (21.11.2026): <id>.jpg and <id>-2k.hdr from blender/daz/hdri_vorschau.py */
const HDRI_BILDER = path.join(KI, "Bibliothek", "DAZ", "Vorschau", "hdri")
/** the clothes on the grey mannequin (21.11.2026): <name>.jpg from blender/daz/kleidung_vorschau.py –
    daz_bibliothek.py puts them in `bild` instead of DAZ's product picture once they exist */
const KLEIDUNG_BILDER = path.join(KI, "Bibliothek", "DAZ", "Vorschau", "kleidung")
/** the bought HDRI packs by their folder under Runtime/Textures – others are named by their folder */
const HDRI_PAKETE: Record<string, string> = {
  "DimensionTheory/IrayHDRs": "Iray HDR Outdoor Environments",
  "Kindredarts/HDRSTRTX": "HDRI Starter Pack",
}

/** The HDRIs of the linked folders (.hdr/.exr under Runtime/Textures), with their preview picture
    where hdri_vorschau.py made one. `datei` is relative to the library – Blender looks it up itself. */
async function hdriListe() {
  const bilder = new Set(await fs.readdir(HDRI_BILDER).catch(() => [] as string[]))
  const liste: Record<string, unknown>[] = []
  for (const ordner of await ordnerListe()) {
    const wurzel = path.join(ordner, "Runtime", "Textures")
    const dateien = await fs
      .readdir(wurzel, { recursive: true })
      .catch(() => [] as string[])
    for (const rel of dateien.sort()) {
      if (!/\.(hdr|exr)$/i.test(rel)) continue
      const stamm = path.basename(rel).replace(/\.(hdr|exr)$/i, "")
      // the same rule as hdri_id in hdri_vorschau.py
      const id = stamm.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
      const paketOrdner = path.dirname(rel).split(path.sep).join("/")
      const eintrag: Record<string, unknown> = {
        id,
        name: stamm
          .replace(/^DTHDR-/i, "")
          .replace(/-?HDR$/, "")
          .replace(/([a-z])([A-Z])/g, "$1 $2")
          .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
          .replace(/[-_]+/g, " ")
          .trim(),
        paket: HDRI_PAKETE[paketOrdner] ?? path.basename(path.dirname(rel)),
        datei: ["Runtime", "Textures", ...rel.split(path.sep)].join("/"),
      }
      if (bilder.has(`${id}.jpg`)) eintrag.bild = path.join(HDRI_BILDER, `${id}.jpg`)
      bildAdresse(eintrag)
      liste.push(eintrag)
    }
  }
  return liste
}

type Auftrag = {
  id: string
  art: "vorschau" | "render" | "vorlage"
  stand: string
  bild: string
  kind?: ChildProcess
  ende?: { stand: "fertig" | "fehler" | "abgebrochen"; text: string }
}
const lager = globalThis as unknown as {
  gwAuftraege?: Map<string, Auftrag>
  gwBibliothek?: { ordner: string; daten: unknown; zeit: number }
  /** Kleiderschrank K3: the shapes of a piece for its fabric sliders (daz_stoff.py formen) */
  gwStoffFormen?: Map<string, unknown>
  /** Runde 6: the dForce values of a piece for the cloth sliders */
  gwDforce?: Map<string, unknown>
}
const auftraege = (lager.gwAuftraege ??= new Map<string, Auftrag>())

async function ordnerListe(): Promise<string[]> {
  try {
    const gelesen = JSON.parse(await fs.readFile(EINSTELLUNG, "utf8")) as {
      ordner?: unknown
    }
    if (Array.isArray(gelesen.ordner)) {
      const liste = gelesen.ordner.filter(
        (o): o is string => typeof o === "string" && path.isAbsolute(o)
      )
      if (liste.length) return liste
    }
  } catch {
    // no file yet: the standard folder
  }
  return [STANDARD_ORDNER]
}

function laufen(befehl: string, argumente: string[]): Promise<number> {
  return new Promise((fertig) => {
    const kind = spawn(befehl, argumente, { stdio: "ignore" })
    kind.on("error", () => fertig(1))
    kind.on("close", (code) => fertig(code ?? 1))
  })
}

async function bibliothek(neu: boolean) {
  const ordner = await ordnerListe()
  const schluessel = ordner.join("|")
  // reading takes a fraction of a second: kept only briefly, so new purchases show up by themselves
  if (
    !neu &&
    lager.gwBibliothek?.ordner === schluessel &&
    Date.now() - lager.gwBibliothek.zeit < 30_000
  )
    return lager.gwBibliothek.daten
  await fs.mkdir(ARBEIT, { recursive: true })
  const datei = path.join(ARBEIT, "bibliothek.json")
  const code = await laufen("python3", [
    path.join(SKRIPTE, "daz_bibliothek.py"),
    datei,
    ...ordner,
  ])
  if (code !== 0) throw new Error("Die Bibliothek ließ sich nicht lesen.")
  const daten = JSON.parse(await fs.readFile(datei, "utf8")) as Record<
    string,
    unknown
  >
  // bikini, base bra, base briefs („fsk18“, daz_bibliothek.py): never with the protection fixed
  if (SCHUTZ_FEST)
    for (const [art, liste] of Object.entries(daten))
      if (Array.isArray(liste))
        daten[art] = (liste as Record<string, unknown>[]).filter(
          (e) => e?.fsk18 !== true
        )
  // pictures go through this route: the browser never gets a path it could open itself
  for (const liste of Object.values(daten))
    if (Array.isArray(liste))
      for (const eintrag of liste as Record<string, unknown>[])
        bildAdresse(eintrag)
  lager.gwBibliothek = { ordner: schluessel, daten, zeit: Date.now() }
  return daten
}

/** aussehen.json and augen.json carry absolute paths of the PC that rendered the pictures (/home/hendrik/ki-studio/…);
 * on another account (kiste: hendrik4k) the same file lies under this account's ki-studio (30.11.2026). */
function vorOrt(datei: string): string {
  const treffer = /^\/home\/[^/]+\/ki-studio\/(.+)$/.exec(datei)
  return treffer ? path.join(KI, treffer[1]) : datei
}

function bildAdresse(eintrag: Record<string, unknown>) {
  if (typeof eintrag !== "object" || !eintrag) return
  if (typeof eintrag.bild === "string")
    eintrag.bild = `/api/goldener-workflow?bild=${encodeURIComponent(vorOrt(eintrag.bild))}`
  for (const feld of ["varianten", "zimmer"])
    if (Array.isArray(eintrag[feld]))
      for (const v of eintrag[feld] as Record<string, unknown>[]) bildAdresse(v)
}

/** A picture file that lies inside one of the linked folders or the results folder. */
async function erlaubt(datei: string): Promise<string | null> {
  if (!/\.(png|jpe?g|webp)$/i.test(datei)) return null
  let echt: string
  try {
    echt = await fs.realpath(datei)
  } catch {
    return null
  }
  for (const wurzel of [...(await ordnerListe()), AUSGABE, ARBEIT, RAEUME, VORLAGEN, AUGEN_BILDER, AUSSEHEN_BILDER, MIMIK_BILDER, HDRI_BILDER, KLEIDUNG_BILDER]) {
    const basis = await fs.realpath(wurzel).catch(() => null)
    if (basis && echt.startsWith(basis + path.sep)) return echt
  }
  return null
}

export async function GET(request: Request): Promise<Response> {
  if (fremd(request))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  const frage = new URL(request.url).searchParams
  const bild = frage.get("bild")
  if (bild) {
    const datei = await erlaubt(vorOrt(bild))
    if (!datei) return failure(404, "Bild nicht gefunden.")
    const daten = await fs.readFile(datei)
    return new Response(new Uint8Array(daten), {
      headers: {
        "Content-Type": /\.png$/i.test(datei)
          ? "image/png"
          : /\.webp$/i.test(datei)
            ? "image/webp"
            : "image/jpeg",
        "Cache-Control": frage.get("frisch") ? "no-store" : "private, max-age=3600",
      },
    })
  }
  // FSK-18-Schutz (components/studio/fsk18.tsx): may it be switched off here?
  if (frage.get("schutz"))
    return NextResponse.json(
      { fest: SCHUTZ_FEST },
      { headers: { "Cache-Control": "no-store" } }
    )
  // Runde 6 (26.11.2026): the manufacturer's dForce values of a piece for the stiffness/weight sliders
  // (blender/daz/daz_stoffsim.py „dforce_daten“) – null when the piece is no dForce piece
  const dforceStueck = frage.get("dforce")
  if (dforceStueck) {
    if (dforceStueck.length > 400 || !dforceStueck.toLowerCase().endsWith(".duf"))
      return failure(400, "Unbekanntes Kleidungsstück.")
    const lager2 = (lager.gwDforce ??= new Map<string, unknown>())
    if (!lager2.has(dforceStueck)) {
      const antwort = await new Promise<unknown>((fertig) => {
        let aus = ""
        const kind = spawn(
          "python3",
          [path.join(SKRIPTE, "daz_stoffsim.py"), dforceStueck],
          { stdio: ["ignore", "pipe", "ignore"] }
        )
        kind.stdout.on("data", (teil: Buffer) => (aus += teil.toString()))
        kind.on("error", () => fertig(undefined))
        kind.on("close", () => {
          try {
            fertig(JSON.parse(aus) as unknown)
          } catch {
            fertig(undefined)
          }
        })
      })
      if (antwort === undefined)
        return failure(500, "Die Stoff-Werte des Stücks ließen sich nicht lesen.")
      lager2.set(dforceStueck, antwort)
    }
    const d = lager2.get(dforceStueck) as { werte?: Record<string, number> } | null
    return NextResponse.json(
      { dforce: d ? { werte: d.werte ?? {} } : null },
      { headers: { "Cache-Control": "no-store" } }
    )
  }
  // Kleiderschrank K3: the piece's own shapes for its fabric sliders (blender/daz/daz_stoff.py „formen“) – ids,
  // names and bounds only, kept while the server runs
  const stoffStueck = frage.get("stoff")
  if (stoffStueck) {
    if (stoffStueck.length > 400 || !stoffStueck.toLowerCase().endsWith(".duf"))
      return failure(400, "Unbekanntes Kleidungsstück.")
    const formen = (lager.gwStoffFormen ??= new Map<string, unknown>())
    if (!formen.has(stoffStueck)) {
      const liste = await new Promise<unknown>((fertig) => {
        let aus = ""
        const kind = spawn(
          "python3",
          [path.join(SKRIPTE, "daz_stoff.py"), "formen", stoffStueck],
          { stdio: ["ignore", "pipe", "ignore"] }
        )
        kind.stdout.on("data", (teil: Buffer) => (aus += teil.toString()))
        kind.on("error", () => fertig(null))
        kind.on("close", () => {
          try {
            fertig(JSON.parse(aus) as unknown)
          } catch {
            fertig(null)
          }
        })
      })
      if (!Array.isArray(liste))
        return failure(500, "Die Formen des Stücks ließen sich nicht lesen.")
      formen.set(stoffStueck, liste)
    }
    return NextResponse.json(
      { formen: formen.get(stoffStueck) },
      { headers: { "Cache-Control": "no-store" } }
    )
  }
  // the looks (blender/daz/aussehen.json): only what the choice shows – files and morphs stay here
  if (frage.get("aussehen")) {
    try {
      const roh = JSON.parse(
        await fs.readFile(path.join(SKRIPTE, "aussehen.json"), "utf8")
      ) as Record<string, unknown>
      const aussehen: Record<string, Record<string, unknown>[]> = {}
      for (const [art, liste] of Object.entries(roh)) {
        if (!Array.isArray(liste)) continue
        aussehen[art] = (liste as Record<string, unknown>[]).map((e) => {
          const eintrag: Record<string, unknown> = {
            id: String(e.id ?? ""),
            name: String(e.name ?? e.id ?? ""),
          }
          // gruppe: the make-up rows (Eight, Amelia …), glanz: glossy lips (21.11.2026), bereich: where a
          // fine slider (feinregler) belongs – lips, nails, skin (Kleiderschrank K4)
          for (const feld of ["farbe", "min", "max", "bild", "gruppe", "glanz", "bereich"])
            if (e[feld] !== undefined) eintrag[feld] = e[feld]
          bildAdresse(eintrag)
          return eintrag
        })
      }
      return NextResponse.json(aussehen, { headers: { "Cache-Control": "no-store" } })
    } catch {
      return NextResponse.json({}, { headers: { "Cache-Control": "no-store" } })
    }
  }
  // the eye colours (blender/daz/augen.json): id, name, group and the round picture
  if (frage.get("augen")) {
    try {
      const roh = JSON.parse(
        await fs.readFile(path.join(SKRIPTE, "augen.json"), "utf8")
      ) as { augen?: Record<string, unknown>[] }
      const augen = (roh.augen ?? []).map((a) => {
        const eintrag: Record<string, unknown> = {
          id: String(a.id ?? ""),
          name: String(a.name ?? a.id ?? ""),
          gruppe: String(a.gruppe ?? ""),
          ...(typeof a.bild === "string" ? { bild: a.bild } : {}),
        }
        bildAdresse(eintrag)
        return eintrag
      })
      return NextResponse.json({ augen }, { headers: { "Cache-Control": "no-store" } })
    } catch {
      return NextResponse.json({ augen: [] }, { headers: { "Cache-Control": "no-store" } })
    }
  }
  // the faces (Kleidungs-Shooting, 20.11.2026): only what the choice shows – the FACS recipe stays here
  if (frage.get("mimik")) {
    try {
      const roh = JSON.parse(
        await fs.readFile(path.join(SKRIPTE, "mimik.json"), "utf8")
      ) as { ausdruecke?: Record<string, unknown>[] }
      // with its small portrait, where one was made
      const vorhanden = new Set(await fs.readdir(MIMIK_BILDER).catch(() => []))
      const mimik = (roh.ausdruecke ?? []).map((a) => {
        const eintrag: Record<string, unknown> = {
          id: String(a.id ?? ""),
          name: String(a.name ?? a.id ?? ""),
          gruppe: String(a.gruppe ?? ""),
          text: String(a.text ?? ""),
        }
        if (vorhanden.has(`${eintrag.id}.jpg`))
          eintrag.bild = path.join(MIMIK_BILDER, `${eintrag.id}.jpg`)
        bildAdresse(eintrag)
        return eintrag
      })
      return NextResponse.json({ mimik }, { headers: { "Cache-Control": "no-store" } })
    } catch {
      return NextResponse.json({ mimik: [] }, { headers: { "Cache-Control": "no-store" } })
    }
  }
  // the HDRI environments for the light (Blender Studio and Tutorial Licht, 21.11.2026)
  if (frage.get("hdri"))
    return NextResponse.json(
      { hdri: await hdriListe() },
      { headers: { "Cache-Control": "no-store" } }
    )
  const id = frage.get("auftrag")
  if (id) {
    const auftrag = auftraege.get(id)
    if (!auftrag) return failure(404, "Diesen Auftrag gibt es nicht mehr.")
    if (auftrag.ende)
      return NextResponse.json(
        { ...auftrag.ende, ...(await standVon(auftrag)), stand: auftrag.ende.stand },
        { headers: { "Cache-Control": "no-store" } }
      )
    return NextResponse.json(await standVon(auftrag), {
      headers: { "Cache-Control": "no-store" },
    })
  }
  try {
    return NextResponse.json(await bibliothek(frage.get("neu") === "1"), {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (caught) {
    return failure(500, caught instanceof Error ? caught.message : String(caught))
  }
}

async function standVon(auftrag: Auftrag) {
  try {
    const stand = JSON.parse(await fs.readFile(auftrag.stand, "utf8")) as {
      stand: string
      text: string
      bild?: string
      figur?: string
      sekunden?: number
    }
    return {
      stand: stand.stand,
      text: stand.text,
      sekunden: stand.sekunden,
      // the built figure's .blend (with HD for a render) – the Licht-Studio hands it to the bridge
      ...(stand.figur ? { figur: stand.figur } : {}),
      ...(stand.bild
        ? {
            bild: `/api/goldener-workflow?frisch=1&bild=${encodeURIComponent(stand.bild)}`,
            // what the bridge serves from ComfyUI/output: the KI-Render reads the picture there
            quelle: bridgeUrl(stand.bild),
          }
        : {}),
    }
  } catch {
    return { stand: "start", text: "Blender startet …" }
  }
}

/** The picture as the bridge serves it (ComfyUI/output under /files/) – what Krea 2 reads. */
function bridgeUrl(datei: string): string | undefined {
  const basis = process.env.HF_API_BASE_URL
  const rel = path.relative(path.join(KI, "ComfyUI", "output"), datei)
  if (!basis || rel.startsWith("..")) return undefined
  return `${new URL(basis).origin}/files/${rel.split(path.sep).map(encodeURIComponent).join("/")}`
}

function beenden(auftrag: Auftrag) {
  if (auftrag.ende || !auftrag.kind?.pid) return
  auftrag.ende = { stand: "abgebrochen", text: "Abgebrochen." }
  try {
    // the script and the Blender it started: its own process group
    process.kill(-auftrag.kind.pid, "SIGTERM")
  } catch {
    auftrag.kind.kill("SIGTERM")
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  if (fremd(request))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  const { aktion, ...body } = await readBody(request)

  if (aktion === "ordner") {
    const liste = Array.isArray(body.ordner)
      ? body.ordner.filter((o): o is string => typeof o === "string")
      : []
    const gut: string[] = []
    for (const roh of liste) {
      const o = roh.trim().replace(/^~(?=\/|$)/, HOME)
      if (!path.isAbsolute(o)) continue
      const ist = await fs.stat(o).catch(() => null)
      if (!ist?.isDirectory())
        return failure(400, `Diesen Ordner gibt es nicht: ${roh}`)
      gut.push(path.resolve(o))
    }
    await fs.writeFile(
      EINSTELLUNG,
      JSON.stringify({ ordner: gut.length ? gut : [STANDARD_ORDNER] }, null, 1)
    )
    lager.gwBibliothek = undefined
    return NextResponse.json(await bibliothek(true))
  }

  if (aktion === "abbrechen") {
    for (const auftrag of auftraege.values())
      // without an id: everything of the Goldener Workflow – a Licht-Studio template keeps running
      if (body.auftrag ? body.auftrag === auftrag.id : auftrag.art !== "vorlage") beenden(auftrag)
    return NextResponse.json({ ok: true })
  }

  if (aktion === "render") {
    const art =
      body.art === "render" ? "render" : body.art === "vorlage" ? "vorlage" : "vorschau"
    // a template (Licht-Studio) runs beside everything on 4 threads: it neither stops nor waits
    for (const laeuft of art === "vorlage" ? [] : auftraege.values()) {
      if (laeuft.ende || laeuft.art === "vorlage") continue
      // a new preview replaces the one still drawing; a render is never pushed aside
      if (laeuft.art === "vorschau") beenden(laeuft)
      else
        return failure(
          409,
          "Blender rendert gerade ein Bild – bitte kurz warten oder abbrechen."
        )
    }
    const auswahl = (body.auswahl ?? {}) as Record<string, unknown>
    const raum = typeof auswahl.raum === "string" ? auswahl.raum : ""
    if (raum) {
      const basis = path.join(KI, "Bibliothek") + path.sep
      if (!path.resolve(raum).startsWith(basis) || !raum.endsWith(".blend"))
        return failure(400, "Dieser Raum ist nicht vorbereitet.")
    }
    const id = randomUUID()
    await fs.mkdir(ARBEIT, { recursive: true })
    await fs.mkdir(AUSGABE, { recursive: true })
    const tag = new Date().toISOString().slice(0, 10)
    const bild =
      art === "vorschau"
        ? path.join(ARBEIT, `vorschau-${id}.png`)
        : art === "vorlage"
          ? path.join(VORLAGEN, `${tag}-vorlage-${id.slice(0, 8)}.png`)
          : path.join(AUSGABE, `${tag}-goldener-workflow-${id.slice(0, 8)}.png`)
    const auftragDatei = path.join(ARBEIT, `${id}.json`)
    const stand = path.join(ARBEIT, `${id}.stand.json`)
    await fs.writeFile(
      auftragDatei,
      // bedeckung_frei and anatomie: only the server decides (never taken from the auswahl) – anatomie: the
      // FSK-18 switch is off (its cookie, lib/server/fsk18-figur.ts), never with the protection fixed
      JSON.stringify({
        ...auswahl,
        art,
        ausgabe: bild,
        bedeckung_frei: !SCHUTZ_FEST,
        anatomie: await anatomieErlaubt(),
      })
    )
    const kind = spawn(
      "python3",
      [path.join(SKRIPTE, "daz_auftrag.py"), auftragDatei, stand],
      { stdio: "ignore", detached: true }
    )
    const auftrag: Auftrag = { id, art, stand, bild, kind }
    auftraege.set(id, auftrag)
    kind.on("close", (code) => {
      auftrag.ende ??= {
        stand: code === 0 ? "fertig" : "fehler",
        text: code === 0 ? "Fertig." : "Blender wurde beendet.",
      }
      // old previews go, the last few stay for the browser to load
      const alte = [...auftraege.values()].filter((a) => a.ende).slice(0, -6)
      for (const a of alte) {
        auftraege.delete(a.id)
        if (a.art === "vorschau") void fs.rm(a.bild, { force: true })
        void fs.rm(a.stand, { force: true })
      }
    })
    kind.on("error", () => {
      auftrag.ende = { stand: "fehler", text: "Python ließ sich nicht starten." }
    })
    return NextResponse.json({ auftrag: id })
  }

  return failure(400, "Unbekannte Aktion.")
}
