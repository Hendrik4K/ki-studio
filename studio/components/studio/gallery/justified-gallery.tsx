"use client"

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { ReactNode } from "react"
import {
  Download,
  FolderOpen,
  Loader2,
  SquareCheckBig,
  Trash2,
  X,
} from "lucide-react"

import {
  ScreenEmptyState,
  type ScreenEmptyStateContent,
} from "@/components/studio/screen-empty-state"

import { GenerationDetailModal } from "@/components/studio/generation-detail"
import { showResultInFolder } from "@/generation/actions"
import { downloadMedia, nameOf } from "@/lib/studio/download-media"
import { watermarkFor } from "@/generation/stores/watermark"
import { cn } from "@/lib/utils"

import { MarchingBorder } from "../marching-border"
import { DensityControl } from "./density-control"
import { detailOf, GalleryTile, tileActions } from "./gallery-tile"
import type { GalleryItem, LoadTier } from "./gallery-types"
import { useJustifiedGallery } from "./use-justified-gallery"
import { useReducedMotion } from "./use-reduced-motion"
import { useVorschauWelle, type WellenPhase } from "./use-vorschau-welle"
import {
  VORSCHAU_KACHEL_MS,
  VORSCHAU_WELLE_MS,
} from "@/lib/studio/modell-vorschau"

/**
 * JustifiedGallery — the virtualized justified-masonry feed. The engine owns
 * layout + windowing math; this renders only the visible rows as absolutely
 * positioned tiles over a fixed-height sizer.
 */
export interface JustifiedGalleryProps {
  items: GalleryItem[]
  title?: ReactNode
  grouped?: boolean
  hasMore?: boolean
  loadingMore?: boolean
  onLoadMore?: () => void | Promise<unknown>
  emptyState: ScreenEmptyStateContent
  onDelete?: (item: GalleryItem) => void
  /** Room at the end of the scroll area, e.g. for a dock floating over the feed: the
      tiles run on behind it, and the last row can still be scrolled clear of it. */
  bottomInset?: number
  /** Content at the top of the scroll area that scrolls away with the tiles (a tool's
      drop fields and how-to); the tiles follow right below it. With it, an empty feed
      shows nothing more instead of the big empty screen. */
  lead?: ReactNode
  /** Picking instead of viewing (Bild bearbeiten): a click selects a tile (green frame), and the
      first tile of the feed is `leading` – a free square to add a picture of one's own. */
  pick?: {
    selected?: string
    onPick: (item: GalleryItem) => void
    leading: ReactNode
  }
  /** Laid over the visible feed (not the title row), e.g. the edit window. */
  overlay?: ReactNode
  /** Stops a generation that is still running or waiting. */
  onCancel?: (item: GalleryItem) => void
  /** "Settings übernehmen" on a result: its model, prompt and settings back into the dock */
  onReuse?: (item: GalleryItem) => void
  /** what the feed belongs to (the tool or model): when it changes, picking several ends */
  scope?: string
  /** goes up each time the tab one is on is clicked again: back to the top */
  toTop?: number
  /** a switch beside picking several: only what this tab generated, not the tools' results */
  onlyMade?: {
    on: boolean
    onToggle: () => void
    /** "Nur erzeugte Bilder", "Nur erzeugte Videos", "Nur Webseiten" … */
    label: string
    /** what it shows now, and what a click changes */
    title: string
  }
  /** weitere Schalter links von „Nur erzeugte …“, z. B. „Wasserzeichen“ und bei Vivix „In Euro“ */
  schalter?: KopfSchalterProps[]
  /** Modell-Vorschau aus dem Modell-Menü (`lib/studio/modell-vorschau.ts`): solange gesetzt, laufen
      die Kacheln Zeile für Zeile grau und zeigen dann `items` unter der Überschrift `titel`.
      `key` wechselt bei jedem neuen Zeigen, dann beginnt die Welle von vorn. */
  vorschau?: { key: string; titel: ReactNode; items: GalleryItem[] } | null
  /** rechts neben der Überschrift, z. B. „Alle / Bilder / Videos“ und die Modelle (Alle Generationen) */
  filter?: ReactNode
}

type KopfSchalterProps = {
  on: boolean
  onToggle: () => void
  label: string
  /** what it shows now, and what a click changes */
  title: string
  /** right beside the switch, e.g. „30 € = 27.550 Credits“ next to „In Euro“ */
  extra?: ReactNode
}

/** A switch in the row above the feed („Nur erzeugte Bilder“, „Wasserzeichen“ …). */
function KopfSchalter({
  on,
  onToggle,
  label,
  title,
}: Omit<KopfSchalterProps, "extra">) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
      title={title}
      className={cn(
        "flex h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors",
        on
          ? "border-primary/60 bg-primary/10 text-primary"
          : "border-white/10 text-q-text-secondary hover:text-foreground"
      )}
    >
      <span
        className={cn(
          "relative h-4 w-7 rounded-full transition-colors",
          on ? "bg-primary" : "bg-white/15"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-3 rounded-full bg-white shadow transition-transform",
            on && "translate-x-3"
          )}
        />
      </span>
      {label}
    </button>
  )
}

/** The file of a result: the video itself, not its poster. */
function fileOf(item: GalleryItem) {
  return item.kind === "video" ? (item.videoSrc ?? item.src) : item.src
}

/** The folder a result lies in, from its saved path ("~/ki-studio/Ergebnisse/KI-Bilder/…"). */
function folderOf(item: GalleryItem) {
  return item.location
    ? item.location.slice(0, item.location.lastIndexOf("/"))
    : null
}

/** Stand-in for the `leading` square of picking mode: square, always first. */
const LEADING_ID = "__auswahl__"
const LEADING_ITEM: GalleryItem = {
  id: LEADING_ID,
  runId: LEADING_ID,
  createdAt: Number.MAX_SAFE_INTEGER,
  kind: "image",
  status: "ready",
  src: "",
  width: 1,
  height: 1,
  prompt: "",
  alt: "",
  modelLabel: "",
  settings: {},
  groupId: LEADING_ID,
  groupLabel: "",
}

export function JustifiedGallery({
  items: eigene,
  title: eigenerTitel = "Deine Generationen",
  grouped = false,
  hasMore,
  loadingMore,
  onLoadMore,
  emptyState,
  onDelete,
  bottomInset = 0,
  lead,
  pick,
  overlay,
  onCancel,
  onReuse,
  scope,
  toTop,
  onlyMade,
  schalter,
  vorschau,
  filter,
}: JustifiedGalleryProps) {
  const reducedMotion = useReducedMotion()
  // Modell-Vorschau: ab „auf“ stehen die Bilder des Modells in der Galerie
  const welle = useVorschauWelle(vorschau?.key ?? null, reducedMotion)
  const vorschauSteht = vorschau != null && (welle === "auf" || welle === "zeigen")
  const items = vorschauSteht ? vorschau.items : eigene
  const title = vorschauSteht ? vorschau.titel : eigenerTitel
  const leadRef = useRef<HTMLDivElement>(null)
  const [leadHeight, setLeadHeight] = useState(0)
  const hasLead = lead != null
  useLayoutEffect(() => {
    const node = leadRef.current
    if (!node) {
      setLeadHeight(0)
      return
    }
    const observer = new ResizeObserver(() => setLeadHeight(node.offsetHeight))
    observer.observe(node)
    setLeadHeight(node.offsetHeight)
    return () => observer.disconnect()
  }, [hasLead])
  const hasLeading = pick != null
  const shown = useMemo(
    () => (hasLeading ? [LEADING_ITEM, ...items] : items),
    [hasLeading, items]
  )
  const { viewportRef, ...gallery } = useJustifiedGallery(shown, grouped, {
    hasMore,
    loadingMore,
    onLoadMore,
    topOffset: leadHeight,
  })
  const viewBottom = gallery.scrollTop + gallery.viewportHeight

  // Die Vorschau beginnt oben; danach geht es dorthin zurück, wo man vorher war.
  const vorschauVorher = useRef<{ phase: WellenPhase; scroll: number }>({
    phase: "aus",
    scroll: 0,
  })
  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const vorher = vorschauVorher.current
    const stand = (phase: WellenPhase) => phase === "auf" || phase === "zeigen"
    if (viewport) {
      if (vorher.phase === "aus" && welle !== "aus")
        vorher.scroll = viewport.scrollTop
      if (stand(welle) && !stand(vorher.phase)) viewport.scrollTop = 0
      if (welle === "aus" && vorher.phase !== "aus")
        viewport.scrollTop = vorher.scroll
    }
    vorher.phase = welle
  }, [welle, viewportRef])
  // Reihenfolge der Welle: die sichtbaren Kacheln Zeile für Zeile, jeweils von links nach rechts
  const welleLaeuft = welle === "grau" || welle === "auf"
  const wellenPlatz = new Map<string, number>()
  if (welleLaeuft)
    for (const row of gallery.visibleRows)
      if (
        row.type !== "header" &&
        row.y < viewBottom &&
        row.y + row.height > gallery.scrollTop
      )
        for (const rect of row.tiles ?? [])
          wellenPlatz.set(rect.item.id, wellenPlatz.size)
  const wellenSchritt = VORSCHAU_WELLE_MS / Math.max(1, wellenPlatz.size)

  // One detail view for the whole feed: ← / → step through the finished pictures in feed order.
  const [openId, setOpenId] = useState<string | null>(null)
  const ready = useMemo(
    () => items.filter((item) => item.status === "ready"),
    [items]
  )
  // Entf on the picture under the mouse (or with keyboard focus) deletes it – never while
  // typing, and in the detail view that one handles the key itself.
  useEffect(() => {
    if (!onDelete) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Delete" || openId) return
      const active = document.activeElement as HTMLElement | null
      if (active?.closest("input, textarea, select, [contenteditable]")) return
      const root = viewportRef.current
      const tile = (root?.querySelector(".studio-tile:hover") ??
        (active && root?.contains(active)
          ? active.closest(".studio-tile")
          : null)) as HTMLElement | null
      const item = items.find((entry) => entry.id === tile?.dataset.itemId)
      if (!item || item.status === "generating") return
      event.preventDefault()
      onDelete(item)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [items, onDelete, openId, viewportRef])
  const openIndex = ready.findIndex((item) => item.id === openId)
  const current = openIndex >= 0 ? ready[openIndex] : undefined

  // the open picture deleted: the next one takes its place (or the one before, at the end)
  const deleteOpen = () => {
    if (!onDelete || !current) return
    const next = ready[openIndex + 1] ?? ready[openIndex - 1] ?? null
    onDelete(current)
    setOpenId(next && next.runId !== current.runId ? next.id : null)
  }

  // Mehrfachauswahl (right of the size slider): clicks pick results instead of opening them,
  // then delete them together – or show them in their folder when they all share one
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const chosen = ready.filter((item) => selected.has(item.id))
  const stopSelecting = () => {
    setSelecting(false)
    setSelected(new Set())
    setConfirmDelete(false)
  }
  useEffect(() => {
    if (!selecting) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") stopSelecting()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [selecting])
  // another tool or area – or the tab one is on, clicked again: back to the top, smoothly
  // but quickly. Once the new tiles are laid out; if the re-layout stopped the smooth
  // scroll halfway, it is finished off.
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        viewport.scrollTo({ top: 0, behavior: "smooth" })
      )
    })
    const again = window.setTimeout(() => {
      if (viewport.scrollTop > 0)
        viewport.scrollTo({ top: 0, behavior: "smooth" })
    }, 500)
    const last = window.setTimeout(() => {
      if (viewport.scrollTop > 0) viewport.scrollTo({ top: 0 })
    }, 1100)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(again)
      window.clearTimeout(last)
    }
  }, [scope, toTop, viewportRef])
  // another tool or area: a picking started here does not carry over – it simply ends
  const [pickedScope, setPickedScope] = useState(scope)
  if (pickedScope !== scope) {
    setPickedScope(scope)
    setSelecting(false)
    setSelected(new Set())
    setConfirmDelete(false)
  }
  useEffect(() => {
    if (!confirmDelete) return
    const timer = window.setTimeout(() => setConfirmDelete(false), 3000)
    return () => window.clearTimeout(timer)
  }, [confirmDelete])
  const toggle = (item: GalleryItem) => {
    if (item.status !== "ready") return
    setConfirmDelete(false)
    setSelected((old) => {
      const next = new Set(old)
      if (next.has(item.id)) next.delete(item.id)
      else next.add(item.id)
      return next
    })
  }
  const folders = new Set(chosen.map(folderOf))
  const oneFolder =
    chosen.length > 0 && folders.size === 1 && !folders.has(null)
  // one after another, so the browser takes every file
  const downloadChosen = async () => {
    for (const item of chosen)
      await downloadMedia(
        fileOf(item),
        nameOf(item.location),
        watermarkFor(item.kind, item.modelLabel)
      )
  }
  const deleteChosen = () => {
    if (!onDelete) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    // one call per run: deleting a run takes all of its pictures with it
    const runs = new Map(chosen.map((item) => [item.runId, item]))
    runs.forEach((item) => onDelete(item))
    stopSelecting()
  }

  const header = (
    <header className="flex shrink-0 items-center justify-between gap-4 px-0.5">
      <div className="flex min-w-0 items-center gap-2">
        {title != null ? (
          <h1 className="text-q-headline-sm-semi-bold whitespace-nowrap">
            {title}
          </h1>
        ) : null}
        {filter}
        {gallery.loadingMore ? (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" /> Lädt …
          </span>
        ) : null}
      </div>
      {/* left to right: picking several (a large green tick, or the picking bar), what to show,
          tile size, grid */}
      <div className="flex shrink-0 items-center gap-3">
        {selecting ? (
          // a green, moving dashed frame: picking is on; the green X ends it
          <div className="relative flex items-center gap-1 rounded-full py-1 pr-1 pl-3.5 text-xs">
            <MarchingBorder active radius={18} />
            {/* green: picking is what happens right now */}
            <span className="mr-1.5 font-medium text-primary tabular-nums">
              {chosen.length
                ? `${chosen.length} ausgewählt`
                : "Bilder anklicken zum Auswählen"}
            </span>
            {chosen.length ? (
              <>
                <button data-nur-vor-ort
                  type="button"
                  disabled={!oneFolder}
                  onClick={() =>
                    void showResultInFolder(fileOf(chosen[0]!)).catch(
                      () => undefined
                    )
                  }
                  title={
                    oneFolder
                      ? "Im Ordner zeigen"
                      : "Geht nur, wenn alle im selben Ordner liegen"
                  }
                  aria-label="Im Ordner zeigen"
                  className="flex size-7 items-center justify-center rounded-full text-primary hover:bg-primary/15 disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <FolderOpen className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void downloadChosen()}
                  title="Ausgewählte herunterladen"
                  aria-label="Ausgewählte herunterladen"
                  className="flex size-7 items-center justify-center rounded-full text-primary hover:bg-primary/15"
                >
                  <Download className="size-4" />
                </button>
              </>
            ) : null}
            {chosen.length && onDelete ? (
              <button
                type="button"
                onClick={deleteChosen}
                title="Ausgewählte löschen"
                className={cn(
                  "flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium transition-colors",
                  confirmDelete
                    ? "bg-red-500 text-black"
                    : "text-red-400 hover:bg-red-500 hover:text-black"
                )}
              >
                <Trash2 className="size-4" />
                {confirmDelete
                  ? `Wirklich ${chosen.length} löschen?`
                  : "Löschen"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={stopSelecting}
              title="Auswahl beenden (Esc)"
              aria-label="Auswahl beenden"
              // red: this ends the picking
              className="flex size-7 items-center justify-center rounded-full text-red-400 hover:bg-red-500 hover:text-black"
            >
              <X className="size-4" strokeWidth={2.5} />
            </button>
          </div>
        ) : pick == null && ready.length > 0 ? (
          <button
            type="button"
            onClick={() => setSelecting(true)}
            title="Mehrere auswählen – zum Löschen, Herunterladen oder Öffnen im Ordner"
            aria-label="Mehrere auswählen"
            // green by default; on hover the green pulses gently
            className="flex size-9 items-center justify-center rounded-lg text-primary transition-colors hover:animate-pulse hover:bg-primary/10 motion-reduce:hover:animate-none"
          >
            <SquareCheckBig className="size-6" strokeWidth={1.75} />
          </button>
        ) : null}
        {[...(schalter ?? []), ...(onlyMade ? [onlyMade] : [])].map(
          ({ extra, ...eins }: KopfSchalterProps) => (
            <Fragment key={eins.label}>
              <KopfSchalter {...eins} />
              {extra}
            </Fragment>
          )
        )}
        <DensityControl value={gallery.density} onChange={gallery.setDensity} />
      </div>
    </header>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {header}

      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* the scrollbar's room is always kept: otherwise, with the tiles just as tall as the window,
            the bar came and went, every time the width changed and the rows were packed anew – the
            page flickered and could stay with rows packed for the wider width, under the bar */}
        <div
          ref={viewportRef}
          className="relative min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto [overscroll-behavior:contain]"
        >
          {hasLead ? <div ref={leadRef}>{lead}</div> : null}
          {gallery.itemCount === 0 && hasLead ? (
            // the lead already says what to do; the tiles simply start below it later
            <div style={{ height: bottomInset }} />
          ) : gallery.itemCount === 0 ? (
            <div className="h-full" style={{ paddingBottom: bottomInset }}>
              <ScreenEmptyState className="h-full" {...emptyState} />
            </div>
          ) : (
            <div
              className="relative w-full"
              style={{ height: gallery.layout.totalHeight + bottomInset }}
            >
              {gallery.visibleRows.map((row) => {
                if (row.type === "header") {
                  return (
                    <div
                      key={row.key}
                      className="absolute inset-x-0 flex items-end px-0.5 pb-2"
                      style={{ top: row.y, height: row.height }}
                    >
                      <h3 className="text-xs font-medium text-muted-foreground">
                        {row.label}
                      </h3>
                    </div>
                  )
                }
                const visible =
                  row.y < viewBottom && row.y + row.height > gallery.scrollTop
                const tier: LoadTier = visible ? "full" : "near"
                return row.tiles!.map((rect) =>
                  rect.item.id === LEADING_ID ? (
                    <div
                      key={LEADING_ID}
                      className="studio-tile bg-transparent"
                      style={{
                        left: rect.x,
                        top: row.y,
                        width: rect.width,
                        height: rect.height,
                      }}
                    >
                      {pick?.leading}
                    </div>
                  ) : (
                    <GalleryTile
                      key={rect.item.id}
                      item={rect.item}
                      rect={rect}
                      top={row.y}
                      tier={tier}
                      reducedMotion={reducedMotion}
                      onDelete={onDelete}
                      onCancel={onCancel}
                      onReuse={onReuse}
                      onOpen={
                        pick || selecting
                          ? undefined
                          : (item) => setOpenId(item.id)
                      }
                      picked={
                        selecting
                          ? selected.has(rect.item.id)
                          : pick != null && pick.selected === rect.item.src
                      }
                      onPick={selecting ? toggle : pick?.onPick}
                      quiet={selecting}
                    />
                  )
                )
              })}
              {welleLaeuft
                ? gallery.visibleRows.flatMap((row) =>
                    row.type === "header"
                      ? []
                      : (row.tiles ?? []).map((rect) => {
                          const platz = wellenPlatz.get(rect.item.id)
                          if (platz == null) return null
                          return (
                            // „grau“: die Decke blendet ein; „auf“: dieselbe Animation rückwärts
                            <span
                              key={`${welle}-${rect.item.id}`}
                              aria-hidden
                              className="vorschau-welle"
                              style={{
                                left: rect.x,
                                top: row.y,
                                width: rect.width,
                                height: rect.height,
                                animationDuration: `${VORSCHAU_KACHEL_MS}ms`,
                                animationDelay: `${Math.round(platz * wellenSchritt)}ms`,
                                animationDirection:
                                  welle === "auf" ? "reverse" : "normal",
                              }}
                            />
                          )
                        })
                  )
                : null}
            </div>
          )}
        </div>
        {overlay}
        {current ? (
          <GenerationDetailModal
            generation={detailOf(current)}
            stageActions={tileActions(current, {
              onReuse: onReuse
                ? (item) => {
                    onReuse(item)
                    setOpenId(null)
                  }
                : undefined,
              onDelete: onDelete ? () => deleteOpen() : undefined,
            })}
            open
            onOpenChange={(open) => {
              if (!open) setOpenId(null)
            }}
            onPrev={
              openIndex > 0
                ? () => setOpenId(ready[openIndex - 1]!.id)
                : undefined
            }
            onNext={
              openIndex < ready.length - 1
                ? () => setOpenId(ready[openIndex + 1]!.id)
                : undefined
            }
            onDelete={onDelete ? deleteOpen : undefined}
          />
        ) : null}
      </div>
    </div>
  )
}
