import { create } from "zustand"

import { registerAutoModels } from "../catalog"
import type { AutoModelSpec } from "../catalog/auto-models"

interface AutoModelsState {
  /** Everything the bridge found – also those still testing or not usable. */
  specs: AutoModelSpec[]
  /** Bumps whenever the unlocked set in the catalog changed: lists recompute on it. */
  version: number
  apply: (specs: AutoModelSpec[]) => void
}

/** Models the bridge set up by itself (drop a file into KI-Modelle/Bild …). */
export const useAutoModels = create<AutoModelsState>()((set) => ({
  specs: [],
  version: 0,
  apply: (specs) =>
    set((state) => ({
      specs,
      version: registerAutoModels(specs) ? state.version + 1 : state.version,
    })),
}))
