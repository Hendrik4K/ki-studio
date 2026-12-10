import type { Surface } from "@/generation/catalog"

import { defaultKv, type Kv } from "./kv"
import { fetchStudioState, isRunRecord, pushStudioState } from "./studio-state"

export type RunStatus = "running" | "completed" | "failed"

/** One generation request and everything the studio shows about it. */
export interface RunRecord {
  id: string
  /** Platform request id; running rows resume their poll from it after a reload. */
  requestId: string
  surface: Surface
  modelId: string
  modelLabel: string
  prompt: string
  settings: Record<string, unknown>
  /** Owning project, when generated from a project view. */
  projectId?: string
  /** made by a Fashion-Werkstatt workflow ("Tutorial Licht" …): its name and icon – the gallery shows
      these instead of the tool that ran ("3D-Ansicht veredeln") */
  werkstatt?: { titel: string; icon: string }
  /** Aspect ratio as width / height, used by the justified feed before media loads. */
  aspect: number
  /** `aspect` was measured on the finished picture or clip (tools keep their source's shape,
      which the settings don't tell) */
  measured?: boolean
  status: RunStatus
  /** Result URLs: one video or N images. */
  urls: string[]
  error?: string
  createdAt: number
  /** Where each result lies under ~/ki-studio/Ergebnisse; filled in by the bridge, never stored. */
  savedAs?: string[]
  /** rote Fahne: Kennungen eingeschränkter Modelle (lib/studio/eingeschraenkte-modelle.json), von der
      Brücke eingetragen – das Ergebnis nicht weitergeben oder veröffentlichen */
  lizenz?: string[]
}

/** Browser-local history from before the bridge kept it; moved over once, then cleared. */
const LEGACY_KEY = "history.v1"
const MAX_RECORDS = 400

/** History lives in the local bridge so every browser on this PC sees the same runs. */
export async function loadHistory(kv: Kv = defaultKv()): Promise<RunRecord[]> {
  const legacy = await kv.get<unknown>(LEGACY_KEY)
  const legacyRuns = Array.isArray(legacy) ? legacy.filter(isRunRecord) : []
  if (legacyRuns.length === 0) return (await fetchStudioState()).runs
  const state = await pushStudioState({ upsertRuns: legacyRuns })
  await kv.set(LEGACY_KEY, [])
  return state.runs
}

/** Upserts only; a removal goes through `deleteHistory` so other browsers drop it too. */
export async function saveHistory(records: RunRecord[]): Promise<void> {
  await pushStudioState({ upsertRuns: records.slice(0, MAX_RECORDS) })
}

export async function deleteHistory(ids: string[]): Promise<void> {
  await pushStudioState({ deleteRuns: ids })
}

/** Parses "16:9" / "9:16" / "1:1" style enum values; 1 when unknown. */
export function aspectFromSettings(settings: Record<string, unknown>): number {
  const raw = settings.aspect_ratio ?? settings.aspectRatio ?? settings.ratio
  if (typeof raw !== "string") return 1
  const [w, h] = raw.split(/[:x/]/).map(Number)
  return w && h ? w / h : 1
}
