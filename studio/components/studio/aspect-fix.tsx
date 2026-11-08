"use client"

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react"
import { Check, Expand, Loader2, Scissors } from "lucide-react"

import { parseAspect } from "@/generation/catalog/aspect"
import {
  cropPicture,
  loadExtendStatus,
  startExtend,
} from "@/generation/actions"
import { isStatusFault } from "@/generation/status-fault"
import { cn } from "@/lib/utils"

/** width / height of "16:9", "2.39:1" …; null for "auto" or nothing. */
export function aspectRatioOf(value: unknown): number | null {
  if (typeof value !== "string") return null
  const parsed = parseAspect(value)
  if (!parsed) return null
  const [w, h] = parsed.split(":").map(Number)
  return w && h ? w / h : null
}

/** a picture of this PC (bridge files) – only those can be cut or extended */
export function isBridgeFile(url: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost):\d+\/files\//.test(url)
}

const BOX_W = 500
const BOX_H = 240

function fit(ratio: number) {
  return ratio > BOX_W / BOX_H
    ? { w: BOX_W, h: BOX_W / ratio }
    : { w: BOX_H * ratio, h: BOX_H }
}

/**
 * A start or end picture that doesn't fit the chosen aspect ratio (a 9:16 photo for a 16:9
 * video would get black bars or be cut): a speech bubble above the dock until it is solved.
 * "Zuschneiden" (left half): a frame in the right shape, moved with the mouse – inside in
 * colour, outside grey. "Erweiterung generieren" (right half, shown while hovering it too):
 * the green parts are painted on by the picture model. "Anpassung übernehmen" does it.
 */
export function AspectFixBubble({
  src,
  ratio,
  target,
  aspect,
  label,
  onReplace,
  onKeep,
}: {
  src: string
  /** the picture's own width / height */
  ratio: number
  /** the chosen aspect ratio as width / height, and as text ("16:9") */
  target: number
  aspect: string
  /** "Startbild", "Endbild" … */
  label: string
  onReplace: (url: string) => void
  onKeep: () => void
}) {
  const [mode, setMode] = useState<"crop" | "extend">("crop")
  const [hover, setHover] = useState<"crop" | "extend" | null>(null)
  const shown = hover ?? mode
  const [offset, setOffset] = useState(0.5)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  // An extension takes a while: meanwhile the dock may have changed (another end picture, a
  // reference removed) – the result goes in through the dock as it is then, never the old one.
  // Gone (format changed, picture taken out): the result is not wanted anymore.
  const replace = useRef(onReplace)
  const alive = useRef(true)
  useEffect(() => {
    replace.current = onReplace
  })
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // Zuschneiden: the picture fitted into the box, the frame as large as the shape allows
  const pic = fit(ratio)
  const wider = ratio > target
  const frame = wider
    ? { w: pic.h * target, h: pic.h }
    : { w: pic.w, h: pic.w / target }
  const free = wider ? pic.w - frame.w : pic.h - frame.h
  const left = wider ? free * offset : 0
  const top = wider ? 0 : free * offset

  const drag = (event: ReactPointerEvent) => {
    event.preventDefault()
    const start = wider ? event.clientX : event.clientY
    const from = offset
    const move = (e: PointerEvent) => {
      const delta = (wider ? e.clientX : e.clientY) - start
      setOffset(Math.min(1, Math.max(0, from + (free ? delta / free : 0))))
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  // Erweitern: the target shape, the picture in its middle, the rest to be painted
  const canvas = fit(target)
  const inner =
    ratio > target
      ? { w: canvas.w, h: canvas.w / ratio }
      : { w: canvas.h * ratio, h: canvas.h }

  const apply = async () => {
    setBusy(true)
    setError(null)
    try {
      if (mode === "crop") {
        const answer = (await cropPicture({
          url: src,
          x: left / pic.w,
          y: top / pic.h,
          w: frame.w / pic.w,
          h: frame.h / pic.h,
        })) as { url: string }
        if (alive.current) replace.current(answer.url)
        return
      }
      const { id } = (await startExtend({ url: src, aspect })) as { id: string }
      for (;;) {
        await new Promise((done) => setTimeout(done, 1500))
        if (!alive.current) return
        const answer = await loadExtendStatus(id)
        // asking failed (the bridge restarted, the job unknown to it): it says why
        if (isStatusFault(answer)) throw new Error(answer.fehler)
        const state = answer as {
          status: string
          url?: string
          fehler?: string
        }
        if (state.status === "completed" && state.url)
          return alive.current ? replace.current(state.url) : undefined
        if (state.status === "failed" || state.status === "canceled")
          throw new Error(state.fehler ?? "Die Erweiterung hat nicht geklappt.")
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const half =
    "flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors"
  return (
    <div
      role="dialog"
      aria-label={`${label} passt nicht zum Seitenverhältnis ${aspect}`}
      className="absolute bottom-full left-1/2 z-30 mb-4 w-[min(560px,92vw)] -translate-x-1/2 rounded-2xl border border-white/12 bg-[#18191c] p-3 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.9)]"
    >
      <p className="mb-2.5 text-center text-xs text-q-text-secondary">
        Das {label} passt nicht zum Format {aspect} – sonst gäbe es schwarze
        Balken oder es würde abgeschnitten.
      </p>
      <div className="flex gap-2" style={{ width: "100%" }}>
        <button
          type="button"
          onClick={() => setMode("crop")}
          onPointerEnter={() => setHover("crop")}
          onPointerLeave={() => setHover(null)}
          aria-pressed={mode === "crop"}
          className={cn(
            half,
            mode === "crop"
              ? "border-primary/60 bg-primary/15 text-primary"
              : "border-white/10 text-q-text-secondary hover:text-foreground"
          )}
        >
          <Scissors className="size-4" />
          Zuschneiden
        </button>
        <button
          type="button"
          onClick={() => setMode("extend")}
          onPointerEnter={() => setHover("extend")}
          onPointerLeave={() => setHover(null)}
          aria-pressed={mode === "extend"}
          className={cn(
            half,
            mode === "extend"
              ? "border-primary/60 bg-primary/15 text-primary"
              : "border-white/10 text-q-text-secondary hover:text-foreground"
          )}
        >
          <Expand className="size-4" />
          Erweiterung generieren
        </button>
      </div>

      <div
        ref={box}
        className="mt-3 flex items-center justify-center"
        style={{ height: BOX_H }}
      >
        {shown === "crop" ? (
          // outside the frame grey and dim, inside in colour; the frame moves along the free side
          <div className="relative" style={{ width: pic.w, height: pic.h }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- bridge files bypass the image proxy */}
            <img
              src={src}
              alt=""
              draggable={false}
              className="absolute inset-0 size-full brightness-50 grayscale"
            />
            <div
              onPointerDown={drag}
              title="Zum Verschieben ziehen"
              className={cn(
                "absolute overflow-hidden rounded-sm ring-2 ring-primary",
                free > 1 && (wider ? "cursor-ew-resize" : "cursor-ns-resize")
              )}
              style={{ left, top, width: frame.w, height: frame.h }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- bridge files bypass the image proxy */}
              <img
                src={src}
                alt={`${label}, Ausschnitt`}
                draggable={false}
                className="pointer-events-none absolute max-w-none"
                style={{ left: -left, top: -top, width: pic.w, height: pic.h }}
              />
            </div>
          </div>
        ) : (
          // the green, striped parts are painted on – the picture itself stays as it is
          <div
            className="relative flex items-center justify-center overflow-hidden rounded-sm ring-2 ring-primary/70"
            style={{
              width: canvas.w,
              height: canvas.h,
              backgroundImage:
                "repeating-linear-gradient(45deg, color-mix(in oklab, var(--primary) 38%, transparent) 0 8px, color-mix(in oklab, var(--primary) 12%, transparent) 8px 16px)",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- bridge files bypass the image proxy */}
            <img
              src={src}
              alt={`${label} in der Mitte`}
              draggable={false}
              style={{ width: inner.w, height: inner.h }}
            />
          </div>
        )}
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-center text-xs text-red-300">
          {error}
        </p>
      ) : null}
      <div className="mt-3 flex items-center justify-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={onKeep}
          className="text-xs text-q-text-tertiary hover:text-foreground disabled:opacity-40"
        >
          So lassen
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void apply()}
          className="flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-sm font-bold text-black hover:brightness-110 disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Check className="size-4" strokeWidth={3} />
          )}
          {busy
            ? mode === "extend"
              ? "Ränder werden gemalt … (etwa 30 s)"
              : "Wird zugeschnitten …"
            : "Anpassung übernehmen"}
        </button>
      </div>
      {/* the bubble's tail, pointing down at the dock */}
      <span
        aria-hidden
        className="absolute -bottom-2 left-1/2 size-4 -translate-x-1/2 rotate-45 border-r border-b border-white/12 bg-[#18191c]"
      />
    </div>
  )
}
