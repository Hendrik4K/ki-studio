"use client"

import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * Die Punkte-Leiste der Lehr-Studios (Brennweite: „Kamera wandert“ / „Objektiv wechselt“; Blenden des
 * Tiefenschärfe-Studios – Hendrik 19.11.2026, einmal gebaut für alle): oben eine eigene Zeichnung,
 * darunter eine dicke Leiste mit einem Punkt je Aufnahme, darunter die Zahlen der Skala und die Zahl
 * der Aufnahmen.
 *
 * – Die Punkte verteilen sich nach der Zahl von selbst (art.verteilen) und lassen sich mit der Maus
 *   oder den Pfeiltasten verschieben; sie bleiben zwischen ihren Nachbarn. Ein Klick in die Leiste
 *   holt den nächsten Punkt.
 * – Die Punkte sind gefüllt; unter der Maus, beim Ziehen und in der Welle leuchten sie und wachsen,
 *   langsam ein und wieder aus.
 * – Über der Leiste steht nur das Symbol des Punkts, der gerade bewegt wird oder unter der Maus liegt.
 * – Beim Ziehen steht der Wert groß rechts neben der Maus in der Leiste (am rechten Ende links davon).
 * – Unter den Zahlen der Skala die Leiste „Aufnahmen ‹ 4 ›“ – solange ein Punkt bewegt wird oder unter
 *   der Maus liegt, steht dort stattdessen, was er bewirkt. Eine neue Zahl: alle Punkte blenden neu
 *   ein und leuchten einmal zusammen auf.
 * – Ist die Maus nicht im Baustein, läuft ab und zu eine Welle von links nach rechts: die Symbole
 *   ploppen nacheinander auf, die Zeichnung geht mit (nicht mit „weniger Bewegung“ im System).
 *
 * Breite: die Zeichnung (viewBox LEISTE_BREITE) und die Leiste teilen sich dieselbe x-Achse –
 * leisteX(art, wert) gibt die Stelle eines Werts in der Zeichnung.
 */

/** the colour of settings links (EINSTELL_ORANGE in fashion-workshop.tsx) */
export const EINSTELL_ORANGE = "#e87d0d"
/** the points: blue unless the bar has its own colour (Hendrik 19.11.2026) */
const PUNKT_BLAU = "#38bdf8"
/** "#rrggbb" with an alpha */
export function mitAlpha(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}
/** the drawing's width: a block 304 wide without its padding */
export const LEISTE_BREITE = 284
const RAND = 12

export type LeistenArt = {
  /** for screen readers: "Kamera wandert" */
  titel: string
  /** where a point may go */
  min: number
  max: number
  /** what the bar shows from left to right (may start before min, e.g. at the person); the other way
      round ([hi, lo]) the values grow to the left – e.g. the person on the right, the camera coming */
  skala: [number, number]
  /** instead of the even scale: where a value stands on the bar (0 left … 1 right) and back – e.g. a
      part stretched so it can be set finer */
  zuAnteil?: (wert: number) => number
  zuWert?: (anteil: number) => number
  /** two points may not come closer than this */
  abstand: number
  /** one press of an arrow key (with Shift five) */
  schritt: number
  runden: (wert: number) => number
  /** the value, short – big beside the mouse while it moves: "1,30 m" */
  text: (wert: number) => string
  /** what the point does – under the scale, for the point under the mouse */
  erklaerung?: (wert: number) => ReactNode
  /** the numbers under the bar; one with a point on it is bright */
  zahlen?: { wert: number; text: string }[]
  /** small marks inside the bar, e.g. every step of a fixed scale (see stufenLeiste) */
  marken?: number[]
  /** the words faint inside the bar, on the right */
  beschriftung?: string
  /** the bar before min is shaded (the camera cannot come closer) */
  sperre?: boolean
  /** at most 9: the number is typed as one digit */
  anzahlMin: number
  anzahlMax: number
  /** the points for n pictures */
  verteilen: (n: number) => number[]
  /** "Aufnahmen" */
  anzahlText?: string
  /** the points' colour, "#rrggbb" (blue if not set) */
  farbe?: string
}

/**
 * A bar of fixed steps (e.g. the f-stops 1.4 · 2 · 2.8 … 22 · „ohne“): its values are the steps'
 * indices 0 … n-1 – each point snaps to a step, two points never share one, every step has a mark and
 * its number under the bar. The caller turns indices into its own values (stufen[index]) and back.
 */
export function stufenLeiste<T>(
  stufen: readonly T[],
  stufeText: (stufe: T) => string,
  rest: Omit<
    LeistenArt,
    | "min"
    | "max"
    | "skala"
    | "abstand"
    | "schritt"
    | "runden"
    | "marken"
    | "zahlen"
  >
): LeistenArt {
  const n = stufen.length
  return {
    ...rest,
    min: 0,
    max: n - 1,
    skala: [-0.5, n - 0.5],
    abstand: 1,
    schritt: 1,
    runden: (wert) => Math.round(wert),
    marken: stufen.map((_, i) => i),
    zahlen: stufen.map((s, i) => ({ wert: i, text: stufeText(s) })),
  }
}

/** the even scale: 0 at skala[0], 1 at skala[1] */
export function gleichmaessig(art: Pick<LeistenArt, "skala">, wert: number) {
  const [lo, hi] = art.skala
  return (wert - lo) / (hi - lo)
}
/** where a value stands on the bar, in the drawing's units */
export function leisteX(
  art: Pick<LeistenArt, "skala" | "zuAnteil">,
  wert: number
) {
  const t = art.zuAnteil ? art.zuAnteil(wert) : gleichmaessig(art, wert)
  return RAND + t * (LEISTE_BREITE - 2 * RAND)
}
/** the share of the bar's width a value stands at (0 … 1) */
const anteil = (art: LeistenArt, wert: number) =>
  leisteX(art, wert) / LEISTE_BREITE
const prozent = (art: LeistenArt, wert: number) => `${anteil(art, wert) * 100}%`
function wertBei(art: LeistenArt, teil: number) {
  const t = (teil * LEISTE_BREITE - RAND) / (LEISTE_BREITE - 2 * RAND)
  if (art.zuWert) return art.zuWert(Math.min(1, Math.max(0, t)))
  const [lo, hi] = art.skala
  return lo + t * (hi - lo)
}

/** the wave: every 7 s, 550 ms per point (as in the Tiefenschärfe-Studio) */
const WELLE_MS = 7000
const SCHRITT_MS = 550
/** a new number of pictures: all points light up together this long */
const BLITZ_MS = 1100

/** While nobody is at the bar: now and then a wave runs from left to right – the point it is at. */
function useWelle(anzahl: number, pause: boolean): number | null {
  const [welle, setWelle] = useState<number | null>(null)
  useEffect(() => {
    if (pause) return
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
    const zeiten: number[] = []
    // a wave cut short when the mouse came in does not leave a symbol standing
    zeiten.push(window.setTimeout(() => setWelle(null), 0))
    const lauf = () => {
      for (let i = 0; i <= anzahl; i++)
        zeiten.push(
          window.setTimeout(
            () => setWelle(i < anzahl ? i : null),
            i * SCHRITT_MS
          )
        )
    }
    const start = window.setTimeout(lauf, 1200)
    const takt = window.setInterval(lauf, WELLE_MS)
    return () => {
      window.clearTimeout(start)
      window.clearInterval(takt)
      zeiten.forEach((z) => window.clearTimeout(z))
    }
  }, [anzahl, pause])
  return pause ? null : welle
}

export type LeistenStand = {
  /** the point the drawing shows: moved, under the mouse, in the wave, or the resting one */
  index: number
  wert: number
  punkte: number[]
  /** moved: the drawing follows at once, without its smooth move */
  sofort: boolean
  /** that point lights up now (moved, under the mouse or in the wave) – its parts in the drawing may
      light up with it */
  leuchtet: boolean
}

export function PunkteLeiste({
  art,
  punkte: gespeichert,
  disabled,
  onChange,
  bild,
  ruhe = 0,
  symbol,
  unten,
  kopf,
  seite,
  ohneWelle,
  farben,
  onWahl,
}: {
  art: LeistenArt
  punkte: number[]
  disabled?: boolean
  onChange: (punkte: number[]) => void
  /** the drawing above the bar */
  bild?: (stand: LeistenStand) => ReactNode
  /** which point the drawing shows when nothing happens: an index, -1 for the last */
  ruhe?: number
  /** the symbol above a point – only the moved one (or the one under the mouse, or in the wave) */
  symbol?: (index: number, wert: number) => ReactNode
  /** something of the caller's own under everything (Tiefenschärfe-Studio) */
  unten?: (stand: LeistenStand) => ReactNode
  /** a heading above the drawing */
  kopf?: ReactNode
  /** a picture of its own right of everything, as high as it (Objektiv wechselt: the person) */
  seite?: (stand: LeistenStand) => ReactNode
  /** no wave running through the points by itself – the drawing stays still until a point is
      touched (Kamera wandert / Objektiv wechselt, Hendrik 20.11.2026) */
  ohneWelle?: boolean
  /** one colour per point instead of art.farbe (Brennweiten-Studio chained, Hendrik 20.11.2026) */
  farben?: string[]
  /** a point was taken (pressed, moved, set with the keys) – it becomes the chosen one */
  onWahl?: (index: number) => void
}) {
  const [zieht, setZieht] = useState<{
    index: number
    punkte: number[]
    /** the mouse, as a share of the bar's width */
    maus: number
  } | null>(null)
  const [zeigt, setZeigt] = useState<number | null>(null)
  const [drin, setDrin] = useState(false)
  const [blitz, setBlitz] = useState(false)
  const blitzZeit = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(blitzZeit.current), [])
  const leiste = useRef<HTMLDivElement>(null)
  const punkte = zieht?.punkte ?? gespeichert
  const anzahl = punkte.length
  // the bar may run the other way round (values growing to the left)
  const umgekehrt = art.skala[1] < art.skala[0]
  // the wave always runs from left to right, whichever way the values grow
  const ordnung = punkte
    .map((_, i) => i)
    .sort((a, b) => anteil(art, punkte[a]) - anteil(art, punkte[b]))
  const welleSchritt = useWelle(
    anzahl,
    drin || zieht !== null || !!disabled || !!ohneWelle
  )
  const welle = welleSchritt === null ? null : (ordnung[welleSchritt] ?? null)
  // the point that shows its symbol and what it does: the moved one, else the one under the mouse
  const aktiv =
    zieht?.index ?? (zeigt !== null && zeigt < anzahl ? zeigt : null)
  const index =
    aktiv ?? welle ?? (ruhe < 0 ? anzahl + ruhe : Math.min(ruhe, anzahl - 1))
  const farbe = art.farbe ?? PUNKT_BLAU
  const stand: LeistenStand = {
    index,
    wert: punkte[index] ?? punkte[0],
    punkte,
    sofort: !!zieht,
    leuchtet: aktiv !== null || welle !== null,
  }

  /** a point stays between its neighbours and inside the bar */
  const begrenzt = (liste: number[], i: number, roh: number) => {
    const unten = i > 0 ? liste[i - 1] + art.abstand : art.min
    const oben = i < liste.length - 1 ? liste[i + 1] - art.abstand : art.max
    return art.runden(
      Math.min(Math.min(oben, art.max), Math.max(Math.max(unten, art.min), roh))
    )
  }
  const anteilBeiMaus = (clientX: number) => {
    const box = leiste.current?.getBoundingClientRect()
    if (!box || box.width <= 0) return 0
    return Math.min(1, Math.max(0, (clientX - box.left) / box.width))
  }
  const loslassen = () => {
    if (!zieht) return
    const neu = zieht.punkte
    setZieht(null)
    if (neu.some((p, i) => p !== gespeichert[i])) onChange(neu)
  }
  const taste = (key: string, shift: boolean, i: number) => {
    const richtung =
      key === "ArrowRight" || key === "ArrowUp"
        ? 1
        : key === "ArrowLeft" || key === "ArrowDown"
          ? -1
          : 0
    if (!richtung) return false
    // the arrow goes the way the point moves on the screen
    const schritt =
      richtung * (umgekehrt ? -1 : 1) * art.schritt * (shift ? 5 : 1)
    const neu = [...gespeichert]
    neu[i] = begrenzt(neu, i, neu[i] + schritt)
    if (neu[i] !== gespeichert[i]) onChange(neu)
    return true
  }
  const neueAnzahl = (n: number) => {
    const m = Math.min(art.anzahlMax, Math.max(art.anzahlMin, n))
    if (m === anzahl) return
    onChange(art.verteilen(m))
    // the new points fade in and light up together once
    setBlitz(true)
    window.clearTimeout(blitzZeit.current)
    blitzZeit.current = window.setTimeout(() => setBlitz(false), BLITZ_MS)
  }
  const belegt = (wert: number) =>
    punkte.some((p) => Math.abs(anteil(art, p) - anteil(art, wert)) < 0.012)

  const spalte = (
    <div className="flex min-w-0 flex-col gap-2">
      {kopf}
      {bild?.(stand)}

      <div className="flex flex-col">
        {symbol ? (
          // the symbols: only the moved one – or, while nobody is here, a wave from left to right
          <div className="relative h-12">
            {punkte.map((p, i) => {
              const sichtbar = aktiv === i || (aktiv === null && welle === i)
              return (
                <div
                  key={i}
                  aria-hidden
                  className={cn(
                    "pointer-events-none absolute bottom-0 flex size-11 -translate-x-1/2 items-end justify-center transition-[left,opacity,scale,translate] duration-300 ease-out",
                    sichtbar
                      ? "translate-y-0 scale-100 opacity-100"
                      : "translate-y-2 scale-75 opacity-0",
                    zieht?.index === i && "transition-[opacity,scale,translate]"
                  )}
                  style={{ left: prozent(art, p) }}
                >
                  {symbol(i, p)}
                </div>
              )
            })}
          </div>
        ) : null}

        {/* the bar: thick; while a point moves its value stands big there */}
        <div
          ref={leiste}
          className={cn(
            "relative h-10 touch-none rounded-full border border-white/12 bg-black/35",
            !disabled && "cursor-pointer"
          )}
          onPointerDown={(event) => {
            if (disabled || event.button !== 0) return
            // a click into the bar fetches the nearest point
            const teil = anteilBeiMaus(event.clientX)
            let naechster = 0
            gespeichert.forEach((p, i) => {
              if (
                Math.abs(anteil(art, p) - teil) <
                Math.abs(anteil(art, gespeichert[naechster]) - teil)
              )
                naechster = i
            })
            event.currentTarget.setPointerCapture(event.pointerId)
            event.preventDefault()
            const neu = [...gespeichert]
            neu[naechster] = begrenzt(neu, naechster, wertBei(art, teil))
            setZieht({ index: naechster, punkte: neu, maus: teil })
            onWahl?.(naechster)
          }}
          onPointerMove={(event) => {
            if (!zieht) return
            const teil = anteilBeiMaus(event.clientX)
            const neu = [...zieht.punkte]
            neu[zieht.index] = begrenzt(neu, zieht.index, wertBei(art, teil))
            setZieht({ ...zieht, punkte: neu, maus: teil })
          }}
          onPointerUp={loslassen}
          onPointerCancel={loslassen}
        >
          {art.sperre ? (
            // the part before min (the camera cannot come closer) – on whichever side it lies
            <span
              className={cn(
                "pointer-events-none absolute inset-y-0 bg-white/[0.05]",
                umgekehrt ? "right-0 rounded-r-full" : "left-0 rounded-l-full"
              )}
              style={{
                width: umgekehrt
                  ? `${(1 - anteil(art, art.min)) * 100}%`
                  : prozent(art, art.min),
              }}
            />
          ) : null}
          {(art.marken ?? []).map((m) => (
            <span
              key={m}
              aria-hidden
              className="pointer-events-none absolute top-1/2 h-2.5 w-px -translate-x-1/2 -translate-y-1/2 bg-white/25"
              style={{ left: prozent(art, m) }}
            />
          ))}
          {art.beschriftung ? (
            <span
              className={cn(
                "pointer-events-none absolute inset-y-0 flex items-center text-[10px] font-semibold tracking-wide text-white/20 uppercase transition-opacity",
                // on the side of the big values, away from the shaded part
                umgekehrt ? "left-4" : "right-4",
                zieht && "opacity-0"
              )}
            >
              {art.beschriftung}
            </span>
          ) : null}
          {/* a new number: the points come in anew */}
          <div key={anzahl} className="contents">
            {punkte.map((p, i) => {
              const leuchtet = aktiv === i || welle === i || blitz
              const farbe = farben?.[i] ?? art.farbe ?? PUNKT_BLAU
              return (
                <button
                  key={i}
                  type="button"
                  role="slider"
                  aria-label={`${art.titel}: Aufnahme ${i + 1}`}
                  aria-valuemin={art.min}
                  aria-valuemax={art.max}
                  aria-valuenow={p}
                  aria-valuetext={art.text(p)}
                  disabled={disabled}
                  onPointerEnter={() => setZeigt(i)}
                  onPointerLeave={() => setZeigt((z) => (z === i ? null : z))}
                  onFocus={() => setZeigt(i)}
                  onBlur={() => setZeigt((z) => (z === i ? null : z))}
                  onKeyDown={(event) => {
                    if (taste(event.key, event.shiftKey, i)) {
                      event.preventDefault()
                      onWahl?.(i)
                    }
                  }}
                  className={cn(
                    // filled; slowly in, slowly out: lighting up and growing under the mouse
                    "absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 animate-in rounded-full transition-[scale,box-shadow,filter] duration-500 ease-in-out outline-none zoom-in-50 fade-in focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-default",
                    !disabled && "cursor-grab",
                    leuchtet ? "scale-150 brightness-125" : "brightness-90",
                    zieht?.index === i && "cursor-grabbing"
                  )}
                  style={{
                    left: prozent(art, p),
                    backgroundColor: farbe,
                    boxShadow: leuchtet
                      ? `0 0 14px 4px ${mitAlpha(farbe, 0.75)}`
                      : `0 0 0 3px ${mitAlpha(farbe, 0.18)}`,
                    animationDuration: "500ms",
                  }}
                />
              )
            })}
          </div>
          {zieht ? (
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 z-20 ml-4 -translate-y-1/2 rounded-md bg-zinc-950/80 px-1.5 text-[22px] leading-none font-bold whitespace-nowrap text-white tabular-nums shadow"
              style={{
                left: `${zieht.maus * 100}%`,
                textShadow: `0 0 8px ${mitAlpha(farben?.[zieht.index] ?? farbe, 0.9)}`,
                // near the right end the value moves to the left of the mouse
                transform:
                  zieht.maus > 0.7
                    ? "translate(calc(-100% - 2rem), -50%)"
                    : undefined,
              }}
            >
              {art.text(zieht.punkte[zieht.index])}
            </span>
          ) : null}
        </div>

        {art.zahlen?.length ? (
          <div className="relative mt-1 h-3.5 text-[10px] text-q-text-tertiary">
            {art.zahlen.map((z) => (
              <span
                key={z.wert}
                className={cn(
                  "absolute -translate-x-1/2 whitespace-nowrap tabular-nums transition-colors",
                  belegt(z.wert) && "font-semibold text-foreground"
                )}
                style={{ left: prozent(art, z.wert) }}
              >
                {z.text}
              </span>
            ))}
          </div>
        ) : null}

        {/* the number of pictures – while a point is moved or under the mouse, what it does */}
        <div className="relative mt-2 h-9">
          <div
            className={cn(
              "absolute inset-0 transition-opacity duration-300",
              aktiv !== null &&
                art.erklaerung &&
                "pointer-events-none opacity-0"
            )}
          >
            {art.anzahlMin === art.anzahlMax ? (
              // a fixed number of points (one chained focal length): instead of the count what it is for
              <p className="flex h-full items-center justify-center text-center text-[11px] leading-snug text-q-text-secondary">
                {art.anzahlText}
              </p>
            ) : (
              <AnzahlLeiste
                text={art.anzahlText ?? "Aufnahmen"}
                anzahl={anzahl}
                min={art.anzahlMin}
                max={art.anzahlMax}
                farbe={farbe}
                disabled={disabled}
                onChange={neueAnzahl}
              />
            )}
          </div>
          {art.erklaerung ? (
            <p
              aria-live="polite"
              className={cn(
                "pointer-events-none absolute inset-0 flex items-center justify-center text-center text-[11px] leading-snug text-q-text-secondary transition-opacity duration-300",
                aktiv === null && "opacity-0"
              )}
            >
              {aktiv !== null ? art.erklaerung(punkte[aktiv]) : null}
            </p>
          ) : null}
        </div>
      </div>
      {unten?.(stand)}
    </div>
  )

  return (
    <div
      className={seite ? "flex items-stretch gap-2" : undefined}
      onPointerEnter={() => setDrin(true)}
      onPointerLeave={() => setDrin(false)}
    >
      {seite ? (
        <>
          <div className="w-[284px] shrink-0">{spalte}</div>
          <div className="min-w-0 flex-1">{seite(stand)}</div>
        </>
      ) : (
        spalte
      )}
    </div>
  )
}

/**
 * How many pictures: a bar of its own – „Aufnahmen“ on the left, in the rest the number between two
 * arrows (one less, one more). A click on the number selects it: one digit typed is taken at once
 * (kept inside min … max); Escape or clicking away leaves it as it was.
 */
function AnzahlLeiste({
  text,
  anzahl,
  min,
  max,
  farbe,
  disabled,
  onChange,
}: {
  text: string
  anzahl: number
  min: number
  max: number
  farbe: string
  disabled?: boolean
  onChange: (n: number) => void
}) {
  const [tippt, setTippt] = useState(false)
  const pfeil =
    "flex size-7 items-center justify-center rounded-full text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
  return (
    <div className="flex h-9 items-center rounded-full border border-white/12 bg-black/25 pr-1 pl-3">
      <span className="shrink-0 text-q-caption-sm-regular text-q-text-secondary">
        {text}
      </span>
      <div className="flex flex-1 items-center justify-center gap-1">
        <button
          type="button"
          aria-label={`Eine ${text.replace(/n$/, "")} weniger`}
          disabled={disabled || anzahl <= min}
          onClick={() => onChange(anzahl - 1)}
          className={pfeil}
        >
          <ChevronLeft className="size-4" />
        </button>
        {tippt ? (
          <input
            autoFocus
            inputMode="numeric"
            aria-label={`Zahl der ${text} (${min} bis ${max})`}
            defaultValue={anzahl}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={() => setTippt(false)}
            onKeyDown={(event) => {
              if (event.key === "Escape" || event.key === "Enter") {
                event.preventDefault()
                setTippt(false)
                return
              }
              // one digit is the whole number: taken at once
              if (/^[0-9]$/.test(event.key)) {
                event.preventDefault()
                onChange(Number(event.key))
                setTippt(false)
                return
              }
              if (event.key !== "Tab") event.preventDefault()
            }}
            className="h-7 w-9 rounded-md bg-black/40 text-center text-[15px] font-bold text-foreground tabular-nums outline-none"
            style={{
              boxShadow: `0 0 0 2px ${mitAlpha(farbe, 0.8)}`,
            }}
          />
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setTippt(true)}
            title={`Klicken und eine Zahl von ${min} bis ${max} tippen`}
            aria-label={`${anzahl} ${text} – ändern`}
            className="h-7 w-9 rounded-md text-center text-[15px] font-bold text-foreground tabular-nums transition-colors hover:bg-white/10 disabled:opacity-50"
          >
            {anzahl}
          </button>
        )}
        <button
          type="button"
          aria-label={`Eine ${text.replace(/n$/, "")} mehr`}
          disabled={disabled || anzahl >= max}
          onClick={() => onChange(anzahl + 1)}
          className={pfeil}
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  )
}
