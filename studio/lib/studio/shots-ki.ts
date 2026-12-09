import { MODELS } from "@/generation/catalog"

import type { SettingField } from "@/generation/catalog/types"

import type {
  Flow,
  FlowBlock,
  LichtKi,
  ModelChoice,
  ModelDistance,
} from "./fashion-flow"
import {
  LICHT_KIS,
  kreaOfRealismus,
  portsOf,
  shotFromText,
} from "./fashion-flow"
import { KI_BILD_STANDARD_MODELL } from "./ki-bild"
import { gueltigeWerte, kiWerteVon, modellFelder } from "./modell-werte"
import { MODELL_KREA_2, TOOL_VEREDELN } from "./modell-ids"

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
 * KI-Person, Szene (Shot 1), Kleidung, @-Gegenstände, Raum, Pose.
 *
 * Hendrik 22.11.2026: die Shots bauen aufeinander auf – das Bild von Shot 1 geht bei jedem weiteren
 * Shot als „Szene“ mit (derselbe Ort, dasselbe Licht, dieselbe Person), nur Ausschnitt und Kamera
 * ändern sich. „Blender-Modell“ hält Person und Szene schon über den Anker (eine ganze Figur von vorne)
 * und dieselbe Blender-Szene konstant. Die Weiche „Blender | AI“ sitzt seitdem im Eingang „Modell“:
 * er hat zwei Anschlüsse, orange für das Blender-Modell, grün für die KI-Person (portVersatz / portReihe);
 * der nicht genutzte ist grau.
 *
 * Runde 3 (Hendrik 22.11.2026): oben im Baustein die Modellwahl wie im Lichtstudio (shotsKi):
 * „Blender“ – FLUX.2 Klein oder FLUX 3 Klein machen aus jedem Render ein Foto („3D-Ansicht veredeln“),
 * Krea 2 malt es direkt aus dem Render neu; „AI“ – FLUX 3 Klein malt den Shot aus den Referenzbildern,
 * mit „Krea 2“ macht Krea 2 ihn danach fotorealistisch (FLUX.2 Klein nimmt keine Referenzbilder).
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

/** Shots (Hendrik 22.11.2026, Runde 3): „Modell“ has TWO connectors in its row – orange for the
    Blender-Modell (port „modell“), green for the KI-Person (port „kiperson“). The one the switch „Blender |
    AI“ uses glows, the other is grey with its link and the blocks hanging on it (portUnbenutzt). The
    KI-Person shares the row of „Modell“: */
export function portTeiltZeile(
  block: Pick<FlowBlock, "kind">,
  port: string
): boolean {
  return block.kind === "shots" && port === "kiperson"
}

/** How far a connector sits above (−) or below (+) the middle of its row: the two of „Modell“. */
export function portVersatz(
  block: Pick<FlowBlock, "kind">,
  port: string
): number {
  if (block.kind !== "shots") return 0
  return port === "modell" ? -9 : port === "kiperson" ? 9 : 0
}

/** The row an input sits in (from 0): its place among the rows – the KI-Person sits in the row of
    „Modell“. */
export function portReihe(
  block: Pick<FlowBlock, "kind" | "reihe" | "shotsModell">,
  port: string
): number {
  if (portTeiltZeile(block, port)) return 0
  const zeilen = portsOf(block).filter((p) => !portTeiltZeile(block, p.id))
  return Math.max(
    0,
    zeilen.findIndex((p) => p.id === port)
  )
}

/** How many rows of inputs the block shows. */
export function portZeilen(
  block: Pick<FlowBlock, "kind" | "reihe" | "shotsModell">
): number {
  return portsOf(block).filter((p) => !portTeiltZeile(block, p.id)).length
}

/** Do the shots build on shot 1 (only „AI-Modell“)? On unless switched off. */
export function shotsKette(block: Pick<FlowBlock, "shotsKette">): boolean {
  return block.shotsKette !== false
}

/** Runde 3 (Hendrik 22.11.2026): the picture model chosen at the top of the Shots – like the Lichtstudio
    (FLUX.2 Klein | FLUX 3 Klein | Krea 2). Not set: FLUX 3 Klein, as before. „AI“ has no FLUX.2 Klein (it
    takes no Referenzbilder): there it counts as FLUX 3 Klein. */
export function shotsKi(
  block: Pick<FlowBlock, "shotsModell" | "shotsKi">
): LichtKi {
  const ki = block.shotsKi ?? "flux"
  return shotsModellArt(block) === "ki" && ki === "flux2" ? "flux" : ki
}

/** What each choice does, by the switch „Blender | AI“ – the hint on the model switch. */
export function shotsKiHinweis(art: ShotsModellArt, ki: LichtKi): string {
  if (art === "ki")
    return ki === "krea"
      ? "FLUX 3 Klein malt jeden Shot aus den Referenzbildern, danach macht Krea 2 ihn fotorealistisch (Stärke: „Fotorealismus“)."
      : ki === "flux2"
        ? "FLUX.2 Klein nimmt keine Referenzbilder – bei „AI“ malt FLUX 3 Klein."
        : "FLUX 3 Klein malt jeden Shot direkt aus den Referenzbildern."
  return ki === "krea"
    ? "Krea 2 malt jeden Blender-Render als Foto neu – frei und fotorealistisch, ohne Anker (Stärke: „Fotorealismus“)."
    : `${LICHT_KIS[ki].name} macht aus jedem Blender-Render ein Foto, ein Anker hält Gesicht und Kleidung gleich.`
}

/** The picture model behind the Shots' switches and what the block sets itself (Hendrik 22.11.2026: all
    its settings under each other): „Blender“ – FLUX 3 Klein or FLUX.2 Klein make a photo of each render
    („3D-Ansicht veredeln“, the „Nähe“ comes from „Prompt-Treue“), Krea 2 paints it anew; „AI“ – FLUX 3
    Klein paints each shot (with „Krea 2“ Krea 2 finishes it at its standard). `schluessel`: where the
    values set by hand are kept in kiWerte – FLUX 3 Klein under „blender“ / „ki“ as before. */
export function shotsModell(block: Pick<FlowBlock, "shotsModell" | "shotsKi">) {
  const art = shotsModellArt(block)
  const ki = shotsKi(block)
  const krea = art === "blender" && ki === "krea"
  const id = art === "ki" ? SHOTS_KI_MODELL : krea ? MODELL_KREA_2 : TOOL_VEREDELN
  const model = MODELS.find((m) => m.id === id)
  // FLUX.2 Klein is distilled: few steps (as in the Lichtstufen)
  const felder: Record<string, SettingField> | undefined =
    art === "blender" && ki === "flux2"
      ? { steps: { type: "range", min: 2, max: 12, default: 4, step: 1 } }
      : art === "blender" && ki === "flux"
        ? // FLUX 3 Klein keeps its 8 … 24 (the catalog allows 2 … 24 for FLUX.2 Klein, Runde 5d)
          { steps: { type: "range", min: 8, max: 24, default: 16, step: 2 } }
        : undefined
  const ausser =
    art === "ki"
      ? []
      : krea
        ? ["aspectRatio", "resolution", "strength"]
        : ["naehe", "aspectRatio"]
  const standard: Record<string, string | number> =
    art === "ki"
      ? { aspectRatio: SHOTS_KI_FORMAT }
      : krea
        ? {}
        : { licht: "wie 3D", ...(ki === "flux2" ? { steps: 4 } : {}) }
  const titel =
    art === "ki"
      ? (model?.label.replace(/\s*\((lokal|Labor)\)\s*$/, "") ?? "KI")
      : LICHT_KIS[ki].name
  const schluessel = art === "ki" || ki === "flux" ? art : `${art}-${ki}`
  return { art, ki, model, felder, ausser, standard, titel, schluessel }
}

/** The Shots' settings changed by hand for the model the switches stand on. */
export function shotsKiWerte(
  block: Pick<FlowBlock, "shotsModell" | "shotsKi" | "kiWerte">
) {
  const { model, felder, ausser, schluessel } = shotsModell(block)
  return gueltigeWerte(
    modellFelder(model, felder, ausser),
    kiWerteVon(block, schluessel)
  )
}

/** How strongly Krea 2 paints (0: not at all), by the slider „Fotorealismus“ and the model chosen:
    „Blender“ with FLUX – the second pass as before (0 at „aus“); „Blender“ with Krea 2 – Krea 2 paints
    each render anew (0.3 … 0.7); „AI“ with Krea 2 – it finishes FLUX 3 Klein's shot (0.15 … 0.5). */
export function shotsKreaStaerke(
  block: Pick<FlowBlock, "shotsModell" | "shotsKi" | "realismus">
): number {
  const r = block.realismus ?? 0.3
  const ki = shotsKi(block)
  const rund = (x: number) => Math.round(x * 100) / 100
  if (shotsModellArt(block) === "ki") return ki === "krea" ? rund(0.15 + 0.35 * r) : 0
  return ki === "krea" ? rund(0.3 + 0.4 * r) : kreaOfRealismus(r)
}

/** Which model made the Shots' photos – a re-run keeps the anchor only when it is the same. */
export function shotsKiKey(
  block: Pick<FlowBlock, "shotsModell" | "shotsKi" | "kiWerte">
): string {
  const ki = shotsKi(block)
  const werte = shotsKiWerte(block)
  return JSON.stringify([ki, ...(Object.keys(werte).length ? [werte] : [])])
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
  /** what each Gegenstand is, in a few words (kiBildNamen) – same order as `gegenstaende` */
  gegenstandNamen?: (string | undefined)[]
}

export type ShotRef = {
  url: string
  was:
    | "person"
    | "szene"
    | "kleidung"
    | "gegenstand"
    | "gegenstaende"
    | "raum"
    | "pose"
  /** "gegenstaende": several Gegenstände on ONE sheet (the run makes it, url "" until then) – in this
      order on the sheet (Sammelordner: rows from the top left) */
  teile?: { url: string; nummer: number; name?: string }[]
  /** a Gegenstand: its number (@1 …) */
  nummer?: number
  /** a Gegenstand: what it is, in a few words */
  name?: string
}

export type ShotPlan = {
  /** what goes along, in this order: @Bild1, @Bild2 … */
  refs: ShotRef[]
  /** left out – the model takes no more */
  weg: ShotRef[]
  /** @n the Gegenstände have no picture for */
  ohneBild: number[]
}

/** The Referenzbilder of one shot. `pose`: the pose's picture (the run puts its mannequin there);
    `szene`: shot 1's picture, for every later shot (the shots build on each other). */
export function shotPlan(
  text: string,
  pose: string | undefined,
  ein: ShotsKiEingaenge,
  max = shotsKiMax(),
  szene?: string
): ShotPlan {
  const alle: ShotRef[] = []
  if (ein.person) alle.push({ url: ein.person, was: "person" })
  if (szene) alle.push({ url: szene, was: "szene" })
  if (ein.kleidung) alle.push({ url: ein.kleidung, was: "kleidung" })
  const ohneBild: number[] = []
  for (const n of shotMarken(text)) {
    const url = ein.gegenstaende[n - 1]
    if (url)
      alle.push({
        url,
        was: "gegenstand",
        nummer: n,
        ...(ein.gegenstandNamen?.[n - 1]
          ? { name: ein.gegenstandNamen[n - 1] }
          : {}),
      })
    else ohneBild.push(n)
  }
  if (ein.raum) alle.push({ url: ein.raum, was: "raum" })
  if (pose) alle.push({ url: pose, was: "pose" })
  // Hendrik 26.11.2026 (Test: Sonnenbrille @2 wurde zur zweiten Handtasche): FLUX 3 Klein nimmt höchstens 4 Bilder –
  // ab Shot 2 (Person, Szene, Kleidung, @1, @2 …) fiel @2 still weg. Zu viele Bilder: alle Gegenstände auf EIN Blatt.
  const einzeln = alle.filter((r) => r.was === "gegenstand")
  if (alle.length > max && einzeln.length > 1) {
    const erster = alle.indexOf(einzeln[0])
    const blatt: ShotRef = {
      url: "",
      was: "gegenstaende",
      teile: einzeln.map((r) => ({
        url: r.url,
        nummer: r.nummer ?? 0,
        ...(r.name ? { name: r.name } : {}),
      })),
    }
    const rest = alle.filter((r) => r.was !== "gegenstand")
    rest.splice(erster, 0, blatt)
    return { refs: rest.slice(0, max), weg: rest.slice(max), ohneBild }
  }
  return { refs: alle.slice(0, max), weg: alle.slice(max), ohneBild }
}

export function shotRefName(ref: ShotRef): string {
  return ref.was === "gegenstand"
    ? `@${ref.nummer}`
    : ref.was === "gegenstaende"
      ? `${(ref.teile ?? []).map((t) => `@${t.nummer}`).join("+")} (ein Blatt)`
      : {
        person: "KI-Person",
        szene: "Szene aus Shot 1",
        kleidung: "Kleidung",
        raum: "Raum",
        pose: "Pose",
      }[ref.was]
}

/** The framing of a shot (its words, as shotFromText reads them) – said plainly, right after the shot. */
const SHOT_AUSSCHNITT: Record<ModelDistance, string> = {
  detail:
    "Bildausschnitt: eine Detailaufnahme aus nächster Nähe – nur das genannte Detail füllt das Bild, Kopf und der größte Teil des Körpers sind nicht im Bild.",
  nah: "Bildausschnitt: ein Porträt – Kopf und Oberkörper bis zur Brust füllen das Bild, Hüfte, Beine und Füße sind nicht im Bild.",
  halbnah:
    "Bildausschnitt: eine halbnahe Aufnahme – die Person von der Hüfte aufwärts, die Beine sind nicht im Bild.",
  ganz: "Bildausschnitt: die ganze Figur von Kopf bis Fuß.",
  // the Lichtstufen' framings – shotFromText does not give them
  portraet:
    "Bildausschnitt: ein Porträt – Kopf und Oberkörper bis zur Brust füllen das Bild, Hüfte, Beine und Füße sind nicht im Bild.",
  closeup: "Bildausschnitt: eine Nahaufnahme des Gesichts.",
}

/** „Prompt-Treue“ with „AI“ (Runde 6): FLUX 3 Klein paints from Referenzbilder – there is no render to stay
    close to, so the slider sets how strictly it follows the words (CFG 1 … 2, catalog range; from 3 it
    burns). Up to the middle CFG 1 as before – older shots stay the same. A CFG set by hand wins. */
export function shotsKiCfg(block: Pick<FlowBlock, "treue">): number {
  const treue = block.treue ?? 0.35
  return treue < 0.5 ? 1 : treue < 0.75 ? 1.5 : 2
}

/** The words for FLUX 3 Klein (German – the bridge translates them; @BildN stays the picture's
    name). @n becomes „der Gegenstand aus @BildK“. */
export function shotKiPrompt(
  text: string,
  plan: ShotPlan,
  opts: {
    farbe: string
    spiegeln?: boolean
    /** Shooting: the camera sentence of „Kamera & Schärfe“ – it sets framing, angle and sharpness */
    kamera?: string
    /** Shooting: the look and the replacements of „Stil & Ersetzen“ */
    stil?: string
    /** Shooting: open aperture, focus on the person – the room must blur instead of being copied sharp */
    unscharf?: boolean
  }
): string {
  const nr = (ref: ShotRef) => `@Bild${plan.refs.indexOf(ref) + 1}`
  const von = (was: ShotRef["was"]) => plan.refs.find((r) => r.was === was)
  const person = von("person")
  const szene = von("szene")
  const kleidung = von("kleidung")
  const raum = von("raum")
  const pose = von("pose")
  const gegenstaende = plan.refs.filter((r) => r.was === "gegenstand")
  // several Gegenstände on one sheet: where each one lies on it (Sammelordner: rows from the top left)
  const blatt = von("gegenstaende")
  const teile = blatt?.teile ?? []
  const lage = (i: number) =>
    teile.length === 2
      ? ["links", "rechts"][i]
      : teile.length <= 4
        ? ["oben links", "oben rechts", "unten links", "unten rechts"][i]
        : `an Stelle ${i + 1}`
  const aufBlatt = (i: number) => {
    const t = teile[i]
    return `der Gegenstand ${lage(i)} auf ${nr(blatt!)}${t.name ? ` („${t.name}“)` : ""}`
  }
  const worte = text.replace(MARKE, (_, n: string) => {
    const imBlatt = teile.findIndex((t) => t.nummer === Number(n))
    if (blatt && imBlatt >= 0) return aufBlatt(imBlatt)
    const ref = gegenstaende.find((r) => r.nummer === Number(n))
    // Hendrik 26.11.2026 (Test: Tasche und Brille vertauscht): der Gegenstand mit seinem Namen
    return ref
      ? ref.name
        ? `der Gegenstand aus ${nr(ref)} („${ref.name}“)`
        : `der Gegenstand aus ${nr(ref)}`
      : "der Gegenstand"
  })
  // Runde 6 (Test 26.11.2026): Closeup und Porträt kamen als ganze Figur – der Shot stand ganz hinten, nach vier
  // Sätzen „genau dieselbe … wie auf @BildN“, und die Vorlagen (ganze Figur) gaben den Ausschnitt vor. Jetzt steht
  // der Ausschnitt vorn, ausdrücklich, und die Vorlagen geben nur Person, Kleidung und Ort vor.
  const abstand = shotFromText(text).abstand
  const detail = abstand === "detail"
  return [
    "Ein echtes, fotorealistisches Modefoto.",
    // Shooting (Probelauf 02.12.2026): the look at the end was hardly seen – now right at the start
    opts.stil ?? "",
    `Der Shot: ${worte}.`,
    // Shooting: the camera of the sketch wins over the framing guessed from the words
    opts.kamera ? `Kamera und Objektiv: ${opts.kamera}.` : SHOT_AUSSCHNITT[abstand],
    plan.refs.length && abstand !== "ganz"
      ? "Die Referenzbilder zeigen nur, wer und was im Bild ist – ihren Bildausschnitt nicht übernehmen."
      : "",
    // Runde 6 (Test 26.11.2026): die Sonnenbrille kam nur als dünnes Gestell, in Shot 3 fehlte die Tasche trotz @1 –
    // die Gegenstände stehen jetzt gleich nach dem Ausschnitt, verbindlich: sichtbar, vollständig, wie auf dem Bild
    ...gegenstaende.map(
      (r) =>
        `Der Gegenstand aus ${nr(r)}${r.name ? ` – „${r.name}“ –` : ""} muss in diesem Foto deutlich sichtbar und gut erkennbar sein, so wie der Shot es beschreibt (getragen, gehalten oder dabei). Er ist genau derselbe Gegenstand wie auf ${nr(r)}: dieselbe Form und Größe, dieselben Farben, dasselbe Material, alle Teile und Details – vollständig, nicht vereinfacht, nicht verkleinert, nicht weggelassen.`
    ),
    blatt && teile.length
      ? `${nr(blatt)} ist kein Foto, sondern ein Sammelblatt: ${teile.length} verschiedene Gegenstände nebeneinander auf weißem Grund – ${teile.map((t, i) => `${lage(i)}${t.name ? ` „${t.name}“` : ` ein Gegenstand`}`).join(", ")}. Jeder ist ein eigener Gegenstand; keinen verdoppeln, keinen mit einem anderen vertauschen.`
      : "",
    ...teile.map(
      (_, i) =>
        `${aufBlatt(i).replace(/^der/, "Der")} muss in diesem Foto deutlich sichtbar und gut erkennbar sein, so wie der Shot es beschreibt (getragen, gehalten oder dabei) – genau derselbe Gegenstand: dieselbe Form und Größe, dieselben Farben, dasselbe Material, alle Teile und Details, vollständig.`
    ),
    person
      ? detail
        ? `Es ist dieselbe Person wie auf ${nr(person)}${kleidung ? "" : " mit derselben Kleidung"} – ihr Gesicht ist bei diesem Ausschnitt nicht im Bild.`
        : `Die Person ist genau dieselbe wie auf ${nr(person)}: dasselbe Gesicht, dieselbe Frisur, dieselbe Figur${kleidung ? "" : ", dieselbe Kleidung"}.`
      : "",
    // Runde 6 (Test 26.11.2026): Shot 2 kam fast wie Shot 1 – die Szene zog zu stark. Jetzt ausdrücklich: nur
    // Ort, Licht, Person und Kleidung bleiben, Ausschnitt, Kamerawinkel und Pose sind neu.
    szene
      ? `${nr(szene)} ist ein anderes Foto aus demselben Shooting. Von ${nr(szene)} bleiben nur Ort, Licht, Person und Kleidung gleich. Dieses Foto ist ein neues, deutlich anderes Bild: ein neuer Bildausschnitt, ein anderer Kamerawinkel und Abstand und eine neue Pose, wie oben beschrieben – Bildaufbau, Kameraposition und Pose von ${nr(szene)} nicht übernehmen.`
      : "",
    kleidung
      ? `Sie trägt genau die Kleidung von ${nr(kleidung)}: derselbe Schnitt, derselbe Stoff, dieselben Farben und Details.`
      : "",
    raum
      ? opts.unscharf
        ? // Probelauf 02.12.2026: at f/1.4 FLUX copied the room pin-sharp from its picture
          `Der Ort ist derselbe wie auf ${nr(raum)}, aber durch die weit offene Blende stark unscharf: der ganze Hintergrund verschwimmt zu weichem Bokeh, nur die Person ist scharf. Die Person steht natürlich darin, mit passendem Licht und Schatten.`
        : `Der Ort sieht genau so aus wie auf ${nr(raum)}, die Person steht natürlich darin, mit passendem Licht und Schatten.`
      : plan.weg.some((r) => r.was === "raum") || szene
        ? ""
        : `Einfarbiger, nahtloser Studiohintergrund in der Farbe ${opts.farbe}, weiches Studiolicht.`,
    pose
      ? `Die Körperhaltung übernimmt die Person genau von der grauen Gliederpuppe auf ${nr(pose)}: dieselbe Haltung von Kopf, Oberkörper, Armen, Händen und Beinen${opts.spiegeln ? ", nur seitenverkehrt (links und rechts vertauscht)" : ""}. Die Puppe selbst kommt nicht ins Bild.`
      : "",
  ]
    .filter(Boolean)
    .join(" ")
}


/**
 * Pose und Gesichtsausdruck der Blender-Figur als Eingänge der Shots (Hendrik 22.11.2026, Punkt 23):
 * in einem Ablauf mit Shots stehen sie nicht mehr am Blender-Modell, sondern am Shots-Baustein, je mit
 * dem Schalter „übernehmen“. Was der Shots-Baustein noch nicht selbst gesetzt hat, kommt wie bisher aus
 * dem Blender-Modell (dort bleibt alles gespeichert) – so geht beim Umzug nichts verloren.
 * Je nach Figur: eine DAZ-Figur hat ihre Posen und Gesichtsausdrücke, ein Auto-Rig-Pro-Modell nur
 * „Arme locker“, sonst „nicht verfügbar“.
 */
export function shotsFigur(
  block: Pick<FlowBlock, "shotsFigurPose" | "shotsFigurMimik">,
  modell: ModelChoice | undefined
) {
  const check = modell?.pruefung
  const daz = !!check?.daz
  const poseMoeglich = daz || !!check?.arme_locker
  const pose = block.shotsFigurPose ?? {
    an: !!(modell?.dazPose || modell?.pose),
    dazPose: modell?.dazPose,
    locker: modell?.pose === "locker",
  }
  const mimik = block.shotsFigurMimik ?? {
    an: !!modell?.mimik,
    mimik: modell?.mimik,
  }
  const poseAn = poseMoeglich && pose.an
  const mimikAn = daz && mimik.an && !!mimik.mimik
  return {
    daz,
    poseMoeglich,
    mimikMoeglich: daz,
    pose,
    mimik,
    /** what goes to Blender */
    render: {
      ...(poseAn && !daz && (pose.locker ?? true) ? { pose: "locker" as const } : {}),
      ...(poseAn && daz && pose.dazPose ? { dazPose: pose.dazPose } : {}),
      ...(mimikAn ? { mimik: mimik.mimik } : {}),
    },
  }
}

/** Does this Blender-Modell feed a Shots block? Then its pose and face sit at the Shots (Punkt 23). */
export function modellAnShots(
  flow: Pick<Flow, "blocks" | "links">,
  blockId: string
): boolean {
  return flow.links.some(
    (l) =>
      l.from === blockId &&
      l.port === "modell" &&
      flow.blocks.some((b) => b.id === l.to && b.kind === "shots")
  )
}

/** Runde 3 (Hendrik 22.11.2026): a block whose every link ends at an input the switch „Blender | AI“
    does not use (or at a block that is itself unused) – shown completely grey, like that input. */
export function blockUnbenutzt(
  flow: Pick<Flow, "blocks" | "links">,
  blockId: string,
  gesehen: Set<string> = new Set()
): boolean {
  if (gesehen.has(blockId)) return false
  gesehen.add(blockId)
  const raus = flow.links.filter((l) => l.from === blockId)
  return (
    raus.length > 0 &&
    raus.every((l) => {
      const ziel = flow.blocks.find((b) => b.id === l.to)
      return (
        !!ziel &&
        (portUnbenutzt(ziel, l.port) || blockUnbenutzt(flow, ziel.id, gesehen))
      )
    })
  )
}
