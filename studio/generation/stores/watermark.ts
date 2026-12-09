import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "./browser-storage"

/** Speichereinstellungen › „Modell-Wasserzeichen“: the model's name small on every tile in the
    studio and on downloaded copies of pictures – the files themselves (and under Ergebnisse)
    stay untouched. Remembered in this browser. */
interface WatermarkState {
  on: boolean
  setOn: (on: boolean) => void
}

export const useWatermark = create<WatermarkState>()(
  persist(
    (set) => ({
      on: false,
      setOn: (on) => set({ on }),
    }),
    { name: "hf.watermark.v1", storage: browserStorage() }
  )
)

/** "FLUX.2 Klein 4B (lokal)" → "FLUX.2 Klein 4B", "Vivix W1.2 (Cloud)" → "Vivix W1.2" */
export function watermarkLabel(model?: string): string {
  return (model ?? "").replace(/\s*\((lokal|Labor|Cloud)\)\s*$/, "").trim()
}

/** What a download of this result is stamped with – only pictures, only with the switch on. */
export function watermarkFor(
  kind: string | undefined,
  model?: string
): string | undefined {
  if (!useWatermark.getState().on || kind !== "image") return undefined
  return watermarkLabel(model) || undefined
}
