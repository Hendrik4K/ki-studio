"use client"

/**
 * Die Statuszeile unten im Live-Bild (Hendrik 08.12.2026): vorne die ungefähre Restzeit („ca. 20 s – …“), solange
 * Blender rendert in Blender-Orange, sonst lila. Passt der Text nicht in eine Zeile, läuft er langsam von rechts nach
 * links durchs Bild; passt er, steht er still in der Mitte.
 *
 * Die Restzeit: sobald Blender Samples meldet („… 7 von 16“), aus der Zeit je Sample; davor aus der Schätzung
 * `dauer` (ms ab `seit`). Ohne beides steht keine Zeit davor.
 */

import { useEffect, useRef, useState } from "react"

import { EINSTELL_ORANGE } from "./punkte-leiste"
import { cn } from "@/lib/utils"

const LILA = "#d8b4fe"
/** so schnell läuft der Text (Pixel je Sekunde) – langsam genug zum Mitlesen */
const TEMPO = 40

/** „ca. 20 s“ / „ca. 2 min“ – 0: die Schätzung ist abgelaufen, „gleich“ */
export function ungefaehr(ms: number): string {
  if (ms <= 0) return "gleich"
  const s = Math.max(1, Math.ceil(ms / 1000))
  return s < 90 ? `ca. ${s} s` : `ca. ${Math.round(s / 60)} min`
}

/** Rendert Blender gerade (dann orange)? */
export function blenderRendert(text: string): boolean {
  return /rendert|zeichnet|Sample|\d+ von \d+/i.test(text)
}

/** Wie lange es ungefähr noch dauert (ms), alle Sekunde neu – null: keine Ahnung. */
function useRestzeit(text: string, seit?: number, dauer?: number) {
  const [rest, setRest] = useState<number | null>(null)
  // `start` beginnt neu bei einer neuen Arbeit (`seit`) und bei einem neuen Abschnitt (`dauer`, etwa
  // „öffnet“ → „rendert“) – sonst wäre die kurze Render-Schätzung schon vom Öffnen aufgebraucht
  const anfang = useRef<{ seit?: number; dauer?: number; start: number } | null>(
    null
  )
  // das erste und das letzte gesehene Sample (Zeit und Nummer) – daraus die Zeit je Sample
  const probe = useRef<{
    t0: number
    x0: number
    t: number
    x: number
    y: number
  } | null>(null)
  useEffect(() => {
    let a = anfang.current
    if (!a || a.seit !== seit) {
      a = { seit, dauer, start: seit ?? Date.now() }
      probe.current = null
    } else if (a.dauer !== dauer) {
      a = { seit, dauer, start: Date.now() }
    }
    anfang.current = a
    const start = a.start
    const rechnen = () => {
      const jetzt = Date.now()
      const m = /(\d+) von (\d+)/.exec(text)
      if (m) {
        const x = Number(m[1])
        const y = Number(m[2])
        const p = probe.current
        // erst ab Sample 1 messen: bis dahin richtet Blender noch ein, das würde die Zeit je Sample aufblähen
        if (x < 1) probe.current = null
        else if (!p || p.y !== y || x < p.x)
          probe.current = { t0: jetzt, x0: x, t: jetzt, x, y }
        else if (x > p.x) probe.current = { ...p, t: jetzt, x }
        const q = probe.current
        if (q && q.x > q.x0) {
          const jeSample = (q.t - q.t0) / (q.x - q.x0)
          setRest(Math.max(1000, jeSample * (y - x) - (jetzt - q.t)))
          return
        }
      }
      // abgelaufen → 0 („gleich“) statt minutenlang „ca. 1 s“
      setRest(dauer ? Math.max(0, dauer - (jetzt - start)) : null)
    }
    const erst = window.setTimeout(rechnen, 0)
    const t = window.setInterval(rechnen, 1000)
    return () => {
      window.clearTimeout(erst)
      window.clearInterval(t)
    }
  }, [text, seit, dauer])
  return rest
}

export function StatusLaufband({
  text,
  seit,
  dauer,
  className,
}: {
  text: string
  /** wann die Arbeit begann (ms) – eine neue Zahl beginnt die Schätzung neu */
  seit?: number
  /** geschätzte Dauer ab `seit` (ms), bis Blender Samples meldet */
  dauer?: number
  className?: string
}) {
  const rest = useRestzeit(text, seit, dauer)
  const zeigen = rest !== null ? `${ungefaehr(rest)} – ${text}` : text
  const huelle = useRef<HTMLDivElement>(null)
  const zeile = useRef<HTMLSpanElement>(null)
  const [zuLang, setZuLang] = useState(false)
  // passt der Text noch in die Zeile? (bei jeder Größenänderung der Zeile oder des Bildes)
  useEffect(() => {
    const h = huelle.current
    const z = zeile.current
    if (!h || !z) return
    const messen = () => setZuLang(z.scrollWidth > h.clientWidth + 1)
    const ro = new ResizeObserver(messen)
    ro.observe(h)
    ro.observe(z)
    // auch bei jedem neuen Text gleich nachmessen (der Beobachter meldet sich erst beim nächsten Bild)
    const gleich = window.setTimeout(messen, 0)
    return () => {
      ro.disconnect()
      window.clearTimeout(gleich)
    }
  }, [zeigen])
  // zu lang: von rechts herein, nach links hinaus, immer wieder – „-100 %“ ist die eigene Breite, ein neuer Text
  // (die Zeit zählt herunter) läuft also weiter, ohne neu anzufangen
  useEffect(() => {
    const h = huelle.current
    const z = zeile.current
    if (!zuLang || !h || !z) return
    const weg = h.clientWidth + z.scrollWidth
    const a = z.animate(
      [
        { transform: `translateX(${h.clientWidth}px)` },
        { transform: "translateX(-100%)" },
      ],
      { duration: (weg / TEMPO) * 1000, iterations: Infinity }
    )
    return () => a.cancel()
  }, [zuLang])
  return (
    <div
      ref={huelle}
      role="status"
      className={cn(
        "overflow-hidden text-[11px] font-semibold whitespace-nowrap",
        zuLang ? "text-left" : "text-center",
        className
      )}
      style={{
        color: blenderRendert(text) ? EINSTELL_ORANGE : LILA,
        textShadow: "0 1px 3px rgba(0,0,0,0.95)",
      }}
    >
      <span ref={zeile} className="inline-block">
        {zeigen}
      </span>
    </div>
  )
}
