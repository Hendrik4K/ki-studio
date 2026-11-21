"use client"

import { Fragment } from "react"
import type { LucideIcon } from "lucide-react"
import {
  Camera,
  Eraser,
  FastForward,
  Film,
  IdCard,
  ImagePlus,
  LayoutList,
  Lock,
  ImageUpscale,
  MessageCircle,
  PersonStanding,
  Shirt,
  Sparkles,
  SwitchCamera,
  UserRoundPen,
  Wand2,
} from "lucide-react"

import type { ModelEntry } from "@/generation/catalog"
import { nominalGb, useSystem } from "@/lib/studio/use-system"
import { cn } from "@/lib/utils"

/**
 * ToolBar — the image tools of a workspace (remove background, edit, upscale …)
 * plus "Bild erzeugen" for its generators. Picking a tool switches the dock's
 * model to that tool; the hint below says what to add.
 */

/** One icon per tool – in the tool bar and on the results it made. */
export const TOOL_ICONS: Record<string, LucideIcon> = {
  freistellen: Eraser,
  bearbeiten: Wand2,
  hintergrund: ImagePlus,
  person: UserRoundPen,
  charakter: IdCard,
  fashion: Shirt,
  veredeln: Camera,
  hochskalieren: ImageUpscale,
  verlaengern: FastForward,
  schaerfer: ImageUpscale,
  "video-freistellen": Eraser,
  sprechen: MessageCircle,
  kamera: SwitchCamera,
  bewegung: PersonStanding,
  "video-person": UserRoundPen,
  kleidung: Shirt,
  startend: Film,
  storyboard: LayoutList,
  "video-hintergrund": ImagePlus,
}

/** Why a tool can't run on this card – or null. `cardGb`: its graphics memory as sold. */
export function lockReason(model: ModelEntry, cardGb: number | null) {
  const need = model.info?.minVramGb
  if (!need || cardGb == null || cardGb >= need) return null
  return `Mit deiner Grafikkarte (${cardGb} GB VRAM) nicht verfügbar – erst ab ${need} GB VRAM.`
}

/** One segment of the bar; the chosen one is a solid green banner with black writing that
    glows softly onto the background. */
function Segment({
  active,
  locked,
  dense,
  thin,
  icon: Icon,
  label,
  onClick,
}: {
  /** many short choices: less room around each label */
  dense?: boolean
  /** a slim bar */
  thin?: boolean
  active: boolean
  /** too big for this card: a lock, and red when chosen */
  locked?: boolean
  icon?: LucideIcon
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex min-w-0 flex-1 basis-0 items-center justify-center gap-1.5 rounded-full text-xs font-medium transition-[color,background-color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        dense ? "px-1" : "px-3",
        thin ? "py-0.5" : "py-1.5",
        active && locked
          ? "bg-red-500/85 font-semibold text-white shadow-[0_0_14px_1px_rgb(239_68_68/0.35)]"
          : active
            ? "bg-primary font-semibold text-black shadow-[0_0_14px_1px_color-mix(in_oklab,var(--primary)_35%,transparent)]"
            : locked
              ? "text-muted-foreground/60 hover:bg-white/5 hover:text-muted-foreground"
              : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
      )}
    >
      {locked ? (
        <Lock className="size-3.5 shrink-0" aria-label="gesperrt" />
      ) : Icon ? (
        <Icon className="size-3.5 shrink-0" />
      ) : null}
      <span className="truncate">{label}</span>
    </button>
  )
}

/** Grey line between two segments – hidden next to the chosen one, whose outline is enough. */
function Divider({ hidden }: { hidden: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "h-4 w-px shrink-0 self-center bg-white/12",
        hidden && "invisible"
      )}
    />
  )
}

/** One chip of a tool bar. */
export type ToolPill = {
  key: string
  active: boolean
  /** too big for this card: a lock, and red when chosen */
  locked?: boolean
  icon?: LucideIcon
  label: string
  onClick: () => void
}

/** The tool bar's pill on its own – for areas that are no model workspace (Vocals). */
export function ToolPills({
  entries,
  dense = false,
  thin = false,
  className,
}: {
  entries: ToolPill[]
  dense?: boolean
  /** a slim bar that doesn't stand out, e.g. for settings */
  thin?: boolean
  /** e.g. another background */
  className?: string
}) {
  return (
    // One pill across the full width, its areas split by grey lines – one of them is
    // chosen. Every area gets an equal share, so a new tool just makes the others move
    // closer; when the names no longer fit, they are shortened.
    <div
      role="group"
      aria-label="Bereich"
      className={cn(
        "flex items-stretch rounded-full border border-white/10 bg-white/[0.03]",
        thin ? "p-0.5" : "p-1",
        className
      )}
    >
      {entries.map((entry, index) => (
        <Fragment key={entry.key}>
          {index > 0 ? (
            <Divider hidden={entry.active || entries[index - 1]!.active} />
          ) : null}
          <Segment
            active={entry.active}
            locked={entry.locked}
            dense={dense}
            thin={thin}
            icon={entry.icon}
            label={entry.label}
            onClick={entry.onClick}
          />
        </Fragment>
      ))}
    </div>
  )
}

export function ToolBar({
  models,
  active,
  onSelect,
  showHint = true,
}: {
  /** All models of the workspace; generators and tools. */
  models: readonly ModelEntry[]
  active: ModelEntry
  onSelect: (model: ModelEntry) => void
  /** The tool's one-line hint; off when its stage (drop fields) explains it already. */
  showHint?: boolean
}) {
  const system = useSystem()
  const cardGb = system?.gpu ? nominalGb(system.gpu.vram[1]) : null
  // one chip per tool, even when it can run on several AI models (its first is the default)
  const tools = models.filter(
    (m, index) =>
      m.tool &&
      models.findIndex((other) => other.tool?.id === m.tool!.id) === index
  )
  const generator =
    (active.tool ? undefined : active) ?? models.find((m) => !m.tool)
  if (tools.length === 0) return null
  const entries: ToolPill[] = [
    ...(generator
      ? [
          {
            key: "erzeugen",
            active: !active.tool,
            icon: Sparkles,
            label:
              generator.surface === "video"
                ? "Video erzeugen"
                : "Bild erzeugen",
            onClick: () => onSelect(generator),
          },
        ]
      : []),
    ...tools.map((tool) => ({
      key: tool.tool!.id,
      active: active.tool?.id === tool.tool!.id,
      locked: lockReason(tool, cardGb) != null,
      icon: TOOL_ICONS[tool.tool!.id] ?? Wand2,
      label: tool.tool!.title,
      onClick: () => onSelect(tool),
    })),
  ]
  return (
    <div className="flex flex-col gap-2">
      <ToolPills entries={entries} />
      {/* a locked tool explains itself large in the feed (LockedTool) */}
      {active.tool?.hint && showHint && !lockReason(active, cardGb) ? (
        <p className="px-1 text-xs text-muted-foreground">{active.tool.hint}</p>
      ) : null}
    </div>
  )
}
