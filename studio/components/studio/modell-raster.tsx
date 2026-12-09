"use client"

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** how much of the outermost row still shows at the faded edge (1 = not faded) */
const UNTEN_RESTSICHT = 0.4
const OBEN_RESTSICHT = 0.1
/** gap-2 between the tiles */
const LUECKE = 8

/**
 * Die Modellwahl der Blender-Bausteine (Hendrik 09.12.2026): Kacheln zu zweit nebeneinander, sichtbar sind
 * nur die ersten 4 (2 × 2). Weitere rollen mit dem Mausrad im Bereich durch – ohne sichtbare Scrollleiste.
 * Liegt unten noch etwas, ist das untere Bild im letzten Drittel leicht ausgegraut (Verlauf); wurde schon
 * gescrollt, verschwinden die Kacheln nach oben ebenso weich. So stehen nie 8 Modelle gleichzeitig da.
 *
 * Jedes Kind ist eine Kachel; die Höhe einer Zeile misst der Baustein an der ersten Kachel.
 */
export function ModellRaster({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [zeile, setZeile] = useState<number | null>(null)
  const [oben, setOben] = useState(false)
  const [unten, setUnten] = useState(false)

  const pruefen = useCallback(() => {
    const el = box.current
    if (!el) return
    setOben(el.scrollTop > 1)
    setUnten(el.scrollTop + el.clientHeight < el.scrollHeight - 1)
  }, [])

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const messen = () => {
      const erste = el.firstElementChild
      setZeile(erste instanceof HTMLElement ? erste.offsetHeight : null)
      pruefen()
    }
    const groesse = new ResizeObserver(messen)
    const beobachten = () => {
      groesse.disconnect()
      groesse.observe(el)
      for (const kachel of Array.from(el.children)) groesse.observe(kachel)
    }
    beobachten()
    messen()
    // tiles come and go (a person hidden, the Vorlagen read): measure again
    const liste = new MutationObserver(() => {
      beobachten()
      messen()
    })
    liste.observe(el, { childList: true })
    return () => {
      groesse.disconnect()
      liste.disconnect()
    }
  }, [pruefen])

  useEffect(() => {
    const el = box.current
    if (!el) return
    // the wheel rolls the tiles – the canvas behind does not zoom while there is something to roll
    const rad = (e: WheelEvent) => {
      if (el.scrollHeight > el.clientHeight + 1) e.stopPropagation()
    }
    el.addEventListener("wheel", rad, { passive: true })
    return () => el.removeEventListener("wheel", rad)
  }, [])

  const rand = zeile ? Math.round(zeile / 3) : 0
  const maske =
    zeile && (oben || unten)
      ? `linear-gradient(to bottom, rgba(0,0,0,${oben ? OBEN_RESTSICHT : 1}) 0, #000 ${oben ? rand : 0}px, #000 calc(100% - ${unten ? rand : 0}px), rgba(0,0,0,${unten ? UNTEN_RESTSICHT : 1}) 100%)`
      : undefined

  return (
    <div
      ref={box}
      data-modell-raster
      onScroll={pruefen}
      style={{
        maxHeight: zeile ? zeile * 2 + LUECKE : undefined,
        maskImage: maske,
        WebkitMaskImage: maske,
      }}
      className={cn(
        "nowheel grid [scrollbar-width:none] grid-cols-2 content-start gap-2 overflow-y-auto overscroll-contain [&::-webkit-scrollbar]:hidden",
        className
      )}
    >
      {children}
    </div>
  )
}
