import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"

interface DetailViewState {
  /** The opened picture shows its details beside it (or only the prompt under it). Kept for
      every picture opened after, until it is changed again. */
  detailsOpen: boolean
  setDetailsOpen: (open: boolean) => void
  /** How large the pictures are in the library (all of its windows): a step 0 (small) … 4. */
  librarySize: number
  setLibrarySize: (size: number) => void
}

export const useDetailView = create<DetailViewState>()(
  persist(
    (set) => ({
      detailsOpen: true,
      setDetailsOpen: (detailsOpen) => set({ detailsOpen }),
      librarySize: 2,
      setLibrarySize: (librarySize) => set({ librarySize }),
    }),
    { name: "hf.detail-view.v1", storage: browserStorage() }
  )
)
