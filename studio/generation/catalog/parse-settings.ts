import { parseAspect } from "./aspect"
import type { ModelEntry } from "./types"

export function parseSettings(
  model: ModelEntry,
  raw: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(model.settings)) {
    const value = raw[key]
    if (field.type === "enum") {
      const picked = typeof value === "string" ? value : field.default
      const own = field.custom && parseAspect(picked) === picked
      // a choice the catalog has since dropped (still saved in the browser) falls back to the default
      out[key] = field.values.includes(picked) || own ? picked : field.default
      continue
    }
    if (field.type === "range") {
      const picked = typeof value === "number" ? value : field.default
      if (picked < field.min || picked > field.max)
        throw new Error(`Invalid ${key}`)
      out[key] = picked
      continue
    }
    if (field.type === "seed") {
      const seed = typeof value === "number" ? value : field.default
      out[key] = Number.isInteger(seed) && seed >= 0 && seed < 2 ** 48 ? seed : -1
      continue
    }
    out[key] = typeof value === "boolean" ? value : field.default
  }
  return out
}
