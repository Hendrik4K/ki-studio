"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Camera,
  Check,
  Eye,
  FolderOpen,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  Square,
  Undo2,
  Wand2,
  X,
} from "lucide-react"
import { create } from "zustand"

import type { GenerationPlane } from "@/generation/catalog"
import { getModel } from "@/generation/catalog"
import { useBlenderVorlagen } from "@/lib/studio/blender-vorlagen"
import type { BlenderVorlage } from "@/lib/studio/blender-vorlagen"
import { useFashionFlows } from "@/lib/studio/fashion-flow"
import { useLiveAn, useLiveVorschau } from "@/lib/studio/live-vorschau"
import { Slider } from "@/components/ui/slider"
import type { FlowBlock } from "@/lib/studio/fashion-flow"
import {
  GW_FORMATE,
  GW_LICHT_STANDARD,
  GW_LICHTVORLAGEN,
  GW_STANDARD,
  gwFigurAuftrag,
  gwStandardFarben,
  gwTestmotiv,
  gwZimmerStart,
  useGoldenerWorkflow,
  type GwAuswahl,
  type GwBibliothek,
  type GwEintrag,
  type GwRaum,
  type GwVariante,
  type GwZimmer,
} from "@/lib/studio/goldener-workflow"
import type { RunRecord } from "@/lib/studio/history"
import { cn } from "@/lib/utils"

/**
 * The "Goldener Workflow" as blocks on the canvas (Hendrik 19.11.2026): Blender-Modell (a Vorlage of
 * „Blender-Modelle“ – the dressed DAZ figure with its pose) → Raum → Kamera → Position →
 * Beleuchtung → Render. The choice is one scene (lib/studio/goldener-workflow, kept in this browser); every block
 * shows and changes its part of it. The blocks' shared things – the DAZ library, the live picture
 * from Blender, the render – live in useGwLauf; GwAnbindung (next to the canvas) keeps them going.
 */
type Props = {
  records: RunRecord[]
  submit: (plane: GenerationPlane) => Promise<RunRecord | null>
}

const API = "/api/goldener-workflow"
const GOLD = "#d6a84b"
/** Blender's orange (as in „Blender-Modelle“): what Blender shows and the settings it takes */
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

type Vorschau = { bild?: string; text?: string; laeuft: boolean }

/** What the blocks share and what is not kept: the library, the live picture, a render running. */
type GwLauf = Props & {
  bib: GwBibliothek | null
  fehler: string
  vorschau: Vorschau
  /** the slider being dragged right now (its number grows in the live picture) */
  ziehen: string | null
  lauft: { text: string } | null
  gross: string | null
  ordnerOffen: boolean
  setze: (teil: Partial<GwLauf>) => void
}

const useGwLauf = create<GwLauf>()((set) => ({
  records: [],
  submit: async () => null,
  bib: null,
  fehler: "",
  vorschau: { laeuft: false },
  ziehen: null,
  lauft: null,
  gross: null,
  ordnerOffen: false,
  setze: (teil) => set(teil),
}))

/** counters outside React: a newer preview makes an older one give up; a render holds the previews */
const lauf = { vorschau: 0, rendert: false, halt: false }

/** The blocks with Live-Blender in their header (Hendrik 19.11.2026). */
export const GW_LIVE_BAUSTEINE: string[] = ["gwkamera", "gwposition", "gwlicht"]

/** The quality steps of the live picture: its long side and Cycles' samples – „Fein“ costs clearly
    more on the CPU. 640 px (the green dot) is what the preview always had. */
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
function useGwVorlage(): BlenderVorlage | undefined {
  const vorlageId = useFashionFlows((s) => gwModellBlock(s.flows[GW_FLOW])?.modell?.vorlage)
  const blockPose = useFashionFlows((s) => gwModellBlock(s.flows[GW_FLOW])?.modell?.dazPose)
  const v = useBlenderVorlagen((s) => s.vorlagen.find((v) => v.id === vorlageId))
  return useMemo(
    () => (v && blockPose && blockPose !== v.dazPose ? { ...v, dazPose: blockPose } : v),
    [v, blockPose]
  )
}

/** What the scripts need: the Vorlage's figure (DAZ figure, clothes, hair), the pose of the
    Blender-Modell block (see useGwVorlage), the room's file and, when the light is switched off, the
    start values of the light. HD only for the render, the preview stays quick. */
function auftragVon(
  a: GwAuswahl,
  v: BlenderVorlage,
  bib: GwBibliothek,
  art: "vorschau" | "render"
) {
  const raum = bib.raeume.find((r) => r.id === a.raum)
  const hd = bib.figuren.find((f) => f.id === v.daz?.figur)?.hd
  return {
    ...gwFigurAuftrag(v.daz!, gwStandardFarben(bib)),
    hd: art === "render" && v.daz?.hd && hd ? hd : "",
    pose: v.dazPose ?? null,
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
    return "Der Goldene Workflow braucht eine DAZ-Figur – unter „Blender-Modelle“ eine Vorlage von Eight oder einer anderen DAZ-Figur wählen."
  if (!v.daz.kleidung.length) return "Die Vorlage hat keine Kleidung – unter „Blender-Modelle“ anziehen."
  return null
}

/** A rough picture from Blender – a newer one makes an older one give up. */
async function zeichne(v: BlenderVorlage | undefined) {
  const { bib, setze } = useGwLauf.getState()
  if (!bib || !v || fehltNoch(v) || lauf.rendert) return
  const meiner = ++lauf.vorschau
  const vorher = useGwLauf.getState().vorschau
  setze({ vorschau: { ...vorher, laeuft: true, text: "Blender startet …" } })
  const weiter = (teil: Partial<Vorschau>) =>
    setze({ vorschau: { ...useGwLauf.getState().vorschau, ...teil } })
  try {
    const { auftrag } = await ruf<{ auftrag: string }>({
      aktion: "render",
      art: "vorschau",
      auswahl: auftragVon(useGoldenerWorkflow.getState().auswahl, v, bib, "vorschau"),
    })
    for (;;) {
      await new Promise((r) => setTimeout(r, 450))
      if (meiner !== lauf.vorschau) return
      const s = (await fetch(`${API}?auftrag=${auftrag}`).then((r) => r.json())) as Stand
      if (meiner !== lauf.vorschau) return
      if (s.stand === "fertig" && s.bild) return setze({ vorschau: { bild: s.bild, laeuft: false } })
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
export function GwAnbindung({ records, submit }: Props) {
  const { setze, gross, ordnerOffen, bib } = useGwLauf()
  const v = useGwVorlage()
  // the one live block of this workflow (only one at a time – lib/studio/live-vorschau)
  const live = useLiveVorschau((s) => (s.an?.flow === GW_FLOW ? s.an.block : null))
  const stufe = useGwStufe()
  useEffect(() => setze({ records, submit }), [records, submit, setze])
  useEffect(() => {
    if (!useGwLauf.getState().bib) bibLaden()
    if (!useBlenderVorlagen.getState().geladen) void useBlenderVorlagen.getState().laden()
    // leaving the workflow switches its live preview off – the settings stay
    return () => useLiveVorschau.getState().ausschalten(GW_FLOW)
  }, [])
  const a = useGoldenerWorkflow((s) => s.auswahl)
  const kern = JSON.stringify([
    v?.daz, v?.dazPose, a.raum, a.zimmer, a.kamera, a.ort, a.drehung, a.hoehe, a.augenkontakt,
    a.ansicht, a.lichtAn, a.licht, stufe,
  ])
  useEffect(() => {
    if (!live || !bib || lauf.rendert || fehltNoch(v)) return
    const t = setTimeout(() => void zeichne(v), 700)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per change of the scene
  }, [kern, live, bib])
  return (
    <>
      {ordnerOffen && bib ? (
        <OrdnerDialog
          ordner={bib.ordner}
          zu={() => setze({ ordnerOffen: false })}
          fertig={(neu) => setze({ bib: neu, ordnerOffen: false })}
        />
      ) : null}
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
      return <GwRender bib={bib} />
    default:
      return null
  }
}

/** The live picture of Kamera, Position and Beleuchtung – one picture, drawn for the block whose
    Live-Blender is on; the others show it paused. `zahlen`: what the block's sliders set, big in
    the picture (orange). */
function GwLive({ block, breite, hoehe, zahlen }: {
  block: FlowBlock; breite?: number; hoehe?: number; zahlen?: LiveZahlen
}) {
  const { vorschau, setze } = useGwLauf()
  const ansicht = useGoldenerWorkflow((s) => s.auswahl.ansicht)
  const aendern = useGoldenerWorkflow((s) => s.aendern)
  const v = useGwVorlage()
  const an = useLiveAn(GW_FLOW, block.id)
  const anderer = useLiveVorschau((s) => s.an?.flow === GW_FLOW && s.an.block !== block.id)
  return (
    <LiveBild vorschau={vorschau} an={an} anderer={anderer} ansicht={ansicht}
      setAnsicht={(ansicht) => aendern({ ansicht })} zeichne={() => void zeichne(v)} bereit={!fehltNoch(v)}
      gross={(gross) => setze({ gross })} breite={breite} hoehe={hoehe} zahlen={zahlen} />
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
  const n = LIVE_STUFEN.length
  // the slider's thumb (12 px) stays inside the track: its middle runs from 6 px to the width − 6 px
  const lage = (i: number) => `calc(6px + (100% - 12px) * ${i / (n - 1)})`
  return (
    // the header moves the block: the switch and the slider only switch and slide
    <div className="relative z-10 flex items-center gap-x-4" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" role="switch" aria-checked={an}
        onClick={() => (an ? live().ausschalten(GW_FLOW) : live().einschalten(GW_FLOW, block.id))}
        title="Live-Blender: Blender zeichnet die Szene nach jeder Änderung neu – immer nur in einem Baustein, die anderen pausieren"
        className="flex items-center gap-2.5">
        <span aria-hidden className={cn("relative h-6 w-11 shrink-0 rounded-full border transition-colors",
          an ? "border-[#e87d0d] bg-[#e87d0d] shadow-[0_0_12px_rgba(232,125,13,0.5)]" : "border-white/20 bg-white/[0.06]")}>
          <span className={cn("absolute top-0.5 size-[18px] rounded-full bg-white shadow transition-[left]", an ? "left-[22px]" : "left-0.5")} />
        </span>
        <span className={cn("text-[14px] font-bold transition-colors", an ? "text-[#f0a050]" : "text-white/55")}>Live-Blender</span>
        {an && (laeuft || hatBild) ? (
          <span aria-label={laeuft ? "Blender zeichnet" : "Bild ist aktuell"}
            title={laeuft ? "Blender zeichnet gerade …" : "Das Bild zeigt den aktuellen Stand"}
            className={cn("size-2.5 rounded-full", laeuft ? "animate-pulse bg-[#f0a050]" : "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]")} />
        ) : null}
      </button>
      <div className={cn("flex items-center gap-2 transition-opacity duration-300", an ? "opacity-100" : "pointer-events-none opacity-0")} aria-hidden={!an}
        title="Qualität der Live-Ansicht: links klein und schnell, rechts groß, ganz rechts „Fein“ (deutlich langsamer). Der grüne Punkt: wie bisher, 640 px.">
        <span className="text-[12px] font-bold text-white/55">Qual.</span>
        <div className="relative w-32">
          <Slider aria-label="Qualität der Live-Ansicht" min={0} max={n - 1} step={1} value={[stufe]}
            onValueChange={(next) => setStufe(Array.isArray(next) ? next[0] : next)}
            className="cursor-pointer [&_[data-slot=slider-range]]:bg-[#e87d0d] [&_[data-slot=slider-thumb]]:border-[#e87d0d] [&_[data-slot=slider-track]]:bg-white/15 [&>div]:py-3" />
          <button type="button" onClick={() => setStufe(LIVE_EMPFOHLEN)} aria-label="Empfohlene Qualität wählen"
            title={`Empfohlen: ${LIVE_STUFEN[LIVE_EMPFOHLEN].kurz}`}
            className="absolute bottom-0 size-2 -translate-x-1/2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)] transition-transform hover:scale-150"
            style={{ left: lage(LIVE_EMPFOHLEN) }} />
        </div>
        <span className="w-12 text-[12px] font-bold text-white tabular-nums">{LIVE_STUFEN[stufe].kurz}</span>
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
        waehle={(id) => aendern(a.raum === id ? { raum: null, zimmer: null } : { raum: id, zimmer: null })} />
      {!raum ? <p className="text-xs text-white/45">Ohne Raum steht die Figur im Fotostudio.</p> : null}
      {raum && !raum.bereit ? (
        <p className="text-xs text-amber-300/80">Dieser Raum ist noch nicht für Blender vorbereitet.</p>
      ) : null}
      {raum?.zimmer?.length ? (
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
  if (!raum || !zimmer) return ohneZimmer
  const [w, h] = karteGroesse(zimmer)
  // the plan from above on the left, the live picture just as big beside it – the settings under
  // both, over the whole width (Hendrik 19.11.2026)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <Karte raum={raum} zimmer={zimmer} a={a} zieh="kamera" setze={(x, y) => aendern({ kamera: { ...a.kamera, x, y } })} />
        <GwLive block={block} breite={w} hoehe={h} zahlen={{
          oben: { zieh: "brennweite", text: `${Math.round(a.kamera.brennweite)} mm` },
          unten: { zieh: "kamerahoehe", titel: "Höhe", text: `${zahl(a.kamera.z, 2)} m` },
        }} />
      </div>
      <p className="text-xs text-white/45">Den goldenen Punkt ziehen: Dort steht die Kamera. Der grüne Punkt ist die Person.</p>
      <SchaerfeText a={a} />
      <div className="grid grid-cols-2 gap-x-5 gap-y-2">
        <Regler titel="Brennweite" wert={a.kamera.brennweite} min={16} max={105} schritt={1} einheit=" mm" zieh="brennweite"
          setze={(brennweite) => aendern({ kamera: { ...a.kamera, brennweite } })} />
        <Regler titel="Höhe" wert={a.kamera.z} min={0.2} max={2.4} schritt={0.05} einheit=" m" zieh="kamerahoehe"
          setze={(z) => aendern({ kamera: { ...a.kamera, z } })} />
        <Schalter an={a.kamera.aufPerson} onClick={() => aendern({ kamera: { ...a.kamera, aufPerson: !a.kamera.aufPerson } })}>
          Kamera schaut zur Person
        </Schalter>
        <Schalter an={a.kamera.blende !== null}
          onClick={() => aendern({ kamera: { ...a.kamera, blende: a.kamera.blende === null ? 2.8 : null } })}>
          Schärfentiefe wie ein Foto
        </Schalter>
        {a.kamera.aufPerson ? null : (
          <>
            <Regler titel="Drehen" wert={a.kamera.blick} min={-180} max={180} schritt={1} einheit="°"
              setze={(blick) => aendern({ kamera: { ...a.kamera, blick } })} />
            <Regler titel="Neigen" wert={a.kamera.neigung} min={-45} max={45} schritt={1} einheit="°"
              setze={(neigung) => aendern({ kamera: { ...a.kamera, neigung } })} />
          </>
        )}
        {a.kamera.blende !== null ? (
          <BlendeRegler wert={a.kamera.blende} setze={(blende) => aendern({ kamera: { ...a.kamera, blende } })} />
        ) : null}
        <Knopf className="justify-self-start" onClick={() => aendern({ kamera: { ...GW_STANDARD.kamera, ...gwZimmerStart(zimmer).kamera } })}>
          <RotateCcw className="size-3.5" /> Kamera auf Standard
        </Knopf>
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
  return (
    <div className="flex flex-wrap items-start gap-3">
      <div className="flex w-64 flex-col gap-2">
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
      </div>
      {raum?.lampen?.length ? (
        <div className={cn("flex w-64 flex-col gap-1", !a.lichtAn && "pointer-events-none opacity-40")}>
          <span className="text-xs font-medium text-white/60">Lampen im Raum</span>
          {lampenVon(raum, zimmer, a).map((l) => {
            const wert = a.licht.einzeln[l.name] ?? 1
            const setze = (w: number) => aendern({ licht: { ...a.licht, einzeln: { ...a.licht.einzeln, [l.name]: w } } })
            return (
              <div key={l.name} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.02] px-2 py-1">
                <button type="button" onClick={() => setze(wert > 0 ? 0 : 1)} title={wert > 0 ? "Ausschalten" : "Einschalten"}
                  className={cn("flex size-6 items-center justify-center rounded-full", wert > 0 ? "bg-amber-300/90 text-black" : "bg-white/10 text-white/40")}>
                  <Lightbulb className="size-3.5" />
                </button>
                <span className="w-24 truncate text-xs text-white/75" title={l.name}>{l.titel}</span>
                {l.imBild ? <span className="rounded bg-emerald-400/15 px-1 text-[10px] text-emerald-300">im Bild</span> : null}
                <input type="range" min={0} max={5} step={0.1} value={wert} onChange={(e) => setze(Number(e.target.value))}
                  className="h-1 min-w-0 flex-1" style={{ accentColor: ORANGE }} />
              </div>
            )
          })}
        </div>
      ) : (
        <p className="max-w-56 text-xs text-white/45">Lampen zum Schalten erscheinen, sobald ein Raum gewählt ist.</p>
      )}
      {zimmer ? <GwLive block={block} /> : null}
    </div>
  )
}

/** The Blender picture as a photo: Krea 2 over it, through the bridge's waiting list. */
async function kiFoto(url: string, a: GwAuswahl): Promise<string> {
  const { submit } = useGwLauf.getState()
  const modell = "local-krea-2"
  const start = Object.fromEntries(
    Object.entries(getModel(modell).settings).map(([k, f]) => [k, f.default])
  )
  const prompt =
    "Photorealistic photograph of exactly this scene: the same person, the same pose, the same clothing, the same room and the same camera angle. Natural skin texture, real fabric, realistic hair, fine detail." +
    (a.render.lichtUebernehmen
      ? " Keep the lighting exactly as it is in the picture."
      : " Relight the scene with beautiful, soft, cinematic light.")
  const staerke =
    Math.round((0.15 + a.render.realismus * 0.35 + (a.render.lichtUebernehmen ? 0 : 0.05)) * 100) / 100
  const record = await submit({
    model: modell,
    prompt: { text: prompt },
    media: { source: [{ id: url, url, role: "source", kind: "image" }] },
    settings: { ...start, strength: staerke },
    translate: false,
  } as GenerationPlane)
  if (!record) throw new Error("KI-Render konnte nicht starten – läuft die Brücke?")
  const ende = Date.now() + 15 * 60_000
  while (Date.now() < ende) {
    if (lauf.halt) throw new Error("Abgebrochen.")
    const r = useGwLauf.getState().records.find((x) => x.requestId === record.requestId)
    if (r?.status === "completed" && r.urls[0]) return r.urls[0]
    if (r && r.status !== "running" && r.status !== "completed" && r.error) throw new Error(r.error)
    await new Promise((x) => setTimeout(x, 700))
  }
  throw new Error("Der KI-Render hat zu lange gebraucht.")
}

function GwRender({ bib }: { bib: GwBibliothek }) {
  const { auswahl: a, verlauf, ergebnisse, aendern, zurueck, zuruecksetzen, ergebnis, ergebnisWeg } =
    useGoldenerWorkflow()
  const { lauft, setze } = useGwLauf()
  const v = useGwVorlage()
  const fehlt = fehltNoch(v)

  const starten = useCallback(async () => {
    if (fehlt || !v || useGwLauf.getState().lauft) return
    lauf.halt = false
    lauf.rendert = true
    lauf.vorschau++ // a preview still drawing gives way
    setze({ vorschau: { ...useGwLauf.getState().vorschau, laeuft: false }, lauft: { text: "Blender startet …" } })
    const begonnen = Date.now()
    const id = `gw-${begonnen}`
    const jetzt = useGoldenerWorkflow.getState().auswahl
    const art = jetzt.render.art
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
      ergebnis({ id, bild, art, zeit: Date.now(), sekunden: fertig.sekunden })
      if (art === "ki" && !lauf.halt) {
        setze({ lauft: { text: "Krea 2 macht daraus ein Foto … (Grafikkarte, etwa 1 Minute)" } })
        if (!fertig.quelle) throw new Error("Die Brücke ist nicht eingerichtet – der KI-Render braucht sie.")
        const ki = await kiFoto(fertig.quelle, jetzt)
        ergebnis({ id, bild, ki, art, zeit: Date.now(), sekunden: fertig.sekunden })
      }
    } catch (e) {
      const text = e instanceof Error ? e.message : "Der Render ist gescheitert."
      if (text !== "Abgebrochen.") ergebnis({ id, bild: "", art, zeit: Date.now(), fehler: text })
    } finally {
      lauf.rendert = false
      setze({ lauft: null })
    }
  }, [fehlt, v, bib, setze, ergebnis])

  function abbrechen() {
    lauf.halt = true
    void ruf({ aktion: "abbrechen" }).catch(() => undefined)
  }

  /** "Zauberstab": tasteful start values that fit the room – nothing that could break. */
  function vorschlag() {
    const vorlagen = ["abend", "tag", "studio"]
    const l = vorlagen[Math.floor(Math.random() * vorlagen.length)]
    aendern({
      lichtAn: true,
      licht: { ...GW_LICHT_STANDARD, vorlage: l, haupt: l === "studio" ? 220 : 140, lampen: l === "tag" ? 1 : 1.6 },
      kamera: { ...a.kamera, brennweite: [28, 35, 50][Math.floor(Math.random() * 3)], aufPerson: true },
      augenkontakt: true,
      render: { ...a.render, qualitaet: 0.75, realismus: 0.45 },
    })
  }

  // the test motif sets the scene; the figure stays the one of the Blender-Modell block
  const testmotiv = () => {
    const m = gwTestmotiv(bib)
    aendern({
      pose: m.pose, posenGruppe: m.posenGruppe, posenGespiegelt: m.posenGespiegelt, raum: m.raum, zimmer: m.zimmer,
      ort: m.ort, drehung: m.drehung, hoehe: m.hoehe, kamera: m.kamera, augenkontakt: m.augenkontakt,
    })
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        <Knopf onClick={zurueck} disabled={!verlauf.length} title="Die letzte Änderung zurücknehmen – in allen Bausteinen">
          <Undo2 className="size-3.5" /> Schritt zurück
        </Knopf>
        <Knopf onClick={zuruecksetzen} title="Pose, Raum, Kamera, Position, Licht und Render auf die Startwerte – mit „Schritt zurück“ kommt es wieder">
          <RotateCcw className="size-3.5" /> Zurücksetzen
        </Knopf>
        <Knopf onClick={testmotiv} title="Kampfpose im Schlafzimmer der Lotus Suite">
          <Sparkles className="size-3.5" /> Testmotiv
        </Knopf>
        <Knopf onClick={() => setze({ ordnerOffen: true })} title="Ordner mit gekauften Assets verlinken">
          <FolderOpen className="size-3.5" /> Bibliothek: {bib.ordner.length} Ordner
        </Knopf>
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex w-64 flex-col gap-2">
          <div className="grid grid-cols-2 gap-1">
            <Chip an={a.render.art === "blender"} onClick={() => aendern({ render: { ...a.render, art: "blender" } })}>Blender-Render</Chip>
            <Chip an={a.render.art === "ki"} onClick={() => aendern({ render: { ...a.render, art: "ki" } })}>KI-Render</Chip>
          </div>
          <Regler titel="Qualität" wert={a.render.qualitaet} min={0} max={1} schritt={0.05} prozent
            setze={(qualitaet) => aendern({ render: { ...a.render, qualitaet } })} />
          <div className={cn("flex flex-col gap-2", a.render.art !== "ki" && "pointer-events-none opacity-40")}>
            <Regler titel="Fotorealismus" wert={a.render.realismus} min={0} max={1} schritt={0.05} prozent
              setze={(realismus) => aendern({ render: { ...a.render, realismus } })} />
            <Schalter an={a.render.lichtUebernehmen} onClick={() => aendern({ render: { ...a.render, lichtUebernehmen: !a.render.lichtUebernehmen } })}>
              Licht aus Blender übernehmen
            </Schalter>
          </div>
          <div className="flex flex-wrap gap-1">
            {GW_FORMATE.map((f) => (
              <Chip key={f} an={a.render.format === f} onClick={() => aendern({ render: { ...a.render, format: f } })}>{f}</Chip>
            ))}
          </div>
          <Knopf onClick={vorschlag} title="Setzt Licht, Brennweite und Qualität auf schöne Werte – mit „Schritt zurück“ wieder weg">
            <Wand2 className="size-3.5" /> Schöne Einstellungen vorschlagen
          </Knopf>
          {lauft ? (
            <button type="button" onClick={abbrechen}
              className="flex items-center justify-center gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm font-semibold text-red-200">
              <Square className="size-3.5" /> Abbrechen
            </button>
          ) : (
            <button type="button" onClick={() => void starten()} disabled={!!fehlt}
              className="flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-black disabled:opacity-40"
              style={{ background: GOLD }}>
              <Play className="size-4" /> Render starten
            </button>
          )}
          {lauft ? (
            <p className="flex items-center gap-2 text-xs text-white/60"><Loader2 className="size-3.5 animate-spin" /> {lauft.text}</p>
          ) : fehlt ? (
            <p className="text-xs text-amber-200/80">{fehlt}</p>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-1 gap-3 overflow-x-auto pb-2">
          {ergebnisse.length ? ergebnisse.map((e) => (
            <figure key={e.id} className="relative flex shrink-0 flex-col gap-1 rounded-xl border border-white/10 bg-white/[0.02] p-1.5">
              <button type="button" onClick={() => ergebnisWeg(e.id)} title="Aus der Liste nehmen (die Datei bleibt)"
                className="absolute top-2.5 right-2.5 z-10 rounded-full bg-black/60 p-1 text-white/70 hover:text-white">
                <X className="size-3" />
              </button>
              {e.fehler ? (
                <div className="flex h-52 w-60 items-center justify-center p-3 text-center text-xs text-red-300">{e.fehler}</div>
              ) : (
                <div className="flex gap-1.5">
                  <Bild src={e.bild} titel="Blender" gross={(gross) => setze({ gross })} />
                  {e.art === "ki" ? (e.ki ? <Bild src={e.ki} titel="KI" gross={(gross) => setze({ gross })} /> : (
                    <div className="flex h-52 w-40 items-center justify-center text-xs text-white/40">KI-Foto fehlt</div>
                  )) : null}
                </div>
              )}
              <figcaption className="px-1 text-[11px] text-white/45">
                {new Date(e.zeit).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}
                {e.sekunden ? ` · Blender ${Math.round(e.sekunden)} s` : ""}
              </figcaption>
            </figure>
          )) : (
            <p className="self-center text-sm text-white/35">Hier erscheinen die Ergebnisse, nebeneinander.</p>
          )}
        </div>
      </div>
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

function Regler({ titel, wert, min, max, schritt, einheit, prozent, setze, zieh }: {
  titel: string; wert: number; min: number; max: number; schritt: number
  einheit?: string; prozent?: boolean; setze: (n: number) => void
  /** its name while dragged – the live picture makes its number big (see LiveZahl) */
  zieh?: string
}) {
  const greife = zieh
    ? () => {
        useGwLauf.getState().setze({ ziehen: zieh })
        window.addEventListener("pointerup", () => useGwLauf.getState().setze({ ziehen: null }), { once: true })
      }
    : undefined
  return (
    <label className="flex flex-col gap-0.5 text-xs text-white/60">
      <span className="flex justify-between">
        {titel}
        <span className="text-white/85 tabular-nums">
          {prozent ? `${Math.round(wert * 100)} %` : `${schritt < 1 ? wert.toFixed(2) : Math.round(wert)}${einheit ?? ""}`}
        </span>
      </span>
      <input type="range" min={min} max={max} step={schritt} value={wert}
        onChange={(e) => setze(Number(e.target.value))} onPointerDown={greife} className="h-1" style={{ accentColor: ORANGE }} />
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

function Bild({ src, titel, gross }: { src: string; titel: string; gross: (s: string) => void }) {
  return (
    <button type="button" onClick={() => gross(src)} className="relative cursor-zoom-in overflow-hidden rounded-lg">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={titel} className="h-52 w-auto max-w-[26rem] object-contain" />
      <span className="absolute bottom-1 left-1 rounded bg-black/65 px-1.5 text-[10px] text-white/85">{titel}</span>
    </button>
  )
}

/** Blender's viewport shading as round buttons: wireframe, solid, rendered (with colours). */
const ANSICHTEN: { id: GwAuswahl["ansicht"]; titel: string; bild: React.ReactNode }[] = [
  {
    id: "draht",
    titel: "Drahtgitter – nur die Kanten, wie Blenders Wireframe",
    bild: (
      <>
        <circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <ellipse cx="10" cy="10" rx="2.8" ry="6.5" fill="none" stroke="currentColor" strokeWidth="0.9" />
        <line x1="3.5" y1="10" x2="16.5" y2="10" stroke="currentColor" strokeWidth="0.9" />
      </>
    ),
  },
  {
    id: "solid",
    titel: "Einfarbig – nur Form, Raum und Licht, wie Blenders Solid",
    bild: <circle cx="10" cy="10" r="6.5" fill="currentColor" />,
  },
  {
    id: "farbe",
    titel: "Mit Farben und Texturen – wie Blenders Rendered",
    bild: (
      <>
        <defs>
          <radialGradient id="gw-kugel" cx="35%" cy="35%" r="70%">
            <stop offset="0" stopColor="#fff" />
            <stop offset="0.55" stopColor="#e87d0d" />
            <stop offset="1" stopColor="#3a1d02" />
          </radialGradient>
        </defs>
        <circle cx="10" cy="10" r="6.5" fill="url(#gw-kugel)" />
      </>
    ),
  },
]

/** What a block's sliders set, big and orange in the live picture (Hendrik 19.11.2026): `zieh` is
    the slider's name – while it is dragged its number grows and glows. */
type LiveZahl = { zieh: string; titel?: string; text: string }
type LiveZahlen = { oben?: LiveZahl; unten?: LiveZahl }

/** German numbers: a comma, a fixed number of places. */
const zahl = (n: number, stellen: number) => n.toFixed(stellen).replace(".", ",")

function LiveBild({ vorschau, an, anderer, ansicht, setAnsicht, zeichne, bereit, gross, breite = 320, hoehe = 180, zahlen }: {
  vorschau: { bild?: string; text?: string; laeuft: boolean }; an: boolean; anderer: boolean
  ansicht: GwAuswahl["ansicht"]; setAnsicht: (a: GwAuswahl["ansicht"]) => void; zeichne: () => void; bereit: boolean
  gross: (s: string) => void; breite?: number; hoehe?: number; zahlen?: LiveZahlen
}) {
  const ziehen = useGwLauf((s) => s.ziehen)
  const schatten = (aktiv: boolean) =>
    aktiv ? "0 0 16px rgba(232,125,13,0.9), 0 1px 3px rgba(0,0,0,0.9)" : "0 1px 3px rgba(0,0,0,0.9)"
  const oben = zahlen?.oben, unten = zahlen?.unten
  return (
    <div className="flex shrink-0 flex-col gap-1.5" style={{ width: breite }}>
      <div className="relative flex items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/50" style={{ height: hoehe }}>
        {vorschau.bild ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={vorschau.bild} alt="Vorschau aus Blender" onClick={() => gross(vorschau.bild!)}
            className={cn("h-full w-full cursor-zoom-in object-contain transition-opacity", (vorschau.laeuft || !an) && "opacity-50")} />
        ) : null}
        {!vorschau.bild || !an ? (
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
        {vorschau.laeuft ? (
          <span className="absolute bottom-1.5 left-1.5 flex max-w-[34%] items-center gap-1.5 truncate rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white/85">
            <Loader2 className="size-3 shrink-0 animate-spin" /> {vorschau.text}
          </span>
        ) : null}
        <span className={cn("absolute top-1.5 left-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors", an ? "text-black" : "bg-black/70 text-white/50")}
          style={an ? { background: ORANGE } : undefined}>
          Live · Blender
        </span>
        {/* top right: how Blender shows it – like the shading circles in Blender's viewport */}
        <div className="absolute top-1.5 right-1.5 flex gap-1 rounded-full bg-black/60 p-0.5">
          {ANSICHTEN.map((x) => (
            <button key={x.id} type="button" title={x.titel} aria-pressed={ansicht === x.id} onClick={() => setAnsicht(x.id)}
              className={cn("flex size-5 items-center justify-center rounded-full transition-colors",
                ansicht === x.id ? "bg-[#e87d0d]/30 text-white ring-1 ring-[#e87d0d]" : "text-white/55 hover:text-white")}>
              <svg viewBox="0 0 20 20" className="size-4">{x.bild}</svg>
            </button>
          ))}
        </div>
        {/* under the circles: the block's big number (focal length, turn) */}
        {oben ? (
          <span className={cn("pointer-events-none absolute top-9 right-2.5 origin-top-right text-2xl font-bold tabular-nums transition-transform duration-300 ease-out",
            ziehen === oben.zieh && "scale-[1.4]")}
            style={{ color: ORANGE, textShadow: schatten(ziehen === oben.zieh) }}>
            {oben.text}
          </span>
        ) : null}
        {/* bottom middle: the colon is the middle – the name left of it, the orange number right */}
        {unten ? (
          <span className="pointer-events-none absolute inset-x-0 bottom-2 grid grid-cols-[1fr_auto_1fr] items-baseline gap-1">
            <span className="text-right text-sm font-semibold text-white/85" style={{ textShadow: schatten(false) }}>{unten.titel}</span>
            <span className="text-sm font-semibold text-white/85" style={{ textShadow: schatten(false) }}>:</span>
            <span className={cn("origin-left justify-self-start text-xl font-bold tabular-nums transition-transform duration-300 ease-out",
              ziehen === unten.zieh && "scale-[1.4]")}
              style={{ color: ORANGE, textShadow: schatten(ziehen === unten.zieh) }}>
              {unten.text}
            </span>
          </span>
        ) : null}
        {/* bottom right: draw it again now */}
        <button type="button" onClick={zeichne} disabled={!bereit || vorschau.laeuft} title="Jetzt neu zeichnen"
          className="absolute right-1.5 bottom-1.5 flex size-6 items-center justify-center rounded-full bg-black/70 text-white/75 transition-colors hover:text-white disabled:opacity-40">
          <RotateCw className={cn("size-3.5", vorschau.laeuft && "animate-spin")} />
        </button>
      </div>
      {!vorschau.laeuft && vorschau.text && vorschau.text !== "Fertig." ? <p className="text-[11px] text-amber-200/80">{vorschau.text}</p> : null}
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

function Karte({ raum, zimmer, a, zieh, setze }: {
  raum: GwRaum; zimmer: GwZimmer; a: GwAuswahl; zieh: "kamera" | "person"; setze: (x: number, y: number) => void
}) {
  const b = zimmer.x[1] - zimmer.x[0], h = zimmer.y[1] - zimmer.y[0]
  const s = KARTE / Math.max(b, h)
  const px = (x: number) => (x - zimmer.x[0]) * s
  const py = (y: number) => (zimmer.y[1] - y) * s
  const svg = useRef<SVGSVGElement>(null)
  const bewege = (e: React.PointerEvent) => {
    if (!(e.buttons & 1)) return
    const r = svg.current!.getBoundingClientRect()
    const x = zimmer.x[0] + (e.clientX - r.left) / s
    const y = zimmer.y[1] - (e.clientY - r.top) / s
    // never outside the room: 15 cm away from the walls
    setze(runde(klemme(x, zimmer.x[0] + 0.15, zimmer.x[1] - 0.15)), runde(klemme(y, zimmer.y[0] + 0.15, zimmer.y[1] - 0.15)))
  }
  const blick = blickVon(a)
  const halb = (Math.atan(18 / a.kamera.brennweite) * 180) / Math.PI
  const strahl = (grad: number, len: number) => {
    const w = (grad * Math.PI) / 180
    return `${px(a.kamera.x) + Math.sin(w) * len},${py(a.kamera.y) - Math.cos(w) * len}`
  }
  const nase = ((a.drehung) * Math.PI) / 180
  const zone = schaerfe(a)
  const clip = `gw-sicht-${zieh}`
  // a circle round the camera as a path (for the blurred area: everything outside the sharp ring)
  const ring = (r: number) =>
    `M ${px(a.kamera.x) + r} ${py(a.kamera.y)} A ${r} ${r} 0 1 0 ${px(a.kamera.x) - r} ${py(a.kamera.y)} A ${r} ${r} 0 1 0 ${px(a.kamera.x) + r} ${py(a.kamera.y)} Z`
  return (
    <svg ref={svg} width={b * s} height={h * s} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); bewege(e) }} onPointerMove={bewege}
      className="touch-none cursor-crosshair rounded-xl border border-white/15 bg-black/40 select-none">
      {moebelVon(raum, zimmer).map((m) => (
        <rect key={m.name} x={px(m.umriss[0][0])} y={py(m.umriss[1][1])} width={(m.umriss[1][0] - m.umriss[0][0]) * s} height={(m.umriss[1][1] - m.umriss[0][1]) * s}
          fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.16)" strokeWidth={0.6}><title>{m.name.replace("zen4", "")}</title></rect>
      ))}
      <polygon points={`${px(a.kamera.x)},${py(a.kamera.y)} ${strahl(blick - halb, 400)} ${strahl(blick + halb, 400)}`} fill="rgba(214,168,75,0.10)" stroke="rgba(214,168,75,0.35)" strokeWidth={0.8} />
      {zone ? (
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
      <line x1={px(a.ort.x)} y1={py(a.ort.y)} x2={px(a.ort.x) + Math.sin(nase) * 16} y2={py(a.ort.y) + Math.cos(nase) * 16} stroke="#34d399" strokeWidth={2} />
      <circle cx={px(a.ort.x)} cy={py(a.ort.y)} r={zieh === "person" ? 8 : 6} fill="#34d399" stroke="#000" />
      <circle cx={px(a.kamera.x)} cy={py(a.kamera.y)} r={zieh === "kamera" ? 8 : 6} fill={GOLD} stroke="#000" />
    </svg>
  )
}

/** The usual f-numbers, from very blurred (f/1.4) to almost everything sharp (f/22). */
const BLENDEN = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22]

function BlendeRegler({ wert, setze }: { wert: number; setze: (n: number) => void }) {
  const i = Math.max(0, BLENDEN.findIndex((b) => b >= wert - 0.01))
  return (
    <label className="flex flex-col gap-0.5 text-xs text-white/60">
      <span className="flex justify-between">
        Blende <span className="text-white/85 tabular-nums">f/{BLENDEN[i]}</span>
      </span>
      <input type="range" min={0} max={BLENDEN.length - 1} step={1} value={i}
        onChange={(e) => setze(BLENDEN[Number(e.target.value)])} className="h-1" style={{ accentColor: ORANGE }} />
      <span className="flex justify-between text-[10px] text-white/35"><span>unscharf</span><span>alles scharf</span></span>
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
    <p className="max-w-72 text-xs text-red-300/90">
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

/** Position: the room from above or as a trapezoid (the look into the room from the camera's
    side), the live picture just as big beside it, the settings under both over the whole width
    (Hendrik 19.11.2026). The person always stands on the floor – only where, how turned and how high. */
function PositionTeil({ raum, zimmer, a, aendern, block }: {
  raum: GwRaum; zimmer: GwZimmer; a: GwAuswahl; aendern: (t: Partial<GwAuswahl>) => void; block: FlowBlock
}) {
  const [ansicht, setAnsicht] = useState<"trapez" | "oben">("trapez")
  const [w, h] = ansicht === "oben" ? karteGroesse(zimmer) : [TRAPEZ_B, TRAPEZ_H]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1">
        <Chip an={ansicht === "trapez"} onClick={() => setAnsicht("trapez")}>Blick in den Raum</Chip>
        <Chip an={ansicht === "oben"} onClick={() => setAnsicht("oben")}>Von oben</Chip>
      </div>
      <div className="flex items-start gap-3">
        {ansicht === "oben" ? (
          <Karte raum={raum} zimmer={zimmer} a={a} zieh="person" setze={(x, y) => aendern({ ort: { x, y } })} />
        ) : (
          <Trapez raum={raum} zimmer={zimmer} a={a} setze={(x, y) => aendern({ ort: { x, y } })} />
        )}
        <GwLive block={block} breite={w} hoehe={h} zahlen={{
          oben: { zieh: "drehung", text: `${Math.round(a.drehung)}°` },
          unten: { zieh: "anheben", titel: "Anheben", text: `${zahl(a.hoehe, 2)} m` },
        }} />
      </div>
      <p className="text-xs text-white/45">Den grünen Punkt ziehen: Dort steht oder sitzt die Person – immer auf dem Boden.</p>
      <div className="grid grid-cols-2 gap-x-5 gap-y-2">
        <Regler titel="Drehen" wert={a.drehung} min={0} max={360} schritt={5} einheit="°" zieh="drehung" setze={(drehung) => aendern({ drehung })} />
        <Regler titel="Anheben (z. B. aufs Bett)" wert={a.hoehe} min={0} max={1.5} schritt={0.01} einheit=" m" zieh="anheben" setze={(hoehe) => aendern({ hoehe })} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Knopf onClick={() => aendern({ drehung: Math.round(((Math.atan2(a.kamera.x - a.ort.x, -(a.kamera.y - a.ort.y)) * 180) / Math.PI + 360) % 360) })}>
          <Camera className="size-3.5" /> Zur Kamera drehen
        </Knopf>
        <button type="button" onClick={() => aendern({ augenkontakt: !a.augenkontakt })}
          className={cn("flex items-center justify-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors",
            a.augenkontakt ? "border-emerald-400/60 bg-emerald-400/15 text-emerald-200" : "border-white/15 bg-white/[0.03] text-white/70")}>
          <Eye className="size-3.5" /> Augenkontakt {a.augenkontakt ? "an" : "aus"}
        </button>
        <Knopf onClick={() => aendern({ ...gwZimmerStart(zimmer), kamera: a.kamera, augenkontakt: false })}>
          <RotateCcw className="size-3.5" /> Position auf Standard
        </Knopf>
      </div>
    </div>
  )
}

/** the trapezoid's size – the live picture beside it is just as big */
const TRAPEZ_B = 288, TRAPEZ_H = 180

/** The floor as a trapezoid: the wall next to the camera is the wide edge in front. */
function Trapez({ raum, zimmer, a, setze }: { raum: GwRaum; zimmer: GwZimmer; a: GwAuswahl; setze: (x: number, y: number) => void }) {
  const W = TRAPEZ_B, H = TRAPEZ_H, K = 1.3
  const [x0, x1] = zimmer.x, [y0, y1] = zimmer.y
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2
  const dx = (a.kamera.x - mx) / (x1 - x0), dy = (a.kamera.y - my) / (y1 - y0)
  const seite = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "west" : "ost") : dy < 0 ? "sued" : "nord"
  // room → (u across, v into the depth), both 0…1
  const uv = (x: number, y: number): [number, number] =>
    seite === "sued" ? [(x - x0) / (x1 - x0), (y - y0) / (y1 - y0)]
    : seite === "nord" ? [(x1 - x) / (x1 - x0), (y1 - y) / (y1 - y0)]
    : seite === "west" ? [(y1 - y) / (y1 - y0), (x - x0) / (x1 - x0)]
    : [(y - y0) / (y1 - y0), (x1 - x) / (x1 - x0)]
  const xy = (u: number, v: number): [number, number] =>
    seite === "sued" ? [x0 + u * (x1 - x0), y0 + v * (y1 - y0)]
    : seite === "nord" ? [x1 - u * (x1 - x0), y1 - v * (y1 - y0)]
    : seite === "west" ? [x0 + v * (x1 - x0), y1 - u * (y1 - y0)]
    : [x1 - v * (x1 - x0), y0 + u * (y1 - y0)]
  const schirm = (u: number, v: number): [number, number] => {
    const t = (v * (1 + K)) / (1 + K * v)
    return [W / 2 + ((u - 0.5) * W) / (1 + K * v), H - 8 - t * (H - 16)]
  }
  const p = (x: number, y: number) => schirm(...uv(x, y))
  const svg = useRef<SVGSVGElement>(null)
  const bewege = (e: React.PointerEvent) => {
    if (!(e.buttons & 1)) return
    const r = svg.current!.getBoundingClientRect()
    const t = klemme((H - 8 - (e.clientY - r.top)) / (H - 16), 0, 1)
    const v = t / (1 + K - K * t)
    const u = klemme(((e.clientX - r.left - W / 2) * (1 + K * v)) / W + 0.5, 0, 1)
    const [x, y] = xy(u, v)
    setze(runde(klemme(x, x0 + 0.15, x1 - 0.15)), runde(klemme(y, y0 + 0.15, y1 - 0.15)))
  }
  const ecken = [schirm(0, 0), schirm(1, 0), schirm(1, 1), schirm(0, 1)]
  const [fx, fy] = p(a.ort.x, a.ort.y)
  const [, tiefe] = uv(a.ort.x, a.ort.y)
  const gr = 1 / (1 + K * tiefe)
  const nase = (a.drehung * Math.PI) / 180
  const [nx, ny] = p(a.ort.x + Math.sin(nase) * 0.5, a.ort.y - Math.cos(nase) * 0.5)
  return (
    <svg ref={svg} width={W} height={H} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); bewege(e) }} onPointerMove={bewege}
      className="touch-none cursor-crosshair rounded-xl border border-white/15 bg-black/40 select-none">
      <polygon points={ecken.map((e) => e.join(",")).join(" ")} fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.3)" />
      {[0.25, 0.5, 0.75].map((g) => (
        <g key={g} stroke="rgba(255,255,255,0.08)">
          <line x1={schirm(0, g)[0]} y1={schirm(0, g)[1]} x2={schirm(1, g)[0]} y2={schirm(1, g)[1]} />
          <line x1={schirm(g, 0)[0]} y1={schirm(g, 0)[1]} x2={schirm(g, 1)[0]} y2={schirm(g, 1)[1]} />
        </g>
      ))}
      {moebelVon(raum, zimmer).map((m) => {
        const [[ax, ay], [bx, by]] = m.umriss
        return <polygon key={m.name} points={[p(ax, ay), p(bx, ay), p(bx, by), p(ax, by)].map((e) => e.join(",")).join(" ")}
          fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.18)" strokeWidth={0.6}><title>{m.name.replace("zen4", "")}</title></polygon>
      })}
      <line x1={fx} y1={fy} x2={nx} y2={ny} stroke="#34d399" strokeWidth={2} />
      <ellipse cx={fx} cy={fy} rx={11 * gr + 3} ry={5 * gr + 2} fill="#34d399" stroke="#000" />
      <text x={W / 2} y={H - 1} textAnchor="middle" fontSize={9} fill="rgba(214,168,75,0.8)">Kamera-Seite</text>
    </svg>
  )
}

function OrdnerDialog({ ordner, zu, fertig }: { ordner: string[]; zu: () => void; fertig: (b: GwBibliothek) => void }) {
  const [text, setText] = useState(ordner.join("\n"))
  const [fehler, setFehler] = useState("")
  const [laedt, setLaedt] = useState(false)
  const zeilen = useMemo(() => text.split("\n").map((z) => z.trim()).filter(Boolean), [text])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6" onClick={zu}>
      <div className="flex w-full max-w-xl flex-col gap-3 rounded-2xl border border-white/15 bg-[#15171c] p-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold text-foreground">Bibliothek: Ordner verlinken</h2>
        <p className="text-xs text-white/55">
          Ein Ordner je Zeile. Gemeint ist der DAZ-Inhaltsordner, in dem „People“, „Environments“ und „data“ liegen.
          Das Studio liest nur – es verändert oder kopiert dort nichts.
        </p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} spellCheck={false}
          className="rounded-xl border border-white/15 bg-black/40 p-2 font-mono text-xs text-white/85 outline-none focus:border-white/35" />
        {fehler ? <p className="text-xs text-red-300">{fehler}</p> : null}
        <div className="flex justify-end gap-2">
          <Knopf onClick={zu}>Abbrechen</Knopf>
          <Knopf disabled={laedt || !zeilen.length} className="border-emerald-400/50 text-emerald-200"
            onClick={() => {
              setLaedt(true)
              ruf<GwBibliothek>({ aktion: "ordner", ordner: zeilen })
                .then(fertig)
                .catch((e: unknown) => setFehler(e instanceof Error ? e.message : "Das hat nicht geklappt."))
                .finally(() => setLaedt(false))
            }}>
            {laedt ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />} Speichern und neu einlesen
          </Knopf>
        </div>
      </div>
    </div>
  )
}
