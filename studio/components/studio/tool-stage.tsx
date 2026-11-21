"use client"

import { useEffect, useRef, useState } from "react"
import type { DragEvent, ReactNode } from "react"
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FolderOpen,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  X,
} from "lucide-react"

import { loadToolPrompts, saveToolPrompt } from "@/generation/actions"

import type { MediaItem, MediaRole } from "@/generation/catalog"
import type { AssetLibraryItem, AssetSelection } from "@/lib/studio/uploads"
import { useFileDragging } from "@/lib/studio/file-drag"
import { cn } from "@/lib/utils"

import { AssetLibraryModal } from "./asset-library"
import { MarchingBorder } from "./marching-border"

/**
 * ToolStage — the top of a tool's workspace: big dashed drop fields for its images
 * (the very same source/reference slots as the dock below, so both stay in sync),
 * a dim example inside each empty field, and "So funktioniert's" – a real
 * before/after made with our own models (public/beispiele).
 */

type Slot = {
  role: MediaRole
  title: string
  hint: string
  /** shown very dark inside the empty field */
  example: string
  /** may stay empty */
  optional?: boolean
  /** a large area that takes as many images as the model allows, tile by tile */
  many?: boolean
}

type Stage = {
  slots: Slot[]
  /** what sits between two fields: the second image goes into the first */
  joiner?: "into"
  howto: {
    inputs: string[]
    /** the text typed into the prompt box for this example */
    prompt?: string
    result: string
    /** the result is a cut-out: checkerboard behind it */
    transparent?: boolean
    /** the result is a wide sheet (16:9) */
    wide?: boolean
    caption: string
  }
  /** Ready prompts (TOOL_PROMPT_PRESETS) with their own example: while one of them is saved as
      the tool's prompt, the empty fields and "So funktioniert's" show it instead – so one sees at
      once which mode is on (Hendrik 21.11.2026). Keyed by the preset's name. */
  modes?: Record<string, StageMode>
}

/** What a ready prompt shows instead of the standard example. */
type StageMode = {
  /** the dim example in the empty fields, in slot order */
  examples?: string[]
  inputs?: string[]
  result?: string
  caption?: string
}

const STAGES: Record<string, Stage> = {
  person: {
    slots: [
      {
        role: "source",
        title: "Szene",
        hint: "Bild mit der Person, die ersetzt werden soll",
        example: "/beispiele/person-szene.webp",
      },
      {
        role: "reference",
        title: "Neue Person",
        hint: "Foto der Person, die hinein soll",
        example: "/beispiele/person-neu.webp",
      },
    ],
    joiner: "into",
    howto: {
      inputs: ["/beispiele/person-szene.webp", "/beispiele/person-neu.webp"],
      result: "/beispiele/person-ergebnis.webp",
      caption:
        "Pose, Kleidung, Licht und Ort bleiben – nur die Person wechselt. Am besten mit einer Person im Bild.",
    },
  },
  freistellen: {
    slots: [
      {
        role: "source",
        title: "Bild",
        hint: "Foto mit Motiv – Person, Tier oder Gegenstand",
        example: "/beispiele/freistellen-vorher.webp",
      },
    ],
    howto: {
      inputs: ["/beispiele/freistellen-vorher.webp"],
      result: "/beispiele/freistellen-nachher.webp",
      transparent: true,
      caption:
        "Ergebnis: PNG mit durchsichtigem Hintergrund (Karo-Muster) – auch Haare werden sauber ausgeschnitten.",
    },
  },
  hintergrund: {
    slots: [
      {
        role: "source",
        title: "Bild",
        hint: "Foto mit Person oder Motiv – den neuen Hintergrund unten beschreiben",
        example: "/beispiele/hintergrund-vorher.webp",
      },
    ],
    howto: {
      inputs: ["/beispiele/hintergrund-vorher.webp"],
      prompt: "Strandpromenade mit Palmen bei Sonnenuntergang",
      result: "/beispiele/hintergrund-nachher.webp",
      caption:
        "Person, Pose und Kleidung bleiben, das Licht passt sich dem neuen Ort an.",
    },
  },
  charakter: {
    slots: [
      {
        role: "reference",
        title: "Figur",
        hint: "Das erste Bild ist das Hauptbild, weitere zeigen dieselbe Figur von anderen Seiten – verschiedene Figuren werden zu einer gemischt.",
        example: "/beispiele/charakter-vorlage.webp",
        many: true,
      },
    ],
    howto: {
      inputs: ["/beispiele/charakter-vorlage.webp"],
      result: "/beispiele/charakter-sheet.webp",
      wide: true,
      caption:
        "Ein Blatt mit Vorder-, Seiten-, Rück- und Dreiviertelansicht plus großem Gesicht – ideal als Vorlage für weitere Bilder. Unter „Stil“ auch als Turnaround (5 Ansichten) oder Modellblatt mit Köpfen. Mit Gesicht bis zum Ausschnitt, Händen und Nahaufnahmen: Workflow „Charakter-Sheet“.",
    },
    modes: {
      // the photo sheet is the preset's own preview (comfy-bruecke.py); the 3D figure in front of
      // it was made from it with FLUX 3 Klein (21.11.2026)
      Fotorealistisch: {
        examples: ["/beispiele/charakter-foto-vorlage.webp"],
        inputs: ["/beispiele/charakter-foto-vorlage.webp"],
        result: "/beispiele/charakter-preset-foto.webp",
        caption:
          "Fotorealistisch: aus einer 3D-Figur oder Zeichnung wird ein Blatt aus echten Fotos – echte Haut, echter Stoff, Studiolicht. Vorder-, Seiten-, Rück- und Dreiviertelansicht plus großes Gesicht. Zurück zum normalen Blatt: Stift → „Standard“.",
      },
    },
  },
  fashion: {
    slots: [
      {
        role: "source",
        title: "Outfit",
        hint: "Foto einer Person, auf dem die Kleidung gut zu sehen ist",
        example: "/beispiele/fashion-vorher.webp",
      },
    ],
    howto: {
      inputs: ["/beispiele/fashion-vorher.webp"],
      result: "/beispiele/fashion-sheet.webp",
      caption:
        "Die Kleidung der Person fotorealistisch, vorne und hinten, ohne die Person – als Vorlage, um sie einer anderen Person anzuziehen. Unter „Stil“ wählbar: unsichtbare Puppe, Flatlay, Produktblatt oder technische Zeichnung.",
    },
  },
  hochskalieren: {
    slots: [
      {
        role: "source",
        title: "Bild",
        hint: "Kleines oder unscharfes Bild – den Faktor unten wählen",
        example: "/beispiele/hochskalieren-nachher.webp",
      },
    ],
    howto: {
      inputs: ["/beispiele/hochskalieren-vorher.webp"],
      result: "/beispiele/hochskalieren-nachher.webp",
      caption:
        "Ausschnitt aus einem Bild mit nur 192 × 256 Pixeln, hochgerechnet mit SeedVR2: Fell und Augen bekommen echte Details.",
    },
  },
}

export function hasToolStage(toolId: string | undefined): boolean {
  return !!toolId && toolId in STAGES
}

/** Files from a drop – a dropped folder is opened, its images in name order. */
export async function droppedFiles(data: DataTransfer): Promise<File[]> {
  // the entries must be taken during the drop event itself
  const entries = Array.from(data.items)
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => !!entry)
  if (!entries.some((entry) => entry.isDirectory)) return Array.from(data.files)
  const files: File[] = []
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      files.push(
        await new Promise<File>((resolve, reject) =>
          (entry as FileSystemFileEntry).file(resolve, reject)
        )
      )
      return
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    // a folder is read in batches until an empty one comes back
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject)
      )
      if (!batch.length) break
      for (const child of batch) await walk(child)
    }
  }
  for (const entry of entries) await walk(entry)
  return files.sort((a, b) => a.name.localeCompare(b.name, "de"))
}

/** `over`: something is over this very place; `armed`: a file or picture is being dragged
    anywhere in the window – every drop place shows itself (green, a little bigger) until it is
    let go, not only the one under the pointer. */
export function useDropTarget(
  onFiles: (files: File[]) => void,
  onUrls: (urls: string[]) => void
) {
  const [over, setOver] = useState(false)
  const armed = useFileDragging()
  return {
    over,
    armed,
    handlers: {
      onDragOver: (event: DragEvent) => {
        event.preventDefault()
        event.stopPropagation()
        setOver(true)
      },
      // only when it really leaves – not on every child it passes over
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setOver(false)
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault()
        event.stopPropagation()
        setOver(false)
        if (event.dataTransfer.files.length)
          void droppedFiles(event.dataTransfer).then(onFiles)
        else
          onUrls(
            (
              event.dataTransfer.getData("text/uri-list") ||
              event.dataTransfer.getData("text/plain")
            )
              .split(/\s+/)
              .filter(Boolean)
          )
      },
    },
  }
}

/** A static example picture that cross-fades when it changes (another mode of the prompt):
    the new one fades in over the old one, which fades out underneath and is then dropped.
    `className` places and dims each picture (it must be absolute or fill its box). */
function FadeImg({ src, className }: { src: string; className: string }) {
  const [now, setNow] = useState(src)
  const [before, setBefore] = useState<string | null>(null)
  // a new picture: remember the old one for the fade (state adjusted while rendering)
  if (src !== now) {
    setBefore(now)
    setNow(src)
  }
  return (
    <>
      {before ? (
        // eslint-disable-next-line @next/next/no-img-element -- static example
        <img
          key={`vorher-${before}`}
          src={before}
          alt=""
          aria-hidden
          className={cn(
            className,
            "animate-out duration-500 fill-mode-forwards fade-out motion-reduce:hidden"
          )}
        />
      ) : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- static example */}
      <img
        key={now}
        src={now}
        alt=""
        aria-hidden
        onAnimationEnd={() => setBefore(null)}
        className={cn(
          className,
          before && "animate-in duration-500 fade-in motion-reduce:animate-none"
        )}
      />
    </>
  )
}

/** Charakter-Sheet: one large area – a tile per image, "+" for the next, grey squares
    for what still fits; files, several at once, or a whole folder. */
function DropArea({
  slot,
  items,
  max,
  library,
  upload,
  onPick,
  onFiles,
  onUrls,
  onRemove,
}: {
  slot: Slot
  items: MediaItem[]
  max: number
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  /** pictures chosen in the library */
  onPick: (selection: AssetSelection[]) => void
  onFiles: (files: File[]) => Promise<void>
  onUrls: (urls: string[]) => void
  onRemove: (id: string) => void
}) {
  const filesInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const free = Math.max(0, max - items.length)

  const take = async (files: File[]) => {
    const images = files.filter((file) => file.type.startsWith("image/"))
    if (!images.length) return
    setError(null)
    setNote(
      images.length > free
        ? `Platz für ${free === 1 ? "ein weiteres Bild" : `${free} weitere Bilder`} – ${images.length - free} ${images.length - free === 1 ? "wurde" : "wurden"} nicht übernommen.`
        : null
    )
    if (!free) return
    setBusy(true)
    try {
      await onFiles(images.slice(0, free))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }
  const { over, armed, handlers } = useDropTarget(
    (files) => void take(files),
    (urls) => onUrls(urls.slice(0, free))
  )
  // "+" opens the library (own pictures and uploads); several can be picked at once
  const [picking, setPicking] = useState(false)
  const pick = () => setPicking(true)

  return (
    <div className="flex w-[clamp(260px,42vh,450px)] shrink-0 flex-col gap-2">
      <div
        {...handlers}
        title={slot.hint}
        className={cn(
          "relative grid grid-cols-2 gap-3 rounded-2xl border-2 border-transparent p-3 transition-[background-color,box-shadow,transform] duration-200",
          (over || armed) && "scale-[1.02] bg-primary/5",
          over &&
            "shadow-[0_0_28px_-6px_color-mix(in_oklab,var(--primary)_60%,transparent)]"
        )}
      >
        <MarchingBorder active={over || armed} radius={16} />
        {/* what goes here, in a darker band at the top fading away downwards */}
        <span className="col-span-2 -mx-3 -mt-3 -mb-6 rounded-t-[14px] bg-[linear-gradient(to_bottom,rgb(0_0_0/0.85)_0%,rgb(0_0_0/0.8)_40%,rgb(0_0_0/0.4)_70%,transparent_100%)] px-3 pt-3.5 pb-9 text-center text-base font-bold text-foreground">
          {slot.title}
        </span>
        {items.map((item, index) => (
          <div
            key={item.id}
            className="group relative aspect-square overflow-hidden rounded-xl border border-white/10"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- user uploads bypass the image proxy */}
            <img
              src={item.url}
              alt={`${slot.title} ${index + 1}`}
              className="absolute inset-0 size-full object-cover"
            />
            {index === 0 ? (
              <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] text-white backdrop-blur-sm">
                Hauptbild
              </span>
            ) : null}
            <button
              type="button"
              aria-label={`Bild ${index + 1} entfernen`}
              onClick={() => onRemove(item.id)}
              className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/80"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {free ? (
          <button
            type="button"
            aria-label={`${slot.title}: Bilder hinzufügen`}
            onClick={pick}
            className="relative flex aspect-square flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-white/15 bg-white/[0.03] text-center hover:border-white/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {items.length === 0 ? (
              // the example, very dark: this is what goes here
              <FadeImg
                src={slot.example}
                className="pointer-events-none absolute inset-0 size-full object-cover opacity-[0.13] grayscale"
              />
            ) : null}
            <span className="relative flex size-11 items-center justify-center rounded-full border border-white/20 bg-black/30 text-foreground">
              {busy ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <Plus className="size-5" />
              )}
            </span>
            <span className="relative px-2 text-sm font-bold text-foreground/60">
              Hierher ziehen oder klicken
            </span>
          </button>
        ) : null}
        {/* grey squares: room for more */}
        {Array.from({ length: Math.max(0, free - 1) }, (_, index) => (
          <span
            key={`frei-${index}`}
            aria-hidden
            className="aspect-square rounded-xl bg-white/[0.03]"
          />
        ))}
        <input
          ref={filesInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            void take(Array.from(event.target.files ?? []))
            event.target.value = ""
          }}
        />
        <input
          // a whole folder; React has no prop for this attribute
          ref={(node) => {
            folderInput.current = node
            node?.setAttribute("webkitdirectory", "")
          }}
          type="file"
          hidden
          onChange={(event) => {
            void take(
              Array.from(event.target.files ?? []).sort((a, b) =>
                a.name.localeCompare(b.name, "de")
              )
            )
            event.target.value = ""
          }}
        />
      </div>
      {free ? (
        <AssetLibraryModal
          open={picking}
          onOpenChange={setPicking}
          items={library}
          onUpload={upload}
          accept={["image"]}
          maxSelections={free}
          onSelectMany={onPick}
        />
      ) : null}
      <span className="flex flex-col gap-0.5 px-0.5">
        <span className="flex items-center justify-between gap-2">
          <span className="text-q-body-sm-regular text-q-text-secondary">
            {items.length} von {max} Bildern
          </span>
          <button
            type="button"
            onClick={() => folderInput.current?.click()}
            disabled={!free}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-q-body-sm-regular text-q-text-secondary hover:bg-white/8 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            <FolderOpen className="size-3.5" />
            Ordner wählen
          </button>
        </span>
        {note ? (
          <span className="text-q-body-sm-regular text-q-text-secondary">
            {note}
          </span>
        ) : null}
        {error ? (
          <span
            role="alert"
            className="text-q-caption-sm-regular text-q-state-error-fg"
          >
            {error}
          </span>
        ) : null}
      </span>
    </div>
  )
}

function DropSlot({
  slot,
  item,
  library,
  upload,
  onPick,
  onFiles,
  onUrls,
  onRemove,
}: {
  slot: Slot
  item?: MediaItem
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  /** a picture chosen in the library */
  onPick: (selection: AssetSelection) => void
  onFiles: (files: File[]) => Promise<void>
  onUrls: (urls: string[]) => void
  onRemove: (id: string) => void
}) {
  // a click opens the library (own pictures and uploads), like in "Bild bearbeiten"
  const [picking, setPicking] = useState(false)
  const [over, setOver] = useState(false)
  const armed = useFileDragging()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const take = async (files: File[]) => {
    const images = files.filter((file) => file.type.startsWith("image/"))
    if (!images.length) return
    setBusy(true)
    setError(null)
    try {
      await onFiles(images.slice(0, 1))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }
  const drop = (event: DragEvent) => {
    event.preventDefault()
    event.stopPropagation()
    setOver(false)
    if (event.dataTransfer.files.length)
      void take(Array.from(event.dataTransfer.files))
    else
      onUrls(
        (
          event.dataTransfer.getData("text/uri-list") ||
          event.dataTransfer.getData("text/plain")
        )
          .split(/\s+/)
          .filter(Boolean)
      )
  }

  return (
    <div className="flex w-[clamp(150px,30vh,320px)] shrink-0 flex-col gap-2">
      <div
        role="button"
        tabIndex={0}
        aria-label={`${slot.title}: Bild hinzufügen`}
        onClick={() => !item && setPicking(true)}
        onKeyDown={(event) => {
          if (!item && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault()
            setPicking(true)
          }
        }}
        onDragOver={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setOver(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setOver(false)
        }}
        onDrop={drop}
        title={item ? undefined : slot.hint}
        className={cn(
          "group relative aspect-[3/4] overflow-hidden rounded-2xl border-2 transition-[background-color,box-shadow,transform] duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          item ? "border-white/10" : "cursor-pointer border-transparent",
          (over || armed) && "scale-[1.02] bg-primary/5",
          over &&
            "shadow-[0_0_28px_-6px_color-mix(in_oklab,var(--primary)_60%,transparent)]"
        )}
      >
        {/* empty: a moving grey dashed frame invites a picture; green while one is dragged */}
        {!item || over || armed ? (
          <MarchingBorder active={over || armed} radius={16} />
        ) : null}
        {item ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- user uploads bypass the image proxy */}
            <img
              src={item.url}
              alt={slot.title}
              className="absolute inset-0 size-full object-cover"
            />
            <button
              type="button"
              aria-label={`${slot.title} entfernen`}
              onClick={(event) => {
                event.stopPropagation()
                onRemove(item.id)
              }}
              className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/80"
            >
              <X className="size-3.5" />
            </button>
          </>
        ) : (
          <>
            {/* the example, very dark: this is what goes here */}
            <FadeImg
              src={slot.example}
              className="pointer-events-none absolute inset-0 size-full object-cover opacity-[0.13] grayscale"
            />
            {/* what goes here, bold in a darker band at the top that fades away downwards */}
            <span className="absolute inset-x-0 top-0 bg-[linear-gradient(to_bottom,rgb(0_0_0/0.85)_0%,rgb(0_0_0/0.8)_45%,rgb(0_0_0/0.4)_75%,transparent_100%)] px-3 pt-3.5 pb-16 text-center text-base font-bold text-foreground">
              {slot.title}
              {slot.optional ? (
                <span className="font-normal text-q-text-secondary">
                  {" "}
                  (optional)
                </span>
              ) : null}
            </span>
            <span className="relative flex size-full flex-col items-center justify-center gap-2 p-3 text-center">
              <span className="flex size-12 items-center justify-center rounded-full border border-white/20 bg-black/30 text-foreground">
                {busy ? (
                  <Loader2 className="size-5 animate-spin" />
                ) : (
                  <Plus className="size-5" />
                )}
              </span>
              <span className="text-sm font-bold text-foreground/60">
                Hierher ziehen oder klicken
              </span>
            </span>
          </>
        )}
      </div>
      <AssetLibraryModal
        open={picking}
        onOpenChange={setPicking}
        items={library}
        onUpload={upload}
        accept={["image"]}
        onSelect={onPick}
      />
      {/* the title stands in the field; the explanation is in "So funktioniert's" */}
      {item ? (
        <span className="px-0.5 text-q-body-md-medium text-foreground">
          {slot.title}
        </span>
      ) : null}
      {error ? (
        <span
          role="alert"
          className="px-0.5 text-q-caption-sm-regular text-q-state-error-fg"
        >
          {error}
        </span>
      ) : null}
    </div>
  )
}

function Thumb({
  src,
  checker,
  wide,
}: {
  src: string
  checker?: boolean
  wide?: boolean
}) {
  return (
    // the box keeps the size; the picture in it cross-fades when the mode changes
    <span
      className={cn(
        "relative h-[clamp(96px,20vh,213px)] shrink-0 overflow-hidden rounded-xl",
        wide ? "aspect-video" : "aspect-[3/4]",
        checker && "q-checker"
      )}
    >
      <FadeImg src={src} className="absolute inset-0 size-full object-cover" />
    </span>
  )
}

/** Tools whose fixed prompt (in the bridge) can be changed here – the others take no text
    (remove background, upscale) or are nothing but the user's own text (edit). */
const EDITABLE_PROMPTS = new Set([
  "hintergrund",
  "person",
  "charakter",
  "fashion",
])

/** A ready prompt to pick while editing (from the bridge, TOOL_PROMPT_PRESETS). */
type PromptPreset = { name: string; text: string; bild: string }

type ToolPrompt = {
  standard: string
  aktuell: string
  eigen: boolean
  /** further ready prompts besides the standard one (Charakter-Sheet, Fashion-Sheet) */
  presets?: PromptPreset[]
}

/** Standard first (with the tool's own example result), then the bridge's presets. */
function presetsOf(current: ToolPrompt, standardBild: string): PromptPreset[] {
  return [
    { name: "Standard", text: current.standard, bild: standardBild },
    ...(current.presets ?? []),
  ]
}

/** The preset a prompt text is, if any – otherwise it is the user's own ("Eigener Prompt"). */
function presetFor(text: string, presets: PromptPreset[]) {
  return presets.find((p) => p.text.trim() === text.trim())
}

/** While the pencil is open, the drop fields on the left make room for the ready prompts:
    small previews one above the other, the one in the editor ringed in green. Changing the
    text by hand selects none of them (own prompt); the tick saves either way. */
function PresetColumn({
  presets,
  draft,
  onPick,
}: {
  presets: PromptPreset[]
  draft: string
  onPick: (text: string) => void
}) {
  const active = presetFor(draft, presets)
  return (
    <div className="flex h-[clamp(200px,40vh,427px)] w-[clamp(180px,22vw,300px)] flex-col gap-3">
      <span className="text-q-body-sm-medium text-q-text-secondary">
        Vorlagen für den Prompt
      </span>
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {presets.map((preset) => {
          const on = preset === active
          return (
            <button
              key={preset.name}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(preset.text)}
              className={cn(
                "group relative min-h-0 flex-1 overflow-hidden rounded-xl border-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                on ? "border-primary" : "border-white/10 hover:border-white/30"
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- static example */}
              <img
                src={preset.bild}
                alt=""
                aria-hidden
                className={cn(
                  "absolute inset-0 size-full object-cover transition-opacity",
                  on ? "opacity-100" : "opacity-60 group-hover:opacity-90"
                )}
              />
              <span className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/85 to-transparent px-3 pt-6 pb-2 text-q-body-sm-medium text-foreground">
                {on ? <Check className="size-4 text-primary" /> : null}
                {preset.name}
              </span>
            </button>
          )
        })}
      </div>
      <span className="text-q-body-sm-regular text-q-text-secondary">
        {active
          ? "Anklicken lädt den Prompt in den Editor, ✓ speichert ihn."
          : "Eigener Prompt – keine Vorlage gewählt. ✓ speichert ihn."}
      </span>
    </div>
  )
}

function parsePrompts(value: unknown): Record<string, ToolPrompt> {
  return value && typeof value === "object"
    ? (value as Record<string, ToolPrompt>)
    : {}
}

/** The pencil under "So funktioniert's": editing swaps the heading for "Aktueller Prompt"
    with a way back to the default, and the pencil for a green tick that saves. */
type PromptControls = {
  editing: boolean
  draft: string
  onDraftChange: (text: string) => void
  error: string | null
  own: boolean
  /** name of the saved ready prompt, when it is one other than the standard */
  presetName?: string
  saving: boolean
  onEdit: () => void
  onSave: () => void
  onReset: () => void
}

function HowTo({
  howto,
  prompt,
}: {
  howto: Stage["howto"]
  prompt?: PromptControls
}) {
  const parts: ReactNode[] = []
  howto.inputs.forEach((src, index) => {
    if (index > 0)
      parts.push(
        <Plus
          key={`plus-${index}`}
          className="size-4 shrink-0 text-q-text-secondary"
        />
      )
    // keyed by place, not picture: a new mode cross-fades instead of swapping
    parts.push(<Thumb key={`eingang-${index}`} src={src} />)
  })
  if (howto.prompt)
    parts.push(
      <Plus
        key="plus-prompt"
        className="size-4 shrink-0 text-q-text-secondary"
      />,
      <span
        key="prompt"
        className="max-w-40 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-q-body-sm-regular text-foreground"
      >
        „{howto.prompt}“
      </span>
    )
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-3xl border border-white/8 bg-white/[0.02] p-5">
      {prompt?.editing ? (
        <span className="flex items-center gap-2 text-q-body-sm-medium text-foreground">
          Aktueller Prompt
          <button
            type="button"
            aria-label="Zurück zum Standard-Prompt"
            title="Zurück zum Standard-Prompt"
            onClick={prompt.onReset}
            className="flex size-7 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <RotateCcw className="size-4" />
          </button>
        </span>
      ) : (
        <span className="text-q-body-sm-medium text-q-text-secondary">
          So funktioniert&apos;s
        </span>
      )}
      {/* While editing, the prompt lies over the example pictures (same size); the
          results below stay where they are. */}
      <div className="relative">
        <div
          className={cn(
            "flex items-center gap-3",
            prompt?.editing && "invisible"
          )}
        >
          {parts}
          <ArrowRight className="size-5 shrink-0 animate-[q-nudge-right_1.4s_ease-in-out_infinite] text-q-text-secondary motion-reduce:animate-none" />
          <Thumb
            src={howto.result}
            checker={howto.transparent}
            wide={howto.wide}
          />
        </div>
        {prompt?.editing ? (
          <textarea
            aria-label="Prompt dieses Werkzeugs"
            value={prompt.draft}
            onChange={(event) => prompt.onDraftChange(event.target.value)}
            className="absolute inset-0 size-full resize-none rounded-xl border border-white/10 bg-black/30 p-3 text-q-body-sm-regular text-foreground outline-none focus-visible:border-white/25"
          />
        ) : null}
      </div>
      <span className="flex items-end justify-between gap-3">
        <span className="max-w-md text-q-body-sm-regular text-q-text-secondary">
          {prompt?.editing ? (
            <>
              {"{prompt}"} = dein Text aus dem Eingabefeld, „image 1“, „image 2“
              = die Bilder in den Feldern
              {prompt.draft.includes("{stil}")
                ? ", {stil} = der unter „Stil“ gewählte Aufbau des Blatts"
                : ""}
              . Am besten auf Englisch.
              {prompt.error ? (
                <span role="alert" className="block text-q-state-error-fg">
                  {prompt.error}
                </span>
              ) : null}
            </>
          ) : (
            howto.caption
          )}
          {prompt?.own && !prompt.editing ? (
            <span className="text-foreground">
              {prompt.presetName
                ? ` · Vorlage „${prompt.presetName}“ aktiv`
                : " · eigener Prompt aktiv"}
            </span>
          ) : null}
        </span>
        {prompt ? (
          <button
            type="button"
            aria-label={prompt.editing ? "Prompt speichern" : "Prompt ändern"}
            title={prompt.editing ? "Prompt speichern" : "Prompt ändern"}
            disabled={prompt.saving}
            onClick={prompt.editing ? prompt.onSave : prompt.onEdit}
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
              prompt.editing
                ? "bg-primary text-primary-foreground hover:bg-primary/85"
                : "text-q-text-secondary hover:bg-white/8 hover:text-foreground"
            )}
          >
            {prompt.saving ? (
              <Loader2 className="size-4 animate-spin" />
            ) : prompt.editing ? (
              <Check className="size-4" />
            ) : (
              <Pencil className="size-4" />
            )}
          </button>
        ) : null}
      </span>
    </div>
  )
}

export function ToolStage({
  toolId,
  roles,
  media,
  library,
  upload,
  onAdd,
  onRemove,
}: {
  toolId: string
  /** how many images of each kind the model takes */
  roles: Partial<Record<MediaRole, number>>
  media: MediaItem[]
  /** the studio's own images, so ones dragged in from the feed are reused */
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  onAdd: (role: MediaRole, selection: AssetSelection[]) => void
  onRemove: (id: string) => void
}) {
  const editable = EDITABLE_PROMPTS.has(toolId)
  const [prompts, setPrompts] = useState<Record<string, ToolPrompt>>({})
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [saving, setSaving] = useState(false)
  const [promptError, setPromptError] = useState<string | null>(null)
  useEffect(() => {
    if (!editable) return
    loadToolPrompts()
      .then((value) => setPrompts(parsePrompts(value)))
      .catch(() => undefined)
  }, [editable])
  const current = prompts[toolId]

  const stage = STAGES[toolId]
  if (!stage) return null
  const presets = current?.presets?.length
    ? presetsOf(current, stage.howto.result)
    : null
  const savedPreset =
    current && presets ? presetFor(current.aktuell, presets) : undefined
  // the saved ready prompt brings its own example (empty fields and "So funktioniert's")
  const mode = savedPreset ? stage.modes?.[savedPreset.name] : undefined
  const howto: Stage["howto"] = mode
    ? {
        ...stage.howto,
        inputs: mode.inputs ?? stage.howto.inputs,
        result: mode.result ?? stage.howto.result,
        caption: mode.caption ?? stage.howto.caption,
      }
    : stage.howto
  const slots = stage.slots.map((slot, index) => {
    const example = mode?.examples?.[index]
    return example ? { ...slot, example } : slot
  })
  const controls: PromptControls | undefined =
    editable && current
      ? {
          editing,
          draft,
          onDraftChange: setDraft,
          error: promptError,
          own: current.eigen,
          presetName:
            savedPreset && savedPreset.name !== "Standard"
              ? savedPreset.name
              : undefined,
          saving,
          onEdit: () => {
            setDraft(current.aktuell)
            setPromptError(null)
            setEditing(true)
          },
          onReset: () => setDraft(current.standard),
          onSave: () => {
            setSaving(true)
            setPromptError(null)
            saveToolPrompt(toolId, draft)
              .then((value) => {
                setPrompts(parsePrompts(value))
                setEditing(false)
              })
              .catch((caught: unknown) =>
                setPromptError(
                  caught instanceof Error ? caught.message : String(caught)
                )
              )
              .finally(() => setSaving(false))
          },
        }
      : undefined
  // the n-th field of a role shows the n-th image of that role
  const fromLibrary = (urls: string[]) =>
    urls
      .map((url) => library.find((entry) => entry.src === url))
      .filter((entry): entry is AssetLibraryItem => !!entry)
  const itemFor = (slot: Slot) =>
    media.filter((m) => m.role === slot.role)[
      slots.filter((s) => s.role === slot.role).indexOf(slot)
    ]
  return (
    // centred in the window, about half its height
    <div className="flex flex-col items-center gap-6 py-6">
      <div className="flex flex-wrap items-center justify-center gap-10">
        {editing && presets ? (
          <PresetColumn presets={presets} draft={draft} onPick={setDraft} />
        ) : (
          <div className="flex items-start gap-4">
            {slots.map((slot, index) => (
              // keyed by tool too: a new tool starts with fresh fields (no old error)
              <div
                key={`${toolId}-${index}`}
                className="flex items-start gap-3"
              >
                {index > 0 && stage.joiner === "into" ? (
                  <span className="flex h-[clamp(200px,40vh,427px)] flex-col items-center justify-center gap-1.5 text-q-text-secondary">
                    {/* nudges the way it points: from this field into the other */}
                    <ArrowLeft
                      strokeWidth={3.25}
                      className="size-9 animate-[q-nudge-left_1.4s_ease-in-out_infinite] text-foreground motion-reduce:animate-none"
                    />
                    <span className="text-xs">kommt hinein</span>
                  </span>
                ) : null}
                {slot.many ? (
                  <DropArea
                    slot={slot}
                    items={media.filter((m) => m.role === slot.role)}
                    max={roles[slot.role] ?? 1}
                    library={library}
                    upload={upload}
                    onPick={(selection) => onAdd(slot.role, selection)}
                    onFiles={async (files) =>
                      onAdd(slot.role, await Promise.all(files.map(upload)))
                    }
                    onUrls={(urls) => {
                      const known = fromLibrary(urls)
                      if (known.length) onAdd(slot.role, known)
                    }}
                    onRemove={onRemove}
                  />
                ) : (
                  <DropSlot
                    slot={slot}
                    item={itemFor(slot)}
                    library={library}
                    upload={upload}
                    onPick={(selection) => onAdd(slot.role, [selection])}
                    onFiles={async (files) =>
                      onAdd(slot.role, await Promise.all(files.map(upload)))
                    }
                    onUrls={(urls) => {
                      const known = fromLibrary(urls)
                      if (known.length) onAdd(slot.role, known.slice(0, 1))
                    }}
                    onRemove={onRemove}
                  />
                )}
              </div>
            ))}
          </div>
        )}
        <HowTo howto={howto} prompt={controls} />
      </div>
    </div>
  )
}
