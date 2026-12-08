import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"

/** Vivix-Cloud, Schalter „In Euro“ über der Galerie (Hendrik 09.12.2026): auf jeder Kachel links vom
    Modellnamen, was das Video ungefähr gekostet hat. Der Preis kommt aus dem letzten Kauf: so viel Euro
    bezahlt, so viele Credits (W und A zusammen, auch geschenkte) dafür bekommen. In diesem Browser gemerkt. */
interface EuroAnzeigeState {
  an: boolean
  setAn: (an: boolean) => void
  /** beim letzten Kauf bezahlt (€) */
  kaufEuro: number
  /** dafür bekommen (Credits, W + A) */
  kaufCredits: number
  setKauf: (euro: number, credits: number) => void
}

/** Stand 08.12.2026: 30 € bezahlt, dafür 10.800 W + 16.750 A = 27.550 Credits auf dem Konto */
export const KAUF_STANDARD = { euro: 30, credits: 27550 }

export const useEuroAnzeige = create<EuroAnzeigeState>()(
  persist(
    (set) => ({
      an: false,
      setAn: (an) => set({ an }),
      kaufEuro: KAUF_STANDARD.euro,
      kaufCredits: KAUF_STANDARD.credits,
      setKauf: (kaufEuro, kaufCredits) => set({ kaufEuro, kaufCredits }),
    }),
    { name: "ki.euro-anzeige.v1", storage: browserStorage() }
  )
)

/** Euro je Credit aus dem letzten Kauf (0, wenn nichts Sinnvolles eingetragen ist) */
export function euroJeCredit(state: Pick<EuroAnzeigeState, "kaufEuro" | "kaufCredits">): number {
  return state.kaufEuro > 0 && state.kaufCredits > 0 ? state.kaufEuro / state.kaufCredits : 0
}
