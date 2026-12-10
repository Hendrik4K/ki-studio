"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { CSSProperties, RefObject } from "react"
import type { ComponentProps, ReactNode } from "react"
import {
  AudioLines,
  CodeXml,
  Gamepad2,
  Globe,
  Hammer,
  GalleryHorizontalEnd,
  Music4,
  Scissors,
  Settings,
  X,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"

import { StudioPromptBox } from "@/components/studio/studio-prompt-box"
import { MachineStats } from "@/components/studio/machine-stats"
import { SystemPanel } from "@/components/studio/system-gauges"
import type {
  WorkflowControls,
  WorkflowPreview,
} from "@/components/studio/workflow-menu"
import { KeyframeStage } from "@/components/studio/keyframe-stage"
import { LockedTool } from "@/components/studio/locked-tool"
import { ThreeDWorkspace } from "@/components/studio/threed-workspace"
import { CodeWerkstatt } from "@/components/studio/code-werkstatt"
import { VocalsWorkspace } from "@/components/studio/vocals-workspace"
import { StorageSettingsPage } from "@/components/studio/storage-settings"
import { MusicWorkspace } from "@/components/studio/music-workspace"
import {
  currentMusic,
  resumeMusic,
  stopMusic,
  useMusicJob,
} from "@/lib/studio/music-job"
import { resumeThreeD } from "@/lib/studio/threed-job"
import { lockReason, ToolBar, ToolPills } from "@/components/studio/tool-bar"
import { nominalGb, useSystem } from "@/lib/studio/use-system"
import { ToolStage, hasToolStage } from "@/components/studio/tool-stage"
import { FashionWorkshop } from "@/components/studio/fashion-workshop"
import { useAblaufReihe, useWorkshopRun } from "@/lib/studio/fashion-flow"
import { useFeedFilter } from "@/generation/stores/feed-filter"
import { useWatermark, watermarkLabel } from "@/generation/stores/watermark"
import { useCodeBasis } from "@/generation/stores/code-basis"
import { useEingabeWahl } from "@/generation/stores/eingabe-wahl"
import { useEuroAnzeige } from "@/generation/stores/euro-anzeige"
import { EuroKaufKnopf } from "@/components/studio/euro-kauf"
import {
  currentVocals,
  resumeVocals,
  stopVocals,
  useVocalsJob,
} from "@/lib/studio/vocals-job"
import { TranslationPage } from "@/components/studio/translation-page"
import { ModelTraining } from "@/components/studio/model-training"
import {
  EditOverlay,
  EditPickTile,
  type ResolveUrl,
} from "@/components/studio/edit-stage"
import { ScreenEmptyState } from "@/components/studio/screen-empty-state"
import type { MyProjectsProject } from "@/components/studio/my-projects"
import { IdeenPanel, IdeenWord } from "@/components/studio/ideen-word"
import { KiVergleiche } from "@/components/studio/ki-vergleiche"
import { IconTile, type IconTileGradient } from "@/components/studio/icon-tile"
import {
  MACHINES,
  StudioSidebar,
  WORK_SURFACES,
  WORKSHOP_KEY,
  workspaceKey,
  type Machine,
  type StudioView,
  type WorkSurface,
} from "@/components/studio/sidebar"
import { UserGenerations } from "@/components/studio/user-generations"
import {
  GenerationenFilter,
  type GenerationenArt,
} from "@/components/studio/generationen-filter"
import { kiBildModellName } from "@/lib/studio/ki-bild"
import { useModellVorschau } from "@/lib/studio/modell-vorschau"
import { nurFavoriten } from "@/lib/studio/modell-favoriten"
import {
  galerieAlsKacheln,
  useGalerieBilder,
  useGalerieOeffnen,
} from "@/lib/studio/modell-galerie"
import { ModellGalerie } from "@/components/studio/modell-galerie"
import type { GalleryItem } from "@/components/studio/gallery/gallery-types"
import {
  clearTranslationHistory,
  loadAutoModels,
  previewWorkflow,
  saveCurrentWorkflow,
} from "@/generation/actions"
import {
  MODELS,
  getModel,
  parseFaehigkeiten,
  parseSettings,
} from "@/generation/catalog"
import type {
  GenerationPlane,
  MediaItem,
  MediaRole,
  ModelEntry,
  Surface,
} from "@/generation/catalog"
import {
  changeImageRole,
  fitMediaToModel,
  groupMedia,
  inferInputMode,
  inputRoles,
  mergeMedia,
  mergeReferences,
  roleKind,
} from "@/generation/catalog/media-inputs"
import { toPlatform } from "@/generation/to-platform"
import { useActive } from "@/generation/stores/active"
import { useAutoModels } from "@/generation/stores/auto-models"
import {
  defaultShown,
  effectiveSettings,
  useDockSettings,
  useShownSettings,
} from "@/generation/stores/dock-settings"
import { parseAutoModels } from "@/generation/catalog/auto-models"
import { useScenes } from "@/generation/stores/scenes"
import { useSettings } from "@/generation/stores/settings"
import {
  hasPromptLanguage,
  translatesPrompt,
  usePromptLanguage,
} from "@/generation/stores/prompt-language"
import {
  runToGalleryItems,
  runTool,
  runToLibraryItems,
} from "@/lib/studio/gallery-items"
import { useProjects } from "@/lib/studio/projects"
import {
  uploadAsset,
  useUploads,
  type AssetSelection,
} from "@/lib/studio/uploads"
import { useRuns } from "@/lib/studio/use-runs"
import { areaGlyph, useStudioSymbols } from "@/lib/studio/studio-symbole"
import {
  useBatchCounts,
  useRenderQueue,
  useRenderQueuePolling,
} from "@/lib/studio/render-queue"
import { AUF_KISTE } from "@/lib/studio/zugang-namen"

/**
 * Der ganze Bildschirm des KI-Studios: Seitenleiste, Home (Hintergrund, die drei neuesten Ergebnisse, Kacheln
 * der Bereiche), das Prompt-Dock und die randlose Ergebnis-Galerie. Je nach `view.kind` zeigt eine Weiche den
 * Bereich (Werkstatt, Übersetzung, Musik …); die Arbeit selbst steckt in den Dateien unter components/studio/.
 * Erzeugt wird über den Modellkatalog und die Server-Actions in generation/actions.ts. Aufbau und Regeln:
 * layouts/AGENTS.md.
 */

// Until there are three finished pictures: one drawing per area (Video, Bild, 3D), replaced by
// the real results as they come.
const HERO_FALLBACKS = [
  "/presets/leer-video.svg",
  "/presets/leer-bild.svg",
  "/presets/leer-3d.svg",
] as const

const HERO_GLOW =
  "radial-gradient(60% 80% at 50% 0%, rgba(160,164,170,0.14) 0%, rgba(160,164,170,0.05) 42%, transparent 72%)"
const HERO_DOTS = "radial-gradient(rgba(255,255,255,0.2) 1px, transparent 1px)"
const HERO_DOTS_MASK =
  "radial-gradient(55% 70% at 50% 0%, #000 0%, rgba(0,0,0,0.35) 45%, transparent 75%)"

type DockProps = Omit<
  ComponentProps<typeof StudioPromptBox>,
  "className" | "skin"
>

const COMFY_WORKFLOW_URL = `${process.env.NEXT_PUBLIC_COMFY_URL ?? "http://127.0.0.1:8188"}/?kistudio=1`

/** One ComfyUI window for the workflow: reuse it when it's open, else open it. */
function openWorkflowWindow() {
  const win = window.open("", "ki-studio-workflow")
  if (!win) return
  try {
    // A fresh window is still blank (same origin); an open ComfyUI window is another origin.
    if (win.location.href === "about:blank")
      win.location.href = COMFY_WORKFLOW_URL
  } catch {
    // already showing ComfyUI – its extension picks up the new workflow by itself
  }
  win.focus()
}

function parseWorkflowPreview(value: unknown): WorkflowPreview {
  const data = (value ?? {}) as {
    titel?: unknown
    modelle?: unknown
    workflow?: unknown
  }
  return {
    titel: typeof data.titel === "string" ? data.titel : "",
    modelle: Array.isArray(data.modelle)
      ? data.modelle.filter((m): m is string => typeof m === "string")
      : [],
    workflow:
      data.workflow && typeof data.workflow === "object"
        ? (data.workflow as Record<string, unknown>)
        : null,
  }
}

const TRAILING_FILLER =
  /^(mit|und|im|in|für|von|der|die|das|den|dem|des|ein|eine|einen|einem|einer|auf|zu|zum|zur|with|and|for|of|the|a|an)$/i

/** "Ein Breakout-Spiel im Retro-Look mit bunten Steinen" → "Breakout-Spiel im Retro-Look". */
function projectNameFromPrompt(prompt: string): string {
  const words = prompt
    .replace(/^(ein|eine|einen|a|an|the)\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
  const kept: string[] = []
  for (const word of words) {
    if (kept.length && kept.join(" ").length + word.length > 32) break
    kept.push(word)
  }
  while (kept.length > 1 && TRAILING_FILLER.test(kept[kept.length - 1]!))
    kept.pop()
  return kept.join(" ").replace(/[.,;:!?]+$/, "") || "Coding-Session"
}

function heroImages(items: GalleryItem[]): readonly [string, string, string] {
  const ready = items
    .filter((i) => i.kind === "image" && i.status === "ready" && i.src !== "")
    .slice(0, 3)
    .map((i) => i.src)
  return [
    ready[0] ?? HERO_FALLBACKS[0],
    ready[1] ?? HERO_FALLBACKS[1],
    ready[2] ?? HERO_FALLBACKS[2],
  ]
}

/** What each area is for – the tiles on Home. */
const AREA_TEXT: Record<WorkSurface, string> = {
  image: "Bilder erzeugen und bearbeiten",
  video: "Clips aus Text oder Bild",
  code: "Websites prüfen und bearbeiten",
  "3d": "3D-Objekte und Szenen",
}

/** Home: the latest results and the way into each area – nothing is generated here, one works
    in the areas themselves. */
function HomeState({
  title,
  items,
  busy,
  onOpen,
}: {
  title: string
  /** every generation, newest first: the hero and the preview below the areas */
  items: GalleryItem[]
  /** the areas where something runs right now: "läuft gerade …" – all of them stay open */
  busy: string[]
  onOpen: (view: StudioView) => void
}) {
  const machine = MACHINES[0].id
  // a click on „Ideen“ swaps the areas for its colour menu
  const [colorsOpen, setColorsOpen] = useState(false)
  // the areas' own glyphs (Speichereinstellungen › Symbol ändern)
  const glyphs = useStudioSymbols((state) => state.bereiche)
  const areas: {
    view: StudioView
    title: string
    text: string
    icon: LucideIcon
    gradient?: IconTileGradient
    outline?: boolean
  }[] = [
    ...WORK_SURFACES.map((surface) => {
      const key = workspaceKey(machine, surface.id)
      return {
        view: { kind: "workspace", machine, surface: surface.id } as const,
        title: surface.title,
        text: busy.includes(key) ? "läuft gerade …" : AREA_TEXT[surface.id],
        icon: areaGlyph(glyphs[surface.id], surface.icon),
        gradient: surface.gradient,
      }
    }),
    {
      view: { kind: "fashion" },
      title: "Fashion Max Planck",
      text: "Vom Foto zur Schneider-Mappe",
      icon: areaGlyph(glyphs.fashion, Scissors),
      gradient: "red",
    },
    // the PC's own areas, as in the sidebar
    ...(machine === "local"
      ? [
          {
            view: { kind: "vocals" } as const,
            title: "Vocals",
            text: "Text zu Sprache und Stimmen",
            icon: areaGlyph(glyphs.vocals, AudioLines),
            gradient: "purple" as const,
          },
          // the song generator stays on KI-Kiste only (Hendrik, 18.11.2026)
          ...(process.env.NEXT_PUBLIC_KI_STANDORT === "ki-kiste"
            ? [
                {
                  view: { kind: "music" } as const,
                  title: "Musik",
                  text: "Songs mit Gesang und Texter",
                  icon: Music4,
                  gradient: "amber" as const,
                  outline: true,
                },
              ]
            : []),
          // Hendrik 08.12.2026: the comparisons get their own page instead of filling Home;
          // Übersetzung stays in the sidebar
          {
            view: { kind: "vergleiche" } as const,
            title: "KI-Vergleiche",
            text: "Modelle im direkten Vergleich",
            icon: GalleryHorizontalEnd,
            gradient: "teal" as const,
          },
          {
            view: { kind: "storage" } as const,
            title: "Speichereinstellungen",
            text: "Namen und Speicherorte",
            icon: Settings,
          },
        ]
      : []),
  ]

  return (
    <div className="relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[600px]"
        style={{
          backgroundImage: HERO_DOTS,
          backgroundSize: "14px 14px",
          maskImage: HERO_DOTS_MASK,
          WebkitMaskImage: HERO_DOTS_MASK,
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[600px]"
        style={{ backgroundImage: HERO_GLOW }}
      />

      <div className="relative flex w-full flex-col items-center gap-12 px-4 pt-16 pb-16 sm:px-6">
        {/* no pictures above the headline: the newest results follow right below the areas */}
        <div className="flex flex-col items-center gap-5">
          <h1
            className="max-w-[1120px] text-center text-q-accent-lg-bold text-balance uppercase"
            // larger than the template's headline: Home starts with it now
            style={{
              fontSize: "clamp(2.4rem, 3.8vw, 3.6rem)",
              lineHeight: 1.04,
            }}
          >
            {title.split(/(Ideen)/).map((part, index) =>
              part === "Ideen" ? (
                // pink, orange and neon green running through – a click opens the colour menu
                <IdeenWord
                  key={index}
                  text={part}
                  open={colorsOpen}
                  onToggle={() => setColorsOpen((open) => !open)}
                />
              ) : (
                part
              )
            )}
          </h1>
        </div>

        {colorsOpen ? (
          <IdeenPanel onClose={() => setColorsOpen(false)} />
        ) : (
          <nav
            aria-label="Bereiche"
            className="grid w-full max-w-[900px] grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
          >
            {areas.map((area) => (
              <button
                key={area.title}
                type="button"
                onClick={() => onOpen(area.view)}
                className="flex flex-col items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-left transition-colors hover:border-white/25 hover:bg-white/[0.06]"
              >
                <IconTile
                  as={area.icon}
                  gradient={area.gradient}
                  outline={area.outline}
                  className="size-10 rounded-xl [&>svg]:size-5"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="text-q-body-md-medium text-foreground">
                    {area.title}
                  </span>
                  <span className="text-q-caption-sm-regular text-q-text-secondary">
                    {area.text}
                  </span>
                </span>
              </button>
            ))}
          </nav>
        )}

        <RecentPreview
          items={items}
          onOpenAll={() => onOpen({ kind: "all" })}
        />
      </div>
    </div>
  )
}

/** how far one scrolls on past the end of Home until „Alle ansehen“ opens (wheel pixels) */
const ZIEHEN_PX = 700

/** Home, right below the areas: the newest generations, edge to edge like the full list, coming
    in softly from the top and fading into black – only these few load. „Alle ansehen“ stays on
    screen without scrolling (pinned to the bottom until the preview is reached) and opens the
    whole list, which only then loads, row by row as one scrolls. */
function RecentPreview({
  items,
  onOpenAll,
}: {
  items: GalleryItem[]
  onOpenAll: () => void
}) {
  const recent = useMemo(
    () =>
      items
        .filter(
          (i) =>
            i.status === "ready" &&
            (i.kind === "image" ? i.src !== "" : i.kind === "video")
        )
        .slice(0, 24),
    [items]
  )
  const marked = useWatermark((state) => state.on)
  // Hendrik 19.11.2026: scrolling on down past the end opens „Alle ansehen“ – meanwhile its
  // border fills red from the bottom up; a pause lets it sink back
  const knopf = useRef<HTMLButtonElement>(null)
  const [zug, setZug] = useState(0)
  const oeffnen = useRef(onOpenAll)
  useEffect(() => {
    oeffnen.current = onOpenAll
  })
  const da = recent.length > 0
  useEffect(() => {
    if (!da) return
    let summe = 0
    let pause = 0
    const scroller = () => {
      for (let el = knopf.current?.parentElement; el; el = el.parentElement) {
        const y = getComputedStyle(el).overflowY
        if ((y === "auto" || y === "scroll") && el.scrollHeight > el.clientHeight)
          return el
      }
      return document.scrollingElement
    }
    const rad = (e: WheelEvent) => {
      const box = scroller()
      if (e.deltaY <= 0 || !box) {
        summe = 0
        setZug(0)
        return
      }
      if (box.scrollTop + box.clientHeight < box.scrollHeight - 2) return
      const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
      summe += e.deltaY * lines
      const anteil = Math.min(1, summe / ZIEHEN_PX)
      setZug(anteil)
      clearTimeout(pause)
      if (anteil >= 1) {
        summe = 0
        setZug(0)
        oeffnen.current()
        return
      }
      pause = window.setTimeout(() => {
        summe = 0
        setZug(0)
      }, 450)
    }
    window.addEventListener("wheel", rad, { passive: true })
    return () => {
      window.removeEventListener("wheel", rad)
      clearTimeout(pause)
    }
  }, [da])
  if (recent.length === 0) return null
  const runs = new Set(items.map((i) => i.runId)).size
  return (
    <>
      <section
        aria-label="Zuletzt erzeugt"
        // the column's gap is 48 px: half of it, so the pictures sit close under the areas; as wide
        // as the full list (16 px from the edge – the column keeps 24 px from sm on)
        className="relative -mt-6 max-h-[470px] self-stretch overflow-hidden sm:-mx-2"
      >
        {/* justified rows: every picture keeps its shape, rows fill the width; the top third
            comes in from transparent */}
        <div className="flex flex-wrap gap-1.5 [mask-image:linear-gradient(to_bottom,rgba(0,0,0,0.18),#000_33%)]">
          {recent.map((item) => {
            const ratio = item.width / item.height || 1
            return (
              <button
                key={item.id}
                type="button"
                onClick={onOpenAll}
                title={item.prompt || item.alt}
                aria-label={`Alle Generationen öffnen – ${item.alt}`}
                className="relative h-[200px] overflow-hidden rounded-xl bg-white/5"
                style={{ flexGrow: ratio, flexBasis: 200 * ratio }}
              >
                {item.kind === "video" && !item.src ? (
                  <video
                    src={item.videoSrc}
                    muted
                    playsInline
                    preload="metadata"
                    className="size-full object-cover"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- local results of the bridge
                  <img
                    src={item.src}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                  />
                )}
                {marked ? (
                  <span className="pointer-events-none absolute bottom-2 left-2 max-w-[80%] truncate rounded-full bg-black/50 px-2 py-0.5 text-[11px] font-semibold text-white/90 backdrop-blur-sm">
                    {watermarkLabel(item.modelLabel)}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-gradient-to-b from-transparent via-background/80 to-background"
        />
      </section>
      {/* pinned to the bottom of the screen until the preview is reached, then over its fade */}
      <div className="pointer-events-none sticky bottom-6 z-10 -mt-[104px] flex w-full justify-center">
        <button
          ref={knopf}
          type="button"
          onClick={onOpenAll}
          className="pointer-events-auto relative flex items-center gap-2 rounded-full border border-white/15 bg-black/60 px-5 py-2.5 text-sm font-medium text-foreground shadow-[0_8px_30px_-8px_rgba(0,0,0,0.9)] backdrop-blur-md transition-colors hover:border-white/30 hover:bg-black/80"
        >
          {/* scrolling on: the border fills red from the bottom up */}
          <span
            aria-hidden
            className="pointer-events-none absolute -inset-px rounded-full border-2 border-red-500 shadow-[0_0_16px_rgba(239,68,68,0.7)] transition-[clip-path,opacity] duration-150 ease-out"
            style={{
              clipPath: `inset(${(1 - zug) * 100}% 0 0 0)`,
              opacity: zug > 0 ? 1 : 0,
            }}
          />
          Alle ansehen
          <span className="text-q-text-tertiary tabular-nums">
            {runs.toLocaleString("de-DE")}
          </span>
        </button>
      </div>
    </>
  )
}

/** the way back, mirrored (Hendrik 26.11.2026): in „Alle Generationen“, scrolling on UP past the
    very top fills a red ring round „Schließen“ – the same ZIEHEN_PX, the same pause of 450 ms
    that lets it sink back; full, it closes and Home is back. Wheel and trackpad as on Home, a
    finger pulling down at the top too (letting go empties the ring). */
function useZurueckZiehen(
  root: RefObject<HTMLDivElement | null>,
  onClose: (() => void) | undefined
) {
  const [zug, setZug] = useState(0)
  const schliessen = useRef(onClose)
  useEffect(() => {
    schliessen.current = onClose
  })
  const an = onClose !== undefined
  useEffect(() => {
    if (!an) return
    let summe = 0
    let pause = 0
    let fingerY: number | null = null
    const scrollbar = (el: Element) => {
      const y = getComputedStyle(el).overflowY
      return (y === "auto" || y === "scroll") && el.scrollHeight > el.clientHeight
    }
    // the scroller under the pointer (inside the feed), else the feed's own list
    const scroller = (target: EventTarget | null) => {
      const box = root.current
      if (!box || !(target instanceof Node) || !box.contains(target)) return undefined
      for (
        let el = target instanceof Element ? target : target.parentElement;
        el && el !== box;
        el = el.parentElement
      )
        if (scrollbar(el)) return el
      for (const el of box.querySelectorAll("*")) if (scrollbar(el)) return el
      return null
    }
    const leeren = () => {
      summe = 0
      setZug(0)
    }
    const ziehen = (px: number) => {
      summe += px
      const anteil = Math.min(1, summe / ZIEHEN_PX)
      setZug(anteil)
      clearTimeout(pause)
      if (anteil >= 1) {
        leeren()
        fingerY = null
        schliessen.current?.()
        return
      }
      pause = window.setTimeout(leeren, 450)
    }
    const rad = (e: WheelEvent) => {
      const box = scroller(e.target)
      if (box === undefined) return
      if (e.deltaY >= 0) {
        leeren()
        return
      }
      if (box && box.scrollTop > 2) return
      const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
      ziehen(-e.deltaY * lines)
    }
    const fingerAn = (e: TouchEvent) => {
      fingerY = e.touches.length === 1 ? e.touches[0]!.clientY : null
    }
    const fingerZieht = (e: TouchEvent) => {
      if (fingerY === null || e.touches.length !== 1) return
      const y = e.touches[0]!.clientY
      const dy = y - fingerY
      fingerY = y
      const box = scroller(e.target)
      if (box === undefined) return
      if (dy <= 0) {
        leeren()
        return
      }
      if (box && box.scrollTop > 2) return
      // a finger travels less than a wheel: twice the weight
      ziehen(dy * 2)
    }
    const fingerWeg = () => {
      fingerY = null
      clearTimeout(pause)
      leeren()
    }
    window.addEventListener("wheel", rad, { passive: true })
    window.addEventListener("touchstart", fingerAn, { passive: true })
    window.addEventListener("touchmove", fingerZieht, { passive: true })
    window.addEventListener("touchend", fingerWeg, { passive: true })
    window.addEventListener("touchcancel", fingerWeg, { passive: true })
    return () => {
      window.removeEventListener("wheel", rad)
      window.removeEventListener("touchstart", fingerAn)
      window.removeEventListener("touchmove", fingerZieht)
      window.removeEventListener("touchend", fingerWeg)
      window.removeEventListener("touchcancel", fingerWeg)
      clearTimeout(pause)
    }
  }, [an, root])
  return zug
}

function FeedState({
  items,
  previewItems,
  title,
  dock,
  onDelete,
  empty,
  header,
  lead,
  heading,
  pick,
  overlay,
  onCancel,
  onReuse,
  scope,
  toTop,
  onlyMade,
  schalter,
  locked,
  onClose,
  vorschau,
  filter,
}: {
  items: GalleryItem[]
  previewItems: GalleryItem[]
  title: string
  /** opened from Home („Alle ansehen“): a red „Schließen“ back to Home instead of the dock –
      nothing is generated from the whole list */
  onClose?: () => void
  /** stops a generation that is still running or waiting */
  onCancel?: (item: GalleryItem) => void
  /** "Settings übernehmen": a result's model, prompt and settings back into the dock */
  onReuse?: (item: GalleryItem) => void
  /** the tool or model on show: switching it ends picking several in the feed */
  scope?: string
  /** goes up when the current tab is clicked again: the feed rolls back to the top */
  toTop?: number
  /** the generator's tab: switch to show only what it generated (not the tools' results) */
  onlyMade?: Parameters<typeof UserGenerations>[0]["onlyMade"]
  schalter?: Parameters<typeof UserGenerations>[0]["schalter"]
  /** shown instead of `title` above the feed */
  heading?: ReactNode
  /** Modell-Vorschau aus dem Modell-Menü (lib/studio/modell-vorschau.ts) */
  vorschau?: Parameters<typeof UserGenerations>[0]["vorschau"]
  /** neben der Überschrift: „Alle / Bilder / Videos“ und die Modelle (Alle Generationen) */
  filter?: ReactNode
  pick?: Parameters<typeof UserGenerations>[0]["pick"]
  overlay?: ReactNode
  dock: DockProps
  onDelete: (item: GalleryItem) => void
  empty?: { title: string; description: string }
  header?: ReactNode
  /** scrolls with the results, above them (a tool's drop fields) */
  lead?: ReactNode
  /** a tool that can't run here: only this, centred – no results, no dock */
  locked?: ReactNode
}) {
  const images = useMemo(() => heroImages(previewItems), [previewItems])
  const dockRef = useRef<HTMLDivElement>(null)
  const feedRef = useRef<HTMLDivElement>(null)
  const zug = useZurueckZiehen(feedRef, locked ? undefined : onClose)
  const [dockHeight, setDockHeight] = useState(180)
  useEffect(() => {
    const node = dockRef.current
    if (!node) return
    const observer = new ResizeObserver(() =>
      setDockHeight(node.getBoundingClientRect().height)
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  if (locked)
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-4 pb-6">
        {header ? <div className="pb-3">{header}</div> : null}
        <div className="flex flex-1 items-center justify-center">{locked}</div>
      </div>
    )
  return (
    <div
      ref={feedRef}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      // room an overlay on the feed leaves for the dock (EditOverlay)
      style={{ "--dock-space": `${dockHeight + 24}px` } as CSSProperties}
    >
      {/* The feed runs on behind the floating dock (soft fade, see the scrim below);
          its last row can still be scrolled clear of the dock. */}
      <div className="flex min-h-0 flex-1 flex-col px-4 pt-4">
        {header ? <div className="pb-3">{header}</div> : null}
        <UserGenerations
          items={items}
          title={heading ?? title}
          onDelete={onDelete}
          bottomInset={dockHeight + 24}
          lead={lead}
          pick={pick}
          overlay={overlay}
          onCancel={onCancel}
          onReuse={onReuse}
          scope={scope}
          toTop={toTop}
          onlyMade={onlyMade}
          schalter={schalter}
          vorschau={vorschau}
          filter={filter}
          emptyState={{
            images,
            title:
              empty?.title ??
              (title === "Alle Generationen"
                ? "Noch keine Generationen"
                : `Noch keine Generationen in „${title}“`),
            description:
              empty?.description ??
              "Beschreibe unten eine Idee und erzeuge das erste Ergebnis.",
          }}
        />
      </div>
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pt-24 pb-4"
        style={{
          // dims the tiles towards the dock without hiding them: beside the dock
          // (and above the gauges) they stay visible – darker since 20.11.2026, so the
          // dock stands out in front (Professor-Feedback)
          backgroundImage:
            "linear-gradient(to bottom, transparent 0%, color-mix(in oklab, var(--background) 80%, transparent) 40%, color-mix(in oklab, var(--background) 92%, transparent) 100%)",
        }}
      >
        {onClose ? (
          // where „Alle ansehen“ sat on Home: the way back
          <div ref={dockRef} className="flex justify-center pb-2">
            <button
              type="button"
              onClick={onClose}
              className="pointer-events-auto relative flex items-center gap-2 rounded-full bg-red-500 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_30px_-8px_rgba(0,0,0,0.9)] transition-colors hover:bg-red-600 focus-visible:ring-2 focus-visible:ring-red-300 focus-visible:outline-none"
            >
              {/* scrolling on up at the top: a red ring runs round the button – a little apart
                  from it, so it shows beside the red */}
              <svg
                aria-hidden
                className="pointer-events-none absolute -inset-[5px] size-[calc(100%+10px)] overflow-visible drop-shadow-[0_0_8px_rgba(239,68,68,0.7)] transition-opacity duration-150 ease-out"
                style={{ opacity: zug > 0 ? 1 : 0 }}
              >
                <rect
                  x="1"
                  y="1"
                  rx="9999"
                  ry="9999"
                  style={{ width: "calc(100% - 2px)", height: "calc(100% - 2px)" }}
                  pathLength={100}
                  fill="none"
                  className="stroke-red-500 transition-[stroke-dashoffset] duration-150 ease-out"
                  strokeWidth={2}
                  strokeDasharray="100 100"
                  strokeDashoffset={100 * (1 - zug)}
                />
              </svg>
              <X className="size-4" />
              Schließen
            </button>
          </div>
        ) : (
          <div
            ref={dockRef}
            // breiter, solange die Einstellungen sonst in eine zweite Zeile müssten (dock-breite.ts)
            data-dock-huelle
            className="w-full max-w-[calc(900px+var(--q-dock-mehr,0px))] lg:max-w-[calc(1240px+var(--q-dock-mehr,0px))]"
          >
            <StudioPromptBox
              {...dock}
              skin="glass"
              className="pointer-events-auto w-full"
            />
          </div>
        )}
      </div>
    </div>
  )
}

/** Which machine runs a model: this PC or the lab PC "kiste" ("cloud" = unknown model, shown nowhere). */
function machineOf(modelId: string): Machine | "cloud" {
  return MODELS.find((m) => m.id === modelId)?.info?.runsOn ?? "cloud"
}

const WORKSPACE_EMPTY: Record<
  WorkSurface,
  { title: string; description: string }
> = {
  image: {
    title: "Noch keine Bilder",
    description: "Beschreibe unten ein Bild und klicke auf Generate.",
  },
  video: {
    title: "Noch keine Videos",
    description: "Beschreibe unten, was im Video passieren soll.",
  },
  code: {
    title: "Noch kein Code",
    description:
      "Beschreibe unten eine Website, ein Spiel oder ein Programm – jede Idee wird ein eigenes Projekt.",
  },
  "3d": { title: "", description: "" },
}

/** Workspaces that have no model yet. */
const WORKSPACE_COMING: Record<WorkSurface, string> = {
  image: "Hier kommen bald weitere Bildmodelle dazu.",
  video:
    "Video auf dem Labor-PC kommt als Nächstes: Wan 2.2 14B (Text zu Video, Start- und Endbild) liegt auf kiste schon bereit.",
  code: "Code-Modelle für diesen Bereich kommen als Nächstes.",
  "3d": "Hier entstehen bald 3D-Objekte aus einem Bild, ganze Szenen aus Fotos und Figuren, die Bewegungen aus Videos übernehmen. Ergebnisse landen im Ordner KI-3D.",
}

export interface StudioTemplateProps {
  /** Product name in the sidebar header. */
  title?: string
  /** Hero headline above the dock. */
  headline?: string
}

/** the page open in this tab, kept over a reload (Hendrik 20.11.2026) */
const SEITE_KEY = "ki.studio-seite"
const SEITEN = new Set([
  "home",
  "all",
  "modell-galerie",
  "fashion",
  "workspace",
  "project",
  "translation",
  "vergleiche",
  "training",
  "music",
  "storage",
  "vocals",
  "claude-konsole",
])

export function StudioTemplate({
  title = "Studio",
  headline = "Aus Ideen werden Bilder, Videos und 3D",
}: StudioTemplateProps) {
  const [view, setView] = useState<StudioView>({ kind: "home" })
  // Klick auf den Stärken-Fächer im Modell-Menü: die Beispielgalerie des Modells; „Schließen“ führt zurück
  const galerieZurueck = useRef<StudioView>({ kind: "home" })
  const galerieMal = useGalerieOeffnen((state) => state.mal)
  useEffect(() => {
    const modelId = useGalerieOeffnen.getState().modelId
    if (!galerieMal || !modelId) return
    setView((jetzt) => {
      if (jetzt.kind !== "modell-galerie") galerieZurueck.current = jetzt
      return { kind: "modell-galerie", modelId }
    })
  }, [galerieMal])
  // Hendrik 20.11.2026: a reload (F5, Strg+F5) stays on the page being looked at – kept per tab
  // (sessionStorage), so a new tab still starts at Home
  const seiteGeladen = useRef(false)
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const roh = window.sessionStorage.getItem(SEITE_KEY)
        const alt = roh ? (JSON.parse(roh) as unknown) : null
        if (
          alt &&
          typeof alt === "object" &&
          SEITEN.has(String((alt as { kind?: unknown }).kind))
        )
          setView(alt as StudioView)
      } catch {
        // nothing kept or unreadable: Home as usual
      }
      seiteGeladen.current = true
    }, 0)
    return () => window.clearTimeout(t)
  }, [])
  useEffect(() => {
    if (!seiteGeladen.current) return
    try {
      window.sessionStorage.setItem(SEITE_KEY, JSON.stringify(view))
    } catch {
      // storage blocked: a reload starts at Home
    }
  }, [view])

  const [collapsed, setCollapsed] = useState(false)
  // Each category keeps its own text in the prompt box: Bild erzeugen, every tool, Video …
  // – switching to "Hintergrund entfernen" starts empty, and back again the old text is there.
  const [prompts, setPrompts] = useState<Record<string, string>>({})
  const [media, setMedia] = useState<MediaItem[]>([])
  const [canceling, setCanceling] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [editOpen, setEditOpen] = useState(false)

  const surface = useActive((s) => s.surface)
  const modelId = useActive((s) => s.model)
  const setActiveModel = useActive((s) => s.setModel)
  const settingsByModel = useSettings((s) => s.byModel)
  const setSetting = useSettings((s) => s.set)
  const projectsStore = useProjects()
  const uploads = useUploads((s) => s.items)
  const runs = useRuns()

  // The translation history is only for this sitting: once the window was closed (a new browser
  // session – a reload keeps the mark), the next start empties it.
  // the areas' own symbols and the models' pictures (Speichereinstellungen), kept on this PC
  useEffect(() => {
    void useStudioSymbols.getState().load()
  }, [])

  useEffect(() => {
    try {
      if (sessionStorage.getItem("ki.sitzung")) return
      sessionStorage.setItem("ki.sitzung", "1")
    } catch {
      return
    }
    void clearTranslationHistory().catch(() => {})
  }, [])

  // Projects come from the local bridge; refresh them like the history does – and the scenes
  // of the Text-zu-3D projects with them (their previews are the covers in the list).
  const scenes = useScenes((s) => s.scenes)
  useEffect(() => {
    const refresh = () => {
      void useProjects.persist.rehydrate()
      useScenes.getState().refresh()
    }
    refresh()
    const timer = window.setInterval(refresh, 15_000)
    window.addEventListener("focus", refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [])

  const surfaces = useMemo(
    () =>
      (["video", "image", "code"] as Surface[]).filter((s) =>
        MODELS.some((m) => m.surface === s)
      ),
    []
  )
  const workspace = view.kind === "workspace" ? view : null
  // MODELS grows when the bridge unlocks a new model file: `autoVersion` recomputes the lists.
  const autoVersion = useAutoModels((state) => state.version)
  const applyAutoModels = useAutoModels((state) => state.apply)
  useEffect(() => {
    const refresh = () =>
      void loadAutoModels()
        .then((answer) =>
          applyAutoModels(parseAutoModels(answer), parseFaehigkeiten(answer))
        )
        .catch(() => undefined)
    refresh()
    const timer = window.setInterval(refresh, 20_000)
    window.addEventListener("focus", refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [applyAutoModels])
  const workspaceModels = useMemo(
    () =>
      workspace
        ? MODELS.filter(
            (m) =>
              m.surface === workspace.surface &&
              m.info?.runsOn === workspace.machine &&
              !m.hidden
          ).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- autoVersion: MODELS changed
    [workspace, autoVersion]
  )
  const models = useMemo(
    () =>
      workspaceModels.length
        ? workspaceModels
        : MODELS.filter((m) => m.surface === surface && !m.hidden).sort(
            (a, b) => (a.order ?? 0) - (b.order ?? 0)
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- autoVersion: MODELS changed
    [surface, workspaceModels, autoVersion]
  )
  const model = useMemo(() => {
    try {
      return getModel(modelId)
    } catch {
      return models[0] ?? MODELS[0]!
    }
  }, [modelId, models])
  // Another model: the pictures move to the roles it takes (a reference becomes Krea's "Vorlage"),
  // only the first N stay (N = its maximum) – no stale picture shows an error while typing.
  const fittedMedia = fitMediaToModel(model, media)
  if (fittedMedia !== media) setMedia(fittedMedia)
  const prompt = prompts[promptCategory(model)] ?? ""
  const setPromptOf = (entry: ModelEntry, text: string) =>
    setPrompts((all) => ({ ...all, [promptCategory(entry)]: text }))
  const setPrompt = (text: string) => setPromptOf(model, text)
  const settings = useMemo(
    () => settingsByModel[model.id] ?? {},
    [settingsByModel, model.id]
  )
  // Vivix W1.2: „Start-/Endbild“ oder „Referenzen“, wie im Dock gewählt (solange kein Bild drin ist)
  const eingabeWahl = useEingabeWahl((state) => state.gewaehlt)
  const inputMode = inferInputMode(model, media, eingabeWahl[model.id])
  // Only ticked settings apply ("Workflow & Einstellungen"); the rest run at the default.
  const shownSettings = useShownSettings(model)
  const appliedSettings = useMemo(() => {
    const applied = effectiveSettings(model, settings, shownSettings)
    // Code: Website / Spiel / Code is chosen in the bar at the top, so it always applies
    const preset = model.settings.preset
    if (model.surface === "code" && preset?.type === "enum")
      applied.preset = settings.preset ?? preset.default
    return applied
  }, [model, settings, shownSettings])
  const promptLanguage = usePromptLanguage((state) => state.language)
  // Code, "Weiterbauen": the result the next request changes (see the effects below)
  const codeBasis = useCodeBasis((state) => state.basis)
  const setCodeBasis = useCodeBasis((state) => state.setBasis)
  const basisUrl = model.surface === "code" ? codeBasis?.url : undefined
  const prepared = useMemo(() => {
    try {
      const plane: GenerationPlane = {
        model: model.id,
        inputMode,
        prompt: { text: prompt.trim() },
        media: groupMedia(media),
        settings: parseSettings(model, appliedSettings),
        translate: hasPromptLanguage(model)
          ? translatesPrompt(model, promptLanguage)
          : undefined,
        ...(basisUrl ? { basis: basisUrl } : {}),
      }
      toPlatform(plane)
      return { plane, error: null }
    } catch (caught) {
      return {
        plane: null,
        error: caught instanceof Error ? caught.message : String(caught),
      }
    }
  }, [
    inputMode,
    media,
    model,
    prompt,
    appliedSettings,
    promptLanguage,
    basisUrl,
  ])

  // everything, also what the workflows made – their projects show them
  const allGalleryItems = useMemo(
    () => runs.records.flatMap(runToGalleryItems),
    [runs.records]
  )
  // the feeds and pickers without the workflows' pictures: those are in the workflows and their
  // folders already, and their many comparisons would fill the strips (Hendrik 21.11.2026)
  const galleryItems = useMemo(
    () => allGalleryItems.filter((item) => !item.werkstatt),
    [allGalleryItems]
  )
  const libraryItems = useMemo(
    () => [
      ...uploads,
      ...runs.records.filter((r) => !r.werkstatt).flatMap(runToLibraryItems),
    ],
    [runs.records, uploads]
  )
  const byProject = useMemo(() => {
    const map = new Map<string, GalleryItem[]>()
    for (const item of allGalleryItems) {
      if (!item.projectId) continue
      map.set(item.projectId, [...(map.get(item.projectId) ?? []), item])
    }
    return map
  }, [allGalleryItems])
  const projects = useMemo<MyProjectsProject[]>(
    () =>
      projectsStore.projects.map((p) => {
        if (p.art === "3d") {
          // Text zu 3D: the scene's preview as the cover, its steps as the count
          const scene = scenes.find((s) => s.id === p.id)
          return {
            id: p.id,
            name: p.name,
            generationCount: scene?.schritte ?? 0,
            updatedAt: p.updatedAt,
            pinned: p.pinned,
            hidden: p.hidden,
            ...(scene?.vorschau ? { cover: scene.vorschau } : {}),
          }
        }
        const items = byProject.get(p.id) ?? []
        const cover = items.find(
          (i) => i.kind === "image" && i.status === "ready" && i.src !== ""
        )?.src
        return {
          id: p.id,
          name: p.name,
          generationCount: new Set(items.map((i) => i.runId)).size,
          updatedAt: p.updatedAt,
          pinned: p.pinned,
          hidden: p.hidden,
          ...(cover ? { cover } : {}),
        }
      }),
    [byProject, projectsStore.projects, scenes]
  )
  const sceneProject =
    view.kind === "project"
      ? projectsStore.projects.find(
          (p) => p.id === view.projectId && p.art === "3d"
        )
      : undefined
  // Text zu 3D: projects are made and opened from the 3D area
  const threeDProjects = {
    onOpenProject: (id: string) => setView({ kind: "project", projectId: id }),
    onCreateProject: (name: string) => projectsStore.create(name, "3d").id,
    onDiscardProject: (id: string) => projectsStore.remove(id),
  }
  const selectedProject =
    view.kind === "project"
      ? projects.find((p) => p.id === view.projectId)
      : undefined
  const visibleItems =
    view.kind === "project"
      ? (byProject.get(view.projectId) ?? [])
      : galleryItems
  // „Alle Generationen“: Alle / Bilder / Videos und rechts davon ein einzelnes Modell (Hendrik 03.12.2026)
  const [alleArt, setAlleArt] = useState<GenerationenArt>("alle")
  const [alleModell, setAlleModell] = useState<string | null>(null)
  const alleModelle = useMemo(() => {
    const benutzt = new Set(
      galleryItems
        .filter((i) => alleArt === "alle" || i.kind === alleArt)
        .map((i) => i.modelId)
    )
    return MODELS.filter((m) => !m.tool && benutzt.has(m.id))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((m) => ({ id: m.id, name: kiBildModellName(m) }))
  }, [galleryItems, alleArt])
  const alleItems = useMemo(
    () =>
      galleryItems.filter(
        (i) =>
          (alleArt === "alle" || i.kind === alleArt) &&
          (!alleModell || i.modelId === alleModell)
      ),
    [galleryItems, alleArt, alleModell]
  )

  const generating = runs.running.length > 0
  // Pictures, videos and code on this PC join the bridge's waiting list, one after another on
  // the card: Generate stays Generate while something runs – in this area or any other, which
  // all stay open meanwhile. Only the cloud waits for its own running job (Generate → Cancel);
  // what runs on this PC never holds it up, and its Cancel never stops what runs here.
  const queues = (modelId: string, kind: string) =>
    machineOf(modelId) === "local" &&
    (kind === "image" || kind === "video" || kind === "code")
  const waitsFor = runs.running.filter((r) => !queues(r.modelId, r.surface))
  const dockBusy = !queues(model.id, model.surface) && waitsFor.length > 0
  // The Fashion-Werkstatt runs its steps through the same queue: while it works, it owns them
  const workshop = useWorkshopRun((state) => state.run)
  // Runde 6: workflows waiting for the running one – the workshop stays loaded, it starts them
  const ablaufWartet = useAblaufReihe((state) => state.reihe.length > 0)
  const vocalsJob = useVocalsJob((state) => currentVocals(state.jobs))
  const vocalsProgress = useVocalsJob((state) => state.progress)
  // after a reload: what the bridge still speaks or writes down shows up again
  useEffect(() => resumeVocals(), [])
  // Musik likewise: the song being made, with its bar on the Musik row
  const musicJob = useMusicJob((state) => currentMusic(state.jobs))
  const musicProgress = useMusicJob((state) => state.progress)
  useEffect(() => resumeMusic(), [])
  // 3D too: a model being built shows up again right away, not only when 3D is opened
  useEffect(() => resumeThreeD(), [])
  useRenderQueuePolling(
    runs.running.some((r) => machineOf(r.modelId) === "local") ||
      workshop !== null
  )
  const queueRunning = useRenderQueue((state) => state.running)
  const waitingIds = useRenderQueue((state) => state.waiting)

  // "Aktuellen Workflow anzeigen": the bridge builds the workflow of the current choice and the
  // ComfyUI window (extension ki-studio-workflow) loads it. Once that window is open, every change
  // here updates it – except while generating, when it shows the running job live.
  const [workflowFollow, setWorkflowFollow] = useState(false)
  const runsLocally = model.info?.runsOn === "local"
  // Like prepared.plane, but also before a prompt or image is in (the bridge fills those in).
  const previewPlane = useMemo<GenerationPlane>(
    () => ({
      model: model.id,
      inputMode,
      prompt: { text: prompt.trim() },
      media: groupMedia(media),
      settings: appliedSettings,
    }),
    [model.id, inputMode, prompt, media, appliedSettings]
  )
  const workflowControls = useMemo<WorkflowControls | undefined>(
    () =>
      runsLocally
        ? {
            load: async () =>
              parseWorkflowPreview(await previewWorkflow(previewPlane)),
            show: () => {
              setWorkflowFollow(true)
              openWorkflowWindow()
            },
            save: async (reveal) => {
              const saved = (await saveCurrentWorkflow(reveal)) as {
                pfad?: unknown
              }
              return typeof saved?.pfad === "string" ? saved.pfad : ""
            },
          }
        : undefined,
    [runsLocally, previewPlane]
  )
  useEffect(() => {
    if (!workflowFollow || generating || !runsLocally) return
    if (model.surface === "code") return
    const timer = window.setTimeout(
      () => void previewWorkflow(previewPlane).catch(() => undefined),
      700
    )
    return () => window.clearTimeout(timer)
  }, [workflowFollow, generating, previewPlane, runsLocally, model.surface])
  // a tool too big for this card (it shows a lock) can be chosen, but not run
  const system = useSystem()
  const cardGb = system?.gpu ? nominalGb(system.gpu.vram[1]) : null
  const locked = lockReason(model, cardGb)
  const canGenerate =
    !locked &&
    prepared.plane !== null &&
    (prompt.trim().length > 0 || media.length > 0)
  const missingRequiredInput =
    model.requiredRoles?.some(
      (role) => !media.some((item) => item.role === role)
    ) ||
    (model.requirePrompt && !prompt.trim())

  const handleGenerate = useCallback(() => {
    if (!canGenerate || dockBusy || !prepared.plane) return
    setLocalError(null)
    // A code run outside a project starts its own coding session (project), named after the prompt.
    // Building on a result: the new version joins that result's project.
    const building = model.surface === "code" ? codeBasis : null
    const sessionId =
      view.kind !== "project" &&
      model.surface === "code" &&
      !building?.projectId
        ? projectsStore.create(projectNameFromPrompt(prompt)).id
        : undefined
    const projectId =
      view.kind === "project"
        ? view.projectId
        : (building?.projectId ?? sessionId)
    void runs.submit(prepared.plane, projectId).then((record) => {
      if (!record) {
        if (sessionId) projectsStore.remove(sessionId)
        return
      }
      // its new version becomes the basis once it is there
      if (building) setCodeBasis({ ...building, projectId, runId: record.id })
      if (sessionId) setView({ kind: "project", projectId: sessionId })
      if (projectId) projectsStore.touch(projectId)
    })
  }, [
    canGenerate,
    codeBasis,
    dockBusy,
    model.surface,
    prepared.plane,
    projectsStore,
    prompt,
    runs,
    setCodeBasis,
    view,
  ])

  // Code: in a project the newest finished version is what the next request changes – unless
  // one started anew there (the × on the notice). A version being made becomes the basis once
  // it is there; failing, the old basis stays.
  const [freshIn, setFreshIn] = useState<string | null>(null)
  useEffect(() => {
    const pending = codeBasis?.runId
      ? runs.records.find((r) => r.id === codeBasis.runId)
      : undefined
    if (codeBasis?.runId && pending && pending.status !== "running") {
      setCodeBasis(
        pending.status === "completed" && pending.urls[0]
          ? { ...codeBasis, url: pending.urls[0], runId: undefined }
          : { ...codeBasis, runId: undefined }
      )
      return
    }
    if (view.kind !== "project" || freshIn === view.projectId) return
    if (codeBasis?.projectId === view.projectId) return
    const newest = runs.records
      .filter(
        (r) =>
          r.projectId === view.projectId &&
          r.surface === "code" &&
          r.status === "completed" &&
          r.urls[0]
      )
      .sort((a, b) => b.createdAt - a.createdAt)[0]
    if (newest) {
      setCodeBasis({
        url: newest.urls[0]!,
        title: newest.prompt || "Code",
        projectId: view.projectId,
      })
      // the page is changed with the model it was built with
      setActiveModel(newest.modelId)
    }
  }, [codeBasis, freshIn, runs.records, setActiveModel, setCodeBasis, view])
  const basisNotice =
    model.surface === "code" && codeBasis ? (
      <div className="mx-1 mb-1 flex min-w-0 items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs text-primary">
        <Hammer className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          Du baust weiter an: „{codeBasis.title}“
          {codeBasis.runId ? " – die neue Fassung entsteht …" : ""}
        </span>
        <button
          type="button"
          onClick={() => {
            if (view.kind === "project") setFreshIn(view.projectId)
            setCodeBasis(null)
          }}
          title="Nicht weiterbauen – der nächste Auftrag beginnt neu"
          aria-label="Nicht weiterbauen"
          className="flex size-5 shrink-0 items-center justify-center rounded-full text-red-400 hover:bg-red-500 hover:text-black"
        >
          <X className="size-3.5" strokeWidth={2.5} />
        </button>
      </div>
    ) : null

  const handleCancel = useCallback(() => {
    if (!dockBusy || canceling) return
    setCanceling(true)
    // only the job the dock waits for – a queued one is stopped on its own tile or in the sidebar
    void Promise.all(waitsFor.map((r) => runs.cancel(r.id))).finally(() =>
      setCanceling(false)
    )
  }, [canceling, dockBusy, runs, waitsFor])

  // "Settings übernehmen" on a result: its model, prompt and settings back into the dock –
  // the settings that differ from the default also get their pill there, so they apply
  const setShown = useDockSettings((state) => state.setShown)
  const [feedToTop, setFeedToTop] = useState(0)
  const reuseSettings = (item: GalleryItem) => {
    const run = runs.records.find((record) => record.id === item.runId)
    if (!run || !MODELS.some((m) => m.id === run.modelId)) return
    const target = getModel(run.modelId)
    const values = Object.fromEntries(
      Object.entries(run.settings).filter(([key]) => key in target.settings)
    )
    setActiveModel(target.id)
    setPromptOf(target, run.prompt)
    setSetting(target.id, values)
    const changed = Object.keys(values).filter(
      (key) => values[key] !== target.settings[key]!.default
    )
    const shown =
      useDockSettings.getState().shown[target.id] ?? defaultShown(target)
    setShown(target.id, [...new Set([...shown, ...changed])])
  }

  // setModel derives the surface from the model, so switching surface = picking its first model.
  const changeSurface = (next: Surface) => {
    const first = MODELS.find((m) => m.surface === next)
    if (first) setActiveModel(first.id)
  }

  // A workspace offers only its own models: switch to the first one when coming from elsewhere.
  useEffect(() => {
    const first = workspaceModels[0]
    if (first && !workspaceModels.some((m) => m.id === modelId))
      setActiveModel(first.id)
  }, [modelId, setActiveModel, workspaceModels])

  const activeTool = model.tool?.id
  // the switch above the feed, per area and kept across sessions: off shows everything mixed;
  // on, Bild and Video show only what their generators made (not the tools' results), Code only
  // the kind chosen above (Website, Spiel or Code)
  const onlyOf = useFeedFilter((state) => state.only)
  const toggleOnly = useFeedFilter((state) => state.toggleOnly)
  const onlyMade = !!workspace && !!onlyOf[workspace.surface]
  const codeKind = String(appliedSettings.preset ?? "Website")
  const workspaceItems = useMemo(
    () =>
      workspace
        ? runs.records
            .filter(
              (r) =>
                // not what the workflows made (Hendrik 21.11.2026)
                !r.werkstatt &&
                r.surface === workspace.surface &&
                (machineOf(r.modelId) === workspace.machine ||
                  // Ausnahme: Demo-Videos von kiste auch auf „Dieser PC“ zeigen (Hendrik 10.12.2026)
                  (r.settings.demo === true && workspace.machine === "local")) &&
                // Vivix: „Video W1.2“ und „Avatar A1“ zeigen je nur ihre eigenen Videos (Hendrik 08.12.2026)
                (workspace.machine !== "vivix" || r.modelId === model.id) &&
                // A tool's tab shows only what that tool made; "Bild erzeugen" and "Bild
                // bearbeiten" (pick any picture to edit) show everything.
                (!activeTool ||
                  activeTool === "bearbeiten" ||
                  runTool(r.modelId) === activeTool) &&
                // "Nur erzeugte": on the generator's tab, without what the tools made
                !(onlyMade && !activeTool && runTool(r.modelId)) &&
                // "Nur Webseiten" …: Code shows only the kind chosen above
                !(
                  onlyMade &&
                  workspace.surface === "code" &&
                  String(r.settings.preset ?? "Website") !== codeKind
                )
            )
            // Demo-Videos (settings.demo) ganz unten, nicht zwischen den eigenen (Hendrik 10.12.2026)
            .sort((a, b) => Number(a.settings.demo === true) - Number(b.settings.demo === true))
            .flatMap(runToGalleryItems)
        : [],
    [runs.records, workspace, activeTool, onlyMade, codeKind, model.id]
  )
  // Modell-Vorschau: Maus auf dem Stärken-Fächer im Modell-Menü → die eigenen Bilder dieses Modells
  // die Schalter über der Galerie: Modell-Wasserzeichen und (Vivix) Kosten in Euro
  const watermarkOn = useWatermark((state) => state.on)
  const setWatermarkOn = useWatermark((state) => state.setOn)
  const euroAn = useEuroAnzeige((state) => state.an)
  const setEuroAn = useEuroAnzeige((state) => state.setAn)
  // KI-Kiste: in der Code-Fläche umschalten zwischen „Neue Seite“ (Code-Modelle) und der Website-Werkstatt (Ordner)
  const [websiteOrdner, setWebsiteOrdner] = useState(false)
  const vorschauModell = useModellVorschau((state) => state.modelId)
  const vorschauMal = useModellVorschau((state) => state.mal)
  const vorschauZeigen = useModellVorschau((state) => state.zeigen)
  const vorschauLoesen = useModellVorschau((state) => state.loesen)
  // die festen Beispielbilder (~/ki-studio/Modell-Vorschau, Hendrik 04.12.2026) vor dem eigenen Verlauf
  const galerieBilder = useGalerieBilder(vorschauModell)
  const modellVorschau = useMemo(() => {
    if (!vorschauModell) return null
    const name = kiBildModellName(MODELS.find((m) => m.id === vorschauModell))
    const alle = runs.records
      .filter((r) => r.modelId === vorschauModell && !r.werkstatt)
      .flatMap(runToGalleryItems)
      .filter((item) => item.status === "ready")
    // sonst nur Hendriks Favoriten aus dem Verlauf (03.12.2026) – gelöschte Renders fallen so heraus
    const items = galerieBilder?.length
      ? galerieAlsKacheln(vorschauModell, name, galerieBilder)
      : nurFavoriten(alle)
    if (!items.length) return null
    return {
      key: `${vorschauModell}-${vorschauMal}`,
      titel: `${name} Generierungen`,
      items,
    }
  }, [vorschauModell, vorschauMal, runs.records, galerieBilder])
  // Running generations light up their workspace; the others stay visible but locked meanwhile.
  // Steps of the Fashion-Werkstatt light up its own row, not "Bild".
  const ownRuns = runs.running.filter((r) => !workshop?.runIds.includes(r.id))
  const busy = [
    ...ownRuns.flatMap((r) => {
      const machine = machineOf(r.modelId)
      return machine === "cloud" ? [] : [workspaceKey(machine, r.surface)]
    }),
    ...(workshop ? [WORKSHOP_KEY] : []),
  ]
  // The X on a busy workspace in the sidebar: stop the job running there right now (the
  // next one from the waiting list then starts) and take its tile away.
  const cancelRunning = (key: string) => {
    if (key === WORKSHOP_KEY) return workshop?.stop()
    const here = ownRuns.filter((r) => {
      const machine = machineOf(r.modelId)
      return machine !== "cloud" && workspaceKey(machine, r.surface) === key
    })
    // the one computing now, not one still waiting in the list
    const job =
      here.find((r) => r.requestId === queueRunning?.id) ??
      here.find((r) => !(r.requestId in waitingIds)) ??
      here[0]
    if (!job) return
    // only once it is really stopped – otherwise ComfyUI keeps computing a run nobody sees
    void runs.cancel(job.id).then((stopped) => {
      if (stopped) runs.remove(job.id)
    })
  }
  // the running job's estimated progress, as a bar on its workspace in the sidebar – a new bar
  // for every job – and how many of the jobs started one after another there are done
  const runningJob =
    queueRunning && ownRuns.find((r) => r.requestId === queueRunning.id)
  const progress: Record<string, number> =
    runningJob && queueRunning
      ? {
          [workspaceKey("local", runningJob.surface)]: queueRunning.fortschritt,
        }
      : {}
  const progressJob: Record<string, string> = runningJob
    ? { [workspaceKey("local", runningJob.surface)]: runningJob.id }
    : {}
  const counts = useBatchCounts(
    ownRuns.flatMap((r) => {
      const machine = machineOf(r.modelId)
      return machine === "cloud"
        ? []
        : [[workspaceKey(machine, r.surface), r.id] as const]
    })
  )
  // the workshop: one bar per step – from the queue when the step waits there, otherwise its own
  // estimate – and "1 von 3" over the steps of the run
  const step = workshop?.step
  if (step) {
    const fromQueue =
      step.requestId !== undefined && queueRunning?.id === step.requestId
        ? queueRunning.fortschritt
        : undefined
    const value = fromQueue ?? step.progress
    if (value !== undefined) progress[WORKSHOP_KEY] = value
    progressJob[WORKSHOP_KEY] = step.id
  }
  // how many jobs each workspace still has open – „Bild“ shows the number (Runde 5 Punkt 23)
  const offen: Record<string, number> = {}
  for (const r of ownRuns) {
    const machine = machineOf(r.modelId)
    if (machine === "cloud") continue
    const key = workspaceKey(machine, r.surface)
    offen[key] = (offen[key] ?? 0) + 1
  }
  const batch = workshop
    ? {
        ...counts,
        [WORKSHOP_KEY]: { done: workshop.done, total: workshop.total },
      }
    : counts

  const dock: DockProps = {
    notice: basisNotice,
    adjusting: model.surface === "code" && !!codeBasis,
    aside: <SystemPanel />,
    workflow: workflowControls,
    surfaces: workspaceModels.length ? [workspaceModels[0]!.surface] : surfaces,
    surface,
    onSurfaceChange: changeSurface,
    // Tools are picked in the tool bar: the picker lists the generators, or – while a
    // tool is in use – the AI models that tool can run on.
    models: model.tool
      ? models.filter((m) => m.tool?.id === model.tool!.id)
      : models.filter((m) => !m.tool),
    model,
    onModelChange: (id) => {
      setLocalError(null)
      setActiveModel(id)
    },
    settings,
    onSettingChange: (key, value) => setSetting(model.id, { [key]: value }),
    inputMode,
    media,
    onMediaAdd: (role: MediaRole | "auto", selection: AssetSelection[]) => {
      const selected = selection.map((item) => ({
        id: item.id,
        url: item.src,
        kind: item.kind,
        name: item.name,
      }))
      const roles = inputRoles(model, inputMode)
      const next =
        role === "auto"
          ? mergeReferences(media, selected, roles)
          : mergeMedia(
              media,
              role,
              selected.map((item) => ({ ...item, role })),
              roles[role] ?? 0,
              model
            )
      setLocalError(null)
      setMedia(next)
    },
    // Dropped/pasted images: a free image generator switches to "Bild bearbeiten" on the same
    // machine; then the first image fills an empty source/start/end slot, the rest become references.
    onMediaDrop: (selection) => {
      const takesImages = (m: typeof model) =>
        ["source", "start", "end", "reference"].some(
          (role) => (m.roles[role as MediaRole] ?? 0) > 0
        )
      let target = model
      if (!takesImages(target) && target.surface === "image") {
        const edit = MODELS.find(
          (m) =>
            m.tool?.id === "bearbeiten" &&
            m.info?.runsOn === (target.info?.runsOn ?? "local")
        )
        if (edit) {
          target = edit
          setActiveModel(edit.id)
        }
      }
      const roles = inputRoles(
        target,
        inferInputMode(target, media, eingabeWahl[target.id])
      )
      let next = target.id === model.id ? media : []
      try {
        for (const item of selection) {
          const base = {
            id: item.id,
            url: item.src,
            kind: item.kind,
            name: item.name,
          }
          const slot = (["source", "start", "end"] as const).find(
            (role) =>
              (roles[role] ?? 0) > 0 &&
              roleKind(role, target) === item.kind &&
              !next.some((entry) => entry.role === role)
          )
          next = slot
            ? mergeMedia(next, slot, [{ ...base, role: slot }], 1, target)
            : mergeReferences(next, [base], roles)
        }
        setLocalError(null)
      } catch (caught) {
        setLocalError(caught instanceof Error ? caught.message : String(caught))
      }
      setMedia(next)
    },
    onMediaRemove: (id) => {
      setLocalError(null)
      setMedia((current) => current.filter((item) => item.id !== id))
    },
    onMediaChange: (update) => {
      setLocalError(null)
      setMedia(update)
    },
    onMediaRoleChange: (id, role) => {
      try {
        setMedia(changeImageRole(model, media, id, role))
        setLocalError(null)
      } catch (caught) {
        setLocalError(
          caught instanceof Error
            ? caught.message
            : "Die Rolle des Bildes ließ sich nicht ändern."
        )
      }
    },
    library: { items: libraryItems, onUpload: uploadAsset },
    prompt,
    onPromptChange: setPrompt,
    onGenerate: handleGenerate,
    onCancel: handleCancel,
    generating: dockBusy,
    canceling,
    generateDisabled: !canGenerate,
    disabledReason: locked ?? prepared.error ?? undefined,
    error:
      localError ??
      runs.error ??
      (!missingRequiredInput && media.length > 0 ? prepared.error : null) ??
      undefined,
  }

  // Bild bearbeiten: pick one of the pictures (or add one) – the edit window opens over the feed.
  const editing = model.tool?.id === "bearbeiten"
  const editSource = editing
    ? media.find((item) => item.role === "source")
    : undefined
  const resolveUrl: ResolveUrl = (url) => {
    const known = libraryItems.find((entry) => entry.src === url)
    if (known) return known
    const shown = workspaceItems.find(
      (item) => item.src === url && item.status === "ready"
    )
    return shown
      ? { id: shown.id, src: shown.src, kind: "image", name: shown.alt }
      : undefined
  }
  const pickForEdit = (selection: AssetSelection) => {
    if (selection.src !== editSource?.url)
      dock.onMediaAdd("source", [selection])
    setEditOpen(true)
  }
  const closeEdit = () => {
    if (editSource) dock.onMediaRemove(editSource.id)
    setEditOpen(false)
  }
  const editDock: DockProps = editing
    ? {
        ...dock,
        // the window steps aside once it runs, so the new picture shows in the feed
        onGenerate: () => {
          if (dock.generateDisabled || dock.generating) return
          dock.onGenerate()
          setEditOpen(false)
        },
      }
    : dock

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <StudioSidebar
        title={title}
        logo={
          // eslint-disable-next-line @next/next/no-img-element -- Small static avatar does not need an image proxy.
          <img
            src="/profilbild.jpg"
            alt=""
            className="size-full object-cover"
          />
        }
        view={view}
        onViewChange={setView}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        busy={busy}
        progress={progress}
        progressJob={progressJob}
        batch={batch}
        offen={offen}
        onCancel={cancelRunning}
        vocals={
          vocalsJob
            ? { job: vocalsJob.id, progress: vocalsProgress[vocalsJob.id] ?? 0 }
            : undefined
        }
        onCancelVocals={() => stopVocals()}
        music={
          musicJob
            ? { job: musicJob.id, progress: musicProgress[musicJob.id] ?? 0 }
            : undefined
        }
        onCancelMusic={() => stopMusic()}
      />
      <main className="relative flex min-w-0 flex-1 flex-col">
        {view.kind === "fashion" || workshop || ablaufWartet ? (
          <div className={view.kind === "fashion" ? "contents" : "hidden"}>
            <FashionWorkshop
              records={runs.records}
              submit={(plane, werkstatt) =>
                runs.submit(plane, undefined, true, werkstatt)
              }
              cancel={(id) => runs.cancel(id).then(() => undefined)}
              library={libraryItems}
              upload={uploadAsset}
            />
          </div>
        ) : null}
        {workspace?.surface === "3d" && workspace.machine === "local" ? (
          // 3D on this PC: its own page like Vocals (Bild zu 3D, Bewegung, Text zu 3D)
          <ThreeDWorkspace
            upload={uploadAsset}
            library={libraryItems}
            {...threeDProjects}
          />
        ) : workspace?.surface === "code" &&
          workspace.machine === "local" &&
          (!AUF_KISTE || websiteOrdner) ? (
          // Code on this PC: the Code-Werkstatt (a website folder, reviewed and changed by a small local model).
          // Auf kiste nur über den Schalter „Website-Ordner“, sonst bleibt dort die Code-Fläche mit den Code-Modellen.
          AUF_KISTE ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="flex justify-end px-6 pt-3">
                <button
                  type="button"
                  onClick={() => setWebsiteOrdner(false)}
                  className="rounded-full border border-white/10 px-3 py-1 text-q-body-sm-regular text-q-text-secondary hover:bg-white/8 hover:text-foreground"
                  title="Zurück zur Code-Fläche: neue Seite mit einem Code-Modell"
                >
                  ← Neue Seite (Code-Modelle)
                </button>
              </div>
              <CodeWerkstatt />
            </div>
          ) : (
            <CodeWerkstatt />
          )
        ) : workspace ? (
          (() => {
            const machineTitle = MACHINES.find(
              (m) => m.id === workspace.machine
            )!.title
            const surfaceTitle = WORK_SURFACES.find(
              (w) => w.id === workspace.surface
            )!.title
            // This PC's load lives in the gauges beside Generate; only the lab PC
            // keeps its status line (with start/stop of its Studio-ComfyUI).
            const stats =
              workspace.machine === "labor" ? (
                <MachineStats
                  key={workspace.machine}
                  machine={workspace.machine}
                  title={machineTitle}
                  count={new Set(workspaceItems.map((i) => i.runId)).size}
                />
              ) : null
            return workspaceModels.length ? (
              <FeedState
                items={workspaceItems}
                previewItems={galleryItems}
                vorschau={modellVorschau}
                scope={promptCategory(model)}
                toTop={feedToTop}
                onlyMade={
                  activeTool
                    ? undefined
                    : {
                        on: onlyMade,
                        onToggle: () => toggleOnly(workspace.surface),
                        ...ONLY_SWITCH[workspace.surface](codeKind, onlyMade),
                      }
                }
                schalter={[
                  // das Modell-Wasserzeichen auf den Kacheln, auch in den Speichereinstellungen (Hendrik 09.12.2026)
                  ...(workspace.surface === "image" || workspace.surface === "video"
                    ? [
                        {
                          on: watermarkOn,
                          onToggle: () => setWatermarkOn(!watermarkOn),
                          label: "Wasserzeichen",
                          title: watermarkOn
                            ? "Gerade mit Modellnamen auf den Kacheln – klicken zum Ausblenden"
                            : "Klicken: auf jeder Kachel steht, welches Modell sie gemacht hat",
                        },
                      ]
                    : []),
                  // KI-Kiste: die Website-Werkstatt (Ordner prüfen und ändern) neben der Code-Fläche
                  ...(AUF_KISTE && workspace.surface === "code" && workspace.machine === "local"
                    ? [
                        {
                          on: false,
                          onToggle: () => setWebsiteOrdner(true),
                          label: "Website-Ordner",
                          title: "Klicken: Website-Werkstatt – einen Website-Ordner mit einem Code-Modell prüfen und ändern",
                        },
                      ]
                    : []),
                  // Vivix-Cloud: was jedes Video ungefähr gekostet hat
                  ...(workspace.machine === "vivix"
                    ? [
                        {
                          on: euroAn,
                          onToggle: () => setEuroAn(!euroAn),
                          label: "In Euro",
                          title: euroAn
                            ? "Gerade mit ungefähren Kosten je Video – klicken zum Ausblenden"
                            : "Klicken: auf jedem Video steht, was es ungefähr in Euro gekostet hat",
                          // daneben: was der letzte Kauf gekostet hat – daraus der Preis je Credit
                          extra: euroAn ? <EuroKaufKnopf /> : null,
                        },
                      ]
                    : []),
                ]}
                heading={
                  editing ? (
                    editSource ? (
                      <span className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditOpen(true)}
                          className="text-primary"
                        >
                          Bild bearbeiten
                        </button>
                        <button
                          type="button"
                          aria-label="Zurück zu Bild auswählen"
                          title="Zurück zu Bild auswählen"
                          onClick={closeEdit}
                          className="flex size-7 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground"
                        >
                          <X className="size-4" />
                        </button>
                      </span>
                    ) : (
                      // the hint stands beside the title until a picture is picked
                      <span className="flex min-w-0 items-baseline gap-3">
                        Bild auswählen
                        <span className="truncate text-q-body-sm-regular text-q-text-secondary">
                          {model.tool?.hint}
                        </span>
                      </span>
                    )
                  ) : model.tool && !locked ? (
                    // what the tool does stands right of the big title, not under the tool bar
                    <span className="flex min-w-0 items-baseline gap-3">
                      {hasToolStage(model.tool.id)
                        ? model.tool.title
                        : surfaceTitle}
                      <span className="truncate text-q-body-sm-regular text-q-text-secondary">
                        {model.tool.hint}
                      </span>
                    </span>
                  ) : undefined
                }
                pick={
                  editing
                    ? {
                        selected: editSource?.url,
                        onPick: (item) =>
                          pickForEdit({
                            id: item.id,
                            src: item.src,
                            kind: "image",
                            name: item.alt,
                          }),
                        leading: (
                          <EditPickTile
                            library={libraryItems}
                            upload={uploadAsset}
                            resolve={resolveUrl}
                            onPick={pickForEdit}
                          />
                        ),
                      }
                    : undefined
                }
                overlay={
                  editing && editSource && editOpen ? (
                    <EditOverlay
                      source={editSource}
                      templates={media.filter(
                        (item) => item.role === "reference"
                      )}
                      max={model.roles.reference ?? 0}
                      upload={uploadAsset}
                      resolve={resolveUrl}
                      onAddTemplates={(selection) =>
                        dock.onMediaAdd("reference", selection)
                      }
                      onRemove={dock.onMediaRemove}
                      onClose={closeEdit}
                    />
                  ) : undefined
                }
                title={
                  model.tool && hasToolStage(model.tool.id)
                    ? model.tool.title
                    : surfaceTitle
                }
                empty={
                  model.tool
                    ? {
                        title: `Noch nichts mit „${model.tool.title}“`,
                        description: hasToolStage(model.tool.id)
                          ? "Bild oben ablegen und auf Generate klicken, dann erscheint das Ergebnis hier."
                          : model.tool.hint,
                      }
                    : WORKSPACE_EMPTY[workspace.surface]
                }
                header={
                  <div className="flex flex-col gap-3">
                    {stats}
                    {workspace.surface === "code" ? (
                      <CodeKindBar
                        value={String(appliedSettings.preset ?? "Website")}
                        // one choice for every code model, so switching model keeps it
                        onChange={(kind) =>
                          workspaceModels.forEach((entry) =>
                            setSetting(entry.id, { preset: kind })
                          )
                        }
                      />
                    ) : null}
                    <ToolBar
                      models={workspaceModels}
                      active={model}
                      showHint={false}
                      onSelect={(next) => {
                        setLocalError(null)
                        setEditOpen(false)
                        // the tab one is on, clicked again: back to the top of its feed
                        if (promptCategory(next) === promptCategory(model))
                          setFeedToTop((n) => n + 1)
                        setActiveModel(next.id)
                      }}
                    />
                  </div>
                }
                // A tool's own stage (big drop fields, a real before/after) heads its
                // results and scrolls away with them.
                locked={locked ? <LockedTool model={model} /> : undefined}
                lead={
                  model.tool?.id === "startend" ? (
                    <KeyframeStage
                      media={media}
                      max={model.roles.reference ?? 10}
                      library={libraryItems}
                      upload={uploadAsset}
                      onAdd={(role, selection) =>
                        dock.onMediaAdd(role, selection)
                      }
                      onRemove={(id) => dock.onMediaRemove(id)}
                    />
                  ) : model.tool && hasToolStage(model.tool.id) ? (
                    <ToolStage
                      key={model.tool.id}
                      toolId={model.tool.id}
                      roles={model.roles}
                      media={media}
                      library={libraryItems}
                      upload={uploadAsset}
                      onAdd={(role, selection) =>
                        dock.onMediaAdd(role, selection)
                      }
                      onRemove={(id) => dock.onMediaRemove(id)}
                    />
                  ) : undefined
                }
                dock={editDock}
                onDelete={(item) => runs.remove(item.runId)}
                onCancel={(item) => void runs.cancel(item.runId)}
                onReuse={reuseSettings}
              />
            ) : (
              <div className="flex min-h-0 flex-1 flex-col px-4 pt-4">
                {stats}
                <ScreenEmptyState
                  images={heroImages(galleryItems)}
                  title={`${surfaceTitle} auf ${machineTitle}: kommt bald`}
                  description={WORKSPACE_COMING[workspace.surface]}
                  className="flex-1"
                />
              </div>
            )
          })()
        ) : view.kind === "claude-konsole" ? null : view.kind === "translation" ? (
          <TranslationPage />
        ) : view.kind === "vergleiche" ? (
          // the comparisons and portfolio runs under Ergebnisse/KI-Vergleiche (Hendrik 24.11./08.12.2026)
          <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 pt-10 pb-16 sm:px-6">
            <KiVergleiche />
          </div>
        ) : view.kind === "training" ? (
          <ModelTraining />
        ) : view.kind === "storage" ? (
          <StorageSettingsPage />

        ) : view.kind === "music" && AUF_KISTE ? (
          // KI-Kiste: die Musikmodelle kommen in einer späteren Runde; Vocals läuft dort seit 21.11.2026
          <div className="flex min-h-0 flex-1 flex-col px-4 pt-4">
            <ScreenEmptyState
              images={heroImages(galleryItems)}
              title="Musik auf KI-Kiste: Einrichtung in Arbeit"
              description="Die Modelle dafür kommen in einer der nächsten Runden auf den Labor-PC. Bis dahin geht das im Studio auf deinem PC."
              className="flex-1"
            />
          </div>
        ) : view.kind === "music" ? (
          <MusicWorkspace upload={uploadAsset} />
        ) : view.kind === "vocals" ? (
          <VocalsWorkspace
            upload={uploadAsset}
            // Video sprechen lassen: the lip-sync clip is a run like in Video (shows there too)
            onLipSync={(plane) => runs.submit(plane, undefined, true)}
            runs={runs.records}
            onCancelRun={runs.cancel}
            onRemoveRun={runs.remove}
          />
        ) : view.kind === "fashion" ? null : view.kind === "home" ? (
          <HomeState
            title={headline}
            items={galleryItems}
            busy={busy}
            onOpen={setView}
          />
        ) : sceneProject ? (
          // a Text-zu-3D project: only its scene and chat, continued in Blender
          <ThreeDWorkspace
            upload={uploadAsset}
            library={libraryItems}
            projekt={{ id: sceneProject.id, name: sceneProject.name }}
            {...threeDProjects}
          />
        ) : view.kind === "modell-galerie" ? (
          <ModellGalerie
            key="modell-galerie"
            modelId={view.modelId}
            onModell={(modelId) => setView({ kind: "modell-galerie", modelId })}
            onClose={() => setView(galerieZurueck.current)}
          />
        ) : view.kind === "all" ? (
          // opened from Home's preview: the whole list unfolds
          <div className="flex min-h-0 flex-1 animate-[q-unfold_380ms_cubic-bezier(0.2,0.7,0.2,1)] flex-col motion-reduce:animate-none">
            <FeedState
              items={alleItems}
              previewItems={galleryItems}
              scope="all"
              title="Alle Generationen"
              filter={
                <GenerationenFilter
                  art={alleArt}
                  onArt={(art) => {
                    setAlleArt(art)
                    // das gewählte Modell hat in der neuen Art vielleicht nichts – dann wieder alle
                    setAlleModell(null)
                  }}
                  modelle={alleModelle}
                  modell={alleModell}
                  onModell={setAlleModell}
                  onModellZeigen={(id) => {
                    if (id) vorschauZeigen(id)
                    else if (vorschauModell) vorschauLoesen(vorschauModell)
                  }}
                />
              }
              vorschau={modellVorschau}
              dock={dock}
              onClose={() => setView({ kind: "home" })}
              onDelete={(item) => runs.remove(item.runId)}
              onCancel={(item) => void runs.cancel(item.runId)}
              onReuse={reuseSettings}
            />
          </div>
        ) : (
          <FeedState
            items={visibleItems}
            previewItems={galleryItems}
            scope={view.kind === "project" ? view.projectId : view.kind}
            title={selectedProject?.name ?? "Alle Generationen"}
            dock={dock}
            onDelete={(item) => runs.remove(item.runId)}
            onCancel={(item) => void runs.cancel(item.runId)}
            onReuse={reuseSettings}
          />
        )}
      </main>
    </div>
  )
}

/** Code's bar at the top, like the tools in Bild, Video and Vocals: what is being made. */
/** The switch above the feed, per area: its name, and what it shows now. */
const ONLY_SWITCH: Record<
  WorkSurface,
  (kind: string, on: boolean) => { label: string; title: string }
> = {
  image: (_, on) => ({
    label: "Nur erzeugte Bilder",
    title: on
      ? "Gerade nur erzeugte Bilder – klicken für alle"
      : "Gerade alle Bilder (auch aus den Werkzeugen) – klicken für nur erzeugte",
  }),
  video: (_, on) => ({
    label: "Nur erzeugte Videos",
    title: on
      ? "Gerade nur erzeugte Videos – klicken für alle"
      : "Gerade alle Videos (auch aus den Werkzeugen) – klicken für nur erzeugte",
  }),
  code: (kind, on) => {
    const plural =
      kind === "Spiel" ? "Spiele" : kind === "Code" ? "Code" : "Webseiten"
    return {
      label: `Nur ${plural}`,
      title: on
        ? `Gerade nur ${plural} – klicken für alles gemischt`
        : `Gerade alles gemischt – klicken für nur ${plural}`,
    }
  },
  "3d": () => ({ label: "", title: "" }),
}

const CODE_KINDS = [
  { value: "Website", icon: Globe },
  { value: "Spiel", icon: Gamepad2 },
  { value: "Code", icon: CodeXml },
] as const

function CodeKindBar({
  value,
  onChange,
}: {
  value: string
  onChange: (kind: string) => void
}) {
  return (
    <ToolPills
      entries={CODE_KINDS.map((kind) => ({
        key: kind.value,
        active: value === kind.value,
        icon: kind.icon,
        label: kind.value,
        onClick: () => onChange(kind.value),
      }))}
    />
  )
}

/** The prompt box's own text per category: a tool ("Hintergrund entfernen" …) or a surface's
    generators together (Bild erzeugen keeps its text when only the AI model changes). */
function promptCategory(model: ModelEntry) {
  return model.tool ? `${model.surface}:${model.tool.id}` : model.surface
}
