/* eslint-disable @next/next/no-img-element */
"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Download, FileArchive, Folder, FolderOpen } from "lucide-react"

import { listProjects, projectAction } from "@/generation/actions"
import {
  FLOWS,
  MAIN_FLOW,
  useFashionFlows,
  type Project,
} from "@/lib/studio/fashion-flow"
import { downloadMedia } from "@/lib/studio/download-media"
import { AUF_KISTE } from "@/lib/studio/zugang-namen"
import { cn } from "@/lib/utils"

import { Fsk18Ergebnis } from "./fsk18"
import { GenerationTile, type CardAction } from "./generation-card"
import { ProjektVorschau } from "./projekt-vorschau"
import { VideoBadge } from "./video-badge"
import { WaveText } from "./wave-text"

/**
 * The workshop's finished projects (Ergebnisse/Workflows/<Workflow>): every one is a cover – the
 * tailor's folder as a PDF, the cutting plan, or the last picture of a try-on – and, under the
 * same name, a ZIP with all its files. Shown as a pair of tiles – next to the flow that made
 * it, as that flow's strip under the building blocks and all together in place of the canvas.
 */

export function useProjects() {
  const [projects, setProjects] = useState<Project[]>([])
  const refresh = useCallback(async () => {
    try {
      const answer = (await listProjects()) as { projekte?: Project[] }
      setProjects(answer.projekte ?? [])
    } catch {
      // bridge not running: no projects to show
    }
  }, [])
  useEffect(() => {
    // first load once the page is up (no state is set during this render)
    const timer = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(timer)
  }, [refresh])
  const remove = useCallback(
    async (id: string) => {
      setProjects((all) => all.filter((p) => p.id !== id))
      await projectAction(id, "loeschen", "pdf").catch(() => undefined)
      await refresh()
    },
    [refresh]
  )
  return { projects, refresh, remove }
}

/** "2026-11-02_21-14-13" → "02.11.2026, 21:14" */
export function projectDate(id: string) {
  const [date = "", time = ""] = id.split("_")
  const [y, m, d] = date.split("-")
  return `${d}.${m}.${y}, ${time.slice(0, 5).replace("-", ":")}`
}

function megabytes(bytes: number) {
  return `${(bytes / 2 ** 20).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`
}

/** "Mappe 5 S." / "Schnittmuster" / "Bild und Video" */
function kindOf(project: Project) {
  if (project.art === "mappe") return `Mappe ${project.seiten} S.`
  if (project.art === "schnitt") return "Schnittmuster"
  return project.video ? "Bild und Video" : "Bild"
}

/** Which of a project's files a tile stands for (the bridge's names). */
type Datei = "pdf" | "zip" | "bild" | "video"

function coverName(project: Project) {
  if (project.art === "mappe") return "Mappe"
  return project.art === "schnitt" ? "Zuschnittplan" : "Bild"
}

function show(project: Project, datei: Datei) {
  void projectAction(project.id, "zeigen", datei).catch(() => undefined)
}

/** The picture of a result and its "Ordner öffnen": everything that was made, not only the PDF,
    under Ergebnisse/Workflows/<Workflow> – a project kept as a folder opens; with „Ordner“ a ZIP is
    unpacked there next to itself (once), with „ZIP“ the file manager shows the ZIP; a try-on
    without a ZIP shows its picture. */
function openFiles(project: Project, folder: boolean) {
  void projectAction(project.id, "oeffnen", folder ? "ordner" : "zip").catch(
    () => undefined
  )
}

/** Schalter „Ordner“: the project's files unpacked into Downloads, the folder opens. */
function unpack(project: Project) {
  void projectAction(project.id, "auspacken", "zip").catch(() => undefined)
}

/** Which workflow a project came from – an entry under the Fashion-Werkstatt, maybe renamed. */
function flowTitle(ablauf: string) {
  const state = useFashionFlows.getState()
  if (ablauf === MAIN_FLOW) return state.main.title
  return (
    state.entries.find((e) => e.id === ablauf)?.title ??
    FLOWS.find((f) => f.id === ablauf)?.title ??
    "Gelöschter Ablauf"
  )
}

/** The moving light of the result tiles (Professor 20.11.2026) – here, not in globals.css, so it
    travels with these tiles. React puts it once into <head>, however many tiles there are.
    - wp-glow: „Ordner öffnen“ glows from black to white and back while the mouse is on the tile,
      its letters a little bolder and bigger – a soft pulse.
    - wp-glow-green: the same pulse in green for „ZIP erstellen und herunterladen“.
    - wp-spin: while a ZIP or folder comes down its icon turns once quickly, clicks into place,
      rests a moment, turns again – until it is done.
    - wp-bar: the green bar under the picture runs full, then the next picture fades in. */
const TILE_CSS = `
@keyframes wp-glow {
  0%, 100% { color: #000; text-shadow: none; -webkit-text-stroke: 0 currentColor; transform: scale(1); }
  50% { color: #fff; text-shadow: 0 0 6px rgba(255,255,255,.85), 0 0 16px rgba(255,255,255,.55); -webkit-text-stroke: .6px currentColor; transform: scale(1.1); }
}
@keyframes wp-glow-green {
  0%, 100% { color: var(--foreground); text-shadow: none; -webkit-text-stroke: 0 currentColor; transform: scale(1); }
  50% { color: var(--primary); text-shadow: 0 0 8px color-mix(in oklab, var(--primary) 70%, transparent), 0 0 18px color-mix(in oklab, var(--primary) 40%, transparent); -webkit-text-stroke: .4px currentColor; transform: scale(1.05); }
}
@keyframes wp-spin {
  0% { transform: rotate(0deg); animation-timing-function: cubic-bezier(.55,0,.25,1.45); }
  45%, 100% { transform: rotate(360deg); }
}
@keyframes wp-bar { from { width: 0%; } to { width: 100%; } }
.wp-glow, .wp-glow-green { display: inline-block; }
.wp-tile:hover .wp-glow, .wp-tile:focus-within .wp-glow { animation: wp-glow 2.4s ease-in-out infinite; }
.wp-tile:hover .wp-glow-green, .wp-tile:focus-within .wp-glow-green { animation: wp-glow-green 2.4s ease-in-out infinite; }
.wp-spin { animation: wp-spin 1.15s infinite; }
.wp-bar { animation: wp-bar linear forwards; }
@media (prefers-reduced-motion: reduce) {
  .wp-tile:hover .wp-glow, .wp-tile:focus-within .wp-glow { animation: none; color: #fff; }
  .wp-tile:hover .wp-glow-green, .wp-tile:focus-within .wp-glow-green { animation: none; color: var(--primary); }
  .wp-spin { animation-duration: 3s; }
}
`

function TileStyles() {
  return (
    <style href="workshop-projects-tiles" precedence="default">
      {TILE_CSS}
    </style>
  )
}

/** „ZIP | Ordner“: how a project's files come down – the default for every project's download
    tile. Small beside a word, or `big` (Professor 21.11.2026: on the projects page as high and
    bold as „Ordner öffnen“ beside it). */
export function PackSwitch({
  className,
  onBar = false,
  big = false,
}: {
  className?: string
  /** on the green bar of the result card: dark track and thumb */
  onBar?: boolean
  /** as high and bold as the round buttons beside it */
  big?: boolean
}) {
  const packen = useFashionFlows((s) => s.packen)
  const setPacken = useFashionFlows((s) => s.setPacken)
  const folder = packen === "ordner"
  return (
    <button
      type="button"
      role="switch"
      aria-checked={folder}
      aria-label="Herunterladen als normaler Ordner statt als ZIP"
      title={
        folder
          ? "Herunterladen als Ordner (für alle Projekte) – zum ZIP umschalten"
          : "Herunterladen als ZIP (für alle Projekte) – zum Ordner umschalten"
      }
      onClick={() => setPacken(folder ? "zip" : "ordner")}
      className={cn(
        "relative grid shrink-0 grid-cols-2 items-center rounded-full border",
        big
          ? "h-8 border-white/25 bg-white/10 p-0.5 text-q-body-sm-medium leading-none font-semibold"
          : "h-[18px] p-px text-[10px] leading-none font-semibold tracking-[0.08em] uppercase",
        big
          ? null
          : onBar
            ? "h-[22px] border-black/30 bg-black/15"
            : "border-white/15 bg-white/[0.04]",
        className
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute rounded-full transition-transform duration-200",
          big
            ? "inset-y-0.5 left-0.5 w-[calc(50%-2px)]"
            : "inset-y-px left-px w-[calc(50%-1px)]",
          onBar ? "bg-black" : "bg-primary/90",
          folder && "translate-x-full"
        )}
      />
      <span
        className={cn(
          "relative transition-colors",
          big ? "px-3.5" : "px-2",
          folder
            ? onBar
              ? "text-black/60"
              : "text-q-text-tertiary"
            : onBar
              ? "text-primary"
              : "text-black"
        )}
      >
        ZIP
      </span>
      <span
        className={cn(
          "relative transition-colors",
          big ? "px-3.5" : "px-2",
          folder
            ? onBar
              ? "text-primary"
              : "text-black"
            : onBar
              ? "text-black/60"
              : "text-q-text-tertiary"
        )}
      >
        Ordner
      </span>
    </button>
  )
}

/** The small tiles in the sidebar: show and download – deleting is a row of its own on the result
    card and the projects page (Professor 20.11.2026: never a bin that appears on hover). */
function actionsFor(
  project: Project,
  datei: Datei,
  folder = false
): CardAction[] {
  if (datei === "zip" && folder)
    return [
      {
        id: "download",
        label: "Als Ordner in Downloads",
        icon: Download,
        onSelect: () => unpack(project),
      },
      {
        id: "folder",
        label: "ZIP unter Ergebnisse zeigen",
        icon: FolderOpen,
        onSelect: () => show(project, "zip"),
      },
    ]
  const [url, name] =
    datei === "zip"
      ? [project.zip, project.zip_name]
      : datei === "video"
        ? [project.video, project.video_name]
        : [
            project.pdf ?? project.bild,
            project.pdf_name ??
              project.bild_name ??
              `${project.titel} ${coverName(project)}.png`,
          ]
  return [
    {
      id: "folder",
      label: "Im Ordner zeigen",
      icon: FolderOpen,
      onSelect: () => show(project, datei),
    },
    ...(url
      ? [
          {
            id: "download",
            label: "Herunterladen",
            icon: Download,
            onSelect: () => void downloadMedia(url, name ?? undefined),
          },
        ]
      : []),
  ]
}

/** The finished clip of a try-on: plays while the mouse is over it. */
function ClipTile({
  project,
  tile,
  small,
}: {
  project: Project
  tile: string
  small: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  return (
    <GenerationTile
      className={cn(tile, "bg-black")}
      media={
        <span className="relative block size-full">
          <video
            ref={video}
            src={`${project.video}#t=0.1`}
            muted
            loop
            playsInline
            preload="metadata"
            className="size-full object-cover"
          />
          <VideoBadge size={small ? "sm" : "md"} />
        </span>
      }
      actions={actionsFor(project, "video")}
      maxActions={small ? 1 : 4}
      onMouseEnter={() => void video.current?.play().catch(() => undefined)}
      onMouseLeave={() => video.current?.pause()}
      onOpen={() => window.open(project.video!, "_blank")}
      openLabel={`Video öffnen: ${project.titel}`}
    />
  )
}

/* ---------------------------------------------------------------------------------------------
   Slideshow of a result: the pictures inside its ZIP, read right here in the browser (the bridge
   only hands out the ZIP). A ZIP is a list of files with a table of contents at its end; pictures
   are stored as they are or packed with "deflate", which the browser unpacks itself.
   --------------------------------------------------------------------------------------------- */

/** how long one picture stays, while the green bar runs full */
const SLIDE_MS = 5000
/** at most this many pictures from one ZIP */
const MAX_SLIDES = 24
const PICTURE_TYPES: [RegExp, string][] = [
  [/\.png$/i, "image/png"],
  [/\.jpe?g$/i, "image/jpeg"],
  [/\.webp$/i, "image/webp"],
]
/** what a ZIP brings along but is not the result itself: the inputs and poses */
const NOT_RESULT = /^(Sammelordner|Posen)\/|^Startbild\./

const zipCache = new Map<string, Promise<string[]>>()

async function readZipPictures(url: string): Promise<string[]> {
  const response = await fetch(url, {
    cache: "no-store",
    credentials: AUF_KISTE ? "include" : "same-origin",
  })
  if (!response.ok) return []
  const buffer = await response.arrayBuffer()
  const view = new DataView(buffer)
  // the end record: its signature, somewhere in the last 64 KB (after an optional comment)
  let end = -1
  for (
    let i = buffer.byteLength - 22;
    i >= Math.max(0, buffer.byteLength - 22 - 0xffff);
    i--
  )
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i
      break
    }
  if (end < 0) return []
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const names = new TextDecoder()
  const found: { name: string; url: string; first: boolean }[] = []
  for (let k = 0; k < count && found.length < MAX_SLIDES; k++) {
    if (at + 46 > buffer.byteLength || view.getUint32(at, true) !== 0x02014b50)
      break
    const method = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const offset = view.getUint32(at + 42, true)
    const name = names.decode(new Uint8Array(buffer, at + 46, nameLength))
    at += 46 + nameLength + extraLength + commentLength
    const type = PICTURE_TYPES.find(([pattern]) => pattern.test(name))?.[1]
    if (!type || NOT_RESULT.test(name) || offset + 30 > buffer.byteLength)
      continue
    const start =
      offset +
      30 +
      view.getUint16(offset + 26, true) +
      view.getUint16(offset + 28, true)
    if (start + size > buffer.byteLength) continue
    const packed = new Uint8Array(buffer, start, size)
    let blob: Blob
    if (method === 0) blob = new Blob([packed], { type })
    else if (method === 8) {
      const stream = new Blob([packed])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"))
      blob = new Blob([await new Response(stream).arrayBuffer()], { type })
    } else continue
    found.push({
      name,
      url: URL.createObjectURL(blob),
      first: found.length === 0,
    })
  }
  // the first picture of the ZIP (after „Lies mich.txt“) is the cover already shown; the rest in
  // the order of their names
  // ("01 Führung + Blender", "02 Führung + Blender + KI", … – Blender and AI side by side)
  const rest = found.filter((f) => !f.first)
  for (const f of found) if (f.first) URL.revokeObjectURL(f.url)
  return rest
    .sort((a, b) =>
      a.name.localeCompare(b.name, "de", { numeric: true, sensitivity: "base" })
    )
    .map((f) => f.url)
}

/** Each ZIP is read once; only the last three stay in memory. */
function zipPictures(url: string) {
  let pending = zipCache.get(url)
  if (!pending) {
    pending = readZipPictures(url).catch(() => [])
    zipCache.set(url, pending)
    while (zipCache.size > 3) {
      const [oldest, gone] = zipCache.entries().next().value!
      zipCache.delete(oldest)
      void gone.then((urls) => urls.forEach((u) => URL.revokeObjectURL(u)))
    }
  }
  return pending
}

/** The pictures a result tile cycles through: its cover, then the other pictures in its ZIP. */
function useSlides(project: Project, on: boolean) {
  const [read, setRead] = useState<{ url: string; pictures: string[] } | null>(
    null
  )
  const zip = on ? project.zip : null
  useEffect(() => {
    if (!zip) return
    let live = true
    // a moment later: the canvas is drawn first
    const timer = window.setTimeout(() => {
      void zipPictures(zip).then((pictures) => {
        if (live) setRead({ url: zip, pictures })
      })
    }, 600)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [zip])
  const more = read && read.url === zip ? read.pictures : []
  return project.bild ? [project.bild, ...more] : more
}

/** Pictures on top of each other, the shown one fades in; under them the green bar runs. */
function Slides({
  slides,
  alt,
  photo,
}: {
  slides: string[]
  alt: string
  /** a photo: zoomed in so the person fills the tile; else (a sheet, a folder) whole on white */
  photo: boolean
}) {
  const [index, setIndex] = useState(0)
  const count = slides.length
  const shown = count ? index % count : 0
  useEffect(() => {
    if (count < 2) return
    const timer = window.setTimeout(
      () => setIndex((i) => (i + 1) % count),
      SLIDE_MS
    )
    return () => window.clearTimeout(timer)
  }, [count, shown])
  return (
    <span
      className={cn(
        "absolute inset-0 block overflow-hidden",
        photo ? "bg-black" : "bg-white"
      )}
    >
      {slides.map((src, i) => (
        <img
          key={src}
          src={src}
          alt={i === shown ? alt : ""}
          aria-hidden={i !== shown}
          draggable={false}
          loading={i === 0 ? "lazy" : undefined}
          className={cn(
            "absolute inset-0 size-full transition-opacity duration-700 ease-out",
            i === shown ? "opacity-100" : "opacity-0",
            photo
              ? // face and upper body: cut from the bottom, a little closer
                "origin-[50%_22%] scale-[1.22] object-cover object-[50%_18%]"
              : "object-contain"
          )}
        />
      ))}
      {count > 1 ? (
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 z-20 h-1 bg-black/55"
        >
          <span
            key={shown}
            className="wp-bar block h-full bg-primary shadow-[0_0_8px_var(--primary)]"
            style={{ animationDuration: `${SLIDE_MS}ms` }}
          />
        </span>
      ) : null}
    </span>
  )
}

/* ---------------------------------------------------------------------------------------------
   The two big tiles of a result (Professor 20.11.2026): one rounded piece each – the green head
   and the picture without a line or gap between them (the picture starts one pixel under the
   head, so nothing can shine through, at any zoom).
   --------------------------------------------------------------------------------------------- */

function CoverTile({ project, slideshow }: { project: Project; slideshow: boolean }) {
  const folder = useFashionFlows((s) => s.packen === "ordner")
  const slides = useSlides(project, slideshow)
  const open = () => openFiles(project, folder)
  // Hendrik 08.12.2026: the picture first shows the comparison sheet big (else the cover), the
  // folder opens from there – the green head above still opens it at once
  const [preview, setPreview] = useState(false)
  const closePreview = useCallback(() => setPreview(false), [])
  const previewUrl = project.vergleich ?? project.bild
  return (
    <div className="wp-tile relative isolate flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
      <button
        type="button"
        onClick={open}
        className="relative z-10 flex h-8 shrink-0 items-center justify-center bg-primary px-2 text-sm font-bold whitespace-nowrap text-black focus-visible:outline-none"
      >
        <span className="wp-glow">Ordner öffnen</span>
      </button>
      <div className="relative -mt-px aspect-[4/5] w-full">
        <Slides
          slides={slides}
          alt={`${coverName(project)}: ${project.titel}`}
          photo={project.art === "bilder"}
        />
        <button
          type="button"
          aria-label={
            previewUrl
              ? `Vorschau zeigen: ${project.titel}`
              : `Ordner mit den Dateien öffnen: ${project.titel}`
          }
          onClick={previewUrl ? () => setPreview(true) : open}
          className="absolute inset-0 z-10 cursor-pointer focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none focus-visible:ring-inset"
        />
      </div>
      {preview && previewUrl ? (
        <ProjektVorschau
          url={previewUrl}
          titel={project.titel}
          oeffnen={open}
          schliessen={closePreview}
        />
      ) : null}
    </div>
  )
}

function ZipTile({ project }: { project: Project }) {
  const folder = useFashionFlows((s) => s.packen === "ordner")
  const [busy, setBusy] = useState(false)
  const PackIcon = folder ? Folder : FileArchive
  const fetchFiles = async () => {
    if (busy) return
    setBusy(true)
    try {
      // at least one full turn, so a quick download still shows it happened
      await Promise.all([
        folder
          ? // Hendrik 08.12.2026: no download any more – the file manager one level up, the
            // project's folder marked, to copy or move it out (its files are second names of
            // the originals, nothing breaks; a folder taken away drops out of this list)
            projectAction(project.id, "markieren", "ordner").catch(
              () => undefined
            )
          : downloadMedia(project.zip!, project.zip_name ?? undefined).catch(
              () => undefined
            ),
        new Promise((done) => window.setTimeout(done, 1200)),
      ])
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="wp-tile relative isolate flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-white/[0.04] ring-1 ring-white/10">
      {/* only what the switch („ZIP | Ordner“) sets right now – no second choice here
          (Professor 21.11.2026) */}
      <div className="relative z-10 flex h-8 shrink-0 items-center justify-center bg-primary px-2 text-sm font-bold text-black">
        {folder ? "Ordner" : "ZIP"}
      </div>
      <button
        type="button"
        onClick={() => void fetchFiles()}
        aria-busy={busy}
        aria-label={
          folder
            ? `Ordner zum Kopieren oder Verschieben zeigen: ${project.titel}`
            : `ZIP herunterladen: ${project.titel}`
        }
        className="relative -mt-px flex aspect-[4/5] w-full cursor-pointer flex-col items-center justify-center gap-2.5 p-3 text-center focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none focus-visible:ring-inset"
      >
        <PackIcon
          className={cn("size-10 text-primary", busy && "wp-spin")}
          strokeWidth={1.5}
        />
        <span className="wp-glow-green text-[13px] leading-snug font-semibold text-foreground">
          {folder ? (
            <>
              Ordner
              <br />
              kopieren / verschieben
            </>
          ) : (
            <>
              ZIP erstellen
              <br />
              und herunterladen
            </>
          )}
        </span>
        <span className="text-q-caption-sm-regular text-q-text-tertiary">
          {busy
            ? folder
              ? "Dateimanager öffnet …"
              : "wird geladen …"
            : `${project.dateien.length + 1} Dateien · ${folder ? "im Dateimanager markiert" : megabytes(project.zip_groesse)}`}
        </span>
      </button>
    </div>
  )
}

/** „Ergebnisse löschen“ – [Ja]. A click asks „Sicher?“: where „Ja“ was stands „Nein“ now, a new
    „Ja“ left of it; only that second „Ja“ deletes (the files go to the trash).
    Professor 21.11.2026: the buttons are grey boxes almost the colour of the card; with the mouse
    on the row their frame and letters glow red, right on a button it turns red with black letters. */
function DeleteRow({
  label,
  onConfirm,
}: {
  label: string
  onConfirm: () => void
}) {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    // nobody answered: back to the plain row
    const timer = window.setTimeout(() => setAsking(false), 8000)
    return () => window.clearTimeout(timer)
  }, [asking])
  const answer =
    "h-7 shrink-0 rounded-lg border border-white/10 bg-white/[0.06] px-4 text-sm font-bold text-q-text-secondary transition-[color,background-color,border-color,box-shadow] duration-200 group-hover/del:border-red-500 group-hover/del:text-red-400 group-hover/del:shadow-[0_0_10px_rgba(239,68,68,0.45)] hover:!bg-red-500 hover:!text-black focus-visible:border-red-500 focus-visible:bg-red-500 focus-visible:text-black focus-visible:outline-none"
  return (
    <div className="group/del flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] py-1.5 pr-1.5 pl-3">
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-q-body-sm-medium",
          asking ? "font-semibold text-red-300" : "text-foreground"
        )}
      >
        {asking ? "Sicher?" : label}
      </span>
      {asking ? (
        <button
          type="button"
          onClick={() => {
            setAsking(false)
            onConfirm()
          }}
          title="Ja, löschen – die Dateien kommen in den Papierkorb"
          className={answer}
        >
          Ja
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => setAsking((now) => !now)}
        title={asking ? "Nicht löschen" : undefined}
        className={answer}
      >
        {asking ? "Nein" : "Ja"}
      </button>
    </div>
  )
}

/** The project's two tiles: its cover (folder, cutting plan or picture) and the ZIP – or, for a
    try-on, the clip. Small in the sidebar (tiles with a hover rail), big on the result card and the
    projects page. */
export function ProjectPair({
  project,
  size = "md",
  hover = false,
  slideshow = false,
}: {
  project: Project
  /** kept for older callers – deleting is a row of its own now (DeleteRow) */
  onDelete?: (id: string) => void
  size?: "sm" | "md" | "lg"
  /** the big tiles of the result card and the projects page */
  hover?: boolean
  /** the cover cycles through the pictures in the ZIP (only on the result card) */
  slideshow?: boolean
}) {
  const small = size === "sm"
  const folder = useFashionFlows((s) => s.packen === "ordner")
  const PackIcon = folder ? Folder : FileArchive
  const tile = "aspect-[3/4] min-w-0 flex-1 overflow-hidden rounded-xl border border-white/10"
  if (hover || size === "lg")
    return (
      <div className="flex gap-2.5">
        <TileStyles />
        {project.bild ? (
          <CoverTile project={project} slideshow={slideshow} />
        ) : null}
        {project.video ? (
          <ClipTile project={project} tile={tile} small={false} />
        ) : null}
        {project.zip ? <ZipTile project={project} /> : null}
      </div>
    )
  return (
    <div className={cn("flex", small ? "gap-1.5" : "gap-2.5")}>
      {project.bild ? (
        <GenerationTile
          className={cn(
            tile,
            project.art === "bilder" ? "bg-black" : "bg-white"
          )}
          media={
            <img
              src={project.bild}
              alt={`${coverName(project)}: ${project.titel}`}
              className={cn(
                "size-full",
                project.art === "bilder" ? "object-cover" : "object-contain"
              )}
              loading="lazy"
              draggable={false}
            />
          }
          actions={actionsFor(
            project,
            project.art === "bilder" ? "bild" : "pdf"
          )}
          maxActions={small ? 1 : 4}
          onOpen={() => window.open(project.pdf ?? project.bild!, "_blank")}
          openLabel={`${coverName(project)} öffnen: ${project.titel}`}
        />
      ) : null}
      {project.video ? (
        <ClipTile project={project} tile={tile} small={small} />
      ) : null}
      {project.zip ? (
        <GenerationTile
          className={cn(tile, "bg-white/[0.04]")}
          media={
            <div
              className={cn(
                "flex size-full flex-col items-center justify-center text-center",
                small ? "gap-1 p-1.5" : "gap-2 p-3"
              )}
            >
              <PackIcon
                className={cn("text-primary", small ? "size-7" : "size-10")}
                strokeWidth={1.5}
              />
              <span
                className={cn(
                  "font-semibold text-foreground",
                  small ? "text-[11px]" : "text-q-body-sm-medium"
                )}
              >
                {folder ? "Ordner" : "ZIP"}
              </span>
              <span
                className={cn(
                  "text-q-text-tertiary",
                  small
                    ? "text-[10px] leading-tight"
                    : "text-q-caption-sm-regular"
                )}
              >
                {project.dateien.length + 1} Dateien
                <br />
                {folder ? "nach Downloads" : megabytes(project.zip_groesse)}
              </span>
            </div>
          }
          actions={actionsFor(project, "zip", folder)}
          maxActions={small ? 1 : 4}
          onOpen={() => (folder ? unpack(project) : show(project, "zip"))}
          openLabel={
            folder
              ? `Als Ordner in Downloads öffnen: ${project.titel}`
              : `ZIP im Ordner zeigen: ${project.titel}`
          }
        />
      ) : null}
    </div>
  )
}

/** Right of the flow's last block: what this flow made last. */
export function ProjectResult({
  project,
  onDelete,
  onShowAll,
  breite = 340,
}: {
  project: Project
  onDelete: (id: string) => void
  /** „Alle Projekte“ at the bottom of the card: the projects page in place of the canvas */
  onShowAll?: () => void
  /** width in px – the Charakter-Sheet shows it twice as big (Hendrik 08.12.2026) */
  breite?: number
}) {
  return (
    <div style={{ width: breite }} className="flex flex-col gap-3 rounded-2xl border border-primary/40 bg-[#141414]/95 p-3 shadow-[0_0_24px_-6px_color-mix(in_oklab,var(--primary)_45%,transparent)]">
      {/* only "Ergebnis" (its letters lift now and then) and how many files – name, date and
          kind are in the tooltip */}
      {/* Hendrik 22.11.2026 (Runde 2, Punkt 16): „Ergebnis“ big and heavy like the page's title
          („Lichtstudio“). Runde 4, Punkt 10: „Ergebnis“ in the middle – as far as the number leaves room,
          else just left of it (the 1fr columns give way); the number as big as „Ergebnis“ and white,
          „Dateien“ smaller, white too */}
      <div
        className="grid grid-cols-[1fr_auto_1fr] items-baseline gap-2 px-0.5 pt-0.5 uppercase"
        title={`${project.titel}\n${projectDate(project.id)} · ${kindOf(project)}`}
      >
        <span aria-hidden />
        <span className="text-[23px] leading-none font-black tracking-[0.1em] text-primary">
          <WaveText text="Ergebnis" />
        </span>
        {project.zip ? (
          <span className="flex items-baseline justify-end gap-1 leading-none whitespace-nowrap text-white">
            <span className="text-[23px] font-black tabular-nums">
              {project.dateien.length + 1}
            </span>
            <span className="text-[11px] font-bold tracking-[0.08em]">
              Dateien
            </span>
          </span>
        ) : (
          <span aria-hidden />
        )}
      </div>
      {/* FSK 18: covered like every other result picture of a flow with a figure without clothes */}
      <Fsk18Ergebnis>
        <ProjectPair project={project} hover slideshow />
      </Fsk18Ergebnis>
      <DeleteRow
        label="Ergebnisse löschen"
        onConfirm={() => onDelete(project.id)}
      />
      {onShowAll ? (
        // Hendrik 22.11.2026 (Runde 2, Punkt 15): no green box – a white rim, a white folder, only the
        // words green (the green of „Ergebnis“), bold
        <button
          type="button"
          onClick={onShowAll}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/70 bg-transparent px-3 py-2 text-q-body-sm-medium font-bold text-primary transition-colors hover:border-white hover:bg-white/[0.06] focus-visible:border-white focus-visible:outline-none"
        >
          <FolderOpen className="size-4 text-white" strokeWidth={2.5} />
          Alle Projekte
        </button>
      ) : null}
    </div>
  )
}

/** Bottom left of the canvas, left of the zoom („100 %“): a folder as big and bold as the digits –
    opens all the workflow projects in place of the canvas. */
export function ProjectsFolderButton({
  onClick,
  count,
  className,
}: {
  onClick: () => void
  count?: number
  className?: string
}) {
  const label =
    count == null ? "Alle Workflow-Projekte" : `Alle Workflow-Projekte (${count})`
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cn(
        "shrink-0 px-1 text-white/45 drop-shadow-[0_1px_6px_rgba(0,0,0,0.7)] transition-colors hover:text-white focus-visible:text-white focus-visible:outline-none",
        className
      )}
    >
      <FolderOpen className="size-9" strokeWidth={2.75} />
    </button>
  )
}

/** Under the building blocks: this flow's newest project, the one before half in view, and
    the way to all of them – folded away while all are open. */
export function RecentProjects({
  projects,
  total,
  open,
  onToggleAll,
}: {
  projects: Project[]
  total: number
  open: boolean
  /** kept for older callers – deleting is on the result card and the projects page */
  onDelete?: (id: string) => void
  /** the button to all projects here (the Fashion-Werkstatt has it on the canvas) */
  onToggleAll?: () => void
}) {
  const [latest, before] = projects
  return (
    <div className="flex flex-col gap-1.5 border-t border-white/10 pt-2.5">
      {open ? null : (
        <>
          <span className="px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Letzte Projekte
          </span>
          {latest ? (
            <>
              <ProjectPair project={latest} size="sm" />
              <span
                className="truncate px-1 text-[11px] text-q-text-secondary"
                title={latest.titel}
              >
                {latest.titel}
              </span>
            </>
          ) : (
            <span className="px-1 text-q-caption-sm-regular text-q-text-tertiary">
              Noch keins – das Ergebnis erscheint hier, sobald dieser Ablauf
              fertig ist.
            </span>
          )}
          {before ? (
            // the one before only half: there is more
            <div className="relative h-14 overflow-hidden">
              <ProjectPair project={before} size="sm" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-b from-transparent to-[#141414]" />
            </div>
          ) : null}
        </>
      )}
      {onToggleAll ? (
        <button
          type="button"
          aria-pressed={open}
          onClick={onToggleAll}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-q-caption-sm-medium",
            open
              ? // „Zurück zum Ablauf“ bold and red (Hendrik 22.11.2026)
                "border-red-500/70 bg-red-500/10 font-bold text-red-400 hover:bg-red-500/20"
              : "border-dashed border-white/15 text-q-text-secondary hover:border-primary/50 hover:text-foreground"
          )}
        >
          <FolderOpen className="size-3.5" />
          {open ? "Zurück zum Ablauf" : `Alle Projekte (${total})`}
        </button>
      ) : null}
    </div>
  )
}

/** In place of the canvas: every project, newest first. */
export function ProjectsView({
  projects,
  onDelete,
}: {
  projects: Project[]
  onDelete: (id: string) => void
  /** kept for older callers – back is „Zurück zum Ablauf“ where „Bausteine“ is */
  onClose?: () => void
}) {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02]">
      {/* Professor 21.11.2026: the heading plain, no count and path; „Zurück zum Ablauf“ is where
          „Bausteine“ is (fashion-workshop.tsx), right: „Ordner öffnen“ and the download default */}
      <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <span className="min-w-0 truncate text-q-body-md-medium text-q-text-secondary">
          Workflow-Projekte
        </span>
        <div className="ml-auto flex items-center gap-2">
          {projects[0] ? (
            <button
              type="button"
              onClick={() => show(projects[0]!, "pdf")}
              title={projects[0].ordner ?? undefined}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 text-q-body-sm-medium font-semibold whitespace-nowrap text-foreground hover:bg-white/15"
            >
              <FolderOpen className="size-4" />
              Ordner öffnen
            </button>
          ) : null}
          <PackSwitch big />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {projects.length === 0 ? (
          <div className="flex h-full items-center justify-center text-q-body-sm-regular text-q-text-tertiary">
            Noch keine Projekte. Sobald ein Ablauf fertig ist, liegt sein
            Ergebnis hier.
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
            {projects.map((project) => (
              <div
                key={project.id}
                className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/[0.02] p-3"
              >
                <div className="flex flex-col">
                  <span
                    className="truncate text-q-body-sm-medium text-foreground"
                    title={project.titel}
                  >
                    {project.titel}
                  </span>
                  <span className="text-q-caption-sm-regular text-q-text-tertiary">
                    {flowTitle(project.ablauf)} · {projectDate(project.id)} ·{" "}
                    {kindOf(project)}
                    {project.zip
                      ? ` · ZIP ${megabytes(project.zip_groesse)}`
                      : ""}
                  </span>
                </div>
                <ProjectPair project={project} size="lg" />
                <DeleteRow
                  label="Projekt löschen"
                  onConfirm={() => onDelete(project.id)}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
