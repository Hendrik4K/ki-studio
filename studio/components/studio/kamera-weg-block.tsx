"use client"

import { Link, Unlink } from "lucide-react"
import { Fragment } from "react"

import type { Flow, FlowBlock } from "@/lib/studio/fashion-flow"
import {
  ketteAn,
  ketteAus,
  ketteGewechselt,
  KETTEN_KEYFRAMES,
  kettenPaare,
} from "@/lib/studio/kamera-kette"
import type { KettenStand } from "@/lib/studio/kamera-kette"
import {
  ANZAHL_MAX,
  ANZAHL_MIN,
  artVon,
  ausschnittVon,
  KAMERA_ARTEN,
  KETTEN_FARBEN,
  meterText,
  mmVon,
  perspektiveVon,
  punkteVon,
  runden,
  STANDORT_M,
  verteilen,
} from "@/lib/studio/kamera-weg"
import type { KameraModus } from "@/lib/studio/kamera-weg"
import { cn } from "@/lib/utils"

import {
  EINSTELL_ORANGE,
  gleichmaessig,
  LEISTE_BREITE as W,
  leisteX,
  mitAlpha,
  PunkteLeiste,
} from "./punkte-leiste"
import type { LeistenArt, LeistenStand } from "./punkte-leiste"

/** Kamera wandert: the points purple, the camera and its field of view a lighter purple */
const LILA = "#a855f7"
const LILA_HELL = "#d8b4fe"
/** Objektiv wechselt: the points blue – the focal length at the lens and the distance lens – sensor
    light up in the same blue */
const BLAU = "#38bdf8"

/** Kamera wandert: the bar runs from 3.3 m (left) to the person (right). 80 % of it is even – the
    camera in the drawing stands right over its point; the last 20 % stretch 0.66 … 0.3 m, so the
    points go all the way to the right and the last centimetres can be set finer (Hendrik 19.11.2026). */
const WANDER_SKALA: [number, number] = [3.3, 0]
const GLEICH_BIS = 0.8
const NAH_M = 3.3 * (1 - GLEICH_BIS)
const wanderAnteil = (m: number) => {
  if (m >= NAH_M) return gleichmaessig({ skala: WANDER_SKALA }, m)
  const min = KAMERA_ARTEN.wandert.min
  return GLEICH_BIS + ((NAH_M - m) / (NAH_M - min)) * (1 - GLEICH_BIS)
}
const wanderWert = (t: number) => {
  if (t <= GLEICH_BIS) return 3.3 * (1 - t)
  const min = KAMERA_ARTEN.wandert.min
  return NAH_M - ((t - GLEICH_BIS) / (1 - GLEICH_BIS)) * (NAH_M - min)
}

const LEISTEN: Record<KameraModus, LeistenArt> = {
  wandert: {
    titel: KAMERA_ARTEN.wandert.titel,
    min: KAMERA_ARTEN.wandert.min,
    max: KAMERA_ARTEN.wandert.max,
    // the person on the right (0 m), the camera comes from the left (Hendrik 19.11.2026)
    skala: WANDER_SKALA,
    zuAnteil: wanderAnteil,
    zuWert: wanderWert,
    abstand: KAMERA_ARTEN.wandert.abstand,
    schritt: 0.05,
    runden: (wert) => runden("wandert", wert),
    text: meterText,
    erklaerung: (wert) => {
      const mm = mmVon("wandert", wert)
      return (
        <>
          <span className="font-semibold whitespace-nowrap text-foreground">
            {meterText(wert)} · {mm} mm
          </span>
          {` – ${artVon(mm)}: ${perspektiveVon(wert)}`}
        </>
      )
    },
    zahlen: [0.5, 1, 1.5, 2, 2.5, 3].map((m) => ({
      wert: m,
      text: m === 3 ? "3 m" : String(m).replace(".", ","),
    })),
    // purple – the camera above is a lighter purple: they belong together (Hendrik 19.11.2026)
    farbe: LILA,
    anzahlMin: ANZAHL_MIN,
    anzahlMax: ANZAHL_MAX,
    verteilen: (n) => verteilen("wandert", n),
  },
  objektiv: {
    titel: KAMERA_ARTEN.objektiv.titel,
    min: KAMERA_ARTEN.objektiv.min,
    max: KAMERA_ARTEN.objektiv.max,
    skala: [0, 210],
    abstand: KAMERA_ARTEN.objektiv.abstand,
    schritt: 1,
    runden: (wert) => runden("objektiv", wert),
    text: (wert) => `${Math.round(wert)} mm`,
    erklaerung: (wert) => {
      const mm = Math.round(wert)
      return (
        <>
          <span className="font-semibold whitespace-nowrap text-foreground">
            {mm} mm
          </span>
          {` – ${artVon(mm)} aus ${meterText(STANDORT_M)}: ${ausschnittVon(mm)}`}
        </>
      )
    },
    zahlen: [24, 50, 85, 135, 200].map((mm) => ({
      wert: mm,
      text: mm === 200 ? "200 mm" : String(mm),
    })),
    farbe: BLAU,
    anzahlMin: ANZAHL_MIN,
    anzahlMax: ANZAHL_MAX,
    verteilen: (n) => verteilen("objektiv", n),
  },
}
/** where a value stands in the drawing: Objektiv like its bar; Kamera wandert in real metres – the
    camera stops before the person while its point goes on to the bar's end */
const xVon = (modus: KameraModus, wert: number) =>
  modus === "wandert"
    ? leisteX({ skala: WANDER_SKALA }, wert)
    : leisteX(LEISTEN.objektiv, wert)

/** a soft glow in a colour, for what lights up together with its point */
const glimmen = (farbe: string, an: boolean) =>
  an ? `drop-shadow(0 0 4px ${mitAlpha(farbe, 0.95)})` : "none"

/**
 * Baustein „Kamera wandert“ / „Objektiv wechselt“ (Brennweiten-Studio, Hendrik 19.11.2026): the
 * switch for its series, then the PunkteLeiste – above it a small drawing: the person and the camera
 * walking up to her, or the camera's lens moving in front of its sensor, always over the point it
 * shows. Every point is one picture of the series. Objektiv wechselt has the person big on the right,
 * with what of her fits into the picture.
 *
 * Chained (`kette`, Hendrik 20.11.2026): every camera point has a colour of its own and a click
 * chooses it; Objektiv wechselt shows only the chosen picture's focal length, in its colour, set
 * freely – the distance comes from the camera point.
 */
export function KameraWegEditor({
  block,
  modus,
  disabled,
  onPatch,
  kette,
}: {
  block: FlowBlock
  modus: KameraModus
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
  /** the two blocks chained (see kamera-kette.ts) */
  kette?: KettenStand
}) {
  const art = KAMERA_ARTEN[modus]
  const aus = !!block.off
  const neu = { status: "idle" as const, error: undefined }
  const farben = kette
    ? kette.abstaende.map((_, i) => KETTEN_FARBEN[i % KETTEN_FARBEN.length])
    : undefined
  const wahlFarbe = kette ? farben![kette.wahl] : undefined
  // chained, Objektiv wechselt: the chosen picture's distance and focal length
  const abstand = kette ? kette.abstaende[kette.wahl] : STANDORT_M
  const brennweite = kette ? kette.brennweiten[kette.wahl] : 0

  const leiste =
    kette && modus === "wandert" ? (
      <PunkteLeiste
        art={{
          ...LEISTEN.wandert,
          // chained, the focal length is the Objektiv block's: the distance alone makes the perspective
          erklaerung: (wert) => (
            <>
              <span className="font-semibold whitespace-nowrap text-foreground">
                {meterText(wert)}
              </span>
              {` – ${perspektiveVon(wert)}`}
            </>
          ),
        }}
        punkte={kette.abstaende}
        farben={farben}
        disabled={disabled || aus}
        onChange={(kameraPunkte) => onPatch({ kameraPunkte, ...neu })}
        onWahl={(i) => i !== kette.wahl && onPatch({ kettenWahl: i })}
        ruhe={kette.wahl}
        ohneWelle
        bild={(stand) => (
          <WanderBild
            stand={stand}
            farben={farben}
            brennweite={kette.brennweiten[stand.index]}
          />
        )}
      />
    ) : kette ? (
      <PunkteLeiste
        // a new chosen picture: its point comes in, in its colour
        key={kette.wahl}
        art={{
          ...LEISTEN.objektiv,
          farbe: wahlFarbe,
          anzahlMin: 1,
          anzahlMax: 1,
          verteilen: () => [brennweite],
          anzahlText: `Aufnahme ${kette.wahl + 1} · Kamera ${meterText(abstand)} entfernt`,
          erklaerung: (wert) => {
            const mm = Math.round(wert)
            return (
              <>
                <span className="font-semibold whitespace-nowrap text-foreground">
                  {mm} mm
                </span>
                {` – ${artVon(mm)} aus ${meterText(abstand)}: ${ausschnittVon(mm, abstand)}`}
              </>
            )
          },
        }}
        punkte={[brennweite]}
        disabled={disabled || aus}
        onChange={([mm]) =>
          onPatch({
            kameraPunkte: kette.brennweiten.map((b, i) =>
              i === kette.wahl ? mm : b
            ),
            ...neu,
          })
        }
        ohneWelle
        bild={(stand) => <ObjektivBild stand={stand} farbe={wahlFarbe} />}
        seite={(stand) => (
          <PersonRahmen stand={stand} meter={abstand} farbe={wahlFarbe} />
        )}
      />
    ) : (
      <PunkteLeiste
        art={LEISTEN[modus]}
        punkte={punkteVon(modus, block.kameraPunkte)}
        disabled={disabled || aus}
        onChange={(kameraPunkte) => onPatch({ kameraPunkte, ...neu })}
        ruhe={modus === "wandert" ? -1 : 0}
        // no wave moving the camera or the lens by itself: it only confused (Hendrik 20.11.2026)
        ohneWelle
        bild={(stand) =>
          modus === "wandert" ? (
            <WanderBild stand={stand} />
          ) : (
            <ObjektivBild stand={stand} />
          )
        }
        seite={
          modus === "objektiv"
            ? (stand) => <PersonRahmen stand={stand} />
            : undefined
        }
      />
    )

  return (
    <div className={cn("flex flex-col gap-2", aus && "grayscale")}>
      {/* what the bar sets – on the line of the output („Kamera“ / „Objektiv“) on the right; what
          stays the same is left to the title (Hendrik 19.11.2026) */}
      <p className="-mt-[23px] truncate pr-16 text-[17px] leading-6 font-extrabold tracking-tight text-foreground">
        {art.leiste}
        {kette && modus === "objektiv" ? (
          // chained: whose focal length it is – in that picture's colour
          <span
            className="ml-2 text-[13px] font-bold tracking-normal transition-colors duration-500"
            style={{ color: wahlFarbe }}
          >
            · Aufnahme {kette.wahl + 1}
          </span>
        ) : null}
        {aus && (
          <span className="ml-1.5 text-xs font-normal tracking-normal text-q-text-secondary">
            · aus, wird nicht gerendert
          </span>
        )}
      </p>
      {leiste}
    </div>
  )
}

/** The series on or off – in the block's header, left of its title (Hendrik 19.11.2026). */
export function ReiheSchalter({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const aus = !!block.off
  const titel =
    KAMERA_ARTEN[block.kind === "kamerawandert" ? "wandert" : "objektiv"].titel
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!aus}
      aria-label={`${titel} ${aus ? "einschalten" : "ausschalten"}`}
      title={aus ? "Reihe einschalten" : "Reihe ausschalten"}
      disabled={disabled}
      // the header moves the block: the switch only switches
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => onPatch({ off: !aus, status: "idle", error: undefined })}
      className={cn(
        "relative z-10 h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors disabled:opacity-50",
        aus ? "bg-white/15" : "bg-[#e87d0d]"
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform",
          !aus && "translate-x-4"
        )}
      />
    </button>
  )
}

/**
 * The chain between „Kamera wandert“ and „Objektiv wechselt“ (Hendrik 20.11.2026): a line from one
 * block's output to the other's, a chain button in its middle. Chained, the line is orange and the
 * two make one series – each distance with a focal length of its own (kamera-kette.ts); the links
 * into the Vergleich blink while it changes.
 */
export function KameraKetten({
  flow,
  punktVon,
  disabled,
  onPatch,
}: {
  flow: Pick<Flow, "blocks" | "links">
  /** where a block's output is on the canvas */
  punktVon: (block: FlowBlock) => { x: number; y: number }
  disabled: boolean
  /** several blocks at once – one step back takes them all */
  onPatch: (patches: [string, Partial<FlowBlock>][]) => void
}) {
  const paare = kettenPaare(flow)
  if (!paare.length) return null
  return (
    <>
      <style>{KETTEN_KEYFRAMES}</style>
      {paare.map((paar) => {
        const a = punktVon(paar.wandert)
        const b = punktVon(paar.objektiv)
        const an = !!paar.reihe.kameraKette
        // the chain link of the Blender-Modell's little blocks (blender-model-block.tsx, Hendrik 22.11.2026,
        // Runde 4, Punkt 14) instead of the flat link
        const Icon = an ? Link : Unlink
        // the chain link stands free on the line (Hendrik 22.11.2026, Runde 2, Punkt 14): the line
        // leaves a gap for it instead of a dark disc behind it
        const mitte = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        const laenge = Math.hypot(b.x - a.x, b.y - a.y)
        const luecke = Math.min(15, laenge / 2)
        const ux = laenge ? (b.x - a.x) / laenge : 0
        const uy = laenge ? (b.y - a.y) / laenge : 0
        const stuecke = [
          [a, { x: mitte.x - ux * luecke, y: mitte.y - uy * luecke }],
          [{ x: mitte.x + ux * luecke, y: mitte.y + uy * luecke }, b],
        ] as const
        return (
          <Fragment key={paar.reihe.id}>
            <svg
              aria-hidden
              className="pointer-events-none absolute top-0 left-0 overflow-visible"
              width={1}
              height={1}
            >
              {stuecke.map(([von, bis], i) => (
                <line
                  key={i}
                  x1={von.x}
                  y1={von.y}
                  x2={bis.x}
                  y2={bis.y}
                  stroke={an ? EINSTELL_ORANGE : "rgba(255,255,255,0.22)"}
                  strokeWidth={an ? 2 : 1.5}
                  strokeDasharray={an ? undefined : "4 5"}
                  strokeLinecap="round"
                  style={{
                    filter: an
                      ? `drop-shadow(0 0 4px ${mitAlpha(EINSTELL_ORANGE, 0.7)})`
                      : "none",
                    transition: "stroke 0.4s, filter 0.4s",
                  }}
                />
              ))}
            </svg>
            <button
              type="button"
              role="switch"
              aria-checked={an}
              aria-label={
                an
                  ? "Kette lösen: Kamera wandert und Objektiv wechselt wieder als zwei Reihen"
                  : "Verketten: Kamera wandert und Objektiv wechselt als eine Reihe, jeder Abstand mit eigener Brennweite"
              }
              title={
                an
                  ? "Verkettet: eine Reihe „Kamera wandert + Brennweite“ – klicken zum Lösen"
                  : "Verketten: eine Reihe, jeder Abstand mit eigener Brennweite – einfache Kamerafahrten"
              }
              disabled={disabled}
              // the canvas pans on a press: the chain only switches
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => {
                ketteGewechselt(paar.reihe.id, !an)
                onPatch(an ? ketteAus(paar) : ketteAn(paar))
              }}
              className={cn(
                // no disc and no rim (Hendrik 22.11.2026, Punkt 14): chained a strong orange link,
                // loose a strong white broken one
                "absolute z-20 flex size-8 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full transition-[color,filter,transform] duration-300 hover:scale-110 disabled:cursor-default disabled:opacity-50",
                an
                  ? "text-[#ff8a1a] drop-shadow-[0_0_6px_rgba(232,125,13,0.7)]"
                  : "text-white"
              )}
              style={{ left: mitte.x, top: mitte.y }}
            >
              <Icon className="size-5" strokeWidth={2.5} />
            </button>
          </Fragment>
        )
      })}
    </>
  )
}

/** a small camera seen from the side, its lens to the right (at x 8) */
function KameraForm({ farbe }: { farbe: string }) {
  return (
    <g transform="scale(-1 1)">
      <rect x={-2} y={-9} width={20} height={14} rx={2.5} fill={farbe} />
      <rect x={4} y={-12} width={8} height={4} rx={1} fill={farbe} />
      <rect x={-8} y={-6} width={7} height={8} rx={1.5} fill={farbe} />
    </g>
  )
}

/** a small standing person, her eyes at (0, 0) */
function PersonForm() {
  return (
    <g fill="rgba(255,255,255,0.75)">
      <circle cx={0} cy={0} r={5} />
      <path d="M -6 7 Q 0 4 6 7 L 7 30 L 3 30 L 2 52 L -2 52 L -3 30 L -7 30 Z" />
    </g>
  )
}

/**
 * Kamera wandert: the person on the right, the camera coming from the left – in real metres, so it
 * stops before her. Its field of view always just takes in head and shoulders – farther away it gets
 * narrower (longer focal length), close up wide (wide angle): the head stays the same size. Over the
 * camera its distance; it lights up purple with its point. The purple marks on the floor (one per
 * point) go while a point is moved.
 */
function WanderBild({
  stand,
  farben,
  brennweite,
}: {
  stand: LeistenStand
  /** chained: one colour per point – the camera takes its point's */
  farben?: string[]
  /** chained: the focal length of the point shown – the field of view follows it */
  brennweite?: number
}) {
  const { wert, punkte, sofort, leuchtet, index } = stand
  const punkt = farben?.[index] ?? LILA
  const hell = farben?.[index] ?? LILA_HELL
  const H = 80
  const auge = 26
  const boden = 76
  const px = xVon("wandert", 0)
  const kx = xVon("wandert", wert)
  const mm = brennweite ? Math.round(brennweite) : mmVon("wandert", wert)
  // what fits in at her (36 mm sensor): head and shoulders, 0.55 m, while the head stays the same size;
  // chained, as much as this focal length takes in – drawn 34 px per metre upwards
  const halb = Math.min(32, Math.max(2, ((wert * 36) / mm) * 34 * 0.5))
  const uebergang = sofort ? "none" : "transform 0.45s ease"
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="block w-full overflow-visible"
      role="img"
      aria-label={`Die Kamera steht ${meterText(wert)} vor der Person, mit ${mm} mm`}
    >
      <line
        x1={0}
        x2={W}
        y1={boden}
        y2={boden}
        stroke="rgba(255,255,255,0.12)"
      />
      <g
        className="transition-opacity duration-300"
        style={{ opacity: sofort ? 0 : 1 }}
      >
        {punkte.map((p, i) => (
          <line
            key={i}
            x1={xVon("wandert", p)}
            x2={xVon("wandert", p)}
            y1={boden - 3}
            y2={boden + 3}
            stroke={mitAlpha(farben?.[i] ?? LILA, 0.8)}
          />
        ))}
      </g>
      <g transform={`translate(${px} ${auge - 2})`}>
        <PersonForm />
      </g>
      <g style={{ transform: `translateX(${kx}px)`, transition: uebergang }}>
        {/* the field of view: from the lens to head and shoulders */}
        <path
          d={`M 8 ${auge} L ${px - kx - 8} ${auge - halb} L ${px - kx - 8} ${auge + halb} Z`}
          fill={mitAlpha(hell, leuchtet ? 0.22 : 0.14)}
          stroke={mitAlpha(hell, 0.6)}
          strokeWidth={0.8}
          style={{ transition: sofort ? "none" : "d 0.45s ease, fill 0.5s" }}
        />
        <g
          transform={`translate(0 ${auge})`}
          style={{
            filter: glimmen(hell, leuchtet),
            transition: "filter 0.5s",
          }}
        >
          <KameraForm farbe={hell} />
        </g>
        <line
          x1={-4}
          x2={-4}
          y1={auge + 7}
          y2={boden}
          stroke={mitAlpha(hell, 0.6)}
          strokeDasharray="2 2"
        />
        <text
          x={-4}
          y={auge - 15}
          textAnchor="middle"
          fill={leuchtet || farben ? hell : "white"}
          className="text-[10px] font-bold"
          style={{
            filter: glimmen(punkt, leuchtet),
            transition: "fill 0.5s, filter 0.5s",
          }}
        >
          {brennweite ? `${meterText(wert)} · ${mm} mm` : meterText(wert)}
        </text>
      </g>
    </svg>
  )
}

/**
 * Objektiv wechselt: the camera's inside, big – the sensor on the left, the lens above the bar where
 * its point is: the focal length is about how far the lens stands in front of the sensor (focused far
 * away). The focal length over the lens and the line lens – sensor are blue and light up with the
 * point: this distance is meant.
 */
function ObjektivBild({
  stand,
  farbe = BLAU,
}: {
  stand: LeistenStand
  /** chained: the chosen picture's colour instead of blue */
  farbe?: string
}) {
  const { wert, punkte, sofort, leuchtet } = stand
  const H = 82
  const achse = 44
  const sx = xVon("objektiv", 0)
  const lx = xVon("objektiv", wert)
  const uebergang = sofort ? "none" : "transform 0.45s ease"
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="block w-full overflow-visible"
      role="img"
      aria-label={`Objektiv mit ${Math.round(wert)} mm, die Linse steht ${Math.round(wert)} mm vor dem Sensor der Kamera`}
    >
      {/* the optical axis */}
      <line
        x1={sx}
        x2={W}
        y1={achse}
        y2={achse}
        stroke="rgba(255,255,255,0.15)"
        strokeDasharray="3 3"
      />
      <g
        className="transition-opacity duration-300"
        style={{ opacity: sofort ? 0 : 1 }}
      >
        {punkte.map((p, i) => (
          <line
            key={i}
            x1={xVon("objektiv", p)}
            x2={xVon("objektiv", p)}
            y1={H - 4}
            y2={H}
            stroke={mitAlpha(farbe, 0.7)}
          />
        ))}
      </g>
      <rect
        x={sx - 3}
        y={achse - 16}
        width={5}
        height={32}
        rx={1}
        fill="rgba(255,255,255,0.8)"
      />
      {/* the sensor is the camera's back – written upright beside it (Hendrik 19.11.2026) */}
      <text
        x={sx - 7}
        y={achse}
        textAnchor="middle"
        dominantBaseline="central"
        transform={`rotate(-90 ${sx - 7} ${achse})`}
        className="fill-white/50 text-[9px]"
      >
        Kamera
      </text>
      {/* the distance lens – sensor: what the focal length means */}
      <line
        x1={sx + 2}
        x2={lx}
        y1={achse - 20}
        y2={achse - 20}
        stroke={farbe}
        strokeWidth={leuchtet ? 2 : 1.2}
        style={{
          filter: glimmen(farbe, leuchtet),
          transition: sofort
            ? "none"
            : "x2 0.45s ease, stroke-width 0.5s, filter 0.5s",
        }}
      />
      <g style={{ transform: `translateX(${lx}px)`, transition: uebergang }}>
        {/* light from far away: parallel in, meeting on the sensor */}
        <path
          d={`M 0 ${achse - 18} L ${sx - lx + 1} ${achse} M 0 ${achse + 18} L ${sx - lx + 1} ${achse}`}
          stroke="rgba(190,225,255,0.45)"
          strokeWidth={1}
          fill="none"
          style={{ transition: sofort ? "none" : "d 0.45s ease" }}
        />
        <path
          d={`M 0 ${achse - 22} Q 7 ${achse} 0 ${achse + 22} Q -7 ${achse} 0 ${achse - 22} Z`}
          fill="rgba(140,200,255,0.35)"
          stroke="rgba(190,225,255,0.9)"
          strokeWidth={1}
        />
        <text
          x={0}
          y={achse - 27}
          textAnchor="middle"
          fill={farbe}
          className="text-[11px] font-bold"
          style={{
            filter: glimmen(farbe, leuchtet),
            transition: "filter 0.5s",
          }}
        >
          {Math.round(wert)} mm
        </text>
      </g>
    </svg>
  )
}

/**
 * Objektiv wechselt, on the right: the person 2 m away and the frame of the picture – what of her
 * fits in with this focal length (36 mm sensor, upright 4 : 5, the camera aimed at the middle of the
 * portrait frame). The frame lights up with its point.
 *
 * Hendrik 20.11.2026: the window ends with „Aufnahmen“ – its drawing no longer sets its height – her
 * eyes stand at the height of the lens' axis on the left, and what fits in is written big and blue
 * under her feet.
 */
function PersonRahmen({
  stand,
  meter = STANDORT_M,
  farbe = BLAU,
}: {
  stand: LeistenStand
  /** how far the camera stands – chained, the chosen camera point's distance */
  meter?: number
  farbe?: string
}) {
  const { wert, sofort, leuchtet } = stand
  const B = 100
  const H = 230
  const S = 80 // px per metre
  const auge = 38 // the eyes: as high as the axis of the lens in the drawing on the left
  const boden = auge + 1.6 * S
  const mitte = 1.47 // m: the middle of the portrait frame, about the eyes
  const hoch = ((meter * 36) / wert) * S
  const breit = hoch * 0.8
  const oben = boden - mitte * S - hoch / 2
  const k = (1.6 * S) / 52
  const orange = "#e87d0d"
  return (
    <div className="relative h-full overflow-hidden rounded-lg border border-white/10 bg-black/25">
      <svg
        viewBox={`0 0 ${B} ${H}`}
        preserveAspectRatio="xMidYMin meet"
        className="absolute inset-1 h-[calc(100%-0.5rem)] w-[calc(100%-0.5rem)]"
        role="img"
        aria-label={`Was mit ${Math.round(wert)} mm aus ${meterText(meter)} aufs Bild passt: ${ausschnittVon(wert, meter)}`}
      >
        <line
          x1={0}
          x2={B}
          y1={boden}
          y2={boden}
          stroke="rgba(255,255,255,0.15)"
        />
        <g transform={`translate(${B / 2} ${auge}) scale(${k})`}>
          <PersonForm />
        </g>
        <rect
          x={B / 2 - breit / 2}
          y={oben}
          width={breit}
          height={hoch}
          rx={1.5}
          fill={mitAlpha(orange, leuchtet ? 0.16 : 0.1)}
          stroke={orange}
          strokeWidth={leuchtet ? 1.8 : 1.2}
          style={{
            filter: glimmen(orange, leuchtet),
            transition: sofort
              ? "fill 0.5s, stroke-width 0.5s, filter 0.5s"
              : "x 0.45s ease, y 0.45s ease, width 0.45s ease, height 0.45s ease, fill 0.5s, stroke-width 0.5s, filter 0.5s",
          }}
        />
        {/* how far she stands, upright on her right (Hendrik 19.11.2026) */}
        <text
          x={B - 7}
          y={boden - 0.8 * S}
          textAnchor="middle"
          dominantBaseline="central"
          transform={`rotate(-90 ${B - 7} ${boden - 0.8 * S})`}
          paintOrder="stroke"
          stroke="rgba(0,0,0,0.7)"
          strokeWidth={3}
          className="fill-white/50 text-[9px]"
        >
          {meterText(meter)} entfernt
        </text>
        {/* what of her fits in: big and blue under her feet, lighting up with its point */}
        <text
          x={B / 2}
          y={boden + 26}
          textAnchor="middle"
          fill={farbe}
          className="text-[13px] font-extrabold"
          style={{
            filter: glimmen(farbe, leuchtet),
            transition: "filter 0.5s",
          }}
        >
          {ausschnittVon(wert, meter).split(" – ")[0]}
        </text>
      </svg>
    </div>
  )
}
