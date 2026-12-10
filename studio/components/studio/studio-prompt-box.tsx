"use client"

/**
 * Das Dock unten in Bild und Video: Prompt-Feld, Modellwahl (PillSelect mit Passt-Ring), Seitenverhältnis,
 * Auflösung, Sprache, Bilder als Vorlage (MediaInputs) und der Erzeugen-Knopf. PillSelect, FitRing und
 * ModelsFolderRow werden auch von Musik, Vocals, 3D und Sprache-zu-Text benutzt.
 * Regeln je Werkzeug (welche Bilder es braucht): TOOL_PICTURE_USE, TOOL_SLOT_TEXT; Videogrößen: VIDEO_SIZES.
 */

import { useVivixKnopf } from "@/components/studio/vivix-kosten"
import {
  bildfeldBild,
  istVivixW12,
  VivixBildfeld,
  VivixDauer,
  VivixEingabe,
  VivixTempo,
} from "@/components/studio/vivix-bedienung"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from "react"
import {
  AudioLines,
  Check,
  ChevronDown,
  ArrowLeftRight,
  Camera,
  Clapperboard,
  CircleAlert,
  Clock,
  CodeXml,
  Crown,
  FolderOpen,
  Loader2,
  Ellipsis,
  ImageIcon,
  Pause,
  Play,
  Plus,
  Settings,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  WandSparkles,
  X,
  Hammer,
} from "lucide-react"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemContent,
  SelectItemDescription,
  SelectItemIcon,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type {
  MediaItem,
  MediaKind,
  MediaRole,
  ModelEntry,
  Surface,
} from "@/generation/catalog"
import type { SettingField } from "@/generation/catalog/types"
import { improvePrompt, openModelsFolder } from "@/generation/actions"
import { useAutoModels } from "@/generation/stores/auto-models"
import { CODE_SETTING_FOR } from "@/generation/catalog/models/local-code"
import { parseAspect, useCustomAspect } from "@/generation/stores/custom-aspect"
import {
  inputRoles,
  MEDIA_ROLES,
  REFERENCE_ROLE,
  ROLE_KIND,
  ROLE_LABEL,
  roleKind,
  roleLabel,
} from "@/generation/catalog/media-inputs"
import type { AssetLibraryItem, AssetSelection } from "@/lib/studio/uploads"
import {
  useDockSettings,
  useShownSettings,
} from "@/generation/stores/dock-settings"
import { nominalGb, useSystem } from "@/lib/studio/use-system"
import { mentionColor, MENTION_PATTERN } from "@/lib/studio/mention-colors"
import {
  dauerText,
  modellDauer,
  STAERKSTE_MODELLE,
} from "@/lib/studio/modell-merkmale"
import {
  hasPromptLanguage,
  speaksOnlyEnglish,
  usePromptLanguage,
  type PromptLanguage,
} from "@/generation/stores/prompt-language"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useFileDragging } from "@/lib/studio/file-drag"
import { cn } from "@/lib/utils"

import { AssetLibraryModal } from "./asset-library"
import { AspectFixBubble, aspectRatioOf, isBridgeFile } from "./aspect-fix"
import { DropGlow } from "./drop-glow"
import { BritishFlag, GermanFlag, NoFlag } from "./language-flags"
import { PromptBox, type PromptBoxSurface } from "./prompt-box"
import { Ticker, tickerSpeedAt } from "./ticker"
import { useDockBreite } from "./dock-breite"
import { TransparentPill } from "./transparent-pill"
import { WaveText } from "./wave-text"
import { SettingsDialog, settingLabel } from "./settings-dialog"
import { SeedFeld } from "./seed-feld"
import { StaerkenFaecher } from "./staerken-faecher"
import { LizenzFahne } from "./lizenz-fahne"
import { lizenzFahne } from "@/lib/studio/lizenz-fahne"
import { ModelIcon } from "./symbol-picker"
import {
  WorkflowButton,
  WorkflowPanel,
  type WorkflowControls,
} from "./workflow-menu"

/** Video sizes of the bridge (WAN_SIZES in ~/ki-studio/comfy-bruecke.py). */
const VIDEO_SIZES: Record<string, Record<string, [number, number]>> = {
  "480p": { "16:9": [832, 480], "9:16": [480, 832], "1:1": [640, 640] },
  "720p": { "16:9": [1280, 704], "9:16": [704, 1280], "1:1": [960, 960] },
}

/** Pixel size the bridge renders for "2 MP" or "480p" at "16:9" (images in multiples
    of 64, as in image_size() of ~/ki-studio/comfy-bruecke.py). */
function pixelSize(resolution: string, aspect: unknown): string | undefined {
  const ratio =
    typeof aspect === "string" && /^\d+:\d+$/.test(aspect) ? aspect : "1:1"
  const video = VIDEO_SIZES[resolution]
  if (video) {
    const [w, h] = video[ratio] ?? video["16:9"]!
    return `${w} × ${h}`
  }
  const mp = /^([\d.]+)\s*MP$/.exec(resolution)
  if (!mp) return undefined
  const [w, h] = ratio.split(":").map(Number)
  const width = Math.sqrt((Number(mp[1]) * 1024 * 1024 * w!) / h!)
  return `${Math.round(width / 64) * 64} × ${Math.round((width * h!) / w! / 64) * 64}`
}

const decimal = (value: number) =>
  value.toLocaleString("de-DE", { maximumFractionDigits: 2 })

type ImageRole = "reference" | "start" | "end"

export interface StudioPromptBoxProps {
  surfaces: Surface[]
  surface: Surface
  onSurfaceChange: (surface: Surface) => void
  models: ModelEntry[]
  model: ModelEntry
  onModelChange: (id: string) => void
  settings: Record<string, unknown>
  onSettingChange: (key: string, value: unknown) => void
  inputMode?: string
  media: MediaItem[]
  onMediaAdd: (role: MediaRole | "auto", selection: AssetSelection[]) => void
  onMediaRemove: (id: string) => void
  onMediaRoleChange: (id: string, role: ImageRole) => void
  /** Several attachments at once (Vivix: swap a picture for its cut one, switch Start-/Endbild ⇄ Referenzen). */
  onMediaChange?: (update: (current: MediaItem[]) => MediaItem[]) => void
  /** Images or videos dropped or pasted onto the dock (already uploaded); the caller decides their roles. */
  onMediaDrop?: (selection: AssetSelection[]) => void
  library: {
    items: AssetLibraryItem[]
    onUpload: (file: File) => Promise<AssetSelection>
  }
  placeholder?: string
  prompt: string
  onPromptChange: (value: string) => void
  cost?: ReactNode
  onGenerate: () => void
  onCancel: () => void
  generating?: boolean
  canceling?: boolean
  generateDisabled?: boolean
  disabledReason?: string
  error?: ReactNode
  /** A line above the field, e.g. Code's "Du baust weiter an …" */
  notice?: ReactNode
  /** Code: building on a page – "Anpassungen" shows as the active mode */
  adjusting?: boolean
  /** A panel of its own to the right of the dock, e.g. the live system gauges. */
  aside?: ReactNode
  /** Replaces the settings button with the workflow menu (local models). */
  workflow?: WorkflowControls
  skin?: PromptBoxSurface
  className?: string
}

const SURFACE_LABEL: Record<Surface, string> = {
  video: "Video",
  image: "Image",
  code: "Code",
}

const SURFACE_ICON: Record<Surface, ReactNode> = {
  video: <Clapperboard />,
  image: <ImageIcon />,
  code: <CodeXml />,
}

/** The model's own picture (Speichereinstellungen) or brand logo, else what it makes: camera for
    images, clapperboard for video, code brackets for code. */
function modelIcon(model: ModelEntry): ReactNode {
  return (
    <ModelIcon
      model={model}
      fallback={
        model.surface === "image" ? (
          <Camera />
        ) : model.surface === "code" ? (
          <CodeXml />
        ) : (
          <Clapperboard />
        )
      }
    />
  )
}

const RUNS_ON = {
  local: "Dieser PC",
  labor: "Labor-PC",
  vivix: "Vivix-Cloud (kostet Credits)",
} as const

export type Fit = { tone: string; text: string }

/** Ring for this PC, from the card's real memory (not typed in): green = fits, red = runs
    only tightly or is too big. */
export function modelFit(
  model: ModelEntry,
  vram: number | null,
  ram: number | null
): Fit | undefined {
  if (model.info?.runsOn !== "local" || !vram) return undefined
  const need = model.info.vramGb
  // fits: the studio's own green, glowing; everything else – tight or too big – red
  const green = {
    tone: "ring-primary shadow-[0_0_10px_1px_color-mix(in_oklab,var(--primary)_45%,transparent)]",
    text: "passt",
  }
  const yellow = { tone: "ring-red-400", text: "läuft, aber knapp" }
  const red = { tone: "ring-red-400", text: "zu groß für diesen PC" }
  if (model.surface === "code") {
    // Ollama keeps what doesn't fit in RAM: safe, only slower.
    if (need <= vram - 2) return green
    if (need <= vram + (ram ?? 0) / 2)
      return { ...yellow, text: "läuft, teils im RAM – langsamer" }
    return red
  }
  // ComfyUI: offloading a model larger than the card crashed the GPU on 30.10.2026.
  if (need <= vram - 3) return green
  if (need <= vram) return yellow
  return red
}

/** Second line in the model picker: where it runs, graphics memory and the model's size
    in parameters ("3,9 Mrd. Parameter") – the number people compare models by. */
export function modelDescription(model: ModelEntry): string {
  if (!model.info) return "Higgsfield-Cloud"
  const { runsOn, vramGb, params } = model.info
  return [
    RUNS_ON[runsOn],
    runsOn === "vivix" ? undefined : `${vramGb} GB VRAM`,
    params ? `${params} Parameter` : undefined,
  ]
    .filter(Boolean)
    .join(" · ")
}

/** What a model can do, as white bubbles under its line in the picker: its largest size and
    which pictures it takes – so one sees the limits before choosing. */
function modelCapabilities(model: ModelEntry): string[] {
  const out: string[] = []
  const resolution = model.settings.resolution
  if (resolution?.type === "enum") {
    const top = resolution.values.at(-1)!
    out.push(
      top === "1080p"
        ? "Full HD"
        : top === "720p"
          ? "HD 720p"
          : top === "2160p" || top === "4K"
            ? "4K"
            : `bis ${top}`
    )
  }
  const roles = model.roles
  if (roles.source)
    out.push(
      model.tool || model.surface !== "image"
        ? "Source Image"
        : "Bild als Vorlage"
    )
  if (roles.reference)
    out.push(roles.reference > 1 ? `${roles.reference} Referenzen` : "Referenz")
  if (roles.start) out.push("Startbild")
  if (roles.end) out.push("Endbild")
  if (roles.video) out.push("Video rein")
  if (roles.audio) out.push("Ton rein")
  // no "Eigenes Format" any more: nearly every model can do that (Professor-Feedback 20.11.2026)
  const duration = model.settings.duration
  if (duration?.type === "range") out.push(`bis ${duration.max} s`)
  return out
}

function CapabilityBubbles({ model }: { model: ModelEntry }) {
  const items = modelCapabilities(model)
  const dauer = modellDauer(model)
  // rote Fahne: eingeschränkte Lizenz – nur ein Hinweis, das Modell bleibt wählbar
  const fahne = lizenzFahne(model.id)
  if (!items.length && !dauer && !fahne) return null
  return (
    <span className="mt-1.5 flex max-w-80 flex-wrap items-center gap-1">
      {fahne ? <LizenzFahne text={fahne} klein /> : null}
      {items.map((item) => (
        <span
          key={item}
          className="rounded-full bg-white px-1.5 py-px text-[10px] leading-4 font-bold text-black"
        >
          {item}
        </span>
      ))}
      {dauer ? (
        // a box of its own: how long one picture typically takes, fastest to slowest (real runs)
        <span
          title="So lange dauert ein Auftrag meistens – schnellster bis langsamster typischer Lauf auf diesem PC"
          className="flex items-center gap-1 rounded-md border border-white bg-white px-1.5 py-px text-[10px] leading-4 font-bold text-black"
        >
          <Clock className="size-2.5" strokeWidth={3} />
          {dauerText(dauer)}
        </span>
      ) : null}
    </span>
  )
}

/** The strongest model: a small crown at the corner of its camera icon. */
function Crowned({
  model,
  children,
}: {
  model: ModelEntry
  children: ReactNode
}) {
  if (!STAERKSTE_MODELLE.has(model.id)) return children
  return (
    <span className="relative inline-flex">
      {children}
      <Crown
        aria-label="Stärkstes Modell"
        className="pointer-events-none absolute -top-2 -right-1.5 !size-3 rotate-12 fill-amber-300 text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
        strokeWidth={2.5}
      />
    </span>
  )
}

/** The model's own white icon inside a ring in its traffic-light colour for this PC. */
export function FitRing({ fit, children }: { fit: Fit; children: ReactNode }) {
  return (
    <span
      role="img"
      aria-label={fit.text}
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full text-foreground ring-2 [&_svg]:size-4",
        fit.tone
      )}
    >
      {children}
    </span>
  )
}

/** How long a model pill "loads" after a change (ring spinning, no name), in ms. */
const SWITCH_MS = 1500
/** the old name sliding out, the new one sliding in */
const SLIDE_MS = 260

/** What each model pill (by its label) showed last – it outlives the pill, so a new page with
    another model (Bild → Video, a 3D tab) shows the change too. */
const lastShown = new Map<
  string,
  { key: string; text: string; width: number }
>()

/** The model pill's ring while the AI model has just changed: green, spinning, glowing,
    with the swap arrows in the middle. */
function SwitchRing() {
  return (
    <span
      role="img"
      aria-label="Modell gewechselt"
      className="relative flex size-7 shrink-0 items-center justify-center text-primary [&>svg]:size-3.5"
    >
      <span className="absolute -inset-0.5 animate-spin rounded-full border-[3px] border-primary border-t-transparent shadow-[0_0_12px_2px_color-mix(in_oklab,var(--primary)_50%,transparent)]" />
      <ArrowLeftRight strokeWidth={2.5} />
    </span>
  )
}

/** "Z-Image-Turbo (lokal)" → name "Z-Image-Turbo", grey "(lokal · Nov. 2025)". */
function modelName(model: ModelEntry): { name: string; suffix?: string } {
  if (!model.info) return { name: model.label }
  const where =
    model.info.runsOn === "labor" ? "Labor" : model.info.runsOn === "vivix" ? "Cloud" : "lokal"
  // a tool shows the AI model it runs on; the tool itself goes grey behind it
  if (model.tool?.engine)
    return {
      name: model.tool.engine,
      suffix: `(${where} · ${model.tool.title})`,
    }
  return {
    name: model.label.replace(/\s*\((lokal|Labor|Cloud)\)$/, ""),
    suffix: `(${[where, model.info.released].filter(Boolean).join(" · ")})`,
  }
}

const PICKER_POPUP = {
  variant: "picker",
  surface: "solid",
  side: "bottom",
  align: "start",
  sideOffset: 8,
  collisionPadding: 16,
} as const

export function PillSelect({
  value,
  options,
  onValueChange,
  start,
  label,
  header,
  popupClassName,
  triggerClassName,
  side,
  switchKey,
  switchGroup,
}: {
  value: string
  options: {
    value: string
    label: string
    /** shown greyed after the label in the list, e.g. "(lokal · Juli 2023)" */
    suffix?: string
    /** replaces the description while the pointer is on the option; scrolls when long */
    hoverText?: string
    /** listed but not selectable (e.g. too big for this PC) */
    disabled?: boolean
    /** label on the closed pill when it differs from the list label */
    selectedLabel?: string
    description?: string
    /** a further line under the description, e.g. what the model can be set to (Vocals) */
    extra?: ReactNode
    /** right of the text, e.g. the Stärken-Fächer with example pictures of an image model */
    aside?: ReactNode
    icon?: ReactNode
  }[]
  onValueChange: (value: string) => void
  start?: ReactNode
  label: string
  /** a row above the options, e.g. "Modellordner öffnen" */
  header?: ReactNode
  /** e.g. a wider list when the options carry an extra line (Vocals) */
  popupClassName?: string
  /** e.g. a pill as wide as the Generate button (Vivix-Tempo) */
  triggerClassName?: string
  /** where the list opens; "top" where the pill sits high on the page (Vocals), like the dock's */
  side?: "top" | "bottom"
  /** the AI model it stands for: when it changes, the old name slides out to the left, the
      ring spins a moment ("loads"), then the new name slides in */
  switchKey?: string
  /** pills that stand for the same thing on different pages (the AI model in Bild, Video,
      Vocals, 3D): the change shows when going from one page to another too */
  switchGroup?: string
}) {
  const current = options.find((option) => option.value === value)
  const text = current?.selectedLabel ?? current?.label ?? value
  // "out": the old name leaves · "wait": the ring spins · "in": the new name arrives
  const [phase, setPhase] = useState<"idle" | "out" | "wait" | "in">("idle")
  const [leaving, setLeaving] = useState("")
  // the names' widths in px: the pill folds in from the old one and out to the new one
  const [widths, setWidths] = useState({ from: 0, to: 0 })
  const probe = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (switchKey === undefined) return
    const group = switchGroup ?? label
    const before = lastShown.get(group)
    const width = probe.current?.offsetWidth ?? 0
    lastShown.set(group, { key: switchKey, text, width })
    // another tab on the same AI model (Bild erzeugen → Bild bearbeiten, both FLUX.2 Klein): no change
    if (!before || before.key === switchKey || before.text === text) return
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const steps = [
      window.setTimeout(() => {
        setLeaving(before.text)
        setWidths({ from: before.width, to: width })
        setPhase(still ? "wait" : "out")
      }, 0),
      window.setTimeout(() => setPhase("wait"), SLIDE_MS),
      window.setTimeout(() => setPhase(still ? "idle" : "in"), SWITCH_MS),
      window.setTimeout(() => setPhase("idle"), SWITCH_MS + SLIDE_MS),
    ]
    return () => {
      steps.forEach((step) => window.clearTimeout(step))
      setPhase("idle")
    }
    // the label text follows the key; only a new key starts the change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [switchKey, label, switchGroup])
  const [hovered, setHovered] = useState<string | null>(null)
  // how fast the hover text runs: set by where the pointer is across the option
  const [pace, setPace] = useState(1)
  return (
    <Select
      value={value}
      onValueChange={(next) => next != null && onValueChange(String(next))}
    >
      <SelectTrigger
        bare
        aria-label={label}
        className={triggerClassName}
        render={
          <PromptBox.Pill
            start={
              phase === "out" || phase === "wait" ? (
                <SwitchRing />
              ) : (
                (start ?? current?.icon)
              )
            }
            end={<ChevronDown />}
          />
        }
      >
        <SelectValue>
          {() => (
            <>
              {phase === "idle" ? (
                text
              ) : (
                // the pill folds in with the old name and out again with the new one; while
                // loading it is closed (only the ring) – no empty space held for the name
                <span
                  key={phase}
                  className={cn(
                    "inline-block overflow-hidden align-bottom whitespace-nowrap",
                    phase === "out" &&
                      "animate-[q-width-shut_260ms_ease-in_forwards]",
                    phase === "wait" && "w-0",
                    phase === "in" && "animate-[q-width-open_260ms_ease-out]"
                  )}
                  style={
                    {
                      "--from": `${widths.from}px`,
                      "--to": `${widths.to}px`,
                    } as CSSProperties
                  }
                >
                  <span
                    className={cn(
                      "inline-block",
                      phase === "out" &&
                        "animate-[q-name-out_260ms_ease-in_forwards]",
                      phase === "in" && "animate-[q-name-in_260ms_ease-out]"
                    )}
                  >
                    {phase === "out" ? leaving : phase === "in" ? text : ""}
                  </span>
                </span>
              )}
              {/* the current name, unseen: its width for the next change */}
              <span
                ref={probe}
                aria-hidden
                className="pointer-events-none invisible absolute whitespace-nowrap"
              >
                {text}
              </span>
            </>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        {...PICKER_POPUP}
        side={side ?? PICKER_POPUP.side}
        className={popupClassName}
      >
        {header}
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            disabled={option.disabled}
            className={cn(option.disabled && "opacity-50")}
            onMouseEnter={() => setHovered(option.value)}
            onMouseMove={(event) => {
              if (!option.hoverText) return
              const box = event.currentTarget.getBoundingClientRect()
              setPace(tickerSpeedAt((event.clientX - box.left) / box.width))
            }}
            onMouseLeave={() => {
              setHovered((now) => (now === option.value ? null : now))
              setPace(1)
            }}
          >
            {option.icon != null ? (
              <SelectItemIcon>{option.icon}</SelectItemIcon>
            ) : null}
            {option.description != null ? (
              <SelectItemContent className="min-w-0 flex-1">
                <SelectItemText>
                  <OptionLabel option={option} />
                </SelectItemText>
                {/* the plain line is kept short (it would widen the list); the hover text
                    runs across the whole row, in from where the tick sits – without
                    widening the list itself */}
                <SelectItemDescription
                  className={cn(
                    "block min-w-0",
                    hovered === option.value && option.hoverText
                      ? "[contain:inline-size]"
                      : "max-w-80"
                  )}
                >
                  {hovered === option.value && option.hoverText ? (
                    <Ticker
                      text={option.hoverText}
                      align="start"
                      speed={pace}
                      intro
                    />
                  ) : (
                    <span className="block truncate">{option.description}</span>
                  )}
                </SelectItemDescription>
                {option.extra}
              </SelectItemContent>
            ) : (
              <SelectItemText>
                <OptionLabel option={option} />
              </SelectItemText>
            )}
            {option.aside}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** The aspect ratio of a model that makes any shape: at the top a field for one's own ratio
    ("21:9"). It is one slot for all such models (Bild and Video on this PC) and stays until it
    is changed; changing it anywhere updates every model that uses it. */
function AspectSelect({
  value,
  values,
  onValueChange,
}: {
  value: string
  values: readonly string[]
  onValueChange: (value: string) => void
}) {
  const own = useCustomAspect((state) => state.aspect)
  const setOwn = useCustomAspect((state) => state.setAspect)
  const [draft, setDraft] = useState("")
  const [wrong, setWrong] = useState(false)
  const extra = [own, value].filter(
    (v, i, all): v is string =>
      !!v && !values.includes(v) && all.indexOf(v) === i
  )
  const take = () => {
    const parsed = parseAspect(draft)
    if (!parsed) return setWrong(true)
    setWrong(false)
    setDraft("")
    setOwn(parsed)
    onValueChange(parsed)
  }
  return (
    <PillSelect
      label="Seitenverhältnis"
      value={value}
      onValueChange={onValueChange}
      header={
        <div
          className="flex flex-col gap-1 px-2 pt-1 pb-2"
          // typing here is for the field, not the list's type-to-select
          onKeyDown={(event) => event.stopPropagation()}
        >
          <div className="flex items-center gap-1.5">
            <input
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value.slice(0, 12))
                setWrong(false)
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  take()
                }
              }}
              placeholder="Eigenes, z. B. 21:9"
              aria-label="Eigenes Seitenverhältnis"
              className={cn(
                "h-8 w-36 rounded-lg border bg-black/30 px-2.5 text-sm text-foreground outline-none placeholder:text-q-text-tertiary",
                wrong
                  ? "border-red-400/70"
                  : "border-white/10 focus:border-primary/60"
              )}
            />
            <button
              type="button"
              onClick={take}
              disabled={!draft.trim()}
              className="h-8 rounded-lg bg-primary px-2.5 text-xs font-semibold text-black disabled:opacity-40"
            >
              Nehmen
            </button>
          </div>
          {wrong ? (
            <span className="text-[11px] text-red-300">
              Breite:Höhe, zwischen 1:4 und 4:1
            </span>
          ) : null}
        </div>
      }
      options={[
        ...extra.map((v) => ({
          value: v,
          label: v,
          suffix: "(eigenes)",
          selectedLabel: v,
        })),
        ...values.map((v) => ({ value: v, label: v, selectedLabel: v })),
      ]}
    />
  )
}

/** One setting as a pill in the dock: a list for choices, the allowed values for
    a number range, the resolution with its Megapixel ⇄ Pixel switch. */
function DockSetting({
  name,
  field,
  value,
  aspect,
  onChange,
}: {
  name: string
  field: SettingField
  value: unknown
  aspect: unknown
  onChange: (value: unknown) => void
}) {
  const label = settingLabel(name)
  if (field.type === "enum") {
    const current = typeof value === "string" ? value : field.default
    if (name === "resolution")
      return (
        <ResolutionSelect
          value={current}
          values={field.values}
          aspect={aspect}
          onValueChange={onChange}
        />
      )
    if (name === "aspectRatio" && field.custom)
      return (
        <AspectSelect
          value={current}
          values={field.values}
          onValueChange={onChange}
        />
      )
    // the ratio speaks for itself; "euler" alone would not
    const plain = name === "aspectRatio" || name === "preset"
    return (
      <PillSelect
        label={label}
        value={current}
        onValueChange={onChange}
        options={field.values.map((v) => ({
          value: v,
          label: v,
          selectedLabel: plain ? v : `${label}: ${v}`,
        }))}
      />
    )
  }
  if (field.type === "range") {
    const current = typeof value === "number" ? value : field.default
    const step = field.step ?? 1
    const values: number[] = []
    for (let v = field.min; v <= field.max + 1e-9; v += step)
      values.push(Math.round(v * 100) / 100)
    return (
      <PillSelect
        label={label}
        value={String(current)}
        onValueChange={(v) => onChange(Number(v))}
        options={values.map((v) => ({
          value: String(v),
          label: decimal(v),
          ...(v === field.default ? { suffix: "(Standard)" } : {}),
          selectedLabel: `${label}: ${decimal(v)}`,
        }))}
      />
    )
  }
  // Seed (Hendrik 04.12.2026): angehakt in „Alle Einstellungen“ steht er hier zum Eintippen – leer = Zufall
  if (field.type === "seed")
    return (
      <PromptBox.Pill render={<div role="group" aria-label={label} />}>
        <span className="flex items-center gap-1.5">
          {label}
          <SeedFeld value={value} onChange={onChange} kompakt />
        </span>
      </PromptBox.Pill>
    )
  return null
}

/** Resolution picker: the top row switches what reads first – megapixels
    ("2 MP · 1472 × 1472") or pixels ("1472 × 1472 · 2 MP"); remembered for all models. */
const LANGUAGES: {
  value: PromptLanguage
  label: string
  description: string
}[] = [
  {
    value: "de",
    label: "Deutsch",
    description:
      "Modelle, die Deutsch verstehen, bekommen deinen Text so, wie er ist – nur reine Englisch-Modelle eine Übersetzung.",
  },
  {
    value: "en",
    label: "Englisch",
    description:
      "Jeder Prompt wird vorher ins Englische übersetzt – die meisten Modelle verstehen Englisch am besten.",
  },
  {
    value: "off",
    label: "Keine Übersetzung",
    description: "Dein Text geht immer unverändert an das Modell.",
  },
]

function languageFlag(language: PromptLanguage) {
  return language === "de" ? (
    <GermanFlag />
  ) : language === "en" ? (
    <BritishFlag />
  ) : (
    <NoFlag />
  )
}

/** The prompt language, right after the model: the same choice for every model. On a
    model that only understands English the English flag shows greyed – its prompts are
    translated (by the local language model chosen under „Übersetzung“). */
function LanguagePill({ model }: { model: ModelEntry }) {
  const { language, setLanguage } = usePromptLanguage()
  if (!hasPromptLanguage(model)) return null
  const englishOnly = speaksOnlyEnglish(model)
  const hint = englishOnly
    ? language === "off"
      ? "Dieses Modell versteht nur Englisch – deine Prompts gehen ohne Übersetzung hin."
      : "Dieses Modell lässt sich nur auf Englisch ansprechen. Deine Prompts werden automatisch mit deinem lokalen Übersetzungsmodell ins Englische übersetzt."
    : language === "de"
      ? "Dieses Modell versteht Deutsch – dein Text geht so hin, wie du ihn schreibst."
      : language === "en"
        ? "Deine Prompts werden vorher mit deinem lokalen Übersetzungsmodell ins Englische übersetzt."
        : "Keine Übersetzung – dein Text geht unverändert an das Modell."
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>
        <PillSelect
          label="Sprache des Prompts"
          start={
            englishOnly && language === "de" ? (
              <BritishFlag className="opacity-45 grayscale" />
            ) : (
              languageFlag(language)
            )
          }
          value={language}
          onValueChange={(next) => setLanguage(next as PromptLanguage)}
          options={LANGUAGES.map((entry) => ({
            ...entry,
            // too long for the line: on hover it runs through, like in the model picker
            hoverText: entry.description,
            icon: languageFlag(entry.value),
            selectedLabel:
              entry.value === "off"
                ? "Aus"
                : entry.value === "de" && englishOnly
                  ? "DE → EN"
                  : entry.value.toUpperCase(),
          }))}
        />
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-64">
        {hint}
      </TooltipContent>
    </Tooltip>
  )
}

/** Sound on/off for video models that make their own sound (setting "ton"). */
function SoundPill({
  on,
  onToggle,
}: {
  on: boolean
  onToggle: (on: boolean) => void
}) {
  const label = on
    ? "Ton an – das Video bekommt passenden Ton (Geräusche, Stimmung). Klicken schaltet ihn aus."
    : "Ton aus – das Video bleibt stumm. Klicken schaltet den Ton ein."
  return (
    <PromptBox.Pill
      iconOnly
      aria-label={label}
      aria-pressed={on}
      title={label}
      start={on ? <Volume2 /> : <VolumeX className="opacity-60" />}
      onClick={() => onToggle(!on)}
    />
  )
}

function ResolutionSelect({
  value,
  values,
  aspect,
  onValueChange,
}: {
  value: string
  values: readonly string[]
  aspect: unknown
  onValueChange: (value: string) => void
}) {
  const view = useDockSettings((state) => state.resolutionView)
  const toggleView = useDockSettings((state) => state.toggleResolutionView)
  const read = (v: string) => {
    const px = pixelSize(v, aspect)
    return view === "px" && px ? { main: px, sub: v } : { main: v, sub: px }
  }
  return (
    <Select
      value={value}
      onValueChange={(next) => next != null && onValueChange(String(next))}
    >
      <SelectTrigger
        bare
        aria-label={settingLabel("resolution")}
        render={<PromptBox.Pill end={<ChevronDown />} />}
      >
        <SelectValue>{() => read(value).main}</SelectValue>
      </SelectTrigger>
      <SelectContent {...PICKER_POPUP}>
        {/* The list treats a press outside its items as "close": switch on press and
            keep the event from the list, so it stays open. */}
        <button
          type="button"
          onPointerDown={(event) => {
            event.preventDefault()
            event.stopPropagation()
            toggleView()
          }}
          onPointerUp={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return
            event.preventDefault()
            event.stopPropagation()
            toggleView()
          }}
          className="mx-1 mb-1 flex items-center gap-1.5 rounded-md px-2 py-1 text-q-caption-sm-medium text-q-text-secondary transition-colors hover:bg-white/5 hover:text-foreground"
        >
          <ArrowLeftRight
            className={cn(
              "size-3.5 transition-transform duration-300 motion-reduce:transition-none",
              view === "px" && "rotate-180"
            )}
          />
          {view === "mp" ? "Megapixel zuerst" : "Pixel zuerst"}
          <span className="text-q-text-secondary/70">– umschalten</span>
        </button>
        {values.map((v) => {
          const { main, sub } = read(v)
          return (
            <SelectItem key={v} value={v}>
              {sub ? (
                <SelectItemContent>
                  <SelectItemText>{main}</SelectItemText>
                  <SelectItemDescription>{sub}</SelectItemDescription>
                </SelectItemContent>
              ) : (
                <SelectItemText>{main}</SelectItemText>
              )}
            </SelectItem>
          )
        })}
      </SelectContent>
    </Select>
  )
}

/** Top row of the model picker: a flat grey folder where the model icons sit, then
    "Modellordner öffnen" – the file manager shows the installed models of this kind.
    Below it, model files the bridge found but hasn't unlocked (yet): testing, or why not. */
export function ModelsFolderRow({
  surface,
}: {
  surface: Surface | "vocals" | "3d"
}) {
  const open = () => void openModelsFolder(surface).catch(() => undefined)
  const notes = useAutoModels((state) => state.specs).filter(
    (spec) => spec.status !== "bereit" && (spec.art ?? "image") === surface
  )
  return (
    <>
      {/* The list treats a press outside its items as "close": act on press instead. */}
      <button
        data-nur-vor-ort
        type="button"
        onPointerDown={(event) => {
          event.preventDefault()
          event.stopPropagation()
          open()
        }}
        onPointerUp={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return
          event.preventDefault()
          event.stopPropagation()
          open()
        }}
        className="mx-1 flex w-[calc(100%-0.5rem)] items-center gap-3 rounded-lg px-2 py-0.5 text-left text-q-caption-sm-medium text-q-text-secondary transition-colors hover:text-foreground"
      >
        <span className="flex size-7 shrink-0 items-center justify-center">
          <FolderOpen className="size-4" />
        </span>
        Modellordner öffnen
      </button>
      {notes.map((spec) => (
        <div
          key={spec.datei}
          className="mx-1 flex w-[calc(100%-0.5rem)] items-start gap-3 px-2 py-1 text-q-caption-sm-regular"
        >
          <span className="flex size-7 shrink-0 items-center justify-center">
            {spec.status === "test" ? (
              <Loader2 className="size-4 animate-spin text-q-text-secondary" />
            ) : (
              <CircleAlert className="size-4 text-amber-300" />
            )}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-foreground">
              {spec.status === "test" ? "Neu: " : "Nicht eingebunden: "}
              {spec.name || spec.datei}
            </span>
            <span className="max-w-72 text-q-text-secondary">
              {spec.meldung}
            </span>
          </span>
        </div>
      ))}
    </>
  )
}

function OptionLabel({
  option,
}: {
  option: { label: string; suffix?: string }
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {option.label}
      {option.suffix ? (
        <span className="font-normal text-muted-foreground">
          {option.suffix}
        </span>
      ) : null}
    </span>
  )
}

function MediaPreview({ item }: { item: MediaItem }) {
  const kind = item.kind ?? ROLE_KIND[item.role]
  if (kind === "video")
    return (
      <video
        src={item.url}
        muted
        playsInline
        preload="metadata"
        className="size-full object-cover"
      />
    )
  if (kind === "audio") return <AudioLines className="size-5" />
  return (
    // eslint-disable-next-line @next/next/no-img-element -- User uploads bypass the image proxy.
    <img
      src={item.url}
      alt={item.name ?? "Reference image"}
      className="size-full object-cover"
    />
  )
}

function AudioChip({ item, label }: { item: MediaItem; label: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <div className="flex h-12 w-32 items-center gap-2 rounded-xl bg-white/5 px-2">
      <button
        type="button"
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/5"
        aria-label={`${playing ? "Pause" : "Play"} ${item.name ?? label}`}
        onClick={() => {
          if (!audio.current) return
          setFailed(false)
          if (playing) audio.current.pause()
          else void audio.current.play().catch(() => setFailed(true))
        }}
      >
        {playing ? <Pause className="size-3" /> : <Play className="size-3" />}
      </button>
      <span className="min-w-0 truncate text-q-caption-sm-medium">
        {failed ? "Cannot play" : label}
      </span>
      <audio
        ref={audio}
        src={item.url}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setPlaying(false)
          setFailed(true)
        }}
      />
    </div>
  )
}

const controlClass =
  "absolute z-10 flex size-5 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm sm:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[popup-open]:opacity-100"

/** Tools that take exactly one reference beside their source (Hintergrund tauschen, Person
    tauschen, Bewegung übertragen …): that picture gets a labelled area of its own in the strip,
    like the source, instead of the "Max." group (Hendrik 22.11.2026). */
function singleReferenceArea(model: ModelEntry, inputMode?: string): boolean {
  return !!model.tool && inputRoles(model, inputMode).reference === 1
}

/** "Bild erzeugen" from a picture (Krea 2, Z-Image: "Vorlage" with "Stärke"): the picture sits in
    the strip on top, where other models keep their references – no tile of its own beside
    Generate any more (Professor-Feedback 20.11.2026). */
function vorlageInStrip(model: ModelEntry): boolean {
  return model.surface === "image" && !model.tool && !!model.roles.source
}

/** The kinds of reference the model takes in the strip on top (images, videos, sounds). */
function stripKinds(model: ModelEntry, inputMode?: string): MediaKind[] {
  const limits = inputRoles(model, inputMode)
  const slots = mediaSlots(model, inputMode)
  return (Object.keys(REFERENCE_ROLE) as MediaKind[]).filter(
    (kind) =>
      !slots.includes(REFERENCE_ROLE[kind]) &&
      (limits[REFERENCE_ROLE[kind]] ?? 0) > 0
  )
}

/** The picture strip on top of the prompt, for every model that takes pictures, videos or
    sounds: references (FLUX 3 Klein …), a Vorlage (Krea 2) and – since 22.11.2026 also in the
    tools and video models – the labelled areas for source, start and end (Hendrik: the same look
    everywhere, no small "SOURCE IMAGE" tiles beside Generate any more). It shows even while
    empty, with a "+" for what may still go in. Code keeps its own "Bild +" / "Video +". */
function hasStrip(model: ModelEntry, inputMode?: string): boolean {
  if (model.surface === "code") return false
  return (
    vorlageInStrip(model) ||
    mediaSlots(model, inputMode).length > 0 ||
    stripKinds(model, inputMode).length > 0
  )
}

/** How a tool uses its group of pictures (the bubble right of "Max."), by tool id. */
const TOOL_PICTURE_USE: Record<string, { title: string; detail: string }> = {
  charakter: {
    title: "als Figur",
    detail: "1. Bild = Hauptbild, weitere = andere Seiten",
  },
  charakterkachel: {
    title: "als Figur",
    detail: "1. Bild = Hauptbild, weitere = andere Seiten",
  },
  bearbeiten: { title: "als Vorlagen", detail: "im Prompt @Bild2, @Bild3 …" },
  veredeln: { title: "als Vorlagen", detail: "Model, Kleidung oder Raum" },
  storyboard: {
    title: "Bild 1 = die Person",
    detail: "@Bild2 Startbild, @Bild3 Endbild",
  },
  startend: {
    title: "als Kette",
    detail: "je zwei Bilder = ein Abschnitt",
  },
}

/** How the model uses the pictures, in two short lines for laypeople (the bubble right of "Max."). */
function pictureUse(
  model: ModelEntry,
  inputMode?: string
): { title: string; detail: string } | null {
  if (vorlageInStrip(model))
    return {
      title: "als Ausgangsbild",
      detail: "wird übermalt – „Stärke“ sagt, wie sehr",
    }
  const kinds = stripKinds(model, inputMode)
  if (!kinds.length) return null
  const own = model.tool ? TOOL_PICTURE_USE[model.tool.id] : undefined
  if (own) return own
  if (kinds.includes("image"))
    return model.surface === "video"
      ? { title: "als Referenz", detail: "Aussehen von Figur, Ort oder Stil" }
      : {
          title: "als Personen-/Objekt-Referenz",
          detail: "Gesicht, Kleidung, Ding oder Stil",
        }
  if (kinds.includes("video"))
    return { title: "als Bewegungs-Vorlage", detail: "Ablauf und Kamera" }
  if (kinds.includes("audio"))
    return { title: "als Ton-Vorlage", detail: "Stimme oder Musik" }
  return null
}

/** The roles that get a labelled area of their own in the strip (one picture each): source,
    start, end, a single video or sound – and a tool's single reference. */
function mediaSlots(model: ModelEntry, inputMode?: string): MediaRole[] {
  const limits = inputRoles(model, inputMode)
  return MEDIA_ROLES.filter(
    (role) =>
      !!limits[role] &&
      !(role === "source" && vorlageInStrip(model)) &&
      (role === "start" ||
        role === "end" ||
        role === "source" ||
        (role === "reference" && singleReferenceArea(model, inputMode)) ||
        ((role === "video" || role === "audio") && limits[role] === 1))
  )
}

type SlotText = { title: string; detail: string }

/** What each labelled area in the strip is for, by tool – the two lines in it (white title,
    green detail), like "Max. 4 · Bilder 0/4" beside the references. */
const TOOL_SLOT_TEXT: Record<string, Partial<Record<MediaRole, SlotText>>> = {
  bearbeiten: { source: { title: "Zu bearbeiten", detail: "im Prompt @Bild1" } },
  hintergrund: {
    source: { title: "Person / Motiv", detail: "bleibt gleich · @Bild1" },
    reference: { title: "Neuer Hintergrund", detail: "als Foto · @Bild2" },
  },
  person: {
    source: { title: "Szene", detail: "die Person darin wird ersetzt" },
    reference: { title: "Neue Person", detail: "Foto der Person, die hinein soll" },
  },
  fashion: { source: { title: "Outfit", detail: "Foto mit der Kleidung" } },
  hochskalieren: { source: { title: "Bild", detail: "wird vergrößert" } },
  freistellen: { source: { title: "Bild", detail: "Motiv wird ausgeschnitten" } },
  veredeln: { source: { title: "3D-Ansicht", detail: "wird ein Foto · @Bild1" } },
  verlaengern: { source: { title: "Video", detail: "wird fortgesetzt" } },
  "video-freistellen": {
    source: { title: "Video", detail: "Motiv bleibt, Hintergrund weg" },
  },
  schaerfer: { source: { title: "Video", detail: "wird schärfer" } },
  sprechen: {
    reference: { title: "Porträt", detail: "die Person, die spricht" },
    audio: { title: "Sprachaufnahme", detail: "WAV – lippensynchron" },
  },
  kamera: { start: { title: "Startbild", detail: "von hier fährt die Kamera" } },
  bewegung: {
    source: { title: "Bewegungsvideo", detail: "diese Bewegung" },
    reference: { title: "Figur", detail: "macht sie nach" },
  },
  "video-person": {
    source: { title: "Video", detail: "Bewegung, Szene und Licht" },
    reference: { title: "Neue Person", detail: "Foto der Person" },
  },
  kleidung: {
    source: { title: "Video", detail: "Person mit der Kleidung" },
    reference: { title: "Neue Kleidung", detail: "Foto als Vorlage" },
  },
}

/** The same for a model without a tool (Vivix Avatar A1: a face speaks to a recording). */
const MODEL_SLOT_TEXT: Record<string, Partial<Record<MediaRole, SlotText>>> = {
  "vivix-a1": {
    start: { title: "Gesicht", detail: "die Person, die spricht" },
    audio: { title: "Sprachaufnahme", detail: "die Lippen folgen dem Ton" },
  },
}

function slotText(model: ModelEntry, role: MediaRole): SlotText {
  const own =
    (model.tool ? TOOL_SLOT_TEXT[model.tool.id]?.[role] : undefined) ??
    MODEL_SLOT_TEXT[model.id]?.[role]
  if (own) return own
  const video = roleKind(role, model) === "video"
  switch (role) {
    case "start":
      return { title: "Startbild", detail: "das erste Bild des Videos" }
    case "end":
      return { title: "Endbild", detail: "das letzte Bild des Videos" }
    case "source":
      return video
        ? { title: "Video", detail: "wird verwendet" }
        : { title: "Bild", detail: "wird bearbeitet" }
    case "video":
      return { title: "Video", detail: "als Bewegungs-Vorlage" }
    case "audio":
      return { title: "Ton", detail: "Stimme oder Musik" }
    default:
      return { title: "Referenz", detail: "Bild als Vorlage" }
  }
}

/** Code: in the rail left of the chat bar "Bild +" and "Video +" instead of the switch between
    Image, Video and Code – pictures and clips from the studio (the same explorer with uploads as
    the tools) to build into the page. */
function CodeMediaAdd({
  kind,
  media,
  onMediaAdd,
  library,
}: Pick<StudioPromptBoxProps, "media" | "onMediaAdd" | "library"> & {
  kind: "image" | "video"
}) {
  const role = kind === "image" ? "reference" : "video"
  const max = kind === "image" ? 6 : 3
  const free = max - media.filter((item) => item.role === role).length
  return (
    <AssetLibraryModal
      items={library.items}
      onUpload={library.onUpload}
      accept={[kind]}
      maxSelections={Math.max(0, free)}
      excludeIds={media.map((item) => item.url)}
      onSelectMany={(selection) => onMediaAdd(role, selection)}
      trigger={
        <PromptBox.Mode
          disabled={free <= 0}
          title={
            kind === "image"
              ? "Ein Bild aus deinen Ergebnissen oder Uploads in die Seite einbauen"
              : "Ein Video aus deinen Ergebnissen oder Uploads in die Seite einbauen"
          }
          start={kind === "image" ? SURFACE_ICON.image : SURFACE_ICON.video}
          className="whitespace-nowrap disabled:opacity-40"
        >
          {kind === "image" ? "Bild +" : "Video +"}
        </PromptBox.Mode>
      }
    />
  )
}

/** Code, while building on a page: "Anpassungen" as the active mode – what is typed changes that page. */
function AdjustingTab() {
  return (
    <span
      title="Was du schreibst, ändert die Seite, an der du weiterbaust"
      className="flex h-8 items-center gap-1.5 rounded-full border border-primary/60 bg-primary/15 px-3 text-xs font-semibold text-primary"
    >
      <Hammer className="size-3.5" />
      Anpassungen
    </span>
  )
}

function ReferencePicker({
  model,
  inputMode,
  media,
  onMediaAdd,
  library,
  hidden = false,
}: Pick<
  StudioPromptBoxProps,
  "model" | "inputMode" | "media" | "onMediaAdd" | "library"
> & {
  /** the open picture strip has its own "+" */
  hidden?: boolean
}) {
  const limits = inputRoles(model, inputMode)
  // Code has its own "Bild +" and "Video +" in the rail (CodeMediaAdd)
  if (model.surface === "code" || hidden) return null
  const kinds = stripKinds(model, inputMode)
  const kindLimits = Object.fromEntries(
    kinds.map((kind) => [
      kind,
      Math.max(
        0,
        (limits[REFERENCE_ROLE[kind]] ?? 0) -
          media.filter((item) => item.role === REFERENCE_ROLE[kind]).length
      ),
    ])
  )
  const remaining = Object.values(kindLimits).reduce(
    (total, count) => total + count,
    0
  )
  if (!kinds.length) return null
  return (
    <AssetLibraryModal
      items={library.items}
      onUpload={library.onUpload}
      accept={kinds}
      kindLimits={kindLimits}
      maxSelections={remaining}
      excludeIds={media.map((item) => item.url)}
      onSelectMany={(selection) => onMediaAdd("auto", selection)}
      trigger={
        <PromptBox.Pill
          iconOnly
          aria-label="Referenzen hinzufügen"
          title="Referenzen hinzufügen"
          disabled={!remaining}
          className="disabled:opacity-40"
          start={<Plus />}
        />
      }
    />
  )
}

/** "@2" right in the middle of an image, bold, in the very colour its mention @Bild2 has in the
    prompt (see mention-colors) – Professor-Feedback 20.11.2026: no label strip any more. */
function MentionBadge({ number }: { number: number }) {
  // it pops up when the picture comes in (q-mention-pop); a dark halo keeps it readable on
  // light and dark pictures alike
  return (
    <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <span
        className="q-mention-pop text-[17px] leading-none font-extrabold tracking-tight [text-shadow:0_0_2px_rgba(0,0,0,0.95),0_1px_6px_rgba(0,0,0,0.85)]"
        style={{ color: mentionColor(number - 1) }}
      >
        @{number}
      </span>
    </span>
  )
}

/** One chevron of the fold: just the two legs, thick and white (Hendrik 22.11.2026). */
function FoldChevron({ up, shown }: { up: boolean; shown: boolean }) {
  return (
    <svg
      viewBox="0 0 20 12"
      aria-hidden
      className={cn(
        "absolute inset-x-0 top-1/2 mx-auto h-3 w-5 -translate-y-1/2 transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none",
        shown
          ? "opacity-100"
          : cn("opacity-0", up ? "translate-y-[calc(-50%+5px)]" : "translate-y-[calc(-50%-5px)]")
      )}
    >
      <path
        d={up ? "M3 9.5 L10 2.5 L17 9.5" : "M3 2.5 L10 9.5 L17 2.5"}
        fill="none"
        stroke="currentColor"
        strokeWidth={3.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** The fold of the picture strip, top right in the light field (above the wand – Hendrik
    22.11.2026, round 2): folded, a white chevron pointing up ("ausklappen"); a click fades it out
    and the one pointing down ("einklappen") fades in. The strip also comes back by itself as soon
    as a picture is added. */
function StripFold({
  open,
  count,
  onToggle,
}: {
  open: boolean
  count: number
  onToggle: () => void
}) {
  const label = open
    ? "Bildleiste einklappen"
    : count
      ? `Bildleiste ausklappen – ${count} ${count === 1 ? "Datei" : "Dateien"} drin`
      : "Bildleiste ausklappen"
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={label}
      title={label}
      className="relative mt-0.5 size-8 shrink-0 rounded-full text-white/85 outline-none transition-colors hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-ring"
    >
      <FoldChevron up shown={!open} />
      <FoldChevron up={false} shown={open} />
      {/* folded with something in it: a small green dot, so one sees it is not empty */}
      {!open && count ? (
        <span
          aria-hidden
          className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-primary"
        />
      ) : null}
    </button>
  )
}

/** The example text of an empty field while it has the cursor: letter by letter, a short lift
    runs from left to right (q-placeholder-wave), so one sees the field is waiting for words. */
function WavingPlaceholder({ text }: { text: string }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 q-prompt-box-field overflow-hidden break-words"
    >
      <WaveText text={text} tint />
    </div>
  )
}

/** The mentions in the prompt, each in its image's colour – drawn under the (then see-through)
    text of the field, so typing stays an ordinary textarea. */
function MentionHighlight({
  text,
  scrollTop,
}: {
  text: string
  scrollTop: number
}) {
  const parts: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const at = match.index ?? 0
    parts.push(text.slice(last, at))
    parts.push(
      <span key={at} style={{ color: mentionColor(Number(match[1]) - 1) }}>
        {match[0]}
      </span>
    )
    last = at + match[0].length
  }
  // a trailing line break needs something after it to take up its line
  parts.push(`${text.slice(last)}\u200b`)
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 q-prompt-box-field overflow-hidden break-words whitespace-pre-wrap"
    >
      <div style={{ transform: `translateY(${-scrollTop}px)` }}>{parts}</div>
    </div>
  )
}

/** The "+" field in the strip, right of the pictures: opens the library; "+3" says how many
    more may go in. Full: gone ("Max." beside it says so). */
function StripAdd({
  model,
  inputMode,
  media,
  onMediaAdd,
  library,
  vorlage,
}: Pick<
  StudioPromptBoxProps,
  "model" | "inputMode" | "media" | "onMediaAdd" | "library"
> & { vorlage: boolean }) {
  const isVorlage = vorlageInStrip(model)
  const limits = inputRoles(model, inputMode)
  const kinds = isVorlage ? [] : stripKinds(model, inputMode)
  const kindLimits = Object.fromEntries(
    kinds.map((kind) => [
      kind,
      Math.max(
        0,
        (limits[REFERENCE_ROLE[kind]] ?? 0) -
          media.filter((item) => item.role === REFERENCE_ROLE[kind]).length
      ),
    ])
  )
  const free = isVorlage
    ? vorlage
      ? 0
      : 1
    : Object.values(kindLimits).reduce((total, count) => total + count, 0)
  if (free <= 0) return null
  const field = (
    <button
      type="button"
      aria-label={
        isVorlage
          ? "Vorlage hinzufügen"
          : `Bilder hinzufügen – noch ${free} frei`
      }
      title={
        isVorlage
          ? "Ein Bild als Vorlage wählen – klicken oder hierher ziehen"
          : `Noch ${free} ${free === 1 ? "Bild" : "Bilder"} möglich – klicken oder hierher ziehen`
      }
      className="flex size-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-dashed border-white/20 bg-white/[0.03] text-q-icon-secondary transition-colors hover:border-white/40 hover:bg-white/[0.06] hover:text-foreground"
    >
      <Plus className="size-4" />
      <span className="text-[10px] leading-none font-semibold">+{free}</span>
    </button>
  )
  return isVorlage ? (
    <AssetLibraryModal
      items={library.items}
      onUpload={library.onUpload}
      accept={["image"]}
      excludeIds={media.map((entry) => entry.url)}
      onSelect={(selection) => onMediaAdd("source", [selection])}
      trigger={field}
    />
  ) : (
    <AssetLibraryModal
      items={library.items}
      onUpload={library.onUpload}
      accept={kinds}
      kindLimits={kindLimits}
      maxSelections={free}
      excludeIds={media.map((entry) => entry.url)}
      onSelectMany={(selection) => onMediaAdd("auto", selection)}
      trigger={field}
    />
  )
}

/** In the same bubble look as "Max.", right of it: how the model uses the pictures. */
function PictureUse({
  model,
  inputMode,
}: {
  model: ModelEntry
  inputMode?: string
}) {
  const use = pictureUse(model, inputMode)
  if (!use) return null
  return (
    <div
      title={`So nutzt ${modelName(model).name} die Bilder: ${use.title} – ${use.detail}`}
      className="flex h-12 shrink-0 flex-col justify-center rounded-xl border border-white/10 bg-white/[0.04] px-3 leading-tight"
    >
      <span className="text-q-body-sm-medium whitespace-nowrap text-foreground">
        {use.title}
      </span>
      <span className="text-q-caption-sm-regular whitespace-nowrap text-primary">
        {use.detail}
      </span>
    </div>
  )
}

function MediaInputs({
  model,
  inputMode,
  media,
  onMediaAdd,
  onMediaRemove,
  onMediaRoleChange,
  library,
}: Pick<
  StudioPromptBoxProps,
  | "model"
  | "inputMode"
  | "media"
  | "onMediaAdd"
  | "onMediaRemove"
  | "onMediaRoleChange"
  | "library"
>) {
  const slots = mediaSlots(model, inputMode)
  const hasReferenceImages = !!model.roles.reference
  const strip = hasStrip(model, inputMode)
  // Krea 2 / Z-Image: the Vorlage sits in the strip, first, where references sit elsewhere
  const vorlage = vorlageInStrip(model)
    ? media.find((item) => item.role === "source")
    : undefined
  const references = media.filter(
    (item) => !slots.includes(item.role) && item.role !== "source"
  )
  const required = model.requiredRoles ?? []
  const imageRoles = (["reference", "start", "end"] as const).filter(
    (role) => model.roles[role]
  )
  const roleMenu = (item: MediaItem) => {
    if (
      roleKind(item.role, model) !== "image" ||
      !hasReferenceImages ||
      // Eingabe-Arten (Vivix): umgeschaltet wird im Dock, nicht je Bild
      !!model.mediaModes ||
      imageRoles.length < 2
    )
      return null
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={`Role for ${item.name ?? "image"}`}
              className={`${controlClass} -top-1 -left-1`}
            >
              <Ellipsis className="size-3" />
            </button>
          }
        />
        <DropdownMenuContent side="top" align="start" sideOffset={6}>
          {imageRoles.map((role) => (
            <DropdownMenuItem
              key={role}
              onClick={() => onMediaRoleChange(item.id, role)}
            >
              {role === "reference" ? "Reference image" : ROLE_LABEL[role]}
              {item.role === role ? <Check className="ml-auto size-3" /> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  const remove = (item: MediaItem) => (
    <button
      type="button"
      aria-label={`${item.name ?? roleLabel(item.role, model)} entfernen`}
      className={`${controlClass} -top-1 -right-1`}
      onClick={() => onMediaRemove(item.id)}
    >
      <X className="size-3" />
    </button>
  )

  if (!slots.length && !references.length && !strip) return null
  const clearAll = (
    <button
      type="button"
      aria-label="Alle Anhänge entfernen"
      title="Alle Anhänge entfernen"
      className="flex size-7 shrink-0 items-center justify-center rounded-full text-q-icon-secondary hover:bg-white/5 hover:text-q-icon-primary"
      onClick={() => media.forEach((item) => onMediaRemove(item.id))}
    >
      <Trash2 className="size-3.5" />
    </button>
  )
  const content = (
    <>
      {slots.map((role) => {
        // a labelled area per picture the tool or video model needs: "Person / Motiv",
        // "Neuer Hintergrund", "Startbild" … – like "Max." beside the references
        const item = media.find((entry) => entry.role === role)
        const kind = roleKind(role, model)
        const text = slotText(model, role)
        // the picture being edited is @Bild1, a tool's single reference @Bild2 (image tools)
        const mention =
          kind === "image" && model.tool && model.surface === "image"
            ? role === "source"
              ? 1
              : role === "reference"
                ? model.roles.source
                  ? 2
                  : 1
                : undefined
            : undefined
        const optional = !required.includes(role)
        return (
          <div
            key={role}
            data-media-role={role}
            title={`${text.title}: ${item ? (item.name ?? item.url) : text.detail}`}
            className={cn(
              "flex h-12 shrink-0 items-center gap-2.5 rounded-xl border pr-3 leading-tight transition-colors",
              item
                ? "border-primary/40 bg-primary/[0.06]"
                : "border-white/10 bg-white/[0.04]"
            )}
          >
            <div className="group relative -my-px -ml-px shrink-0">
              <AssetLibraryModal
                items={library.items}
                onUpload={library.onUpload}
                accept={[kind]}
                excludeIds={media
                  .filter((entry) => entry.role !== role)
                  .map((entry) => entry.url)}
                onSelect={(selection) => onMediaAdd(role, [selection])}
                trigger={
                  <button
                    type="button"
                    aria-label={`${text.title} ${item ? "ersetzen" : "hinzufügen"}`}
                    className={cn(
                      "relative flex size-12 items-center justify-center overflow-hidden rounded-xl transition-colors",
                      item
                        ? "bg-white/5"
                        : "border border-dashed border-white/20 bg-white/[0.03] text-q-icon-secondary hover:border-white/40 hover:bg-white/[0.06] hover:text-foreground"
                    )}
                    style={
                      item && mention
                        ? {
                            boxShadow: `inset 0 0 0 2px ${mentionColor(mention - 1)}`,
                          }
                        : undefined
                    }
                  >
                    {item ? (
                      kind === "audio" ? (
                        <AudioLines className="size-5 text-foreground" />
                      ) : (
                        <MediaPreview item={item} />
                      )
                    ) : (
                      <Plus className="size-4" />
                    )}
                    {item && mention ? <MentionBadge number={mention} /> : null}
                    {item && kind === "video" ? (
                      <Play className="pointer-events-none absolute bottom-1 left-1 size-3 fill-white text-white drop-shadow" />
                    ) : null}
                  </button>
                }
              />
              {item ? (
                <>
                  {roleMenu(item)}
                  {remove(item)}
                </>
              ) : null}
            </div>
            <span className="flex flex-col justify-center">
              <span className="text-q-body-sm-medium whitespace-nowrap text-foreground">
                {text.title}
                {optional ? (
                  <span className="font-normal text-q-text-secondary">
                    {" "}
                    (optional)
                  </span>
                ) : null}
              </span>
              <span className="text-q-caption-sm-regular whitespace-nowrap text-primary">
                {text.detail}
              </span>
            </span>
          </div>
        )
      })}
      {vorlage ? (
        <div
          className="group relative shrink-0"
          title={`Vorlage: ${vorlage.name ?? vorlage.url}`}
          data-media-role="source"
        >
          <div className="relative size-12 overflow-hidden rounded-xl bg-white/5">
            <MediaPreview item={vorlage} />
            <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent pt-2 pb-0.5 text-center text-[8px] leading-none font-bold tracking-wide text-white uppercase">
              Vorlage
            </span>
          </div>
          {remove(vorlage)}
        </div>
      ) : null}
      {references.map((item, index) => {
        const kind = item.kind ?? ROLE_KIND[item.role]
        const ordinal = references
          .slice(0, index + 1)
          .filter(
            (entry) => (entry.kind ?? ROLE_KIND[entry.role]) === kind
          ).length
        // Image tools: the source image is @Bild1 in the prompt, references follow as Bild 2, Bild 3 …
        const number = ordinal + (model.roles.source ? 1 : 0)
        const mentioned =
          kind === "image" &&
          (!!model.tool ||
            (model.surface === "image" && !!model.roles.reference))
        const label = mentioned
          ? `Bild ${number}`
          : `${kind === "image" ? "Image" : kind === "video" ? "Video" : "Audio"} ${ordinal}`
        return (
          <div
            key={item.id}
            className="group relative shrink-0"
            title={`${label}: ${item.name ?? item.url}`}
            data-media-role={item.role}
          >
            {kind === "audio" ? (
              <AudioChip item={item} label={label} />
            ) : (
              <div
                className="relative size-12 overflow-hidden rounded-xl bg-white/5"
                style={
                  mentioned
                    ? {
                        boxShadow: `inset 0 0 0 2px ${mentionColor(number - 1)}`,
                      }
                    : undefined
                }
              >
                <MediaPreview item={item} />
                {mentioned ? <MentionBadge number={number} /> : null}
                {kind === "video" ? (
                  <Play className="pointer-events-none absolute bottom-1 left-1 size-3 fill-white text-white drop-shadow" />
                ) : null}
              </div>
            )}
            {roleMenu(item)}
            {remove(item)}
          </div>
        )
      })}
      {strip ? (
        <StripAdd
          {...{ model, inputMode, media, onMediaAdd, library }}
          vorlage={!!vorlage}
        />
      ) : null}
      {(["image", "video", "audio"] as const).map((kind) => {
        // right of the pictures: how many this model takes at most – "Max. 4 · Bilder 1/4"; in
        // the strip also while empty, and for Krea's Vorlage
        const max = vorlageInStrip(model)
          ? kind === "image"
            ? 1
            : 0
          : (inputRoles(model, inputMode)[REFERENCE_ROLE[kind]] ?? 0)
        const count = vorlageInStrip(model)
          ? vorlage
            ? 1
            : 0
          : references.filter(
              (item) => (item.kind ?? ROLE_KIND[item.role]) === kind
            ).length
        if (!max || (!count && !strip)) return null
        // a single video or sound (or a tool's one reference) has its own labelled area
        if (!vorlageInStrip(model) && slots.includes(REFERENCE_ROLE[kind]))
          return null
        const full = count >= max
        const noun = vorlageInStrip(model)
          ? "Vorlage"
          : kind === "image"
            ? max === 1
              ? "Bild"
              : "Bilder"
            : kind === "video"
              ? max === 1
                ? "Video"
                : "Videos"
              : "Audio"
        return (
          <div
            key={kind}
            role="status"
            title={
              full
                ? `Alle Plätze belegt – dieses Modell nimmt höchstens ${max} ${noun}`
                : `Noch ${max - count} frei – dieses Modell nimmt höchstens ${max} ${noun}`
            }
            className={cn(
              "flex h-12 shrink-0 items-center gap-2 rounded-xl border px-3 leading-tight transition-colors",
              full
                ? "border-primary/50 bg-primary/10"
                : "border-white/10 bg-white/[0.04]"
            )}
          >
            <span className="flex flex-col justify-center">
              <span
                className={cn(
                  "text-q-body-sm-medium",
                  full ? "text-primary" : "text-foreground"
                )}
              >
                Max. {max}
              </span>
              {/* green, so one feels invited to use the free places (Hendrik 21.11.2026) */}
              <span className="text-q-caption-sm-regular whitespace-nowrap text-primary">
                {noun} · {count}/{max}
              </span>
            </span>
            {/* in the strip the "remove all" sits here, so it never needs a row of its own */}
            {strip && kind === "image" && media.length > 1 ? clearAll : null}
          </div>
        )
      })}
      {strip ? <PictureUse model={model} inputMode={inputMode} /> : null}
      {/* only labelled areas (Hintergrund tauschen, Start- und Endbild …): "remove all" at the end */}
      {strip &&
      media.length > 1 &&
      !vorlageInStrip(model) &&
      !stripKinds(model, inputMode).includes("image")
        ? clearAll
        : null}
      {!strip && media.length > 1 ? clearAll : null}
    </>
  )
  return (
    <div
      className="flex max-h-36 flex-wrap items-center gap-2 overflow-y-auto p-1"
      aria-label="Angehängte Medien"
    >
      {content}
    </div>
  )
}

export function StudioPromptBox({
  surfaces,
  surface,
  onSurfaceChange,
  models,
  model,
  onModelChange,
  settings,
  onSettingChange,
  inputMode,
  media,
  onMediaAdd,
  onMediaRemove,
  onMediaRoleChange,
  onMediaChange,
  onMediaDrop,
  library,
  placeholder = "Beschreibe, was entstehen soll …",
  prompt,
  onPromptChange,
  cost,
  onGenerate,
  onCancel,
  generating = false,
  canceling = false,
  generateDisabled = false,
  aside,
  workflow,
  disabledReason,
  error,
  notice,
  adjusting = false,
  skin,
  // From 1280 px the gauge panel sits beside the dock: room for it, so ticked
  // settings fit in two rows instead of four.
  className = "w-[830px] max-w-full xl:w-[1160px]",
}: StudioPromptBoxProps) {
  const system = useSystem()
  const vivixKnopf = useVivixKnopf(model, settings, media, generating)
  const vivixW12 = istVivixW12(model)
  // Vivix: the picture in the field over Generate gets the cut/extend bubble too (also a reference)
  const vivixBild = vivixW12 ? bildfeldBild(media, inputMode) : undefined
  const vramGb = system?.gpu ? nominalGb(system.gpu.vram[1]) : null
  const ramGb = system?.cpu ? nominalGb(system.cpu.ram[1]) : null
  const shownSettings = useShownSettings(model)
  // The panel belongs to the work area it was opened in (generate, a tool, video …):
  // switching areas folds it; another model within the same area doesn't.
  const workArea = `${model.surface}:${model.tool?.id ?? "erzeugen"}`
  const [panelArea, setPanelArea] = useState<string | null>(null)
  const panelOpen = panelArea === workArea
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  // Generate ends where the light field ends, however many rows of settings run under the
  // field (Hendrik 21.11.2026): measured, as the settings wrap on narrow windows.
  const lightFieldRef = useRef<HTMLDivElement>(null)
  const generateColumnRef = useRef<HTMLDivElement>(null)
  // erst breiter, dann zweite Zeile: die Einstellungen unter dem Prompt (dock-breite.ts)
  const actionsRef = useDockBreite()
  useLayoutEffect(() => {
    const light = lightFieldRef.current
    const column = generateColumnRef.current
    if (!light || !column) return
    const align = () => {
      const stacked = window.matchMedia("(max-width: 640px)").matches
      const below =
        column.getBoundingClientRect().bottom -
        light.getBoundingClientRect().bottom
      // a control under Generate (Vivix tempo) sits in that room
      const tail =
        column.querySelector<HTMLElement>("[data-unter-generate]")?.offsetHeight ?? 0
      column.style.paddingBottom = stacked ? "" : `${Math.max(0, below - tail)}px`
      // The gauges beside the dock: exactly as high as the folded dock, and they keep that
      // height while the picture strip is open (Hendrik 22.11.2026) – the dock from the light
      // field down, plus the top paddings it has when folded (its bottom ones are the same).
      const pair = dock?.closest<HTMLElement>(".q-prompt-box-pair")
      if (dock && surface && pair) {
        const pad =
          parseFloat(getComputedStyle(dock).paddingBottom) +
          parseFloat(getComputedStyle(surface).paddingBottom)
        const row =
          dock.getBoundingClientRect().bottom -
          light.getBoundingClientRect().top +
          pad
        pair.style.setProperty("--q-prompt-box-aside-row", `${Math.round(row)}px`)
        pair.dataset.asideRow = ""
      }
    }
    const dock = light.closest<HTMLElement>(".q-prompt-box-dock")
    const surface = light.closest<HTMLElement>(".q-prompt-box-dock-surface")
    align()
    const watch = new ResizeObserver(align)
    watch.observe(light)
    if (column.parentElement) watch.observe(column.parentElement)
    if (dock) watch.observe(dock)
    return () => watch.disconnect()
  }, [])
  // The field grows with its text instead of scrolling: from the fourth line on it grows upwards,
  // smoothly (Hendrik 21.11.2026). Measured at "auto", then animated from the old height.
  useLayoutEffect(() => {
    const field = fieldRef.current
    if (!field) return
    const before = field.getBoundingClientRect().height
    field.style.transition = "none"
    field.style.height = "auto"
    const target = field.scrollHeight + (field.offsetHeight - field.clientHeight)
    field.style.height = `${before}px`
    void field.offsetHeight
    field.style.transition = ""
    field.style.height = `${target}px`
  }, [prompt])
  // The picture strip on top: open by default; the chevron top right in the light field folds it away, and it
  // opens again by itself as soon as a picture comes in (Professor-Feedback 20.11.2026).
  const strip = hasStrip(model, inputMode)
  const [stripOpen, setStripOpen] = useState(true)
  const [seenMedia, setSeenMedia] = useState(media.length)
  if (media.length !== seenMedia) {
    setSeenMedia(media.length)
    if (media.length > seenMedia) setStripOpen(true)
  }
  const stripShown = strip && stripOpen
  const [dragging, setDragging] = useState(false)
  // something is dragged anywhere in the window: the box already shows "Hier ablegen"
  const armed = useFileDragging() && !!onMediaDrop
  const [uploading, setUploading] = useState(0)
  const [dropError, setDropError] = useState<string | null>(null)
  const [mention, setMention] = useState<{
    start: number
    query: string
    index: number
  } | null>(null)

  // Image tools: the source image is @Bild1, the references follow (same numbering as their chips).
  // FLUX.2 Klein in "Bild erzeugen" names its references @Bild1 … @Bild4 as well (the bridge
  // makes "image 1" … of them)
  const mentionables = model.tool
    ? [
        ...media.filter((item) => item.role === "source"),
        ...media.filter(
          (item) =>
            item.role === "reference" && (item.kind ?? "image") === "image"
        ),
      ].map((item, index) => ({ item, token: `@Bild${index + 1}` }))
    : model.surface === "image" && model.roles.reference
      ? media
          .filter(
            (item) =>
              item.role === "reference" && (item.kind ?? "image") === "image"
          )
          .map((item, index) => ({ item, token: `@Bild${index + 1}` }))
      : []
  // image tools colour their @Bild mentions like the images they mean
  const colored = mentionables.length > 0 && /@\s?Bild\s?\d/i.test(prompt)
  const [fieldScroll, setFieldScroll] = useState(0)
  // A start or end picture in another shape than the chosen aspect ratio: the speech bubble
  // above offers to cut it or have the missing sides painted (AspectFixBubble).
  const [ratios, setRatios] = useState<Record<string, number>>({})
  const [keptShape, setKeptShape] = useState<string[]>([])
  const framed = media.filter(
    (item) =>
      (item.role === "start" || item.role === "end" || item === vivixBild) &&
      (item.kind ?? "image") === "image" &&
      isBridgeFile(item.url)
  )
  const measuring = useRef(new Set<string>())
  useEffect(() => {
    for (const item of framed) {
      if (ratios[item.url] || measuring.current.has(item.url)) continue
      measuring.current.add(item.url)
      const image = new Image()
      image.onload = () =>
        setRatios((known) => ({
          ...known,
          [item.url]: image.naturalWidth / image.naturalHeight,
        }))
      image.src = item.url
    }
  })
  const targetAspect =
    model.settings.aspectRatio?.type === "enum"
      ? String(settings.aspectRatio ?? model.settings.aspectRatio.default)
      : null
  const target = aspectRatioOf(targetAspect)
  const misfit = target
    ? framed.find(
        (item) =>
          ratios[item.url] &&
          Math.abs(ratios[item.url]! / target - 1) > 0.03 &&
          !keptShape.includes(item.url)
      )
    : undefined

  const gaugesOpen = useDockSettings((state) => state.gaugesOpen)
  const toggleGauges = useDockSettings((state) => state.toggleGauges)
  const [fieldFocused, setFieldFocused] = useState(false)
  // the wand: Gemma's better prompt; while the field still shows it, the wand is a red "back"
  const [improving, setImproving] = useState(false)
  const [improved, setImproved] = useState<{
    original: string
    text: string
  } | null>(null)
  const latestPrompt = useRef(prompt)
  useEffect(() => {
    latestPrompt.current = prompt
  }, [prompt])
  const canImprove = model.surface === "image" || model.surface === "video"
  const showsImproved = !!improved && improved.text === prompt
  const improve = async () => {
    if (showsImproved) {
      onPromptChange(improved.original)
      setImproved(null)
      return
    }
    const asked = prompt
    if (!asked.trim() || improving) return
    setImproving(true)
    setDropError(null)
    try {
      const answer = await improvePrompt(asked, model.surface)
      if ("error" in answer) setDropError(answer.error)
      // typed on meanwhile: the own words win, the suggestion is dropped
      else if (latestPrompt.current === asked) {
        setImproved({ original: asked, text: answer.text })
        onPromptChange(answer.text)
      }
    } catch (caught) {
      setDropError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setImproving(false)
    }
  }
  const shownPlaceholder =
    model.tool?.id === "bearbeiten"
      ? "Beschreibe die Änderung – mit @ erwähnst du die Bilder, z. B. „trägt die Jacke aus @Bild2“"
      : model.surface === "code" && adjusting
        ? "Was soll sich an der Seite ändern? Z. B. „Nimm das Bild als großes Titelbild“ oder „Mach den Header dunkler“"
        : placeholder
  const waving = fieldFocused && !prompt
  const mentionMatches = mention
    ? mentionables.filter((entry) =>
        entry.token.toLowerCase().startsWith(`@${mention.query.toLowerCase()}`)
      )
    : []

  /** Files from the desktop/file manager are uploaded; images dragged out of the studio are reused. */
  const takeTransfer = async (data: DataTransfer) => {
    if (!onMediaDrop) return
    setDropError(null)
    const files = Array.from(data.files).filter(
      (file) => file.type.startsWith("image/") || file.type.startsWith("video/")
    )
    if (files.length) {
      setUploading(files.length)
      try {
        onMediaDrop(
          await Promise.all(files.map((file) => library.onUpload(file)))
        )
      } catch (caught) {
        setDropError(caught instanceof Error ? caught.message : String(caught))
      } finally {
        setUploading(0)
      }
      return
    }
    const urls = (data.getData("text/uri-list") || data.getData("text/plain"))
      .split(/\s+/)
      .filter(Boolean)
    const known = urls
      .map((url) => library.items.find((item) => item.src === url))
      .filter((item): item is AssetLibraryItem => !!item)
    if (known.length) onMediaDrop(known)
    else if (urls.length || data.types.includes("Files"))
      setDropError(
        "Nur Bilder und Videos (JPEG, PNG, WebP, GIF, MP4) lassen sich hier ablegen."
      )
  }

  const canTake = (event: DragEvent) =>
    !!onMediaDrop &&
    (event.dataTransfer.types.includes("Files") ||
      event.dataTransfer.types.includes("text/uri-list"))

  const insertMention = (token: string) => {
    if (!mention) return
    const field = fieldRef.current
    const caret = field?.selectionStart ?? prompt.length
    const next = `${prompt.slice(0, mention.start)}${token} ${prompt.slice(caret)}`
    const position = mention.start + token.length + 1
    onPromptChange(next)
    setMention(null)
    requestAnimationFrame(() => {
      field?.focus()
      field?.setSelectionRange(position, position)
    })
  }

  return (
    <PromptBox.Root
      surface={skin}
      // the whole box dark grey, only the text field light (Professor-Feedback 20.11.2026); with
      // the picture strip open the pictures go up close to the top edge
      surfaceClassName={cn(
        "bg-transparent! transition-[padding] duration-300 motion-reduce:transition-none",
        stripShown && "pt-1.5!"
      )}
      className={cn(
        className,
        "relative transition-transform duration-200",
        (dragging || armed) && "scale-[1.01] rounded-[28px]"
      )}
      onDragOver={(event) => {
        if (!canTake(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "copy"
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDragging(false)
      }}
      onDrop={(event) => {
        if (!canTake(event)) return
        event.preventDefault()
        setDragging(false)
        void takeTransfer(event.dataTransfer)
      }}
    >
      {dragging || armed ? <DropGlow over={dragging} /> : null}
      {misfit && target && targetAspect ? (
        <AspectFixBubble
          key={`${misfit.url}|${targetAspect}`}
          src={misfit.url}
          ratio={ratios[misfit.url]!}
          target={target}
          aspect={targetAspect}
          label={
            misfit.role === "end"
              ? "Endbild"
              : misfit.role === "reference"
                ? "Referenzbild"
                : "Startbild"
          }
          onReplace={(url) =>
            // in its place (a reference keeps its number); without the helper as before
            onMediaChange
              ? onMediaChange((current) =>
                  current.map((item) =>
                    item.id === misfit.id ? { ...item, id: url, url } : item
                  )
                )
              : onMediaAdd(misfit.role, [
                  { id: url, src: url, kind: "image", name: misfit.name ?? url },
                ])
          }
          onKeep={() => setKeptShape((urls) => [...urls, misfit.url])}
        />
      ) : null}
      <PromptBox.ModeRail
        hidden={model.surface !== "code" && surfaces.length < 2}
      >
        {model.surface === "code"
          ? (["image", "video"] as const).map((kind) => (
              <CodeMediaAdd
                key={kind}
                {...{ kind, media, onMediaAdd, library }}
              />
            ))
          : surfaces.map((value) => (
              <PromptBox.Mode
                key={value}
                active={surface === value}
                onClick={() => onSurfaceChange(value)}
                start={SURFACE_ICON[value]}
              >
                {SURFACE_LABEL[value]}
              </PromptBox.Mode>
            ))}
      </PromptBox.ModeRail>
      {workflow ? (
        <PromptBox.Panel hidden={!panelOpen}>
          <WorkflowPanel
            model={model}
            values={settings}
            onChange={onSettingChange}
            workflow={workflow}
            onClose={() => setPanelArea(null)}
          />
        </PromptBox.Panel>
      ) : null}
      <PromptBox.Body
        // Vivix: a tall picture field over Generate makes that column the taller one – the text
        // stays at the bottom, the box grows upwards (and the alignment below stays steady)
        className={vivixW12 ? "self-end" : undefined}
      >
        {strip ? (
          // folds smoothly: the box grows and shrinks upwards instead of jumping
          <div
            inert={!stripOpen}
            className={cn(
              "grid transition-[grid-template-rows,opacity,margin] duration-300 ease-out motion-reduce:transition-none",
              stripOpen
                ? "grid-rows-[1fr] opacity-100"
                : "-mb-1 grid-rows-[0fr] opacity-0"
            )}
          >
            <div className="min-h-0 overflow-hidden">
              <MediaInputs
                {...{
                  model,
                  inputMode,
                  media,
                  onMediaAdd,
                  onMediaRemove,
                  onMediaRoleChange,
                  library,
                }}
              />
            </div>
          </div>
        ) : (
          <MediaInputs
            {...{
              model,
              inputMode,
              media,
              onMediaAdd,
              onMediaRemove,
              onMediaRoleChange,
              library,
            }}
          />
        )}
        <div className="relative w-full">
          {mention && mentionMatches.length ? (
            <div
              role="listbox"
              aria-label="Bild erwähnen"
              className="flex flex-wrap gap-1.5 pb-2"
            >
              {mentionMatches.map((entry, index) => (
                <button
                  key={entry.item.id}
                  type="button"
                  role="option"
                  aria-selected={index === mention.index}
                  onMouseDown={(event) => {
                    event.preventDefault()
                    insertMention(entry.token)
                  }}
                  className={cn(
                    "flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-left text-xs",
                    index === mention.index
                      ? "border-primary/60 bg-primary/15 text-foreground"
                      : "border-white/10 bg-white/5 text-muted-foreground hover:bg-white/10"
                  )}
                >
                  <span className="size-6 shrink-0 overflow-hidden rounded-full bg-white/5">
                    <MediaPreview item={entry.item} />
                  </span>
                  <span
                    className="font-medium"
                    style={{
                      color: mentionColor(Number(entry.token.slice(5)) - 1),
                    }}
                  >
                    {entry.token}
                  </span>
                  {entry.item.role === "source" ? (
                    <span className="text-xs text-muted-foreground">
                      Quellbild
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
          {/* the only light area of the box: where one types */}
          <div
            ref={lightFieldRef}
            className="flex items-end gap-1 rounded-xl bg-white/[0.08] px-1.5 py-1 transition-colors focus-within:bg-white/[0.1]"
          >
            <div className="relative min-w-0 flex-1">
              {colored ? (
                <MentionHighlight text={prompt} scrollTop={fieldScroll} />
              ) : null}
              {waving ? <WavingPlaceholder text={shownPlaceholder} /> : null}
              <PromptBox.Field
                ref={fieldRef}
                placeholder={shownPlaceholder}
                // block: no gap under the textarea (an inline element sits on the text baseline)
                className={cn(
                  "block",
                  waving && "placeholder:text-transparent"
                )}
                onFocus={() => setFieldFocused(true)}
                aria-label={shownPlaceholder}
                value={prompt}
                onScroll={(event) =>
                  setFieldScroll(event.currentTarget.scrollTop)
                }
                // with coloured mentions the text itself is drawn underneath (see MentionHighlight)
                style={
                  colored
                    ? {
                        color: "transparent",
                        caretColor: "var(--hf-color-text-primary)",
                      }
                    : undefined
                }
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
                  onPromptChange(event.target.value)
                  const caret = event.target.selectionStart
                  const typed = /@(\w*)$/.exec(
                    event.target.value.slice(0, caret)
                  )
                  setMention(
                    typed && mentionables.length
                      ? {
                          start: caret - typed[0].length,
                          query: typed[1] ?? "",
                          index: 0,
                        }
                      : null
                  )
                }}
                onBlur={() => {
                  setMention(null)
                  setFieldFocused(false)
                }}
                onPaste={(event) => {
                  if (!onMediaDrop || !event.clipboardData.files.length) return
                  event.preventDefault()
                  void takeTransfer(event.clipboardData)
                }}
                onKeyDown={(event) => {
                  if (mention && mentionMatches.length) {
                    const count = mentionMatches.length
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault()
                      const step = event.key === "ArrowDown" ? 1 : count - 1
                      setMention({
                        ...mention,
                        index: (mention.index + step) % count,
                      })
                      return
                    }
                    if (event.key === "Enter" || event.key === "Tab") {
                      event.preventDefault()
                      insertMention(mentionMatches[mention.index]!.token)
                      return
                    }
                    if (event.key === "Escape") {
                      event.preventDefault()
                      setMention(null)
                      return
                    }
                  }
                  // Enter sends, Shift+Enter starts a new line (not while typing via an IME)
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault()
                    if (!generateDisabled) onGenerate()
                  }
                }}
              />
            </div>
            {/* right in the light field: the fold of the picture strip at the top, the wand at the
                bottom – the row under the field belongs to the settings, and Generate sits
                right beside the field (Hendrik 22.11.2026) */}
            {strip || canImprove ? (
              <div className="flex shrink-0 flex-col items-center justify-between self-stretch">
                {strip ? (
                  <StripFold
                    open={stripOpen}
                    count={media.length}
                    onToggle={() => setStripOpen((open) => !open)}
                  />
                ) : (
                  <span aria-hidden />
                )}
              {canImprove ? (
                <button
                  type="button"
                  onClick={() => void improve()}
                  disabled={improving || (!showsImproved && !prompt.trim())}
                  aria-label={
                    showsImproved ? "Zurück zu deinem Text" : "Prompt verbessern"
                  }
                  title={
                    improving
                      ? "Gemma 4 verbessert deinen Prompt …"
                      : showsImproved
                        ? "Zurück zu deinem Text"
                        : prompt.trim()
                          ? "Prompt verbessern – Gemma 4 macht deinen Text klarer und bildhafter (lokal)"
                          : "Prompt verbessern – schreib zuerst etwas ins Feld"
                  }
                  className={cn(
                    "mb-0.5 flex size-8 shrink-0 items-center justify-center rounded-full transition-[color,background-color,filter,opacity]",
                    showsImproved
                      ? "text-red-400 hover:bg-white/5"
                      : "text-primary hover:bg-white/5 hover:drop-shadow-[0_0_6px_color-mix(in_oklab,var(--primary)_60%,transparent)]",
                    "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:drop-shadow-none",
                    improving && "animate-pulse disabled:opacity-100"
                  )}
                >
                  {showsImproved ? (
                    <Undo2 className="size-4" />
                  ) : (
                    <WandSparkles className="size-4" />
                  )}
                </button>
              ) : null}
              </div>
            ) : null}
          </div>
        </div>
        {uploading ? (
          <p className="px-1 pb-1 text-q-caption-sm-medium text-muted-foreground">
            {uploading === 1
              ? "Bild wird hochgeladen …"
              : `${uploading} Dateien werden hochgeladen …`}
          </p>
        ) : null}
        {dropError ? (
          <p
            className="px-1 pb-1 text-q-caption-sm-medium text-q-state-error-fg"
            role="alert"
          >
            {dropError}
          </p>
        ) : null}
        {error != null ? (
          <p
            className="px-1 pb-1 text-q-caption-sm-medium text-q-state-error-fg"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        {notice}
        <PromptBox.Actions ref={actionsRef} className="flex-wrap">
          <ReferencePicker
            {...{ model, inputMode, media, onMediaAdd, library }}
            hidden={stripShown}
          />
          {model.surface === "code" && adjusting ? <AdjustingTab /> : null}
          <PillSelect
            label="Model"
            // just switched: the old name slides out, the green ring spins round two arrows
            // for a moment, then the new name slides in – this is another AI model now
            switchKey={model.id}
            switchGroup="model"
            // as wide as needed: the Stärken-Fächer sits right of the text instead of squeezing it
            popupClassName="w-max max-w-[calc(100vw-2rem)]"
            header={
              model.info?.runsOn === "local" ? (
                <ModelsFolderRow surface={model.surface} />
              ) : null
            }
            value={model.id}
            onValueChange={onModelChange}
            options={models.map((entry) => {
              const fit = modelFit(entry, vramGb, ramGb)
              const { name, suffix } = modelName(entry)
              return {
                value: entry.id,
                label: name,
                suffix,
                // Vivix: die Seite heißt schon Vivix-Cloud – im Dock nur „Vivix W1.2“ (Hendrik 09.12.2026)
                selectedLabel: entry.tool?.engine
                  ? `${entry.tool.engine} (${entry.info?.runsOn === "labor" ? "Labor" : "lokal"})`
                  : entry.info?.runsOn === "vivix"
                    ? name
                    : entry.label,
                description: entry.info?.unavailable ?? modelDescription(entry),
                extra: <CapabilityBubbles model={entry} />,
                aside: <StaerkenFaecher modelId={entry.id} />,
                disabled: Boolean(entry.info?.unavailable),
                hoverText: entry.info?.strengths ?? entry.tool?.hint,
                icon: (
                  <Crowned model={entry}>
                    {fit ? (
                      <FitRing fit={fit}>{modelIcon(entry)}</FitRing>
                    ) : (
                      modelIcon(entry)
                    )}
                  </Crowned>
                ),
              }
            })}
          />
          <LanguagePill model={model} />
          {vivixW12 ? (
            <VivixEingabe {...{ model, inputMode, media, onMediaChange }} />
          ) : null}
          {/* Video with sound (LTX-2.5): a loudspeaker right in the dock switches the sound on/off */}
          {model.settings.ton?.type === "boolean" ? (
            <SoundPill
              on={(settings.ton ?? model.settings.ton.default) !== false}
              onToggle={(on) => onSettingChange("ton", on)}
            />
          ) : null}
          {/* Qwen-Image 2.1: "Transparent" makes a PNG with a see-through background */}
          {model.settings.transparent?.type === "boolean" ? (
            <TransparentPill
              on={settings.transparent === true}
              onToggle={(on) => onSettingChange("transparent", on)}
            />
          ) : null}
          {/* The settings ticked in "Alle Einstellungen" (default: aspect ratio and
              resolution), each as its own pill. Code's kind (Website / Spiel / Code) has
              its own bar at the top of the page instead. */}
          {shownSettings
            .filter((key) => !(model.surface === "code" && key === "preset"))
            // own controls (Vivix: tempo under Generate, duration as a slider below)
            .filter((key) => !model.dockFixed?.includes(key))
            // Code: only the settings of the kind chosen above (Website, Spiel or Code)
            .filter(
              (key) =>
                model.surface !== "code" ||
                !CODE_SETTING_FOR[key] ||
                CODE_SETTING_FOR[key].includes(
                  String(settings.preset ?? "Website")
                )
            )
            // "Bild als Vorlage" (Z-Image, Krea 2): its strength only with a picture in; the
            // picture brings its own shape, so no aspect ratio then
            .filter((key) =>
              media.some((item) => item.role === "source") && !model.tool
                ? key !== "aspectRatio"
                : key !== "strength"
            )
            .map((key) => (
              <DockSetting
                key={key}
                name={key}
                field={model.settings[key]!}
                value={settings[key]}
                aspect={
                  settings.aspectRatio ??
                  (model.settings.aspectRatio?.type === "enum"
                    ? model.settings.aspectRatio.default
                    : undefined)
                }
                onChange={(value) => onSettingChange(key, value)}
              />
            ))}
          {model.dockFixed?.includes("duration") ? (
            <VivixDauer
              model={model}
              value={settings.duration}
              onChange={(value) => onSettingChange("duration", value)}
            />
          ) : null}
          {/* The workflow button unfolds the panel above the prompt (AI model, workflow,
              all settings); without one, the plain settings button. Tools like "remove
              background" have no settings: no empty dialog then. */}
          {workflow ? (
            <WorkflowButton
              open={panelOpen}
              onToggle={() =>
                setPanelArea((area) => (area === workArea ? null : workArea))
              }
            />
          ) : Object.keys(model.settings).length ? (
            <SettingsDialog
              model={model}
              values={settings}
              onChange={onSettingChange}
              trigger={
                <PromptBox.Pill
                  iconOnly
                  aria-label="Alle Einstellungen"
                  start={<Settings />}
                />
              }
            />
          ) : null}
        </PromptBox.Actions>
      </PromptBox.Body>
      {/* Generate at the bottom, its foot on the light field's foot, right beside the field */}
      <div
        ref={generateColumnRef}
        className="relative flex shrink-0 flex-col self-stretch max-sm:w-full"
      >
        <div
          className={cn(
            "mt-auto flex items-center max-sm:w-full",
            // Vivix: the picture field sits on Generate, as wide as it
            vivixW12 && "flex-col gap-2 max-sm:items-stretch"
          )}
        >
          {vivixW12 ? (
            <VivixBildfeld
              {...{ model, settings, inputMode, media, library, onMediaAdd, onMediaRemove }}
              unpassend={
                !!vivixBild &&
                !!target &&
                !!ratios[vivixBild.url] &&
                Math.abs(ratios[vivixBild.url]! / target - 1) > 0.03 &&
                keptShape.includes(vivixBild.url)
              }
              onAnpassen={() =>
                setKeptShape((urls) => urls.filter((url) => url !== vivixBild?.url))
              }
            />
          ) : null}
          <PromptBox.Generate
            className="max-sm:flex-1"
            cost={generating ? undefined : (vivixKnopf.cost ?? cost)}
            onClick={generating ? onCancel : onGenerate}
            disabled={canceling || (!generating && generateDisabled)}
            title={!generating && generateDisabled ? disabledReason : vivixKnopf.title}
          >
            {canceling ? (
              // the label fills the button's width; the long word gets a smaller size
              <span className="text-[0.62em]">Cancelling…</span>
            ) : generating ? (
              "Cancel"
            ) : (
              // Vivix: cost above, balance below, in stars
              (vivixKnopf.inhalt ?? "Generate")
            )}
          </PromptBox.Generate>
        </div>
        {vivixW12 ? (
          <div data-unter-generate>
            <VivixTempo
              {...{ model, settings, media }}
              onChange={(stufe) => onSettingChange("tempo", stufe)}
            />
          </div>
        ) : null}
      </div>
      {aside != null ? (
        <PromptBox.Aside
          // while a file is dragged over the dock the gauges slide in: room to drop it
          open={gaugesOpen && !dragging}
          onOpenChange={toggleGauges}
          // 24 px under the dock's edge + 12 + the gauges (210) + 8 + arrow (20) + 4
          width={278}
        >
          {aside}
        </PromptBox.Aside>
      ) : null}
    </PromptBox.Root>
  )
}
