"use client"

/**
 * Bereich „3D“: Bild zu 3D (TRELLIS.2), Bewegung aus Video (SAM 3D Body) und Text zu 3D (Blender-Chat).
 * Aufträge über die Brücke (/local/3d, /local/blender/chat), Zustand der Aufträge: lib/studio/threed-job.ts.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import {
  Box,
  Code2,
  Download,
  FolderOpen,
  Loader2,
  PersonStanding,
  Plus,
  Scissors,
  Send,
  Settings,
  Square,
  Trash2,
  Type,
  X,
} from "lucide-react"

import {
  blenderAction,
  listThreeD,
  loadBlender,
  sendBlenderChat,
  threeDAction,
} from "@/generation/actions"
import type { ModelEntry } from "@/generation/catalog"
import { useScenes } from "@/generation/stores/scenes"
import type { Scene } from "@/generation/stores/scenes"
import { useThreeDOptions } from "@/generation/stores/threed-options"
import { downloadMedia } from "@/lib/studio/download-media"
import { useProjects } from "@/lib/studio/projects"
import {
  buildThreeD,
  clearThreeDNotice,
  resumeThreeD,
  stopThreeD,
  tidyThreeD,
  useThreeDJobs,
} from "@/lib/studio/threed-job"
import type { ThreeDJob } from "@/lib/studio/threed-job"
import { nominalGb, useSystem } from "@/lib/studio/use-system"
import type { AssetLibraryItem, AssetSelection } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"

import type { CardAction } from "./generation-card"
import { GenerationDetailModal } from "./generation-detail"
import type { GenerationDetailRow } from "./generation-detail"
import { SelectionBar, SelectMark, SelectToggle } from "./selection-bar"
import { AssetLibraryModal } from "./asset-library"
import { DropGlow } from "./drop-glow"
import { FadeScroll } from "./fade-scroll"
import { MarchingBorder } from "./marching-border"
import {
  FitRing,
  modelFit,
  ModelsFolderRow,
  PillSelect,
} from "./studio-prompt-box"
import { ToolPills } from "./tool-bar"
import { useDropTarget } from "./tool-stage"

/**
 * 3D on this PC: "Bild zu 3D" builds a textured object (GLB) from one image with TRELLIS.2,
 * "Bewegung aus Video" turns a person's movement into a BVH file and an animated figure with
 * SAM 3D Body – both run in ComfyUI through the bridge and land under Ergebnisse/KI-3D.
 * "Text zu 3D" lets a local language model build in an open Blender (add-on
 * blender/ki_studio_blender.py): every project is a studio project with its own Blender
 * scene and chat, opened from the sidebar it continues exactly that scene. Laid out like
 * Vocals: results on top, the window below.
 */

type Art = "objekt" | "bewegung"
type Tool = Art | "text"

type Result = {
  id: string
  art: Art
  name: string
  /** the name Gemma gave it (Speichereinstellungen) – shown in place of the source's name */
  titel?: string
  qualitaet: string
  rechenzeit: number
  erstellt: number
  quelle_url?: string
  ordner: string
  links: {
    modell?: string
    bewegung?: string
    video?: string
    vorschau?: string
    uv_modell?: string
    uv_vorher?: string
    uv_nachher?: string
    /** the 360° turn (switch "360°-Vorschau"): plays on hover, large on click */
    drehung?: string
  }
  ablage: {
    modell?: string
    bewegung?: string
    video?: string
    uv_modell?: string
    drehung?: string
  }
  seed?: number
  /** the model's mesh, counted while the turn was rendered */
  punkte?: number
  flaechen?: number
  drehung_sekunden?: number
  uv_automatisch?: boolean
  drehung_an?: boolean
  dauer?: number | null
  /** after "UV aufräumen" (blender/uv_aufraeumen.py): the UV map before and after */
  uv?: { vorher: UvFigures; nachher: UvFigures; sekunden: number }
}

type UvFigures = {
  flaechen: number
  inseln: number
  /** share of the surface in islands that are visibly stretched */
  verzogen: number
}

type Turn = {
  id: string
  frage: string
  antwort?: string
  fehler?: string | null
  code?: string
  denkzeit?: number
  modell?: string
}

type BlenderState = {
  verbunden: boolean
  version?: string
  anzahl?: number
  /** the file open in Blender */
  datei?: string
  /** the add-on predates Text zu 3D: it can't say whether unsaved work is open, so the
      studio doesn't switch scenes – Blender needs a restart from here */
  veraltet?: boolean
  installiert: boolean
  addon: string
  laeuft: boolean
  schritt: string
  /** the project a step is running in */
  projekt_laeuft?: string | null
  modelle: { id: string; name: string }[]
  /** asked with a project: its chat, its scene, and whether Blender shows it right now */
  verlauf?: Turn[]
  szene?: Scene | null
  offen?: boolean
}

// how far the list reaches under the window below, where it fades away
const UNDER_WINDOW = 24

const HINTS: Record<Tool, string> = {
  objekt:
    "Ein Bild hinzufügen – TRELLIS.2 baut daraus ein 3D-Objekt mit Farben und Material, fertig für Blender.",
  bewegung:
    "Ein Video mit einer Person hinzufügen – SAM 3D Body holt die Bewegung heraus, als BVH-Datei und als animierte Figur.",
  text: "Beschreib, was entstehen soll – ein Sprachmodell baut es im offenen Blender. Jedes Projekt hat seine eigene Szene und merkt sich alles bis zum Löschen.",
}

const ENGINE: Record<
  Art,
  {
    name: string
    /** right of the bold name, like in Bild and Video */
    released: string
    line: string
    vramGb: number
    hover: string
  }
> = {
  objekt: {
    name: "TRELLIS.2 4B",
    released: "Dez. 2025",
    line: "4 Mrd. Parameter · int8",
    vramGb: 10,
    hover:
      "Baut aus einem einzigen Bild ein 3D-Objekt mit Form, Farbe, Rauheit und Metall – die Rückseite ergänzt es selbst. Ohne Prompt, nur das Bild zählt. Gut für Gegenstände, Figuren und Möbel; sehr dünne Teile können Löcher bekommen.",
  },
  bewegung: {
    name: "SAM 3D Body",
    released: "Nov. 2025",
    line: "mit MoGe 2 und RT-DETR",
    vramGb: 6,
    hover:
      "Erkennt den ganzen Körper einer Person Bild für Bild – Haltung, Hände, Kopf – und macht daraus eine Bewegung für Blender (BVH) und eine animierte Figur. Am besten eine Person, ganz im Bild, ruhige Kamera.",
  },
}

/** The 3D model as a pill like in Bild and Video: its ring (fits this card or not), the
    model folder in the list, and on hover what the model does. */
function EngineSelect({ art }: { art: Art }) {
  const system = useSystem()
  const vram = system?.gpu ? nominalGb(system.gpu.vram[1]) : null
  const ram = system?.cpu ? nominalGb(system.cpu.ram[1]) : null
  const engine = ENGINE[art]
  const fit = modelFit(
    {
      surface: "image",
      info: { runsOn: "local", vramGb: engine.vramGb },
    } as ModelEntry,
    vram,
    ram
  )
  const icon = art === "objekt" ? <Box /> : <PersonStanding />
  return (
    <PillSelect
      label="3D-Modell"
      side="top"
      switchKey={art}
      switchGroup="model"
      header={<ModelsFolderRow surface="3d" />}
      popupClassName="w-max max-w-[calc(100vw-2rem)]"
      value={art}
      onValueChange={() => undefined}
      options={[
        {
          value: art,
          label: engine.name,
          suffix: `(lokal · ${engine.released})`,
          description: `Dieser PC · ${engine.vramGb} GB VRAM · ${engine.line}`,
          hoverText: engine.hover,
          icon: fit ? <FitRing fit={fit}>{icon}</FitRing> : icon,
        },
      ]}
    />
  )
}

function seconds(value: number) {
  const m = Math.floor(value / 60)
  const s = value % 60
  return m ? `${m}:${String(s).padStart(2, "0")} min` : `${s} s`
}

export function ThreeDWorkspace({
  upload,
  library,
  projekt,
  onOpenProject,
  onCreateProject,
  onDiscardProject,
}: {
  upload: (file: File) => Promise<AssetLibraryItem>
  library: AssetLibraryItem[]
  /** a Text-zu-3D project opened from the sidebar: only its scene, nothing else */
  projekt?: { id: string; name: string }
  onOpenProject: (id: string) => void
  /** a new studio project for Text zu 3D – answers its id */
  onCreateProject: (name: string) => string
  /** the first step of a new project didn't start: the empty project goes again */
  onDiscardProject: (id: string) => void
}) {
  // a job still running (after leaving 3D or reloading): its tool comes up first
  const [tool, setTool] = useState<Tool>(
    () => useThreeDJobs.getState().jobs.find((j) => !j.uv)?.art ?? "objekt"
  )
  // after a reload: the 3D jobs the bridge still runs show up again
  useEffect(() => resumeThreeD(), [])
  if (projekt)
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-6 pt-4 pb-4">
        <SceneProject key={projekt.id} projekt={projekt} />
      </div>
    )
  const pills = [
    { key: "objekt", icon: Box, label: "Bild zu 3D" },
    { key: "bewegung", icon: PersonStanding, label: "Bewegung aus Video" },
    { key: "text", icon: Type, label: "Text zu 3D" },
  ] as const
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-6 pt-4 pb-4">
      <ToolPills
        entries={pills.map((pill) => ({
          key: pill.key,
          active: tool === pill.key,
          icon: pill.icon,
          label: pill.label,
          onClick: () => setTool(pill.key),
        }))}
      />
      {tool === "text" ? (
        <TextToThreeD
          onOpenProject={onOpenProject}
          onCreateProject={onCreateProject}
          onDiscardProject={onDiscardProject}
        />
      ) : (
        <MakeThreeD
          key={tool}
          art={tool}
          hint={HINTS[tool]}
          upload={upload}
          library={library}
        />
      )}
    </div>
  )
}

/** "3D" and what the page does beside it; on the right e.g. "Mehrere auswählen". */
function Title({ hint, children }: { hint: string; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-4">
      <h1 className="flex min-w-0 flex-1 items-baseline gap-3 text-2xl font-bold tracking-tight text-foreground">
        3D
        <span className="truncate text-q-body-sm-regular font-normal tracking-normal text-q-text-secondary">
          {hint}
        </span>
      </h1>
      {children}
    </div>
  )
}

/** Bild zu 3D / Bewegung aus Video: the results, then the window with the source and settings. */
function MakeThreeD({
  art,
  hint,
  upload,
  library,
}: {
  art: Art
  hint: string
  upload: (file: File) => Promise<AssetLibraryItem>
  library: AssetLibraryItem[]
}) {
  const [results, setResults] = useState<Result[]>([])
  const [source, setSource] = useState<AssetSelection | null>(null)
  const [quality, setQuality] = useState("schnell")
  const [length, setLength] = useState(10)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // the jobs live in useThreeDJobs: a tool switch or a reload doesn't lose them
  const jobs = useThreeDJobs((state) => state.jobs)
  const startet = useThreeDJobs((state) => state.startet)
  const done = useThreeDJobs((state) => state.fertig[art])
  const notice = useThreeDJobs((state) => state.meldung[art])
  const pending = jobs.filter((j) => j.art === art && !j.uv)
  // the job "Abbrechen" stops – one being canceled already doesn't block a new one
  const job = pending.find((j) => !j.abbruch) ?? null
  const running = job !== null
  const starting = Boolean(startet[art])
  const clearError = () => {
    setError(null)
    clearThreeDNotice(art)
  }
  const uvAfter = useThreeDOptions((state) => state.uvAfter)
  const setUvAfter = useThreeDOptions((state) => state.setUvAfter)
  const turn = useThreeDOptions((state) => state.turn)
  const setTurn = useThreeDOptions((state) => state.setTurn)
  // the result shown large (like a picture in Bild): arrows go to its neighbours, Esc closes
  const [openId, setOpenId] = useState<string | null>(null)
  // the window floats over the results: they get its height as room at the end
  const dockRef = useRef<HTMLDivElement>(null)
  const [dockHeight, setDockHeight] = useState(240)
  useEffect(() => {
    const node = dockRef.current
    if (!node) return
    const observer = new ResizeObserver(() => setDockHeight(node.offsetHeight))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const reload = useCallback(() => {
    listThreeD(art)
      .then((value) =>
        setResults(
          ((value as { ergebnisse?: Result[] }).ergebnisse ?? []).slice()
        )
      )
      .catch(() => undefined)
  }, [art])
  // on the way in, and again whenever a job of this kind (or "UV aufräumen") finished
  useEffect(() => {
    const timer = window.setTimeout(reload, 0)
    return () => window.clearTimeout(timer)
  }, [reload, done])

  const start = () => {
    if (!source || running || starting) return
    clearError()
    buildThreeD(art, {
      [art === "objekt" ? "bild_url" : "video_url"]: source.src,
      name: source.name,
      qualitaet: quality,
      dauer: length,
      uv_aufraeumen: art === "objekt" && uvAfter,
      drehung: art === "objekt" && turn,
    }).catch((caught: unknown) => setError(message(caught)))
  }

  const act = (
    result: Result,
    aktion: "blender" | "zeigen" | "loeschen",
    welche?: "uv"
  ) => {
    clearError()
    threeDAction(result.id, aktion, welche)
      .then(() => {
        if (aktion === "loeschen") reload()
      })
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught))
      )
  }

  // "UV aufräumen" per result: queued like a 3D job, followed in useThreeDJobs until done
  const uvJobs: Record<string, ThreeDJob> = {}
  for (const j of jobs) if (j.uv) uvJobs[j.uv] = j
  const tidy = (result: Result) => {
    clearError()
    tidyThreeD(result.id).catch((caught: unknown) => setError(message(caught)))
  }

  // "Mehrere auswählen" right of the title: clicks pick results instead of using them
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const stopSelecting = () => {
    setSelecting(false)
    setPicked(new Set())
  }
  const chosen = results.filter((r) => picked.has(r.id))

  const accept = art === "objekt" ? "image" : "video"
  // the large view: its neighbours for the arrows, and the next one after deleting
  const shownIndex = results.findIndex((r) => r.id === openId)
  const shown = shownIndex >= 0 ? results[shownIndex] : undefined
  const before = shown ? results[shownIndex - 1] : undefined
  const after = shown ? results[shownIndex + 1] : undefined
  // "Einstellungen übernehmen": the result's source and settings back into the window below
  const reuseSettings = (result: Result) => {
    if (result.quelle_url)
      setSource({
        id: result.quelle_url,
        src: result.quelle_url,
        kind: accept,
        name: result.name,
      })
    if (result.art === "objekt") {
      setQuality(result.qualitaet)
      setUvAfter(result.uv_automatisch ?? Boolean(result.uv))
      setTurn(result.drehung_an ?? Boolean(result.links.drehung))
    } else if (result.dauer) setLength(result.dauer)
    setOpenId(null)
  }
  const take = (file: File) => {
    setBusy(true)
    clearError()
    upload(file)
      .then((item) => setSource(item))
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught))
      )
      .finally(() => setBusy(false))
  }
  const drop = useDropTarget(
    (files) => {
      const file = files.find((f) => f.type.startsWith(`${accept}/`))
      if (file) take(file)
    },
    (urls) => {
      const known = urls
        .map((url) => library.find((entry) => entry.src === url))
        .find((entry) => entry?.kind === accept)
      if (known) setSource(known)
    }
  )

  return (
    <>
      <Title hint={hint}>
        {selecting ? (
          <SelectionBar
            count={chosen.length}
            hint="Ergebnisse anklicken zum Auswählen"
            // they all lie under Ergebnisse/KI-3D
            onFolder={() => chosen[0] && act(chosen[0], "zeigen")}
            onDownload={() => {
              void (async () => {
                for (const r of chosen) {
                  const file =
                    r.art === "objekt" ? r.links.modell : r.links.bewegung
                  const name =
                    r.art === "objekt" ? r.ablage.modell : r.ablage.bewegung
                  if (file && name) await downloadMedia(file, name)
                }
              })()
            }}
            onDelete={() => {
              clearError()
              void Promise.all(
                chosen.map((r) => threeDAction(r.id, "loeschen"))
              )
                .catch((caught: unknown) =>
                  setError(
                    caught instanceof Error ? caught.message : String(caught)
                  )
                )
                .finally(reload)
              stopSelecting()
            }}
            onClose={stopSelecting}
          />
        ) : results.length ? (
          <SelectToggle onClick={() => setSelecting(true)} />
        ) : null}
      </Title>
      {/* Hendrik 22.11.2026: like Bild – the results run on behind the window, which floats at the
          bottom in the middle, compact; beside it they stay visible under a dark scrim */}
      <div className="relative flex min-h-48 flex-1 flex-col">
        <FadeScroll behind={dockHeight + 16} fadeEnd={false} className="flex-1">
          <div className="flex flex-1 flex-col gap-2">
            {/* handed to the bridge right now: the card is there from the click on */}
            {starting && !running ? (
              <PendingResult job={null} art={art} />
            ) : null}
            {pending.map((j) => (
              <PendingResult key={j.id} job={j} art={art} />
            ))}
            {results.length === 0 && !pending.length && !starting ? (
              <p className="text-sm text-q-text-tertiary">
                Noch nichts – die Ergebnisse erscheinen hier und liegen unter
                Ergebnisse/KI-3D.
              </p>
            ) : null}
            {results.map((result) => (
              <ResultRow
                key={result.id}
                result={result}
                picking={selecting}
                picked={picked.has(result.id)}
                onPick={() =>
                  setPicked((old) => {
                    const next = new Set(old)
                    if (next.has(result.id)) next.delete(result.id)
                    else next.add(result.id)
                    return next
                  })
                }
                onOpen={() => setOpenId(result.id)}
                onBlender={() => act(result, "blender")}
                onFolder={() => act(result, "zeigen")}
                onRemove={() => act(result, "loeschen")}
                uvJob={uvJobs[result.id]}
                uvStarting={Boolean(startet[`uv:${result.id}`])}
                onTidy={() => tidy(result)}
                onTidyCancel={() => {
                  const uvJob = uvJobs[result.id]
                  if (uvJob) stopThreeD(uvJob.id)
                }}
                onBlenderUv={() => act(result, "blender", "uv")}
              />
            ))}
          </div>
        </FadeScroll>

        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center pt-24"
          style={{
            // the same scrim as under the dock in Bild: dims the results, doesn't hide them
            backgroundImage:
              "linear-gradient(to bottom, transparent 0%, color-mix(in oklab, var(--background) 80%, transparent) 40%, color-mix(in oklab, var(--background) 92%, transparent) 100%)",
          }}
        >
          {/* one piece like Vocals: the lighter surface with the source and the buttons, the
              settings in the dark drawer beside it. A file can be dropped anywhere on it, like
              on the prompt box in Bild – the drop area lies over the whole window meanwhile */}
          <div
            ref={dockRef}
            {...drop.handlers}
            className={cn(
              "pointer-events-auto relative w-full max-w-[820px] rounded-[26px] border border-white/10 bg-[#151515] p-1.5 shadow-[0_10px_40px_-12px_rgba(0,0,0,0.8)] transition-transform duration-200",
              drop.armed && "scale-[1.01]"
            )}
          >
            {drop.over || drop.armed ? (
              <DropGlow
                over={drop.over}
                label={
                  art === "objekt" ? "Bild hier ablegen" : "Video hier ablegen"
                }
              />
            ) : null}
            <div className="grid sm:grid-cols-[minmax(0,1fr)_280px]">
              <div className="relative z-10 flex min-w-0 flex-col gap-3 rounded-[21px] bg-white/[0.05] p-3 sm:shadow-[8px_0_18px_-8px_rgba(0,0,0,0.7)]">
                <div className="flex min-w-0 gap-3">
                  {/* left: the picture (or clip) */}
                  <div className="relative shrink-0">
                    <AssetLibraryModal
                      items={library}
                      onUpload={upload}
                      accept={[accept]}
                      onSelect={setSource}
                      trigger={
                        <button
                          type="button"
                          title={
                            source?.name ??
                            (art === "objekt"
                              ? "Bild wählen oder hineinziehen"
                              : "Video wählen oder hineinziehen")
                          }
                          className={cn(
                            "relative flex size-48 shrink-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl text-sm transition-colors",
                            "text-q-text-secondary hover:text-foreground"
                          )}
                        >
                          {/* the moving dashed frame invites a picture until there is one */}
                          {source ? null : <MarchingBorder radius={16} />}
                          {source ? (
                            art === "objekt" ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={source.src}
                                alt={source.name ?? "Bild"}
                                className="absolute inset-0 size-full object-cover"
                              />
                            ) : (
                              <video
                                src={source.src}
                                muted
                                loop
                                autoPlay
                                playsInline
                                className="absolute inset-0 size-full object-cover"
                              />
                            )
                          ) : busy ? (
                            <Loader2 className="size-6 animate-spin" />
                          ) : (
                            <>
                              <Plus className="size-7" />
                              <span className="font-bold text-foreground/70">
                                {art === "objekt" ? "Bild" : "Video"}
                              </span>
                            </>
                          )}
                        </button>
                      }
                    />
                    {source ? (
                      <button
                        type="button"
                        onClick={() => setSource(null)}
                        aria-label="Entfernen"
                        title="Entfernen"
                        className="absolute top-1.5 right-1.5 z-10 flex size-7 items-center justify-center rounded-full bg-black/60 text-white/80 backdrop-blur-sm hover:bg-black/80 hover:text-white"
                      >
                        <X className="size-4" />
                      </button>
                    ) : null}
                  </div>
                  {/* right of it: the model on top, under it the switches and the button, all
                      the same width – the button a little higher and bolder (Hendrik 22.11.2026) */}
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <EngineSelect art={art} />
                    <div className="mt-auto flex flex-col gap-2">
                      {art === "objekt" ? (
                        <>
                          <OptionSwitch
                            label="360°-Vorschau"
                            on={turn}
                            disabled={running}
                            onChange={setTurn}
                            className="w-full justify-between"
                            title={
                              turn
                                ? "Nach dem Bauen dreht Blender das Modell einmal ganz herum – das Video spielt beim Darüberfahren und groß beim Anklicken (etwa 10 Sekunden mehr)"
                                : "Ohne Drehvideo – nur das Vorschaubild"
                            }
                          />
                          <OptionSwitch
                            label="Automatische UV"
                            on={uvAfter}
                            disabled={running}
                            onChange={setUvAfter}
                            className="w-full justify-between"
                            title={
                              uvAfter
                                ? "Gleich nach dem Bauen wird die UV-Karte aufgeräumt: wenige, erkennbare Teile statt vieler Schnipsel, die Textur wird übertragen – mit Blender, etwa eine halbe Minute mehr"
                                : "Die UV-Karte bleibt, wie TRELLIS.2 sie baut – aufräumen geht später auch an der Ergebniszeile"
                            }
                          />
                        </>
                      ) : null}
                      {running ? (
                        <button
                          type="button"
                          onClick={() => stopThreeD(job.id)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-full border border-red-400/40 px-4 py-2 text-sm text-red-300 hover:bg-red-500/10"
                        >
                          <Square className="size-3.5 fill-current" />
                          Abbrechen
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={!source || running || starting}
                        onClick={start}
                        title={
                          art === "objekt"
                            ? "Heraus kommt ein GLB mit Farbe, Rauheit, Metall, Schatten und Normalen – Blender lädt es mit „In Blender öffnen“."
                            : "Heraus kommen BVH (Bewegung), GLB (animierte Figur) und ein Vorschauvideo mit der erkannten Figur."
                        }
                        className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-base font-bold text-black hover:brightness-110 disabled:opacity-40"
                      >
                        {running || starting ? (
                          <Loader2 className="size-5 animate-spin" />
                        ) : art === "objekt" ? (
                          <Box className="size-5" strokeWidth={2.5} />
                        ) : (
                          <PersonStanding className="size-5" strokeWidth={2.5} />
                        )}
                        {art === "objekt" ? "3D-Objekt bauen" : "Bewegung holen"}
                      </button>
                    </div>
                  </div>
                </div>
                {error || notice ? (
                  <p className="text-sm text-red-300" role="alert">
                    {error ?? notice}
                  </p>
                ) : null}
              </div>

              <div className="overflow-hidden">
                <div className="flex h-full animate-[q-drawer-out_420ms_cubic-bezier(0.2,0.7,0.2,1)] flex-col gap-3 px-4 pt-3.5 pb-3 motion-reduce:animate-none">
                  {art === "objekt" ? (
                    <Setting label="Qualität" strong>
                      <ToolPills
                        dense
                        thin
                        className="border-white/10 bg-black/40"
                        entries={[
                          { key: "schnell", label: "Schnell" },
                          { key: "fein", label: "Fein" },
                        ].map((entry) => ({
                          ...entry,
                          active: quality === entry.key,
                          onClick: () => setQuality(entry.key),
                        }))}
                      />
                      {/* only the chosen stage: what gets computed (THREED_QUALITY in the bridge) */}
                      <span className="text-xs leading-snug text-q-text-secondary">
                        {quality === "fein" ? (
                          <>
                            <b className="text-foreground">Fein:</b> Die Form
                            wird in einer zweiten Stufe auf 1024 feiner
                            nachgerechnet, das Netz bekommt etwa 600 000
                            Flächen – dauert länger und braucht mehr
                            Grafikspeicher.
                          </>
                        ) : (
                          <>
                            <b className="text-foreground">Schnell:</b> Die
                            Form kommt direkt aus der ersten Stufe, das Netz
                            bekommt etwa 300 000 Flächen – der sichere Weg auf
                            16 GB Grafikspeicher.
                          </>
                        )}
                      </span>
                    </Setting>
                  ) : (
                    <Setting label="Länge" strong>
                      <ToolPills
                        dense
                        thin
                        className="border-white/10 bg-black/40"
                        entries={[5, 10, 20].map((value) => ({
                          key: String(value),
                          label: `${value} s`,
                          active: length === value,
                          onClick: () => setLength(value),
                        }))}
                      />
                      <span className="text-xs leading-snug text-q-text-secondary">
                        Die ersten Sekunden des Videos – längere brauchen
                        länger.
                      </span>
                    </Setting>
                  )}
                  {/* what makes a good source – short, at the bottom of the drawer */}
                  <p className="mt-auto text-[11px] leading-snug text-q-text-tertiary">
                    {art === "objekt"
                      ? "Am besten ein Objekt oder eine Figur, ganz im Bild und frei stehend – der Hintergrund wird automatisch entfernt, die Rückseite denkt sich die KI dazu."
                      : "Eine Person, ganz im Bild, ruhige Kamera. Heraus kommen eine BVH-Datei (Blender: Datei › Importieren › BVH), eine animierte Figur und ein Vorschauvideo."}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      {shown ? (
        <ResultDetail
          result={shown}
          onClose={() => setOpenId(null)}
          onPrev={before ? () => setOpenId(before.id) : undefined}
          onNext={after ? () => setOpenId(after.id) : undefined}
          onFolder={() => act(shown, "zeigen")}
          onBlender={() => act(shown, "blender")}
          onReuse={() => reuseSettings(shown)}
          onDelete={() => {
            setOpenId((after ?? before)?.id ?? null)
            act(shown, "loeschen")
          }}
        />
      ) : null}
    </>
  )
}

/** The picture or clip a 3D result was made from – it may be deleted since. */
function SourcePreview({ src, video }: { src: string; video: boolean }) {
  const [missing, setMissing] = useState(false)
  if (missing)
    return <span className="text-q-text-tertiary">nicht mehr vorhanden</span>
  return video ? (
    <video
      src={src}
      muted
      loop
      autoPlay
      playsInline
      onError={() => setMissing(true)}
      className="ml-auto max-h-28 rounded-lg"
    />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt="Quelle"
      onError={() => setMissing(true)}
      className="ml-auto max-h-28 rounded-lg object-contain"
    />
  )
}

/** A 3D result large, like a picture in Bild: the 360° turn (or the clip, or the preview),
    its buttons under it and the details beside it. No prompt – 3D starts from a picture or
    a clip, which the details show as the source. Esc closes, arrows go to the neighbours,
    Entf deletes (all in GenerationDetailModal). */
function ResultDetail({
  result,
  onClose,
  onPrev,
  onNext,
  onFolder,
  onBlender,
  onReuse,
  onDelete,
}: {
  result: Result
  onClose: () => void
  onPrev?: () => void
  onNext?: () => void
  onFolder: () => void
  onBlender: () => void
  onReuse: () => void
  onDelete: () => void
}) {
  const objekt = result.art === "objekt"
  const clip = result.links.drehung ?? result.links.video
  const file = objekt ? result.links.modell : result.links.bewegung
  const fileName = objekt ? result.ablage.modell : result.ablage.bewegung
  const model = objekt ? `${ENGINE.objekt.name} int8` : ENGINE.bewegung.name
  const count = (value: number) => value.toLocaleString("de-DE")
  const actions: CardAction[] = [
    {
      id: "folder",
      label: "Im Ordner zeigen",
      icon: FolderOpen,
      onSelect: onFolder,
      vorOrt: true,
    },
    {
      id: "reuse",
      label: "Einstellungen übernehmen",
      icon: Settings,
      onSelect: onReuse,
    },
    ...(file && fileName
      ? [
          {
            id: "download",
            label: objekt ? "GLB herunterladen" : "BVH herunterladen",
            icon: Download,
            onSelect: () => void downloadMedia(file, fileName),
          },
        ]
      : []),
    {
      id: "blender",
      label: "In Blender öffnen",
      icon: Box,
      onSelect: onBlender,
      vorOrt: true,
    },
    {
      id: "delete",
      label: "In den Papierkorb",
      icon: Trash2,
      danger: true,
      onSelect: onDelete,
    },
  ]
  const rows: GenerationDetailRow[] = [
    { id: "model", label: "Modell", value: model },
    {
      id: "type",
      label: "Art",
      value: objekt ? "Bild zu 3D" : "Bewegung aus Video",
    },
    ...(objekt
      ? [
          {
            id: "quality",
            label: "Qualität",
            value: result.qualitaet === "fein" ? "Fein" : "Schnell",
          },
        ]
      : result.dauer
        ? [{ id: "length", label: "Länge", value: `${result.dauer} s` }]
        : []),
    ...(result.seed !== undefined
      ? [{ id: "seed", label: "Seed", value: String(result.seed) }]
      : []),
    { id: "time", label: "Rechenzeit", value: seconds(result.rechenzeit) },
    ...(result.drehung_sekunden
      ? [
          {
            id: "turn",
            label: "360°-Vorschau",
            value: `gerendert in ${seconds(result.drehung_sekunden)}`,
          },
        ]
      : []),
    ...(result.punkte && result.flaechen
      ? [
          {
            id: "mesh",
            label: "Netz",
            value: `${count(result.punkte)} Punkte · ${count(result.flaechen)} Flächen`,
          },
        ]
      : []),
    ...(result.uv
      ? [
          {
            id: "uv",
            label: "UV-Karte",
            value: `${count(result.uv.vorher.inseln)} → ${count(result.uv.nachher.inseln)} Teile`,
          },
        ]
      : []),
    {
      id: "created",
      label: "Erstellt",
      value: new Date(result.erstellt * 1000).toLocaleString("de-DE", {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    },
    ...(result.quelle_url
      ? [
          {
            id: "source",
            label: "Quelle",
            value: (
              <SourcePreview
                key={result.quelle_url}
                src={result.quelle_url}
                video={!objekt}
              />
            ),
          },
        ]
      : []),
    {
      id: "location",
      label: "Gespeichert in",
      value: (
        <span className="block text-right break-all whitespace-normal">
          {result.ordner}
          {fileName ? `/${fileName}` : ""}
        </span>
      ),
    },
  ]
  return (
    <GenerationDetailModal
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      onPrev={onPrev}
      onNext={onNext}
      onDelete={onDelete}
      generation={{
        src: clip ?? result.links.vorschau ?? result.quelle_url ?? "",
        mediaType: clip ? "video" : "image",
        poster: result.links.vorschau,
        aspectRatio: 1,
        model,
        purpose: objekt ? "Bild zu 3D" : "Bewegung aus Video",
        createdAt: result.erstellt * 1000,
        location: result.ordner,
      }}
      rows={rows}
      stageActions={actions}
    />
  )
}

function Setting({
  label,
  strong,
  children,
}: {
  label: string
  /** an important control (Qualität): the label white and bold (Hendrik 22.11.2026) */
  strong?: boolean
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <span
        className={cn(
          "tracking-wide uppercase",
          strong
            ? "text-sm font-bold text-foreground"
            : "text-xs font-medium text-muted-foreground"
        )}
      >
        {label}
      </span>
      {children}
    </div>
  )
}

function PendingResult({ job, art }: { job: ThreeDJob | null; art: Art }) {
  // "Abbrechen" was clicked: no more counting, the card just says it stops
  const stopping = job?.abbruch ?? false
  return (
    <div className="flex h-24 shrink-0 items-center gap-4 rounded-2xl border border-white/10 bg-white/5 px-5">
      <span className="studio-engraved flex items-center gap-3">
        {stopping ? (
          <>
            <Square className="size-6 fill-current text-red-300/70" />
            <span className="flex flex-col">
              <span className="text-[11px] font-extrabold tracking-[0.16em] text-red-300/70 uppercase">
                Abbruch
              </span>
              <span className="text-lg font-black">wird abgebrochen …</span>
            </span>
          </>
        ) : job?.platz ? (
          <span className="flex flex-col items-center leading-none">
            <span className="text-[11px] font-extrabold tracking-[0.16em] text-primary/70 uppercase">
              Wartet …
            </span>
            <span className="text-3xl font-black">{job.platz}</span>
            <span className="text-[11px] font-extrabold tracking-[0.16em] uppercase">
              Platz
            </span>
          </span>
        ) : (
          <>
            <Loader2
              className="size-8 animate-spin text-primary/70"
              strokeWidth={3}
            />
            <span className="flex flex-col">
              <span className="text-[11px] font-extrabold tracking-[0.16em] text-primary/70 uppercase">
                {art === "objekt" ? "Wird gebaut" : "Wird erkannt"}
              </span>
              <span className="text-lg font-black">
                {job?.schritt ?? "startet …"}
              </span>
            </span>
          </>
        )}
      </span>
      <span className="ml-auto flex flex-col items-end gap-1">
        {job?.sekunden && !stopping ? (
          <span className="studio-engraved text-2xl font-black tabular-nums">
            {seconds(job.sekunden)}
          </span>
        ) : null}
        {job?.stoerung ? (
          <span className="text-xs text-amber-200/80">{job.stoerung}</span>
        ) : null}
      </span>
    </div>
  )
}

function percent(value: number) {
  return `${(value * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`
}

function ResultRow({
  result,
  picking,
  picked,
  onPick,
  onOpen,
  onBlender,
  onFolder,
  onRemove,
  uvJob,
  uvStarting,
  onTidy,
  onTidyCancel,
  onBlenderUv,
}: {
  result: Result
  /** a click on its picture: large, like a picture in Bild */
  onOpen: () => void
  /** "Mehrere auswählen" is on: a click picks it, a tick stands in for its buttons */
  picking: boolean
  picked: boolean
  onPick: () => void
  onBlender: () => void
  onFolder: () => void
  onRemove: () => void
  /** "UV aufräumen" is queued or running for this result */
  uvJob?: ThreeDJob
  /** "UV aufräumen" was clicked, the bridge hasn't answered yet */
  uvStarting: boolean
  onTidy: () => void
  onTidyCancel: () => void
  onBlenderUv: () => void
}) {
  const [showUv, setShowUv] = useState(false)
  const file =
    result.art === "objekt" ? result.links.modell : result.links.bewegung
  const fileName =
    result.art === "objekt" ? result.ablage.modell : result.ablage.bewegung
  const tidied = result.uv && result.links.uv_nachher
  return (
    <div
      onClick={picking ? onPick : undefined}
      aria-pressed={picking ? picked : undefined}
      className={cn(
        "flex shrink-0 flex-col rounded-2xl border bg-white/[0.02]",
        picking && "cursor-pointer select-none",
        picked ? "border-primary/70 bg-primary/[0.06]" : "border-white/10"
      )}
    >
      <div className="flex items-center gap-4 p-3 pr-4">
        <button
          type="button"
          onClick={picking ? undefined : onOpen}
          title={picking ? undefined : "Groß ansehen"}
          aria-label={`${result.titel ?? result.name} groß ansehen`}
          className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-black/30 transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {result.links.drehung || result.links.video ? (
            // the turn (or the motion clip) plays while the pointer is on it, from the start
            <video
              src={result.links.drehung ?? result.links.video}
              poster={result.links.vorschau}
              muted
              loop
              playsInline
              preload={result.links.drehung ? "none" : "metadata"}
              onMouseEnter={(event) => void event.currentTarget.play()}
              onMouseLeave={(event) => {
                event.currentTarget.pause()
                if (result.links.drehung) event.currentTarget.currentTime = 0
              }}
              className={
                result.links.drehung
                  ? "size-full object-contain"
                  : "size-full object-cover"
              }
            />
          ) : result.links.vorschau || result.quelle_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={result.links.vorschau ?? result.quelle_url}
              alt={result.name}
              className="size-full object-contain"
            />
          ) : (
            <Box className="size-8 text-q-text-tertiary" />
          )}
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-sm font-medium text-foreground">
            {result.titel ?? result.name}
          </span>
          <span className="truncate text-xs text-q-text-tertiary">
            {result.art === "objekt"
              ? `TRELLIS.2 · ${result.qualitaet === "fein" ? "Fein" : "Schnell"} · GLB`
              : "SAM 3D Body · BVH, Figur (GLB) und Vorschau"}{" "}
            · gerechnet in {seconds(result.rechenzeit)}
          </span>
        </div>
        {picking ? (
          <SelectMark on={picked} />
        ) : (
          <>
            {result.art !== "objekt" ? null : uvJob?.abbruch ? (
              <span className="flex shrink-0 items-center gap-2 text-xs text-q-text-secondary">
                <Square className="size-3 fill-current text-red-300/70" />
                UV: wird abgebrochen …
              </span>
            ) : uvJob || uvStarting ? (
              <span className="flex shrink-0 items-center gap-2 text-xs text-q-text-secondary">
                <Loader2 className="size-3.5 animate-spin text-primary/70" />
                {uvJob?.platz
                  ? `UV wartet · Platz ${uvJob.platz}`
                  : // the bridge's steps already start with "UV: "
                    uvJob?.schritt?.startsWith("UV: ")
                    ? uvJob.schritt
                    : `UV: ${uvJob?.schritt ?? "startet …"}`}
                {uvJob?.sekunden ? ` · ${seconds(uvJob.sekunden)}` : ""}
                {uvJob?.stoerung ? ` · ${uvJob.stoerung}` : ""}
                {uvJob ? (
                  <button
                    type="button"
                    onClick={onTidyCancel}
                    title="UV aufräumen abbrechen"
                    aria-label="UV aufräumen abbrechen"
                    className="flex size-6 items-center justify-center rounded-full hover:bg-white/10 hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </span>
            ) : tidied ? (
              <button
                type="button"
                onClick={() => setShowUv((open) => !open)}
                aria-expanded={showUv}
                title="Die UV-Karte vorher und nachher ansehen"
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium hover:bg-white/10",
                  showUv
                    ? "border-white/25 bg-white/10 text-foreground"
                    : "border-white/10 bg-white/[0.04] text-foreground"
                )}
              >
                <Scissors className="size-3.5" />
                UV-Karte · {result.uv?.vorher.inseln} →{" "}
                {result.uv?.nachher.inseln} Teile
              </button>
            ) : (
              <button
                type="button"
                onClick={onTidy}
                title="Aus den vielen kleinen UV-Schnipseln wenige, erkennbare Teile machen und die Textur darauf übertragen – mit Blender, etwa eine Minute"
                className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-foreground hover:bg-white/10"
              >
                <Scissors className="size-3.5" />
                UV aufräumen
              </button>
            )}
            <button data-nur-vor-ort
              type="button"
              onClick={onBlender}
              title="Im offenen Blender laden – oder Blender damit starten"
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-foreground hover:bg-white/10"
            >
              In Blender öffnen
            </button>
            <span className="flex shrink-0 items-center gap-1">
              {file && fileName ? (
                <IconButton
                  label={
                    result.art === "objekt"
                      ? "GLB herunterladen"
                      : "BVH herunterladen"
                  }
                  onClick={() => void downloadMedia(file, fileName)}
                >
                  <Download className="size-4" />
                </IconButton>
              ) : null}
              <IconButton label="Im Ordner zeigen" onClick={onFolder} vorOrt>
                <FolderOpen className="size-4" />
              </IconButton>
              <IconButton label="In den Papierkorb" onClick={onRemove} danger>
                {/* a bit bigger than the other icons: when much is made, much gets deleted */}
                <Trash2 className="size-[21px]" />
              </IconButton>
            </span>
          </>
        )}
      </div>
      {showUv && !picking && tidied && result.uv ? (
        <UvCompare result={result} uv={result.uv} onBlenderUv={onBlenderUv} />
      ) : null}
    </div>
  )
}

/** Under a result after "UV aufräumen": the UV map over the texture, before and after. */
function UvCompare({
  result,
  uv,
  onBlenderUv,
}: {
  result: Result
  uv: NonNullable<Result["uv"]>
  onBlenderUv: () => void
}) {
  const uvFile = result.links.uv_modell
  const uvName = result.ablage.uv_modell
  const sides = [
    {
      title: "Vorher (TRELLIS.2)",
      src: result.links.uv_vorher,
      figures: uv.vorher,
    },
    {
      title: "Nachher (aufgeräumt)",
      src: result.links.uv_nachher,
      figures: uv.nachher,
    },
  ]
  return (
    <div className="flex flex-col gap-3 border-t border-white/10 p-3">
      {/* kept small so the row stays in view – a click on a map opens it full size */}
      <div className="grid gap-3 sm:grid-cols-[repeat(2,minmax(0,22rem))]">
        {sides.map((side) => (
          <figure key={side.title} className="flex min-w-0 flex-col gap-1.5">
            {side.src ? (
              <a
                href={side.src}
                target="_blank"
                rel="noreferrer"
                title="Groß ansehen"
                className="block overflow-hidden rounded-xl bg-black/40"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={side.src}
                  alt={`UV-Karte ${side.title}`}
                  className="aspect-square w-full object-contain"
                />
              </a>
            ) : null}
            <figcaption className="text-xs text-q-text-tertiary">
              <span className="font-medium text-q-text-secondary">
                {side.title}
              </span>{" "}
              · {side.figures.inseln.toLocaleString("de-DE")} Teile ·{" "}
              {side.figures.flaechen.toLocaleString("de-DE")} Flächen ·{" "}
              {percent(side.figures.verzogen)} sichtbar verzogen
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-xs text-q-text-tertiary">
          Farbe, Rauheit und Normalen sind übertragen – gerendert sieht es
          gleich aus, die Textur lässt sich jetzt aber bearbeiten. Aufgeräumt in{" "}
          {seconds(uv.sekunden)}.
        </span>
        <button
          type="button"
          onClick={onBlenderUv}
          className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-foreground hover:bg-white/10"
        >
          UV-Fassung in Blender öffnen
        </button>
        {uvFile && uvName ? (
          <IconButton
            label="UV-Fassung herunterladen (GLB)"
            onClick={() => void downloadMedia(uvFile, uvName)}
          >
            <Download className="size-4" />
          </IconButton>
        ) : null}
      </div>
    </div>
  )
}

/** A switch that changes what gets made, left of "3D-Objekt bauen" – styled like "Auto-Satzzeichen"
    left of "Sprechen lassen" in Vocals. */
function OptionSwitch({
  label,
  on,
  disabled,
  onChange,
  title,
  className,
}: {
  label: string
  on: boolean
  disabled?: boolean
  onChange: (on: boolean) => void
  title: string
  className?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      title={title}
      className={cn(
        "flex items-center gap-2 rounded-full border border-white/10 py-1.5 pr-1.5 pl-3 text-sm text-q-text-secondary hover:text-foreground disabled:opacity-40",
        className
      )}
    >
      {label}
      <span
        className={cn(
          "relative h-5 w-9 rounded-full transition-colors",
          on ? "bg-primary" : "bg-white/15"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-4 rounded-full bg-white shadow transition-[left]",
            on ? "left-[18px]" : "left-0.5"
          )}
        />
      </span>
    </button>
  )
}

function IconButton({
  label,
  onClick,
  danger,
  vorOrt,
  children,
}: {
  label: string
  onClick: () => void
  /** öffnet etwas auf dem Bildschirm des Studio-PCs: in der Fernansicht auf KI-Kiste ausgeblendet */
  vorOrt?: boolean
  /** delete: a red bin, on hover a red button with a black bin – like in Bild and Video */
  danger?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      data-nur-vor-ort={vorOrt ? "" : undefined}
      className={cn(
        "flex size-8 items-center justify-center rounded-full",
        danger
          ? "text-red-400 hover:bg-red-500 hover:text-black"
          : "text-q-text-secondary hover:bg-white/10 hover:text-foreground"
      )}
    >
      {children}
    </button>
  )
}

function message(caught: unknown) {
  return caught instanceof Error ? caught.message : String(caught)
}

/** Blender's connection and – with a project – its chat and scene, asked again and again:
    quicker while a step runs, otherwise just enough to notice a Blender that came or went. */
function useBlenderState(projekt?: string) {
  const [state, setState] = useState<BlenderState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const refresh = useCallback(() => {
    loadBlender(projekt)
      .then((value) => {
        setState(value as BlenderState)
        setError(null)
      })
      .catch((caught: unknown) => setError(message(caught)))
  }, [projekt])
  const working = state?.laeuft ?? false
  useEffect(() => {
    const first = window.setTimeout(refresh, 0)
    const timer = window.setInterval(refresh, working ? 1200 : 3000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [refresh, working])
  return { state, refresh, error }
}

/** "Bau einen Holztisch mit vier Beinen …" → "Holztisch mit vier Beinen …" as the project name. */
function projectName(text: string) {
  const line = (text.trim().split("\n")[0] ?? "")
    .replace(
      /^(bitte\s+)?(bau|baue|mach|mache|erstell|erstelle|stell|modellier|modelliere)\s+(mir\s+)?((ein|eine|einen)\s+)?/i,
      ""
    )
    .replace(/[.!?]+$/, "")
    .trim()
  const short =
    line.length > 40 ? `${line.slice(0, 40).replace(/\s+\S*$/, "")} …` : line
  return short ? short[0]!.toUpperCase() + short.slice(1) : "3D-Projekt"
}

/** Text zu 3D in the 3D area: the projects so far (each opens in its own view) and the
    window that starts a new one – its first wish creates the studio project. */
function TextToThreeD({
  onOpenProject,
  onCreateProject,
  onDiscardProject,
}: {
  onOpenProject: (id: string) => void
  onCreateProject: (name: string) => string
  onDiscardProject: (id: string) => void
}) {
  const { state, error: loadError } = useBlenderState()
  const projects = useProjects((s) => s.projects)
  const allScenes = useScenes((s) => s.scenes)
  const refreshScenes = useScenes((s) => s.refresh)
  useEffect(() => {
    const timer = window.setTimeout(refreshScenes, 0)
    return () => window.clearTimeout(timer)
  }, [refreshScenes])
  // only projects the studio still has (a deleted one takes its scene along)
  const scenes = allScenes.filter((scene) =>
    projects.some((p) => p.id === scene.id && p.art === "3d")
  )
  const [text, setText] = useState("")
  const [model, setModel] = useState("qwen3-coder:30b")
  const [error, setError] = useState<string | null>(null)
  const working = state?.laeuft ?? false

  const start = () => {
    if (!text.trim() || !state?.verbunden || working) return
    setError(null)
    const name = projectName(text)
    const id = onCreateProject(name)
    sendBlenderChat(text, model, id, name)
      .then(() => {
        setText("")
        onOpenProject(id)
      })
      .catch((caught: unknown) => {
        onDiscardProject(id)
        setError(message(caught))
      })
  }
  const action = (aktion: "starten" | "addon") =>
    void blenderAction(aktion).catch((caught: unknown) =>
      setError(message(caught))
    )

  return (
    <>
      <Title hint={HINTS.text} />
      <FadeScroll
        behind={UNDER_WINDOW}
        className="min-h-48 flex-1"
        style={{ marginBottom: -(16 + UNDER_WINDOW) }}
      >
        <div className="flex flex-1 flex-col gap-3">
          {state && !state.verbunden ? (
            <ConnectGuide state={state} onAction={action} />
          ) : null}
          {working && state?.projekt_laeuft ? (
            <button
              type="button"
              onClick={() => onOpenProject(state.projekt_laeuft!)}
              className="studio-engraved flex shrink-0 items-center gap-3 self-start text-left"
            >
              <Loader2
                className="size-6 animate-spin text-primary/70"
                strokeWidth={3}
              />
              <span className="text-base font-black">
                {state.schritt || "denkt nach …"}
              </span>
            </button>
          ) : null}
          {scenes.length === 0 ? (
            <p className="text-sm text-q-text-tertiary">
              Noch kein 3D-Projekt – schreib unten zum Beispiel „Bau einen
              Holztisch mit vier Beinen und stell eine rote Kugel darauf“. Jedes
              Projekt erscheint auch links unter Projekte.
            </p>
          ) : (
            <div className="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
              {scenes.map((scene) => (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => onOpenProject(scene.id)}
                  className="flex min-w-0 flex-col gap-2 rounded-2xl border border-white/10 bg-white/[0.02] p-2 text-left hover:border-white/25 hover:bg-white/[0.05]"
                >
                  <span className="flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-black/30">
                    {scene.vorschau ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={scene.vorschau}
                        alt={scene.titel}
                        className="size-full object-contain"
                      />
                    ) : (
                      <Type className="size-8 text-q-text-tertiary" />
                    )}
                  </span>
                  <span className="truncate px-1 text-sm font-medium text-foreground">
                    {projects.find((p) => p.id === scene.id)?.name ??
                      scene.titel}
                  </span>
                  <span className="truncate px-1 pb-1 text-xs text-q-text-tertiary">
                    {scene.schritte === 1
                      ? "1 Schritt"
                      : `${scene.schritte} Schritte`}
                    {state?.projekt_laeuft === scene.id ? " · baut gerade" : ""}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </FadeScroll>
      <ChatWindow
        text={text}
        onText={setText}
        model={model}
        onModel={setModel}
        state={state}
        onSend={start}
        sendLabel="Neues 3D-Projekt bauen"
        placeholder={
          state?.verbunden
            ? "Was soll entstehen? Der erste Wunsch legt ein neues Projekt an – Enter schickt es ab."
            : "Erst Blender verbinden – die Anleitung steht oben."
        }
        error={error ?? loadError}
      />
    </>
  )
}

/** A Text-zu-3D project opened from the sidebar: its scene (preview, files), its chat and the
    window for the next wish – nothing else. Blender shows its scene: the studio opens it once
    on the way in (never over unsaved work), and every step makes sure of it again. */
function SceneProject({ projekt }: { projekt: { id: string; name: string } }) {
  const { state, refresh, error: loadError } = useBlenderState(projekt.id)
  const refreshScenes = useScenes((s) => s.refresh)
  const [text, setText] = useState("")
  const [model, setModel] = useState("qwen3-coder:30b")
  const [error, setError] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)
  const working = state?.laeuft ?? false
  const mine = working && state?.projekt_laeuft === projekt.id
  const scene = state?.szene ?? null

  const open = useCallback(() => {
    setOpening(true)
    setError(null)
    blenderAction("oeffnen", projekt.id)
      .then(refresh)
      .catch((caught: unknown) => setError(message(caught)))
      .finally(() => setOpening(false))
  }, [projekt.id, refresh])
  // on the way in, once: Blender shows this project's scene
  const tried = useRef(false)
  useEffect(() => {
    if (tried.current || !state?.verbunden || state.offen || working) return
    if (!scene || state.veraltet) return
    tried.current = true
    const timer = window.setTimeout(open, 0)
    return () => window.clearTimeout(timer)
  }, [state, working, scene, open])
  // a step of this project ended: new preview and step count in the sidebar and the overview
  const wasMine = useRef(false)
  useEffect(() => {
    if (wasMine.current && !mine) refreshScenes()
    wasMine.current = mine
  }, [mine, refreshScenes])

  const turns = state?.verlauf ?? []
  const send = () => {
    if (!text.trim() || !state?.verbunden || working) return
    setError(null)
    sendBlenderChat(text, model, projekt.id, projekt.name)
      .then(() => {
        setText("")
        refresh()
      })
      .catch((caught: unknown) => setError(message(caught)))
  }
  const action = (aktion: "starten" | "addon" | "abbrechen" | "zeigen") =>
    void blenderAction(aktion, projekt.id)
      .then(refresh)
      .catch((caught: unknown) => setError(message(caught)))

  return (
    <>
      <div className="flex min-w-0 items-center gap-4">
        <h1 className="flex min-w-0 flex-1 items-baseline gap-3 text-2xl font-bold tracking-tight text-foreground">
          3D-Projekt
          <span className="truncate text-q-body-sm-regular font-normal tracking-normal text-q-text-secondary">
            {projekt.name} – jeder Wunsch baut an dieser einen Szene weiter
          </span>
        </h1>
      </div>
      <FadeScroll
        behind={UNDER_WINDOW}
        className="min-h-48 flex-1"
        style={{ marginBottom: -(16 + UNDER_WINDOW) }}
      >
        <div className="flex flex-1 flex-col gap-3">
          {scene ? (
            <div className="flex shrink-0 items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.02] p-3 pr-4">
              <span className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-black/30">
                {scene.vorschau ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={scene.vorschau}
                    alt={projekt.name}
                    className="size-full object-contain"
                  />
                ) : (
                  <Type className="size-8 text-q-text-tertiary" />
                )}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate text-sm font-medium text-foreground">
                  {scene.ablage ?? "Noch nichts gebaut"}
                </span>
                <span className="truncate text-xs text-q-text-tertiary">
                  {scene.schritte === 1
                    ? "1 Schritt"
                    : `${scene.schritte} Schritte`}{" "}
                  ·{" "}
                  {state?.offen
                    ? "Blender zeigt diese Szene"
                    : state?.verbunden
                      ? "in Blender ist gerade eine andere Datei offen"
                      : "Blender ist nicht verbunden"}
                </span>
              </div>
              {state?.verbunden && !state.offen ? (
                <button data-nur-vor-ort
                  type="button"
                  disabled={opening || working}
                  onClick={open}
                  title="Die Szene dieses Projekts im offenen Blender laden – ungespeicherte Arbeit dort bleibt unangetastet"
                  className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-foreground hover:bg-white/10 disabled:opacity-40"
                >
                  {opening ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : null}
                  In Blender öffnen
                </button>
              ) : null}
              <span className="flex shrink-0 items-center gap-1">
                {scene.glb ? (
                  <IconButton
                    label="Szene als GLB herunterladen"
                    onClick={() =>
                      void downloadMedia(scene.glb!, `${projekt.name}.glb`)
                    }
                  >
                    <Download className="size-4" />
                  </IconButton>
                ) : null}
                {scene.ablage ? (
                  <IconButton
                    label="Die .blend im Ordner zeigen"
                    vorOrt
                    onClick={() => action("zeigen")}
                  >
                    <FolderOpen className="size-4" />
                  </IconButton>
                ) : null}
              </span>
            </div>
          ) : null}
          {state && !state.verbunden ? (
            <ConnectGuide state={state} onAction={action} forProject />
          ) : null}
          {state?.verbunden && state.veraltet && !state.offen ? (
            <div className="shrink-0 rounded-2xl border border-amber-300/25 bg-amber-300/[0.04] p-4 text-sm text-q-text-secondary">
              Die Blender-Verbindung ist noch von vorher und kann nicht melden,
              ob dort ungespeicherte Arbeit offen ist – deshalb öffnet das
              Studio die Szene nicht selbst. Blender einmal speichern und
              schließen, dann hier „Blender mit diesem Projekt starten“.
            </div>
          ) : null}
          {turns.length === 0 && !mine ? (
            <p className="text-sm text-q-text-tertiary">
              In diesem Projekt ist noch nichts gebaut – schreib unten, was
              entstehen soll.
            </p>
          ) : null}
          <ChatTurns turns={turns} working={mine} schritt={state?.schritt} />
        </div>
      </FadeScroll>
      <ChatWindow
        text={text}
        onText={setText}
        model={model}
        onModel={setModel}
        state={state}
        onSend={send}
        onCancel={mine ? () => action("abbrechen") : undefined}
        sendLabel="In Blender bauen"
        placeholder={
          state?.verbunden
            ? `Was soll sich an „${projekt.name}“ ändern? Enter schickt es ab, Umschalt+Enter macht eine neue Zeile.`
            : "Erst Blender verbinden – die Anleitung steht oben."
        }
        error={error ?? loadError}
      />
    </>
  )
}

/** The chat of a project: each wish, the model's answer (with its code to look at). */
function ChatTurns({
  turns,
  working,
  schritt,
}: {
  turns: Turn[]
  working: boolean
  schritt?: string
}) {
  const [openCode, setOpenCode] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const last = turns.at(-1)?.id
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [last, working])
  return (
    <>
      {turns.map((turn) => (
        <div key={turn.id} className="flex shrink-0 flex-col gap-2">
          <span className="self-end rounded-2xl rounded-br-md bg-white/[0.07] px-4 py-2 text-sm text-foreground">
            {turn.frage}
          </span>
          {turn.antwort || turn.fehler ? (
            <div
              className={cn(
                "flex flex-col gap-2 self-start rounded-2xl rounded-bl-md border px-4 py-2 text-sm",
                turn.fehler && !turn.antwort
                  ? "border-red-400/30 bg-red-500/[0.06] text-red-200"
                  : "border-white/10 bg-white/[0.03] text-foreground"
              )}
            >
              <span>{turn.antwort ?? turn.fehler}</span>
              {turn.antwort && turn.fehler ? (
                // built, but e.g. saving didn't work
                <span className="text-xs text-red-300">{turn.fehler}</span>
              ) : null}
              {turn.code ? (
                <button
                  type="button"
                  onClick={() =>
                    setOpenCode((id) => (id === turn.id ? null : turn.id))
                  }
                  className="flex items-center gap-1.5 self-start text-xs text-q-text-tertiary hover:text-q-text-secondary"
                >
                  <Code2 className="size-3.5" />
                  {openCode === turn.id ? "Code ausblenden" : "Code ansehen"}
                  {turn.denkzeit ? ` · ${seconds(turn.denkzeit)}` : ""}
                </button>
              ) : null}
              {openCode === turn.id && turn.code ? (
                <pre className="max-h-72 overflow-auto rounded-xl bg-black/40 p-3 text-xs leading-relaxed text-q-text-secondary">
                  {turn.code}
                </pre>
              ) : null}
            </div>
          ) : null}
        </div>
      ))}
      {working ? (
        <span className="studio-engraved flex shrink-0 items-center gap-3 self-start">
          <Loader2
            className="size-6 animate-spin text-primary/70"
            strokeWidth={3}
          />
          <span className="text-base font-black">
            {schritt || "denkt nach …"}
          </span>
        </span>
      ) : null}
      <div ref={end} />
    </>
  )
}

/** The window below: the wish, the language model, the connection and the build button. */
function ChatWindow({
  text,
  onText,
  model,
  onModel,
  state,
  onSend,
  onCancel,
  sendLabel,
  placeholder,
  error,
}: {
  text: string
  onText: (text: string) => void
  model: string
  onModel: (model: string) => void
  state: BlenderState | null
  onSend: () => void
  /** a step of this project runs: it can be stopped */
  onCancel?: () => void
  sendLabel: string
  placeholder: string
  error: string | null
}) {
  const working = state?.laeuft ?? false
  return (
    <div className="relative z-10 shrink-0 rounded-[26px] border border-white/10 bg-[#151515] p-1.5 shadow-[0_10px_40px_-12px_rgba(0,0,0,0.8)]">
      <div className="flex flex-col gap-3 rounded-[21px] bg-white/[0.05] p-4">
        <textarea
          value={text}
          onChange={(event) => onText(event.target.value.slice(0, 2000))}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault()
              onSend()
            }
          }}
          placeholder={placeholder}
          className="block [field-sizing:content] min-h-[calc(2lh+1.5rem)] w-full resize-none rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-base text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
        />
        <div className="flex flex-wrap items-center gap-2">
          <PillSelect
            label="Sprachmodell"
            side="top"
            value={model}
            onValueChange={onModel}
            options={(state?.modelle ?? [{ id: model, name: model }]).map(
              (entry) => ({
                value: entry.id,
                label: entry.name,
                description: "Ollama · lokal",
                icon: <Code2 />,
              })
            )}
          />
          <ConnectionPill state={state} />
          <div className="ml-auto flex items-center gap-2">
            {onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="flex items-center gap-1.5 rounded-full border border-red-400/40 px-4 py-2 text-sm text-red-300 hover:bg-red-500/10"
              >
                <Square className="size-3.5 fill-current" />
                Abbrechen
              </button>
            ) : null}
            <button
              type="button"
              disabled={!text.trim() || !state?.verbunden || working}
              onClick={onSend}
              title={
                working
                  ? "Text zu 3D baut gerade – danach geht es weiter"
                  : undefined
              }
              className="flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-40"
            >
              {working ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              {sendLabel}
            </button>
          </div>
        </div>
        {error ? (
          <p className="text-sm text-red-300" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function ConnectionPill({ state }: { state: BlenderState | null }) {
  const on = state?.verbunden ?? false
  return (
    <span className="flex items-center gap-2 rounded-full border border-white/10 px-3 py-1.5 text-xs text-q-text-secondary">
      <span
        className={cn(
          "size-2 rounded-full",
          on
            ? "bg-primary shadow-[0_0_8px_1px_color-mix(in_oklab,var(--primary)_60%,transparent)]"
            : "bg-red-400"
        )}
      />
      {state === null
        ? "prüft Blender …"
        : on
          ? `Blender ${state.version ?? ""} verbunden · ${state.anzahl ?? 0} Objekte`
          : "Blender nicht verbunden"}
    </span>
  )
}

function ConnectGuide({
  state,
  onAction,
  forProject,
}: {
  state: BlenderState
  onAction: (aktion: "starten" | "addon") => void
  /** inside a project: the new Blender opens its scene right away */
  forProject?: boolean
}) {
  if (!state.installiert)
    return (
      <div className="shrink-0 rounded-2xl border border-red-400/30 bg-red-500/[0.06] p-5 text-sm text-red-200">
        Blender ist auf diesem PC nicht installiert.
      </div>
    )
  return (
    <div className="flex shrink-0 flex-col gap-4 rounded-2xl border border-amber-300/25 bg-amber-300/[0.04] p-5 text-sm text-q-text-secondary">
      <span className="text-base font-semibold text-foreground">
        Blender ist noch nicht verbunden – so geht es:
      </span>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-bold tracking-wide text-amber-200 uppercase">
          Schnell, für diese Sitzung
        </span>
        <span>
          Startet ein neues Blender, das die Verbindung gleich mitbringt
          {forProject && state.szene ? " – mit der Szene dieses Projekts" : ""}.
          Danach wird der Punkt unten grün.
        </span>
        <button data-nur-vor-ort
          type="button"
          onClick={() => onAction("starten")}
          className="mt-1 self-start rounded-full bg-primary px-4 py-2 text-sm font-semibold text-black hover:brightness-110"
        >
          {forProject && state.szene
            ? "Blender mit diesem Projekt starten"
            : "Blender mit Verbindung starten"}
        </button>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-bold tracking-wide text-amber-200 uppercase">
          Dauerhaft, auch für ein schon offenes Blender
        </span>
        <ol className="flex list-decimal flex-col gap-1 pl-5">
          <li>
            In Blender:{" "}
            <b className="text-foreground">
              Bearbeiten › Einstellungen › Add-ons
            </b>
          </li>
          <li>
            Oben rechts auf den kleinen Pfeil ▾ und{" "}
            <b className="text-foreground">„Von Datenträger installieren …“</b>
          </li>
          <li>
            Die Datei <code className="text-foreground">{state.addon}</code>{" "}
            wählen{" "}
            <button data-nur-vor-ort
              type="button"
              onClick={() => onAction("addon")}
              className="ml-1 inline-flex items-center gap-1 rounded-full border border-white/15 px-2 py-0.5 text-xs text-foreground hover:bg-white/10"
            >
              <FolderOpen className="size-3" />
              Datei zeigen
            </button>
          </li>
          <li>
            Den Haken bei{" "}
            <b className="text-foreground">„KI-Studio Verbindung“</b> setzen –
            in der 3D-Ansicht steht dann rechts (Taste N) unter „KI-Studio“:
            Verbunden.
          </li>
        </ol>
      </div>
      <span className="text-xs text-q-text-tertiary">
        Die Verbindung gilt nur auf diesem PC (127.0.0.1) und nur mit dem
        Schlüssel des KI-Studios. Jeder Befehl lässt sich in Blender mit Strg+Z
        zurücknehmen.
      </span>
    </div>
  )
}
