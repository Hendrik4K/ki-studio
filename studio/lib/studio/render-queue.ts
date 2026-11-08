"use client"

import { useEffect, useState } from "react"
import { create } from "zustand"

import { loadRenderQueue } from "@/generation/actions"

/**
 * The local bridge's waiting list (`/local/queue`): generations queue up there and run one
 * after another. While something runs locally the studio asks every second; tiles show
 * "Wartet · Platz 2" or the estimated progress, the sidebar a progress bar. The progress is
 * estimated from how long the same model took the last times on this PC.
 */
export type QueueRunning = {
  id: string
  modell: string
  sekunden: number
  schaetzung: number
  fortschritt: number
}

type QueueState = {
  running: QueueRunning | null
  /** request id → place in the waiting list (1 = next) */
  waiting: Record<string, number>
}

export const useRenderQueue = create<QueueState>(() => ({
  running: null,
  waiting: {},
}))

function parse(value: unknown): QueueState {
  const data = (value ?? {}) as {
    laeuft?: QueueRunning | null
    wartet?: { id: string; platz: number }[]
  }
  return {
    running: data.laeuft ?? null,
    waiting: Object.fromEntries(
      (data.wartet ?? []).map((entry) => [entry.id, entry.platz])
    ),
  }
}

export type BatchCount = { done: number; total: number }

/**
 * Counts the jobs of one busy stretch per workspace – from its first job until nothing runs or
 * waits there any more. `running` lists [workspace, run id] of everything running or waiting.
 * The sidebar shows "1 von 3" once the first of them is done.
 */
export function useBatchCounts(
  running: (readonly [string, string])[]
): Record<string, BatchCount> {
  const [seen, setSeen] = useState<Record<string, string[]>>({})
  const next: Record<string, string[]> = {}
  for (const [key, id] of running) {
    const ids = next[key] ?? [...(seen[key] ?? [])]
    if (!ids.includes(id)) ids.push(id)
    next[key] = ids
  }
  // ids only ever join a stretch, and a workspace drops out when it is idle again
  const changed =
    Object.keys(next).length !== Object.keys(seen).length ||
    Object.entries(next).some(([key, ids]) => ids.length !== seen[key]?.length)
  if (changed) setSeen(next) // remembered across renders (React: storing info from previous renders)
  return Object.fromEntries(
    Object.entries(next).map(([key, ids]) => [
      key,
      {
        done: ids.length - running.filter(([k]) => k === key).length,
        total: ids.length,
      },
    ])
  )
}

/** Keeps `useRenderQueue` current while `active` (something runs on this PC). */
export function useRenderQueuePolling(active: boolean) {
  useEffect(() => {
    if (!active) {
      useRenderQueue.setState({ running: null, waiting: {} })
      return
    }
    let stopped = false
    const read = () =>
      loadRenderQueue()
        .then((value) => {
          if (!stopped) useRenderQueue.setState(parse(value))
        })
        .catch(() => undefined)
    void read()
    const timer = window.setInterval(read, 1000)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [active])
}
