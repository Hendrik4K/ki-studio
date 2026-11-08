/* eslint-disable @next/next/no-img-element */
"use client"

import { Fragment, useState } from "react"
import { ChevronRight, Loader2, Plus, X } from "lucide-react"

import type { MediaItem, MediaRole } from "@/generation/catalog"
import type { AssetLibraryItem, AssetSelection } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"

import { MarchingBorder } from "./marching-border"
import { AssetLibraryModal } from "./asset-library"
import { useDropTarget } from "./tool-stage"

/**
 * Start- und Endframe: the pictures side by side, left to right. Between every two of them one
 * part of the video is made; "+" on the right adds the next picture – the last end frame then
 * starts the new part. Up to `max` pictures; the results appear below as usual.
 */

const TILE = "h-[clamp(150px,26vh,240px)] aspect-[3/4] shrink-0"

export function KeyframeStage({
  media,
  max,
  library,
  upload,
  onAdd,
  onRemove,
}: {
  media: MediaItem[]
  max: number
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  onAdd: (role: MediaRole, selection: AssetSelection[]) => void
  onRemove: (id: string) => void
}) {
  const frames = media.filter((m) => m.role === "reference")
  const parts = Math.max(0, frames.length - 1)
  return (
    <div className="flex flex-col items-center gap-3 py-6">
      <div className="flex max-w-full items-center gap-2 overflow-x-auto px-2 pb-2">
        {frames.map((frame, index) => (
          <Fragment key={frame.id}>
            {index > 0 ? <Part index={index} /> : null}
            <Frame
              item={frame}
              label={
                index === 0
                  ? "Start"
                  : index === frames.length - 1
                    ? "Ende"
                    : `Bild ${index + 1}`
              }
              onRemove={() => onRemove(frame.id)}
            />
          </Fragment>
        ))}
        {frames.length < max ? (
          <>
            {frames.length > 0 ? <Part index={frames.length} next /> : null}
            <AddFrame
              label={
                frames.length === 0
                  ? "Startbild"
                  : frames.length === 1
                    ? "Endbild"
                    : "Nächstes Bild"
              }
              library={library}
              upload={upload}
              onAdd={(selection) => onAdd("reference", selection)}
            />
            {frames.length === 0 ? (
              <>
                <Part index={1} next />
                <div
                  className={cn(
                    TILE,
                    "flex items-center justify-center rounded-2xl border-2 border-dashed border-white/10 text-xs text-q-text-tertiary"
                  )}
                >
                  Endbild
                </div>
              </>
            ) : null}
          </>
        ) : null}
      </div>
      <p className="text-xs text-q-text-secondary">
        {frames.length < 2
          ? "Mindestens zwei Bilder: das Video läuft vom Start- zum Endbild."
          : `${frames.length} Bilder · ${parts} ${parts === 1 ? "Abschnitt" : "Abschnitte"} – sie werden zu einem Video aneinandergehängt.`}
        {frames.length >= max ? ` Mehr als ${max} Bilder gehen nicht.` : ""}
      </p>
    </div>
  )
}

/** Between two pictures: the part of the video made there. */
function Part({ index, next = false }: { index: number; next?: boolean }) {
  return (
    <span
      className={cn(
        "flex shrink-0 flex-col items-center gap-1 px-1 text-[11px]",
        next ? "text-q-text-tertiary" : "text-primary/80"
      )}
    >
      <ChevronRight className="size-5" />
      <span className="whitespace-nowrap">Abschnitt {index}</span>
    </span>
  )
}

function Frame({
  item,
  label,
  onRemove,
}: {
  item: MediaItem
  label: string
  onRemove: () => void
}) {
  return (
    <div
      className={cn(
        TILE,
        "group relative overflow-hidden rounded-2xl border border-white/15 bg-black"
      )}
    >
      <img
        src={item.url}
        alt={item.name ?? label}
        className="size-full object-cover"
        draggable={false}
      />
      <span className="absolute top-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">
        {label}
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${label} entfernen`}
        title="Entfernen"
        className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 hover:bg-red-500/80 focus-visible:opacity-100"
      >
        <X className="size-3.5" />
      </button>
    </div>
  )
}

/** The dashed "+" field: pick from the gallery or uploads, or drop a picture on it. */
function AddFrame({
  label,
  library,
  upload,
  onAdd,
}: {
  label: string
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  onAdd: (selection: AssetSelection[]) => void
}) {
  const [busy, setBusy] = useState(false)
  const drop = useDropTarget(
    (files) => {
      const image = files.find((file) => file.type.startsWith("image/"))
      if (!image) return
      setBusy(true)
      upload(image)
        .then((item) => onAdd([item]))
        .catch(() => undefined)
        .finally(() => setBusy(false))
    },
    (urls) => {
      const known = urls
        .map((url) => library.find((entry) => entry.src === url))
        .find((entry) => !!entry)
      if (known) onAdd([known])
    }
  )
  return (
    <AssetLibraryModal
      items={library}
      onUpload={upload}
      accept={["image"]}
      onSelect={(selection) => onAdd([selection])}
      trigger={
        <button
          type="button"
          {...drop.handlers}
          className={cn(
            TILE,
            "relative flex flex-col items-center justify-center gap-2 rounded-2xl text-sm transition-[background-color,box-shadow,transform] duration-200",
            drop.over || drop.armed
              ? "scale-[1.03] bg-primary/5 text-foreground"
              : "text-q-text-secondary hover:text-foreground"
          )}
        >
          <MarchingBorder active={drop.over || drop.armed} radius={16} />
          {busy ? (
            <Loader2 className="size-6 animate-spin" />
          ) : (
            <Plus className="size-7" />
          )}
          <span className="font-bold text-foreground">{label}</span>
          <span className="px-3 text-center text-xs font-bold text-foreground/60">
            klicken oder Bild hierher ziehen
          </span>
        </button>
      }
    />
  )
}
