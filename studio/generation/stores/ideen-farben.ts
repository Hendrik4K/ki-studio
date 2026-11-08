import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"

/** Home › a click on „Ideen“ in the headline: its three colours, the way the bands lie (angle)
    and how they move – running along or turning – remembered in this browser. */
export type IdeenMotion = "run" | "turn"

export interface IdeenColors {
  colors: [string, string, string]
  /** CSS gradient angle: 0 = bands lie flat (colours change upwards), 90 = to the right */
  angle: number
  motion: IdeenMotion
  /** 0 = still, 10 = fastest */
  speed: number
  reverse: boolean
}

/** pink, orange, neon green (the studio's lime) */
export const IDEEN_DEFAULT: IdeenColors = {
  colors: ["#ff5cb0", "#ff8a2a", "#d1fe17"],
  angle: 100,
  motion: "run",
  speed: 3,
  reverse: false,
}

interface IdeenState extends IdeenColors {
  set: (patch: Partial<IdeenColors>) => void
  setColor: (index: number, color: string) => void
  reset: () => void
}

export const useIdeenColors = create<IdeenState>()(
  persist(
    (set) => ({
      ...IDEEN_DEFAULT,
      set: (patch) => set(patch),
      setColor: (index, color) =>
        set((state) => {
          const colors = [...state.colors] as IdeenColors["colors"]
          colors[index] = color
          return { colors }
        }),
      reset: () => set(IDEEN_DEFAULT),
    }),
    {
      name: "hf.ideen-farben.v1",
      storage: browserStorage(),
      partialize: ({ colors, angle, motion, speed, reverse }) => ({
        colors,
        angle,
        motion,
        speed,
        reverse,
      }),
    }
  )
)

/** Seconds for one round at a speed of 1–10 (0 = still): 3 → 8 s. */
export function ideenSeconds(speed: number): number {
  return 24 / Math.max(speed, 0.1)
}
