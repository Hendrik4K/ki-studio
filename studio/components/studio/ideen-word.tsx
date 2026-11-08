"use client"

import { useState, useSyncExternalStore } from "react"
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react"
import { ArrowLeft, ArrowRight, RotateCcw, RotateCw, X } from "lucide-react"

import { Slider } from "@/components/ui/slider"
import {
  IDEEN_DEFAULT,
  ideenSeconds,
  useIdeenColors,
  type IdeenColors,
} from "@/generation/stores/ideen-farben"
import { cn } from "cn"

const noop = () => () => undefined

/** The stored colours only after hydration – the server renders the defaults. */
function useIdeen(): IdeenColors {
  const state = useIdeenColors()
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false
  )
  return hydrated ? state : IDEEN_DEFAULT
}

function ideenStyle({
  colors: [a, b, c],
  angle,
  motion,
  speed,
  reverse,
}: IdeenColors): CSSProperties {
  const shift = "var(--ideen-shift)"
  const turn =
    motion === "turn" ? `calc(${angle}deg + var(--ideen-turn))` : `${angle}deg`
  return {
    backgroundImage: `repeating-linear-gradient(${turn}, ${a} ${shift}, ${b} calc(${shift} + 1.5em), ${c} calc(${shift} + 3em), ${a} calc(${shift} + 4.5em))`,
    animation:
      speed > 0
        ? `${motion === "run" ? "q-ideen-run" : "q-ideen-turn"} ${ideenSeconds(speed)}s linear infinite ${reverse ? "reverse" : "normal"}`
        : "none",
  }
}

/** „Ideen“ in the home headline: the colour band running through – a click opens the colour menu. */
export function IdeenWord({
  text,
  open,
  onToggle,
}: {
  text: string
  open: boolean
  onToggle: () => void
}) {
  const ideen = useIdeen()
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      title="Farben von „Ideen“ einstellen"
      className="cursor-pointer rounded-lg bg-clip-text p-0 [letter-spacing:inherit] text-transparent uppercase outline-none [font:inherit] focus-visible:ring-2 focus-visible:ring-white/40 motion-reduce:animate-none!"
      style={ideenStyle(ideen)}
    >
      {text}
    </button>
  )
}

/** Where the pointer is on a round control: angle from the top, clockwise, and distance 0–1. */
function polar(event: ReactPointerEvent<HTMLElement>) {
  const box = event.currentTarget.getBoundingClientRect()
  const dx = event.clientX - (box.left + box.width / 2)
  const dy = event.clientY - (box.top + box.height / 2)
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI
  return {
    angle: (angle + 360) % 360,
    radius: Math.min(Math.hypot(dx, dy) / (box.width / 2), 1),
  }
}

/** Drag on a round control: one handler for down and move while the button is held. */
function dragHandlers(onPoint: (point: ReturnType<typeof polar>) => void) {
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId)
      onPoint(polar(event))
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        onPoint(polar(event))
    },
  }
}

/** Hue around, saturation outwards, full brightness – the wheel's own colours, so the dot sits
    exactly on the colour it picked. */
function hsvToHex(hue: number, saturation: number): string {
  const channel = (n: number) => {
    const k = (n + hue / 60) % 6
    const value = 1 - saturation * Math.max(0, Math.min(k, 4 - k, 1))
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0")
  }
  return `#${channel(5)}${channel(3)}${channel(1)}`
}

function hexToHs(hex: string): { hue: number; saturation: number } {
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255
  ) as [number, number, number]
  const max = Math.max(r, g, b)
  const range = max - Math.min(r, g, b)
  let hue = 0
  if (range > 0)
    hue =
      max === r
        ? ((g - b) / range) % 6
        : max === g
          ? (b - r) / range + 2
          : (r - g) / range + 4
  return {
    hue: (hue * 60 + 360) % 360,
    saturation: max > 0 ? range / max : 0,
  }
}

function ColorWheel({
  colors,
  selected,
  onSelect,
  onPick,
}: {
  colors: string[]
  selected: number
  onSelect: (index: number) => void
  onPick: (color: string) => void
}) {
  return (
    <div
      role="group"
      aria-label={`Farbkreis – Farbe ${selected + 1}: ${colors[selected]}`}
      className="relative size-44 shrink-0 cursor-crosshair touch-none rounded-full shadow-[0_0_0_1px_rgba(255,255,255,0.12),0_10px_40px_rgba(0,0,0,0.5)]"
      style={{
        backgroundImage:
          "radial-gradient(circle closest-side, #fff, transparent), conic-gradient(red, yellow, lime, cyan, blue, magenta, red)",
      }}
      {...dragHandlers(({ angle, radius }) => onPick(hsvToHex(angle, radius)))}
    >
      {colors.map((color, index) => {
        const { hue, saturation } = hexToHs(color)
        const rad = (hue * Math.PI) / 180
        return (
          <button
            key={index}
            type="button"
            aria-label={`Farbe ${index + 1}`}
            // a dot picks its colour; the wheel below keeps the drag
            onPointerDown={(event) => {
              event.stopPropagation()
              onSelect(index)
            }}
            className={cn(
              "absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_2px_8px_rgba(0,0,0,0.6)] transition-[width,height]",
              index === selected ? "size-5" : "size-3.5"
            )}
            style={{
              left: `${50 + Math.sin(rad) * saturation * 50}%`,
              top: `${50 - Math.cos(rad) * saturation * 50}%`,
              backgroundColor: color,
            }}
          />
        )
      })}
    </div>
  )
}

function AngleDial({
  angle,
  onChange,
}: {
  angle: number
  onChange: (angle: number) => void
}) {
  return (
    <div
      role="slider"
      aria-label="Ausrichtung"
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={angle}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" || event.key === "ArrowUp")
          onChange((angle + 5) % 360)
        if (event.key === "ArrowLeft" || event.key === "ArrowDown")
          onChange((angle + 355) % 360)
      }}
      className="relative size-20 shrink-0 cursor-grab touch-none rounded-full border border-white/12 bg-[#0c0c0e] outline-none focus-visible:ring-2 focus-visible:ring-white/40 active:cursor-grabbing"
      {...dragHandlers(({ angle: next }) => onChange(Math.round(next) % 360))}
    >
      <span
        aria-hidden
        className="absolute top-1/2 left-1/2 h-[42%] w-0.5 origin-bottom rounded-full bg-white"
        style={{ transform: `translate(-50%, -100%) rotate(${angle}deg)` }}
      />
      <span
        aria-hidden
        className="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
      />
    </div>
  )
}

function Choice<T extends string | boolean>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { value: T; label: string; icon?: typeof X }[]
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex rounded-full border border-white/10 bg-[#0c0c0e] p-0.5"
    >
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "flex items-center gap-1.5 rounded-full px-3 py-1 text-q-caption-sm-medium transition-colors",
            option.value === value
              ? "bg-white text-black"
              : "text-q-text-secondary hover:text-foreground"
          )}
        >
          {option.icon && <option.icon className="size-3.5" />}
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** The colour menu that takes the areas' place while „Ideen“ is clicked: three colours on a wheel,
    the angle of the bands, running or turning, the direction and the speed. */
export function IdeenPanel({ onClose }: { onClose: () => void }) {
  const ideen = useIdeen()
  const { set, setColor, reset } = useIdeenColors()
  const [selected, setSelected] = useState(0)

  return (
    <section
      aria-label="Farben von „Ideen“"
      className="relative w-full max-w-[900px] animate-[q-unfold_380ms_cubic-bezier(0.2,0.8,0.2,1)] rounded-2xl border border-white/10 bg-[#141416] p-5 sm:p-6"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Farbmenü schließen"
        className="absolute top-3 right-3 flex size-8 items-center justify-center rounded-full text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground"
      >
        <X className="size-4" />
      </button>

      <div className="flex flex-col items-center gap-8 sm:flex-row sm:items-start">
        <div className="flex flex-col items-center gap-4">
          <ColorWheel
            colors={ideen.colors}
            selected={selected}
            onSelect={setSelected}
            onPick={(color) => setColor(selected, color)}
          />
          <div className="flex gap-2">
            {ideen.colors.map((color, index) => (
              <button
                key={index}
                type="button"
                onClick={() => setSelected(index)}
                aria-pressed={index === selected}
                className={cn(
                  "flex items-center gap-2 rounded-full border px-2 py-1 text-q-caption-sm-regular font-mono transition-colors",
                  index === selected
                    ? "border-white/40 text-foreground"
                    : "border-white/10 text-q-text-secondary hover:border-white/25"
                )}
              >
                <span
                  className="size-3.5 rounded-full"
                  style={{ backgroundColor: color }}
                />
                {color}
              </button>
            ))}
          </div>
        </div>

        <div className="flex w-full flex-1 flex-col gap-6">
          <div className="flex items-center gap-5">
            <AngleDial
              angle={ideen.angle}
              onChange={(angle) => set({ angle })}
            />
            <div className="flex flex-col gap-1">
              <span className="text-q-body-md-medium text-foreground">
                Ausrichtung
              </span>
              <span className="text-q-caption-sm-regular text-q-text-secondary">
                {ideen.angle}° – drehen, wie die Farbstreifen liegen
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="w-20 text-q-body-md-medium text-foreground">
              Bewegung
            </span>
            <Choice
              label="Bewegung"
              value={ideen.motion}
              onChange={(motion) => set({ motion })}
              options={[
                { value: "run", label: "Laufen" },
                { value: "turn", label: "Drehen" },
              ]}
            />
            <Choice
              label="Richtung"
              value={ideen.reverse}
              onChange={(reverse) => set({ reverse })}
              options={
                ideen.motion === "run"
                  ? [
                      { value: true, label: "", icon: ArrowLeft },
                      { value: false, label: "", icon: ArrowRight },
                    ]
                  : [
                      { value: true, label: "", icon: RotateCcw },
                      { value: false, label: "", icon: RotateCw },
                    ]
              }
            />
          </div>

          <div className="flex items-center gap-3">
            <span className="w-20 text-q-body-md-medium text-foreground">
              Tempo
            </span>
            <Slider
              className="max-w-72 [&_[data-slot=slider-range]]:bg-white [&_[data-slot=slider-track]]:bg-white/15"
              aria-label="Tempo"
              min={0}
              max={10}
              step={0.5}
              value={[ideen.speed]}
              onValueChange={(v) =>
                set({ speed: Array.isArray(v) ? v[0]! : v })
              }
            />
            <span className="w-24 text-q-caption-sm-regular text-q-text-secondary">
              {ideen.speed > 0
                ? `${ideenSeconds(ideen.speed).toFixed(1).replace(".", ",")} s je Runde`
                : "steht"}
            </span>
          </div>

          <div className="mt-auto flex gap-2">
            <button
              type="button"
              onClick={() => {
                reset()
                setSelected(0)
              }}
              className="rounded-full border border-white/12 px-4 py-1.5 text-q-caption-sm-medium text-q-text-secondary transition-colors hover:border-white/30 hover:text-foreground"
            >
              Standard
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-white px-4 py-1.5 text-q-caption-sm-medium text-black transition-opacity hover:opacity-85"
            >
              Fertig
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
