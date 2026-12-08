import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"

/** Vivix-Cloud, Schalter „In Euro“ über der Galerie (Hendrik 09.12.2026): auf jeder Kachel links vom
    Modellnamen, was das Video ungefähr gekostet hat. In diesem Browser gemerkt. */
interface EuroAnzeigeState {
  an: boolean
  setAn: (an: boolean) => void
}

export const useEuroAnzeige = create<EuroAnzeigeState>()(
  persist(
    (set) => ({
      an: false,
      setAn: (an) => set({ an }),
    }),
    { name: "ki.euro-anzeige.v1", storage: browserStorage() }
  )
)
