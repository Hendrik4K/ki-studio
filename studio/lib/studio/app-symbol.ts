"use client"

import { create } from "zustand"

/** version: bumped whenever another app symbol is chosen, so every picture of it reloads.
    open: the app-symbol strip in the storage settings is unfolded (the sidebar footer opens it). */
export const useAppSymbol = create<{
  version: number
  open: boolean
  bump: () => void
  setOpen: (open: boolean) => void
}>()((set) => ({
  version: 0,
  open: false,
  bump: () => set((state) => ({ version: state.version + 1 })),
  setOpen: (open) => set({ open }),
}))

export function appSymbolSrc(version: number, name?: string): string {
  return name
    ? `/api/app-symbol?name=${encodeURIComponent(name)}`
    : `/api/app-symbol?v=${version}`
}
