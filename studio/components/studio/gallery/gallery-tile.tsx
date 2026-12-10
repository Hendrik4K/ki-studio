/* eslint-disable @next/next/no-img-element */
"use client"

import { istFernansicht } from "@/lib/studio/use-fernansicht"
import { memo, useEffect, useRef, useState } from "react"
import type { CSSProperties } from "react"
import {
  Download,
  ExternalLink,
  FileArchive,
  FolderOpen,
  Hammer,
  Settings,
  Trash2,
  Wand2,
  X,
} from "lucide-react"

import { showResultInFolder } from "@/generation/actions"
import { MODELS } from "@/generation/catalog"
import { useCodeBasis } from "@/generation/stores/code-basis"
import { euroJeCredit, useEuroAnzeige } from "@/generation/stores/euro-anzeige"
import {
  useWatermark,
  watermarkFor,
  watermarkLabel,
} from "@/generation/stores/watermark"
import { downloadMedia, nameOf } from "@/lib/studio/download-media"

import {
  GenerationTile,
  type CardAction,
} from "@/components/studio/generation-card"
import type { GenerationDetail } from "@/components/studio/generation-detail"

import { useRenderQueue } from "@/lib/studio/render-queue"
import { modelPicture, useStudioSymbols } from "@/lib/studio/studio-symbole"
import { vivixLaufPreis } from "@/lib/studio/vivix-preise"
import { cn } from "@/lib/utils"

import { ModelPictureTile } from "../symbol-picker"
import { TOOL_ICONS } from "../tool-bar"
import { EntryIcon } from "../workshop-entries"
import { VideoBadge } from "../video-badge"
import { LizenzFahne } from "../lizenz-fahne"
import type { TileRect } from "./justified-engine"
import type { GalleryItem, LoadTier } from "./gallery-types"
import { isLocalFile } from "@/lib/studio/helfer"
import { isTransparentResult } from "@/lib/studio/gallery-items"

/** The model whose picture a tile's watermark shows: the one that made it – for a tool's result the
    AI model it ran on ("3D-Ansicht veredeln · FLUX.2 Klein 4B"). */
function pictureModel(id: string | undefined, label: string) {
  const own = id ? MODELS.find((model) => model.id === id) : undefined
  if (own && !own.tool) return own
  // "3D-Ansicht veredeln · FLUX.2 Klein 4B (lokal)" → "FLUX.2 Klein 4B"
  const engine = watermarkLabel(label.split(" · ").pop())
  return (
    (engine
      ? MODELS.find(
          (model) => !model.tool && watermarkLabel(model.label) === engine
        )
      : undefined) ?? own
  )
}

/**
 * One gallery tile, absolutely positioned at the engine-computed rect.
 * Mounted media stays mounted while scrolling so finished generations never
 * flash back to placeholders.
 */
/** What a result was made for: its tool ("Hintergrund entfernen" …), else making one. */
function purposeOf(item: GalleryItem): string {
  if (item.werkstatt) return item.werkstatt.titel
  const tool = item.tool
    ? MODELS.find((model) => model.tool?.id === item.tool)?.tool?.title
    : undefined
  if (tool) return tool
  return item.kind === "video"
    ? "Video erzeugen"
    : item.kind === "code"
      ? "Code schreiben"
      : "Bild erzeugen"
}

/** What the detail view shows of a feed item. */
export function detailOf(item: GalleryItem): GenerationDetail {
  const isVideo = item.kind === "video"
  return {
    src: isVideo ? (item.videoSrc ?? item.src) : item.src,
    poster: isVideo ? item.src || undefined : undefined,
    mediaType: item.kind,
    aspectRatio: item.width / item.height,
    prompt: item.prompt,
    model: item.modelLabel,
    purpose: purposeOf(item),
    createdAt: item.createdAt,
    settings: item.settings,
    location: item.location,
    transparent: isTransparentResult(item),
    lizenz: item.lizenz,
  }
}

export interface GalleryTileProps {
  item: GalleryItem
  rect: TileRect
  top: number
  tier: LoadTier
  reducedMotion: boolean
  onDelete?: (item: GalleryItem) => void
  /** Picking mode: a click selects instead of opening the detail view. */
  onPick?: (item: GalleryItem) => void
  /** the picked one gets a green frame */
  picked?: boolean
  /** Stops it while it is still running or waiting. */
  onCancel?: (item: GalleryItem) => void
  /** Opens the gallery's shared detail view on this item (arrows move on from there). */
  onOpen?: (item: GalleryItem) => void
  /** "Settings übernehmen": model, prompt and settings of this result back into the dock */
  onReuse?: (item: GalleryItem) => void
  /** while several are being picked: no buttons on hover, a click just (de)selects */
  quiet?: boolean
}

function rectStyle(rect: TileRect, top: number): CSSProperties {
  return { left: rect.x, top, width: rect.width, height: rect.height }
}

/** The buttons of a result – on the tile (top right, on hover) and under the opened picture.
    Already saved on this PC: "show in folder" first, download (a second copy) below it. */
export function tileActions(
  item: GalleryItem,
  {
    onDelete,
    onReuse,
  }: {
    onDelete?: (item: GalleryItem) => void
    onReuse?: (item: GalleryItem) => void
  }
): CardAction[] {
  const file = item.kind === "video" ? (item.videoSrc ?? item.src) : item.src
  const folder: CardAction[] = isLocalFile(file) && !istFernansicht()
    ? [
        {
          id: "folder",
          label: "Im Ordner zeigen",
          icon: FolderOpen,
          onSelect: () => void showResultInFolder(file).catch(() => undefined),
        },
      ]
    : []
  const reuse: CardAction[] = onReuse
    ? [
        {
          id: "reuse",
          label: "Settings übernehmen",
          // just a gear: one click takes the settings over
          icon: Settings,
          onSelect: () => onReuse(item),
        },
      ]
    : []
  const remove: CardAction[] = onDelete
    ? [
        {
          id: "delete",
          label: "Löschen",
          icon: Trash2,
          danger: true,
          onSelect: () => onDelete(item),
        },
      ]
    : []
  const download: CardAction = {
    id: "download",
    label: "Herunterladen",
    icon: Download,
    onSelect: () =>
      void downloadMedia(
        file,
        nameOf(item.location),
        watermarkFor(item.kind, item.modelLabel)
      ),
  }
  if (item.kind !== "code") return [...folder, download, ...reuse, ...remove]

  // Code: a website or game is tried in a browser tab of its own; "Weiterbauen" makes it the
  // basis of the next request; a project of separate files goes as its ZIP
  const page = item.settings?.preset !== "Code"
  const zip = /\/index\.html$/.test(file)
    ? file.replace(/index\.html$/, "projekt.zip")
    : null
  return [
    page
      ? {
          id: "browser",
          label: "Im Browser öffnen",
          icon: ExternalLink,
          onSelect: () => void window.open(file, "_blank", "noopener"),
        }
      : download,
    {
      id: "continue",
      label: "Weiterbauen",
      icon: Hammer,
      onSelect: () =>
        useCodeBasis.getState().setBasis({
          url: file,
          title: item.prompt || "Code",
          projectId: item.projectId,
        }),
    },
    ...(zip
      ? [
          {
            id: "zip",
            label: "Als ZIP herunterladen (HTML, CSS, JS)",
            icon: FileArchive,
            onSelect: () =>
              void downloadMedia(zip, nameOf(item.location) ?? "projekt.zip"),
          },
        ]
      : []),
    ...folder,
    ...reuse,
    ...remove,
  ]
}

function Placeholder() {
  return <span className="absolute inset-0 bg-card" aria-hidden="true" />
}

function StillMedia({ item, tier }: { item: GalleryItem; tier: LoadTier }) {
  return (
    <>
      {/* cut-outs and RGBA pictures are transparent: show them with the checkerboard */}
      {isTransparentResult(item) ? (
        <span className="absolute inset-0 q-checker" aria-hidden="true" />
      ) : (
        <Placeholder />
      )}
      <img
        className="absolute inset-0 size-full object-cover"
        src={item.src}
        alt={item.alt}
        loading={tier === "full" ? "eager" : "lazy"}
        decoding="async"
      />
    </>
  )
}

/** Poster by default; plays muted on hover/focus; honours reduced motion. */
function HoverVideo({
  item,
  tier,
  playing,
  reducedMotion,
}: {
  item: GalleryItem
  tier: LoadTier
  playing: boolean
  reducedMotion: boolean
}) {
  const ref = useRef<HTMLVideoElement | null>(null)
  const [loaded, setLoaded] = useState(false)
  const active = playing && !reducedMotion
  const hasPoster = item.src.length > 0
  // Without a poster the first frame is the still, so keep the video visible.
  const showVideo = !hasPoster || (active && loaded)

  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (active) void v.play()?.catch(() => undefined)
    else {
      v.pause()
      try {
        v.currentTime = 0
      } catch {}
    }
  }, [active])

  return (
    <>
      <Placeholder />
      {hasPoster ? (
        <img
          className="absolute inset-0 size-full object-cover"
          src={item.src}
          alt={item.alt}
          loading={tier === "full" ? "eager" : "lazy"}
          decoding="async"
          style={{ opacity: showVideo ? 0 : 1 }}
        />
      ) : null}
      <video
        ref={ref}
        className="absolute inset-0 size-full object-cover"
        muted
        loop
        playsInline
        preload={hasPoster ? "none" : "metadata"}
        poster={hasPoster ? item.src : undefined}
        onLoadedData={() => setLoaded(true)}
        style={{ opacity: showVideo ? 1 : 0 }}
      >
        <source src={item.videoSrc} />
      </video>
      <VideoBadge className={active ? "opacity-0" : undefined} />
    </>
  )
}

/** Live preview of a generated page at quarter scale, so it lays out like a desktop window. */
function CodePreview({ item }: { item: GalleryItem }) {
  return (
    <>
      <Placeholder />
      <iframe
        className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
        style={{ width: "400%", height: "400%", transform: "scale(0.25)" }}
        src={item.src}
        title={item.alt}
        // own opaque origin: generated pages cannot read the bridge's /files (prompts, transcripts)
        sandbox="allow-scripts"
        loading="lazy"
        tabIndex={-1}
      />
    </>
  )
}

function GalleryTileComponent({
  item,
  rect,
  top,
  tier,
  reducedMotion,
  onDelete,
  onPick,
  picked,
  onCancel,
  onOpen,
  onReuse,
  quiet = false,
}: GalleryTileProps) {
  const [hovered, setHovered] = useState(false)
  const watermarkOn = useWatermark((state) => state.on)
  const euroAn = useEuroAnzeige((state) => state.an)
  const jeCredit = useEuroAnzeige(euroJeCredit)
  // the model's own picture (Speichereinstellungen) beside its name in the watermark
  const markModel = pictureModel(item.modelId, item.modelLabel)
  const ownPicture = useStudioSymbols((state) =>
    markModel ? state.modelle[markModel.id] : undefined
  )
  const style = rectStyle(rect, top)
  // the bridge's waiting list: place for a waiting job, estimated progress for the running one
  const place = useRenderQueue((state) => state.waiting[item.runId])
  const running = useRenderQueue((state) =>
    state.running?.id === item.runId ? state.running : null
  )

  if (item.status === "generating") {
    return (
      <div className="studio-tile group" style={style}>
        <GenerationTile
          state="generating"
          place={place || undefined}
          progress={running ? running.fortschritt : undefined}
          className="size-full"
        />
        {running ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-primary/70 transition-[width] duration-1000 ease-linear"
            style={{ width: `${running.fortschritt * 100}%` }}
          />
        ) : null}
        {onCancel ? (
          <button
            type="button"
            aria-label={place ? "Aus der Warteliste nehmen" : "Abbrechen"}
            title={place ? "Aus der Warteliste nehmen" : "Abbrechen"}
            className="absolute top-2 right-2 z-[2] flex size-8 items-center justify-center rounded-full bg-black/40 text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100 hover:bg-black/60 focus-visible:opacity-100"
            onClick={() => onCancel(item)}
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
    )
  }
  if (item.status === "failed") {
    return (
      <div className="studio-tile group" style={style} data-item-id={item.id}>
        <GenerationTile
          state="failed"
          failureLabel={item.failureLabel}
          className="size-full"
        />
        {onDelete ? (
          <button
            type="button"
            aria-label="Entfernen"
            className="absolute top-2 right-2 z-[2] flex size-8 items-center justify-center rounded-full bg-black/40 text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100 hover:bg-black/60"
            onClick={() => onDelete(item)}
          >
            <Trash2 className="size-4" />
          </button>
        ) : null}
      </div>
    )
  }

  const isVideo = item.kind === "video"
  const media =
    item.kind === "code" ? (
      <CodePreview item={item} />
    ) : isVideo ? (
      <HoverVideo
        item={item}
        tier={tier}
        playing={hovered}
        reducedMotion={reducedMotion}
      />
    ) : (
      <StillMedia item={item} tier={tier} />
    )

  const ToolIcon =
    item.tool && !item.werkstatt ? (TOOL_ICONS[item.tool] ?? Wand2) : null
  const marked = watermarkOn && item.status === "ready" && item.kind !== "code"
  const markPicture = marked
    ? modelPicture(ownPicture, markModel?.icon)
    : undefined
  // Vivix-Cloud, Schalter „In Euro“: was das Video ungefähr gekostet hat, links vom Modellnamen
  const preis =
    euroAn && item.status === "ready"
      ? vivixLaufPreis(item.modelId, item.settings, jeCredit)
      : undefined

  const actions = quiet ? [] : tileActions(item, { onDelete, onReuse })

  return (
    <div
      className="studio-tile"
      style={style}
      data-item-id={item.id}
      // drag a finished result into the prompt box (or a tool's drop field) to use it there
      draggable={item.status === "ready"}
      onDragStart={(event) => {
        const file = isVideo ? (item.videoSrc ?? item.src) : item.src
        event.dataTransfer.setData("text/uri-list", file)
        event.dataTransfer.setData("text/plain", file)
        event.dataTransfer.effectAllowed = "copy"
      }}
    >
      <GenerationTile
        className="size-full"
        media={media}
        actions={actions}
        generation={detailOf(item)}
        onOpen={onOpen ? () => onOpen(item) : undefined}
        openLabel={`Generation öffnen: ${item.prompt}`}
        maxActions={4}
        openable={onPick ? false : undefined}
        onMouseEnter={isVideo ? () => setHovered(true) : undefined}
        onMouseLeave={isVideo ? () => setHovered(false) : undefined}
        onFocus={isVideo ? () => setHovered(true) : undefined}
        onBlur={isVideo ? () => setHovered(false) : undefined}
      >
        {onPick ? (
          <button
            type="button"
            aria-label={`Dieses Bild bearbeiten: ${item.prompt}`}
            aria-pressed={picked}
            className="absolute inset-0 z-[1] cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
            onClick={() => onPick(item)}
          />
        ) : null}
        {picked ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 z-[2] rounded-[inherit] shadow-[inset_0_0_0_3px_var(--primary)]"
          />
        ) : null}
        {item.lizenz && item.status === "ready" ? (
          // rote Fahne (eingeschränkte Lizenz): oben links über dem Bild, der Grund im Tooltip – kein Wasserzeichen
          <LizenzFahne
            text={item.lizenz}
            className="absolute top-2 left-2 z-[3]"
          />
        ) : null}
        {item.werkstatt ? (
          // made by a workflow ("Tutorial Licht" …): its icon, bottom left, where a tool's sits
          <span
            className="pointer-events-none absolute bottom-2 left-2 z-[2] flex shadow-md"
            aria-hidden
            title={item.werkstatt.titel}
          >
            <EntryIcon icon={item.werkstatt.icon} />
          </span>
        ) : null}
        {ToolIcon ? (
          // Which tool made it (remove background, edit …), bottom left.
          <span
            className="pointer-events-none absolute bottom-2 left-2 z-[2] flex size-6 items-center justify-center rounded-md bg-white text-black shadow-md"
            aria-hidden
          >
            <ToolIcon className="size-3.5" />
          </span>
        ) : null}
        {marked || preis ? (
          <span
            className={cn(
              "pointer-events-none absolute bottom-2 z-[2] flex max-w-[80%] items-center gap-1",
              ToolIcon || item.werkstatt ? "left-10" : "left-2"
            )}
          >
            {preis ? (
              <span
                title="ungefähre Kosten dieses Videos"
                className="shrink-0 rounded-full bg-primary/85 px-2 py-0.5 text-[11px] font-bold text-black backdrop-blur-sm"
              >
                {preis}
              </span>
            ) : null}
            {marked ? (
              // „Modell-Wasserzeichen“ (Speichereinstellungen): which model made it, to compare
              <span
                className={cn(
                  "flex min-w-0 items-center gap-1 rounded-full bg-black/50 py-0.5 text-[11px] font-semibold text-white/90 backdrop-blur-sm",
                  markPicture ? "pr-2 pl-0.5" : "px-2"
                )}
              >
                {markPicture ? (
                  <ModelPictureTile
                    picture={markPicture}
                    className={cn(
                      "size-4 shrink-0 rounded-full",
                      markPicture.brand && "bg-transparent p-0.5"
                    )}
                  />
                ) : null}
                <span className="truncate">{watermarkLabel(item.modelLabel)}</span>
              </span>
            ) : null}
          </span>
        ) : null}
      </GenerationTile>
    </div>
  )
}

export const GalleryTile = memo(GalleryTileComponent)
