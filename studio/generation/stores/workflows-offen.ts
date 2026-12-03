import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"

interface WorkflowsOffenState {
  /** „Workflows“ in der Seitenleiste ausgeklappt (Hendrik 03.12.2026): dann stehen alle Abläufe da,
      darunter die archivierten, und das Plus. Eingeklappt nur die angehefteten. */
  offen: boolean
  setOffen: (offen: boolean) => void
}

export const useWorkflowsOffen = create<WorkflowsOffenState>()(
  persist(
    (set) => ({
      offen: false,
      setOffen: (offen) => set({ offen }),
    }),
    { name: "hf.workflows-offen.v1", storage: browserStorage() }
  )
)
