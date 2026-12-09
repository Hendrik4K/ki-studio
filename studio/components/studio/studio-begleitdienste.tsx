"use client"

import { usePathname } from "next/navigation"

import { FernSpiegel } from "@/components/studio/fern-spiegel"
import { KarteHinweis } from "@/components/studio/karte-hinweis"
import { LifeSign } from "@/components/studio/life-sign"

/** The Claude app neither wakes ComfyUI nor broadcasts private conversations. */
export function StudioBegleitdienste() {
  const pathname = usePathname()
  if (pathname === "/claude-konsole" || pathname === "/claude-konsole/")
    return null

  return (
    <>
      <LifeSign />
      <FernSpiegel />
      <KarteHinweis />
    </>
  )
}
