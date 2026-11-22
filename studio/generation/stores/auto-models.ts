import { create } from "zustand"

import {
  MODELS,
  defaultModel,
  registerAutoModels,
  registerFaehigkeiten,
  type Faehigkeiten,
} from "../catalog"
import type { AutoModelSpec } from "../catalog/auto-models"
import { useActive } from "./active"

interface AutoModelsState {
  /** Everything the bridge found – also those still testing or not usable. */
  specs: AutoModelSpec[]
  /** Bumps whenever the unlocked set in the catalog changed: lists recompute on it. */
  version: number
  /** faehigkeiten: what the bridge on KI-Kiste can do beyond that (FILM, MMAudio, Wan S2V) */
  apply: (specs: AutoModelSpec[], faehigkeiten?: Faehigkeiten) => void
}

/** Models the bridge set up by itself (drop a file into KI-Modelle/Bild …). */
export const useAutoModels = create<AutoModelsState>()((set) => ({
  specs: [],
  version: 0,
  apply: (specs, faehigkeiten) => {
    set((state) => {
      const models = registerAutoModels(specs)
      const faehig = faehigkeiten ? registerFaehigkeiten(faehigkeiten) : false
      return {
        specs,
        version: models || faehig ? state.version + 1 : state.version,
      }
    })
    // the model chosen last time is gone from the bridge (file removed, not usable anymore)
    const chosen = useActive.getState().model
    const fallback = defaultModel()
    if (
      chosen.startsWith("auto-") &&
      !MODELS.some((m) => m.id === chosen) &&
      fallback
    )
      useActive.getState().setModel(fallback.id)
  },
}))
