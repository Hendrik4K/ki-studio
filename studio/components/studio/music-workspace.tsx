"use client"

/**
 * Bereich „Musik“: Songs mit Gesang (ACE-Step), Liste, Player und Einstellungen. Songtexte:
 * music-songwriter.tsx, eigenes Studio mit Spuren: music-studio.tsx, Stimmen: music-voice.tsx.
 * Aufträge über die Brücke (/local/musik…), Zustand: lib/studio/music-job.ts.
 */

import { Fragment, useCallback, useEffect, useRef, useState } from "react"
import type { ReactNode, SyntheticEvent } from "react"
import {
  ClipboardCopy,
  Dices,
  Download,
  FileAudio,
  FolderOpen,
  FolderPlus,
  Info,
  Loader2,
  Mic,
  Music,
  PenLine,
  Plus,
  SlidersHorizontal,
  UserRound,
  Square,
  Star,
  Trash2,
  X,
} from "lucide-react"

import {
  deleteMusicVoice,
  listMusic,
  musicAction,
  musicFolder,
  startMusic,
  startMusicAnalysis,
} from "@/generation/actions"
import { downloadMedia } from "@/lib/studio/download-media"
import {
  stopMusic,
  useMusicJob,
  watchMusic,
  type MusicJob,
} from "@/lib/studio/music-job"
import type { AssetLibraryItem } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"

import { DropGlow } from "./drop-glow"
import { FadeScroll } from "./fade-scroll"
import { LanguageFlag } from "./language-flags"
import {
  describeIdea,
  KEYS,
  measureMelody,
  randomPrompt,
  randomStyle,
  randomTitle,
  STYLE_GROUPS,
  TIME_SIGNATURES,
  type MelodyShape,
} from "./music-ideas"
import { Songwriter, type SongwriterApply } from "./music-songwriter"
import { MusicStudio } from "./music-studio"
import { MyVoice } from "./music-voice"
import { SelectionBar, SelectMark, SelectToggle } from "./selection-bar"
import { PillSelect } from "./studio-prompt-box"
import { ToolPills, type ToolPill } from "./tool-bar"
import { useDropTarget } from "./tool-stage"

/**
 * Musik: songs with vocals on this PC. ACE-Step 1.5 (acestep.cpp on the RX 7800 XT) makes each
 * song from a prompt, a style and lyrics – in several versions (A, B, C …) to pick the best; the
 * songwriter (Ollama) writes the lyrics. Every song lands under Ergebnisse/KI-Musik, its folders
 * are the library's folders. Built after the "Music Generator" by EdgeBird-Lab (MIT).
 */

type Tool = "song" | "texter" | "studio" | "stimme"

export type Song = {
  id: string
  url: string
  name: string
  /** library folder (subfolder of KI-Musik), "" = not sorted */
  ordner: string
  pfad: string
  gruppe: string
  version: string
  titel: string
  prompt: string
  stil: string
  lyrics: string
  lyrics_quelle?: string
  instrumental: boolean
  sprache: string
  sekunden: number
  bpm?: number
  tonart?: string
  takt?: string
  seed?: number
  schritte?: number
  varianz?: number
  stimme?: string
  hoehen?: boolean
  favorit: boolean
  erstellt: number
  rechenzeit?: number | null
  herkunft?: string
  modelle?: { lm?: string; dit?: string; acestep_cpp?: string }
}

type Voice = { id: string; name: string }

type Library = {
  songs: Song[]
  ordner: string[]
  stimmen: Voice[]
  /** what is not set up yet (empty = ready) */
  fehlt: string[]
  pfad: string
}

type Analysis = {
  beschreibung: string
  bpm: number
  tonart: string
  takt: string
  sprache: string
  sekunden: number
  gesang: boolean
}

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
]

const FAVORITES = "\u0000favoriten"
const UNDER_WINDOW = 24
const FORMAT_KEY = "musik.download-format"
const HUM_MIN = 5
const HUM_MAX = 30
/** the last `useMusicJob.ended` this page dealt with – kept while Musik is not shown */
let handledEnd = 0

function seconds(value: number) {
  return value < 60
    ? `${Math.round(value)} s`
    : `${Math.floor(value / 60)}:${String(Math.round(value % 60)).padStart(2, "0")} min`
}

const errorText = (caught: unknown) =>
  caught instanceof Error ? caught.message : String(caught)

/** "German Rap, Aggressive" → the song's name when it has no title. */
export function songTitle(song: Song) {
  return (
    song.titel ||
    (song.stil || song.prompt).split(",")[0]?.trim().slice(0, 60) ||
    "Song"
  )
}

export function MusicWorkspace({
  upload,
}: {
  upload: (file: File) => Promise<AssetLibraryItem>
}) {
  const [tool, setTool] = useState<Tool>("song")
  const [library, setLibrary] = useState<Library | null>(null)
  const [error, setError] = useState("")
  // the form
  const [title, setTitle] = useState("")
  const [prompt, setPrompt] = useState("")
  const [style, setStyle] = useState("")
  const [lyrics, setLyrics] = useState("")
  const [instrumental, setInstrumental] = useState(false)
  const [language, setLanguage] = useState("Deutsch")
  const [length, setLength] = useState(120)
  const [bpm, setBpm] = useState(0)
  const [key, setKey] = useState("")
  const [meter, setMeter] = useState("")
  const [seed, setSeed] = useState("")
  const [steps, setSteps] = useState(50)
  const [variance, setVariance] = useState(0.85)
  const [versions, setVersions] = useState(2)
  const [voiceId, setVoiceId] = useState("")
  const [highs, setHighs] = useState(false)
  const [format, setFormat] = useState<"wav" | "mp3">("wav")
  const [stylesOpen, setStylesOpen] = useState(false)
  // the library view
  const [folder, setFolder] = useState("")
  const [infoId, setInfoId] = useState<string | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  // "Song als Vorlage" / "Melodie summen": the job, and the hummed melody's shape
  const [analysis, setAnalysis] = useState<{ id: string; hum: MelodyShape | null } | null>(null)

  const jobs = useMusicJob((state) => state.jobs)
  const progress = useMusicJob((state) => state.progress)
  const ended = useMusicJob((state) => state.ended)

  const refresh = useCallback(async () => {
    try {
      setLibrary((await listMusic()) as Library)
    } catch (caught) {
      setError(errorText(caught))
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0)
    try {
      const saved = window.localStorage.getItem(FORMAT_KEY)
      if (saved === "mp3" || saved === "wav")
        window.setTimeout(() => setFormat(saved), 0)
    } catch {
      // storage blocked: WAV
    }
    return () => window.clearTimeout(timer)
  }, [refresh])

  // a song is done (or failed): the library again; an analysis: into the form – each ending
  // once: `ended` outlives this view, and the last failure came back on every visit
  const seen = useRef(handledEnd)
  useEffect(() => {
    if (!ended || ended.count === seen.current) return
    seen.current = ended.count
    handledEnd = ended.count
    const { job } = ended
    if (job.art === "song") {
      window.setTimeout(() => {
        if (job.status === "failed" && job.fehler) setError(job.fehler)
        void refresh()
      }, 0)
    } else if (job.art === "analyse" && analysis?.id === job.id) {
      const hum = analysis.hum
      window.setTimeout(() => setAnalysis(null), 0)
      if (job.status === "completed" && job.ergebnis) {
        const found = job.ergebnis as Analysis
        window.setTimeout(() => {
          setPrompt(hum ? describeIdea(hum, found.beschreibung) : found.beschreibung)
          if (found.bpm) setBpm(Math.min(200, Math.max(40, found.bpm)))
          if (found.tonart) setKey(found.tonart)
          if (found.takt) setMeter(found.takt)
          if (!hum && found.sekunden)
            setLength(Math.min(600, Math.max(10, Math.round(found.sekunden / 5) * 5)))
          // the language stays as chosen: the analysis took a German song for Russian (Test 05.11.2026)
          if (!hum) setInstrumental(!found.gesang)
          if (!title) setTitle(randomTitle())
        }, 0)
      } else if (job.status === "failed")
        window.setTimeout(() => setError(job.fehler ?? "Die Analyse hat nicht geklappt."), 0)
    }
  }, [ended, refresh, analysis, title])

  const songs = library?.songs ?? []
  const voices = library?.stimmen ?? []
  const folders = library?.ordner ?? []
  const shown = folder === FAVORITES
    ? songs.filter((s) => s.favorit)
    : folder
      ? songs.filter((s) => s.ordner === folder)
      : songs
  // versions of one prompt stay together, the newest group first
  const groups = new Map<string, Song[]>()
  for (const song of shown) groups.set(song.gruppe, [...(groups.get(song.gruppe) ?? []), song])
  const ordered = [...groups.values()].flatMap((group) =>
    [...group].sort((a, b) => a.erstellt - b.erstellt)
  )
  const info = ordered.find((s) => s.id === infoId) ?? null
  const songJobs = jobs.filter((j) => j.art === "song")

  const changeFormat = (value: "wav" | "mp3") => {
    setFormat(value)
    try {
      window.localStorage.setItem(FORMAT_KEY, value)
    } catch {
      // storage blocked: only for this visit
    }
  }

  const download = async (song: Song) => {
    try {
      if (format === "mp3") {
        const answer = (await musicAction(song.id, "mp3")) as { url: string; name: string }
        await downloadMedia(answer.url, answer.name)
      } else await downloadMedia(song.url, song.name)
    } catch (caught) {
      setError(errorText(caught))
    }
  }

  const act = (song: Song, aktion: string, extra: Record<string, unknown> = {}) =>
    musicAction(song.id, aktion, extra)
      .then(() => refresh())
      .catch((caught: unknown) => setError(errorText(caught)))

  const remove = (song: Song) => {
    setLibrary((lib) => lib && { ...lib, songs: lib.songs.filter((s) => s.id !== song.id) })
    void act(song, "loeschen")
  }

  const generate = (more?: Song) => {
    setError("")
    const base = more
      ? {
          titel: more.titel,
          prompt: more.prompt,
          stil: more.stil,
          lyrics: more.lyrics,
          instrumental: more.instrumental,
          sprache: more.sprache,
          sekunden: Math.round(more.sekunden),
          bpm: more.bpm ?? 0,
          tonart: more.tonart ?? "",
          takt: more.takt ?? "",
          schritte: more.schritte ?? 50,
          varianz: more.varianz ?? 0.85,
          stimme: more.stimme && voices.some((v) => v.id === more.stimme) ? more.stimme : "",
          hoehen: !!more.hoehen,
          ordner: more.ordner,
          gruppe: more.gruppe,
          versionen: 1,
        }
      : {
          titel: title,
          prompt,
          stil: style,
          lyrics: instrumental ? "" : lyrics,
          instrumental,
          sprache: language,
          sekunden: length,
          bpm,
          tonart: key,
          takt: meter,
          seed,
          schritte: steps,
          varianz: variance,
          versionen: versions,
          stimme: voiceId,
          hoehen: highs,
          ordner: folder === FAVORITES ? "" : folder,
        }
    startMusic(base)
      .then((answer) => {
        const { ids } = answer as { ids: string[] }
        for (const id of ids) watchMusic(id, "song", base.titel || base.prompt || base.stil)
      })
      .catch((caught: unknown) => setError(errorText(caught)))
  }

  const reuse = (song: Song) => {
    setTitle(song.titel)
    setPrompt(song.prompt)
    setStyle(song.stil)
    setInstrumental(song.instrumental)
    setLyrics(song.instrumental ? "" : song.lyrics)
    setLanguage(song.sprache || "Deutsch")
    setLength(Math.round(song.sekunden) || 120)
    setBpm(song.bpm ?? 0)
    setKey(song.tonart ?? "")
    setMeter(song.takt ?? "")
    setSeed(song.seed !== undefined ? String(song.seed) : "")
    setSteps(song.schritte ?? 50)
    setVariance(song.varianz ?? 0.85)
    setTool("song")
  }

  const takeVoice = (song: Song) =>
    musicAction(song.id, "stimme")
      .then((answer) => {
        setVoiceId((answer as Voice).id)
        return refresh()
      })
      .catch((caught: unknown) => setError(errorText(caught)))

  const analyse = (item: AssetLibraryItem, hum: MelodyShape | null) =>
    startMusicAnalysis({ datei_url: item.src })
      .then((answer) => {
        const id = (answer as { id: string }).id
        setAnalysis({ id, hum })
        watchMusic(id, "analyse", hum ? "Melodie" : item.name)
      })
      .catch((caught: unknown) => setError(errorText(caught)))

  const fromFile = (file: File) => {
    if (!/^(audio|video)\//.test(file.type) && !/\.(wav|mp3|flac|m4a|ogg|opus|webm|mp4)$/i.test(file.name)) {
      setError("Bitte einen Song als Ton- oder Videodatei ablegen.")
      return
    }
    setError("")
    upload(file)
      .then((item) => analyse(item, null))
      .catch((caught: unknown) => setError(errorText(caught)))
  }

  const drop = useDropTarget(
    (files) => {
      if (files[0]) fromFile(files[0])
    },
    () => setError("Bitte die Datei selbst ablegen, keinen Link.")
  )

  const pick = (id: string) =>
    setPicked((all) => {
      const next = new Set(all)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const stopSelecting = () => {
    setSelecting(false)
    setPicked(new Set())
  }

  const missing = library?.fehlt ?? []
  const running = songJobs.length > 0
  const ready = !missing.length && !!(prompt.trim() || style.trim())

  const pills: ToolPill[] = [
    {
      key: "song",
      active: tool === "song",
      icon: Music,
      label: "Song erzeugen",
      onClick: () => setTool("song"),
    },
    {
      key: "texter",
      active: tool === "texter",
      icon: PenLine,
      label: "Songtexter",
      onClick: () => setTool("texter"),
    },
    {
      key: "studio",
      active: tool === "studio",
      icon: SlidersHorizontal,
      label: "Studio",
      onClick: () => setTool("studio"),
    },
    {
      key: "stimme",
      active: tool === "stimme",
      icon: UserRound,
      label: "Meine Stimme",
      onClick: () => setTool("stimme"),
    },
  ]

  const applyText: SongwriterApply = ({ titel, stil, lyrics: text, sprache }) => {
    if (titel) setTitle(titel)
    if (stil) setStyle(stil)
    setLyrics(text)
    setInstrumental(false)
    if (sprache) setLanguage(sprache)
    setTool("song")
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-6 pt-4 pb-4">
      <div className="flex flex-col gap-2">
        <ToolPills entries={pills} />
      </div>
      <div className="flex min-w-0 items-center gap-4">
        <h1 className="flex min-w-0 flex-1 items-baseline gap-3 text-2xl font-bold tracking-tight text-foreground">
          Musik
          <span className="truncate text-q-body-sm-regular font-normal tracking-normal text-q-text-secondary">
            {tool === "song"
              ? "Song beschreiben, Stil und Text dazu – ACE-Step 1.5 macht daraus Songs mit Gesang, in mehreren Versionen zum Auswählen."
              : tool === "texter"
                ? "Ein lokales Sprachmodell schreibt Songtexte nach Genre, Stimmung und Aufbau – Abschnitte einzeln neu, der ganze Text mit einem Wunsch überarbeitet."
                : tool === "studio"
                  ? "Mehrspur-Editor: Spuren trennen, am Takt schneiden, Hall und Echo im Tempo, eine neue Stimme über den Beat – die Abmischung wird ein neuer Song."
                  : "Ein Stimm-Modell aus eigenen Aufnahmen trainieren (Applio) – danach singt jeder Gesang im Studio mit dieser Stimme."}
          </span>
        </h1>
        {tool !== "song" ? null : selecting ? (
          <SelectionBar
            count={picked.size}
            hint="Songs anklicken zum Auswählen"
            onFolder={() => {
              const first = songs.find((s) => picked.has(s.id))
              if (first) void musicAction(first.id, "zeigen").catch(() => undefined)
            }}
            onDownload={() => {
              void (async () => {
                for (const song of songs.filter((s) => picked.has(s.id))) await download(song)
              })()
            }}
            onDelete={() => {
              for (const song of songs.filter((s) => picked.has(s.id))) remove(song)
              stopSelecting()
            }}
            onClose={stopSelecting}
          />
        ) : songs.length ? (
          <SelectToggle
            onClick={() => {
              setInfoId(null)
              setSelecting(true)
            }}
          />
        ) : null}
      </div>

      {tool === "texter" ? (
        <Songwriter onApply={applyText} languages={LANGUAGES.map((l) => l.name)} />
      ) : tool === "studio" ? (
        <MusicStudio songs={songs} voices={voices} upload={upload} onSongSaved={() => void refresh()} />
      ) : tool === "stimme" ? (
        <MyVoice upload={upload} />
      ) : (
        <>
          <FolderBar
            folders={folders}
            current={folder}
            counts={{
              all: songs.length,
              favorites: songs.filter((s) => s.favorit).length,
              folder: (name) => songs.filter((s) => s.ordner === name).length,
            }}
            onPick={(name) => {
              setFolder(name)
              setInfoId(null)
            }}
            onFolder={(body) =>
              musicFolder(body)
                .then((answer) => {
                  setLibrary(answer as Library)
                  if (body.aktion === "neu") setFolder(String(body.name))
                  if (body.aktion === "umbenennen") setFolder(String(body.neu))
                  if (body.aktion === "loeschen") setFolder("")
                })
                .catch((caught: unknown) => setError(errorText(caught)))
            }
            path={library?.pfad ?? "~/ki-studio/Ergebnisse/KI-Musik"}
          />
          <FadeScroll
            behind={UNDER_WINDOW}
            fade={!info}
            className="min-h-40 flex-1"
            style={{ marginBottom: -(16 + UNDER_WINDOW) }}
          >
            <div className="flex flex-1 flex-col gap-2">
              {info
                ? null
                : [...songJobs]
                    .sort(
                      (a, b) =>
                        Number(b.status === "in_progress") - Number(a.status === "in_progress") ||
                        (a.platz ?? 99) - (b.platz ?? 99)
                    )
                    .map((job) => (
                      <PendingSong
                        key={job.id}
                        job={job}
                        progress={progress[job.id] ?? 0}
                        onStop={() => stopMusic(job.id)}
                      />
                    ))}
              {library && !ordered.length && !running ? (
                <p className="text-sm text-q-text-tertiary">
                  {folder
                    ? "In dieser Ansicht noch keine Songs."
                    : `Noch keine Songs – sie erscheinen hier und liegen unter ${library.pfad}.`}
                </p>
              ) : null}
              {(info ? [info] : ordered).map((song) => (
                <SongRow
                  key={song.id}
                  song={song}
                  open={info?.id === song.id}
                  picking={selecting}
                  picked={picked.has(song.id)}
                  onPick={() => pick(song.id)}
                  onInfo={() => setInfoId((id) => (id === song.id ? null : song.id))}
                  onFavorite={() => void act(song, "favorit")}
                  onMore={() => generate(song)}
                  onReuse={() => reuse(song)}
                  onDownload={() => void download(song)}
                  onRemove={() => {
                    setInfoId(null)
                    remove(song)
                  }}
                />
              ))}
              {info ? (
                <SongDetails
                  song={info}
                  folders={folders}
                  voiceChosen={voiceId === info.id}
                  onClose={() => setInfoId(null)}
                  onRename={(name) => void act(info, "titel", { titel: name })}
                  onMove={(name) => void act(info, "ordner", { ordner: name })}
                  onShow={() => void musicAction(info.id, "zeigen").catch(() => undefined)}
                  onVoice={() => void takeVoice(info)}
                />
              ) : null}
            </div>
          </FadeScroll>

          <div
            {...drop.handlers}
            className="relative z-10 shrink-0 rounded-[26px] border border-white/10 bg-[#151515] p-1.5 shadow-[0_10px_40px_-12px_rgba(0,0,0,0.8)]"
          >
            {drop.armed ? (
              <DropGlow over={drop.over} label="Song als Vorlage ablegen – Stil, Tempo und Tonart werden übernommen" />
            ) : null}
            <div className="grid lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="relative z-10 flex min-w-0 flex-col gap-3 rounded-[21px] bg-white/[0.05] p-4 lg:shadow-[8px_0_18px_-8px_rgba(0,0,0,0.7)]">
                {missing.length ? (
                  <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200" role="status">
                    Musik ist noch nicht eingerichtet – es fehlt: {missing.join(", ")}. Im Terminal:{" "}
                    <code>~/ki-studio/musik/einrichten.sh</code>
                  </p>
                ) : null}
                <div className="flex items-center gap-2">
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value.slice(0, 80))}
                    placeholder="Titel (frei lassen: aus dem Stil)"
                    aria-label="Titel des Songs"
                    className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
                  />
                  <DiceButton label="Titel würfeln" onClick={() => setTitle(randomTitle())} />
                  <HumButton
                    busy={!!analysis}
                    onError={setError}
                    onDone={(file, shape) => {
                      setError("")
                      upload(file)
                        .then((item) => analyse(item, shape))
                        .catch((caught: unknown) => setError(errorText(caught)))
                    }}
                  />
                  <FileButton busy={!!analysis} onFile={fromFile} />
                </div>
                <div className="relative">
                  <textarea
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value.slice(0, 1500))}
                    placeholder="Worum geht es im Song? Zum Beispiel: nächtliche Autofahrt durch eine Neonstadt, langsam und hypnotisch"
                    aria-label="Prompt"
                    className="[field-sizing:content] min-h-[calc(2lh+1.25rem)] w-full resize-none rounded-2xl border border-white/10 bg-black/25 px-4 py-2.5 pr-12 text-base text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
                  />
                  <span className="absolute top-2 right-2">
                    <DiceButton label="Prompt würfeln" onClick={() => setPrompt(randomPrompt())} />
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  <div className="relative">
                    <input
                      value={style}
                      onChange={(event) => setStyle(event.target.value.slice(0, 500))}
                      placeholder="Stil: Genre, Stimme, Instrumente, Stimmung (englisch), z. B. german pop, female vocals, piano"
                      aria-label="Stil"
                      className="w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 pr-24 text-sm text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
                    />
                    <span className="absolute top-1 right-1 flex items-center">
                      <button
                        type="button"
                        onClick={() => setStylesOpen((open) => !open)}
                        aria-expanded={stylesOpen}
                        className="rounded-full px-2 py-1 text-xs text-q-text-secondary hover:bg-white/10 hover:text-foreground"
                      >
                        Stile
                      </button>
                      <DiceButton
                        label="Stil würfeln"
                        onClick={() => setStyle(randomStyle(!instrumental))}
                      />
                    </span>
                  </div>
                  {stylesOpen ? (
                    <StyleCards
                      style={style}
                      onToggle={(tag) => {
                        const parts = style.split(",").map((p) => p.trim()).filter(Boolean)
                        const has = parts.some((p) => p.toLowerCase() === tag)
                        setStyle(
                          (has ? parts.filter((p) => p.toLowerCase() !== tag) : [...parts, tag]).join(", ")
                        )
                      }}
                    />
                  ) : null}
                </div>
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex rounded-full border border-white/10 p-0.5 text-xs" role="group" aria-label="Gesang">
                      {(
                        [
                          [false, "Mit Gesang"],
                          [true, "Instrumental"],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={instrumental === value}
                          onClick={() => setInstrumental(value)}
                          className={cn(
                            "rounded-full px-3 py-1",
                            instrumental === value
                              ? "bg-white/15 text-foreground"
                              : "text-q-text-secondary hover:text-foreground"
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {!instrumental ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setTool("texter")}
                          className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-xs text-q-text-secondary hover:bg-white/10 hover:text-foreground"
                        >
                          <PenLine className="size-3.5" />
                          Songtext schreiben
                        </button>
                        {voiceId ? (
                          <span className="flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 py-0.5 pr-1 pl-2.5 text-xs text-primary/90">
                            Stimme: {voices.find((v) => v.id === voiceId)?.name ?? "aus einem Song"}
                            <button
                              type="button"
                              onClick={() => setVoiceId("")}
                              aria-label="Stimme nicht mehr verwenden"
                              title="Wieder freie Stimme"
                              className="flex size-5 items-center justify-center rounded-full hover:bg-white/10"
                            >
                              <X className="size-3" />
                            </button>
                          </span>
                        ) : voices.length ? (
                          <VoicePicker
                            voices={voices}
                            onPick={setVoiceId}
                            onRemove={(id) =>
                              deleteMusicVoice(id)
                                .then(() => refresh())
                                .catch((caught: unknown) => setError(errorText(caught)))
                            }
                          />
                        ) : null}
                        <span className="ml-auto text-xs text-q-text-tertiary">
                          {lyrics.trim()
                            ? `${lyrics.trim().split("\n").filter((l) => l.trim() && !l.trim().startsWith("[")).length} Zeilen`
                            : "leer: der Songtexter schreibt beim Erzeugen selbst"}
                        </span>
                      </>
                    ) : null}
                  </div>
                  {!instrumental ? (
                    <textarea
                      value={lyrics}
                      onChange={(event) => setLyrics(event.target.value.slice(0, 8000))}
                      placeholder={"[Verse]\n…\n\n[Chorus]\n…"}
                      aria-label="Songtext"
                      rows={5}
                      className="w-full resize-y rounded-2xl border border-white/10 bg-black/25 px-4 py-2.5 font-mono text-sm text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
                    />
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                  {!instrumental ? <LanguagePicker value={language} onChange={setLanguage} /> : null}
                  <span className="text-xs text-q-text-tertiary">
                    ACE-Step 1.5 XL · {steps} Schritte · RX 7800 XT
                  </span>
                  <div className="ml-auto flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!ready}
                      onClick={() => generate()}
                      className="flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-40"
                    >
                      <Music className="size-4" />
                      {versions > 1 ? `${versions}× erzeugen` : "Erzeugen"}
                    </button>
                  </div>
                </div>
                {error ? (
                  <p className="text-sm text-red-300" role="alert">
                    {error}
                  </p>
                ) : null}
              </div>

              <div className="overflow-hidden">
                <div className="flex h-full animate-[q-drawer-out_420ms_cubic-bezier(0.2,0.7,0.2,1)] flex-col gap-3 px-5 pt-4 pb-3 motion-reduce:animate-none">
                  <Slider
                    label="Länge"
                    value={length}
                    min={10}
                    max={600}
                    step={5}
                    shown={seconds(length)}
                    left="10 s"
                    right="10 min"
                    onChange={setLength}
                  />
                  <Slider
                    label="Tempo"
                    value={bpm}
                    min={30}
                    max={200}
                    step={1}
                    shown={bpm < 40 ? "Auto" : `${bpm} BPM`}
                    left="Auto"
                    right="200 BPM"
                    onChange={(value) => setBpm(value < 40 ? 0 : value)}
                  />
                  <Slider
                    label="Versionen"
                    value={versions}
                    min={1}
                    max={10}
                    step={1}
                    shown={versions > 1 ? `${versions} (A–${String.fromCharCode(64 + versions)})` : "1"}
                    left="eine"
                    right="zehn"
                    onChange={setVersions}
                  />
                  <details className="group">
                    <summary className="cursor-pointer text-xs font-medium tracking-wide text-muted-foreground uppercase select-none">
                      Erweitert
                    </summary>
                    <div className="mt-3 flex flex-col gap-3">
                      <Slider
                        label="Schritte"
                        value={steps}
                        min={10}
                        max={100}
                        step={5}
                        shown={String(steps)}
                        left="schneller"
                        right="genauer"
                        onChange={setSteps}
                      />
                      <Slider
                        label="Varianz"
                        value={variance}
                        min={0.3}
                        max={1.5}
                        step={0.05}
                        shown={variance.toLocaleString("de-DE", { maximumFractionDigits: 2 })}
                        left="vorhersehbar"
                        right="abwechslungsreich"
                        onChange={setVariance}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <SmallSelect label="Tonart" value={key} onChange={setKey} options={[["", "Auto"], ...KEYS.map((k) => [k, k] as [string, string])]} />
                        <SmallSelect label="Takt" value={meter} onChange={setMeter} options={[["", "Auto"], ...TIME_SIGNATURES.map((t) => [t.value, t.label] as [string, string])]} />
                      </div>
                      <label className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium tracking-wide text-muted-foreground uppercase">Seed</span>
                        <input
                          value={seed}
                          onChange={(event) => setSeed(event.target.value.replace(/\D/g, "").slice(0, 10))}
                          placeholder="zufällig"
                          inputMode="numeric"
                          className="w-28 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-right text-sm text-foreground outline-none focus:border-primary/60"
                        />
                      </label>
                      <Toggle
                        label="Höhen ausgleichen"
                        hint="Der Klang-Decoder verliert Höhen – danach +6 dB ab 12 kHz"
                        on={highs}
                        onChange={setHighs}
                      />
                      <Toggle
                        label="Download als MP3"
                        hint="Sonst WAV (verlustfrei); in der Bibliothek bleibt immer das WAV"
                        on={format === "mp3"}
                        onChange={(on) => changeFormat(on ? "mp3" : "wav")}
                      />
                    </div>
                  </details>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

/** Library views: all, favorites and the folders (subfolders of KI-Musik). */
function FolderBar({
  folders,
  current,
  counts,
  onPick,
  onFolder,
  path,
}: {
  folders: string[]
  current: string
  counts: { all: number; favorites: number; folder: (name: string) => number }
  onPick: (name: string) => void
  onFolder: (body: Record<string, unknown>) => void
  path: string
}) {
  const [naming, setNaming] = useState<"neu" | "umbenennen" | null>(null)
  const [name, setName] = useState("")
  const chip = (active: boolean) =>
    cn(
      "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs",
      active
        ? "border-primary/50 bg-primary/10 text-foreground"
        : "border-white/10 text-q-text-secondary hover:bg-white/10 hover:text-foreground"
    )
  const real = current && current !== FAVORITES
  const submit = () => {
    const clean = name.trim()
    if (clean)
      onFolder(naming === "neu" ? { aktion: "neu", name: clean } : { aktion: "umbenennen", name: current, neu: clean })
    setNaming(null)
    setName("")
  }
  return (
    <div className="-mb-1 flex min-w-0 items-center gap-2 overflow-x-auto pb-1" title={`Ordner unter ${path}`}>
      <button type="button" className={chip(!current)} onClick={() => onPick("")}>
        Alle <span className="text-q-text-tertiary tabular-nums">{counts.all}</span>
      </button>
      <button type="button" className={chip(current === FAVORITES)} onClick={() => onPick(FAVORITES)}>
        <Star className="size-3" /> Favoriten <span className="text-q-text-tertiary tabular-nums">{counts.favorites}</span>
      </button>
      {folders.map((folder) => (
        <button key={folder} type="button" className={chip(current === folder)} onClick={() => onPick(folder)}>
          <FolderOpen className="size-3" /> {folder}{" "}
          <span className="text-q-text-tertiary tabular-nums">{counts.folder(folder)}</span>
        </button>
      ))}
      {naming ? (
        <form
          className="flex shrink-0 items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value.slice(0, 60))}
            onKeyDown={(event) => {
              if (event.key === "Escape") setNaming(null)
            }}
            placeholder={naming === "neu" ? "Name des Ordners" : "Neuer Name"}
            aria-label={naming === "neu" ? "Name des neuen Ordners" : "Neuer Name des Ordners"}
            className="w-40 rounded-full border border-white/10 bg-black/25 px-3 py-1 text-xs text-foreground outline-none focus:border-primary/60"
          />
          <button type="submit" className={chip(false)}>
            OK
          </button>
        </form>
      ) : (
        <button type="button" className={chip(false)} onClick={() => setNaming("neu")} title="Neuer Ordner unter KI-Musik">
          <FolderPlus className="size-3" /> Ordner
        </button>
      )}
      {real && !naming ? (
        <>
          <button
            type="button"
            className={chip(false)}
            onClick={() => {
              setName(current)
              setNaming("umbenennen")
            }}
          >
            Umbenennen
          </button>
          <button
            type="button"
            className={chip(false)}
            title="Nur der Ordner verschwindet, seine Songs bleiben (unsortiert)"
            onClick={() => onFolder({ aktion: "loeschen", name: current })}
          >
            <Trash2 className="size-3" /> Ordner auflösen
          </button>
        </>
      ) : null}
    </div>
  )
}

/** A song waiting or being made: place in the queue, or seconds and the step. */
function PendingSong({ job, progress, onStop }: { job: MusicJob; progress: number; onStop: () => void }) {
  const waiting = job.status !== "in_progress"
  return (
    <div className="group relative flex h-20 shrink-0 items-center gap-5 overflow-hidden rounded-2xl border border-white/10 bg-white/5 px-5">
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-primary/[0.06] to-primary/20 transition-[width] duration-1000 ease-linear"
        style={{ width: `${Math.round(progress * 100)}%` }}
      />
      <span className="studio-engraved relative w-20 shrink-0 text-2xl font-black tabular-nums">
        {waiting ? (
          <span className="flex flex-col leading-none">
            <span className="text-2xl">{job.platz ?? "…"}</span>
            <span className="mt-1 text-[11px] font-extrabold tracking-[0.16em] uppercase">Platz</span>
          </span>
        ) : (
          seconds(job.sekunden ?? 0)
        )}
      </span>
      <span className="studio-engraved relative flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[11px] font-extrabold tracking-[0.16em] text-primary/70 uppercase">
          {waiting ? "Wartet in der Warteschlange" : `Entsteht: ${job.titel ?? "Song"}`}
        </span>
        <span className="truncate text-lg font-black">
          {waiting ? "kommt dran, wenn die Grafikkarte frei ist" : (job.schritt ?? "startet …")}
        </span>
      </span>
      <button
        type="button"
        onClick={onStop}
        title={waiting ? "Aus der Warteschlange nehmen" : "Abbrechen – nichts davon wird gespeichert"}
        aria-label={waiting ? "Aus der Warteschlange nehmen" : "Song abbrechen"}
        className="relative flex size-11 shrink-0 items-center justify-center rounded-full text-primary/70 transition-colors hover:bg-red-500 hover:text-black focus-visible:bg-red-500 focus-visible:text-black"
      >
        <Loader2 className={cn("size-8 group-hover:hidden", waiting ? "opacity-40" : "animate-spin")} strokeWidth={3} />
        <X className="hidden size-6 group-hover:block" strokeWidth={3} />
      </button>
    </div>
  )
}

/** Only one song plays at a time: starting one pauses the others. */
function pauseOthers(event: SyntheticEvent<HTMLAudioElement>) {
  document.querySelectorAll("audio").forEach((audio) => {
    if (audio !== event.currentTarget) audio.pause()
  })
}

const ROW_BUTTON =
  "flex size-8 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/10 hover:text-foreground"

function SongRow({
  song,
  open,
  picking,
  picked,
  onPick,
  onInfo,
  onFavorite,
  onMore,
  onReuse,
  onDownload,
  onRemove,
}: {
  song: Song
  open: boolean
  picking: boolean
  picked: boolean
  onPick: () => void
  onInfo: () => void
  onFavorite: () => void
  onMore: () => void
  onReuse: () => void
  onDownload: () => void
  onRemove: () => void
}) {
  const facts = [
    song.instrumental ? "instrumental" : song.sprache,
    seconds(song.sekunden),
    song.bpm ? `${song.bpm} BPM` : "",
    song.tonart ?? "",
  ].filter(Boolean)
  return (
    <div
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
        picked ? "border-primary/70 bg-primary/[0.06]" : open ? "border-primary/40" : "border-white/10"
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex min-w-0 items-center gap-2 text-sm text-foreground">
          {song.version ? (
            <span
              className="shrink-0 rounded-md bg-white/10 px-1.5 text-xs font-bold text-foreground"
              title="Version desselben Songs"
            >
              {song.version}
            </span>
          ) : null}
          <span className="truncate font-medium" title={song.prompt || song.stil}>
            {songTitle(song)}
          </span>
          {song.favorit ? <Star className="size-3.5 shrink-0 fill-primary text-primary" aria-label="Favorit" /> : null}
        </p>
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-q-text-tertiary">
          <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-1.5 py-px text-[10px] font-medium text-primary/90">
            {song.herkunft ? "Music Generator" : "ACE-Step 1.5"}
          </span>
          <span className="truncate" title={song.stil}>
            {facts.join(" · ")}
            {song.stil ? ` · ${song.stil}` : ""}
          </span>
        </p>
      </div>
      <audio
        src={song.url}
        controls
        controlsList="nodownload noplaybackrate"
        preload="metadata"
        onPlay={pauseOthers}
        className="h-9 w-full sm:w-80"
      />
      {picking ? (
        <div className="flex items-center sm:w-56 sm:justify-end sm:pr-1">
          <SelectMark on={picked} />
        </div>
      ) : (
        <div className="flex items-center sm:w-56 sm:justify-end">
          <button
            type="button"
            onClick={onFavorite}
            aria-pressed={song.favorit}
            title={song.favorit ? "Kein Favorit mehr" : "Als Favorit merken"}
            aria-label="Favorit"
            className={cn(ROW_BUTTON, song.favorit && "text-primary")}
          >
            <Star className={cn("size-4", song.favorit && "fill-primary")} />
          </button>
          <button
            type="button"
            onClick={onInfo}
            aria-pressed={open}
            title={open ? "Einstellungen schließen" : "Text, Einstellungen, Ordner und Stimme"}
            aria-label="Einstellungen dieses Songs"
            className={cn(ROW_BUTTON, open && "bg-primary/15 text-primary hover:bg-primary/25")}
          >
            <Info className="size-4" />
          </button>
          <button type="button" onClick={onMore} title="Noch eine Version davon (neuer Seed)" aria-label="Weitere Version" className={ROW_BUTTON}>
            <Plus className="size-4" />
          </button>
          <button type="button" onClick={onReuse} title="Text und Einstellungen ins Formular übernehmen" aria-label="Einstellungen übernehmen" className={ROW_BUTTON}>
            <ClipboardCopy className="size-4" />
          </button>
          <button type="button" onClick={onDownload} title="Herunterladen" aria-label="Herunterladen" className={ROW_BUTTON}>
            <Download className="size-4" />
          </button>
          <button type="button" onClick={onRemove} title="Löschen (in den Papierkorb)" aria-label="Song löschen" className={cn(ROW_BUTTON, "hover:text-red-300")}>
            <Trash2 className="size-4" />
          </button>
        </div>
      )}
    </div>
  )
}

/** Below a song whose "i" was clicked: lyrics, everything it was made with, and what can be
    done with it (title, folder, file manager, voice for new songs). */
function SongDetails({
  song,
  folders,
  voiceChosen,
  onClose,
  onRename,
  onMove,
  onShow,
  onVoice,
}: {
  song: Song
  folders: string[]
  voiceChosen: boolean
  onClose: () => void
  onRename: (name: string) => void
  onMove: (folder: string) => void
  onShow: () => void
  onVoice: () => void
}) {
  const [name, setName] = useState(song.titel)
  const rows: [string, string | undefined][] = [
    ["Prompt", song.prompt || undefined],
    ["Stil", song.stil || undefined],
    ["Gesang", song.instrumental ? "instrumental" : song.sprache],
    [
      "Text",
      song.instrumental
        ? undefined
        : song.lyrics_quelle === "songtexter"
          ? "vom Songtexter"
          : song.lyrics_quelle === "ace-step"
            ? "vom Sprachmodell von ACE-Step erfunden"
            : "eigener Text",
    ],
    ["Länge", `${seconds(song.sekunden)}${song.rechenzeit ? ` · gerechnet in ${seconds(song.rechenzeit)}` : ""}`],
    ["Tempo", song.bpm ? `${song.bpm} BPM` : undefined],
    ["Tonart", song.tonart || undefined],
    ["Takt", TIME_SIGNATURES.find((t) => t.value === song.takt)?.label ?? (song.takt || undefined)],
    ["Seed", song.seed !== undefined ? String(song.seed) : undefined],
    ["Schritte", song.schritte ? String(song.schritte) : undefined],
    ["Varianz", song.varianz ? song.varianz.toLocaleString("de-DE") : undefined],
    ["Stimme", song.stimme ? "aus einem früheren Song" : undefined],
    ["Höhen", song.hoehen ? "ausgeglichen (+6 dB ab 12 kHz)" : undefined],
    [
      "Modelle",
      song.modelle
        ? [song.modelle.lm, song.modelle.dit, song.modelle.acestep_cpp && `acestep.cpp ${song.modelle.acestep_cpp}`]
            .filter(Boolean)
            .join(" · ")
        : undefined,
    ],
    ["Herkunft", song.herkunft],
    ["Datei", `${song.pfad}/${song.name}`],
  ]
  const field = "rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-sm text-foreground outline-none focus:border-primary/60"
  return (
    <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:gap-0">
      <div className="relative z-10 flex min-w-0 flex-1 flex-col gap-3 rounded-2xl border border-white/10 bg-[color-mix(in_srgb,var(--background),white_3%)] p-4 text-sm sm:shadow-[6px_0_12px_-6px_rgba(0,0,0,0.8)]">
        <div className="flex flex-wrap items-center gap-2">
          <form
            className="flex items-center gap-1"
            onSubmit={(event) => {
              event.preventDefault()
              onRename(name)
            }}
          >
            <input value={name} onChange={(event) => setName(event.target.value.slice(0, 80))} aria-label="Titel" placeholder={songTitle(song)} className={cn(field, "w-56")} />
            <button type="submit" className="rounded-full border border-white/10 px-3 py-1 text-xs text-q-text-secondary hover:bg-white/10 hover:text-foreground">
              Titel speichern
            </button>
          </form>
          <label className="flex items-center gap-1 text-xs text-q-text-secondary">
            Ordner
            <select value={song.ordner} onChange={(event) => onMove(event.target.value)} className={field}>
              <option value="">unsortiert</option>
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={onShow} className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-xs text-q-text-secondary hover:bg-white/10 hover:text-foreground">
            <FolderOpen className="size-3.5" /> Im Ordner zeigen
          </button>
          {!song.instrumental ? (
            <button
              type="button"
              onClick={onVoice}
              disabled={voiceChosen}
              title="Die Klangfarbe dieser Stimme für neue Songs übernehmen"
              className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-xs text-q-text-secondary hover:bg-white/10 hover:text-foreground disabled:opacity-50"
            >
              <Mic className="size-3.5" /> {voiceChosen ? "Stimme gewählt" : "Stimme verwenden"}
            </button>
          ) : null}
        </div>
        <div className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
          {rows
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <Fragment key={label}>
                <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
                <span className="min-w-0 break-words text-foreground">{value}</span>
              </Fragment>
            ))}
        </div>
        {song.lyrics && !song.instrumental ? (
          <pre className="max-h-72 overflow-auto rounded-xl bg-black/25 p-3 font-sans text-sm whitespace-pre-wrap text-q-text-secondary">
            {song.lyrics}
          </pre>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onClose}
        title="Einstellungen schließen"
        // long lyrics make the field tall: "Schließen" stays at the top, under the player
        className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#141414] py-3 text-sm text-q-text-tertiary hover:bg-[#1a1a1a] hover:text-q-text-secondary sm:-ml-4 sm:w-[37.5rem] sm:items-start sm:rounded-l-none sm:border-l-0 sm:pt-5 sm:pl-4"
      >
        <X className="size-5" />
        Schließen
      </button>
    </div>
  )
}

function DiceButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} className={ROW_BUTTON}>
      <Dices className="size-4" />
    </button>
  )
}

/** The style cards: a click adds a tag to the style field or takes it out again. */
function StyleCards({ style, onToggle }: { style: string; onToggle: (tag: string) => void }) {
  const chosen = new Set(style.split(",").map((p) => p.trim().toLowerCase()).filter(Boolean))
  return (
    <div className="flex max-h-44 flex-col gap-2 overflow-y-auto rounded-xl border border-white/10 bg-black/20 p-2">
      {STYLE_GROUPS.map((group) => (
        <div key={group.name} className="flex flex-wrap items-center gap-1">
          <span className="w-24 shrink-0 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{group.name}</span>
          {group.tags.map((tag) => (
            <button
              key={tag}
              type="button"
              aria-pressed={chosen.has(tag)}
              onClick={() => onToggle(tag)}
              className={cn(
                "rounded-full border px-2 py-0.5 text-xs",
                chosen.has(tag) ? "border-primary/50 bg-primary/15 text-foreground" : "border-white/10 text-q-text-secondary hover:bg-white/10"
              )}
            >
              {tag}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

/** Voices taken from earlier songs ("Stimme verwenden"): pick one for new songs, or delete it. */
function VoicePicker({ voices, onPick, onRemove }: { voices: Voice[]; onPick: (id: string) => void; onRemove: (id: string) => void }) {
  return (
    <PillSelect
      label="Stimme aus einem früheren Song"
      side="top"
      value=""
      start={<Mic className="size-3.5" />}
      onValueChange={(value) => {
        if (value.startsWith("-")) onRemove(value.slice(1))
        else if (value) onPick(value)
      }}
      options={[
        { value: "", label: "Freie Stimme", selectedLabel: "Stimme", description: "Das Modell wählt die Stimme selbst" },
        ...voices.map((voice) => ({ value: voice.id, label: voice.name, description: "Klangfarbe dieses Songs übernehmen" })),
        ...voices.map((voice) => ({ value: `-${voice.id}`, label: `${voice.name} vergessen`, description: "Die gemerkte Stimme löschen" })),
      ]}
    />
  )
}

function LanguagePicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const current = LANGUAGES.find((l) => l.name === value) ?? LANGUAGES[0]!
  return (
    <PillSelect
      label="Sprache des Gesangs"
      side="top"
      start={<LanguageFlag code={current.code} />}
      value={current.name}
      onValueChange={onChange}
      options={LANGUAGES.map((language) => ({
        value: language.name,
        label: language.name,
        selectedLabel: language.code.toUpperCase(),
        description: `Gesungen wird auf ${language.name}`,
        icon: <LanguageFlag code={language.code} />,
      }))}
    />
  )
}

/** "Melodie summen": hold to record 5 to 30 seconds; the recording's shape and the model
    server's description set prompt, tempo and key. */
function HumButton({ busy, onDone, onError }: { busy: boolean; onDone: (file: File, shape: MelodyShape | null) => void; onError: (text: string) => void }) {
  const recorder = useRef<MediaRecorder | null>(null)
  const started = useRef(0)
  const [recording, setRecording] = useState(false)
  const stop = () => recorder.current?.stop()
  const start = async () => {
    if (recording || busy) return
    if (!navigator.mediaDevices?.getUserMedia) {
      onError("Dieser Browser kann nicht vom Mikrofon aufnehmen.")
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false },
      })
      const rec = new MediaRecorder(stream, { mimeType: "audio/webm" })
      const chunks: Blob[] = []
      rec.ondataavailable = (event) => chunks.push(event.data)
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        setRecording(false)
        const length = (Date.now() - started.current) / 1000
        if (length < HUM_MIN) {
          onError(`Bitte mindestens ${HUM_MIN} Sekunden summen (Knopf gedrückt halten).`)
          return
        }
        const blob = new Blob(chunks, { type: "audio/webm" })
        void blob
          .arrayBuffer()
          .then((buffer) => new AudioContext().decodeAudioData(buffer))
          .then((audio) => measureMelody(audio.getChannelData(0), audio.sampleRate))
          .catch(() => null)
          .then((shape) =>
            onDone(new File([blob], `Melodie ${new Date().toLocaleTimeString("de-DE")}.webm`, { type: "audio/webm" }), shape)
          )
      }
      recorder.current = rec
      started.current = Date.now()
      rec.start()
      setRecording(true)
      window.setTimeout(() => {
        if (rec.state === "recording") rec.stop()
      }, HUM_MAX * 1000)
    } catch {
      onError("Kein Zugriff auf das Mikrofon.")
    }
  }
  return (
    <button
      type="button"
      onPointerDown={() => void start()}
      onPointerUp={stop}
      onPointerLeave={() => {
        if (recording) stop()
      }}
      onKeyDown={(event) => {
        if ((event.key === " " || event.key === "Enter") && !event.repeat) void start()
      }}
      onKeyUp={(event) => {
        if (event.key === " " || event.key === "Enter") stop()
      }}
      disabled={busy}
      title="Melodie summen: gedrückt halten (5–30 s) – Tempo und Tonart werden übernommen"
      aria-label="Melodie summen"
      className={cn(ROW_BUTTON, recording && "animate-pulse bg-red-500/80 text-black hover:bg-red-500", busy && "opacity-40")}
    >
      {recording ? <Square className="size-3.5" /> : busy ? <Loader2 className="size-4 animate-spin" /> : <Mic className="size-4" />}
    </button>
  )
}

/** "Song als Vorlage": a file (or one dropped on the window) – style, tempo and key are taken. */
function FileButton({ busy, onFile }: { busy: boolean; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        title="Song als Vorlage: Stil, Tempo und Tonart übernehmen (oder eine Datei auf das Fenster ziehen)"
        aria-label="Song als Vorlage"
        className={cn(ROW_BUTTON, busy && "opacity-40")}
      >
        <FileAudio className="size-4" />
      </button>
      <input
        ref={input}
        type="file"
        accept="audio/*,video/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) onFile(file)
          event.target.value = ""
        }}
      />
    </>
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
        <span className="font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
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

function SmallSelect({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-sm text-foreground outline-none focus:border-primary/60"
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

function Toggle({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (on: boolean) => void }): ReactNode {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      title={hint}
      className="flex items-center justify-between gap-3 text-left text-xs"
    >
      <span className="font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
      <span className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", on ? "bg-primary" : "bg-white/15")}>
        <span className={cn("absolute top-0.5 size-4 rounded-full bg-white transition-transform", on ? "translate-x-4" : "translate-x-0.5")} />
      </span>
    </button>
  )
}
