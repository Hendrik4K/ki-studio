"use client"

import { useMemo, useRef, useState } from "react"
import type { DragEvent, ReactElement } from "react"
import {
  AtSign,
  AudioLines,
  Check,
  Clapperboard,
  Download,
  Grid3x3,
  Home,
  LayoutGrid,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import { deleteUpload } from "@/generation/actions"
import { MODELS } from "@/generation/catalog"
import { useDetailView } from "@/generation/stores/detail-view"
import { downloadMedia } from "@/lib/studio/download-media"
import { kindOf, useUploads } from "@/lib/studio/uploads"
import type {
  AssetKind,
  AssetLibraryItem,
  AssetSelection,
} from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"

import { TOOL_ICONS } from "./tool-bar"
import { VideoBadge } from "./video-badge"

/**
 * AssetLibraryModal — THE app-wide asset picker, laid out like a file explorer: a head bar
 * (home on the left, search in the middle, close on the right), the places on the left – all
 * pictures, one entry per tool that made some ("Bild erzeugen", "Hintergrund entfernen" …),
 * the uploads – and the pictures on the right, whole and uncropped, each in its own width in
 * rows of one height (a slider sets it, for every library window). Every "+" / attach /
 * add-media action opens this.
 * Selecting returns a durable `AssetSelection` (public URL) that generation code submits as a
 * media role; preview URLs never reach the API.
 */

const FILE_ACCEPT: Record<AssetKind, string> = {
  image: "image/jpeg,image/jpg,image/png,image/webp,image/gif",
  video: "video/mp4",
  audio: "audio/wav,audio/x-wav,.wav",
}

// the library's row heights, small → large (the slider's steps)
const ROW_HEIGHTS = [96, 124, 156, 196, 244]

type Place = {
  id: string
  label: string
  icon: LucideIcon
  test: (item: AssetLibraryItem) => boolean
  /** files can be added here (the uploads) */
  uploads?: boolean
}

const KIND_GROUP: Record<AssetKind, string> = {
  image: "Bild erzeugen",
  video: "Video erzeugen",
  audio: "Audio",
}

function groupOf(item: AssetLibraryItem) {
  return item.group ?? KIND_GROUP[item.kind]
}

export type AssetLibraryModalProps = {
  /** opens it on click; leave out when `open` is controlled from outside */
  trigger?: ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
  items: AssetLibraryItem[]
  onUpload: (file: File) => Promise<AssetSelection>
  maxSelections?: number
  kindLimits?: Partial<Record<AssetKind, number>>
  excludeIds?: string[]
  /** Restrict what can be picked (e.g. a start frame is image-only). */
  accept?: AssetKind[]
  defaultOpen?: boolean
} & (
  | { onSelect: (selection: AssetSelection) => void; onSelectMany?: never }
  | { onSelectMany: (selection: AssetSelection[]) => void; onSelect?: never }
)

export function AssetLibraryModal({
  trigger,
  open: openProp,
  onOpenChange,
  items,
  onUpload,
  onSelect,
  onSelectMany,
  maxSelections = 1,
  kindLimits,
  excludeIds = [],
  accept,
  defaultOpen,
}: AssetLibraryModalProps) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen ?? false)
  const open = openProp ?? ownOpen
  const [place, setPlace] = useState("alle")
  const [query, setQuery] = useState("")
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [selected, setSelected] = useState<AssetSelection[]>([])
  // width ÷ height of each picture once loaded: its own width in the row
  const [ratios, setRatios] = useState<Record<string, number>>({})
  const size = useDetailView((state) => state.librarySize)
  const setSize = useDetailView((state) => state.setLibrarySize)
  const rowHeight = ROW_HEIGHTS[size] ?? ROW_HEIGHTS[2]!
  const multiple = onSelectMany !== undefined
  const inputRef = useRef<HTMLInputElement>(null)

  const accepted = useMemo(
    () =>
      items.filter(
        (item) =>
          (!accept || accept.includes(item.kind)) &&
          !excludeIds.includes(item.src)
      ),
    [accept, excludeIds, items]
  )
  const places = useMemo<Place[]>(() => {
    const kinds = accept ?? (["image", "video", "audio"] as AssetKind[])
    const made = accepted.filter((item) => item.source !== "upload")
    // one entry per tool that made something, "… erzeugen" first
    const groups = [...new Set(made.map(groupOf))].sort(
      (a, b) =>
        Number(b.endsWith("erzeugen")) - Number(a.endsWith("erzeugen")) ||
        a.localeCompare(b, "de")
    )
    return [
      {
        id: "alle",
        label:
          kinds.length === 1 && kinds[0] === "image"
            ? "Alle Bilder"
            : kinds.length === 1 && kinds[0] === "video"
              ? "Alle Videos"
              : "Alles",
        icon: LayoutGrid,
        test: (item) => item.source !== "upload",
      },
      ...groups.map((group) => ({
        id: `gruppe:${group}`,
        label: group,
        icon: groupIcon(group),
        test: (item: AssetLibraryItem) =>
          item.source !== "upload" && groupOf(item) === group,
      })),
      {
        id: "uploads",
        label: "Uploads",
        icon: Upload,
        test: (item) => item.source === "upload",
        uploads: true,
      },
    ]
  }, [accept, accepted])
  const current = places.find((entry) => entry.id === place) ?? places[0]!

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return accepted.filter(
      (item) =>
        current.test(item) &&
        (q === "" ||
          (item.name ?? "").toLowerCase().includes(q) ||
          groupOf(item).toLowerCase().includes(q))
    )
  }, [accepted, current, query])
  const changeOpen = (next: boolean) => {
    if (uploading) return
    setOwnOpen(next)
    onOpenChange?.(next)
    if (next) {
      setSelected([])
      setError(null)
      setQuery("")
      setPlace("alle")
    }
  }
  const commit = (selection: AssetSelection[]) => {
    try {
      if (onSelectMany) onSelectMany(selection)
      else if (selection[0]) onSelect(selection[0])
      changeOpen(false)
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Diese Datei ließ sich nicht anhängen."
      )
    }
  }

  const canPick = (kind: AssetKind) =>
    selected.length < maxSelections &&
    selected.filter((item) => item.kind === kind).length <
      (kindLimits?.[kind] ?? maxSelections)

  const pick = (selection: AssetSelection) => {
    setError(null)
    if (!multiple) {
      commit([selection])
      return
    }
    if (selected.some((item) => item.src === selection.src)) {
      setSelected((current) =>
        current.filter((item) => item.src !== selection.src)
      )
    } else if (canPick(selection.kind)) {
      setSelected((current) => [...current, selection])
    } else {
      setError(`You can add ${maxSelections} more files to this input.`)
    }
  }

  // an upload is only material for generating: download it once more, or move it to the trash
  const removeUpload = (item: AssetLibraryItem) => {
    setSelected((current) => current.filter((s) => s.src !== item.src))
    useUploads.getState().remove(item.id)
    void deleteUpload(item.src).catch(() => undefined)
  }

  const upload = async (files: File[]) => {
    if (!files.length || uploading) return
    setError(null)
    try {
      const remaining = multiple ? maxSelections - selected.length : 1
      if (files.length > remaining)
        throw new Error(`Choose up to ${remaining} more files for this input.`)
      const pending = selected.map((item) => item.kind)
      for (const file of files) {
        const kind = kindOf(file)
        if (accept && !accept.includes(kind))
          throw new Error(`Only ${accept.join(" or ")} files can be used here.`)
        pending.push(kind)
        if (
          pending.filter((value) => value === kind).length >
          (kindLimits?.[kind] ?? maxSelections)
        )
          throw new Error(
            `You can add ${kindLimits?.[kind] ?? maxSelections} more ${kind} files.`
          )
      }
      setUploading(true)
      for (const file of files) {
        const uploaded = await onUpload(file)
        if (multiple)
          setSelected((current) =>
            current.some((item) => item.src === uploaded.src)
              ? current
              : [...current, uploaded]
          )
        else commit([uploaded])
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Upload failed — check your connection and try again."
      )
    } finally {
      setUploading(false)
    }
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    void upload(Array.from(event.dataTransfer.files))
  }

  const acceptAttr = (accept ?? (["image", "video", "audio"] as AssetKind[]))
    .map((kind) => FILE_ACCEPT[kind])
    .join(",")
  const canUploadHere = !!current.uploads

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      {trigger ? <DialogTrigger render={trigger} /> : null}
      <DialogContent size="2xl">
        <DialogTitle className="sr-only">Bibliothek</DialogTitle>
        <DialogDescription className="sr-only">
          Ein Bild aus deinen Ergebnissen oder Uploads aussuchen.
        </DialogDescription>
        {/* the head bar: home, search in the middle, close */}
        <div className="q-modal-header grid grid-cols-[1fr_minmax(0,28rem)_1fr] items-center gap-3 q-modal-header-flush px-2 py-1.5">
          <button
            type="button"
            onClick={() => {
              setPlace("alle")
              setQuery("")
            }}
            title="Start – alle Bilder"
            aria-label="Start"
            className="flex size-9 items-center justify-center justify-self-start rounded-full text-q-text-secondary hover:bg-white/10 hover:text-foreground"
          >
            <Home className="size-5" />
          </button>
          <Input
            aria-label="Suchen"
            placeholder="Suchen"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            start={<Search />}
          />
          <span className="justify-self-end">
            <DialogCloseButton disabled={uploading} />
          </span>
        </div>

        <DialogBody>
          <div className="flex h-[min(640px,70vh)] gap-px overflow-clip rounded-q-400">
            {/* the places, like the side of a file explorer */}
            <nav className="flex w-52 shrink-0 flex-col gap-0.5 overflow-y-auto bg-q-transparent-light-05 p-2">
              {places.map((entry) => {
                const count = accepted.filter(entry.test).length
                return (
                  <button
                    key={entry.id}
                    type="button"
                    disabled={uploading}
                    onClick={() => setPlace(entry.id)}
                    aria-pressed={current.id === entry.id}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-q-body-sm-medium transition-colors",
                      entry.uploads && "mt-auto",
                      current.id === entry.id
                        ? "bg-primary/15 text-primary"
                        : "text-q-text-secondary hover:bg-white/[0.06] hover:text-foreground"
                    )}
                  >
                    <entry.icon className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      {entry.label}
                    </span>
                    <span className="text-xs tabular-nums opacity-70">
                      {count}
                    </span>
                  </button>
                )
              })}
            </nav>
            <div className="flex min-w-0 flex-1 flex-col gap-px">
              <div className="flex shrink-0 items-center gap-2 bg-q-transparent-light-05 px-3 py-2 text-q-caption-sm-medium text-q-text-secondary">
                <span className="font-semibold text-foreground">
                  {current.label}
                </span>
                · {visible.length}{" "}
                {visible.length === 1 ? "Element" : "Elemente"}
                {/* picture size, right-aligned: left larger, right smaller (like the feed) */}
                <span
                  className="ml-auto flex w-32 shrink-0 items-center gap-2"
                  title="Bildgröße – nach links größer, nach rechts kleiner"
                >
                  <Slider
                    className="[&_[data-slot=slider-range]]:bg-[#2c2d31] [&_[data-slot=slider-track]]:bg-primary"
                    aria-label="Bildgröße"
                    min={0}
                    max={ROW_HEIGHTS.length - 1}
                    step={1}
                    value={[ROW_HEIGHTS.length - 1 - size]}
                    onValueChange={(v) =>
                      setSize(
                        ROW_HEIGHTS.length - 1 - (Array.isArray(v) ? v[0]! : v)
                      )
                    }
                  />
                  <Grid3x3 className="size-3.5 shrink-0" aria-hidden />
                </span>
              </div>
              {error != null ? (
                <div className="shrink-0 bg-q-transparent-light-05 px-3 py-2">
                  <p
                    className="text-q-caption-sm-regular text-q-state-error-fg"
                    role="alert"
                  >
                    {error}
                  </p>
                </div>
              ) : null}
              <div
                className={cn(
                  "relative min-h-0 flex-1 overflow-y-auto bg-q-transparent-light-05 p-2",
                  dragging && "ring-2 ring-q-border-focus ring-inset"
                )}
                onDragOver={(e) => {
                  e.preventDefault()
                  if (canUploadHere) setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault()
                  if (canUploadHere) onDrop(event)
                }}
              >
                {visible.length === 0 && !canUploadHere ? (
                  <EmptyState
                    uploads={false}
                    uploading={uploading}
                    searching={query.trim() !== ""}
                  />
                ) : visible.length === 0 ? (
                  <EmptyState
                    uploads
                    uploading={uploading}
                    searching={query.trim() !== ""}
                    onUpload={() => inputRef.current?.click()}
                  />
                ) : (
                  // rows of one height; every picture in its own width, nothing cut off
                  <div className="flex flex-wrap items-start gap-2">
                    {canUploadHere ? (
                      <UploadCard
                        height={rowHeight}
                        uploading={uploading}
                        onClick={() => inputRef.current?.click()}
                      />
                    ) : null}
                    {visible.map((item) => (
                      <ElementCard
                        key={item.id}
                        item={item}
                        height={rowHeight}
                        ratio={ratios[item.src] ?? 1}
                        onRatio={(ratio) =>
                          setRatios((all) =>
                            all[item.src] === ratio
                              ? all
                              : { ...all, [item.src]: ratio }
                          )
                        }
                        onSelect={pick}
                        selected={selected.some(
                          (selection) => selection.src === item.src
                        )}
                        selectable={multiple}
                        onRemove={
                          item.source === "upload" ? removeUpload : undefined
                        }
                        disabled={
                          uploading ||
                          (multiple &&
                            !canPick(item.kind) &&
                            !selected.some(
                              (selection) => selection.src === item.src
                            ))
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </DialogBody>
        {multiple ? (
          <DialogFooter
            caption={
              selected.length
                ? `${selected.length} ausgewählt`
                : "Bilder auswählen"
            }
          >
            <Button
              variant="ghost"
              disabled={uploading}
              onClick={() => setSelected([])}
            >
              Auswahl leeren
            </Button>
            <Button
              disabled={uploading || selected.length === 0}
              onClick={() => commit(selected)}
            >
              {selected.length ? `${selected.length} übernehmen` : "Übernehmen"}
            </Button>
          </DialogFooter>
        ) : null}
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept={acceptAttr}
          multiple={multiple}
          disabled={uploading}
          onChange={(e) => {
            void upload(Array.from(e.target.files ?? []))
            e.target.value = ""
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

/** The tools' own icons in the sidebar (the same as on their tabs). */
const GROUP_ICON: Record<string, LucideIcon> = {
  "Bild erzeugen": Sparkles,
  "Video erzeugen": Clapperboard,
  Audio: AudioLines,
}

function groupIcon(group: string): LucideIcon {
  const tool = MODELS.find((model) => model.tool?.title === group)?.tool?.id
  return GROUP_ICON[group] ?? (tool ? TOOL_ICONS[tool] : undefined) ?? Wand2
}

function UploadCard({
  height,
  uploading,
  onClick,
}: {
  height: number
  uploading: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={uploading}
      onClick={onClick}
      className="flex flex-col gap-1.5 rounded-q-400 p-1 text-left disabled:opacity-60"
      style={{ width: height * 0.75 + 8 }}
    >
      <div
        className="flex w-full items-center justify-center rounded-q-300 border border-dashed border-white/20 bg-q-transparent-light-05"
        style={{ height }}
      >
        <span className="flex size-10 items-center justify-center rounded-q-full bg-q-transparent-light-05 shadow-q-raised-sm">
          {uploading ? (
            <Loader2 className="size-5 animate-spin text-q-icon-secondary" />
          ) : (
            <Plus className="size-5 text-q-icon-primary" />
          )}
        </span>
      </div>
      <div className="px-1 py-0.5">
        <span className="text-q-caption-sm-semi-bold text-q-text-primary">
          {uploading ? "Wird hochgeladen …" : "Hochladen"}
        </span>
      </div>
    </button>
  )
}

function ElementCard({
  item,
  height,
  ratio,
  onRatio,
  onSelect,
  onRemove,
  selected,
  selectable,
  disabled,
}: {
  item: AssetLibraryItem
  /** the row's height in px */
  height: number
  /** the picture's width ÷ height (1 until it is loaded) */
  ratio: number
  /** the picture's own width ÷ height, once it is loaded */
  onRatio: (ratio: number) => void
  onSelect: (selection: AssetSelection) => void
  /** uploads only: download and delete buttons on hover */
  onRemove?: (item: AssetLibraryItem) => void
  selected: boolean
  selectable: boolean
  disabled: boolean
}) {
  const card = (
    <button
      type="button"
      onClick={() => onSelect(item)}
      aria-label={`${selectable ? "Select" : "Use"} ${item.name ?? item.kind}`}
      aria-pressed={selectable ? selected : undefined}
      disabled={disabled}
      style={{ width: Math.max(48, height * ratio) + 8 }}
      className={cn(
        "group flex flex-col gap-1.5 rounded-q-400 p-1 text-left transition-colors hover:bg-q-transparent-light-05 focus-visible:ring-2 focus-visible:ring-q-border-focus focus-visible:outline-none disabled:opacity-40",
        selected && "bg-q-transparent-light-10 ring-1 ring-q-border-focus"
      )}
    >
      {/* whole, not cropped, no grey behind it: as wide as the picture is at this height */}
      <span
        className="relative block overflow-hidden rounded-q-300"
        style={{ height, width: Math.max(48, height * ratio) }}
      >
        {item.kind === "audio" ? (
          <span
            className="flex size-full items-center justify-center"
            role="img"
            aria-label="Audio"
          >
            <AudioLines className="size-8 text-q-icon-secondary" />
          </span>
        ) : item.kind === "video" ? (
          <video
            src={item.src}
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(event) => {
              const video = event.currentTarget
              if (video.videoHeight)
                onRatio(video.videoWidth / video.videoHeight)
            }}
            className="size-full object-contain"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.src}
            alt={item.name ?? ""}
            className="size-full object-contain"
            loading="lazy"
            onLoad={(event) => {
              const image = event.currentTarget
              if (image.naturalHeight)
                onRatio(image.naturalWidth / image.naturalHeight)
            }}
          />
        )}
        {selected ? (
          <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Check className="size-3" />
          </span>
        ) : null}
        {item.kind === "video" ? <VideoBadge size="sm" /> : null}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5 px-1 py-0.5">
        <span className="truncate text-q-caption-sm-semi-bold text-q-text-primary">
          {item.name ?? item.kind}
        </span>
        <span className="truncate text-q-caption-sm-regular text-q-text-secondary">
          {item.source === "upload" ? "Upload" : groupOf(item)}
        </span>
      </span>
    </button>
  )
  if (!onRemove) return card
  const tool =
    "flex size-7 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/80"
  return (
    <div className="group/upload relative">
      {card}
      <div className="absolute top-1.5 left-1.5 flex gap-1 opacity-0 transition-opacity group-hover/upload:opacity-100 focus-within:opacity-100">
        <button
          type="button"
          title="Herunterladen"
          aria-label={`${item.name ?? "Upload"} herunterladen`}
          className={tool}
          onClick={() => void downloadMedia(item.src, item.name)}
        >
          <Download className="size-3.5" />
        </button>
        <button
          type="button"
          title="Löschen (in den Papierkorb)"
          aria-label={`${item.name ?? "Upload"} löschen`}
          className={cn(tool, "hover:bg-red-500/80")}
          onClick={() => onRemove(item)}
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </div>
  )
}

function EmptyState({
  uploads,
  uploading,
  searching,
  onUpload,
}: {
  uploads: boolean
  uploading: boolean
  searching: boolean
  onUpload?: () => void
}) {
  const content = (
    <div className="flex w-full flex-col items-center gap-6 text-center">
      <span className="relative flex size-12 items-center justify-center overflow-hidden rounded-q-300 border border-q-border-subtle bg-q-transparent-light-05 shadow-q-raised">
        <span
          aria-hidden
          className="absolute inset-0 bg-gradient-to-b from-q-transparent-light-20 via-q-transparent-light-05 to-transparent mix-blend-overlay"
        />
        {uploading ? (
          <Loader2 className="relative size-5 animate-spin text-q-icon-secondary" />
        ) : (
          <AtSign className="relative size-5 text-q-icon-secondary" />
        )}
      </span>
      <span className="flex flex-col items-center gap-1.5">
        <span className="text-q-label-md-semi-bold text-q-text-primary">
          {searching ? "Nichts gefunden" : "Hier ist noch nichts"}
        </span>
        <span className="max-w-[264px] text-q-caption-sm-medium text-q-text-secondary">
          {searching
            ? "Anders suchen – oder links einen anderen Bereich wählen."
            : uploads
              ? "Eine Datei hochladen oder hierher ziehen – sie steht dann bei jedem Werkzeug bereit."
              : "Sobald hier etwas entsteht, erscheint es in diesem Bereich."}
        </span>
      </span>
    </div>
  )
  return onUpload ? (
    <button
      type="button"
      disabled={uploading}
      aria-label="Datei hochladen"
      className="flex size-full items-center justify-center disabled:opacity-60"
      onClick={onUpload}
    >
      {content}
    </button>
  ) : (
    <div className="flex size-full items-center justify-center">{content}</div>
  )
}
