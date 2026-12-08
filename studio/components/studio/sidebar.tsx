/* eslint-disable @next/next/no-img-element */
"use client"

/**
 * Die Seitenleiste: alle Bereiche (StudioView, WORK_SURFACES), Abläufe der Werkstatt, Projekte, Maschinen
 * (dieser PC / kiste). Ein neuer Bereich wird hier eingetragen und in layouts/studio.tsx angezeigt
 * (siehe ARCHITEKTUR.md).
 */

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import {
  Archive,
  ArchiveRestore,
  BrainCircuit,
  Box,
  ChevronRight,
  ChevronsRight,
  Clapperboard,
  AudioLines,
  Languages,
  Music4,
  CodeXml,
  House,
  ImageIcon,
  Loader2,
  PanelLeftClose,
  Settings,
  X,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { listProjects, projectAction } from "@/generation/actions"
import { appSymbolSrc, useAppSymbol } from "@/lib/studio/app-symbol"
import { PcWechsler } from "@/components/studio/pc-wechsler"
import {
  BLENDER_MODELLE_ID,
  useAblaufReihe,
  useFashionFlows,
  useWorkshopRun,
  type Project,
  type WorkshopEntry,
} from "@/lib/studio/fashion-flow"
import { useKleiderschrankLauf } from "@/lib/studio/kleiderschrank-lauf"
import { useSeitenleisteKlappen } from "@/generation/stores/seitenleiste-klappen"
import { areaGlyph, useStudioSymbols } from "@/lib/studio/studio-symbole"
import { shortName, useSystem, vramLabel } from "@/lib/studio/use-system"
import {
  unsavedWorkshopChanges,
  whenStudioNewer,
} from "@/lib/studio/werkstatt-speicher"
import { cn } from "@/lib/utils"

import { IconTile, type IconTileGradient } from "./icon-tile"
import type { MyProjectsProject } from "./my-projects"
import { ProjectActions, ProjectCreateModal } from "./project-dialogs"
import { AddEntryButton, AddEntryDialog, EntryIcon } from "./workshop-entries"

/** The sidebar's scroll bar only while it scrolls (Hendrik 21.11.2026): not even on hover.
    While it shows, the rows move in a little; afterwards they get the full width again. */
const scrollEnds = new WeakMap<HTMLElement, number>()
function showScrollbarBriefly(event: { currentTarget: HTMLElement }) {
  const list = event.currentTarget
  list.dataset.scrolling = ""
  window.clearTimeout(scrollEnds.get(list))
  scrollEnds.set(
    list,
    window.setTimeout(() => delete list.dataset.scrolling, 900)
  )
}

/**
 * StudioSidebar — the projects-first left rail: Home, All Generations, one
 * group of workspaces per machine (this PC, the lab PC "kiste"), then the
 * project list with hover actions. Collapses to a 56px icon rail.
 */
export type Machine = "local" | "labor"
export type WorkSurface = "image" | "video" | "code" | "3d"

export type StudioView =
  | { kind: "home" }
  | { kind: "all" }
  /** Beispielbilder eines Bildmodells (Klick auf den Stärken-Fächer im Modell-Menü) */
  | { kind: "modell-galerie"; modelId: string }
  /** Fashion-Werkstatt: small flows from photo to tailor and from webshop to try-on */
  | { kind: "fashion" }
  | { kind: "workspace"; machine: Machine; surface: WorkSurface }
  | { kind: "project"; projectId: string }
  /** the local translation of prompts: setting, model, latest translations */
  | { kind: "translation" }
  /** KI-Vergleiche: model comparisons and portfolio runs from Ergebnisse/KI-Vergleiche */
  | { kind: "vergleiche" }
  /** Modelltraining: train an own character as a LoRA (model-training.tsx) */
  | { kind: "training" }
  /** Musik: songs with vocals (ACE-Step 1.5) and the songwriter on this PC */
  | { kind: "music" }
  /** how new results are named (may Gemma name them) */
  | { kind: "storage" }
  /** Vocals: text to speech and voice cloning on this PC */
  | { kind: "vocals" }
  /** Claude Code with the user's own Anthropic API key */
  | { kind: "claude-konsole" }

/** The song generator stays on KI-Kiste only – on this PC Hendrik does not need it (18.11.2026). */
const MUSIK_SICHTBAR = process.env.NEXT_PUBLIC_KI_STANDORT === "ki-kiste"

// On the lab PC itself (NEXT_PUBLIC_KI_STANDORT=kiste) there is only one machine: kiste.
// While the lab PC is paused (NEXT_PUBLIC_LABOR_PAUSIERT=1) this PC shows only itself.
export const MACHINES: { id: Machine; title: string }[] =
  process.env.NEXT_PUBLIC_KI_STANDORT === "ki-kiste"
    ? [{ id: "local", title: "KI-Kiste" }]
    : process.env.NEXT_PUBLIC_KI_STANDORT === "kiste"
    ? [{ id: "labor", title: "Dieser PC (kiste)" }]
    : process.env.NEXT_PUBLIC_LABOR_PAUSIERT === "1"
      ? [{ id: "local", title: "Dieser PC" }]
      : [
          { id: "local", title: "Dieser PC" },
          { id: "labor", title: "Labor-PC kiste" },
        ]

export const WORK_SURFACES: {
  id: WorkSurface
  title: string
  icon: LucideIcon
  gradient: IconTileGradient
}[] = [
  { id: "image", title: "Bild", icon: ImageIcon, gradient: "pink" },
  { id: "video", title: "Video", icon: Clapperboard, gradient: "orange" },
  { id: "code", title: "Code", icon: CodeXml, gradient: "teal" },
  { id: "3d", title: "3D", icon: Box, gradient: "indigo" },
]

/** The Fashion-Werkstatt in `busy`, `progress` and `batch`: its steps light up the row of the
    workflow that runs. */
export const WORKSHOP_KEY = "fashion"

/** "labor:image" – identifies a workspace, e.g. in `busy`. */
export function workspaceKey(machine: Machine, surface: WorkSurface): string {
  return `${machine}:${surface}`
}

export interface StudioSidebarProps {
  title: string
  logo?: ReactNode
  view: StudioView
  onViewChange: (view: StudioView) => void
  projects: MyProjectsProject[]
  onCreateProject: (name: string) => void | Promise<void>
  onRenameProject: (projectId: string, name: string) => void | Promise<void>
  onDeleteProject: (projectId: string) => void | Promise<void>
  /** "Anheften": on top of the list, and it stays when „Projekte“ is folded in */
  onPinProject?: (projectId: string, pinned: boolean) => void
  /** "Archivieren": below the others, with the archive box – nothing is deleted */
  onHideProject?: (projectId: string, hidden: boolean) => void
  /** "Auflösen": the project leaves the list for good, its generations stay */
  onDissolveProject?: (projectId: string) => void
  collapsed: boolean
  onCollapsedChange: (collapsed: boolean) => void
  /** Workspaces with a running generation (see `workspaceKey`): they get the
      spinning ring; the other workspaces stay as they are but can't be opened until
      it finishes. */
  busy?: string[]
  /** Estimated progress (0–1) of the running generation, per workspace: a light
      green bar filling the row from left to right. */
  progress?: Record<string, number>
  /** Which job the bar belongs to, per workspace: every job starts with a bar of its own. */
  progressJob?: Record<string, string>
  /** Jobs started one after another in a workspace: "1 von 3" once the first is done. */
  batch?: Record<string, { done: number; total: number }>
  /** How many jobs of a workspace are still open (running or waiting): „Bild“ shows the number
      in place of its icon (Hendrik 26.11.2026, Runde 5 Punkt 23). */
  offen?: Record<string, number>
  /** Stops the job running in that workspace (the X on its row while hovering). */
  onCancel?: (workspace: string) => void
  /** A Vocals job running: its bar on the Vocals row (it runs beside the image queue, so the
      other rows stay open) – `job` starts a new bar per job */
  vocals?: { job: string; progress: number }
  /** The X on the Vocals row while it speaks */
  onCancelVocals?: () => void
  /** A song being made: its bar on the Musik row, like Vocals */
  music?: { job: string; progress: number }
  /** The X on the Musik row while a song is made */
  onCancelMusic?: () => void
}

const ENTRY_TEXTS = {
  renameTitle: "Ablauf umbenennen",
  renameText: "Nur der Name ändert sich – Bausteine und Ergebnisse bleiben.",
  nameLabel: "Name des Ablaufs",
  dissolveText:
    "Der Ablauf verschwindet aus der Seitenleiste. Was er gemacht hat, bleibt – unter „Alle Projekte“ in Fashion Max Planck und unter Ergebnisse auf der Festplatte.",
  deleteText:
    "Der Ablauf und seine fertigen Projekte (Mappen, Fotoserien, ZIPs) werden gelöscht – die Dateien wandern in den Papierkorb. Bilder in der Galerie bleiben. Nur den Ablauf entfernen und die Projekte behalten: „Auflösen“.",
  // only offered for an archived workflow – „Archivieren“ puts it there first
  deleteLabel: "Endgültig löschen",
  hideLabel: "Archivieren",
  showLabel: "Freigeben",
}

const noSubscription = () => () => {}

/** A workflow's finished projects – to the bin with it ("Endgültig löschen" under "Abgelegt"). */
async function dropProjectsOf(flowId: string) {
  const answer = (await listProjects()) as { projekte?: Project[] }
  for (const project of answer.projekte ?? [])
    if (project.ablauf === flowId)
      await projectAction(project.id, "loeschen", "pdf").catch(() => undefined)
}

// Only the 1.5px border shows the spinning gradient underneath.
const RING_MASK = {
  padding: 1.5,
  mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
  WebkitMask:
    "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
  WebkitMaskComposite: "xor",
} as const

function BusyRing() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg"
      style={RING_MASK}
    >
      <span className="absolute top-1/2 left-1/2 size-[320px] -translate-1/2 animate-spin bg-[conic-gradient(from_0deg,transparent_0deg,var(--primary)_70deg,transparent_150deg)] [animation-duration:1.6s]" />
    </span>
  )
}

/** In place of a running workflow's icon (Runde 5 Punkt 22): a turning circle, as big as the icon.
    Orange (Runde 6): Blender works for the „Modelle Kleiderschrank“. */
function LaufSymbol({ orange = false }: { orange?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-6 items-center justify-center rounded-md ring-1",
        orange
          ? "bg-orange-400/15 ring-orange-400/40"
          : "bg-primary/15 ring-primary/40"
      )}
    >
      <Loader2
        className={cn(
          "size-4 animate-spin",
          orange ? "text-orange-400" : "text-primary"
        )}
      />
    </span>
  )
}

/** In place of „Bild“'s icon while it renders (Runde 5 Punkt 23): how many jobs are open. */
function ZahlSymbol({ anzahl }: { anzahl: number }) {
  return (
    <span
      aria-hidden
      className="flex size-6 items-center justify-center rounded-md bg-primary text-[13px] font-black text-black tabular-nums"
    >
      {anzahl > 9 ? "9+" : anzahl}
    </span>
  )
}

/** Folding in and out smoothly (Hendrik 03.12.2026): the row's height runs from 0 to its own and back,
    it fades with it. While moving and while shut its content is clipped; standing open it is not (a
    lifted row of the drag order casts its shadow beyond). `animiert` stays off until the page woke up,
    so a remembered state stands there at once instead of unfolding on every load. */
const KLAPP_MS = 300

function Klappe({
  offen,
  animiert,
  children,
}: {
  offen: boolean
  animiert: boolean
  children: ReactNode
}) {
  const [war, setWar] = useState(offen)
  const [frei, setFrei] = useState(offen)
  if (war !== offen) {
    setWar(offen)
    setFrei(false)
  }
  useEffect(() => {
    if (!offen || frei) return
    const uhr = setTimeout(() => setFrei(true), animiert ? KLAPP_MS + 40 : 0)
    return () => clearTimeout(uhr)
  }, [offen, frei, animiert])
  return (
    <div
      inert={!offen}
      className={cn(
        // one column no wider than the sidebar: long names end in „…“ instead of running out
        "grid grid-cols-[minmax(0,1fr)]",
        animiert &&
          "transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
        offen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
      )}
    >
      <div className={cn("min-h-0 min-w-0", !frei && "overflow-hidden")}>
        <div className="pb-0.5">{children}</div>
      </div>
    </div>
  )
}

/** The title of a foldable area („Workflows“, „Projekte“) with the grey arrow on the right; folded
    sidebar: a thin line that does the same. */
function KlappKopf({
  titel,
  offen,
  collapsed,
  onToggle,
  zuText,
  aufText,
}: {
  titel: string
  offen: boolean
  collapsed: boolean
  onToggle: () => void
  zuText: string
  aufText: string
}) {
  if (collapsed)
    return (
      <button
        type="button"
        aria-expanded={offen}
        aria-label={`${titel} ${offen ? "einklappen" : "ausklappen"}`}
        title={`${titel} ${offen ? "einklappen" : "ausklappen"}`}
        onClick={onToggle}
        className="mx-auto mb-1 flex h-3 w-8 items-center justify-center rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span aria-hidden className="h-px w-6 bg-white/10" />
      </button>
    )
  return (
    <button
      type="button"
      aria-expanded={offen}
      onClick={onToggle}
      title={offen ? zuText : aufText}
      className="group/kopf flex items-center justify-between rounded-md px-1.5 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {titel}
      <ChevronRight
        aria-hidden
        className={cn(
          "size-4 text-white/35 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/kopf:text-white/70",
          offen && "rotate-90"
        )}
      />
    </button>
  )
}

/** An archived workflow's symbol (Hendrik 03.12.2026): grey archive box; under the mouse a green
    „Freigeben“ that brings it back into the list. Folded sidebar: only the box. */
function FreigebenSymbol({
  collapsed,
  title,
  onFreigeben,
}: {
  collapsed: boolean
  title: string
  onFreigeben?: () => void
}) {
  const kasten = (
    <span className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-muted-foreground">
      <Archive className="size-3.5" />
    </span>
  )
  if (collapsed || !onFreigeben) return kasten
  return (
    <button
      type="button"
      data-zieh-nicht
      aria-label={`${title} freigeben`}
      title="Freigeben – wieder in die Liste"
      onClick={(event) => {
        event.stopPropagation()
        onFreigeben()
      }}
      className="group/frei pointer-events-auto relative z-[2] block rounded-md focus-visible:outline-none"
    >
      {kasten}
      <span
        aria-hidden
        className="absolute top-0 left-0 hidden h-6 overflow-hidden rounded-md bg-sidebar group-hover/frei:block group-focus-visible/frei:block"
      >
        <span className="flex h-full items-center gap-1 bg-primary/15 pr-2 pl-1.5 text-xs font-semibold whitespace-nowrap text-primary ring-1 ring-primary/50 ring-inset">
          <ArchiveRestore className="size-3.5" />
          Freigeben
        </span>
      </span>
    </button>
  )
}

type Count = { done: number; total: number } | undefined

/** "1 von 3" in green once the first of several jobs is through. */
function stepCount(count: Count) {
  return count && count.done > 0 ? (
    <span className="text-primary">{`${count.done} von ${count.total}`}</span>
  ) : undefined
}

function stepLabel(count: Count, busy: boolean) {
  return busy && count && count.done > 0
    ? ` (${count.done} von ${count.total} fertig)`
    : ""
}

/** The X on a busy row while hovering it. */
function CancelButton({
  label,
  title,
  onClick,
}: {
  label: string
  title: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title}
      onClick={onClick}
      className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-red-500/80 hover:text-white focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <X className="size-4" />
    </button>
  )
}

function Row({
  selected,
  collapsed,
  start,
  title,
  meta,
  action,
  onClick,
  ariaLabel,
  busy,
  disabled,
  progress,
  progressKey,
}: {
  progress?: number
  progressKey?: string
  selected?: boolean
  collapsed: boolean
  start: ReactNode
  title: ReactNode
  meta?: ReactNode
  action?: ReactNode
  onClick?: () => void
  ariaLabel?: string
  busy?: boolean
  disabled?: boolean
}) {
  const row = (
    <div
      className={cn(
        "group relative flex h-9 items-center gap-2.5 rounded-lg px-1.5 text-sm transition-[color,background-color,opacity]",
        selected
          ? "bg-white/8 text-foreground"
          : "text-muted-foreground hover:bg-white/5 hover:text-foreground",
        busy && "text-foreground",
        // a row that cannot be opened right now, but stays readable
        disabled &&
          "cursor-not-allowed hover:bg-transparent hover:text-muted-foreground",
        collapsed && "justify-center px-0"
      )}
    >
      {busy && progress != null ? (
        <span
          key={progressKey}
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 rounded-lg bg-primary/15 transition-[width] duration-1000 ease-linear"
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      ) : null}
      {busy ? <BusyRing /> : null}
      <button
        type="button"
        disabled={disabled}
        aria-busy={busy || undefined}
        aria-label={ariaLabel}
        aria-current={selected ? "page" : undefined}
        className="absolute inset-0 z-[1] rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onClick={onClick}
      />
      <span className="pointer-events-none relative shrink-0">{start}</span>
      {!collapsed ? (
        <>
          <span className="pointer-events-none relative min-w-0 flex-1 truncate font-medium">
            {title}
          </span>
          {meta != null ? (
            <span
              className={cn(
                "pointer-events-none relative text-xs text-muted-foreground tabular-nums",
                action &&
                  "group-focus-within:hidden group-hover:hidden group-has-[[data-popup-open]]:hidden"
              )}
            >
              {meta}
            </span>
          ) : null}
          {action ? (
            <span data-zieh-nicht className="relative z-[2] hidden group-focus-within:inline-flex group-hover:inline-flex has-[[data-popup-open]]:inline-flex">
              {action}
            </span>
          ) : null}
        </>
      ) : null}
    </div>
  )
  if (!collapsed || typeof title !== "string") return row
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="block" />}>{row}</TooltipTrigger>
      <TooltipContent side="right">{title}</TooltipContent>
    </Tooltip>
  )
}

/** Runde 5c W4 (Hendrik 26.11.2026): the workflows in the sidebar can be put in another order – hold
    one a moment (it lifts), drag it over another, let go: it flies to its place and the others slide
    softly aside. A short click still opens the workflow, the ⋯ menu stays. Built on pointer events,
    no library. `gruppe` keeps pinned and unpinned rows apart (pinned ones always stay on top). */
const HALTEN_MS = 320
type Zug = { id: string; von: number; ziel: number; dy: number; tops: number[]; schritt: number; lo: number; hi: number }

function useZiehReihe(ids: string[], gruppe: (id: string) => boolean, speichern: (ids: string[]) => void) {
  const knoten = useRef(new Map<string, HTMLDivElement>())
  const [zug, setZug] = useState<Zug | null>(null)
  const zugRef = useRef<Zug | null>(null)
  const start = useRef<{ id: string; y: number; x: number; zeiger: number; el: HTMLDivElement; uhr: ReturnType<typeof setTimeout> } | null>(null)
  const gezogen = useRef(false)
  // where each row stood before the new order came: from there it flies to its new place (FLIP)
  const vorher = useRef<Map<string, number> | null>(null)
  const setze = (z: Zug | null) => {
    zugRef.current = z
    setZug(z)
  }
  useLayoutEffect(() => {
    const alt = vorher.current
    if (!alt) return
    vorher.current = null
    for (const [id, el] of knoten.current) {
      const top = alt.get(id)
      if (top === undefined) continue
      const delta = top - el.getBoundingClientRect().top
      if (Math.abs(delta) < 0.5) continue
      el.style.transition = "none"
      el.style.transform = `translateY(${delta}px)`
      void el.offsetHeight
      el.style.transition = "transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1)"
      el.style.transform = ""
    }
  })
  useEffect(() => () => clearTimeout(start.current?.uhr), [])

  const anheben = () => {
    const s = start.current
    if (!s) return
    const von = ids.indexOf(s.id)
    if (von < 0) return
    const boxen = ids.map((id) => knoten.current.get(id)?.getBoundingClientRect())
    if (boxen.some((b) => !b)) return
    const tops = boxen.map((b) => b!.top)
    // the rows are equally high: one step from one row to the next
    const schritt = ids.length > 1 ? (tops[ids.length - 1] - tops[0]) / (ids.length - 1) : boxen[von]!.height
    const meine = gruppe(s.id)
    let lo = von, hi = von
    while (lo > 0 && gruppe(ids[lo - 1]) === meine) lo--
    while (hi < ids.length - 1 && gruppe(ids[hi + 1]) === meine) hi++
    try {
      s.el.setPointerCapture(s.zeiger)
    } catch {
      // the pointer is gone already – then nothing is dragged
      return
    }
    setze({ id: s.id, von, ziel: von, dy: 0, tops, schritt, lo, hi })
  }

  const loslassen = () => {
    const z = zugRef.current
    clearTimeout(start.current?.uhr)
    start.current = null
    if (!z) return
    gezogen.current = true
    setTimeout(() => (gezogen.current = false), 80)
    const alt = new Map<string, number>()
    for (const [id, el] of knoten.current) alt.set(id, el.getBoundingClientRect().top)
    vorher.current = alt
    setze(null)
    if (z.ziel !== z.von) {
      const neu = ids.filter((id) => id !== z.id)
      neu.splice(z.ziel, 0, z.id)
      speichern(neu)
    }
  }

  /** what a row needs: its ref, its handlers and how it is moved right now */
  const griff = (id: string) => {
    const i = ids.indexOf(id)
    let verschub = 0
    if (zug && id !== zug.id) {
      if (zug.von < zug.ziel && i > zug.von && i <= zug.ziel) verschub = -zug.schritt
      if (zug.ziel < zug.von && i >= zug.ziel && i < zug.von) verschub = zug.schritt
    }
    const ich = zug?.id === id
    return {
      ref: (el: HTMLDivElement | null) => {
        if (el) knoten.current.set(id, el)
        else knoten.current.delete(id)
      },
      "data-gezogen": ich || undefined,
      style: zug
        ? {
            transform: `translateY(${ich ? zug.dy : verschub}px)${ich ? " scale(1.03)" : ""}`,
            transition: ich ? "none" : "transform 200ms ease-out",
            position: "relative" as const,
            zIndex: ich ? 20 : undefined,
          }
        : undefined,
      onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest("[data-zieh-nicht]")) return
        clearTimeout(start.current?.uhr)
        start.current = { id, x: e.clientX, y: e.clientY, zeiger: e.pointerId, el: e.currentTarget, uhr: setTimeout(anheben, HALTEN_MS) }
      },
      onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
        const s = start.current
        const z = zugRef.current
        if (s && !z) {
          // moved before the moment was up: an ordinary click or scrolling, no dragging
          if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 6) {
            clearTimeout(s.uhr)
            start.current = null
          }
          return
        }
        if (!s || !z) return
        const dy = e.clientY - s.y
        const mitte = z.tops[z.von] + z.schritt / 2 + dy
        let ziel = z.von
        while (ziel < z.hi && mitte > z.tops[ziel + 1] + z.schritt / 2) ziel++
        while (ziel > z.lo && mitte < z.tops[ziel - 1] + z.schritt / 2) ziel--
        setze({ ...z, dy, ziel })
      },
      onPointerUp: loslassen,
      onPointerCancel: loslassen,
      onLostPointerCapture: loslassen,
      // after a drag the click that follows must not open the workflow
      onClickCapture: (e: React.MouseEvent) => {
        if (!gezogen.current) return
        gezogen.current = false
        e.preventDefault()
        e.stopPropagation()
      },
    }
  }
  return { griff, zieht: !!zug }
}

export function StudioSidebar({
  title,
  logo,
  view,
  onViewChange,
  projects,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  onPinProject,
  onHideProject,
  onDissolveProject,
  collapsed,
  onCollapsedChange,
  busy = [],
  progress = {},
  progressJob = {},
  batch = {},
  offen = {},
  onCancel,
  vocals,
  onCancelVocals,
  music,
  onCancelMusic,
}: StudioSidebarProps) {
  const system = useSystem()
  const gpu = system?.gpu
  const symbolVersion = useAppSymbol((state) => state.version)
  const openSymbol = useAppSymbol((state) => state.setOpen)
  // the foot of the sidebar: this PC and its local connection (bridge, ComfyUI)
  const link =
    system === null
      ? {
          dot: "bg-red-500",
          text: "offline",
          tone: "text-red-300",
          detail:
            "Die Brücke antwortet nicht – das Studio kann gerade nichts erzeugen.",
        }
      : system.comfy === false
        ? {
            dot: "bg-amber-400",
            text: "ComfyUI aus",
            tone: "text-amber-300",
            detail:
              "Brücke verbunden, ComfyUI läuft nicht: Bilder, Videos und 3D warten, Code, Vocals und Musik gehen.",
          }
        : {
            dot: "bg-primary",
            text: "lokal",
            tone: "text-primary",
            detail: "Brücke und ComfyUI laufen – alles rechnet auf diesem PC.",
          }
  const workshopBusy = busy.includes(WORKSHOP_KEY)
  // the workflow that runs (Runde 5 Punkt 22): the others stay open to look at meanwhile
  const laufFlow = useWorkshopRun((state) => state.run?.flow)
  // Runde 6: workflows waiting for the running one show their place („+1“, „+2“ …)
  const ablaufReihe = useAblaufReihe((state) => state.reihe)
  // Runde 6: Blender works for the Kleiderschrank – an orange circle in place of its icon
  const kleiderschrankLaeuft = useKleiderschrankLauf(
    (state) => state.seite || state.hintergrund > 0
  )
  // the workflows live in this browser's storage: the server renders without them, the page
  // shows them right after it woke up (otherwise the two would not match)
  const awake = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false
  )
  const flowActive = useFashionFlows((state) => state.active)
  const storedEntries = useFashionFlows((state) => state.entries)
  // the workflows come from the KI-Studio on this PC: none are shown before they arrived
  const loaded = useSyncExternalStore(
    (changed) => useFashionFlows.persist.onFinishHydration(changed),
    () => useFashionFlows.persist.hasHydrated(),
    () => false
  )
  const entries = awake && loaded ? storedEntries : []
  // another window or browser may have changed them: read them again when this one comes to the
  // front – not while a run goes on here or a change of this window is still on its way
  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== "visible") return
      if (useWorkshopRun.getState().run || unsavedWorkshopChanges()) return
      void useFashionFlows.persist.rehydrate()
    }
    document.addEventListener("visibilitychange", again)
    window.addEventListener("focus", again)
    // the bridge kept a newer copy from another window: read it now, if nothing speaks against it
    whenStudioNewer(again)
    return () => {
      document.removeEventListener("visibilitychange", again)
      window.removeEventListener("focus", again)
      whenStudioNewer(undefined)
    }
  }, [])
  const [adding, setAdding] = useState(false)
  // „Workflows“ ausgeklappt (Hendrik 03.12.2026) – erst nach dem Aufwachen gelesen, wie die Abläufe
  const offenGespeichert = useSeitenleisteKlappen((state) => state.offen)
  const setWorkflowsOffen = useSeitenleisteKlappen((state) => state.setOffen)
  const workflowsOffen = awake && offenGespeichert
  const projekteGespeichert = useSeitenleisteKlappen((state) => state.projekteOffen)
  const setProjekteOffen = useSeitenleisteKlappen((state) => state.setProjekteOffen)
  const projekteOffen = awake && projekteGespeichert
  // the folding moves only after the page woke up – the remembered state stands there at once
  const [bereit, setBereit] = useState(false)
  useEffect(() => {
    if (!awake) return
    const bild = requestAnimationFrame(() => setBereit(true))
    return () => cancelAnimationFrame(bild)
  }, [awake])
  // the areas' own glyphs (Speichereinstellungen › Symbol ändern)
  const glyphs = useStudioSymbols((state) => state.bereiche)
  const inWorkshop = view.kind === "fashion"
  const openFlow = (id: string) => {
    useFashionFlows.getState().setActive(id)
    onViewChange({ kind: "fashion" })
  }
  // the workflow open or running right now never vanishes from the list, even folded in
  const laufend = workshopBusy ? (laufFlow ?? flowActive) : undefined
  const bleibt = (e: WorkshopEntry) =>
    (inWorkshop && e.id === flowActive) || e.id === laufend || ablaufReihe.includes(e.id)
  // all of them in their order – pinned first, the archived ones below; folded in, only the pinned
  // ones stay open, the others fold away (Klappe)
  const entrySichtbar = (e: WorkshopEntry) =>
    workflowsOffen || (!e.hidden && !!e.pinned) || bleibt(e)
  const ordnung = [
    ...entries.filter((e) => !e.hidden && e.pinned),
    ...entries.filter((e) => !e.hidden && !e.pinned),
    ...entries.filter((e) => e.hidden),
  ]
  // the drag order knows only the rows one sees
  const shownEntries = ordnung.filter((e) => !e.hidden && entrySichtbar(e))
  // Runde 5c W4: hold a workflow, drag it, let go – the new order is kept with the workflows
  // (their list's order is the order, saved like every change of them)
  const reihe = useZiehReihe(
    shownEntries.map((e) => e.id),
    (id) => !!entries.find((e) => e.id === id)?.pinned,
    (neu) =>
      useFashionFlows.setState((s) => {
        const nach = new Map(s.entries.map((e) => [e.id, e]))
        const vorne = neu.flatMap((id) => nach.get(id) ?? [])
        return { entries: [...vorne, ...s.entries.filter((e) => !neu.includes(e.id))] }
      })
  )
  // the row of a workflow: lit while open, with the run's ring and bar while it computes
  const flowRow = (
    id: string,
    title: string,
    start: ReactNode,
    action: ReactNode,
    entry?: WorkshopEntry
  ) => {
    const running = workshopBusy && (laufFlow ?? flowActive) === id
    const platz = ablaufReihe.indexOf(id) + 1
    const blenderArbeitet = id === BLENDER_MODELLE_ID && kleiderschrankLaeuft
    return (
      <Row
        collapsed={collapsed}
        selected={inWorkshop && flowActive === id}
        // while a workflow runs, the others can be looked at (Runde 5 Punkt 22) – their „Ablauf
        // starten“ stays grey; the running one shows a running symbol in place of its icon
        onClick={() => openFlow(id)}
        start={
          running ? (
            <LaufSymbol />
          ) : blenderArbeitet ? (
            <LaufSymbol orange />
          ) : (
            start
          )
        }
        title={title}
        busy={running}
        progress={running ? progress[WORKSHOP_KEY] : undefined}
        progressKey={running ? progressJob[WORKSHOP_KEY] : undefined}
        meta={
          running ? (
            stepCount(batch[WORKSHOP_KEY])
          ) : platz ? (
            <span className="font-semibold text-primary">{`+${platz}`}</span>
          ) : undefined
        }
        action={
          running && onCancel ? (
            <CancelButton
              label={`${title}: Ablauf anhalten`}
              title="Ablauf anhalten"
              onClick={() => onCancel(WORKSHOP_KEY)}
            />
          ) : (
            action
          )
        }
        ariaLabel={
          title +
          (entry?.pinned ? " (angeheftet)" : "") +
          (entry?.hidden ? " (abgelegt)" : "") +
          (platz ? ` (in der Warteschlange, Platz ${platz})` : "") +
          (blenderArbeitet ? " (Blender arbeitet)" : "") +
          stepLabel(batch[WORKSHOP_KEY], running)
        }
      />
    )
  }
  const entryRow = (entry: WorkshopEntry) => {
    const patch = (change: Partial<WorkshopEntry>) =>
      useFashionFlows.getState().patchEntry(entry.id, change)
    return (
      <div key={entry.id} {...(entry.hidden || !entrySichtbar(entry) ? {} : reihe.griff(entry.id))}
        className={cn("select-none",
          "data-[gezogen]:cursor-grabbing data-[gezogen]:rounded-lg data-[gezogen]:bg-sidebar data-[gezogen]:shadow-[0_10px_30px_-8px_rgba(0,0,0,0.8)] data-[gezogen]:ring-1 data-[gezogen]:ring-white/15")}>
        {flowRow(
          entry.id,
          entry.title,
          // archived: the archive symbol in place of its own; under the mouse a green „Freigeben“
          // brings it back (Hendrik 03.12.2026) – pinned ones carry no red mark any more
          entry.hidden ? (
            <FreigebenSymbol
              collapsed={collapsed}
              title={entry.title}
              onFreigeben={() => patch({ hidden: false })}
            />
          ) : (
            <EntryIcon icon={entry.icon} />
          ),
          <ProjectActions
            projectName={entry.title}
            pinned={entry.pinned}
            hidden={entry.hidden}
            texts={ENTRY_TEXTS}
            onRename={(name) => patch({ title: name })}
            onPin={(pinned) => patch({ pinned })}
            onHide={
              entry.id === BLENDER_MODELLE_ID
                ? undefined
                : (hidden) => patch({ hidden, pinned: false })
            }
            // „Archivieren“ is the bin (Hendrik 19.11. / 03.12.2026) – only from the archive a
            // workflow leaves for good: "Auflösen" keeps its projects, "Endgültig löschen" not.
            // „Blender-Modelle“ stays: the Vorlagen of every Blender-Modell block live there
            onDissolve={
              entry.hidden
                ? () => useFashionFlows.getState().removeEntry(entry.id)
                : undefined
            }
            onDelete={
              entry.hidden
                ? async () => {
                    await dropProjectsOf(entry.id)
                    useFashionFlows.getState().removeEntry(entry.id)
                  }
                : undefined
            }
          />,
          entry
        )}
      </div>
    )
  }
  // the workflows (Foto → Schneiderei, 3D → Fotoserie …) right under Home, on its level – there
  // is no "Fashion-Werkstatt" row above them any more
  const workshop = (
    <>
      {/* the archived ones under the others, with their names as one knows them */}
      {ordnung.map((entry) => (
        <Klappe key={entry.id} offen={entrySichtbar(entry)} animiert={bereit}>
          {entryRow(entry)}
        </Klappe>
      ))}
      {/* new workflows only while unfolded (Hendrik 03.12.2026) */}
      <Klappe offen={workflowsOffen} animiert={bereit}>
        <div className="pt-0.5">
          <AddEntryButton collapsed={collapsed} onClick={() => setAdding(true)} />
        </div>
      </Klappe>
      <AddEntryDialog
        open={adding}
        onOpenChange={setAdding}
        onCreate={(entry) => {
          useFashionFlows.getState().addEntry(entry)
          onViewChange({ kind: "fashion" })
        }}
      />
    </>
  )
  // Projekte like the workflows (Hendrik 03.12.2026): pinned first, then the rest, the archived ones
  // below; folded in only the pinned ones (and the one being looked at, so it never vanishes)
  const projektSichtbar = (p: MyProjectsProject) =>
    projekteOffen ||
    (!p.hidden && !!p.pinned) ||
    (view.kind === "project" && view.projectId === p.id)
  const projektOrdnung = [
    ...projects.filter((p) => !p.hidden && p.pinned),
    ...projects.filter((p) => !p.hidden && !p.pinned),
    ...projects.filter((p) => p.hidden),
  ]
  return (
    <aside
      className={cn(
        "m-2.5 flex h-[calc(100dvh-20px)] shrink-0 flex-col rounded-xl border border-sidebar-border bg-sidebar p-2 text-sidebar-foreground transition-[width] duration-200",
        collapsed ? "w-14" : "w-64"
      )}
    >
      {collapsed ? (
        // folded: the round "open" button takes the logo's place – a little larger, so one sees
        // at once how to get the menu back; the picture returns with it
        <div className="flex justify-center pb-2">
          <button
            type="button"
            aria-label="Seitenleiste ausklappen"
            title="Seitenleiste ausklappen"
            className="inline-flex size-8 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-foreground transition-colors hover:border-white/35 hover:bg-white/12 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            onClick={() => onCollapsedChange(false)}
          >
            <ChevronsRight className="size-4" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 px-1 pb-2">
          <span className="relative flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md bg-primary text-[11px] font-bold text-primary-foreground">
            {logo ?? title.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
            {title}
          </span>
          <button
            type="button"
            aria-label="Seitenleiste einklappen"
            title="Seitenleiste einklappen"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            onClick={() => onCollapsedChange(true)}
          >
            <PanelLeftClose className="size-4" />
          </button>
        </div>
      )}

      {/* the scrollbar shown briefly while scrolling stands on the LEFT (Hendrik 22.11.2026):
          rtl moves it there, every row inside is ltr again – the rows slide a little to the right */}
      <nav
        onScroll={showScrollbarBriefly}
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pl-0 transition-[padding] duration-300 [direction:rtl] [scrollbar-width:none] *:[direction:ltr] data-[scrolling]:pl-1.5 data-[scrolling]:[scrollbar-color:rgba(255,255,255,0.25)_transparent] data-[scrolling]:[scrollbar-width:thin]"
      >
        <div className="flex flex-col gap-0.5">
          <Row
            collapsed={collapsed}
            // all generations open from Home (its preview), so Home stays lit there
            selected={view.kind === "home" || view.kind === "all"}
            onClick={() => onViewChange({ kind: "home" })}
            start={<IconTile as={House} gradient="blue" />}
            title="Home"
            ariaLabel="Home"
          />
        </div>

        {MACHINES.map((machine) => (
          <div key={machine.id} className="flex flex-col gap-0.5">
            {collapsed ? (
              <span aria-hidden className="mx-auto mb-1 h-px w-6 bg-white/10" />
            ) : null}
            {!collapsed ? (
              <span className="px-1.5 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {machine.title}
                {/* The card and its memory are read from the system, not typed in. */}
                {machine.id === "local" && gpu ? (
                  <span
                    className="font-normal tracking-normal normal-case"
                    title={gpu.name}
                  >
                    {` (${shortName(gpu.name)} · ${vramLabel(gpu.vram[1])})`}
                  </span>
                ) : null}
              </span>
            ) : null}
            {WORK_SURFACES.map((surface) => {
              const key = workspaceKey(machine.id, surface.id)
              const isBusy = busy.includes(key)
              // „Bild“: the number of open jobs in place of its icon (Runde 5 Punkt 23)
              const anzahl =
                isBusy && surface.id === "image" ? (offen[key] ?? 0) : 0
              return (
                <Row
                  key={key}
                  collapsed={collapsed}
                  selected={
                    view.kind === "workspace" &&
                    view.machine === machine.id &&
                    view.surface === surface.id
                  }
                  busy={isBusy}
                  progress={progress[key]}
                  progressKey={progressJob[key]}
                  meta={isBusy ? stepCount(batch[key]) : undefined}
                  action={
                    isBusy && onCancel ? (
                      <CancelButton
                        label={`${surface.title}: laufenden Auftrag abbrechen`}
                        title="Laufenden Auftrag abbrechen"
                        onClick={() => onCancel(key)}
                      />
                    ) : undefined
                  }
                  onClick={() =>
                    onViewChange({
                      kind: "workspace",
                      machine: machine.id,
                      surface: surface.id,
                    })
                  }
                  start={
                    anzahl > 0 ? (
                      <ZahlSymbol anzahl={anzahl} />
                    ) : (
                      <IconTile
                        as={areaGlyph(glyphs[surface.id], surface.icon)}
                        gradient={surface.gradient}
                      />
                    )
                  }
                  title={surface.title}
                  ariaLabel={
                    `${surface.title} – ${machine.title}` +
                    (anzahl > 0
                      ? ` (${anzahl} ${anzahl === 1 ? "Auftrag" : "Aufträge"} offen)`
                      : "") +
                    stepLabel(batch[key], isBusy)
                  }
                />
              )
            })}
            {machine.id === "local" ? (
              <Row
                collapsed={collapsed}
                selected={view.kind === "vocals"}
                busy={!!vocals}
                progress={vocals?.progress}
                progressKey={vocals?.job}
                action={
                  vocals && onCancelVocals ? (
                    <CancelButton
                      label="Vocals: laufende Aufnahme abbrechen"
                      title="Laufende Aufnahme abbrechen"
                      onClick={onCancelVocals}
                    />
                  ) : undefined
                }
                onClick={() => onViewChange({ kind: "vocals" })}
                start={
                  <IconTile
                    as={areaGlyph(glyphs.vocals, AudioLines)}
                    gradient="purple"
                  />
                }
                title="Vocals"
                ariaLabel="Vocals – Text zu Sprache und Stimmen"
              />
            ) : null}
            {machine.id === "local" && MUSIK_SICHTBAR ? (
              <Row
                collapsed={collapsed}
                selected={view.kind === "music"}
                busy={!!music}
                progress={music?.progress}
                progressKey={music?.job}
                action={
                  music && onCancelMusic ? (
                    <CancelButton
                      label="Musik: laufenden Song abbrechen"
                      title="Laufenden Song abbrechen"
                      onClick={onCancelMusic}
                    />
                  ) : undefined
                }
                onClick={() => onViewChange({ kind: "music" })}
                start={<IconTile as={Music4} gradient="amber" outline />}
                title="Musik"
                ariaLabel="Musik – Songs mit Gesang und Songtexter"
              />
            ) : null}
            {machine.id === "local" ? (
              <Row
                collapsed={collapsed}
                selected={view.kind === "translation"}
                onClick={() => onViewChange({ kind: "translation" })}
                start={<IconTile as={Languages} gradient="green" />}
                title="Übersetzung"
                ariaLabel="Übersetzung – Prompts ins Englische"
              />
            ) : null}
            {machine.id === "local" ? (
              // Hendrik 19.11.2026: out of the workflows, under Übersetzung – one page with every own
              // model, how long it trained and how good it is
              <Row
                collapsed={collapsed}
                selected={view.kind === "training"}
                onClick={() => onViewChange({ kind: "training" })}
                start={<IconTile as={BrainCircuit} gradient="indigo" />}
                title="Eigene Modelle"
                ariaLabel="Eigene Modelle – Charaktere als LoRA trainieren"
              />
            ) : null}
            {machine.id === "local" ? (
              <Row
                collapsed={collapsed}
                selected={view.kind === "storage"}
                onClick={() => {
                  openSymbol(false)
                  onViewChange({ kind: "storage" })
                }}
                // grey, a setting rather than an area
                start={<IconTile as={Settings} />}
                title="Speichereinstellungen"
                ariaLabel="Speichereinstellungen – Namen und Speicherorte der Ergebnisse"
              />
            ) : null}
          </div>
        ))}

        {/* below the PC (Hendrik 19.11.2026: the PC stays the same size, workflows keep growing) –
            Hendrik's workflows (Fashion-Werkstatt, the professor's studios …) as their own area,
            announced like "Dieser PC" below – collapsed, a thin line keeps them apart from Home */}
        <div className="flex flex-col">
          {/* the grey arrow on the right folds the workflows in and out (Hendrik 03.12.2026) */}
          <KlappKopf
            titel="Workflows"
            offen={workflowsOffen}
            collapsed={collapsed}
            onToggle={() => setWorkflowsOffen(!workflowsOffen)}
            zuText="Einklappen – nur die angehefteten Abläufe bleiben stehen"
            aufText="Ausklappen – alle Abläufe, auch die archivierten, und das Plus für neue"
          />
          {workshop}
        </div>

        <div className="flex flex-col">
          <KlappKopf
            titel="Projekte"
            offen={projekteOffen}
            collapsed={collapsed}
            onToggle={() => setProjekteOffen(!projekteOffen)}
            zuText="Einklappen – nur die angehefteten Projekte bleiben stehen"
            aufText="Ausklappen – alle Projekte, auch die archivierten, und das Plus für neue"
          />
          {projektOrdnung.map((project) => (
            <Klappe
              key={project.id}
              offen={projektSichtbar(project)}
              animiert={bereit}
            >
              <Row
                collapsed={collapsed}
                selected={
                  view.kind === "project" && view.projectId === project.id
                }
                onClick={() =>
                  onViewChange({ kind: "project", projectId: project.id })
                }
                ariaLabel={
                  project.name +
                  (project.pinned ? " (angeheftet)" : "") +
                  (project.hidden ? " (archiviert)" : "")
                }
                start={
                  // archived: the archive box with the green „Freigeben“; no red pin any more
                  project.hidden ? (
                    <FreigebenSymbol
                      collapsed={collapsed}
                      title={project.name}
                      onFreigeben={
                        onHideProject
                          ? () => onHideProject(project.id, false)
                          : undefined
                      }
                    />
                  ) : (
                    <span className="flex size-6 items-center justify-center overflow-hidden rounded-md border border-white/10 bg-white/5 text-[11px] font-semibold text-muted-foreground">
                      {project.cover ? (
                        <img
                          src={project.cover}
                          alt=""
                          className="size-full object-cover"
                        />
                      ) : (
                        project.name.slice(0, 1).toUpperCase()
                      )}
                    </span>
                  )
                }
                title={project.name}
                meta={project.generationCount.toLocaleString("de-DE")}
                action={
                  <ProjectActions
                    projectName={project.name}
                    pinned={project.pinned}
                    hidden={project.hidden}
                    onPin={
                      onPinProject
                        ? (pinned) => onPinProject(project.id, pinned)
                        : undefined
                    }
                    onHide={
                      onHideProject
                        ? (hidden) => onHideProject(project.id, hidden)
                        : undefined
                    }
                    onDissolve={
                      onDissolveProject
                        ? () => onDissolveProject(project.id)
                        : undefined
                    }
                    onRename={(name) => onRenameProject(project.id, name)}
                    onDelete={() => onDeleteProject(project.id)}
                  />
                }
              />
            </Klappe>
          ))}
          <Klappe offen={projekteOffen} animiert={bereit}>
            {projects.length === 0 && !collapsed ? (
              <p className="px-1.5 py-1 text-xs text-muted-foreground">
                Noch keine Projekte.
              </p>
            ) : null}
            <div className="pt-0.5">
              <ProjectCreateModal
                onCreate={onCreateProject}
                trigger={
                  <AddEntryButton
                    collapsed={collapsed}
                    label="Neues Projekt"
                    title="Neues Projekt anlegen"
                  />
                }
              />
            </div>
          </Klappe>
        </div>
      </nav>

      <PcWechsler
        collapsed={collapsed}
        symbolSrc={appSymbolSrc(symbolVersion)}
        verbindung={link}
        onOpenStorage={() => {
          openSymbol(true)
          onViewChange({ kind: "storage" })
        }}
      />
    </aside>
  )
}
