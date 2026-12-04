"use client"

/** Seed (Hendrik 04.12.2026): In „Alle Einstellungen“ lässt sich bei jedem Modell „Seed“ anhaken und dann
    eine feste Zahl eingeben. Gleiche Zahl + gleicher Prompt + gleiche Einstellungen = gleiches Bild – so lässt
    sich ein gutes Ergebnis wiederholen oder genau eine Einstellung vergleichen. Leer heißt Zufall (−1),
    jedes Mal ein neues Bild. Die Brücke liest `seed` (seed_of in comfy-bruecke.py). */

import { Dices, X } from "lucide-react"

import { cn } from "@/lib/utils"

/** höchster Seed, den die Brücke annimmt (seed_of: unter 2^48 sicher in jedem Sampler) */
const SEED_MAX = 2 ** 48 - 1

/** −1 (Zufall) oder eine ganze Zahl von 0 bis SEED_MAX */
export function seedWert(value: unknown): number {
  const zahl =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN
  return Number.isInteger(zahl) && zahl >= 0 && zahl <= SEED_MAX ? zahl : -1
}

/** eine neue zufällige Zahl zum Festhalten (handlich kurz, 9 Stellen) */
export function neuerSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000)
}

export function seedText(value: unknown): string {
  const seed = seedWert(value)
  return seed < 0 ? "Zufall" : String(seed)
}

/** Eingabe für den Seed: leer = Zufall; Würfel = neue feste Zahl; × = zurück auf Zufall */
export function SeedFeld({
  value,
  onChange,
  kompakt = false,
  className,
}: {
  value: unknown
  onChange: (seed: number) => void
  /** in der Leiste: schmal, ohne Rahmen (die Pille ist der Rahmen) */
  kompakt?: boolean
  className?: string
}) {
  const seed = seedWert(value)
  return (
    <span className={cn("flex items-center gap-1", className)}>
      <input
        type="text"
        inputMode="numeric"
        aria-label="Seed"
        placeholder="Zufall"
        value={seed < 0 ? "" : String(seed)}
        onChange={(event) => {
          const ziffern = event.target.value.replace(/\D/g, "").slice(0, 15)
          onChange(ziffern === "" ? -1 : seedWert(Number(ziffern)))
        }}
        // die Leiste/der Dialog sollen Tasten wie Leertaste oder Pfeile nicht abfangen
        onKeyDown={(event) => event.stopPropagation()}
        className={cn(
          "min-w-0 bg-transparent tabular-nums outline-none placeholder:text-q-text-tertiary",
          kompakt
            ? "w-[6.5rem] text-inherit"
            : "h-8 flex-1 rounded-md border border-white/10 bg-black/30 px-2 text-q-body-sm-medium focus:border-primary/60"
        )}
      />
      <button
        type="button"
        title="Neue feste Zahl würfeln"
        aria-label="Neue feste Zahl würfeln"
        onClick={(event) => {
          event.preventDefault()
          onChange(neuerSeed())
        }}
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground"
      >
        <Dices className="size-3.5" />
      </button>
      {seed >= 0 ? (
        <button
          type="button"
          title="Zurück auf Zufall"
          aria-label="Seed zurück auf Zufall"
          onClick={(event) => {
            event.preventDefault()
            onChange(-1)
          }}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </span>
  )
}
