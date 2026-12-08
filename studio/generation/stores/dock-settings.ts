import { create } from "zustand"
import { persist } from "zustand/middleware"

import type { ModelEntry } from "../catalog/types"
import { browserStorage } from "./browser-storage"

/** How resolutions read in the dock: "2 MP · 1472 × 1472" or the other way round. */
export type ResolutionView = "mp" | "px"

interface DockSettingsState {
  /** Per model: which settings sit in the dock as pills (ticked in "Alle Einstellungen"). */
  shown: Record<string, string[]>
  resolutionView: ResolutionView
  /** The GPU/CPU gauges beside the dock: unfolded, or folded to a thin strip. */
  gaugesOpen: boolean
  setShown: (modelId: string, keys: string[]) => void
  toggleResolutionView: () => void
  toggleGauges: () => void
}

export const useDockSettings = create<DockSettingsState>()(
  persist(
    (set) => ({
      shown: {},
      resolutionView: "mp",
      gaugesOpen: true,
      toggleGauges: () => set((state) => ({ gaugesOpen: !state.gaugesOpen })),
      setShown: (modelId, keys) =>
        set((state) => ({ shown: { ...state.shown, [modelId]: keys } })),
      toggleResolutionView: () =>
        set((state) => ({
          resolutionView: state.resolutionView === "mp" ? "px" : "mp",
        })),
    }),
    { name: "hf.dock-settings.v1", storage: browserStorage() }
  )
)

/** Until someone ticks otherwise: aspect ratio and resolution, or else the model's
    first choice (e.g. the upscaler's factor). Fine settings stay in the dialog. */
export function defaultShown(model: ModelEntry): string[] {
  const keys = Object.keys(model.settings)
  // Code: its own settings from the start (the dock shows those of the chosen kind)
  if (model.surface === "code")
    return ["files", "engine", "css", "language", "thinking"].filter((k) =>
      keys.includes(k)
    )
  // "style": e.g. the Fashion-Sheet's look (Flatlay, unsichtbare Puppe …) – right in the dock
  // "qualitaet": Schnell/Fein of the big video models on kiste – right in the dock
  // "uebergang"/"kamera": Storyboard and LTX-2.5 on KI-Kiste – how sections join, how the camera moves
  // "modell": Sprechen lassen on KI-Kiste – LTX-2.5 or Wan S2V (only offered when S2V lies there)
  const basics = ["style", "modell", "uebergang", "aspectRatio", "resolution", "qualitaet", "kamera", "strength"].filter(
    (k) => keys.includes(k)
  )
  // Wan 2.2 14B on KI-Kiste with FILM: "32 (flüssiger)" right in the dock
  const fps = model.settings.fps
  if (fps?.type === "enum" && fps.values.some((v) => v.startsWith("32 (")))
    basics.push("fps")
  if (basics.length) return basics
  const firstEnum = keys.find((k) => model.settings[k]!.type === "enum")
  return firstEnum ? [firstEnum] : []
}

/** The settings shown in the dock for this model, in the model's own order. */
export function useShownSettings(model: ModelEntry): string[] {
  const chosen = useDockSettings((state) => state.shown[model.id])
  const wanted = chosen ?? defaultShown(model)
  return Object.keys(model.settings).filter(
    (key) => wanted.includes(key) && model.settings[key]!.type !== "boolean"
  )
}

/** What a request actually uses: ticked settings (in the dock) with their value, all
    others at the model's default – an unticked setting doesn't apply. Booleans can't
    be ticked and always keep their value. */
export function effectiveSettings(
  model: ModelEntry,
  values: Record<string, unknown>,
  shown: string[]
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(model.settings))
    result[key] =
      field.type === "boolean" ||
      shown.includes(key) ||
      model.dockFixed?.includes(key)
        ? (values[key] ?? field.default)
        : field.default
  return result
}
