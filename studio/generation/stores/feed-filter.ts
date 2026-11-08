import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"

interface FeedFilterState {
  /** Per area ("image", "video", "code"): the switch above the feed – only what the
      generators made (Bild, Video) or only the kind chosen above (Code). Off shows everything
      mixed; kept across sessions. */
  only: Record<string, boolean>
  toggleOnly: (surface: string) => void
}

export const useFeedFilter = create<FeedFilterState>()(
  persist(
    (set) => ({
      only: {},
      toggleOnly: (surface) =>
        set((state) => ({
          only: { ...state.only, [surface]: !state.only[surface] },
        })),
    }),
    { name: "hf.feed-filter.v1", storage: browserStorage() }
  )
)
