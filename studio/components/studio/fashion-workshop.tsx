"use client"

import { useEffect, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent } from "react"
import { createPortal } from "react-dom"
import {
  Box,
  Camera,
  Check,
  Clapperboard,
  Cpu,
  Download,
  Eraser,
  ExternalLink,
  FileText,
  FlaskConical,
  FolderOpen,
  Layers,
  Loader2,
  Palette,
  Pause,
  Play,
  Plus,
  Rotate3d,
  RotateCcw,
  Ruler,
  Scissors,
  Settings,
  Shirt,
  SkipForward,
  Sparkles,
  Trash2,
  Undo2,
  User,
  Wand2,
  X,
  ZoomIn,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"

import {
  cancelGarment3d,
  cancelPattern,
  garment3dAction,
  getGenerationStatuses,
  loadGarment3dReady,
  loadGarment3dStatus,
  loadPatternStatus,
  makeProject,
  startGarment3d,
  startPattern,
} from "@/generation/actions"
import type { GenerationStatus } from "@/generation/platform"
import { isStatusFault, unknownToBridge } from "@/generation/status-fault"
import { getModel } from "@/generation/catalog"
import type { GenerationPlane, MediaItem } from "@/generation/catalog"
import {
  BLOCKS,
  BLOCK_ORDER,
  FLOWS,
  MAIN_FLOW,
  NAEHE,
  accepts,
  fabricFromProfile,
  makesLoop,
  newBlockId,
  patchWorkshopRun,
  runOrder,
  useFashionFlows,
  useWorkshopRun,
  type BlockJob,
  type BlockKind,
  type BlockQuestion,
  type BodyMeasures,
  type FabricChoice,
  type FabricGuess,
  type FabricPattern,
  type FabricProfile,
  type Flow,
  type FlowBlock,
  type FlowId,
  type FolderResult,
  type Garment3dResult,
  type GarmentKind,
  type Naehe,
  LICHT,
  type Licht,
  type SeriesLog,
  STAERKEN,
  WEGE,
  type Weg,
  type PatternResult,
  type PatternRoom,
  type PortType,
} from "@/lib/studio/fashion-flow"
import { downloadMedia } from "@/lib/studio/download-media"
import type { RunRecord } from "@/lib/studio/history"
import type { AssetLibraryItem, AssetSelection } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"
import { SystemGauges } from "@/components/studio/system-gauges"

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

import type { CardAction } from "./generation-card"
import { GenerationDetailModal } from "./generation-detail"
import type { GenerationDetailRow } from "./generation-detail"
import { MarchingBorder } from "./marching-border"
import { AssetLibraryModal } from "./asset-library"
import { useDropTarget } from "./tool-stage"
import {
  ProjectResult,
  ProjectsView,
  RecentProjects,
  useProjects,
} from "./workshop-projects"

/**
 * Fashion-Werkstatt: building blocks on a canvas, joined by dotted links that one draws from
 * a block's output (right) to the next one's input (left). "Ablauf starten" runs them in
 * order – the working block glows, dots run along its links – using the studio's own image
 * tools, so every picture also lands in the gallery. Links can be loosened (click) and drawn
 * anew, blocks skipped or removed, so a flow runs either way round.
 */

const ICONS: Record<BlockKind, LucideIcon> = {
  person: User,
  kleidung: Shirt,
  herausloesen: Layers,
  freistellen: Eraser,
  anprobe: Wand2,
  szene: Sparkles,
  steckbrief: FileText,
  schnittmuster: Ruler,
  kleidung3d: Rotate3d,
  mappe: Scissors,
  video: Clapperboard,
  ansichten: Box,
  sammelordner: FolderOpen,
  veredeln: Camera,
}

const WIDTH = 224
const HEADER = 40
/** where the pointer holds a building block taken from the list: on its icon in the header */
const GRAB = { x: 24, y: 20 }
const ROW = 28
/** centre of port row i, from the block's top edge (1px border + header + 2px gap) */
const portY = (i: number) => 1 + HEADER + 2 + i * ROW + ROW / 2

const TRY_ON =
  "The person from image 1 puts on the garment from image 2. Reproduce it faithfully – same cut, " +
  "length, color, fabric, pattern, print and details – fitted naturally to the body with realistic " +
  "folds; a short jacket stays short. It replaces only the garment it takes the place of, " +
  "completely: where that one was longer, show the person's own trousers or legs continuing " +
  "naturally – no leftover pieces of it. The person's trousers, shoes and every other piece of " +
  "clothing stay exactly as in image 1, in their own colors. Keep the face, hair, body, pose, " +
  "lighting and background of image 1."

const SCENE_DEFAULT = "Helles Fotostudio, weicher Schatten, Werbefoto"
const CLIP_DEFAULT =
  "Die Person bewegt sich leicht und lächelt, ruhige Kamerafahrt"
const CLIP_MODEL = "local-wan-2.2-5b"

/** "9:16", "16:9" or "1:1" – whichever fits the picture (the clip keeps its shape). */
function aspectOf(url: string): Promise<string> {
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = image
      resolve(h > 1.2 * w ? "9:16" : w > 1.2 * h ? "16:9" : "1:1")
    }
    image.onerror = () => resolve("16:9")
    image.src = url
  })
}

type Value = string | string[] | FabricProfile

function valueOf(block: FlowBlock): Value | undefined {
  if (block.off) return undefined
  if (BLOCKS[block.kind].many)
    return block.images?.length ? block.images : undefined
  if (BLOCKS[block.kind].inputs.length === 0) return block.image
  return block.result?.bilder ?? block.result?.bild ?? block.result?.text
}

/** The pictures that arrived at an input: several, one, or none. */
function listOf(value: Value | undefined): string[] {
  if (typeof value === "string") return [value]
  return Array.isArray(value) ? value : []
}

/** The Steckbrief that arrived at a text input – nothing else counts as one. */
function profileOf(value: Value | undefined): FabricProfile | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : undefined
}

/** Fotoserie: what each Sammelordner stands for – in this order they become @Bild2, @Bild3 … */
const SERIES_ROLES = ["person", "kleidung", "raum"] as const
type SeriesRole = (typeof SERIES_ROLES)[number]

/** One sentence per Sammelordner, German like the user's own words: the bridge translates the
    whole text once for the series (@Bild2 becomes "image 2"). `sheet`: several pictures on one
    sheet, `text`: what the user wrote into the Sammelordner. */
const SERIES_TEXT: Record<
  SeriesRole,
  (n: number, sheet: boolean, text: string) => string
> = {
  person: (n, sheet, text) =>
    `Die Person ist dieselbe wie auf @Bild${n}${sheet ? " (dieselbe Person aus mehreren Blickwinkeln)" : ""}: dasselbe Gesicht, dieselben Haare, dieselbe Figur${text ? ` – ${text}` : ""}.`,
  kleidung: (n, sheet, text) =>
    `Die Kleidung sieht genau so aus wie auf @Bild${n}${sheet ? " (dieselbe Kleidung aus mehreren Blickwinkeln)" : ""}: derselbe Schnitt, derselbe Stoff, dieselben Farben und Details${text ? ` – ${text}` : ""}.`,
  raum: (n, sheet, text) =>
    `Raum, Möbel und Gegenstände sehen genau so aus wie auf @Bild${n}${sheet ? " (mehrere Bilder davon)" : ""}${text ? ` – ${text}` : ""}.`,
}

/** A Sammelordner with words but no pictures yet: its words still count. */
/** The Sammelordner's name in the series' ZIP and its protocol. */
const SERIES_NAMES: Record<SeriesRole, string> = {
  person: "Model",
  kleidung: "Kleidung",
  raum: "Raum und Dinge",
}

const SERIES_WORDS: Record<SeriesRole, string> = {
  person: "Die Person",
  kleidung: "Die Kleidung",
  raum: "Raum und Gegenstände",
}

/** Fotoserie: a fresh random value for all its pictures. */
const newSeed = () => Math.floor(Math.random() * 2 ** 31)

function isFolder(value: unknown): value is FolderResult {
  const v = value as FolderResult | null
  return !!v && typeof v.pdf === "string" && typeof v.bild === "string"
}

/** The photo a flow started from: the nearest input block upstream (a person's photo first). */
function photoOf(flow: Flow, blockId: string): string | undefined {
  const seen = new Set<string>()
  const queue = [blockId]
  const found: FlowBlock[] = []
  while (queue.length) {
    const id = queue.shift()!
    for (const link of flow.links.filter((l) => l.to === id)) {
      if (seen.has(link.from)) continue
      seen.add(link.from)
      const from = flow.blocks.find((b) => b.id === link.from)
      if (!from) continue
      if (BLOCKS[from.kind].inputs.length === 0 && from.image) found.push(from)
      queue.push(from.id)
    }
  }
  return (found.find((b) => b.kind === "person") ?? found[0])?.image
}

function portCount(kind: BlockKind) {
  const spec = BLOCKS[kind]
  return Math.max(spec.inputs.length, spec.output ? 1 : 0)
}

function isFabric(value: unknown): value is FabricProfile {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as FabricProfile).teile)
  )
}

function isPattern(value: unknown): value is PatternResult {
  const pattern = value as PatternResult
  return (
    typeof value === "object" &&
    value !== null &&
    typeof pattern.bild === "string" &&
    typeof pattern.a4 === "string"
  )
}

function isGarment3d(value: unknown): value is Garment3dResult {
  const garment = value as Garment3dResult
  return (
    typeof value === "object" &&
    value !== null &&
    typeof garment.bild === "string" &&
    Array.isArray(garment.teile)
  )
}

type PatternState = {
  status?: string
  schritt?: string
  sekunden?: number
  ergebnis?: unknown
  fehler?: string
  /** "failed" for lack of graphics memory: what the bridge measured */
  platz?: PatternRoom
  /** 3D-Kleidung: the bridge's own measure from 0 to 1 (frames simulated, then Blender) */
  fortschritt?: number
}

/** "5:12 min" */
function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} min`
}

/** How the user answers a block's question – or, asked for fabric, what they picked. */
type Answer =
  | "nochmal"
  | "ueberspringen"
  | { stoffe: Partial<Record<GarmentKind, FabricChoice>> }

/** Steps outside the bridge's queue: their progress bar runs on an estimate (seconds) –
    how long the same step took last time, at first this. */
const ESTIMATED: Partial<Record<BlockKind, number>> = { steckbrief: 120 }

/** Steps whose progress the bridge measures itself (the 3D garment: frames simulated). */
const OWN_PROGRESS: BlockKind[] = ["kleidung3d"]

/** The user chose to leave a step out: the block says why, the flow goes on without it. */
class SkippedStep extends Error {}

/** How long a job's status may stay unanswered (studio or bridge restarting, network gone) before
    the step gives up on it and cancels it – until then it is asked on, the job runs on there. */
const PATIENCE_MS = 3 * 60_000
/** Answers missed in a row before the block says it hears nothing – one is nothing to report. */
const QUIET_AFTER = 3
const NO_ANSWER = "Keine Antwort von der Brücke – frage weiter …"
const GAVE_UP = `Die Brücke hat ${PATIENCE_MS / 60_000} Minuten lang nicht geantwortet – der Schritt wurde abgebrochen.`

/** How a studio job ended, as the bridge tells it: its picture or clip, else why not.
    Still waiting or running: nothing. */
function endOf(
  status: GenerationStatus
): { url: string } | { error: string } | undefined {
  if (status.status === "completed") {
    const url = status.images?.[0]?.url ?? status.video?.url
    return url ? { url } : { error: "Ist nicht gelungen." }
  }
  if (status.status === "nsfw") return { error: "Vom Inhaltsfilter blockiert" }
  if (status.status === "canceled") return { error: "Abgebrochen" }
  if (status.status === "failed")
    return {
      error:
        typeof status.error === "string" && status.error
          ? status.error
          : "Ist nicht gelungen.",
    }
  return undefined
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** A new id for a bridge call that can be stopped (1–80 of [0-9A-Za-z_-], new for every call). */
const newAuftrag = () =>
  `werkstatt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

const messageOf = (caught: unknown) =>
  caught instanceof Error ? caught.message : String(caught)

/** A call of the workshop that answers only when it is done (Gemma: up to two minutes) – through
    a route, not a server action, so it holds up no other action and can be stopped meanwhile. */
async function workshopCall(
  aktion:
    "steckbrief" | "anprobe-text" | "mappe" | "sammelordner" | "ansichten",
  body: Record<string, unknown>
): Promise<unknown> {
  const response = await fetch("/api/werkstatt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ aktion, ...body }),
  })
  const answer: unknown = await response.json().catch(() => null)
  if (!response.ok)
    throw new Error(
      (answer as { error?: string } | null)?.error ??
        `Die Anfrage an die Brücke ist gescheitert (${response.status}).`
    )
  return answer
}

/** Stops a job in the bridge – a queued request or a call sent with its `auftrag`. A route as
    well: as a server action it would wait behind the very call it stops. */
function cancelInBridge(auftrag: string) {
  void fetch("/api/abbrechen", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ auftrag }),
  }).catch(() => undefined)
}

/** What the browser and Next say in English, in German on the block. */
function reasonOf(caught: unknown): string {
  const said = messageOf(caught)
  if (/failed to fetch|fetch failed|networkerror|load failed/i.test(said))
    return "Keine Verbindung zum Studio – wurde es neu gestartet? Bitte noch einmal versuchen."
  if (/server components render|unexpected response/i.test(said))
    return "Die Brücke hat einen Fehler gemeldet – Näheres steht im Protokoll des Studios."
  if (/^invalid\b/i.test(said))
    return "Die Eingabe passt nicht (fehlt ein Bild?)."
  return said
}

type Linking = {
  from: string
  type: PortType
  x: number
  y: number
  /** started by a click (no drag): follows the pointer until the next click */
  sticky: boolean
}

/** A workflow whose canvas is not there (yet): nothing on it – one object, so the store's
    selector stays the same between renders. */
const EMPTY_FLOW: Flow = { blocks: [], links: [] }

export function FashionWorkshop({
  records,
  submit,
  cancel,
  library,
  upload,
}: {
  records: RunRecord[]
  submit: (plane: GenerationPlane) => Promise<RunRecord | null>
  cancel: (id: string) => Promise<void>
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
}) {
  const active = useFashionFlows((s) => s.active)
  const flow = useFashionFlows((s) => s.flows[s.active] ?? EMPTY_FLOW)
  const entry = useFashionFlows((s) => s.entries.find((e) => e.id === s.active))
  const mainTitle = useFashionFlows((s) => s.main.title)
  const { setActive, change, patchBlock, reset } = useFashionFlows()

  const [running, setRunning] = useState(false)
  // a flow stopped with "Anhalten": the big button says "Fortsetzen" instead of "Ablauf starten"
  const [pausedFlow, setPaused] = useState<FlowId | null>(null)
  // a reload forgets the state above, the stopped block keeps its red pause
  const paused =
    pausedFlow === active || flow.blocks.some((b) => b.status === "paused")
  const [linking, setLinking] = useState<Linking | null>(null)
  const [fabric, setFabric] = useState<FabricProfile | null>(null)
  // finished projects (folder PDF + ZIP); "Alle Projekte" shows them in place of the canvas
  const {
    projects,
    refresh: refreshProjects,
    remove: removeProject,
  } = useProjects()
  const [showProjects, setShowProjects] = useState(false)
  // another workflow opened from the sidebar: its canvas, not the list of all projects
  const [shownFlow, setShownFlow] = useState(active)
  if (shownFlow !== active) {
    setShownFlow(active)
    setShowProjects(false)
  }
  // after a run: bring its result into view once it is there
  const resultBox = useRef<HTMLDivElement>(null)
  const revealResult = useRef(false)
  const recordsRef = useRef(records)
  useEffect(() => {
    recordsRef.current = records
  }, [records])
  const stop = useRef(false)
  // calls without a job id that "Anhalten" lets go of at once (see stoppable)
  const onStop = useRef(new Set<() => void>())
  const job = useRef<string | null>(null)
  const patternJob = useRef<string | null>(null)
  const garmentJob = useRef<string | null>(null)
  // the halt of the latest render: the run keeps its stop function for the sidebar's X, and an old
  // halt would cancel with an old list of runs that does not know the jobs started since
  const haltRef = useRef<() => void>(() => undefined)
  // 3D-Kleidung needs its own environment (~/ki-studio/kleidung3d) and Blender: what this PC lacks
  const [missing3d, setMissing3d] = useState<string[]>([])
  const missing3dRef = useRef<string[]>([])
  useEffect(() => {
    let alive = true
    loadGarment3dReady()
      .then((answer) => {
        const fehlt = (answer as { fehlt?: unknown }).fehlt
        const list = Array.isArray(fehlt)
          ? fehlt.filter((item): item is string => typeof item === "string")
          : []
        missing3dRef.current = list
        if (alive) setMissing3d(list)
      })
      .catch(() => {
        // the bridge is not reachable: every step says so when it runs
      })
    return () => {
      alive = false
    }
  }, [])
  const unavailable3d = missing3d.length
    ? `Auf diesem PC nicht eingerichtet – es fehlt ${missing3d.join(", ")}.`
    : undefined
  const answers = useRef(new Map<string, (answer: Answer) => void>())
  const setDuration = useFashionFlows((s) => s.setDuration)
  const plane = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)

  const point = (clientX: number, clientY: number) => {
    const rect = plane.current!.getBoundingClientRect()
    return { x: clientX - rect.left, y: clientY - rect.top }
  }

  // ---- running ----------------------------------------------------------------------

  /** The block's job from before a reload – the bridge still computes it: the step waits for
      that one instead of starting a second. */
  const keptJob = (blockId: string, art: BlockJob["art"]) => {
    const kept = useFashionFlows
      .getState()
      .flows[active].blocks.find((b) => b.id === blockId)?.job
    return kept?.art === art ? kept.id : undefined
  }
  const keepJob = (blockId: string, kept: BlockJob | undefined) =>
    patchBlock(active, blockId, { job: kept })

  /** A bridge call that answers only when it is done (Gemma's Steckbrief and try-on instruction,
      the folder): "Anhalten" lets go of it at once – the block stops, its answer is no longer
      waited for. Sent with an `auftrag`, the bridge is told to stop it too (it answers 400
      „Abgebrochen.“, which then counts as stopped, not as an error). */
  function stoppable<T>(work: Promise<T>, auftrag?: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const quit = () => {
        reject(new Error("Angehalten"))
        if (auftrag) cancelInBridge(auftrag)
      }
      if (stop.current) quit()
      else {
        onStop.current.add(quit)
        void work
          .then(resolve, reject)
          .finally(() => onStop.current.delete(quit))
      }
    })
  }

  /** Until a studio job is through. Its run in the history says so; when there is none (yet, or
      after reloading) or it failed, the bridge itself is asked – a status poll that failed (the
      studio restarting: "Failed to fetch") must not end a step the bridge still computes. */
  async function waitFor(blockId: string, requestId: string): Promise<string> {
    let asked = Date.now()
    let since: number | undefined
    let missed = 0
    for (;;) {
      if (stop.current) throw new Error("Angehalten")
      const record = recordsRef.current.find((r) => r.requestId === requestId)
      if (record?.status === "completed" && record.urls[0])
        return record.urls[0]
      if (record?.status !== "running" && Date.now() - asked >= 4000) {
        asked = Date.now()
        const [answer] = await getGenerationStatuses({
          requestIds: [requestId],
        }).catch((caught: unknown) => [{ requestId, error: messageOf(caught) }])
        if (stop.current) throw new Error("Angehalten")
        if (answer && "status" in answer) {
          if (missed >= QUIET_AFTER)
            patchBlock(active, blockId, { progress: undefined })
          since = undefined
          missed = 0
          const end = endOf(answer.status)
          if (end && "url" in end) return end.url
          if (end) throw new Error(end.error)
        } else {
          const said = answer?.error ?? ""
          if (unknownToBridge(said)) throw new Error(said)
          since ??= Date.now()
          if (Date.now() - since > PATIENCE_MS) {
            cancelInBridge(requestId)
            throw new Error(GAVE_UP)
          }
          if (++missed >= QUIET_AFTER)
            patchBlock(active, blockId, { progress: NO_ANSWER })
        }
      }
      await pause(500)
    }
  }

  /** One status answer of a ChatGarment or 3D job. A failed call (the studio or the bridge
      restarting, the network gone) does not end the step: it is asked again – up to PATIENCE_MS,
      then the job is cancelled, else it would compute on unseen. */
  async function statusOf(
    blockId: string,
    load: () => Promise<unknown>,
    cancelJob: () => Promise<unknown>
  ): Promise<PatternState> {
    let since: number | undefined
    for (let missed = 1; ; missed++) {
      try {
        const answer = await load()
        // the bridge's own reason why asking failed (see status-fault) – handled as below
        if (isStatusFault(answer)) throw new Error(answer.fehler)
        return answer as PatternState
      } catch (caught) {
        if (stop.current) throw new Error("Angehalten")
        const said = messageOf(caught)
        if (unknownToBridge(said)) throw new Error(said)
        since ??= Date.now()
        if (Date.now() - since > PATIENCE_MS) {
          void cancelJob().catch(() => undefined)
          throw new Error(GAVE_UP)
        }
        if (missed >= QUIET_AFTER)
          patchBlock(active, blockId, { progress: NO_ANSWER })
        await pause(3000)
      }
    }
  }

  /** Shows the question on the block and waits for one of its buttons. */
  function ask(blockId: string, question: BlockQuestion): Promise<Answer> {
    patchBlock(active, blockId, {
      status: "question",
      question,
      progress: undefined,
    })
    return new Promise((resolve) => answers.current.set(blockId, resolve))
  }

  const answer = (blockId: string, choice: Answer) => {
    const resolve = answers.current.get(blockId)
    answers.current.delete(blockId)
    resolve?.(choice)
  }

  /** The current step's job in the bridge's queue: the sidebar shows its progress, and a studio
      run started here belongs to the workshop, not to "Bild". */
  const trackJob = (requestId: string, runId?: string) =>
    patchWorkshopRun((run) => ({
      step: run.step && { ...run.step, requestId },
      runIds: runId ? [...run.runIds, runId] : run.runIds,
    }))

  /** One ChatGarment job in the bridge's queue, until it is finished or failed. In the workshop
      the pattern has the card to itself: the bridge pauses ComfyUI and Ollama for it. */
  async function patternJobRun(
    blockId: string,
    url: string,
    options: { masse?: BodyMeasures; naht?: number; ablauf: FlowId }
  ): Promise<PatternState> {
    let id = keptJob(blockId, "schnitt")
    if (!id) {
      if (stop.current) throw new Error("Angehalten")
      const started = (await startPattern(url, true, options)) as {
        id?: string
      }
      if (!started?.id) throw new Error("ChatGarment konnte nicht starten.")
      id = started.id
      keepJob(blockId, { art: "schnitt", id })
    }
    const jobId = id
    patternJob.current = jobId
    trackJob(jobId)
    if (stop.current) haltRef.current() // stopped while it was starting: cancel it right away
    try {
      for (;;) {
        await pause(1500)
        const state = await statusOf(
          blockId,
          () => loadPatternStatus(jobId),
          () => cancelPattern(jobId)
        )
        if (state.status === "canceled" || stop.current)
          throw new Error("Angehalten")
        if (
          state.status === "completed" ||
          state.status === "failed" ||
          state.status === "permission"
        )
          return state
        patchBlock(active, blockId, {
          progress:
            (state.schritt ?? "läuft") +
            (state.sekunden ? ` · ${state.sekunden} s` : ""),
        })
      }
    } finally {
      patternJob.current = null
      keepJob(blockId, undefined)
    }
  }

  /** One 3D-Kleidung job: GarmentCode's cloth simulation on the processor, then Blender in the
      bridge's queue – until it is finished or failed. Its progress comes from the bridge. */
  async function garmentJobRun(
    blockId: string,
    body: Record<string, unknown>
  ): Promise<PatternState> {
    let id = keptJob(blockId, "kleidung3d")
    if (!id) {
      if (stop.current) throw new Error("Angehalten")
      const started = (await startGarment3d(body)) as { id?: string }
      if (!started?.id) throw new Error("Die 3D-Kleidung konnte nicht starten.")
      id = started.id
      keepJob(blockId, { art: "kleidung3d", id })
    }
    const jobId = id
    garmentJob.current = jobId
    if (stop.current) haltRef.current() // stopped while it was starting: cancel it right away
    try {
      for (;;) {
        await pause(2000)
        const state = await statusOf(
          blockId,
          () => loadGarment3dStatus(jobId),
          () => cancelGarment3d(jobId)
        )
        if (state.status === "canceled" || stop.current)
          throw new Error("Angehalten")
        if (state.status === "completed" || state.status === "failed")
          return state
        patchBlock(active, blockId, {
          progress:
            (state.schritt ?? "läuft") +
            (state.sekunden ? ` · ${clock(state.sekunden)}` : ""),
        })
        const value = state.fortschritt
        if (value !== undefined)
          patchWorkshopRun((run) => ({
            step: run.step && { ...run.step, progress: value },
          }))
      }
    } finally {
      garmentJob.current = null
      keepJob(blockId, undefined)
    }
  }

  function tool(
    blockId: string,
    toolId: string,
    source: string,
    references: string[],
    prompt: string,
    translate: boolean,
    overrides: Record<string, unknown> = {},
    seed?: number
  ): Promise<string> {
    const item = (url: string, role: MediaItem["role"]): MediaItem => ({
      id: url,
      url,
      role,
      kind: "image",
    })
    return generate(
      blockId,
      `local-tool-${toolId}`,
      {
        source: [item(source, "source")],
        ...(references.length
          ? { reference: references.map((url) => item(url, "reference")) }
          : {}),
      },
      prompt,
      translate,
      overrides,
      seed
    )
  }

  /** One job of a studio model in the bridge's queue, with the model's default settings. */
  async function generate(
    blockId: string,
    modelId: string,
    media: GenerationPlane["media"],
    prompt: string,
    translate: boolean,
    overrides: Record<string, unknown> = {},
    /** a fixed random value (Fotoserie) – not a setting, the studio would drop it */
    seed?: number
  ): Promise<string> {
    const defaults = Object.fromEntries(
      Object.entries(getModel(modelId).settings).map(([key, field]) => [
        key,
        field.default,
      ])
    )
    let requestId = keptJob(blockId, "studio")
    if (!requestId) {
      if (stop.current) throw new Error("Angehalten")
      const record = await submit({
        model: modelId,
        prompt: { text: prompt },
        media,
        settings: { ...defaults, ...overrides },
        translate,
        ...(seed !== undefined ? { seed } : {}),
      })
      if (!record)
        throw new Error("Konnte nicht starten – läuft die ComfyUI-Brücke?")
      requestId = record.requestId
      keepJob(blockId, { art: "studio", id: requestId })
    }
    job.current = requestId
    trackJob(requestId, requestId)
    if (stop.current) haltRef.current() // stopped while it was starting: cancel it right away
    try {
      return await waitFor(blockId, requestId)
    } finally {
      job.current = null
      keepJob(blockId, undefined)
    }
  }

  /** Fotoserie: one photo per 3D view, all with the same references and the same random value.
      `made`: the photos of an interrupted run – it carries on after them. */
  async function series(
    block: FlowBlock,
    input: Record<string, Value | undefined>,
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const views = listOf(input.ansichten)
    if (!views.length)
      throw new Error("Bitte zuerst die 3D-Ansichten hinzufügen.")
    if (block.weg === "krea") return kreaSeries(block, views, sources, made)
    // FLUX.2 Klein takes four pictures: the view and one per Sammelordner – several pictures of
    // one Sammelordner come together on a sheet
    const references: string[] = []
    const sentences: string[] = []
    const vorlagen: SeriesLog["vorlagen"] = []
    for (const role of SERIES_ROLES) {
      const pictures = listOf(input[role])
      const from = sources[role]
      const text =
        from?.kind === "sammelordner" ? (from.prompt?.trim() ?? "") : ""
      if (!pictures.length) {
        if (text) sentences.push(`${SERIES_WORDS[role]}: ${text}.`)
        continue
      }
      let url = pictures[0]
      if (pictures.length > 1) {
        patchBlock(active, block.id, {
          progress: "legt die Bilder der Sammelordner zusammen",
        })
        const auftrag = newAuftrag()
        const sheet = (await stoppable(
          workshopCall("sammelordner", { urls: pictures, auftrag }),
          auftrag
        )) as { url?: string } | null
        if (!sheet?.url)
          throw new Error(
            "Die Bilder des Sammelordners ließen sich nicht zusammenlegen."
          )
        url = sheet.url
      }
      references.push(url)
      vorlagen.push({ rolle: SERIES_NAMES[role], url, text })
      sentences.push(
        SERIES_TEXT[role](references.length + 1, pictures.length > 1, text)
      )
    }
    const extra = block.prompt?.trim()
    if (extra) sentences.push(extra)
    // kept on the block: a re-run or "Fortsetzen" gives matching pictures
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })
    const licht = block.licht ?? "wie 3D"
    const naehe = block.naehe ?? "nah"
    const protokoll: SeriesLog = {
      ansichten: views,
      vorlagen,
      prompt: sentences.join(" "),
      naehe,
      licht,
      seed,
      weg: "flux",
    }
    const done = made.slice(0, views.length)
    // Gemma says once for every view which way the person faces and how close it is – the bridge puts
    // it into each picture's instruction (front and back view look alike to the picture model). Without
    // Gemma the series runs without those sentences.
    if (done.length < views.length) {
      patchBlock(active, block.id, {
        progress: "Gemma schaut sich die Ansichten an",
      })
      const auftrag = newAuftrag()
      await stoppable(
        workshopCall("ansichten", { urls: views.slice(done.length), auftrag }),
        auftrag
      ).catch(() => null)
    }
    for (let i = done.length; i < views.length; i++) {
      if (stop.current) throw new Error("Angehalten")
      patchBlock(active, block.id, {
        progress: `Ansicht ${i + 1} von ${views.length}`,
      })
      done.push(
        await tool(
          block.id,
          "veredeln",
          views[i],
          references,
          sentences.join(" "),
          true,
          { naehe, licht },
          seed
        )
      )
      // shown while it works – and kept when it is stopped, "Fortsetzen" goes on from here
      patchBlock(active, block.id, {
        result: { bilder: [...done], bild: done[0], protokoll },
      })
    }
    return { bilder: done, bild: done[0], protokoll }
  }

  /** Fotoserie the professor's way: every 3D view through Krea 2 "Bild als Vorlage" at one low
      strength – the render stays, only more photographic. No reference pictures (Krea takes
      none): the Sammelordner add only their words. */
  async function kreaSeries(
    block: FlowBlock,
    views: string[],
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const sentences = [KREA_BASE]
    for (const role of SERIES_ROLES) {
      const from = sources[role]
      const text =
        from?.kind === "sammelordner" ? (from.prompt?.trim() ?? "") : ""
      if (text) sentences.push(`${SERIES_WORDS[role]}: ${text}.`)
    }
    const extra = block.prompt?.trim()
    if (extra) sentences.push(extra)
    const licht = block.licht ?? "wie 3D"
    if (LICHT_TEXT[licht]) sentences.push(LICHT_TEXT[licht])
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })
    const staerke = block.staerke ?? 0.3
    const prompt = sentences.join(" ")
    const protokoll: SeriesLog = {
      ansichten: views,
      vorlagen: [],
      prompt,
      naehe: block.naehe ?? "nah",
      licht,
      seed,
      weg: "krea",
      staerke,
    }
    const done = made.slice(0, views.length)
    for (let i = done.length; i < views.length; i++) {
      if (stop.current) throw new Error("Angehalten")
      patchBlock(active, block.id, {
        progress: `Ansicht ${i + 1} von ${views.length} (Krea 2, Stärke ${staerke})`,
      })
      done.push(
        await generate(
          block.id,
          "local-krea-2",
          {
            source: [
              { id: views[i], url: views[i], role: "source", kind: "image" },
            ],
          },
          prompt,
          true,
          { strength: staerke },
          seed
        )
      )
      patchBlock(active, block.id, {
        result: { bilder: [...done], bild: done[0], protokoll },
      })
    }
    return { bilder: done, bild: done[0], protokoll }
  }

  async function perform(
    block: FlowBlock,
    input: Record<string, Value | undefined>,
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const picture = (key: string) => {
      const value = input[key]
      if (typeof value !== "string")
        throw new Error("Hier braucht es ein Bild als Eingang.")
      return value
    }
    switch (block.kind) {
      case "veredeln":
        return series(block, input, sources, made)
      case "herausloesen":
        return {
          bild: await tool(block.id, "fashion", picture("bild"), [], "", false),
        }
      case "freistellen":
        return {
          bild: await tool(
            block.id,
            "freistellen",
            picture("bild"),
            [],
            "",
            false
          ),
        }
      case "anprobe": {
        // the small picture model follows concrete names, not rules: Gemma names first what
        // the garment replaces and what stays; without Gemma the general instruction.
        // Reloaded while the picture was made: Gemma is not asked again
        let named: { anweisung?: string } | null = null
        if (!keptJob(block.id, "studio")) {
          patchBlock(active, block.id, {
            progress: "Gemma schaut sich beide Bilder an",
          })
          const auftrag = newAuftrag()
          named = (await stoppable(
            workshopCall("anprobe-text", {
              person: picture("person"),
              kleidung: picture("kleidung"),
              auftrag,
            }).catch(() => null),
            auftrag
          )) as { anweisung?: string } | null
          patchBlock(active, block.id, { progress: undefined })
        }
        return {
          bild: await tool(
            block.id,
            "bearbeiten",
            picture("person"),
            [picture("kleidung")],
            named?.anweisung || TRY_ON,
            false
          ),
        }
      }
      case "szene":
        return {
          bild: await tool(
            block.id,
            "hintergrund",
            picture("bild"),
            [],
            block.prompt?.trim() || SCENE_DEFAULT,
            true
          ),
        }
      case "schnittmuster": {
        // runs in the bridge's queue (about two minutes). Before loading the model the bridge
        // measures the graphics memory – only other programs can stand in the way
        for (;;) {
          const state = await patternJobRun(block.id, picture("bild"), {
            masse: block.masse,
            naht: block.naht ?? 1,
            ablauf: active,
          })
          if (state.status === "completed") {
            if (!isPattern(state.ergebnis))
              throw new Error("Das Schnittmuster kam unvollständig an.")
            return { bild: state.ergebnis.bild, pattern: state.ergebnis }
          }
          if (!state.platz)
            throw new Error(state.fehler ?? "ChatGarment ist gescheitert.")
          const choice = await ask(block.id, {
            platz: state.platz,
            text: state.fehler,
          })
          if (stop.current) throw new Error("Angehalten")
          if (choice === "ueberspringen")
            throw new SkippedStep(
              "Übersprungen, weil andere Programme den Grafikspeicher belegt haben. Mit ▶ „Nur diesen Schritt ausführen“ kannst du es später nachholen."
            )
          patchBlock(active, block.id, {
            status: "running",
            question: undefined,
            progress: undefined,
          })
        }
      }
      case "kleidung3d": {
        // the pattern block's own data – the pieces and seams the PDFs are drawn from –, not its picture
        const pattern = sources.schnitt?.result?.pattern
        if (!pattern)
          throw new Error(
            "Hier gehört der Ausgang eines „Schnittmuster“-Bausteins hin."
          )
        // the fabric per garment: what the user picked, else what the Steckbrief says –
        // and what neither knows, the block asks for (red, with the choice inside it)
        const garments = garmentsOf(
          useFashionFlows.getState().flows[active],
          block
        )
        const profile = profileOf(input.text)
        const guesses = profile ? fabricFromProfile(profile, garments) : {}
        const stoffe: Partial<Record<GarmentKind, FabricChoice>> = {}
        const open: NonNullable<BlockQuestion["stoff"]> = []
        // reloaded while the bridge simulated: its job is waited for, nothing is asked again
        if (!keptJob(block.id, "kleidung3d"))
          for (const g of garments) {
            const chosen = clothOf(block, guesses, g.kind)
            if (chosen) stoffe[g.kind] = chosen
            else open.push({ ...g, guess: guesses[g.kind] ?? {} })
          }
        if (open.length) {
          const names = open.map((g) => `„${g.name}“`).join(" und ")
          const reply = await ask(block.id, {
            stoff: open,
            text: profile
              ? `Im Stoff-Steckbrief steht zu ${names} nichts Eindeutiges.`
              : sources.text
                ? "Der Stoff-Steckbrief hat nichts geliefert."
                : "Kein Stoff-Steckbrief angeschlossen.",
          })
          if (stop.current) throw new Error("Angehalten")
          if (typeof reply !== "object")
            throw new SkippedStep(
              "Übersprungen, ohne Stoff. Mit ▶ „Nur diesen Schritt ausführen“ kannst du es nachholen."
            )
          Object.assign(stoffe, reply.stoffe)
          // kept on the block: the next run does not ask again
          patchBlock(active, block.id, {
            stoffe: { ...block.stoffe, ...reply.stoffe },
            status: "running",
            question: undefined,
          })
        }
        const state = await garmentJobRun(block.id, {
          schnitt: pattern,
          stoffe,
          ablauf: active,
        })
        if (state.status !== "completed" || !isGarment3d(state.ergebnis))
          throw new Error(state.fehler ?? "Die 3D-Kleidung ist nicht gelungen.")
        return { bild: state.ergebnis.bild, kleidung3d: state.ergebnis }
      }
      case "mappe": {
        // whatever is connected and arrived; the pattern comes whole from its block
        const auftrag = newAuftrag()
        const folder = await stoppable(
          workshopCall("mappe", {
            auftrag,
            kleidung: typeof input.bild === "string" ? input.bild : undefined,
            steckbrief: profileOf(input.text),
            schnitt: sources.schnitt?.result?.pattern,
            drei_d: sources.drei_d?.result?.kleidung3d,
            foto: photoOf(useFashionFlows.getState().flows[active], block.id),
            ablauf: active,
          }),
          auftrag
        )
        if (!isFolder(folder))
          throw new Error("Die Mappe kam unvollständig an.")
        return { bild: folder.bild, mappe: folder }
      }
      case "video": {
        // Wan 2.2 animates the picture: same shape as the picture, 5 seconds in 480p
        const start = picture("bild")
        const clip = await generate(
          block.id,
          CLIP_MODEL,
          { start: [{ id: start, url: start, role: "start", kind: "image" }] },
          block.prompt?.trim() || CLIP_DEFAULT,
          true,
          {
            aspectRatio: await aspectOf(start),
            resolution: "480p",
            duration: 5,
          }
        )
        return { video: clip }
      }
      case "steckbrief": {
        const auftrag = newAuftrag()
        const answer = await stoppable(
          workshopCall("steckbrief", { url: picture("bild"), auftrag }),
          auftrag
        )
        if (!isFabric(answer))
          throw new Error("Der Steckbrief kam unvollständig an.")
        return { text: answer }
      }
      default:
        throw new Error("Dieser Baustein rechnet noch nicht.")
    }
  }

  /** `resume`: after "Anhalten" – finished steps keep their results, the rest runs on */
  async function run(only?: string, resume = false) {
    const id = active
    const state = () => useFashionFlows.getState().flows[id]
    stop.current = false
    setPaused(null)
    setRunning(true)
    change(id, (f) => ({
      ...f,
      // a single step remembers it is one: stopped, "Fortsetzen" runs only it again
      onlyStep: only,
      blocks:
        only || resume
          ? f.blocks
          : f.blocks.map((b) => ({
              ...b,
              status: "idle",
              error: undefined,
              job: undefined,
              result: BLOCKS[b.kind].inputs.length ? undefined : b.result,
            })),
    }))
    const order = runOrder(state()).filter((b) => !only || b.id === only)
    // the steps that will compute – the sidebar counts them ("1 von 3")
    const computes = (b: FlowBlock) => {
      const spec = BLOCKS[b.kind]
      return (
        spec.inputs.length > 0 &&
        spec.inputs.some(
          (p) =>
            !p.optional &&
            state().links.some((l) => l.to === b.id && l.port === p.id)
        ) &&
        !b.off &&
        !b.skip &&
        !spec.soon &&
        !(b.kind === "kleidung3d" && missing3dRef.current.length) &&
        !(resume && b.status === "done")
      )
    }
    const counted = new Set(order.filter(computes).map((b) => b.id))
    let made = 0
    useWorkshopRun.setState({
      run: {
        total: counted.size,
        done: 0,
        step: null,
        runIds: [],
        stop: () => haltRef.current(),
      },
    })

    const step = async (planned: FlowBlock) => {
      const current = state()
      const block = current.blocks.find((b) => b.id === planned.id)
      if (!block) return
      const spec = BLOCKS[block.kind]
      // carrying on after a pause: what is finished stays as it is
      if (resume && block.status === "done") return
      const patch = (p: Partial<FlowBlock>) => patchBlock(id, block.id, p)
      const linked = (port: string) =>
        current.links.find((l) => l.to === block.id && l.port === port)
      const input: Record<string, Value | undefined> = {}
      const sources: Record<string, FlowBlock | undefined> = {}
      for (const port of spec.inputs) {
        const link = linked(port.id)
        const from = link && current.blocks.find((b) => b.id === link.from)
        // a block switched off gives nothing on – not even what it made before it was
        sources[port.id] = from && !from.off ? from : undefined
        input[port.id] = from ? valueOf(from) : undefined
      }

      if (spec.inputs.length === 0) {
        // an empty Sammelordner is fine: the series runs without it
        const used =
          block.kind !== "sammelordner" &&
          current.links.some((l) => l.from === block.id)
        patch(
          (spec.many ? block.images?.length : block.image)
            ? { status: "done", error: undefined }
            : used
              ? {
                  status: "error",
                  error: spec.many
                    ? "Bitte zuerst Bilder hinzufügen."
                    : "Bitte zuerst ein Bild hinzufügen.",
                }
              : { status: "idle", error: undefined }
        )
        return
      }
      if (spec.inputs.every((port) => port.optional || !linked(port.id))) {
        patch({ status: "idle", error: undefined })
        return
      }
      if (block.off) {
        patch({ status: "off", error: undefined, result: undefined })
        return
      }
      // a block with optional inputs only waits when nothing at all arrived
      const waiting = spec.optional
        ? spec.inputs.every((p) => !input[p.id]) &&
          spec.inputs.find((p) => linked(p.id))
        : spec.inputs.find((p) => !p.optional && linked(p.id) && !input[p.id])
      if (waiting) {
        const from = current.blocks.find(
          (b) => b.id === linked(waiting.id)!.from
        )
        patch({
          status: "blocked",
          error: from?.off
            ? `„${BLOCKS[from.kind].title}“ ist ausgeschaltet.`
            : from?.status === "skipped"
              ? `„${BLOCKS[from.kind].title}“ wurde übersprungen.`
              : "Wartet auf den Schritt davor.",
          result: undefined,
        })
        return
      }
      if (block.skip) {
        const through = spec.inputs.find(
          (p) => p.type === spec.output && input[p.id]
        )
        const value = through ? input[through.id] : undefined
        patch({
          status: "skipped",
          error: undefined,
          result:
            typeof value === "string"
              ? { bild: value }
              : Array.isArray(value)
                ? { bilder: value, bild: value[0] }
                : value
                  ? { text: value }
                  : undefined,
        })
        return
      }
      if (spec.soon) {
        patch({ status: "soon", error: undefined })
        return
      }
      if (block.kind === "kleidung3d" && missing3dRef.current.length) {
        patch({
          status: "blocked",
          error: `Auf diesem PC nicht eingerichtet – es fehlt ${missing3dRef.current.join(", ")}.`,
          result: undefined,
        })
        return
      }
      const missing =
        !spec.optional && spec.inputs.find((p) => !p.optional && !linked(p.id))
      if (missing) {
        patch({
          status: "error",
          error: `Eingang „${missing.label}“ ist nicht verbunden.`,
        })
        return
      }
      // reloaded in the middle of this step: its job in the bridge is taken up again (see keptJob);
      // any other run starts a job of its own
      patch({
        status: "running",
        error: undefined,
        progress: undefined,
        job: resume && block.status === "running" ? block.job : undefined,
      })
      const started = Date.now()
      const estimate =
        useFashionFlows.getState().durations[block.kind] ??
        ESTIMATED[block.kind]
      patchWorkshopRun(() => ({ step: { id: `${block.id}-${started}` } }))
      const ticker =
        estimate && !OWN_PROGRESS.includes(block.kind)
          ? window.setInterval(
              () =>
                patchWorkshopRun((run) => ({
                  step: run.step && {
                    ...run.step,
                    progress: Math.min(
                      0.97,
                      (Date.now() - started) / (estimate * 1000)
                    ),
                  },
                })),
              1000
            )
          : undefined
      // a photo series stopped (or reloaded) half way carries on after the photos it has; any
      // other run of it starts anew
      const partial =
        block.kind === "veredeln" &&
        (block.status === "paused" ||
          block.status === "running" ||
          block.status === "error")
          ? (block.result?.bilder ?? [])
          : []
      try {
        const result = await perform(block, input, sources, partial)
        setDuration(block.kind, Math.round((Date.now() - started) / 1000))
        patch({
          status: "done",
          result,
          progress: undefined,
          question: undefined,
        })
        made += 1
      } catch (caught) {
        // the photos a series made so far stay – it carries on after them
        const kept = block.kind === "veredeln" ? {} : { result: undefined }
        // stopped with "Anhalten": a pause, not an error – "Fortsetzen" runs it again
        patch(
          stop.current
            ? {
                status: "paused",
                progress: undefined,
                question: undefined,
                ...kept,
                error: undefined,
                job: undefined,
              }
            : {
                status: caught instanceof SkippedStep ? "skipped" : "error",
                progress: undefined,
                question: undefined,
                ...kept,
                error: reasonOf(caught),
                job: undefined,
              }
        )
      } finally {
        window.clearInterval(ticker)
      }
    }

    try {
      for (const planned of order) {
        if (stop.current) break
        await step(planned)
        if (counted.has(planned.id))
          patchWorkshopRun((run) => ({ done: run.done + 1, step: null }))
      }
      if (made && !stop.current) await saveFlowProject(id)
      if (stop.current && !only) setPaused(id)
    } finally {
      useWorkshopRun.setState({ run: null })
      setRunning(false)
      revealResult.current = true
      void refreshProjects()
    }
  }

  /** A flow without a tailor's folder (try-on, own flow) still ends as a project: its target –
      the last finished picture and, if there is one, the clip. */
  async function saveFlowProject(flowId: FlowId) {
    const flow = useFashionFlows.getState().flows[flowId]
    const done = [...flow.blocks]
      .filter((b) => !b.off && b.status === "done")
      .sort((a, b) => a.x - b.x || a.y - b.y)
    // the folder and the pattern make their own projects
    if (done.some((b) => b.result?.mappe || b.result?.pattern)) return
    // a photo series: all its photos together (a ZIP), the first one as the cover
    const made = done.filter((b) => b.result?.bilder?.length).at(-1)?.result
    const serie = made?.bilder
    if (serie) {
      const log = made?.protokoll
      try {
        await makeProject({
          ablauf: flowId,
          titel: `Fotoserie – ${serie.length} ${serie.length === 1 ? "Ansicht" : "Ansichten"}`,
          bilder: serie,
          ...(log
            ? {
                ansichten: log.ansichten,
                vorlagen: log.vorlagen,
                protokoll: {
                  prompt: log.prompt,
                  naehe: log.naehe,
                  licht: log.licht,
                  seed: log.seed,
                  weg: log.weg,
                  staerke: log.staerke,
                },
              }
            : {}),
        })
      } catch {
        // the photos are in the gallery anyway; only the project is missing
      }
      return
    }
    const last = (pick: (b: FlowBlock) => string | undefined) =>
      done
        .filter((b) => BLOCKS[b.kind].inputs.length > 0)
        .map(pick)
        .filter((url): url is string => !!url)
        .at(-1)
    const bild = last((b) => b.result?.bild)
    if (!bild) return
    const scene = flow.blocks.find((b) => b.kind === "szene")?.prompt?.trim()
    const base =
      flowId === "anprobe"
        ? "Anprobe"
        : flowId === MAIN_FLOW
          ? "Eigener Ablauf"
          : (useFashionFlows.getState().entries.find((e) => e.id === flowId)
              ?.title ?? "Eigener Ablauf")
    try {
      await makeProject({
        ablauf: flowId,
        titel: scene ? `${base} – ${scene}` : base,
        bild,
        video: last((b) => b.result?.video),
      })
    } catch {
      // the picture is in the gallery anyway; only the project is missing
    }
  }

  const halt = () => {
    stop.current = true
    // Steckbrief, folder, Gemma's try-on instruction: the block stops now, not when Gemma is done
    for (const quit of [...onStop.current]) quit()
    if (job.current) {
      const requestId = job.current
      const record = recordsRef.current.find((r) => r.requestId === requestId)
      // a job taken up again after reloading, or whose status poll failed, is not running in the
      // history – useRuns' cancel would leave it alone
      if (record?.status === "running") void cancel(record.id)
      else cancelInBridge(requestId)
    }
    if (patternJob.current) void cancelPattern(patternJob.current)
    if (garmentJob.current) void cancelGarment3d(garmentJob.current)
    for (const blockId of [...answers.current.keys()])
      answer(blockId, "ueberspringen")
  }
  useEffect(() => {
    haltRef.current = halt
  })

  // reloaded in the middle of a run: the bridge computes the step's job on – the run carries on
  // with it (in the flow it was in), instead of leaving it to compute unseen. Not when a run of
  // this tab is still going (the workshop was only left and opened again)
  const resumed = useRef(false)
  useEffect(() => {
    if (resumed.current || running) return
    if (!useFashionFlows.persist.hasHydrated()) return
    if (useWorkshopRun.getState().run) {
      resumed.current = true
      return
    }
    const flows = useFashionFlows.getState().flows
    const busy = Object.keys(flows).find((f) =>
      flows[f]!.blocks.some((b) => b.status === "running" && b.job)
    )
    if (busy && busy !== active) return setActive(busy)
    resumed.current = true
    // started after this render, not inside the effect
    if (busy) window.setTimeout(() => void run(flows[busy]!.onlyStep, true))
  })

  /** "Abbrechen" after a pause: what the run made is dropped, every block waits again */
  const discard = () => {
    setPaused(null)
    change(active, (f) => ({
      ...f,
      onlyStep: undefined,
      blocks: f.blocks.map((b) => ({
        ...b,
        status: "idle",
        error: undefined,
        progress: undefined,
        question: undefined,
        job: undefined,
        result: BLOCKS[b.kind].inputs.length ? undefined : b.result,
      })),
    }))
  }

  // ---- editing ----------------------------------------------------------------------

  // Rückgängig: the flow before each of one's own changes (moving, adding, linking, typing,
  // resetting) – up to UNDO_STEPS per flow, kept only while the page is open. Typing in a
  // block counts as one step until it pauses for a moment.
  const [undoStacks, setUndoStacks] = useState<Partial<Record<FlowId, Flow[]>>>(
    {}
  )
  const typing = useRef<number | null>(null)
  const remember = (whileTyping = false) => {
    // one step for a run of keystrokes: a new one only after a short pause
    const merge = whileTyping && typing.current !== null
    if (typing.current !== null) window.clearTimeout(typing.current)
    typing.current = whileTyping
      ? window.setTimeout(() => (typing.current = null), 800)
      : null
    if (merge) return
    const current = useFashionFlows.getState().flows[active]
    setUndoStacks((stacks) => {
      const stack = stacks[active] ?? []
      if (stack.at(-1) === current) return stacks
      return { ...stacks, [active]: [...stack, current].slice(-UNDO_STEPS) }
    })
  }
  const canUndo = !running && (undoStacks[active]?.length ?? 0) > 0
  const undo = () => {
    const stack = undoStacks[active] ?? []
    const before = stack.at(-1)
    if (!before || running) return
    setLinking(null) // the block the line starts at may be gone after this
    setUndoStacks((stacks) => ({ ...stacks, [active]: stack.slice(0, -1) }))
    // the layout goes back; what a run found out (status, results) stays with each block
    const live = new Map(
      useFashionFlows.getState().flows[active].blocks.map((b) => [b.id, b])
    )
    change(active, () => ({
      ...before,
      blocks: before.blocks.map((b) => {
        const now = live.get(b.id)
        return now
          ? {
              ...b,
              status: now.status,
              result: now.result,
              error: now.error,
              progress: now.progress,
              question: now.question,
            }
          : b
      }),
    }))
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key !== "z") return
      const target = event.target as HTMLElement
      if (target.closest("input, textarea, [contenteditable]")) return
      event.preventDefault()
      undo()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  const edit = (fn: (f: Flow) => Flow) => {
    remember()
    change(active, fn)
  }

  /** `at`: where it was dropped on the canvas – otherwise in view, a little apart from the last */
  const addBlock = (kind: BlockKind, at?: { x: number; y: number }) => {
    const scroll = scroller.current
    const n = flow.blocks.length
    const id = newBlockId(kind)
    edit((f) => ({
      ...f,
      blocks: [
        ...f.blocks,
        {
          id,
          kind,
          x: at
            ? Math.max(0, Math.round(at.x))
            : (scroll?.scrollLeft ?? 0) + 40 + (n % 6) * 24,
          y: at
            ? Math.max(0, Math.round(at.y))
            : (scroll?.scrollTop ?? 0) + 40 + (n % 6) * 24,
          status: "idle",
          ...(kind === "szene" ? { prompt: SCENE_DEFAULT } : {}),
        },
      ],
    }))
  }

  const removeBlock = (id: string) =>
    edit((f) => ({
      blocks: f.blocks.filter((b) => b.id !== id),
      links: f.links.filter((l) => l.from !== id && l.to !== id),
    }))

  const connect = (from: string, to: string, port: string) =>
    edit((f) => {
      if (from === to || makesLoop(f, from, to)) return f
      return {
        ...f,
        // an input takes one link; an output feeds as many as one likes
        links: [
          ...f.links.filter((l) => !(l.to === to && l.port === port)),
          { id: `${from}>${to}.${port}`, from, to, port },
        ],
      }
    })

  const dropLink = (to: string, port: string) =>
    edit((f) => ({
      ...f,
      links: f.links.filter((l) => !(l.to === to && l.port === port)),
    }))

  /** the input port under the pointer, when it may take this link */
  const portAt = (clientX: number, clientY: number, from: Linking) => {
    const el = document
      .elementFromPoint(clientX, clientY)
      ?.closest<HTMLElement>("[data-port]")
    if (!el || !accepts(el.dataset.type, from.type)) return null
    const to = el.dataset.block!
    if (to === from.from) return null
    return { to, port: el.dataset.port! }
  }

  const startLink = (
    event: ReactPointerEvent,
    from: string,
    type: PortType
  ) => {
    event.preventDefault()
    event.stopPropagation()
    const start = { x: event.clientX, y: event.clientY }
    const at = point(event.clientX, event.clientY)
    let current: Linking = { from, type, ...at, sticky: false }
    setLinking(current)
    const move = (e: PointerEvent) => {
      current = { ...current, ...point(e.clientX, e.clientY) }
      setLinking(current)
    }
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      const target = portAt(e.clientX, e.clientY, current)
      if (target) {
        connect(from, target.to, target.port)
        setLinking(null)
      } else if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) {
        setLinking({ ...current, sticky: true }) // a click: the line waits for the next one
      } else setLinking(null)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  // a line started by a click follows the pointer; the next click ends it
  useEffect(() => {
    if (!linking?.sticky) return
    const from = linking
    const move = (e: PointerEvent) =>
      setLinking((l) => (l ? { ...l, ...point(e.clientX, e.clientY) } : l))
    const down = (e: PointerEvent) => {
      const target = portAt(e.clientX, e.clientY, from)
      if (target) {
        e.preventDefault()
        e.stopPropagation()
        connect(from.from, target.to, target.port)
      }
      setLinking(null)
    }
    const key = (e: KeyboardEvent) => e.key === "Escape" && setLinking(null)
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerdown", down, true)
    window.addEventListener("keydown", key)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerdown", down, true)
      window.removeEventListener("keydown", key)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a sticky line starts
  }, [linking?.sticky, linking?.from])

  /** grabbing an input that has a link loosens it and carries it on from its source */
  const regrab = (event: ReactPointerEvent, block: FlowBlock, port: string) => {
    const link = flow.links.find((l) => l.to === block.id && l.port === port)
    if (!link) return
    const type = BLOCKS[block.kind].inputs.find((p) => p.id === port)!.type
    dropLink(block.id, port)
    startLink(event, link.from, type)
  }

  /** The result box moves like a block; its place is kept relative to the last block. */
  const dragResult = (event: ReactPointerEvent) => {
    if ((event.target as HTMLElement).closest("button, a, video, input")) return
    event.preventDefault()
    const start = point(event.clientX, event.clientY)
    const origin = flow.resultShift ?? { x: 0, y: 0 }
    let moved = false
    const move = (e: PointerEvent) => {
      const now = point(e.clientX, e.clientY)
      if (!moved) remember()
      moved = true
      change(active, (f) => ({
        ...f,
        resultShift: {
          x: origin.x + now.x - start.x,
          y: origin.y + now.y - start.y,
        },
      }))
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  /** the pointer is over the list of building blocks */
  const overList = (clientX: number, clientY: number) => {
    const box = palette.current?.getBoundingClientRect()
    return (
      !!box &&
      clientX >= box.left &&
      clientX <= box.right &&
      clientY >= box.top &&
      clientY <= box.bottom
    )
  }

  const dragBlock = (event: ReactPointerEvent, block: FlowBlock) => {
    if ((event.target as HTMLElement).closest("button")) return
    event.preventDefault()
    const start = point(event.clientX, event.clientY)
    const origin = { x: block.x, y: block.y }
    // while a run uses the blocks, none is thrown away (like its bin, which is greyed out then)
    const removable = !running
    let moved = false
    let doomed = false
    const move = (e: PointerEvent) => {
      const now = point(e.clientX, e.clientY)
      if (!moved) remember()
      moved = true
      // in hand, the list of building blocks becomes the place to throw it away
      doomed = removable && overList(e.clientX, e.clientY)
      if (removable) setCarried({ id: block.id, doomed })
      patchBlock(active, block.id, {
        x: Math.max(0, origin.x + now.x - start.x),
        y: Math.max(0, origin.y + now.y - start.y),
      })
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      setCarried(null)
      // let go over the list: gone. The move above already remembered the flow, so one
      // "Rückgängig" brings the block back to where it stood.
      if (doomed)
        change(active, (f) => ({
          ...f,
          blocks: f.blocks.filter((b) => b.id !== block.id),
          links: f.links.filter(
            (l) => l.from !== block.id && l.to !== block.id
          ),
        }))
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  /** A building block from the list: a click adds it in view, dragging it puts it where one
      lets go on the canvas (anywhere else: nothing happens). */
  const dragFromList = (event: ReactPointerEvent, kind: BlockKind) => {
    if (event.button !== 0) return
    dragged.current = false
    const start = { x: event.clientX, y: event.clientY }
    const overCanvas = (clientX: number, clientY: number) => {
      const box = scroller.current?.getBoundingClientRect()
      return (
        !!box &&
        box.width > 0 &&
        clientX >= box.left &&
        clientX <= box.right &&
        clientY >= box.top &&
        clientY <= box.bottom
      )
    }
    const stop = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", stop)
      setCarrying(null)
    }
    const move = (e: PointerEvent) => {
      // a few pixels first, so a slightly shaky click stays a click
      if (
        !dragged.current &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5
      )
        return
      dragged.current = true
      setCarrying({
        kind,
        x: e.clientX,
        y: e.clientY,
        over: overCanvas(e.clientX, e.clientY),
      })
    }
    const up = (e: PointerEvent) => {
      stop()
      if (!dragged.current || !overCanvas(e.clientX, e.clientY)) return
      const at = point(e.clientX, e.clientY)
      addBlock(kind, { x: at.x - GRAB.x, y: at.y - GRAB.y })
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", stop)
  }

  // Pressing on the free dotted grid (not on a block or a link) and dragging moves the view;
  // where one lets go, it stays – the canvas needs no scroll bars.
  const [panning, setPanning] = useState(false)
  // a block on the canvas in hand (the list turns into the place to throw it away) – and
  // a building block from the list in hand, on its way to the canvas
  const palette = useRef<HTMLDivElement>(null)
  const [carried, setCarried] = useState<{
    id: string
    doomed: boolean
  } | null>(null)
  const [carrying, setCarrying] = useState<{
    kind: BlockKind
    x: number
    y: number
    over: boolean
  } | null>(null)
  // a drag from the list ends with a click on the same entry – that one adds nothing
  const dragged = useRef(false)
  const panView = (event: ReactPointerEvent) => {
    if (event.target !== plane.current && event.target !== scroller.current)
      return
    const box = scroller.current
    if (!box || event.button !== 0) return
    event.preventDefault()
    const start = { x: event.clientX, y: event.clientY }
    const origin = { left: box.scrollLeft, top: box.scrollTop }
    setPanning(true)
    const move = (e: PointerEvent) => {
      box.scrollLeft = origin.left - (e.clientX - start.x)
      box.scrollTop = origin.top - (e.clientY - start.y)
    }
    const up = () => {
      setPanning(false)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  // ---- drawing ----------------------------------------------------------------------

  const byId = new Map(flow.blocks.map((b) => [b.id, b]))
  const outPoint = (b: FlowBlock) => ({ x: b.x + WIDTH, y: b.y + portY(0) })
  const inPoint = (b: FlowBlock, port: string) => {
    const index = BLOCKS[b.kind].inputs.findIndex((p) => p.id === port)
    return { x: b.x, y: b.y + portY(Math.max(0, index)) }
  }
  const curve = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const dx = Math.max(50, Math.abs(b.x - a.x) / 2)
    return `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`
  }
  // what this flow made last – right of its last block; the recent projects below the
  // building blocks are this flow's too
  const flowProjects = projects.filter((p) => p.ablauf === active)
  const result = running ? undefined : flowProjects[0]
  const last = flow.blocks.reduce<FlowBlock | undefined>(
    (a, b) => (!a || b.x > a.x ? b : a),
    undefined
  )
  const resultAt = {
    x: Math.max(0, (last?.x ?? 0) + WIDTH + 56 + (flow.resultShift?.x ?? 0)),
    y: Math.max(0, (last?.y ?? 0) + portY(0) - 30 + (flow.resultShift?.y ?? 0)),
  }
  useEffect(() => {
    if (!result || !revealResult.current) return
    revealResult.current = false
    resultBox.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "nearest",
    })
  }, [result])
  const width = Math.max(
    ...flow.blocks.map((b) => b.x + WIDTH + 160),
    result ? resultAt.x + 300 + 40 : 0,
    900
  )
  const height = Math.max(
    ...flow.blocks.map((b) => b.y + 420),
    result ? resultAt.y + 320 : 0,
    600
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pt-4 pb-4">
      {/* which workflow is open is chosen in the sidebar, under the Fashion-Werkstatt */}
      <div className="flex items-baseline gap-2 whitespace-nowrap">
        {entry ? (
          <span className="text-q-body-sm-medium text-q-text-tertiary">
            {mainTitle} /
          </span>
        ) : null}
        <h1
          className="truncate text-2xl font-bold tracking-tight text-foreground"
          title={
            entry ? FLOWS.find((f) => f.id === entry.preset)?.hint : undefined
          }
        >
          {entry?.title ?? mainTitle}
        </h1>
      </div>

      <div className="flex min-h-0 flex-1 gap-3">
        <div ref={palette} className="relative flex w-48 shrink-0">
          <aside
            className={cn(
              "flex w-full flex-col gap-1 overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.02] p-2",
              carrying && "select-none"
            )}
          >
            <span className="px-2 pt-1 pb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Bausteine
            </span>
            {BLOCK_ORDER.map((kind) => {
              const Icon = ICONS[kind]
              const missing = kind === "kleidung3d" ? unavailable3d : undefined
              return (
                <button
                  key={kind}
                  type="button"
                  disabled={running || !!missing}
                  onPointerDown={(event) =>
                    !running && !missing && dragFromList(event, kind)
                  }
                  onClick={() => {
                    if (dragged.current) dragged.current = false
                    else addBlock(kind)
                  }}
                  title={missing ?? BLOCKS[kind].hint}
                  className="group flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-q-body-sm-regular text-foreground hover:bg-white/[0.06] disabled:opacity-50"
                >
                  <Icon className="size-4 shrink-0 text-q-text-secondary group-hover:text-primary" />
                  <span className="min-w-0 flex-1 truncate">
                    {BLOCKS[kind].title}
                  </span>
                  {BLOCKS[kind].soon || missing ? (
                    <span className="text-[10px] text-q-text-tertiary">
                      {missing ? "fehlt" : "bald"}
                    </span>
                  ) : (
                    <Plus className="size-3.5 text-q-text-tertiary opacity-0 group-hover:opacity-100" />
                  )}
                </button>
              )
            })}
            <p className="mt-auto px-2 pt-3 pb-2 text-q-caption-sm-regular text-q-text-tertiary">
              Bausteine anklicken oder auf die Fläche ziehen – zum Löschen
              zurück hierher ziehen. Vom Punkt rechts an einem Baustein zum
              Punkt links am nächsten ziehen; eine Verbindung anklicken löst
              sie.
            </p>
            <RecentProjects
              projects={flowProjects}
              total={projects.length}
              open={showProjects}
              onDelete={(id) => void removeProject(id)}
              onToggleAll={() => {
                setShowProjects((open) => !open)
                void refreshProjects()
              }}
            />
          </aside>
          {carried ? <DropToDelete over={carried.doomed} /> : null}
        </div>

        <div className="relative min-h-0 min-w-0 flex-1">
          {showProjects ? (
            <ProjectsView
              projects={projects}
              onDelete={(id) => void removeProject(id)}
              onClose={() => setShowProjects(false)}
            />
          ) : null}
          <div
            hidden={showProjects}
            ref={scroller}
            onPointerDown={panView}
            className={cn(
              "relative h-full touch-none [scrollbar-width:none] overflow-auto rounded-2xl border border-white/10 bg-[radial-gradient(circle,rgba(255,255,255,0.07)_1px,transparent_1px)] [background-size:22px_22px] transition-[border-color,box-shadow] [&::-webkit-scrollbar]:hidden",
              panning ? "cursor-grabbing select-none" : "cursor-grab",
              carrying?.over &&
                "border-primary/60 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--primary)_40%,transparent)]"
            )}
          >
            <div ref={plane} className="relative" style={{ width, height }}>
              <svg
                className="pointer-events-none absolute inset-0"
                width={width}
                height={height}
              >
                {flow.links.map((l) => {
                  const a = byId.get(l.from)
                  const b = byId.get(l.to)
                  if (!a || !b) return null
                  const d = curve(outPoint(a), inPoint(b, l.port))
                  const flowing = b.status === "running"
                  const held =
                    !flowing &&
                    valueOf(a) !== undefined &&
                    !flow.links.some((o) => o.from === b.id)
                  return (
                    <g key={l.id} className="group">
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={14}
                        className="cursor-pointer"
                        style={{ pointerEvents: running ? "none" : "stroke" }}
                        onClick={() => dropLink(l.to, l.port)}
                      >
                        <title>Verbindung lösen</title>
                      </path>
                      <path
                        d={d}
                        fill="none"
                        strokeWidth={flowing ? 3.5 : 2.5}
                        strokeLinecap="round"
                        strokeDasharray={held ? undefined : "0.1 10"}
                        className={cn(
                          "transition-[stroke] group-hover:stroke-red-400",
                          flowing && "fw-flow"
                        )}
                        stroke={
                          flowing || held
                            ? "var(--primary)"
                            : "rgba(255,255,255,0.35)"
                        }
                      />
                    </g>
                  )
                })}
                {result && last ? (
                  <path
                    d={curve(outPoint(last), {
                      x: resultAt.x,
                      y: resultAt.y + 30,
                    })}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                  />
                ) : null}
                {linking && byId.get(linking.from) ? (
                  <path
                    d={curve(outPoint(byId.get(linking.from)!), linking)}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeDasharray="0.1 10"
                    className="fw-flow"
                  />
                ) : null}
              </svg>

              {flow.blocks.map((block) => (
                <BlockCard
                  key={block.id}
                  block={block}
                  flow={flow}
                  running={running}
                  doomed={carried?.id === block.id && carried.doomed}
                  unavailable={
                    block.kind === "kleidung3d" ? unavailable3d : undefined
                  }
                  linking={linking}
                  library={library}
                  upload={upload}
                  onDrag={(event) => dragBlock(event, block)}
                  onLinkStart={(event) =>
                    startLink(event, block.id, BLOCKS[block.kind].output!)
                  }
                  onRegrab={(event, port) => regrab(event, block, port)}
                  onPatch={(patch) => {
                    remember(true)
                    patchBlock(active, block.id, patch)
                  }}
                  onRemove={() => removeBlock(block.id)}
                  onRun={() => void run(block.id)}
                  onFabric={setFabric}
                  onAnswer={(choice) => answer(block.id, choice)}
                />
              ))}
              {result && last ? (
                <div
                  ref={resultBox}
                  onPointerDown={dragResult}
                  title="Zum Verschieben ziehen"
                  className="absolute cursor-grab active:cursor-grabbing"
                  style={{ left: resultAt.x, top: resultAt.y }}
                >
                  <ProjectResult
                    project={result}
                    onDelete={(id) => void removeProject(id)}
                  />
                </div>
              ) : null}
              {flow.blocks.length === 0 ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-q-body-sm-regular text-q-text-tertiary">
                  Links einen Baustein anklicken, um anzufangen.
                </div>
              ) : null}
            </div>
          </div>
          {showProjects ? null : (
            <>
              {/* top right in the canvas: one step back, or everything as at the start */}
              <div className="absolute top-3 right-3 flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={undo}
                  title="Rückgängig (Strg+Z) – den letzten Schritt zurücknehmen"
                  aria-label="Rückgängig"
                  className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/40 px-3 py-1.5 text-q-body-sm-medium text-q-text-secondary backdrop-blur-md hover:text-foreground disabled:opacity-40"
                >
                  <Undo2 className="size-4" />
                  Rückgängig
                </button>
                {entry ? (
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => {
                      remember()
                      setPaused(null)
                      reset(active)
                    }}
                    title={
                      entry.preset
                        ? "Bausteine und Verbindungen wie am Anfang"
                        : "Fläche leeren – alle Bausteine und Verbindungen gehen"
                    }
                    aria-label="Zurücksetzen – Bausteine und Verbindungen wie am Anfang"
                    className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/40 px-3 py-1.5 text-q-body-sm-medium text-q-text-secondary backdrop-blur-md hover:text-foreground disabled:opacity-40"
                  >
                    <RotateCcw className="size-4" />
                    Zurücksetzen
                  </button>
                ) : null}
              </div>
              {/* bottom: the big start button in the middle of the free canvas (between its
                  left edge and the gauges), and the graphics card's needles on the right */}
              <div className="pointer-events-none absolute inset-x-4 bottom-4 flex items-end gap-4">
                <div className="flex flex-1 items-center justify-center gap-3 pb-3 [&>*]:pointer-events-auto">
                  {running ? (
                    <button
                      type="button"
                      onClick={halt}
                      className="flex items-center gap-2 rounded-full border-2 border-red-400/60 bg-black/50 px-7 py-3 text-base font-semibold text-red-300 backdrop-blur-md hover:bg-red-500/15"
                    >
                      <Pause className="size-5 fill-current" />
                      Anhalten
                    </button>
                  ) : paused ? (
                    <>
                      {/* one oval: throw the run away | the red pause it is in */}
                      <span className="flex items-stretch overflow-hidden rounded-full border-2 border-red-400/60 bg-black/50 backdrop-blur-md">
                        <button
                          type="button"
                          onClick={discard}
                          title="Abbrechen – alles von diesem Durchlauf verwerfen und aufräumen"
                          aria-label="Abbrechen und aufräumen"
                          className="flex items-center px-5 py-3 text-red-300 transition-colors hover:bg-red-500 hover:text-black"
                        >
                          <Trash2 className="size-5" />
                        </button>
                        <span aria-hidden className="my-2.5 w-px bg-white/20" />
                        <span
                          title="Angehalten"
                          className="flex items-center px-5 py-3 text-red-400"
                        >
                          <Pause className="size-5 fill-current" />
                        </span>
                      </span>
                      <StartButton
                        onClick={() => void run(flow.onlyStep, true)}
                      >
                        Fortsetzen
                      </StartButton>
                    </>
                  ) : (
                    <StartButton
                      disabled={flow.blocks.length === 0}
                      onClick={() => void run()}
                    >
                      Ablauf starten
                    </StartButton>
                  )}
                </div>
                {/* what the graphics card is doing – only the needles, no panel behind them */}
                <div className="[&>*]:pointer-events-auto">
                  <SystemGauges />
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <FabricDialog profile={fabric} onClose={() => setFabric(null)} />
      {/* the building block in hand follows the pointer – above everything, so in <body> */}
      {carrying
        ? createPortal(
            <CarriedBlock
              kind={carrying.kind}
              x={carrying.x}
              y={carrying.y}
              over={carrying.over}
            />,
            document.body
          )
        : null}
    </div>
  )
}

/** A building block from the list on its way to the canvas: its header under the pointer –
    clear over the canvas (it lands there), faint elsewhere (letting go does nothing). */
function CarriedBlock({
  kind,
  x,
  y,
  over,
}: {
  kind: BlockKind
  x: number
  y: number
  over: boolean
}) {
  const Icon = ICONS[kind]
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none fixed z-[100] flex h-10 items-center gap-2 rounded-2xl border bg-card/95 pr-3 pl-2.5 shadow-2xl backdrop-blur-sm transition-[opacity,border-color]",
        over ? "border-primary/70 opacity-100" : "border-white/20 opacity-60"
      )}
      style={{ left: x - GRAB.x, top: y - GRAB.y, width: WIDTH }}
    >
      <span className="flex size-6 items-center justify-center rounded-md bg-white/8 text-q-text-secondary">
        <Icon className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1 truncate text-q-body-sm-medium text-foreground">
        {BLOCKS[kind].title}
      </span>
    </div>
  )
}

/** While a block on the canvas is in hand, the list of building blocks is where one throws
    it away; letting go anywhere brings the list back. */
function DropToDelete({ over }: { over: boolean }) {
  return (
    <div
      className={cn(
        "absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed bg-background px-4 text-center transition-colors",
        over
          ? "border-red-400 text-red-300"
          : "border-red-400/40 text-q-text-secondary"
      )}
    >
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 rounded-[calc(1rem-2px)] transition-colors",
          over ? "bg-red-500/15" : "bg-red-500/[0.04]"
        )}
      />
      <Trash2
        className={cn(
          "relative size-9 transition-transform",
          over ? "scale-110 text-red-400" : "text-red-300/70"
        )}
      />
      <span className="relative text-q-body-sm-medium">
        Hier ablegen zum Löschen
      </span>
      <span className="relative text-q-caption-sm-regular text-q-text-tertiary">
        „Rückgängig“ holt ihn zurück
      </span>
    </div>
  )
}

// how many own changes "Rückgängig" can take back, per flow
const UNDO_STEPS = 20

/** "Ablauf starten" / "Fortsetzen": large, green, with a light running shimmer. */
function StartButton({
  disabled,
  onClick,
  children,
}: {
  disabled?: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="relative flex items-center gap-2.5 overflow-hidden rounded-full bg-primary px-8 py-3 text-base font-bold text-black shadow-[0_0_26px_2px_color-mix(in_oklab,var(--primary)_40%,transparent)] transition-[filter] hover:brightness-110 disabled:opacity-50 disabled:shadow-none"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-[q-shimmer_3s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/50 to-transparent motion-reduce:hidden"
      />
      <Play className="relative size-5 fill-current" />
      <span className="relative">{children}</span>
    </button>
  )
}

/** the block's buttons show while hovering it (or with the keyboard on them) */
const HOVER_ONLY = "hidden group-hover/block:flex group-focus-within/block:flex"

const STATUS_LABEL: Partial<Record<FlowBlock["status"], string>> = {
  running: "läuft …",
  done: "fertig",
  skipped: "übersprungen",
  blocked: "wartet",
  soon: "kommt bald",
  error: "Fehler",
  off: "ausgeschaltet",
  question: "wartet auf dich",
}

function BlockCard({
  block,
  flow,
  running,
  doomed,
  unavailable,
  linking,
  library,
  upload,
  onDrag,
  onLinkStart,
  onRegrab,
  onPatch,
  onRemove,
  onRun,
  onFabric,
  onAnswer,
}: {
  block: FlowBlock
  flow: Flow
  running: boolean
  /** in hand over the list of building blocks: letting go throws it away */
  doomed?: boolean
  /** this PC lacks what the block needs: it says so instead of offering to run */
  unavailable?: string
  linking: Linking | null
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  onDrag: (event: ReactPointerEvent) => void
  onLinkStart: (event: ReactPointerEvent) => void
  onRegrab: (event: ReactPointerEvent, port: string) => void
  onPatch: (patch: Partial<FlowBlock>) => void
  onRemove: () => void
  onRun: () => void
  onFabric: (profile: FabricProfile) => void
  onAnswer: (answer: Answer) => void
}) {
  const spec = BLOCKS[block.kind]
  const Icon = ICONS[block.kind]
  const isInput = spec.inputs.length === 0
  const label = block.status === "done" ? undefined : STATUS_LABEL[block.status]
  const finished = block.status === "done" && !isInput
  const picture = isInput ? block.image : block.result?.bild
  const text = block.result?.text
  const pattern = block.result?.pattern
  const folder = block.result?.mappe
  const garment = block.result?.kleidung3d
  const iconButton =
    "flex size-6 shrink-0 items-center justify-center rounded-md text-q-text-secondary hover:bg-white/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"

  return (
    <div
      className={cn(
        "group/block absolute flex flex-col rounded-2xl border bg-card/95 shadow-xl backdrop-blur-sm transition-[border-color,opacity]",
        block.status === "running" && "fw-glow border-primary",
        block.status === "done" && "border-primary/50",
        (block.status === "error" || block.status === "paused") &&
          "border-red-400/70",
        block.status === "blocked" && "border-amber-300/50",
        block.status === "question" &&
          (block.question?.stoff
            ? "border-red-400 ring-2 ring-red-400/40"
            : "border-amber-300/80"),
        (block.status === "skipped" || block.skip) &&
          "border-dashed opacity-60",
        (spec.soon || block.status === "soon") &&
          "border-dashed border-white/20",
        block.off && "border-dashed border-white/20 opacity-60",
        block.status === "idle" &&
          !spec.soon &&
          !block.skip &&
          "border-white/12",
        // in hand over the list: it goes when one lets go
        doomed && "border-red-400/80 opacity-50"
      )}
      style={{ left: block.x, top: block.y, width: WIDTH }}
    >
      <div
        onPointerDown={onDrag}
        className="flex h-10 cursor-grab items-center gap-2 border-b border-white/8 pr-1.5 pl-2.5 active:cursor-grabbing"
      >
        <span
          className={cn(
            "flex size-6 items-center justify-center rounded-md",
            block.status === "running" || block.status === "done"
              ? "bg-primary text-black"
              : block.status === "paused"
                ? "bg-red-500/15 text-red-400"
                : "bg-white/8 text-q-text-secondary"
          )}
        >
          {block.status === "running" ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : block.status === "paused" ? (
            <Pause className="size-3.5 fill-current" />
          ) : (
            <Icon className="size-3.5" />
          )}
        </span>
        <span
          title={block.name ? `${spec.title}: ${block.name}` : undefined}
          className="min-w-0 flex-1 truncate text-q-body-sm-medium text-foreground"
        >
          {block.name ?? spec.title}
        </span>
        {!isInput && !spec.soon && !unavailable ? (
          <button
            type="button"
            disabled={running}
            onClick={onRun}
            title="Nur diesen Schritt ausführen"
            aria-label={`${spec.title}: nur diesen Schritt ausführen`}
            className={cn(iconButton, HOVER_ONLY)}
          >
            <Play className="size-3.5" />
          </button>
        ) : null}
        {!isInput ? (
          <button
            type="button"
            disabled={running}
            aria-pressed={!!block.skip}
            onClick={() => onPatch({ skip: !block.skip })}
            title={
              block.skip
                ? "Wieder mitlaufen lassen"
                : "Überspringen – reicht den Eingang unverändert weiter"
            }
            aria-label={`${spec.title} überspringen`}
            className={cn(
              iconButton,
              block.skip ? "bg-white/10 text-primary" : HOVER_ONLY
            )}
          >
            <SkipForward className="size-3.5" />
          </button>
        ) : null}
        <button
          type="button"
          disabled={running}
          onClick={onRemove}
          title="Baustein entfernen"
          aria-label={`${spec.title} entfernen`}
          className={cn(iconButton, HOVER_ONLY, "hover:text-red-300")}
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>

      {/* ports: inputs on the left edge, the output on the right */}
      <div style={{ height: portCount(block.kind) * ROW + 4 }} />
      {spec.experimental ? (
        <div
          title={spec.experimental}
          className="mx-2.5 mb-2 flex items-center gap-2 rounded-lg border border-amber-300/25 bg-amber-300/[0.06] px-2 py-1.5"
        >
          <FlaskConical className="size-3.5 shrink-0 text-amber-200" />
          <span className="min-w-0 flex-1 text-q-caption-sm-medium text-amber-100">
            Experimentell
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={!block.off}
            aria-label={`${spec.title} ${block.off ? "einschalten" : "ausschalten"}`}
            disabled={running}
            onClick={() =>
              onPatch({ off: !block.off, status: "idle", error: undefined })
            }
            className={cn(
              "relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50",
              block.off ? "bg-white/15" : "bg-primary"
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform",
                !block.off && "translate-x-4"
              )}
            />
          </button>
        </div>
      ) : null}
      {block.kind === "schnittmuster" && !block.off ? (
        <MeasuresRow block={block} disabled={running} onPatch={onPatch} />
      ) : null}
      {block.kind === "kleidung3d" && !block.off && !unavailable ? (
        <ClothRow
          block={block}
          flow={flow}
          disabled={running}
          onPatch={onPatch}
        />
      ) : null}
      {spec.inputs.map((port, i) => {
        const taken = flow.links.some(
          (l) => l.to === block.id && l.port === port.id
        )
        const fits = linking
          ? accepts(port.type, linking.type) && linking.from !== block.id
          : true
        return (
          <div key={port.id}>
            <span
              data-port={port.id}
              data-block={block.id}
              data-type={port.type}
              onPointerDown={(event) => !running && onRegrab(event, port.id)}
              title={
                taken
                  ? "Ziehen, um die Verbindung umzustecken"
                  : port.optional
                    ? `${port.label} – darf frei bleiben`
                    : port.label
              }
              className={cn(
                "absolute -left-[7px] size-3.5 rounded-full border-2 transition-transform",
                taken
                  ? "cursor-grab border-primary bg-primary"
                  : "border-white/50 bg-card",
                linking && fits && "scale-125 border-primary",
                linking && !fits && "opacity-30"
              )}
              style={{ top: portY(i) - 7 }}
            />
            <span
              className="pointer-events-none absolute left-3 text-q-caption-sm-regular text-q-text-secondary"
              style={{ top: portY(i) - 8 }}
            >
              {port.label}
              {port.type === "text" ? " (Text)" : ""}
            </span>
          </div>
        )
      })}
      {spec.output ? (
        <>
          <span
            onPointerDown={(event) => !running && onLinkStart(event)}
            title="Zum Eingang eines anderen Bausteins ziehen"
            className={cn(
              "absolute -right-[7px] size-3.5 cursor-crosshair rounded-full border-2 border-primary transition-transform hover:scale-125",
              valueOf(block) !== undefined ? "bg-primary" : "bg-card"
            )}
            style={{ top: portY(0) - 7 }}
          />
          <span
            className="pointer-events-none absolute right-3 text-q-caption-sm-regular text-q-text-secondary"
            style={{ top: portY(0) - 8 }}
          >
            {spec.output === "text"
              ? "Steckbrief"
              : spec.output === "bilder"
                ? "Bilder"
                : "Bild"}
          </span>
        </>
      ) : null}

      <div
        className={cn(
          "flex flex-col gap-2 px-2.5",
          finished ? "pb-0" : "pb-2.5"
        )}
      >
        {isInput && spec.many ? (
          <ManyImagesInput
            images={block.images ?? []}
            max={spec.many}
            library={library}
            upload={upload}
            disabled={running}
            onChange={(images) =>
              onPatch({
                images,
                status: "idle",
                error: undefined,
              })
            }
          />
        ) : isInput ? (
          <ImageInput
            image={block.image}
            library={library}
            upload={upload}
            disabled={running}
            onChange={(image) =>
              onPatch({
                image,
                status: "idle",
                error: undefined,
              })
            }
          />
        ) : block.off ? (
          <p className="text-q-caption-sm-regular text-q-text-tertiary">
            Ausgeschaltet – wird beim Ablauf übersprungen und gibt nichts
            weiter.
          </p>
        ) : block.status === "question" && block.question?.stoff ? (
          <ClothQuestion
            garments={block.question.stoff}
            text={block.question.text}
            onAnswer={onAnswer}
          />
        ) : block.status === "question" && block.question?.platz ? (
          <QuestionPanel
            question={{ ...block.question, platz: block.question.platz }}
            onAnswer={onAnswer}
          />
        ) : block.status === "running" ? (
          <>
            {/* a photo series shows its photos as they come */}
            {block.result?.bilder?.length ? (
              <SeriesGrid images={block.result.bilder} label={spec.title} />
            ) : null}
            <div
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-lg bg-primary/5 px-2 text-center",
                block.result?.bilder?.length ? "h-16" : "h-28"
              )}
            >
              <Loader2 className="size-5 animate-spin text-primary" />
              {block.progress ? (
                <span className="text-q-caption-sm-regular text-q-text-secondary">
                  {block.progress}
                </span>
              ) : null}
            </div>
          </>
        ) : block.result?.bilder?.length ? (
          <SeriesGrid images={block.result.bilder} label={spec.title} />
        ) : block.result?.video ? (
          <video
            src={block.result.video}
            controls
            loop
            muted
            playsInline
            aria-label={`Ergebnis: ${spec.title}`}
            className="max-h-56 w-full rounded-lg bg-black/30"
          />
        ) : garment?.drehung.length ? (
          <Garment3dPreview
            result={garment}
            label={`Ergebnis: ${spec.title}`}
          />
        ) : picture ? (
          <a
            href={pattern ? pattern.bild : (folder?.pdf ?? picture)}
            target="_blank"
            rel="noreferrer"
            title={folder ? "Mappe öffnen (PDF)" : "Groß ansehen"}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- local results bypass the image proxy */}
            <img
              src={picture}
              alt={`Ergebnis: ${spec.title}`}
              className="block max-h-48 w-full rounded-lg object-cover"
            />
          </a>
        ) : text ? null : (
          <p className="text-q-caption-sm-regular text-q-text-tertiary">
            {unavailable ?? spec.soon ?? spec.hint}
          </p>
        )}

        {pattern && !block.off && block.status !== "running" ? (
          <PatternInfo pattern={pattern} />
        ) : null}
        {folder && block.status !== "running" ? (
          <FolderInfo folder={folder} />
        ) : null}
        {garment && !block.off && block.status !== "running" ? (
          <Garment3dInfo result={garment} />
        ) : null}

        {text ? (
          <div className="flex flex-col gap-1.5">
            {text.teile.slice(0, 4).map((part) => (
              <div key={part.name} className="flex items-start gap-2">
                <span
                  className="mt-0.5 size-3 shrink-0 rounded-full border border-white/20"
                  style={{ backgroundColor: part.farbcode }}
                />
                <span className="min-w-0 text-q-caption-sm-regular">
                  <span className="text-foreground">{part.name}</span>
                  <span className="block truncate text-q-text-secondary">
                    {part.oberstoff.replace(/^Schätzung:\s*/i, "")}
                  </span>
                </span>
              </div>
            ))}
            <button
              type="button"
              onClick={() => onFabric(text)}
              className="mt-0.5 rounded-lg border border-white/10 px-2 py-1 text-q-caption-sm-medium text-foreground hover:bg-white/[0.06]"
            >
              Ganzen Steckbrief ansehen
            </button>
          </div>
        ) : null}

        {block.kind === "veredeln" ? (
          <>
            <WegRow block={block} disabled={running} onPatch={onPatch} />
            {block.weg === "krea" ? null : (
              <NaeheRow block={block} disabled={running} onPatch={onPatch} />
            )}
            <LichtRow block={block} disabled={running} onPatch={onPatch} />
          </>
        ) : null}
        {block.kind in PROMPT_FIELD ? (
          <textarea
            value={block.prompt ?? ""}
            disabled={running}
            onChange={(event) => onPatch({ prompt: event.target.value })}
            rows={2}
            aria-label={PROMPT_FIELD[block.kind]![0]}
            placeholder={PROMPT_FIELD[block.kind]![1]}
            className="[field-sizing:content] min-h-[calc(2lh+0.75rem)] w-full resize-none overflow-hidden rounded-lg border border-white/10 bg-black/20 px-2 py-1.5 text-q-caption-sm-regular text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
          />
        ) : null}

        {block.status !== "paused" && (label || block.error) ? (
          // cn would merge the type style away against the colour (both text-…)
          <span
            role={block.status === "error" ? "alert" : undefined}
            className={
              "text-q-caption-sm-regular " +
              (block.status === "error"
                ? "text-q-state-error-fg"
                : block.status === "done" || block.status === "running"
                  ? "text-primary"
                  : "text-q-text-secondary")
            }
          >
            {block.error ?? label}
          </span>
        ) : null}
      </div>
      {finished ? (
        // the step is done: a thick green bar at the bottom, softly running up into the picture
        <div className="relative">
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-full h-16 bg-gradient-to-t from-primary/50 via-primary/15 to-transparent"
          />
          {/* where the bar meets the block's sides it curves up a little, like the rounded
              picture (or button) above it */}
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-full left-0 size-2.5 bg-[radial-gradient(circle_at_100%_0,transparent_9.5px,var(--primary)_10px)]"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute right-0 bottom-full size-2.5 bg-[radial-gradient(circle_at_0_0,transparent_9.5px,var(--primary)_10px)]"
          />
          <div className="flex h-8 items-center justify-center rounded-b-[calc(1rem-1px)] bg-primary text-sm font-bold text-black">
            Fertig
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** Inside the block: other programs fill the graphics card – which ones, and what now. */
function QuestionPanel({
  question,
  onAnswer,
}: {
  question: BlockQuestion & { platz: PatternRoom }
  onAnswer: (answer: Answer) => void
}) {
  const list = question.platz.andere
    .map((p) => `${p.name} (${p.gb} GB)`)
    .join(", ")
  const button =
    "flex-1 rounded-lg border px-2 py-1.5 text-q-caption-sm-medium transition-colors"
  return (
    <div
      role="alertdialog"
      aria-label="Grafikspeicher knapp"
      className="flex flex-col gap-2 rounded-lg border border-amber-300/30 bg-amber-300/[0.07] p-2.5"
    >
      <span className="flex items-center gap-1.5 text-q-caption-sm-medium text-amber-100">
        <Cpu className="size-3.5 shrink-0" />
        Grafikspeicher knapp
      </span>
      <p className="text-q-caption-sm-regular text-q-text-secondary">
        {question.text ??
          `Es fehlt Grafikspeicher. Gerade belegen ihn vor allem: ${list}.`}{" "}
        Andere Programme schließt die Werkstatt nie selbst – da könnte
        Ungespeichertes verloren gehen.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onAnswer("nochmal")}
          className={
            button + " border-primary/60 text-primary hover:bg-primary/10"
          }
        >
          Nochmal versuchen
        </button>
        <button
          type="button"
          onClick={() => onAnswer("ueberspringen")}
          className={
            button +
            " border-white/15 text-q-text-secondary hover:bg-white/[0.06] hover:text-foreground"
          }
        >
          Überspringen
        </button>
      </div>
    </div>
  )
}

/** "Maße: Durchschnitt · Naht 1 cm" – a click opens the measurements. */
function MeasuresRow({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const [open, setOpen] = useState(false)
  const own = MEASURES.filter((m) => block.masse?.[m.key])
  const naht = block.naht ?? 1
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        title="Körpermaße und Nahtzugabe für das Schnittmuster"
        className="mx-2.5 mb-2 flex items-center gap-2 rounded-lg border border-white/10 px-2 py-1.5 text-left text-q-caption-sm-regular text-q-text-secondary hover:bg-white/[0.05] hover:text-foreground disabled:opacity-50"
      >
        <Ruler className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          {own.length ? "Eigene Maße" : "Maße: Durchschnitt"} ·{" "}
          {naht ? `Naht ${String(naht).replace(".", ",")} cm` : "ohne Naht"}
        </span>
        <Settings
          className="size-4 shrink-0 text-foreground"
          aria-label="Einstellungen"
        />
      </button>
      <MeasuresDialog
        open={open}
        block={block}
        onClose={() => setOpen(false)}
        onSave={(masse, naht) => {
          onPatch({ masse, naht, status: "idle", error: undefined })
          setOpen(false)
        }}
      />
    </>
  )
}

const MEASURES: {
  key: keyof BodyMeasures
  label: string
  average: number
  how: string
}[] = [
  { key: "groesse", label: "Körpergröße", average: 172, how: "ohne Schuhe" },
  {
    key: "brust",
    label: "Brustumfang",
    average: 100,
    how: "an der stärksten Stelle",
  },
  {
    key: "taille",
    label: "Taillenumfang",
    average: 84,
    how: "an der schmalsten Stelle",
  },
  {
    key: "huefte",
    label: "Hüftumfang",
    average: 103,
    how: "an der stärksten Stelle des Pos",
  },
]

const SEAMS = [
  { value: 0, label: "ohne" },
  { value: 1, label: "1 cm" },
  { value: 1.5, label: "1,5 cm" },
]

function MeasuresDialog({
  open,
  block,
  onClose,
  onSave,
}: {
  open: boolean
  block: FlowBlock
  onClose: () => void
  onSave: (masse: BodyMeasures | undefined, naht: number) => void
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [naht, setNaht] = useState(1)
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    // fill the form from the block each time it opens
    setWasOpen(open)
    if (open) {
      setValues(
        Object.fromEntries(
          MEASURES.map((m) => [m.key, block.masse?.[m.key]?.toString() ?? ""])
        )
      )
      setNaht(block.naht ?? 1)
    }
  }
  const parsed = MEASURES.map((m) => {
    const text = (values[m.key] ?? "").replace(",", ".").trim()
    const value = text ? Number(text) : undefined
    const bad = value !== undefined && !(value >= 40 && value <= 220)
    return { ...m, value, bad }
  })
  const invalid = parsed.some((m) => m.bad)
  const save = () => {
    const masse = Object.fromEntries(
      parsed.filter((m) => m.value !== undefined).map((m) => [m.key, m.value])
    ) as BodyMeasures
    onSave(Object.keys(masse).length ? masse : undefined, naht)
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Maße für das Schnittmuster</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">
            <p className="text-q-body-sm-regular text-q-text-secondary">
              In Zentimetern, mit dem Maßband gemessen. Leere Felder bleiben
              beim Durchschnittskörper (grau). Die übrigen Körpermaße passt die
              Werkstatt daran an.
            </p>
            <div className="grid grid-cols-2 gap-3">
              {parsed.map((m) => (
                <label key={m.key} className="flex flex-col gap-1">
                  <span className="text-q-body-sm-medium text-foreground">
                    {m.label}
                  </span>
                  <span className="flex items-center gap-2">
                    <input
                      inputMode="decimal"
                      value={values[m.key] ?? ""}
                      placeholder={String(m.average)}
                      onChange={(event) =>
                        setValues({ ...values, [m.key]: event.target.value })
                      }
                      aria-invalid={m.bad || undefined}
                      className={
                        "w-24 rounded-lg border bg-black/20 px-2 py-1.5 text-q-body-sm-regular text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60 " +
                        (m.bad ? "border-red-400/70" : "border-white/10")
                      }
                    />
                    <span className="text-q-caption-sm-regular text-q-text-secondary">
                      cm
                    </span>
                  </span>
                  <span className="text-q-caption-sm-regular text-q-text-tertiary">
                    {m.bad ? "Bitte zwischen 40 und 220 cm." : m.how}
                  </span>
                </label>
              ))}
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-q-body-sm-medium text-foreground">
                Nahtzugabe
              </span>
              <div
                role="radiogroup"
                aria-label="Nahtzugabe"
                className="flex w-fit rounded-full border border-white/10 p-1"
              >
                {SEAMS.map((seam) => (
                  <button
                    key={seam.value}
                    type="button"
                    role="radio"
                    aria-checked={naht === seam.value}
                    onClick={() => setNaht(seam.value)}
                    className={
                      "rounded-full px-3 py-1 text-q-body-sm-medium " +
                      (naht === seam.value
                        ? "bg-white/15 text-foreground"
                        : "text-q-text-secondary hover:text-foreground")
                    }
                  >
                    {seam.label}
                  </button>
                ))}
              </div>
              <span className="text-q-caption-sm-regular text-q-text-tertiary">
                Auf den Bögen: außen durchgezogen die Schnittkante, innen
                gestrichelt die Nahtlinie.
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setValues({})}
                className="rounded-full border border-white/10 px-3 py-1.5 text-q-body-sm-medium text-q-text-secondary hover:text-foreground"
              >
                Zurück auf Durchschnitt
              </button>
              <button
                type="button"
                disabled={invalid}
                onClick={save}
                className="rounded-full border border-primary/60 px-4 py-1.5 text-q-body-sm-medium text-primary hover:bg-primary/10 disabled:opacity-50"
              >
                Übernehmen
              </button>
            </div>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

function FolderInfo({ folder }: { folder: FolderResult }) {
  return (
    <div className="flex flex-col gap-1.5">
      <a
        href={folder.pdf}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1 text-q-caption-sm-medium text-foreground hover:bg-white/[0.06]"
      >
        <FileText className="size-3.5 shrink-0" />
        Mappe öffnen ({folder.seiten} S.)
      </a>
      <span className="text-q-caption-sm-regular text-q-text-tertiary">
        Liegt unter {folder.ablage.replace(/\/[^/]+$/, "")}
      </span>
    </div>
  )
}

function PatternInfo({ pattern }: { pattern: PatternResult }) {
  const link =
    "flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1 text-q-caption-sm-medium text-foreground hover:bg-white/[0.06]"
  const stoff = pattern.stoffbedarf_m?.toLocaleString("de-DE", {
    minimumFractionDigits: 2,
  })
  return (
    <div className="flex flex-col gap-1.5">
      {pattern.kleidung.length ? (
        <span
          className="text-q-caption-sm-regular text-q-text-secondary"
          title={pattern.kleidung
            .map((k) => `${k.name}: ${k.merkmale.join(", ")}`)
            .join("\n")}
        >
          Erkannt:{" "}
          <span className="text-foreground">
            {pattern.kleidung.map((k) => k.name).join(", ")}
          </span>
        </span>
      ) : null}
      <span className="text-q-caption-sm-regular text-q-text-secondary">
        {pattern.schnittteile.length} Schnittteile
        {stoff ? ` · ca. ${stoff} m Stoff (140 cm breit)` : ""}
        {pattern.nahtzugabe_cm
          ? ` · mit ${String(pattern.nahtzugabe_cm).replace(".", ",")} cm Naht`
          : ""}
        {pattern.eigene_masse ? " · eigene Maße" : ""}
      </span>
      <a href={pattern.a4} target="_blank" rel="noreferrer" className={link}>
        <ExternalLink className="size-3.5 shrink-0" />
        A4 zum Ausdrucken
        {pattern.a4_seiten ? ` (${pattern.a4_seiten} S.)` : ""}
      </a>
      {pattern.gross.map((part) => (
        <a
          key={part.url}
          href={part.url}
          target="_blank"
          rel="noreferrer"
          className={link}
        >
          <ExternalLink className="size-3.5 shrink-0" />
          Originalgröße · {part.teil}
        </a>
      ))}
    </div>
  )
}

const CLOTH_PATTERNS: { value: FabricPattern; label: string; hint: string }[] =
  [
    {
      value: "uni",
      label: "Uni",
      hint: "einfarbig, mit feiner Leinwandbindung",
    },
    {
      value: "karo",
      label: "Karo",
      hint: "Vichy-Karo – zeigt am deutlichsten Fadenlauf und Nähte",
    },
    {
      value: "streifen",
      label: "Streifen",
      hint: "Längsstreifen im Fadenlauf",
    },
    { value: "jeans", label: "Jeans", hint: "Köperbindung mit Schrägrippen" },
  ]

const CLOTH_COLORS = [
  "#b5482f",
  "#2f4f7f",
  "#1f2a44",
  "#4b3f72",
  "#3f6b4e",
  "#c9a227",
  "#8a8a8a",
  "#f4f4f1",
  "#e8e2d6",
  "#1b1b1b",
]

const KIND_LABEL: Record<GarmentKind, string> = {
  upper: "Oberteil",
  lower: "Unterteil",
  wholebody: "Ganzkörper",
}

/** The garments of the pattern linked to the block (its PDFs name the part, its description
    the garment, both in the same order) – before the pattern is there: top and bottom. */
function garmentsOf(
  flow: Flow,
  block: FlowBlock
): { kind: GarmentKind; name: string }[] {
  const link = flow.links.find((l) => l.to === block.id && l.port === "schnitt")
  const pattern = flow.blocks.find((b) => b.id === link?.from)?.result?.pattern
  const kinds = Object.entries(KIND_LABEL)
  const known = (pattern?.gross ?? []).flatMap((part, i) => {
    const kind = kinds.find(([, label]) => label === part.teil)?.[0]
    if (!kind) return []
    const named =
      pattern?.kleidung.length === pattern?.gross.length
        ? pattern?.kleidung[i]?.name
        : undefined
    return [{ kind: kind as GarmentKind, name: named ?? part.teil }]
  })
  return known.length
    ? known
    : [
        { kind: "upper", name: KIND_LABEL.upper },
        { kind: "lower", name: KIND_LABEL.lower },
      ]
}

type Garment = { kind: GarmentKind; name: string }

const complete = (guess?: FabricGuess): guess is FabricChoice =>
  !!guess?.muster && !!guess.farbe

/** A garment's fabric: what the user picked, else what the Steckbrief says (when it says both). */
function clothOf(
  block: FlowBlock,
  guesses: Partial<Record<GarmentKind, FabricGuess>>,
  kind: GarmentKind
): FabricChoice | undefined {
  const guess = guesses[kind]
  return block.stoffe?.[kind] ?? (complete(guess) ? guess : undefined)
}

/** The Steckbrief linked to the 3D block: is there one, and what it says once it is through. */
function steckbriefOf(flow: Flow, block: FlowBlock, garments: Garment[]) {
  const link = flow.links.find((l) => l.to === block.id && l.port === "text")
  const from = flow.blocks.find((b) => b.id === link?.from)
  const profile = from && !from.off ? from.result?.text : undefined
  return {
    linked: !!from && !from.off,
    guesses: profile ? fabricFromProfile(profile, garments) : {},
  }
}

/** "Stoff ● Uni · ● Jeans – aus dem Steckbrief" – a click opens the fabric per garment. */
function ClothRow({
  block,
  flow,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  flow: Flow
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const [open, setOpen] = useState(false)
  const garments = garmentsOf(flow, block)
  const { linked, guesses } = steckbriefOf(flow, block, garments)
  const from = (kind: GarmentKind) =>
    block.stoffe?.[kind]
      ? "selbst gewählt"
      : complete(guesses[kind])
        ? "aus dem Steckbrief"
        : linked
          ? "kommt aus dem Steckbrief"
          : "wird beim Start gefragt"
  const sources = [...new Set(garments.map((g) => from(g.kind)))]
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        title="Stoffmuster und Farbe je Kleidungsstück – ohne eigene Wahl aus dem Stoff-Steckbrief"
        className="mx-2.5 mb-2 flex items-center gap-2 rounded-lg border border-white/10 px-2 py-1.5 text-left text-q-caption-sm-regular text-q-text-secondary hover:bg-white/[0.05] hover:text-foreground disabled:opacity-50"
      >
        <Palette className="size-3.5 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-1 truncate">
            {garments.map((g, i) => {
              const cloth = clothOf(block, guesses, g.kind)
              return (
                <span key={g.kind} className="flex items-center gap-1">
                  {i ? <span aria-hidden>·</span> : null}
                  <span
                    className={cn(
                      "size-2.5 shrink-0 rounded-full border",
                      cloth
                        ? "border-white/30"
                        : "border-dashed border-white/40"
                    )}
                    style={{ backgroundColor: cloth?.farbe }}
                  />
                  {cloth
                    ? CLOTH_PATTERNS.find((p) => p.value === cloth.muster)
                        ?.label
                    : KIND_LABEL[g.kind]}
                </span>
              )
            })}
          </span>
          <span className="truncate text-q-text-tertiary">
            {sources.join(" · ")}
          </span>
        </span>
        <Settings
          className="size-4 shrink-0 text-foreground"
          aria-label="Einstellungen"
        />
      </button>
      <ClothDialog
        open={open}
        garments={garments}
        stoffe={block.stoffe}
        guesses={guesses}
        onClose={() => setOpen(false)}
        onSave={(stoffe) => {
          onPatch({ stoffe, status: "idle", error: undefined })
          setOpen(false)
        }}
      />
    </>
  )
}

/** Pattern and color of one garment – in the dialog and in the block when it asks. */
function ClothPicker({
  name,
  value,
  small,
  onChange,
}: {
  name: string
  value: FabricGuess
  small?: boolean
  onChange: (patch: FabricGuess) => void
}) {
  return (
    <>
      <div
        role="radiogroup"
        aria-label={`Muster für ${name}`}
        className={cn(
          "flex flex-wrap",
          // narrow in the block: single chips that wrap; in the dialog one bar
          small ? "gap-1" : "w-fit rounded-full border border-white/10 p-1"
        )}
      >
        {CLOTH_PATTERNS.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={value.muster === p.value}
            title={p.hint}
            onClick={() => onChange({ muster: p.value })}
            className={cn(
              "rounded-full",
              small
                ? "border border-white/10 px-2 py-0.5 text-q-caption-sm-medium"
                : "px-3 py-1 text-q-body-sm-medium",
              value.muster === p.value
                ? "bg-white/15 text-foreground"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div
        role="radiogroup"
        aria-label={`Farbe für ${name}`}
        className="flex flex-wrap items-center gap-1.5"
      >
        {CLOTH_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={value.farbe === color}
            aria-label={color}
            onClick={() => onChange({ farbe: color })}
            className={cn(
              "rounded-full border-2",
              small ? "size-5" : "size-6",
              value.farbe === color
                ? "border-primary"
                : "border-white/15 hover:border-white/40"
            )}
            style={{ backgroundColor: color }}
          />
        ))}
        <label
          title="Eigene Farbe wählen"
          className="ml-1 flex cursor-pointer items-center gap-1.5 text-q-caption-sm-regular text-q-text-secondary hover:text-foreground"
        >
          <input
            type="color"
            value={value.farbe ?? "#888888"}
            onChange={(event) => onChange({ farbe: event.target.value })}
            className={cn(
              "cursor-pointer rounded-full border-0 bg-transparent p-0",
              small ? "size-5" : "size-6",
              value.farbe &&
                !CLOTH_COLORS.includes(value.farbe) &&
                "ring-2 ring-primary"
            )}
          />
          eigene
        </label>
      </div>
    </>
  )
}

function ClothDialog({
  open,
  garments,
  stoffe,
  guesses,
  onClose,
  onSave,
}: {
  open: boolean
  garments: Garment[]
  stoffe?: FlowBlock["stoffe"]
  guesses: Partial<Record<GarmentKind, FabricGuess>>
  onClose: () => void
  onSave: (stoffe: FlowBlock["stoffe"]) => void
}) {
  const [values, setValues] = useState<
    Partial<Record<GarmentKind, FabricGuess>>
  >({})
  const [wasOpen, setWasOpen] = useState(false)
  const automatic = () =>
    Object.fromEntries(garments.map((g) => [g.kind, guesses[g.kind] ?? {}]))
  if (open !== wasOpen) {
    // fill the form from the block each time it opens
    setWasOpen(open)
    if (open)
      setValues(
        Object.fromEntries(
          garments.map((g) => [
            g.kind,
            stoffe?.[g.kind] ?? guesses[g.kind] ?? {},
          ])
        )
      )
  }
  const change = (kind: GarmentKind, patch: FabricGuess) =>
    setValues((current) => ({
      ...current,
      [kind]: { ...current[kind], ...patch },
    }))
  /** kept as the user's own only where it differs from the Steckbrief – the rest follows it */
  const save = () => {
    const next = { ...stoffe }
    for (const g of garments) {
      const value = values[g.kind]
      const guess = guesses[g.kind]
      const same =
        complete(guess) &&
        value?.muster === guess.muster &&
        value?.farbe === guess.farbe
      if (complete(value) && !same) next[g.kind] = value
      else delete next[g.kind]
    }
    onSave(next)
  }
  const anyGuess = garments.some((g) => guesses[g.kind])
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Stoff für die 3D-Kleidung</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Ohne eigene Wahl nimmt der Baustein Farbe und Stoffart aus dem
              angeschlossenen Stoff-Steckbrief (Denim wird Jeans, kariert Karo,
              gestreift Streifen, sonst Uni). Was dort fehlt, fragt er beim
              Start. Das Muster folgt dem Fadenlauf der Schnittteile; gerechnet
              wird mit GarmentCodes Standardstoff.
            </p>
            {garments.map((g) => (
              <div key={g.kind} className="flex flex-col gap-2">
                <span className="text-q-body-sm-medium text-foreground">
                  {g.name}
                  {g.name !== KIND_LABEL[g.kind]
                    ? ` (${KIND_LABEL[g.kind]})`
                    : ""}
                </span>
                <ClothPicker
                  name={g.name}
                  value={values[g.kind] ?? {}}
                  onChange={(patch) => change(g.kind, patch)}
                />
              </div>
            ))}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setValues(automatic())}
                className="rounded-full border border-white/10 px-3 py-1.5 text-q-body-sm-medium text-q-text-secondary hover:text-foreground"
              >
                {anyGuess ? "Wie im Steckbrief" : "Auswahl leeren"}
              </button>
              <button
                type="button"
                onClick={save}
                className="rounded-full border border-primary/60 px-4 py-1.5 text-q-body-sm-medium text-primary hover:bg-primary/10"
              >
                Übernehmen
              </button>
            </div>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

/** Inside the block (framed red): neither the user nor the Steckbrief named a garment's fabric –
    pick it here, the run waits. */
function ClothQuestion({
  garments,
  text,
  onAnswer,
}: {
  garments: NonNullable<BlockQuestion["stoff"]>
  text?: string
  onAnswer: (answer: Answer) => void
}) {
  const [values, setValues] = useState<
    Partial<Record<GarmentKind, FabricGuess>>
  >(() => Object.fromEntries(garments.map((g) => [g.kind, g.guess])))
  const chosen = garments.flatMap((g) => {
    const value = values[g.kind]
    return complete(value) ? [[g.kind, value] as const] : []
  })
  const button =
    "flex-1 rounded-lg border px-2 py-1.5 text-q-caption-sm-medium transition-colors disabled:opacity-40"
  return (
    <div
      role="alertdialog"
      aria-label="Stoff wählen"
      className="flex flex-col gap-2.5 rounded-lg border border-red-400/40 bg-red-400/[0.07] p-2.5"
    >
      <span className="flex items-center gap-1.5 text-q-caption-sm-medium text-red-100">
        <Palette className="size-3.5 shrink-0" />
        Welcher Stoff?
      </span>
      <p className="text-q-caption-sm-regular text-q-text-secondary">
        {text} Wähle Muster und Farbe – dann geht es weiter.
      </p>
      {garments.map((g) => (
        <div key={g.kind} className="flex flex-col gap-1.5">
          <span className="text-q-caption-sm-medium text-foreground">
            {g.name}
          </span>
          <ClothPicker
            name={g.name}
            value={values[g.kind] ?? {}}
            small
            onChange={(patch) =>
              setValues((current) => ({
                ...current,
                [g.kind]: { ...current[g.kind], ...patch },
              }))
            }
          />
        </div>
      ))}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={chosen.length < garments.length}
          onClick={() => onAnswer({ stoffe: Object.fromEntries(chosen) })}
          className={
            button + " border-primary/60 text-primary hover:bg-primary/10"
          }
        >
          Weiter
        </button>
        <button
          type="button"
          onClick={() => onAnswer("ueberspringen")}
          className={
            button +
            " border-white/15 text-q-text-secondary hover:bg-white/[0.06] hover:text-foreground"
          }
        >
          Überspringen
        </button>
      </div>
    </div>
  )
}

/** The 3D preview: renders all around the garment. It turns by itself (one turn in about four seconds, not with
    reduced motion) until the pointer or the keyboard focus is on it; dragging (or the arrow keys) turns it,
    a click without dragging opens the large view. */
function Turntable({
  frames,
  onOpen,
  label,
}: {
  frames: string[]
  onOpen: () => void
  label: string
}) {
  const [index, setIndex] = useState(0)
  const [held, setHeld] = useState(false)
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null)
  const count = frames.length
  const turn = (to: number) => setIndex(((to % count) + count) % count)
  const degrees = Math.round((index * 360) / count)
  useEffect(() => {
    if (held || count < 2) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    // 96 views (new results) at 24 a second; the twelve of older results a bit slower than that
    const timer = window.setInterval(
      () => setIndex((i) => (i + 1) % count),
      Math.max(4000 / count, 1000 / 24)
    )
    return () => window.clearInterval(timer)
  }, [held, count])
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`${label}: zum Drehen ziehen oder Pfeiltasten`}
      aria-valuemin={0}
      aria-valuemax={360 - 360 / count}
      aria-valuenow={degrees}
      aria-valuetext={`${degrees} Grad`}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") turn(index - 1)
        else if (event.key === "ArrowRight") turn(index + 1)
        else if (event.key === "Enter") onOpen()
        else return
        event.preventDefault()
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, from: index, moved: false }
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (!start) return
        // a hand trembling while clicking is no turn: only from a few pixels on (the click
        // still opens the large view)
        const dx = event.clientX - start.x
        if (!start.moved && Math.abs(dx) < 4) return
        start.moved = true
        // one full turn per 192 px, dragging right turns it towards the viewer's right
        turn(start.from - Math.round((dx * count) / 192))
      }}
      onPointerUp={() => {
        const start = drag.current
        drag.current = null
        if (start && !start.moved) onOpen()
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="relative aspect-[4/5] w-full cursor-ew-resize touch-none overflow-hidden rounded-lg bg-black/30 outline-none select-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {frames.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element -- local results bypass the image proxy
        <img
          key={src}
          src={src}
          alt=""
          draggable={false}
          className={cn(
            "absolute inset-0 size-full object-cover",
            i === index ? "opacity-100" : "opacity-0"
          )}
        />
      ))}
      <span className="pointer-events-none absolute bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] whitespace-nowrap text-white/85">
        <Rotate3d className="size-3" />
        ziehen zum Drehen
      </span>
    </div>
  )
}

/** The turntable in the block and, on a click, the large view as in Bild zu 3D: the 360° video in the
    studio light (older results without one: the main view), the close-up, the files and the numbers. */
function Garment3dPreview({
  result,
  label,
}: {
  result: Garment3dResult
  label: string
}) {
  const [view, setView] = useState<"drehung" | "nah" | null>(null)
  const clip = view === "drehung" ? result.video : undefined
  const folder = result.bild.replace(/\/[^/]+$/, "")
  const actions: CardAction[] = [
    view === "nah"
      ? {
          id: "turn",
          label: "360°-Drehung",
          icon: Rotate3d,
          onSelect: () => setView("drehung"),
        }
      : {
          id: "close",
          label: "Nahaufnahme",
          icon: ZoomIn,
          onSelect: () => setView("nah"),
        },
    {
      id: "glb",
      label: "GLB herunterladen",
      icon: Download,
      onSelect: () => void downloadMedia(result.glb, "3D-Kleidung.glb"),
    },
    {
      id: "blender",
      label: "In Blender öffnen",
      icon: Box,
      onSelect: () => void garment3dAction(result.id, "blender"),
    },
    {
      id: "folder",
      label: "Im Ordner zeigen",
      icon: FolderOpen,
      onSelect: () => void garment3dAction(result.id, "zeigen"),
    },
  ]
  const rows: GenerationDetailRow[] = [
    { id: "type", label: "Art", value: "3D-Kleidung (Stoffsimulation)" },
    { id: "model", label: "Modell", value: "GarmentCode · Blender EEVEE" },
    ...result.teile.map((part) => ({
      id: `teil-${part.name}`,
      label: part.name,
      value: `${part.teile} Schnittteile · ${part.naehte} Nähte · ${
        part.im_koerper
          ? `${part.im_koerper} Punkte im Körper`
          : "nichts im Körper"
      }`,
    })),
    {
      id: "body",
      label: "Körper",
      value:
        result.koerper === "angepasst"
          ? "Durchschnittskörper, an die Maße angenähert"
          : "Durchschnittskörper",
    },
    { id: "device", label: "Gerechnet auf", value: result.geraet },
    {
      id: "time",
      label: "Rechenzeit",
      value: `${Math.round(result.sekunden / 60)} min`,
    },
    {
      id: "location",
      label: "Gespeichert in",
      value: (
        <span className="block text-right break-all whitespace-normal">
          {result.ablage ?? folder}
        </span>
      ),
    },
  ]
  return (
    <>
      <Turntable
        frames={result.drehung}
        onOpen={() => setView("drehung")}
        label={label}
      />
      {view ? (
        <GenerationDetailModal
          open
          onOpenChange={(open) => {
            if (!open) setView(null)
          }}
          generation={{
            src: clip ?? (view === "nah" ? result.detail : result.bild),
            mediaType: clip ? "video" : "image",
            poster: result.bild,
            aspectRatio: 4 / 5,
            model: "GarmentCode · Blender EEVEE",
            purpose: "3D-Kleidung",
            createdAt: idTime(result.id),
          }}
          rows={rows}
          stageActions={actions}
        />
      ) : null}
    </>
  )
}

/** "2026-11-08_03-35-42" → its time in ms (the folder name is when the job started). */
function idTime(id: string) {
  const m = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)/.exec(id)
  return m
    ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime()
    : undefined
}

function Garment3dInfo({ result }: { result: Garment3dResult }) {
  const [busy, setBusy] = useState<"blender" | "zeigen" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const link =
    "flex items-center justify-center gap-1.5 rounded-lg border border-white/10 px-2 py-1 text-q-caption-sm-medium text-foreground hover:bg-white/[0.06] disabled:opacity-50"
  const number = (value?: number, digits = 1) =>
    value === undefined || value === null
      ? "–"
      : value.toLocaleString("de-DE", { maximumFractionDigits: digits })
  const act = async (aktion: "blender" | "zeigen") => {
    setBusy(aktion)
    setError(null)
    try {
      await garment3dAction(result.id, aktion)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="flex flex-col gap-1.5">
      <span
        className="flex items-center gap-1.5 text-q-caption-sm-medium text-primary"
        title="GarmentCode hat genau diese Schnittteile entlang ihrer Nähte zusammengenäht und auf den Körper fallen lassen – keine nur geometrische 3D-Ansicht."
      >
        <Check className="size-3.5 shrink-0" strokeWidth={3} />
        Echte Stoffsimulation
      </span>
      {result.teile.map((part) => (
        <span
          key={part.name}
          className="text-q-caption-sm-regular text-q-text-secondary"
          title={
            `${part.teile} Schnittteile, ${part.punkte} Punkte, ${part.dreiecke} Dreiecke` +
            (part.bilder ? ` · ${part.bilder} Simulationsbilder` : "") +
            ` · Abstand zum Körper mindestens ${number(part.abstand_min_cm, 2)} cm` +
            ` · Dehnung: 95 % der Kanten unter ${number(part.dehnung_95)} %` +
            ` · Stofffläche ${number(part.schnitt_m2, 2)} → ${number(part.drapiert_m2, 2)} m²`
          }
        >
          <span className="text-foreground">{part.name}</span>: {part.naehte}{" "}
          Nähte ·{" "}
          {part.im_koerper
            ? `${part.im_koerper} Punkte im Körper`
            : "nichts im Körper"}{" "}
          · Dehnung ⌀ {number(part.dehnung_median)} %
          {part.ueber?.length
            ? ` · über „${part.ueber.join(" und ")}“ simuliert`
            : ""}
          {part.hinweise.length ? ` · ${part.hinweise.join(", ")}` : ""}
        </span>
      ))}
      {result.fehlgeschlagen.map((part) => (
        <span
          key={part.name}
          className="text-q-caption-sm-regular text-q-state-error-fg"
        >
          {part.name}: {part.fehler}
        </span>
      ))}
      <span className="text-q-caption-sm-regular text-q-text-tertiary">
        {result.koerper === "angepasst"
          ? "Durchschnittskörper, an die Maße angenähert"
          : "Durchschnittskörper"}{" "}
        · Stoffwerte: GarmentCode-Standard
      </span>
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          title="3D-Modell mit Körper und Stoffmuster – für Webseiten und 3D-Programme"
          onClick={() => void downloadMedia(result.glb, "3D-Kleidung.glb")}
          className={link}
        >
          <Download className="size-3.5 shrink-0" />
          GLB
        </button>
        <button
          type="button"
          title="Die Blender-Szene: Stoffmaterial, Licht und Kamera"
          onClick={() => void downloadMedia(result.blend, "3D-Kleidung.blend")}
          className={link}
        >
          <Download className="size-3.5 shrink-0" />
          Blender
        </button>
        <a
          href={result.detail}
          target="_blank"
          rel="noreferrer"
          title="Stoff und Faltenwurf aus der Nähe"
          className={link}
        >
          <ExternalLink className="size-3.5 shrink-0" />
          Nahaufnahme
        </a>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void act("zeigen")}
          title="Den Ordner mit allen Dateien öffnen (auch OBJ und Prüfbericht)"
          className={link}
        >
          <FolderOpen className="size-3.5 shrink-0" />
          Ordner
        </button>
      </div>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void act("blender")}
        title="Im offenen Blender dazuladen – sonst Blender mit der ganzen Szene starten"
        className={link}
      >
        {busy === "blender" ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Rotate3d className="size-3.5 shrink-0" />
        )}
        In Blender öffnen
      </button>
      {error ? (
        <span
          role="alert"
          className="text-q-caption-sm-regular text-q-state-error-fg"
        >
          {error}
        </span>
      ) : null}
      {result.ablage ? (
        <span className="text-q-caption-sm-regular text-q-text-tertiary">
          Auch im ZIP unter {result.ablage.replace(/\/[^/]+$/, "")}
        </span>
      ) : null}
    </div>
  )
}

/** Blocks with a text field: its name for screen readers and its example. */
const PROMPT_FIELD: Partial<
  Record<BlockKind, [label: string, example: string]>
> = {
  szene: ["Neuer Hintergrund", "Neuer Hintergrund, z. B. Großstadt bei Nacht"],
  video: [
    "Was im Video passiert",
    "Was passiert im Clip, z. B. sie dreht sich und lacht",
  ],
  sammelordner: [
    "Was die Bilder zeigen",
    "Kurz beschreiben, z. B. „kurzer platinblonder Bob“ oder „schwarzer Nadelstreifenanzug“",
  ],
  veredeln: [
    "Für alle Bilder",
    "Für alle Bilder, z. B. „weiches Tageslicht, auf dem Tisch eine Vase mit Tulpen“",
  ],
}

const NAEHE_HINT: Record<Naehe, string> = {
  "sehr nah":
    "Behält noch mehr von der 3D-Ausgabe – wirkt dafür etwas weniger wie ein Foto.",
  nah: "Pose, Blickwinkel und Bildausschnitt bleiben, die KI macht ein Foto daraus (empfohlen).",
  locker:
    "Die KI malt freier – eine Rückansicht kann sich dabei schon nach vorne drehen.",
  frei: "Nur noch die Vorlagen zählen – der Blickwinkel kann deutlich abweichen.",
}

/** Krea 2's prompt for every view (German like the user's words – the bridge translates it). */
const KREA_BASE =
  "Fotorealistisches Foto, genau wie die Vorlage: dieselbe Pose, derselbe Bildausschnitt, dieselbe Perspektive und Brennweite, dieselben Formen und Farben."

/** The light as words for Krea 2 (FLUX gets the bridge's VEREDELN_LICHT); "wie 3D": keep it. */
const LICHT_TEXT: Record<Licht, string> = {
  "wie 3D": "Das Licht genau wie in der Vorlage.",
  Führungslicht:
    "Licht: ein weiches Hauptlicht von vorne seitlich, tiefe natürliche Schatten auf der anderen Seite.",
  Studio:
    "Studiolicht: ein weiches Hauptlicht von vorne seitlich und ein Aufheller von der Seite, der die Schatten sanft aufhellt.",
  "Studio + Reflex":
    "Studiolicht: weiches Hauptlicht von vorne seitlich, Aufheller von der Seite, ein Reflexlicht von hinten, das Haare, Schultern und Kanten umrandet, und ein eigenes Licht auf dem Hintergrund.",
  Tageslicht:
    "Licht: weiches natürliches Tageslicht von einem großen Fenster an der Seite, sanfte Schatten.",
  Kamerablitz:
    "Licht: direkter Kamerablitz von vorne, hartes Licht, klare Schatten direkt hinter der Person.",
}

const WEG_LABEL: Record<Weg, string> = {
  flux: "FLUX + Vorlagen",
  krea: "Krea 2 + Stärke",
}
const WEG_HINT: Record<Weg, string> = {
  flux: "FLUX.2 Klein bekommt die Bilder der Sammelordner als Vorlagen – Model, Kleidung und Raum bleiben gleich.",
  krea: "Wie beim Professor: jede 3D-Ansicht mit derselben niedrigen Stärke durch Krea 2 – das Rendering bleibt, wird nur fotografischer. Krea nimmt keine Vorlagenbilder, nur der Text der Sammelordner zählt.",
}

/** Fotoserie: FLUX.2 Klein with references or Krea 2 at a fixed strength – and that strength. */
function WegRow({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const weg = block.weg ?? "flux"
  const staerke = block.staerke ?? 0.3
  const pill = (active: boolean) =>
    cn(
      "flex-1 rounded-md px-1 py-1 text-[11px] leading-none whitespace-nowrap transition-colors disabled:opacity-50",
      active
        ? "bg-primary font-semibold text-black"
        : "text-q-text-secondary hover:text-foreground"
    )
  return (
    <div className="flex flex-col gap-1">
      <span className="text-q-caption-sm-regular text-q-text-secondary">
        Bild-KI
      </span>
      <div
        role="group"
        aria-label="Bild-KI der Fotoserie"
        className="flex rounded-lg border border-white/10 bg-black/20 p-0.5"
      >
        {WEGE.map((choice) => (
          <button
            key={choice}
            type="button"
            disabled={disabled}
            aria-pressed={weg === choice}
            title={WEG_HINT[choice]}
            onClick={() => onPatch({ weg: choice })}
            className={pill(weg === choice)}
          >
            {WEG_LABEL[choice]}
          </button>
        ))}
      </div>
      {weg === "krea" ? (
        <>
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            Stärke (wie viel neu gemalt wird)
          </span>
          <div
            role="group"
            aria-label="Stärke der Fotoserie"
            className="flex rounded-lg border border-white/10 bg-black/20 p-0.5"
          >
            {STAERKEN.map((value) => (
              <button
                key={value}
                type="button"
                disabled={disabled}
                aria-pressed={staerke === value}
                title={
                  value <= 0.3
                    ? "Niedrig: das Rendering bleibt fast 1:1, nur fotorealistischer (Startwert des Professors: 0,3)"
                    : value >= 0.6
                      ? "Hoch: lebendiger, aber Gesicht und Kleidung können sich verändern"
                      : "Mittel: etwas freier gemalt"
                }
                onClick={() => onPatch({ staerke: value })}
                className={pill(staerke === value)}
              >
                {value.toLocaleString("de-DE")}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}

const LICHT_HINT: Record<Licht, string> = {
  "wie 3D": "Kein eigenes Licht – die KI nimmt das Licht der 3D-Ansicht.",
  Führungslicht:
    "Ein weiches Hauptlicht von vorne seitlich, tiefe Schatten auf der anderen Seite.",
  Studio:
    "Hauptlicht plus Aufheller von der Seite – die Schatten werden weicher.",
  "Studio + Reflex":
    "Hauptlicht, Aufheller, ein Reflex von hinten auf Haaren und Mantelkanten und Licht auf dem Hintergrund.",
  Tageslicht: "Weiches Tageslicht von einem großen Fenster an der Seite.",
  Kamerablitz:
    "Direkter Blitz von vorne: hartes Licht, klare Schatten direkt hinter der Person.",
}

/** Fotoserie: the light set for every picture – the professor's light series. */
function LichtRow({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const chosen = block.licht ?? "wie 3D"
  return (
    <div className="flex flex-col gap-1">
      <span className="text-q-caption-sm-regular text-q-text-secondary">
        Licht
      </span>
      <div
        role="group"
        aria-label="Licht der Fotoserie"
        className="grid grid-cols-2 gap-0.5 rounded-lg border border-white/10 bg-black/20 p-0.5"
      >
        {LICHT.map((light) => (
          <button
            key={light}
            type="button"
            disabled={disabled}
            aria-pressed={chosen === light}
            title={LICHT_HINT[light]}
            onClick={() => onPatch({ licht: light })}
            className={cn(
              "rounded-md px-1 py-1 text-[11px] leading-none whitespace-nowrap transition-colors disabled:opacity-50",
              chosen === light
                ? "bg-primary font-semibold text-black"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {light}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Fotoserie: how close the photos stay to the 3D views, and a new variant of the whole series. */
function NaeheRow({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const chosen = block.naehe ?? "nah"
  return (
    <div className="flex flex-col gap-1">
      <span className="text-q-caption-sm-regular text-q-text-secondary">
        Nähe zur 3D-Ansicht
      </span>
      <div className="flex items-center gap-1">
        <div
          role="group"
          aria-label="Nähe zur 3D-Ansicht"
          className="flex flex-1 rounded-lg border border-white/10 bg-black/20 p-0.5"
        >
          {NAEHE.map((level) => (
            <button
              key={level}
              type="button"
              disabled={disabled}
              aria-pressed={chosen === level}
              title={NAEHE_HINT[level]}
              onClick={() => onPatch({ naehe: level })}
              className={cn(
                "flex-1 rounded-md px-1 py-1 text-[11px] leading-none whitespace-nowrap transition-colors disabled:opacity-50",
                chosen === level
                  ? "bg-primary font-semibold text-black"
                  : "text-q-text-secondary hover:text-foreground"
              )}
            >
              {level}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={disabled || block.seed === undefined}
          onClick={() =>
            onPatch({ seed: undefined, status: "idle", result: undefined })
          }
          title="Andere Variante: beim nächsten Start ein neuer Zufallswert für die ganze Serie"
          aria-label="Andere Variante der Fotoserie"
          className="flex size-7 shrink-0 items-center justify-center rounded-lg text-q-text-secondary hover:bg-white/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
        >
          <RotateCcw className="size-3.5" />
        </button>
      </div>
    </div>
  )
}

/** A photo series: every photo small, a click opens it large. */
function SeriesGrid({ images, label }: { images: string[]; label: string }) {
  return (
    <div className="grid grid-cols-3 gap-1">
      {images.map((url, i) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noreferrer"
          title={`Ansicht ${i + 1} groß ansehen`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- local results bypass the image proxy */}
          <img
            src={url}
            alt={`${label}: Ansicht ${i + 1}`}
            className="block aspect-[3/4] w-full rounded-md bg-black/30 object-cover"
          />
        </a>
      ))}
    </div>
  )
}

/** An input block that holds several pictures (3D views, a Sammelordner): small tiles, each with
    its own ×, and a tile to add more – several files can be dropped at once. */
function ManyImagesInput({
  images,
  max,
  library,
  upload,
  disabled,
  onChange,
}: {
  images: string[]
  max: number
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  disabled: boolean
  onChange: (images: string[]) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // the newest list – two uploads in a row each add to what the other one added
  const latest = useRef(images)
  useEffect(() => {
    latest.current = images
  }, [images])
  const add = (urls: string[]) => {
    const fresh = urls.filter((url) => url && !latest.current.includes(url))
    if (!fresh.length) return
    latest.current = [...latest.current, ...fresh].slice(0, max)
    onChange(latest.current)
  }
  const take = async (files: File[]) => {
    const pictures = files.filter((f) => f.type.startsWith("image/"))
    if (!pictures.length) return
    setBusy(true)
    setError(null)
    try {
      for (const file of pictures.slice(0, max - latest.current.length))
        add([(await upload(file)).src])
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }
  const { over, armed, handlers } = useDropTarget(
    (files) => void take(files),
    (urls) => add(urls)
  )
  const addTile = (
    <AssetLibraryModal
      items={library}
      onUpload={upload}
      accept={["image"]}
      onSelect={(selection: AssetSelection) => add([selection.src])}
      trigger={
        <button
          type="button"
          disabled={disabled || busy}
          aria-label="Bild hinzufügen"
          className={cn(
            "relative flex w-full flex-col items-center justify-center gap-1 rounded-lg text-center transition-[background-color,transform] duration-200",
            images.length ? "aspect-square" : "h-24",
            (over || armed) && "scale-[1.03] bg-primary/5"
          )}
        >
          <MarchingBorder active={over || armed} radius={8} />
          {busy ? (
            <Loader2 className="size-5 animate-spin text-q-text-secondary" />
          ) : (
            <Plus className="size-5 text-q-text-secondary" />
          )}
          {images.length ? null : (
            <>
              <span className="text-sm font-bold text-foreground">
                Bilder aussuchen
              </span>
              <span className="text-xs font-bold text-foreground/60">
                oder mehrere hierher ziehen
              </span>
            </>
          )}
        </button>
      }
    />
  )
  return (
    <div {...handlers} className="flex flex-col gap-1.5">
      {images.length ? (
        <div className="grid grid-cols-3 gap-1.5">
          {images.map((url, i) => (
            <div
              key={url}
              className="group/thumb relative aspect-square overflow-hidden rounded-md bg-black/30"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- user uploads bypass the image proxy */}
              <img
                src={url}
                alt={`Bild ${i + 1}`}
                className="size-full object-cover"
              />
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  onChange(latest.current.filter((other) => other !== url))
                }
                aria-label={`Bild ${i + 1} entfernen`}
                className="absolute top-0.5 right-0.5 flex size-5 items-center justify-center rounded-full bg-black/70 text-white opacity-0 group-hover/thumb:opacity-100 hover:bg-black/90 focus-visible:opacity-100"
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
          {images.length < max ? addTile : null}
        </div>
      ) : (
        addTile
      )}
      {images.length ? (
        <span className="text-q-caption-sm-regular text-q-text-tertiary">
          {images.length} {images.length === 1 ? "Bild" : "Bilder"} · höchstens{" "}
          {max}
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

function ImageInput({
  image,
  library,
  upload,
  disabled,
  onChange,
}: {
  image?: string
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  disabled: boolean
  onChange: (image: string | undefined) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const take = async (files: File[]) => {
    const file = files.find((f) => f.type.startsWith("image/"))
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      onChange((await upload(file)).src)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }
  const { over, armed, handlers } = useDropTarget(
    (files) => void take(files),
    (urls) => urls[0] && onChange(urls[0])
  )
  if (image)
    return (
      <div className="relative">
        {/* the whole picture, portrait or landscape: the box takes its shape (very tall ones
            stop at 24rem and are shown whole, a little narrower) */}
        {/* eslint-disable-next-line @next/next/no-img-element -- user uploads bypass the image proxy */}
        <img
          src={image}
          alt="Eingangsbild"
          className="mx-auto block h-auto max-h-96 w-auto max-w-full rounded-lg"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(undefined)}
          aria-label="Bild entfernen"
          className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
        >
          <X className="size-3.5" />
        </button>
      </div>
    )
  return (
    <div {...handlers}>
      <AssetLibraryModal
        items={library}
        onUpload={upload}
        accept={["image"]}
        onSelect={(selection: AssetSelection) => onChange(selection.src)}
        trigger={
          <button
            type="button"
            disabled={disabled}
            className={cn(
              "relative flex h-28 w-full flex-col items-center justify-center gap-1.5 rounded-lg text-center transition-[background-color,box-shadow,transform] duration-200",
              (over || armed) && "scale-[1.03] bg-primary/5"
            )}
          >
            <MarchingBorder active={over || armed} radius={8} />
            {busy ? (
              <Loader2 className="size-5 animate-spin text-q-text-secondary" />
            ) : (
              <Plus className="size-5 text-q-text-secondary" />
            )}
            <span className="text-sm font-bold text-foreground">
              Bild aussuchen
            </span>
            <span className="text-xs font-bold text-foreground/60">
              oder hierher ziehen
            </span>
          </button>
        }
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
  )
}

const FABRIC_ROWS: {
  key: keyof FabricProfile["teile"][number]
  label: string
}[] = [
  { key: "oberstoff", label: "Oberstoff" },
  { key: "webart", label: "Webart" },
  { key: "gewicht", label: "Gewicht" },
  { key: "dehnbar", label: "Dehnbarkeit" },
  { key: "farbe", label: "Farbe" },
  { key: "verschluesse", label: "Verschlüsse" },
  { key: "details", label: "Details" },
  { key: "stoffbedarf", label: "Stoffbedarf" },
  { key: "naehhinweise", label: "Nähhinweise" },
]

function FabricDialog({
  profile,
  onClose,
}: {
  profile: FabricProfile | null
  onClose: () => void
}) {
  return (
    <Dialog open={profile !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>Stoff-Steckbrief</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {profile ? (
            <div className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1">
              <p className="rounded-lg border border-amber-300/30 bg-amber-300/5 px-3 py-2 text-q-body-sm-regular text-amber-100">
                {profile.hinweis} Maße kann man aus einem Foto nicht ablesen –
                die Schneiderei braucht echte Körpermaße.
              </p>
              {profile.teile.map((part) => (
                <section key={part.name} className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-q-body-md-medium text-foreground">
                    <span
                      className="size-4 rounded-full border border-white/20"
                      style={{ backgroundColor: part.farbcode }}
                    />
                    {part.name}
                  </h3>
                  <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-q-body-sm-regular">
                    {FABRIC_ROWS.map((row) => (
                      <div key={row.key} className="contents">
                        <dt className="text-q-text-secondary">{row.label}</dt>
                        <dd className="text-foreground">
                          {String(part[row.key])}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <table className="mt-1 w-full text-left text-q-body-sm-regular">
                    <thead className="text-q-text-secondary">
                      <tr className="border-b border-white/10">
                        <th className="py-1 pr-3 font-normal">Schnittteil</th>
                        <th className="py-1 pr-3 font-normal">Anzahl</th>
                        <th className="py-1 font-normal">Stoff</th>
                      </tr>
                    </thead>
                    <tbody>
                      {part.schnittteile.map((piece) => (
                        <tr
                          key={piece.teil}
                          className="border-b border-white/5"
                        >
                          <td className="py-1 pr-3 text-foreground">
                            {piece.teil}
                          </td>
                          <td className="py-1 pr-3 text-foreground">
                            {piece.anzahl}×
                          </td>
                          <td className="py-1 text-foreground">
                            {piece.stoff}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))}
              {profile.sekunden ? (
                <span className="text-q-caption-sm-regular text-q-text-tertiary">
                  Geschätzt von {profile.modell ?? "Gemma 4"} in{" "}
                  {Math.round(profile.sekunden)} s – aus dem Foto, nicht
                  gemessen.
                </span>
              ) : null}
            </div>
          ) : null}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
