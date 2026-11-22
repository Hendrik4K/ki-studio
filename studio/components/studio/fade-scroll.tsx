"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type {
  CSSProperties,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react"

import { cn } from "@/lib/utils"

/**
 * A list that scrolls on its own (Vocals recordings): both ends fade into the page – the top
 * once it is scrolled, so nothing is cut off hard there – and it may reach under what stands
 * below it (`behind` px), so the items seem to slide away behind that. Instead of the system
 * scrollbar a quiet thumb on the right, wide enough to grab.
 */

export function FadeScroll({
  children,
  behind = 0,
  fade = true,
  fadeEnd = true,
  thin = false,
  className,
  style,
}: {
  children: ReactNode
  /** how far the list reaches under the element below it */
  behind?: number
  /** off e.g. while one item fills the list – nothing of it should be dimmed */
  fade?: boolean
  /** off: the lower end does not fade – what stands below brings its own, lighter scrim (3D, where
      the results show beside the narrow window like the pictures in Bild) */
  fadeEnd?: boolean
  /** a slimmer, quieter thumb (side panels) */
  thin?: boolean
  className?: string
  style?: CSSProperties
}) {
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; top: number } | null>(null)
  const [thumb, setThumb] = useState<{ top: number; height: number } | null>(
    null
  )
  const [scrolled, setScrolled] = useState(false)
  const [dragging, setDragging] = useState(false)

  // the thumb runs along the visible part only, not the part under the element below
  const track = () => (box.current?.clientHeight ?? 0) - behind
  const measure = useCallback(() => {
    const element = box.current
    if (!element) return
    const { scrollTop, scrollHeight, clientHeight } = element
    setScrolled(scrollTop > 0)
    const room = clientHeight - behind
    if (scrollHeight <= clientHeight + 1 || room <= 0) {
      setThumb(null)
      return
    }
    const height = Math.max(32, (room / scrollHeight) * room)
    const top = (scrollTop / (scrollHeight - clientHeight)) * (room - height)
    setThumb({ top, height })
  }, [behind])

  useEffect(() => {
    measure()
    const observer = new ResizeObserver(measure)
    if (box.current) observer.observe(box.current)
    if (content.current) observer.observe(content.current)
    return () => observer.disconnect()
  }, [measure])

  const grab = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { y: event.clientY, top: box.current?.scrollTop ?? 0 }
    setDragging(true)
  }
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const element = box.current
    if (!drag.current || !element || !thumb) return
    const free = track() - thumb.height
    if (free <= 0) return
    element.scrollTop =
      drag.current.top +
      ((event.clientY - drag.current.y) / free) *
        (element.scrollHeight - element.clientHeight)
  }
  const release = () => {
    drag.current = null
    setDragging(false)
  }

  return (
    <div
      className={cn("relative flex min-h-0 flex-col", className)}
      style={style}
    >
      <div
        ref={box}
        onScroll={measure}
        className="min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto pr-4 [&::-webkit-scrollbar]:hidden"
        // room at the end, so the last item can come out from under the element below
        style={{ paddingBottom: behind + 24 }}
      >
        {/* at least as tall as the list, so an item can fill it (flex-1) */}
        <div ref={content} className="flex min-h-full flex-col">
          {children}
        </div>
      </div>
      {/* the upper end fades too once the list is scrolled */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-t from-transparent via-background/70 to-background transition-opacity duration-200",
          fade && scrolled ? "opacity-100" : "opacity-0"
        )}
      />
      {/* the lower end fades into the page and on under the element below (whose rounded
          corners leave a little of it showing) – the items slide away behind it */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent via-background/70 to-background transition-opacity duration-200",
          fade && fadeEnd ? "opacity-100" : "opacity-0"
        )}
        style={{ height: 64 + behind }}
      />
      {thumb ? (
        <div
          aria-hidden
          onPointerDown={grab}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={release}
          className={cn(
            "absolute right-0.5 cursor-grab rounded-full transition-colors duration-150 hover:bg-white/35 active:cursor-grabbing",
            thin ? "w-[5px]" : "w-[9px]",
            dragging ? "bg-white/35" : "bg-white/20"
          )}
          style={{ top: thumb.top, height: thumb.height }}
        />
      ) : null}
    </div>
  )
}
