"use client"

import { Grid2x2, Grid2x2Check } from "lucide-react"

import { cn } from "@/lib/utils"

import { PromptBox } from "./prompt-box"

/** "Transparent" in the dock (Qwen-Image 2.1, Hendrik 04.12.2026): the next picture gets a see-through
    background – a PNG with alpha channel. The bridge wraps the prompt in the model card's RGBA frame. */
export function TransparentPill({
  on,
  onToggle,
}: {
  on: boolean
  onToggle: (on: boolean) => void
}) {
  const label = on
    ? "Transparent an – das Bild bekommt einen durchsichtigen Hintergrund (PNG mit Alphakanal). Klicken schaltet es aus."
    : "Transparent aus – normales Bild mit Hintergrund. Klicken ergibt ein PNG mit durchsichtigem Hintergrund."
  return (
    <PromptBox.Pill
      aria-label={label}
      aria-pressed={on}
      title={label}
      className={cn(on && "text-q-brand-primary")}
      start={on ? <Grid2x2Check /> : <Grid2x2 className="opacity-60" />}
      onClick={() => onToggle(!on)}
    >
      Transparent
    </PromptBox.Pill>
  )
}
