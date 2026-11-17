/* eslint-disable @next/next/no-img-element */
"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  ClipboardCopy,
  Download,
  FileArchive,
  Folder,
  FolderDown,
  FolderOpen,
  Trash2,
  X,
} from "lucide-react"

import { listProjects, projectAction } from "@/generation/actions"
import {
  FLOWS,
  MAIN_FLOW,
  useFashionFlows,
  type Project,
} from "@/lib/studio/fashion-flow"
import { downloadMedia } from "@/lib/studio/download-media"
import { cn } from "@/lib/utils"

import { GenerationTile, type CardAction } from "./generation-card"
import { VideoBadge } from "./video-badge"

/**
 * The workshop's finished projects (Ergebnisse/KI-Schneider-Mappen): every one is a cover – the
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

/** „ZIP | Ordner“ – as high as the word beside it: how a project's files come down. */
export function PackSwitch({ className }: { className?: string }) {
  const packen = useFashionFlows((s) => s.packen)
  const setPacken = useFashionFlows((s) => s.setPacken)
  const folder = packen === "ordner"
  return (
    <button
      type="button"
      role="switch"
      aria-checked={folder}
      aria-label="Dateien als normaler Ordner statt als ZIP"
      title={
        folder
          ? "Ordner: die Dateien kommen ausgepackt in den Downloads-Ordner – zum ZIP umschalten"
          : "ZIP: die Dateien kommen gepackt – zum normalen Ordner umschalten"
      }
      onClick={() => setPacken(folder ? "zip" : "ordner")}
      className={cn(
        "relative grid h-[18px] shrink-0 grid-cols-2 items-center rounded-full border border-white/15 bg-white/[0.04] p-px text-[10px] leading-none font-semibold tracking-[0.08em] uppercase",
        className
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute inset-y-px left-px w-[calc(50%-1px)] rounded-full bg-primary/90 transition-transform duration-200",
          folder && "translate-x-full"
        )}
      />
      <span
        className={cn(
          "relative px-2 transition-colors",
          folder ? "text-q-text-tertiary" : "text-black"
        )}
      >
        ZIP
      </span>
      <span
        className={cn(
          "relative px-2 transition-colors",
          folder ? "text-black" : "text-q-text-tertiary"
        )}
      >
        Ordner
      </span>
    </button>
  )
}

async function copyPath(project: Project, datei: Datei) {
  const answer = (await projectAction(project.id, "pfad", datei)) as {
    pfad?: string
  }
  if (answer.pfad) await navigator.clipboard?.writeText(answer.pfad)
}

function actionsFor(
  project: Project,
  datei: Datei,
  onDelete: (id: string) => void,
  folder = false
): CardAction[] {
  if (datei === "zip" && folder)
    return [
      {
        id: "download",
        label: "Als Ordner in Downloads",
        icon: FolderDown,
        onSelect: () => unpack(project),
      },
      {
        id: "folder",
        label: "ZIP unter Ergebnisse zeigen",
        icon: FolderOpen,
        onSelect: () => show(project, "zip"),
      },
      {
        id: "copy",
        label: "Speicherort kopieren",
        icon: ClipboardCopy,
        onSelect: () => void copyPath(project, datei).catch(() => undefined),
      },
      {
        id: "delete",
        label: "Projekt löschen (seine Dateien in den Papierkorb)",
        icon: Trash2,
        danger: true,
        onSelect: () => onDelete(project.id),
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
    {
      id: "copy",
      label: "Speicherort kopieren",
      icon: ClipboardCopy,
      onSelect: () => void copyPath(project, datei).catch(() => undefined),
    },
    {
      id: "delete",
      label: "Projekt löschen (seine Dateien in den Papierkorb)",
      icon: Trash2,
      danger: true,
      onSelect: () => onDelete(project.id),
    },
  ]
}

/** The finished clip of a try-on: plays while the mouse is over it. */
function ClipTile({
  project,
  tile,
  small,
  onDelete,
}: {
  project: Project
  tile: string
  small: boolean
  onDelete: (id: string) => void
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
      actions={actionsFor(project, "video", onDelete)}
      maxActions={small ? 1 : 4}
      onMouseEnter={() => void video.current?.play().catch(() => undefined)}
      onMouseLeave={() => video.current?.pause()}
      onOpen={() => window.open(project.video!, "_blank")}
      openLabel={`Video öffnen: ${project.titel}`}
    />
  )
}

/** The project's two tiles: its cover (folder, cutting plan or picture) and the ZIP – or, for a
    try-on, the clip. */
export function ProjectPair({
  project,
  onDelete,
  size = "md",
}: {
  project: Project
  onDelete: (id: string) => void
  size?: "sm" | "md" | "lg"
}) {
  const small = size === "sm"
  const folder = useFashionFlows((s) => s.packen === "ordner")
  const PackIcon = folder ? Folder : FileArchive
  const tile = cn(
    "aspect-[3/4] min-w-0 flex-1 overflow-hidden rounded-xl border border-white/10"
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
            project.art === "bilder" ? "bild" : "pdf",
            onDelete
          )}
          maxActions={small ? 1 : 4}
          onOpen={() => window.open(project.pdf ?? project.bild!, "_blank")}
          openLabel={`${coverName(project)} öffnen: ${project.titel}`}
        />
      ) : null}
      {project.video ? (
        <ClipTile
          project={project}
          tile={tile}
          small={small}
          onDelete={onDelete}
        />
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
                className={cn(
                  "text-primary",
                  small ? "size-7" : size === "lg" ? "size-12" : "size-10"
                )}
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
          actions={actionsFor(project, "zip", onDelete, folder)}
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
}: {
  project: Project
  onDelete: (id: string) => void
}) {
  return (
    <div className="flex w-[300px] flex-col gap-2 rounded-2xl border border-primary/40 bg-[#141414]/95 p-3 shadow-[0_0_24px_-6px_color-mix(in_oklab,var(--primary)_45%,transparent)]">
      <div className="flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold tracking-[0.14em] text-primary uppercase">
            Ergebnis
          </span>
          {project.zip ? <PackSwitch /> : null}
        </div>
        <span
          className="truncate text-q-body-sm-medium text-foreground"
          title={project.titel}
        >
          {project.titel}
        </span>
        <span className="text-q-caption-sm-regular text-q-text-tertiary">
          {projectDate(project.id)} · {kindOf(project)}
          {project.zip ? " · " + `${project.dateien.length + 1} Dateien` : ""}
        </span>
      </div>
      <ProjectPair project={project} onDelete={onDelete} />
    </div>
  )
}

/** Under the building blocks: this flow's newest project, the one before half in view, and
    the way to all of them – folded away while all are open. */
export function RecentProjects({
  projects,
  total,
  open,
  onDelete,
  onToggleAll,
}: {
  projects: Project[]
  total: number
  open: boolean
  onDelete: (id: string) => void
  onToggleAll: () => void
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
              <ProjectPair project={latest} onDelete={onDelete} size="sm" />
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
              <ProjectPair project={before} onDelete={onDelete} size="sm" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-b from-transparent to-[#141414]" />
            </div>
          ) : null}
        </>
      )}
      <button
        type="button"
        aria-pressed={open}
        onClick={onToggleAll}
        className={cn(
          "flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-q-caption-sm-medium",
          open
            ? "border-primary/60 bg-primary/10 text-foreground"
            : "border-dashed border-white/15 text-q-text-secondary hover:border-primary/50 hover:text-foreground"
        )}
      >
        <FolderOpen className="size-3.5" />
        {open ? "Alle Projekte schließen" : `Alle Projekte (${total})`}
      </button>
    </div>
  )
}

/** In place of the canvas: every project, newest first. */
export function ProjectsView({
  projects,
  onDelete,
  onClose,
}: {
  projects: Project[]
  onDelete: (id: string) => void
  onClose: () => void
}) {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02]">
      <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-q-body-sm-medium text-foreground">
            Projekte · {projects.length}
          </span>
          <span className="truncate text-q-caption-sm-regular text-q-text-tertiary">
            Schneiderei: Mappe und ZIP mit allen Dateien · Anprobe: fertiges
            Bild und Video –{" "}
            {projects[0]?.ordner ??
              "~/ki-studio/Ergebnisse/KI-Schneider-Mappen"}
          </span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <PackSwitch className="mr-1" />
          {projects[0] ? (
            <button
              type="button"
              onClick={() => show(projects[0]!, "pdf")}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-q-body-sm-medium whitespace-nowrap text-foreground hover:bg-white/15"
            >
              <FolderOpen className="size-4" />
              Ordner öffnen
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-red-400/50 bg-red-500/15 px-3 py-1.5 text-q-body-sm-medium whitespace-nowrap text-red-200 hover:bg-red-500/25"
          >
            <X className="size-4" />
            Zurück zum Ablauf
          </button>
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
                className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-white/[0.02] p-3"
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
                <ProjectPair project={project} onDelete={onDelete} size="lg" />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
