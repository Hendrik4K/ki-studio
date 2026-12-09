import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"

/** Je Modell die gewählte Eingabe-Art (mediaModes), solange noch kein Bild drin ist – z. B. Vivix
    W1.2 „Start-/Endbild“ oder „Referenzen“ (Hendrik 08.12.2026). Mit Bildern zählt, was drin ist. */
interface EingabeWahlState {
  gewaehlt: Record<string, string>
  waehle: (modelId: string, modeId: string) => void
}

export const useEingabeWahl = create<EingabeWahlState>()(
  persist(
    (set) => ({
      gewaehlt: {},
      waehle: (modelId, modeId) =>
        set((state) => ({ gewaehlt: { ...state.gewaehlt, [modelId]: modeId } })),
    }),
    { name: "ki.eingabe-wahl.v1", storage: browserStorage() }
  )
)
