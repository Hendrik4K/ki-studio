import { getGenerationStatuses } from "./actions"
import type { GenerationStatus, StatusResult } from "./platform"

/** Statuses the platform never moves off again. */
const TERMINAL = new Set(["completed", "failed", "nsfw", "canceled"])

export const POLL_INTERVAL_MS = 4000
/** 30 minutes without word from the bridge: a 720p Wan video on the local RX 7800 XT takes well over 10,
    and every "queued" or "in_progress" answer starts the 30 minutes again – runs wait their turn in the
    bridge's queue, so a series of videos would otherwise time out while still waiting. */
export const POLL_DEADLINE_MS = 30 * 60_000
/** How long status calls may fail back to back before the watches are given up on. One
    dropped round must not end every generation in flight, and restarting the studio or the
    bridge takes a while ("Failed to fetch" meanwhile) – the jobs compute on there. */
const MISS_PATIENCE_MS = 3 * 60_000

type Waiter = {
  deadline: number
  resolve: (status: GenerationStatus) => void
  reject: (reason: Error) => void
}

const waiting = new Map<string, Waiter>()
const inflight = new Map<string, Promise<GenerationStatus>>()
let timer: ReturnType<typeof setTimeout> | null = null
let polling = false
/** Since when every round failed (the server action itself), or null. */
let failingSince: number | null = null
/** Since when a request's status fails in a row: one failed status call (bridge restarting, busy)
    must not end the run. */
const errors = new Map<string, number>()

/** Resolves when the platform reports a terminal status for this request.
    Every request in flight is asked for together, in one server action per
    interval: Next dispatches server actions one at a time per client, so a
    poll per run would queue ahead of the next submit and the composer would
    stall again — with the lock gone and the queue doing the same work. */
export function watchRequest(
  requestId: string,
  opts?: { deadline?: number }
): Promise<GenerationStatus> {
  const existing = inflight.get(requestId)
  if (existing) return existing
  const promise = new Promise<GenerationStatus>((resolve, reject) => {
    waiting.set(requestId, {
      deadline: opts?.deadline ?? Date.now() + POLL_DEADLINE_MS,
      resolve: (status) => {
        inflight.delete(requestId)
        resolve(status)
      },
      reject: (reason) => {
        inflight.delete(requestId)
        reject(reason)
      },
    })
    schedule()
  })
  inflight.set(requestId, promise)
  return promise
}

/** Drops every watch without settling it: the studio unmounted and there is
    nobody left to hand a result to. In-flight jobs stay in history and the
    next mount starts a fresh watch. */
export function stopWatching(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
  failingSince = null
  errors.clear()
  waiting.clear()
  inflight.clear()
}

function schedule(): void {
  if (timer !== null || polling || waiting.size === 0) return
  timer = setTimeout(() => void round(), POLL_INTERVAL_MS)
}

async function round(): Promise<void> {
  timer = null
  polling = true
  try {
    const results = await getGenerationStatuses({
      requestIds: [...waiting.keys()],
    })
    failingSince = null
    for (const result of results) deliver(result)
    sweep()
  } catch (caught) {
    failingSince ??= Date.now()
    if (Date.now() - failingSince < MISS_PATIENCE_MS) return
    settleAll(caught instanceof Error ? caught : new Error(String(caught)))
  } finally {
    polling = false
    schedule()
  }
}

function deliver(result: StatusResult): void {
  const waiter = waiting.get(result.requestId)
  if (!waiter) return
  if ("error" in result) {
    const since = errors.get(result.requestId) ?? Date.now()
    errors.set(result.requestId, since)
    if (Date.now() - since < MISS_PATIENCE_MS) return
    errors.delete(result.requestId)
    waiting.delete(result.requestId)
    waiter.reject(new Error(result.error))
    return
  }
  errors.delete(result.requestId)
  if (!TERMINAL.has(result.status.status)) {
    waiter.deadline = Math.max(waiter.deadline, Date.now() + POLL_DEADLINE_MS)
    return
  }
  waiting.delete(result.requestId)
  waiter.resolve(result.status)
}

/* A run the platform never finishes would otherwise hold its skeleton open for
   the rest of the session. */
function sweep(): void {
  const now = Date.now()
  for (const [requestId, waiter] of [...waiting]) {
    if (now <= waiter.deadline) continue
    waiting.delete(requestId)
    errors.delete(requestId)
    waiter.reject(new Error("Die Brücke hat 30 Minuten lang nichts zu diesem Auftrag gemeldet."))
  }
}

function settleAll(reason: Error): void {
  const waiters = [...waiting.values()]
  waiting.clear()
  errors.clear()
  failingSince = null
  for (const waiter of waiters) waiter.reject(reason)
}
