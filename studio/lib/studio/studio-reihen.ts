import { FLUX2_FOTO_PROMPT, kreaOfRealismus } from "./fashion-flow"
import type {
  Flow,
  FlowBlock,
  LichtKi,
  LichtQualitaet,
  ModelDistance,
  ModelHeight,
  ModelLight,
} from "./fashion-flow"
import { kombiBrennweiten } from "./kamera-kette"
import { KAMERA_ARTEN, KOMBI_TITEL, punkteVon } from "./kamera-weg"
import type { KameraModus } from "./kamera-weg"
import {
  BRENNWEITE,
  brennweitenVarianten,
  kombiVarianten,
} from "./reihen/brennweite"
import { EINSTELLUNG } from "./reihen/einstellung"
import { bogenVon, POSITION, variantenAusBogen } from "./reihen/position"
import {
  blendenVon,
  TIEFENSCHAERFE,
  variantenAusBlenden,
} from "./reihen/tiefenschaerfe"

/**
 * Studio-Reihen: the professor's teaching workflows (Brennweite, Einstellung, Tiefenschärfe, Position).
 * Each is one block "Vergleich" behind a Blender-Modell: Blender renders the figure once per variant,
 * and with "Realismus der Figur" Krea 2 makes a photo of each – shown as Blender on top, KI below.
 *
 * Every series lives in its own file under ./reihen/ (one chat per studio owns it): its variants, the
 * choices shown in the block, the background and what Krea 2 has to keep. The camera values go to
 * kamera_setzen in blender/modell_aufnahmen.py (checked by the bridge's modell_reihe_werte).
 */

/** One camera set-up for Blender (see kamera_setzen in blender/modell_aufnahmen.py). */
export type StudioAufnahme = {
  /** around the figure: 0 front, 90 her right side (clockwise from above) */
  winkel?: number
  hoehe?: ModelHeight
  abstand?: ModelDistance
  /** which part of the figure fills the picture: [from, to] as a share of her height from the feet
      (below 0 / above 1: room around her, -4 … 6) */
  rahmen?: [number, number]
  /** focal length in mm – the frame stays, the camera moves */
  brennweite?: number
  /** the camera stands where it would with this focal length for the frame: another brennweite then
      only zooms (same place, different frame) */
  kamera_fest?: number
  /** degrees, + from above, − from below (instead of hoehe) */
  neigung?: number
  /** f-number: depth of field, focused on the eyes (none: everything sharp) */
  blende?: number
  /** "portraet": Lichtstufe 3 and a reflector from below (Positions-Studio) */
  /** "raum": the lamps of the series' room plus a soft key and fill light (blender/studio_raum.py) */
  licht?: ModelLight | "portraet" | "raum"
  /** Positions-Studio: the camera circles the eyes (not the frame's middle), abstand_m real metres
      away; drittel puts the eyes on the upper third by shifting the lens */
  drehpunkt?: "augen"
  abstand_m?: number
  drittel?: boolean
  /** Einstellungs-Studio: "augen" – the camera stands at the figure's eye height and only tilts to the
      frame's middle (instead of standing at the frame's middle) */
  kamera_hoehe?: "augen"
}

export type ReiheVariante = {
  /** column head, short: "24 mm" */
  kurz: string
  /** the long name (tooltip, project protocol) */
  name: string
  aufnahme: StudioAufnahme
  /** what Krea 2 has to keep of this picture – German, the bridge translates */
  kiText: string
}

/** A choice shown as pills in the block, e.g. "Vergleich: gleicher Ausschnitt | gleicher Standort". */
export type ReiheWahl = {
  id: string
  label: string
  werte: { wert: string; label: string; hinweis?: string }[]
  standard: string
}

export type StudioReihe = {
  /** the block's name after its title: "Brennweiten" */
  titel: string
  /** what the series teaches – one or two sentences for students, shown in the block */
  hinweis: string
  wahl?: ReiheWahl[]
  /** the pictures, in their order, for the chosen options */
  varianten: (wahl: Record<string, string>) => ReiheVariante[]
  /** "datei": the .blend's own surroundings (floor, room); "grau": a plain studio grey */
  hintergrund?: "grau" | "datei" | "transparent" | "hohlkehle"
  /** "locker": the arms hang down instead of the rig's A or T pose (only in memory) */
  pose?: "locker"
  /** a room from a .blend the figure stands in, at real size (the bridge's MODELL_RAEUME, e.g. "salon":
      the professor's room in Step03.blend). Without the file the series keeps the model folder's HDR. */
  raum?: string
  /** "fein": Cycles on the graphics card (in the bridge's queue) – cleaner skin and light than
      EEVEE ("schnell", the default), which paints e.g. white lips in a bright room; slower */
  qualitaet?: "schnell" | "fein"
  format?: "4:5" | "2:3" | "1:1" | "16:9" | "9:16"
  /** a sentence Krea 2 gets for every picture of the series */
  kiBasis?: string
  /** the highest Krea 2 strength the series keeps its effect with (Tiefenschärfe: above 0.3 Krea
      paints a new room and sharpens the blur away) – "Realismus der Figur" stops there */
  kiMax?: number
  /** where "Realismus der Figur" starts (0 … 1) – the professor wants Blender and Blender + KI from
      the first run. Without it: the series' kiMax (its best strength), else Krea 2 · 0.3 */
  kiStart?: number
  /** "licht": the Vergleich gets the AI settings of the Licht-Studio's Lichtstufen – Qualität, Format,
      Auflösung and the AI (FLUX 3 Klein, its light put back from Blender, or Krea 2 Turbo, capped at
      kiMax). Without it: Krea 2 at the series' own format (the classic way). */
  kiWie?: "licht"
  /** with kiWie: what the Vergleich starts with until it is changed there (otherwise FLUX 3 Klein,
      Normal) – Tiefenschärfe: Krea 2 Turbo and Cycles, which keep the blur */
  kiVorgabe?: { ki?: LichtKi; qualitaet?: LichtQualitaet }
  /** with kiWie and a FLUX Klein: "Realismus der Figur" picks the Licht-Studio's way (licht-stufen-block.tsx
      lichtVerfahren: s1 wie in Blender, s2 fotorealistisch, s3 neuer Mensch with Clay and one photo model)
      instead of only how close FLUX starts – Kamerapositionen since Runde 6 (26.11.2026), whose faces kept
      the 3D look. The other studios passed their test without it and keep their way. */
  kiVerfahren?: boolean
}

/** The Vergleich's AI and quality in the Licht-Studio's way: what was chosen, else the series' kiVorgabe.
    Since Runde 3 (Hendrik 22.11.2026) every series has the model choice in its header – one without
    kiWie starts with Krea 2 Turbo, as it always ran. */
export function lichtWahlVon(
  block: Pick<FlowBlock, "reihe" | "lichtKi" | "lichtQualitaet">
): { lichtKi: LichtKi; lichtQualitaet: LichtQualitaet } {
  const reihe = reiheVon(block)
  const vorgabe = reihe.kiVorgabe
  return {
    lichtKi:
      block.lichtKi ?? vorgabe?.ki ?? (reihe.kiWie === "licht" ? "flux" : "krea"),
    lichtQualitaet: block.lichtQualitaet ?? vorgabe?.qualitaet ?? "normal",
  }
}

/** The words every picture of a Vergleich starts with – before each variant's own kiText (the
    bridge translates them). The block's prompt field shows them and can change them (Hendrik
    22.11.2026); without a change the series runs with exactly the words it always had. */
export const REIHE_PROMPT_BASIS =
  "Fotorealistisches Foto, genau wie die Vorlage: dieselbe Pose, derselbe Bildausschnitt, dieselbe Perspektive und Brennweite, dieselben Formen und Farben."

/** The series' old standard words (REIHE_PROMPT_BASIS and its kiBasis) – every AI's before Runde 6. */
function reiheAlterStandard(reihe: StudioReihe): string {
  return [REIHE_PROMPT_BASIS, reihe.kiBasis].filter(Boolean).join(" ")
}

/** Runde 6 (Hendrik 26.11.2026): FLUX.2 Klein has its own photo words (FLUX2_FOTO_PROMPT) in the
    Schärfentiefe-, Brennweiten- and Kamerapositionsstudio – tested there without the kiBasis. */
function reiheFlux2Foto(reihe: StudioReihe, ki: LichtKi): boolean {
  return (
    ki === "flux2" &&
    (reihe === BRENNWEITE || reihe === TIEFENSCHAERFE || reihe === POSITION)
  )
}

/** The series' standard words for the AI chosen. */
export function reihePromptStandard(reihe: StudioReihe, ki: LichtKi): string {
  return reiheFlux2Foto(reihe, ki) ? FLUX2_FOTO_PROMPT : reiheAlterStandard(reihe)
}

/** The block's own words for the field – undefined when they are only the old standard where FLUX.2 Klein
    now has its photo words (old flows get the new standard, own words stay). */
export function reiheEigenerPrompt(
  block: Pick<FlowBlock, "reihe" | "prompt" | "lichtKi" | "lichtQualitaet">
): string | undefined {
  const reihe = reiheVon(block)
  return reiheFlux2Foto(reihe, lichtWahlVon(block).lichtKi) &&
    block.prompt?.trim() === reiheAlterStandard(reihe)
    ? undefined
    : block.prompt
}

/** What the Vergleich's AI gets before each variant's words: the block's own prompt, else the standard. */
export function reihePromptVon(
  block: Pick<FlowBlock, "reihe" | "prompt" | "lichtKi" | "lichtQualitaet">
): string {
  return (
    reiheEigenerPrompt(block)?.trim() ||
    reihePromptStandard(reiheVon(block), lichtWahlVon(block).lichtKi)
  )
}

export const REIHEN_IDS = [
  "brennweite",
  "einstellung",
  "tiefenschaerfe",
  "position",
] as const
export type ReiheId = (typeof REIHEN_IDS)[number]

export const REIHEN: Record<ReiheId, StudioReihe> = {
  brennweite: BRENNWEITE,
  einstellung: EINSTELLUNG,
  tiefenschaerfe: TIEFENSCHAERFE,
  position: POSITION,
}

/** The block's series – a block taken from the list without one shows the focal lengths. */
export function reiheVon(block: Pick<FlowBlock, "reihe">): StudioReihe {
  return REIHEN[block.reihe ?? "brennweite"] ?? BRENNWEITE
}

/** The block's choices, every one not chosen yet at its default. */
export function wahlVon(
  block: Pick<FlowBlock, "reihe" | "reiheWahl">
): Record<string, string> {
  const reihe = reiheVon(block)
  const wahl: Record<string, string> = {}
  for (const w of reihe.wahl ?? []) {
    const chosen = block.reiheWahl?.[w.id]
    wahl[w.id] = w.werte.some((v) => v.wert === chosen)
      ? (chosen as string)
      : w.standard
  }
  return wahl
}

export function variantenVon(
  block: Pick<FlowBlock, "reihe" | "reiheWahl">
): ReiheVariante[] {
  return reiheVon(block).varianten(wahlVon(block))
}

/** CSS aspect ratio of the series' pictures. */
export function seitenVon(reihe: StudioReihe): string {
  const [w, h] = (reihe.format ?? "4:5").split(":")
  return `${w} / ${h}`
}

/** Krea 2's strength for the block: "Realismus der Figur", capped at the series' kiMax (0: off). */
export function kreaVon(block: Pick<FlowBlock, "reihe" | "realismus">): number {
  const krea = kreaOfRealismus(realismusVon(block))
  const max = reiheVon(block).kiMax
  return max !== undefined ? Math.min(krea, max) : krea
}

/** "Realismus der Figur" of the block: what was set, else where the series starts (kiStart, or the
    slider value of its kiMax, or Krea 2 · 0.3) – so both rows show from the first run. */
export function realismusVon(
  block: Pick<FlowBlock, "reihe" | "realismus">
): number {
  if (block.realismus !== undefined) return block.realismus
  const reihe = reiheVon(block)
  if (reihe.kiStart !== undefined) return reihe.kiStart
  const krea = reihe.kiMax ?? 0.3
  return Math.min(
    1,
    Math.max(0, Math.round(((krea - 0.15) / 0.35) * 100) / 100)
  )
}

/** One series of a Vergleich: the Brennweiten-Studio has two („Kamera wandert“, „Objektiv
    wechselt“), each from its own block and switched on or off there; every other studio has one. */
export type ReiheTeil = {
  /** "reihe" for a studio's only series, otherwise the Vergleich's input ("wandert", "objektiv") */
  teil: string
  /** the Vergleich's input it stands beside, when not `teil` (chained: „wandert“) */
  port?: string
  titel?: string
  untertitel?: string
  /** its block is switched off: shown grey, not rendered */
  aus: boolean
  varianten: ReiheVariante[]
}

const KAMERA_PORTS: KameraModus[] = ["wandert", "objektiv"]
/** the settings blocks linked to a Vergleich: the Brennweiten-Studio's two, the Tiefenschärfe's Blende,
    the Kameraposition's arc */
type Quellen = Partial<Record<KameraModus | "blende" | "bogen", FlowBlock>>

/** The blocks linked to the Vergleich's Kamera inputs – also those switched off. */
export function kameraQuellenVon(
  flow: Pick<Flow, "blocks" | "links">,
  block: Pick<FlowBlock, "id">
): Quellen {
  const quellen: Quellen = {}
  for (const port of [...KAMERA_PORTS, "blende" as const, "bogen" as const]) {
    const link = flow.links.find((l) => l.to === block.id && l.port === port)
    const from = link && flow.blocks.find((b) => b.id === link.from)
    if (from) quellen[port] = from
  }
  return quellen
}

/** The series of a Vergleich, in their order. A Brennweiten-Studio without its two blocks shows
    the classic four (Kamera wandert). */
export function studioTeileVon(
  block: Pick<FlowBlock, "reihe" | "reiheWahl" | "kameraKette">,
  quellen: Quellen = {}
): ReiheTeil[] {
  const reihe = reiheVon(block)
  // Tiefenschärfe-Studio: one picture per point of the Blende block
  if (reihe === TIEFENSCHAERFE && quellen.blende)
    return [
      {
        teil: "reihe",
        aus: !!quellen.blende.off,
        varianten: variantenAusBlenden(blendenVon(quellen.blende)),
      },
    ]
  // Tutorial Kameraposition: one picture per tile of the Kameraposition block
  if (reihe === POSITION && quellen.bogen)
    return [
      {
        teil: "reihe",
        aus: !!quellen.bogen.off,
        varianten: variantenAusBogen(bogenVon(quellen.bogen)),
      },
    ]
  const verbunden = KAMERA_PORTS.filter((p) => quellen[p])
  if (reihe !== BRENNWEITE || !verbunden.length)
    return [{ teil: "reihe", aus: false, varianten: variantenVon(block) }]
  // Brennweiten-Studio chained (Hendrik 20.11.2026): one series, each distance with its own focal length
  if (block.kameraKette && quellen.wandert && quellen.objektiv) {
    const abstaende = punkteVon("wandert", quellen.wandert.kameraPunkte)
    return [
      {
        teil: "kombi",
        port: "wandert",
        titel: KOMBI_TITEL,
        untertitel: "jeder Abstand mit eigener Brennweite",
        aus: !!quellen.wandert.off,
        varianten: kombiVarianten(
          abstaende,
          kombiBrennweiten(abstaende, quellen.objektiv.kameraPunkte)
        ),
      },
    ]
  }
  return verbunden.map((modus) => {
    const quelle = quellen[modus]!
    return {
      teil: modus,
      titel: KAMERA_ARTEN[modus].titel,
      untertitel: KAMERA_ARTEN[modus].untertitel,
      aus: !!quelle.off,
      varianten: brennweitenVarianten(
        modus,
        punkteVon(modus, quelle.kameraPunkte)
      ),
    }
  })
}
