"use client"

/**
 * Maus im Vorschaubild (Hendrik 08.12.2026) – dieselbe Steuerung wie im Shot-Planer, für den Modell-Kleiderschrank und
 * das Blender Studio. Die Rechenregeln stehen in lib/studio/shot-planer.ts (kameraZiehen, kameraZoomen = Fahrt); hier nur das
 * Drumherum: Ziehen und Rad am Bild, der „Zurück“-Knopf und die Speed-Figur (GLB über die Brücke).
 *
 * - Links ziehen: waagerecht um die Figur drehen, senkrecht die Kamera hoch oder runter, ohne zu kippen
 * - Rechts ziehen: senkrecht neigen, waagerecht drehen
 * - Umschalt + links: frei drehen
 * - Alt oder Strg + links: zur Figur hin oder von ihr weg (unter Cinnamon verschiebt Alt + Ziehen oft das Fenster)
 * - Mausrad: die Kamera fährt vor oder zurück (ohne Halt vor der Figur, auch durch sie hindurch)
 */

import { useEffect, useRef, useState } from "react"
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react"
import { RotateCcw } from "lucide-react"

import { loadFigurGlb } from "@/generation/live-blender-client"
import { warte } from "@/lib/studio/helfer"
import {
  figurInfoLesen,
  kameraZiehen,
  kameraZoomen,
  type BildVersatz,
  type FigurInfo,
  type PlanShot,
} from "@/lib/studio/shot-planer"
import { AUF_KISTE } from "@/lib/studio/zugang-namen"
import { cn } from "@/lib/utils"

/** Was die Maus an der Kamera ändert (wie ein Platz des Shot-Planers). */
export type MausKamera = Pick<
  PlanShot,
  "winkel" | "neigung" | "rahmen" | "brennweite" | "fahrt"
>

/** Die Art des Ziehens – wie im Shot-Planer. */
export type MausArt = "hoehe" | "neigung" | "orbit" | "fahrt"

export const MAUS_TITEL =
  "Linke Maustaste ziehen: waagerecht um die Figur drehen, senkrecht Kamera hoch/runter · Rechte Maustaste: senkrecht neigen, waagerecht drehen · Umschalt + links: frei drehen · Alt oder Strg + links: hin- und wegfahren · Mausrad: Kamera vor und zurück (auch durch die Figur)"

/** so lange nach der letzten Raste gilt das Rad noch als „bewegt“ (erst danach bekommt Blender die Kamera) */
const ROLL_PAUSE_MS = 600

/** Welche Art ein Druck auf die Maus beginnt. */
export function mausArt(e: {
  button: number
  altKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
}): MausArt {
  if (e.button === 2) return "neigung"
  if (e.altKey || e.ctrlKey) return "fahrt"
  return e.shiftKey ? "orbit" : "hoehe"
}

export const gleicheKamera = (a: MausKamera, b: MausKamera) =>
  a.winkel === b.winkel &&
  a.neigung === b.neigung &&
  a.brennweite === b.brennweite &&
  (a.fahrt ?? 0) === (b.fahrt ?? 0) &&
  a.rahmen[0] === b.rahmen[0] &&
  a.rahmen[1] === b.rahmen[1]

/**
 * Die Maus an einem Bild: gibt die Zeiger-Griffe (aufs Bild legen), `ref` (für das Rad, das sonst die Seite rollt)
 * und `zieht` (gerade gedrückt oder das Rad rollt noch – z. B. Speed zeigen, bis losgelassen ist).
 *
 * `ziehen(start, art, dx, dy, hoehe)` rechnet aus dem Stand beim Drücken die neue Kamera, `zoomen(k, deltaY)` das
 * Rad. Ohne eigene Rechnung gelten die des Shot-Planers – so lässt sich auch eine andere Kamera (Blender Studio)
 * mit denselben Griffen steuern.
 */
export function useMausSteuerung<K>({
  kamera,
  onKamera,
  ziehen,
  zoomen,
  aus,
}: {
  kamera: K | null
  onKamera: (k: K) => void
  ziehen: (start: K, art: MausArt, dx: number, dy: number, hoehe: number) => K
  zoomen: (k: K, deltaY: number) => K
  /** gesperrt (z. B. während gespeichert wird) */
  aus?: boolean
}) {
  const zug = useRef<{
    id: number
    x: number
    y: number
    hoehe: number
    art: MausArt
    k: K
  } | null>(null)
  const [zieht, setZieht] = useState(false)
  // hat sich der letzte Druck bewegt? (dann ist das Loslassen kein Klick aufs Bild)
  const gezogen = useRef(false)
  const [el, setEl] = useState<HTMLElement | null>(null)
  // Hendrik 09.12.2026: solange das Rad rollt, gilt es wie Ziehen (Speed zeigt sofort, Blender wartet) – sonst
  // bestellte jede Raste ein eigenes Blender-Bild, und Blender fing immer wieder von vorne an
  const [rollt, setRollt] = useState(false)
  const rollEnde = useRef(0)
  useEffect(() => () => window.clearTimeout(rollEnde.current), [])
  // die zuletzt gesetzte Kamera: schnelle Rasten vor dem nächsten Zeichnen bauen aufeinander auf, statt verloren
  // zu gehen
  const zuletzt = useRef<{ von: K | null; k: K } | null>(null)
  // das Rad sieht immer die neueste Kamera (ohne den Zuhörer neu anzulegen)
  const rad = useRef<(e: WheelEvent) => void>(() => {})
  useEffect(() => {
    rad.current = (e) => {
      if (!kamera || aus) return
      e.preventDefault()
      e.stopPropagation()
      const basis = zuletzt.current?.von === kamera ? zuletzt.current.k : kamera
      const neu = zoomen(basis, e.deltaY)
      zuletzt.current = { von: kamera, k: neu }
      onKamera(neu)
      setRollt(true)
      window.clearTimeout(rollEnde.current)
      rollEnde.current = window.setTimeout(() => setRollt(false), ROLL_PAUSE_MS)
    }
  })
  useEffect(() => {
    if (!el) return
    // passive: false – sonst lässt sich das Rollen der Seite nicht verhindern
    const drehen = (e: WheelEvent) => rad.current(e)
    el.addEventListener("wheel", drehen, { passive: false })
    return () => el.removeEventListener("wheel", drehen)
  }, [el])
  const los = () => {
    zug.current = null
    setZieht(false)
  }
  return {
    ref: setEl,
    zieht: zieht || rollt,
    griffe: {
      onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        // a new press: the drag before it is over – else the click on a button in the picture (Normal, Fein,
        // „Zurück“) would still be swallowed as the end of that drag (Hendrik 08.12.2026)
        gezogen.current = false
        if (!kamera || aus || (e.button !== 0 && e.button !== 2)) return
        if ((e.target as HTMLElement).closest("button,input,select,label"))
          return
        e.preventDefault()
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          // ohne Einfangen geht das Ziehen auch, nur nicht über den Rand hinaus
        }
        zug.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          hoehe: e.currentTarget.clientHeight,
          art: mausArt(e),
          k: kamera,
        }
        gezogen.current = false
        setZieht(true)
      },
      onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
        const z = zug.current
        if (!z || z.id !== e.pointerId) return
        if (Math.abs(e.clientX - z.x) + Math.abs(e.clientY - z.y) > 3)
          gezogen.current = true
        onKamera(ziehen(z.k, z.art, e.clientX - z.x, e.clientY - z.y, z.hoehe))
      },
      // ein Ziehen ist kein Klick aufs Bild (z. B. „groß zeigen“)
      onClickCapture: (e: { stopPropagation: () => void }) => {
        if (gezogen.current) e.stopPropagation()
      },
      onPointerUp: los,
      onPointerCancel: los,
    },
  }
}

/** Die Maus mit den Rechenregeln des Shot-Planers (Kamera wie ein Platz: Winkel, Neigung, Ausschnitt, Brennweite). */
export function useMausKamera(opt: {
  kamera: MausKamera | null
  onKamera: (k: MausKamera) => void
  aus?: boolean
}) {
  return useMausSteuerung<MausKamera>({
    ...opt,
    ziehen: kameraZiehen,
    zoomen: kameraZoomen,
  })
}

/* ------------------------------------------------------------------ Ziehen: das alte Bild wandert sofort mit */

/** Ist das Bild wirklich verschoben oder vergrößert? (sonst bleibt es, wie es ist) */
export function verschoben(v: BildVersatz | null | undefined): v is BildVersatz {
  return (
    !!v &&
    (Math.abs(v.x) > 0.002 || Math.abs(v.y) > 0.002 || Math.abs(v.s - 1) > 0.002)
  )
}

/**
 * Hendrik 08.12.2026: beim Ziehen und Zoomen wandert das letzte fertige Bild sofort mit (CSS), bis Blenders Bild für
 * die neue Kamera da ist. Auf das Bild (oder seine Hülle) legen; Prozente gelten für dessen eigene Größe.
 */
export function versatzStil(v: BildVersatz | null | undefined): CSSProperties | undefined {
  if (!verschoben(v)) return undefined
  return {
    transform: `translate(${(v.x * 100).toFixed(2)}%, ${(v.y * 100).toFixed(2)}%) scale(${v.s.toFixed(4)})`,
    transformOrigin: "50% 50%",
  }
}

/** Wo noch nichts gerendert ist: ein dunkles Schachbrett wie bei durchsichtigen Bildern (hinter das Bild legen). */
export function NochLeer({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-0", className)}
      style={{
        backgroundColor: "#151515",
        backgroundImage:
          "conic-gradient(#262626 25%, transparent 0 50%, #262626 0 75%, transparent 0)",
        backgroundSize: "16px 16px",
      }}
    />
  )
}

/** „Zurück“ oben rechts im Bild: zur Ausgangs-Kamera – nur der rote Pfeil, ohne Kasten; unter der Maus wächst er
    (Hendrik 08.12.2026). */
export function ZurueckKnopf({
  onClick,
  title = "Zurück zur Ausgangs-Kamera",
  disabled,
  className,
}: {
  onClick: () => void
  title?: string
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={cn(
        "absolute top-2 right-2 z-20 inline-flex size-7 animate-in items-center justify-center text-red-500 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] transition-transform duration-200 fade-in hover:scale-150 hover:text-red-400 focus-visible:scale-150 disabled:opacity-50 disabled:hover:scale-100",
        className
      )}
    >
      <RotateCcw className="size-[20px]" strokeWidth={3} />
      <span className="sr-only">{title}</span>
    </button>
  )
}

/* ------------------------------------------------------------------ Speed: die Figur als GLB */

/** Kann dieser Browser WebGL? (nach Grafik-Abstürzen fehlt es oft, bis Chrome neu startet: „chrome://restart“) */
let webglGeprueft: boolean | undefined
export function webglMoeglich(): boolean {
  if (webglGeprueft !== undefined) return webglGeprueft
  try {
    const c = document.createElement("canvas")
    const gl = c.getContext("webgl2") ?? c.getContext("webgl")
    gl?.getExtension("WEBGL_lose_context")?.loseContext()
    webglGeprueft = !!gl
  } catch {
    webglGeprueft = false
  }
  return webglGeprueft
}

export type SpeedFigur =
  | { fuer: string; glb: string; info: FigurInfo }
  | { fuer: string; laedt: true; text: string }
  | { fuer: string; fehler: string }

/**
 * Die Figur als GLB über die Brücke (POST /local/modell-glb: einmal in Blender auf der CPU exportiert, danach aus dem
 * Zwischenspeicher sofort). `figur`: wie ein Live-Start – {pfad, blend, daz_pose?, ausblenden?, …}; null = keine.
 */
export function useSpeedFigur(figur: Record<string, unknown> | null) {
  const key = figur ? JSON.stringify(figur) : ""
  const [stand, setStand] = useState<SpeedFigur | null>(null)
  useEffect(() => {
    if (!key || !figur) return
    let weg = false
    void (async () => {
      const start = Date.now()
      try {
        for (;;) {
          const r = (await loadFigurGlb(figur)) as {
            status?: string
            glb?: string
            info?: string
            text?: string
            fehler?: string
          } | null
          if (weg) return
          if (r?.status === "fertig" && r.glb && r.info) {
            const antwort = await fetch(r.info, {
              credentials: AUF_KISTE ? "include" : "same-origin",
              cache: "no-store",
            })
            const info = figurInfoLesen(
              antwort.ok ? await antwort.json() : null
            )
            if (!info) throw new Error("Die Maße der Figur fehlen.")
            if (!weg) setStand({ fuer: key, glb: r.glb, info })
            return
          }
          if (r?.status !== "laeuft")
            throw new Error(
              r?.text ??
                r?.fehler ??
                "Die Brücke kennt die Speed-Vorschau noch nicht (erst nach ihrem Neustart)."
            )
          setStand({
            fuer: key,
            laedt: true,
            text: `Speed: Blender speichert die Figur als 3D-Datei … ${Math.round((Date.now() - start) / 1000)} s`,
          })
          await warte(1500)
          if (weg) return
        }
      } catch (caught) {
        if (!weg)
          setStand({
            fuer: key,
            fehler: caught instanceof Error ? caught.message : String(caught),
          })
      }
    })()
    return () => {
      weg = true
    }
    // die Figur ist ihr Schlüssel
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return stand?.fuer === key ? stand : null
}
