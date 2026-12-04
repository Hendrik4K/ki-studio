import type { SettingField, ModelEntry } from "@/generation/catalog/types"

import type { FlowBlock } from "./fashion-flow"

/**
 * The settings of a picture model changed by hand in a block (FlowBlock.kiWerte, Hendrik 22.11.2026):
 * Lichtstufen, Shots and the picture menus of the AI Studio show ALL settings of their model
 * (components/studio/modell-einstellungen.tsx) – only what was moved is kept, the rest runs at the
 * standard. Keyed by what the block calls the model (Lichtstufen: its LichtKi, Shots: „blender“ /
 * „ki“, picture menus: the model's id).
 */

export type ModellWert = string | number | boolean

/** The values changed by hand for one model key of the block. */
export function kiWerteVon(
  block: Pick<FlowBlock, "kiWerte">,
  schluessel: string
): Record<string, ModellWert> {
  return block.kiWerte?.[schluessel] ?? {}
}

/** One value changed (undefined: back to the standard) – the patch for the block. */
export function kiWertPatch(
  block: Pick<FlowBlock, "kiWerte">,
  schluessel: string,
  key: string,
  wert: ModellWert | undefined
): Pick<FlowBlock, "kiWerte"> {
  const eigene = { ...kiWerteVon(block, schluessel) }
  if (wert === undefined) delete eigene[key]
  else eigene[key] = wert
  const alle = { ...block.kiWerte }
  if (Object.keys(eigene).length) alle[schluessel] = eigene
  else delete alle[schluessel]
  return { kiWerte: Object.keys(alle).length ? alle : undefined }
}

/** settings the blocks set themselves, never shown on a card (the blocks keep their own seed per block) */
const INTERN = new Set(["modell", "verfahren", "seed"])

/** The fields shown: the model's settings (with `felder` in place of its own), without `ausser`. */
export function modellFelder(
  model: ModelEntry | undefined,
  felder: Record<string, SettingField> = {},
  ausser: readonly string[] = []
): [string, SettingField][] {
  // „modell“ (veredeln: FLUX.2 or FLUX 3 Klein) is the block's choice of AI and „verfahren“ the realism
  // slider's way (Lichtstudio Runde 6) – never settings of the card
  return Object.entries({ ...model?.settings, ...felder }).filter(
    ([key]) => !INTERN.has(key) && !ausser.includes(key)
  )
}

/** Only the values that the model still has (and that fit its field) – what goes to the bridge. */
export function gueltigeWerte(
  felder: [string, SettingField][],
  werte: Record<string, ModellWert>
): Record<string, ModellWert> {
  const out: Record<string, ModellWert> = {}
  for (const [key, field] of felder) {
    const wert = werte[key]
    if (wert === undefined) continue
    if (field.type === "enum" && typeof wert === "string") {
      if (field.values.includes(wert)) out[key] = wert
    } else if (field.type === "range" && typeof wert === "number") {
      out[key] = Math.min(field.max, Math.max(field.min, wert))
    } else if (field.type === "boolean" && typeof wert === "boolean")
      out[key] = wert
  }
  return out
}

