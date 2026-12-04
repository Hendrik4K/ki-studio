import type { GenerationPlane, SettingField } from "./types"

/** [min, max, default, step] */
type Range = readonly [number, number, number, number]

/** Fine settings of a local diffusion model (steps, CFG, sampler, scheduler, shift) and its seed.
    Defaults are exactly the values the bridge used to hard-wire (tuning() in
    ~/ki-studio/comfy-bruecke.py), so nothing changes until someone moves them;
    the first sampler/scheduler listed is the default. Hidden from the dock until
    ticked in "Alle Einstellungen". */
export function tuningSettings(tuning: {
  steps?: Range
  cfg?: Range
  samplers?: readonly string[]
  schedulers?: readonly string[]
  shift?: Range
}): Record<string, SettingField> {
  const range = ([min, max, value, step]: Range): SettingField => ({
    type: "range",
    min,
    max,
    default: value,
    step,
  })
  const settings: Record<string, SettingField> = {}
  if (tuning.steps) settings.steps = range(tuning.steps)
  if (tuning.cfg) settings.cfg = range(tuning.cfg)
  if (tuning.samplers?.length)
    settings.sampler = {
      type: "enum",
      values: tuning.samplers,
      default: tuning.samplers[0]!,
    }
  if (tuning.schedulers?.length)
    settings.scheduler = {
      type: "enum",
      values: tuning.schedulers,
      default: tuning.schedulers[0]!,
    }
  if (tuning.shift) settings.shift = range(tuning.shift)
  // jedes lokale Modell kann einen festen Seed (Hendrik 04.12.2026); −1 = Zufall wie bisher
  settings.seed = SEED_FELD
  return settings
}

/** The fine settings of a request, as the bridge reads them. */
export function tuningBody(plane: GenerationPlane): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  for (const key of ["steps", "cfg", "sampler", "scheduler", "shift"])
    if (plane.settings[key] !== undefined) body[key] = plane.settings[key]
  return { ...body, ...seedBody(plane) }
}

/** Seed (Hendrik 04.12.2026): feste ganze Zahl oder −1 = Zufall (`components/studio/seed-feld.tsx`) */
export const SEED_FELD: SettingField = { type: "seed", default: -1 }

/** `{ seed }` nur bei einer festen Zahl – sonst würfelt die Brücke (seed_of) */
export function seedBody(plane: GenerationPlane): { seed?: number } {
  const seed = plane.settings.seed
  return typeof seed === "number" && Number.isInteger(seed) && seed >= 0
    ? { seed }
    : {}
}
