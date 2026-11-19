"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Info } from "lucide-react"
import { create } from "zustand"

import type { FlowBlock } from "@/lib/studio/fashion-flow"
import {
  BLENDEN_ANZAHL,
  BLENDEN_SKALA,
  blendeKurz,
  blendeKurztext,
  blendenVon,
  blendenVorgabe,
  blendeWirkung,
} from "@/lib/studio/reihen/tiefenschaerfe"
import { cn } from "@/lib/utils"

import { PunkteLeiste, stufenLeiste } from "./punkte-leiste"
import type { LeistenArt } from "./punkte-leiste"

/** Die Objektiv-Blende über der Leiste des Bausteins „Blende“ (BlendeEditor unten). */

/** How far the iris is open for a f-number: f/1 is wide open (the hole as wide as the focal length);
    the area of the hole goes with 1/N², the radius with 1/N – a little softened, so f/22 is still a
    visible hole. "ohne" is a pinhole. */
function oeffnungVon(blende: number | null): number {
  if (blende === null) return 0.035
  return Math.min(1, Math.pow(1 / blende, 0.75))
}

/** A value that glides to its target instead of jumping (the iris opens and closes smoothly). */
function useGleiten(ziel: number, tempo = 0.25): number {
  const [wert, setWert] = useState(ziel)
  const jetzt = useRef(ziel)
  useEffect(() => {
    let rahmen = 0
    const schritt = () => {
      const rest = ziel - jetzt.current
      jetzt.current =
        Math.abs(rest) < 0.002 ? ziel : jetzt.current + rest * tempo
      setWert(jetzt.current)
      if (jetzt.current !== ziel) rahmen = requestAnimationFrame(schritt)
    }
    rahmen = requestAnimationFrame(schritt)
    return () => cancelAnimationFrame(rahmen)
  }, [ziel, tempo])
  return wert
}

const LAMELLEN = 8
/** two decimals – server and browser then draw the same numbers (no hydration warning) */
const rund = (n: number) => Math.round(n * 100) / 100
const AUSSEN = 44

/** Ein Objektiv von vorne: acht Lamellen um ein Loch, das mit der Blendenzahl kleiner wird. */
export function Blendenring({
  blende,
  langsam,
  className,
}: {
  blende: number | null
  /** opens and closes slowly (the resting animation) instead of following at once */
  langsam?: boolean
  className?: string
}) {
  const offen = useGleiten(oeffnungVon(blende), langsam ? 0.035 : 0.22)
  const licht = `blende-licht-${useId().replace(/:/g, "")}`
  const r = Math.max(0.6, 40 * offen)
  // real irises turn a little while they close
  const dreh = ((1 - offen) * 28 * Math.PI) / 180
  const ecken = Array.from({ length: LAMELLEN }, (_, i) => {
    const a = dreh + (i / LAMELLEN) * Math.PI * 2
    return [rund(r * Math.cos(a)), rund(r * Math.sin(a))] as const
  })
  // each blade edge runs from one corner of the hole through the next one out to the barrel
  const kanten = ecken.map(([x0, y0], i) => {
    const [x1, y1] = ecken[(i + 1) % LAMELLEN]
    const dx = x1 - x0
    const dy = y1 - y0
    const a = dx * dx + dy * dy
    const b = 2 * (x0 * dx + y0 * dy)
    const c = x0 * x0 + y0 * y0 - AUSSEN * AUSSEN
    const t = (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a)
    return { x0, y0, x2: rund(x0 + t * dx), y2: rund(y0 + t * dy) }
  })
  return (
    <svg
      viewBox="-50 -50 100 100"
      aria-hidden
      className={cn("drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]", className)}
    >
      <defs>
        <radialGradient id={licht}>
          <stop offset="0%" stopColor="#fde68a" stopOpacity="0.95" />
          <stop offset="60%" stopColor="#f59e0b" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#7c2d12" stopOpacity="0.35" />
        </radialGradient>
      </defs>
      <circle r="48" fill="#18181b" stroke="#f97316" strokeWidth="3" />
      <circle r={AUSSEN} fill="#3f3f46" />
      <polygon
        points={ecken.map(([x, y]) => `${x},${y}`).join(" ")}
        fill={`url(#${licht})`}
      />
      {kanten.map((k, i) => (
        <line
          key={i}
          x1={k.x0}
          y1={k.y0}
          x2={k.x2}
          y2={k.y2}
          stroke="#18181b"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      ))}
      <circle r={AUSSEN} fill="none" stroke="#52525b" strokeWidth="1" />
    </svg>
  )
}

function stelleVon(blende: number | null): number {
  const i = BLENDEN_SKALA.indexOf(blende)
  return i < 0 ? 0 : i
}

/** Die Leiste der gemeinsamen PunkteLeiste: ihre Werte sind die Stufen 0 … 9 von BLENDEN_SKALA. */
const BLENDEN_ART: LeistenArt = stufenLeiste(
  BLENDEN_SKALA,
  (b) => (b === null ? "ohne" : String(b)),
  {
    titel: "Blende",
    // orange like Blender (Hendrik) – the other bars are blue
    farbe: "#e87d0d",
    text: (stufe) => blendeKurz(BLENDEN_SKALA[stufe] ?? null),
    erklaerung: (stufe) => {
      const blende = BLENDEN_SKALA[stufe] ?? null
      return (
        <span title={blendeWirkung(blende).lang}>{blendeKurztext(blende)}</span>
      )
    },
    anzahlMin: BLENDEN_ANZAHL.min,
    anzahlMax: BLENDEN_ANZAHL.max,
    verteilen: (n) => blendenVorgabe(n).map(stelleVon),
  }
)

/** The info button in the port row (BlendeInfo) and the ring above the bar: while the mouse is on
    the button, the ring opens fully and says what f/1 means. */
const useBlendeInfo = create<{ offen: boolean }>(() => ({ offen: false }))

/** „i“ links in der Anschlusszeile des Bausteins „Blende“, gegenüber vom Ausgang. */
export function BlendeInfo() {
  const offen = useBlendeInfo((s) => s.offen)
  const setzen = (offen: boolean) => useBlendeInfo.setState({ offen })
  return (
    <button
      type="button"
      aria-label="Was bedeutet die f-Zahl?"
      aria-pressed={offen}
      title="f/1: die Öffnung ist so groß wie die Brennweite – die Blende ist ganz offen. f/2: halb so breit, f/16: ein Sechzehntel."
      onPointerEnter={() => setzen(true)}
      onPointerLeave={() => setzen(false)}
      onFocus={() => setzen(true)}
      onBlur={() => setzen(false)}
      className={cn(
        "flex size-5 items-center justify-center rounded-full text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground",
        offen && "bg-white/10 text-foreground"
      )}
    >
      <Info className="size-3.5" />
    </button>
  )
}

/** Die feste Blende über der Leiste: ohne Maus geht sie langsam von einer gewählten Blende zur nächsten
    auf und zu; zeigt die Leiste einen Punkt (Maus, Ziehen, Welle), steht sie auf seiner Blende; am
    Info-Knopf ist sie ganz offen (f/1). */
function BlendenBild({
  blenden,
  aktiv,
}: {
  blenden: (number | null)[]
  /** the point the bar shows right now, or null */
  aktiv: number | null
}) {
  const info = useBlendeInfo((s) => s.offen)
  const [schritt, setSchritt] = useState(0)
  const ruht = aktiv === null && !info
  useEffect(() => {
    if (!ruht) return
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
    const takt = window.setInterval(() => setSchritt((n) => n + 1), 2200)
    return () => window.clearInterval(takt)
  }, [ruht])
  const blende = info
    ? 1
    : (blenden[aktiv ?? schritt % Math.max(1, blenden.length)] ?? null)
  return (
    <div className="flex h-24 items-center justify-center gap-4">
      <Blendenring blende={blende} langsam={ruht} className="size-20" />
      <div className="flex w-28 flex-col">
        <span
          className={cn(
            "text-[24px] leading-none font-bold tabular-nums transition-colors",
            ruht ? "text-q-text-secondary" : "text-foreground"
          )}
        >
          {blendeKurz(blende)}
        </span>
        <span className="mt-1 text-[10px] leading-tight text-q-text-tertiary">
          {info
            ? "ganz offen: die Öffnung ist so groß wie die Brennweite"
            : blende === null
              ? "Blenders Standard: alles scharf"
              : `Öffnung = Brennweite ÷ ${String(blende).replace(".", ",")}`}
        </span>
      </div>
    </div>
  )
}

/**
 * Baustein „Blende“ (Tiefenschärfe-Studio, Hendrik 19.11.2026): die gemeinsame PunkteLeiste mit den
 * Blenden von f/1.4 (offen, links) bis „ohne“ (rechts). Darüber steht fest eine Objektiv-Blende (Hendrik):
 * in Ruhe geht sie langsam von einer gewählten Blende zur nächsten, beim Drüberfahren oder Ziehen zeigt
 * sie die Blende des Punkts, am Info-Knopf in der Anschlusszeile ist sie ganz offen (f/1).
 */
export function BlendeEditor({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  return (
    <PunkteLeiste
      art={BLENDEN_ART}
      punkte={blendenVon(block).map(stelleVon)}
      disabled={disabled}
      onChange={(neu) =>
        onPatch({
          blenden: neu.map((stufe) => BLENDEN_SKALA[stufe] ?? null),
          status: "idle",
          error: undefined,
        })
      }
      bild={({ index, punkte, leuchtet }) => (
        <BlendenBild
          blenden={punkte.map((stufe) => BLENDEN_SKALA[stufe] ?? null)}
          aktiv={leuchtet ? index : null}
        />
      )}
    />
  )
}
