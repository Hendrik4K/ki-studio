"use client"

import type { CSSProperties } from "react"

import { cn } from "@/lib/utils"
import { Slider } from "@/components/ui/slider"

/** Der moderne Regler der Werkstatt (Hendrik 26.11.2026, Runde 6): eine farbige, in Abschnitte
    geteilte Spur, gefüllter Teil und Griff in der Farbe der Stelle, darunter die Namen der
    Abschnitte – der jeweils aktive leuchtet in seiner Farbe. Zuerst der Realismus-Regler im
    Lichtstudio (RealismusLeiste), jetzt auch Prompt-Treue und Fotorealismus der Shots. */

export type ReglerZone = {
  /** das Wort unter dem Abschnitt */
  text: string
  /** die Farbe des Abschnitts (CSS-Farbe oder var(…)) */
  farbe: string
  /** wie kräftig der Abschnitt in der Spur zu sehen ist (Prozent, Standard 24) */
  staerke?: number
}

const glatt = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

/** die Grenzen zwischen den Abschnitten (0 … 1); ohne Angabe gleich breit */
function grenzenVon(zonen: ReglerZone[], grenzen?: number[]): number[] {
  return grenzen ?? zonen.slice(1).map((_, i) => (i + 1) / zonen.length)
}

/** wie weit die Stelle über jede Grenze hinaus ist (0 … 1, weich an der Grenze) */
function uebergaenge(stelle: number, grenzen: number[]): number[] {
  const breite = 0.14
  return grenzen.map((g) => glatt((stelle - (g - breite / 2)) / breite))
}

/** die Farbe der Spur an einer Stelle: von Abschnitt zu Abschnitt weich überblendet */
export function zonenFarbe(
  stelle: number,
  zonen: ReglerZone[],
  grenzen?: number[]
): string {
  const ueber = uebergaenge(stelle, grenzenVon(zonen, grenzen))
  return zonen
    .slice(1)
    .reduce(
      (farbe, zone, i) =>
        `color-mix(in oklab, ${farbe}, ${zone.farbe} ${Math.round(ueber[i] * 100)}%)`,
      zonen[0].farbe
    )
}

/** wie sehr ein Abschnitt gerade „dran“ ist (0 … 1) */
function anteile(stelle: number, zonen: ReglerZone[], grenzen?: number[]) {
  const ueber = uebergaenge(stelle, grenzenVon(zonen, grenzen))
  return zonen.map(
    (_, i) => (i === 0 ? 1 : ueber[i - 1]) * (i < ueber.length ? 1 - ueber[i] : 1)
  )
}

/** ein Wort unter dem Regler: in seiner Farbe, solange der Regler in seinem Abschnitt steht, sonst grau */
function leuchten(anteil: number, farbe: string): CSSProperties {
  return {
    color: `color-mix(in oklab, ${farbe} ${Math.round(anteil * 100)}%, var(--color-zinc-500))`,
    textShadow:
      anteil > 0.15
        ? `0 0 ${Math.round(anteil * 8)}px color-mix(in oklab, ${farbe} ${Math.round(anteil * 55)}%, transparent)`
        : undefined,
  }
}

export function ZonenRegler({
  label,
  stelle,
  zonen,
  grenzen,
  ende = 1,
  endeText,
  disabled,
  aus,
  textKlasse,
  onStelle,
}: {
  label: string
  /** wo der Regler steht (0 … 1) */
  stelle: number
  zonen: ReglerZone[]
  /** die Grenzen zwischen den Abschnitten (0 … 1, aufsteigend, eine weniger als Abschnitte) */
  grenzen?: number[]
  /** bis wohin der Regler geht – der Rest der Spur wird schraffiert */
  ende?: number
  /** warum er dort endet (Tooltip auf dem schraffierten Teil) */
  endeText?: string
  disabled?: boolean
  /** wirkt gerade nicht: grau, ohne Farbe (zusätzlich zu disabled) */
  aus?: boolean
  /** Schriftgröße der Wörter darunter (Standard 12 px) */
  textKlasse?: string
  onStelle: (stelle: number) => void
}) {
  const g = grenzenVon(zonen, grenzen)
  const farbe = zonenFarbe(stelle, zonen, g)
  const an = anteile(stelle, zonen, g)
  const kanten = [0, ...g, 1]
  const spur = `linear-gradient(90deg, ${zonen
    .map(
      (z, i) =>
        `color-mix(in oklab, ${z.farbe} ${z.staerke ?? 24}%, transparent) ${(kanten[i] * 100).toFixed(2)}% ${(kanten[i + 1] * 100).toFixed(2)}%`
    )
    .join(", ")})`
  return (
    <>
      <div
        className={cn("relative", aus && "grayscale")}
        style={{ "--regler": farbe, "--zonen": spur } as CSSProperties}
      >
        <Slider
          aria-label={label}
          min={0}
          max={1}
          step={0.01}
          disabled={disabled}
          value={[Math.round(stelle * 1000) / 1000]}
          onValueChange={(next) =>
            onStelle(Math.min(ende, Array.isArray(next) ? next[0] : next))
          }
          className="cursor-pointer [&_[data-slot=slider-range]]:[background:var(--regler)] [&_[data-slot=slider-thumb]]:z-10 [&_[data-slot=slider-thumb]]:size-4! [&_[data-slot=slider-thumb]]:[border-color:var(--regler)] [&_[data-slot=slider-thumb]]:border-2 [&_[data-slot=slider-track]]:h-2! [&_[data-slot=slider-track]]:[background:var(--zonen)] [&>div]:py-3"
        />
        {/* die Grenzen der Abschnitte: eine schmale Lücke in der Spur */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-1/2 h-2 -translate-y-1/2"
        >
          {g.map((x) => (
            <span
              key={x}
              className="absolute inset-y-0 w-[3px] -translate-x-1/2 bg-zinc-950"
              style={{ left: `${x * 100}%` }}
            />
          ))}
          {ende < 0.995 ? (
            // weiter, als es etwas ändert: schraffiert
            <span
              className="absolute inset-y-0 right-0 rounded-r-full bg-[repeating-linear-gradient(135deg,rgba(9,9,11,0.82)_0_4px,rgba(9,9,11,0.55)_4px_8px)]"
              style={{ left: `${ende * 100}%` }}
              title={endeText}
            />
          ) : null}
        </span>
      </div>
      <span
        className={cn(
          "-mt-1.5 grid leading-none font-semibold transition-colors",
          textKlasse ?? "text-[12px]"
        )}
        style={{
          gridTemplateColumns: zonen
            .map((_, i) => `minmax(0, ${Math.max(0.01, kanten[i + 1] - kanten[i])}fr)`)
            .join(" "),
        }}
      >
        {zonen.map((z, i) => (
          <span
            key={z.text}
            className={cn(
              "truncate",
              i === 0
                ? "text-left"
                : i === zonen.length - 1
                  ? "text-right"
                  : "text-center"
            )}
            style={aus ? { color: "var(--color-zinc-500)" } : leuchten(an[i], z.farbe)}
          >
            {z.text}
          </span>
        ))}
      </span>
    </>
  )
}
