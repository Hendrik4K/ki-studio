import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"

/** "Bild zu 3D": tidy the UV map right after building (blender/uv_aufraeumen.py) and render a
    360° turn of the model (blender/drehung.py) – the switches beside "3D-Objekt bauen",
    remembered in this browser. */
interface ThreeDOptionsState {
  uvAfter: boolean
  setUvAfter: (on: boolean) => void
  turn: boolean
  setTurn: (on: boolean) => void
}

export const useThreeDOptions = create<ThreeDOptionsState>()(
  persist(
    (set) => ({
      uvAfter: false,
      setUvAfter: (uvAfter) => set({ uvAfter }),
      turn: true,
      setTurn: (turn) => set({ turn }),
    }),
    { name: "hf.threed-options.v1", storage: browserStorage() }
  )
)
