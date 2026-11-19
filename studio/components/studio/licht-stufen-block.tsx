"use client"

/* eslint-disable @next/next/no-img-element -- local results bypass the image proxy */

import { useEffect, useRef, useState } from "react"
import type { CSSProperties, ReactNode } from "react"
import {
  ChevronDown,
  Columns2,
  CornerDownLeft,
  Loader2,
  Rows2,
  Settings,
  SquareSplitHorizontal,
  X,
} from "lucide-react"

import {
  LICHT_FORMATE,
  LICHT_KIS,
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
import { cn } from "@/lib/utils"
import { Slider } from "@/components/ui/slider"
import { PromptFeld } from "@/components/studio/prompt-feld"

/** The name of the AI that made a block's photos (from result.kiKey) – older results did not say
    which FLUX Klein it was. */
export function lichtKiName(kiKey?: string): string {
  try {
    const ki = (JSON.parse(kiKey ?? "") as unknown[])[0]
    if (ki === "flux" || ki === "krea") return LICHT_KIS[ki].name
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

const LEISTE =
  "flex flex-1 items-center gap-0.5 rounded-lg border border-white/10 bg-black/20 p-0.5"
const LABEL = "w-16 shrink-0 text-q-caption-sm-regular text-q-text-secondary"

/** A row of buttons, one of them chosen – for Qualität and Auflösung. */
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
          className="grid flex-1 grid-flow-col gap-0.5"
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
                "rounded-md py-0.5 text-[11px] transition-colors disabled:opacity-50",
                w.wert === wert
                  ? "bg-primary/20 font-semibold text-foreground"
                  : "text-q-text-secondary hover:text-foreground"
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

  const ki = block.lichtKi ?? "flux"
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
        {/* left: pixels or shape – a switch as high as the bar, darker */}
        <div
          role="radiogroup"
          aria-label="Eigenes Format in"
          className="relative grid w-16 shrink-0 grid-rows-2 self-stretch overflow-hidden rounded-lg border border-white/10 bg-black/50 p-0.5"
        >
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-x-0.5 h-[calc(50%-2px)] rounded-md bg-white/15 transition-transform duration-300 ease-out",
              art === "verhaeltnis" ? "translate-y-full" : "translate-y-0"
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
                "relative text-[9px] leading-none transition-colors",
                art === a
                  ? "font-semibold text-foreground"
                  : "text-q-text-tertiary hover:text-foreground"
              )}
            >
              {ARTEN[a]}
            </button>
          ))}
        </div>
        <div className={cn(LEISTE, "relative")}>
          <div
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 transition-opacity duration-300",
              uebernommen && "opacity-0"
            )}
          >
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
            <X
              className="size-3 shrink-0 text-white"
              strokeWidth={3}
              aria-hidden
            />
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
        <span className="pl-[4.5rem] text-[10px] leading-tight text-red-400">
          {fehler}
        </span>
      ) : block.lichtGroesse ? (
        <span className="pl-[4.5rem] text-[10px] leading-tight text-q-text-tertiary">
          Gilt: {block.lichtGroesse[0]} × {block.lichtGroesse[1]} px (
          {((block.lichtGroesse[0] * block.lichtGroesse[1]) / 1_000_000)
            .toFixed(2)
            .replace(".", ",")}{" "}
          MP)
        </span>
      ) : block.lichtVerhaeltnis ? (
        <span className="pl-[4.5rem] text-[10px] leading-tight text-q-text-tertiary">
          Gilt: {block.lichtVerhaeltnis[0]} : {block.lichtVerhaeltnis[1]} bei{" "}
          {mp} MP → {lichtPixel(block.lichtVerhaeltnis, mp).join(" × ")} px
        </span>
      ) : null}
    </div>
  )
}

/** "Realismus der Figur": the AI centred above the slider (with a choice), under it "wie in Blender"
    and "fotorealistisch" – the nearer the slider, the brighter the word. */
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
  const ki = block.lichtKi ?? "flux"
  const naehe = naeheOfRealismus(realismus)
  const leuchten = (naehe: number): CSSProperties => {
    // the nearer word stands out clearly, the other one fades to grey
    const t = Math.min(1, Math.max(0, (naehe - 0.2) / 0.7))
    const anteil = t * t * (3 - 2 * t)
    return {
      color: `color-mix(in oklab, var(--color-primary) ${Math.round(anteil * 100)}%, var(--color-zinc-500))`,
      textShadow:
        anteil > 0.15
          ? `0 0 ${Math.round(anteil * 8)}px color-mix(in oklab, var(--color-primary) ${Math.round(anteil * 55)}%, transparent)`
          : undefined,
    }
  }
  return (
    <div
      className="flex flex-col"
      title={`Ganz links bleibt die Figur genau wie in Blender. Weiter rechts macht ${LICHT_KIS[ki].name} aus jedem der vier Bilder ein Foto – echte Haut, Haare und Stoff –, alle mit demselben Zufallswert. Danach kommt das Licht der Stufe aus Blender zurück auf das Foto, damit sich die Bilder wirklich nur im Licht unterscheiden. Weiter rechts = freier gemalt, weicht aber etwas mehr von der Figur ab.${naehe ? ` Jetzt: Nähe „${naehe}“.` : ""}`}
    >
      <label className="relative mx-auto flex items-center">
        <select
          value={ki}
          disabled={disabled}
          aria-label="KI für die Fotos"
          onChange={(event) =>
            onPatch({ lichtKi: event.target.value as LichtKi })
          }
          className="cursor-pointer appearance-none bg-transparent pr-4 text-center text-q-caption-sm-medium font-semibold text-primary outline-none disabled:opacity-50"
        >
          {(Object.keys(LICHT_KIS) as LichtKi[]).map((k) => (
            <option key={k} value={k} className="bg-zinc-900 text-foreground">
              {LICHT_KIS[k].name}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-0 size-3 text-primary" />
      </label>
      <Slider
        aria-label="Realismus der Figur"
        min={0}
        max={1}
        step={0.01}
        disabled={disabled}
        value={[realismus]}
        onValueChange={(next) =>
          onPatch({ realismus: Array.isArray(next) ? next[0] : next })
        }
        className="cursor-pointer [&_[data-slot=slider-thumb]]:size-4! [&_[data-slot=slider-track]]:h-2! [&>div]:py-3"
      />
      <span className="-mt-1.5 flex justify-between text-[12px] leading-none font-semibold transition-colors">
        <span style={leuchten(1 - realismus)}>wie in Blender</span>
        <span style={leuchten(realismus)}>fotorealistisch</span>
      </span>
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
  return (
    <div className="flex flex-col gap-2">
      <RealismusRegler block={block} disabled={disabled} onPatch={onPatch} />
      <KiEinstellungen block={block} disabled={disabled} onPatch={onPatch} />
      <PromptFeld
        value={block.prompt}
        onChange={(prompt) => onPatch({ prompt })}
        hilfe="lichtstufen"
        standard={LICHT_PROMPT}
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

/** Vergleich: three small buttons in the middle of the port row, between "Modell" and "Bilder" –
    how the Blender pictures and the AI photos stand together. */
export function LightStagesVergleich({
  block,
  onPatch,
}: {
  block: FlowBlock
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const mitKi = (block.realismus ?? 0) >= 0.05 || (block.result?.krea ?? 0) > 0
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
              "flex size-5 items-center justify-center rounded-md transition-colors",
              v === wert
                ? "bg-primary/20 text-foreground"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            <Icon className="size-3.5" />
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

export function Picture({
  url,
  alt,
  title,
  working,
  blender,
  schild,
}: {
  url?: string
  alt: string
  title: string
  working?: boolean
  /** Blender's picture: orange behind it, like Blender's own colour */
  blender?: boolean
  schild: ReactNode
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
        className="block aspect-[4/5] w-full rounded-md bg-black/30 object-cover"
      />
      <Schild>{schild}</Schild>
    </a>
  ) : (
    <div className={rahmen}>
      <div className="flex aspect-[4/5] w-full items-center justify-center rounded-md border border-dashed border-white/10 bg-black/20">
        {working ? (
          <Loader2 className="size-4 animate-spin text-primary/70" />
        ) : null}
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
}) {
  const twoRows = krea > 0
  const kopf = (i: number, breit = false) => (
    <span
      key={`kopf-${i}`}
      className={cn(
        "truncate text-center text-[12px] leading-tight font-semibold text-foreground",
        breit && "col-span-2"
      )}
      title={LICHT_INFO[i]}
    >
      {LICHT_STUFEN[i].kurz}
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
    />
  )
  const ki = (i: number) => (
    <Picture
      key={`k-${i}`}
      url={images[i]}
      alt={`Lichtstufe ${i + 1} fotorealistisch: ${LICHT_STUFEN[i].name}`}
      title={`${LICHT_STUFEN[i].name} – mit KI (${kiName} + Licht aus Blender) – groß ansehen`}
      working={working}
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
}: {
  vorher: string
  nachher: string
  alt: string
  kiName: string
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
      className="group/bild relative aspect-[4/5] w-full overflow-hidden rounded-md bg-black/30"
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
