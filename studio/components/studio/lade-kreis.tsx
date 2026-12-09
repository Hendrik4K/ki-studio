"use client"

/**
 * Der Ladekreis mitten im Live-Bild (Hendrik 09.12.2026): kein drehender Kreis mehr, sondern ein oranger Ring, der sich
 * von oben im Uhrzeigersinn einmal ganz füllt – so sieht man, dass etwas vorangeht und wann es ungefähr fertig ist.
 *
 * Bis Blender Samples meldet („… 7 von 16“), füllt er sich nach der geschätzten Dauer (`dauer` ab `seit`), immer
 * langsamer, und bleibt vor dem Ende stehen; ab den Samples füllt er den Rest bis ganz. Er geht nie zurück, nur eine
 * neue Arbeit (`seit`) beginnt wieder bei null.
 */

import { useEffect, useRef, useState } from "react"

import { EINSTELL_ORANGE } from "./punkte-leiste"
import { cn } from "@/lib/utils"

/** ohne Schätzung: so lange braucht der Ring bis 90 % */
const OHNE_DAUER_MS = 60_000

/** Wie weit der Ring nach der Zeit ist (0…0,97): bis zur geschätzten Dauer 90 %, danach kriecht er nur noch. */
export function zeitAnteil(ms: number, dauer: number): number {
  const t = Math.max(0, ms) / Math.max(1, dauer)
  return t < 1
    ? 0.9 * (1 - (1 - t) * (1 - t))
    : 0.9 + 0.07 * (1 - Math.exp(-(t - 1) * 1.5))
}

/** Ab den Samples: vom Stand beim ersten Sample bis ganz voll. */
export function sampleAnteil(start: number, x: number, y: number): number {
  return start + (1 - start) * Math.min(1, Math.max(0, x / Math.max(1, y)))
}

export function LadeKreis({
  text,
  seit,
  dauer,
  className,
}: {
  text?: string | null
  /** wann die Arbeit begann (ms) – ohne: ab dem Erscheinen des Kreises */
  seit?: number
  /** geschätzte Dauer bis zum Bild (ms) */
  dauer?: number
  className?: string
}) {
  const m = /(\d+) von (\d+)/.exec(text ?? "")
  const x = m ? Number(m[1]) : null
  const y = m ? Number(m[2]) : null
  const [wert, setWert] = useState(0)
  // der Stand dieser Arbeit: Beginn, bisher erreicht, und wo der Ring beim ersten Sample stand
  const stand = useRef<{
    seit: number | undefined
    beginn: number
    wert: number
    abSamples: number | null
  } | null>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const jetzt = Date.now()
      let s = stand.current
      if (!s || s.seit !== seit) {
        s = { seit, beginn: seit ?? jetzt, wert: 0, abSamples: null }
        stand.current = s
      }
      let neu = zeitAnteil(jetzt - s.beginn, dauer || OHNE_DAUER_MS)
      if (x !== null && y !== null) {
        if (s.abSamples === null) s.abSamples = s.wert
        neu = Math.max(neu, sampleAnteil(s.abSamples, x, y))
      }
      s.wert = Math.max(s.wert, neu)
      const gerundet = Math.round(s.wert * 1000) / 1000
      setWert((alt) => (alt === gerundet ? alt : gerundet))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [seit, dauer, x, y])
  const R = 16
  const U = 2 * Math.PI * R
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 flex items-center justify-center",
        className
      )}
    >
      {/* -90°: der Ring beginnt oben und füllt sich im Uhrzeigersinn */}
      <svg
        viewBox="0 0 44 44"
        className="size-12 -rotate-90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]"
      >
        <circle cx="22" cy="22" r={R + 4} fill="rgba(0,0,0,0.45)" />
        <circle
          cx="22"
          cy="22"
          r={R}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="4"
        />
        {wert > 0 ? (
          <circle
            cx="22"
            cy="22"
            r={R}
            fill="none"
            stroke={EINSTELL_ORANGE}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={U}
            strokeDashoffset={U * (1 - wert)}
          />
        ) : null}
      </svg>
    </div>
  )
}
