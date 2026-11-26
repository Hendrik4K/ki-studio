"use client"

import { useEffect, useId, useState } from "react"
import { Star } from "lucide-react"

import { useDockSettings } from "@/generation/stores/dock-settings"

import { nominalGb, useSystem, type Throttle } from "@/lib/studio/use-system"
import { cn } from "@/lib/utils"

import { Ticker } from "./ticker"

/**
 * SystemGauges — live load of this PC beside the Generate button: one gauge for
 * the graphics card and one for the processor (both green), each a 240° arc
 * whose opening points down like Pac-Man's mouth, with grey marks at every eighth (¼, ½, ¾ and the end longer),
 * half and three quarters. The needle pivots in the mouth's corner; below it sit
 * the name and temperature, right under that a violet memory bar (VRAM under the
 * GPU, RAM under the CPU). The arc's leading end blushes red as the part nears its
 * temperature limit, and its temperature reads red over the last 10 °C before
 * throttling. On the needle's pivot a yellow star appears at the power limit and a
 * flickering flame while it throttles from heat (the flame wins when both hold; same
 * flame as the Gold-Settings panel tacho, before a red arrow); hovering one swaps the
 * memory bar for an info bar (scrolling when long). Hovering a memory bar shows
 * module temperature and memory type. All values come from the local bridge
 * (`useSystem`).
 */

// The needle (26 px) never reaches below 13 px under the pivot, so the label row
// at 22 px can be as wide as it likes without the needle crossing it.
// Ends right under the name row, so the memory bar sits directly beneath it.
const SIZE = { w: 100, h: 75 }
const CX = SIZE.w / 2
const CY = 40
const R = 36
const STROKE = 6
const START = 150 // degrees, screen coordinates (0 = right, 90 = down)
const SWEEP = 240 // leaves a 120° mouth pointing down
const SEGMENTS = 60
// every eighth: ¼, ½, ¾ and the end (bottom right) as main marks, the eighths between them shorter and fainter
const TICKS = [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1]

const HOT = [248, 113, 113] as const // red-400
// Both performance arcs are green; the memory bars below them violet.
const COLORS = {
  gpu: [52, 211, 153] as const, // emerald-400
  cpu: [52, 211, 153] as const,
}
const MEMORY: Rgb = [167, 139, 250] // violet-400

type Rgb = readonly [number, number, number]

function mix(a: Rgb, b: Rgb, t: number): string {
  const c = a.map((v, i) => Math.round(v + (b[i]! - v) * t))
  return `rgb(${c[0]} ${c[1]} ${c[2]})`
}

function point(deg: number, radius = R): [number, number] {
  const rad = (deg * Math.PI) / 180
  return [CX + radius * Math.cos(rad), CY + radius * Math.sin(rad)]
}

function arc(from: number, to: number): string {
  const [x1, y1] = point(from)
  const [x2, y2] = point(to)
  const large = to - from > 180 ? 1 : 0
  return `M ${x1} ${y1} A ${R} ${R} 0 ${large} 1 ${x2} ${y2}`
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))

/** "9.8 GB" German style: 9,8 */
function gb(bytes: number): string {
  return (bytes / 2 ** 30).toLocaleString("de-DE", {
    maximumFractionDigits: bytes / 2 ** 30 < 10 ? 1 : 0,
  })
}

function degrees(value: number | null): string {
  return value == null ? "–" : `${Math.round(value)} °C`
}

function ghz(mhz: number): string {
  return (mhz / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 })
}

function Arc({
  load,
  heat,
  color,
}: {
  load: number
  heat: number
  color: Rgb
}) {
  const fill = clamp(load / 100)
  const end = START + SWEEP * fill
  const step = SWEEP / SEGMENTS
  const parts: { from: number; to: number; color: string }[] = []
  for (let from = START; from < end - 0.01; from += step) {
    const to = Math.min(from + step, end)
    // Only the leading end blushes: the last half of the filled part, more the hotter it runs.
    const along = (to - START) / (end - START)
    const t = heat * 0.85 * clamp((along - 0.5) / 0.5) ** 1.5
    parts.push({ from, to, color: mix(color, HOT, t) })
  }
  const first = parts[0]
  const last = parts[parts.length - 1]
  const inner = R - STROKE / 2 - 2
  return (
    <>
      <path
        d={arc(START, START + SWEEP)}
        fill="none"
        stroke="rgb(255 255 255 / 0.08)"
        strokeWidth={STROKE}
        strokeLinecap="round"
      />
      {/* Grey marks inside the arc at ¼, ½ (a little longer) and ¾, short faint ones at the eighths between. */}
      {TICKS.map((tick) => {
        const deg = START + SWEEP * tick
        const [x1, y1] = point(deg, inner)
        const main = tick % 0.25 === 0
        const [x2, y2] = point(deg, inner - (tick === 0.5 ? 6 : main ? 4 : 2.5))
        return (
          <line
            key={tick}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={`rgb(255 255 255 / ${main ? 0.25 : 0.16})`}
            strokeWidth={main ? 1.5 : 1}
            strokeLinecap="round"
          />
        )
      })}
      {parts.map((p) => (
        <path
          key={p.from}
          d={arc(p.from, p.to + 0.3)}
          fill="none"
          stroke={p.color}
          strokeWidth={STROKE}
        />
      ))}
      {/* round caps drawn as dots, so the butt-ended segments don't overlap */}
      {first && last ? (
        <>
          <circle
            cx={point(START)[0]}
            cy={point(START)[1]}
            r={STROKE / 2}
            fill={first.color}
          />
          <circle
            cx={point(end)[0]}
            cy={point(end)[1]}
            r={STROKE / 2}
            fill={last.color}
          />
        </>
      ) : null}
    </>
  )
}

function Needle({ load }: { load: number }) {
  const angle = START + SWEEP * clamp(load / 100)
  return (
    <g
      className="transition-transform duration-700 ease-out motion-reduce:transition-none"
      style={{
        transform: `rotate(${angle}deg)`,
        transformOrigin: `${CX}px ${CY}px`,
      }}
    >
      <line
        x1={CX - 4}
        y1={CY}
        x2={CX + R - 10}
        y2={CY}
        stroke="rgb(255 255 255 / 0.9)"
        strokeWidth={2}
        strokeLinecap="round"
      />
    </g>
  )
}

const TEXT: Rgb = [232, 232, 236]

/** "GPU | 46 °C" under the pivot; the temperature turns from white to red over the
    last 10 °C before the part throttles. */
function NameRow({
  label,
  temp,
  near,
}: {
  label: string
  temp: number | null
  near: number
}) {
  return (
    <div className="absolute inset-x-[-12px] top-[62px] flex items-center justify-center gap-1.5 text-[10px] leading-3 whitespace-nowrap">
      <span className="font-semibold tracking-wide text-muted-foreground">
        {label}
      </span>
      <span className="h-2.5 w-px bg-white/20" aria-hidden />
      <span
        className="tabular-nums transition-colors duration-700"
        style={{ color: mix(TEXT, HOT, clamp(near)) }}
      >
        {degrees(temp)}
      </span>
    </div>
  )
}

type Reason = "thermal" | "power"

function thermalText(thermal: NonNullable<Throttle["thermal"]>): string {
  const over = thermal.over
  const where = thermal.sensor ? `${thermal.sensor}: ` : ""
  const limit =
    thermal.max != null ? ` · Grenze ${Math.round(thermal.max)} °C` : ""
  return over != null && over >= 1
    ? `${where}${Math.round(over)} °C zu viel${limit}`
    : `${where}am Temperaturlimit${limit}`
}

function Gauge({
  label,
  load,
  temp,
  heat,
  near,
  throttle,
  powerText,
  color,
  memory,
}: {
  label: string
  load: number | null
  temp: number | null
  heat: number
  near: number
  throttle: Throttle
  /** shown while hovering the star, e.g. "Leistungsgrenze erreicht · 212 von 212 W" */
  powerText: string
  color: Rgb
  memory: {
    label: string
    used: number
    total: number
    temp: number | null
    type: string | null
  } | null
}) {
  const [hovered, setHovered] = useState<Reason | null>(null)
  const [memoryHovered, setMemoryHovered] = useState(false)
  const value = load ?? 0
  const memoryFill =
    memory && memory.total ? clamp(memory.used / memory.total) : 0
  // An info only while its sign is still there.
  const info =
    hovered === "thermal" && throttle.thermal
      ? {
          text: thermalText(throttle.thermal),
          tone: "bg-red-500/20 border-red-400/40 text-red-100",
        }
      : hovered === "power" && throttle.power
        ? {
            text: powerText,
            tone: "bg-amber-400/15 border-amber-300/40 text-amber-50",
          }
        : null
  const memoryDetail = memory
    ? [memory.temp != null ? degrees(memory.temp) : null, memory.type]
        .filter(Boolean)
        .join(" | ")
    : ""
  const hover = (reason: Reason) => ({
    tabIndex: 0,
    onMouseEnter: () => setHovered(reason),
    onMouseLeave: () => setHovered(null),
    onFocus: () => setHovered(reason),
    onBlur: () => setHovered(null),
  })

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: SIZE.w, height: SIZE.h }}>
        <svg
          width={SIZE.w}
          height={SIZE.h}
          viewBox={`0 0 ${SIZE.w} ${SIZE.h}`}
          className="absolute inset-0"
          aria-hidden
        >
          <Arc load={value} heat={heat} color={color} />
          <Needle load={value} />
          {throttle.power || throttle.thermal ? null : (
            <circle cx={CX} cy={CY} r={3.5} fill="rgb(255 255 255 / 0.9)" />
          )}
        </svg>
        <NameRow label={label} temp={temp} near={near} />
        {/* On the needle's pivot: a yellow star – running at its power limit, i.e. flat
            out (a good thing) – or a flame: too hot, it brakes (wins over the star). */}
        {throttle.power && !throttle.thermal ? (
          <span
            {...hover("power")}
            aria-label="Leistungsgrenze erreicht"
            className="absolute flex -translate-x-1/2 -translate-y-1/2 cursor-default rounded-full text-amber-300 outline-none focus-visible:ring-1 focus-visible:ring-white/40"
            style={{ left: CX, top: CY }}
          >
            <Star className="size-4 fill-current drop-shadow-[0_0_4px_rgb(252_211_77/0.6)]" />
          </span>
        ) : null}
        {throttle.thermal ? (
          <span
            {...hover("thermal")}
            aria-label="Thermal Throttling"
            className="absolute flex -translate-x-1/2 -translate-y-1/2 cursor-default rounded-full outline-none focus-visible:ring-1 focus-visible:ring-white/40"
            style={{ left: CX, top: CY }}
          >
            <Flame />
          </span>
        ) : null}
      </div>
      {info ? (
        // Hovering the star or the flame: an info bar takes the memory bar's place.
        <div
          className={cn(
            "flex h-4 w-[100px] items-center overflow-hidden rounded-md border text-[9.5px]",
            info.tone
          )}
          role="status"
        >
          <Ticker text={info.text} />
        </div>
      ) : (
        <div
          className="relative h-4 w-[100px] overflow-hidden rounded-md border border-white/10 bg-white/[0.04]"
          onMouseEnter={() => setMemoryHovered(true)}
          onMouseLeave={() => setMemoryHovered(false)}
        >
          <div
            className="absolute inset-y-0 left-0 transition-[width] duration-700 ease-out motion-reduce:transition-none"
            style={{
              width: `${memoryFill * 100}%`,
              backgroundColor: `rgb(${MEMORY.join(" ")} / 0.35)`,
            }}
          />
          <span className="relative flex h-full items-center justify-center gap-1 text-[9.5px] whitespace-nowrap text-foreground tabular-nums">
            {!memory ? (
              "–"
            ) : memoryHovered && memoryDetail ? (
              memoryDetail
            ) : (
              <>
                <span className="text-muted-foreground">{memory.label}</span>
                {gb(memory.used)} / {nominalGb(memory.total)} GB
              </>
            )}
          </span>
        </div>
      )}
    </div>
  )
}

/** Thermal throttling: the flame of the Gold-Settings panel tacho (applets/hw-tacho@hendrik,
    class DownArrow) – yellow at the bottom over orange to red at the tip, with a bright core,
    flickering. Same shape (10 × 12 units), here 14 × 17 px. */
function Flame() {
  const id = useId()
  const outer = `${id}-aussen`
  const inner = `${id}-innen`
  return (
    <svg
      width={14}
      height={17}
      viewBox="0 0 10 12"
      className="q-gauge-flame drop-shadow-[0_0_4px_rgb(255_115_13/0.6)]"
      aria-hidden
    >
      <defs>
        <linearGradient
          id={outer}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="11.6"
          x2="0"
          y2="0"
        >
          <stop offset="0" stopColor="rgb(255 217 51)" />
          <stop offset="0.45" stopColor="rgb(255 115 13)" />
          <stop offset="1" stopColor="rgb(230 26 13)" stopOpacity={0.95} />
        </linearGradient>
        <linearGradient
          id={inner}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="11.6"
          x2="0"
          y2="4"
        >
          <stop offset="0" stopColor="rgb(255 255 217)" />
          <stop offset="1" stopColor="rgb(255 204 51)" stopOpacity={0.9} />
        </linearGradient>
      </defs>
      <path
        d="M5 0.6C6.15 3.1 9.6 6.6 9.14 9C8.68 11 6.61 11.6 5 11.6C3.39 11.6 1.32 11 0.86 9C0.4 6.6 3.85 3.1 5 0.6Z"
        fill={`url(#${outer})`}
      />
      <path
        d="M5 5.2C5.55 7.7 7.2 6.6 6.98 9C6.76 11 5.77 11.6 5 11.6C4.23 11.6 3.24 11 3.02 9C2.8 6.6 4.45 7.7 5 5.2Z"
        fill={`url(#${inner})`}
      />
    </svg>
  )
}

const NO_THROTTLE: Throttle = { thermal: null, power: false }

/** The gauges in the drawer beside the dock (its handle sits on the dock's rim). Folded,
    they stay until the drawer has slid in, then unmount – and nothing is measured. */
export function SystemPanel() {
  const open = useDockSettings((state) => state.gaugesOpen)
  // "settled": folded and slid in – only then the gauges go
  const [settled, setSettled] = useState(!open)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setSettled(false)
  }
  useEffect(() => {
    if (open) return
    const timer = window.setTimeout(() => setSettled(true), 340)
    return () => window.clearTimeout(timer)
  }, [open])
  return open || !settled ? (
    <SystemGauges />
  ) : (
    <div className="h-[95px] w-[210px]" />
  )
}

export function SystemGauges() {
  const system = useSystem(true)
  const gpu = system?.gpu
  const cpu = system?.cpu
  return (
    <div
      className="flex items-start gap-2.5"
      role="group"
      aria-label="Auslastung dieses PCs"
    >
      <Gauge
        label="GPU"
        load={gpu?.load ?? null}
        temp={gpu?.temp ?? null}
        heat={gpu?.heat ?? 0}
        near={gpu?.near ?? 0}
        throttle={gpu ?? NO_THROTTLE}
        powerText={[
          "Leistungsgrenze erreicht",
          gpu?.watt != null
            ? `${gpu.watt}${gpu.wattMax != null ? ` von ${gpu.wattMax}` : ""} W`
            : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        color={COLORS.gpu}
        memory={
          gpu
            ? {
                label: "VRAM",
                used: gpu.vram[0],
                total: gpu.vram[1],
                temp: gpu.vramTemp,
                type: gpu.vramType,
              }
            : null
        }
      />
      <Gauge
        label="CPU"
        load={cpu?.load ?? null}
        temp={cpu?.temp ?? null}
        heat={cpu?.heat ?? 0}
        near={cpu?.near ?? 0}
        throttle={cpu ?? NO_THROTTLE}
        // The Ryzen's power limit isn't readable on Linux: the clock it holds and its watts instead.
        powerText={[
          "Leistungsgrenze erreicht",
          cpu?.clock ? `${ghz(cpu.clock[0])} von ${ghz(cpu.clock[1])} GHz` : "",
          cpu?.watt != null ? `${cpu.watt} W` : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        color={COLORS.cpu}
        memory={
          cpu
            ? {
                label: "RAM",
                used: cpu.ram[0],
                total: cpu.ram[1],
                temp: cpu.ramTemp,
                type: cpu.ramType,
              }
            : null
        }
      />
    </div>
  )
}
