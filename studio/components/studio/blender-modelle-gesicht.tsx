"use client"

/* eslint-disable @next/next/no-img-element -- local previews bypass the image proxy */

import { useEffect, useState } from "react"
import { Loader2, ScanFace } from "lucide-react"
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
  klein = false
): Promise<Antwort> {
  const antwort = await fetch(API, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ auswahl, klein }),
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

/* ---------- the portrait ---------- */

export function GesichtVorschau({ daz }: { daz: VorlageDaz }) {
  const wahl = JSON.stringify(gesichtWahl(daz))
  const [bild, setBild] = useState<{ jetzt: string; vorher: string | null }>()
  const [arbeit, setArbeit] = useState<string | null>(null)
  const [fehler, setFehler] = useState<string | null>(null)

  useEffect(() => {
    // a newer choice (or the section closed): this one's answer is not wanted any more
    let gilt = true
    const aktuell = () => gilt
    const uhr = window.setTimeout(() => {
      void (async () => {
        setFehler(null)
        try {
          const a = await bestellen(JSON.parse(wahl) as Record<string, unknown>)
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
              ? alt
              : { jetzt: neu, vorher: alt?.jetzt ?? null }
          )
          // a portrait with a make-up also gives that make-up its small picture
          if (JSON.parse(wahl).makeup)
            void useMakeupBilder
              .getState()
              .laden((JSON.parse(wahl) as { figur: string }).figur)
        } catch (caught) {
          if (aktuell())
            setFehler(caught instanceof Error ? caught.message : String(caught))
        } finally {
          if (aktuell()) setArbeit(null)
        }
      })()
    }, WARTEN_MS)
    return () => {
      window.clearTimeout(uhr)
      gilt = false
    }
  }, [wahl])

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
              arbeit && "opacity-60"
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
      ) : (
        <span className="text-[10px] leading-snug text-q-text-tertiary">
          Gesicht in Porträtlicht, ohne Haare – Blender rechnet es nach jeder
          Änderung neu (Prozessor, etwa 15 Sekunden).
        </span>
      )}
    </div>
  )
}
