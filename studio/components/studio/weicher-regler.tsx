"use client"

/**
 * Weiche Regler fürs Shooting (Hendrik 03.12.2026): Die Browser-Schieberegler sprangen und ruckelten.
 * Hier gleitet der Punkt immer weich zu seinem Ziel – ein Klick irgendwo auf (oder knapp neben) die
 * Leiste lässt ihn dorthin gleiten, beim Ziehen folgt er der Maus mit einer kleinen Nachlaufzeit.
 * Große, hohe Trefferfläche; Pfeiltasten gehen auch.
 *
 * - `WeicherRegler`: waagrecht (Name links oben, Wert rechts oben) oder `senkrecht` (z. B. der
 *   Blendenstreifen neben dem Bild, oben der größte Wert).
 * - `ModusSchieber`: zwei Stellungen („Personen schieben“ ↔ „Kamera fliegen“); die Blase färbt sich
 *   beim Schieben von Weiß nach Blau um.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react"

import { cn } from "@/lib/utils"

/** Blau steht im Shooting nur für die Kamera */
export const KAMERA_BLAU = "#38bdf8"
/** Weiß für die Person */
export const PERSON_WEISS = "#f1f1ee"

const grenze = (w: number, min: number, max: number) =>
  Math.min(max, Math.max(min, w))

/** Ein Wert, der weich zu seinem Ziel gleitet (pro Bild ein Stück des Rests). */
function useGleiten(wert: number, onZiel: (w: number) => void) {
  const [anzeige, setAnzeige] = useState<number | null>(null)
  const ziel = useRef(wert)
  const jetzt = useRef(wert)
  const lauf = useRef<number | undefined>(undefined)
  const melden = useRef(onZiel)
  useEffect(() => {
    melden.current = onZiel
  })
  useEffect(() => () => cancelAnimationFrame(lauf.current ?? 0), [])

  const hin = useCallback(
    (neu: number) => {
      ziel.current = neu
      if (lauf.current !== undefined) return
      jetzt.current = wert
      const schritt = () => {
        const rest = ziel.current - jetzt.current
        if (Math.abs(rest) < 1e-4 * Math.max(1, Math.abs(ziel.current))) {
          jetzt.current = ziel.current
          lauf.current = undefined
          setAnzeige(null)
          melden.current(ziel.current)
          return
        }
        jetzt.current += rest * 0.28
        setAnzeige(jetzt.current)
        melden.current(jetzt.current)
        lauf.current = requestAnimationFrame(schritt)
      }
      lauf.current = requestAnimationFrame(schritt)
    },
    [wert]
  )
  // wohin er gerade gleitet (nach dem Loslassen gleitet er dorthin weiter)
  const wohin = useCallback(
    () => (lauf.current === undefined ? wert : ziel.current),
    [wert]
  )
  return { anzeige: anzeige ?? wert, hin, wohin }
}

export function WeicherRegler({
  name,
  wert,
  text,
  min,
  max,
  schritt,
  disabled,
  onChange,
  farbe = KAMERA_BLAU,
  senkrecht = false,
  marken,
  className,
  dick = false,
}: {
  name: string
  wert: number
  text: ReactNode
  min: number
  max: number
  /** gemeldete Werte werden darauf gerundet (Stufen) */
  schritt: number
  disabled: boolean
  onChange: (wert: number) => void
  farbe?: string
  senkrecht?: boolean
  /** Beschriftungen entlang der Leiste (Wert → Text) */
  marken?: { wert: number; text: string }[]
  className?: string
  /** dickere Leiste und größerer Knopf (Shot-Planer, Hendrik 08.12.2026) */
  dick?: boolean
}) {
  const runden = (w: number) =>
    grenze(Math.round((w - min) / schritt) * schritt + min, min, max)
  const zuletzt = useRef(wert)
  const melden = (w: number) => {
    const r = runden(w)
    if (r !== zuletzt.current) {
      zuletzt.current = r
      onChange(r)
    }
  }
  useEffect(() => {
    zuletzt.current = wert
  }, [wert])
  const { anzeige, hin, wohin } = useGleiten(wert, melden)
  const leiste = useRef<HTMLDivElement>(null)
  const greift = useRef(false)

  const anteil = max - min > 0 ? grenze((anzeige - min) / (max - min), 0, 1) : 0
  const ausZeiger = (e: ReactPointerEvent) => {
    const box = leiste.current!.getBoundingClientRect()
    const t = senkrecht
      ? 1 - (e.clientY - box.top) / box.height
      : (e.clientX - box.left) / box.width
    return min + grenze(t, 0, 1) * (max - min)
  }
  const runter = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.focus()
    greift.current = true
    hin(ausZeiger(e))
  }
  const ziehen = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (greift.current) hin(ausZeiger(e))
  }
  const los = () => {
    if (!greift.current) return
    greift.current = false
    // am Ende sauber auf der Stufe landen – dort, wohin er gerade gleitet, nicht wo er schon ist
    hin(runden(wohin()))
  }
  const taste = (e: ReactKeyboardEvent) => {
    if (disabled) return
    const plus = senkrecht
      ? ["ArrowUp", "ArrowRight"]
      : ["ArrowRight", "ArrowUp"]
    const minus = senkrecht
      ? ["ArrowDown", "ArrowLeft"]
      : ["ArrowLeft", "ArrowDown"]
    if (plus.includes(e.key)) hin(runden(wert + schritt))
    else if (minus.includes(e.key)) hin(runden(wert - schritt))
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const knopf = (
    <span
      className={cn(
        "pointer-events-none absolute rounded-full shadow-[0_0_0_3px_rgba(0,0,0,0.35)]",
        dick ? "size-6" : "size-5"
      )}
      style={
        senkrecht
          ? {
              left: "50%",
              bottom: `${anteil * 100}%`,
              transform: "translate(-50%, 50%)",
              background: farbe,
            }
          : {
              top: "50%",
              left: `${anteil * 100}%`,
              transform: "translate(-50%, -50%)",
              background: farbe,
            }
      }
    />
  )
  const fuellung = (
    <span
      className="pointer-events-none absolute rounded-full"
      style={
        senkrecht
          ? {
              left: 0,
              right: 0,
              bottom: 0,
              height: `${anteil * 100}%`,
              background: farbe,
              opacity: 0.55,
            }
          : {
              top: 0,
              bottom: 0,
              left: 0,
              width: `${anteil * 100}%`,
              background: farbe,
              opacity: 0.55,
            }
      }
    />
  )

  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={name}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={wert}
      aria-valuetext={typeof text === "string" ? text : undefined}
      aria-orientation={senkrecht ? "vertical" : "horizontal"}
      aria-disabled={disabled}
      onPointerDown={runter}
      onPointerMove={ziehen}
      onPointerUp={los}
      onPointerCancel={los}
      onKeyDown={taste}
      className={cn(
        "group relative touch-none rounded-xl outline-none select-none focus-visible:ring-2 focus-visible:ring-white/30",
        disabled ? "opacity-50" : "cursor-pointer",
        senkrecht
          ? "flex h-full w-16 flex-col items-center py-2"
          : "flex flex-col gap-2 px-1 py-2",
        className
      )}
    >
      {senkrecht ? (
        <>
          <span className="text-q-caption-sm-medium text-foreground tabular-nums">
            {text}
          </span>
          <div className="relative my-3 w-full flex-1">
            <div
              ref={leiste}
              className="absolute inset-y-0 left-1/2 w-2 -translate-x-1/2 rounded-full bg-white/10"
            >
              {fuellung}
              {knopf}
            </div>
            {marken?.map((m) => (
              <span
                key={m.wert}
                className="pointer-events-none absolute right-0 -translate-y-1/2 text-[10px] text-q-text-secondary tabular-nums"
                style={{
                  bottom: `calc(${((m.wert - min) / (max - min)) * 100}% - 0.5em)`,
                }}
              >
                {m.text}
              </span>
            ))}
          </div>
          <span className="text-[11px] text-q-text-secondary">{name}</span>
        </>
      ) : (
        <>
          <span className="flex items-baseline justify-between gap-3 text-q-caption-sm-regular text-q-text-secondary">
            {name}
            <span className="text-q-caption-sm-medium text-foreground tabular-nums">
              {text}
            </span>
          </span>
          <div
            ref={leiste}
            className={cn(
              "relative rounded-full bg-white/10",
              dick ? "h-3.5" : "h-2"
            )}
          >
            {fuellung}
            {knopf}
          </div>
        </>
      )}
    </div>
  )
}

/** zwei Stellungen; die Blase gleitet und wechselt dabei die Farbe von `farben[0]` zu `farben[1]` */
export function ModusSchieber<T extends string>({
  wert,
  stellungen,
  onChange,
}: {
  wert: T
  stellungen: readonly [
    { id: T; name: string; icon: ReactNode; farbe: string },
    { id: T; name: string; icon: ReactNode; farbe: string },
  ]
  onChange: (wert: T) => void
}) {
  const [links, rechts] = stellungen
  const [zug, setZug] = useState<number | null>(null)
  const leiste = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; bewegt: boolean } | null>(null)
  const p = zug ?? (wert === rechts.id ? 1 : 0)

  const ausZeiger = (clientX: number) => {
    const box = leiste.current!.getBoundingClientRect()
    // die Blase ist halb so breit wie die Leiste: ihre Mitte läuft von ¼ bis ¾
    return grenze((clientX - box.left - box.width / 4) / (box.width / 2), 0, 1)
  }
  const runter = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { x: e.clientX, bewegt: false }
  }
  const ziehen = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    if (!start.current.bewegt && Math.abs(e.clientX - start.current.x) < 4)
      return
    start.current.bewegt = true
    setZug(ausZeiger(e.clientX))
  }
  const los = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    start.current = null
    setZug(null)
    // Klick: auf die angeklickte Seite; Schieben: zur näheren Seite – die Blase gleitet den Rest
    onChange(ausZeiger(e.clientX) >= 0.5 ? rechts.id : links.id)
  }
  const mischung = `color-mix(in oklab, ${rechts.farbe} ${Math.round(p * 100)}%, ${links.farbe})`

  return (
    <div
      ref={leiste}
      role="radiogroup"
      aria-label="Was die Maus in der Skizze bewegt"
      onPointerDown={runter}
      onPointerMove={ziehen}
      onPointerUp={los}
      onPointerCancel={() => {
        start.current = null
        setZug(null)
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onChange(links.id)
        else if (e.key === "ArrowRight") onChange(rechts.id)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
      tabIndex={0}
      className="relative grid h-12 w-[26rem] cursor-pointer touch-none grid-cols-2 rounded-full border border-white/15 bg-white/[0.03] p-1 outline-none select-none focus-visible:ring-2 focus-visible:ring-white/30"
    >
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full",
          zug === null &&
            "transition-[transform,background-color] duration-300 ease-out"
        )}
        style={{ transform: `translateX(${p * 100}%)`, background: mischung }}
      />
      {stellungen.map((st, i) => {
        // die Schrift über der Blase wird dunkel
        const unter = i === 0 ? p < 0.5 : p >= 0.5
        return (
          <span
            key={st.id}
            role="radio"
            aria-checked={wert === st.id}
            className={cn(
              "pointer-events-none relative z-10 flex items-center justify-center gap-2 text-q-caption-sm-medium transition-colors",
              unter ? "text-neutral-900" : "text-q-text-secondary"
            )}
          >
            {st.icon}
            {st.name}
          </span>
        )
      })}
    </div>
  )
}
