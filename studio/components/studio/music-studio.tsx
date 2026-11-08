"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent } from "react"
import {
  Loader2,
  Magnet,
  Mic,
  Pause,
  Play,
  Plus,
  Redo2,
  Repeat,
  Save,
  Scissors,
  Split,
  Square,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  X,
} from "lucide-react"

import {
  loadMusicStudio,
  musicStudioAction,
  startMusicStudioJob,
} from "@/generation/actions"
import { stopMusic, useMusicJob, watchMusic } from "@/lib/studio/music-job"
import type { AssetLibraryItem } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"

import type { Song } from "./music-workspace"

/**
 * Musik › Studio: a multitrack editor in the browser (after studio.js of the "Music Generator" by
 * EdgeBird-Lab, MIT). A project is JSON – tracks, clips, tempo; cutting, playing and mixing
 * happen here with Web Audio, the bridge keeps the media and does the heavy work in its queue:
 * separating tracks (Mel-Band RoFormer, htdemucs_ft), "Neue Stimme" (new lyrics sung over the
 * beat) and "Meine Stimme" (Applio). The mix is rendered here and becomes a song in the library.
 */

export type Track = { id: string; name: string; volume: number; pan: number; mute: boolean; solo: boolean; hall: number; echo: number }
export type Clip = { id: string; medium: string; track: string; start: number; offset: number; length: number; gain: number }
type ProjectData = { bpm: number; beat0: number; tracks: Track[]; clips: Clip[]; lyrics?: string }
type Project = { id: string; name: string; geaendert: number; daten: ProjectData }
export type Medium = { id: string; name: string; art: string; sekunden: number; quelle: string; eltern: string; erstellt: number; url: string }
export type VoiceModel = { id: string; name: string; status: "training" | "bereit" | "fehler"; sekunden: number; epochen: number; f0?: number; erstellt: number; meldung?: string }
export type StudioInfo = { projekte: { id: string; name: string; geaendert: number }[]; medien: Medium[]; stimmmodelle: VoiceModel[]; applio: boolean }
type Range = { start: number; end: number }
type Pending = { id: string; art: "trennen" | "take" | "umwandeln"; clip?: Clip; at?: number; name?: string }

const LANE = 68
const PEAKS_PER_SECOND = 100
const RATE = 48000
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12)
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`

/** 16-bit PCM WAV from an AudioBuffer – what the bridge stores. */
function encodeWav(buffer: AudioBuffer): Blob {
  const channels = Math.min(2, buffer.numberOfChannels)
  const frames = buffer.length
  const data = new DataView(new ArrayBuffer(44 + frames * channels * 2))
  const text = (at: number, value: string) => [...value].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)))
  text(0, "RIFF")
  data.setUint32(4, 36 + frames * channels * 2, true)
  text(8, "WAVEfmt ")
  data.setUint32(16, 16, true)
  data.setUint16(20, 1, true)
  data.setUint16(22, channels, true)
  data.setUint32(24, buffer.sampleRate, true)
  data.setUint32(28, buffer.sampleRate * channels * 2, true)
  data.setUint16(32, channels * 2, true)
  data.setUint16(34, 16, true)
  text(36, "data")
  data.setUint32(40, frames * channels * 2, true)
  const inputs = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c))
  let at = 44
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < channels; c++) {
      const v = Math.max(-1, Math.min(1, inputs[c]![i]!))
      data.setInt16(at, v < 0 ? v * 0x8000 : v * 0x7fff, true)
      at += 2
    }
  return new Blob([data.buffer], { type: "audio/wav" })
}

/** A short room for the reverb send: decaying noise, a little different left and right. */
function hallImpulse(ctx: BaseAudioContext, seconds = 2.2): AudioBuffer {
  const length = Math.round(ctx.sampleRate * seconds)
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const channel = impulse.getChannelData(c)
    for (let i = 0; i < length; i++) channel[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3)
  }
  return impulse
}

/** The sound graph of a project – for playing and (offline) for the mix, so both sound alike.
    Hall and echo are sends per track; the echo repeats on the eighth note of the project's tempo. */
function buildGraph(
  ctx: BaseAudioContext,
  data: ProjectData,
  buffers: Map<string, AudioBuffer>,
  from: number,
  to: number,
  when: number,
  effects: boolean
): AudioBufferSourceNode[] {
  const master = ctx.createGain()
  master.connect(ctx.destination)
  const hall = ctx.createConvolver()
  hall.buffer = hallImpulse(ctx)
  hall.connect(master)
  const delay = ctx.createDelay(4)
  delay.delayTime.value = data.bpm > 0 ? 30 / data.bpm : 0.3
  const feedback = ctx.createGain()
  feedback.gain.value = 0.35
  const tone = ctx.createBiquadFilter()
  tone.type = "lowpass"
  tone.frequency.value = 4500
  delay.connect(tone)
  tone.connect(feedback)
  feedback.connect(delay)
  tone.connect(master)
  const solo = data.tracks.some((t) => t.solo)
  const outs = new Map<string, GainNode>()
  for (const track of data.tracks) {
    const gain = ctx.createGain()
    gain.gain.value = track.mute || (solo && !track.solo) ? 0 : track.volume
    const pan = ctx.createStereoPanner()
    pan.pan.value = track.pan
    gain.connect(pan)
    pan.connect(master)
    if (effects && track.hall > 0) {
      const send = ctx.createGain()
      send.gain.value = track.hall
      pan.connect(send)
      send.connect(hall)
    }
    if (effects && track.echo > 0) {
      const send = ctx.createGain()
      send.gain.value = track.echo
      pan.connect(send)
      send.connect(delay)
    }
    outs.set(track.id, gain)
  }
  const sources: AudioBufferSourceNode[] = []
  for (const clip of data.clips) {
    const buffer = buffers.get(clip.medium)
    const out = outs.get(clip.track)
    const end = clip.start + clip.length
    if (!buffer || !out || end <= from || clip.start >= to) continue
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const gain = ctx.createGain()
    gain.gain.value = clip.gain
    source.connect(gain)
    gain.connect(out)
    const skip = Math.max(0, from - clip.start)
    const length = Math.min(end, to) - Math.max(clip.start, from)
    source.start(when + Math.max(0, clip.start - from), clip.offset + skip, length)
    sources.push(source)
  }
  return sources
}

const projectEnd = (data: ProjectData) => data.clips.reduce((end, c) => Math.max(end, c.start + c.length), 0)

export function MusicStudio({
  songs,
  voices,
  upload,
  onSongSaved,
}: {
  songs: Song[]
  voices: { id: string; name: string }[]
  upload: (file: File) => Promise<AssetLibraryItem>
  onSongSaved: () => void
}) {
  const [info, setInfo] = useState<StudioInfo | null>(null)
  const [project, setProject] = useState<Project | null>(null)
  const [error, setError] = useState("")
  const [selected, setSelected] = useState<string | null>(null)
  const [playhead, setPlayhead] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [range, setRange] = useState<Range | null>(null)
  const [loop, setLoop] = useState(false)
  const [snapOn, setSnapOn] = useState(true)
  const [pps, setPps] = useState(40)
  const [peaks, setPeaks] = useState<Map<string, Float32Array>>(new Map())
  const [steps, setSteps] = useState({ undo: 0, redo: 0 })
  const [pending, setPending] = useState<Pending[]>([])
  const [takeOpen, setTakeOpen] = useState(false)
  const [busy, setBusy] = useState("")
  const undo = useRef<string[]>([])
  const redo = useRef<string[]>([])
  // the project as it is right now, for events that come between two renders
  const projectRef = useRef<Project | null>(null)
  const buffers = useRef(new Map<string, AudioBuffer>())
  const requested = useRef(new Set<string>())
  const ctxRef = useRef<AudioContext | null>(null)
  const sources = useRef<AudioBufferSourceNode[]>([])
  const started = useRef<{ at: number; from: number } | null>(null)
  const frame = useRef(0)
  const saveTimer = useRef(0)
  const lanes = useRef<HTMLDivElement>(null)

  const jobs = useMusicJob((state) => state.jobs)
  const ended = useMusicJob((state) => state.ended)
  const errorText = (caught: unknown) => (caught instanceof Error ? caught.message : String(caught))

  const refresh = useCallback(async () => {
    try {
      setInfo((await loadMusicStudio()) as StudioInfo)
    } catch (caught) {
      setError(errorText(caught))
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(timer)
  }, [refresh])

  const media = useMemo(() => new Map((info?.medien ?? []).map((m) => [m.id, m])), [info])
  const data = project?.daten

  // decode every medium the project uses (once), with its peaks for the waveforms
  useEffect(() => {
    projectRef.current = project
  }, [project])

  useEffect(() => {
    if (!data) return
    for (const clip of data.clips) {
      const medium = media.get(clip.medium)
      if (!medium || requested.current.has(medium.id)) continue
      requested.current.add(medium.id)
      ctxRef.current ??= new AudioContext({ sampleRate: RATE })
      const ctx = ctxRef.current
      fetch(medium.url, { cache: "no-store" })
        .then((r) => r.arrayBuffer())
        .then((bytes) => ctx.decodeAudioData(bytes))
        .then((buffer) => {
          buffers.current.set(medium.id, buffer)
          const count = Math.ceil(buffer.duration * PEAKS_PER_SECOND)
          const out = new Float32Array(count)
          const step = Math.max(1, Math.floor(buffer.sampleRate / PEAKS_PER_SECOND))
          const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
          for (let i = 0; i < count; i++) {
            let max = 0
            for (let k = i * step; k < Math.min(buffer.length, (i + 1) * step); k += 4)
              for (const ch of channels) max = Math.max(max, Math.abs(ch[k]!))
            out[i] = max
          }
          setPeaks((all) => new Map(all).set(medium.id, out))
        })
        .catch(() => {
          requested.current.delete(medium.id)
          setError(`„${medium.name}“ ließ sich nicht laden.`)
        })
    }
  }, [data, media])

  const persist = useCallback((next: Project) => {
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      void musicStudioAction({ aktion: "speichern", id: next.id, daten: next.daten }).catch((caught: unknown) =>
        setError(errorText(caught))
      )
    }, 600)
  }, [])

  const show = useCallback(
    (next: Project) => {
      projectRef.current = next
      setProject(next)
      persist(next)
      setSteps({ undo: undo.current.length, redo: redo.current.length })
    },
    [persist]
  )

  /** every change goes through here: undo step, save soon */
  const edit = useCallback(
    (change: (d: ProjectData) => ProjectData) => {
      const current = projectRef.current
      if (!current) return
      undo.current = [...undo.current, JSON.stringify(current.daten)].slice(-100)
      redo.current = []
      show({ ...current, daten: change(current.daten) })
    },
    [show]
  )

  const restore = (from: React.MutableRefObject<string[]>, to: React.MutableRefObject<string[]>) => {
    const current = projectRef.current
    const snap = from.current.at(-1)
    if (!current || !snap) return
    from.current = from.current.slice(0, -1)
    to.current = [...to.current, JSON.stringify(current.daten)]
    show({ ...current, daten: JSON.parse(snap) as ProjectData })
  }

  // ------------------------------------------------------------------ playing
  const stopSources = () => {
    for (const s of sources.current)
      try {
        s.stop()
      } catch {
        // already ended
      }
    sources.current = []
    cancelAnimationFrame(frame.current)
  }

  const position = () => {
    const ctx = ctxRef.current
    return started.current && ctx ? started.current.from + (ctx.currentTime - started.current.at) : playhead
  }

  const startAt = (from: number) => {
    if (!data) return
    ctxRef.current ??= new AudioContext({ sampleRate: RATE })
    const ctx = ctxRef.current
    void ctx.resume()
    stopSources()
    const end = loop && range ? range.end : projectEnd(data)
    const begin = loop && range && (from < range.start || from >= range.end) ? range.start : from >= end ? 0 : from
    const when = ctx.currentTime + 0.05
    sources.current = buildGraph(ctx, data, buffers.current, begin, end, when, true)
    started.current = { at: when, from: begin }
    setPlaying(true)
    const tick = () => {
      const t = position()
      if (t >= end) {
        if (loop && range) return startAt(range.start)
        stopSources()
        started.current = null
        setPlaying(false)
        setPlayhead(end)
        return
      }
      setPlayhead(Math.max(begin, t))
      frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }

  const pause = () => {
    const t = position()
    stopSources()
    started.current = null
    setPlaying(false)
    setPlayhead(t)
  }

  // mixer changes are heard at once: play on from where it is
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => startAt(position()), 0)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.tracks])

  useEffect(() => () => stopSources(), [])

  // ------------------------------------------------------------------ the grid
  const beat = data && data.bpm > 0 ? 60 / data.bpm : 0
  const snap = (t: number, exceptClip?: string) => {
    if (!snapOn || !data) return Math.max(0, t)
    const tolerance = 8 / pps
    const points = [playhead, ...data.clips.filter((c) => c.id !== exceptClip).flatMap((c) => [c.start, c.start + c.length])]
    for (const p of points) if (Math.abs(p - t) < tolerance) return p
    if (beat) {
      const grid = data.beat0 + Math.round((t - data.beat0) / beat) * beat
      if (Math.abs(grid - t) < tolerance * 2) return Math.max(0, grid)
    }
    return Math.max(0, t)
  }

  // ------------------------------------------------------------------ project actions
  const openProject = (id: string) =>
    musicStudioAction({ aktion: "laden", id })
      .then((answer) => {
        pause()
        undo.current = []
        redo.current = []
        setSteps({ undo: 0, redo: 0 })
        projectRef.current = answer as Project
        setProject(answer as Project)
        setSelected(null)
        setRange(null)
        setPlayhead(0)
      })
      .catch((caught: unknown) => setError(errorText(caught)))

  const newProject = (song?: string) => {
    setBusy(song ? "legt das Projekt an und misst das Tempo …" : "")
    musicStudioAction({ aktion: "neu", song })
      .then(async (answer) => {
        await refresh()
        projectRef.current = answer as Project
        setProject(answer as Project)
        undo.current = []
        redo.current = []
        setSteps({ undo: 0, redo: 0 })
        setPlayhead(0)
      })
      .catch((caught: unknown) => setError(errorText(caught)))
      .finally(() => setBusy(""))
  }

  const addMedium = (medium: Medium, at = playhead) => {
    setInfo((current) => current && { ...current, medien: [medium, ...current.medien.filter((m) => m.id !== medium.id)] })
    edit((d) => {
      const track: Track = { id: newId(), name: medium.name, volume: 1, pan: 0, mute: false, solo: false, hall: 0, echo: 0 }
      return {
        ...d,
        tracks: [...d.tracks, track],
        clips: [...d.clips, { id: newId(), medium: medium.id, track: track.id, start: at, offset: 0, length: medium.sekunden, gain: 1 }],
      }
    })
  }

  const fromSong = (songId: string) =>
    musicStudioAction({ aktion: "medium-song", song: songId })
      .then((answer) => addMedium(answer as Medium))
      .catch((caught: unknown) => setError(errorText(caught)))

  const fromFile = (file: File, name: string) => {
    setBusy(`lädt „${name}“ hoch …`)
    upload(file)
      .then((item) => musicStudioAction({ aktion: "medium-upload", datei_url: item.src, name }))
      .then((answer) => addMedium(answer as Medium))
      .catch((caught: unknown) => setError(errorText(caught)))
      .finally(() => setBusy(""))
  }

  // ------------------------------------------------------------------ queued work
  const queue = (body: Record<string, unknown>, next: Omit<Pending, "id">, label: string) =>
    startMusicStudioJob(body)
      .then((answer) => {
        const id = (answer as { id: string }).id
        setPending((all) => [...all, { ...next, id }])
        watchMusic(id, next.art, label)
      })
      .catch((caught: unknown) => setError(errorText(caught)))

  const seen = useRef(0)
  useEffect(() => {
    if (!ended || ended.count === seen.current) return
    seen.current = ended.count
    const job = ended.job
    const mine = pending.find((p) => p.id === job.id)
    if (!mine) return
    window.setTimeout(() => {
      setPending((all) => all.filter((p) => p.id !== job.id))
      if (job.status === "failed") setError(job.fehler ?? "Der Auftrag hat nicht geklappt.")
      if (job.status !== "completed") return
      void refresh()
      const result = job.ergebnis as { medien?: Medium[]; medium?: Medium; versatz?: number }
      if (mine.art === "trennen" && mine.clip && result.medien) {
        const source = mine.clip
        edit((d) => {
          const made = result.medien!.map((m) => ({
            track: { id: newId(), name: m.name, volume: 1, pan: 0, mute: false, solo: false, hall: 0, echo: 0 },
            clip: { ...source, id: newId(), medium: m.id },
          }))
          // the song itself goes quiet: the separated tracks together are the song
          return {
            ...d,
            tracks: [...d.tracks.map((t) => (t.id === source.track ? { ...t, mute: true } : t)), ...made.map((x) => x.track)],
            clips: [...d.clips, ...made.map((x) => ({ ...x.clip, track: x.track.id }))],
          }
        })
      } else if (result.medium) {
        const medium = result.medium
        setInfo((current) => current && { ...current, medien: [medium, ...current.medien] })
        if (mine.art === "umwandeln" && mine.clip) {
          const source = mine.clip
          edit((d) => {
            const track: Track = { id: newId(), name: medium.name, volume: 1, pan: 0, mute: false, solo: false, hall: 0, echo: 0 }
            return {
              ...d,
              tracks: [...d.tracks.map((t) => (t.id === source.track ? { ...t, mute: true } : t)), track],
              clips: [...d.clips, { ...source, id: newId(), medium: medium.id, track: track.id }],
            }
          })
        } else addMedium(medium, Math.max(0, (mine.at ?? 0) + (result.versatz ?? 0)))
      }
    }, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended])

  const separate = (parts: 2 | 4) => {
    const clip = data?.clips.find((c) => c.id === selected)
    if (!clip) return
    void queue({ art: "trennen", medium: clip.medium, teile: parts }, { art: "trennen", clip }, "Spuren trennen")
  }

  /** the audible tracks (or the selection) mixed down – as the beat for "Neue Stimme" or the export */
  const render = async (from: number, to: number, effects: boolean) => {
    if (!data) throw new Error("Kein Projekt")
    const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil((to - from) * RATE)), RATE)
    buildGraph(ctx, data, buffers.current, from, to, 0, effects)
    return encodeWav(await ctx.startRendering())
  }

  const exportSong = async () => {
    if (!data || !project) return
    setBusy("rendert die Abmischung …")
    try {
      const blob = await render(range?.start ?? 0, range?.end ?? projectEnd(data), true)
      const item = await upload(new File([blob], `${project.name}.wav`, { type: "audio/wav" }))
      await musicStudioAction({ aktion: "export", id: project.id, datei_url: item.src, titel: project.name })
      onSongSaved()
      setBusy("")
      setError("")
    } catch (caught) {
      setBusy("")
      setError(errorText(caught))
    }
  }

  const startTake = async (form: { lyrics: string; stil: string; sprache: string; stimme: string }) => {
    if (!data || !project) return
    setTakeOpen(false)
    setBusy("mischt den Beat …")
    try {
      const from = range?.start ?? 0
      const to = range?.end ?? projectEnd(data)
      const blob = await render(from, to, false)
      const item = await upload(new File([blob], "beat.wav", { type: "audio/wav" }))
      setBusy("")
      edit((d) => ({ ...d, lyrics: form.lyrics }))
      const count = data.tracks.filter((t) => t.name.startsWith("Neue Stimme")).length + 1
      await queue(
        { art: "take", beat_url: item.src, lyrics: form.lyrics, stil: form.stil, sprache: form.sprache, stimme: form.stimme, bpm: Math.round(data.bpm), name: `Neue Stimme ${count}` },
        { art: "take", at: from },
        "Neue Stimme"
      )
    } catch (caught) {
      setBusy("")
      setError(errorText(caught))
    }
  }

  // ------------------------------------------------------------------ editing clips
  const selectedClip = data?.clips.find((c) => c.id === selected) ?? null

  const split = () => {
    const clip = selectedClip
    if (!clip || playhead <= clip.start || playhead >= clip.start + clip.length) return
    const cut = playhead - clip.start
    edit((d) => ({
      ...d,
      clips: d.clips.flatMap((c) =>
        c.id === clip.id
          ? [
              { ...c, length: cut },
              { ...c, id: newId(), start: playhead, offset: c.offset + cut, length: c.length - cut },
            ]
          : [c]
      ),
    }))
  }

  const removeSelected = () => {
    if (!selected) return
    edit((d) => ({ ...d, clips: d.clips.filter((c) => c.id !== selected) }))
    setSelected(null)
  }

  const duplicate = () => {
    const clip = selectedClip
    if (!clip) return
    const copy = { ...clip, id: newId(), start: clip.start + clip.length }
    edit((d) => ({ ...d, clips: [...d.clips, copy] }))
    setSelected(copy.id)
  }

  /** a range cut out of every track; what follows moves up */
  const cutRange = () => {
    if (!range) return
    const { start, end } = range
    const span = end - start
    edit((d) => ({
      ...d,
      clips: d.clips.flatMap((c) => {
        const cEnd = c.start + c.length
        if (cEnd <= start) return [c]
        if (c.start >= end) return [{ ...c, start: c.start - span }]
        const parts: Clip[] = []
        if (c.start < start) parts.push({ ...c, length: start - c.start })
        if (cEnd > end) parts.push({ ...c, id: newId(), start, offset: c.offset + (end - c.start), length: cEnd - end })
        return parts
      }),
    }))
    setRange(null)
    setLoop(false)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || !data) return
      if (event.code === "Space") {
        event.preventDefault()
        if (playing) pause()
        else startAt(playhead)
      } else if (event.key === "s" || event.key === "S") split()
      else if (event.key === "Delete" || event.key === "Backspace") removeSelected()
      else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault()
        if (event.shiftKey) restore(redo, undo)
        else restore(undo, redo)
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") restore(redo, undo)
      else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
        event.preventDefault()
        duplicate()
      } else if (event.key === "l" || event.key === "L") setLoop((on) => !on && !!range)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  /** move a clip (also to another track) or trim it at one of its edges */
  const dragClip = (event: ReactPointerEvent<HTMLDivElement>, clip: Clip) => {
    event.stopPropagation()
    setSelected(clip.id)
    const box = event.currentTarget.getBoundingClientRect()
    const zone = event.clientX - box.left < 8 ? "links" : box.right - event.clientX < 8 ? "rechts" : "mitte"
    const x0 = event.clientX
    const before = JSON.stringify(data)
    let moved = false
    const tracks = data!.tracks
    const move = (e: PointerEvent) => {
      const dt = (e.clientX - x0) / pps
      if (!moved && Math.abs(e.clientX - x0) < 3) return
      moved = true
      const current = projectRef.current
      if (!current) return
      {
        const medium = media.get(clip.medium)
        const clips = current.daten.clips.map((c) => {
          if (c.id !== clip.id) return c
          if (zone === "mitte") {
            const lanesBox = lanes.current?.getBoundingClientRect()
            const row = lanesBox ? Math.floor((e.clientY - lanesBox.top) / LANE) : -1
            const track = tracks[row]?.id ?? c.track
            return { ...c, start: snap(clip.start + dt, clip.id), track }
          }
          if (zone === "links") {
            const start = Math.min(clip.start + clip.length - 0.1, Math.max(clip.start - clip.offset, snap(clip.start + dt, clip.id)))
            return { ...c, start, offset: clip.offset + (start - clip.start), length: clip.length - (start - clip.start) }
          }
          const end = Math.max(clip.start + 0.1, Math.min(clip.start - clip.offset + (medium?.sekunden ?? Infinity), snap(clip.start + clip.length + dt, clip.id)))
          return { ...c, length: end - clip.start }
        })
        projectRef.current = { ...current, daten: { ...current.daten, clips } }
        setProject(projectRef.current)
      }
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      if (!moved || !projectRef.current) return
      undo.current = [...undo.current, before].slice(-100)
      redo.current = []
      show(projectRef.current)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  /** on the ruler: a click sets the playhead, a drag marks a range (for loop, cut, Neue Stimme, export) */
  const dragRuler = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const at = (x: number) => snap((x - box.left) / pps)
    const t0 = at(event.clientX)
    let marked = false
    const move = (e: PointerEvent) => {
      const t = at(e.clientX)
      if (Math.abs(t - t0) * pps < 4) return
      marked = true
      setRange({ start: Math.min(t0, t), end: Math.max(t0, t) })
    }
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      if (!marked) {
        setRange(null)
        setLoop(false)
        const t = at(e.clientX)
        if (playing) startAt(t)
        else setPlayhead(t)
      }
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  const setTrack = (id: string, change: Partial<Track>) =>
    edit((d) => ({ ...d, tracks: d.tracks.map((t) => (t.id === id ? { ...t, ...change } : t)) }))

  const end = data ? Math.max(projectEnd(data), playhead) + 8 : 30
  const width = Math.ceil(end * pps)
  const studioJobs = jobs.filter((j) => pending.some((p) => p.id === j.id))
  const models = (info?.stimmmodelle ?? []).filter((m) => m.status === "bereit")
  const button = "flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-xs text-q-text-secondary hover:bg-white/10 hover:text-foreground disabled:opacity-40"

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={project?.id ?? ""}
          onChange={(event) => (event.target.value ? void openProject(event.target.value) : undefined)}
          aria-label="Projekt"
          className="max-w-56 rounded-full border border-white/10 bg-black/25 px-3 py-1 text-sm text-foreground outline-none"
        >
          <option value="">{info?.projekte.length ? "Projekt wählen …" : "Noch kein Projekt"}</option>
          {(info?.projekte ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          value=""
          onChange={(event) => (event.target.value ? newProject(event.target.value === "-" ? undefined : event.target.value) : undefined)}
          aria-label="Neues Projekt"
          className="rounded-full border border-white/10 bg-black/25 px-3 py-1 text-sm text-q-text-secondary outline-none"
        >
          <option value="">+ Neues Projekt …</option>
          <option value="-">leer</option>
          {songs.map((s) => (
            <option key={s.id} value={s.id}>
              aus „{s.titel || s.stil.split(",")[0]}{s.version ? ` ${s.version}` : ""}“
            </option>
          ))}
        </select>
        {project ? (
          <>
            <input
              value={project.name}
              onChange={(event) => setProject({ ...project, name: event.target.value.slice(0, 80) })}
              onBlur={() => void musicStudioAction({ aktion: "umbenennen", id: project.id, name: project.name }).then(() => refresh())}
              aria-label="Name des Projekts"
              className="w-44 rounded-full border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-foreground outline-none hover:border-white/10 focus:border-primary/50"
            />
            <button
              type="button"
              className={button}
              onClick={() => {
                if (!window.confirm(`Projekt „${project.name}“ löschen? Die Songs der Bibliothek bleiben.`)) return
                pause()
                void musicStudioAction({ aktion: "loeschen", id: project.id }).then((answer) => {
                  setInfo(answer as StudioInfo)
                  setProject(null)
                })
              }}
            >
              <Trash2 className="size-3.5" /> Projekt löschen
            </button>
          </>
        ) : null}
        {busy ? (
          <span className="flex items-center gap-1.5 text-xs text-q-text-secondary">
            <Loader2 className="size-3.5 animate-spin" /> {busy}
          </span>
        ) : null}
        {error ? (
          <span className="flex items-center gap-1 text-xs text-red-300" role="alert">
            {error}
            <button type="button" onClick={() => setError("")} aria-label="Meldung schließen">
              <X className="size-3" />
            </button>
          </span>
        ) : null}
      </div>

      {!project || !data ? (
        <div className="flex flex-1 items-center justify-center rounded-[26px] border border-white/10 bg-[#151515] p-8 text-center text-sm text-q-text-tertiary">
          Ein Projekt aus einem Song der Bibliothek anlegen (oben „+ Neues Projekt“) – dann Spuren trennen, schneiden, mit Hall
          und Echo abmischen, eine neue Stimme über den Beat singen lassen und als neuen Song speichern.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => (playing ? pause() : startAt(playhead))}
              aria-label={playing ? "Anhalten" : "Abspielen"}
              className="flex size-9 items-center justify-center rounded-full bg-primary text-black hover:brightness-110"
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                pause()
                setPlayhead(range?.start ?? 0)
              }}
              aria-label="Zum Anfang"
              className="flex size-9 items-center justify-center rounded-full border border-white/10 text-q-text-secondary hover:bg-white/10"
            >
              <Square className="size-3.5" />
            </button>
            <span className="w-28 font-mono text-sm text-foreground tabular-nums">{clock(playhead)}</span>
            <label className="flex items-center gap-1 text-xs text-q-text-secondary">
              BPM
              <input
                type="number"
                min={40}
                max={240}
                step={0.01}
                value={data.bpm || ""}
                onChange={(event) => edit((d) => ({ ...d, bpm: Number(event.target.value) || 0 }))}
                className="w-20 rounded-lg border border-white/10 bg-black/25 px-2 py-0.5 text-sm text-foreground outline-none"
              />
            </label>
            <button type="button" aria-pressed={snapOn} onClick={() => setSnapOn((on) => !on)} className={cn(button, snapOn && "border-primary/50 text-foreground")} title="Am Takt und an Clip-Kanten einrasten">
              <Magnet className="size-3.5" /> Raster
            </button>
            <button type="button" aria-pressed={loop} disabled={!range} onClick={() => setLoop((on) => !on)} className={cn(button, loop && "border-primary/50 text-foreground")} title="Bereich wiederholen (L)">
              <Repeat className="size-3.5" /> Loop
            </button>
            <button type="button" disabled={!range} onClick={cutRange} className={button} title="Markierten Bereich aus allen Spuren herausschneiden">
              <Scissors className="size-3.5" /> Bereich raus
            </button>
            <label className="flex items-center gap-1 text-xs text-q-text-secondary">
              Zoom
              <input type="range" min={10} max={200} value={pps} onChange={(event) => setPps(Number(event.target.value))} className="w-24 accent-[var(--primary)]" />
            </label>
            <span className="mx-1 h-5 w-px bg-white/10" />
            <button type="button" disabled={!steps.undo} onClick={() => restore(undo, redo)} className={button} title="Rückgängig (Strg+Z)">
              <Undo2 className="size-3.5" />
            </button>
            <button type="button" disabled={!steps.redo} onClick={() => restore(redo, undo)} className={button} title="Wiederholen (Strg+Umschalt+Z)">
              <Redo2 className="size-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!selectedClip} onClick={split} className={button} title="Ausgewählten Clip am Abspielkopf teilen (S)">
              <Split className="size-3.5" /> Teilen
            </button>
            <button type="button" disabled={!selectedClip} onClick={removeSelected} className={button}>
              <Trash2 className="size-3.5" /> Clip löschen
            </button>
            <button type="button" disabled={!selectedClip} onClick={() => separate(2)} className={button} title="Gesang und Beat trennen (Mel-Band RoFormer)">
              <Wand2 className="size-3.5" /> Gesang | Beat
            </button>
            <button type="button" disabled={!selectedClip} onClick={() => separate(4)} className={button} title="Gesang, Schlagzeug, Bass, Instrumente (RoFormer + htdemucs_ft)">
              <Wand2 className="size-3.5" /> 4 Spuren
            </button>
            <button type="button" onClick={() => setTakeOpen((open) => !open)} className={cn(button, takeOpen && "border-primary/50 text-foreground")} title="Einen neuen Text über den Beat singen lassen">
              <Mic className="size-3.5" /> Neue Stimme
            </button>
            {models.length ? (
              <select
                value=""
                disabled={!selectedClip}
                onChange={(event) => {
                  const clip = selectedClip
                  if (!clip || !event.target.value) return
                  const [model, pitch] = event.target.value.split("|")
                  void queue({ art: "umwandeln", medium: clip.medium, modell: model, tonhoehe: pitch }, { art: "umwandeln", clip }, "Meine Stimme")
                }}
                aria-label="Meine Stimme: ausgewählten Gesang umwandeln"
                className="rounded-full border border-white/10 bg-black/25 px-3 py-1 text-xs text-q-text-secondary outline-none disabled:opacity-40"
              >
                <option value="">Meine Stimme …</option>
                {models.flatMap((m) =>
                  [["auto", "Oktave automatisch"], ["0", "wie gesungen"], ["-12", "eine Oktave tiefer"], ["12", "eine Oktave höher"]].map(([p, label]) => (
                    <option key={`${m.id}|${p}`} value={`${m.id}|${p}`}>
                      {m.name}: {label}
                    </option>
                  ))
                )}
              </select>
            ) : null}
            <select
              value=""
              onChange={(event) => {
                if (event.target.value) void fromSong(event.target.value)
              }}
              aria-label="Song als Spur hinzufügen"
              className="rounded-full border border-white/10 bg-black/25 px-3 py-1 text-xs text-q-text-secondary outline-none"
            >
              <option value="">+ Song als Spur …</option>
              {songs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.titel || s.stil.split(",")[0]} {s.version}
                </option>
              ))}
            </select>
            <FileAdd onFile={(file) => fromFile(file, file.name.replace(/\.[^.]+$/, ""))} />
            <Recorder onDone={(file) => fromFile(file, `Aufnahme ${new Date().toLocaleTimeString("de-DE")}`)} onError={setError} />
            <button type="button" onClick={() => void exportSong()} className="ml-auto flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-black hover:brightness-110" title={range ? "Nur den markierten Bereich als neuen Song speichern" : "Die ganze Abmischung als neuen Song in die Bibliothek"}>
              <Save className="size-4" /> {range ? "Bereich als Song" : "Als Song speichern"}
            </button>
          </div>

          {takeOpen ? (
            <TakeForm
              lyrics={data.lyrics ?? ""}
              voices={voices}
              range={range}
              onCancel={() => setTakeOpen(false)}
              onStart={(form) => void startTake(form)}
            />
          ) : null}

          {studioJobs.length ? (
            <div className="flex flex-wrap gap-2">
              {studioJobs.map((job) => (
                <span key={job.id} className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 py-1 pr-1 pl-3 text-xs text-q-text-secondary">
                  <Loader2 className={cn("size-3.5", job.status === "in_progress" && "animate-spin")} />
                  {job.titel}: {job.status === "in_progress" ? (job.schritt ?? "läuft") : `wartet${job.platz ? ` (Platz ${job.platz})` : ""}`}
                  {job.sekunden ? ` · ${job.sekunden} s` : ""}
                  <button type="button" onClick={() => stopMusic(job.id)} aria-label="Abbrechen" className="flex size-5 items-center justify-center rounded-full hover:bg-white/10">
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <div className="flex min-h-0 flex-1 overflow-hidden rounded-[22px] border border-white/10 bg-[#151515]">
            <div className="flex w-60 shrink-0 flex-col border-r border-white/10">
              <div className="h-7 border-b border-white/10" />
              {data.tracks.map((track) => (
                <TrackHead
                  key={track.id}
                  track={track}
                  onChange={(change) => setTrack(track.id, change)}
                  onRemove={() =>
                    edit((d) => ({ ...d, tracks: d.tracks.filter((t) => t.id !== track.id), clips: d.clips.filter((c) => c.track !== track.id) }))
                  }
                />
              ))}
              <button
                type="button"
                onClick={() => edit((d) => ({ ...d, tracks: [...d.tracks, { id: newId(), name: `Spur ${d.tracks.length + 1}`, volume: 1, pan: 0, mute: false, solo: false, hall: 0, echo: 0 }] }))}
                className="flex items-center gap-1.5 px-3 py-2 text-xs text-q-text-tertiary hover:text-foreground"
              >
                <Plus className="size-3.5" /> Spur
              </button>
            </div>
            <div className="min-w-0 flex-1 overflow-auto">
              <div className="relative" style={{ width }}>
                <Ruler width={width} pps={pps} data={data} range={range} onPointerDown={dragRuler} />
                <div
                  ref={lanes}
                  className="relative"
                  style={{ height: data.tracks.length * LANE }}
                  onPointerDown={(event) => {
                    setSelected(null)
                    const box = event.currentTarget.getBoundingClientRect()
                    const t = snap((event.clientX - box.left) / pps)
                    if (playing) startAt(t)
                    else setPlayhead(t)
                  }}
                >
                  {data.tracks.map((track, row) => (
                    <div key={track.id} className="absolute inset-x-0 border-b border-white/5" style={{ top: row * LANE, height: LANE }} />
                  ))}
                  {beat
                    ? Array.from({ length: Math.ceil(end / (beat * 4)) + 1 }, (_, i) => (
                        <div key={i} className="pointer-events-none absolute inset-y-0 w-px bg-white/[0.04]" style={{ left: (data.beat0 + i * beat * 4) * pps }} />
                      ))
                    : null}
                  {data.clips.map((clip) => {
                    const row = data.tracks.findIndex((t) => t.id === clip.track)
                    if (row < 0) return null
                    const track = data.tracks[row]!
                    return (
                      <ClipView
                        key={clip.id}
                        clip={clip}
                        name={media.get(clip.medium)?.name ?? "…"}
                        peaks={peaks.get(clip.medium)}
                        pps={pps}
                        top={row * LANE}
                        selected={clip.id === selected}
                        quiet={track.mute || (data.tracks.some((t) => t.solo) && !track.solo)}
                        onPointerDown={(event) => dragClip(event, clip)}
                      />
                    )
                  })}
                  {range ? (
                    <div className="pointer-events-none absolute inset-y-0 bg-primary/10" style={{ left: range.start * pps, width: (range.end - range.start) * pps }} />
                  ) : null}
                </div>
                <div className="pointer-events-none absolute top-0 bottom-0 w-px bg-primary" style={{ left: playhead * pps }} />
              </div>
            </div>
          </div>
          <p className="text-[11px] text-q-text-tertiary">
            Leertaste spielt · S teilt · Entf löscht · Strg+Z / Strg+Umschalt+Z · Strg+D verdoppelt · auf dem Lineal ziehen markiert einen
            Bereich (L = Loop) · Clips an den Rändern ziehen kürzt sie
          </p>
        </>
      )}
    </div>
  )
}

function Ruler({ width, pps, data, range, onPointerDown }: { width: number; pps: number; data: ProjectData; range: Range | null; onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void }) {
  const beat = data.bpm > 0 ? 60 / data.bpm : 0
  const bar = beat * 4
  const marks = bar ? Array.from({ length: Math.ceil(width / pps / bar) + 1 }, (_, i) => data.beat0 + i * bar) : Array.from({ length: Math.ceil(width / pps / 5) + 1 }, (_, i) => i * 5)
  const every = Math.max(1, Math.ceil(40 / ((bar || 5) * pps)))
  return (
    <div onPointerDown={onPointerDown} className="relative h-7 cursor-text border-b border-white/10 bg-black/20 select-none" style={{ width }}>
      {marks.map((t, i) =>
        i % every ? null : (
          <span key={i} className="absolute top-0 h-full border-l border-white/15 pl-1 text-[10px] leading-7 text-q-text-tertiary" style={{ left: t * pps }}>
            {bar ? i + 1 : `${t} s`}
          </span>
        )
      )}
      {range ? <div className="absolute inset-y-0 bg-primary/25" style={{ left: range.start * pps, width: (range.end - range.start) * pps }} /> : null}
    </div>
  )
}

function ClipView({ clip, name, peaks, pps, top, selected, quiet, onPointerDown }: {
  clip: Clip; name: string; peaks?: Float32Array; pps: number; top: number; selected: boolean; quiet: boolean
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const width = Math.max(4, Math.round(clip.length * pps))
  useEffect(() => {
    const el = canvas.current
    if (!el || !peaks?.length) return
    const ratio = window.devicePixelRatio || 1
    const w = Math.min(width, 6000)
    el.width = Math.round(w * ratio)
    el.height = Math.round((LANE - 22) * ratio)
    const g = el.getContext("2d")
    if (!g) return
    g.scale(ratio, ratio)
    g.fillStyle = "rgba(200, 255, 80, 0.55)"
    const h = LANE - 22
    for (let x = 0; x < w; x++) {
      const t = clip.offset + (x / w) * clip.length
      const v = peaks[Math.min(peaks.length - 1, Math.floor(t * PEAKS_PER_SECOND))] ?? 0
      const bar = Math.max(1, v * h)
      g.fillRect(x, (h - bar) / 2, 1, bar)
    }
  }, [peaks, width, clip.offset, clip.length])
  return (
    <div
      onPointerDown={onPointerDown}
      className={cn(
        "absolute flex cursor-grab flex-col overflow-hidden rounded-lg border bg-white/[0.06] select-none active:cursor-grabbing",
        selected ? "border-primary" : "border-white/15",
        quiet && "opacity-40"
      )}
      style={{ left: clip.start * pps, width, top: top + 3, height: LANE - 6 }}
      title={name}
    >
      <span className="truncate px-1.5 pt-0.5 text-[10px] text-foreground/80">{name}</span>
      <canvas ref={canvas} className="pointer-events-none" style={{ width: Math.min(width, 6000), height: LANE - 22 }} />
      <span className="absolute inset-y-0 left-0 w-2 cursor-ew-resize" />
      <span className="absolute inset-y-0 right-0 w-2 cursor-ew-resize" />
    </div>
  )
}

function TrackHead({ track, onChange, onRemove }: { track: Track; onChange: (change: Partial<Track>) => void; onRemove: () => void }) {
  const small = (label: string, value: number, min: number, max: number, key: "volume" | "pan" | "hall" | "echo") => (
    <label className="flex items-center gap-1 text-[10px] text-q-text-tertiary" title={label}>
      {label.slice(0, 3)}
      <input type="range" min={min} max={max} step={0.01} value={value} onChange={(event) => onChange({ [key]: Number(event.target.value) })} className="w-12 accent-[var(--primary)]" />
    </label>
  )
  const toggle = (on: boolean) => cn("flex size-5 items-center justify-center rounded text-[10px] font-bold", on ? "bg-primary text-black" : "bg-white/10 text-q-text-secondary hover:bg-white/20")
  return (
    <div className="flex shrink-0 flex-col justify-center gap-1 border-b border-white/5 px-2" style={{ height: LANE }}>
      <div className="flex items-center gap-1">
        <input value={track.name} onChange={(event) => onChange({ name: event.target.value.slice(0, 60) })} aria-label="Name der Spur" className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none" />
        <button type="button" aria-pressed={track.mute} onClick={() => onChange({ mute: !track.mute })} className={toggle(track.mute)} title="Stumm">
          M
        </button>
        <button type="button" aria-pressed={track.solo} onClick={() => onChange({ solo: !track.solo })} className={toggle(track.solo)} title="Solo">
          S
        </button>
        <button type="button" onClick={onRemove} className="flex size-5 items-center justify-center rounded text-q-text-tertiary hover:bg-white/10 hover:text-red-300" aria-label="Spur löschen">
          <X className="size-3" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-2">
        {small("Lautstärke", track.volume, 0, 1.5, "volume")}
        {small("Panorama", track.pan, -1, 1, "pan")}
        {small("Hall", track.hall, 0, 1, "hall")}
        {small("Echo", track.echo, 0, 1, "echo")}
      </div>
    </div>
  )
}

/** "Neue Stimme": new lyrics sung over the beat (the marked range, or the whole project). */
function TakeForm({ lyrics, voices, range, onCancel, onStart }: {
  lyrics: string; voices: { id: string; name: string }[]; range: Range | null
  onCancel: () => void; onStart: (form: { lyrics: string; stil: string; sprache: string; stimme: string }) => void
}) {
  const [text, setText] = useState(lyrics)
  const [style, setStyle] = useState("vocals, pop")
  const [language, setLanguage] = useState("Deutsch")
  const [voice, setVoice] = useState("")
  const field = "rounded-xl border border-white/10 bg-black/25 px-3 py-1.5 text-sm text-foreground outline-none focus:border-primary/60"
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <p className="text-xs text-q-text-secondary">
        Der neue Text wird im gemessenen Tempo des Beats gesungen, abgetrennt und taktgenau angelegt –
        {range ? ` über den markierten Bereich (${clock(range.start)} bis ${clock(range.end)}).` : " über das ganze Projekt (oder vorher auf dem Lineal einen Bereich markieren)."}
      </p>
      <textarea value={text} onChange={(event) => setText(event.target.value.slice(0, 8000))} rows={5} placeholder={"[Verse]\n…\n\n[Chorus]\n…"} aria-label="Neuer Songtext" className={cn(field, "font-mono")} />
      <div className="flex flex-wrap items-center gap-2">
        <input value={style} onChange={(event) => setStyle(event.target.value.slice(0, 300))} aria-label="Stil der Stimme" placeholder="Stil, z. B. female vocals, soul" className={cn(field, "w-64")} />
        <select value={language} onChange={(event) => setLanguage(event.target.value)} aria-label="Sprache" className={field}>
          {["Deutsch", "Englisch", "Französisch", "Spanisch", "Italienisch"].map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <select value={voice} onChange={(event) => setVoice(event.target.value)} aria-label="Stimme" className={field}>
          <option value="">freie Stimme</option>
          {voices.map((v) => (
            <option key={v.id} value={v.id}>
              Stimme: {v.name}
            </option>
          ))}
        </select>
        <span className="ml-auto flex gap-2">
          <button type="button" onClick={onCancel} className="rounded-full border border-white/10 px-3 py-1 text-xs text-q-text-secondary hover:bg-white/10">
            Abbrechen
          </button>
          <button
            type="button"
            disabled={!text.replace(/\[[^\]]*\]/g, "").trim()}
            onClick={() => onStart({ lyrics: text, stil: style, sprache: language, stimme: voice })}
            className="rounded-full bg-primary px-4 py-1 text-xs font-semibold text-black hover:brightness-110 disabled:opacity-40"
          >
            Singen lassen
          </button>
        </span>
      </div>
    </div>
  )
}

function FileAdd({ onFile }: { onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" onClick={() => input.current?.click()} className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-xs text-q-text-secondary hover:bg-white/10 hover:text-foreground">
        <Upload className="size-3.5" /> Datei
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

/** Recording from the microphone: a click starts, a second click stops. */
export function Recorder({ onDone, onError, label = "Aufnehmen" }: { onDone: (file: File) => void; onError: (text: string) => void; label?: string }) {
  const recorder = useRef<MediaRecorder | null>(null)
  const [on, setOn] = useState(false)
  const [since, setSince] = useState(0)
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (!on) return
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [on])
  const toggle = async () => {
    if (on) {
      recorder.current?.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream, { mimeType: "audio/webm" })
      const chunks: Blob[] = []
      rec.ondataavailable = (event) => chunks.push(event.data)
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        setOn(false)
        onDone(new File(chunks, `Aufnahme ${new Date().toLocaleTimeString("de-DE")}.webm`, { type: "audio/webm" }))
      }
      recorder.current = rec
      rec.start()
      setSince(Date.now())
      setNow(Date.now())
      setOn(true)
    } catch {
      onError("Kein Zugriff auf das Mikrofon.")
    }
  }
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      aria-pressed={on}
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs",
        on ? "animate-pulse border-red-400 bg-red-500/80 text-black" : "border-white/10 text-q-text-secondary hover:bg-white/10 hover:text-foreground"
      )}
    >
      {on ? <Square className="size-3.5" /> : <Mic className="size-3.5" />}
      {on ? `Stopp (${clock((now - since) / 1000)})` : label}
    </button>
  )
}
