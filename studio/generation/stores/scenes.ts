import { create } from "zustand"

import { listScenes } from "../actions"

/** One Text-zu-3D project as the bridge keeps it (studio/3d/szenen/<id>/). */
export type Scene = {
  id: string
  titel: string
  erstellt?: number
  geaendert?: number
  /** steps that built something */
  schritte: number
  vorschau?: string | null
  glb?: string | null
  /** the .blend under Ergebnisse/KI-3D, once something is built */
  ablage?: string | null
  ordner?: string | null
}

/** The Text-zu-3D projects with their previews – for the sidebar covers and the overview
    in 3D › Text zu 3D. `refresh` after a step; the layout also refreshes now and then. */
interface ScenesState {
  scenes: Scene[]
  refresh: () => void
}

export const useScenes = create<ScenesState>()((set) => ({
  scenes: [],
  refresh: () =>
    void listScenes()
      .then((value) =>
        set({ scenes: (value as { szenen?: Scene[] }).szenen ?? [] })
      )
      .catch(() => undefined),
}))
