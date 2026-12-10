/* eslint-disable @next/next/no-img-element */
"use client"

import { useEffect, useState } from "react"
import type { ReactElement, ReactNode } from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Share2,
  X,
} from "lucide-react"

import type { CardAction } from "@/components/studio/generation-card"
import { ReuseButton } from "@/components/studio/reuse-button"
import { LizenzFahne } from "@/components/studio/lizenz-fahne"
import { FadeScroll } from "@/components/studio/fade-scroll"
import { Button } from "@/components/ui/button"
import { loadResultInfo, showResultInFolder } from "@/generation/actions"
import { useDetailView } from "@/generation/stores/detail-view"
import { downloadMedia, nameOf } from "@/lib/studio/download-media"
import { watermarkFor } from "@/generation/stores/watermark"
import { cn } from "@/lib/utils"
import { isLocalFile } from "@/lib/studio/helfer"

/**
 * GenerationDetailModal — the full-screen lightbox every finished generation
 * opens through: the media as a blurred backdrop, the crisp media with its own
 * buttons right under it, and beside it the details as a dark drawer pulled out
 * of the prompt field. Folded in ("Details einklappen", remembered), the picture
 * takes the whole width and the prompt sits under it, right of its buttons.
 */
export interface GenerationDetail {
  src: string
  mediaType?: "image" | "video" | "code"
  poster?: string
  aspectRatio?: number
  prompt?: string
  model?: string
  /** what it was made for: "Bild erzeugen", "Hintergrund entfernen" … */
  purpose?: string
  createdAt?: number
  settings?: Record<string, unknown>
  /** Where the file is saved on disk (under ~/ki-studio/Ergebnisse). */
  location?: string
  /** Has a transparent background (a cut-out): shown on a checkerboard. */
  transparent?: boolean
  /** rote Fahne: „Nicht weitergeben/veröffentlichen – Lizenz: …“ (eingeschränktes Modell) */
  lizenz?: string
}

export interface GenerationDetailRow {
  id: string
  label: string
  value: ReactNode
}

export interface GenerationDetailModalProps {
  /** Opens it on click; leave out when `open` is controlled from outside. */
  trigger?: ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Arrow left / right: the picture before / after it in the feed. */
  onPrev?: () => void
  onNext?: () => void
  /** The Delete key (Entf): remove the picture shown. */
  onDelete?: () => void
  generation: GenerationDetail
  rows?: GenerationDetailRow[]
  /** Replaces the default footer (Download · Copy prompt · Share). */
  actions?: ReactNode
  /** The result's own buttons (folder, download, settings, delete) – the same as on its
      tile, in a bar right under the picture. */
  stageActions?: CardAction[]
}

// how far the details reach under the prompt field, where they fade away
const DRAWER_UNDER = 18

const MONTHS = [
  "JAN",
  "FEB",
  "MÄR",
  "APR",
  "MAI",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OKT",
  "NOV",
  "DEZ",
]

/** "4. NOV 2026, 17:14" – the month as a short word, no seconds. */
function germanDate(date: Date) {
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
  return `${date.getDate()}. ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${time}`
}

/** The bridge writes "2026-11-04 13:30:18"; anything else stays as it is. */
function fileDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value)
  if (!match) return value
  const [, y, m, d, h, min] = match.map(Number)
  return germanDate(new Date(y!, m! - 1, d!, h!, min!))
}

async function copyText(text: string) {
  await navigator.clipboard?.writeText(text)
}

type InfoRow = { label: string; wert: string }

function defaultRows(
  g: GenerationDetail,
  withSettings: boolean,
  duration: string | undefined
): GenerationDetailRow[] {
  const rows: GenerationDetailRow[] = []
  if (g.model) rows.push({ id: "model", label: "Modell", value: g.model })
  if (g.lizenz)
    rows.push({
      id: "lizenz",
      label: "Lizenz",
      value: <span className="text-red-400">{g.lizenz}</span>,
    })
  rows.push({
    id: "type",
    label: "Art",
    value:
      g.purpose ??
      (g.mediaType === "video"
        ? "Video erzeugen"
        : g.mediaType === "code"
          ? "Code schreiben"
          : "Bild erzeugen"),
  })
  if (duration) rows.push({ id: "duration", label: "Dauer", value: duration })
  if (g.createdAt)
    rows.push({
      id: "created",
      label: "Erstellt",
      value: germanDate(new Date(g.createdAt)),
    })
  // the file's own details (below) already list every setting
  for (const [key, value] of withSettings
    ? Object.entries(g.settings ?? {})
    : []) {
    if (value === undefined || value === null) continue
    rows.push({ id: key, label: key.replace(/_/g, " "), value: String(value) })
  }
  if (g.location)
    rows.push({
      id: "location",
      label: "Gespeichert in",
      value: (
        <span className="flex flex-col items-end gap-1.5">
          <span
            title={g.location}
            className="block text-right break-all whitespace-normal"
          >
            {g.location}
          </span>
          {isLocalFile(g.src) ? (
            <button data-nur-vor-ort
              type="button"
              onClick={() =>
                void showResultInFolder(g.src).catch(() => undefined)
              }
              className="flex items-center gap-1.5 rounded-full border border-white/15 px-2.5 py-1 text-xs text-foreground hover:bg-white/10"
            >
              <FolderOpen className="size-3.5" />
              Ordner öffnen
            </button>
          ) : null}
        </span>
      ),
    })
  return rows
}

export function GenerationDetailModal({
  trigger,
  generation,
  rows,
  actions,
  open: openProp,
  onOpenChange,
  onPrev,
  onNext,
  onDelete,
  stageActions,
}: GenerationDetailModalProps) {
  const [ownOpen, setOwnOpen] = useState(false)
  const open = openProp ?? ownOpen
  const [copied, setCopied] = useState<string | null>(null)
  const detailsOpen = useDetailView((state) => state.detailsOpen)
  const setDetailsOpen = useDetailView((state) => state.setDetailsOpen)
  // the file's details, for the picture they were read for (arrows switch the picture)
  const [loaded, setLoaded] = useState<{ src: string; rows: InfoRow[] } | null>(
    null
  )
  const info = loaded?.src === generation.src ? loaded.rows : null
  const loadedSrc = loaded?.src
  useEffect(() => {
    // read the file's details for the picture shown
    if (!open || loadedSrc === generation.src || !isLocalFile(generation.src))
      return
    let stale = false
    const src = generation.src
    loadResultInfo(src)
      .then((value) => {
        if (!stale)
          setLoaded({
            src,
            rows: ((value as { zeilen?: InfoRow[] })?.zeilen ??
              []) as InfoRow[],
          })
      })
      .catch(() => {
        if (!stale) setLoaded({ src, rows: [] })
      })
    return () => {
      stale = true
    }
  }, [open, generation.src, loadedSrc])
  const isVideo = generation.mediaType === "video"
  const isCode = generation.mediaType === "code"
  const backdrop = isCode
    ? undefined
    : isVideo
      ? generation.poster
      : generation.src
  // the duration goes up to the generation's own rows, the seed to the top of the file's
  const duration = info?.find((row) => row.label === "Dauer")?.wert
  const seed = info?.find((row) => row.label === "Seed")
  // „Lizenz“ steht schon oben (rote Fahne), wenn das Studio sie kennt
  const fileRows = (info ?? []).filter(
    (row) =>
      row.label !== "Dauer" &&
      row.label !== "Seed" &&
      !(row.label === "Lizenz" && generation.lizenz)
  )
  const detailRows = rows ?? defaultRows(generation, !info?.length, duration)
  const openTab = () => window.open(generation.src, "_blank", "noopener")
  const flash = (what: string) => {
    setCopied(what)
    window.setTimeout(() => setCopied(null), 1200)
  }
  // with "Settings übernehmen" at hand the prompt button does the same: prompt and settings
  // into the dock, and the picture closes; the prompt goes to the clipboard as well
  const reuse = stageActions?.find((action) => action.id === "reuse")
  const copyPrompt = () => {
    if (!generation.prompt) return
    const copying = copyText(generation.prompt).catch(() => undefined)
    if (reuse) {
      reuse.onSelect?.()
      return
    }
    void copying.then(() => flash("prompt"))
  }
  const share = () => {
    const url = new URL(generation.src, window.location.href).href
    if (navigator.share)
      void navigator
        .share({ text: generation.prompt, url })
        .catch(() => undefined)
    else void copyText(url)
  }
  const changeOpen = (next: boolean) => {
    setOwnOpen(next)
    onOpenChange?.(next)
  }
  const withBar = !!stageActions?.length
  // folded in, only with the result's own buttons (the feed); elsewhere the details stay
  const folded = withBar && !detailsOpen
  // the picture leaves room above for its title and below for its buttons (and, folded,
  // the prompt beside them) – so they dock right at its edges
  const mediaHeight = folded
    ? "max-h-[calc(100dvh-16rem)]"
    : "max-h-[calc(100dvh-11rem)]"

  const closeButton = (
    <DialogPrimitive.Close
      aria-label="Schließen"
      title="Schließen (Esc)"
      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-400 transition-colors hover:bg-red-500 hover:text-black focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <X className="size-6" strokeWidth={2.5} />
    </DialogPrimitive.Close>
  )
  const copyButton = (
    <button
      type="button"
      onClick={copyPrompt}
      title={
        reuse
          ? "Prompt und Einstellungen übernehmen"
          : copied === "prompt"
            ? "Prompt kopiert"
            : "Prompt kopieren"
      }
      aria-label="Prompt kopieren"
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/10",
        copied === "prompt"
          ? "text-primary"
          : "text-muted-foreground hover:text-foreground"
      )}
    >
      {copied === "prompt" ? (
        <Check className="size-4" />
      ) : (
        <Copy className="size-4" />
      )}
    </button>
  )

  return (
    <DialogPrimitive.Root open={open} onOpenChange={changeOpen}>
      {trigger ? <DialogPrimitive.Trigger render={trigger} /> : null}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/80 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup
          className="fixed inset-0 z-50 flex flex-col duration-150 outline-none md:flex-row data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
          onKeyDown={(event) => {
            // ← / → to the neighbouring picture – not while typing or scrubbing a video
            const target = event.target as HTMLElement
            if (target.closest("input, textarea, video, [contenteditable]"))
              return
            if (event.key === "ArrowLeft" && onPrev) {
              event.preventDefault()
              onPrev()
            } else if (event.key === "ArrowRight" && onNext) {
              event.preventDefault()
              onNext()
            } else if (event.key === "Backspace") {
              // Hendrik 08.12.2026: the key above Enter goes back – out of the big view
              event.preventDefault()
              changeOpen(false)
            } else if (event.key === "Delete" && onDelete) {
              event.preventDefault()
              onDelete()
            }
          }}
        >
          <DialogPrimitive.Title className="sr-only">
            Generation
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            {generation.prompt ?? "Erzeugtes Ergebnis"}
          </DialogPrimitive.Description>
          {backdrop ? (
            <img
              aria-hidden
              src={backdrop}
              alt=""
              className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-40 blur-3xl"
            />
          ) : null}

          {/* above the picture in its middle "Generation" and the quick way out; the picture;
              its buttons docked right under it – folded, the prompt beside them */}
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-3 p-4 md:p-6">
            <div className="flex shrink-0 items-center gap-3">
              {generation.lizenz ? (
                <LizenzFahne text={generation.lizenz} />
              ) : null}
              <span className="text-base font-bold">Generation</span>
              {closeButton}
            </div>
            <div
              className={cn(
                "flex min-h-0 w-full items-center justify-center",
                isCode && "flex-1"
              )}
            >
              {isCode ? (
                <iframe
                  src={generation.src}
                  title={generation.prompt ?? "Erzeugte Seite"}
                  sandbox="allow-scripts allow-modals allow-pointer-lock allow-downloads"
                  className="size-full rounded-xl border-0 bg-white shadow-2xl"
                />
              ) : isVideo ? (
                <video
                  src={generation.src}
                  poster={generation.poster}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className={cn(
                    "max-w-full rounded-xl shadow-2xl",
                    mediaHeight
                  )}
                />
              ) : (
                <img
                  src={generation.src}
                  alt={generation.prompt ?? ""}
                  className={cn(
                    "max-w-full rounded-xl object-contain shadow-2xl",
                    mediaHeight,
                    generation.transparent && "q-checker"
                  )}
                />
              )}
            </div>
            {withBar ? (
              <div
                className={cn(
                  "grid w-full shrink-0 items-center gap-4",
                  folded
                    ? "max-w-5xl grid-cols-[1fr_auto_1fr]"
                    : "grid-cols-1 justify-items-center"
                )}
              >
                <span className={cn("flex", folded && "justify-end")}>
                  <ActionBar
                    actions={stageActions!}
                    // a download action of its own (3D: the model, not the turn shown) wins
                    onDownload={
                      stageActions!.find((action) => action.id === "download")
                        ?.onSelect ??
                      (() =>
                        void downloadMedia(
                          generation.src,
                          nameOf(generation.location),
                          watermarkFor(generation.mediaType, generation.model)
                        ))
                    }
                    onOpenTab={isCode ? openTab : undefined}
                  />
                </span>
                {folded ? (
                  <>
                    <span aria-hidden className="h-12 w-px bg-white/20" />
                    {/* folded: just the prompt, with the way back to the details */}
                    <div className="flex max-w-md min-w-0 animate-in items-start gap-2 rounded-[22px] bg-[#151515]/90 p-1.5 duration-300 fade-in-0 slide-in-from-right-6">
                      <p className="line-clamp-3 min-w-0 flex-1 rounded-2xl bg-white/[0.06] px-3 py-2 text-sm leading-6 select-text">
                        {generation.prompt || (
                          <span className="text-muted-foreground">
                            Ohne Prompt
                          </span>
                        )}
                      </p>
                      <span className="flex flex-col gap-1">
                        {generation.prompt ? copyButton : null}
                        <button
                          type="button"
                          onClick={() => setDetailsOpen(true)}
                          title="Details ausklappen"
                          aria-label="Details ausklappen"
                          className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-white/10 hover:text-foreground"
                        >
                          <ChevronUp className="size-4" />
                        </button>
                      </span>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* the side: no frame of its own – all its room for the details, a dark drawer
              pulled out of the prompt field below */}
          <aside
            className={cn(
              "relative flex min-h-0 shrink-0 overflow-hidden transition-[width,opacity] duration-300 ease-out",
              folded
                ? "pointer-events-none w-0 opacity-0"
                : "w-full opacity-100 md:w-[440px]"
            )}
          >
            <div className="flex min-h-0 w-full shrink-0 flex-col gap-3 p-4 md:w-[440px] md:py-6 md:pr-6 md:pl-0">
              <div className="flex min-h-0 flex-1 flex-col">
                <FadeScroll
                  thin
                  behind={generation.prompt ? DRAWER_UNDER : 0}
                  className={cn(
                    "min-h-0 flex-1 overflow-hidden bg-[#0e0f11]/85",
                    generation.prompt ? "rounded-t-[22px]" : "rounded-[22px]"
                  )}
                  style={
                    generation.prompt
                      ? { marginBottom: -DRAWER_UNDER }
                      : undefined
                  }
                >
                  <div className="flex flex-col gap-4 p-4 pr-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                        Generationsdetails:
                      </span>
                      {/* folds down: everything goes under the picture, only the prompt stays */}
                      {withBar ? (
                        <button
                          type="button"
                          onClick={() => setDetailsOpen(false)}
                          title="Details einklappen – nur der Prompt unter dem Bild"
                          aria-label="Details einklappen"
                          className="mr-2 flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-white/10 hover:text-foreground"
                        >
                          <ChevronDown className="size-5" />
                        </button>
                      ) : null}
                    </span>
                    {detailRows.length > 0 ? (
                      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                        {detailRows.map((row) => (
                          <div key={row.id} className="contents">
                            <dt className="text-muted-foreground">
                              {row.label}
                            </dt>
                            <dd className="min-w-0 truncate text-right tabular-nums">
                              {row.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                    {info?.length ? (
                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                          Details aus der Datei
                        </span>
                        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                          {seed ? (
                            <div className="contents">
                              <dt className="text-muted-foreground">Seed</dt>
                              <dd className="flex items-center justify-end gap-1.5 tabular-nums">
                                {seed.wert}
                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyText(seed.wert)
                                      .then(() => flash("seed"))
                                      .catch(() => undefined)
                                  }
                                  title={
                                    copied === "seed"
                                      ? "Seed kopiert"
                                      : "Seed kopieren"
                                  }
                                  aria-label="Seed kopieren"
                                  className={cn(
                                    "flex size-6 items-center justify-center rounded-full hover:bg-white/10",
                                    copied === "seed"
                                      ? "text-primary"
                                      : "text-muted-foreground hover:text-foreground"
                                  )}
                                >
                                  {copied === "seed" ? (
                                    <Check className="size-3.5" />
                                  ) : (
                                    <Copy className="size-3.5" />
                                  )}
                                </button>
                              </dd>
                            </div>
                          ) : null}
                          {fileRows.map((row) => (
                            <div key={row.label} className="contents">
                              <dt className="text-muted-foreground">
                                {row.label}
                              </dt>
                              <dd className="text-right break-words whitespace-normal tabular-nums">
                                {row.label === "Erstellt"
                                  ? fileDate(row.wert)
                                  : row.wert}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ) : null}
                  </div>
                </FadeScroll>
                {generation.prompt ? (
                  // like the prompt box: a light field in a dark frame
                  <div className="relative z-10 flex flex-col gap-2 rounded-[22px] bg-[#151515] p-1.5 pt-3 shadow-[0_-10px_18px_-10px_rgba(0,0,0,0.85)]">
                    <span className="flex items-center justify-between gap-2 px-2.5">
                      <span className="text-base font-bold">Prompt</span>
                      {copyButton}
                    </span>
                    <p className="max-h-56 min-h-[calc(3lh+1rem)] overflow-y-auto rounded-2xl bg-white/[0.06] px-3 py-2 text-sm leading-6 select-text">
                      {generation.prompt}
                    </p>
                  </div>
                ) : null}
              </div>
              {actions || !withBar ? (
                <div className="flex items-center gap-2">
                  {actions ?? (
                    <>
                      <Button
                        className="flex-1"
                        onClick={() =>
                          void downloadMedia(
                            generation.src,
                            nameOf(generation.location),
                            watermarkFor(generation.mediaType, generation.model)
                          )
                        }
                      >
                        <Download /> Herunterladen
                      </Button>
                      {isCode ? (
                        <Button
                          variant="outline"
                          size="icon"
                          aria-label="In neuem Tab öffnen"
                          onClick={openTab}
                        >
                          <ExternalLink />
                        </Button>
                      ) : null}
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label="Teilen"
                        onClick={share}
                      >
                        <Share2 />
                      </Button>
                    </>
                  )}
                </div>
              ) : null}
            </div>
          </aside>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/** Right under the picture: what to do with the result, a line, the big green download. */
function ActionBar({
  actions,
  onDownload,
  onOpenTab,
}: {
  actions: CardAction[]
  onDownload: () => void
  onOpenTab?: () => void
}) {
  return (
    <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/50 p-1.5 backdrop-blur-md">
      {actions
        .filter((action) => action.id !== "download")
        .map((action) =>
          action.id === "reuse" ? (
            <ReuseButton
              key={action.id}
              label={action.label}
              className="flex size-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              iconClass="size-5"
              onClick={() => action.onSelect?.()}
            />
          ) : (
          <StageButton
            key={action.id}
            label={action.label}
            danger={action.danger}
            onClick={() => action.onSelect?.()}
          >
            <action.icon className="size-5" />
          </StageButton>
          )
        )}
      <span aria-hidden className="mx-1 h-6 w-px bg-white/20" />
      <button
        type="button"
        onClick={onDownload}
        className="flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-black transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <Download className="size-5" />
        Herunterladen
      </button>
      {onOpenTab ? (
        <StageButton label="In neuem Tab öffnen" onClick={onOpenTab}>
          <ExternalLink className="size-5" />
        </StageButton>
      ) : null}
    </div>
  )
}

/** One round button in the bar under the picture; delete is red. */
function StageButton({
  label,
  danger = false,
  onClick,
  children,
}: {
  label: string
  danger?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex size-10 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        danger
          ? "text-red-400 hover:bg-red-500 hover:text-black"
          : "text-white hover:bg-white/15"
      )}
    >
      {children}
    </button>
  )
}
