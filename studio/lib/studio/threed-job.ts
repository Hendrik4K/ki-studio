import { create } from "zustand"
import { persist } from "zustand/middleware"

import {
  cancelThreeD,
  loadRenderQueue,
  loadThreeDStatus,
  startThreeD,
  threeDAction,
} from "@/generation/actions"
import { isStatusFault, unknownToBridge } from "@/generation/status-fault"
import { browserStorage } from "@/generation/stores/browser-storage"

export type ThreeDArt = "objekt" | "bewegung"

/** A 3D job in the bridge ("Bild zu 3D", "Bewegung aus Video" or "UV aufräumen"), as its
    status answers. */
export type ThreeDJob = {
  id: string
  art: ThreeDArt
  /** "UV aufräumen" at this result – no new object */
  uv?: string
  status?: string
  schritt?: string
  platz?: number
  sekunden?: number
  fehler?: string
  /** done, but a step after it didn't work (e.g. "UV aufräumen" right after building) */
  hinweis?: string
  /** "Abbrechen" was clicked: the card stops at once, the bridge's answer takes it away */
  abbruch?: boolean
  /** the bridge didn't answer several times in a row – it is still asked, the job runs on there */
  stoerung?: string
}

type ThreeDJobState = {
  /** started here (or found again after reloading) and not finished yet */
  jobs: ThreeDJob[]
  /** between the click and the bridge's answer: per kind, or "uv:<result>" – a second click waits */
  startet: Record<string, boolean>
  /** counted up whenever a job of this kind finished: the list of results loads again */
  fertig: Record<ThreeDArt, number>
  /** what the last job of this kind left to say (failed, or done with a hint) */
  meldung: Record<ThreeDArt, string | null>
}

/** The 3D jobs live here, not in the 3D page: switching the tool (Bild zu 3D ↔ Text zu 3D) or
    leaving the 3D area unmounts the page, the job is still followed and shows up again on the
    way back. The ids are kept in this browser, so after reloading (F5) they are followed again. */
export const useThreeDJobs = create<ThreeDJobState>()(
  persist(
    () => ({
      jobs: [] as ThreeDJob[],
      startet: {} as Record<string, boolean>,
      fertig: { objekt: 0, bewegung: 0 },
      meldung: { objekt: null, bewegung: null } as Record<
        ThreeDArt,
        string | null
      >,
    }),
    {
      name: "hf.threed-jobs.v1",
      storage: browserStorage<Pick<ThreeDJobState, "jobs">>(),
      // only the jobs: a hint about a silent bridge is no longer true after reloading
      partialize: (state) => ({
        jobs: state.jobs.map((job) => ({ ...job, stoerung: undefined })),
      }),
    }
  )
)

export const isThreeDDone = (job: { status?: string } | null | undefined) =>
  job?.status === "completed" ||
  job?.status === "failed" ||
  job?.status === "canceled"

/** Rounds a job's status may fail back to back before the card says so – one dropped answer
    (bridge busy, network) is nothing to report. The job is asked on all the same. */
const MAX_MISSES = 3

const misses = new Map<string, number>()
// asked right now: a slow answer is not asked a second time meanwhile
const asking = new Set<string>()
let timer: number | undefined

function message(caught: unknown) {
  return caught instanceof Error ? caught.message : String(caught)
}

function patch(id: string, change: Partial<ThreeDJob>) {
  useThreeDJobs.setState((state) => ({
    jobs: state.jobs.map((j) => (j.id === id ? { ...j, ...change } : j)),
  }))
}

function end(job: ThreeDJob) {
  misses.delete(job.id)
  // canceled on purpose: whatever the bridge says about it, nothing to report
  const said =
    job.status === "completed"
      ? (job.hinweis ?? null)
      : job.status === "failed" && !job.abbruch
        ? (job.fehler ??
          (job.uv
            ? "UV aufräumen hat nicht geklappt."
            : "Das hat nicht geklappt."))
        : null
  useThreeDJobs.setState((state) => ({
    jobs: state.jobs.filter((j) => j.id !== job.id),
    fertig:
      job.status === "completed"
        ? { ...state.fertig, [job.art]: state.fertig[job.art] + 1 }
        : state.fertig,
    meldung: said ? { ...state.meldung, [job.art]: said } : state.meldung,
  }))
  if (!useThreeDJobs.getState().jobs.length) {
    window.clearInterval(timer)
    timer = undefined
  }
}

function poll() {
  for (const { id } of useThreeDJobs.getState().jobs) {
    if (asking.has(id)) continue
    asking.add(id)
    loadThreeDStatus(id)
      .then((answer) => {
        const before = useThreeDJobs.getState().jobs.find((j) => j.id === id)
        if (!before) return
        if (isStatusFault(answer)) return missed(id, answer.fehler)
        misses.delete(id)
        const job: ThreeDJob = {
          ...(answer as Omit<ThreeDJob, "id" | "art" | "uv" | "abbruch">),
          id,
          art: before.art,
          uv: before.uv,
          abbruch: before.abbruch,
          stoerung: undefined,
        }
        if (isThreeDDone(job)) return end(job)
        useThreeDJobs.setState((state) => ({
          jobs: state.jobs.map((j) => (j.id === id ? job : j)),
        }))
      })
      // the studio itself out of reach (restarting)
      .catch((caught: unknown) => missed(id, message(caught)))
      .finally(() => asking.delete(id))
  }
}

/** Asking after a job failed (the answer says why, or the studio was not reached). */
function missed(id: string, said: string) {
  const known = useThreeDJobs.getState().jobs.find((j) => j.id === id)
  if (!known) return
  // the bridge was restarted and no longer knows it: it is gone (otherwise it would be asked forever)
  if (unknownToBridge(said))
    return end(
      known.abbruch
        ? { ...known, status: "canceled" }
        : { ...known, status: "failed", fehler: said }
    )
  const count = (misses.get(id) ?? 0) + 1
  misses.set(id, count)
  if (count >= MAX_MISSES)
    patch(id, {
      stoerung:
        "Die Brücke antwortet gerade nicht – es wird weiter nachgefragt.",
    })
}

function follow() {
  if (timer === undefined) timer = window.setInterval(poll, 1500)
}

/** Follows a job (next to those already running) until it is finished or stopped. */
function watch(job: ThreeDJob) {
  if (useThreeDJobs.getState().jobs.some((j) => j.id === job.id)) return
  useThreeDJobs.setState((state) => ({ jobs: [...state.jobs, job] }))
  follow()
}

function starting(key: string, on: boolean) {
  useThreeDJobs.setState((state) => {
    const startet = { ...state.startet }
    if (on) startet[key] = true
    else delete startet[key]
    return { startet }
  })
}

/** "3D-Objekt bauen" / "Bewegung holen": one job per kind at a time – a second click while the
    first is being handed over (or runs) does nothing. A job being canceled doesn't count. */
export async function buildThreeD(
  art: ThreeDArt,
  body: Record<string, unknown>
): Promise<void> {
  const state = useThreeDJobs.getState()
  if (
    state.startet[art] ||
    state.jobs.some((j) => j.art === art && !j.uv && !j.abbruch)
  )
    return
  starting(art, true)
  try {
    const value = (await startThreeD({ ...body, art })) as { id: string }
    watch({ id: value.id, art, status: "queued" })
  } finally {
    starting(art, false)
  }
}

/** "UV aufräumen" at a result: queued like a 3D job, once per result. */
export async function tidyThreeD(resultId: string): Promise<void> {
  const key = `uv:${resultId}`
  const state = useThreeDJobs.getState()
  if (state.startet[key] || state.jobs.some((j) => j.uv === resultId)) return
  starting(key, true)
  try {
    const value = (await threeDAction(resultId, "uv")) as { id: string }
    watch({ id: value.id, art: "objekt", uv: resultId, status: "queued" })
  } finally {
    starting(key, false)
  }
}

/** "Abbrechen" (or the X at "UV aufräumen"): the card stops at once and says so, the bridge
    takes the job out of its queue or stops it – it leaves when the bridge says it ended. If the
    bridge can't be reached, the job stays as it was and the message says why. */
export function stopThreeD(id: string) {
  const job = useThreeDJobs.getState().jobs.find((j) => j.id === id)
  if (!job || job.abbruch) return
  patch(id, { abbruch: true })
  cancelThreeD(id).catch((caught: unknown) => {
    if (unknownToBridge(message(caught)))
      return end({ ...job, status: "canceled" })
    patch(id, { abbruch: false })
    useThreeDJobs.setState((state) => ({
      meldung: {
        ...state.meldung,
        [job.art]: `Abbrechen hat nicht geklappt: ${message(caught)}`,
      },
    }))
  })
}

/** The message of a kind was read (a new action starts): it goes. */
export function clearThreeDNotice(art: ThreeDArt) {
  if (useThreeDJobs.getState().meldung[art] === null) return
  useThreeDJobs.setState((state) => ({
    meldung: { ...state.meldung, [art]: null },
  }))
}

let resumed = false

/** After reloading the page (F5): the jobs kept in this browser are followed again, and so are
    3D jobs in the bridge's queue that nobody here knows (started in another tab, storage
    cleared). Once per page load. */
export function resumeThreeD() {
  if (resumed) return
  resumed = true
  if (useThreeDJobs.getState().jobs.length) {
    follow()
    poll()
  }
  loadRenderQueue()
    .then((value) => {
      const queue = (value ?? {}) as {
        laeuft?: { id: string; modell: string } | null
        wartet?: { id: string; modell: string }[]
      }
      const known = new Set(useThreeDJobs.getState().jobs.map((j) => j.id))
      for (const entry of [queue.laeuft, ...(queue.wartet ?? [])])
        if (entry && entry.modell === "3d" && !known.has(entry.id))
          loadThreeDStatus(entry.id)
            .then((answer) => {
              if (isStatusFault(answer)) return
              const job = answer as Omit<ThreeDJob, "id">
              if (isThreeDDone(job)) return
              watch({
                ...job,
                id: entry.id,
                art: job.art === "bewegung" ? "bewegung" : "objekt",
              })
            })
            .catch(() => undefined)
    })
    .catch(() => undefined)
}
