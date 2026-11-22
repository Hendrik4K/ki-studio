import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"

import { NextResponse } from "next/server"

import { failure, readBody } from "@/generation/local-route"
import { profAusblenden } from "@/lib/studio/professorin-kleidung"

/**
 * „Blender-Modelle“: the Vorlagen (dressed persons) of this PC – see lib/studio/blender-vorlagen.ts.
 * One JSON file in the Blender library, which travels with ki-studio and never goes to git (it names
 * Hendrik's bought models). Nothing here leaves this PC.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const BIBLIOTHEK = path.join(os.homedir(), "ki-studio", "Bibliothek")
const DATEI = path.join(BIBLIOTHEK, "Blender", "vorlagen.json")

type Vorlage = Record<string, unknown> & { id: string; person: string }

function fremd(request: Request) {
  const origin = request.headers.get("origin")
  return !!origin && new URL(origin).host !== request.headers.get("host")
}

/** the Vorlagen, and every person that ever got its standard one – a person whose Vorlagen were all
    deleted does not get one again (it stays away from the blocks, as Hendrik wants); and the pictures
    rendered for a choice (auswahlSchluessel in lib/studio/blender-vorlagen.ts → URL), so going back to a
    choice shows its picture at once */
type Daten = {
  vorlagen: Vorlage[]
  bekannt: string[]
  bilder: Record<string, string>
}

/** Die Professorin (Hendrik 19.11.2026, see PROFESSORIN in lib/studio/blender-vorlagen.ts): ONE model,
    rendered from the derived file with her suit in pieces (ProfessionalGirl-Teile.blend beside the
    original). Every Vorlage of hers – and of the FemaleBase file, another woman that is gone – moves
    to that file: the suit's pieces stay worn, a FemaleBase Vorlage („Bikini“, the clothes off) keeps
    only the bikini and her accessories. The bikini itself is never left out. Nothing is deleted; the
    Vorlagen keep their ids (linked blocks stay linked and follow). Done on every read, so it holds
    for old copies of the file too; it changes nothing twice. */
const PROF_ANZUG =
  "/Professor – ProfessionalGirl/ProfessionalGirl(AutoRig).blend"
const PROF_TEILE = "ProfessionalGirl-Teile.blend"
const PROF_ALT = "/Professor – FemaleBase/FemapleBase(AutoRig).blend"
/** what a FemaleBase Vorlage („Bikini“, clothes off) leaves out – the trousers stay on */
const PROF_KLEIDUNG = ["Blouse_Geo", "Jacket_Geo", "Shoes_Geo"]
/** the always-worn bikini (the old one-piece and its bottom) – never left out of an old Vorlage */
const PROF_IMMER = ["BraPanty_Geo", "Panty_Geo"]
/** FSK-18-Schutz fixed (the Professor's copy, kiste) – the same as app/api/goldener-workflow */
const SCHUTZ_FEST =
  Boolean(process.env.KI_ZUGANG) || process.env.KI_SCHUTZ_FEST === "1"
/** The Professorin's choice in her derived file, after the rules (lib/studio/professorin-kleidung.ts,
    21.11.2026): the bikini bottom never left out, the bikini top and the jacket never both, with the
    protection fixed jacket and trousers on; the colour of the old one-piece bikini goes to both pieces. */
function profAuswahl(v: { ausblenden?: unknown; farben?: unknown }): {
  ausblenden: string[]
  farben: Record<string, string> | undefined
} {
  const ausblenden = profAusblenden(texte(v.ausblenden), SCHUTZ_FEST)
  const farben: Record<string, string> = { ...farbenLesen(v.farben) }
  const bikini = farben.BraPanty_Geo
  delete farben.BraPanty_Geo
  if (bikini) {
    farben.Bra_Geo ??= bikini
    farben.Panty_Geo ??= bikini
  }
  return {
    ausblenden,
    farben: Object.keys(farben).length ? farben : undefined,
  }
}
function professorin(vorlagen: Vorlage[]): Vorlage[] {
  const personen = path.join(BIBLIOTHEK, "Blender", "Personen")
  const anzug = personen + PROF_ANZUG
  const hatStandard = vorlagen.some(
    (v) => v.person.endsWith(PROF_ANZUG) && v.standard
  )
  return vorlagen.map((v) => {
    const alt = v.person.endsWith(PROF_ALT)
    if (!alt && !v.person.endsWith(PROF_ANZUG)) return v
    if (v.blend === PROF_TEILE)
      return {
        ...v,
        personName: "Professorin",
        ...profAuswahl({ ausblenden: v.ausblenden, farben: v.farben }),
      }
    const { standard, vorschauAnders: _weg, ...rest } = v
    void _weg
    // the file she wore: the bikini file (clothes off) or the suit in one piece (CoatPaintOutfit)
    const bikini = alt || String(v.blend).startsWith("FemapleBase")
    const ausblenden = texte(v.ausblenden).flatMap((n) =>
      n === "CoatPaintOutfit"
        ? PROF_KLEIDUNG
        : PROF_IMMER.includes(n)
          ? []
          : [n]
    )
    return {
      ...rest,
      person: anzug,
      personName: "Professorin",
      pfad: path.dirname(anzug),
      blend: PROF_TEILE,
      ...profAuswahl({
        farben: rest.farben,
        ausblenden: bikini
          ? [...new Set([...ausblenden, ...PROF_KLEIDUNG])].sort()
          : [...new Set(ausblenden)].sort(),
      }),
      ...(alt && v.name === "Standard" ? { name: "Bikini" } : {}),
      ...(standard && (!alt || !hatStandard) ? { standard } : {}),
      // a picture of the other woman (FemaleBase) is not hers: rendered anew when saving
      ...(bikini ? { vorschau: undefined, vorschauFuer: undefined } : {}),
    }
  })
}

async function lesen(): Promise<Daten> {
  try {
    const daten = JSON.parse(await fs.readFile(DATEI, "utf8")) as {
      vorlagen?: unknown
      bekannt?: unknown
      bilder?: unknown
    }
    const vorlagen = Array.isArray(daten.vorlagen)
      ? daten.vorlagen.filter(
          (v): v is Vorlage =>
            !!v &&
            typeof v === "object" &&
            typeof (v as Vorlage).id === "string" &&
            typeof (v as Vorlage).person === "string"
        )
      : []
    return {
      vorlagen: professorin(vorlagen),
      bekannt: texte(daten.bekannt, 10_000),
      bilder: bilderLesen(daten.bilder),
    }
  } catch {
    return { vorlagen: [], bekannt: [], bilder: {} }
  }
}

/** written whole, then renamed – a crash never leaves half a file */
async function schreiben(daten: Daten) {
  const bekannt = [
    ...new Set([...daten.bekannt, ...daten.vorlagen.map((v) => v.person)]),
  ]
  await fs.mkdir(path.dirname(DATEI), { recursive: true })
  const teil = `${DATEI}.${process.pid}.teil`
  await fs.writeFile(
    teil,
    JSON.stringify(
      { vorlagen: daten.vorlagen, bekannt, bilder: daten.bilder },
      null,
      1
    )
  )
  await fs.rename(teil, DATEI)
}

/** one write at a time: two quick saves never undo each other */
let kette: Promise<unknown> = Promise.resolve()
function nacheinander<T>(arbeit: () => Promise<T>): Promise<T> {
  const naechste = kette.then(arbeit, arbeit)
  kette = naechste.catch(() => undefined)
  return naechste
}

const text = (wert: unknown, laenge = 300) =>
  typeof wert === "string" ? wert.slice(0, laenge) : ""
const texte = (wert: unknown, anzahl = 300) =>
  Array.isArray(wert)
    ? wert.filter((t): t is string => typeof t === "string").slice(0, anzahl)
    : []

/** the pictures of the choices: at most BILDER_MAX, the newest kept (a Map keeps the order) */
const BILDER_MAX = 400
function bilderLesen(wert: unknown): Record<string, string> {
  if (!wert || typeof wert !== "object") return {}
  return Object.fromEntries(
    Object.entries(wert as Record<string, unknown>)
      .filter(
        (e): e is [string, string] =>
          e[0].length <= 4000 && typeof e[1] === "string" && e[1].length <= 1000
      )
      .slice(-BILDER_MAX)
  )
}

const FARBE = /^#[0-9a-f]{6}$/
function farbenLesen(wert: unknown): Record<string, string> | undefined {
  if (!wert || typeof wert !== "object") return undefined
  const farben = Object.fromEntries(
    Object.entries(wert as Record<string, unknown>)
      .filter(
        (e): e is [string, string] =>
          e[0].length <= 200 &&
          typeof e[1] === "string" &&
          FARBE.test(e[1].toLowerCase())
      )
      .slice(0, 50)
      .map(([name, farbe]) => [name, farbe.toLowerCase()])
  )
  return Object.keys(farben).length ? farben : undefined
}

/** Only what a Vorlage may hold – and a model only from the library. */
function pruefen(roh: Record<string, unknown>, alt?: Vorlage): Vorlage {
  const pfad = path.resolve(text(roh.pfad, 1000) || "/")
  if (!pfad.startsWith(BIBLIOTHEK + path.sep))
    throw new Error(
      "Das Modell muss in der Bibliothek liegen (~/ki-studio/Bibliothek)."
    )
  const blend = text(roh.blend, 300)
  if (!blend || blend.includes("/") || !blend.endsWith(".blend"))
    throw new Error("Die Vorlage braucht eine Blender-Datei (.blend).")
  const daz =
    roh.daz && typeof roh.daz === "object"
      ? (roh.daz as Record<string, unknown>)
      : null
  return {
    id: alt?.id ?? randomUUID(),
    name: text(roh.name, 80).trim() || "Vorlage",
    person: text(roh.person, 1000),
    personName: text(roh.personName, 120),
    pfad,
    blend,
    ausblenden: texte(roh.ausblenden),
    ...(farbenLesen(roh.farben) ? { farben: farbenLesen(roh.farben) } : {}),
    ...(roh.dazPose ? { dazPose: text(roh.dazPose, 500) } : {}),
    ...(roh.pose === "locker" ? { pose: "locker" } : {}),
    ...(daz
      ? {
          daz: {
            figur: text(daz.figur, 500),
            hd: daz.hd === true,
            kleidung: texte(daz.kleidung, 40),
            kleidungFarbe:
              daz.kleidungFarbe && typeof daz.kleidungFarbe === "object"
                ? daz.kleidungFarbe
                : {},
            haar: texte(daz.haar, 10),
            haarfarbe: text(daz.haarfarbe, 40),
            haarVariante:
              typeof daz.haarVariante === "string" ? daz.haarVariante : null,
            ...(typeof daz.augen === "string" && /^\d{2}$/.test(daz.augen)
              ? { augen: daz.augen }
              : {}),
            ...aussehenVon(daz),
            ...schichtenVon(daz),
            ...stoffVon(daz),
            ...(typeof daz.naegel === "string" &&
            /^#[0-9a-f]{6}$/i.test(daz.naegel)
              ? { naegel: daz.naegel }
              : {}),
          },
        }
      : {}),
    ...(roh.vorschau ? { vorschau: text(roh.vorschau, 1000) } : {}),
    ...(roh.vorschau && roh.vorschauFuer
      ? { vorschauFuer: text(roh.vorschauFuer, 4000) }
      : {}),
    ...(roh.standard === true ? { standard: true } : {}),
    zeit: Date.now(),
  }
}

/** Hendrik's photos of the persons (Bibliothek/Blender/passbilder) – shown as their tile picture */
const PASSBILDER = path.join(BIBLIOTHEK, "Blender", "passbilder")
const BILDARTEN: Record<string, string> = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
}

/** „+“ on the „Blender-Modelle“ page (Hendrik 19.11.2026): a folder with a model of one's own comes
    into the library as a link in Bibliothek/Blender/Personen – nothing is copied, nothing moved.
    Gives the person's name in the library (the folder's). */
const PERSONEN = path.join(BIBLIOTHEK, "Blender", "Personen")
async function einlesen(roh: unknown): Promise<Response> {
  const quelle = path.resolve(text(roh, 1000) || "/")
  const info = await fs.stat(quelle).catch(() => null)
  if (!info?.isDirectory()) throw new Error("Bitte einen Ordner wählen.")
  if (!(await fs.readdir(quelle)).some((d) => /\.blend$/i.test(d)))
    throw new Error("In diesem Ordner liegt keine Blender-Datei (.blend).")
  await fs.mkdir(PERSONEN, { recursive: true })
  if (quelle.startsWith(PERSONEN + path.sep))
    return NextResponse.json({
      name: path.relative(PERSONEN, quelle).split(path.sep)[0],
    })
  // already in the library (linked before)
  const echt = await fs.realpath(quelle)
  for (const name of await fs.readdir(PERSONEN))
    if ((await fs.realpath(path.join(PERSONEN, name)).catch(() => "")) === echt)
      return NextResponse.json({ name })
  const name = path.basename(quelle)
  if (!name || name.startsWith("."))
    throw new Error("Dieser Ordner lässt sich nicht einlesen.")
  const ziel = path.join(PERSONEN, name)
  if (await fs.lstat(ziel).catch(() => null))
    throw new Error(
      `In der Bibliothek gibt es schon ein Modell „${name}“ – bitte den Ordner umbenennen.`
    )
  await fs.symlink(quelle, ziel)
  return NextResponse.json({ name })
}

/** The looks of a DAZ Vorlage (blender/daz/aussehen.json): short ids and numbers only – the
    scripts check them against the list and leave out what they do not know. */
function aussehenVon(daz: Record<string, unknown>) {
  const raus: Record<string, unknown> = {}
  // 22.11.2026: the make-up in its parts (grundierung, rouge, lidschatten) and the eyebrow style – before, the
  // eyebrow style and the fine sliders (K4) were lost on saving
  for (const feld of [
    "brauen",
    "lippen",
    "makeup",
    "lidstrich",
    "grundierung",
    "rouge",
    "lidschatten",
    "brauenform",
  ]) {
    const wert = daz[feld]
    if (typeof wert === "string" && /^[a-z0-9]{1,20}$/.test(wert))
      raus[feld] = wert
    // an eyeliner of its own colour
    else if (
      feld === "lidstrich" &&
      typeof wert === "string" &&
      /^#[0-9a-f]{6}$/i.test(wert)
    )
      raus[feld] = wert.toLowerCase()
  }
  for (const feld of ["kopf", "koerper", "feinregler"]) {
    const wert = daz[feld]
    if (!wert || typeof wert !== "object") continue
    const zahlen = Object.fromEntries(
      Object.entries(wert as Record<string, unknown>).filter(
        ([id, zahl]) =>
          /^[a-z0-9]{1,20}$/.test(id) &&
          typeof zahl === "number" &&
          Number.isFinite(zahl) &&
          zahl !== 0
      )
    )
    if (Object.keys(zahlen).length) raus[feld] = zahlen
  }
  return raus
}

/** Layers (0–4 per piece worn) and the distance of a DAZ Vorlage (0–5 mm, half steps) –
    blender/daz/daz_auftrag.py checks them again. */
function schichtenVon(daz: Record<string, unknown>) {
  const raus: { schichten?: Record<string, number>; abstand?: number } = {}
  const kleidung = texte(daz.kleidung, 40)
  if (daz.schichten && typeof daz.schichten === "object") {
    const schichten = Object.fromEntries(
      Object.entries(daz.schichten as Record<string, unknown>).filter(
        ([stueck, n]) =>
          kleidung.includes(stueck) &&
          typeof n === "number" &&
          Number.isInteger(n) &&
          n >= 0 &&
          n <= 4
      )
    ) as Record<string, number>
    if (Object.keys(schichten).length) raus.schichten = schichten
  }
  if (typeof daz.abstand === "number" && Number.isFinite(daz.abstand))
    raus.abstand = Math.round(Math.max(0, Math.min(5, daz.abstand)) * 2) / 2
  return raus
}

/** The fabric sliders of a DAZ Vorlage (Kleiderschrank K3): per piece worn brightness, colour strength, gloss,
    extra distance and the piece's own shapes – numbers in their bounds, short ids, nothing neutral.
    blender/daz/daz_stoff.py checks them again (and only takes shapes the piece really has). */
const STOFF_GRENZEN: Record<string, [number, number]> = {
  hell: [-0.5, 0.5],
  satt: [-1, 1],
  glanz: [-1, 1],
  abstand: [-2, 6],
}
function stoffVon(daz: Record<string, unknown>) {
  if (!daz.stoff || typeof daz.stoff !== "object") return {}
  const kleidung = texte(daz.kleidung, 40)
  const zahl = (w: unknown, lo: number, hi: number) =>
    typeof w === "number" && Number.isFinite(w)
      ? Math.round(Math.max(lo, Math.min(hi, w)) * 100) / 100
      : 0
  const stoff: Record<string, Record<string, unknown>> = {}
  for (const [stueck, roh] of Object.entries(
    daz.stoff as Record<string, unknown>
  )) {
    if (!kleidung.includes(stueck) || !roh || typeof roh !== "object") continue
    const werte = roh as Record<string, unknown>
    const eins: Record<string, unknown> = {}
    for (const [feld, [lo, hi]] of Object.entries(STOFF_GRENZEN)) {
      const w = zahl(werte[feld], lo, hi)
      if (w) eins[feld] = w
    }
    if (werte.formen && typeof werte.formen === "object") {
      const formen = Object.fromEntries(
        Object.entries(werte.formen as Record<string, unknown>)
          .filter(([id]) => id.length <= 80)
          .slice(0, 16)
          .map(([id, w]) => [id, zahl(w, -1, 1)] as const)
          .filter(([, w]) => w !== 0)
      )
      if (Object.keys(formen).length) eins.formen = formen
    }
    if (Object.keys(eins).length) stoff[stueck] = eins
  }
  return Object.keys(stoff).length ? { stoff } : {}
}

export async function GET(request: Request): Promise<Response> {
  if (fremd(request))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  const passbild = new URL(request.url).searchParams.get("passbild")
  if (passbild !== null) {
    const art = /^[\w-]+\.(webp|png|jpe?g)$/i.exec(passbild)?.[1]?.toLowerCase()
    if (!art) return failure(400, "Unbekanntes Passbild.")
    try {
      const daten = await fs.readFile(path.join(PASSBILDER, passbild))
      return new Response(new Uint8Array(daten), {
        headers: {
          "Content-Type": BILDARTEN[art],
          "Cache-Control": "no-cache",
        },
      })
    } catch {
      return failure(404, "Das Passbild fehlt.")
    }
  }
  const { vorlagen, bilder } = await lesen()
  return NextResponse.json(
    { vorlagen, bilder },
    { headers: { "Cache-Control": "no-store" } }
  )
}

export async function POST(request: Request): Promise<Response> {
  if (fremd(request))
    return failure(403, "Anfragen von fremden Seiten sind nicht erlaubt.")
  const { aktion, ...body } = await readBody(request)
  try {
    return await nacheinander(async () => {
      const { vorlagen, bekannt, bilder } = await lesen()
      if (aktion === "speichern" || aktion === "standard") {
        const roh = (body.vorlage ?? {}) as Record<string, unknown>
        // „standard“: the first Vorlage of a person – only when it has none yet (two windows at once)
        if (
          aktion === "standard" &&
          (vorlagen.some((v) => v.person === roh.person) ||
            bekannt.includes(String(roh.person)))
        )
          return NextResponse.json({ vorlagen })
        const alt = vorlagen.find((v) => v.id === roh.id)
        // die Professorin: her rules hold for what is saved too (and Blender keeps to them again)
        const vorlage = professorin([pruefen(roh, alt)])[0]
        if (aktion === "standard") vorlage.standard = true
        else if (alt?.standard) vorlage.standard = true
        const neu = alt
          ? vorlagen.map((v) => (v.id === alt.id ? vorlage : v))
          : [...vorlagen, vorlage]
        // a person always has its standard: the first one left takes it over
        if (!neu.some((v) => v.person === vorlage.person && v.standard))
          vorlage.standard = true
        await schreiben({ vorlagen: neu, bekannt, bilder })
        return NextResponse.json({ vorlage, vorlagen: neu })
      }
      if (aktion === "einlesen") return await einlesen(body.pfad)
      // a picture rendered for a choice: kept for the choice (the newest last)
      if (aktion === "bild") {
        const schluessel = text(body.schluessel, 4000)
        const url = text(body.url, 1000)
        if (!schluessel || !url) return failure(400, "Bild oder Auswahl fehlt.")
        const neu = { ...bilder }
        delete neu[schluessel]
        neu[schluessel] = url
        const gekuerzt = bilderLesen(neu)
        await schreiben({ vorlagen, bekannt, bilder: gekuerzt })
        return NextResponse.json({ bilder: gekuerzt })
      }
      if (aktion === "loeschen") {
        const weg = vorlagen.find((v) => v.id === body.id)
        if (!weg) return NextResponse.json({ vorlagen })
        let neu = vorlagen.filter((v) => v.id !== weg.id)
        // the standard goes: the person's next Vorlage becomes its standard
        if (weg.standard) {
          const naechste = neu.find((v) => v.person === weg.person)
          if (naechste)
            neu = neu.map((v) =>
              v === naechste ? { ...v, standard: true } : v
            )
        }
        await schreiben({ vorlagen: neu, bekannt, bilder })
        return NextResponse.json({ vorlagen: neu })
      }
      return failure(400, "Unbekannte Aktion.")
    })
  } catch (caught) {
    return failure(
      400,
      caught instanceof Error ? caught.message : String(caught)
    )
  }
}
