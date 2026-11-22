import { MODELS } from "@/generation/catalog"
import {
  LICHT_KIS,
  kreaOfRealismus,
  shotFromText,
  shotTexts,
  type Flow,
  type FlowBlock,
} from "./fashion-flow"
import { SHOTS_KI_MODELL, shotsModellArt } from "./shots-ki"
import {
  kameraQuellenVon,
  kreaVon,
  reiheVon,
  studioTeileVon,
} from "./studio-reihen"

/**
 * The names of a flow's pictures in its project (Ergebnisse/Workflows/…), sent to the bridge as
 * `namen` (comfy-bruecke.py, series_project and projekt_ergaenzen) – Hendrik 22.11.2026 (Runde 2,
 * Punkt 17): every file names the AI model that made it; the Lichtstudio also names the light stage.
 * In the order the bridge puts the files: the pictures, then Blender's (only the Lichtstufen name
 * those – the others keep „Blender/Ansicht 01“). Empty: the bridge keeps its own names.
 */

/** the Lichtstufen' stages as Hendrik calls them */
const STUFEN_NAMEN = [
  "Führungslicht",
  "Aufhelllicht",
  "Streiflicht",
  "Hintergrundlicht",
]

const FLUX3 = LICHT_KIS.flux.name
const KREA = LICHT_KIS.krea.name

/** a model of the catalog by its id, without „(lokal)“ */
function katalogName(id: string, sonst: string) {
  const name = MODELS.find((m) => m.id === id)?.label
  return name ? name.replace(/\s*\(lokal\)\s*$/i, "") : sonst
}

/** the AI of the Lichtstufen and the Vergleich from result.kiKey (`[ki, …]`) */
function lichtKiAusKey(kiKey?: string): string | undefined {
  try {
    const ki = (JSON.parse(kiKey ?? "") as unknown[])[0]
    if (ki === "flux" || ki === "flux2" || ki === "krea") return LICHT_KIS[ki].name
  } catch {
    // no key, or an old one
  }
  return undefined
}

const nr = (i: number, stellen = 2) => String(i + 1).padStart(stellen, "0")

export function ergebnisNamen(
  block: FlowBlock,
  /** the Shots when the block has none of its own (SHOTS_START in shots-block.tsx) */
  standardShots: string[] = []
): string[] {
  const made = block.result
  const bilder = made?.bilder ?? []
  if (!bilder.length) return []
  const anzahl = bilder.length

  if (block.kind === "lichtstufen") {
    // Blender and the AI photo of a stage side by side: „01 Führungslicht – Blender“,
    // „02 Führungslicht – FLUX.2 Klein“
    const stellen = Math.max(2, String(anzahl * 2).length)
    const stufe = (i: number) => STUFEN_NAMEN[i] ?? `Stufe ${i + 1}`
    const stufen = Array.from({ length: anzahl }, (_, i) => i)
    if (!made?.krea)
      return stufen.map((i) => `${nr(i, stellen)} ${stufe(i)} – Blender`)
    const ki = lichtKiAusKey(made.kiKey) ?? "FLUX Klein"
    return [
      ...stufen.map((i) => `${nr(2 * i + 1, stellen)} ${stufe(i)} – ${ki}`),
      ...stufen.map((i) => `${nr(2 * i, stellen)} ${stufe(i)} – Blender`),
    ]
  }

  if (block.kind === "shots") {
    if (made?.kiKey === "shots-ki" || shotsModellArt(block) === "ki") {
      const ki = katalogName(SHOTS_KI_MODELL, FLUX3)
      return bilder.map((_, i) => `Shot ${nr(i)} – ${ki}`)
    }
    // Blender: FLUX 3 Klein makes the photo, Krea 2 makes it more real (if „Fotorealismus“ is on);
    // a detail shot is Krea 2 alone (fashion-workshop.tsx, shotsRun)
    const texte = shotTexts({ shots: block.shots ?? standardShots })
    const realer = kreaOfRealismus(block.realismus ?? 0.3) > 0
    return bilder.map((_, i) => {
      const detail = texte[i] ? shotFromText(texte[i]).abstand === "detail" : false
      const modell = detail ? KREA : realer ? `${FLUX3} + ${KREA}` : FLUX3
      return `Shot ${nr(i)} – ${modell}`
    })
  }

  if (block.kind === "studioreihe") {
    const krea = made?.krea ?? kreaVon(block)
    const modell = !krea ? "Blender" : (lichtKiAusKey(made?.kiKey) ?? KREA)
    return bilder.map((_, i) => `Bild ${nr(i)} – ${modell}`)
  }

  if (block.kind === "szenen" || made?.protokoll?.weg === "szenen")
    return bilder.map((_, i) => `Szene ${nr(i)} – ${FLUX3}`)

  if (block.kind === "veredeln") {
    const modell = made?.protokoll?.weg === "krea" ? KREA : FLUX3
    return bilder.map((_, i) => `Ansicht ${nr(i)} – ${modell}`)
  }

  return []
}

/**
 * Runde 4, Punkt 11 (Hendrik 22.11.2026): one picture of all the pictures of a series, put together by the
 * bridge (comfy-bruecke.py, vergleichsbild) into the project's folder as „00 Vergleich.jpg“ – with the names
 * of the stages/variants and of the rows (Blender, the AI). „Übereinander“ (also for the slider): each row a
 * line, the stages as columns; „Nebeneinander“: Blender and the AI as two columns, a line per stage. A
 * Brennweiten-Studio with two series gets a section per series. Only the Lichtstudio (Lichtstufen) and the
 * Vergleich (Brennweite, Schärfentiefe, Kameraposition …) – null for every other block.
 */
export type VergleichsBild = {
  titel: string
  anordnung: "uebereinander" | "nebeneinander"
  abschnitte: {
    titel?: string
    spalten: string[]
    reihen: { name: string; bilder: (string | null)[] }[]
  }[]
}

export function vergleichsBild(
  block: FlowBlock,
  flow: Pick<Flow, "blocks" | "links">
): VergleichsBild | null {
  const made = block.result
  const bilder = made?.bilder ?? []
  if (!bilder.length) return null
  const renders = made?.modell?.bilder.map((b) => b.url) ?? []
  const mitKi = !!made?.krea && renders.length > 0
  const anordnung =
    mitKi && block.vergleich === "nebeneinander" ? "nebeneinander" : "uebereinander"
  const reihenVon = (von: number, bis: number, ki: string) =>
    mitKi
      ? [
          { name: "Blender", bilder: renders.slice(von, bis) },
          { name: ki, bilder: bilder.slice(von, bis) },
        ]
      : [{ name: "Blender", bilder: bilder.slice(von, bis) }]
  const ersatz = (n: number) => Array.from({ length: n }, (_, i) => `Bild ${nr(i)}`)

  if (block.kind === "lichtstufen") {
    const ki = lichtKiAusKey(made?.kiKey) ?? "FLUX Klein"
    return {
      titel: "Lichtstudio – Lichtstufen",
      anordnung,
      abschnitte: [
        {
          spalten: bilder.map((_, i) => STUFEN_NAMEN[i] ?? `Stufe ${i + 1}`),
          reihen: reihenVon(0, bilder.length, ki),
        },
      ],
    }
  }

  if (block.kind === "studioreihe") {
    const ki = lichtKiAusKey(made?.kiKey) ?? KREA
    const teile = studioTeileVon(block, kameraQuellenVon(flow, block))
    const aufbau = made?.reiheAufbau ?? [{ teil: "reihe", anzahl: bilder.length }]
    const abschnitte: VergleichsBild["abschnitte"] = []
    let start = 0
    for (const a of aufbau) {
      const teil =
        teile.find((t) => t.teil === a.teil) ??
        (aufbau.length === 1 && teile.length === 1 ? teile[0] : undefined)
      const varianten = teil?.varianten ?? []
      abschnitte.push({
        titel: aufbau.length > 1 ? teil?.titel : undefined,
        spalten:
          varianten.length === a.anzahl
            ? varianten.map((v) => v.kurz)
            : ersatz(a.anzahl),
        reihen: reihenVon(start, start + a.anzahl, ki),
      })
      start += a.anzahl
    }
    return { titel: reiheVon(block).titel, anordnung, abschnitte }
  }

  return null
}
