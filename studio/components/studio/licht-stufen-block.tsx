"use client"

/* eslint-disable @next/next/no-img-element -- local results bypass the image proxy */

import { useEffect, useRef, useState } from "react"
import type { CSSProperties, ReactNode } from "react"
import {
  Columns2,
  CornerDownLeft,
  ImageIcon,
  Loader2,
  RefreshCw,
  Rows2,
  Settings,
  SquareSplitHorizontal,
  X,
} from "lucide-react"

import {
  LICHT_FORMATE,
  LICHT_KIS,
  fluxVeredeln,
  LICHT_KI_STANDARD,
  FLUX2_FOTO_PROMPT,
  istFluxKi,
  kiWechselPatch,
  LICHT_QUALITAETEN,
  LICHT_SEITE,
  LICHT_STUFEN,
  LICHT_VERGLEICHE,
  lichtPixel,
  naeheOfTreue,
} from "@/lib/studio/fashion-flow"
import type {
  FlowBlock,
  LichtFormat,
  LichtKi,
  LichtQualitaet,
  LichtVergleich,
  Naehe,
} from "@/lib/studio/fashion-flow"
import { MODELS } from "@/generation/catalog"
import type { SettingField } from "@/generation/catalog/types"
import { cn } from "@/lib/utils"
import { Slider } from "@/components/ui/slider"
import { PromptFeld } from "@/components/studio/prompt-feld"
import { ModellEinstellungen } from "@/components/studio/modell-einstellungen"
import {
  gueltigeWerte,
  kiWertPatch,
  kiWerteVon,
  modellFelder,
} from "@/lib/studio/modell-werte"

/** The name of the AI that made a block's photos (from result.kiKey) – older results did not say
    which FLUX Klein it was. */
export function lichtKiName(kiKey?: string): string {
  try {
    const ki = (JSON.parse(kiKey ?? "") as unknown[])[0]
    if (ki === "flux" || ki === "flux2" || ki === "krea")
      return LICHT_KIS[ki].name
  } catch {
    // an old result
  }
  return "FLUX Klein"
}

/** The words the AI gets for every light stage, before the stage's own light (STUFEN_TEXT in
    fashion-workshop.tsx) – photo words, so the figure looks like a real person. The block can change
    it and set it back. */
export const LICHT_PROMPT =
  "Fotorealistisches Studioporträt einer echten Person, aufgenommen mit einer Vollformatkamera und 85-mm-Objektiv bei Blende 4. Echte Haut mit sichtbaren Poren, feinen Härchen und kleinen natürlichen Unebenheiten, keine glatte Puppenhaut. Echte Haare mit einzelnen Strähnen, echter Stoff mit sichtbarer Webstruktur, klare feuchte Augen mit Glanzlicht. Dunkelgraue Studiowand."

/** The Lichtstufen' standard words for an AI: FLUX.2 Klein its photo words (Runde 6), the others LICHT_PROMPT. */
export function lichtPromptStandard(ki: LichtKi): string {
  return ki === "flux2" ? FLUX2_FOTO_PROMPT : LICHT_PROMPT
}

/** What the AI chosen gets before each stage's light: the own words, else its standard. A FLUX.2 Klein block
    still holding the old standard word for word gets the new one (Runde 6). */
export function lichtPromptVon(
  block: Pick<FlowBlock, "prompt" | "lichtKi">
): string {
  const ki = block.lichtKi ?? LICHT_KI_STANDARD
  return lichtEigenerPrompt(block, ki)?.trim() || lichtPromptStandard(ki)
}

/** The block's own words for the field – undefined when they are only the old standard (FLUX.2 Klein). */
export function lichtEigenerPrompt(
  block: Pick<FlowBlock, "prompt">,
  ki: LichtKi
): string | undefined {
  return ki === "flux2" && block.prompt?.trim() === LICHT_PROMPT
    ? undefined
    : block.prompt
}

/** Blender's orange (Live-Blender, „Blend“, „wie in Blender“). */
export const BLENDER_ORANGE = "#e87d0d"

/** Krea 2 on the Lichtstufen (Professor 20.11.2026: „die Haut wirkt noch gerendert“). Measured against
    the plain image creation with the same Blender picture (Krea 2 Turbo, Vorlage, 16 steps, strength
    0.8: a real woman – but glasses, necklace and pattern gone): on the left the photo stays close to
    Blender (low strength, „genau wie die Vorlage“), on the right Krea paints the person anew as a
    photographed human – pose, framing, clothes and the light's direction stay, the 3D look goes.
    Tests: Tests von Claude, 20.11.2026. */
const KREA_NAH =
  "Fotorealistisches Foto, genau wie die Vorlage: dieselbe Pose, derselbe Bildausschnitt, dieselbe Perspektive und Brennweite, dieselben Formen und Farben."
const KREA_ECHT =
  "Echtes Foto eines echten Menschen, kein 3D-Render, keine Computergrafik, keine Puppe. Dieselbe Person in derselben Pose, derselbe Bildausschnitt, dieselbe Kleidung, dieselben Accessoires und dieselbe Frisur wie in der Vorlage – aber mit echter Haut mit Poren und feinen Härchen, echten Haaren mit einzelnen Strähnen und lebendigen Augen."
/** from this „Realismus“ on, Krea paints the person anew (KREA_ECHT, 16 steps) */
const KREA_ECHT_AB = 0.6

/** „Realismus“ → Krea 2's strength on the Lichtstufen (0: off, the renders as they are). */
export function lichtKreaStaerke(realismus: number): number {
  return realismus < 0.05
    ? 0
    : Math.round((0.15 + 0.55 * realismus) * 100) / 100
}

/** What Krea 2 gets on the Lichtstufen for a „Realismus“: strength, steps and the words before
    the block's prompt (then each stage's light). Towards „fotorealistisch“ (echt) Krea paints the
    person anew – from a dark stage it would invent another one (test 20.11.2026: stage 1 at 0.7 had
    a jacket instead of the top, no glasses). So there Krea makes ONE photo from the brightest stage
    (einFoto) and every stage gets its light from Blender on it, only as the light's broad course
    („weich“ in the bridge's licht-uebertragen – the render's edges would bring back glasses' glare,
    necklace and earring as ghosts). The four pictures then really differ only in the light. */
export function lichtKrea(realismus: number) {
  const echt = realismus >= KREA_ECHT_AB
  return {
    staerke: lichtKreaStaerke(realismus),
    schritte: echt ? 16 : 8,
    basis: echt ? KREA_ECHT : KREA_NAH,
    weich: echt,
    einFoto: echt,
  }
}

/** The picture's shape on the Lichtstufen, as Blender renders it: an own size (gear in the Format
    row) or an own shape at the resolution, else format and megapixels. */
export function lichtFormat(block: FlowBlock) {
  const verhaeltnis = block.lichtGroesse ? undefined : block.lichtVerhaeltnis
  const groesse =
    block.lichtGroesse ??
    (verhaeltnis ? lichtPixel(verhaeltnis, block.lichtMp ?? 1) : undefined)
  const format = groesse
    ? `${groesse[0]}:${groesse[1]}`
    : (block.lichtFormat ?? "4:5")
  const mp = groesse
    ? Math.round((groesse[0] * groesse[1]) / 10_000) / 100
    : (block.lichtMp ?? 1)
  return { groesse, format, mp }
}

/** The pictures' shape for CSS (aspect-ratio, „4 / 5“): the AI photos and the empty places stand in
    the format set in the block (Hendrik 26.11.2026, Runde 5 Punkt 17). */
export function lichtSeite(block: FlowBlock): string {
  const [b, h] = lichtFormat(block).format.split(":")
  return Number(b) > 0 && Number(h) > 0 ? `${b} / ${h}` : "4 / 5"
}

/** The catalog model behind the Lichtstufen' AI (Hendrik 22.11.2026: all its settings under each
    other): FLUX 3 Klein and FLUX.2 Klein run as „3D-Ansicht veredeln“, Krea 2 Turbo as itself. What
    the block sets itself (format, resolution, Realismus, the light from Blender) is left out; the
    steps start at those of „Qualität“ (FLUX.2 Klein is distilled: few steps). */
export function lichtModell(block: FlowBlock) {
  const ki = block.lichtKi ?? LICHT_KI_STANDARD
  return kiModell(
    ki,
    block.lichtQualitaet ?? "normal",
    lichtKrea(block.realismus ?? 0).schritte
  )
}

/** The catalog model behind one of the studios' AIs (Lichtstufen and Vergleich, Hendrik 22.11.2026):
    FLUX 3 Klein and FLUX.2 Klein as „3D-Ansicht veredeln“, Krea 2 Turbo as itself – without what the
    block sets itself. `kreaSchritte`: the steps Krea 2 runs with when nothing is set (none: the
    model's own standard). */
export function kiModell(
  ki: LichtKi,
  qualitaet: LichtQualitaet,
  kreaSchritte?: number
) {
  const krea = ki === "krea"
  const model = MODELS.find(
    (m) => m.id === (krea ? "local-krea-2" : "local-tool-veredeln")
  )
  // FLUX 3 Klein keeps its 8 … 24 steps on the card (the catalog's „veredeln“ allows 2 … 24 for
  // FLUX.2 Klein since Runde 5d)
  const felder: Record<string, SettingField> =
    ki === "flux2"
      ? { steps: { type: "range", min: 2, max: 12, default: 4, step: 1 } }
      : ki === "flux"
        ? { steps: { type: "range", min: 8, max: 24, default: 16, step: 2 } }
        : {}
  const ausser = krea
    ? ["aspectRatio", "resolution", "strength"]
    : ["aspectRatio", "resolution", "naehe", "licht"]
  const steps = krea
    ? kreaSchritte
    : ki === "flux2"
      ? fluxVeredeln(ki, qualitaet).steps
      : LICHT_QUALITAETEN[qualitaet].schritte
  const standard: Record<string, number> =
    steps === undefined ? {} : { steps }
  return { ki, model, felder, ausser, standard, titel: LICHT_KIS[ki].name }
}

/** The Lichtstufen' AI settings changed by hand – only those its model has (lichtModell). */
export function lichtKiWerte(block: FlowBlock) {
  const { ki, model, felder, ausser } = lichtModell(block)
  return gueltigeWerte(
    modellFelder(model, felder, ausser),
    kiWerteVon(block, ki)
  )
}

/** Lichtstudio Runde 6 (Hendrik 26.11.2026): Blender is the photo studio, the AI the model. With FLUX the
    realism slider picks one of three ways (comfy-bruecke.py LICHT_VERFAHREN): „s1“ (wie in Blender) keeps the
    figure and adds photo textures, „s2“ (fotorealistisch) makes a real human that still resembles it, „s3“
    (neuer Mensch) first makes ONE photo model, then every light stage from a Clay render (light, pose,
    framing) plus that photo model („multiref“) – the same person in all four stages. Krea keeps its way.
    `false` = the way before Runde 6 (fallback: nothing else to change). */
export const LICHT_VERFAHREN_AN = true
export type LichtVerfahren = "bisher" | "s1" | "s2" | "s3"

/** the way for a „Realismus“ (FLUX only): the slider's thirds – 0 … 0.3 · 0.3 … 0.6 · 0.6 … 1 */
export function lichtVerfahren(realismus: number): LichtVerfahren {
  if (!LICHT_VERFAHREN_AN) return "bisher"
  return realismus < 0.3 ? "s1" : realismus < 0.6 ? "s2" : "s3"
}

/** how close FLUX starts to the render for a „Realismus“: s1 very close, s2 close → loose, s3 from
    pure noise (the bridge forces it); the old way keeps naeheOfRealismus */
export function lichtNaehe(realismus: number): Naehe {
  const v = lichtVerfahren(realismus)
  if (v === "bisher") return naeheOfRealismus(realismus) ?? "nah"
  return v === "s1" ? "sehr nah" : v === "s2" ? (realismus < 0.45 ? "nah" : "locker") : "frei"
}

/** Which AI made the photos, and how – photos made otherwise are not carried on. The Lichtstufen run
    (fashion-workshop.tsx) stores it as result.kiKey. */
export function lichtKiKey(block: FlowBlock): string {
  const ki = block.lichtKi ?? LICHT_KI_STANDARD
  const realismus = block.realismus ?? 0
  const qualitaet = LICHT_QUALITAETEN[block.lichtQualitaet ?? "normal"]
  const werte = lichtKiWerte(block)
  return JSON.stringify([
    ki,
    qualitaet.schritte,
    // FLUX.2 Klein's standard changed in Runde 6: its photos made with the old one want „Neu rendern“
    lichtEigenerPrompt(block, ki) ??
      (ki === "flux2" ? FLUX2_FOTO_PROMPT : ""),
    istFluxKi(ki)
      ? LICHT_VERFAHREN_AN
        ? [lichtNaehe(realismus), lichtVerfahren(realismus)]
        : (naeheOfRealismus(realismus) ?? "nah")
      : [lichtKreaStaerke(realismus), lichtKrea(realismus).schritte],
    // settings changed by hand (older keys have none – they stay the same)
    ...(Object.keys(werte).length ? [werte] : []),
  ])
}

/** „Neu rendern“: the AI settings (model, Realismus, quality, format, resolution, prompt) are no
    longer those the pictures were made with. */
export function lichtNeuNoetig(block: FlowBlock): boolean {
  const r = block.result
  if (block.status === "running" || !r?.bilder?.length || !r.modellKey)
    return false
  const krea = lichtKreaStaerke(block.realismus ?? 0)
  if ((r.krea ?? 0) !== krea) return true
  if (krea > 0 && r.kiKey !== lichtKiKey(block)) return true
  const { format, mp } = lichtFormat(block)
  const qualitaet = LICHT_QUALITAETEN[block.lichtQualitaet ?? "normal"]
  try {
    const gemacht = (JSON.parse(r.modellKey) as unknown[]).at(-1)
    return (
      JSON.stringify(gemacht) !==
      JSON.stringify([format, mp, qualitaet.blender])
    )
  } catch {
    return false
  }
}

/** „Neu rendern“: what the new photos were made with – the bridge writes it beside them
    („Neu gerendert 2/Einstellungen.txt“). */
export function lichtNotiz(block: FlowBlock): string {
  const realismus = block.realismus ?? 0
  const ki = block.lichtKi ?? LICHT_KI_STANDARD
  const { format, mp } = lichtFormat(block)
  const krea = lichtKrea(realismus)
  return [
    `KI: ${realismus < 0.05 ? "keine (wie in Blender)" : LICHT_KIS[ki].name}`,
    `Realismus: ${Math.round(realismus * 100)} %` +
      (realismus >= 0.05 && ki === "krea"
        ? ` (Stärke ${krea.staerke}, ${krea.schritte} Schritte)`
        : realismus >= 0.05
          ? LICHT_VERFAHREN_AN && ki !== "krea"
            ? ` (Verfahren ${lichtVerfahren(realismus)}, Nähe „${lichtNaehe(realismus)}“)`
            : ` (Nähe „${naeheOfRealismus(realismus)}“)`
          : ""),
    `Qualität: ${LICHT_QUALITAETEN[block.lichtQualitaet ?? "normal"].label}`,
    `Format: ${format}, ${mp} MP`,
    ...Object.entries(lichtKiWerte(block)).map(
      ([key, wert]) => `Eingestellt: ${key} = ${String(wert)}`
    ),
    `Zufallswert (Seed): ${block.seed ?? "–"}`,
    "",
    "Prompt:",
    lichtPromptVon(block),
  ].join("\n")
}

/** In the Lichtstufen' header, right of the name: the AI for the photos as a segmented switch –
    both names in one rounded box, a green pill slides under the chosen one (black text on it), the
    other stays readable (Professor 20.11.2026, Hendrik 21.11.2026: „wirkt wie Ein- und Ausschalter“). */
export function LichtKiSchalter({
  block,
  ki: gewaehlt,
  breit,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  /** the AI shown as chosen when the block has none (Vergleich: the series' kiVorgabe) */
  ki?: LichtKi
  /** Hendrik 22.11.2026: in the middle of the header, as wide as the room between view and bin */
  breit?: boolean
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const ki = gewaehlt ?? block.lichtKi ?? LICHT_KI_STANDARD
  const wahl: [LichtKi, string][] = [
    ["flux2", "FLUX.2 Klein"],
    ["flux", "FLUX 3 Klein"],
    ["krea", "Krea 2"],
  ]
  const stelle = Math.max(
    0,
    wahl.findIndex(([k]) => k === ki)
  )
  return (
    // the header moves the block: the switch only switches
    <div
      role="radiogroup"
      aria-label="KI für die Fotos"
      className={cn(
        "relative z-10 grid grid-cols-3 rounded-lg border border-white/15 bg-white/[0.06] p-0.5",
        breit ? "w-full max-w-[480px] min-w-0" : "shrink-0",
        disabled && "opacity-50"
      )}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <span
        aria-hidden
        className={cn(
          "absolute inset-y-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-md bg-primary shadow transition-transform duration-300 ease-out"
        )}
        style={{ transform: `translateX(${stelle * 100}%)` }}
      />
      {wahl.map(([k, text]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={ki === k}
          disabled={disabled}
          onClick={() =>
            k !== ki && onPatch({ lichtKi: k, ...kiWechselPatch(block, ki, k) })
          }
          title={`${LICHT_KIS[k].name} macht die Fotos`}
          className={cn(
            "relative font-bold whitespace-nowrap transition-colors duration-300",
            breit ? "h-6 min-w-0 truncate px-1.5 text-[12.5px]" : "h-5 px-2.5 text-[11px]",
            ki === k
              ? "text-black"
              : "text-q-text-secondary hover:text-foreground"
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/** Beside „Fertig“ at the bottom of the block, only once an AI setting changed (Hendrik 26.11.2026,
    Runde 5 Punkt 20 – before: top left in the header): renders ONLY the AI photos anew – Blender's
    pictures are used again. A dark tile with green writing and a green circling arrow; „Fertig“ and
    it share the bar, meeting in the middle. In every studio with an AI stage (Lichtstudio, Vergleich). */
export function NeuRendern({
  disabled,
  onRun,
  title,
}: {
  disabled: boolean
  onRun: () => void
  title?: string
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onRun}
      title={
        title ??
        "Die KI-Einstellungen sind geändert: nur die KI-Fotos neu rechnen – die Bilder aus Blender bleiben."
      }
      className="flex h-full flex-1 items-center justify-center gap-1.5 border-t border-l border-white/10 bg-zinc-900 text-sm font-bold text-primary transition-colors hover:bg-zinc-800 disabled:opacity-50"
    >
      <RefreshCw className="size-3.5" strokeWidth={2.75} />
      Neu rendern
    </button>
  )
}

const LEISTE =
  "flex min-w-0 flex-1 items-center gap-0.5 rounded-lg border border-white/10 bg-black/20 p-0.5"
/** Hendrik 22.11.2026 (Runde 3): the rows' names bigger and bolder, still on one line – the bars
    get narrower for it (ModellEinstellungen likewise) */
const LABEL =
  "w-[5.25rem] shrink-0 truncate text-[13px] leading-tight font-semibold text-zinc-200"

/** A row of buttons, one of them chosen – for Qualität and Auflösung (also the AI Studio's KI-Bild,
    Runde 5c W2: LeistenWahl). */
export { Wahl as LeistenWahl }
function Wahl<T extends string | number>({
  label,
  werte,
  wert,
  disabled,
  title,
  ende,
  onWahl,
}: {
  label: string
  werte: { wert: T; text: string }[]
  wert: T | undefined
  disabled?: boolean
  title?: string
  /** something at the right end of the bar (the gear of the Format row) */
  ende?: ReactNode
  onWahl: (wert: T) => void
}) {
  return (
    <div className="flex items-center gap-2" title={title}>
      <span className={LABEL}>{label}</span>
      <div className={LEISTE}>
        <div
          role="radiogroup"
          aria-label={label}
          className="grid min-w-0 flex-1 auto-cols-[minmax(0,1fr)] grid-flow-col gap-0.5"
        >
          {werte.map((w) => (
            <button
              key={String(w.wert)}
              type="button"
              role="radio"
              aria-checked={w.wert === wert}
              disabled={disabled}
              onClick={() => onWahl(w.wert)}
              className={cn(
                "min-w-0 truncate rounded-md px-0.5 py-0.5 text-[12.5px] whitespace-nowrap transition-colors disabled:opacity-50",
                w.wert === wert
                  ? "bg-primary/20 font-bold text-foreground"
                  : "font-medium text-zinc-300 hover:text-foreground"
              )}
            >
              {w.text}
            </button>
          ))}
        </div>
        {ende}
      </div>
    </div>
  )
}

/** "Realismus der Figur" → how close FLUX 3 Klein stays to the render: further left it keeps more
    of the 3D look ("sehr nah"), further right it paints more freely ("locker"). Off below 0.05. */
export function naeheOfRealismus(realismus: number): Naehe | undefined {
  return realismus < 0.05 ? undefined : naeheOfTreue(realismus * 0.75)
}

/** What is wrong with an own size, or null when it fits Blender and (with Realismus) the AI. */
function groesseFehler(
  breite: number,
  hoehe: number,
  ki: LichtKi,
  mitKi: boolean
): string | null {
  if (!Number.isInteger(breite) || !Number.isInteger(hoehe))
    return "Bitte ganze Zahlen eintragen."
  if (
    Math.min(breite, hoehe) < LICHT_SEITE.min ||
    Math.max(breite, hoehe) > LICHT_SEITE.max
  )
    return `Jede Seite ${LICHT_SEITE.min} bis ${LICHT_SEITE.max} Pixel (Blender).`
  const mp = (breite * hoehe) / 1_000_000
  const grenze = LICHT_KIS[ki]
  if (mp > grenze.maxMp)
    return `Höchstens ${grenze.maxMp} Megapixel – das sind ${mp.toFixed(2).replace(".", ",")}.`
  if (mitKi && mp < grenze.minMp)
    return `${grenze.name} braucht mindestens ${String(grenze.minMp).replace(".", ",")} Megapixel.`
  return null
}

/** What is wrong with an own shape at this resolution, or null. */
function verhaeltnisFehler(
  breite: number,
  hoehe: number,
  mp: number,
  ki: LichtKi,
  mitKi: boolean
): string | null {
  if (
    !Number.isInteger(breite) ||
    !Number.isInteger(hoehe) ||
    breite < 1 ||
    hoehe < 1
  )
    return "Bitte ganze Zahlen eintragen, z. B. 3 und 4."
  if (breite > 100 || hoehe > 100) return "Höchstens 100 – z. B. 21 × 9."
  if (Math.max(breite / hoehe, hoehe / breite) > 4)
    return "Höchstens 4-mal so breit wie hoch (oder umgekehrt)."
  const [b, h] = lichtPixel([breite, hoehe], mp)
  return groesseFehler(b, h, ki, mitKi)
}

const ARTEN = { pixel: "Pixel", verhaeltnis: "Verhältnis" } as const
type Art = keyof typeof ARTEN

/** Format: the fixed shapes, and behind the gear an own one – in pixels, or as a shape (3 × 4) at
    the chosen resolution. The gear opens it (then an X closes it again and drops it); a green arrow
    takes the numbers over. */
export function FormatZeile({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const eigene = block.lichtGroesse ?? block.lichtVerhaeltnis
  const [offen, setOffen] = useState(!!eigene)
  const [art, setArt] = useState<Art>(
    !block.lichtGroesse && block.lichtVerhaeltnis ? "verhaeltnis" : "pixel"
  )
  const [breite, setBreite] = useState(eigene ? String(eigene[0]) : "")
  const [hoehe, setHoehe] = useState(eigene ? String(eigene[1]) : "")
  const [uebernommen, setUebernommen] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const ki = block.lichtKi ?? LICHT_KI_STANDARD
  const mitKi = (block.realismus ?? 0) >= 0.05
  const mp = block.lichtMp ?? 1
  const b = Number(breite)
  const h = Number(hoehe)
  const ausgefuellt = breite !== "" && hoehe !== ""
  const fehler = !ausgefuellt
    ? null
    : art === "pixel"
      ? groesseFehler(b, h, ki, mitKi)
      : verhaeltnisFehler(b, h, mp, ki, mitKi)
  const gilt = art === "pixel" ? block.lichtGroesse : block.lichtVerhaeltnis
  const neu =
    ausgefuellt && !fehler && (!gilt || gilt[0] !== b || gilt[1] !== h)

  const uebernehmen = () => {
    if (!neu) return
    onPatch(
      art === "pixel"
        ? { lichtGroesse: [b, h], lichtVerhaeltnis: undefined }
        : { lichtVerhaeltnis: [b, h], lichtGroesse: undefined }
    )
    setUebernommen(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setUebernommen(false), 1400)
  }
  const schliessen = () => {
    setOffen(false)
    setBreite("")
    setHoehe("")
    setUebernommen(false)
    // back to the shape chosen last (it stays stored in lichtFormat)
    if (eigene)
      onPatch({ lichtGroesse: undefined, lichtVerhaeltnis: undefined })
  }
  const knopf =
    "flex size-5 shrink-0 items-center justify-center rounded-md text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground disabled:opacity-40"

  if (!offen)
    return (
      <Wahl<LichtFormat>
        label="Format"
        werte={LICHT_FORMATE.map((f) => ({ wert: f, text: f }))}
        wert={block.lichtFormat ?? "4:5"}
        disabled={disabled}
        title="Seitenverhältnis der Bilder – gilt für Blender und die KI. Das Zahnrad rechts: ein eigenes Format, in Pixeln oder als Verhältnis."
        onWahl={(lichtFormat) => onPatch({ lichtFormat })}
        ende={
          <button
            type="button"
            disabled={disabled}
            onClick={() => setOffen(true)}
            title="Eigenes Format eintragen – in Pixeln oder als Verhältnis"
            aria-label="Eigenes Format eintragen"
            className={knopf}
          >
            <Settings className="size-3" />
          </button>
        }
      />
    )

  // the numbers stand right in the bar, white, glowing while typed into
  const feld =
    "w-14 min-w-0 bg-transparent py-px text-[12px] font-semibold text-white tabular-nums outline-none [appearance:textfield] placeholder:font-normal placeholder:text-white/30 focus:[text-shadow:0_0_8px_rgba(255,255,255,0.75)] disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none"
  const einheit = art === "pixel" ? "px" : ""
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-2">
        {/* left: pixels or shape – a switch as high as the bar, darker; the two side by side
            (Hendrik 26.11.2026) */}
        <div
          role="radiogroup"
          aria-label="Eigenes Format in"
          className="relative grid w-[8.5rem] shrink-0 grid-cols-2 self-stretch overflow-hidden rounded-lg border border-white/10 bg-black/50 p-0.5"
        >
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-white/15 transition-transform duration-300 ease-out",
              art === "verhaeltnis" ? "translate-x-full" : "translate-x-0"
            )}
          />
          {(Object.keys(ARTEN) as Art[]).map((a) => (
            <button
              key={a}
              type="button"
              role="radio"
              aria-checked={art === a}
              disabled={disabled}
              onClick={() => {
                if (a === art) return
                setArt(a)
                setBreite("")
                setHoehe("")
              }}
              className={cn(
                "relative py-1 text-[11px] leading-none transition-colors",
                art === a
                  ? "font-semibold text-foreground"
                  : "text-q-text-secondary hover:text-foreground"
              )}
            >
              {ARTEN[a]}
            </button>
          ))}
        </div>
        <div className={cn(LEISTE, "relative")}>
          <div
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 self-stretch transition-opacity duration-300",
              uebernommen && "opacity-0"
            )}
          >
            {/* the whole half around a number is the field (Hendrik 26.11.2026): a click anywhere
                there puts the cursor into it */}
            <label className="flex flex-1 cursor-text items-center justify-end self-stretch">
            <input
              type="number"
              inputMode="numeric"
              value={breite}
              disabled={disabled}
              placeholder={art === "pixel" ? "Breite" : "3"}
              aria-label={
                art === "pixel" ? "Breite in Pixeln" : "Verhältnis: Breite"
              }
              onChange={(event) => setBreite(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && uebernehmen()}
              className={cn(feld, "text-right")}
            />
            </label>
            <X
              className="size-3 shrink-0 text-white"
              strokeWidth={3}
              aria-hidden
            />
            <label className="flex flex-1 cursor-text items-center justify-start gap-1.5 self-stretch">
            <input
              type="number"
              inputMode="numeric"
              value={hoehe}
              disabled={disabled}
              placeholder={art === "pixel" ? "Höhe" : "4"}
              aria-label={
                art === "pixel" ? "Höhe in Pixeln" : "Verhältnis: Höhe"
              }
              onChange={(event) => setHoehe(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && uebernehmen()}
              className={cn(feld, "text-left")}
            />
            {einheit ? (
              <span className="text-[10px] text-q-text-tertiary">
                {einheit}
              </span>
            ) : null}
            </label>
          </div>
          <span
            aria-live="polite"
            className={cn(
              "pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-emerald-400 transition-opacity duration-300",
              uebernommen ? "opacity-100" : "opacity-0"
            )}
          >
            {uebernommen ? "übernommen" : ""}
          </span>
          {/* the green arrow slides in once the numbers fit and are new */}
          <button
            type="button"
            disabled={disabled || !neu}
            onClick={uebernehmen}
            title="Übernehmen"
            aria-label="Eigenes Format übernehmen"
            tabIndex={neu ? 0 : -1}
            className={cn(
              "flex h-5 shrink-0 items-center justify-center overflow-hidden rounded-md text-emerald-400 transition-all duration-300 hover:bg-emerald-400/15",
              neu ? "w-5 opacity-100" : "pointer-events-none w-0 opacity-0"
            )}
          >
            <CornerDownLeft className="size-3 shrink-0" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={schliessen}
            title="Schließen – das eigene Format gilt dann nicht mehr"
            aria-label="Eigenes Format schließen"
            className={knopf}
          >
            <X className="size-3" />
          </button>
        </div>
      </div>
      {fehler ? (
        <span className="pl-[9rem] text-[10px] leading-tight text-red-400">
          {fehler}
        </span>
      ) : block.lichtGroesse ? (
        <span className="pl-[9rem] text-[10px] leading-tight text-q-text-tertiary">
          Gilt: {block.lichtGroesse[0]} × {block.lichtGroesse[1]} px (
          {((block.lichtGroesse[0] * block.lichtGroesse[1]) / 1_000_000)
            .toFixed(2)
            .replace(".", ",")}{" "}
          MP)
        </span>
      ) : block.lichtVerhaeltnis ? (
        <span className="pl-[9rem] text-[10px] leading-tight text-q-text-tertiary">
          Gilt: {block.lichtVerhaeltnis[0]} : {block.lichtVerhaeltnis[1]} bei{" "}
          {mp} MP → {lichtPixel(block.lichtVerhaeltnis, mp).join(" × ")} px
        </span>
      ) : null}
    </div>
  )
}

/** Realismus-Regler (Hendrik 22.11.2026, Runde 4, Punkt 13): three areas on the bar – „wie in Blender“
    on the left, „fotorealistisch“ in the MIDDLE, „neuer Mensch“ on the right (from KREA_ECHT_AB on Krea
    paints the person anew). The stored `realismus` (0 … 1) keeps its meaning: only where the slider
    stands for it changes – 0 … 0.6 fill the left two thirds, 0.6 … 1 the right third. So saved flows
    give the same pictures and finished pictures' keys (kiKey) stay valid. */
const NEU_AB = KREA_ECHT_AB
const DRITTEL = 1 / 3

/** where the slider stands (0 … 1) for a stored „Realismus“ */
export function realismusStelle(realismus: number): number {
  const r = Math.min(1, Math.max(0, realismus))
  return r <= NEU_AB
    ? (r / NEU_AB) * 2 * DRITTEL
    : 2 * DRITTEL + ((r - NEU_AB) / (1 - NEU_AB)) * DRITTEL
}

/** the „Realismus“ stored for a place of the slider (two decimals, as before) */
export function stelleRealismus(stelle: number): number {
  const p = Math.min(1, Math.max(0, stelle))
  const r =
    p <= 2 * DRITTEL
      ? (p / (2 * DRITTEL)) * NEU_AB
      : NEU_AB + ((p - 2 * DRITTEL) / DRITTEL) * (1 - NEU_AB)
  return Math.round(r * 100) / 100
}

/** „neuer Mensch“: purple, the third area */
export const NEU_LILA = "#a855f7"

const glatt = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

/** how far the slider is into the green and into the purple area (0 … 1, soft at the borders) */
function bereicheVon(stelle: number) {
  const breite = 0.14
  return {
    gruen: glatt((stelle - (DRITTEL - breite / 2)) / breite),
    lila: glatt((stelle - (2 * DRITTEL - breite / 2)) / breite),
  }
}

/** the bar's colour for a place: orange (Blender) → green (fotorealistisch) → purple (neuer Mensch) */
export function realismusFarbe(stelle: number): string {
  const { gruen, lila } = bereicheVon(stelle)
  return `color-mix(in oklab, color-mix(in oklab, ${BLENDER_ORANGE}, var(--color-primary) ${Math.round(gruen * 100)}%), ${NEU_LILA} ${Math.round(lila * 100)}%)`
}

/** a word under the slider: in its colour while the slider is in its area, else grey */
function leuchten(anteil: number, farbe: string): CSSProperties {
  return {
    color: `color-mix(in oklab, ${farbe} ${Math.round(anteil * 100)}%, var(--color-zinc-500))`,
    textShadow:
      anteil > 0.15
        ? `0 0 ${Math.round(anteil * 8)}px color-mix(in oklab, ${farbe} ${Math.round(anteil * 55)}%, transparent)`
        : undefined,
  }
}

/** The bar of „Realismus der Figur“ – Lichtstufen and Vergleich (studio-reihe-block.tsx) share it:
    three faint areas with a thin gap between them, the filled part and the knob in the colour of
    where it stands, under it „wie in Blender“, „fotorealistisch“ and „neuer Mensch“. */
export function RealismusLeiste({
  realismus,
  bis,
  bisText,
  disabled,
  onChange,
}: {
  realismus: number
  /** the highest „Realismus“ that still changes something (a Vergleich with Krea 2 stops at its
      series' kiMax): the slider goes only so far, the rest of the bar is shaded */
  bis?: number
  /** why it stops there (shown on the shaded part) */
  bisText?: string
  disabled: boolean
  onChange: (realismus: number) => void
}) {
  const grenze = bis === undefined ? 1 : Math.min(1, Math.max(0, bis))
  const ende = realismusStelle(grenze)
  const stelle = realismusStelle(Math.min(realismus, grenze))
  const { gruen, lila } = bereicheVon(stelle)
  const farbe = realismusFarbe(stelle)
  const zonen = `linear-gradient(90deg, color-mix(in oklab, ${BLENDER_ORANGE} 24%, transparent) 0 33.33%, color-mix(in oklab, var(--color-primary) 20%, transparent) 33.33% 66.67%, color-mix(in oklab, ${NEU_LILA} 28%, transparent) 66.67% 100%)`
  return (
    <>
      <div
        className="relative"
        style={{ "--regler": farbe, "--zonen": zonen } as CSSProperties}
      >
        <Slider
          aria-label="Realismus der Figur"
          min={0}
          max={1}
          step={0.01}
          disabled={disabled}
          value={[Math.round(stelle * 1000) / 1000]}
          onValueChange={(next) =>
            onChange(
              Math.min(
                grenze,
                stelleRealismus(Array.isArray(next) ? next[0] : next)
              )
            )
          }
          className="cursor-pointer [&_[data-slot=slider-range]]:[background:var(--regler)] [&_[data-slot=slider-thumb]]:z-10 [&_[data-slot=slider-thumb]]:size-4! [&_[data-slot=slider-thumb]]:[border-color:var(--regler)] [&_[data-slot=slider-thumb]]:border-2 [&_[data-slot=slider-track]]:h-2! [&_[data-slot=slider-track]]:[background:var(--zonen)] [&>div]:py-3"
        />
        {/* the borders of the three areas: a thin gap in the bar */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-1/2 h-2 -translate-y-1/2"
        >
          {[DRITTEL, 2 * DRITTEL].map((x) => (
            <span
              key={x}
              className="absolute inset-y-0 w-[3px] -translate-x-1/2 bg-zinc-950"
              style={{ left: `${x * 100}%` }}
            />
          ))}
          {ende < 0.995 ? (
            // beyond what the series allows: shaded, striped
            <span
              className="absolute inset-y-0 right-0 rounded-r-full bg-[repeating-linear-gradient(135deg,rgba(9,9,11,0.82)_0_4px,rgba(9,9,11,0.55)_4px_8px)]"
              style={{ left: `${ende * 100}%` }}
              title={bisText}
            />
          ) : null}
        </span>
      </div>
      <span className="-mt-1.5 grid grid-cols-3 text-[12px] leading-none font-semibold transition-colors">
        <span className="text-left" style={leuchten(1 - gruen, BLENDER_ORANGE)}>
          wie in Blender
        </span>
        <span
          className="text-center"
          style={leuchten(gruen * (1 - lila), "var(--color-primary)")}
        >
          fotorealistisch
        </span>
        <span className="text-right" style={leuchten(lila, NEU_LILA)}>
          neuer Mensch
        </span>
      </span>
    </>
  )
}

/** "Realismus der Figur", right under the pictures (RealismusLeiste: three areas, Hendrik 22.11.2026,
    Runde 4). The AI is chosen in the header (LichtKiSchalter). */
export function RealismusRegler({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const realismus = block.realismus ?? 0
  const ki = block.lichtKi ?? LICHT_KI_STANDARD
  const naehe = naeheOfRealismus(realismus)
  return (
    <div
      className="flex flex-col"
      title={
        ki === "krea"
          ? `Links („wie in Blender“) bleibt die Figur nah an Blender – ganz links genau wie in Blender. In der Mitte („fotorealistisch“) macht Krea 2 aus jedem der vier Bilder ein Foto, nah an Blender. Rechts („neuer Mensch“) malt Krea die Person neu als echten, fotografierten Menschen – Pose, Bildausschnitt, Kleidung und Lichtrichtung bleiben – und zwar EIN Foto aus der hellsten Stufe; jede Stufe bekommt ihr Licht aus Blender darauf, so unterscheiden sich die Bilder wirklich nur im Licht.${realismus >= 0.05 ? ` Jetzt: Stärke ${lichtKrea(realismus).staerke}.` : ""}`
          : `Ganz links bleibt die Figur genau wie in Blender. Zur Mitte („fotorealistisch“) macht ${LICHT_KIS[ki].name} aus jedem der vier Bilder ein Foto – echte Haut, Haare und Stoff –, alle mit demselben Zufallswert. Danach kommt das Licht der Stufe aus Blender zurück auf das Foto, damit sich die Bilder wirklich nur im Licht unterscheiden. ${
              LICHT_VERFAHREN_AN
                ? "Rechts („neuer Mensch“) nimmt Blender nur noch Licht, Pose und Bildausschnitt: erst entsteht EIN echter Mensch, dann wird er unter jedem der vier Lichter fotografiert – Blender liefert dazu ein Ton-Bild (Clay) jeder Stufe."
                : "Rechts („neuer Mensch“) = freier gemalt, weicht aber mehr von der Figur ab."
            }${naehe ? ` Jetzt: ${{ s1: "wie in Blender", s2: "fotorealistisch", s3: "neuer Mensch", bisher: `Nähe „${naehe}“` }[lichtVerfahren(realismus)]}.` : ""}`
      }
    >
      <RealismusLeiste
        realismus={realismus}
        disabled={disabled}
        onChange={(realismus) => onPatch({ realismus })}
      />
    </div>
  )
}

/** Qualität, Format (with the gear for an own size) and Auflösung – shared with other comparison
    blocks (Tutorial Kameraposition), so they change along with the Lichtstufen. Fields: lichtQualitaet,
    lichtFormat, lichtGroesse, lichtMp (and lichtKi / realismus for the size limits). */
export function KiEinstellungen({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  return (
    <>
      <Wahl<LichtQualitaet>
        label="Qualität"
        werte={(Object.keys(LICHT_QUALITAETEN) as LichtQualitaet[]).map(
          (q) => ({ wert: q, text: LICHT_QUALITAETEN[q].label })
        )}
        wert={block.lichtQualitaet ?? "normal"}
        disabled={disabled}
        title="Entwurf und Normal: Blender mit EEVEE (schnell), Fein: Blender mit Cycles (echte Lichtberechnung, dauert länger). FLUX 3 Klein rechnet dazu 8, 16 oder 24 Schritte."
        onWahl={(lichtQualitaet) => onPatch({ lichtQualitaet })}
      />
      <FormatZeile block={block} disabled={disabled} onPatch={onPatch} />
      <Wahl<1 | 2>
        label="Auflösung"
        werte={[
          { wert: 1, text: "1 MP" },
          { wert: 2, text: "2 MP" },
        ]}
        wert={block.lichtGroesse ? undefined : (block.lichtMp ?? 1)}
        disabled={disabled || !!block.lichtGroesse}
        title={
          block.lichtGroesse
            ? "Die eigene Größe im Format gilt – sie legt auch die Auflösung fest."
            : "Größe der Bilder in Megapixeln – gilt für Blender und die KI. 2 MP dauert etwa doppelt so lange."
        }
        onWahl={(lichtMp) => onPatch({ lichtMp })}
      />
    </>
  )
}

/**
 * Baustein „Lichtstufen“ (Ablauf „Licht-Studio“): always a portrait (head and shoulders), and how
 * real the figure becomes: on the left the Blender picture stays as it is, further right the chosen
 * AI makes a photo of each light stage and the light of the stage is put back on it.
 */
export function LightStagesEditor({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const lm = lichtModell(block)
  const mitKi = (block.realismus ?? 0) >= 0.05
  return (
    <div className="flex flex-col gap-2">
      <RealismusRegler block={block} disabled={disabled} onPatch={onPatch} />
      <KiEinstellungen block={block} disabled={disabled} onPatch={onPatch} />
      {/* Hendrik 22.11.2026: everything the chosen AI can, under each other */}
      <div className={cn("transition-opacity", !mitKi && "opacity-50")}>
        <ModellEinstellungen
          titel={lm.titel}
          model={lm.model}
          felder={lm.felder}
          ausser={lm.ausser}
          standard={lm.standard}
          werte={kiWerteVon(block, lm.ki)}
          hinweis={
            mitKi
              ? "Format, Auflösung und Realismus stehen oben; das Licht kommt aus Blender."
              : "Gilt erst mit „Realismus der Figur“ – ganz links bleibt das Blender-Bild."
          }
          disabled={disabled}
          onChange={(key, wert) => onPatch(kiWertPatch(block, lm.ki, key, wert))}
          onZuruecksetzen={() => {
            const alle = { ...block.kiWerte }
            delete alle[lm.ki]
            onPatch({
              kiWerte: Object.keys(alle).length ? alle : undefined,
            })
          }}
        />
      </div>
      <PromptFeld
        value={lichtEigenerPrompt(block, block.lichtKi ?? LICHT_KI_STANDARD)}
        onChange={(prompt) => onPatch({ prompt })}
        hilfe="lichtstufen"
        standard={lichtPromptStandard(block.lichtKi ?? LICHT_KI_STANDARD)}
        placeholder="z. B. „Natürliches Porträtfoto, 85 mm, echte Haut mit Poren, warmgraue Studiowand, ruhige Stimmung“ – leer gilt der Standard"
        disabled={disabled}
        hinweisImInfo
        unten={
          <span className="text-[10px] leading-tight text-q-text-tertiary">
            Danach hängt jede Stufe ihr eigenes Licht an (nur Führungslicht,
            dazu Aufheller …). Gilt nur mit „Realismus der Figur“.
          </span>
        }
      />
    </div>
  )
}

const VERGLEICH_ICON = {
  uebereinander: Rows2,
  nebeneinander: Columns2,
  schieber: SquareSplitHorizontal,
} as const

/** Vergleich: three small buttons on the left of the header (Hendrik 22.11.2026, Runde 3) – how the
    Blender pictures and the AI photos stand together. */
export function LightStagesVergleich({
  block,
  mitKi: kiAn,
  onPatch,
}: {
  block: FlowBlock
  /** with AI – the Vergleich knows it from its series' start value (realismusVon) */
  mitKi?: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const mitKi =
    kiAn ??
    ((block.realismus ?? 0) >= 0.05 || (block.result?.krea ?? 0) > 0)
  const wert = block.vergleich ?? "uebereinander"
  return (
    <div
      role="radiogroup"
      aria-label="Vergleich"
      title={
        mitKi
          ? "Vergleich: Blender über dem KI-Foto, beide nebeneinander, oder in einem Bild mit Schieber"
          : "Vergleich – erst mit „Realismus der Figur“ gibt es etwas zu vergleichen"
      }
      className={cn(
        "flex gap-0.5 rounded-lg border border-white/10 bg-black/30 p-0.5",
        !mitKi && "opacity-40"
      )}
    >
      {(Object.keys(LICHT_VERGLEICHE) as LichtVergleich[]).map((v) => {
        const Icon = VERGLEICH_ICON[v]
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={v === wert}
            aria-label={LICHT_VERGLEICHE[v]}
            title={LICHT_VERGLEICHE[v]}
            onClick={() => onPatch({ vergleich: v })}
            className={cn(
              "flex size-6 items-center justify-center rounded-md transition-colors",
              v === wert
                ? "bg-primary/20 text-foreground"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            <Icon className="size-4" />
          </button>
        )
      })}
    </div>
  )
}

/** The words that float up into a picture on hover – smooth in and out, so passing over several
    pictures does not flicker. */
export function Schild({ children }: { children: ReactNode }) {
  return (
    <span className="pointer-events-none absolute inset-x-0 bottom-0 flex translate-y-2 flex-col items-center rounded-b-md bg-gradient-to-t from-zinc-900/90 via-zinc-800/60 to-transparent px-1 pt-7 pb-1.5 text-center text-[12px] leading-tight font-bold text-white opacity-0 transition-[opacity,transform] duration-300 ease-out group-hover/bild:translate-y-0 group-hover/bild:opacity-100">
      {children}
    </span>
  )
}

/** an empty place for a picture (Lichtstufen and Vergleich): dark, the picture symbol big in it */
export const PLATZHALTER =
  "flex aspect-[4/5] w-full items-center justify-center rounded-md bg-zinc-900 ring-1 ring-white/[0.06] ring-inset"

export function Picture({
  url,
  alt,
  title,
  working,
  blender,
  schild,
  aspect = "4 / 5",
}: {
  url?: string
  alt: string
  title: string
  working?: boolean
  /** Blender's picture: orange behind it, like Blender's own colour */
  blender?: boolean
  schild: ReactNode
  /** the picture's shape (CSS aspect-ratio): the format set in the block */
  aspect?: string
}) {
  const rahmen = cn(
    "group/bild relative block rounded-lg p-0.5",
    blender ? "bg-orange-500/85" : "bg-transparent"
  )
  return url ? (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={title}
      className={rahmen}
    >
      <img
        src={url}
        alt={alt}
        className="block w-full rounded-md bg-black/30 object-cover"
        style={{ aspectRatio: aspect }}
      />
      <Schild>{schild}</Schild>
    </a>
  ) : (
    <div className={rahmen}>
      {/* still empty: a stock picture where the photo will go (Hendrik 21.11.2026) – bigger, on a
          darker ground (Runde 4, Punkt 12) */}
      <div
        className={cn(PLATZHALTER, "aspect-auto")}
        style={{ aspectRatio: aspect }}
      >
        {working ? (
          <Loader2 className="size-7 animate-spin text-primary/70" />
        ) : (
          <ImageIcon aria-hidden className="h-auto w-1/3 max-w-14 text-white/20" strokeWidth={1.5} />
        )}
      </div>
      <Schild>{schild}</Schild>
    </div>
  )
}

/** Where each light stands in Blender (lichtstufe() in blender/modell_aufnahmen.py) – shown on hover,
    a crib sheet of portrait lighting. */
const LICHT_INFO = [
  "Führungslicht: eine Softbox mit Wabe, etwa 45° seitlich und 35° über den Augen (im Bild rechts). Sie formt das Gesicht; die Nase wirft einen kleinen Schatten Richtung Mundwinkel (Loop-Licht). Die Belichtung wird hier gemessen und gilt für alle vier Bilder.",
  "Aufhelllicht: eine große, weiche Fläche von der Gegenseite, etwas über den Augen – so spiegelt sie sich nicht in einer Brille. Sie hellt die Schatten auf, etwa 3 : 1 zwischen heller und dunkler Wange.",
  "Streiflicht: eine schmale Streifen-Softbox schräg hinten oben auf der Schattenseite. Sie zeichnet eine helle Kante an Haar, Wange und Schulter und löst die Figur vom dunklen Hintergrund.",
  "Hintergrundlicht: ein Spot hinter der Figur, auf die dunkelgraue Wand gerichtet. Er macht einen hellen Schein hinter Kopf und Schultern.",
] as const

/**
 * The four light stages side by side, each column headed by its light. With "Realismus der Figur"
 * two rows: on top the bare Blender renders (orange behind them), below them the AI photos – before
 * and after, straight under each other. Hovering a picture says how it was made. Empty places wait
 * (a spinner while it works).
 */
export function LightStagesGrid({
  images,
  renders = [],
  krea = 0,
  working,
  vergleich = "uebereinander",
  kiName = "FLUX Klein",
  aspect = "4 / 5",
}: {
  /** the block's result: the AI photos, or the renders themselves when it is off */
  images: string[]
  /** Blender's pictures */
  renders?: string[]
  /** above 0: with AI – two rows ("Realismus der Figur", the block keeps it as `krea`) */
  krea?: number
  working?: boolean
  /** with AI: Blender over the photo (two rows), each pair side by side, or one picture with a slider */
  vergleich?: LichtVergleich
  /** the AI that made the photos */
  kiName?: string
  /** the pictures' shape (CSS aspect-ratio): the format set in the block (lichtSeite) */
  aspect?: string
}) {
  const twoRows = krea > 0
  // Hendrik 22.11.2026: the titles as big and bold as the room allows – „+ Hintergrundlicht“, the
  // longest, as wide as its picture, the others in the same size (measured on the column: cqw)
  const kopf = (i: number, breit = false) => (
    <span
      key={`kopf-${i}`}
      className={cn("@container block min-w-0", breit && "col-span-2")}
      title={LICHT_INFO[i]}
    >
      <span
        className="block text-center leading-tight font-extrabold whitespace-nowrap text-foreground"
        style={{
          fontSize: breit
            ? "clamp(12px, 4.6cqw, 24px)"
            : "clamp(12px, 9.2cqw, 24px)",
        }}
      >
        {LICHT_STUFEN[i].kurz}
      </span>
    </span>
  )
  const blender = (i: number) => (
    <Picture
      key={`b-${i}`}
      url={twoRows ? renders[i] : images[i]}
      alt={`Lichtstufe ${i + 1} aus Blender: ${LICHT_STUFEN[i].name}`}
      title={`${LICHT_STUFEN[i].name} – Blender, ohne KI – groß ansehen`}
      working={working}
      blender
      schild="Blender"
      aspect={aspect}
    />
  )
  const ki = (i: number) => (
    <Picture
      key={`k-${i}`}
      url={images[i]}
      alt={`Lichtstufe ${i + 1} fotorealistisch: ${LICHT_STUFEN[i].name}`}
      title={`${LICHT_STUFEN[i].name} – mit KI (${kiName} + Licht aus Blender) – groß ansehen`}
      working={working}
      aspect={aspect}
      schild={
        <>
          <span>{kiName}</span>
          <span>+ Licht aus Blender</span>
        </>
      }
    />
  )
  const stufen = LICHT_STUFEN.map((_, i) => i)
  if (twoRows && vergleich === "nebeneinander")
    // two stages per row, each as a pair: Blender left, the AI photo right
    return (
      <div className="grid grid-cols-4 gap-x-1.5 gap-y-1">
        {[0, 2].map((erste) => (
          <div
            key={erste}
            className="col-span-4 grid grid-cols-4 gap-x-1.5 gap-y-1"
          >
            {kopf(erste, true)}
            {kopf(erste + 1, true)}
            {blender(erste)}
            {ki(erste)}
            {blender(erste + 1)}
            {ki(erste + 1)}
          </div>
        ))}
      </div>
    )
  if (twoRows && vergleich === "schieber")
    return (
      <div className="grid grid-cols-4 gap-x-1.5 gap-y-1">
        {stufen.map((i) => kopf(i))}
        {stufen.map((i) =>
          renders[i] && images[i] ? (
            <Schieber
              key={`s-${i}`}
              vorher={renders[i]}
              nachher={images[i]}
              alt={`Lichtstufe ${i + 1}: ${LICHT_STUFEN[i].name}`}
              kiName={kiName}
              aspect={aspect}
            />
          ) : (
            ki(i)
          )
        )}
      </div>
    )
  return (
    <div className="grid grid-cols-4 gap-x-1.5 gap-y-1">
      {stufen.map((i) => kopf(i))}
      {stufen.map((i) => blender(i))}
      {twoRows ? stufen.map((i) => ki(i)) : null}
    </div>
  )
}

/** Before and after in one picture: the Blender render over the AI photo, cut where the slider stands.
    The line follows the mouse over the picture; dragging and the arrow keys work too. */
export function Schieber({
  vorher,
  nachher,
  alt,
  kiName,
  aspect = "4 / 5",
}: {
  vorher: string
  nachher: string
  alt: string
  kiName: string
  /** the picture's shape (CSS aspect-ratio) */
  aspect?: string
}) {
  const [teil, setTeil] = useState(50)
  return (
    <div
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        if (box.width > 0)
          setTeil(
            Math.round(
              Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) *
                100
            )
          )
      }}
      className="group/bild relative w-full overflow-hidden rounded-md bg-black/30"
      style={{ aspectRatio: aspect }}
    >
      <img
        src={nachher}
        alt={`${alt} – mit KI`}
        className="absolute inset-0 size-full object-cover"
      />
      <img
        src={vorher}
        alt={`${alt} – Blender`}
        className="absolute inset-0 size-full object-cover"
        style={{ clipPath: `inset(0 ${100 - teil}% 0 0)` }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-orange-400"
        style={{ left: `${teil}%` }}
      />
      <span className="pointer-events-none absolute bottom-0.5 left-1 text-[10px] font-bold text-orange-300 drop-shadow">
        Blender
      </span>
      <span className="pointer-events-none absolute right-1 bottom-0.5 max-w-[60%] truncate text-[10px] font-bold text-white drop-shadow">
        {kiName}
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={teil}
        onChange={(event) => setTeil(Number(event.target.value))}
        onPointerDown={(event) => event.stopPropagation()}
        aria-label={`${alt}: Blender und KI vergleichen`}
        className="absolute inset-0 size-full cursor-ew-resize opacity-0"
      />
    </div>
  )
}
