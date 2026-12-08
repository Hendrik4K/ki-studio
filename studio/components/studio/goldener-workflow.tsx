"use client"

/**
 * Blender Studio („Goldener Workflow“): gekaufte DAZ-Figuren und -Räume in Blender aufbauen, Kamera und Licht
 * einstellen, rendern und auf Wunsch mit einer KI veredeln. Leinwand-Bausteine GwBaustein, GwLiveKopf,
 * GwRenderKopf; Anbindung an die Leinwand GwAnbindung. Server-Seite: app/api/goldener-workflow/route.ts,
 * Daten: lib/studio/goldener-workflow.ts, Blender-Skripte: blender/daz/*.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import {
  Aperture,
  Camera,
  Check,
  Crosshair,
  Eye,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  Settings,
  PersonStanding,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  X,
} from "lucide-react"
import { create } from "zustand"

import type { GenerationPlane } from "@/generation/catalog"
import { getModel } from "@/generation/catalog"
import { getGenerationStatuses, makeProject } from "@/generation/actions"
import { useBlenderVorlagen } from "@/lib/studio/blender-vorlagen"
import type { BlenderVorlage } from "@/lib/studio/blender-vorlagen"
import {
  fluxVeredeln,
  KI_WAHL,
  LICHT_KI_STANDARD,
  LICHT_KIS,
  useFashionFlows,
} from "@/lib/studio/fashion-flow"
import type { LichtKi } from "@/lib/studio/fashion-flow"
import { useLiveAn, useLiveVorschau } from "@/lib/studio/live-vorschau"
import {
  gueltigeWerte,
  kiWertPatch,
  kiWerteVon,
  modellFelder,
} from "@/lib/studio/modell-werte"
import type { FlowBlock } from "@/lib/studio/fashion-flow"
import {
  GW_FORMATE,
  GW_LICHT_STANDARD,
  GW_LICHTVORLAGEN,
  GW_STANDARD,
  gwFigurAuftrag,
  gwStandardFarben,
  gwZimmerStart,
  useGoldenerWorkflow,
  type GwAuswahl,
  type GwBibliothek,
  type GwEintrag,
  type GwErgebnis,
  type GwRaum,
  type GwVariante,
  type GwZimmer,
} from "@/lib/studio/goldener-workflow"
import type { RunRecord } from "@/lib/studio/history"
import { cn } from "@/lib/utils"
import { Fsk18Sticker, useFsk18An } from "./fsk18"
import { dazFsk18 } from "./blender-modelle-daz"
import { HdriWahl } from "./hdri-wahl"
import { QualitaetsRegler } from "./licht-panel"
import { RenderArtBaelle, type RenderArt } from "./render-art-baelle"
import { MAUS_TITEL, NochLeer, useMausSteuerung, useSpeedFigur, versatzStil, verschoben, webglMoeglich, ZurueckKnopf } from "./maus-kamera"
import { SpeedVorschau } from "./speed-vorschau"
import type { FigurInfo } from "@/lib/studio/shot-planer"
import { gwDrehpunkt, gwKameraZiehen, gwKameraZoomen, gwSpeedKamera, gwVersatz } from "@/lib/studio/gw-maus"
import type { GwKamera } from "@/lib/studio/gw-maus"
import {
  kiModell,
  lichtKrea,
  naeheOfRealismus,
  RealismusRegler,
} from "./licht-stufen-block"
import { ModellEinstellungen } from "./modell-einstellungen"
import { PromptFeld } from "./prompt-feld"

/**
 * The "Goldener Workflow" as blocks on the canvas (Hendrik 19.11.2026): Blender-Modell (a Vorlage of
 * „Modelle Kleiderschrank“ – the dressed DAZ figure with its pose) → Raum → Kamera → Position →
 * Beleuchtung → Render. The choice is one scene (lib/studio/goldener-workflow, kept in this browser); every block
 * shows and changes its part of it. The blocks' shared things – the DAZ library, the live picture
 * from Blender, the render – live in useGwLauf; GwAnbindung (next to the canvas) keeps them going.
 */
type Props = {
  records: RunRecord[]
  submit: (plane: GenerationPlane) => Promise<RunRecord | null>
  /** stops a picture job in the bridge (the AI photo of the Render) – optional for older callers */
  cancel?: (id: string) => Promise<void>
}

const API = "/api/goldener-workflow"
const GOLD = "#d6a84b"
/** Blender's orange (as in „Modelle Kleiderschrank“): what Blender shows and the settings it takes */
const ORANGE = "#e87d0d"
export const GW_FLOW = "goldener-workflow"

async function ruf<T>(body: unknown): Promise<T> {
  const antwort = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const daten = (await antwort.json().catch(() => ({}))) as T & {
    error?: string
  }
  if (!antwort.ok) throw new Error(daten.error ?? "Das hat nicht geklappt.")
  return daten
}

type Stand = {
  stand: string
  text: string
  bild?: string
  quelle?: string
  sekunden?: number
}

/** the live picture – `seit`: when Blender began drawing it (for the progress circle) */
type Vorschau = {
  bild?: string; text?: string; laeuft: boolean; seit?: number
  /** the camera the picture was drawn with – it follows the mouse from there at once (gwVersatz, Hendrik 08.12.2026) */
  kamera?: GwKamera
}

/** What a live picture of one quality step took last time (Runde 5 Punkt 9): loading until the
    first sample (ms) and one sample (ms) – the progress circle fills by them, evenly. */
type Messung = { lade: number; probe: number }

/** What the blocks share and what is not kept: the library, the live picture, a render running. */
type GwLauf = Props & {
  bib: GwBibliothek | null
  fehler: string
  vorschau: Vorschau
  /** the slider being dragged right now (its number grows in the live picture) */
  ziehen: string | null
  /** the mouse is down on the live picture: Blender draws after letting go (Hendrik 08.12.2026) */
  maus: boolean
  /** who was moved last in the Kamera block (Hendrik 21.11.2026): the camera or the figure – its
      numbers glow in the live picture */
  fokus: Ton
  /** „Kamera | Person“ under the plan (Hendrik 22.11.2026, Runde 4 Punkt 2): what the mouse moves on
      the plan – that one is big there, the other small */
  ziel: Ton
  /** the sliders touched last, newest first (their `zieh`) – the live picture shows them big */
  verlauf: string[]
  /** how long a preview took last time, per quality step (ms) – the progress circle fills in that time */
  dauer: Record<number, number>
  /** loading time and time per sample, per quality step – for an even progress circle */
  messung: Record<number, Messung>
  lauft: { text: string } | null
  /** the AI photo's job while it runs (Abbrechen stops it in the bridge) */
  kiAuftrag: string | null
  gross: string | null
  setze: (teil: Partial<GwLauf>) => void
}

const useGwLauf = create<GwLauf>()((set) => ({
  records: [],
  submit: async () => null,
  bib: null,
  fehler: "",
  vorschau: { laeuft: false },
  ziehen: null,
  maus: false,
  fokus: "kamera",
  ziel: "kamera",
  verlauf: ["brennweite", "kamerahoehe"],
  dauer: {},
  messung: {},
  lauft: null,
  kiAuftrag: null,
  gross: null,
  setze: (teil) => set(teil),
}))

/** counters outside React: a newer preview makes an older one give up; a render holds the previews */
const lauf = { vorschau: 0, rendert: false, halt: false }

/** The blocks with Live-Blender in their header (Hendrik 19.11.2026). */
export const GW_LIVE_BAUSTEINE: string[] = ["gwkamera", "gwposition", "gwlicht"]

/** The quality steps of the live picture: its long side and Cycles' samples – „Fein“ costs clearly
    more on the CPU. 640 px (the green piece on the track, QualitaetsRegler) is what the preview always had. */
const LIVE_STUFEN = [
  { kurz: "320 px", lang: 320, samples: 4 },
  { kurz: "480 px", lang: 480, samples: 6 },
  { kurz: "640 px", lang: 640, samples: 8 },
  { kurz: "960 px", lang: 960, samples: 12 },
  { kurz: "Fein", lang: 960, samples: 48 },
] as const
const LIVE_EMPFOHLEN = 2

/** The live quality chosen last in this workflow (kept), or the recommended one. */
function gwStufe(q: number | undefined) {
  return q !== undefined && q >= 0 && q < LIVE_STUFEN.length ? q : LIVE_EMPFOHLEN
}
function useGwStufe() {
  return gwStufe(useLiveVorschau((s) => s.zuletzt[GW_FLOW]?.qualitaet))
}

function bibLaden(neu = false) {
  fetch(`${API}${neu ? "?neu=1" : ""}`)
    .then(async (r) => {
      const d = await r.json()
      if (!r.ok) throw new Error(d.error)
      useGwLauf.getState().setze({ bib: d as GwBibliothek, fehler: "" })
    })
    .catch((e: unknown) =>
      useGwLauf.getState().setze({
        fehler: e instanceof Error ? e.message : "Bibliothek nicht lesbar.",
      })
    )
}

/** The Blender-Modell block that feeds the Raum (or the first one on the canvas). */
function gwModellBlock(flow: { blocks: FlowBlock[]; links: { from: string; to: string; port: string }[] } | undefined) {
  if (!flow) return undefined
  const raum = flow.blocks.find((b) => b.kind === "gwraum")
  const quelle = flow.links.find((l) => l.to === raum?.id && l.port === "modell")
  return (
    flow.blocks.find((b) => b.id === quelle?.from && b.kind === "blendermodell") ??
    flow.blocks.find((b) => b.kind === "blendermodell")
  )
}

/** The Vorlage of that Blender-Modell block – with the block's pose: since 19.11.2026 the pose is
    chosen in the block itself (its own or the Vorlage's standard one), no Pose block any more. */
/** The Vorlage as the Goldener Workflow uses it: with the block's pose and its facial expression. */
type GwVorlage = BlenderVorlage & {
  /** a face from blender/daz/mimik.json (its id) – empty: the figure's own face */
  mimik?: string
}

function useGwVorlage(): GwVorlage | undefined {
  const vorlageId = useFashionFlows((s) => gwModellBlock(s.flows[GW_FLOW])?.modell?.vorlage)
  const blockPose = useFashionFlows((s) => gwModellBlock(s.flows[GW_FLOW])?.modell?.dazPose)
  // the facial expression is chosen in the Blender-Modell block too (Ki-studio 2, 20.11.2026)
  const mimik = useFashionFlows((s) => gwModellBlock(s.flows[GW_FLOW])?.modell?.mimik)
  const v = useBlenderVorlagen((s) => s.vorlagen.find((v) => v.id === vorlageId))
  return useMemo(() => {
    if (!v) return v
    const mitPose = blockPose && blockPose !== v.dazPose ? { ...v, dazPose: blockPose } : v
    return mimik ? { ...mitPose, mimik } : mitPose
  }, [v, blockPose, mimik])
}

/** What the scripts need: the Vorlage's figure (DAZ figure, clothes, hair), the pose of the
    Blender-Modell block (see useGwVorlage), the room's file and, when the light is switched off, the
    start values of the light. HD only for the render, the preview stays quick. */
function auftragVon(
  a: GwAuswahl,
  v: GwVorlage,
  bib: GwBibliothek,
  art: "vorschau" | "render"
) {
  const raum = bib.raeume.find((r) => r.id === a.raum)
  const hd = bib.figuren.find((f) => f.id === v.daz?.figur)?.hd
  return {
    ...gwFigurAuftrag(v.daz!, gwStandardFarben(bib)),
    hd: art === "render" && v.daz?.hd && hd ? hd : "",
    pose: v.dazPose ?? null,
    mimik: v.mimik ?? "",
    raum: raum?.bereit && a.zimmer ? raum.blend : "",
    ort: [a.ort.x, a.ort.y],
    drehung: a.drehung,
    hoehe: a.hoehe,
    kamera: {
      ort: [a.kamera.x, a.kamera.y, a.kamera.z],
      brennweite: a.kamera.brennweite,
      blende: a.kamera.blende,
      ...(a.kamera.aufPerson
        ? {}
        : { blick: a.kamera.blick, neigung: a.kamera.neigung }),
    },
    augenkontakt: a.augenkontakt,
    farben: a.ansicht !== "solid",
    draht: a.ansicht === "draht",
    licht: a.lichtAn ? a.licht : GW_LICHT_STANDARD,
    qualitaet: a.render.qualitaet,
    format: a.render.format,
    ...(art === "vorschau"
      ? (() => {
          const s = LIVE_STUFEN[gwStufe(useLiveVorschau.getState().zuletzt[GW_FLOW]?.qualitaet)]
          return { vorschau_lang: s.lang, vorschau_samples: s.samples }
        })()
      : {}),
  }
}

/** Why there is nothing to render yet – or nothing missing. */
function fehltNoch(v: BlenderVorlage | undefined): string | null {
  if (!v) return "Im Baustein „Blender-Modell“ eine Vorlage wählen (z. B. Eight)."
  if (!v.daz)
    return "Das Blender Studio braucht eine DAZ-Figur – unter „Modelle Kleiderschrank“ eine Vorlage von Eight oder einer anderen DAZ-Figur wählen."
  if (!v.daz.kleidung.length) return "Die Vorlage hat keine Kleidung – unter „Modelle Kleiderschrank“ anziehen."
  return null
}

/** A rough picture from Blender – a newer one makes an older one give up. */
async function zeichne(v: GwVorlage | undefined) {
  const { bib, setze } = useGwLauf.getState()
  if (!bib || !v || fehltNoch(v) || lauf.rendert) return
  const meiner = ++lauf.vorschau
  const vorher = useGwLauf.getState().vorschau
  const stufe = gwStufe(useLiveVorschau.getState().zuletzt[GW_FLOW]?.qualitaet)
  const seit = Date.now()
  setze({ vorschau: { ...vorher, laeuft: true, text: "Blender startet …", seit } })
  const weiter = (teil: Partial<Vorschau>) =>
    setze({ vorschau: { ...useGwLauf.getState().vorschau, ...teil } })
  const auswahl = useGoldenerWorkflow.getState().auswahl
  try {
    const { auftrag } = await ruf<{ auftrag: string }>({
      aktion: "render",
      art: "vorschau",
      auswahl: auftragVon(auswahl, v, bib, "vorschau"),
    })
    // when the first sample came and how many there are – the next circle fills by it (Runde 5 Punkt 9)
    let ersteProbe = 0
    let proben = 0
    for (;;) {
      await new Promise((r) => setTimeout(r, 450))
      if (meiner !== lauf.vorschau) return
      const s = (await fetch(`${API}?auftrag=${auftrag}`).then((r) => r.json())) as Stand
      if (meiner !== lauf.vorschau) return
      const probe = /(\d+) von (\d+)/.exec(s.text ?? "")
      if (probe) {
        if (!ersteProbe) ersteProbe = Date.now()
        proben = Number(probe[2])
      }
      if (s.stand === "fertig" && s.bild) {
        const ende = Date.now()
        const { dauer, messung } = useGwLauf.getState()
        return setze({
          vorschau: { bild: s.bild, laeuft: false, kamera: auswahl.kamera },
          dauer: { ...dauer, [stufe]: ende - seit },
          ...(ersteProbe && proben
            ? { messung: { ...messung, [stufe]: { lade: ersteProbe - seit, probe: Math.max(50, (ende - ersteProbe) / proben) } } }
            : {}),
        })
      }
      if (s.stand === "fehler" || s.stand === "abgebrochen") return weiter({ laeuft: false, text: s.text })
      weiter({ text: s.text })
    }
  } catch (e) {
    if (meiner === lauf.vorschau)
      weiter({ laeuft: false, text: e instanceof Error ? e.message : "Vorschau nicht möglich." })
  }
}

/** Next to the canvas of the Goldener Workflow: hands the studio's generation over to the blocks,
    reads the library, draws the live picture a moment after the last change, and shows a picture
    big. */
export function GwAnbindung({ records, submit, cancel }: Props) {
  const { setze, gross, bib } = useGwLauf()
  const v = useGwVorlage()
  // the one live block of this workflow (only one at a time – lib/studio/live-vorschau)
  const live = useLiveVorschau((s) => (s.an?.flow === GW_FLOW ? s.an.block : null))
  const stufe = useGwStufe()
  useEffect(() => setze({ records, submit, cancel }), [records, submit, cancel, setze])
  useEffect(() => {
    if (!useGwLauf.getState().bib) bibLaden()
    if (!useBlenderVorlagen.getState().geladen) void useBlenderVorlagen.getState().laden()
    // leaving the workflow switches its live preview off – the settings stay
    return () => useLiveVorschau.getState().ausschalten(GW_FLOW)
  }, [])
  const a = useGoldenerWorkflow((s) => s.auswahl)
  const kern = JSON.stringify([
    v?.daz, v?.dazPose, v?.mimik, a.raum, a.zimmer, a.kamera, a.ort, a.drehung, a.hoehe, a.augenkontakt,
    a.ansicht, a.lichtAn, a.licht, a.render.format, stufe,
  ])
  const maus = useGwLauf((s) => s.maus)
  useEffect(() => {
    if (!live || !bib || lauf.rendert || maus || fehltNoch(v)) return
    const t = setTimeout(() => void zeichne(v), 700)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per change of the scene
  }, [kern, live, bib, maus])
  return (
    <>
      {gross ? (
        <div className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/90 p-6" onClick={() => setze({ gross: null })}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={gross} alt="" className="max-h-full max-w-full object-contain" />
        </div>
      ) : null}
    </>
  )
}

/** The inside of a Goldener-Workflow block on the canvas. */
export function GwBaustein({ block }: { block: FlowBlock }) {
  const bib = useGwLauf((s) => s.bib)
  const fehler = useGwLauf((s) => s.fehler)
  if (!bib)
    return (
      <p className="flex items-center gap-2 py-3 text-xs text-white/50">
        {fehler || (<><Loader2 className="size-3.5 animate-spin" /> Bibliothek wird gelesen …</>)}
      </p>
    )
  switch (block.kind) {
    case "gwraum":
      return <GwRaumWahl bib={bib} />
    case "gwkamera":
      return <GwKamera bib={bib} block={block} />
    case "gwposition":
      return <GwPosition bib={bib} block={block} />
    case "gwlicht":
      return <GwLicht bib={bib} block={block} />
    case "gwrender":
      return <GwRender bib={bib} block={block} />
    default:
      return null
  }
}

/** The live picture of Kamera, Position and Beleuchtung – one picture, drawn for the block whose
    Live-Blender is on; the others show it paused. `zahlen`: what the block's sliders set, big in
    the picture (orange). */
function GwLive({ block, breite, hoehe, zahlen, voll }: {
  block: FlowBlock; breite?: number; hoehe?: number; zahlen?: LiveZahlen
  /** as wide as the block, in the render's format (Beleuchtung, Hendrik 22.11.2026, Runde 4 Punkt 4) */
  voll?: boolean
}) {
  const { vorschau, setze } = useGwLauf()
  const ansicht = useGoldenerWorkflow((s) => s.auswahl.ansicht)
  const format = useGoldenerWorkflow((s) => s.auswahl.render.format)
  const aendern = useGoldenerWorkflow((s) => s.aendern)
  const v = useGwVorlage()
  const an = useLiveAn(GW_FLOW, block.id)
  const anderer = useLiveVorschau((s) => s.an?.flow === GW_FLOW && s.an.block !== block.id)
  const bild = (b?: number, h?: number) => (
    <LiveBild vorschau={vorschau} an={an} anderer={anderer} ansicht={ansicht}
      setAnsicht={(ansicht) => aendern({ ansicht })} bereit={!fehltNoch(v)}
      gross={(gross) => setze({ gross })} breite={b} hoehe={h} zahlen={zahlen} fsk18={dazFsk18(v?.daz)}
      seiten={voll ? format.replace(":", " / ") : undefined} />
  )
  if (voll || !breite || !hoehe) return bild(breite, hoehe)
  // Runde 5 Punkt 7/10: the live picture in the Kamera's format, as big as fits in the space beside
  // the plan (the plan keeps its shape) – in the middle of that space
  const [fb, fh] = gwSeiten(format)
  const quer = breite / hoehe < fb / fh
  const b = Math.round(quer ? breite : (hoehe * fb) / fh)
  const h = Math.round(quer ? (breite * fh) / fb : hoehe)
  return (
    <div className="flex items-center justify-center" style={{ width: breite, minHeight: hoehe }}>
      {bild(b, h)}
    </div>
  )
}

/** "16:9" → [16, 9]; anything else 16:9. */
function gwSeiten(format: string): [number, number] {
  const [b, h] = format.split(":").map(Number)
  return b > 0 && h > 0 ? [b, h] : [16, 9]
}

/** The format of the Kamera (Hendrik 26.11.2026, Runde 5 Punkt 7): a slider bar like the studio's
    mode bar – 16:9 | 3:2 | 1:1 | 4:5 | 9:16 – and a gear for one's own format (width × height). It
    sets the live pictures (Kamera, Position, Beleuchtung) and the render; the plan keeps its shape. */
function FormatWahl() {
  const format = useGoldenerWorkflow((s) => s.auswahl.render.format)
  const render = useGoldenerWorkflow((s) => s.auswahl.render)
  const aendern = useGoldenerWorkflow((s) => s.aendern)
  const setze = (f: string) => aendern({ render: { ...render, format: f } })
  const stelle = (GW_FORMATE as readonly string[]).indexOf(format)
  const eigen = stelle < 0
  const [offen, setOffen] = useState(false)
  const [fb, fh] = gwSeiten(format)
  const [eingabe, setEingabe] = useState<[string, string]>([String(fb), String(fh)])
  const erstes = useRef<HTMLInputElement>(null)
  const tippe = (i: 0 | 1, text: string) => {
    const neu: [string, string] = i === 0 ? [text, eingabe[1]] : [eingabe[0], text]
    setEingabe(neu)
    const [b, h] = neu.map((x) => Math.round(Number(x)))
    if (b >= 1 && h >= 1 && b <= 10000 && h <= 10000 && b / h <= 4 && h / b <= 4) setze(`${b}:${h}`)
  }
  // Runde 5 V2: the own format opens IN the bar – the presets give way to width × height; the tick
  // or the × bring the bar back. The gear sits at the bar's right edge in a tile of its own (like the
  // format bar of the AI menus).
  const auf = () => {
    setEingabe([String(fb), String(fh)])
    setOffen(true)
  }
  return (
    <div className="flex h-10 w-full max-w-[560px] items-center rounded-full border border-white/10 bg-white/[0.04] p-1"
      onPointerDown={(e) => e.stopPropagation()}>
      {offen ? (
        <>
          {/* the whole field is clickable – B × H in the middle */}
          <div onClick={() => erstes.current?.focus()} className="flex h-full min-w-0 flex-1 cursor-text items-center justify-center gap-2">
            <input ref={erstes} autoFocus inputMode="numeric" aria-label="Breite" value={eingabe[0]}
              onChange={(e) => tippe(0, e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => e.key === "Enter" && setOffen(false)}
              className="w-20 bg-transparent text-right text-sm text-white/85 tabular-nums outline-none placeholder:text-white/30" placeholder="Breite" />
            <X aria-hidden className="size-3.5 shrink-0 text-white" />
            <input inputMode="numeric" aria-label="Höhe" value={eingabe[1]}
              onChange={(e) => tippe(1, e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => e.key === "Enter" && setOffen(false)}
              className="w-20 bg-transparent text-sm text-white/85 tabular-nums outline-none placeholder:text-white/30" placeholder="Höhe" />
          </div>
          <button type="button" onClick={() => setOffen(false)} title="Übernehmen – zurück zur Leiste"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-black hover:brightness-110">
            <Check className="size-4" strokeWidth={3} />
          </button>
          <button type="button" onClick={() => setOffen(false)} title="Schließen – zurück zur Leiste"
            className="ml-1 flex size-8 shrink-0 items-center justify-center rounded-full text-white/45 hover:text-white">
            <X className="size-4" />
          </button>
        </>
      ) : (
        <>
          <div role="radiogroup" aria-label="Seitenverhältnis" className="relative grid h-full min-w-0 flex-1 grid-cols-5">
            <span aria-hidden
              className={cn("absolute inset-y-0 left-0 w-1/5 rounded-full bg-primary shadow-[0_0_14px_rgba(212,255,58,0.35)] transition-[transform,opacity] duration-300 ease-out",
                eigen && "opacity-0")}
              style={{ transform: `translateX(${Math.max(0, stelle) * 100}%)` }} />
            {GW_FORMATE.map((f, i) => (
              <button key={f} type="button" role="radio" aria-checked={f === format} onClick={() => setze(f)}
                title={`Seitenverhältnis ${f}`}
                className={cn("relative text-[13px] font-semibold tabular-nums transition-colors duration-300",
                  f === format ? "text-black" : "text-white/55 hover:text-white")}>
                {i > 0 && f !== format && GW_FORMATE[i - 1] !== format ? (
                  <span aria-hidden className="absolute top-1/2 left-0 h-3.5 w-px -translate-y-1/2 bg-white/12" />
                ) : null}
                {f}
              </button>
            ))}
          </div>
          {/* the gear in its own tile at the edge – with one's own format it shows it */}
          <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-white/12" />
          <button type="button" aria-pressed={eigen} onClick={auf} title="Eigenes Format – Breite × Höhe"
            className={cn("flex h-full shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold tabular-nums transition-colors",
              eigen ? "bg-primary text-black shadow-[0_0_14px_rgba(212,255,58,0.35)]" : "text-white/55 hover:bg-white/[0.06] hover:text-white")}>
            <Settings className="size-4" />
            {eigen ? format : null}
          </button>
        </>
      )}
    </div>
  )
}

/** Live-Blender in the header of Kamera, Position and Beleuchtung, on the left (Hendrik 19.11.2026,
    like the Beleuchtung of the Tutorial Licht): switching one on switches the others off; beside it
    the quality while it is on. */
export function GwLiveKopf({ block }: { block: FlowBlock }) {
  const an = useLiveAn(GW_FLOW, block.id)
  const stufe = useGwStufe()
  const laeuft = useGwLauf((s) => s.vorschau.laeuft)
  const hatBild = useGwLauf((s) => !!s.vorschau.bild)
  const live = useLiveVorschau.getState
  const setStufe = (q: number) => live().merke(GW_FLOW, { qualitaet: q })
  return (
    // the header moves the block: the switch and the slider only switch and slide
    <div className="relative z-10 flex items-center gap-x-4" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" role="switch" aria-checked={an}
        onClick={() => (an ? live().ausschalten(GW_FLOW) : live().einschalten(GW_FLOW, block.id))}
        title="Live-Blender: Blender zeichnet die Szene nach jeder Änderung neu – immer nur in einem Baustein, die anderen pausieren"
        className="flex items-center gap-2.5">
        <span aria-hidden className={cn("relative h-6 w-11 shrink-0 rounded-full border transition-colors",
          // Hendrik 22.11.2026 (Runde 2, Punkt 13): off – grey inside, an orange rim, a grey knob; on – orange,
          // the white knob on the right (like the Licht-Studio's LiveSchalter)
          an ? "border-[#e87d0d] bg-[#e87d0d] shadow-[0_0_12px_rgba(232,125,13,0.5)]" : "border-[#e87d0d] bg-white/[0.12]")}>
          <span className={cn("absolute top-0.5 size-[18px] rounded-full shadow transition-[left,background-color]",
            an ? "left-[22px] bg-white" : "left-0.5 bg-[#8a8a8e]")} />
        </span>
        <span className="text-[14px] font-bold text-[#f0a050]">Live-Blender</span>
        {an && (laeuft || hatBild) ? (
          <span aria-label={laeuft ? "Blender zeichnet" : "Bild ist aktuell"}
            title={laeuft ? "Blender zeichnet gerade …" : "Das Bild zeigt den aktuellen Stand"}
            className={cn("size-2.5 rounded-full", laeuft ? "animate-pulse bg-[#f0a050]" : "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]")} />
        ) : null}
      </button>
      {/* the quality like the Lichtstudio's (Hendrik 22.11.2026, Runde 4 Punkt 1): the good range is an
          orange-green piece ON the track, no dot under it – the same slider (licht-panel.tsx) */}
      <div className={cn("transition-opacity duration-300", an ? "opacity-100" : "pointer-events-none opacity-0")} aria-hidden={!an}>
        <QualitaetsRegler wert={stufe} onWert={setStufe} stand={null} />
      </div>
    </div>
  )
}

function useRaum(bib: GwBibliothek) {
  const a = useGoldenerWorkflow((s) => s.auswahl)
  const raum = bib.raeume.find((r) => r.id === a.raum)
  const zimmer = raum?.zimmer?.find((z) => z.name === a.zimmer)
  return { a, raum, zimmer }
}

const ohneZimmer = (
  <p className="text-xs text-white/45">Die Karte erscheint, sobald im Baustein „Raum“ ein Zimmer gewählt ist.</p>
)

function GwRaumWahl({ bib }: { bib: GwBibliothek }) {
  const { a, raum, zimmer } = useRaum(bib)
  const aendern = useGoldenerWorkflow((s) => s.aendern)
  const setze = useGwLauf((s) => s.setze)
  return (
    <div className="flex flex-col gap-2">
      <Kacheln liste={bib.raeume} gewaehlt={a.raum ? [a.raum] : []}
        waehle={(id) => {
          // a room with only one part (the Professor's Salon) needs no choosing: it is chosen at once
          const einziges = bib.raeume.find((r) => r.id === id)?.zimmer
          aendern(a.raum === id ? { raum: null, zimmer: null }
            : einziges?.length === 1 ? { raum: id, ...gwZimmerStart(einziges[0]) } : { raum: id, zimmer: null })
        }} />
      {!raum ? <p className="text-xs text-white/45">Ohne Raum steht die Figur im Fotostudio.</p> : null}
      {raum && !raum.bereit ? (
        <p className="text-xs text-amber-300/80">Dieser Raum ist noch nicht für Blender vorbereitet.</p>
      ) : null}
      {raum?.zimmer?.length === 1 && zimmer ? (
        // one room without parts (Hendrik 20.11.2026: what does not fit is left out): only its picture
        <div className="flex flex-col gap-1.5">
          {zimmer.bild ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={zimmer.bild} alt={zimmer.name} onClick={() => setze({ gross: zimmer.bild! })}
              className="aspect-video w-full max-w-md cursor-zoom-in rounded-xl border border-emerald-400/50 object-cover" />
          ) : null}
          <p className="text-xs text-white/45">Ein Raum ohne Zimmer – Kamera, Position und Licht gehen wie gewohnt.</p>
        </div>
      ) : raum?.zimmer?.length ? (
        <Zeile titel="Zimmer">
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex max-w-44 flex-col gap-1">
              {raum.zimmer.map((z) => (
                <Chip key={z.name} an={a.zimmer === z.name} onClick={() => aendern(gwZimmerStart(z))}>
                  {z.name} <span className="text-white/35">{z.art === "innen" ? "innen" : "außen"}</span>
                </Chip>
              ))}
            </div>
            <Grundriss raum={raum} gewaehlt={a.zimmer} waehle={(z) => aendern(gwZimmerStart(z))} />
            {zimmer?.bild ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={zimmer.bild} alt={zimmer.name} onClick={() => setze({ gross: zimmer.bild! })}
                className="aspect-video w-full cursor-zoom-in rounded-xl border border-emerald-400/50 object-cover" />
            ) : null}
          </div>
        </Zeile>
      ) : null}
    </div>
  )
}

function GwKamera({ bib, block }: { bib: GwBibliothek; block: FlowBlock }) {
  const { a, raum, zimmer } = useRaum(bib)
  const aendern = useGoldenerWorkflow((s) => s.aendern)
  const fokus = useGwLauf((s) => s.fokus)
  const ziel = useGwLauf((s) => s.ziel)
  const verlauf = useGwLauf((s) => s.verlauf)
  if (!raum || !zimmer) return ohneZimmer
  const [w, h] = karteGroesse(zimmer)
  const k = a.kamera
  const frei = !k.aufPerson
  // Kamera and Position der Figur in one view (Hendrik 21.11.2026): left the plan with both dots and
  // under it only the switches, right the live picture and under it every slider. What the mouse
  // moves on the plan is chosen right under it („Kamera | Person“, Hendrik 22.11.2026, Runde 4):
  // the camera big with its orange view, or the figure big and the camera a small dot.
  const person = ziel === "person"
  const abstand = Math.hypot(a.ort.x - k.x, a.ort.y - k.y)
  // what the live picture can show big – the slider turned last on top, the one before below
  const werte: Record<string, LiveZahl> = {
    brennweite: { zieh: "brennweite", titel: "Brennweite", text: `${Math.round(k.brennweite)} mm` },
    kamerahoehe: { zieh: "kamerahoehe", titel: "Höhe", text: `${zahl(k.z, 2)} m` },
    ...(frei
      ? {
          blick: { zieh: "blick", titel: "Drehen", text: `${Math.round(k.blick)}°` },
          neigung: { zieh: "neigung", titel: "Neigen", text: `${Math.round(k.neigung)}°` },
        }
      : {}),
    ...(k.blende !== null ? { blende: { zieh: "blende", titel: "Blende", text: `f/${blendeVon(k.blende)}` } } : {}),
    abstand: { zieh: "abstand", titel: "Abstand", text: `${zahl(abstand, 2)} m`, ton: fokus },
    drehung: { zieh: "drehung", titel: "Figur drehen", text: `${Math.round(a.drehung)}°`, ton: "person" },
    anheben: { zieh: "anheben", titel: "Anheben", text: `${zahl(a.hoehe, 2)} m`, ton: "person" },
  }
  const gezeigt = verlauf.filter((z) => werte[z])
  const oben = gezeigt[0] ?? "brennweite"
  const unten = gezeigt[1] ?? (oben === "kamerahoehe" ? "brennweite" : "kamerahoehe")
  const spalte = { width: Math.max(w, KARTE) }
  return (
    <div className="flex flex-col items-center gap-3">
    {/* Runde 5 Punkt 7: the format over the two pictures, in the middle between the „Szene“ ports */}
    <FormatWahl />
    <div className="grid grid-cols-2 justify-items-center gap-x-3">
      <div className="flex flex-col items-center gap-2.5" style={spalte}>
        <MitZuruecksetzen titel={person ? "Figur auf Standard" : "Kamera auf Standard"}
          onClick={() => aendern(person
            ? { ...gwZimmerStart(zimmer), kamera: k, augenkontakt: false }
            : { kamera: { ...GW_STANDARD.kamera, ...gwZimmerStart(zimmer).kamera } })}>
          <Karte raum={raum} zimmer={zimmer} a={a} zieh="beide" setze={() => undefined}
            beide={{
              fokus: ziel,
              greife: (wer) => greife("abstand", wer),
              kamera: (x, y) => aendern({ kamera: { ...k, x, y } }),
              person: (x, y) => aendern({ ort: { x, y } }),
            }} />
        </MitZuruecksetzen>
        <ZielSchalter ziel={ziel} links="Kamera" rechts="Person"
          titel="Was die Maus im Grundriss bewegt: die Kamera (orange) oder die Person (grün)"
          waehle={(wer) => useGwLauf.getState().setze({ ziel: wer, fokus: wer })} />
        <GrossSchalter an={k.aufPerson} icon={Crosshair} titel="Kamera schaut zur Person"
          text={k.aufPerson ? "Zielt von selbst auf die Person." : "Frei: Drehen und Neigen von Hand."}
          onClick={() => {
            beruehrt(k.aufPerson ? "blick" : "brennweite", "kamera")
            aendern({ kamera: { ...k, aufPerson: !k.aufPerson } })
          }} />
        <GrossSchalter ton="person" an={a.augenkontakt} icon={Eye} titel="Augenkontakt"
          text={a.augenkontakt ? "Sie schaut in die Kamera." : "Sie schaut geradeaus."}
          onClick={() => {
            useGwLauf.getState().setze({ fokus: "person" })
            aendern({ augenkontakt: !a.augenkontakt })
          }} />
        <GrossSchalter an={k.blende !== null} icon={Aperture} titel="Schärfentiefe wie ein Foto"
          text={k.blende !== null ? "Augen scharf, davor und dahinter weich." : "Aus: alles ist scharf."}
          onClick={() => {
            if (k.blende === null) beruehrt("blende", "kamera")
            else useGwLauf.getState().setze({ fokus: "kamera" })
            aendern({ kamera: { ...k, blende: k.blende === null ? 2.8 : null } })
          }} />
        {/* Hendrik 22.11.2026 (Runde 4 Punkt 3): a row like the switches above – the arrow on the
            right turns her once, no switch */}
        <GrossKnopf ton="person" icon={Camera} titel="Zur Kamera drehen" text="Richtet die Person zur Kamera aus"
          onClick={() => {
            beruehrt("drehung", "person")
            aendern({ drehung: Math.round(((Math.atan2(k.x - a.ort.x, -(k.y - a.ort.y)) * 180) / Math.PI + 360) % 360) })
          }} />
      </div>
      <div className="flex flex-col items-center gap-3" style={spalte}>
        <GwLive block={block} breite={spalte.width} hoehe={h} zahlen={{ oben: werte[oben], unten: werte[unten] }} />
        <Regler gross titel="Brennweite" wert={k.brennweite} min={16} max={105} schritt={1} einheit=" mm" zieh="brennweite"
          setze={(brennweite) => aendern({ kamera: { ...k, brennweite } })} />
        <Regler gross titel="Höhe" wert={k.z} min={0.2} max={2.4} schritt={0.05} einheit=" m" zieh="kamerahoehe"
          setze={(z) => aendern({ kamera: { ...k, z } })} />
        {frei ? (
          <>
            <Regler gross titel="Drehen" wert={k.blick} min={-180} max={180} schritt={1} einheit="°" zieh="blick"
              setze={(blick) => aendern({ kamera: { ...k, blick } })} />
            <Regler gross titel="Neigen" wert={k.neigung} min={-45} max={45} schritt={1} einheit="°" zieh="neigung"
              setze={(neigung) => aendern({ kamera: { ...k, neigung } })} />
          </>
        ) : null}
        {k.blende !== null ? (
          <>
            <BlendeRegler gross wert={k.blende} setze={(blende) => aendern({ kamera: { ...k, blende } })} />
            <SchaerfeText a={a} />
          </>
        ) : null}
        {/* the figure's sliders – turquoise like her dot (from the block „Position der Figur“) */}
        <div className="flex w-full flex-col gap-3 border-t border-white/10 pt-3">
          <Regler gross ton="person" titel="Figur drehen" wert={a.drehung} min={0} max={360} schritt={5} einheit="°" zieh="drehung"
            setze={(drehung) => aendern({ drehung })} />
          <Regler gross ton="person" titel="Anheben (z. B. aufs Bett)" wert={a.hoehe} min={0} max={1.5} schritt={0.01} einheit=" m" zieh="anheben"
            setze={(hoehe) => aendern({ hoehe })} />
        </div>
      </div>
    </div>
    </div>
  )
}

function GwPosition({ bib, block }: { bib: GwBibliothek; block: FlowBlock }) {
  const { a, raum, zimmer } = useRaum(bib)
  const aendern = useGoldenerWorkflow((s) => s.aendern)
  if (!raum || !zimmer) return ohneZimmer
  return <PositionTeil raum={raum} zimmer={zimmer} a={a} aendern={aendern} block={block} />
}

function GwLicht({ bib, block }: { bib: GwBibliothek; block: FlowBlock }) {
  const { a, raum, zimmer } = useRaum(bib)
  const aendern = useGoldenerWorkflow((s) => s.aendern)
  // Hendrik 22.11.2026 (Runde 4 Punkt 4): the live picture big on top in the middle, the settings
  // under it – left the light (template, sliders, HDRI), right the room's lamps
  return (
    <div className="flex flex-col gap-3">
      {zimmer ? <GwLive block={block} voll /> : null}
      <div className="grid grid-cols-2 items-start gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <Schalter an={a.lichtAn} onClick={() => aendern({ lichtAn: !a.lichtAn })}>Eigene Beleuchtung</Schalter>
          <div className={cn("flex flex-col gap-2", !a.lichtAn && "pointer-events-none opacity-40")}>
            <div className="grid grid-cols-2 gap-1">
              {GW_LICHTVORLAGEN.map((v) => (
                <Chip key={v.id} an={a.licht.vorlage === v.id} title={v.hint}
                  onClick={() => aendern({ licht: { ...a.licht, vorlage: v.id } })}>{v.name}</Chip>
              ))}
            </div>
            <Regler titel="Hauptlicht auf der Person" wert={a.licht.haupt} min={0} max={600} schritt={10} einheit=" W"
              setze={(haupt) => aendern({ licht: { ...a.licht, haupt } })} />
            <Regler titel="Tageslicht" wert={a.licht.tag} min={0} max={3} schritt={0.05} einheit="×"
              setze={(tag) => aendern({ licht: { ...a.licht, tag } })} />
            <Regler titel="Alle Lampen im Raum" wert={a.licht.lampen} min={0} max={5} schritt={0.1} einheit="×"
              setze={(lampen) => aendern({ licht: { ...a.licht, lampen } })} />
            <Knopf onClick={() => aendern({ licht: GW_LICHT_STANDARD })}>
              <RotateCcw className="size-3.5" /> Zurück auf Standard
            </Knopf>
          </div>
          {/* HDRI-Umgebung (21.11.2026): statt Himmel und Sonne der Lichtvorlage – Hauptlicht und Lampen bleiben */}
          <div className={cn("flex flex-col", !a.lichtAn && "pointer-events-none opacity-40")}>
            <HdriWahl
              hinweis="Natürliches Licht von außen statt Himmel und Sonne – man sieht es auch durch die Fenster. Hauptlicht und Lampen bleiben."
              wert={{ hdri: a.licht.hdri ?? null, staerke: a.licht.hdriStaerke ?? 1, drehung: a.licht.hdriDrehung ?? 0 }}
              setze={(w) => aendern({ licht: { ...a.licht, hdri: w.hdri, hdriStaerke: w.staerke, hdriDrehung: w.drehung } })}
            />
          </div>
        </div>
        {raum?.lampen?.length ? (
          <div className={cn("flex min-w-0 flex-col gap-1", !a.lichtAn && "pointer-events-none opacity-40")}>
            <span className="text-xs font-medium text-white/60">Lampen im Raum</span>
            {lampenVon(raum, zimmer, a).map((l) => {
              const wert = a.licht.einzeln[l.name] ?? 1
              const setze = (w: number) => aendern({ licht: { ...a.licht, einzeln: { ...a.licht.einzeln, [l.name]: w } } })
              return (
                <div key={l.name} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.02] px-2 py-1">
                  <button type="button" onClick={() => setze(wert > 0 ? 0 : 1)} title={wert > 0 ? "Ausschalten" : "Einschalten"}
                    className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", wert > 0 ? "bg-amber-300/90 text-black" : "bg-white/10 text-white/40")}>
                    <Lightbulb className="size-3.5" />
                  </button>
                  <span className="w-28 truncate text-xs text-white/75" title={l.name}>{l.titel}</span>
                  {l.imBild ? <span className="rounded bg-emerald-400/15 px-1 text-[10px] text-emerald-300">im Bild</span> : null}
                  <input type="range" min={0} max={5} step={0.1} value={wert} onChange={(e) => setze(Number(e.target.value))}
                    className="h-1 min-w-0 flex-1" style={{ accentColor: ORANGE }} />
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-xs text-white/45">Lampen zum Schalten erscheinen, sobald ein Raum gewählt ist.</p>
        )}
      </div>
    </div>
  )
}

/** The words the Render's AI gets when its prompt field is left as it is (the bridge translates them). */
const GW_PROMPT =
  "Fotorealistisches Foto genau dieser Szene: dieselbe Person, dieselbe Pose, dieselbe Kleidung, derselbe Raum und derselbe Blickwinkel. Echte Haut mit Poren, echte Haare mit einzelnen Strähnen, echter Stoff mit sichtbarer Struktur, feine Einzelheiten."

/** „Realismus“ of the Render's AI while the block has none (like the old „Fotorealismus“, 40 %). */
const GW_REALISMUS = 0.4

/** The Render's AI chooser in its header (Hendrik 22.11.2026, Runde 4 Punkt 6). */
const GW_MODELLE = KI_WAHL

/** After a result project was made: the canvas reads its projects again (fashion-workshop.tsx), so
    the Ergebnis box right of the Render shows it. */
export const GW_ERGEBNIS_EVENT = "ki-gw-ergebnis"

/** The Render block with a Realismus set – the Lichtstudio's slider reads none as „wie in Blender“. */
function mitRealismus(block: FlowBlock): FlowBlock {
  return block.realismus === undefined ? { ...block, realismus: GW_REALISMUS } : block
}

const gwKi = (block: FlowBlock): LichtKi => block.lichtKi ?? LICHT_KI_STANDARD

/** The catalog model behind the Render's AI, as the Lichtstudio has it (licht-stufen-block.tsx). */
function gwKiModell(block: FlowBlock) {
  return kiModell(gwKi(block), "normal", lichtKrea(block.realismus ?? GW_REALISMUS).schritte)
}

/** The AI settings changed by hand – only those its model has. */
function gwKiWerte(block: FlowBlock) {
  const { ki, model, felder, ausser } = gwKiModell(block)
  return gueltigeWerte(modellFelder(model, felder, ausser), kiWerteVon(block, ki))
}

/** The Render block as it is now (the canvas keeps it). */
const renderBlock = (id: string) =>
  useFashionFlows.getState().flows[GW_FLOW]?.blocks.find((b) => b.id === id)

const patchRender = (id: string, patch: Partial<FlowBlock>) =>
  useFashionFlows.getState().patchBlock(GW_FLOW, id, patch)

/** One picture job in the bridge's waiting list, waited for; Abbrechen stops it (kiAuftrag).
    Runde 5 Punkt 15 („Die AI hat zu lange gebraucht.“): it used to give up after 15 minutes on the
    clock, though the job only waited its turn behind other GPU work – and it only watched the
    history, which may miss the run. Now it also asks the bridge itself: as long as the bridge says
    „waiting“ or „computing“ it waits on (the place in the queue shows in the block); it gives up only
    when the bridge has not answered for 5 minutes, or computes for over an hour. */
async function kiAuftragLaufen(plane: GenerationPlane, name: string): Promise<string> {
  const { submit, setze } = useGwLauf.getState()
  const record = await submit(plane)
  if (!record) throw new Error("Die AI konnte nicht starten – läuft die Brücke?")
  setze({ kiAuftrag: record.id })
  const begonnen = Date.now()
  let gefragt = 0
  let gehoert = Date.now()
  let rechnetSeit = 0
  const zeige = (text: string) => {
    if (useGwLauf.getState().lauft) setze({ lauft: { text } })
  }
  try {
    for (;;) {
      if (lauf.halt) throw new Error("Abgebrochen.")
      const r = useGwLauf.getState().records.find((x) => x.requestId === record.requestId)
      if (r?.status === "completed" && r.urls[0]) return r.urls[0]
      if (r?.status === "failed") throw new Error(r.error || "Die AI ist gescheitert.")
      if (Date.now() - gefragt >= 4000) {
        gefragt = Date.now()
        const [antwort] = await getGenerationStatuses({ requestIds: [record.requestId] }).catch(
          (e: unknown) => [{ requestId: record.requestId, error: e instanceof Error ? e.message : String(e) }]
        )
        if (lauf.halt) throw new Error("Abgebrochen.")
        if (antwort && "status" in antwort) {
          gehoert = Date.now()
          const st = antwort.status
          const url = st.images?.[0]?.url ?? st.video?.url
          if (st.status === "completed" && url) return url
          if (st.status === "completed") throw new Error("Die AI hat kein Bild geliefert.")
          if (st.status === "nsfw") throw new Error("Vom Inhaltsfilter blockiert.")
          if (st.status === "canceled") throw new Error("Abgebrochen.")
          if (st.status === "failed")
            throw new Error(typeof st.error === "string" && st.error ? st.error : "Die AI ist gescheitert.")
          const sek = Math.round((Date.now() - begonnen) / 1000)
          if (st.status === "queued") {
            rechnetSeit = 0
            const platz = (st as { position?: number }).position
            zeige(`${name} wartet in der Warteschlange der Grafikkarte${platz ? ` (Platz ${platz})` : ""} … ${sek} s`)
          } else {
            rechnetSeit ||= Date.now()
            if (Date.now() - rechnetSeit > 60 * 60_000) throw new Error("Die AI rechnet seit über einer Stunde – abgebrochen.")
            zeige(`${name} macht daraus ein Foto … (Grafikkarte, ${sek} s)`)
          }
        } else if (Date.now() - gehoert > 5 * 60_000) {
          throw new Error("Die Brücke antwortet seit 5 Minuten nicht – läuft sie noch?")
        }
      }
      await new Promise((x) => setTimeout(x, 700))
    }
  } finally {
    setze({ kiAuftrag: null })
  }
}

/** The Blender picture as a photo, the way the Lichtstudio makes its photos (Hendrik 22.11.2026,
    Runde 4 Punkt 6): FLUX.2 Klein and FLUX 3 Klein refine it („3D-Ansicht veredeln“, Realismus →
    Nähe), Krea 2 paints over it (Realismus → strength). With „Licht aus Blender übernehmen“ the
    render's light goes back on the photo afterwards (the bridge's licht-uebertragen). */
async function kiFoto(url: string, a: GwAuswahl, block: FlowBlock): Promise<string> {
  const ki = gwKi(block)
  const realismus = Math.max(0.05, block.realismus ?? GW_REALISMUS)
  const prompt = block.prompt?.trim() || GW_PROMPT
  const mp = block.lichtMp ?? 1
  const werte = gwKiWerte(block)
  const start = (modell: string) =>
    Object.fromEntries(Object.entries(getModel(modell).settings).map(([k, f]) => [k, f.default]))
  const quelle = { source: [{ id: url, url, role: "source" as const, kind: "image" as const }] }
  const krea = lichtKrea(realismus)
  const foto =
    ki === "krea"
      ? await kiAuftragLaufen({
          model: "local-krea-2",
          prompt: { text: `${krea.basis} ${prompt}` },
          media: quelle,
          settings: {
            ...start("local-krea-2"), strength: krea.staerke, steps: krea.schritte, ...werte,
            aspectRatio: a.render.format, resolution: `${mp} MP`,
          },
          translate: true,
        } as GenerationPlane, LICHT_KIS[ki].name)
      : await kiAuftragLaufen({
          model: "local-tool-veredeln",
          prompt: { text: prompt },
          media: quelle,
          settings: {
            ...start("local-tool-veredeln"), naehe: naeheOfRealismus(realismus) ?? "nah", licht: "wie 3D",
            ...fluxVeredeln(ki, "normal"), ...werte, resolution: `${mp} MP`,
          },
          translate: true,
        } as GenerationPlane, LICHT_KIS[ki].name)
  if (!a.render.lichtUebernehmen || lauf.halt) return foto
  try {
    const antwort = await fetch("/api/werkstatt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // hoechstensWeich (28.11.2026): only Blender's large light, never its fine edges – those put a bright
      // halo around hair and the render's 3D eye shadow back on the AI face (Karate test, FLUX.2/FLUX 3)
      body: JSON.stringify({ aktion: "licht", ki: foto, vorlage: url, hoechstensWeich: true,
        ...(ki === "krea" && krea.weich ? { weich: true } : {}) }),
    })
    const daten = (await antwort.json().catch(() => null)) as { url?: string } | null
    return antwort.ok && daten?.url ? daten.url : foto
  } catch {
    return foto // the photo without Blender's light is still a result
  }
}

/** Every finished render as a project of its own (Hendrik 22.11.2026, Runde 4 Punkt 8): under
    Ergebnisse/Workflows/Blender Studio, newest on top, named after what it shows – the AI photo
    first (the cover), the Blender render beside it. */
async function ergebnisProjekt(e: { quelle: string; ki?: string; kiName?: string; a: GwAuswahl; bib: GwBibliothek }) {
  const raum = e.bib.raeume.find((r) => r.id === e.a.raum)
  const wo = !raum
    ? "Fotostudio"
    : (raum.zimmer?.length ?? 0) > 1 && e.a.zimmer
      ? `${raum.name}, ${e.a.zimmer}`
      : raum.name
  const titel = `${e.ki ? `Blender + ${e.kiName}` : "Blender-Render"} – ${wo}, ${Math.round(e.a.kamera.brennweite)} mm, Format ${e.a.render.format.replace(":", "x")}`
  try {
    await makeProject({
      ablauf: GW_FLOW,
      titel,
      bilder: e.ki ? [e.ki, e.quelle] : [e.quelle],
      namen: e.ki ? [`Foto – ${e.kiName}`, "Render – Blender"] : ["Render – Blender"],
    })
    window.dispatchEvent(new Event(GW_ERGEBNIS_EVENT))
  } catch {
    // the pictures are in the block and in the gallery anyway; only the project is missing
  }
}

/** Left in the Render's header (Hendrik 22.11.2026, Runde 4 Punkt 6; Runde 5 Punkt 12): „Render + AI“ –
    a switch like Live-Blender, green when on: on, Blender renders and the AI makes a photo of it (both
    are seen as a slider); off, only Blender renders. Beside it which AI: „FLUX.2 Klein | FLUX 3 Klein |
    Krea 2“ – choosing one while off switches it on. */
export function GwRenderKopf({ block }: { block: FlowBlock }) {
  const render = useGoldenerWorkflow((s) => s.auswahl.render)
  const aendern = useGoldenerWorkflow((s) => s.aendern)
  const laeuft = useGwLauf((s) => !!s.lauft)
  const wahl = gwKi(block)
  const stelle = Math.max(0, GW_MODELLE.findIndex(([k]) => k === wahl))
  const an = render.art === "ki"
  return (
    // the header moves the block: the switch and the chooser only switch
    <div className="relative z-10 flex min-w-0 flex-[20] items-center gap-4" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" role="switch" aria-checked={an} disabled={laeuft}
        onClick={() => aendern({ render: { ...render, art: an ? "blender" : "ki", vergleich: true } })}
        title={an ? "Render + AI: Blender rendert, dann macht die AI ein Foto daraus – ausschalten: nur Blender" : "Einschalten: nach dem Render macht die AI ein Foto daraus"}
        className="flex shrink-0 items-center gap-2.5 disabled:opacity-40">
        <span aria-hidden className={cn("relative h-6 w-11 shrink-0 rounded-full border transition-colors",
          an ? "border-emerald-500 bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.55)]" : "border-emerald-500/70 bg-white/[0.12]")}>
          <span className={cn("absolute top-0.5 size-[18px] rounded-full shadow transition-[left,background-color]",
            an ? "left-[22px] bg-white" : "left-0.5 bg-[#8a8a8e]")} />
        </span>
        <span className="text-[14px] font-bold whitespace-nowrap">
          <span className="text-[#f0a050]">Render</span> <span className="text-white/55">+</span> <span className={an ? "text-emerald-400" : "text-white/55"}>AI</span>
        </span>
      </button>
      <div role="radiogroup" aria-label="AI für das Foto"
        className={cn("relative grid w-full max-w-[420px] min-w-0 grid-cols-3 rounded-lg border border-white/15 bg-white/[0.06] p-0.5 transition-opacity",
          laeuft ? "opacity-50" : !an && "opacity-45 hover:opacity-80")}>
        <span aria-hidden
          className={cn("absolute inset-y-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-md shadow transition-[transform,background-color] duration-300 ease-out",
            an ? "bg-primary" : "bg-white/20")}
          style={{ transform: `translateX(${stelle * 100}%)` }} />
        {GW_MODELLE.map(([k, text]) => (
          <button key={k} type="button" role="radio" aria-checked={an && wahl === k} disabled={laeuft}
            onClick={() => {
              if (!an) aendern({ render: { ...render, art: "ki", vergleich: true } })
              if (k !== gwKi(block)) patchRender(block.id, { lichtKi: k })
            }}
            title={`Blender rendert, dann macht ${LICHT_KIS[k].name} ein Foto daraus`}
            className={cn("relative h-6 min-w-0 truncate px-1.5 text-[12.5px] font-bold whitespace-nowrap transition-colors duration-300",
              wahl === k ? (an ? "text-black" : "text-white") : "text-q-text-secondary hover:text-foreground")}>
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

function GwRender({ bib, block }: { bib: GwBibliothek; block: FlowBlock }) {
  const { auswahl: a, ergebnisse, aendern, ergebnis, ergebnisWeg } = useGoldenerWorkflow()
  const { lauft, setze } = useGwLauf()
  const v = useGwVorlage()
  const fehlt = fehltNoch(v)
  const [gewaehlt, setGewaehlt] = useState<string | null>(null)
  const gezeigt = ergebnisse.find((e) => e.id === gewaehlt) ?? ergebnisse[0]
  const mitKi = a.render.art === "ki"
  const kiBlock = mitRealismus(block)
  const m = gwKiModell(kiBlock)
  const patch = (p: Partial<FlowBlock>) => patchRender(block.id, p)

  async function starten() {
    if (fehlt || !v || useGwLauf.getState().lauft) return
    lauf.halt = false
    lauf.rendert = true
    lauf.vorschau++ // a preview still drawing gives way
    setze({ vorschau: { ...useGwLauf.getState().vorschau, laeuft: false }, lauft: { text: "Blender startet …" } })
    setGewaehlt(null)
    const begonnen = Date.now()
    const id = `gw-${begonnen}`
    const fsk18 = dazFsk18(v.daz) // the result keeps it: covered even after the figure is changed
    const jetzt = useGoldenerWorkflow.getState().auswahl
    const art = jetzt.render.art
    const rb = mitRealismus(renderBlock(block.id) ?? block)
    const kiName = art === "ki" ? LICHT_KIS[gwKi(rb)].name : undefined
    let gemacht: GwErgebnis | undefined
    try {
      const { auftrag } = await ruf<{ auftrag: string }>({
        aktion: "render",
        art: "render",
        auswahl: auftragVon(jetzt, v, bib, "render"),
      })
      let fertig: Stand | null = null
      while (!fertig) {
        await new Promise((r) => setTimeout(r, 800))
        const s = (await fetch(`${API}?auftrag=${auftrag}`).then((r) => r.json())) as Stand
        if (s.stand === "fertig" && s.bild) fertig = s
        else if (s.stand === "fehler" || s.stand === "abgebrochen") throw new Error(s.text)
        else setze({ lauft: { text: `${s.text} (${Math.round((Date.now() - begonnen) / 1000)} s)` } })
      }
      const bild = fertig.bild!.replace("frisch=1&", "")
      const quelle = fertig.quelle
      gemacht = { id, bild, quelle, art, zeit: Date.now(), sekunden: fertig.sekunden, fsk18, kiName }
      ergebnis(gemacht)
      let ki: string | undefined
      if (art === "ki" && !lauf.halt) {
        setze({ lauft: { text: `${kiName} macht daraus ein Foto … (Grafikkarte, etwa 1 Minute)` } })
        if (!quelle) throw new Error("Die Brücke ist nicht eingerichtet – die AI braucht sie.")
        ki = await kiFoto(quelle, jetzt, rb)
        gemacht = { ...gemacht, ki, zeit: Date.now() }
        ergebnis(gemacht)
      }
      if (quelle && !lauf.halt) void ergebnisProjekt({ quelle, ki, kiName, a: jetzt, bib })
    } catch (e) {
      const text = e instanceof Error ? e.message : "Der Render ist gescheitert."
      // a Blender picture already made stays – with the note what went wrong after it
      if (text !== "Abgebrochen.") ergebnis({ ...(gemacht ?? { id, bild: "", art, zeit: Date.now() }), fehler: text })
    } finally {
      lauf.rendert = false
      setze({ lauft: null })
    }
  }

  function abbrechen() {
    lauf.halt = true
    void ruf({ aktion: "abbrechen" }).catch(() => undefined)
    const { kiAuftrag, cancel } = useGwLauf.getState()
    if (kiAuftrag && cancel) void cancel(kiAuftrag).catch(() => undefined)
  }

  return (
    <div className="flex flex-col gap-3">
      {/* the result big and in the middle (Hendrik 22.11.2026, Runde 4 Punkt 6) */}
      <div className="flex min-h-56 flex-col items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-black/30 p-2">
        {gezeigt ? (
          <GwErgebnisGross e={gezeigt} vergleich laeuft={!!lauft && gezeigt.id === ergebnisse[0]?.id} />
        ) : (
          <p className="text-sm text-white/35">Hier erscheint das Ergebnis, groß.</p>
        )}
      </div>
      {ergebnisse.length > 1 ? <GwLeiste ergebnisse={ergebnisse} gezeigt={gezeigt?.id} zeige={setGewaehlt} weg={ergebnisWeg} /> : null}
      {/* Runde 5 Punkt 13: the render's settings on top, with „Render + AI“ the AI's under them – both
          as wide as the block; the format comes from the Kamera (Punkt 14) */}
      <div className="flex w-full flex-col gap-2 rounded-xl border border-[#e87d0d]/25 bg-[#e87d0d]/[0.04] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-bold text-[#f0a050]">Render in Blender</span>
          <span className="text-[11px] text-white/45" title="Das Format stellt man im Baustein „Kamera“ ein">
            Format {a.render.format} (aus der Kamera)
          </span>
        </div>
        <Regler titel="Qualität" wert={a.render.qualitaet} min={0} max={1} schritt={0.05} prozent
          setze={(qualitaet) => aendern({ render: { ...a.render, qualitaet } })} />
      </div>
      {mitKi ? (
        <div className="flex w-full min-w-0 flex-col gap-2.5 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.04] p-3">
          <span className="text-[13px] font-bold text-emerald-300">Foto mit {m.titel}</span>
          <RealismusRegler block={kiBlock} disabled={!!lauft} onPatch={patch} />
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <Schalter an={a.render.lichtUebernehmen}
              onClick={() => aendern({ render: { ...a.render, lichtUebernehmen: !a.render.lichtUebernehmen } })}>
              Licht aus Blender übernehmen
            </Schalter>
            <div className="flex items-center gap-1.5 text-xs text-white/60"
              title="Größe des AI-Fotos in Megapixeln – 2 MP dauert etwa doppelt so lange">
              <span className="mr-1">Auflösung</span>
              {([1, 2] as const).map((mp) => (
                <Chip key={mp} an={(block.lichtMp ?? 1) === mp} disabled={!!lauft} onClick={() => patch({ lichtMp: mp })}>{mp} MP</Chip>
              ))}
            </div>
          </div>
          <ModellEinstellungen titel={m.titel} model={m.model} felder={m.felder} ausser={m.ausser} standard={m.standard}
            werte={kiWerteVon(block, m.ki)} disabled={!!lauft}
            onChange={(key, wert) => patch(kiWertPatch(block, m.ki, key, wert))}
            onZuruecksetzen={() => {
              const alle = { ...block.kiWerte }
              delete alle[m.ki]
              patch({ kiWerte: Object.keys(alle).length ? alle : undefined })
            }} />
          <PromptFeld value={block.prompt} onChange={(prompt) => patch({ prompt })} hilfe="gwrender"
            label="Prompt für die AI" placeholder={GW_PROMPT} standard={GW_PROMPT} disabled={!!lauft} />
        </div>
      ) : null}
      <div className="flex w-full flex-col gap-1.5">
        {lauft ? (
          <button type="button" onClick={abbrechen}
            className="flex items-center justify-center gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm font-semibold text-red-200">
            <Square className="size-3.5" /> Abbrechen
          </button>
        ) : (
          <button type="button" onClick={() => void starten()} disabled={!!fehlt}
            className="flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-black disabled:opacity-40"
            style={{ background: GOLD }}>
            <Play className="size-4" /> {mitKi ? `Render + ${LICHT_KIS[gwKi(block)].name} starten` : "Render starten"}
          </button>
        )}
        {lauft ? (
          <p className="flex items-center gap-2 text-xs text-white/60"><Loader2 className="size-3.5 shrink-0 animate-spin" /> {lauft.text}</p>
        ) : fehlt ? (
          <p className="text-xs text-amber-200/80">{fehlt}</p>
        ) : null}
      </div>
    </div>
  )
}

/** The renders before, small, in one row (Runde 5 Punkt 15: many of them should glide): the wheel
    scrolls it sideways, softly; the one shown big comes into view. */
function GwLeiste({ ergebnisse, gezeigt, zeige, weg }: {
  ergebnisse: GwErgebnis[]; gezeigt?: string; zeige: (id: string) => void; weg: (id: string) => void
}) {
  const leiste = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = leiste.current
    if (!el) return
    // the canvas zooms with the wheel – over the row it scrolls the row instead
    const rad = (ev: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return
      ev.preventDefault()
      ev.stopPropagation()
      el.scrollBy({ left: ev.deltaY, behavior: "smooth" })
    }
    el.addEventListener("wheel", rad, { passive: false })
    return () => el.removeEventListener("wheel", rad)
  }, [])
  useEffect(() => {
    leiste.current?.querySelector<HTMLElement>("[data-gezeigt]")?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" })
  }, [gezeigt])
  return (
    <div className="flex items-center gap-2">
      <div ref={leiste}
        className="flex min-w-0 flex-1 snap-x gap-1.5 overflow-x-auto scroll-smooth pb-1.5 [scrollbar-color:rgba(255,255,255,0.18)_transparent] [scrollbar-width:thin]">
        {ergebnisse.map((e) => (
          <GwDaumen key={e.id} e={e} an={e.id === gezeigt} zeige={() => zeige(e.id)} weg={() => weg(e.id)} />
        ))}
      </div>
      <span className="shrink-0 text-[11px] text-white/40 tabular-nums" title="So viele Renders liegen in der Leiste">{ergebnisse.length}</span>
    </div>
  )
}

/** The result shown big: with „Render + AI“ the slider (Blender under the AI photo), else the AI
    photo alone – or the Blender render when there is no AI. FSK 18: blurred under the sticker. */
function GwErgebnisGross({ e, vergleich, laeuft }: { e: GwErgebnis; vergleich: boolean; laeuft: boolean }) {
  const setze = useGwLauf((s) => s.setze)
  const zu = useFsk18An() && !!e.fsk18
  const kiName = e.kiName ?? "Krea 2"
  if (!e.bild)
    return <p className="max-w-md p-6 text-center text-sm text-red-300">{e.fehler ?? "Kein Bild."}</p>
  const bildKlasse = cn("block max-h-[520px] w-auto max-w-full rounded-lg object-contain transition-[filter] duration-500",
    zu && "blur-xl brightness-75 saturate-50")
  return (
    <>
      {e.ki && vergleich ? (
        <GwSchieber blender={e.bild} ki={e.ki} kiName={kiName} zu={zu} gross={(gross) => setze({ gross })} />
      ) : (
        <button type="button" disabled={zu} onClick={() => setze({ gross: e.ki ?? e.bild })}
          className={cn("relative max-w-full overflow-hidden rounded-lg", zu ? "cursor-not-allowed" : "cursor-zoom-in")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={e.ki ?? e.bild} alt={e.ki ? `Foto von ${kiName}` : "Blender-Render"} className={bildKlasse} />
          {zu ? <Fsk18Sticker /> : null}
          <span className={cn("absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1.5 text-[11px] font-bold", e.ki ? "text-white" : "text-[#f0a050]")}>
            {e.ki ? kiName : "Blender"}
          </span>
        </button>
      )}
      <p className="text-[11px] text-white/45">
        {new Date(e.zeit).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}
        {e.sekunden ? ` · Blender ${Math.round(e.sekunden)} s` : ""}
        {e.art === "ki" ? ` · ${kiName}` : ""}
        {e.art === "ki" && !e.ki && !e.fehler ? (laeuft ? " – das Foto kommt gleich …" : " – Foto fehlt") : ""}
      </p>
      {e.fehler ? <p className="max-w-md text-center text-xs text-red-300">{e.fehler}</p> : null}
    </>
  )
}

/** Blender under the AI photo, cut where the bar stands (like the Lichtstudio's Schieber, for any
    format): the bar follows the mouse, dragging and the arrow keys work too. Top corners: each
    picture big. */
function GwSchieber({ blender, ki, kiName, zu, gross }: {
  blender: string; ki: string; kiName: string; zu: boolean; gross: (s: string) => void
}) {
  const [teil, setTeil] = useState(50)
  const bild = cn("transition-[filter] duration-500", zu && "blur-xl brightness-75 saturate-50")
  return (
    <div className="group/schieber relative max-w-full overflow-hidden rounded-lg select-none"
      // Runde 5 Punkt 12: the bar follows the mouse as it moves over the picture – no dragging, softly
      onPointerMove={(ev) => {
        const box = ev.currentTarget.getBoundingClientRect()
        if (box.width > 0) setTeil(Math.round(klemme((ev.clientX - box.left) / box.width, 0, 1) * 1000) / 10)
      }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={blender} alt="Blender-Render" draggable={false} className={cn("block max-h-[520px] w-auto max-w-full", bild)} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={ki} alt={`Foto von ${kiName}`} draggable={false} className={cn("absolute inset-0 size-full object-cover", bild)}
        style={{ clipPath: `inset(0 0 0 ${teil}%)`, transition: "clip-path 160ms ease-out" }} />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_6px_rgba(0,0,0,0.8)]"
        style={{ left: `${teil}%`, transition: "left 160ms ease-out" }}>
        <span className="absolute top-1/2 left-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-black/60 text-[11px] font-bold text-white">
          ⇆
        </span>
      </span>
      <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1.5 text-[11px] font-bold text-[#f0a050]">Blender</span>
      <span className="pointer-events-none absolute right-1.5 bottom-1.5 rounded bg-black/65 px-1.5 text-[11px] font-bold text-white">{kiName}</span>
      {zu ? <Fsk18Sticker /> : null}
      <input type="range" min={0} max={100} value={teil} onChange={(ev) => setTeil(Number(ev.target.value))}
        step={0.1} onPointerDown={(ev) => ev.stopPropagation()} aria-label={`Blender und ${kiName} vergleichen`}
        className="absolute inset-0 size-full cursor-ew-resize opacity-0" />
      {zu ? null : (
        <>
          <button type="button" onClick={() => gross(blender)} title="Blender-Render groß ansehen"
            className="absolute top-1.5 left-1.5 z-10 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-semibold text-[#f0a050] opacity-0 transition-opacity group-hover/schieber:opacity-100 focus-visible:opacity-100">
            Blender groß
          </button>
          <button type="button" onClick={() => gross(ki)} title={`Foto von ${kiName} groß ansehen`}
            className="absolute top-1.5 right-1.5 z-10 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-semibold text-white opacity-0 transition-opacity group-hover/schieber:opacity-100 focus-visible:opacity-100">
            {kiName} groß
          </button>
        </>
      )}
    </div>
  )
}

/** A render before, small: a click shows it big above; the X takes it out of the list (the file
    and its project stay). */
function GwDaumen({ e, an, zeige, weg }: { e: GwErgebnis; an: boolean; zeige: () => void; weg: () => void }) {
  const zu = useFsk18An() && !!e.fsk18
  const src = e.ki ?? e.bild
  return (
    <div className="group/daumen relative shrink-0 snap-start" data-gezeigt={an || undefined}>
      <button type="button" onClick={zeige} title={new Date(e.zeit).toLocaleString("de-DE")}
        className={cn("block overflow-hidden rounded-md border-2 transition-[border-color,opacity] duration-200",
          an ? "border-[#d6a84b]" : "border-transparent opacity-80 hover:border-white/30 hover:opacity-100")}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" loading="lazy" decoding="async" className={cn("h-14 w-24 object-cover", zu && "blur-md")} />
        ) : (
          <span className="flex h-14 w-24 items-center justify-center bg-red-500/10 text-[10px] text-red-300">Fehler</span>
        )}
      </button>
      <button type="button" onClick={weg} title="Aus der Liste nehmen (die Datei bleibt)"
        className="absolute top-0.5 right-0.5 rounded-full bg-black/70 p-0.5 text-white/70 opacity-0 transition-opacity group-hover/daumen:opacity-100 hover:text-white">
        <X className="size-3" />
      </button>
    </div>
  )
}

// ------------------------------------------------------------------ small parts

function Knopf({ children, className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest}
      className={cn("flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs text-white/75 hover:border-white/25 hover:text-white disabled:opacity-35 disabled:hover:border-white/10", className)}>
      {children}
    </button>
  )
}

function Chip({ an, children, ...rest }: { an: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest}
      className={cn("flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-xs transition-colors",
        an ? "border-emerald-400/60 bg-emerald-400/15 text-emerald-200" : "border-white/10 bg-white/[0.02] text-white/55 hover:text-white/85")}>
      {children}
    </button>
  )
}

function Schalter({ an, children, onClick }: { an: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} role="switch" aria-checked={an}
      className="flex items-center gap-2 text-left text-xs text-white/80">
      <span className={cn("relative h-4 w-7 shrink-0 rounded-full transition-colors", an ? "bg-[#e87d0d]" : "bg-white/15")}>
        <span className={cn("absolute top-0.5 size-3 rounded-full bg-white transition-all", an ? "left-3.5" : "left-0.5")} />
      </span>
      {children}
    </button>
  )
}

/** Whose control it is (Hendrik 20.11.2026): orange belongs to the camera – like its dot –,
    turquoise to the person – like hers. One sees at once what a slider moves. */
type Ton = "kamera" | "person"
const TUERKIS = "#34d399"
const TOENE: Record<Ton, { farbe: string; glanz: string; karte: string; zeichen: string; titel: string; schalter: string; knopf: string }> = {
  kamera: {
    farbe: ORANGE,
    glanz: "rgba(232,125,13,0.9)",
    karte: "border-[#e87d0d]/60 bg-[#e87d0d]/10",
    zeichen: "bg-[#e87d0d] text-black",
    titel: "text-[#f0a050]",
    schalter: "border-[#e87d0d] bg-[#e87d0d] shadow-[0_0_12px_rgba(232,125,13,0.5)]",
    knopf: "border-[#e87d0d]/40 text-[#f0a050] hover:border-[#e87d0d] hover:text-[#f0a050]",
  },
  person: {
    farbe: TUERKIS,
    glanz: "rgba(52,211,153,0.9)",
    karte: "border-[#34d399]/60 bg-[#34d399]/10",
    zeichen: "bg-[#34d399] text-black",
    titel: "text-[#6ee7b7]",
    schalter: "border-[#34d399] bg-[#34d399] shadow-[0_0_12px_rgba(52,211,153,0.5)]",
    knopf: "border-[#34d399]/40 text-[#6ee7b7] hover:border-[#34d399] hover:text-[#6ee7b7]",
  },
}

/** A switch that does much (Hendrik 19.11.2026): a card with its sign, name and what it does now,
    the switch on the right – in its owner's colour while on (see Ton). */
function GrossSchalter({ an, titel, text, icon: Icon, onClick, ton = "kamera" }: {
  an: boolean; titel: string; text: string; icon: React.ComponentType<{ className?: string }>; onClick: () => void
  ton?: Ton
}) {
  const t = TOENE[ton]
  return (
    <button type="button" role="switch" aria-checked={an} onClick={onClick}
      className={cn("flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors",
        an ? t.karte : "border-white/10 bg-white/[0.02] hover:border-white/25")}>
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors",
        an ? t.zeichen : "bg-white/[0.06] text-white/55")}>
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("text-[13px] leading-tight font-semibold transition-colors", an ? t.titel : "text-white/80")}>{titel}</span>
        <span className="text-[11px] leading-snug text-white/45">{text}</span>
      </span>
      <span aria-hidden className={cn("relative h-6 w-11 shrink-0 rounded-full border transition-colors",
        an ? t.schalter : "border-white/20 bg-white/[0.06]")}>
        <span className={cn("absolute top-0.5 size-[18px] rounded-full bg-white shadow transition-[left]", an ? "left-[22px]" : "left-0.5")} />
      </span>
    </button>
  )
}

/** „Kamera | Person“ (Hendrik 22.11.2026, Runde 4 Punkt 2): as wide as the rows under it – the camera
    chosen: orange with white letters; the person chosen: green with white letters (the camera then
    only orange letters on dark). It says what the mouse moves on the plan – more reliable than
    hitting the dots. `links`/`rechts`: the names (Beleuchtung could say „Licht | Person“). */
function ZielSchalter({ ziel, links, rechts, titel, waehle }: {
  ziel: Ton; links: string; rechts: string; titel: string; waehle: (wer: Ton) => void
}) {
  const seiten: [Ton, string, React.ComponentType<{ className?: string }>][] = [
    ["kamera", links, Camera],
    ["person", rechts, PersonStanding],
  ]
  return (
    <div role="radiogroup" aria-label={titel} title={titel}
      className="grid w-full grid-cols-2 gap-1 rounded-xl border border-white/10 bg-white/[0.02] p-1">
      {seiten.map(([wer, name, Icon]) => {
        const an = ziel === wer
        return (
          <button key={wer} type="button" role="radio" aria-checked={an} onClick={() => waehle(wer)}
            className={cn("flex h-9 items-center justify-center gap-2 rounded-lg text-[14px] font-bold transition-colors",
              an
                ? wer === "kamera"
                  ? "bg-[#e87d0d] text-white shadow-[0_0_12px_rgba(232,125,13,0.45)]"
                  : "bg-emerald-500 text-white shadow-[0_0_12px_rgba(16,185,129,0.45)]"
                : wer === "kamera"
                  ? "text-[#f0a050] hover:bg-white/[0.04]"
                  : "text-[#6ee7b7] hover:bg-white/[0.04]")}>
            <Icon className="size-4" /> {name}
          </button>
        )
      })}
    </div>
  )
}

/** A row like GrossSchalter that does something once (Hendrik 22.11.2026, Runde 4 Punkt 3): its sign,
    name and what it does – on the right a refresh arrow instead of a switch. */
function GrossKnopf({ titel, text, icon: Icon, onClick, ton = "kamera" }: {
  titel: string; text: string; icon: React.ComponentType<{ className?: string }>; onClick: () => void
  ton?: Ton
}) {
  const t = TOENE[ton]
  return (
    <button type="button" onClick={onClick} title={text}
      className="group/knopf flex w-full items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.02] px-2.5 py-2 text-left transition-colors hover:border-white/25 active:scale-[0.99]">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-white/55 transition-colors group-hover/knopf:text-white/85">
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[13px] leading-tight font-semibold text-white/80">{titel}</span>
        <span className="text-[11px] leading-snug text-white/45">{text}</span>
      </span>
      <span aria-hidden className={cn("flex h-6 w-11 shrink-0 items-center justify-center rounded-full border transition-colors", t.knopf)}>
        <RefreshCw className="size-3.5 transition-transform duration-500 group-active/knopf:rotate-180" />
      </span>
    </button>
  )
}

/** A plan with its „back to the start“ button in the top middle – only while the mouse is over it. */
function MitZuruecksetzen({ titel, onClick, children }: { titel: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <div className="group/plan relative">
      {children}
      <button type="button" onClick={onClick} title={titel}
        className="absolute top-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-2.5 py-1 text-xs whitespace-nowrap text-white/85 opacity-0 transition-opacity duration-200 group-hover/plan:opacity-100 hover:text-white focus-visible:opacity-100">
        <RotateCcw className="size-3.5" /> {titel}
      </button>
    </div>
  )
}

/** A slider (or a dot on the plan) is touched: it goes first in the live picture's numbers and its
    owner – camera or figure – is the one that glows (Hendrik 21.11.2026). */
function beruehrt(zieh: string, ton: Ton) {
  const { fokus, verlauf, setze } = useGwLauf.getState()
  if (fokus === ton && verlauf[0] === zieh) return
  setze({ fokus: ton, verlauf: verlauf[0] === zieh ? verlauf : [zieh, ...verlauf.filter((z) => z !== zieh)].slice(0, 6) })
}

/** …and held: while the button is down its number grows and glows. */
function greife(zieh: string, ton: Ton) {
  beruehrt(zieh, ton)
  useGwLauf.getState().setze({ ziehen: zieh })
  window.addEventListener("pointerup", () => useGwLauf.getState().setze({ ziehen: null }), { once: true })
}

/** `gross`: easy to read (Hendrik 21.11.2026) – 14 px name, the value bold, a thicker track. */
function Regler({ titel, wert, min, max, schritt, einheit, prozent, setze, zieh, ton = "kamera", gross }: {
  titel: string; wert: number; min: number; max: number; schritt: number
  einheit?: string; prozent?: boolean; setze: (n: number) => void
  /** its name while dragged – the live picture makes its number big (see LiveZahl) */
  zieh?: string
  ton?: Ton
  gross?: boolean
}) {
  return (
    <label className={cn("flex w-full flex-col", gross ? "gap-1.5 text-[14px] text-white/75" : "gap-0.5 text-xs text-white/60")}>
      <span className="flex items-baseline justify-between">
        {titel}
        <span className={cn("tabular-nums", gross ? "text-[15px] font-bold" : "text-white/85")}
          style={gross ? { color: TOENE[ton].farbe } : undefined}>
          {prozent ? `${Math.round(wert * 100)} %` : `${schritt < 1 ? zahl(wert, 2) : Math.round(wert)}${einheit ?? ""}`}
        </span>
      </span>
      <input type="range" min={min} max={max} step={schritt} value={wert}
        onChange={(e) => {
          if (zieh) beruehrt(zieh, ton)
          setze(Number(e.target.value))
        }}
        onPointerDown={zieh ? () => greife(zieh, ton) : undefined}
        className={gross ? "h-2 cursor-pointer" : "h-1"} style={{ accentColor: TOENE[ton].farbe }} />
    </label>
  )
}

function Zeile({ titel, children }: { titel: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 border-t border-white/5 pt-2">
      <span className="text-xs font-medium text-white/60">{titel}</span>
      {children}
    </div>
  )
}

function Kacheln({ liste, gewaehlt, waehle, klein, winzig, gesperrt }: {
  liste: (GwEintrag | GwVariante)[]; gewaehlt: string[]; waehle: (id: string) => void
  klein?: boolean; winzig?: boolean; gesperrt?: string
}) {
  if (!liste.length) return <p className="text-xs text-white/40">Nichts gefunden – ist der richtige Ordner verlinkt?</p>
  return (
    <div className={cn("flex flex-wrap gap-2 overflow-y-auto", winzig ? "max-h-56" : "max-h-[26rem]")}>
      {liste.map((e) => {
        const an = gewaehlt.includes(e.id)
        return (
          <button key={e.id} type="button" disabled={!!gesperrt} onClick={() => waehle(e.id)} title={gesperrt ? `${e.name} – ${gesperrt}` : e.name}
            className={cn("group relative flex flex-col overflow-hidden rounded-xl border text-left transition-all",
              winzig ? "w-[4.5rem]" : klein ? "w-24" : "w-32",
              an ? "border-emerald-400 ring-2 ring-emerald-400/40" : "border-white/10 hover:border-white/30",
              (gewaehlt.length && !an) || gesperrt ? "opacity-45 grayscale hover:opacity-90 hover:grayscale-0" : "")}>
            {e.bild ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={e.bild} alt="" loading="lazy" className="aspect-square w-full bg-black/40 object-cover" />
            ) : (
              <span className="flex aspect-square w-full items-center justify-center bg-black/30 text-white/20"><ImageIcon className="size-6" /></span>
            )}
            <span className="relative px-1.5 py-1 text-center text-[11px] text-white/80">
              <span className="block truncate px-2">{e.name}</span>
              {"geschlecht" in e && e.geschlecht ? (
                <span className="absolute top-1 right-1.5 text-white/45" title={e.geschlecht === "w" ? "weiblich" : "männlich"}>
                  {e.geschlecht === "w" ? "♀" : "♂"}
                </span>
              ) : null}
            </span>
            {an ? <span className="absolute top-1 right-1 rounded-full bg-emerald-400 p-0.5 text-black"><Check className="size-3" /></span> : null}
            {gesperrt ? <span className="absolute top-1 left-1 rounded bg-black/70 px-1 text-[10px] text-white/70">{gesperrt}</span> : null}
          </button>
        )
      })}
    </div>
  )
}

/** Blender's viewport shading as the shared render-art balls (Runde 6): the stored values stay
    („farbe“, „solid“, „draht“), the balls say Textur, Clay, Mesh. */
const ZU_RENDER_ART: Record<GwAuswahl["ansicht"], RenderArt> = { farbe: "textur", solid: "clay", draht: "mesh" }
const VON_RENDER_ART: Record<RenderArt, GwAuswahl["ansicht"]> = { textur: "farbe", clay: "solid", mesh: "draht" }

/** What a block's sliders set, big and orange in the live picture (Hendrik 19.11.2026): `zieh` is
    the slider's name – while it is dragged its number grows and glows. */
type LiveZahl = { zieh: string; titel?: string; text: string; ton?: Ton }
type LiveZahlen = { oben?: LiveZahl; unten?: LiveZahl; ton?: Ton }

/** A big number that changes its slider softly (Hendrik 21.11.2026): the new one fades in, the old
    one – as it was last – fades out on the same spot. */
function Ueberblenden({ zahl: z, className, children }: {
  zahl: LiveZahl; className?: string; children: (z: LiveZahl) => React.ReactNode
}) {
  const [alt, setAlt] = useState<LiveZahl | null>(null)
  const zuletzt = useRef(z)
  useEffect(() => {
    if (zuletzt.current.zieh === z.zieh) return
    setAlt(zuletzt.current)
    const t = setTimeout(() => setAlt(null), 320)
    return () => clearTimeout(t)
  }, [z.zieh])
  useEffect(() => {
    zuletzt.current = z
  })
  return (
    <span className={cn("grid [&>*]:col-start-1 [&>*]:row-start-1", className)}>
      {alt && alt.zieh !== z.zieh ? (
        <span key={`weg-${alt.zieh}`} aria-hidden className="block animate-out fade-out-0 fill-mode-forwards duration-300">
          {children(alt)}
        </span>
      ) : null}
      <span key={z.zieh} className="block animate-in fade-in-0 duration-300">{children(z)}</span>
    </span>
  )
}

/** German numbers: a comma, a fixed number of places. */
const zahl = (n: number, stellen: number) => n.toFixed(stellen).replace(".", ",")

/** for useSyncExternalStore: WebGL does not come and go while the page is open */
const nieAendern = () => () => {}

/** „16 / 9“ → 1.78 (null: no shape given or unreadable) */
function seitenZahl(seiten?: string): number | null {
  const m = /^\s*([\d.]+)\s*\/\s*([\d.]+)\s*$/.exec(seiten ?? "")
  return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : null
}

function LiveBild({ vorschau, an, anderer, ansicht, setAnsicht, bereit, gross, breite = 320, hoehe = 180, zahlen, fsk18, seiten }: {
  vorschau: Vorschau; an: boolean; anderer: boolean
  ansicht: GwAuswahl["ansicht"]; setAnsicht: (a: GwAuswahl["ansicht"]) => void; bereit: boolean
  gross: (s: string) => void; breite?: number; hoehe?: number; zahlen?: LiveZahlen
  /** set („16 / 9“): the picture fills the width in this shape, at most 440 px high */
  seiten?: string
  /** the figure misses clothes for the upper body or the hips: blurred under the „18“ sticker */
  fsk18?: boolean
}) {
  const zu = useFsk18An() && !!fsk18
  const ziehen = useGwLauf((s) => s.ziehen)
  const stufe = useGwStufe()
  const dauer = useGwLauf((s) => s.dauer[stufe] ?? 8000)
  const messung = useGwLauf((s) => s.messung[stufe])
  // every number in its owner's colour: orange for the camera, turquoise for the figure
  const tonVon = (z: LiveZahl) => TOENE[z.ton ?? zahlen?.ton ?? "kamera"]
  const schatten = (aktiv: boolean, z?: LiveZahl) =>
    aktiv && z ? `0 0 16px ${tonVon(z).glanz}, 0 1px 3px rgba(0,0,0,0.9)` : "0 1px 3px rgba(0,0,0,0.9)"
  const oben = zahlen?.oben, unten = zahlen?.unten
  // Hendrik 08.12.2026: the mouse in the live picture, as in the Shot-Planer (lib/studio/gw-maus.ts) – only while
  // Live-Blender is on here; „Zurück“ brings back the camera it had when the mouse first moved it
  const kamera = useGoldenerWorkflow((s) => s.auswahl.kamera)
  // the person's place as plain values: a selector that builds a new object each time makes React draw forever
  const ort = useGoldenerWorkflow((s) => s.auswahl.ort)
  const boden = useGoldenerWorkflow((s) => s.auswahl.hoehe)
  const drehpunkt = useMemo(() => gwDrehpunkt({ ort, hoehe: boden }), [ort, boden])
  const aendern = useGoldenerWorkflow((s) => s.aendern)
  const [ausgang, setAusgang] = useState<GwKamera | null>(null)
  const { ref: mausEl, griffe: mausGriffe, zieht } = useMausSteuerung<GwKamera>({
    kamera: an && bereit ? kamera : null,
    onKamera: (k) => {
      if (!ausgang) setAusgang(kamera)
      aendern({ kamera: k })
    },
    ziehen: (k, art, dx, dy, h) => gwKameraZiehen(k, drehpunkt, art, dx, dy, h),
    zoomen: (k, d) => gwKameraZoomen(k, d, drehpunkt),
  })
  // Hendrik 08.12.2026: while the mouse is down Blender waits; the last picture follows the camera at once (moved and
  // scaled from the camera it was drawn with), the empty edge a dark checkerboard – Blender's picture after letting go
  const setze = useGwLauf((s) => s.setze)
  useEffect(() => {
    if (zieht || useGwLauf.getState().maus) setze({ maus: zieht })
  }, [zieht, setze])
  useEffect(() => () => { if (useGwLauf.getState().maus) setze({ maus: false }) }, [setze])
  const [bildSeiten, setBildSeiten] = useState(0)
  // Hendrik 08.12.2026: Speed – the figure of the Vorlage as grey clay (GLB, speed-vorschau.tsx, as in the
  // Kleiderschrank) follows the mouse at once, Blender's picture after letting go; without a room Blender puts the
  // figure at the origin unturned (blender/daz/daz_render.py), in a room at its place
  const vorlage = useGwVorlage()
  const drehung = useGoldenerWorkflow((s) => s.auswahl.drehung)
  const raumId = useGoldenerWorkflow((s) => s.auswahl.raum)
  const zimmer = useGoldenerWorkflow((s) => !!s.auswahl.zimmer)
  const raumBereit = useGwLauf((s) => !!s.bib?.raeume.find((r) => r.id === raumId)?.bereit)
  const imRaum = raumBereit && zimmer
  const webgl = useSyncExternalStore(nieAendern, webglMoeglich, () => false)
  const speedFigur = useSpeedFigur(an && bereit && webgl && vorlage?.pfad && vorlage.blend
    ? { pfad: vorlage.pfad, blend: vorlage.blend, ...(vorlage.dazPose ? { daz_pose: vorlage.dazPose } : {}) }
    : null)
  const speed = speedFigur && "glb" in speedFigur ? speedFigur : null
  const rahmenSeiten = seitenZahl(seiten) ?? breite / Math.max(1, hoehe)
  const speedKamera = useMemo(() => {
    const figur = imRaum ? { ort, drehung, hoehe: boden, raum: true } : { ort: { x: 0, y: 0 }, drehung: 0, hoehe: boden, raum: false }
    return (info: FigurInfo, bzh: number) => gwSpeedKamera(kamera, figur, info, bzh)
  }, [kamera, imRaum, ort, drehung, boden])
  const speedZeigen = !!speed && an && bereit
    && (zieht || (vorschau.kamera ? JSON.stringify(vorschau.kamera) !== JSON.stringify(kamera) : !vorschau.bild))
  const versatz = an && vorschau.bild && vorschau.kamera && bildSeiten && !speedZeigen
    ? gwVersatz(vorschau.kamera, kamera, drehpunkt, bildSeiten) : null
  // Hendrik 19.11.2026: no label – the switch in the header says it's live. Top left Blender's
  // shading circles (only while the mouse is over the picture; „Jetzt neu zeichnen“ is gone since
  // Runde 5 Punkt 8), top right the big number; while Blender draws, a grey circle in the middle
  // fills with orange – in every live picture.
  return (
    <div className={cn("flex flex-col gap-1.5", seiten ? "w-full items-center" : "shrink-0")} style={seiten ? undefined : { width: breite }}>
      <div ref={mausEl} {...(an && bereit ? mausGriffe : {})} title={an && bereit ? MAUS_TITEL : undefined}
        className={cn("group relative flex items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/50", seiten && "max-w-full",
          an && bereit && "cursor-grab touch-none select-none active:cursor-grabbing")}
        style={seiten ? { aspectRatio: seiten, maxHeight: 440, width: "100%" } : { height: hoehe }}>
        {vorschau.bild ? (
          <>
            {verschoben(versatz) ? <NochLeer /> : null}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={vorschau.bild} alt="Vorschau aus Blender" draggable={false} onClick={() => !zu && gross(vorschau.bild!)} aria-hidden={zu || undefined}
              onLoad={(e) => setBildSeiten(e.currentTarget.naturalWidth / Math.max(1, e.currentTarget.naturalHeight))}
              style={versatzStil(versatz)}
              className={cn("relative h-full w-full object-contain transition-[opacity,filter] duration-300", zu ? "blur-xl brightness-75 saturate-50" : !an && "cursor-zoom-in",
                (vorschau.laeuft || !an) && "opacity-50")} />
          </>
        ) : null}
        {speed ? (
          // stays loaded while Blender's picture is shown (back at once on the next move)
          <div className={cn("pointer-events-none absolute inset-0", !speedZeigen && "invisible", zu && "blur-xl brightness-75 saturate-50")}>
            <SpeedVorschau glb={speed.glb} info={speed.info} kamera={speedKamera} breiteZuHoehe={rahmenSeiten} className="block size-full" />
          </div>
        ) : null}
        {vorschau.bild && zu ? <Fsk18Sticker /> : null}
        {(!vorschau.bild || !an) && !vorschau.laeuft ? (
          <span className={cn("pointer-events-none absolute inset-x-6 text-center text-xs", vorschau.bild ? "rounded bg-black/70 px-2 py-1 text-white/75" : "text-white/40")}>
            {!bereit
              ? "Für die Vorschau fehlt noch die Figur (Baustein „Blender-Modell“)."
              : an
                ? "Die Vorschau aus Blender erscheint hier."
                : anderer
                  ? "Pausiert – Live-Blender läuft gerade in einem anderen Baustein."
                  : "Live aus – oben im Kopf „Live-Blender“ einschalten."}
          </span>
        ) : null}
        <Fortschritt laeuft={vorschau.laeuft} seit={vorschau.seit} dauer={dauer} messung={messung} text={vorschau.text} />
        {/* top left: how Blender shows it – the shared balls one under the other, the name beside
            them (narrow card, Runde 6) */}
        <RenderArtBaelle wert={ZU_RENDER_ART[ansicht]} onWert={(r) => setAnsicht(VON_RENDER_ART[r])}
          richtung="senkrecht"
          className="absolute top-1.5 left-1.5 rounded-lg bg-black/60 p-1 opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100" />
        {/* top right: the block's big number (focal length, turn) – in the Kamera the slider turned
            now, with its name above; a new one fades in, the old one out (Hendrik 21.11.2026) */}
        {oben ? (
          <Ueberblenden zahl={oben} className="pointer-events-none absolute top-1.5 right-2.5 justify-items-end">
            {(z) => (
              <span className="flex flex-col items-end">
                {z.titel ? (
                  <span className="text-[13px] leading-4 font-semibold text-white/85" style={{ textShadow: schatten(false) }}>{z.titel}</span>
                ) : null}
                <span className={cn("origin-top-right text-2xl leading-8 font-bold tabular-nums transition-transform duration-300 ease-out",
                  ziehen === z.zieh && "scale-[1.4]")}
                  style={{ color: tonVon(z).farbe, textShadow: schatten(ziehen === z.zieh, z) }}>
                  {z.text}
                </span>
              </span>
            )}
          </Ueberblenden>
        ) : null}
        {ausgang && an && JSON.stringify(ausgang) !== JSON.stringify(kamera) ? (
          <ZurueckKnopf className="top-auto bottom-9" title="Zurück zur Kamera vor dem Ziehen mit der Maus"
            onClick={() => { aendern({ kamera: ausgang }); setAusgang(null) }} />
        ) : null}
        {/* bottom middle: the colon is the middle – the name left of it, the orange number right */}
        {unten ? (
          <Ueberblenden zahl={unten} className="pointer-events-none absolute inset-x-0 bottom-2">
            {(z) => (
              <span className="grid w-full grid-cols-[1fr_auto_1fr] items-baseline gap-1">
                <span className="text-right text-sm font-semibold text-white/85" style={{ textShadow: schatten(false) }}>{z.titel}</span>
                <span className="text-sm font-semibold text-white/85" style={{ textShadow: schatten(false) }}>:</span>
                <span className={cn("origin-left justify-self-start text-xl font-bold tabular-nums transition-transform duration-300 ease-out",
                  ziehen === z.zieh && "scale-[1.4]")}
                  style={{ color: tonVon(z).farbe, textShadow: schatten(ziehen === z.zieh, z) }}>
                  {z.text}
                </span>
              </span>
            )}
          </Ueberblenden>
        ) : null}
      </div>
      {!vorschau.laeuft && vorschau.text && vorschau.text !== "Fertig." ? <p className="text-[11px] text-amber-200/80">{vorschau.text}</p> : null}
    </div>
  )
}

/** While Blender draws: a grey circle that fills with orange, smoothly (Hendrik 19.11.2026). Since
    Runde 5 Punkt 9 it fills the way Blender really gets on, not by a clock that is full after the
    first sample: first the loading (as long as it took last time), then sample by sample – between
    two samples it moves on by the time one took, and it never runs back or past the next sample.
    It is full only when the picture is there. Under it Blender's samples, „7 von 16“ (Hendrik
    21.11.2026) – from the text of the job (blender/daz/daz_auftrag.py: „… Sample 7 von 16“). */
function Fortschritt({ laeuft, seit, dauer, messung, text }: {
  laeuft: boolean; seit?: number; dauer: number; messung?: Messung; text?: string
}) {
  const samples = laeuft ? /(\d+) von (\d+)/.exec(text ?? "") : null
  const n = samples ? Number(samples[1]) : 0
  const gesamt = samples ? Math.max(1, Number(samples[2])) : 0
  // the filled part, with the picture it belongs to (a new picture starts empty, not full)
  const [p, setP] = useState<{ seit?: number; wert: number }>({ wert: 0 })
  // when the shown sample began and when the first one came (both outside React, read in the frame loop)
  const takt = useRef({ n: 0, ab: 0, erste: 0, p: 0, zuletzt: 0 })
  useEffect(() => {
    // a new picture: from the start
    takt.current = { n: 0, ab: 0, erste: 0, p: 0, zuletzt: 0 }
  }, [seit])
  useEffect(() => {
    if (!n || n === takt.current.n) return
    const jetzt = Date.now()
    takt.current = { ...takt.current, n, ab: jetzt, erste: takt.current.erste || jetzt }
  }, [n])
  useEffect(() => {
    if (!laeuft) return
    let raf = 0
    const tick = () => {
      const jetzt = Date.now()
      const t = takt.current
      const start = seit ?? jetzt
      // loading's share of the whole: from last time, else half
      const lade = messung?.lade ?? dauer * 0.5
      const probe = messung?.probe ?? Math.max(100, (dauer - lade) / Math.max(1, gesamt || 8))
      const anteil = gesamt ? Math.min(0.8, Math.max(0.1, lade / (lade + probe * gesamt))) : Math.min(0.8, Math.max(0.1, lade / dauer))
      let ziel: number
      if (!t.n || !gesamt) {
        // loading: towards its share, slower and slower – never past it before the first sample
        ziel = anteil * 0.95 * (1 - Math.exp((-2.2 * (jetzt - start)) / Math.max(500, lade)))
      } else {
        // sample n of N is being drawn: between n−1 and n, by the time one sample takes
        const takte = t.n > 1 && t.erste ? (t.ab - t.erste) / (t.n - 1) : probe
        const innen = Math.min(0.9, (jetzt - t.ab) / Math.max(50, takte))
        const vor = (t.n - 1 + innen) / gesamt
        ziel = anteil + (1 - anteil) * 0.97 * Math.min(1, vor)
      }
      // smooth and only forwards
      const dt = t.zuletzt ? Math.min(100, jetzt - t.zuletzt) : 16
      t.zuletzt = jetzt
      t.p = Math.max(t.p, t.p + (ziel - t.p) * Math.min(1, dt / 220))
      setP({ seit, wert: t.p })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [laeuft, seit, dauer, messung, gesamt])
  const wert = laeuft ? (p.seit === seit ? p.wert : 0) : 1
  const R = 20, U = 2 * Math.PI * R
  return (
    <div title={laeuft ? text : undefined} aria-hidden={!laeuft}
      className={cn("pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 transition-opacity",
        laeuft ? "opacity-100 duration-200" : "opacity-0 delay-200 duration-500")}>
      <svg viewBox="0 0 52 52" className="size-14 -rotate-90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]">
        <circle cx="26" cy="26" r={R + 4} fill="rgba(0,0,0,0.45)" />
        <circle cx="26" cy="26" r={R} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="4" />
        <circle cx="26" cy="26" r={R} fill="none" stroke={ORANGE} strokeWidth="4" strokeLinecap="round"
          strokeDasharray={U} strokeDashoffset={U * (1 - wert)}
          style={{ transition: laeuft ? "none" : "stroke-dashoffset 250ms ease-out" }} />
      </svg>
      {samples ? (
        <span className="absolute top-full left-1/2 mt-1 -translate-x-1/2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-[#f0a050] tabular-nums">
          {samples[1]} von {samples[2]}
        </span>
      ) : null}
    </div>
  )
}

// ------------------------------------------------------------------ maps

const KARTE = 288

/** The furniture of a room as rectangles – no ceilings, floors or whole walls. */
function moebelVon(raum: GwRaum, zimmer: GwZimmer) {
  const flaeche = (zimmer.x[1] - zimmer.x[0]) * (zimmer.y[1] - zimmer.y[0])
  return (raum.moebel ?? []).filter((m) => {
    const [[x0, y0, z0], [x1, y1]] = m.umriss
    if (m.zimmer !== zimmer.name || z0 > 1.6) return false
    return (x1 - x0) * (y1 - y0) < flaeche * 0.35
  })
}

function Grundriss({ raum, gewaehlt, waehle }: { raum: GwRaum; gewaehlt: string | null; waehle: (z: GwZimmer) => void }) {
  const zs = raum.zimmer ?? []
  const x0 = Math.min(...zs.map((z) => z.x[0])), x1 = Math.max(...zs.map((z) => z.x[1]))
  const y0 = Math.min(...zs.map((z) => z.y[0])), y1 = Math.max(...zs.map((z) => z.y[1]))
  const s = 300 / (x1 - x0)
  return (
    <svg width={300} height={(y1 - y0) * s} className="rounded-xl border border-white/10 bg-black/30">
      {zs.map((z) => {
        const an = z.name === gewaehlt
        return (
          <g key={z.name} onClick={() => waehle(z)} className="cursor-pointer">
            <rect x={(z.x[0] - x0) * s} y={(y1 - z.y[1]) * s} width={(z.x[1] - z.x[0]) * s} height={(z.y[1] - z.y[0]) * s}
              fill={an ? "rgba(52,211,153,0.22)" : z.art === "innen" ? "rgba(255,255,255,0.07)" : "rgba(120,160,120,0.08)"}
              stroke={an ? "#34d399" : "rgba(255,255,255,0.25)"} strokeWidth={an ? 2 : 1} />
            <text x={((z.x[0] + z.x[1]) / 2 - x0) * s} y={(y1 - (z.y[0] + z.y[1]) / 2) * s} textAnchor="middle" dominantBaseline="middle"
              fontSize={10} fill={an ? "#a7f3d0" : "rgba(255,255,255,0.55)"}>{z.name}</text>
          </g>
        )
      })}
    </svg>
  )
}

/** The room from above; one point can be dragged (camera or person), the other one is shown. */
/** The plan's size in pixels: the longer side KARTE. */
function karteGroesse(zimmer: GwZimmer): [number, number] {
  const b = zimmer.x[1] - zimmer.x[0], h = zimmer.y[1] - zimmer.y[0]
  const s = KARTE / Math.max(b, h)
  return [b * s, h * s]
}

function Karte({ raum, zimmer, a, zieh, setze, beide }: {
  raum: GwRaum; zimmer: GwZimmer; a: GwAuswahl; zieh: "kamera" | "person" | "beide"; setze: (x: number, y: number) => void
  /** zieh "beide" (Kamera and Position in one, Hendrik 21.11.2026): `fokus` is the one chosen with
      „Kamera | Person“ – the mouse drags it anywhere on the plan; big and glowing, the other small */
  beide?: { fokus: Ton; greife: (wer: Ton) => void; kamera: (x: number, y: number) => void; person: (x: number, y: number) => void }
}) {
  const b = zimmer.x[1] - zimmer.x[0], h = zimmer.y[1] - zimmer.y[0]
  const s = KARTE / Math.max(b, h)
  const px = (x: number) => (x - zimmer.x[0]) * s
  const py = (y: number) => (zimmer.y[1] - y) * s
  const svg = useRef<SVGSVGElement>(null)
  const gefasst = useRef<Ton>("kamera")
  const bewege = (e: React.PointerEvent) => {
    if (!(e.buttons & 1)) return
    const r = svg.current!.getBoundingClientRect()
    const x = zimmer.x[0] + (e.clientX - r.left) / s
    const y = zimmer.y[1] - (e.clientY - r.top) / s
    // never outside the room: 15 cm away from the walls
    const nx = runde(klemme(x, zimmer.x[0] + 0.15, zimmer.x[1] - 0.15)), ny = runde(klemme(y, zimmer.y[0] + 0.15, zimmer.y[1] - 0.15))
    if (beide) beide[gefasst.current](nx, ny)
    else setze(nx, ny)
  }
  const fasse = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    if (beide) {
      // the switch under the plan says who moves (Hendrik 22.11.2026, Runde 4) – no guessing by
      // which dot is nearer
      gefasst.current = beide.fokus
      beide.greife(gefasst.current)
    }
    bewege(e)
  }
  const blick = blickVon(a)
  const halb = (Math.atan(18 / a.kamera.brennweite) * 180) / Math.PI
  const strahl = (grad: number, len: number) => {
    const w = (grad * Math.PI) / 180
    return `${px(a.kamera.x) + Math.sin(w) * len},${py(a.kamera.y) - Math.cos(w) * len}`
  }
  const kamera = beide ? beide.fokus === "kamera" : zieh === "kamera"
  // the person's field of view: 14° to each side, about 1.6 m long (at least 44 px) – a soft
  // finder that fades out towards its open end (Hendrik 20.11.2026)
  const nase = (a.drehung * Math.PI) / 180
  const nasenLaenge = Math.max(44, 1.6 * s)
  const nasenFeld = (seite: number) => {
    const w = nase + (seite * 14 * Math.PI) / 180
    return `${px(a.ort.x) + Math.sin(w) * nasenLaenge},${py(a.ort.y) + Math.cos(w) * nasenLaenge}`
  }
  const sucher = `gw-sucher-${zieh}`
  const zone = schaerfe(a)
  const clip = `gw-sicht-${zieh}`
  // a circle round the camera as a path (for the blurred area: everything outside the sharp ring)
  const ring = (r: number) =>
    `M ${px(a.kamera.x) + r} ${py(a.kamera.y)} A ${r} ${r} 0 1 0 ${px(a.kamera.x) - r} ${py(a.kamera.y)} A ${r} ${r} 0 1 0 ${px(a.kamera.x) + r} ${py(a.kamera.y)} Z`
  return (
    <svg ref={svg} width={b * s} height={h * s} onPointerDown={fasse} onPointerMove={bewege}
      className="touch-none cursor-crosshair rounded-xl border border-white/15 bg-black/40 select-none">
      {moebelVon(raum, zimmer).map((m) => (
        <rect key={m.name} x={px(m.umriss[0][0])} y={py(m.umriss[1][1])} width={(m.umriss[1][0] - m.umriss[0][0]) * s} height={(m.umriss[1][1] - m.umriss[0][1]) * s}
          fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.16)" strokeWidth={0.6}><title>{m.name.replace("zen4", "")}</title></rect>
      ))}
      <defs>
        <radialGradient id={sucher} gradientUnits="userSpaceOnUse" cx={px(a.ort.x)} cy={py(a.ort.y)} r={nasenLaenge}>
          <stop offset="0" stopColor={TUERKIS} stopOpacity={kamera ? 0.4 : 0.6} />
          <stop offset="0.45" stopColor={TUERKIS} stopOpacity={kamera ? 0.22 : 0.32} />
          <stop offset="1" stopColor={TUERKIS} stopOpacity={0} />
        </radialGradient>
      </defs>
      {/* what the camera sees – orange like its dot where the camera is set, grey in the background
          where the person is placed (Hendrik 20.11.2026) */}
      <polygon points={`${px(a.kamera.x)},${py(a.kamera.y)} ${strahl(blick - halb, 400)} ${strahl(blick + halb, 400)}`}
        fill={kamera ? "rgba(232,125,13,0.10)" : "rgba(255,255,255,0.04)"} stroke={kamera ? "rgba(232,125,13,0.4)" : "rgba(255,255,255,0.14)"} strokeWidth={0.8} />
      {zone && kamera ? (
        // depth of field: red where it is blurred – before and behind the sharp band – and a red line where it is sharpest
        <g clipPath={`url(#${clip})`}>
          <clipPath id={clip}>
            <polygon points={`${px(a.kamera.x)},${py(a.kamera.y)} ${strahl(blick - halb, 400)} ${strahl(blick + halb, 400)}`} />
          </clipPath>
          <path fillRule="evenodd" fill="rgba(239,68,68,0.22)"
            d={zone.boden.fern === Infinity
              // sharp up to the horizon: only the part right in front of the camera is blurred
              ? ring(zone.boden.nah * s)
              : `M ${px(a.kamera.x) - 2000} ${py(a.kamera.y) - 2000} h 4000 v 4000 h -4000 Z ${ring(zone.boden.nah * s)} ${ring(Math.min(zone.boden.fern * s, 1900))}`} />
          <circle cx={px(a.kamera.x)} cy={py(a.kamera.y)} r={zone.boden.s * s} fill="none" stroke="#ef4444" strokeWidth={1.6} />
        </g>
      ) : null}
      {/* where the person looks: a narrow field, strong at her and fading out softly at its open
          end, without hard edges – easy to aim */}
      <path d={`M ${px(a.ort.x)} ${py(a.ort.y)} L ${nasenFeld(-1)} A ${nasenLaenge} ${nasenLaenge} 0 0 0 ${nasenFeld(1)} Z`}
        fill={`url(#${sucher})`} />
      {/* with both dots on one plan the one moved last glows softly (Hendrik 21.11.2026) */}
      {beide ? (
        <circle cx={px(kamera ? a.kamera.x : a.ort.x)} cy={py(kamera ? a.kamera.y : a.ort.y)} r={kamera ? 17 : 16}
          fill={kamera ? "rgba(232,125,13,0.22)" : "rgba(52,211,153,0.22)"} className="transition-all duration-300" />
      ) : null}
      <circle cx={px(a.ort.x)} cy={py(a.ort.y)} r={kamera ? 6 : beide ? 10 : 9} fill={TUERKIS} stroke="#000"
        strokeWidth={!kamera && beide ? 1.5 : 1} className="transition-[r] duration-300" />
      {/* the camera: big where it is set, a small dot where the person is placed – always orange */}
      <circle cx={px(a.kamera.x)} cy={py(a.kamera.y)} r={kamera ? 10 : 5} fill={ORANGE} stroke="#000" strokeWidth={kamera ? 1.5 : 1}
        className="transition-[r] duration-300" />
    </svg>
  )
}

/** The usual f-numbers, from very blurred (f/1.4) to almost everything sharp (f/22). */
const BLENDEN = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22]

/** The f-number as written on the lens: „2,8“. */
const blendeVon = (wert: number) =>
  String(BLENDEN[Math.max(0, BLENDEN.findIndex((b) => b >= wert - 0.01))]).replace(".", ",")

function BlendeRegler({ wert, setze, gross }: { wert: number; setze: (n: number) => void; gross?: boolean }) {
  const i = Math.max(0, BLENDEN.findIndex((b) => b >= wert - 0.01))
  return (
    <label className={cn("flex w-full flex-col", gross ? "gap-1.5 text-[14px] text-white/75" : "gap-0.5 text-xs text-white/60")}>
      <span className="flex items-baseline justify-between">
        Blende
        <span className={cn("tabular-nums", gross ? "text-[15px] font-bold" : "text-white/85")} style={gross ? { color: ORANGE } : undefined}>
          f/{blendeVon(wert)}
        </span>
      </span>
      <input type="range" min={0} max={BLENDEN.length - 1} step={1} value={i}
        onChange={(e) => {
          beruehrt("blende", "kamera")
          setze(BLENDEN[Number(e.target.value)])
        }}
        onPointerDown={() => greife("blende", "kamera")}
        className={gross ? "h-2 cursor-pointer" : "h-1"} style={{ accentColor: ORANGE }} />
      <span className={cn("flex justify-between text-white/40", gross ? "text-[12px]" : "text-[10px]")}><span>unscharf</span><span>alles scharf</span></span>
    </label>
  )
}

/** Depth of field as Blender computes it: sharp on the eyes, acceptably sharp from `nah` to `fern`
    (metres from the camera, fern = Infinity: up to the horizon). Full-frame sensor (36 mm), circle
    of confusion 0.03 mm. `boden`: the same distances along the floor, for the map. Null: off. */
function schaerfe(a: GwAuswahl) {
  if (a.kamera.blende === null) return null
  const augenHoehe = a.hoehe + 1.55
  const waage = Math.hypot(a.ort.x - a.kamera.x, a.ort.y - a.kamera.y)
  const s = Math.hypot(waage, augenHoehe - a.kamera.z)
  const f = a.kamera.brennweite / 1000
  const H = (f * f) / (a.kamera.blende * 0.00003) + f
  const nah = (s * (H - f)) / (H + s - 2 * f)
  const fern = s < H ? (s * (H - f)) / (H - s) : Infinity
  const mal = s > 0 ? waage / s : 1
  return { s, nah, fern, boden: { s: waage, nah: nah * mal, fern: fern * mal } }
}

function SchaerfeText({ a }: { a: GwAuswahl }) {
  const z = schaerfe(a)
  if (!z) return null
  const m = (n: number) => `${n.toFixed(1).replace(".", ",")} m`
  return (
    <p className="text-center text-xs text-red-300/90">
      Scharf auf die Augen ({m(z.s)}) – scharf wirkt es von {m(z.nah)} bis {z.fern === Infinity ? "zum Horizont" : m(z.fern)}.
      Rot auf der Karte: unscharf.
    </p>
  )
}

/** Where the camera looks, in degrees (0 = up on the map, clockwise). */
function blickVon(a: GwAuswahl) {
  if (!a.kamera.aufPerson) return a.kamera.blick
  return (Math.atan2(a.ort.x - a.kamera.x, a.ort.y - a.kamera.y) * 180) / Math.PI
}

const klemme = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const runde = (n: number) => Math.round(n * 100) / 100

/** The lamps of the chosen room first, those in the camera's view marked. */
function lampenVon(raum: GwRaum, zimmer: GwZimmer | undefined, a: GwAuswahl) {
  const blick = blickVon(a)
  const halb = (Math.atan(18 / a.kamera.brennweite) * 180) / Math.PI + 8
  return (raum.lampen ?? [])
    .map((name) => {
      const m = raum.moebel?.find((x) => x.name === name)
      const mx = m ? (m.umriss[0][0] + m.umriss[1][0]) / 2 : 0
      const my = m ? (m.umriss[0][1] + m.umriss[1][1]) / 2 : 0
      let d = (Math.atan2(mx - a.kamera.x, my - a.kamera.y) * 180) / Math.PI - blick
      d = ((d + 540) % 360) - 180
      return {
        name,
        titel: name.replace(/^zen4/, "").replace(/(\d+)/, " $1").replace("BedsideLamp", "Nachttischlampe").replace("Downlights", "Deckenstrahler").replace("Spotlight", "Strahler").replace("Lamp", "Lampe").replace("DecorPanel", "Wandbild").replace("Backlight", "-Licht").replace("Wall", "Wandlicht"),
        hier: !zimmer || m?.zimmer === zimmer.name,
        imBild: !!m && !!zimmer && m.zimmer === zimmer.name && Math.abs(d) < halb,
      }
    })
    .sort((x, y) => Number(y.imBild) - Number(x.imBild) || Number(y.hier) - Number(x.hier))
}

/** Position: the room from above, like the Kamera's plan – the camera small and orange, what it
    sees grey in the background (Hendrik 20.11.2026, no more slanted room) –, the live picture just
    as big beside it. The person always stands on the floor – only where, how turned and how high. */
function PositionTeil({ raum, zimmer, a, aendern, block }: {
  raum: GwRaum; zimmer: GwZimmer; a: GwAuswahl; aendern: (t: Partial<GwAuswahl>) => void; block: FlowBlock
}) {
  const [w, h] = karteGroesse(zimmer)
  // like the Kamera: two halves – left the room with where the person stands, right the live
  // picture with how she is turned and lifted (Hendrik 19.11.2026)
  return (
    <div className="grid grid-cols-2 justify-items-center gap-x-3">
      <div className="flex flex-col items-center gap-2" style={{ width: Math.max(w, KARTE) }}>
        <MitZuruecksetzen titel="Position auf Standard"
          onClick={() => aendern({ ...gwZimmerStart(zimmer), kamera: a.kamera, augenkontakt: false })}>
          <Karte raum={raum} zimmer={zimmer} a={a} zieh="person" setze={(x, y) => aendern({ ort: { x, y } })} />
        </MitZuruecksetzen>
        <p className="text-center text-xs text-white/45">Den türkisen Punkt ziehen: Dort steht oder sitzt die Person – immer auf dem Boden. Der türkise Fächer zeigt, wohin sie schaut, der orange Punkt ist die Kamera.</p>
        <GrossSchalter ton="person" an={a.augenkontakt} icon={Eye} titel="Augenkontakt"
          text={a.augenkontakt ? "Sie schaut in die Kamera." : "Sie schaut geradeaus."}
          onClick={() => aendern({ augenkontakt: !a.augenkontakt })} />
      </div>
      <div className="flex flex-col items-center gap-2" style={{ width: Math.max(w, KARTE) }}>
        <GwLive block={block} breite={Math.max(w, KARTE)} hoehe={h} zahlen={{
          oben: { zieh: "drehung", text: `${Math.round(a.drehung)}°` },
          unten: { zieh: "anheben", titel: "Anheben", text: `${zahl(a.hoehe, 2)} m` },
          ton: "person",
        }} />
        <Regler ton="person" titel="Drehen" wert={a.drehung} min={0} max={360} schritt={5} einheit="°" zieh="drehung" setze={(drehung) => aendern({ drehung })} />
        <Regler ton="person" titel="Anheben (z. B. aufs Bett)" wert={a.hoehe} min={0} max={1.5} schritt={0.01} einheit=" m" zieh="anheben" setze={(hoehe) => aendern({ hoehe })} />
        <Knopf className={cn("self-center", TOENE.person.knopf)} onClick={() => aendern({ drehung: Math.round(((Math.atan2(a.kamera.x - a.ort.x, -(a.kamera.y - a.ort.y)) * 180) / Math.PI + 360) % 360) })}>
          <Camera className="size-3.5" /> Zur Kamera drehen
        </Knopf>
      </div>
    </div>
  )
}
