"use client"

/* eslint-disable @next/next/no-img-element -- local previews bypass the image proxy */

import { useEffect, useState } from "react"
import type { ReactNode } from "react"
import { Loader2, RefreshCw, ScanFace, X } from "lucide-react"
import { create } from "zustand"

import type { VorlageDaz } from "@/lib/studio/blender-vorlagen"
import { cn } from "@/lib/utils"

/**
 * Gesichts-Vorschau of the „Aussehen“ section (Hendrik 20.11.2026): a small portrait in clear portrait
 * light that follows the choice – eyes, eyebrows, lips, make-up, eyeliner, head blend. Asked for a
 * moment after the last change; Blender draws it on the CPU, one at a time
 * (app/api/gesicht-vorschau, blender/daz/gesicht_vorschau.py). A choice drawn before shows at once.
 */
const API = "/api/gesicht-vorschau"
/** wait after the last change before asking Blender */
const WARTEN_MS = 900

const warte = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** what the portrait shows of a Vorlage – the body and the nails are not in it */
export function gesichtWahl(daz: VorlageDaz) {
  return {
    figur: daz.figur,
    ...(daz.augen ? { augen: daz.augen } : {}),
    ...(daz.brauen ? { brauen: daz.brauen } : { haarfarbe: daz.haarfarbe }),
    ...(daz.lippen ? { lippen: daz.lippen } : {}),
    ...(daz.makeup ? { makeup: daz.makeup } : {}),
    // the make-up in its parts (Kleiderschrank 22.11.2026)
    ...(daz.grundierung ? { grundierung: daz.grundierung } : {}),
    ...(daz.rouge ? { rouge: daz.rouge } : {}),
    ...(daz.lidschatten ? { lidschatten: daz.lidschatten } : {}),
    ...(daz.lidstrich ? { lidstrich: daz.lidstrich } : {}),
    ...(daz.kopf && Object.values(daz.kopf).some(Boolean)
      ? { kopf: daz.kopf }
      : {}),
  }
}

type Antwort = {
  bild?: string
  auftrag?: string
  spaeter?: boolean
  error?: string
}
type Stand = {
  stand: "wartet" | "rechnet" | "fertig" | "fehler" | "ersetzt"
  bild?: string
  text?: string
  vorher?: number
}

async function bestellen(
  auswahl: Record<string, unknown>,
  klein = false,
  /** only a portrait drawn before – nothing new is drawn (Live-Render off) */
  nurDa = false
): Promise<Antwort> {
  const antwort = await fetch(API, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ auswahl, klein, ...(nurDa ? { nurDa } : {}) }),
  })
  const daten = (await antwort.json().catch(() => ({}))) as Antwort
  if (!antwort.ok)
    throw new Error(daten.error ?? "Die Gesichts-Vorschau antwortet nicht.")
  return daten
}

async function standVon(auftrag: string): Promise<Stand> {
  const antwort = await fetch(`${API}?auftrag=${encodeURIComponent(auftrag)}`, {
    cache: "no-store",
  })
  if (!antwort.ok) return { stand: "fehler", text: "Auftrag verloren." }
  return (await antwort.json()) as Stand
}

/* ---------- the make-up pictures: only when needed, small ---------- */

const useMakeupBilder = create<{
  je: Record<string, Record<string, string>>
  laden: (figur: string) => Promise<void>
}>()((set) => ({
  je: {},
  laden: async (figur) => {
    try {
      const antwort = await fetch(
        `${API}?makeups=${encodeURIComponent(figur)}`,
        { cache: "no-store" }
      )
      const bilder = (await antwort.json()) as Record<string, string>
      set((s) => ({ je: { ...s.je, [figur]: bilder } }))
    } catch {
      // none yet: the library's pictures stay
    }
  },
}))

/** the make-ups of a figure that have a small picture of their own (rendered when needed) */
export function useMakeupBild(figur: string): Record<string, string> {
  const bilder = useMakeupBilder((s) => s.je[figur])
  useEffect(() => {
    if (!useMakeupBilder.getState().je[figur])
      void useMakeupBilder.getState().laden(figur)
  }, [figur])
  return bilder ?? {}
}

const angefragt = new Set<string>()

/** a make-up rested on for a moment: its small picture (only the make-up, 160 px) – once */
export async function makeupBildAnfragen(daz: VorlageDaz, makeup: string) {
  const key = `${daz.figur}|${makeup}`
  if (angefragt.has(key)) return
  if (useMakeupBilder.getState().je[daz.figur]?.[makeup]) return
  angefragt.add(key)
  try {
    const a = await bestellen(
      { figur: daz.figur, makeup, haarfarbe: daz.haarfarbe },
      true
    )
    if (a.spaeter) {
      // a portrait is waiting: ask again another time
      angefragt.delete(key)
      return
    }
    if (a.auftrag)
      for (let i = 0; i < 120; i++) {
        await warte(2000)
        const s = await standVon(a.auftrag)
        if (s.stand === "fertig") break
        if (s.stand === "fehler" || s.stand === "ersetzt") return
      }
    await useMakeupBilder.getState().laden(daz.figur)
  } catch {
    angefragt.delete(key)
  }
}

/* ---------- the Live-Render switch ---------- */

/**
 * „Live-Render“ as a round switch like Live-Blender in the studios (Hendrik 22.11.2026, Punkt 10; LiveSchalter in
 * licht-panel.tsx). Punkt 5 (Runde 2): off – a grey track with an orange edge and a grey knob, the word strong
 * orange (here it can be switched on, it is off now); on – the track orange, the white knob on the right.
 */
export function LiveRenderSchalter({
  an,
  onAn,
  titel,
}: {
  an: boolean
  onAn: (an: boolean) => void
  titel: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={an}
      onClick={() => onAn(!an)}
      title={titel}
      className="group/live flex shrink-0 items-center gap-2 rounded-md px-1 py-1"
    >
      <span
        aria-hidden
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full border-[1.5px] border-[#e87d0d] transition-colors",
          an
            ? "bg-[#e87d0d] shadow-[0_0_12px_rgba(232,125,13,0.5)]"
            : "bg-[#3a3b3e] group-hover/live:bg-[#45464a]"
        )}
      >
        <span
          className={cn(
            "absolute top-[2px] size-[17px] rounded-full shadow transition-[left,background-color]",
            an ? "left-[21px] bg-white" : "left-[2px] bg-[#8d8e93]"
          )}
        />
      </span>
      <span className="text-[13px] font-bold text-[#f0a050]">
        Live-Render
      </span>
    </button>
  )
}

/** „Abbrechen“ beside the switch – a round pill like it (Punkt 5, Runde 2) */
export const ABBRECHEN_PILLE =
  "flex min-w-0 flex-1 animate-in items-center justify-center gap-1.5 rounded-full border border-red-400/60 bg-red-500/10 px-3 py-1.5 text-[12px] font-semibold text-red-100 transition-colors duration-200 fade-in hover:bg-red-500 hover:text-black motion-reduce:animate-none"

/* ---------- the portrait ---------- */

/**
 * Punkt 16 (Hendrik 22.11.2026): the portrait has its own „Live-Render“ and „Anpassung anzeigen“ – Live-Render is on
 * in ONE place only (the page switches the other off). On: every change is drawn (as before). Off: a change only
 * shows a portrait drawn for it before; „Anpassung anzeigen“ draws the choice once. `children`: what follows below
 * („Speichern“).
 */
export function GesichtVorschau({
  daz,
  live,
  onLive,
  children,
}: {
  daz: VorlageDaz
  live: boolean
  onLive: (an: boolean) => void
  children?: ReactNode
}) {
  const wahl = JSON.stringify(gesichtWahl(daz))
  const [bild, setBild] = useState<{
    jetzt: string
    vorher: string | null
    fuer: string
  }>()
  const [arbeit, setArbeit] = useState<string | null>(null)
  const [fehler, setFehler] = useState<string | null>(null)
  // „Anpassung anzeigen“: the choice asked for once; „Abbrechen“: the choice whose portrait is not waited for
  const [bestellt, setBestellt] = useState<string | null>(null)
  const [verworfen, setVerworfen] = useState<string | null>(null)
  const voll = live || bestellt === wahl

  useEffect(() => {
    if (!voll && verworfen === wahl) return
    // a newer choice (or the section closed): this one's answer is not wanted any more
    let gilt = true
    const aktuell = () => gilt
    const uhr = window.setTimeout(
      () => {
        void (async () => {
          setFehler(null)
          try {
            const a = await bestellen(
              JSON.parse(wahl) as Record<string, unknown>,
              false,
              !voll
            )
            let url = a.bild
            if (!url && a.auftrag) {
              setArbeit("Blender zeichnet das Gesicht …")
              for (;;) {
                await warte(1200)
                if (!aktuell()) return
                const s = await standVon(a.auftrag)
                if (s.stand === "fertig") {
                  url = s.bild
                  break
                }
                if (s.stand === "ersetzt") return
                if (s.stand === "fehler")
                  throw new Error(s.text ?? "Das Gesicht ist nicht entstanden.")
                setArbeit(
                  s.stand === "wartet"
                    ? "Wartet, bis Blender frei ist …"
                    : "Blender zeichnet das Gesicht …"
                )
              }
            }
            if (!aktuell() || !url) return
            const neu = url
            setBild((alt) =>
              alt?.jetzt === neu
                ? { ...alt, fuer: wahl }
                : { jetzt: neu, vorher: alt?.jetzt ?? null, fuer: wahl }
            )
            // a portrait with a make-up also gives that make-up its small picture
            if (JSON.parse(wahl).makeup)
              void useMakeupBilder
                .getState()
                .laden((JSON.parse(wahl) as { figur: string }).figur)
          } catch (caught) {
            if (aktuell())
              setFehler(
                caught instanceof Error ? caught.message : String(caught)
              )
          } finally {
            if (aktuell()) setArbeit(null)
          }
        })()
      },
      voll ? WARTEN_MS : 150
    )
    return () => {
      window.clearTimeout(uhr)
      gilt = false
      setArbeit(null)
    }
  }, [wahl, voll, verworfen])

  // the picture shows the choice as it is now
  const zeigtWahl = bild?.fuer === wahl
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#1c1c1d]">
        {bild?.vorher ? (
          <img
            key={`vorher-${bild.vorher}`}
            src={bild.vorher}
            alt=""
            draggable={false}
            className="absolute inset-0 size-full animate-out object-cover duration-500 fill-mode-forwards fade-out"
          />
        ) : null}
        {bild ? (
          <img
            key={bild.jetzt}
            src={bild.jetzt}
            alt="Gesichts-Vorschau"
            draggable={false}
            className={cn(
              "relative size-full animate-in object-cover transition-opacity duration-500 fade-in",
              (arbeit || !zeigtWahl) && "opacity-60"
            )}
          />
        ) : (
          <span className="flex size-full items-center justify-center text-white/15">
            <ScanFace className="size-16" strokeWidth={1.25} />
          </span>
        )}
        {arbeit ? (
          <span className="absolute inset-x-2 bottom-2 flex items-center justify-center gap-1.5 rounded-md bg-black/75 px-2 py-1 text-[10px] text-q-text-secondary">
            <Loader2 className="size-3 animate-spin text-[#e87d0d]" />
            {arbeit}
          </span>
        ) : null}
      </div>
      {fehler ? (
        <span className="text-[10px] leading-snug text-red-400">{fehler}</span>
      ) : null}
      {/* Punkt 16: „Live-Render“ (round, as in the studios) and „Anpassung anzeigen“ – „Abbrechen“ while it draws */}
      <div className="flex gap-1.5">
        <LiveRenderSchalter
          an={live}
          onAn={onLive}
          titel={
            live
              ? "Live-Render an: das Gesicht wird nach jeder Änderung neu gezeichnet (Prozessor, etwa 15 Sekunden). Klick: aus"
              : "Live-Render fürs Gesicht – dann ist es oben beim Bild der Figur aus"
          }
        />
        {arbeit && !live ? (
          <button
            key="abbrechen"
            type="button"
            onClick={() => {
              setVerworfen(wahl)
              setBestellt(null)
            }}
            title="Nicht auf dieses Gesicht warten – das alte Bild bleibt"
            className={ABBRECHEN_PILLE}
          >
            <X className="size-3.5 shrink-0" strokeWidth={2.75} />
            Abbrechen
          </button>
        ) : (
          <button
            key="anzeigen"
            type="button"
            disabled={live || zeigtWahl || !!arbeit}
            onClick={() => {
              setVerworfen(null)
              setBestellt(wahl)
            }}
            title={
              live
                ? "Live-Render ist an – jede Änderung wird schon gezeichnet"
                : zeigtWahl
                  ? "Das Gesicht zeigt schon die jetzige Wahl"
                  : "Das Gesicht einmal mit der jetzigen Wahl zeichnen (Prozessor, etwa 15 Sekunden)"
            }
            className="flex min-w-0 flex-1 animate-in items-center justify-center gap-1.5 rounded-md border border-white/15 bg-black/30 px-2 py-1.5 text-[12px] text-foreground transition-colors duration-200 fade-in hover:border-[#e87d0d]/60 disabled:opacity-40 disabled:hover:border-white/15 motion-reduce:animate-none"
          >
            <RefreshCw className="size-3.5 shrink-0" />
            <span className="truncate">Anpassung anzeigen</span>
          </button>
        )}
      </div>
      {children}
    </div>
  )
}
