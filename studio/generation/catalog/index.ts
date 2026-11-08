import { MODELS as ALL_MODELS } from "./models.generated"
import { parseSettings } from "./parse-settings"
import { autoModelEntry, type AutoModelSpec } from "./auto-models"
import type { ModelEntry } from "./types"

/** Our own hardware only: the Higgsfield cloud models (no `info`) stay in the catalog but
    out of sight – unless NEXT_PUBLIC_CLOUD_MODELLE=1. */
const OWN_MODELS =
  process.env.NEXT_PUBLIC_CLOUD_MODELLE === "1"
    ? [...ALL_MODELS]
    : ALL_MODELS.filter((m) => m.info)

/** The studio on the lab PC "kiste" itself only offers what runs there: the "(Labor)" models.
    While the lab PC is paused (NEXT_PUBLIC_LABOR_PAUSIERT=1) this PC hides them instead. */
export const MODELS: ModelEntry[] =
  process.env.NEXT_PUBLIC_KI_STANDORT === "kiste"
    ? OWN_MODELS.filter((m) => m.info?.runsOn === "labor")
    : process.env.NEXT_PUBLIC_LABOR_PAUSIERT === "1"
      ? OWN_MODELS.filter((m) => m.info?.runsOn !== "labor")
      : OWN_MODELS

/** Models the bridge set up by itself (see auto-models.ts) join the catalog at runtime:
    replaces the previous set; answers whether anything changed. */
export function registerAutoModels(specs: AutoModelSpec[]): boolean {
  const next = specs
    .map((spec) => autoModelEntry(spec, ALL_MODELS))
    .filter((entry): entry is ModelEntry => entry !== undefined)
  const before = MODELS.filter((m) => m.id.startsWith("auto-"))
    .map((m) => `${m.id}:${m.info?.params}`)
    .join("|")
  const after = next.map((m) => `${m.id}:${m.info?.params}`).join("|")
  if (before === after) return false
  for (let i = MODELS.length - 1; i >= 0; i--)
    if (MODELS[i]!.id.startsWith("auto-")) MODELS.splice(i, 1)
  MODELS.push(...next)
  return true
}

export function getModel(id: string): ModelEntry {
  const model = MODELS.find((entry) => entry.id === id)
  if (!model) throw new Error(`Unknown model: ${id}`)
  return model
}

/** First video model, else the first model; undefined when no model files are installed. */
export function defaultModel(): ModelEntry | undefined {
  return MODELS.find((entry) => entry.surface === "video") ?? MODELS[0]
}

export type {
  GenerationPlane,
  MediaItem,
  MediaKind,
  MediaRole,
  ModelEntry,
  ModelInfo,
  PlatformPaths,
  PlatformRequest,
  Surface,
} from "./types"
export { parseSettings }
