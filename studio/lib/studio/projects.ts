import { create } from "zustand"
import { persist, type PersistStorage } from "zustand/middleware"

import { fetchStudioState, pushStudioState } from "./studio-state"

export interface Project {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  /** "3d": a Text-zu-3D project – its own Blender scene and chat in the bridge
      (3D › Text zu 3D); opening it continues exactly that scene */
  art?: "3d"
  /** pinned: stays at the top of the list, with a red pin on its picture */
  pinned?: boolean
  /** shelved: out of the list (under "Abgelegt"), nothing deleted – generations and files stay */
  hidden?: boolean
}

type ProjectsState = {
  projects: Project[]
  create: (name: string, art?: Project["art"]) => Project
  rename: (id: string, name: string) => void
  remove: (id: string) => void
  touch: (id: string) => void
  setPinned: (id: string, pinned: boolean) => void
  setHidden: (id: string, hidden: boolean) => void
}

type PersistedProjects = { projects: Project[] }

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** Browser-local projects from before the bridge kept them; moved over once, then cleared. */
const LEGACY_KEY = "hf.projects.v1"

function takeLegacyProjects(): Project[] {
  try {
    const raw = localStorage.getItem(LEGACY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as { state?: { projects?: unknown } }
    const projects = parsed.state?.projects
    return Array.isArray(projects) ? (projects as Project[]) : []
  } catch {
    return []
  }
}

/** Projects live in the local bridge so every browser on this PC sees the same list. */
const bridgeStorage: PersistStorage<PersistedProjects> = {
  getItem: async () => {
    const legacy = takeLegacyProjects()
    const state = legacy.length
      ? await pushStudioState({ upsertProjects: legacy })
      : await fetchStudioState()
    if (legacy.length) localStorage.removeItem(LEGACY_KEY)
    return { state: { projects: state.projects }, version: 0 }
  },
  setItem: async (_name, value) => {
    await pushStudioState({ upsertProjects: value.state.projects })
  },
  removeItem: () => undefined,
}

/** Hydrated on the client with `useProjects.persist.rehydrate()`, never during SSR. */
export const useProjects = create<ProjectsState>()(
  persist(
    (set, get) => ({
      projects: [],
      create: (name, art) => {
        const now = Date.now()
        const project: Project = {
          id: newId(),
          name: name.trim() || "Untitled",
          createdAt: now,
          updatedAt: now,
          ...(art ? { art } : {}),
        }
        set({ projects: [project, ...get().projects] })
        return project
      },
      rename: (id, name) =>
        set((state) => ({
          projects: state.projects.map((p) =>
            p.id === id
              ? { ...p, name: name.trim() || p.name, updatedAt: Date.now() }
              : p
          ),
        })),
      remove: (id) => {
        set((state) => ({
          projects: state.projects.filter((p) => p.id !== id),
        }))
        void pushStudioState({ deleteProjects: [id] }).catch(() => undefined)
      },
      touch: (id) =>
        set((state) => ({
          projects: state.projects.map((p) =>
            p.id === id ? { ...p, updatedAt: Date.now() } : p
          ),
        })),
      setPinned: (id, pinned) =>
        set((state) => ({
          projects: state.projects.map((p) =>
            p.id === id ? { ...p, pinned } : p
          ),
        })),
      // shelving takes the pin off: a shelved project is out of the way, not on top
      setHidden: (id, hidden) =>
        set((state) => ({
          projects: state.projects.map((p) =>
            p.id === id
              ? { ...p, hidden, ...(hidden ? { pinned: false } : {}) }
              : p
          ),
        })),
    }),
    {
      name: "hf.projects.bridge",
      storage: bridgeStorage,
      partialize: (state) => ({ projects: state.projects }),
      skipHydration: true,
    }
  )
)
