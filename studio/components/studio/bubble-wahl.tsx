"use client"

import { useLayoutEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"

/** Eine Wahl aus wenigen Pillen (Hendrik 26.11.2026, Runde 6): statt Ausklappen stehen die Werte
    nebeneinander, eine grüne Bubble gleitet hinter den gewählten – wie die Umschalter
    „FLUX.2 Klein | FLUX 3 Klein | Krea 2“ (LichtKiSchalter). Die Pillen sind so breit wie ihr Wort
    und brechen um, wenn es eng wird; die Bubble misst die gewählte Pille aus und gleitet dorthin
    (auch in die nächste Zeile). */
export function BubbleWahl({
  label,
  werte,
  wert,
  disabled,
  onWahl,
}: {
  label: string
  werte: readonly string[]
  wert: string
  disabled?: boolean
  onWahl: (wert: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [lage, setLage] = useState<{
    left: number
    top: number
    width: number
    height: number
  } | null>(null)
  const index = werte.indexOf(wert)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const messen = () => {
      const knopf = el.querySelectorAll<HTMLButtonElement>("button")[index]
      setLage(
        knopf
          ? {
              left: knopf.offsetLeft,
              top: knopf.offsetTop,
              width: knopf.offsetWidth,
              height: knopf.offsetHeight,
            }
          : null
      )
    }
    messen()
    const beobachter = new ResizeObserver(messen)
    beobachter.observe(el)
    return () => beobachter.disconnect()
  }, [index, werte])

  return (
    <div
      ref={box}
      role="radiogroup"
      aria-label={label}
      className={cn(
        "relative flex min-w-0 flex-1 flex-wrap gap-0.5 rounded-lg border border-white/15 bg-white/[0.06] p-0.5",
        disabled && "opacity-50"
      )}
    >
      {lage ? (
        <span
          aria-hidden
          className="pointer-events-none absolute rounded-md bg-primary shadow-[0_0_10px_-2px_var(--primary)] transition-[left,top,width,height] duration-300 ease-out motion-reduce:transition-none"
          style={lage}
        />
      ) : null}
      {werte.map((w) => (
        <button
          key={w}
          type="button"
          role="radio"
          aria-checked={w === wert}
          disabled={disabled}
          onClick={() => w !== wert && onWahl(w)}
          className={cn(
            "relative h-6 min-w-0 flex-auto truncate rounded-md px-2 text-[12.5px] whitespace-nowrap transition-colors duration-300",
            w === wert
              ? "font-bold text-black"
              : "font-semibold text-q-text-secondary hover:text-foreground"
          )}
        >
          {w}
        </button>
      ))}
    </div>
  )
}
