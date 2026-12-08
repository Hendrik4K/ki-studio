"use client"

/* eslint-disable @next/next/no-img-element -- the bridge's own renders */

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import type { PointerEvent as ReactPointerEvent } from "react"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import {
  Check,
  ChevronRight,
  Loader2,
  RotateCcw,
  RotateCw,
  Shirt,
} from "lucide-react"

import {
} from "@/generation/actions"
import {
  endLiveBlender,
  loadLiveBlender,
  orderLiveBlender,
  startLiveBlender,
} from "@/generation/live-blender-client"
import type {
  DazStoff,
  DazStoffSim,
  VorlageDaz,
} from "@/lib/studio/blender-vorlagen"
import type { GwBibliothek, GwEintrag } from "@/lib/studio/goldener-workflow"
import { cn } from "@/lib/utils"
import { ZonenRegler } from "@/components/studio/zonen-regler"
import type { ReglerZone } from "@/components/studio/zonen-regler"
import { TeileKasten, ZugeschnittenBild } from "./blender-modelle-daz"
import {
  NochLeer,
  versatzStil,
  verschoben,
  ZurueckKnopf,
  webglMoeglich,
} from "./maus-kamera"
import type { MausKamera } from "./maus-kamera"
import { SpeedVorschau } from "./speed-vorschau"
import { StatusLaufband } from "./status-laufband"
import { shotVersatz, type FigurInfo } from "@/lib/studio/shot-planer"
import { warte } from "@/lib/studio/helfer"

/*
 * Kleiderschrank K3 (Hendrik 21.11.2026): under the person's picture a menu of the pieces worn – a small
 * picture, the name, an arrow. Folded out: sliders for the fabric of that piece (blender/daz/daz_stoff.py):
 * brightness, colour strength, gloss, distance from the skin and the shapes the piece brings itself (wider,
 * looser, sleeves …). With Live-Render on, the picture turns into a close-up of the piece from a Live-Blender
 * session (the bridge's queue, docs/live-blender-plan.md) – every slider shows at once; „Schnell | Normal | Fein“
 * in the picture picks how it is drawn, the mouse (or the dial) turns the camera round the piece.
 */

/** how the close-up is drawn: grey clay (4 samples), 16 or 32 samples – all Cycles, which keeps the figure on the GPU */
export type NahModus = "schnell" | "normal" | "fein"
export const NAH_MODI: {
  id: NahModus
  name: string
  groesse: [number, number]
  samples: number
  /** "grau": grey clay without fabrics, else as it is */
  ansicht?: "grau"
  titel: string
  /** about how long one picture takes (for the time in the status line) */
  sekunden: number
}[] = [
  {
    id: "schnell",
    name: "Schnell",
    groesse: [400, 500],
    samples: 4,
    ansicht: "grau",
    sekunden: 1,
    titel:
      "Grau ohne Stoffe und Farben – nur Form und Faltenwurf, am schnellsten (etwa 1 Sekunde je Bild)",
  },
  {
    id: "normal",
    name: "Normal",
    groesse: [512, 640],
    samples: 16,
    sekunden: 3,
    titel:
      "Mit Stoffen und Farben, Cycles mit 16 Samples – etwa 3 Sekunden je Bild",
  },
  {
    id: "fein",
    name: "Fein",
    groesse: [512, 640],
    samples: 32,
    sekunden: 3.5,
    titel: "Cycles mit 32 Samples, am saubersten – etwa 3½ Sekunden je Bild",
  },
]

/** the render mode of the close-up – kept in this browser */
export const useNahModus = create<{
  modus: NahModus
  setModus: (modus: NahModus) => void
}>()(
  persist(
    (set) => ({ modus: "schnell", setModus: (modus) => set({ modus }) }),
    {
      name: "ki.kleiderschrank-nah-modus",
    }
  )
)

/* ---------- the shapes of a piece ---------- */

type StoffForm = {
  id: string
  name: string
  original: string
  min: number
  max: number
}

const formenLager = new Map<string, StoffForm[] | "fehler">()
const formenWarten = new Map<string, Promise<void>>()

/** The piece's own shapes for its sliders (app/api/goldener-workflow ?stoff=) – once per piece. */
function useStoffFormen(
  stueck: string | null
): StoffForm[] | "laedt" | "fehler" {
  const [, neu] = useState(0)
  useEffect(() => {
    if (!stueck || formenLager.has(stueck)) return
    let aktiv = true
    const warten =
      formenWarten.get(stueck) ??
      fetch(`/api/goldener-workflow?stoff=${encodeURIComponent(stueck)}`, {
        cache: "no-store",
      })
        .then((r) => r.json())
        .then((d: { formen?: StoffForm[] }) => {
          formenLager.set(stueck, Array.isArray(d.formen) ? d.formen : "fehler")
        })
        .catch(() => {
          formenLager.set(stueck, "fehler")
        })
        .finally(() => formenWarten.delete(stueck))
    formenWarten.set(stueck, warten)
    void warten.then(() => aktiv && neu((n) => n + 1))
    return () => {
      aktiv = false
    }
  }, [stueck])
  if (!stueck) return []
  return formenLager.get(stueck) ?? "laedt"
}

/* ---------- cloth simulation values (Runde 6, 26.11.2026) ---------- */

/** the manufacturer's dForce values of a piece (null = no dForce piece, nothing to set) */
type DforceWerte = Record<string, number> | null
const dforceLager = new Map<string, DforceWerte | "fehler">()
const dforceWarten = new Map<string, Promise<void>>()

function useDforce(stueck: string | null): DforceWerte | "laedt" | "fehler" {
  const [, neu] = useState(0)
  useEffect(() => {
    if (!stueck || dforceLager.has(stueck)) return
    let aktiv = true
    const warten =
      dforceWarten.get(stueck) ??
      fetch(`/api/goldener-workflow?dforce=${encodeURIComponent(stueck)}`, {
        cache: "no-store",
      })
        .then((r) => r.json())
        .then((d: { dforce?: { werte?: Record<string, number> } | null }) => {
          dforceLager.set(stueck, d.dforce ? (d.dforce.werte ?? {}) : null)
        })
        .catch(() => {
          dforceLager.set(stueck, "fehler")
        })
        .finally(() => dforceWarten.delete(stueck))
    dforceWarten.set(stueck, warten)
    void warten.then(() => aktiv && neu((n) => n + 1))
    return () => {
      aktiv = false
    }
  }, [stueck])
  if (!stueck) return null
  return dforceLager.get(stueck) ?? "laedt"
}

const GRAU_BLAU = "#7dd3fc"
const SIM_ORANGE = "#f0a050"
const SIM_GRUEN = "#86efac"
const SIM_DICHTE_MAX = 400 // g/m² at the right end of the weight slider

type SimFeld = {
  feld: keyof DazStoffSim
  name: string
  titel: string
  /** the manufacturer's channel in the dForce values and its fallback */
  kanal: string
  start: number
  zonen: ReglerZone[]
  /** the slider (0…1) ↔ the stored value */
  zuStelle: (v: number) => number
  vonStelle: (p: number) => number
}

const rund = (x: number, schritt: number) => Math.round(x / schritt) * schritt
const SIM_FELDER: SimFeld[] = [
  {
    feld: "steif",
    name: "Steifigkeit",
    titel: "Wie steif der Stoff beim Fallen ist: weich fällt in Falten, steif bleibt in Form",
    kanal: "Bend Stiffness",
    start: 0.5,
    zonen: [
      { text: "weich", farbe: GRAU_BLAU },
      { text: "mittel", farbe: SIM_GRUEN },
      { text: "steif", farbe: SIM_ORANGE },
    ],
    zuStelle: (v) => v,
    vonStelle: (p) => rund(p, 0.01),
  },
  {
    feld: "dichte",
    name: "Gewicht",
    titel: "Wie schwer der Stoff ist (Gramm je Quadratmeter): schwerer hängt mehr",
    kanal: "Density",
    start: 180,
    zonen: [
      { text: "leicht", farbe: GRAU_BLAU },
      { text: "mittel", farbe: SIM_GRUEN },
      { text: "schwer", farbe: SIM_ORANGE },
    ],
    zuStelle: (v) => Math.min(1, v / SIM_DICHTE_MAX),
    vonStelle: (p) => Math.max(20, rund(p * SIM_DICHTE_MAX, 5)),
  },
  {
    feld: "dehnung",
    name: "Dehnung",
    titel: "Wie fest der Stoff gegen Ziehen hält: links gibt er nach, rechts bleibt er straff",
    kanal: "Stretch Stiffness",
    start: 0.8,
    zonen: [
      { text: "dehnbar", farbe: GRAU_BLAU },
      { text: "straff", farbe: SIM_ORANGE },
    ],
    zuStelle: (v) => v,
    vonStelle: (p) => rund(p, 0.01),
  },
  {
    feld: "reibung",
    name: "Reibung",
    titel: "Wie sehr der Stoff auf der Haut und an sich selbst haftet",
    kanal: "Friction",
    start: 0.4,
    zonen: [
      { text: "glatt", farbe: GRAU_BLAU },
      { text: "griffig", farbe: SIM_ORANGE },
    ],
    zuStelle: (v) => v,
    vonStelle: (p) => rund(p, 0.01),
  },
]

/** „grob“ (Live-Vorschau 08.12.2026): die schnelle Fassung ist zu sehen, die volle Rechnung läuft noch */
export type SimStand = "laeuft" | "grob" | "fertig" | "fehler"

/** the cloth sliders of a dForce piece, in the zones style; start value = the manufacturer's value */
function SimRegler({
  stueck,
  wert,
  onChange,
  simStand,
}: {
  stueck: string
  wert: DazStoff
  onChange: (wert: DazStoff) => void
  simStand?: SimStand
}) {
  const dforce = useDforce(stueck)
  if (!dforce || dforce === "fehler") return null
  if (dforce === "laedt") return null
  const hand = wert.sim ?? {}
  const setze = (sim: DazStoffSim) => {
    const rein = Object.keys(sim).length ? sim : undefined
    const neu = { ...wert }
    if (rein) neu.sim = rein
    else delete neu.sim
    onChange(neu)
  }
  return (
    <div className="mt-0.5 flex flex-col gap-1.5 border-t border-white/8 pt-1.5">
      <span className="text-[10px] font-semibold tracking-wide text-[#f0a050] uppercase">
        Stoff beim Fallen
      </span>
      {SIM_FELDER.map((f) => {
        const hersteller = dforce[f.kanal] ?? f.start
        const jetzt = hand[f.feld] ?? hersteller
        return (
          <div key={f.feld} className="flex flex-col gap-0.5">
            <span
              title={f.titel}
              className="flex items-center justify-between text-[11px] text-q-text-secondary"
            >
              <span>{f.name}</span>
              {hand[f.feld] !== undefined ? (
                <span className="text-[#f0a050]">angepasst</span>
              ) : (
                <span className="text-q-text-tertiary">Hersteller</span>
              )}
            </span>
            <ZonenRegler
              label={f.name}
              stelle={f.zuStelle(jetzt)}
              zonen={f.zonen}
              textKlasse="text-[10px]"
              onStelle={(p) => {
                const v = f.vonStelle(p)
                const sonst = { ...hand }
                // back on the manufacturer's value = nothing set by hand
                if (Math.abs(v - hersteller) < (f.feld === "dichte" ? 3 : 0.015))
                  delete sonst[f.feld]
                else sonst[f.feld] = v
                setze(sonst)
              }}
            />
          </div>
        )
      })}
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 text-[10px]">
          {simStand === "laeuft" ? (
            <span className="flex items-center gap-1.5 text-[#f0a050]">
              <Loader2 className="size-3 shrink-0 animate-spin" />
              Stoff wird simuliert …
            </span>
          ) : simStand === "grob" ? (
            <span className="flex items-center gap-1.5 text-[#f0c090]">
              <Loader2 className="size-3 shrink-0 animate-spin" />
              Stoff grob zu sehen – fein kommt gleich
            </span>
          ) : simStand === "fertig" ? (
            <span className="flex items-center gap-1.5 text-emerald-300">
              <Check className="size-3 shrink-0" />
              Stoff fertig
            </span>
          ) : simStand === "fehler" ? (
            <span className="text-red-300">
              Die Simulation ging nicht – das Bild zeigt die Kleidung ohne.
            </span>
          ) : null}
        </span>
        {Object.keys(hand).length ? (
          <button
            type="button"
            onClick={() => setze({})}
            className="shrink-0 rounded-md border border-white/10 px-2 py-0.5 text-[11px] text-q-text-secondary hover:border-[#e87d0d]/60 hover:text-foreground"
          >
            Zurück auf Hersteller
          </button>
        ) : null}
      </div>
    </div>
  )
}

/* ---------- the menu ---------- */

/** the picture of a piece in the colour it is worn in (as in DazAnziehen) */
function stueckBild(k: GwEintrag, wert: VorlageDaz): string | null {
  const liste = k.varianten ?? []
  const teil = liste[0]?.teil ?? ""
  const standard = liste.find((f) => (f.teil ?? "") === teil && f.standard)?.id
  const gewaehlt = wert.kleidungFarbe[k.id]?.[teil] ?? standard
  if (!gewaehlt || gewaehlt === standard) return k.bild
  return liste.find((f) => f.id === gewaehlt)?.bild ?? k.bild
}

const prozent = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)} %`

/** One slider: name, the range, the value – a double click goes back to 0. Also the sliders of the looks
    (nail polish, lips, skin – Kleiderschrank K4, blender-modelle-daz.tsx). */
export function Regler({
  name,
  titel,
  wert,
  min,
  max,
  schritt,
  anzeige,
  onChange,
}: {
  name: string
  titel?: string
  wert: number
  min: number
  max: number
  schritt: number
  anzeige: (v: number) => string
  onChange: (v: number) => void
}) {
  return (
    <label
      title={titel ? `${titel} – Doppelklick: zurück` : "Doppelklick: zurück"}
      className="flex items-center gap-2 text-[11px] text-foreground"
    >
      <span className="w-[7.25rem] shrink-0 truncate text-[10.5px]">
        {name}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={schritt}
        value={wert}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => onChange(0)}
        className="min-w-0 flex-1 accent-[#e87d0d]"
      />
      <span
        className={cn(
          "w-12 shrink-0 text-right text-[10.5px] tabular-nums",
          wert ? "text-[#f0a050]" : "text-q-text-tertiary"
        )}
      >
        {anzeige(wert)}
      </span>
    </label>
  )
}

/**
 * A fat bar slider (Hendrik 22.11.2026, Punkt 8/12): the bar fills orange from 0 (from the middle when the range
 * goes below 0), a white line marks the value. `gross` („Kopf wie …“): a tall bar with the name and the value in it,
 * bold and white; otherwise („Body Transformer“) the bold name in front and a thick bar. Under it a real range input
 * (invisible) – drag, click, the arrow keys; a double click goes back to 0.
 */
export function BalkenRegler({
  name,
  titel,
  wert,
  min,
  max,
  schritt,
  anzeige,
  onChange,
  gross,
}: {
  name: string
  titel?: string
  wert: number
  min: number
  max: number
  schritt: number
  anzeige: (v: number) => string
  onChange: (v: number) => void
  gross?: boolean
}) {
  const anteil = (v: number) =>
    Math.min(100, Math.max(0, ((v - min) / (max - min || 1)) * 100))
  const nullpunkt = anteil(Math.min(max, Math.max(min, 0)))
  const hier = anteil(wert)
  const von = Math.min(nullpunkt, hier)
  const breite = Math.abs(hier - nullpunkt)
  const balken = (
    <span
      className={cn(
        "relative block min-w-0 flex-1 overflow-hidden border transition-colors has-[:focus-visible]:border-white/70",
        gross
          ? "h-11 rounded-lg border-white/12 bg-white/[0.07]"
          : "h-[18px] rounded-full border-white/10 bg-white/[0.08]",
        wert ? "border-[#e87d0d]/50" : ""
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute inset-y-0 transition-[left,width] duration-75",
          gross ? "bg-[#e87d0d]/80" : "bg-[#e87d0d]"
        )}
        style={{ left: `${von}%`, width: `${breite}%` }}
      />
      {/* the value: a white line (at 0 a dim one) */}
      <span
        aria-hidden
        className={cn(
          "absolute inset-y-0 w-[3px] -translate-x-1/2 rounded-full",
          wert ? "bg-white" : "bg-white/35"
        )}
        style={{ left: `clamp(2px, ${hier}%, calc(100% - 2px))` }}
      />
      {gross ? (
        <span
          aria-hidden
          className="pointer-events-none relative flex h-full items-center justify-between gap-2 px-3 text-[15px] font-black text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]"
        >
          <span className="truncate">{name}</span>
          <span className="shrink-0 text-[13px] font-bold tabular-nums">
            {anzeige(wert)}
          </span>
        </span>
      ) : null}
      <input
        type="range"
        aria-label={name}
        min={min}
        max={max}
        step={schritt}
        value={wert}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => onChange(0)}
        className="absolute inset-0 size-full cursor-ew-resize opacity-0"
      />
    </span>
  )
  return (
    <label
      title={titel ? `${titel} – Doppelklick: zurück` : "Doppelklick: zurück"}
      className="flex items-center gap-2"
    >
      {gross ? (
        balken
      ) : (
        <>
          <span className="w-[7.5rem] shrink-0 truncate text-[12px] font-bold text-white">
            {name}
          </span>
          {balken}
          <span
            className={cn(
              "w-11 shrink-0 text-right text-[11.5px] font-semibold tabular-nums",
              wert ? "text-[#f0a050]" : "text-q-text-tertiary"
            )}
          >
            {anzeige(wert)}
          </span>
        </>
      )}
    </label>
  )
}

/** a piece's sliders without the neutral ones – undefined when nothing is left */
function bereinigt(s: DazStoff): DazStoff | undefined {
  const raus: DazStoff = {}
  for (const feld of ["hell", "satt", "glanz", "abstand"] as const)
    if (s[feld]) raus[feld] = s[feld]
  const formen = Object.fromEntries(
    Object.entries(s.formen ?? {}).filter(([, v]) => v)
  )
  if (Object.keys(formen).length) raus.formen = formen
  const sim = Object.fromEntries(
    Object.entries(s.sim ?? {}).filter(([, v]) => typeof v === "number")
  )
  if (Object.keys(sim).length) raus.sim = sim
  return Object.keys(raus).length ? raus : undefined
}

/** The sliders of one piece, folded out under its line. */
function StoffRegler({
  stueck,
  wert,
  onChange,
  simStand,
}: {
  stueck: string
  wert: DazStoff
  onChange: (wert: DazStoff) => void
  simStand?: SimStand
}) {
  const formen = useStoffFormen(stueck)
  const setze = (patch: Partial<DazStoff>) => onChange({ ...wert, ...patch })
  const formSetzen = (id: string, v: number) =>
    setze({ formen: { ...wert.formen, [id]: v } })
  const angepasst = !!bereinigt(wert)
  return (
    <div className="flex flex-col gap-1.5 px-1 pt-1.5 pb-2">
      <Regler
        name="Helligkeit"
        titel="Die Stofffarbe heller oder dunkler"
        wert={wert.hell ?? 0}
        min={-0.5}
        max={0.5}
        schritt={0.05}
        anzeige={prozent}
        onChange={(hell) => setze({ hell })}
      />
      <Regler
        name="Farbstärke"
        titel="Kräftigere oder blassere Farbe (ganz links grau)"
        wert={wert.satt ?? 0}
        min={-1}
        max={1}
        schritt={0.05}
        anzeige={prozent}
        onChange={(satt) => setze({ satt })}
      />
      <Regler
        name="Glanz"
        titel="Matt (minus) oder glänzend (plus)"
        wert={wert.glanz ?? 0}
        min={-1}
        max={1}
        schritt={0.05}
        anzeige={prozent}
        onChange={(glanz) => setze({ glanz })}
      />
      <Regler
        name="Abstand"
        titel="Wie weit der Stoff zusätzlich von der Haut bzw. der Schicht darunter absteht – wie dickerer Stoff"
        wert={wert.abstand ?? 0}
        min={-2}
        max={6}
        schritt={0.5}
        anzeige={(v) =>
          `${v > 0 ? "+" : ""}${v.toLocaleString("de-DE", { minimumFractionDigits: 1 })} mm`
        }
        onChange={(abstand) => setze({ abstand })}
      />
      {formen === "laedt" ? (
        <span className="flex items-center gap-1.5 text-[10px] text-q-text-tertiary">
          <Loader2 className="size-3 animate-spin text-[#e87d0d]" />
          Die Formen des Stücks werden gelesen …
        </span>
      ) : formen === "fehler" ? (
        <span className="text-[10px] text-red-300">
          Die Formen des Stücks ließen sich nicht lesen.
        </span>
      ) : formen.length ? (
        <div className="mt-0.5 flex flex-col gap-1 border-t border-white/8 pt-1.5">
          <span className="text-[10px] font-semibold tracking-wide text-[#f0a050] uppercase">
            Sitz und Weite
          </span>
          {formen.map((f) => (
            <Regler
              key={f.id}
              name={f.name}
              titel={`Eigene Form des Stücks: „${f.original}“`}
              wert={wert.formen?.[f.id] ?? 0}
              min={f.min}
              max={f.max}
              schritt={0.05}
              anzeige={prozent}
              onChange={(v) => formSetzen(f.id, v)}
            />
          ))}
        </div>
      ) : null}
      <SimRegler
        stueck={stueck}
        wert={wert}
        onChange={onChange}
        simStand={simStand}
      />
      {angepasst ? (
        <button
          type="button"
          onClick={() => onChange({})}
          className="self-end rounded-md border border-white/10 px-2 py-0.5 text-[11px] text-q-text-secondary hover:border-[#e87d0d]/60 hover:text-foreground"
        >
          Alles wie geliefert
        </button>
      ) : null}
    </div>
  )
}

/**
 * The pieces worn, one line each (K3 Punkt 10): a small picture, the name and an arrow; one piece folds out at a
 * time – its sliders below. Changes go into the Vorlage (daz.stoff) and are baked into the figure when it is built.
 */
export function StoffMenue({
  bib,
  wert,
  onChange,
  offen,
  onOffen,
  live,
  fuellen,
  simStand,
}: {
  bib: GwBibliothek
  wert: VorlageDaz
  onChange: (wert: VorlageDaz) => void
  /** the piece folded out (its .duf) */
  offen: string | null
  onOffen: (stueck: string | null) => void
  /** Live-Render is on: a piece folded out shows its close-up */
  live: boolean
  /** Punkt 11 (Hendrik 22.11.2026): fill the room given (the column down to the Body Transformer) – a longer list
      scrolls in it, softly fading out at the edge, its bar only shown while it scrolls */
  fuellen?: boolean
  /** Runde 6: the state of the cloth simulation of the Live-Render (null = off) */
  simStand?: SimStand
}) {
  const stuecke = wert.kleidung
    .map((id) => bib.kleidung.find((k) => k.id === id))
    .filter((k): k is GwEintrag => !!k)
  if (!stuecke.length) return null
  const stoffSetzen = (id: string, s: DazStoff) => {
    const neu = { ...wert.stoff }
    const sauber = bereinigt(s)
    if (sauber) neu[id] = sauber
    else delete neu[id]
    onChange({ ...wert, stoff: Object.keys(neu).length ? neu : undefined })
  }
  const liste = (
      <div className="flex flex-col overflow-hidden rounded-xl border border-white/8 bg-black/20">
        {stuecke.map((k) => {
          const auf = offen === k.id
          const bild = stueckBild(k, wert)
          const angepasst = !!wert.stoff?.[k.id]
          return (
            <div
              key={k.id}
              className={cn(
                "flex flex-col border-b border-white/6 last:border-b-0",
                auf && "bg-[#e87d0d]/[0.07]"
              )}
            >
              <button
                type="button"
                aria-expanded={auf}
                onClick={() => onOffen(auf ? null : k.id)}
                title={
                  auf
                    ? "Zuklappen"
                    : `Den Stoff von „${k.name}“ einstellen${live ? " – das Bild zeigt das Stück nah" : ""}`
                }
                className="group/zeile flex items-center gap-2 px-1.5 py-1 text-left transition-colors hover:bg-white/[0.04]"
              >
                <span className="flex h-10 w-8 shrink-0 items-center justify-center overflow-hidden rounded bg-black/40">
                  {bild ? (
                    <ZugeschnittenBild
                      src={bild}
                      className="size-full object-contain"
                    />
                  ) : (
                    <Shirt className="size-4 text-q-text-tertiary" />
                  )}
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-[12px]",
                    auf ? "font-semibold text-white" : "text-foreground"
                  )}
                >
                  {k.name}
                </span>
                {angepasst ? (
                  <span
                    title="Stoff angepasst"
                    className="size-1.5 shrink-0 rounded-full bg-[#f0a050]"
                  />
                ) : null}
                <ChevronRight
                  aria-hidden
                  className={cn(
                    "size-4 shrink-0 text-q-text-secondary transition-transform duration-300 ease-out group-hover/zeile:text-foreground motion-reduce:transition-none",
                    auf && "rotate-90 text-[#e87d0d]"
                  )}
                />
              </button>
              <div
                inert={!auf}
                className={cn(
                  "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
                  auf
                    ? "grid-rows-[1fr] opacity-100"
                    : "grid-rows-[0fr] opacity-0"
                )}
              >
                <div className="min-h-0 overflow-hidden">
                  {auf ? (
                    <StoffRegler
                      stueck={k.id}
                      wert={wert.stoff?.[k.id] ?? {}}
                      onChange={(s) => stoffSetzen(k.id, s)}
                      simStand={simStand}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          )
        })}
      </div>
  )
  return (
    <div className={cn("flex flex-col gap-1.5", fuellen && "h-full min-h-0")}>
      <span className="flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-white">
        <Shirt aria-hidden className="size-4" />
        Angezogen
      </span>
      {fuellen ? (
        <div className="min-h-0 flex-1">
          <TeileKasten fuellen>{liste}</TeileKasten>
        </div>
      ) : (
        liste
      )}
      {/* Punkt 13 (Hendrik 22.11.2026): no explanation under the menu – the buttons say it */}
    </div>
  )
}

/* ---------- the close-up (Live-Blender) ---------- */

export type NahWahl = {
  art: "ganz" | "teil"
  teil?: string
  drehung: number
  modus: NahModus
  /** Hendrik 08.12.2026: die ganze Figur mit der Kamera des Shot-Planers (Maus im Bild) statt „ganz“ + Drehung */
  kamera?: MausKamera
}

export type NahStand = {
  /** Runde 6: the cloth simulation behind the picture (only with the switch on and a DAZ pose) */
  sim?: SimStand
  bild?: string
  /** the picture shows exactly what is asked for now */
  aktuell: boolean
  laeuft: boolean
  text?: string
  /** when this picture was ordered (ms) – the time in the status line counts from there */
  seit?: number
  fehler?: string
  /** Blender's note, e.g. the built figure does not wear the piece yet */
  hinweis?: string
  /** the camera the picture shown was rendered with (whole figure with the mouse) – the picture follows the mouse
      from it at once (shotVersatz) until Blender's new one is there */
  bildKamera?: MausKamera
}

/**
 * One Live-Blender session for the Kleiderschrank's figure (the bridge, modell_aufnahmen.py „live“): opened the first
 * time a close-up is wanted, every change orders one picture – a newer order replaces one not yet begun. It ends when
 * it is not wanted any more (switched off, another figure, the page closed); the bridge ends it itself after a while
 * without orders or when another job waits for the graphics card.
 */
/** was die Brücke über die Stoffsimulation meldet (grob: die schnelle Fassung, „voll“: der Stand der vollen) */
type SimMeldung = {
  status?: Exclude<SimStand, "grob">
  schluessel?: string
  grob?: boolean
  voll?: string
}

export function useNahbild({
  an,
  figur,
  wahl,
  stoff,
  warten = false,
}: {
  an: boolean
  figur: { pfad: string; blend: string; dazPose?: string } | null
  wahl: NahWahl | null
  stoff: Record<string, DazStoff> | undefined
  /** the mouse is moving the camera and Speed shows it: Blender gets the picture only after letting go */
  warten?: boolean
}): NahStand {
  const sitzungAuftrag =
    an && figur?.blend
      ? {
          pfad: figur.pfad,
          blend: figur.blend,
          ...(figur.dazPose ? { daz_pose: figur.dazPose } : {}),
        }
      : null
  const sitzungKey = sitzungAuftrag ? JSON.stringify(sitzungAuftrag) : ""
  const modus = NAH_MODI.find((m) => m.id === wahl?.modus) ?? NAH_MODI[0]
  const bestellung =
    sitzungAuftrag && wahl
      ? {
          licht: "stufe3",
          ansicht: modus.ansicht ?? "textur",
          groesse: modus.groesse,
          samples: modus.samples,
          kamera:
            wahl.art === "ganz" && wahl.kamera
              ? { art: "shot", ...wahl.kamera }
              : {
                  art: wahl.art,
                  drehung: Math.round(wahl.drehung),
                  ...(wahl.art === "teil" && wahl.teil
                    ? { teil: wahl.teil }
                    : {}),
                },
          stoff: stoff ?? {},
        }
      : null
  // Runde 6: the cloth simulation finished after the picture was ordered → order the same picture once more (the
  // bridge now gives the Live-Blender the finished result)
  const [simFertig, setSimFertig] = useState("")
  const [simStand, setSimStand] = useState<SimStand | undefined>(undefined)
  const [simBeobachten, setSimBeobachten] = useState<string | null>(null)
  const simAngewendet = useRef("")
  const key = bestellung
    ? `${sitzungKey}|${JSON.stringify(bestellung)}${simFertig ? `|${simFertig}` : ""}`
    : ""

  const [bild, setBild] = useState<{
    url: string
    fuer: string
    sitzung: string
    hinweis?: string
    kamera?: MausKamera
  } | null>(null)
  const [stand, setStand] = useState<{
    fuer: string
    laeuft: boolean
    text?: string
    seit?: number
    fehler?: string
  } | null>(null)
  const sitzung = useRef<{ id: string; fuer: string } | null>(null)
  /** the bridge's note on the simulation: shown, and while it runs the status is watched on (see below) */
  const simMelden = (
    s: SimMeldung | undefined,
    id: string
  ) => {
    // die grobe Fassung ist fertig, die volle läuft noch: zeigen und weiter beobachten
    const grob = s?.status === "fertig" && !!s.grob && s.voll === "laeuft"
    setSimStand(grob ? "grob" : s?.status)
    if (
      s?.status === "fertig" &&
      s.schluessel &&
      simAngewendet.current !== s.schluessel
    ) {
      setSimFertig(s.schluessel)
      setSimBeobachten(grob ? id : null)
    } else if (s?.status === "laeuft" || grob) setSimBeobachten(id)
    else setSimBeobachten(null)
  }
  const startet = useRef<{ fuer: string; warten: Promise<string> } | null>(null)
  const lauf = useRef<{ fuer: string } | null>(null)

  const beenden = () => {
    const alt = sitzung.current
    sitzung.current = null
    startet.current = null
    if (alt) void endLiveBlender(alt.id).catch(() => undefined)
  }

  /** the session for this figure – started once, a second order waits for the same start */
  async function sitzungHolen(
    auftrag: NonNullable<typeof sitzungAuftrag>,
    fuer: string
  ): Promise<string> {
    if (sitzung.current?.fuer === fuer) return sitzung.current.id
    if (startet.current?.fuer === fuer) return startet.current.warten
    beenden()
    const warten = (async () => {
      const r = (await startLiveBlender(auftrag)) as {
        id?: string
        fehler?: string
      }
      if (!r?.id)
        throw new Error(r?.fehler ?? "Live-Blender konnte nicht starten.")
      if (startet.current?.fuer === fuer) {
        sitzung.current = { id: r.id, fuer }
        startet.current = null
      } else void endLiveBlender(r.id).catch(() => undefined)
      return r.id
    })()
    startet.current = { fuer, warten }
    try {
      return await warten
    } catch (caught) {
      if (startet.current?.warten === warten) startet.current = null
      throw caught
    }
  }

  useEffect(() => {
    if (!sitzungAuftrag || !bestellung || bild?.fuer === key || warten) return
    if (lauf.current?.fuer === key) return
    const auftrag = sitzungAuftrag
    const fuer = sitzungKey
    const order = bestellung
    const kameraBestellt = wahl?.art === "ganz" ? wahl.kamera : undefined
    // a slider being dragged: only its last value is ordered
    const t = window.setTimeout(() => {
      const meiner = { fuer: key }
      const seit = Date.now()
      lauf.current = meiner
      const istMeiner = () => lauf.current === meiner
      const zeigen = (text: string) =>
        setStand((alt) =>
          alt?.fuer === key && alt.text === text
            ? alt
            : { fuer: key, laeuft: true, text, seit }
        )
      zeigen("wartet auf Blender")
      void (async () => {
        try {
          for (let versuch = 0; versuch < 3; versuch++) {
            if (!sitzung.current) zeigen("Blender öffnet die Figur …")
            const id = await sitzungHolen(auftrag, fuer)
            if (!istMeiner()) return
            const o = (await orderLiveBlender(id, order)) as {
              nummer?: number
              fehler?: string
              stoffsim_netz?: string
            }
            simAngewendet.current = o?.stoffsim_netz ?? ""
            if (!o?.nummer) {
              // the session is over (another job came first, a pause, the bridge restarted): a new one
              if (sitzung.current?.id === id) sitzung.current = null
              continue
            }
            for (;;) {
              await warte(400)
              if (!istMeiner()) return
              const st = (await loadLiveBlender(id)) as {
                status?: string
                schritt?: string
                bild?: { nummer: number; url: string; hinweis?: string }
                fehler?: { nummer?: number; text?: string } | string
                fortschritt?: { nummer: number; x: number; y: number }
                stoffsim?: SimMeldung
              }
              if (!istMeiner()) return
              simMelden(st.stoffsim, id)
              if (typeof st.fehler === "string") {
                if (sitzung.current?.id === id) sitzung.current = null
                break
              }
              if (st.fehler && st.fehler.nummer === o.nummer)
                throw new Error(
                  st.fehler.text ?? "Blender hat kein Bild geliefert."
                )
              if (st.bild && st.bild.nummer >= o.nummer) {
                lauf.current = null
                setBild({
                  url: st.bild.url,
                  fuer: key,
                  sitzung: fuer,
                  hinweis: st.bild.hinweis,
                  kamera: kameraBestellt,
                })
                setStand(null)
                return
              }
              if (st.status === "fehler") {
                if (sitzung.current?.id === id) sitzung.current = null
                throw new Error(st.schritt ?? "Blender ist gescheitert.")
              }
              if (st.status === "ende") {
                if (sitzung.current?.id === id) sitzung.current = null
                break
              }
              const f =
                st.fortschritt?.nummer === o.nummer ? st.fortschritt : null
              zeigen(
                st.status === "bereit"
                  ? f
                    ? `rendert – ${f.x} von ${f.y}`
                    : "rendert …"
                  : (st.schritt ?? "Blender öffnet die Figur …")
              )
            }
          }
          throw new Error("Live-Blender konnte nicht starten.")
        } catch (caught) {
          if (!istMeiner()) return
          lauf.current = null
          setStand({
            fuer: key,
            laeuft: false,
            fehler: caught instanceof Error ? caught.message : String(caught),
          })
        }
      })()
    }, 250)
    return () => window.clearTimeout(t)
    // the order is its key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, warten])

  // the simulation runs on after the picture is shown: ask the bridge now and then until it is done
  useEffect(() => {
    if (!simBeobachten) return
    let weg = false
    const t = window.setInterval(() => {
      void (async () => {
        try {
          const st = (await loadLiveBlender(simBeobachten)) as {
            stoffsim?: SimMeldung
          }
          if (!weg) simMelden(st.stoffsim, simBeobachten)
        } catch {
          // the session is gone: nothing to watch
          if (!weg) setSimBeobachten(null)
        }
      })()
    }, 1500)
    return () => {
      weg = true
      window.clearInterval(t)
    }
  }, [simBeobachten])

  // not wanted any more (switched off) or another figure: the session ends, the card is free at once
  useEffect(() => {
    if (
      !sitzungKey ||
      (sitzung.current && sitzung.current.fuer !== sitzungKey)
    ) {
      lauf.current = null
      beenden()
    }
  }, [sitzungKey])
  useEffect(
    () => () => {
      lauf.current = null
      beenden()
    },
    []
  )

  const meins = stand?.fuer === key ? stand : null
  // a picture of another figure is not shown
  const passend = bild && bild.sitzung === sitzungKey ? bild : null
  return {
    sim: sitzungKey ? simStand : undefined,
    bild: passend?.url,
    aktuell: !!passend && passend.fuer === key,
    laeuft: !!meins?.laeuft,
    text: meins?.text,
    seit: meins?.seit,
    fehler: meins?.fehler,
    hinweis: passend?.hinweis,
    bildKamera: passend?.kamera,
  }
}

const nieAendern = () => () => {}

/**
 * The loading circle in the middle of the close-up (Hendrik 08.12.2026): it fills with Blender's samples
 * („… 7 von 16“); before them it turns.
 */
function LadeKreis({ text }: { text?: string | null }) {
  const m = /(\d+) von (\d+)/.exec(text ?? "")
  const anteil = m ? Number(m[1]) / Math.max(1, Number(m[2])) : null
  const R = 16
  const U = 2 * Math.PI * R
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
    >
      <svg
        viewBox="0 0 44 44"
        className={cn(
          "size-12 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]",
          anteil === null ? "animate-spin" : "-rotate-90"
        )}
      >
        <circle cx="22" cy="22" r={R + 4} fill="rgba(0,0,0,0.45)" />
        <circle
          cx="22"
          cy="22"
          r={R}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="4"
        />
        <circle
          cx="22"
          cy="22"
          r={R}
          fill="none"
          stroke="#e87d0d"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={U}
          strokeDashoffset={U * (1 - (anteil ?? 0.25))}
          className="transition-[stroke-dashoffset] duration-300"
        />
      </svg>
    </div>
  )
}

/**
 * The close-up in place of the Vorlage's picture: „Schnell | Normal | Fein“ top left, „Zurücksetzen“ top right once
 * the view is turned; under the mouse a dial at the bottom turns the camera round the piece (dragging the picture
 * sideways does the same).
 */
export function NahBild({
  stand,
  titel,
  modus,
  onModus,
  drehung,
  onDrehung,
  kamera,
  speed,
  zieht,
  onZurueck,
  nebenbei,
}: {
  stand: NahStand
  /** what is shown: the piece's name, or „Ganze Figur“ */
  titel: string
  modus: NahModus
  onModus: (modus: NahModus) => void
  drehung: number
  onDrehung: (drehung: number) => void
  /** Hendrik 08.12.2026: the whole figure with the mouse of the Shot-Planer (maus-kamera.tsx) – the mouse sits on the
      picture's parent; here only what it shows. Without: „ganz“/„teil“ turned by dragging sideways, as before. */
  kamera?: MausKamera
  /** Speed: the figure as GLB – drawn at once while the camera moves, until Blender's picture for it is there */
  speed?: { glb: string; info: FigurInfo } | null
  /** the mouse is down on the picture */
  zieht?: boolean
  /** „Zurück“ top right: the camera back to the start (only given when it was moved) */
  onZurueck?: () => void
  /** what else Blender does for this page right now (e.g. „Blender zeichnet das Vorlagenbild … Sample 1 von 32“) –
      shown in the picture with the close-up's own status; `seit`/`dauer` for its time (StatusLaufband) */
  nebenbei?: { text: string; seit?: number; dauer?: number } | null
}) {
  const webgl = useSyncExternalStore(nieAendern, webglMoeglich, () => false)
  const modusZeit = (NAH_MODI.find((m) => m.id === modus) ?? NAH_MODI[0]).sekunden
  // the camera of the Blender picture shown: Speed is drawn while the camera differs from it, the mouse is down
  // or Blender has no picture yet (then Speed is better than an empty area)
  const kKey = kamera ? JSON.stringify(kamera) : ""
  const [bildKamera, setBildKamera] = useState(kKey)
  if (stand.aktuell && stand.bild && bildKamera !== kKey) setBildKamera(kKey)
  const speedZeigen =
    !!speed &&
    !!kamera &&
    webgl &&
    (!!zieht || bildKamera !== kKey || !stand.bild)
  // Hendrik 08.12.2026: without Speed the last picture follows the mouse at once (moved and scaled), the empty edge
  // shows a dark checkerboard; Blender's picture for the new camera comes after letting go
  const versatz =
    kamera && stand.bild && stand.bildKamera && !speedZeigen
      ? shotVersatz(stand.bildKamera, kamera)
      : null
  const zug = useRef<{ x: number; start: number; id: number } | null>(null)
  const runden = (g: number) => (((Math.round(g / 5) * 5) % 360) + 360) % 360
  const halten = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button,input"))
      return
    zug.current = { x: e.clientX, start: drehung, id: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const ziehen = (e: ReactPointerEvent<HTMLDivElement>) => {
    const z = zug.current
    if (!z || z.id !== e.pointerId) return
    // a whole picture width turns the camera about half way round
    const breite = e.currentTarget.getBoundingClientRect().width || 300
    onDrehung(runden(z.start - ((e.clientX - z.x) / breite) * 180))
  }
  const los = () => {
    zug.current = null
  }
  return (
    <div
      {...(kamera
        ? {}
        : {
            onPointerDown: halten,
            onPointerMove: ziehen,
            onPointerUp: los,
            onPointerCancel: los,
          })}
      className="group/nah relative aspect-[4/5] w-full cursor-grab touch-none overflow-hidden rounded-lg bg-black/40 select-none active:cursor-grabbing"
    >
      {stand.bild ? (
        <>
          {verschoben(versatz) ? <NochLeer /> : null}
          <div className="absolute inset-0" style={versatzStil(versatz)}>
            <img
              key={stand.bild}
              src={stand.bild}
              alt={`Nahbild: ${titel}`}
              draggable={false}
              className={cn(
                "absolute inset-0 size-full animate-in object-cover transition-opacity duration-300 fade-in",
                !stand.aktuell && !verschoben(versatz) && "opacity-60"
              )}
            />
          </div>
        </>
      ) : (
        <span className="absolute inset-0 flex items-center justify-center px-6 text-center text-[11px] text-q-text-tertiary">
          {stand.fehler || stand.laeuft || nebenbei
            ? ""
            : "Das Nahbild wird vorbereitet …"}
        </span>
      )}
      {speed && kamera && webgl ? (
        // stays loaded while Blender's picture is shown (back at once on the next move)
        <div
          className={cn(
            "absolute inset-0",
            !speedZeigen && "invisible"
          )}
        >
          <SpeedVorschau
            glb={speed.glb}
            info={speed.info}
            kamera={kamera}
            breiteZuHoehe={4 / 5}
            className="block size-full"
          />
        </div>
      ) : null}

      {/* the render mode, always there */}
      <div className="absolute top-2 left-2 flex h-7 overflow-hidden rounded-md border border-white/15 bg-black/70 text-[11px] backdrop-blur-sm">
        {NAH_MODI.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={modus === m.id}
            onClick={() => onModus(m.id)}
            title={m.titel}
            className={cn(
              "flex items-center px-2 transition-colors",
              modus === m.id
                ? "bg-[#f5b56a] font-bold text-black"
                : "text-white/75 hover:bg-white/10 hover:text-white"
            )}
          >
            {m.name}
          </button>
        ))}
      </div>
      {kamera ? (
        onZurueck ? (
          <ZurueckKnopf onClick={onZurueck} />
        ) : null
      ) : drehung ? (
        <button
          type="button"
          onClick={() => onDrehung(0)}
          title="Wieder von vorne"
          className="absolute top-2 right-2 flex animate-in items-center gap-1 rounded-md border border-white/15 bg-black/70 px-1.5 py-0.5 text-[10px] text-white backdrop-blur-sm duration-200 fade-in hover:bg-[#e87d0d] hover:text-black"
        >
          <RotateCcw className="size-3" />
          Zurücksetzen
        </button>
      ) : null}

      {stand.hinweis ? (
        <span className="absolute inset-x-2 top-9 rounded-md bg-black/80 px-2 py-1 text-center text-[10px] leading-snug text-[#f0c090]">
          {stand.hinweis}
        </span>
      ) : null}

      {/* Hendrik 08.12.2026: while something loads, the circle in the middle and bottom middle in lila what is
          happening – gone when it is done */}
      {stand.laeuft || nebenbei ? (
        <LadeKreis text={stand.laeuft ? stand.text : nebenbei?.text} />
      ) : null}

      {/* bottom: the status; for a piece its name and under the mouse the dial */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 flex flex-col gap-1 px-2 pt-6 pb-1.5",
          !kamera &&
            "bg-gradient-to-t from-black/85 via-black/50 to-transparent"
        )}
      >
        {/* Hendrik 08.12.2026: the time left in front, orange while Blender renders, running through the picture
            when it does not fit in one line */}
        {speedZeigen ? (
          <StatusLaufband text="Speed – Blender folgt nach dem Loslassen" />
        ) : stand.laeuft && stand.text ? (
          <StatusLaufband
            text={stand.text}
            seit={stand.seit}
            dauer={
              ((/öffnet/.test(stand.text) ? 15 : 0) + modusZeit) * 1000
            }
          />
        ) : null}
        {nebenbei ? (
          <StatusLaufband
            text={nebenbei.text}
            seit={nebenbei.seit}
            dauer={nebenbei.dauer}
          />
        ) : null}
        <label
          className={cn(
            "flex items-center gap-1.5 text-[10px] text-white opacity-0 transition-opacity duration-200 group-focus-within/nah:opacity-100 group-hover/nah:opacity-100",
            kamera && "hidden"
          )}
        >
          <RotateCw aria-hidden className="size-3.5 shrink-0" />
          <input
            type="range"
            min={0}
            max={355}
            step={5}
            value={drehung}
            onChange={(e) => onDrehung(Number(e.target.value))}
            aria-label="Die Kamera um das Teil drehen"
            className="min-w-0 flex-1 accent-[#e87d0d]"
          />
          <span className="w-8 shrink-0 text-right tabular-nums">
            {drehung}°
          </span>
        </label>
        {/* the whole figure needs no name (Hendrik 08.12.2026); a piece keeps its own */}
        {kamera ? null : (
          <span className="truncate text-[10px] font-semibold text-white">
            {titel}
          </span>
        )}
        {stand.fehler ? (
          <span className="text-[10px] leading-snug text-red-300">
            {stand.fehler}
          </span>
        ) : null}
      </div>
    </div>
  )
}
