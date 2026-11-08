import { create } from "zustand"

import {
  cancelMusic,
  loadMusicStatus,
  loadRenderQueue,
} from "@/generation/actions"
import { isStatusFault, unknownToBridge } from "@/generation/status-fault"

/** What a Musik job in the bridge is: a song (one version), "Song als Vorlage" / "Melodie
    summen" (the model server describes a recording), the songwriter writing, or studio work –
    separating tracks, a new voice over a beat ("take"), training and converting "Meine Stimme". */
export type MusicJobKind =
  | "song"
  | "analyse"
  | "texter"
  | "trennen"
  | "take"
  | "training"
  | "umwandeln"

/** A Musik job, as its status answers. */
export type MusicJob = {
  id: string
  art: MusicJobKind
  status?: string
  schritt?: string
  sekunden?: number
  platz?: number
  fehler?: string
  /** the bridge's estimate in seconds, from the last songs' times */
  schaetzung?: number
  /** the songwriter's text so far – it grows while the job runs */
  text?: string
  /** the songwriter's check: unwanted words, worn rhymes */
  hinweise?: string[]
  ergebnis?: unknown
  /** shown on the waiting card */
  titel?: string
}

type MusicJobState = {
  /** started here and not finished yet */
  jobs: MusicJob[]
  /** estimated share done (0 … 0.97) per job, for the bars on the card and in the sidebar */
  progress: Record<string, number>
  /** the last job that ended (counted, so the same status twice is still news) */
  ended: { job: MusicJob; count: number } | null
}

/** The Musik jobs live here, not in the Musik page: the sidebar shows the bar (and the X) on
    every page, and songs are still followed after leaving Musik. The bridge queues them. */
export const useMusicJob = create<MusicJobState>(() => ({
  jobs: [],
  progress: {},
  ended: null,
}))

export const isMusicDone = (job: MusicJob | null | undefined) =>
  job?.status === "completed" ||
  job?.status === "failed" ||
  job?.status === "canceled"

/** The Musik job running right now, else the next one waiting (for the sidebar); the
    songwriter shows itself in its own panel. */
export const currentMusic = (jobs: MusicJob[]) =>
  jobs.find((j) => j.art !== "texter" && j.status === "in_progress") ??
  jobs.find((j) => j.art !== "texter") ??
  null

let timer: number | undefined

function end(job: MusicJob) {
  useMusicJob.setState((state) => {
    const progress = { ...state.progress }
    delete progress[job.id]
    return {
      jobs: state.jobs.filter((j) => j.id !== job.id),
      progress,
      ended: { job, count: (state.ended?.count ?? 0) + 1 },
    }
  })
  if (!useMusicJob.getState().jobs.length) {
    window.clearInterval(timer)
    timer = undefined
  }
}

function poll() {
  for (const known of useMusicJob.getState().jobs)
    loadMusicStatus(known.id)
      .then((answer) => {
        const before = useMusicJob.getState().jobs.find((j) => j.id === known.id)
        if (!before) return
        // asking failed: the bridge was restarted and no longer knows it – it is gone; anything
        // else is asked again next round
        if (isStatusFault(answer)) {
          if (unknownToBridge(answer.fehler))
            end({ ...before, status: "failed", fehler: answer.fehler })
          return
        }
        const job: MusicJob = {
          ...before,
          ...(answer as Omit<MusicJob, "id" | "art">),
          id: before.id,
          art: before.art,
        }
        if (isMusicDone(job)) return end({ ...job, sekunden: job.sekunden ?? before.sekunden })
        const expected = Math.max(5, job.schaetzung ?? 60)
        useMusicJob.setState((state) => ({
          jobs: state.jobs.map((j) => (j.id === job.id ? job : j)),
          progress: {
            ...state.progress,
            [job.id]:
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
export function watchMusic(id: string, art: MusicJobKind, titel?: string) {
  useMusicJob.setState((state) => ({
    jobs: [...state.jobs, { id, art, status: "queued", titel }],
    progress: { ...state.progress, [id]: 0 },
  }))
  if (timer === undefined) timer = window.setInterval(poll, 800)
}

const KINDS: Record<string, MusicJobKind> = {
  musik: "song",
  "musik-analyse": "analyse",
  "musik-texter": "texter",
  "musik-trennen": "trennen",
  "musik-take": "take",
  "musik-training": "training",
  "musik-umwandeln": "umwandeln",
}

/** After reloading the page (F5) the studio no longer knows the jobs it started – the bridge
    still runs them. Once at the start: its queue's Musik jobs are followed again. */
export function resumeMusic() {
  loadRenderQueue()
    .then((value) => {
      const queue = (value ?? {}) as {
        laeuft?: { id: string; modell: string } | null
        wartet?: { id: string; modell: string }[]
      }
      const known = new Set(useMusicJob.getState().jobs.map((j) => j.id))
      for (const job of [queue.laeuft, ...(queue.wartet ?? [])])
        if (job && !known.has(job.id) && KINDS[job.modell])
          watchMusic(job.id, KINDS[job.modell]!)
    })
    .catch(() => undefined)
}

/** The X on a waiting or running job: the bridge takes it out of its queue or stops it, the
    model server stops computing; nothing of it is kept. */
export function stopMusic(id?: string) {
  const job = id
    ? useMusicJob.getState().jobs.find((j) => j.id === id)
    : currentMusic(useMusicJob.getState().jobs)
  if (!job) return
  void cancelMusic(job.id).catch(() => undefined)
  end({ ...job, status: "canceled" })
}
