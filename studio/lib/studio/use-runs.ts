"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { cancelGeneration, submitGeneration } from "@/generation/actions"
import { getModel } from "@/generation/catalog"
import type { GenerationPlane } from "@/generation/catalog"
import type { GenerationStatus } from "@/generation/platform"
import { POLL_DEADLINE_MS, stopWatching, watchRequest } from "@/generation/poll"

import {
  aspectFromSettings,
  deleteHistory,
  loadHistory,
  saveHistory,
  type RunRecord,
} from "./history"
import { fetchStudioState, type StudioState } from "./studio-state"

/** Width / height of a finished picture or clip; null when it can't be read. */
function measureMedia(url: string, surface: string): Promise<number | null> {
  return new Promise((resolve) => {
    const done = (width: number, height: number) =>
      resolve(width && height ? width / height : null)
    window.setTimeout(() => resolve(null), 15_000)
    if (surface === "video") {
      const video = document.createElement("video")
      video.preload = "metadata"
      video.muted = true
      video.onloadedmetadata = () => done(video.videoWidth, video.videoHeight)
      video.onerror = () => resolve(null)
      video.src = url
      return
    }
    const image = new Image()
    image.onload = () => done(image.naturalWidth, image.naturalHeight)
    image.onerror = () => resolve(null)
    image.src = url
  })
}

/** How often runs started or deleted in another browser are picked up. */
const REFRESH_MS = 15_000

/**
 * The studio's generation controller: submits planes to the platform through
 * the server action, keeps every run in IndexedDB-backed history, and resumes
 * polls for runs that were still in flight when the page reloaded.
 */
export function useRuns() {
  const [records, setRecords] = useState<RunRecord[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const update = useCallback((id: string, patch: Partial<RunRecord>) => {
    setRecords((current) =>
      current.map((r) => (r.id === id ? { ...r, ...patch } : r))
    )
  }, [])

  const watch = useCallback(
    (record: RunRecord) => {
      watchRequest(record.requestId, {
        deadline: record.createdAt + POLL_DEADLINE_MS,
      })
        .then((status) => update(record.id, settle(status)))
        .catch((caught: unknown) => {
          update(record.id, {
            status: "failed",
            error: caught instanceof Error ? caught.message : String(caught),
          })
        })
    },
    [update]
  )

  useEffect(() => {
    let alive = true
    let retry: ReturnType<typeof setTimeout> | undefined
    // the bridge may still be starting (desktop icon) or restarting: keep trying, or nothing of this
    // session would ever be saved – saving waits for the first successful load
    const load = (delay: number) => {
      loadHistory()
        .then((stored) => {
          if (!alive) return
          // runs started while the bridge was not reachable yet stay (newest first)
          setRecords((current) => [
            ...current.filter((r) => !stored.some((s) => s.id === r.id)),
            ...stored,
          ])
          setLoaded(true)
          setError(null)
          for (const record of stored)
            if (record.status === "running") watch(record)
        })
        .catch((caught: unknown) => {
          if (!alive) return
          setError(
            `Verlauf konnte nicht geladen werden: ${caught instanceof Error ? caught.message : String(caught)}`
          )
          retry = setTimeout(() => load(Math.min(delay * 2, 30_000)), delay)
        })
    }
    load(2000)
    return () => {
      alive = false
      clearTimeout(retry)
      stopWatching()
    }
  }, [watch])

  const recordsRef = useRef(records)
  useEffect(() => {
    recordsRef.current = records
    if (loaded) void saveHistory(records).catch(() => undefined)
  }, [loaded, records])

  // A picture or clip whose shape the settings didn't tell (tools keep the source's shape):
  // measured once when it is there, so the feed shows it whole instead of cut to a square.
  const measuring = useRef(new Set<string>())
  useEffect(() => {
    if (!loaded) return
    const todo = records
      .filter(
        (r) =>
          r.status === "completed" &&
          !r.measured &&
          r.urls[0] &&
          (r.surface === "image" || r.surface === "video") &&
          !measuring.current.has(r.id)
      )
      .slice(0, 6)
    for (const record of todo) {
      measuring.current.add(record.id)
      void measureMedia(record.urls[0]!, record.surface).then((ratio) => {
        measuring.current.delete(record.id)
        update(record.id, {
          measured: true,
          ...(ratio && Math.abs(ratio - record.aspect) > 0.01
            ? { aspect: ratio }
            : {}),
        })
      })
    }
  }, [loaded, records, update])

  // Pick up runs another browser started, finished or deleted.
  useEffect(() => {
    if (!loaded) return
    const refresh = () => {
      fetchStudioState()
        .then((state) => {
          const known = new Set(recordsRef.current.map((r) => r.id))
          setRecords((current) => mergeRemote(current, state))
          // watchRequest shares one poll per request id, so a repeat is harmless
          for (const record of state.runs)
            if (record.status === "running" && !known.has(record.id))
              watch(record)
        })
        .catch(() => undefined)
    }
    const timer = window.setInterval(refresh, REFRESH_MS)
    window.addEventListener("focus", refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [loaded, watch])

  const submit = useCallback(
    async (
      plane: GenerationPlane,
      projectId?: string,
      /** throw the reason instead of showing it in the dock (Fashion-Werkstatt shows it on its block) */
      rethrow = false
    ): Promise<RunRecord | null> => {
      setError(null)
      const model = getModel(plane.model)
      try {
        const queued = await submitGeneration(plane)
        const record: RunRecord = {
          id: queued.requestId,
          requestId: queued.requestId,
          surface: model.surface,
          modelId: model.id,
          // tools name the AI model they ran on: "Hintergrund tauschen · FLUX.2 Klein 4B (lokal)"
          modelLabel: model.tool?.engine
            ? `${model.tool.title} · ${model.tool.engine} (${model.info?.runsOn === "labor" ? "Labor" : "lokal"})`
            : model.label,
          prompt: plane.prompt.text,
          settings: plane.settings,
          ...(projectId ? { projectId } : {}),
          // code results are pages, shown as landscape previews
          aspect:
            model.surface === "code"
              ? 16 / 10
              : aspectFromSettings(plane.settings),
          status: "running",
          urls: [],
          createdAt: Date.now(),
        }
        setRecords((current) => [record, ...current])
        watch(record)
        return record
      } catch (caught) {
        if (rethrow) throw caught
        setError(caught instanceof Error ? caught.message : String(caught))
        return null
      }
    },
    [watch]
  )

  const cancel = useCallback(
    async (id: string) => {
      const record = records.find((r) => r.id === id)
      if (!record || record.status !== "running") return
      try {
        await cancelGeneration({ requestIds: [record.requestId] })
        update(id, { status: "failed", error: "Canceled" })
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught))
      }
    },
    [records, update]
  )

  const remove = useCallback((id: string) => {
    setRecords((current) => current.filter((r) => r.id !== id))
    void deleteHistory([id]).catch(() => undefined)
  }, [])

  const running = records.filter((r) => r.status === "running")

  return { records, running, loaded, error, submit, cancel, remove, setError }
}

/** Adds runs only the bridge knows, takes finished results over local "running"
    rows, and drops deleted runs. Returns `current` itself when nothing changed. */
function mergeRemote(current: RunRecord[], state: StudioState): RunRecord[] {
  const deleted = new Set(state.deletedRuns)
  const byId = new Map(current.map((r) => [r.id, r]))
  let changed = current.some((r) => deleted.has(r.id))
  for (const remote of state.runs) {
    const local = byId.get(remote.id)
    if (!local || (local.status === "running" && remote.status !== "running")) {
      byId.set(remote.id, remote)
      changed = true
    } else if (
      // a finished result as the bridge keeps it (a renamed file, a model name filled in later)
      local.status !== "running" &&
      (remote.urls.join("\n") !== local.urls.join("\n") ||
        remote.modelLabel !== local.modelLabel)
    ) {
      byId.set(remote.id, { ...local, ...remote })
      changed = true
    } else if (
      remote.savedAs &&
      remote.savedAs.join("\n") !== (local.savedAs ?? []).join("\n")
    ) {
      byId.set(remote.id, { ...local, savedAs: remote.savedAs })
      changed = true
    }
  }
  if (!changed) return current
  return [...byId.values()]
    .filter((r) => !deleted.has(r.id))
    .sort((a, b) => b.createdAt - a.createdAt)
}

function settle(status: GenerationStatus): Partial<RunRecord> {
  const urls = [
    ...(status.images?.map((i) => i.url) ?? []),
    ...(status.video ? [status.video.url] : []),
    ...(status.code ? [status.code.url] : []),
  ]
  if (status.status === "completed" && urls.length > 0)
    return { status: "completed", urls }
  const reason =
    status.status === "nsfw"
      ? "Blocked by the content filter"
      : status.status === "canceled"
        ? "Canceled"
        : (describeError(status.error) ??
          "The generation did not produce media")
  return { status: "failed", error: reason }
}

function describeError(error: unknown): string | undefined {
  if (typeof error === "string") return error
  if (error && typeof error === "object") {
    const detail =
      (error as { detail?: unknown; message?: unknown }).detail ??
      (error as { message?: unknown }).message
    if (typeof detail === "string") return detail
  }
  return undefined
}
