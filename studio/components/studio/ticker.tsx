"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"

/** Pixels per second at speed 1. */
const BASE_SPEED = 25
/** The entrance runs at (2 + 16·rest²) × normal speed – brisk at first, about 2.5 s
    across – and after arriving glides from twice to normal speed within a second. */
const INTRO_FLOOR = 2
const INTRO_BOOST = 16

/** Opacity during the entrance, by how far it has come across the box (0 … 1):
    invisible at the start, 70 % after two thirds, full at the left edge. */
function introOpacity(progress: number): number {
  return progress <= 2 / 3
    ? 0.7 * (progress / (2 / 3))
    : 0.7 + 0.3 * ((progress - 2 / 3) / (1 / 3))
}

/** Text that, when wider than its box, scrolls to the left in an endless loop – two
    copies back to back, so it never jumps back to the start. Fits: it just stands
    (centred or at the start). `speed` scales it live: 3 is three times as fast,
    negative runs it backwards.

    With `intro` it first slides in from the right edge to the left one, fading in
    (0 → 70 % over two thirds of the way, then to 100 %). Until it has arrived it
    only goes forwards – a negative `speed` counts as normal. Used in the model
    picker; the gauges' info bar runs without. */
export function Ticker({
  text,
  align = "center",
  speed = 1,
  intro = false,
  className,
}: {
  text: string
  align?: "center" | "start"
  speed?: number
  intro?: boolean
  className?: string
}) {
  const box = useRef<HTMLSpanElement>(null)
  const probe = useRef<HTMLSpanElement>(null)
  const track = useRef<HTMLSpanElement>(null)
  const speedRef = useRef(speed)
  const [scroll, setScroll] = useState(false)

  useLayoutEffect(() => {
    const width = probe.current?.offsetWidth ?? 0
    setScroll(width > (box.current?.clientWidth ?? 0) - 8)
  }, [text])

  useEffect(() => {
    speedRef.current = speed
  }, [speed])

  // Moved frame by frame (not a CSS animation), so speed and direction can change
  // smoothly while it runs, without a jump.
  useEffect(() => {
    const element = track.current
    if (!element || (!scroll && !intro)) return
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const width = box.current?.clientWidth ?? 0
    let entering = intro && !still && width > 0
    let offset = entering ? width : 0
    element.style.opacity = entering ? "0" : "1"
    element.style.transform = `translateX(${offset}px)`
    if (still || (!scroll && !entering)) return
    let last = performance.now()
    let glide = entering ? INTRO_FLOOR : 1
    let frame = 0
    const step = (now: number) => {
      const seconds = Math.min((now - last) / 1000, 0.1)
      last = now
      if (entering) {
        const progress = 1 - offset / width
        const pace =
          (INTRO_FLOOR + INTRO_BOOST * (1 - progress) ** 2) *
          Math.max(speedRef.current, 1)
        offset -= BASE_SPEED * pace * seconds
        if (offset <= 0) {
          offset = 0
          entering = false
          element.style.opacity = "1"
        } else {
          element.style.opacity = String(introOpacity(1 - offset / width))
        }
        element.style.transform = `translateX(${offset}px)`
        if (!entering && !scroll) return // arrived and fits: it stands now
      } else {
        const loop = element.scrollWidth / 2
        glide = 1 + (glide - 1) * Math.exp(-seconds / 0.3)
        if (loop > 0) {
          const pace =
            speedRef.current > 0 ? speedRef.current * glide : speedRef.current
          offset = (offset - BASE_SPEED * pace * seconds) % loop
          if (offset > 0) offset -= loop // keep it within one copy: (-loop, 0]
          element.style.transform = `translateX(${offset}px)`
        }
      }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [scroll, intro])

  return (
    <span
      ref={box}
      className={cn(
        "relative flex h-full w-full min-w-0 items-center overflow-hidden",
        className
      )}
    >
      <span ref={probe} className="invisible absolute whitespace-nowrap">
        {text}
      </span>
      {scroll ? (
        <span
          ref={track}
          className="flex w-max whitespace-nowrap"
          style={intro ? { opacity: 0 } : undefined}
        >
          <span className="pr-8 pl-1">{text}</span>
          <span className="pr-8 pl-1" aria-hidden>
            {text}
          </span>
        </span>
      ) : (
        <span
          ref={intro ? track : undefined}
          style={intro ? { opacity: 0 } : undefined}
          className={cn(
            "w-full whitespace-nowrap",
            align === "center" ? "text-center" : "text-left"
          )}
        >
          {text}
        </span>
      )}
    </span>
  )
}

/** Where the pointer is across a box sets the ticker's pace: the box in 7 parts, the
    middle 3 keep the normal speed; to the right it speeds up (fast-forward), to the
    left it turns round – slowly at first, faster towards each edge. */
export function tickerSpeedAt(fraction: number): number {
  const zone = Math.min(Math.max(fraction, 0), 1) * 7
  if (zone >= 2 && zone < 5) return 1
  const reach = zone >= 5 ? (zone - 5) / 2 : (2 - zone) / 2
  const pace = 1 + 7 * reach ** 1.6
  return zone >= 5 ? pace : -pace
}
