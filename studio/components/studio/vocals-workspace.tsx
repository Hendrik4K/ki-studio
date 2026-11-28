"use client"

/**
 * Bereich „Vocals“: Text zu Sprache, Stimmen klonen und verwalten, Texte, Lippensynchron-Video.
 * Aufträge über die Brücke (/local/vocals…, /local/stimmen), Zustand: lib/studio/vocals-job.ts.
 * Audio zu Text steht in speech-to-text.tsx.
 */

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { ReactNode, SyntheticEvent } from "react"
import {
  AudioLines,
  ClipboardCopy,
  Download,
  FolderOpen,
  FolderClosed,
  ImagePlus,
  Info,
  Loader2,
  MessageCircle,
  Mic,
  RefreshCw,
  Save,
  ScrollText,
  Speech,
  Square,
  Trash2,
  Undo2,
  Upload,
  UserRoundPen,
  X,
} from "lucide-react"

import {
  cancelVocals,
  changeVoices,
  listVocals,
  listVoices,
  loadVocalsStatus,
  showResultInFolder,
  startTranscript,
  startVocals,
  vocalsAction,
} from "@/generation/actions"
import { isStatusFault } from "@/generation/status-fault"
import { downloadMedia } from "@/lib/studio/download-media"
import {
  stopVocals,
  useVocalsJob,
  watchVocals,
  type VocalsJob,
} from "@/lib/studio/vocals-job"
import type { RunRecord } from "@/lib/studio/history"
import type { AssetLibraryItem } from "@/lib/studio/uploads"
import { nominalGb, useSystem } from "@/lib/studio/use-system"
import { cn } from "@/lib/utils"

import { MODELS, SPRECH_MODELLE } from "@/generation/catalog"
import { useAutoModels } from "@/generation/stores/auto-models"
import type {
  GenerationPlane,
  MediaItem,
  ModelEntry,
} from "@/generation/catalog"

import { GenerationTile } from "./generation-card"
import { LanguageFlag } from "./language-flags"
import { SelectionBar, SelectMark, SelectToggle } from "./selection-bar"
import {
  FitRing,
  modelFit,
  ModelsFolderRow,
  PillSelect,
} from "./studio-prompt-box"
import { DropGlow } from "./drop-glow"
import { FadeScroll } from "./fade-scroll"
import { SpeechToText } from "./speech-to-text"
import { ToolPills, type ToolPill } from "./tool-bar"
import { useDropTarget } from "./tool-stage"

/**
 * Vocals: text to speech on this PC with Qwen3-TTS. "Sprache erzeugen" shapes a voice from a
 * description (and a speaking style), "Stimme klonen" takes it from a few seconds of sound;
 * tempo, brightness and liveliness like in the big voice tools. Voices worth keeping go into
 * "Meine Stimmen", every recording lands under Ergebnisse/KI-Vocals. "Audio zu Text" goes the
 * other way (speech-to-text.tsx). "Video sprechen lassen" (first tab) uses the very same voice,
 * text and dials: the speech is made here, then Wan 2.2 S2V on the lab PC kiste moves the
 * person's lips to it (the Video tool "labor-tool-sprechen"); the clip lands in Video too.
 */

type Tool = "sprechen" | "klonen" | "text" | "video"

/** Video sprechen lassen: where the voice comes from – described (or Chatterbox's own), a
    cloned sample, or a recording already made in Vocals */
type VoiceSource = "gestalten" | "klonen" | "aufnahme"

/** The Video tool that does the lip sync: Wan 2.2 S2V 14B on kiste (bridge: speak_workflow). */
const LIP_MODEL = "labor-tool-sprechen"
/** Missing here when the lab PC is paused (or on KI-Kiste, until it is set up there). */
const LIP_READY = MODELS.some((model) => model.id === LIP_MODEL)
/** Wan 2.2 S2V makes one stretch of 77 frames – a little under 5 seconds. */
const LIP_SECONDS = 4.8
/** On KI-Kiste LTX-2.5 makes the video (Wan S2V only when chosen): up to 10 seconds. */
const LTX_SECONDS = 10
const KI_KISTE = process.env.NEXT_PUBLIC_KI_STANDORT === "ki-kiste"

/** A voice being spoken for a video: once it is there, the video is started with it. Kept
    outside the page, so it still goes on when another page is open meanwhile. */
type LipOrder = { image: MediaItem; resolution: string; modell?: string }
const lipOrders = new Map<string, LipOrder>()
let lipSubmit: ((plane: GenerationPlane) => Promise<unknown>) | null = null
let lipFail: ((message: string) => void) | null = null
let lipWatching = false

function lipPlane(order: LipOrder, audioUrl: string): GenerationPlane {
  return {
    model: LIP_MODEL,
    // empty: the bridge's own scene ("The person talks naturally and looks into the camera.")
    prompt: { text: "" },
    media: {
      reference: [order.image],
      audio: [
        {
          id: `audio-${audioUrl}`,
          url: audioUrl,
          role: "audio",
          kind: "audio",
        },
      ],
    },
    settings: {
      resolution: order.resolution,
      // KI-Kiste with Wan S2V there: LTX-2.5 or Wan S2V (bridge: speak_workflow)
      ...(order.modell ? { modell: order.modell } : {}),
    },
  }
}

function startLip(order: LipOrder, audioUrl: string) {
  if (!lipSubmit) return
  void lipSubmit(lipPlane(order, audioUrl)).catch((caught: unknown) =>
    lipFail?.(
      `Video sprechen lassen: ${caught instanceof Error ? caught.message : String(caught)}`
    )
  )
}

/** Once: a finished voice that was ordered for a video starts that video. */
function watchLipOrders() {
  if (lipWatching) return
  lipWatching = true
  useVocalsJob.subscribe((state, before) => {
    const ended = state.ended
    if (!ended || ended.count === before.ended?.count) return
    const order = lipOrders.get(ended.job.id)
    if (!order) return
    lipOrders.delete(ended.job.id)
    // failed or stopped: the page says why (its own subscription), no video
    const url = ended.job.ergebnis?.url
    if (ended.job.status === "completed" && url) startLip(order, url)
  })
}

type Recording = {
  id: string
  url: string
  name: string
  ordner: string
  modus: "gestalten" | "klonen"
  /** which model spoke (older recordings: Qwen3-TTS) */
  modell?: "qwen" | "chatterbox"
  /** its exact name with version, e.g. "Chatterbox Multilingual V3" */
  modellname?: string
  gefuehl?: number
  ruhe?: number
  text: string
  sprache: string
  stimme?: string
  stil?: string
  tempo: number
  hoehe: number
  variation: number
  sekunden: number
  rechenzeit?: number
}

type Voice = {
  id: string
  name: string
  modus: "gestalten" | "klonen"
  stimme?: string
  stil?: string
  vorlage_url?: string
  vorlage_text?: string
}

type Job = VocalsJob

const LANGUAGES: { name: string; code: string }[] = [
  { name: "Deutsch", code: "de" },
  { name: "Englisch", code: "en" },
  { name: "Französisch", code: "fr" },
  { name: "Spanisch", code: "es" },
  { name: "Italienisch", code: "it" },
  { name: "Portugiesisch", code: "pt" },
  { name: "Russisch", code: "ru" },
  { name: "Japanisch", code: "ja" },
  { name: "Koreanisch", code: "ko" },
  { name: "Chinesisch", code: "zh" },
  { name: "Automatisch", code: "auto" },
]

const VOICE_PRESETS = [
  {
    name: "Warme Erzählerin",
    short: "Erzählerin",
    text: "Eine warme, ruhige Frauenstimme um die 40, klar und angenehm, wie in einem Hörbuch.",
  },
  {
    name: "Tiefe Männerstimme",
    short: "Männerstimme",
    text: "Eine tiefe, sonore Männerstimme, gelassen und vertrauenswürdig.",
  },
  {
    name: "Junge Moderatorin",
    short: "Moderatorin",
    text: "Eine junge, energiegeladene Frauenstimme, freundlich und lebendig, wie in einem Podcast.",
  },
  {
    name: "Nachrichtensprecher",
    short: "Nachrichten",
    text: "Ein professioneller Nachrichtensprecher, neutral, deutlich und sachlich.",
  },
  {
    name: "Werbestimme",
    short: "Werbung",
    text: "Eine charismatische Werbestimme, selbstbewusst und mitreißend.",
  },
]

const OWN = "Eigene"
// how far the recordings reach under the window, where they fade away
const UNDER_WINDOW = 24
const PRESETS_KEY = "vocals.stimmen-vorlagen"
// how many saved versions of a voice text "Zurück" can go back to
const HISTORY_STEPS = 3

const STYLES = [
  "ruhig",
  "begeistert",
  "flüsternd",
  "fröhlich",
  "traurig",
  "wütend",
  "geheimnisvoll",
  "sachlich",
]

const AUTO_PUNCT_KEY = "vocals.auto-satzzeichen"

// Qwen3-TTS takes its stress almost only from punctuation: "Hallo wie geht es dir" sounded flat,
// "Hallo, wie geht es dir?" alive. A greeting at the start gets a comma, a sentence without an end
// gets one – a question mark if it starts with a question word.
const GREETING =
  /^(hallo|hi|hey|moin|servus|grüß gott|guten (morgen|tag|abend)|hello|good (morning|evening))\s+(?=\p{L})/iu
const QUESTION_WORDS = new Set(
  "wie was wo wann warum wieso weshalb wer wen wem wessen welche welcher welches woher wohin kannst könntest hast bist ist sind gibt darf willst magst möchtest weißt kennst how what where why who when do does are is can could".split(
    " "
  )
)

export function punctuate(text: string): string {
  return text
    .trim()
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => {
      let out = sentence.replace(
        GREETING,
        (greeting) => `${greeting.trimEnd()}, `
      )
      if (!/[.!?…:;"“”»«)]$/.test(out)) {
        // a question if the sentence or its last part starts with a question word
        const starts = [out.replace(GREETING, ""), out.split(",").at(-1) ?? ""]
          .map((part) => part.replace(/^[\s,]+/, "").split(/\s+/)[0] ?? "")
          .map((word) => word.toLowerCase())
        out += starts.some((word) => QUESTION_WORDS.has(word)) ? "?" : "."
      }
      return out
    })
    .join(" ")
}

function seconds(value: number) {
  return value < 60
    ? `${value.toLocaleString("de-DE", { maximumFractionDigits: 1 })} s`
    : `${Math.floor(value / 60)}:${String(Math.round(value % 60)).padStart(2, "0")} min`
}

export function VocalsWorkspace({
  upload,
  onLipSync,
  runs = [],
  onCancelRun,
  onRemoveRun,
}: {
  upload: (file: File) => Promise<AssetLibraryItem>
  /** Video sprechen lassen: starts the lip-sync video (the studio's runs – it shows in Video too) */
  onLipSync?: (plane: GenerationPlane) => Promise<unknown>
  /** the studio's runs: the lip-sync videos among them are listed under Video sprechen lassen */
  runs?: RunRecord[]
  onCancelRun?: (id: string) => Promise<boolean>
  onRemoveRun?: (id: string) => void
}) {
  // Video sprechen lassen comes first – and opens first where it can compute
  const [tool, setTool] = useState<Tool>(
    LIP_READY && onLipSync ? "video" : "sprechen"
  )
  const [voiceSource, setVoiceSource] = useState<VoiceSource>("gestalten")
  // the person: a photo, or the first frame of a video (S2V starts from one picture)
  const [person, setPerson] = useState<{
    url: string
    name: string
    fromVideo: boolean
  } | null>(null)
  const [resolution, setResolution] = useState("480p")
  // KI-Kiste: which model makes the video – a choice only once the bridge reports Wan S2V there
  const [lipModel, setLipModel] = useState<string>(SPRECH_MODELLE[0])
  const autoVersion = useAutoModels((state) => state.version)
  const lipChoices = useMemo(() => {
    const field = MODELS.find((model) => model.id === LIP_MODEL)?.settings
      .modell
    return field?.type === "enum" ? field.values : null
    // eslint-disable-next-line react-hooks/exhaustive-deps -- autoVersion: MODELS changed
  }, [autoVersion])
  const lipEngine: LipEngine = lipChoices
    ? lipModel.startsWith("Wan")
      ? "s2v"
      : "ltx"
    : KI_KISTE
      ? "ltx"
      : "s2v"
  const lipSeconds = lipEngine === "ltx" ? LTX_SECONDS : LIP_SECONDS
  // Fertige Aufnahme: one already made in Vocals speaks in the video
  const [takeId, setTakeId] = useState<string | null>(null)
  useEffect(() => {
    lipSubmit = onLipSync ?? null
  }, [onLipSync])
  const [engine, setEngine] = useState<Engine>("qwen")
  // Chatterbox: how strongly it acts (exaggeration) and how tight it speaks (cfg_weight)
  const [feeling, setFeeling] = useState(0.5)
  const [flow, setFlow] = useState(0.5)
  const [text, setText] = useState("")
  const [language, setLanguage] = useState("Deutsch")
  // the voice: one of the presets or an own description ("Eigene"). What is typed is a draft;
  // "Aktualisieren" saves it for that slot, and the version it replaces goes into the slot's
  // history – up to HISTORY_STEPS of them, so "Zurück" can go back that many times
  const [preset, setPreset] = useState<string>(VOICE_PRESETS[0]!.name)
  const [voice, setVoice] = useState(VOICE_PRESETS[0]!.text)
  const [kept, setKept] = useState<Record<string, string>>({})
  const [history, setHistory] = useState<Record<string, string[]>>({})
  // unsaved drafts of the other slots, so switching does not throw them away (not stored)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(
          window.localStorage.getItem(PRESETS_KEY) ?? "{}"
        ) as {
          vorlagen?: Record<string, string>
          eigene?: string
          verlauf?: Record<string, string[]>
        }
        setKept({
          ...saved.vorlagen,
          ...(saved.eigene ? { [OWN]: saved.eigene } : {}),
        })
        setHistory(saved.verlauf ?? {})
        const first = saved.vorlagen?.[VOICE_PRESETS[0]!.name]
        if (first) setVoice(first)
      } catch {
        // storage blocked or broken: the standard texts
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])
  const store = (
    nextKept: Record<string, string>,
    nextHistory: Record<string, string[]>
  ) => {
    const { [OWN]: eigene = "", ...vorlagen } = nextKept
    try {
      window.localStorage.setItem(
        PRESETS_KEY,
        JSON.stringify({ vorlagen, eigene, verlauf: nextHistory })
      )
    } catch {
      // storage blocked: only for now
    }
  }
  const standardText = (name: string) =>
    VOICE_PRESETS.find((p) => p.name === name)?.text ?? ""
  const savedText = (name: string) => kept[name] ?? standardText(name)
  // switch slot: the current draft waits there, the new slot shows its draft or saved text
  const showSlot = (name: string, text?: string) => {
    const rest = { ...drafts, [preset]: voice }
    const shown = text ?? rest[name] ?? savedText(name)
    delete rest[name]
    setDrafts(rest)
    setPreset(name)
    setVoice(shown)
  }
  const pickPreset = (name: string) => {
    if (name !== preset) showSlot(name)
  }
  const keepVoice = () => {
    const before = savedText(preset)
    const nextKept = { ...kept, [preset]: voice }
    const nextHistory = {
      ...history,
      // an empty field is no version worth one of the steps
      [preset]: [
        ...(before.trim() ? [before] : []),
        ...(history[preset] ?? []),
      ].slice(0, HISTORY_STEPS),
    }
    setKept(nextKept)
    setHistory(nextHistory)
    store(nextKept, nextHistory)
  }
  // first a draft is thrown away (back to the saved text); then each step goes one saved
  // version back. A preset's original text is never lost: it is always the last step
  const stepBack = () => {
    const saved = savedText(preset)
    if (voice !== saved) {
      setVoice(saved)
      return
    }
    const [previous, ...older] = history[preset] ?? []
    const target = previous ?? (preset === OWN ? "" : standardText(preset))
    const nextKept = { ...kept }
    if (previous === undefined && preset !== OWN) delete nextKept[preset]
    else nextKept[preset] = target
    const nextHistory = { ...history, [preset]: older }
    setKept(nextKept)
    setHistory(nextHistory)
    store(nextKept, nextHistory)
    setVoice(target)
  }
  // how many times "Zurück" does something right now
  const steps = history[preset] ?? []
  const oldest = steps.at(-1) ?? savedText(preset)
  const backSteps =
    (voice !== savedText(preset) ? 1 : 0) +
    steps.length +
    (preset !== OWN && oldest !== standardText(preset) ? 1 : 0)
  const [style, setStyle] = useState("")
  const [tempo, setTempo] = useState(1)
  const [brightness, setBrightness] = useState(0)
  const [liveliness, setLiveliness] = useState(0.9)
  const [sample, setSample] = useState<{ url: string; name: string } | null>(
    null
  )
  const [sampleText, setSampleText] = useState("")
  const [voices, setVoices] = useState<Voice[]>([])
  const [recordings, setRecordings] = useState<Recording[]>([])
  const jobs = useVocalsJob((state) => state.jobs)
  const progress = useVocalsJob((state) => state.progress)
  const [error, setError] = useState<string | null>(null)
  // the "i" in the text box lays its text over the field while the pointer is on it
  const [infoOpen, setInfoOpen] = useState(false)
  // a recording's settings: it moves to the top of the list, the others step aside
  const [infoId, setInfoId] = useState<string | null>(null)
  // "Mehrere auswählen" right of the title: clicks pick recordings instead of using them
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const stopSelecting = () => {
    setSelecting(false)
    setPicked(new Set())
  }
  const pick = (id: string) =>
    setPicked((old) => {
      const next = new Set(old)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  // Auto-Satzzeichen: before speaking, missing punctuation goes into the text (the model takes
  // its stress from it); off speaks the text exactly as typed. Remembered per browser.
  const [autoPunct, setAutoPunct] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (window.localStorage.getItem(AUTO_PUNCT_KEY) === "aus")
          setAutoPunct(false)
      } catch {
        // storage blocked: stays on
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])
  const changeAutoPunct = (on: boolean) => {
    setAutoPunct(on)
    try {
      window.localStorage.setItem(AUTO_PUNCT_KEY, on ? "an" : "aus")
    } catch {
      // storage blocked: only for now
    }
  }
  // a video that could not be started says why here (while the page is open)
  useEffect(() => {
    watchLipOrders()
    lipFail = setError
    return () => {
      lipFail = null
    }
  }, [])

  const refresh = useCallback(async () => {
    try {
      const answer = (await listVocals()) as { aufnahmen?: Recording[] }
      setRecordings(answer.aufnahmen ?? [])
    } catch {
      // bridge not running: nothing to show
    }
  }, [])
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh()
      listVoices()
        .then((answer) =>
          setVoices((answer as { stimmen?: Voice[] }).stimmen ?? [])
        )
        .catch(() => undefined)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [refresh])

  // the job is followed in its store (also while another page is open); here only: a finished
  // one brings its recording into the list, a failed one says why
  useEffect(
    () =>
      useVocalsJob.subscribe((state, before) => {
        const ended = state.ended
        if (!ended || ended.count === before.ended?.count) return
        if (ended.job.art === "text") return
        if (ended.job.status === "completed") {
          void refresh()
          // Gemma names it in the background (Speichereinstellungen): its new name a little later
          window.setTimeout(() => void refresh(), 35_000)
        }
        if (ended.job.status === "failed")
          setError(ended.job.fehler ?? "Die Sprache ist nicht gelungen.")
      }),
    [refresh]
  )

  // each tool shows its own: Sprache erzeugen what was spoken with a made-up voice, Stimme klonen
  // what was spoken with a cloned one (also a kept cloned voice used under Sprache erzeugen)
  const cloned = tool === "klonen"
  const video = tool === "video"
  // Video sprechen lassen with a sample speaks like Stimme klonen
  const cloning = cloned || (video && voiceSource === "klonen")
  // the menus of the tool whose voice it is: Sprache erzeugen or Stimme klonen
  const voiceTool: Tool = cloning ? "klonen" : "sprechen"
  const listed = recordings.filter((r) => (r.modus === "klonen") === cloned)
  // under Video sprechen lassen: the voices being spoken for a video
  const speaking = jobs.filter((job) =>
    video
      ? lipOrders.has(job.id)
      : job.art !== "text" && (job.art === "klonen") === cloned
  )
  const running = speaking.length > 0
  const shown = recordings.find((r) => r.id === infoId) ?? null
  const take = recordings.find((r) => r.id === takeId) ?? null
  const lipRuns = runs.filter((r) => r.modelId === LIP_MODEL)
  // a further text can be started while one is spoken: the bridge queues it
  const ready = video
    ? LIP_READY &&
      !!onLipSync &&
      !!person &&
      (voiceSource === "aufnahme"
        ? !!take
        : text.trim().length > 0 && (voiceSource !== "klonen" || !!sample))
    : text.trim().length > 0 &&
      (tool === "sprechen" || (tool === "klonen" && !!sample))

  const speak = () => {
    if (!ready) return
    setError(null)
    const order: LipOrder | null =
      video && person
        ? {
            image: {
              id: `person-${person.url}`,
              url: person.url,
              role: "reference",
              kind: "image",
              name: person.name,
            },
            resolution,
            modell: lipChoices ? lipModel : undefined,
          }
        : null
    // a recording that is already there goes straight to the video
    if (order && voiceSource === "aufnahme") {
      if (take) startLip(order, take.url)
      return
    }
    // the punctuation goes into the field first, so one sees what is spoken
    const spoken = autoPunct ? punctuate(text) : text
    if (spoken !== text) setText(spoken)
    startVocals({
      modus: cloning ? "klonen" : "gestalten",
      text: spoken,
      // already done here, where one sees it – the bridge speaks it as it is
      satzzeichen: false,
      sprache: language,
      stimme: voice,
      stil: style ? `Sprechstil: ${style}.` : "",
      variation: liveliness,
      modell: engine,
      gefuehl: feeling,
      ruhe: flow,
      tempo,
      hoehe: brightness,
      vorlage_url: cloning ? sample?.url : undefined,
      vorlage_text: cloning ? sampleText : undefined,
    })
      .then((answer) => {
        const id = (answer as { id: string }).id
        // once the voice is there, the video starts with it (watchLipOrders)
        if (order) lipOrders.set(id, order)
        watchVocals(
          id,
          `${engine}-${cloning ? "klonen" : "sprechen"}`,
          spoken.length,
          cloning ? "klonen" : "sprache"
        )
      })
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught))
      )
  }

  const saveVoice = (name: string) =>
    changeVoices({
      name,
      modus: cloning ? "klonen" : "gestalten",
      stimme: voice,
      stil: style,
      vorlage_url: sample?.url,
      vorlage_text: sampleText,
    })
      .then((answer) =>
        setVoices((answer as { stimmen?: Voice[] }).stimmen ?? [])
      )
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught))
      )

  // under Video sprechen lassen the voice is taken there, without leaving the tool
  const useVoice = (item: Voice) => {
    if (item.modus === "klonen" && item.vorlage_url) {
      if (video) setVoiceSource("klonen")
      else setTool("klonen")
      setSample({ url: item.vorlage_url, name: item.name })
      setSampleText(item.vorlage_text ?? "")
    } else {
      if (video) setVoiceSource("gestalten")
      else setTool("sprechen")
      setEngine("qwen")
      showSlot(OWN, item.stimme ?? "")
      setStyle(item.stil ?? "")
    }
  }

  const removeVoice = (id: string) =>
    changeVoices({ loeschen: id })
      .then((answer) =>
        setVoices((answer as { stimmen?: Voice[] }).stimmen ?? [])
      )
      .catch(() => undefined)

  const removeRecording = (id: string) => {
    setRecordings((all) => all.filter((r) => r.id !== id))
    void vocalsAction(id, "loeschen")
      .catch(() => undefined)
      .finally(() => void refresh())
  }

  // Video sprechen lassen first, Sprache erzeugen second – both with the same voice menus
  const pills: ToolPill[] = [
    {
      key: "video",
      active: tool === "video",
      icon: MessageCircle,
      label: "Video sprechen lassen",
      onClick: () => setTool("video"),
    },
    {
      key: "sprechen",
      active: tool === "sprechen",
      icon: AudioLines,
      label: "Sprache erzeugen",
      onClick: () => setTool("sprechen"),
    },
    {
      key: "klonen",
      active: tool === "klonen",
      icon: UserRoundPen,
      label: "Stimme klonen",
      onClick: () => setTool("klonen"),
    },
    {
      key: "text",
      active: tool === "text",
      icon: ScrollText,
      label: "Audio zu Text",
      onClick: () => setTool("text"),
    },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-6 pt-4 pb-4">
      <div className="flex flex-col gap-2">
        <ToolPills entries={pills} />
      </div>
      {/* what the tool does stands right of the big title, like in Bild and Video */}
      <div className="flex min-w-0 items-center gap-4">
        <h1 className="flex min-w-0 flex-1 items-baseline gap-3 text-2xl font-bold tracking-tight text-foreground">
          Vocals
          <span className="truncate text-q-body-sm-regular font-normal tracking-normal text-q-text-secondary">
            {tool === "sprechen"
              ? engine === "chatterbox"
                ? "Text eingeben – Chatterbox spricht ihn mit seiner eingebauten Stimme, Gefühl und Sprechfluss stellst du ein."
                : "Text eingeben und die Stimme in Worten beschreiben – Qwen3-TTS spricht ihn mit genau dieser Stimme."
              : tool === "klonen"
                ? "Ein paar Sekunden Ton oder Video einer Stimme hinzufügen – der Text wird mit dieser Stimme gesprochen."
                : tool === "text"
                  ? "Eine Aufnahme hinzufügen oder einsprechen – Qwen3-ASR oder Whisper schreibt auf, was gesagt wird, auf Wunsch mit Untertiteln."
                  : "Foto oder Video der Person hinzufügen, Text und Stimme wählen – die Person spricht ihn lippensynchron."}
          </span>
        </h1>
        {tool === "video" || tool === "text" ? null : selecting ? (
          <SelectionBar
            count={picked.size}
            hint="Aufnahmen anklicken zum Auswählen"
            // all recordings lie in one folder, Ergebnisse/KI-Vocals
            onFolder={() => {
              const first = [...picked][0]
              if (first)
                void vocalsAction(first, "zeigen").catch(() => undefined)
            }}
            onDownload={() => {
              void (async () => {
                for (const r of recordings.filter((r) => picked.has(r.id)))
                  await downloadMedia(r.url, r.name)
              })()
            }}
            onDelete={() => {
              for (const id of picked) removeRecording(id)
              stopSelecting()
            }}
            onClose={stopSelecting}
          />
        ) : listed.length ? (
          <SelectToggle
            onClick={() => {
              setInfoId(null)
              setSelecting(true)
            }}
          />
        ) : null}
      </div>

      {/* the recordings first, like the feed in Bild and Video – no heading of their own,
          "Vocals" says what they are; they scroll on their own, the window below stays put */}
      {/* they reach under the window below (past the 16 px gap), fading away behind it */}
      <FadeScroll
        behind={UNDER_WINDOW}
        fade={video || !shown}
        className={cn("min-h-48 flex-1", tool === "text" && "hidden")}
        style={{ marginBottom: -(16 + UNDER_WINDOW) }}
      >
        {video ? (
          <LipVideos
            voices={speaking}
            progress={progress}
            runs={lipRuns}
            onStopVoice={(id) => {
              lipOrders.delete(id)
              stopVocals(id)
            }}
            onCancel={onCancelRun}
            onRemove={onRemoveRun}
          />
        ) : null}
        <div className={cn("flex flex-1 flex-col gap-2", video && "hidden")}>
          {shown
            ? null
            : [...speaking]
                .sort(
                  (a, b) =>
                    Number(b.status === "in_progress") -
                      Number(a.status === "in_progress") ||
                    (a.platz ?? 99) - (b.platz ?? 99)
                )
                .map((job) => (
                  <PendingRecording
                    key={job.id}
                    job={job}
                    progress={progress[job.id] ?? 0}
                    onStop={() => stopVocals(job.id)}
                  />
                ))}
          {listed.length === 0 && !running ? (
            <p className="text-sm text-q-text-tertiary">
              {cloned
                ? "Noch keine geklonten Aufnahmen"
                : "Noch keine Aufnahmen"}{" "}
              – sie erscheinen hier und liegen unter Ergebnisse/KI-Vocals.
            </p>
          ) : null}
          {(shown ? [shown] : listed).map((recording) => (
            <RecordingRow
              key={recording.id}
              recording={recording}
              open={shown?.id === recording.id}
              picking={selecting}
              picked={picked.has(recording.id)}
              onPick={() => pick(recording.id)}
              onInfo={() =>
                setInfoId((id) => (id === recording.id ? null : recording.id))
              }
              onReuse={() => {
                setText(recording.text)
                if (recording.modus === "gestalten") {
                  setTool("sprechen")
                  showSlot(OWN, recording.stimme ?? "")
                }
                if (recording.modell) setEngine(recording.modell)
                setTempo(recording.tempo)
                setBrightness(recording.hoehe)
                setLiveliness(recording.variation)
              }}
              onRemove={() => {
                setInfoId(null)
                removeRecording(recording.id)
              }}
            />
          ))}
          {shown ? (
            <RecordingDetails
              recording={shown}
              onClose={() => setInfoId(null)}
            />
          ) : null}
        </div>
      </FadeScroll>
      {tool === "text" ? (
        <SpeechToText upload={upload} />
      ) : (
        // one piece like the prompt dock with its gauges: on the left a lighter surface with
        // what is said, how it sounds and "Sprechen lassen"; on the right the dials in a dark
        // drawer that has slid out from under it – always out, so both read as one thing
        <div className="relative z-10 shrink-0 rounded-[26px] border border-white/10 bg-[#151515] p-1.5 shadow-[0_10px_40px_-12px_rgba(0,0,0,0.8)]">
          <div className="grid lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="relative z-10 flex min-w-0 flex-col gap-4 rounded-[21px] bg-white/[0.05] p-4 lg:shadow-[8px_0_18px_-8px_rgba(0,0,0,0.7)]">
              <div className="relative flex flex-1 flex-col gap-4">
                {video ? (
                  // Video sprechen lassen: who speaks, and where the voice comes from –
                  // below it the very menus of Sprache erzeugen and Stimme klonen
                  <>
                    <PersonField
                      person={person}
                      upload={upload}
                      onPerson={setPerson}
                      onError={setError}
                    />
                    <VoiceSourcePicker
                      value={voiceSource}
                      onChange={setVoiceSource}
                    />
                  </>
                ) : null}
                {video && voiceSource === "aufnahme" ? (
                  <TakePicker
                    recordings={recordings}
                    value={takeId}
                    onChange={setTakeId}
                  />
                ) : (
                  <div className="relative flex flex-1 flex-col">
                    <InfoOverlay
                      open={infoOpen}
                      clone={cloning}
                      engine={engine}
                    />
                    <textarea
                      value={text}
                      onChange={(event) =>
                        setText(event.target.value.slice(0, 5000))
                      }
                      placeholder="Was soll gesprochen werden? Satzzeichen machen Pausen, ein Ausrufezeichen macht es lebhafter."
                      className="[field-sizing:content] min-h-[calc(4lh+1.5rem)] w-full flex-1 resize-none rounded-2xl border border-white/10 bg-black/25 px-4 py-3 pr-24 text-lg text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
                    />
                    <span className="absolute top-2.5 right-3 z-20 flex items-center gap-2">
                      <span className="text-xs text-q-text-tertiary tabular-nums">
                        {text.length} / 5000
                      </span>
                      <InfoButton open={infoOpen} onOpen={setInfoOpen} />
                    </span>
                  </div>
                )}

                {video && voiceSource === "aufnahme" ? null : cloning ? (
                  <SampleField
                    sample={sample}
                    sampleText={sampleText}
                    upload={upload}
                    onSample={setSample}
                    onSampleText={setSampleText}
                    onError={setError}
                    withText={engine === "qwen"}
                    voices={voices.filter(
                      (v) => v.modus === "klonen" && v.vorlage_url
                    )}
                    onSave={(name) => void saveVoice(name)}
                    onUse={useVoice}
                    onRemove={(id) => void removeVoice(id)}
                  />
                ) : engine === "chatterbox" ? (
                  // its own voice only; a cloned one is spoken under "Stimme klonen", where the
                  // samples and the archive are – Chatterbox stays chosen there
                  <ChatterboxVoice
                    onClone={() =>
                      video ? setVoiceSource("klonen") : setTool("klonen")
                    }
                  />
                ) : (
                  <VoiceBlock
                    preset={preset}
                    voice={voice}
                    saved={savedText(preset)}
                    backSteps={backSteps}
                    onVoice={setVoice}
                    onPreset={pickPreset}
                    onKeep={keepVoice}
                    onBack={stepBack}
                    style={style}
                    onStyle={setStyle}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                {video && voiceSource === "aufnahme" ? null : (
                  <>
                    {/* anew per tool: the picker of the other tool would hand back its first model */}
                    <ModelPicker
                      key={voiceTool}
                      tool={voiceTool}
                      engine={engine}
                      onEngine={setEngine}
                    />
                    <LanguagePicker
                      value={language}
                      onChange={setLanguage}
                      auto={engine === "qwen"}
                    />
                  </>
                )}
                <div className="ml-auto flex items-center gap-2">
                  {video && voiceSource === "aufnahme" ? null : (
                    <AutoPunctuation
                      on={autoPunct}
                      onChange={changeAutoPunct}
                    />
                  )}
                  {video && !(LIP_READY && onLipSync) ? (
                    // no dead button: where the lip sync cannot compute yet it says so
                    <span
                      role="status"
                      title="Video sprechen lassen rechnet mit Wan 2.2 S2V (14 Mrd. Parameter) auf dem Labor-PC kiste. Die Verbindung dorthin wird gerade eingerichtet – bis dahin kannst du Person, Text und Stimme schon vorbereiten."
                      className="flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-400/10 px-4 py-2 text-sm font-semibold text-amber-200"
                    >
                      <Info className="size-4" />
                      Rechnet auf der KI-Kiste – wird eingerichtet
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={!ready}
                      onClick={speak}
                      title={
                        video && !person
                          ? "Erst ein Foto oder Video der Person hinzufügen"
                          : undefined
                      }
                      className="flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-40"
                    >
                      {video ? (
                        <MessageCircle className="size-4" />
                      ) : (
                        <AudioLines className="size-4" />
                      )}
                      {video ? "Video sprechen lassen" : "Sprechen lassen"}
                    </button>
                  )}
                </div>
              </div>
              {video ? (
                <LipNote
                  engine={lipEngine}
                  long={
                    voiceSource === "aufnahme"
                      ? (take?.sekunden ?? 0) > lipSeconds + 0.3
                      : text.trim().length > (lipEngine === "ltx" ? 160 : 80)
                  }
                />
              ) : null}
              {error ? (
                <p className="text-sm text-red-300" role="alert">
                  {error}
                </p>
              ) : null}
            </div>

            {/* the drawer slides out once when the window appears, from under the surface */}
            <div className="overflow-hidden">
              <div className="flex h-full animate-[q-drawer-out_420ms_cubic-bezier(0.2,0.7,0.2,1)] flex-col justify-between gap-4 px-5 pt-4 pb-3 motion-reduce:animate-none">
                {video ? (
                  <ResolutionPicker
                    value={resolution}
                    onChange={setResolution}
                  />
                ) : null}
                {video && lipChoices ? (
                  <LipModelPicker
                    values={lipChoices}
                    value={lipModel}
                    onChange={setLipModel}
                  />
                ) : null}
                {video && voiceSource === "aufnahme" ? (
                  <p className="text-xs text-q-text-tertiary">
                    Die Aufnahme bleibt, wie sie ist – Tempo, Helligkeit und
                    Lebendigkeit hat sie schon beim Sprechen bekommen.
                  </p>
                ) : (
                  <>
                    {engine === "chatterbox" ? (
                      <>
                        <Slider
                          label="Gefühl"
                          value={feeling}
                          min={0.25}
                          max={2}
                          step={0.05}
                          shown={feeling.toLocaleString("de-DE", {
                            maximumFractionDigits: 2,
                          })}
                          left="nüchtern"
                          right="übertrieben"
                          onChange={setFeeling}
                        />
                        <Slider
                          label="Sprechfluss"
                          value={flow}
                          min={0}
                          max={1}
                          step={0.05}
                          shown={flow.toLocaleString("de-DE", {
                            maximumFractionDigits: 2,
                          })}
                          left="bedächtig"
                          right="straff"
                          onChange={setFlow}
                        />
                      </>
                    ) : null}
                    <Slider
                      label="Tempo"
                      value={tempo}
                      min={0.7}
                      max={1.4}
                      step={0.05}
                      shown={`${tempo.toLocaleString("de-DE", { maximumFractionDigits: 2 })}×`}
                      left="langsamer"
                      right="schneller"
                      onChange={setTempo}
                    />
                    <Slider
                      label="Helligkeit"
                      value={brightness}
                      min={-8}
                      max={8}
                      step={1}
                      shown={`${brightness > 0 ? "+" : ""}${brightness} dB`}
                      left="dunkler"
                      right="heller"
                      onChange={setBrightness}
                    />
                    <Slider
                      label="Lebendigkeit"
                      value={liveliness}
                      min={0.5}
                      max={1.2}
                      step={0.05}
                      shown={liveliness.toLocaleString("de-DE", {
                        maximumFractionDigits: 2,
                      })}
                      left="gleichmäßig"
                      right="lebendig"
                      onChange={setLiveliness}
                    />
                  </>
                )}
                {(tool === "sprechen" ||
                  (video && voiceSource === "gestalten")) &&
                engine === "qwen" ? (
                  <MyVoices
                    voices={voices.filter((v) => v.modus !== "klonen")}
                    canSave={!!voice.trim()}
                    onSave={(name) => void saveVoice(name)}
                    onUse={useVoice}
                    onRemove={(id) => void removeVoice(id)}
                  />
                ) : null}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** A still from a video (a little past the start – the very first frame is often black): Wan 2.2
    S2V starts from one picture of the person. */
async function videoStill(source: File | string): Promise<File> {
  const local = typeof source !== "string"
  const src = local ? URL.createObjectURL(source) : source
  try {
    const clip = document.createElement("video")
    clip.muted = true
    clip.playsInline = true
    clip.preload = "auto"
    // a clip from the studio itself lies with the bridge: only readable with its permission
    if (!local) clip.crossOrigin = "anonymous"
    await new Promise<void>((done, fail) => {
      clip.onloadeddata = () => done()
      clip.onerror = () => fail(new Error("Das Video ließ sich nicht öffnen."))
      clip.src = src
    })
    await new Promise<void>((done) => {
      clip.onseeked = () => done()
      clip.currentTime = Math.min(0.5, (clip.duration || 1) / 2)
    })
    const canvas = document.createElement("canvas")
    canvas.width = clip.videoWidth
    canvas.height = clip.videoHeight
    canvas.getContext("2d")?.drawImage(clip, 0, 0)
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, "image/png")
    )
    if (!blob) throw new Error("Aus dem Video ließ sich kein Bild nehmen.")
    const name = local
      ? source.name
      : decodeURIComponent(src.split("?")[0]!.split("/").pop() ?? "Video")
    return new File([blob], `${name.replace(/\.\w+$/, "")} Standbild.png`, {
      type: "image/png",
    })
  } finally {
    if (local) URL.revokeObjectURL(src)
  }
}

/** Video sprechen lassen: the person who speaks – a photo, or a video whose still is taken. */
function PersonField({
  person,
  upload,
  onPerson,
  onError,
}: {
  person: { url: string; name: string; fromVideo: boolean } | null
  upload: (file: File) => Promise<AssetLibraryItem>
  onPerson: (
    person: { url: string; name: string; fromVideo: boolean } | null
  ) => void
  onError: (message: string | null) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const take = (source: File | string, name: string) => {
    setBusy(true)
    onError(null)
    const video =
      typeof source === "string"
        ? /\.(mp4|webm|mov)(\?|$)/i.test(source)
        : source.type.startsWith("video/")
    ;(async () => {
      if (!video && typeof source === "string")
        return onPerson({ url: source, name, fromVideo: false })
      const file = video ? await videoStill(source) : (source as File)
      const item = await upload(file)
      onPerson({ url: item.src, name, fromVideo: video })
    })()
      .catch((caught: unknown) =>
        onError(
          caught instanceof Error && caught.name === "SecurityError"
            ? "Aus diesem Video lässt sich kein Standbild nehmen – bitte die Videodatei selbst hinzufügen."
            : caught instanceof Error
              ? caught.message
              : String(caught)
        )
      )
      .finally(() => setBusy(false))
  }

  const drop = useDropTarget(
    (files) => {
      const file = files.find((f) => /^(image|video)\//.test(f.type))
      if (file) take(file, file.name)
      else onError("Bitte ein Foto oder Video der Person nehmen.")
    },
    // a picture or clip dragged out of the studio itself: its address is enough
    (urls) => {
      const url = urls.find((u) =>
        /\.(png|jpe?g|webp|mp4|webm|mov)(\?|$)/i.test(u)
      )
      if (url)
        take(url, decodeURIComponent(url.split("?")[0]!.split("/").pop()!))
    }
  )

  return (
    <div
      {...drop.handlers}
      className={cn(
        "relative flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-white/15 p-3 transition-transform duration-200",
        drop.armed && "scale-[1.01]"
      )}
    >
      {drop.over || drop.armed ? (
        <DropGlow over={drop.over} radius={12} label="Person hier ablegen" />
      ) : null}
      <span className="mr-1 shrink-0 text-sm font-semibold text-foreground">
        Person
      </span>
      {person ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- a local upload, shown as it is */}
          <img
            src={person.url}
            alt={`Person: ${person.name}`}
            className="h-16 w-auto max-w-28 rounded-lg object-cover"
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm text-foreground">
              {person.name}
            </span>
            <span className="text-xs text-q-text-tertiary">
              {person.fromVideo
                ? "Standbild aus dem Video – davon aus spricht die Person"
                : "Davon aus spricht die Person"}
            </span>
          </span>
          <button
            type="button"
            onClick={() => onPerson(null)}
            title="Person entfernen"
            aria-label="Person entfernen"
            className={ROW_BUTTON}
          >
            <X className="size-4" />
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className={cn(
              SAMPLE_BUTTON,
              "border-white/15 text-foreground hover:bg-white/5"
            )}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ImagePlus className="size-4" />
            )}
            Foto oder Video hochladen
          </button>
          <span className="min-w-0 flex-1 text-sm text-q-text-tertiary">
            oder hierher ziehen – Gesicht gut sichtbar, am besten von vorn.
          </span>
        </>
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) take(file, file.name)
          event.target.value = ""
        }}
      />
    </div>
  )
}

/** Video sprechen lassen: where the voice comes from – the menus of Sprache erzeugen, those of
    Stimme klonen, or a recording that is already there. */
function VoiceSourcePicker({
  value,
  onChange,
}: {
  value: VoiceSource
  onChange: (value: VoiceSource) => void
}) {
  const options: { key: VoiceSource; label: string; icon: typeof Mic }[] = [
    { key: "gestalten", label: "Stimme beschreiben", icon: AudioLines },
    { key: "klonen", label: "Stimme klonen", icon: UserRoundPen },
    { key: "aufnahme", label: "Fertige Aufnahme", icon: FolderOpen },
  ]
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="mr-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Gesprochen mit
      </span>
      {options.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cn(
            SAMPLE_BUTTON,
            value === key
              ? "border-primary/60 bg-primary/10 text-primary"
              : "border-white/15 text-q-text-secondary hover:bg-white/5 hover:text-foreground"
          )}
        >
          <Icon className="size-3.5" />
          {label}
        </button>
      ))}
    </div>
  )
}

/** Fertige Aufnahme: one of the recordings of Sprache erzeugen or Stimme klonen speaks. */
function TakePicker({
  recordings,
  value,
  onChange,
}: {
  recordings: Recording[]
  value: string | null
  onChange: (id: string) => void
}) {
  if (!recordings.length)
    return (
      <p className="rounded-xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-q-text-tertiary">
        Noch keine Aufnahmen – unter „Sprache erzeugen“ oder „Stimme klonen“
        entstehen sie, dann lassen sie sich hier wählen.
      </p>
    )
  return (
    <div className="flex max-h-56 [scrollbar-width:thin] flex-col gap-1 overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-1.5">
      {recordings.map((recording) => (
        <div
          key={recording.id}
          className={cn(
            "flex items-center gap-2 rounded-lg border py-1 pr-1 pl-1",
            value === recording.id
              ? "border-primary/60 bg-primary/[0.08]"
              : "border-transparent"
          )}
        >
          <button
            type="button"
            aria-pressed={value === recording.id}
            onClick={() => onChange(recording.id)}
            title="Diese Aufnahme spricht im Video"
            className="flex min-w-0 flex-1 flex-col items-start rounded-md px-2 py-1 text-left hover:bg-white/5"
          >
            <span className="line-clamp-1 text-sm text-foreground">
              {recording.text}
            </span>
            <span className="text-xs text-q-text-tertiary">
              {speakerName(recording)} · {seconds(recording.sekunden)}
              {recording.sekunden > LIP_SECONDS + 0.3
                ? " · länger als das Video"
                : ""}
            </span>
          </button>
          <audio
            src={recording.url}
            controls
            controlsList="nodownload noplaybackrate"
            preload="metadata"
            onPlay={pauseOthers}
            className="h-9 w-56 shrink-0"
          />
        </div>
      ))}
    </div>
  )
}

/** Which model makes the lip-sync video: LTX-2.5 (KI-Kiste, default there) or Wan 2.2 S2V. */
type LipEngine = "ltx" | "s2v"

/** Below the buttons of Video sprechen lassen: where it computes and what comes out. */
function LipNote({ long, engine }: { long: boolean; engine: LipEngine }) {
  const seconds = engine === "ltx" ? 10 : 5
  return (
    <p className="text-xs text-q-text-tertiary">
      {engine === "ltx"
        ? "Rechnet auf der KI-Kiste mit LTX-2.5 (22 Mrd. Parameter): ein Video bis 10 Sekunden, das dauert etwa ein bis drei Minuten."
        : "Rechnet auf der KI-Kiste mit Wan 2.2 S2V (14 Mrd. Parameter): ein Video von knapp 5 Sekunden, das dauert einige Minuten."}{" "}
      Es erscheint oben und im Bereich Video.
      {long ? (
        <span className="text-amber-200">
          {" "}
          Die Sprache ist länger als etwa {seconds} Sekunden – der Rest wird
          abgeschnitten.
        </span>
      ) : null}
    </p>
  )
}

/** Video sprechen lassen on KI-Kiste with Wan S2V there: which model makes the video. */
function LipModelPicker({
  values,
  value,
  onChange,
}: {
  values: readonly string[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <Field label="Modell">
      <div className="flex gap-1.5">
        {values.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            title={
              option.startsWith("Wan")
                ? "Wan 2.2 S2V: Lippen genauer, aber langsam (einige Minuten) – knapp 5 Sekunden"
                : "LTX-2.5: schnell, mit Ton – bis 10 Sekunden"
            }
            className={cn(
              "flex-1 rounded-full border px-3 py-1.5 text-sm transition-colors",
              value === option
                ? "border-primary/60 bg-primary/10 text-primary"
                : "border-white/15 text-q-text-secondary hover:bg-white/5"
            )}
          >
            {option}
          </button>
        ))}
      </div>
    </Field>
  )
}

/** Video sprechen lassen in the drawer: how big the video becomes. */
function ResolutionPicker({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  return (
    <Field label="Auflösung">
      <div className="flex gap-1.5">
        {["480p", "720p"].map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            title={
              option === "480p"
                ? "Schneller – gut zum Ausprobieren"
                : "Schärfer – rechnet etwa doppelt so lange"
            }
            className={cn(
              "flex-1 rounded-full border px-3 py-1.5 text-sm transition-colors",
              value === option
                ? "border-primary/60 bg-primary/10 text-primary"
                : "border-white/15 text-q-text-secondary hover:bg-white/5"
            )}
          >
            {option}
          </button>
        ))}
      </div>
    </Field>
  )
}

/** Video sprechen lassen: the voices being spoken for a video, then the videos themselves –
    computing, failed or done (the same runs as in Video). */
function LipVideos({
  voices,
  progress,
  runs,
  onStopVoice,
  onCancel,
  onRemove,
}: {
  voices: Job[]
  progress: Record<string, number>
  runs: RunRecord[]
  onStopVoice: (id: string) => void
  onCancel?: (id: string) => Promise<boolean>
  /** a failed run only – it has no file */
  onRemove?: (id: string) => void
}) {
  const corner =
    "absolute top-2 right-2 z-10 flex size-8 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md hover:bg-red-500 hover:text-black"
  return (
    <div className="flex flex-1 flex-col gap-3">
      {voices.map((job) => (
        <PendingRecording
          key={job.id}
          job={job}
          progress={progress[job.id] ?? 0}
          onStop={() => onStopVoice(job.id)}
        />
      ))}
      {runs.length === 0 && voices.length === 0 ? (
        <p className="text-sm text-q-text-tertiary">
          Noch keine sprechenden Videos – sie erscheinen hier und im Bereich
          Video.
        </p>
      ) : null}
      {runs.length ? (
        <div className="flex flex-wrap gap-3 pb-6">
          {runs.map((run) => {
            const url = run.urls[0]
            const height = 260
            const style = {
              height,
              width: Math.round(height * (run.aspect || 1)),
            }
            if (run.status !== "completed" || !url)
              return (
                <div key={run.id} className="relative shrink-0" style={style}>
                  <GenerationTile
                    state={run.status === "running" ? "generating" : "failed"}
                    generatingLabel="Lippen werden bewegt"
                    failureLabel={run.error}
                    className="size-full rounded-2xl"
                  />
                  {run.status === "running" && onCancel ? (
                    <button
                      type="button"
                      onClick={() => void onCancel(run.id)}
                      title="Abbrechen"
                      aria-label="Video abbrechen"
                      className={corner}
                    >
                      <X className="size-4" />
                    </button>
                  ) : run.status === "failed" && onRemove ? (
                    <button
                      type="button"
                      onClick={() => onRemove(run.id)}
                      title="Entfernen"
                      aria-label="Fehlgeschlagenes Video entfernen"
                      className={corner}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  ) : null}
                </div>
              )
            return (
              <GenerationTile
                key={run.id}
                className="shrink-0 rounded-2xl bg-black"
                style={style}
                media={
                  <video
                    src={url}
                    controls
                    preload="metadata"
                    className="absolute inset-0 size-full object-contain"
                  />
                }
                actions={[
                  {
                    id: "folder",
                    label: "Im Ordner zeigen",
                    icon: FolderOpen,
                    vorOrt: true,
                    onSelect: () =>
                      void showResultInFolder(url).catch(() => undefined),
                  },
                  // deleting (with its file, into the trash) is done in Video, like every clip
                  { id: "download", label: "Herunterladen", icon: Download },
                ]}
              />
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

/** The "i" in the text box: while the pointer is on it (or after a click) its text lies over
    the text field – the field is used twice – and fades out slowly when the pointer leaves. */
function InfoButton({
  open,
  onOpen,
}: {
  open: boolean
  onOpen: (open: boolean) => void
}) {
  return (
    <button
      type="button"
      onMouseEnter={() => onOpen(true)}
      onMouseLeave={() => onOpen(false)}
      onFocus={() => onOpen(true)}
      onBlur={() => onOpen(false)}
      onClick={() => onOpen(!open)}
      aria-label="Über das Sprachmodell"
      aria-expanded={open}
      className={cn(
        "flex size-6 items-center justify-center rounded-full hover:bg-white/10 hover:text-foreground",
        open ? "text-foreground" : "text-q-text-secondary"
      )}
    >
      <Info className="size-4" />
    </button>
  )
}

/** Which model speaks, which languages it knows (so German isn't mistaken for a weak spot),
    and that the text is spoken as it stands. */
function InfoOverlay({
  open,
  clone,
  engine,
}: {
  open: boolean
  clone: boolean
  engine: Engine
}) {
  const chatterbox = engine === "chatterbox"
  return (
    <div
      role="tooltip"
      aria-hidden={!open}
      className={cn(
        "pointer-events-none absolute inset-0 z-10 flex flex-col gap-1.5 overflow-hidden rounded-2xl bg-[#2a2a2a]/95 px-4 py-3 pr-28 text-sm leading-relaxed text-q-text-secondary backdrop-blur-sm transition-opacity",
        open ? "opacity-100 duration-200" : "opacity-0 duration-700"
      )}
    >
      <span className="font-semibold text-foreground">
        {chatterbox
          ? "Chatterbox Multilingual V3"
          : `Qwen3-TTS 1,7B ${clone ? "Base" : "VoiceDesign"}`}
      </span>
      <span>
        {chatterbox
          ? "Von Resemble AI, offen (MIT). Spricht 23 Sprachen, darunter Deutsch, und setzt ein unhörbares Wasserzeichen in jede Aufnahme."
          : "Von Alibaba Qwen, offen (Apache-2.0). Spricht 10 Sprachen – Deutsch ist mit trainiert, kein Nachbau."}{" "}
        Der Text wird nicht übersetzt, sondern genau so gesprochen – unten die
        Sprache wählen, in der er geschrieben ist.
      </span>
      <span>
        Die Betonung kommt aus den Satzzeichen: „Hallo, wie geht es dir?“ klingt
        lebendig, ohne Komma und Fragezeichen flach.
        {clone
          ? " Eine deutsche Stimmprobe ergibt deutsche Aussprache; eine fremdsprachige kann einen Akzent mitbringen."
          : ""}
      </span>
    </div>
  )
}

/** The models of Vocals – per tool, with what they can be set to. Shown in the very picker of
    Bild (ring in the traffic-light colour for this card, name, "(lokal · year)", the PC line,
    the strengths on hover) plus a line of the settings it takes. */
type Engine = "qwen" | "chatterbox"

const VOCAL_MODELS: {
  id: string
  engine: Engine
  tool: Tool
  name: string
  released: string
  params: string
  vramGb: number
  strengths: string
  settings: string[]
}[] = [
  {
    id: "qwen-sprechen",
    engine: "qwen",
    tool: "sprechen",
    name: "Qwen3-TTS 1,7B VoiceDesign",
    released: "Jan. 2026",
    params: "1,7 Mrd.",
    vramGb: 5,
    strengths:
      "Erfindet die Stimme aus einer Beschreibung in Worten – Alter, Klang, Stimmung – und spricht mit Sprechstil. 10 Sprachen, auch Deutsch.",
    settings: [
      "Sprache",
      "Stimme",
      "Sprechstil",
      "Tempo",
      "Helligkeit",
      "Lebendigkeit",
    ],
  },
  {
    id: "chatterbox-sprechen",
    engine: "chatterbox",
    tool: "sprechen",
    name: "Chatterbox Multilingual",
    released: "Sept. 2025",
    params: "0,5 Mrd.",
    vramGb: 4,
    strengths:
      "Spricht mit seiner eingebauten Stimme; Gefühl und Sprechfluss lassen sich stufenlos regeln. 23 Sprachen, auch Deutsch. Setzt ein unhörbares Wasserzeichen.",
    settings: [
      "Sprache",
      "Gefühl",
      "Sprechfluss",
      "Tempo",
      "Helligkeit",
      "Lebendigkeit",
    ],
  },
  {
    id: "qwen-klonen",
    engine: "qwen",
    tool: "klonen",
    name: "Qwen3-TTS 1,7B Base",
    released: "Jan. 2026",
    params: "1,7 Mrd.",
    vramGb: 5,
    strengths:
      "Übernimmt eine Stimme aus 3 bis 30 Sekunden Ton – mit dem Text der Probe am ähnlichsten. 10 Sprachen, auch Deutsch.",
    settings: [
      "Sprache",
      "Stimmprobe",
      "Text der Probe",
      "Tempo",
      "Helligkeit",
      "Lebendigkeit",
    ],
  },
  {
    id: "chatterbox-klonen",
    engine: "chatterbox",
    tool: "klonen",
    name: "Chatterbox Multilingual",
    released: "Sept. 2025",
    params: "0,5 Mrd.",
    vramGb: 4,
    strengths:
      "Übernimmt eine Stimme aus ein paar Sekunden Ton, ohne den Text der Probe zu brauchen; Gefühl regelbar. 23 Sprachen. Setzt ein unhörbares Wasserzeichen.",
    settings: [
      "Sprache",
      "Stimmprobe",
      "Gefühl",
      "Sprechfluss",
      "Tempo",
      "Helligkeit",
      "Lebendigkeit",
    ],
  },
]

function ModelPicker({
  tool,
  engine,
  onEngine,
}: {
  tool: Tool
  engine: Engine
  onEngine: (engine: Engine) => void
}) {
  const system = useSystem()
  const vram = system?.gpu ? nominalGb(system.gpu.vram[1]) : null
  const models = VOCAL_MODELS.filter((m) => m.tool === tool)
  const current = models.find((m) => m.engine === engine) ?? models[0]!
  return (
    <PillSelect
      label="Sprachmodell"
      side="top"
      switchKey={current.id}
      switchGroup="model"
      header={<ModelsFolderRow surface="vocals" />}
      popupClassName="w-max max-w-[calc(100vw-2rem)]"
      value={current.id}
      onValueChange={(id) => {
        const next = models.find((m) => m.id === id)
        if (next) onEngine(next.engine)
      }}
      options={models.map((model) => {
        const fit = modelFit(
          {
            surface: "image",
            info: { runsOn: "local", vramGb: model.vramGb },
          } as ModelEntry,
          vram,
          null
        )
        const icon = <AudioLines />
        return {
          value: model.id,
          label: model.name,
          suffix: `(lokal · ${model.released})`,
          selectedLabel: `${model.name} (lokal)`,
          description: `Dieser PC · ${model.vramGb} GB VRAM · ${model.params} Parameter`,
          hoverText: model.strengths,
          extra: (
            <span className="mt-1 flex flex-nowrap gap-1 whitespace-nowrap">
              {model.settings.map((setting) => (
                <span
                  key={setting}
                  className="rounded-full border border-white/10 px-1.5 py-px text-[10px] text-muted-foreground"
                >
                  {setting}
                </span>
              ))}
            </span>
          ),
          icon: fit ? <FitRing fit={fit}>{icon}</FitRing> : icon,
        }
      })}
    />
  )
}

/** The language the text is written in: flag and short code on the pill, the list like the
    language pill of Bild. "Automatisch" only where the model can tell by itself (Qwen3-TTS). */
function LanguagePicker({
  value,
  onChange,
  auto,
}: {
  value: string
  onChange: (value: string) => void
  auto: boolean
}) {
  const languages = LANGUAGES.filter((l) => auto || l.code !== "auto")
  const current = languages.find((l) => l.name === value) ?? languages[0]!
  return (
    <PillSelect
      label="Sprache des Textes"
      side="top"
      start={<LanguageFlag code={current.code} />}
      value={current.name}
      onValueChange={onChange}
      options={languages.map((language) => ({
        value: language.name,
        label: language.name,
        selectedLabel:
          language.code === "auto" ? "Auto" : language.code.toUpperCase(),
        description:
          language.code === "auto"
            ? "Das Modell erkennt die Sprache selbst"
            : `Der Text ist auf ${language.name} geschrieben`,
        hoverText:
          language.code === "auto"
            ? "Das Modell erkennt selbst, in welcher Sprache der Text geschrieben ist – bei gemischten Texten lieber die Sprache fest wählen."
            : `Der Text ist auf ${language.name} geschrieben und wird genau so gesprochen – nicht übersetzt. Die Aussprache richtet sich nach dieser Sprache.`,
        icon: <LanguageFlag code={language.code} />,
      }))}
    />
  )
}

/** The switch left of "Sprechen lassen". */
function AutoPunctuation({
  on,
  onChange,
}: {
  on: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      title={
        on
          ? "Fehlende Satzzeichen werden vor dem Sprechen ergänzt – „Hallo, wie geht es dir?“"
          : "Der Text wird genau so gesprochen, wie er dasteht"
      }
      className="flex items-center gap-2 rounded-full border border-white/10 py-1.5 pr-1.5 pl-3 text-sm text-q-text-secondary hover:text-foreground"
    >
      Auto-Satzzeichen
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

/** Stimme: a speaking head on the left of the two voice rows – the description (two lines) and
    the presets as one sliding pill ("Eigene" first); below, the speaking style as another. A
    changed preset gets a green arrow (keep the text for this preset) and a red undo (back to
    its original text). */
function VoiceBlock({
  preset,
  voice,
  saved,
  backSteps,
  onVoice,
  onPreset,
  onKeep,
  onBack,
  style,
  onStyle,
}: {
  preset: string
  voice: string
  /** what is saved for this slot ("Aktualisieren" saves the field into it) */
  saved: string
  /** how many times "Zurück" can go back from here */
  backSteps: number
  onVoice: (value: string) => void
  onPreset: (name: string) => void
  onKeep: () => void
  onBack: () => void
  style: string
  onStyle: (style: string) => void
}) {
  const changed = voice !== saved
  const slot = preset === OWN ? "Eigene Stimme" : `„${preset}“`
  return (
    // the speaking head stands beside the two voice rows (description and preset); the
    // speaking style is a setting of its own below, starting on the same line as they do
    // the head column is as wide as "Sprechstil:" – the head fills it, as tall as both rows
    // the preset bar sits close under the field, the speaking style a bit further away
    <div className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1">
      <span
        aria-hidden
        title="Stimme"
        className="relative row-span-2 text-primary"
      >
        <Speech className="absolute inset-0 size-full" strokeWidth={1.25} />
      </span>
      {/* above the preset bar: the bar is a drawer pulled out from under the field */}
      <div className="relative z-10">
        <textarea
          value={voice}
          rows={2}
          onChange={(event) => onVoice(event.target.value.slice(0, 600))}
          aria-label="Stimme"
          placeholder={
            preset === OWN
              ? "Deine eigene Stimme in Worten: Alter, Geschlecht, Klangfarbe, Stimmung …"
              : "Wie klingt die Stimme? Alter, Geschlecht, Klangfarbe, Stimmung …"
          }
          className="block [field-sizing:content] min-h-[calc(2lh+1rem)] w-full resize-none rounded-xl border border-white/10 bg-[#1b1b1b] px-3 py-2 pr-20 text-sm text-foreground shadow-[0_6px_10px_-6px_rgba(0,0,0,0.8)] outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
        />
        <span className="absolute top-1.5 right-1.5 flex gap-1.5">
          {backSteps > 0 ? (
            // red: throw the draft away, or one saved version back (up to three)
            <button
              type="button"
              onClick={onBack}
              title={
                changed
                  ? "Zurück zur gespeicherten Fassung"
                  : `Zurück zur vorigen Fassung (noch ${backSteps}×)`
              }
              aria-label="Zurück"
              className="flex size-7 items-center justify-center rounded-full bg-red-500/15 text-red-300 hover:bg-red-500/30"
            >
              <Undo2 className="size-4" />
            </button>
          ) : null}
          {changed ? (
            // green: save this text for the slot
            <button
              type="button"
              onClick={onKeep}
              title={`${slot} mit diesem Text aktualisieren`}
              aria-label={`${slot} mit diesem Text aktualisieren`}
              className="flex size-7 items-center justify-center rounded-full bg-primary/15 text-primary hover:bg-primary/25"
            >
              <RefreshCw className="size-4" />
            </button>
          ) : null}
        </span>
      </div>
      <ToolPills
        thin
        // tucked under the field's rounded lower edge (and the row gap): a drawer whose
        // top lies hidden under it, only its rounded front showing
        className="-mt-4 rounded-t-none rounded-b-xl border-t-0 border-white/10 bg-black/40 pt-[calc(1rem+2px)]"
        entries={[{ key: OWN, name: OWN, short: OWN }, ...VOICE_PRESETS].map(
          (entry) => ({
            key: entry.name,
            active: preset === entry.name,
            label: entry.short,
            onClick: () => onPreset(entry.name),
          })
        )}
      />
      <span className="mt-1.5 self-center text-right text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Sprechstil:
      </span>
      <ToolPills
        dense
        thin
        className="mt-1.5 border-white/10 bg-black/40"
        entries={STYLES.map((name) => ({
          key: name,
          active: style === name,
          label: name,
          // the chosen style again: back to none
          onClick: () => onStyle(style === name ? "" : name),
        }))}
      />
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </span>
      {children}
    </div>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  shown,
  left,
  right,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  shown: string
  left: string
  right: string
  onChange: (value: number) => void
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between text-xs">
        <span className="font-medium tracking-wide text-muted-foreground uppercase">
          {label}
        </span>
        <span className="text-foreground tabular-nums">{shown}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="accent-[var(--primary)]"
      />
      <span className="flex justify-between text-[11px] text-q-text-tertiary">
        <span>{left}</span>
        <span>{right}</span>
      </span>
    </label>
  )
}

/** A round button in a row (voice archive), like those of a recording. */
const ROW_BUTTON =
  "flex size-8 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/10 hover:text-foreground"

/** A button in the sample's row: Ton oder Video hochladen, Selbst aufnehmen, Stimme aus Archiv. */
const SAMPLE_BUTTON =
  "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors disabled:opacity-50"

/** Stimme klonen: the sample – a file (sound or video), a recording made right here or a voice
    from the archive. Until there is one, the box says in grey what makes a good sample; then
    (Qwen3-TTS) what is said in it, written down by Qwen3-ASR in green to check and correct. */
function SampleField({
  sample,
  sampleText,
  upload,
  onSample,
  onSampleText,
  onError,
  withText,
  voices,
  onSave,
  onUse,
  onRemove,
}: {
  sample: { url: string; name: string } | null
  sampleText: string
  upload: (file: File) => Promise<AssetLibraryItem>
  onSample: (sample: { url: string; name: string } | null) => void
  onSampleText: (text: string) => void
  onError: (message: string | null) => void
  /** Qwen3-TTS clones best with what is said in the sample; Chatterbox doesn't need it */
  withText: boolean
  /** the voice archive: the samples kept under a name */
  voices: Voice[]
  onSave: (name: string) => void
  onUse: (voice: Voice) => void
  onRemove: (id: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  // "Stimme aus Archiv": the kept voices take the place of the sample
  const [archive, setArchive] = useState(false)
  const [name, setName] = useState("")
  const recorder = useRef<MediaRecorder | null>(null)
  const [busy, setBusy] = useState(false)
  const [recording, setRecording] = useState(false)
  // the sample whose words are being written down, and the bridge's job for it
  const [hearing, setHearing] = useState<string | null>(null)
  const hearingJob = useRef<string | null>(null)
  const kept = sample
    ? voices.find((voice) => voice.vorlage_url === sample.url)
    : undefined

  const stopHearing = () => {
    if (hearingJob.current)
      void cancelVocals(hearingJob.current).catch(() => undefined)
    hearingJob.current = null
    setHearing(null)
  }

  // Qwen3-ASR in the bridge's queue, nothing saved: the text goes straight into the field
  const recognize = (url: string) => {
    stopHearing()
    setHearing(url)
    onSampleText("")
    startTranscript({ url, modell: "qwen", zeitstempel: false, probe: true })
      .then(async (answer) => {
        const id = (answer as { id: string }).id
        hearingJob.current = id
        for (;;) {
          await new Promise((done) => window.setTimeout(done, 1000))
          // removed or replaced meanwhile: its text is no longer wanted
          if (hearingJob.current !== id) return
          const answer = await loadVocalsStatus(id)
          // asking failed (the bridge restarted, the job unknown to it): it says why
          if (isStatusFault(answer)) throw new Error(answer.fehler)
          const job = answer as {
            status: string
            ergebnis?: { text?: string }
            fehler?: string
          }
          if (job.status === "completed") {
            onSampleText((job.ergebnis?.text ?? "").slice(0, 1000))
            return
          }
          if (job.status === "failed" || job.status === "canceled")
            throw new Error(
              job.fehler ?? "Der Text der Probe ließ sich nicht erkennen."
            )
        }
      })
      .catch((caught: unknown) =>
        onError(
          `Text der Probe: ${caught instanceof Error ? caught.message : String(caught)}`
        )
      )
      .finally(() => {
        hearingJob.current = null
        setHearing((current) => (current === url ? null : current))
      })
  }

  const choose = (next: { url: string; name: string }) => {
    onSample(next)
    if (withText) recognize(next.url)
  }

  const take = (file: File) => {
    setBusy(true)
    onError(null)
    upload(file)
      .then((item) => choose({ url: item.src, name: file.name }))
      .catch((caught: unknown) =>
        onError(caught instanceof Error ? caught.message : String(caught))
      )
      .finally(() => setBusy(false))
  }

  const record = async () => {
    if (recording) {
      recorder.current?.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const chunks: Blob[] = []
      const rec = new MediaRecorder(stream, { mimeType: "audio/webm" })
      rec.ondataavailable = (event) => chunks.push(event.data)
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        setRecording(false)
        take(
          new File(
            chunks,
            `Aufnahme ${new Date().toLocaleTimeString("de-DE")}.webm`,
            {
              type: "audio/webm",
            }
          )
        )
      }
      recorder.current = rec
      rec.start()
      setRecording(true)
    } catch {
      onError("Das Mikrofon ist nicht freigegeben.")
    }
  }

  const drop = useDropTarget(
    (files) => {
      const file = files.find((f) => /^(audio|video)\//.test(f.type))
      if (file) take(file)
      else onError("Bitte eine Ton- oder Videodatei als Stimmprobe nehmen.")
    },
    // a recording or clip dragged out of the studio itself: its address is enough
    (urls) => {
      const url = urls.find((u) =>
        /\.(mp4|webm|mov|wav|mp3|m4a|ogg|flac|aac|opus)(\?|$)/i.test(u)
      )
      if (url)
        choose({
          url,
          name: decodeURIComponent(url.split("?")[0]!.split("/").pop()!),
        })
    }
  )

  // "Stimme aus Archiv" in the sample's row; once open, "schließen" in the archive's header
  const toggle = (
    <button
      type="button"
      aria-pressed={archive}
      onClick={() => setArchive((open) => !open)}
      className={cn(
        SAMPLE_BUTTON,
        archive
          ? "border-red-400/60 bg-red-500/10 text-red-300 hover:bg-red-500 hover:text-black"
          : "border-white/15 text-foreground hover:bg-white/5"
      )}
    >
      {archive ? <X className="size-4" /> : <FolderClosed className="size-4" />}
      {archive ? "Stimmarchiv schließen" : "Stimme aus Archiv"}
      {!archive && voices.length ? (
        <span className="text-xs text-q-text-tertiary">{voices.length}</span>
      ) : null}
    </button>
  )

  return (
    <>
      {/* a sound or video can be dropped anywhere on it; while one is dragged anywhere in the
          window it already says so */}
      <div
        {...drop.handlers}
        className={cn(
          "relative flex flex-col gap-2 rounded-xl border border-dashed border-white/15 p-3 transition-transform duration-200",
          drop.armed && !archive && "scale-[1.01]",
          archive && "invisible"
        )}
      >
        {(drop.over || drop.armed) && !archive ? (
          <DropGlow
            over={drop.over}
            radius={12}
            label="Stimmprobe hier ablegen"
          />
        ) : null}
        {/* the name of the field on the left, the ways to a sample right beside it */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 shrink-0 text-sm font-semibold text-foreground">
            Stimmprobe
          </span>
          {sample ? (
            <>
              <audio
                src={sample.url}
                controls
                onPlay={pauseOthers}
                className="h-9 min-w-56 flex-1"
              />
              <button
                type="button"
                onClick={() => {
                  stopHearing()
                  onSample(null)
                  onSampleText("")
                }}
                title="Stimmprobe entfernen"
                aria-label="Stimmprobe entfernen"
                className={ROW_BUTTON}
              >
                <X className="size-4" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || recording}
                onClick={() => input.current?.click()}
                className={cn(
                  SAMPLE_BUTTON,
                  "border-white/15 text-foreground hover:bg-white/5"
                )}
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Upload className="size-4" />
                )}
                Ton oder Video hochladen
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void record()}
                className={cn(
                  SAMPLE_BUTTON,
                  recording
                    ? "border-red-400/60 bg-red-500/15 text-red-200"
                    : "border-white/15 text-foreground hover:bg-white/5"
                )}
              >
                {recording ? (
                  <Square className="size-3.5 fill-current" />
                ) : (
                  <Mic className="size-4" />
                )}
                {recording ? "Aufnahme beenden" : "Selbst aufnehmen"}
              </button>
            </>
          )}
          {toggle}
          <input
            ref={input}
            type="file"
            hidden
            accept="audio/*,video/mp4,video/webm,video/quicktime"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) take(file)
              event.target.value = ""
            }}
          />
        </div>
        {sample ? (
          // one line that grows upward when its text needs more: the whole window rises
          <div className="flex items-end gap-2">
            {withText ? (
              <div className="relative min-w-0 flex-1">
                <textarea
                  rows={1}
                  value={sampleText}
                  readOnly={!!hearing}
                  onChange={(event) =>
                    onSampleText(event.target.value.slice(0, 1000))
                  }
                  aria-label="Was in der Probe gesagt wird"
                  placeholder={
                    hearing
                      ? "Wird erkannt …"
                      : "Was in der Probe gesagt wird (freiwillig – damit klingt die Stimme am ähnlichsten)"
                  }
                  className="block [field-sizing:content] min-h-[calc(1lh+1rem)] w-full resize-none rounded-lg border border-white/10 bg-black/20 px-3 py-2 pr-10 text-sm text-primary outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
                />
                {hearing ? (
                  <Loader2 className="absolute right-3 bottom-2.5 size-4 animate-spin text-q-text-tertiary" />
                ) : sampleText.trim() ? null : (
                  <button
                    type="button"
                    onClick={() => recognize(sample.url)}
                    title="Text der Probe erkennen (Qwen3-ASR)"
                    aria-label="Text der Probe erkennen"
                    className="absolute right-1 bottom-1 flex size-7 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/10 hover:text-primary"
                  >
                    <ScrollText className="size-4" />
                  </button>
                )}
              </div>
            ) : (
              <p className="min-w-0 flex-1 self-center text-xs text-q-text-tertiary">
                Chatterbox braucht den Text der Probe nicht – der Klang der
                Stimme genügt.
              </p>
            )}
            {kept ? (
              <span className="flex h-[34px] shrink-0 items-center gap-1.5 text-xs text-q-text-tertiary">
                <FolderClosed className="size-3.5" />
                Im Stimmarchiv als „{kept.name}“
              </span>
            ) : (
              <form
                className="flex shrink-0 gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (!name.trim()) return
                  onSave(name.trim())
                  setName("")
                }}
              >
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value.slice(0, 40))}
                  placeholder="Name der Stimme"
                  aria-label="Name der Stimme"
                  className="w-40 rounded-full border border-white/10 bg-black/20 px-3 py-1.5 text-sm text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
                />
                <button
                  type="submit"
                  disabled={!name.trim()}
                  className="flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-black hover:brightness-110 disabled:opacity-40"
                >
                  <Save className="size-4" />
                  Im Archiv speichern
                </button>
              </form>
            )}
          </div>
        ) : (
          // the grey writing in the box until there is a sample – where its text will stand
          <p className="rounded-lg border border-white/5 bg-black/20 px-3 py-2 text-sm text-q-text-tertiary select-none">
            Hierher ziehen, hochladen, aufnehmen oder aus dem Archiv nehmen:
            5–30 Sekunden klare Sprache ohne Musik. Nur Stimmen klonen, deren
            Sprecher einverstanden sind.
          </p>
        )}
      </div>
      {archive ? (
        // the archive grows upward over the text field, for room to work; closing it shows
        // the text field again as it was
        <div className="absolute inset-0 z-30 flex animate-[q-rise_320ms_cubic-bezier(0.2,0.7,0.2,1)] gap-3 rounded-xl border border-primary/30 bg-[#1c1c1e] p-3 shadow-[0_-10px_30px_-12px_rgba(0,0,0,0.8)] motion-reduce:animate-none">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Stimmarchiv
              </span>
              {toggle}
            </div>
            <div className="min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto">
              {voices.length ? (
                <div className="flex flex-col gap-1">
                  {voices.map((voice) => (
                    <div
                      key={voice.id}
                      className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 py-1 pr-1 pl-1"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          stopHearing()
                          onUse(voice)
                          setArchive(false)
                        }}
                        title="Diese Stimme als Stimmprobe nehmen"
                        className="flex max-w-48 min-w-0 shrink items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-medium text-foreground hover:bg-white/5"
                      >
                        <UserRoundPen className="size-3.5 shrink-0 text-primary" />
                        <span className="truncate">{voice.name}</span>
                      </button>
                      <audio
                        src={voice.vorlage_url}
                        controls
                        controlsList="nodownload noplaybackrate"
                        // only the header: the length shows at once, without playing first
                        preload="metadata"
                        onPlay={pauseOthers}
                        className="h-9 min-w-56 flex-1"
                      />
                      <span className="flex shrink-0 items-center">
                        <button
                          type="button"
                          onClick={() =>
                            voice.vorlage_url &&
                            void showResultInFolder(voice.vorlage_url).catch(
                              () => undefined
                            )
                          }
                          title="Im Ordner zeigen"
                          aria-label={`${voice.name}: im Ordner zeigen`}
                          className={ROW_BUTTON}
                        >
                          <FolderOpen className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            voice.vorlage_url &&
                            void downloadMedia(
                              voice.vorlage_url,
                              `Stimmprobe ${voice.name}${voice.vorlage_url.match(/\.\w+$/)?.[0] ?? ""}`
                            )
                          }
                          title="Stimmprobe herunterladen"
                          aria-label={`${voice.name}: Stimmprobe herunterladen`}
                          className={ROW_BUTTON}
                        >
                          <Download className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemove(voice.id)}
                          aria-label={`${voice.name} aus dem Stimmarchiv löschen`}
                          title="Aus dem Stimmarchiv löschen"
                          className={cn(
                            ROW_BUTTON,
                            "text-red-400 hover:bg-red-500 hover:text-black"
                          )}
                        >
                          <Trash2 className="size-[21px]" />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-q-text-tertiary">
                  Noch leer – eine Stimmprobe hinzufügen, rechts benennen und
                  speichern.
                </p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

/** Chatterbox under "Sprache erzeugen": its built-in voice – and the way to speak with one's
    own, which is "Stimme klonen" (samples, archive and the Chatterbox dials all there). */
function ChatterboxVoice({ onClone }: { onClone: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-white/10 bg-black/25 px-3 py-2.5">
      <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Stimme
      </span>
      <span className="flex items-center gap-1.5 rounded-full border border-primary/60 bg-primary/10 px-3 py-1.5 text-sm text-primary">
        <AudioLines className="size-3.5" />
        Chatterbox-Stimme
      </span>
      <span className="text-xs text-q-text-tertiary">
        die eingebaute Stimme
      </span>
      <button
        type="button"
        onClick={onClone}
        title="Zu „Stimme klonen“: eine Stimmprobe hinzufügen oder eine aus dem Stimmarchiv nehmen"
        className="ml-auto flex items-center gap-1.5 rounded-full border border-dashed border-white/20 px-3 py-1.5 text-sm text-q-text-secondary transition-colors hover:border-primary/60 hover:text-primary"
      >
        <UserRoundPen className="size-3.5" />
        Mit eigener Stimme sprechen lassen
      </button>
    </div>
  )
}

function MyVoices({
  voices,
  canSave,
  onSave,
  onUse,
  onRemove,
}: {
  voices: Voice[]
  canSave: boolean
  onSave: (name: string) => void
  onUse: (voice: Voice) => void
  onRemove: (id: string) => void
}) {
  const [name, setName] = useState("")
  return (
    <Field label="Meine Stimmen">
      {voices.length ? (
        <div className="flex flex-wrap gap-1.5">
          {voices.map((voice) => (
            <span
              key={voice.id}
              className="group flex items-center rounded-full border border-white/10 text-xs"
            >
              <button
                type="button"
                onClick={() => onUse(voice)}
                title={
                  voice.modus === "klonen"
                    ? "Geklonte Stimme – mit Qwen3-TTS oder Chatterbox"
                    : `Beschriebene Stimme (Qwen3-TTS): ${voice.stimme ?? ""}`
                }
                className="flex items-center gap-1 py-1 pr-1 pl-2.5 text-q-text-secondary hover:text-foreground"
              >
                {voice.modus === "klonen" ? (
                  <UserRoundPen className="size-3" />
                ) : (
                  <AudioLines className="size-3" />
                )}
                {voice.name}
              </button>
              <button
                type="button"
                onClick={() => onRemove(voice.id)}
                aria-label={`${voice.name} entfernen`}
                className="mr-1 rounded-full p-0.5 text-q-text-tertiary hover:text-red-300"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <span className="text-xs text-q-text-tertiary">
          Letzte Stimme als Preset speichern.
        </span>
      )}
      <div className="flex gap-1.5">
        <input
          value={name}
          onChange={(event) => setName(event.target.value.slice(0, 40))}
          placeholder="Name eingeben"
          className="min-w-0 flex-1 rounded-full border border-white/10 bg-black/20 px-3 py-1.5 text-xs text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
        />
        <button
          type="button"
          disabled={!canSave || !name.trim()}
          onClick={() => {
            onSave(name.trim())
            setName("")
          }}
          className="flex items-center gap-1 rounded-full border border-white/15 px-3 py-1.5 text-xs text-foreground hover:bg-white/5 disabled:opacity-40"
        >
          <Save className="size-3.5" />
          Als Preset speichern
        </button>
      </div>
    </Field>
  )
}

/** A job being spoken or waiting: the seconds bold on the left, the ring on the right (an X
    to stop it while hovering), and a light green glow filling the card from left to right. */
function PendingRecording({
  job,
  progress,
  onStop,
}: {
  job: Job
  progress: number
  onStop: () => void
}) {
  const waiting = job.status !== "in_progress"
  return (
    <div className="group relative flex h-24 items-center gap-5 overflow-hidden rounded-2xl border border-white/10 bg-white/5 px-5">
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-primary/[0.06] to-primary/20 transition-[width] duration-1000 ease-linear"
        style={{ width: `${Math.round(progress * 100)}%` }}
      />
      <span className="studio-engraved relative w-24 shrink-0 text-3xl font-black tabular-nums">
        {waiting ? (
          <span className="flex flex-col leading-none">
            <span className="text-3xl">{job.platz ?? "…"}</span>
            <span className="mt-1 text-[11px] font-extrabold tracking-[0.16em] uppercase">
              Platz
            </span>
          </span>
        ) : (
          seconds(job.sekunden ?? 0)
        )}
      </span>
      <span className="studio-engraved relative flex min-w-0 flex-1 flex-col">
        <span className="text-[11px] font-extrabold tracking-[0.16em] text-primary/70 uppercase">
          {waiting ? "Wartet in der Warteschlange" : "Wird gesprochen"}
        </span>
        <span className="truncate text-lg font-black">
          {waiting
            ? "kommt dran, wenn die Grafikkarte frei ist"
            : (job.schritt ?? "startet …")}
        </span>
      </span>
      {/* the ring; while hovering an X in its place that stops the job */}
      <button
        type="button"
        onClick={onStop}
        title={
          waiting
            ? "Aus der Warteschlange nehmen"
            : "Abbrechen – nichts davon wird gespeichert"
        }
        aria-label={
          waiting ? "Aus der Warteschlange nehmen" : "Aufnahme abbrechen"
        }
        className="relative flex size-11 shrink-0 items-center justify-center rounded-full text-primary/70 transition-colors hover:bg-red-500 hover:text-black focus-visible:bg-red-500 focus-visible:text-black"
      >
        <Loader2
          className={cn(
            "size-8 group-hover:hidden",
            waiting ? "opacity-40" : "animate-spin"
          )}
          strokeWidth={3}
        />
        <X className="hidden size-6 group-hover:block" strokeWidth={3} />
      </button>
    </div>
  )
}

/** "Qwen3-TTS-12Hz-1.7B-VoiceDesign" → "Qwen3-TTS VoiceDesign", Chatterbox with its version. */
function speakerName(recording: Recording) {
  const name = recording.modellname ?? ""
  if (name.startsWith("Qwen3-TTS"))
    return `Qwen3-TTS ${name.endsWith("Base") ? "Base" : "VoiceDesign"}`
  if (name.startsWith("Chatterbox")) return name.replace(" Multilingual", "")
  return recording.modell === "chatterbox" ? "Chatterbox" : "Qwen3-TTS"
}

/** Only one recording plays at a time: starting one pauses the others. */
function pauseOthers(event: SyntheticEvent<HTMLAudioElement>) {
  document.querySelectorAll("audio").forEach((audio) => {
    if (audio !== event.currentTarget) audio.pause()
  })
}

/** Below a recording whose "i" was clicked: everything it was made with. */
function RecordingDetails({
  recording,
  onClose,
}: {
  recording: Recording
  onClose: () => void
}) {
  const rows: [string, string | undefined][] = [
    ["Modell", recording.modellname ?? speakerName(recording)],
    [
      "Werkzeug",
      recording.modus === "klonen" ? "Stimme klonen" : "Sprache erzeugen",
    ],
    ["Sprache", recording.sprache],
    [
      "Stimme",
      recording.modus === "klonen"
        ? "aus einer Stimmprobe"
        : recording.modell === "chatterbox"
          ? "eingebaute Stimme"
          : recording.stimme,
    ],
    [
      "Sprechstil",
      recording.stil?.replace(/^Sprechstil:\s*|\.$/g, "") || undefined,
    ],
    [
      "Tempo",
      `${recording.tempo.toLocaleString("de-DE", { maximumFractionDigits: 2 })}×`,
    ],
    ["Helligkeit", `${recording.hoehe > 0 ? "+" : ""}${recording.hoehe} dB`],
    [
      "Lebendigkeit",
      recording.variation.toLocaleString("de-DE", { maximumFractionDigits: 2 }),
    ],
    ...(recording.modell === "chatterbox"
      ? ([
          [
            "Gefühl",
            recording.gefuehl?.toLocaleString("de-DE", {
              maximumFractionDigits: 2,
            }),
          ],
          [
            "Sprechfluss",
            recording.ruhe?.toLocaleString("de-DE", {
              maximumFractionDigits: 2,
            }),
          ],
        ] as [string, string | undefined][])
      : []),
    [
      "Länge",
      `${seconds(recording.sekunden)}${recording.rechenzeit ? ` · gerechnet in ${seconds(recording.rechenzeit)}` : ""}`,
    ],
    ["Datei", `${recording.ordner}/${recording.name}`],
  ]
  // a click into the settings closes them too – unless one marked text to copy
  const closeOnClick = () => {
    if (!window.getSelection()?.toString()) onClose()
  }
  return (
    // the settings are a field of their own; "Schließen" is a dark drawer pushed out from
    // under its right edge (the grey of the speaking-style bar) – both one piece, like the
    // voice presets under their field
    // it fills the list down to the window below – a big target to close it again
    <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:gap-0">
      <div
        onClick={closeOnClick}
        className="relative z-10 grid min-w-0 flex-1 cursor-pointer content-start gap-x-6 gap-y-2 rounded-2xl border border-white/10 bg-[color-mix(in_srgb,var(--background),white_3%)] p-4 text-sm sm:grid-cols-[max-content_1fr] sm:shadow-[6px_0_12px_-6px_rgba(0,0,0,0.8)]"
      >
        {rows
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <Fragment key={label}>
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {label}
              </span>
              <span className="min-w-0 break-words text-foreground">
                {value}
              </span>
            </Fragment>
          ))}
      </div>
      {/* right under the player and buttons – where the pointer is after the click on "i";
          its left end lies hidden under the field's rounded edge */}
      <button
        type="button"
        onClick={onClose}
        title="Einstellungen schließen"
        className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#141414] py-3 text-sm text-q-text-tertiary hover:bg-[#1a1a1a] hover:text-q-text-secondary sm:-ml-4 sm:w-[33.5rem] sm:rounded-l-none sm:border-l-0 sm:pl-4"
      >
        <X className="size-5" />
        Schließen
      </button>
    </div>
  )
}

function RecordingRow({
  recording,
  open,
  picking,
  picked,
  onPick,
  onInfo,
  onReuse,
  onRemove,
}: {
  recording: Recording
  /** its settings are shown below it */
  open: boolean
  /** "Mehrere auswählen" is on: a click picks it, a tick stands in for its buttons */
  picking: boolean
  picked: boolean
  onPick: () => void
  onInfo: () => void
  onReuse: () => void
  onRemove: () => void
}) {
  const button =
    "flex size-8 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/10 hover:text-foreground"
  return (
    <div
      // while picking the whole row picks it (the player still plays)
      onClick={
        picking
          ? (event) => {
              if (!(event.target as HTMLElement).closest("audio")) onPick()
            }
          : undefined
      }
      aria-pressed={picking ? picked : undefined}
      className={cn(
        "flex shrink-0 flex-col gap-2 rounded-2xl border bg-white/[0.02] p-3 sm:flex-row sm:items-center",
        picking && "cursor-pointer select-none",
        picked
          ? "border-primary/70 bg-primary/[0.06]"
          : open
            ? "border-primary/40"
            : "border-white/10"
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p
          className="line-clamp-2 text-sm text-foreground"
          title={recording.text}
        >
          {recording.text}
        </p>
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-q-text-tertiary">
          {/* which model spoke, with its version – so takes can be compared */}
          <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-1.5 py-px text-[10px] font-medium text-primary/90">
            {speakerName(recording)}
          </span>
          <span className="truncate">
            {recording.modus === "klonen"
              ? "geklonte Stimme"
              : recording.modell === "chatterbox"
                ? "eingebaute Stimme"
                : (recording.stimme ?? "Gestaltete Stimme")}
            {" · "}
            {recording.sprache} · {seconds(recording.sekunden)}
            {recording.tempo !== 1
              ? ` · Tempo ${recording.tempo.toLocaleString("de-DE")}×`
              : ""}
          </span>
        </p>
      </div>
      {/* no "⋮" menu (download and speed): download is a button of its own, the "i" shows
          how it was made */}
      <audio
        src={recording.url}
        controls
        controlsList="nodownload noplaybackrate"
        // only the header: the length shows at once, without playing first
        preload="metadata"
        onPlay={pauseOthers}
        className="h-9 w-full sm:w-80"
      />
      {picking ? (
        <div className="flex items-center sm:w-48 sm:justify-end sm:pr-1">
          <SelectMark on={picked} />
        </div>
      ) : (
        <div className="flex items-center sm:w-48 sm:justify-end">
          <button
            type="button"
            onClick={onInfo}
            aria-pressed={open}
            title={open ? "Einstellungen schließen" : "Wie wurde das gemacht?"}
            aria-label="Einstellungen dieser Aufnahme"
            className={cn(
              button,
              open && "bg-primary/15 text-primary hover:bg-primary/25"
            )}
          >
            <Info className="size-4" />
          </button>
          <button
            type="button"
            onClick={onReuse}
            title="Text und Einstellungen übernehmen"
            aria-label="Text und Einstellungen übernehmen"
            className={button}
          >
            <ClipboardCopy className="size-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              void vocalsAction(recording.id, "zeigen").catch(() => undefined)
            }
            title="Im Ordner zeigen"
            aria-label="Im Ordner zeigen"
            className={button}
          >
            <FolderOpen className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => void downloadMedia(recording.url, recording.name)}
            title="Herunterladen"
            aria-label="Herunterladen"
            className={button}
          >
            <Download className="size-4" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            title="Löschen (in den Papierkorb)"
            aria-label="Löschen"
            // a red bin, on hover a red button with a black bin – like in Bild and Video
            className={cn(
              button,
              "text-red-400 hover:bg-red-500 hover:text-black"
            )}
          >
            {/* a bit bigger than the other icons: when much is made, much gets deleted */}
            <Trash2 className="size-[21px]" />
          </button>
        </div>
      )}
    </div>
  )
}
