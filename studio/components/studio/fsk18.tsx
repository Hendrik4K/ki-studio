"use client"

import { createContext, useContext, useEffect } from "react"
import type { ReactNode } from "react"
import { ShieldCheck } from "lucide-react"
import { create } from "zustand"
import { persist } from "zustand/middleware"

import { FSK18_COOKIE } from "@/lib/studio/fsk18-anatomie"
import { cn } from "@/lib/utils"

/**
 * FSK-18-Schutz (Hendrik 20.11.2026): DAZ figures may now be built with less clothing (no longer
 * always dressed). While the protection is on – it starts on – every picture of such a figure is
 * blurred under an „18“ sticker; it cannot be clicked away, only switched off in the settings.
 * On kiste and in the Professor's copy the protection is fixed (the server says so: there the figures
 * are still always dressed, the switch is not shown at all – „Kindersicherung“).
 */

type Schutz = {
  /** Hendrik switched the protection off in the settings */
  aus: boolean
  /** the server forbids switching it off (kiste, the Professor's copy) */
  fest: boolean
  geladen: boolean
  setAus: (aus: boolean) => void
}

export const useFsk18 = create<Schutz>()(
  persist(
    (set) => ({
      aus: false,
      fest: true,
      geladen: false,
      setAus: (aus) => set({ aus }),
    }),
    {
      name: "ki.fsk18-schutz",
      // only the switch is kept – whether it may be switched off is asked anew every time
      partialize: (s) => ({ aus: s.aus }),
    }
  )
)

/** The switch also goes to the server as a cookie (09.12.2026): with the protection off the DAZ figures are built
    with their anatomy parts, with it on smooth (lib/studio/fsk18-anatomie.ts). Only in the browser, from an effect. */
let cookieVerbunden = false
function cookieSetzen(aus: boolean) {
  document.cookie = `${FSK18_COOKIE}=${aus ? "aus" : "an"}; path=/; max-age=31536000; samesite=strict`
}
function cookieVerbinden() {
  if (cookieVerbunden) return
  cookieVerbunden = true
  cookieSetzen(useFsk18.getState().aus)
  useFsk18.subscribe((jetzt, vorher) => {
    if (jetzt.aus !== vorher.aus) cookieSetzen(jetzt.aus)
  })
}

function festLaden() {
  cookieVerbinden()
  if (useFsk18.getState().geladen) return
  useFsk18.setState({ geladen: true })
  fetch("/api/goldener-workflow?schutz=1")
    .then((r) => r.json())
    .then((d: { fest?: boolean }) =>
      useFsk18.setState({ fest: d.fest !== false })
    )
    .catch(() => useFsk18.setState({ geladen: false }))
}

/** Is the protection on? Fixed on the server, or not switched off. Until the server answered: on. */
export function useFsk18An(): boolean {
  const an = useFsk18((s) => s.fest || !s.aus)
  useEffect(festLaden, [])
  return an
}

/** Is the protection fixed (no switch, figures always dressed)? Until the server answered: yes. */
export function useFsk18Fest(): boolean {
  const fest = useFsk18((s) => s.fest)
  useEffect(festLaden, [])
  return fest
}

/** A picture that may show more than clothes: blurred under the „18“ sticker while the protection is on. */
export function Fsk18({
  an,
  klein,
  children,
}: {
  /** the figure misses clothes for the upper body or the hips */
  an: boolean
  /** a small tile: no text under the sticker */
  klein?: boolean
  children: ReactNode
}) {
  const schutz = useFsk18An()
  const zu = an && schutz
  return (
    <div className="relative">
      <div
        className={cn(
          "transition-[filter] duration-500",
          zu && "blur-xl brightness-75 saturate-50"
        )}
        aria-hidden={zu || undefined}
      >
        {children}
      </div>
      {zu ? (
        <div
          title="FSK 18 – abgedeckt, solange der Schutz an ist (Einstellungen)"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg"
        >
          <span
            className={cn(
              "flex aspect-square items-center justify-center rounded-[18%] border-[3px] border-white bg-[#d7262e] font-black text-white shadow-[0_4px_14px_rgba(0,0,0,0.5)]",
              klein ? "w-[42%] text-[22px]" : "w-[34%] text-[44px]"
            )}
          >
            18
          </span>
          {klein ? null : (
            <span className="rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] text-white/85">
              Ab 18 – Schutz in den Einstellungen
            </span>
          )}
        </div>
      ) : null}
    </div>
  )
}

/** The switch on the settings page – not shown where the protection is fixed. */
export function Fsk18Einstellung() {
  const aus = useFsk18((s) => s.aus)
  const setAus = useFsk18((s) => s.setAus)
  const fest = useFsk18Fest()
  if (fest) return null
  const an = !aus
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
      <div className="flex items-start gap-4">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#d7262e]/15 text-[#ff6b6b]">
          <ShieldCheck className="size-4.5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="text-q-body-md-medium text-foreground">
            FSK-18-Schutz
          </h2>
          <p className="text-q-caption-sm-regular text-q-text-secondary">
            Figuren dürfen auch mit weniger Kleidung gebaut werden. Solange der
            Schutz an ist, liegt über jedem Bild einer Figur ohne Kleidung für
            Oberkörper oder Hüfte ein „18“-Sticker, das Bild ist unscharf, und
            die 3D-Figuren sind ohne Geschlechtsmerkmale. Ist er aus, bekommen
            sie ihre Anatomie-Teile, soweit die DAZ-Bibliothek sie hat. In
            der Fassung für den Professor und auf kiste ist der Schutz immer an
            und dieser Schalter fehlt.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={an}
          aria-label="FSK-18-Schutz"
          onClick={() => setAus(an)}
          className={cn(
            "relative mt-1 h-6 w-11 shrink-0 rounded-full border transition-colors",
            an ? "border-primary bg-primary" : "border-white/20 bg-white/[0.06]"
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 size-4.5 rounded-full bg-white shadow transition-[left]",
              an ? "left-[22px]" : "left-0.5"
            )}
          />
        </button>
      </div>
    </section>
  )
}

/** A whole flow with such a figure (Fashion-Werkstatt): every result picture in it is covered. */
export const Fsk18Bereich = createContext(false)

/** A result picture of a flow: covered when the flow has a figure without clothes. */
export function Fsk18Ergebnis({
  klein,
  children,
}: {
  klein?: boolean
  children: ReactNode
}) {
  const an = useContext(Fsk18Bereich)
  if (!an) return <>{children}</>
  return (
    <Fsk18 an klein={klein}>
      {children}
    </Fsk18>
  )
}

/** Inside a flow with such a figure and with the protection on: its result pictures are covered. */
export function useFsk18Zu(): boolean {
  const bereich = useContext(Fsk18Bereich)
  const an = useFsk18An()
  return bereich && an
}

/** Only the sticker, for pictures that cannot be wrapped (they lie in a box of their own). */
export function Fsk18Sticker() {
  return (
    <div
      title="FSK 18 – abgedeckt, solange der Schutz an ist (Einstellungen)"
      className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
    >
      <span className="flex aspect-square w-[34%] items-center justify-center rounded-[18%] border-[3px] border-white bg-[#d7262e] text-[40px] font-black text-white shadow-[0_4px_14px_rgba(0,0,0,0.5)]">
        18
      </span>
    </div>
  )
}
