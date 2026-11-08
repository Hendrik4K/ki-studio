"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  Captions,
  Check,
  ChevronDown,
  ClipboardCopy,
  FileText,
  FolderOpen,
  Loader2,
  Mic,
  ScrollText,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react"

import {
  listTranscripts,
  startTranscript,
  transcriptAction,
} from "@/generation/actions"
import type { ModelEntry } from "@/generation/catalog"
import { downloadMedia } from "@/lib/studio/download-media"
import type { AssetLibraryItem } from "@/lib/studio/uploads"
import { nominalGb, useSystem } from "@/lib/studio/use-system"
import { stopVocals, useVocalsJob, watchVocals } from "@/lib/studio/vocals-job"
import { cn } from "@/lib/utils"

import { DropGlow } from "./drop-glow"
import { FadeScroll } from "./fade-scroll"
import { LanguageFlag } from "./language-flags"
import {
  FitRing,
  modelFit,
  ModelsFolderRow,
  PillSelect,
} from "./studio-prompt-box"
import { useDropTarget } from "./tool-stage"

/**
 * Vocals → Audio zu Text: a recording (sound or video, uploaded or spoken right here) becomes
 * written text – Qwen3-ASR 1.7B (most accurate; word times from the Qwen3-ForcedAligner) or Whisper
 * large-v3-turbo (fast). The texts are listed above the window like the recordings of the other
 * tools; each one as .txt and, with times, as .srt subtitles under Ergebnisse/KI-Vocals/Texte.
 */

type Engine = "qwen" | "whisper"

type Transcript = {
  id: string
  text: string
  abschnitte: { start: number; ende: number; text: string }[]
  sprache: string
  modell: Engine
  modellname?: string
  quelle: string
  sekunden?: number
  rechenzeit?: number
  txt_url: string
  srt_url: string | null
  name: string
  ordner: string
}

const TEXT_MODELS: {
  engine: Engine
  name: string
  released: string
  params: string
  vramGb: number
  strengths: string
  settings: string[]
}[] = [
  {
    engine: "qwen",
    name: "Qwen3-ASR 1,7B",
    released: "Jan. 2026",
    params: "1,7 Mrd.",
    vramGb: 7,
    strengths:
      "Die genaueste Erkennung: Satzzeichen, Groß- und Kleinschreibung, 30 Sprachen, auch Deutsch. Zeitstempel pro Wort über den Qwen3-ForcedAligner – daraus werden Untertitel.",
    settings: ["Sprache", "Zeitstempel"],
  },
  {
    engine: "whisper",
    name: "Whisper large-v3-turbo",
    released: "Okt. 2024",
    params: "0,8 Mrd.",
    vramGb: 3,
    strengths:
      "Schnell und bewährt, fast 100 Sprachen; Zeitstempel je Satzabschnitt für Untertitel.",
    settings: ["Sprache", "Zeitstempel"],
  },
]

const LANGUAGES: { name: string; code: string }[] = [
  { name: "Automatisch", code: "auto" },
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
]

/** The list reaches this far under the window, fading away behind it (as in the other tools). */
const UNDER_WINDOW = 24

function clock(value: number) {
  const s = Math.round(value)
  return s < 60
    ? `${s} s`
    : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} min`
}

/** 0:07,4 or 1:02:07,4 – the time of a subtitle line, to the tenth (short lines differ there) */
function stamp(value: number) {
  const tenths = Math.round(value * 10)
  const s = Math.floor(tenths / 10)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rest = `${String(s % 60).padStart(2, "0")},${tenths % 10}`
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`
}

/** "2026-11-05_18-52-53" → "05.11. 18:52" */
function when(id: string) {
  const [day, time] = id.split("_")
  const [, month, date] = (day ?? "").split("-")
  return `${date}.${month}. ${(time ?? "").slice(0, 5).replace("-", ":")}`
}

export function SpeechToText({
  upload,
}: {
  upload: (file: File) => Promise<AssetLibraryItem>
}) {
  // several recordings at once: each becomes its own job, the bridge does them in turn
  const [sources, setSources] = useState<Source[]>([])
  const [engine, setEngine] = useState<Engine>("qwen")
  const [language, setLanguage] = useState("Automatisch")
  const [times, setTimes] = useState(true)
  const [texts, setTexts] = useState<Transcript[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const jobs = useVocalsJob((state) => state.jobs).filter(
    (job) => job.art === "text"
  )
  const progress = useVocalsJob((state) => state.progress)

  const refresh = useCallback(async () => {
    try {
      const answer = (await listTranscripts()) as { texte?: Transcript[] }
      setTexts(answer.texte ?? [])
    } catch {
      // bridge not running: nothing to show
    }
  }, [])
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(timer)
  }, [refresh])
  // a finished text comes into the list, a failed one says why
  useEffect(
    () =>
      useVocalsJob.subscribe((state, before) => {
        const ended = state.ended
        if (!ended || ended.count === before.ended?.count) return
        if (ended.job.art !== "text") return
        if (ended.job.status === "completed") {
          void refresh().then(() => setOpenId(null))
        }
        if (ended.job.status === "failed")
          setError(ended.job.fehler ?? "Der Text ist nicht gelungen.")
      }),
    [refresh]
  )

  const start = () => {
    if (!sources.length) return
    setError(null)
    // they leave the field: started ones show above as waiting or running
    setSources([])
    for (const source of sources)
      startTranscript({
        url: source.url,
        name: source.name,
        modell: engine,
        sprache: language,
        zeitstempel: times,
      })
        .then((answer) =>
          watchVocals(
            (answer as { id: string }).id,
            `text-${engine}`,
            Math.round(source.seconds ?? 30),
            "text"
          )
        )
        .catch((caught: unknown) =>
          setError(caught instanceof Error ? caught.message : String(caught))
        )
  }

  const remove = (id: string) => {
    setTexts((all) => all.filter((t) => t.id !== id))
    void transcriptAction(id, "loeschen")
      .catch(() => undefined)
      .finally(() => void refresh())
  }

  return (
    <>
      <FadeScroll
        behind={UNDER_WINDOW}
        className="min-h-48 flex-1"
        style={{ marginBottom: -(16 + UNDER_WINDOW) }}
      >
        <div className="flex flex-1 flex-col gap-2">
          {jobs.map((job) => (
            <PendingText
              key={job.id}
              waiting={job.status !== "in_progress"}
              place={job.platz}
              step={job.schritt}
              seconds={job.sekunden}
              progress={progress[job.id] ?? 0}
              onStop={() => stopVocals(job.id)}
            />
          ))}
          {texts.length === 0 && jobs.length === 0 ? (
            <p className="text-sm text-q-text-tertiary">
              Noch keine – sie erscheinen hier und liegen als .txt (und .srt)
              unter Ergebnisse/KI-Vocals/Texte.
            </p>
          ) : null}
          {texts.map((text) => (
            <TranscriptRow
              key={text.id}
              text={text}
              open={openId === text.id}
              onOpen={() =>
                setOpenId((id) => (id === text.id ? null : text.id))
              }
              onRemove={() => remove(text.id)}
            />
          ))}
        </div>
      </FadeScroll>

      <div className="relative z-10 shrink-0 rounded-[26px] border border-white/10 bg-[#151515] p-1.5 shadow-[0_10px_40px_-12px_rgba(0,0,0,0.8)]">
        <div className="flex flex-col gap-4 rounded-[21px] bg-white/[0.05] p-4">
          <SourceField
            sources={sources}
            upload={upload}
            onSources={setSources}
            onError={setError}
          />
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
            <TextModelPicker engine={engine} onEngine={setEngine} />
            <TextLanguagePicker value={language} onChange={setLanguage} />
            {/* it changes what the recognition makes – so it sits right by the button */}
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={times}
                onClick={() => setTimes(!times)}
                title={
                  times
                    ? "Mit Zeitstempeln: dazu Untertitel als .srt"
                    : "Nur der Text – etwas schneller"
                }
                className={cn(
                  "flex h-9 items-center gap-2 rounded-full border px-3 text-sm",
                  times
                    ? "border-primary/50 text-foreground"
                    : "border-white/10 text-q-text-secondary hover:text-foreground"
                )}
              >
                <Captions className="size-4" />
                Zeitstempel
                <span
                  className={cn(
                    "relative h-4 w-7 rounded-full transition-colors",
                    times ? "bg-primary" : "bg-white/20"
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-0.5 size-3 rounded-full bg-black transition-[left]",
                      times ? "left-3.5" : "left-0.5"
                    )}
                  />
                </span>
              </button>
              <button
                type="button"
                disabled={!sources.length}
                onClick={start}
                className="flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-40"
              >
                <ScrollText className="size-4" />
                {sources.length > 1
                  ? `${sources.length} Texte erkennen`
                  : "Text erkennen"}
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
    </>
  )
}

type Source = { url: string; name: string; seconds?: number }

/** The recordings: dropped (several at once, also a folder), chosen or spoken right here; each
    can be listened to and taken out again. While a file is dragged anywhere in the window the
    field already shows "Hier ablegen". */
function SourceField({
  sources,
  upload,
  onSources,
  onError,
}: {
  sources: Source[]
  upload: (file: File) => Promise<AssetLibraryItem>
  onSources: (update: (sources: Source[]) => Source[]) => void
  onError: (message: string | null) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const [busy, setBusy] = useState(false)
  const [recording, setRecording] = useState(false)

  const takeOne = async (file: File) => {
    const item = await upload(file)
    onSources((all) => [...all, { url: item.src, name: file.name }])
    // its length, for the progress estimate and to show it
    const probe = document.createElement("audio")
    probe.preload = "metadata"
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration))
        onSources((all) =>
          all.map((s) =>
            s.url === item.src ? { ...s, seconds: probe.duration } : s
          )
        )
    }
    probe.src = item.src
  }

  const take = async (files: File[]) => {
    const usable = files.filter((file) => /^(audio|video)\//.test(file.type))
    onError(
      usable.length < files.length
        ? `${files.length - usable.length} ${files.length - usable.length === 1 ? "Datei ist" : "Dateien sind"} weder Ton noch Video und ${files.length - usable.length === 1 ? "wurde" : "wurden"} übersprungen.`
        : null
    )
    if (!usable.length) return
    setBusy(true)
    try {
      // one after another: the list keeps the order they were chosen in
      for (const file of usable) await takeOne(file)
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }
  const drop = useDropTarget(
    (files) => void take(files),
    // a clip or recording dragged out of the studio itself: its address is enough
    (urls) => {
      const media = urls.filter((url) =>
        /\.(mp4|webm|mov|mkv|wav|mp3|m4a|ogg|flac|aac|opus)(\?|$)/i.test(url)
      )
      if (!media.length)
        return onError("Bitte eine Ton- oder Videodatei hineinziehen.")
      onSources((all) => [
        ...all,
        ...media
          .filter((url) => !all.some((s) => s.url === url))
          .map((url) => ({
            url,
            name: decodeURIComponent(url.split("?")[0]!.split("/").pop()!),
          })),
      ])
    }
  )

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
        void take([
          new File(
            chunks,
            `Aufnahme ${new Date().toLocaleTimeString("de-DE")}.webm`,
            { type: "audio/webm" }
          ),
        ])
      }
      recorder.current = rec
      rec.start()
      setRecording(true)
    } catch {
      onError("Das Mikrofon ist nicht freigegeben.")
    }
  }

  const button =
    "flex items-center gap-2 rounded-full border border-white/10 px-3 py-1.5 text-sm text-q-text-secondary hover:border-white/25 hover:text-foreground disabled:opacity-40"

  return (
    <div
      {...drop.handlers}
      className={cn(
        "relative flex min-h-28 flex-col justify-center gap-3 rounded-2xl border border-dashed border-white/15 bg-black/25 px-4 py-3 transition-transform duration-200",
        drop.armed && "scale-[1.01]"
      )}
    >
      {drop.over || drop.armed ? (
        <DropGlow over={drop.over} radius={16} label="Aufnahmen hier ablegen" />
      ) : null}
      <input
        ref={input}
        type="file"
        multiple
        accept="audio/*,video/*"
        className="hidden"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          event.target.value = ""
          if (files.length) void take(files)
        }}
      />
      {sources.length ? (
        <ul className="flex flex-col gap-1.5">
          {sources.map((source) => (
            <li key={source.url} className="flex flex-wrap items-center gap-3">
              <FileText className="size-5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                {source.name}
                {source.seconds ? (
                  <span className="text-q-text-tertiary">
                    {" "}
                    · {clock(source.seconds)}
                  </span>
                ) : null}
              </span>
              <audio controls src={source.url} className="h-9 max-w-72" />
              <button
                type="button"
                onClick={() =>
                  onSources((all) => all.filter((s) => s.url !== source.url))
                }
                aria-label={`${source.name} entfernen`}
                title="Aufnahme entfernen"
                className="flex size-8 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/10 hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-q-text-secondary">
          Ton- oder Videodateien hierher ziehen – auch mehrere auf einmal – oder
          direkt einsprechen. Lange Aufnahmen werden in Stücken erkannt.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || recording}
          onClick={() => input.current?.click()}
          className={button}
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Upload className="size-4" />
          )}
          {sources.length ? "Weitere Dateien" : "Dateien wählen"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void record()}
          className={cn(
            button,
            recording && "border-red-400/70 text-red-200 hover:text-red-100"
          )}
        >
          {recording ? (
            <Square className="size-4 fill-current" />
          ) : (
            <Mic className="size-4" />
          )}
          {recording ? "Aufnahme beenden" : "Einsprechen"}
        </button>
      </div>
    </div>
  )
}

function TextModelPicker({
  engine,
  onEngine,
}: {
  engine: Engine
  onEngine: (engine: Engine) => void
}) {
  const system = useSystem()
  const vram = system?.gpu ? nominalGb(system.gpu.vram[1]) : null
  const current = TEXT_MODELS.find((m) => m.engine === engine)!
  return (
    <PillSelect
      label="Erkennungsmodell"
      side="top"
      switchKey={current.engine}
      switchGroup="model"
      header={<ModelsFolderRow surface="vocals" />}
      popupClassName="w-max max-w-[calc(100vw-2rem)]"
      value={current.engine}
      onValueChange={(value) => onEngine(value as Engine)}
      options={TEXT_MODELS.map((model) => {
        const fit = modelFit(
          {
            surface: "image",
            info: { runsOn: "local", vramGb: model.vramGb },
          } as ModelEntry,
          vram,
          null
        )
        const icon = <ScrollText />
        return {
          value: model.engine,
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

function TextLanguagePicker({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  const current = LANGUAGES.find((l) => l.name === value) ?? LANGUAGES[0]!
  return (
    <PillSelect
      label="Sprache der Aufnahme"
      side="top"
      start={<LanguageFlag code={current.code} />}
      value={current.name}
      onValueChange={onChange}
      options={LANGUAGES.map((language) => ({
        value: language.name,
        label: language.name,
        selectedLabel:
          language.code === "auto" ? "Auto" : language.code.toUpperCase(),
        description:
          language.code === "auto"
            ? "Das Modell erkennt die Sprache selbst"
            : `In der Aufnahme wird ${language.name} gesprochen`,
        hoverText:
          language.code === "auto"
            ? "Das Modell hört selbst, welche Sprache gesprochen wird. Bei einer bekannten Sprache lieber fest wählen – dann verwechselt es nichts."
            : `Der Text wird auf ${language.name} geschrieben – nicht übersetzt.`,
        icon: <LanguageFlag code={language.code} />,
      }))}
    />
  )
}

/** A text being written down (or waiting for the card): like a waiting recording. */
function PendingText({
  waiting,
  place,
  step,
  seconds,
  progress,
  onStop,
}: {
  waiting: boolean
  place?: number
  step?: string
  seconds?: number
  progress: number
  onStop: () => void
}) {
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
            <span className="text-3xl">{place ?? "…"}</span>
            <span className="mt-1 text-[11px] font-extrabold tracking-[0.16em] uppercase">
              Platz
            </span>
          </span>
        ) : (
          clock(seconds ?? 0)
        )}
      </span>
      <span className="studio-engraved relative flex min-w-0 flex-1 flex-col">
        <span className="text-[11px] font-extrabold tracking-[0.16em] text-primary/70 uppercase">
          {waiting ? "Wartet in der Warteschlange" : "Wird erkannt"}
        </span>
        <span className="truncate text-lg font-black">
          {waiting
            ? "kommt dran, wenn die Grafikkarte frei ist"
            : (step ?? "startet …")}
        </span>
      </span>
      <button
        type="button"
        onClick={onStop}
        title={waiting ? "Aus der Warteschlange nehmen" : "Abbrechen"}
        aria-label={waiting ? "Aus der Warteschlange nehmen" : "Abbrechen"}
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

/** One text: where it came from, the text (three lines, all of it when opened, then with the
    subtitle lines and their times), and copy, .txt, .srt, folder, delete. */
function TranscriptRow({
  text,
  open,
  onOpen,
  onRemove,
}: {
  text: Transcript
  open: boolean
  onOpen: () => void
  onRemove: () => void
}) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    void navigator.clipboard
      .writeText(text.text)
      .then(() => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => undefined)
  const icon =
    "flex size-8 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/10 hover:text-foreground"
  const base = text.name.replace(/\.txt$/, "")
  // worth opening: more than the three lines shown, or lines with times
  const long = text.abschnitte.length > 0 || text.text.length > 240
  const facts = [
    when(text.id),
    text.quelle,
    text.sekunden ? clock(text.sekunden) : null,
    text.modell === "whisper" ? "Whisper" : "Qwen3-ASR",
    text.sprache || null,
    text.rechenzeit ? `in ${clock(text.rechenzeit)} erkannt` : null,
  ].filter(Boolean)
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-q-text-tertiary">
            {facts.join(" · ")}
          </p>
          <p
            className={cn(
              "mt-1.5 text-sm whitespace-pre-wrap text-foreground",
              !open && "line-clamp-3"
            )}
          >
            {text.text}
          </p>
        </div>
        <div className="flex w-52 shrink-0 flex-col gap-2">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={copy}
              title="Text kopieren"
              aria-label="Text kopieren"
              className={icon}
            >
              {copied ? (
                <Check className="size-4 text-primary" />
              ) : (
                <ClipboardCopy className="size-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void downloadMedia(text.txt_url, `${base}.txt`)}
              title="Als .txt herunterladen"
              aria-label="Als .txt herunterladen"
              className={icon}
            >
              <FileText className="size-4" />
            </button>
            {text.srt_url ? (
              <button
                type="button"
                onClick={() => void downloadMedia(text.srt_url!, `${base}.srt`)}
                title="Untertitel (.srt) herunterladen"
                aria-label="Untertitel herunterladen"
                className={icon}
              >
                <Captions className="size-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() =>
                void transcriptAction(text.id, "zeigen").catch(() => undefined)
              }
              title={`Im Ordner zeigen (${text.ordner})`}
              aria-label="Im Ordner zeigen"
              className={icon}
            >
              <FolderOpen className="size-4" />
            </button>
            <button
              type="button"
              onClick={onRemove}
              title="Löschen (in den Papierkorb)"
              aria-label="Löschen"
              // red from the start: whoever is new sees at once where deleting is
              className={cn(
                icon,
                "text-red-400 hover:bg-red-500 hover:text-black"
              )}
            >
              {/* a bit bigger than the other icons: when much is made, much gets deleted */}
              <Trash2 className="size-[21px]" />
            </button>
          </div>
          {long ? (
            // big, and while the text is open it travels down with it (stopping below the list's top
            // fade) – closing it again never needs a scroll back to the end
            <button
              type="button"
              onClick={onOpen}
              aria-expanded={open}
              className="sticky top-14 flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/10 bg-[#202020] px-3 py-2 text-sm text-q-text-secondary shadow-[0_6px_16px_-6px_rgba(0,0,0,0.8)] transition-colors hover:border-white/25 hover:text-foreground"
            >
              <ChevronDown
                className={cn(
                  "size-4 transition-transform duration-300",
                  open && "rotate-180"
                )}
              />
              {open
                ? "Einklappen"
                : text.abschnitte.length
                  ? "Ganzer Text mit Zeiten"
                  : "Ganzer Text"}
            </button>
          ) : null}
        </div>
      </div>
      {open && text.abschnitte.length ? (
        <ol className="mt-3 flex flex-col gap-1 border-t border-white/10 pt-3">
          {text.abschnitte.map((line, i) => (
            <li key={i} className="flex gap-3 text-sm">
              <span className="w-32 shrink-0 text-q-text-tertiary tabular-nums">
                {stamp(line.start)} – {stamp(line.ende)}
              </span>
              <span className="text-q-text-secondary">{line.text}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}
