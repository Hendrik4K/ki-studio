/* eslint-disable @next/next/no-img-element */
"use client"

import { istFernansicht } from "@/lib/studio/use-fernansicht"
import type {
  CSSProperties,
  FocusEventHandler,
  MouseEvent,
  MouseEventHandler,
  ReactNode,
} from "react"
import { Copy, EllipsisVertical, Loader2, type LucideIcon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { watermarkFor } from "@/generation/stores/watermark"
import { downloadMedia } from "@/lib/studio/download-media"
import { cn } from "@/lib/utils"

import { ReuseButton } from "./reuse-button"
import {
  GenerationDetailModal,
  type GenerationDetail,
} from "./generation-detail"

/**
 * GenerationCard / GenerationTile / CardActions — the one way to render a
 * single generation anywhere (feed tile, wizard result, hero result).
 *
 *   • `generating` → the pulsing placeholder with a status pill.
 *   • `failed`     → a stable neutral tile so terminal jobs never vanish.
 *   • `ready`      → the asset, a full-bleed open trigger for the shared
 *                    `GenerationDetailModal`, and the hover action rail
 *                    (≤3 controls; extras collapse into a ⋯ menu).
 */

export type GenerationCardState = "ready" | "generating" | "failed"

export interface GenerationCardProps {
  state?: GenerationCardState
  src?: string
  alt?: string
  media?: ReactNode
  title?: ReactNode
  generatingLabel?: ReactNode
  /** 0…1 while generating: shown large in the middle of the tile */
  progress?: number
  /** still waiting in the queue: its place, shown large instead of the spinner */
  place?: number
  failureLabel?: ReactNode
  children?: ReactNode
  className?: string
  style?: CSSProperties
  onMouseEnter?: MouseEventHandler<HTMLDivElement>
  onMouseLeave?: MouseEventHandler<HTMLDivElement>
}

export function GenerationCard({
  state = "ready",
  src,
  alt = "",
  media,
  title,
  generatingLabel = "Wird erstellt",
  progress,
  place,
  failureLabel = "Die Generierung hat kein anzeigbares Ergebnis geliefert.",
  className,
  children,
  ...props
}: GenerationCardProps) {
  return (
    <div
      data-state={state}
      className={cn(
        "relative block w-full min-w-0 overflow-hidden bg-white/5",
        className
      )}
      {...props}
    >
      <div className="size-full">
        {state === "ready"
          ? (media ??
            (src ? (
              <img
                src={src}
                alt={alt}
                className="absolute inset-0 size-full object-cover"
              />
            ) : null))
          : media}
      </div>
      {state === "ready" && title != null ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 py-2.5">
          <span className="block truncate text-sm font-semibold text-white">
            {title}
          </span>
        </div>
      ) : null}
      {state === "generating" ? (
        <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
          <span
            className="studio-glow absolute inset-x-0 top-0 h-[45%]"
            aria-hidden="true"
          />
          {/* status pressed into the tile: readable, not loud – circle and words in the bar's green */}
          <span
            className="studio-engraved [container-type:size] absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center"
            role="status"
          >
            {place != null ? (
              // waiting: no spinner – "Wartet …", the place large, "Platz" under it
              <>
                <span className="text-[clamp(0.6rem,5.5cqmin,0.95rem)] font-extrabold tracking-[0.16em] text-primary/70 uppercase">
                  Wartet …
                </span>
                <span className="text-[clamp(1.5rem,26cqmin,5rem)] leading-none font-black tabular-nums">
                  {place}
                </span>
                <span className="text-[clamp(0.6rem,5.5cqmin,0.95rem)] font-extrabold tracking-[0.16em] uppercase">
                  Platz
                </span>
              </>
            ) : (
              <>
                <Loader2
                  className="size-[clamp(1.25rem,16cqmin,3rem)] animate-spin text-primary/70"
                  strokeWidth={3}
                />
                {progress != null ? (
                  <span className="text-[clamp(1.25rem,20cqmin,4rem)] leading-none font-black tracking-tight tabular-nums">
                    {Math.round(progress * 100)} %
                  </span>
                ) : null}
                <span className="text-[clamp(0.6rem,5.5cqmin,0.95rem)] font-extrabold tracking-[0.16em] text-primary/70 uppercase">
                  {generatingLabel}
                </span>
              </>
            )}
          </span>
        </span>
      ) : null}
      {state === "failed" ? (
        <span
          className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-white/5 p-4 text-center"
          role="status"
        >
          <span className="text-sm font-semibold text-foreground">
            Nicht verfügbar
          </span>
          <span className="text-xs text-muted-foreground">{failureLabel}</span>
        </span>
      ) : null}
      {children}
    </div>
  )
}

/* ── CardActions ──────────────────────────────────────────────────────────── */
export interface CardAction {
  id: string
  label: string
  icon: LucideIcon
  onSelect?: () => void
  danger?: boolean
  /** öffnet etwas auf dem Bildschirm des Studio-PCs: in der Fernansicht auf KI-Kiste weggelassen */
  vorOrt?: boolean
}

const GLASS =
  "pointer-events-auto flex size-8 shrink-0 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-md transition-colors hover:bg-black/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

function stop(event: MouseEvent) {
  event.stopPropagation()
}

export function CardActions({
  actions: alle,
  max = 3,
}: {
  actions: CardAction[]
  max?: number
}) {
  const actions = alle.filter((action) => !(action.vorOrt && istFernansicht()))
  if (actions.length === 0) return null
  // delete stands apart: a quarter circle filling the bottom right corner – easy to hit
  const danger = actions.filter((action) => action.danger)
  const rest = actions.filter((action) => !action.danger)
  const overflow = rest.length > max
  const inline = overflow ? rest.slice(0, max - 1) : rest
  const extra = overflow ? rest.slice(max - 1) : []
  return (
    <>
      {danger.length ? (
        <div className="pointer-events-none absolute right-0 bottom-0 z-[2] flex opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
          {danger.map((action) => (
            <button
              key={action.id}
              type="button"
              aria-label={action.label}
              title={action.label}
              // a red bin in a dark quarter circle; on hover red with a black bin
              className="pointer-events-auto relative size-16 rounded-tl-full bg-black/45 text-red-400 backdrop-blur-md transition-colors hover:bg-red-500 hover:text-black focus-visible:bg-red-500 focus-visible:text-black focus-visible:outline-none"
              onPointerDown={stop}
              onClick={(event) => {
                event.stopPropagation()
                action.onSelect?.()
              }}
            >
              <action.icon className="absolute right-3 bottom-3 size-7" />
            </button>
          ))}
        </div>
      ) : null}
      <div className="pointer-events-none absolute top-2 right-2 z-[2] flex flex-col items-center gap-1.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
        {inline.map((action) =>
          action.id === "reuse" ? (
            <ReuseButton
              key={action.id}
              label={action.label}
              className={GLASS}
              iconClass="size-4"
              stopPointer
              onClick={() => action.onSelect?.()}
            />
          ) : (
          <button
            key={action.id}
            type="button"
            aria-label={action.label}
            title={action.label}
            // delete stands out: a red bin, on hover a red button with a black bin
            className={cn(
              GLASS,
              action.danger && "text-red-400 hover:bg-red-500 hover:text-black"
            )}
            onPointerDown={stop}
            onClick={(event) => {
              event.stopPropagation()
              action.onSelect?.()
            }}
          >
            <action.icon className="size-4" />
          </button>
          )
        )}
        {extra.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Weitere Aktionen"
              className={GLASS}
              onPointerDown={stop}
              onClick={stop}
            >
              <EllipsisVertical className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} onClick={stop}>
              {extra.map((action) => (
                <DropdownMenuItem
                  key={action.id}
                  variant={action.danger ? "destructive" : "default"}
                  onClick={() => action.onSelect?.()}
                >
                  {action.id === "reuse" ? <Copy /> : <action.icon />}{" "}
                  {action.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </>
  )
}

/* ── GenerationTile ───────────────────────────────────────────────────────── */
export interface GenerationTileProps {
  state?: GenerationCardState
  generation?: GenerationDetail
  src?: string
  alt?: string
  media?: ReactNode
  title?: ReactNode
  generatingLabel?: ReactNode
  progress?: number
  place?: number
  failureLabel?: ReactNode
  actions?: CardAction[]
  children?: ReactNode
  openable?: boolean
  openLabel?: string
  /** Opens the gallery's shared detail view instead of a view of its own – or, without
      `generation`, whatever the tile stands for (a PDF, a folder). */
  onOpen?: () => void
  /** How many hover actions show before the rest go into "⋯" (default 3). */
  maxActions?: number
  className?: string
  style?: CSSProperties
  onMouseEnter?: MouseEventHandler<HTMLDivElement>
  onMouseLeave?: MouseEventHandler<HTMLDivElement>
  onFocus?: FocusEventHandler<HTMLButtonElement>
  onBlur?: FocusEventHandler<HTMLButtonElement>
}

export function GenerationTile({
  state = "ready",
  generation,
  src,
  alt = "",
  media,
  title,
  generatingLabel = "Wird erstellt",
  progress,
  place,
  failureLabel,
  actions,
  children,
  openable,
  openLabel,
  onOpen,
  maxActions,
  className,
  style,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
}: GenerationTileProps) {
  if (state !== "ready") {
    return (
      <GenerationCard
        state={state}
        generatingLabel={generatingLabel}
        progress={progress}
        place={place}
        failureLabel={failureLabel}
        className={className}
        style={style}
      />
    )
  }
  // onOpen alone (no detail record) opens whatever the caller shows, e.g. a PDF
  const canOpen = openable !== false && (generation != null || onOpen != null)
  const downloadUrl = generation?.src ?? src
  const resolved = actions?.map((a) =>
    a.id === "download" && a.onSelect == null && downloadUrl
      ? {
          ...a,
          onSelect: () =>
            void downloadMedia(
              downloadUrl,
              undefined,
              watermarkFor(generation?.mediaType, generation?.model)
            ),
        }
      : a
  )

  return (
    <GenerationCard
      src={media == null ? (src ?? generation?.src) : undefined}
      alt={alt}
      title={title}
      media={media}
      className={cn("group", className)}
      style={style}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {canOpen && onOpen ? (
        <button
          type="button"
          aria-label={
            openLabel ??
            (generation?.prompt
              ? `Generation öffnen: ${generation.prompt}`
              : "Generation öffnen")
          }
          className="absolute inset-0 z-[1] cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
          onClick={onOpen}
          onFocus={onFocus}
          onBlur={onBlur}
        />
      ) : canOpen && generation ? (
        <GenerationDetailModal
          generation={generation}
          trigger={
            <button
              type="button"
              aria-label={
                openLabel ??
                (generation?.prompt
                  ? `Generation öffnen: ${generation.prompt}`
                  : "Generation öffnen")
              }
              className="absolute inset-0 z-[1] cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              onFocus={onFocus}
              onBlur={onBlur}
            />
          }
        />
      ) : null}
      {children}
      {resolved && resolved.length > 0 ? (
        <CardActions actions={resolved} max={maxActions} />
      ) : null}
    </GenerationCard>
  )
}
