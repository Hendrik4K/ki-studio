"use client"

/**
 * Der obere Teil eines Werkzeugs (Bild bearbeiten, Hintergrund, Person, Charakter, Fashion …): große
 * Ablagefelder für die Bilder (dieselben Plätze wie im Dock), Beispiele und „So funktioniert's“.
 * Regeln je Werkzeug: STAGES, EDITABLE_PROMPTS, STYLE_TOOLS, TOUR; Beispielbilder unter public/beispiele.
 */

import { useEffect, useRef, useState } from "react"
import type {
  ComponentProps,
  DragEvent,
  FormEvent,
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
  ReactNode,
} from "react"
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FolderOpen,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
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
  /** Styles = ready prompts (TOOL_PROMPT_PRESETS, "Standard" included) with their own examples:
      while one of them is saved as the tool's prompt, the empty fields and "So funktioniert's"
      show its examples – so one sees at once which style is on (Hendrik 21.11.2026). Keyed by
      the preset's name. */
  modes?: Record<string, StageMode>
}

/** One example of a style: the picture(s) going in and what comes out in this style. */
type StyleExample = { inputs: string[]; result: string }

/** What a style shows instead of the standard example: up to three examples to leaf through
    (the empty fields take the shape of their results) and its own explanation. */
type StageMode = {
  examples: StyleExample[]
  caption?: string
}

/** Examples of the styles (beispiele/stile/<tool>/<style>-1.webp …, local only: ~/ki-studio/Lokale-Vorschau), made with FLUX 3 Klein
    from the same three pictures, so only the style differs (21.11.2026). `order` picks the inputs. */
const STILE = "/beispiele/stile"
const CHARAKTER_EINGANG = [
  "/beispiele/charakter-vorlage.webp",
  "/beispiele/charakter-foto-vorlage.webp",
  `${STILE}/charakter/eingang-3.webp`,
]
const FASHION_EINGANG = [
  "/beispiele/fashion-vorher.webp",
  `${STILE}/fashion/eingang-2.webp`,
  `${STILE}/fashion/eingang-3.webp`,
]
function styleExamples(
  tool: "charakter" | "fashion",
  slug: string,
  order = [0, 1, 2]
): StyleExample[] {
  const inputs = tool === "charakter" ? CHARAKTER_EINGANG : FASHION_EINGANG
  return order.map((input, index) => ({
    inputs: [inputs[input]],
    result: `${STILE}/${tool}/${slug}-${index + 1}.webp`,
  }))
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
        // the same name as its area in the strip of the dock below (Hendrik 22.11.2026)
        title: "Person / Motiv",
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
        "Ein Blatt mit Vorder-, Seiten-, Rück- und Dreiviertelansicht plus großem Gesicht – ideal als Vorlage für weitere Bilder. Unter „Stil“ auch als Turnaround (5 Ansichten) oder Modellblatt mit Köpfen. Mit Gesicht bis zum Ausschnitt, Händen und Nahaufnahmen: Workflow „Character Sheet Pro“.",
    },
    modes: {
      Standard: { examples: styleExamples("charakter", "standard") },
      // the first photo sheet is the preset's own preview (comfy-bruecke.py), made from the 3D woman
      Fotorealistisch: {
        examples: styleExamples("charakter", "foto", [1, 0, 2]),
        caption:
          "Fotorealistisch: aus einer 3D-Figur oder Zeichnung wird ein Blatt aus echten Fotos – echte Haut, echter Stoff, Studiolicht. Vorder-, Seiten-, Rück- und Dreiviertelansicht plus großes Gesicht. Zurück zum normalen Blatt: Stift → „Standard“.",
      },
      Anime: {
        examples: styleExamples("charakter", "anime"),
        caption:
          "Anime: klare dünne Linien, Schatten in zwei Stufen, große Augen und kräftige flache Farben – Vorder-, Seiten-, Rück- und Dreiviertelansicht plus Gesicht.",
      },
      "3D-Animationsfilm": {
        examples: styleExamples("charakter", "3d-film"),
        caption:
          "3D-Animationsfilm: eine weiche, runde Figur wie aus einem Kino-Trickfilm – große Augen, weiches Fell oder glatte Haut, warmes Studiolicht.",
      },
      Comic: {
        examples: styleExamples("charakter", "comic"),
        caption:
          "Comic: kräftige schwarze Tuschelinien, Schraffur in den Schatten und flache bunte Farbflächen.",
      },
      "Aquarell-Skizze": {
        examples: styleExamples("charakter", "aquarell"),
        caption:
          "Aquarell-Skizze: ein lockeres Concept-Art-Blatt – Bleistift-Vorzeichnung, durchscheinende Aquarellfarben, Papierstruktur.",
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
    modes: {
      Standard: { examples: styleExamples("fashion", "standard") },
      "Getragen (vorne + hinten)": {
        examples: styleExamples("fashion", "getragen"),
        caption:
          "Getragen: dieselbe Kleidung an einem Model, von vorne und von hinten nebeneinander – grauer Studiohintergrund, echte Stoffe.",
      },
      "Flat-Lay": {
        examples: styleExamples("fashion", "flatlay"),
        caption:
          "Flat-Lay: jedes Teil einmal, flach von oben gelegt wie ein ganzes Outfit – weiches Tageslicht, echte Stoffstruktur.",
      },
      "Unsichtbare Puppe": {
        examples: styleExamples("fashion", "ghost"),
        caption:
          "Unsichtbare Puppe: das ganze Outfit in seiner getragenen Form, aber ohne Körper – wie ein Produktfoto im Onlineshop, auf Weiß.",
      },
      "Technische Zeichnung": {
        examples: styleExamples("fashion", "technisch"),
        caption:
          "Technische Zeichnung: Schnittskizze jedes Teils von vorne und hinten, nur schwarze Linien – mit Nähten, Taschen, Knöpfen und Reißverschlüssen.",
      },
      Modezeichnung: {
        examples: styleExamples("fashion", "modezeichnung"),
        caption:
          "Modezeichnung: eine Fashion-Illustration mit Marker und Fineliner – lange, elegante Figur, die echten Farben und Muster der Kleidung.",
      },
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
          draggable={false}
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
        draggable={false}
        onAnimationEnd={() => setBefore(null)}
        // Beispiele von Modellen mit Umsatzgrenze liegen nur lokal (app/api/lokale-vorschau): fehlt eines, leer statt kaputt
        onError={(event) => {
          event.currentTarget.style.visibility = "hidden"
        }}
        className={cn(
          className,
          before && "animate-in duration-500 fade-in motion-reduce:animate-none"
        )}
      />
    </>
  )
}

/** Width ÷ height of the pictures seen so far (examples are loaded once and then known). */
const ratios = new Map<string, number>()

/** The shape of a picture once it is loaded – until then `fallback`. */
function useRatio(src: string | undefined, fallback: number): number {
  const [, setLoaded] = useState(0)
  useEffect(() => {
    if (!src || ratios.has(src)) return
    const image = new Image()
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) return
      ratios.set(src, image.naturalWidth / image.naturalHeight)
      setLoaded((n) => n + 1)
    }
    image.src = src
  }, [src])
  return (src && ratios.get(src)) || fallback
}

/** The widest shape among pictures (each loaded once) – `fallback` until one is known. */
function useWidestRatio(srcs: string[], fallback: number): number {
  const [, setLoaded] = useState(0)
  const key = srcs.join("\n")
  useEffect(() => {
    let alive = true
    for (const src of key ? key.split("\n") : []) {
      if (ratios.has(src)) continue
      const image = new Image()
      image.onload = () => {
        if (!image.naturalWidth || !image.naturalHeight) return
        ratios.set(src, image.naturalWidth / image.naturalHeight)
        if (alive) setLoaded((n) => n + 1)
      }
      image.src = src
    }
    return () => {
      alive = false
    }
  }, [key])
  const known = srcs
    .map((src) => ratios.get(src))
    .filter((ratio): ratio is number => !!ratio)
  return known.length ? Math.max(...known) : fallback
}

/** Width and height of a field as large as the old 3:4 one of width `base`, in the shape `ratio`
    – a wide sheet gets wider and lower, the area stays (Hendrik 21.11.2026). */
function fieldSize(base: string, ratio: number) {
  const scale = Math.sqrt(4 / 3)
  return {
    width: `calc(${(scale * Math.sqrt(ratio)).toFixed(4)} * ${base})`,
    height: `calc(${(scale / Math.sqrt(ratio)).toFixed(4)} * ${base})`,
  }
}

/** A place to leaf through a style's examples: the mouse wheel over it (at either end the page
    scrolls on), a swipe to the side, or the arrows and dots inside. A swipe is no click. Any
    other props go to the box itself. */
function LeafBox({
  count,
  index,
  onIndex,
  ...props
}: {
  count: number
  index: number
  onIndex: (i: number) => void
} & ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement | null>(null)
  const lastWheel = useRef(0)
  const swipeStart = useRef<number | null>(null)
  const swiped = useRef(false)
  const leafs = count > 1
  useEffect(() => {
    const element = ref.current
    if (!element || !leafs) return
    const wheel = (event: WheelEvent) => {
      const delta =
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? event.deltaX
          : event.deltaY
      if (Math.abs(delta) < 2) return
      const next = index + (delta > 0 ? 1 : -1)
      if (next < 0 || next >= count) return
      event.preventDefault()
      // a touchpad sends many small steps: one picture per moment
      const now = Date.now()
      if (now - lastWheel.current < 350) return
      lastWheel.current = now
      onIndex(next)
    }
    element.addEventListener("wheel", wheel, { passive: false })
    return () => element.removeEventListener("wheel", wheel)
  }, [leafs, count, index, onIndex])
  return (
    <div
      {...props}
      ref={ref}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        props.onPointerDown?.(event)
        if (leafs) swipeStart.current = event.clientX
      }}
      onPointerUp={(event: PointerEvent<HTMLDivElement>) => {
        props.onPointerUp?.(event)
        const start = swipeStart.current
        swipeStart.current = null
        if (!leafs || start === null || Math.abs(event.clientX - start) < 40)
          return
        swiped.current = true
        onIndex((index + (event.clientX < start ? 1 : -1) + count) % count)
      }}
      onPointerCancel={(event: PointerEvent<HTMLDivElement>) => {
        props.onPointerCancel?.(event)
        swipeStart.current = null
      }}
      onClickCapture={(event: MouseEvent<HTMLDivElement>) => {
        if (swiped.current) {
          swiped.current = false
          event.preventDefault()
          event.stopPropagation()
          return
        }
        props.onClickCapture?.(event)
      }}
    />
  )
}

/** Keys on the arrows and dots stay theirs (the drop field opens the library on Enter). */
const keepKey = (event: KeyboardEvent) => event.stopPropagation()
/** for places with nothing to leaf through */
const noIndex = () => undefined

/** Arrows at the sides – they show while the pointer is over the place (group/blaettern). */
function LeafArrows({
  count,
  index,
  onIndex,
  label,
}: {
  count: number
  index: number
  onIndex: (i: number) => void
  label: string
}) {
  if (count < 2) return null
  const go = (step: number) => (event: MouseEvent) => {
    event.stopPropagation()
    onIndex((index + step + count) % count)
  }
  const arrow =
    "absolute top-1/2 z-10 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover/blaettern:opacity-100 hover:bg-black/80 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none"
  return (
    <>
      <button
        type="button"
        aria-label={`${label}: voriges Beispiel`}
        title="Voriges Beispiel"
        onClick={go(-1)}
        onKeyDown={keepKey}
        className={cn(arrow, "left-1.5")}
      >
        <ChevronLeft className="size-4" />
      </button>
      <button
        type="button"
        aria-label={`${label}: nächstes Beispiel`}
        title="Nächstes Beispiel"
        onClick={go(1)}
        onKeyDown={keepKey}
        className={cn(arrow, "right-1.5")}
      >
        <ChevronRight className="size-4" />
      </button>
    </>
  )
}

/** Small dots: which example is on, and a click jumps to another. */
function LeafDots({
  count,
  index,
  onIndex,
  label,
  className,
  still = false,
  paused = false,
}: {
  count: number
  index: number
  onIndex: (i: number) => void
  label: string
  className?: string
  /** only shows where the run-through is (it moves on by itself) – nothing to click */
  still?: boolean
  /** the run-through is held: the filling bar stops where it is */
  paused?: boolean
}) {
  if (count < 2) return null
  if (still)
    // the current bar fills with white from left to right while its example is shown, like a
    // progress bar – full, the next one comes (Hendrik 22.11.2026, round 2)
    return (
      <span
        role="img"
        aria-label={`${label}: Beispiel ${index + 1} von ${count}`}
        className={cn("flex items-center justify-center", className)}
      >
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className="flex h-4 items-center px-0.5">
            <span
              className={cn(
                "relative block h-1.5 overflow-hidden rounded-full bg-white/35 shadow-[0_0_3px_rgb(0_0_0/0.6)] transition-[width] duration-300 motion-reduce:transition-none",
                i === index ? "w-6" : "w-1.5"
              )}
            >
              {i === index ? (
                <span
                  // keyed by the example: each one starts empty
                  key={index}
                  style={{ animationPlayState: paused ? "paused" : "running" }}
                  className="absolute inset-y-0 left-0 w-full animate-[q-width-open_4500ms_linear_forwards] rounded-full bg-foreground [--to:100%] motion-reduce:animate-none"
                />
              ) : null}
            </span>
          </span>
        ))}
      </span>
    )
  return (
    <span className={cn("flex items-center justify-center", className)}>
      {Array.from({ length: count }, (_, i) => (
        <button
          key={i}
          type="button"
          aria-label={`${label}: Beispiel ${i + 1} von ${count}`}
          aria-current={i === index}
          onClick={(event) => {
            event.stopPropagation()
            onIndex(i)
          }}
          onKeyDown={keepKey}
          className="group/punkt flex h-4 items-center px-0.5 focus-visible:outline-none"
        >
          <span
            className={cn(
              "block h-1.5 rounded-full shadow-[0_0_3px_rgb(0_0_0/0.6)] transition-[width,background-color] duration-300 group-focus-visible/punkt:ring-2 group-focus-visible/punkt:ring-ring motion-reduce:transition-none",
              i === index
                ? "w-3.5 bg-foreground"
                : "w-1.5 bg-white/35 group-hover/punkt:bg-white/70"
            )}
          />
        </button>
      ))}
    </span>
  )
}

/** The examples the empty drop fields show (dim) while a style is chosen – their shape too. */
type FieldExamples = {
  srcs: string[]
  index: number
  onIndex: (i: number) => void
  ratio: number
  /** the run-through of the styles: it moves on by itself, the dots only show where it is */
  auto?: boolean
  /** the run-through is held (pointer over "So funktioniert's") */
  paused?: boolean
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
  beispiel,
}: {
  slot: Slot
  items: MediaItem[]
  /** the chosen style's examples: while empty, one wide field in their shape shows them */
  beispiel?: FieldExamples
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
  // empty with a chosen style: one field over the whole width in the shape of its examples
  const showcase = !!beispiel && items.length === 0 && free > 0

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
        {showcase && beispiel ? (
          <LeafBox
            count={beispiel.auto ? 0 : beispiel.srcs.length}
            index={beispiel.index}
            onIndex={beispiel.onIndex}
            style={{
              height: `calc((clamp(260px, 42vh, 450px) - 1.75rem) / ${beispiel.ratio.toFixed(4)})`,
            }}
            className="group/blaettern relative col-span-2 touch-pan-y overflow-hidden rounded-xl border border-white/15 bg-white/[0.03] transition-[height] duration-500 ease-out hover:border-white/30 motion-reduce:transition-none"
          >
            {/* the chosen style's example, very dark: this is what comes out */}
            <FadeImg
              src={beispiel.srcs[beispiel.index] ?? slot.example}
              className="pointer-events-none absolute inset-0 size-full object-cover opacity-[0.16] grayscale"
            />
            <button
              type="button"
              aria-label={`${slot.title}: Bilder hinzufügen`}
              onClick={pick}
              className="relative flex size-full flex-col items-center justify-center gap-2 text-center focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span className="flex size-11 items-center justify-center rounded-full border border-white/20 bg-black/30 text-foreground">
                {busy ? (
                  <Loader2 className="size-5 animate-spin" />
                ) : (
                  <Plus className="size-5" />
                )}
              </span>
              <span className="px-2 text-sm font-bold text-foreground/60">
                Hierher ziehen oder klicken
              </span>
            </button>
            {beispiel.auto ? null : (
              <LeafArrows
                count={beispiel.srcs.length}
                index={beispiel.index}
                onIndex={beispiel.onIndex}
                label={slot.title}
              />
            )}
            <LeafDots
              count={beispiel.srcs.length}
              index={beispiel.index}
              onIndex={beispiel.onIndex}
              label={slot.title}
              still={beispiel.auto}
              paused={beispiel.paused}
              className="absolute inset-x-0 bottom-1.5 z-10"
            />
          </LeafBox>
        ) : free ? (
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
        {/* grey squares: room for more (the wide example field stands for them while empty) */}
        {Array.from(
          { length: showcase ? 0 : Math.max(0, free - 1) },
          (_, index) => (
            <span
              key={`frei-${index}`}
              aria-hidden
              className="aspect-square rounded-xl bg-white/[0.03]"
            />
          )
        )}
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
  beispiel,
}: {
  slot: Slot
  item?: MediaItem
  /** the chosen style's examples: the field takes their shape and shows them dimly */
  beispiel?: FieldExamples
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
  // the field's shape: the chosen style's examples, else the old 3:4
  const size = beispiel
    ? fieldSize("clamp(150px,30vh,320px)", beispiel.ratio)
    : undefined

  return (
    <div
      style={size ? { width: size.width } : undefined}
      className={cn(
        "flex shrink-0 flex-col gap-2",
        size
          ? "transition-[width] duration-500 ease-out motion-reduce:transition-none"
          : "w-[clamp(150px,30vh,320px)]"
      )}
    >
      <LeafBox
        count={beispiel && !item && !beispiel.auto ? beispiel.srcs.length : 0}
        index={beispiel?.index ?? 0}
        onIndex={beispiel?.onIndex ?? noIndex}
        style={size ? { height: size.height } : undefined}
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
          "group group/blaettern relative touch-pan-y overflow-hidden rounded-2xl border-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          size
            ? "transition-[background-color,box-shadow,transform,height] duration-200 [transition-duration:200ms,200ms,200ms,500ms] motion-reduce:transition-none"
            : "aspect-[3/4] transition-[background-color,box-shadow,transform] duration-200",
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
              className={cn(
                "absolute inset-0 size-full",
                // in a style's shape the whole picture stays visible
                size ? "bg-black/40 object-contain" : "object-cover"
              )}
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
            {/* the example, very dark: this is what goes here – with a style, what comes out */}
            <FadeImg
              src={(beispiel && beispiel.srcs[beispiel.index]) ?? slot.example}
              className={cn(
                "pointer-events-none absolute inset-0 size-full grayscale",
                // in the run-through the field keeps one shape: each example whole inside it
                beispiel?.auto ? "object-contain" : "object-cover",
                beispiel ? "opacity-[0.16]" : "opacity-[0.13]"
              )}
            />
            {beispiel ? (
              <>
                {beispiel.auto ? null : (
                  <LeafArrows
                    count={beispiel.srcs.length}
                    index={beispiel.index}
                    onIndex={beispiel.onIndex}
                    label={slot.title}
                  />
                )}
                <LeafDots
                  count={beispiel.srcs.length}
                  index={beispiel.index}
                  onIndex={beispiel.onIndex}
                  label={slot.title}
                  still={beispiel.auto}
                  paused={beispiel.paused}
                  className="absolute inset-x-0 bottom-1.5 z-10"
                />
              </>
            ) : null}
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
      </LeafBox>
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
  frame,
  children,
}: {
  src: string
  checker?: boolean
  wide?: boolean
  /** a fixed room as wide as this shape (the widest example of a run-through): the picture sits
      in its middle, so nothing beside it moves when the next example comes */
  frame?: number
  /** laid over the room – e.g. the style's name above it */
  children?: ReactNode
}) {
  // the box takes the picture's shape (softly, when another style or example comes); the
  // picture in it cross-fades
  const ratio = useRatio(src, wide ? 16 / 9 : 3 / 4)
  const width = (shape: number) =>
    `calc(clamp(96px,20vh,213px) * ${shape.toFixed(4)})`
  const picture = (
    <span
      style={{ width: width(ratio) }}
      className={cn(
        "relative h-[clamp(96px,20vh,213px)] shrink-0 overflow-hidden rounded-xl transition-[width] duration-500 ease-out motion-reduce:transition-none",
        checker && "q-checker"
      )}
    >
      <FadeImg src={src} className="absolute inset-0 size-full object-cover" />
    </span>
  )
  if (!frame && !children) return picture
  return (
    <span
      style={frame ? { width: width(Math.max(frame, ratio)) } : undefined}
      className="relative flex shrink-0 justify-center"
    >
      {picture}
      {children}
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

/** Tools with styles: the ready prompts with examples, own ones to save, built-in ones to hide. */
const STYLE_TOOLS = new Set(["charakter", "fashion"])

/** An own style as the bridge keeps it (werkzeug-stile.json): `bilder` = the last pictures made
    with it, newest first – they are its examples. */
type OwnStyle = { id: string; name: string; text: string; bilder: string[] }
type ToolStyles = { eigene: OwnStyle[]; ausgeblendet: string[] }

/** One style to pick: Standard, a ready prompt of the bridge, or an own one. */
type Style = {
  key: string
  name: string
  text: string
  examples: StyleExample[]
  caption?: string
  /** the id of an own style */
  own?: string
  /** a built-in style hidden by hand */
  hidden: boolean
}

/** Standard first (with the tool's own example), then the bridge's ready prompts, then the own
    styles. Hidden built-in ones stay in the list (marked), so a saved one is still recognised. */
function stylesOf(
  stage: Stage,
  current: ToolPrompt,
  saved: ToolStyles | undefined
): Style[] {
  const hidden = new Set(saved?.ausgeblendet ?? [])
  const presets: PromptPreset[] = [
    { name: "Standard", text: current.standard, bild: stage.howto.result },
    ...(current.presets ?? []),
  ]
  const builtin = presets.map((preset): Style => {
    const mode = stage.modes?.[preset.name]
    const standard = preset.name === "Standard"
    return {
      key: `vorlage:${preset.name}`,
      name: preset.name,
      text: preset.text,
      examples: mode?.examples ?? [
        {
          inputs: stage.howto.inputs,
          result: standard ? stage.howto.result : preset.bild,
        },
      ],
      caption: mode?.caption ?? (standard ? stage.howto.caption : undefined),
      hidden: !standard && hidden.has(preset.name),
    }
  })
  const own = (saved?.eigene ?? []).map((style): Style => ({
    key: `eigen:${style.id}`,
    name: style.name,
    text: style.text,
    examples: style.bilder.map((bild) => ({ inputs: [], result: bild })),
    own: style.id,
    hidden: false,
  }))
  return [...builtin, ...own]
}

/** "So funktioniert's" of the style tools runs through the styles by itself – one example per
    style instead of three of the same (Hendrik 22.11.2026). Order as Hendrik listed them; the
    number picks which of the style's examples, so the figures and outfits take turns. Styles not
    named here (own ones with pictures) follow at the end. */
const TOUR: Record<string, [name: string, example: number][]> = {
  charakter: [
    ["3D-Animationsfilm", 0],
    ["Fotorealistisch", 0],
    ["Aquarell-Skizze", 2],
    ["Comic", 0],
    ["Anime", 1],
    ["Standard", 2],
  ],
  fashion: [
    ["Getragen (vorne + hinten)", 0],
    ["Unsichtbare Puppe", 1],
    ["Standard", 2],
    ["Flat-Lay", 0],
    ["Modezeichnung", 1],
    ["Technische Zeichnung", 2],
  ],
}
/** how long each example of the run-through stays – the filling dot (LeafDots) takes as long:
    change both together (4500ms there) */
const TOUR_MS = 4500

/** One stop of the run-through: a style with one of its examples and its explanation. */
type TourStop = {
  key: string
  name: string
  example: StyleExample
  caption: string
}

/** The run-through of a style tool: from the styles (bridge) when known – hidden ones left out,
    own ones with pictures at the end – else from the built-in examples alone. */
function tourOf(toolId: string, stage: Stage, styles: Style[] | null): TourStop[] {
  const order = TOUR[toolId] ?? []
  const known: Style[] =
    styles?.filter((style) => !style.hidden) ??
    Object.entries(stage.modes ?? {}).map(([name, mode]) => ({
      key: `vorlage:${name}`,
      name,
      text: "",
      examples: mode.examples,
      caption: mode.caption ?? (name === "Standard" ? stage.howto.caption : undefined),
      hidden: false,
    }))
  const stops: TourStop[] = []
  const used = new Set<string>()
  const add = (style: Style, pick: number) => {
    if (!style.examples.length || used.has(style.key)) return
    used.add(style.key)
    stops.push({
      key: style.key,
      name: style.name,
      example: style.examples[pick % style.examples.length]!,
      caption: style.own
        ? `Eigener Stil „${style.name}“: ein Bild, das damit entstanden ist.`
        : (style.caption ?? stage.howto.caption),
    })
  }
  for (const [name, pick] of order) {
    const style = known.find((entry) => entry.name === name)
    if (style) add(style, pick)
  }
  for (const style of known) add(style, 0)
  return stops
}

/** The style a prompt text is, if any – otherwise it is the user's own ("Eigener Prompt"). */
function styleFor(text: string, styles: Style[]) {
  return styles.find((s) => s.text.trim() === text.trim())
}

function parseStyles(value: unknown): Record<string, ToolStyles> {
  const out: Record<string, ToolStyles> = {}
  if (!value || typeof value !== "object") return out
  for (const [tool, entry] of Object.entries(
    value as Record<string, unknown>
  )) {
    if (!entry || typeof entry !== "object") continue
    const { eigene, ausgeblendet } = entry as Record<string, unknown>
    out[tool] = {
      eigene: (Array.isArray(eigene) ? eigene : [])
        .filter(
          (s): s is OwnStyle =>
            !!s &&
            typeof s === "object" &&
            typeof (s as OwnStyle).id === "string" &&
            typeof (s as OwnStyle).name === "string" &&
            typeof (s as OwnStyle).text === "string"
        )
        .map((s) => ({
          id: s.id,
          name: s.name,
          text: s.text,
          bilder: (Array.isArray(s.bilder) ? s.bilder : []).filter(
            (b): b is string => typeof b === "string"
          ),
        })),
      ausgeblendet: (Array.isArray(ausgeblendet) ? ausgeblendet : []).filter(
        (n): n is string => typeof n === "string"
      ),
    }
  }
  return out
}

/** The own and hidden styles (GET), or a change (POST) – the answer is always the new state. */
async function callStyles(
  change?: Record<string, unknown>
): Promise<Record<string, ToolStyles>> {
  const response = await fetch(
    "/api/werkzeug-stile",
    change
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(change),
        }
      : { cache: "no-store" }
  )
  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error =
      data && typeof data === "object" && "error" in data
        ? String((data as { error: unknown }).error)
        : `Fehler ${response.status}`
    throw new Error(
      response.status === 404
        ? "Die Brücke kennt die Stile noch nicht – sie muss einmal neu gestartet werden."
        : error
    )
  }
  return parseStyles(data)
}

/** One style as a tile: its examples to leaf through (wheel, swipe, arrows, dots), its name
    below; the one in the editor is ringed in green with a tick. Own styles can be deleted,
    built-in ones hidden (the small button top right, shown on hover). */
function StyleTile({
  style,
  on,
  saved,
  onPick,
  onRemove,
}: {
  style: Style
  on: boolean
  /** this is the tool's prompt right now */
  saved: boolean
  onPick: () => void
  onRemove?: () => void
}) {
  const [index, setIndex] = useState(0)
  const srcs = style.examples.map((example) => example.result)
  const at = Math.min(index, Math.max(0, srcs.length - 1))
  return (
    <LeafBox
      count={srcs.length}
      index={at}
      onIndex={setIndex}
      className={cn(
        "group/blaettern relative flex touch-pan-y flex-col overflow-hidden rounded-xl border-2 bg-white/[0.03] transition-[border-color,box-shadow] duration-200 motion-reduce:transition-none",
        on
          ? "border-primary shadow-[0_0_22px_-8px_color-mix(in_oklab,var(--primary)_70%,transparent)]"
          : "border-white/10 hover:border-white/30"
      )}
    >
      <span className="relative block aspect-[4/3] overflow-hidden bg-black/30">
        {srcs.length ? (
          <FadeImg
            src={srcs[at]}
            className={cn(
              "pointer-events-none absolute inset-0 size-full object-cover transition-opacity duration-200",
              on ? "opacity-100" : "opacity-70 group-hover/blaettern:opacity-95"
            )}
          />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center p-3 text-center text-q-caption-sm-regular text-q-text-secondary">
            Noch kein Bild – das nächste Ergebnis wird die Vorschau
          </span>
        )}
        {on ? (
          <span className="absolute top-1.5 left-1.5 z-10 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
            <Check className="size-4" />
          </span>
        ) : null}
        <LeafArrows
          count={srcs.length}
          index={at}
          onIndex={setIndex}
          label={style.name}
        />
        <LeafDots
          count={srcs.length}
          index={at}
          onIndex={setIndex}
          label={style.name}
          className="absolute inset-x-0 bottom-0.5 z-10"
        />
      </span>
      <span className="flex min-w-0 items-center gap-1.5 px-2 py-1.5 text-q-body-sm-medium text-foreground">
        <span className="truncate">{style.name}</span>
        {style.own ? (
          <span className="shrink-0 rounded bg-white/10 px-1 text-[10px] leading-4 text-q-text-secondary">
            eigen
          </span>
        ) : null}
        {saved ? (
          <span className="ml-auto shrink-0 text-[10px] leading-4 text-primary">
            aktiv
          </span>
        ) : null}
      </span>
      {/* the whole tile picks the style; arrows, dots and the remove button lie above it */}
      <button
        type="button"
        aria-pressed={on}
        aria-label={`Stil „${style.name}“ in den Editor laden`}
        onClick={onPick}
        className="absolute inset-0 rounded-[10px] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
      />
      {onRemove ? (
        <button
          type="button"
          aria-label={
            style.own
              ? `Eigenen Stil „${style.name}“ löschen`
              : `Stil „${style.name}“ ausblenden`
          }
          title={style.own ? "Stil löschen" : "Stil ausblenden"}
          onClick={onRemove}
          className="absolute top-1.5 right-1.5 z-10 flex size-6 items-center justify-center rounded-full bg-black/65 text-white/85 opacity-0 backdrop-blur-sm transition-opacity group-hover/blaettern:opacity-100 hover:bg-red-500 hover:text-black focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none"
        >
          {style.own ? (
            <Trash2 className="size-3.5" />
          ) : (
            <EyeOff className="size-3.5" />
          )}
        </button>
      ) : null}
    </LeafBox>
  )
}

/** While the pencil is open, the drop fields on the left make room for the styles: tiles with
    their examples, the one in the editor ringed in green. Changing the text by hand selects none
    of them (own prompt); the tick saves either way, "Als eigenen Stil speichern" keeps it with
    a name. */
function StyleColumn({
  styles,
  hiddenCount,
  draft,
  savedText,
  canSave,
  onPick,
  onSaveAs,
  onRemove,
  onRestore,
  error,
}: {
  styles: Style[]
  hiddenCount: number
  draft: string
  /** the tool's prompt right now */
  savedText: string
  /** own styles can be saved (Charakter-Sheet, Fashion) */
  canSave: boolean
  onPick: (text: string) => void
  onSaveAs: () => void
  onRemove: (style: Style) => void
  onRestore: () => void
  error: string | null
}) {
  const visible = styles.filter((style) => !style.hidden)
  const active = styleFor(draft, visible)
  const saved = styleFor(savedText, visible)
  return (
    <div className="flex h-[clamp(300px,46vh,480px)] w-[clamp(260px,27vw,400px)] flex-col gap-2.5">
      <span className="text-q-body-sm-medium text-q-text-secondary">
        Stile – Vorlagen für den Prompt
      </span>
      <div className="-mr-2 grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2.5 overflow-y-auto pr-2">
        {visible.map((style) => (
          <StyleTile
            key={style.key}
            style={style}
            on={style === active}
            saved={style === saved}
            onPick={() => onPick(style.text)}
            onRemove={
              canSave && style.name !== "Standard"
                ? () => onRemove(style)
                : undefined
            }
          />
        ))}
      </div>
      <span className="text-q-body-sm-regular text-q-text-secondary">
        {active
          ? "Anklicken lädt den Stil in den Editor, ✓ speichert ihn."
          : "Eigener Prompt – kein Stil gewählt. ✓ speichert ihn."}
      </span>
      {canSave ? (
        <span className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={onSaveAs}
            disabled={!draft.trim()}
          >
            <BookmarkPlus />
            Als eigenen Stil speichern
          </Button>
          {hiddenCount ? (
            <Button variant="ghost" size="sm" onClick={onRestore}>
              <Undo2 />
              Ausgeblendete wiederherstellen ({hiddenCount})
            </Button>
          ) : null}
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
    </div>
  )
}

/** "Als eigenen Stil speichern": a name for the prompt in the editor. */
function SaveStyleDialog({
  open,
  onOpenChange,
  initial,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: string
  onSave: (name: string) => Promise<void>
}) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // each opening starts fresh
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setName(initial)
      setError(null)
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError(null)
    onSave(name.trim())
      .then(() => onOpenChange(false))
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught))
      )
      .finally(() => setBusy(false))
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xs">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>Als eigenen Stil speichern</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div className="flex flex-col gap-3">
              <p className="text-q-body-sm-regular text-q-text-secondary">
                Der Text im Editor wird unter diesem Namen gespeichert und
                gleich benutzt. Das nächste Bild, das damit entsteht, wird seine
                Vorschau. Gleicher Name = der Stil wird überschrieben.
              </p>
              <Input
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Name des Stils"
                aria-label="Name des Stils"
                maxLength={40}
              />
              {error ? (
                <span
                  role="alert"
                  className="text-q-caption-sm-regular text-q-state-error-fg"
                >
                  {error}
                </span>
              ) : null}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Abbrechen
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              Speichern
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The question before an own style is deleted or a built-in one hidden. */
function RemoveStyleDialog({
  style,
  onClose,
  onConfirm,
}: {
  style: Style | null
  onClose: () => void
  onConfirm: (style: Style) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const own = !!style?.own
  return (
    <Dialog
      open={!!style}
      onOpenChange={(open) => {
        if (!open) {
          setError(null)
          onClose()
        }
      }}
    >
      <DialogContent size="xs">
        <DialogHeader>
          <DialogTitle>
            {own
              ? `Stil „${style?.name}“ löschen?`
              : `Stil „${style?.name}“ ausblenden?`}
          </DialogTitle>
        </DialogHeader>
        <DialogBody>
          <p className="text-q-body-sm-regular text-q-text-secondary">
            {own
              ? "Name und Prompt des Stils werden gelöscht. Die Bilder, die damit entstanden sind, bleiben in der Bibliothek. Ist er gerade gewählt, bleibt sein Text als eigener Prompt, bis du einen anderen Stil wählst."
              : "Der mitgelieferte Stil verschwindet aus der Auswahl, gelöscht wird nichts. Über „Ausgeblendete wiederherstellen“ kommt er jederzeit zurück."}
          </p>
          {error ? (
            <span
              role="alert"
              className="mt-2 block text-q-caption-sm-regular text-q-state-error-fg"
            >
              {error}
            </span>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            variant={own ? "destructive" : "secondary"}
            disabled={busy}
            onClick={() => {
              if (!style) return
              setBusy(true)
              setError(null)
              onConfirm(style)
                .then(onClose)
                .catch((caught: unknown) =>
                  setError(
                    caught instanceof Error ? caught.message : String(caught)
                  )
                )
                .finally(() => setBusy(false))
            }}
          >
            {busy ? <Loader2 className="animate-spin" /> : null}
            {own ? "Löschen" : "Ausblenden"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
  count = 1,
  index = 0,
  onIndex = noIndex,
  styleName,
  styleActive = false,
  auto = false,
  paused = false,
  onHover,
  captions,
  frames,
}: {
  howto: Stage["howto"]
  prompt?: PromptControls
  /** the chosen style's examples: how many, which one is shown, and the way to another */
  count?: number
  index?: number
  onIndex?: (i: number) => void
  /** the run-through of the styles: the style of the example shown, named above the sheet */
  styleName?: string
  /** that style is the tool's prompt right now */
  styleActive?: boolean
  /** it moves on by itself: no arrows, the dots only show where it is */
  auto?: boolean
  /** the run-through is held: the filling dot stops */
  paused?: boolean
  /** the pointer over the box holds the run-through */
  onHover?: (over: boolean) => void
  /** all texts of the run-through: the longest one sets the text's height, so the box keeps
      its size from example to example (Hendrik 22.11.2026, round 2) */
  captions?: string[]
  /** fixed rooms for the pictures of the run-through (their widest shapes) */
  frames?: { input: number; result: number }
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
    parts.push(
      <Thumb key={`eingang-${index}`} src={src} frame={frames?.input} />
    )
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
  const activeNote =
    prompt?.own && !prompt.editing ? (
      <span className="text-foreground">
        {prompt.presetName
          ? ` · Stil „${prompt.presetName}“ aktiv`
          : " · eigener Prompt aktiv"}
      </span>
    ) : null
  const fixedText = !prompt?.editing && !!captions && captions.length > 1
  return (
    <div
      onPointerEnter={onHover ? () => onHover(true) : undefined}
      onPointerLeave={onHover ? () => onHover(false) : undefined}
      className="flex min-w-0 flex-col gap-3 rounded-3xl border border-white/8 bg-white/[0.02] p-5"
    >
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
        <LeafBox
          count={prompt?.editing || auto ? 0 : count}
          index={index}
          onIndex={onIndex}
          className={cn(
            "group/blaettern relative flex touch-pan-y items-center gap-3",
            prompt?.editing && "invisible"
          )}
        >
          {parts}
          {/* an own style's examples have no picture going in – only the result */}
          {parts.length ? (
            <ArrowRight className="size-5 shrink-0 animate-[q-nudge-right_1.4s_ease-in-out_infinite] text-q-text-secondary motion-reduce:animate-none" />
          ) : null}
          <Thumb
            src={howto.result}
            checker={howto.transparent}
            wide={howto.wide}
            frame={frames?.result}
          >
            {styleName ? (
              // which style this example shows, centred above the sheet in the heading's row –
              // it changes with the run-through (Hendrik 22.11.2026, round 2)
              <span
                key={styleName}
                className="absolute bottom-[calc(100%+0.625rem)] left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-q-caption-sm-medium whitespace-nowrap text-foreground animate-in duration-300 fade-in motion-reduce:animate-none"
              >
                Stil: {styleName}
                {styleActive ? (
                  <span className="text-primary">· aktiv</span>
                ) : null}
              </span>
            ) : null}
          </Thumb>
          {prompt?.editing || auto ? null : (
            <LeafArrows
              count={count}
              index={index}
              onIndex={onIndex}
              label="So funktioniert's"
            />
          )}
        </LeafBox>
        {prompt?.editing ? (
          <textarea
            aria-label="Prompt dieses Werkzeugs"
            value={prompt.draft}
            onChange={(event) => prompt.onDraftChange(event.target.value)}
            className="absolute inset-0 size-full resize-none rounded-xl border border-white/10 bg-black/30 p-3 text-q-body-sm-regular text-foreground outline-none focus-visible:border-white/25"
          />
        ) : null}
      </div>
      {prompt?.editing ? null : (
        <LeafDots
          count={count}
          index={index}
          onIndex={onIndex}
          label="So funktioniert's"
          still={auto}
          paused={paused}
          className="-my-1.5"
        />
      )}
      <span className="flex items-end justify-between gap-3">
        <span
          className={cn(
            "max-w-md text-q-body-sm-regular text-q-text-secondary",
            fixedText && "grid"
          )}
        >
          {fixedText && captions
            ? captions.map((text, i) => (
                // unseen: all texts of the run-through on one spot – the longest sets the height
                <span key={i} aria-hidden className="invisible [grid-area:1/1]">
                  {text}
                  {activeNote}
                </span>
              ))
            : null}
          {fixedText ? (
            <span
              key={howto.caption}
              className="[grid-area:1/1] animate-in duration-300 fade-in motion-reduce:animate-none"
            >
              {howto.caption}
              {activeNote}
            </span>
          ) : prompt?.editing ? (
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
            <>
              {howto.caption}
              {activeNote}
            </>
          )}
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
  const stage = STAGES[toolId] as Stage | undefined

  // Stile (Charakter-Sheet, Fashion): own ones and hidden built-in ones from the bridge
  const styleTool = STYLE_TOOLS.has(toolId)
  const [ownStyles, setOwnStyles] = useState<Record<string, ToolStyles>>({})
  const [styleError, setStyleError] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  const [removing, setRemoving] = useState<Style | null>(null)
  useEffect(() => {
    if (!styleTool) return
    callStyles()
      .then(setOwnStyles)
      .catch(() => undefined) // an older bridge has none – the built-in styles still work
  }, [styleTool, toolId])
  const styles =
    stage && current && (styleTool || current.presets?.length)
      ? stylesOf(stage, current, ownStyles[toolId])
      : null
  const savedStyle =
    current && styles ? styleFor(current.aktuell, styles) : undefined
  // an own style in use: its newest pictures come from the bridge as they are made
  const ownInUse = !!savedStyle?.own
  useEffect(() => {
    if (!ownInUse) return
    const timer = window.setInterval(() => {
      callStyles()
        .then(setOwnStyles)
        .catch(() => undefined)
    }, 15000)
    return () => window.clearInterval(timer)
  }, [ownInUse])
  // Charakter-Sheet and Fashion: "So funktioniert's" and the empty field run through the styles
  // by themselves, one example each, starting at the style in use (Hendrik 22.11.2026)
  const tour = styleTool && stage ? tourOf(toolId, stage, styles) : []
  const touring = tour.length > 0
  const tourStart = Math.max(
    0,
    tour.findIndex((stop) => stop.key === savedStyle?.key)
  )
  const tourKey = `${tour.map((stop) => stop.key).join("|")}#${savedStyle?.key ?? ""}`
  const [tourAt, setTourAt] = useState({ key: "", index: 0 })
  if (touring && tourAt.key !== tourKey)
    setTourAt({ key: tourKey, index: tourStart })
  // held while the pointer is over "So funktioniert's" and while the prompt is edited; a hold
  // keeps the time already spent on the example, so the filling dot and the change stay together
  // (after editing the example starts afresh – its dots were away meanwhile)
  const [tourHeld, setTourHeld] = useState(false)
  const tourLength = tour.length
  const tourSpent = useRef({ stop: "", ms: 0 })
  useEffect(() => {
    if (tourLength < 2) return
    const stop = `${tourAt.key}#${tourAt.index}`
    const spent = tourSpent.current
    if (spent.stop !== stop || editing) {
      spent.stop = stop
      spent.ms = 0
    }
    if (tourHeld || editing) return
    const started = Date.now()
    const timer = window.setTimeout(
      () =>
        setTourAt((now) => ({ ...now, index: (now.index + 1) % tourLength })),
      Math.max(0, TOUR_MS - spent.ms)
    )
    return () => {
      window.clearTimeout(timer)
      spent.ms += Date.now() - started
    }
  }, [tourLength, tourAt.key, tourAt.index, tourHeld, editing])
  // other tools: the saved style brings its examples (empty fields and "So funktioniert's"); an
  // own one without pictures yet shows the standard ones
  const shown = savedStyle?.examples.length ? savedStyle : styles?.[0]
  const examples = touring
    ? tour.map((stop) => stop.example)
    : (shown?.examples ?? [])
  const [leaf, setLeaf] = useState({ key: "", index: 0 })
  const shownKey = shown?.key ?? ""
  if (leaf.key !== shownKey) setLeaf({ key: shownKey, index: 0 })
  const at = Math.min(
    touring ? tourAt.index : leaf.index,
    Math.max(0, examples.length - 1)
  )
  const example = examples[at] as StyleExample | undefined
  const stop = touring ? tour[at] : undefined
  const fieldRatio = useRatio(
    example?.result,
    stage?.howto.wide ? 16 / 9 : 3 / 4
  )
  // the run-through's pictures keep fixed rooms, as wide as the widest of them
  const inputFrame = useWidestRatio(
    tour.flatMap((stop) => stop.example.inputs),
    3 / 4
  )
  const resultFrame = useWidestRatio(
    tour.map((stop) => stop.example.result),
    stage?.howto.wide ? 16 / 9 : 3 / 4
  )

  if (!stage) return null
  const caption = stop
    ? stop.caption
    : savedStyle?.own
      ? savedStyle.examples.length
        ? `Eigener Stil „${savedStyle.name}“: ${savedStyle.examples.length === 1 ? "das letzte Bild" : `die letzten ${savedStyle.examples.length} Bilder`}, die damit entstanden sind.`
        : `Eigener Stil „${savedStyle.name}“ – noch kein Bild damit erzeugt. Das nächste Ergebnis wird seine Vorschau.`
      : (shown?.caption ?? stage.howto.caption)
  const howto: Stage["howto"] = example
    ? {
        ...stage.howto,
        inputs: example.inputs,
        result: example.result,
        caption,
      }
    : stage.howto
  const setIndex = (index: number) =>
    touring
      ? setTourAt({ key: tourKey, index })
      : setLeaf({ key: shownKey, index })
  const fieldExamples: FieldExamples | undefined =
    (styles || touring) && examples.length
      ? {
          srcs: examples.map((e) => e.result),
          index: at,
          onIndex: setIndex,
          // the run-through keeps the field's shape (the widest example), so nothing jumps
          ratio: touring ? resultFrame : fieldRatio,
          auto: touring,
          paused: tourHeld,
        }
      : undefined
  const slots = stage.slots
  const changeStyles = (change: Record<string, unknown>) =>
    callStyles({ werkzeug: toolId, ...change }).then((value) => {
      setOwnStyles(value)
      setStyleError(null)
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
            savedStyle && savedStyle.name !== "Standard"
              ? savedStyle.name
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
        {editing && styles && current ? (
          <StyleColumn
            styles={styles}
            hiddenCount={styles.filter((style) => style.hidden).length}
            draft={draft}
            savedText={current.aktuell}
            canSave={styleTool}
            onPick={setDraft}
            onSaveAs={() => setNaming(true)}
            onRemove={setRemoving}
            onRestore={() => {
              changeStyles({ aktion: "wiederherstellen" }).catch(
                (caught: unknown) =>
                  setStyleError(
                    caught instanceof Error ? caught.message : String(caught)
                  )
              )
            }}
            error={styleError}
          />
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
                    beispiel={index === 0 ? fieldExamples : undefined}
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
                    beispiel={index === 0 ? fieldExamples : undefined}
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
        <HowTo
          howto={howto}
          prompt={controls}
          count={examples.length || 1}
          index={at}
          onIndex={setIndex}
          styleName={stop?.name}
          styleActive={!!stop && stop.key === savedStyle?.key}
          auto={touring}
          paused={tourHeld}
          onHover={touring ? setTourHeld : undefined}
          captions={touring ? tour.map((stop) => stop.caption) : undefined}
          frames={
            touring ? { input: inputFrame, result: resultFrame } : undefined
          }
        />
      </div>
      {styleTool ? (
        <>
          <SaveStyleDialog
            open={naming}
            onOpenChange={setNaming}
            initial=""
            onSave={async (name) => {
              await changeStyles({ aktion: "speichern", name, text: draft })
              // saved and in use at once: the next picture becomes its preview
              const value = await saveToolPrompt(toolId, draft)
              setPrompts(parsePrompts(value))
              setEditing(false)
            }}
          />
          <RemoveStyleDialog
            style={removing}
            onClose={() => setRemoving(null)}
            onConfirm={(style) =>
              changeStyles(
                style.own
                  ? { aktion: "loeschen", id: style.own }
                  : { aktion: "ausblenden", name: style.name }
              )
            }
          />
        </>
      ) : null}
    </div>
  )
}
