"use client"

import { useRef, useState } from "react"
import { ArrowDown, Loader2, Plus, X } from "lucide-react"

import type { MediaItem } from "@/generation/catalog"
import { mentionColor } from "@/lib/studio/mention-colors"
import type { AssetLibraryItem, AssetSelection } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"

import { MarchingBorder } from "./marching-border"
import { AssetLibraryModal } from "./asset-library"
import { useDropTarget } from "./tool-stage"

/**
 * Bild bearbeiten: the feed shows all pictures of the workspace; the first square adds one of
 * one's own (EditPickTile). Picking one lays a frosted layer over the feed with the edit window
 * (EditOverlay): the picture big with its green frame (@Bild1), three coloured places for
 * templates (@Bild2 … @Bild4) – the instruction itself is typed in the dock below.
 */

/** Turns a dropped/selected url into a picture the studio knows (upload or result). */
export type ResolveUrl = (url: string) => AssetSelection | undefined

function useTake(
  upload: (file: File) => Promise<AssetLibraryItem>,
  onTake: (selection: AssetSelection[]) => void
) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const take = async (files: File[]) => {
    const image = files.find((file) => file.type.startsWith("image/"))
    if (!image) return
    setBusy(true)
    setError(null)
    try {
      onTake([await upload(image)])
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, take }
}

/** The free square at the top left of the feed: choose, upload or drop a picture to edit. */
export function EditPickTile({
  library,
  upload,
  resolve,
  onPick,
}: {
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  resolve: ResolveUrl
  onPick: (selection: AssetSelection) => void
}) {
  const { busy, error, take } = useTake(upload, (selection) =>
    onPick(selection[0]!)
  )
  const { over, armed, handlers } = useDropTarget(
    (files) => void take(files),
    (urls) => {
      const known = urls.map(resolve).find(Boolean)
      if (known) onPick(known)
    }
  )
  return (
    <div {...handlers} className="size-full">
      <AssetLibraryModal
        items={library}
        onUpload={upload}
        accept={["image"]}
        onSelect={onPick}
        trigger={
          <button
            type="button"
            aria-label="Bild zum Bearbeiten aussuchen"
            className={cn(
              "relative flex size-full flex-col items-center justify-center gap-2 rounded-[inherit] p-3 text-center transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              over || armed ? "bg-primary/5" : "bg-white/[0.02]"
            )}
          >
            <MarchingBorder active={over || armed} radius={10} />
            <span className="flex size-11 items-center justify-center rounded-full border border-white/20 bg-black/30 text-foreground">
              {busy ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <Plus className="size-5" />
              )}
            </span>
            <span className="text-base font-bold text-foreground">
              Bild aussuchen
            </span>
            <span className="text-sm font-bold text-foreground/60">
              oder hierher ziehen – oder eins deiner Bilder anklicken
            </span>
            {error ? (
              <span
                role="alert"
                className="text-q-caption-sm-regular text-q-state-error-fg"
              >
                {error}
              </span>
            ) : null}
          </button>
        }
      />
    </div>
  )
}

function MentionTag({ number }: { number: number }) {
  return (
    <span
      className="rounded-md px-1.5 py-0.5 text-[11px] leading-4 font-semibold text-black"
      style={{ backgroundColor: mentionColor(number - 1) }}
    >
      @Bild{number}
    </span>
  )
}

/** One template place (@Bild2 …) in its colour: click, drop a file or one of the pictures. */
function TemplateSlot({
  number,
  item,
  upload,
  resolve,
  onAdd,
  onRemove,
}: {
  number: number
  item?: MediaItem
  upload: (file: File) => Promise<AssetLibraryItem>
  resolve: ResolveUrl
  onAdd: (selection: AssetSelection[]) => void
  onRemove: (id: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const { busy, error, take } = useTake(upload, onAdd)
  const { over, armed, handlers } = useDropTarget(
    (files) => void take(files),
    (urls) => {
      const known = urls.map(resolve).find(Boolean)
      if (known) onAdd([known])
    }
  )
  const color = mentionColor(number - 1)
  return (
    <div className="flex flex-col gap-1">
      <div
        {...handlers}
        role="button"
        tabIndex={0}
        aria-label={`@Bild${number}: Vorlage hinzufügen`}
        onClick={() => !item && input.current?.click()}
        onKeyDown={(event) => {
          if (!item && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault()
            input.current?.click()
          }
        }}
        className={cn(
          "relative aspect-square overflow-hidden rounded-xl border-2 transition-[background-color,box-shadow,transform] duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          item ? "border-solid" : "cursor-pointer border-transparent",
          (over || armed) && "bg-white/5",
          !item && armed && "scale-[1.04]"
        )}
        style={item ? { borderColor: color } : undefined}
      >
        {/* empty: its own colour, moving – green while a picture is over it */}
        {item ? null : (
          <MarchingBorder
            active={over || armed}
            radius={12}
            color={`color-mix(in oklab, ${color} 55%, transparent)`}
          />
        )}
        {item ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- user uploads bypass the image proxy */}
            <img
              src={item.url}
              alt={`Vorlage @Bild${number}`}
              className="absolute inset-0 size-full object-cover"
            />
            <button
              type="button"
              aria-label={`@Bild${number} entfernen`}
              onClick={(event) => {
                event.stopPropagation()
                onRemove(item.id)
              }}
              className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/80"
            >
              <X className="size-3.5" />
            </button>
          </>
        ) : (
          <span className="flex size-full items-center justify-center text-q-text-secondary">
            {busy ? (
              <Loader2 className="size-5 animate-spin" />
            ) : (
              <Plus className="size-5" />
            )}
          </span>
        )}
        <span className="pointer-events-none absolute bottom-1 left-1">
          <MentionTag number={number} />
        </span>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            void take(Array.from(event.target.files ?? []))
            event.target.value = ""
          }}
        />
      </div>
      {error ? (
        <span
          role="alert"
          className="text-q-caption-sm-regular text-q-state-error-fg"
        >
          {error}
        </span>
      ) : null}
    </div>
  )
}

/** The edit window over a frosted feed; a click on the frosted part closes it. */
export function EditOverlay({
  source,
  templates,
  max,
  upload,
  resolve,
  onAddTemplates,
  onRemove,
  onClose,
}: {
  source: MediaItem
  templates: MediaItem[]
  /** how many templates the model takes */
  max: number
  upload: (file: File) => Promise<AssetLibraryItem>
  resolve: ResolveUrl
  onAddTemplates: (selection: AssetSelection[]) => void
  onRemove: (id: string) => void
  onClose: () => void
}) {
  return (
    <div
      className="absolute inset-0 z-[5] flex items-center justify-center bg-background/55 px-6 pt-4 backdrop-blur-md"
      // keeps the window clear of the dock floating over the feed
      style={{ paddingBottom: "var(--dock-space, 24px)" }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Bild bearbeiten"
        className="relative flex max-h-full gap-5 rounded-3xl border border-white/10 bg-card/90 p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Schließen – zurück zu Bild auswählen"
          onClick={onClose}
          className="absolute -top-3 -right-3 z-[1] flex size-8 items-center justify-center rounded-full border border-white/10 bg-card text-q-text-secondary hover:text-foreground"
        >
          <X className="size-4" />
        </button>
        {/* as wide as the picture: the frame hugs it, the hint wraps below it */}
        <div className="flex w-min min-w-0 flex-col gap-2">
          <div className="flex items-center gap-2 whitespace-nowrap">
            <MentionTag number={1} />
            <span className="text-q-body-sm-medium text-foreground">
              Dieses Bild wird bearbeitet
            </span>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- user uploads bypass the image proxy */}
          <img
            src={source.url}
            alt="Bild, das bearbeitet wird"
            className="max-h-[min(50vh,600px)] max-w-[min(44vw,720px)] self-start rounded-2xl object-contain"
            style={{ boxShadow: `0 0 0 3px ${mentionColor(0)}` }}
          />
          <span className="flex items-center gap-1.5 text-q-body-sm-regular text-q-text-secondary">
            <ArrowDown className="size-4 shrink-0" />
            Unten beschreiben, was sich ändern soll – mit @ erwähnst du die
            Bilder.
          </span>
        </div>
        <div className="flex w-[clamp(110px,15vh,170px)] shrink-0 flex-col gap-3">
          <span className="flex flex-col">
            <span className="text-q-body-sm-medium text-foreground">
              Vorlagen
            </span>
            <span className="text-q-caption-sm-regular text-q-text-secondary">
              optional, z. B. eine Jacke oder ein Stil
            </span>
          </span>
          {Array.from({ length: max }, (_, index) => (
            <TemplateSlot
              key={templates[index]?.id ?? `frei-${index}`}
              number={index + 2}
              item={templates[index]}
              upload={upload}
              resolve={resolve}
              onAdd={onAddTemplates}
              onRemove={onRemove}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
