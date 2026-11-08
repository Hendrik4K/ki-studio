"use client"

import { Grid3x3 } from "lucide-react"

import { Slider } from "@/components/ui/slider"

import { DENSITY_ROW_HEIGHTS } from "./use-justified-gallery"

const MAX = DENSITY_ROW_HEIGHTS.length - 1

/** Tile-size control: left = larger tiles, right = smaller (towards the grid icon). The
    engine re-lays out with scroll anchoring. */
export function DensityControl({
  value,
  onChange,
}: {
  value: number
  onChange: (level: number) => void
}) {
  return (
    <div
      className="flex w-32 shrink-0 items-center gap-2 text-muted-foreground"
      title="Kachelgröße – nach links größer, nach rechts kleiner"
    >
      {/* the slider first, the grid at the right end; turned round: pulling it right makes
          the tiles smaller, and it fills from the right (track and filled part swap colours) */}
      <Slider
        // the part left of the knob is solid grey over the green track: knob at the right end
        // = all grey, at the left end = all green
        className="[&_[data-slot=slider-range]]:bg-[#2c2d31] [&_[data-slot=slider-track]]:bg-primary"
        aria-label="Kachelgröße"
        min={0}
        max={MAX}
        step={1}
        value={[MAX - value]}
        onValueChange={(v) => onChange(MAX - (Array.isArray(v) ? v[0]! : v))}
      />
      <Grid3x3 className="size-3.5 shrink-0" aria-hidden />
    </div>
  )
}
