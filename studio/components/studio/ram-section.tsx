"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { MemoryStick } from "lucide-react"

import { cn } from "@/lib/utils"

export interface RamInfo {
  gesamt_gb: number
  prozent: number
  empfohlen: number
  obergrenze: number
}

/** "Arbeitsspeicher für ComfyUI": a slim strip in the storage settings. The smooth slider sets how much
    of this PC's RAM ComfyUI may take (in %, with GB beside it); a green mark shows the recommendation,
    a red one the sensible maximum. Takes effect at once on the running ComfyUI. */
export function RamSection({
  info,
  onChange,
}: {
  info: RamInfo | undefined
  onChange: (percent: number) => void
}) {
  const track = useRef<HTMLDivElement>(null)
  // target: where the pointer says; shown: glides after it (spring), so jumps never snap
  const [target, setTarget] = useState<number | null>(null)
  const [shown, setShown] = useState<number | null>(null)
  const dragging = useRef(false)
  const shownRef = useRef<number | null>(null)

  const value = target ?? info?.prozent ?? 80
  const display = shown ?? value

  useEffect(() => {
    let id = 0
    const step = () => {
      const from = shownRef.current ?? value
      const next =
        Math.abs(value - from) < 0.05 ? value : from + (value - from) * 0.22
      shownRef.current = next
      setShown(next)
      if (next !== value) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [value])

  const percentAt = useCallback((clientX: number) => {
    const rect = track.current?.getBoundingClientRect()
    if (!rect) return 80
    return Math.round(
      Math.min(100, Math.max(10, ((clientX - rect.left) / rect.width) * 100))
    )
  }, [])

  const commit = (percent: number) => {
    if (info && percent !== info.prozent) onChange(percent)
  }

  const total = info?.gesamt_gb ?? 0
  const gb = (percent: number) =>
    ((total * percent) / 100).toLocaleString("de-DE", {
      maximumFractionDigits: 0,
    })
  const tone =
    display > (info?.obergrenze ?? 85)
      ? "text-q-state-error-fg"
      : display <= (info?.empfohlen ?? 70) + 0.5
        ? "text-emerald-300"
        : "text-foreground"

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-white/8 bg-white/[0.02] px-5 py-3.5">
      <div className="flex items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/5 text-q-text-secondary">
          <MemoryStick className="size-4" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-q-body-md-medium text-foreground">
            Arbeitsspeicher für ComfyUI
          </span>
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            Mehr nimmt sich ComfyUI nicht; 10 Punkte darunter wird es schon
            gebremst. Ist der Speicher gerade von anderen Programmen belegt,
            wartet ein Auftrag kurz.
          </span>
        </div>
        <span className={cn("text-right tabular-nums", tone)}>
          <span className="text-q-body-md-medium">{Math.round(display)} %</span>
          <span className="block text-q-caption-sm-regular text-q-text-secondary">
            {gb(display)} von {gb(100)} GB
          </span>
        </span>
      </div>
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Arbeitsspeicher für ComfyUI in Prozent"
        aria-valuemin={10}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        aria-valuetext={`${Math.round(value)} Prozent, ${gb(value)} GB`}
        className="relative h-7 cursor-pointer touch-none select-none focus-visible:outline-none [&:focus-visible_.knob]:ring-2 [&:focus-visible_.knob]:ring-ring"
        onPointerDown={(event) => {
          dragging.current = true
          event.currentTarget.setPointerCapture(event.pointerId)
          setTarget(percentAt(event.clientX))
        }}
        onPointerMove={(event) => {
          if (dragging.current) setTarget(percentAt(event.clientX))
        }}
        onPointerUp={(event) => {
          dragging.current = false
          commit(percentAt(event.clientX))
        }}
        onPointerCancel={() => {
          dragging.current = false
        }}
        onKeyDown={(event) => {
          const delta =
            event.key === "ArrowRight" || event.key === "ArrowUp"
              ? 1
              : event.key === "ArrowLeft" || event.key === "ArrowDown"
                ? -1
                : 0
          if (!delta) return
          event.preventDefault()
          const next = Math.min(
            100,
            Math.max(10, Math.round(value) + delta * (event.shiftKey ? 5 : 1))
          )
          setTarget(next)
          commit(next)
        }}
      >
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-white/10" />
        <div
          className="absolute top-1/2 left-0 h-1.5 -translate-y-1/2 rounded-full bg-gradient-to-r from-emerald-400/70 to-primary/80"
          style={{ width: `${display}%` }}
        />
        {info ? (
          <>
            <Mark
              at={info.empfohlen}
              label="empfohlen"
              className="bg-emerald-400 text-emerald-300"
            />
            <Mark
              at={info.obergrenze}
              label="Max"
              className="bg-red-500 text-red-400"
            />
          </>
        ) : null}
        <div
          className="knob absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-foreground shadow-[0_0_0_4px_rgba(255,255,255,0.08)]"
          style={{ left: `${display}%` }}
        />
      </div>
      <div className="flex justify-between text-[11px] text-q-text-secondary tabular-nums">
        <span>0 GB</span>
        <span>{gb(100)} GB</span>
      </div>
    </section>
  )
}

function Mark({
  at,
  label,
  className,
}: {
  at: number
  label: string
  className: string
}) {
  return (
    <span
      className="pointer-events-none absolute top-0 bottom-0"
      style={{ left: `${at}%` }}
    >
      <span
        className={cn(
          "absolute top-0.5 bottom-0.5 left-0 w-0.5 -translate-x-1/2 rounded-full",
          className.split(" ")[0]
        )}
      />
      <span
        className={cn(
          "absolute -top-3.5 left-0 -translate-x-1/2 text-[10px] font-medium whitespace-nowrap",
          className.split(" ")[1]
        )}
      >
        {label} {at} %
      </span>
    </span>
  )
}
