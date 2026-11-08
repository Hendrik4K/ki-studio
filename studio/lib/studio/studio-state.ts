import { changeStudioState, loadStudioState } from "@/generation/actions"

import type { RunRecord } from "./history"
import type { Project } from "./projects"

/** Projects and history kept by the local bridge, shared by every browser on this PC. */
export interface StudioState {
  projects: Project[]
  runs: RunRecord[]
  deletedRuns: string[]
  deletedProjects: string[]
}

export interface StudioStateChange {
  upsertRuns?: RunRecord[]
  deleteRuns?: string[]
  upsertProjects?: Project[]
  deleteProjects?: string[]
}

export async function fetchStudioState(): Promise<StudioState> {
  return parseState(await loadStudioState())
}

export async function pushStudioState(
  change: StudioStateChange
): Promise<StudioState> {
  return parseState(await changeStudioState(change))
}

function parseState(raw: unknown): StudioState {
  const data =
    raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  return {
    projects: list(data.projects).filter(isProject),
    runs: list(data.runs).filter(isRunRecord).map(withAspect),
    deletedRuns: list(data.deletedRuns).filter(isString),
    deletedProjects: list(data.deletedProjects).filter(isString),
  }
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function isString(value: unknown): value is string {
  return typeof value === "string"
}

function isProject(value: unknown): value is Project {
  if (value === null || typeof value !== "object") return false
  const p = value as Record<string, unknown>
  return (
    typeof p.id === "string" &&
    typeof p.name === "string" &&
    typeof p.createdAt === "number"
  )
}

/** One entry without a usable shape (written by a script, not the studio) laid the whole feed out
    as nothing – 8.11.2026, 90 entries with `aspect: null`. Square until the picture is measured. */
function withAspect(record: RunRecord): RunRecord {
  const ok =
    typeof record.aspect === "number" &&
    Number.isFinite(record.aspect) &&
    record.aspect > 0
  return ok ? record : { ...record, aspect: 1, measured: false }
}

export function isRunRecord(value: unknown): value is RunRecord {
  if (value === null || typeof value !== "object") return false
  const r = value as Record<string, unknown>
  return (
    typeof r.id === "string" &&
    typeof r.requestId === "string" &&
    typeof r.modelId === "string" &&
    typeof r.prompt === "string" &&
    typeof r.createdAt === "number" &&
    Array.isArray(r.urls)
  )
}
