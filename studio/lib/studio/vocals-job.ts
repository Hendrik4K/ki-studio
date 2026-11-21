import { create } from "zustand"

import {
  cancelVocals,
  loadRenderQueue,
  loadVocalsStatus,
} from "@/generation/actions"
import { isStatusFault, unknownToBridge } from "@/generation/status-fault"

/** A Vocals job in the bridge, as its status answers. */
export type VocalsJob = {
  id: string
  status?: string
  schritt?: string
  sekunden?: number
  platz?: number
  fehler?: string
  /** which list of Vocals it waits in: "sprache" (Sprache erzeugen), "klonen" (Stimme klonen,
      also speaking with a kept cloned voice) or "text" (Audio zu Text) */
  art?: "sprache" | "klonen" | "text"
  /** a finished recording: where it lies (Video sprechen lassen hands it on to the video) */
  ergebnis?: { url?: string; sekunden?: number }
}

type VocalsJobState = {
  /** started here and not finished yet – the one speaking first, then the waiting ones */
  jobs: VocalsJob[]
  /** estimated share done (0 … 0.97) per job, for the bars on the card and in the sidebar */
  progress: Record<string, number>
  /** the last job that ended (counted, so the same status twice is still news) */
  ended: { job: VocalsJob; count: number } | null
}

/** The Vocals jobs live here, not in the Vocals page: the sidebar shows the bar (and the X to
    stop it) on every page, and the jobs are still followed after leaving Vocals. Several can
    be started one after another – the bridge queues them and speaks them in turn. */
export const useVocalsJob = create<VocalsJobState>(() => ({
  jobs: [],
  progress: {},
  ended: null,
}))

export const isVocalsDone = (job: VocalsJob | null | undefined) =>
  job?.status === "completed" ||
  job?.status === "failed" ||
  job?.status === "canceled"

/** The job speaking right now, else the next one waiting. */
export const currentVocals = (jobs: VocalsJob[]) =>
  jobs.find((j) => j.status === "in_progress") ?? jobs[0] ?? null

// How long the last job of a model took for how many characters – for the next estimate.
const DURATIONS_KEY = "ki.vocals-dauer"
type Durations = Record<string, { sekunden: number; zeichen: number }>

function loadDurations(): Durations {
  try {
    return JSON.parse(
      window.localStorage.getItem(DURATIONS_KEY) ?? "{}"
    ) as Durations
  } catch {
    return {}
  }
}

/** Loading the model takes about 12 s; the speaking itself grows with the text. */
function estimate(model: string, characters: number): number {
  const last = loadDurations()[model]
  if (!last) return 20 + characters * 0.15
  const perCharacter =
    Math.max(0, last.sekunden - 12) / Math.max(1, last.zeichen)
  return Math.max(8, 12 + perCharacter * characters)
}

const planned = new Map<
  string,
  { model: string; characters: number; expected: number }
>()
let timer: number | undefined

function end(job: VocalsJob) {
  const plan = planned.get(job.id)
  planned.delete(job.id)
  useVocalsJob.setState((state) => {
    const progress = { ...state.progress }
    delete progress[job.id]
    return {
      jobs: state.jobs.filter((j) => j.id !== job.id),
      progress,
      ended: { job, count: (state.ended?.count ?? 0) + 1 },
    }
  })
  if (job.status === "completed" && plan && job.sekunden)
    try {
      window.localStorage.setItem(
        DURATIONS_KEY,
        JSON.stringify({
          ...loadDurations(),
          [plan.model]: { sekunden: job.sekunden, zeichen: plan.characters },
        })
      )
    } catch {
      // storage blocked: the next estimate guesses again
    }
  if (!useVocalsJob.getState().jobs.length) {
    window.clearInterval(timer)
    timer = undefined
  }
}

function poll() {
  for (const { id } of useVocalsJob.getState().jobs)
    loadVocalsStatus(id)
      .then((answer) => {
        const known = useVocalsJob.getState().jobs.find((j) => j.id === id)
        if (!known) return
        // asking failed: the bridge was restarted and no longer knows it – it is gone (otherwise
        // it would be asked forever); anything else is asked again next round
        if (isStatusFault(answer)) {
          if (unknownToBridge(answer.fehler))
            end({ ...known, status: "failed", fehler: answer.fehler })
          return
        }
        const job = {
          id,
          art: useVocalsJob.getState().jobs.find((j) => j.id === id)?.art,
          ...(answer as Omit<VocalsJob, "id">),
        }
        // the last seconds of a job: the bridge counts from when it began to speak
        const last =
          job.sekunden ??
          useVocalsJob.getState().jobs.find((j) => j.id === id)?.sekunden
        if (isVocalsDone(job)) return end({ ...job, sekunden: last })
        const expected = planned.get(id)?.expected ?? 30
        useVocalsJob.setState((state) => ({
          jobs: state.jobs.map((j) => (j.id === id ? job : j)),
          progress: {
            ...state.progress,
            [id]:
              job.status === "in_progress"
                ? Math.min(0.97, (job.sekunden ?? 0) / expected)
                : 0,
          },
        }))
      })
      // the studio itself out of reach (restarting): asked again next round
      .catch(() => undefined)
}

/** Follows a started job (next to those already running) until it is finished or stopped. */
export function watchVocals(
  id: string,
  model: string,
  characters: number,
  art: VocalsJob["art"] = "sprache"
) {
  planned.set(id, { model, characters, expected: estimate(model, characters) })
  useVocalsJob.setState((state) => ({
    jobs: [...state.jobs, { id, status: "queued", art }],
    progress: { ...state.progress, [id]: 0 },
  }))
  if (timer === undefined) timer = window.setInterval(poll, 1200)
}

/** After reloading the page (F5) the studio no longer knows the jobs it started – the bridge
    still runs them. Once at the start: its queue's Vocals jobs are followed again. */
export function resumeVocals() {
  loadRenderQueue()
    .then((value) => {
      const queue = (value ?? {}) as {
        laeuft?: { id: string; modell: string } | null
        wartet?: { id: string; modell: string }[]
      }
      const known = new Set(useVocalsJob.getState().jobs.map((j) => j.id))
      for (const job of [queue.laeuft, ...(queue.wartet ?? [])])
        if (
          job &&
          !known.has(job.id) &&
          (job.modell === "vocals" || job.modell === "vocals-text")
        )
          watchVocals(
            job.id,
            job.modell,
            30,
            job.modell === "vocals-text" ? "text" : "sprache"
          )
    })
    .catch(() => undefined)
}

/** The X on a waiting or speaking job (on its card, or on "Vocals" in the sidebar): the bridge
    takes it out of its queue or stops it; nothing of it is kept. */
export function stopVocals(id?: string) {
  const job = id
    ? useVocalsJob.getState().jobs.find((j) => j.id === id)
    : currentVocals(useVocalsJob.getState().jobs)
  if (!job) return
  void cancelVocals(job.id).catch(() => undefined)
  end({ ...job, status: "canceled" })
}
