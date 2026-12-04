"use client"

/** Schiebeschalter (Hendrik 04.12.2026): mehrere Knöpfe in einer runden Leiste, die Wahl liegt in einer
    grünen Blase, die weich zum neuen Knopf gleitet. Für „Alle / Bilder / Videos“ und die Modelle in
    „Alle Generationen“ und für die Modelle der Beispielgalerie. */

import { useLayoutEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"

export type SchalterOption<T extends string> = {
  id: T
  name: string
  title?: string
}

export function SchiebeSchalter<T extends string>({
  optionen,
  wert,
  onWert,
  onZeigen,
  label,
  className,
}: {
  optionen: readonly SchalterOption<T>[]
  wert: T
  onWert: (wert: T) => void
  /** Maus auf einem Knopf (die Id) bzw. wieder weg (null) – z. B. für die Bild-Vorschau eines Modells */
  onZeigen?: (id: T | null) => void
  label: string
  className?: string
}) {
  const leiste = useRef<HTMLDivElement>(null)
  const knoepfe = useRef(new Map<string, HTMLButtonElement>())
  const [blase, setBlase] = useState<{ x: number; b: number } | null>(null)
  // erst nach dem ersten Messen gleitet die Blase – beim Erscheinen sitzt sie sofort richtig
  const [weich, setWeich] = useState(false)

  useLayoutEffect(() => {
    const messen = () => {
      const knopf = knoepfe.current.get(wert)
      if (!knopf) return setBlase(null)
      setBlase({ x: knopf.offsetLeft, b: knopf.offsetWidth })
    }
    messen()
    const beobachter = new ResizeObserver(messen)
    if (leiste.current) beobachter.observe(leiste.current)
    return () => beobachter.disconnect()
  }, [wert, optionen])

  useLayoutEffect(() => {
    if (!blase || weich) return
    const bild = requestAnimationFrame(() => setWeich(true))
    return () => cancelAnimationFrame(bild)
  }, [blase, weich])

  return (
    <div
      ref={leiste}
      role="radiogroup"
      aria-label={label}
      className={cn(
        "relative flex shrink-0 items-center rounded-full border border-white/10 p-0.5",
        className
      )}
      onPointerLeave={() => onZeigen?.(null)}
    >
      {blase ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-0.5 bottom-0.5 rounded-full bg-primary shadow-[0_2px_10px_-2px_color-mix(in_oklab,var(--primary)_70%,transparent)]",
            weich &&
              "transition-[left,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          )}
          style={{ left: blase.x, width: blase.b }}
        />
      ) : null}
      {optionen.map((option) => {
        const an = option.id === wert
        return (
          <button
            key={option.id}
            ref={(knopf) => {
              if (knopf) knoepfe.current.set(option.id, knopf)
              else knoepfe.current.delete(option.id)
            }}
            type="button"
            role="radio"
            aria-checked={an}
            title={option.title}
            onClick={() => onWert(option.id)}
            onPointerEnter={() => onZeigen?.(option.id)}
            className={cn(
              "relative z-[1] h-7 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors duration-300",
              an
                ? "text-primary-foreground"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {option.name}
          </button>
        )
      })}
    </div>
  )
}
