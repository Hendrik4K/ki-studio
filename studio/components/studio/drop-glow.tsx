"use client"

import { ImagePlus } from "lucide-react"

import { cn } from "@/lib/utils"

import { MarchingBorder } from "./marching-border"

/**
 * Laid over a box while a file is dragged over it: a soft green glow around it, a light-green
 * rim that fades softly inwards into the grey, a slow green pulse in the dark middle and
 * "Hier ablegen" – so it is clear at once where the picture goes. The box needs `relative`
 * and its own rounding.
 */
export function DropGlow({
  label = "Hier ablegen",
  radius = 26,
  over = true,
  className,
}: {
  label?: string
  /** the dragged thing is over this very box (else only somewhere in the window): brighter */
  over?: boolean
  /** the box's corner rounding in px, for the moving dashes */
  radius?: number
  className?: string
}) {
  return (
    <div
      aria-hidden
      className={cn(
        // outside, the box glows softly green and breathes with the pulse inside
        "pointer-events-none absolute inset-0 z-30 animate-[q-drop-glow_2.4s_ease-in-out_infinite] overflow-hidden rounded-[inherit] bg-[#161616]/92 backdrop-blur-sm motion-reduce:animate-none",
        over && "ring-2 ring-primary/70",
        className
      )}
    >
      {/* the moving green dashes: here something is happening */}
      <MarchingBorder active radius={radius} className="z-10" />
      {/* the rim: no solid line (the moving dashes are the edge) – a soft green that melts
          into the grey towards the middle */}
      <span className="absolute inset-0 rounded-[inherit] shadow-[inset_0_0_16px_3px_color-mix(in_oklab,var(--primary)_50%,transparent),inset_0_0_70px_18px_color-mix(in_oklab,var(--primary)_16%,transparent)]" />
      <span className="absolute top-1/2 left-1/2 aspect-square h-[150%] max-h-96 animate-[q-drop-pulse_2.4s_ease-in-out_infinite] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--primary)_32%,transparent),transparent)] motion-reduce:animate-none" />
      <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-primary">
        <ImagePlus className="size-7" strokeWidth={1.75} />
        <span className="text-xs font-extrabold tracking-[0.2em] uppercase">
          {label}
        </span>
      </span>
    </div>
  )
}
