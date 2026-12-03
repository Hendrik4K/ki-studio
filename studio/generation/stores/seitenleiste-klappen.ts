import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"

interface SeitenleisteKlappenState {
  /** „Workflows“ ausgeklappt (Hendrik 03.12.2026): dann stehen alle Abläufe da, darunter die
      archivierten, und das Plus. Eingeklappt nur die angehefteten. */
  offen: boolean
  setOffen: (offen: boolean) => void
  /** „Projekte“ ausgeklappt – genauso wie bei den Workflows */
  projekteOffen: boolean
  setProjekteOffen: (offen: boolean) => void
}

// der Name bleibt „workflows-offen“: so gilt Hendriks gespeicherter Stand weiter
export const useSeitenleisteKlappen = create<SeitenleisteKlappenState>()(
  persist(
    (set) => ({
      offen: false,
      setOffen: (offen) => set({ offen }),
      projekteOffen: false,
      setProjekteOffen: (projekteOffen) => set({ projekteOffen }),
    }),
    { name: "hf.workflows-offen.v1", storage: browserStorage() }
  )
)
