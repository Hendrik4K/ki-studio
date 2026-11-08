import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"
import { useSettings } from "./settings"

export { parseAspect } from "../catalog/aspect"

interface CustomAspectState {
  /** the one own aspect ratio – offered by every model that can make any shape (Bild and
      Video on this PC), kept until it is changed */
  aspect: string | null
  setAspect: (aspect: string) => void
}

export const useCustomAspect = create<CustomAspectState>()(
  persist(
    (set, get) => ({
      aspect: null,
      setAspect: (aspect) => {
        const before = get().aspect
        set({ aspect })
        // models using the old own ratio take the new one – it is one slot everywhere
        if (!before || before === aspect) return
        const { byModel, set: setSetting } = useSettings.getState()
        for (const [modelId, values] of Object.entries(byModel))
          if (values.aspectRatio === before)
            setSetting(modelId, { aspectRatio: aspect })
      },
    }),
    { name: "hf.custom-aspect.v1", storage: browserStorage() }
  )
)
