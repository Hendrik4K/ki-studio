"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Loader2, ShieldAlert, Trash2, X } from "lucide-react"

import {
  deleteVoiceModel,
  loadMusicStudio,
  musicStudioAction,
  startMusicStudioJob,
} from "@/generation/actions"
import { stopMusic, useMusicJob, watchMusic } from "@/lib/studio/music-job"
import type { AssetLibraryItem } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"

import { FadeScroll } from "./fade-scroll"
import { Recorder, type StudioInfo } from "./music-studio"

/**
 * Musik › Meine Stimme: Applio (RVC) trains a voice model from own recordings – at least 30
 * seconds, 10 to 20 minutes give a good voice. Afterwards every sung track can be turned into this
 * voice in the Studio: lyrics, melody and timing stay, only the colour of the voice changes.
 * Applio's terms of use: only the own voice, or with the permission of the person.
 */

const QUALITY = [
  { value: "schnell", label: "Schnell", hint: "100 Durchgänge" },
  { value: "gut", label: "Gut", hint: "200 Durchgänge" },
  { value: "beste", label: "Beste", hint: "400 Durchgänge" },
]

/** the last `useMusicJob.ended` this panel dealt with – kept while it is not shown */
let handledEnd = 0
const minutes = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`)

export function MyVoice({ upload }: { upload: (file: File) => Promise<AssetLibraryItem> }) {
  const [info, setInfo] = useState<StudioInfo | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [name, setName] = useState("Meine Stimme")
  const [quality, setQuality] = useState("gut")
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState("")
  const [training, setTraining] = useState<string | null>(null)
  const job = useMusicJob((state) => state.jobs.find((j) => j.id === training) ?? state.jobs.find((j) => j.art === "training") ?? null)
  const progress = useMusicJob((state) => (job ? (state.progress[job.id] ?? 0) : 0))
  const ended = useMusicJob((state) => state.ended)

  const refresh = useCallback(async () => {
    try {
      setInfo((await loadMusicStudio()) as StudioInfo)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(timer)
  }, [refresh])

  // each ending once (a failed training came back on every visit otherwise)
  const seen = useRef(handledEnd)
  useEffect(() => {
    if (!ended || ended.count === seen.current || ended.job.art !== "training") return
    seen.current = ended.count
    handledEnd = ended.count
    const done = ended.job
    window.setTimeout(() => {
      setTraining(null)
      if (done.status === "failed") setError(done.fehler ?? "Das Training hat nicht geklappt.")
      void refresh()
    }, 0)
  }, [ended, refresh])

  const recordings = (info?.medien ?? []).filter((m) => m.art === "aufnahme")
  const chosen = recordings.filter((m) => picked.has(m.id))
  const total = chosen.reduce((sum, m) => sum + m.sekunden, 0)

  const add = (file: File, label: string) => {
    setBusy(`speichert „${label}“ …`)
    upload(file)
      .then((item) => musicStudioAction({ aktion: "medium-upload", datei_url: item.src, name: label }))
      .then(async (answer) => {
        const medium = answer as { id: string }
        setPicked((all) => new Set([...all, medium.id]))
        await refresh()
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)))
      .finally(() => setBusy(""))
  }

  const train = () => {
    setError("")
    startMusicStudioJob({ art: "training", name, qualitaet: quality, medien: chosen.map((m) => m.id) })
      .then(async (answer) => {
        const id = (answer as { id: string }).id
        setTraining(id)
        watchMusic(id, "training", `Training „${name}“`)
        await refresh()
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)))
  }

  const input = useRef<HTMLInputElement>(null)
  const button = "flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-xs text-q-text-secondary hover:bg-white/10 hover:text-foreground disabled:opacity-40"

  return (
    <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col gap-3 rounded-[26px] border border-white/10 bg-[#151515] p-4">
        <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            Nur die eigene Stimme – oder die einer Person, die ausdrücklich zugestimmt hat (Nutzungsbedingungen von Applio). Die
            Aufnahmen und das Modell bleiben auf diesem PC.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Aufnahmen</span>
          <Recorder label="Neue Aufnahme" onDone={(file) => add(file, `Aufnahme ${new Date().toLocaleString("de-DE")}`)} onError={setError} />
          <button type="button" className={button} onClick={() => input.current?.click()}>
            Datei hinzufügen
          </button>
          <input
            ref={input}
            type="file"
            accept="audio/*,video/*"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) add(file, file.name.replace(/\.[^.]+$/, ""))
              event.target.value = ""
            }}
          />
          {busy ? (
            <span className="flex items-center gap-1 text-xs text-q-text-secondary">
              <Loader2 className="size-3.5 animate-spin" /> {busy}
            </span>
          ) : null}
        </div>
        <p className="text-xs text-q-text-tertiary">
          Am besten 10 bis 20 Minuten: gesprochen oder gesungen, ruhige Umgebung, ohne Musik im Hintergrund. Mehrere kurze
          Aufnahmen gehen genauso – anhaken, was ins Training soll.
        </p>
        <FadeScroll className="min-h-24 flex-1">
          <div className="flex flex-col gap-1.5 pr-2">
            {recordings.length === 0 ? <p className="text-sm text-q-text-tertiary">Noch keine Aufnahmen.</p> : null}
            {recordings.map((m) => (
              <label key={m.id} className={cn("flex items-center gap-3 rounded-xl border px-3 py-2", picked.has(m.id) ? "border-primary/50 bg-primary/[0.06]" : "border-white/10")}>
                <input
                  type="checkbox"
                  checked={picked.has(m.id)}
                  onChange={() =>
                    setPicked((all) => {
                      const next = new Set(all)
                      if (next.has(m.id)) next.delete(m.id)
                      else next.add(m.id)
                      return next
                    })
                  }
                  className="accent-[var(--primary)]"
                />
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">{m.name}</span>
                <span className="text-xs text-q-text-tertiary tabular-nums">{minutes(m.sekunden)}</span>
                <audio src={m.url} controls preload="none" className="h-8 w-56" />
                <button
                  type="button"
                  onClick={(event) => {
                    event.preventDefault()
                    void musicStudioAction({ aktion: "medium-loeschen", medium: m.id })
                      .then(() => refresh())
                      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)))
                  }}
                  aria-label="Aufnahme löschen"
                  className="flex size-7 items-center justify-center rounded-full text-q-text-tertiary hover:bg-white/10 hover:text-red-300"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </label>
            ))}
          </div>
        </FadeScroll>
        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
          <input value={name} onChange={(event) => setName(event.target.value.slice(0, 60))} aria-label="Name des Stimm-Modells" className="w-44 rounded-xl border border-white/10 bg-black/25 px-3 py-1.5 text-sm text-foreground outline-none focus:border-primary/60" />
          <div className="flex rounded-full border border-white/10 p-0.5 text-xs" role="group" aria-label="Qualität">
            {QUALITY.map((q) => (
              <button key={q.value} type="button" title={q.hint} aria-pressed={quality === q.value} onClick={() => setQuality(q.value)} className={cn("rounded-full px-3 py-1", quality === q.value ? "bg-white/15 text-foreground" : "text-q-text-secondary hover:text-foreground")}>
                {q.label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-xs text-q-text-secondary">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="accent-[var(--primary)]" />
            Es ist meine Stimme (oder ich habe die Erlaubnis)
          </label>
          <span className={cn("text-xs tabular-nums", total >= 30 ? "text-q-text-secondary" : "text-amber-300")}>{minutes(total)} ausgewählt</span>
          <button
            type="button"
            disabled={!consent || total < 30 || !!job || !info?.applio}
            onClick={train}
            className="ml-auto rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-40"
            title={!info?.applio ? "Applio ist nicht eingerichtet (musik/einrichten.sh stimme)" : total < 30 ? "Mindestens 30 Sekunden Aufnahme" : "Training starten"}
          >
            Stimm-Modell trainieren
          </button>
        </div>
        {error ? (
          <p className="text-sm text-red-300" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex min-h-0 flex-col gap-3 rounded-[26px] border border-white/10 bg-[#151515] p-4">
        <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Stimm-Modelle</span>
        {job ? (
          <div className="relative flex items-center gap-3 overflow-hidden rounded-xl border border-white/10 bg-white/5 px-3 py-2">
            <span aria-hidden className="absolute inset-y-0 left-0 bg-primary/15 transition-[width] duration-1000" style={{ width: `${Math.round(progress * 100)}%` }} />
            <Loader2 className={cn("relative size-4", job.status === "in_progress" && "animate-spin")} />
            <span className="relative min-w-0 flex-1 text-sm text-foreground">
              {job.titel}: {job.status === "in_progress" ? (job.schritt ?? "läuft") : `wartet${job.platz ? ` (Platz ${job.platz})` : ""}`}
            </span>
            <button type="button" onClick={() => stopMusic(job.id)} aria-label="Training abbrechen" className="relative flex size-6 items-center justify-center rounded-full hover:bg-white/10">
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}
        <FadeScroll className="min-h-0 flex-1">
          <div className="flex flex-col gap-1.5 pr-2">
            {(info?.stimmmodelle ?? []).length === 0 ? (
              <p className="text-sm text-q-text-tertiary">Noch kein Stimm-Modell. Nach dem Training erscheint es hier und im Studio unter „Meine Stimme …“.</p>
            ) : null}
            {(info?.stimmmodelle ?? []).map((m) => (
              <div key={m.id} className="flex items-center gap-3 rounded-xl border border-white/10 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-foreground">{m.name}</span>
                  <span className="block text-xs text-q-text-tertiary">
                    {m.status === "bereit" ? "bereit" : m.status === "training" ? "wird trainiert" : `fehlgeschlagen${m.meldung ? `: ${m.meldung}` : ""}`}
                    {" · "}
                    {minutes(m.sekunden)} Aufnahme · {m.epochen} Durchgänge{m.f0 ? ` · Grundton ${Math.round(m.f0)} Hz` : ""}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void deleteVoiceModel(m.id)
                      .then((answer) => setInfo(answer as StudioInfo))
                      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)))
                  }
                  aria-label={`Stimm-Modell ${m.name} löschen`}
                  className="flex size-7 items-center justify-center rounded-full text-q-text-tertiary hover:bg-white/10 hover:text-red-300"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        </FadeScroll>
        <p className="text-xs text-q-text-tertiary">
          Umwandeln geht im Studio: einen Gesang auswählen (zuerst „Gesang | Beat“ trennen), dann „Meine Stimme …“ – mit Oktave
          automatisch, wie gesungen oder eine Oktave tiefer oder höher.
        </p>
      </div>
    </div>
  )
}
