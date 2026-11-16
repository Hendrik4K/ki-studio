"use client"

import { create } from "zustand"

/** Bumped whenever another app symbol is chosen, so every picture of it reloads. */
export const useAppSymbol = create<{ version: number; bump: () => void }>()(
  (set) => ({
    version: 0,
    bump: () => set((state) => ({ version: state.version + 1 })),
  })
)

export function appSymbolSrc(version: number, name?: string): string {
  return name
    ? `/api/app-symbol?name=${encodeURIComponent(name)}`
    : `/api/app-symbol?v=${version}`
}
