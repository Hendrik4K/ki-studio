"use client"

/* eslint-disable @next/next/no-img-element -- local results bypass the image proxy */

import type { CSSProperties } from "react"
import { ChevronDown, ImageIcon, Loader2 } from "lucide-react"

import { LICHT_KIS } from "@/lib/studio/fashion-flow"
import type { FlowBlock, LichtKi } from "@/lib/studio/fashion-flow"
import {
  kreaVon,
  lichtWahlVon,
  realismusVon,
  reiheVon,
  seitenVon,
  wahlVon,
} from "@/lib/studio/studio-reihen"
import type { ReiheTeil } from "@/lib/studio/studio-reihen"
import { cn } from "@/lib/utils"
import { Slider } from "@/components/ui/slider"

import {
  KiEinstellungen,
  lichtKiName,
  naeheOfRealismus,
  Schieber,
  Schild,
} from "./licht-stufen-block"

/**
 * Baustein „Vergleich“ (the professor's teaching studios, see lib/studio/studio-reihen.ts): the
 * series' choices as pills, what it teaches, and "Realismus der Figur" – on the left the Blender
 * pictures stay as they are, further right Krea 2 makes a photo of each.
 */
export function ReiheEditor({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const reihe = reiheVon(block)
  const wahl = wahlVon(block)
  const realismus = realismusVon(block)
  const krea = kreaVon(block)
  // the AI and quality shown: what was chosen, else the series' kiVorgabe
  const lichtWahl = lichtWahlVon(block)
  return (
    <div className="flex flex-col gap-2">
      <p
        className="text-q-caption-sm-regular leading-snug text-q-text-secondary"
        title={reihe.hinweis}
      >
        {reihe.hinweis}
      </p>
      {(reihe.wahl ?? []).map((w) => (
        <div key={w.id} className="flex flex-col gap-1">
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            {w.label}
          </span>
          <div
            role="radiogroup"
            aria-label={w.label}
            className="flex flex-wrap gap-1 rounded-lg border border-white/10 bg-black/20 p-0.5"
          >
            {w.werte.map((v) => (
              <button
                key={v.wert}
                type="button"
                role="radio"
                aria-checked={wahl[w.id] === v.wert}
                disabled={disabled}
                title={v.hinweis}
                onClick={() =>
                  onPatch({ reiheWahl: { ...block.reiheWahl, [w.id]: v.wert } })
                }
                className={cn(
                  "flex-1 rounded-md px-2 py-1 text-[11px] whitespace-nowrap transition-colors disabled:opacity-50",
                  wahl[w.id] === v.wert
                    ? "bg-primary/20 font-semibold text-foreground"
                    : "text-q-text-secondary hover:text-foreground"
                )}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <RealismusRegler
        realismus={realismus}
        krea={krea}
        ki={reihe.kiWie === "licht" ? lichtWahl.lichtKi : undefined}
        disabled={disabled}
        onChange={(realismus) => onPatch({ realismus })}
        onKi={(lichtKi) => onPatch({ lichtKi })}
      />
      {/* Tutorial Kameraposition: Qualität, Format and Auflösung as in the Lichtstufen */}
      {reihe.kiWie === "licht" ? (
        <KiEinstellungen
          block={{ ...block, ...lichtWahl }}
          disabled={disabled}
          onPatch={onPatch}
        />
      ) : null}
    </div>
  )
}

/** how much a word under the slider stands out: the nearer the slider, the brighter (as in the
    Licht-Studio) */
function leuchten(naehe: number): CSSProperties {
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

/** "Realismus der Figur" in the Licht-Studio's look: the AI centred above the slider, under it
    "wie in Blender" and "fotorealistisch" – the nearer the slider, the brighter the word. */
function RealismusRegler({
  realismus,
  krea,
  ki,
  disabled,
  onChange,
  onKi,
}: {
  realismus: number
  krea: number
  /** a series with the Licht-Studio's AI settings (kiWie): the AI to choose above the slider */
  ki?: LichtKi
  disabled: boolean
  onChange: (realismus: number) => void
  onKi?: (ki: LichtKi) => void
}) {
  const naehe = naeheOfRealismus(realismus)
  return (
    <div
      className="flex flex-col"
      title={
        ki
          ? `Ganz links bleibt die Figur genau wie in Blender. Weiter rechts macht ${LICHT_KIS[ki].name} aus jedem Bild ein Foto – echte Haut, Haare und Stoff –, alle mit demselben Zufallswert, damit sich nur die Variante unterscheidet.${ki !== "krea" ? " Danach kommt das Licht aus Blender zurück aufs Foto." : ` Krea 2 geht dabei höchstens bis ${krea || "zur Obergrenze der Reihe"}.`}${naehe && ki !== "krea" ? ` Jetzt: Nähe „${naehe}“.` : ""}`
          : "Ganz links bleibt die Figur genau wie in Blender. Weiter rechts macht Krea 2 aus jedem Bild ein Foto – echte Haut, Haare und Stoff –, alle mit demselben Zufallswert, damit sich nur die Variante unterscheidet. Stärker = realistischer, weicht aber etwas mehr ab."
      }
    >
      {ki ? (
        <label className="relative mx-auto flex items-center">
          <select
            value={ki}
            disabled={disabled}
            aria-label="KI für die Fotos"
            onChange={(event) => onKi?.(event.target.value as LichtKi)}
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
      ) : (
        <span className="mx-auto text-q-caption-sm-medium font-semibold text-primary">
          {krea ? `Krea 2 · ${krea}` : "nur Blender"}
        </span>
      )}
      <Slider
        aria-label="Realismus der Figur"
        min={0}
        max={1}
        step={0.01}
        disabled={disabled}
        value={[realismus]}
        onValueChange={(next) => onChange(Array.isArray(next) ? next[0] : next)}
        className="cursor-pointer [&_[data-slot=slider-thumb]]:size-4! [&_[data-slot=slider-track]]:h-2! [&>div]:py-3"
      />
      <span className="-mt-1.5 flex justify-between text-[12px] leading-none font-semibold transition-colors">
        <span style={leuchten(1 - realismus)}>wie in Blender</span>
        <span style={leuchten(realismus)}>fotorealistisch</span>
      </span>
    </div>
  )
}

function Picture({
  url,
  alt,
  title,
  aspect,
  schild,
  blender,
  working,
  anker,
}: {
  url?: string
  alt: string
  title: string
  aspect: string
  /** how it was made – floats up into the picture on hover */
  schild: string
  /** Blender's picture: orange behind it (as in the Licht-Studio) */
  blender?: boolean
  working?: boolean
  /** an input sits beside this picture's row (data-port-anker, see lib/studio/port-lagen.ts) */
  anker?: string
}) {
  return (
    <div
      data-port-anker={anker}
      className={cn(
        "group/bild relative rounded-md p-0.5",
        blender ? "bg-orange-500/85" : "bg-transparent"
      )}
      style={{ aspectRatio: aspect }}
    >
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" title={title}>
          <img
            src={url}
            alt={alt}
            className="block size-full rounded-[5px] bg-black/30 object-cover"
          />
        </a>
      ) : (
        // still empty (never run, or the result is outdated): a grey stock picture where the render
        // will go, so the block shows what will come (Hendrik 21.11.2026)
        <div className="flex size-full items-center justify-center rounded-[5px] bg-zinc-700">
          {working ? (
            <Loader2 className="size-4 animate-spin text-primary/70" />
          ) : (
            <ImageIcon aria-hidden className="size-6 text-white/25" />
          )}
        </div>
      )}
      <Schild>{schild}</Schild>
    </div>
  )
}

/** Where a series' pictures start in the block's result – undefined when the result was made with
    other series (then its places wait). */
function startVon(
  block: FlowBlock,
  teile: ReiheTeil[],
  teil: ReiheTeil
): number | undefined {
  const aufbau = block.result?.reiheAufbau
  if (!aufbau)
    return teile.length === 1 && teil.teil === "reihe" ? 0 : undefined
  let start = 0
  for (const a of aufbau) {
    if (a.teil === teil.teil)
      return a.anzahl === teil.varianten.length ? start : undefined
    start += a.anzahl
  }
  return undefined
}

/**
 * The series side by side: each variant headed by its name, the Blender picture on top (orange
 * behind it, like Blender's colour) and – with "Realismus der Figur" – the same variant from Krea 2
 * right below it, so before and after stand under each other. The Brennweiten-Studio shows its two
 * series one under the other, each under its name; one switched off stays grey. Empty places wait
 * (a spinner while it works).
 *
 * `einPort`: the inputs sit beside the pictures instead of in rows of their own (Hendrik 19.11.2026 –
 * the block gets flatter). „Modell“ by the names of the first row, each series' input in the middle
 * of its Blender row (the upper picture); the input of the only series
 * is `einPort`. The names of the series move to the inputs (written upwards beside them, drawn by
 * the block) – here only a strip on the left stays free for them.
 */
export function ReiheGrid({
  block,
  teile,
  working,
  einPort,
}: {
  block: FlowBlock
  teile: ReiheTeil[]
  working?: boolean
  einPort?: string
}) {
  const seitlich = einPort !== undefined
  const reihe = reiheVon(block)
  const wieLicht = reihe.kiWie === "licht"
  // with the Licht-Studio's settings the block's own format (or own size) counts
  const aspect = !wieLicht
    ? seitenVon(reihe)
    : block.lichtGroesse
      ? `${block.lichtGroesse[0]} / ${block.lichtGroesse[1]}`
      : block.lichtVerhaeltnis
        ? `${block.lichtVerhaeltnis[0]} / ${block.lichtVerhaeltnis[1]}`
        : (block.lichtFormat ?? reihe.format ?? "4:5").replace(":", " / ")
  // before the first run: the rows the next run will fill (Blender, and KI when it is on)
  const krea =
    working || !block.result ? kreaVon(block) : (block.result.krea ?? 0)
  const renders = block.result?.modell?.bilder.map((b) => b.url) ?? []
  const bilder = block.result?.bilder ?? []
  // with AI: Blender over the photo, each pair side by side, or one picture with a slider (the
  // Vergleich buttons in the port row, as in the Licht-Studio)
  const vergleich = krea ? (block.vergleich ?? "uebereinander") : undefined
  const ki = wieLicht
    ? working
      ? lichtWahlVon(block).lichtKi
      : lichtKiName(block.result?.kiKey) === LICHT_KIS.krea.name
        ? "krea"
        : lichtKiName(block.result?.kiKey) === LICHT_KIS.flux2.name
          ? "flux2"
          : "flux"
    : "krea"
  const kiName = !wieLicht
    ? `Krea 2 · ${krea}`
    : ki === "krea"
      ? `${LICHT_KIS.krea.name} · ${krea}`
      : `${LICHT_KIS.flux.name} + Licht aus Blender`
  return (
    <div className={cn("flex flex-col gap-3", seitlich && "pl-3.5")}>
      {teile.map((teil, t) => {
        const start = startVon(block, teile, teil)
        const port = !seitlich
          ? undefined
          : teil.teil === "reihe"
            ? einPort || undefined
            : (teil.port ?? teil.teil)
        // the input in the middle of the series' upper picture (Blender), on its left (Hendrik 19.11.2026)
        const zeilenAnker = port
        const spalten =
          vergleich === "nebeneinander"
            ? Math.min(teil.varianten.length, 2)
            : Math.min(Math.max(teil.varianten.length, 1), 6)
        return (
          <section
            key={teil.teil}
            className={cn(
              "flex flex-col gap-1.5 transition-opacity",
              teil.aus && "opacity-35 grayscale",
              // Brennweiten-Studio: unchained, Objektiv's series folds out again (Hendrik 20.11.2026)
              teil.teil === "objektiv" &&
                "animate-in duration-700 fade-in slide-in-from-top-4"
            )}
          >
            {teil.titel && !seitlich ? (
              <header className="flex items-baseline gap-2">
                <span className="text-[12px] font-bold text-foreground">
                  {teil.titel}
                </span>
                <span className="truncate text-[11px] text-q-text-secondary">
                  {teil.aus
                    ? "ausgeschaltet – wird nicht gerendert"
                    : teil.untertitel}
                </span>
              </header>
            ) : null}
            <div
              className="grid gap-x-1.5 gap-y-1.5"
              style={{
                gridTemplateColumns: `repeat(${spalten}, minmax(0, 1fr))`,
              }}
            >
              {teil.varianten.map((v, i) => {
                const n = start === undefined || teil.aus ? -1 : start + i
                return (
                  <figure
                    key={`${v.kurz}-${i}`}
                    className="flex min-w-0 flex-col gap-1"
                  >
                    <figcaption
                      data-port-anker={
                        seitlich && t === 0 && i === 0 ? "modell" : undefined
                      }
                      className="truncate text-center text-[12px] leading-tight font-semibold text-foreground"
                      title={v.name}
                    >
                      {v.kurz}
                    </figcaption>
                    {(() => {
                      const render = n < 0 ? undefined : renders[n]
                      const foto = n < 0 ? undefined : bilder[n]
                      const anker = i === 0 ? zeilenAnker : undefined
                      if (vergleich === "schieber" && render && foto)
                        return (
                          <div data-port-anker={anker}>
                            <Schieber
                              vorher={render}
                              nachher={foto}
                              alt={`${reihe.titel} ${i + 1}: ${v.name}`}
                              kiName={kiName}
                            />
                          </div>
                        )
                      const blender = (
                        <Picture
                          url={krea ? render : (foto ?? render)}
                          alt={`${reihe.titel} ${i + 1} aus Blender: ${v.name}`}
                          title={`${v.name} – Blender, ohne KI – groß ansehen`}
                          aspect={aspect}
                          schild="Blender"
                          blender
                          working={working && !teil.aus}
                          anker={vergleich === "schieber" ? undefined : anker}
                        />
                      )
                      if (!krea) return blender
                      const ki = (
                        <Picture
                          url={foto}
                          alt={`${reihe.titel} ${i + 1} fotorealistisch: ${v.name}`}
                          title={`${v.name} – mit ${kiName} – groß ansehen`}
                          aspect={aspect}
                          schild={kiName}
                          working={working && !teil.aus}
                          anker={vergleich === "schieber" ? anker : undefined}
                        />
                      )
                      if (vergleich === "schieber") return ki
                      return vergleich === "nebeneinander" ? (
                        <div className="grid grid-cols-2 gap-1">
                          {blender}
                          {ki}
                        </div>
                      ) : (
                        <>
                          {blender}
                          {ki}
                        </>
                      )
                    })()}
                  </figure>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
