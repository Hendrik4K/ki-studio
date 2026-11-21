import { MODELS } from "@/generation/catalog"

import type { FlowBlock } from "./fashion-flow"
import { KI_BILD_STANDARD_MODELL } from "./ki-bild"

/**
 * Shots im AI Studio, Schritt 2 (Hendrik 21.11.2026): die Weiche „Blender-Modell | AI-Modell“.
 *
 * „Blender-Modell“ (nicht gesetzt): alles wie bisher – Blender rendert die Puppe je Shot, FLUX.2
 * Klein macht ein Foto daraus (shotsRun in fashion-workshop.tsx).
 *
 * „AI-Modell“: FLUX 3 Klein malt jeden Shot direkt – mit der KI-Person (Eingang „KI-Person“, ein
 * KI-Bild der Art Person) als Vorlage, dazu die Kleidung, die Gegenstände, die der Shot mit @1, @2 …
 * nennt (Eingang „Gegenstände“, die Bilder mit Stern eines KI-Bilds der Art Gegenstand), der Raum
 * und – bei „Blender-Pose“ – die graue Gliederpuppe einer DAZ-Pose. Das Modell nimmt höchstens vier
 * Referenzbilder; was darüber hinausgeht, fällt in dieser Reihenfolge weg (der Baustein sagt welche):
 * KI-Person, Kleidung, @-Gegenstände, Raum, Pose.
 */

export type ShotsModellArt = "blender" | "ki"
export type ShotsPoseArt = "beschreiben" | "blender"

/** a DAZ pose chosen for one shot – what is needed to paint it, kept with the flow */
export type ShotPose = {
  pfad: string
  name: string
  /** the pose's small picture (the bridge's own file) */
  bild?: string
  /** the right side of a pose without its own file: its picture is the left one */
  spiegeln?: boolean
}

/** the picture model of „AI-Modell“: FLUX 3 Klein, up to four Referenzbilder */
export const SHOTS_KI_MODELL = KI_BILD_STANDARD_MODELL
/** near the 4 : 5 of the Blender renders – the local models have no 4 : 5 */
export const SHOTS_KI_FORMAT = "3:4"
/** the DAZ figure whose poses the shots offer (Grundposen and Karate) */
export const SHOTS_POSEN_FIGUR = "Genesis 9"

/** turns a pose picture into a grey mannequin – only the posture goes on, not the face or the
    clothes of the picture (Szenen, test 18.11.2026) */
export const POSE_PUPPE_PROMPT =
  "Ersetze die Person auf @Bild1 durch eine glatte, hellgraue Gliederpuppe ohne Gesicht, ohne Haare und ohne Kleidung – in genau derselben Körperhaltung: Kopf, Oberkörper, Arme, Hände und Beine stehen genau so wie auf @Bild1. Schlichter hellgrauer Hintergrund, nichts sonst im Bild."

export function shotsModellArt(
  block: Pick<FlowBlock, "shotsModell">
): ShotsModellArt {
  return block.shotsModell === "ki" ? "ki" : "blender"
}

export function shotsPoseArt(
  block: Pick<FlowBlock, "shotsPose">
): ShotsPoseArt {
  return block.shotsPose === "blender" ? "blender" : "beschreiben"
}

/** Must this input be linked for the block to run? The Shots need the Modell for „Blender-Modell“
    and the KI-Person for „AI-Modell“; every other block as its spec says. */
export function portPflicht(
  block: Pick<FlowBlock, "kind" | "shotsModell">,
  port: { id: string; optional?: boolean }
): boolean {
  if (block.kind === "shots") {
    if (port.id === "modell") return shotsModellArt(block) === "blender"
    if (port.id === "kiperson") return shotsModellArt(block) === "ki"
  }
  return !port.optional
}

/** An input the block does not read in its current mode – shown grey. */
export function portUnbenutzt(
  block: Pick<FlowBlock, "kind" | "shotsModell">,
  port: string
): boolean {
  if (block.kind !== "shots") return false
  return shotsModellArt(block) === "ki"
    ? port === "modell"
    : port === "kiperson" || port === "gegenstaende"
}

/** how many Referenzbilder FLUX 3 Klein takes */
export function shotsKiMax(): number {
  return MODELS.find((m) => m.id === SHOTS_KI_MODELL)?.roles.reference ?? 4
}

const MARKE = /@(\d{1,2})(?!\d)/g

/** @1, @2 … in a shot's words, each once, in the order they come (@Bild1 does not count) */
export function shotMarken(text: string): number[] {
  const marken: number[] = []
  for (const m of text.matchAll(MARKE)) {
    const n = Number(m[1])
    if (n > 0 && !marken.includes(n)) marken.push(n)
  }
  return marken
}

/** what arrives at the Shots for „AI-Modell“ (kleidung: one picture – several go on a sheet first) */
export type ShotsKiEingaenge = {
  person?: string
  kleidung?: string
  raum?: string
  gegenstaende: string[]
}

export type ShotRef = {
  url: string
  was: "person" | "kleidung" | "gegenstand" | "raum" | "pose"
  /** a Gegenstand: its number (@1 …) */
  nummer?: number
}

export type ShotPlan = {
  /** what goes along, in this order: @Bild1, @Bild2 … */
  refs: ShotRef[]
  /** left out – the model takes no more */
  weg: ShotRef[]
  /** @n the Gegenstände have no picture for */
  ohneBild: number[]
}

/** The Referenzbilder of one shot. `pose`: the pose's picture (the run puts its mannequin there). */
export function shotPlan(
  text: string,
  pose: string | undefined,
  ein: ShotsKiEingaenge,
  max = shotsKiMax()
): ShotPlan {
  const alle: ShotRef[] = []
  if (ein.person) alle.push({ url: ein.person, was: "person" })
  if (ein.kleidung) alle.push({ url: ein.kleidung, was: "kleidung" })
  const ohneBild: number[] = []
  for (const n of shotMarken(text)) {
    const url = ein.gegenstaende[n - 1]
    if (url) alle.push({ url, was: "gegenstand", nummer: n })
    else ohneBild.push(n)
  }
  if (ein.raum) alle.push({ url: ein.raum, was: "raum" })
  if (pose) alle.push({ url: pose, was: "pose" })
  return { refs: alle.slice(0, max), weg: alle.slice(max), ohneBild }
}

export function shotRefName(ref: ShotRef): string {
  return ref.was === "gegenstand"
    ? `@${ref.nummer}`
    : {
        person: "KI-Person",
        kleidung: "Kleidung",
        raum: "Raum",
        pose: "Pose",
      }[ref.was]
}

/** The words for FLUX 3 Klein (German – the bridge translates them; @BildN stays the picture's
    name). @n becomes „der Gegenstand aus @BildK“. */
export function shotKiPrompt(
  text: string,
  plan: ShotPlan,
  opts: { farbe: string; spiegeln?: boolean }
): string {
  const nr = (ref: ShotRef) => `@Bild${plan.refs.indexOf(ref) + 1}`
  const von = (was: ShotRef["was"]) => plan.refs.find((r) => r.was === was)
  const person = von("person")
  const kleidung = von("kleidung")
  const raum = von("raum")
  const pose = von("pose")
  const gegenstaende = plan.refs.filter((r) => r.was === "gegenstand")
  const worte = text.replace(MARKE, (_, n: string) => {
    const ref = gegenstaende.find((r) => r.nummer === Number(n))
    return ref ? `der Gegenstand aus ${nr(ref)}` : "der Gegenstand"
  })
  return [
    "Ein echtes, fotorealistisches Modefoto.",
    person
      ? `Die Person ist genau dieselbe wie auf ${nr(person)}: dasselbe Gesicht, dieselbe Frisur, dieselbe Figur${kleidung ? "" : ", dieselbe Kleidung"}.`
      : "",
    kleidung
      ? `Sie trägt genau die Kleidung von ${nr(kleidung)}: derselbe Schnitt, derselbe Stoff, dieselben Farben und Details.`
      : "",
    ...gegenstaende.map(
      (r) =>
        `Der Gegenstand aus ${nr(r)} sieht genau so aus wie dort: dieselbe Form, dieselben Farben, dasselbe Material.`
    ),
    raum
      ? `Der Ort sieht genau so aus wie auf ${nr(raum)}, die Person steht natürlich darin, mit passendem Licht und Schatten.`
      : plan.weg.some((r) => r.was === "raum")
        ? ""
        : `Einfarbiger, nahtloser Studiohintergrund in der Farbe ${opts.farbe}, weiches Studiolicht.`,
    pose
      ? `Die Körperhaltung übernimmt die Person genau von der grauen Gliederpuppe auf ${nr(pose)}: dieselbe Haltung von Kopf, Oberkörper, Armen, Händen und Beinen${opts.spiegeln ? ", nur seitenverkehrt (links und rechts vertauscht)" : ""}. Die Puppe selbst kommt nicht ins Bild.`
      : "",
    `Der Shot: ${worte}.`,
  ]
    .filter(Boolean)
    .join(" ")
}
