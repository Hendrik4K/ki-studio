"use client"

import { cn } from "@/lib/utils"

/** How Blender shows the figure in a live preview – the same three balls everywhere (Hendrik
    26.11.2026, Runde 6): Textur, Clay, Mesh. */
export type RenderArt = "textur" | "clay" | "mesh"

export const RENDER_ARTEN: { wert: RenderArt; label: string; info: string }[] = [
  {
    wert: "textur",
    label: "Textur",
    info: "Wie sie ist: Haut, Haare, Kleidung – im Licht der Lampen",
  },
  {
    wert: "clay",
    label: "Clay",
    info: "Grau wie Ton – das Licht der Lampen ist am besten zu sehen",
  },
  { wert: "mesh", label: "Mesh", info: "Nur das Drahtgitter der Figur" },
]

/** The little ball in front of each render art: how the figure looks in it. */
export function RenderArtKugel({ wert }: { wert: RenderArt }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-block size-4 shrink-0 overflow-hidden rounded-full ring-1 ring-white/30",
        wert === "textur" &&
          "bg-[radial-gradient(circle_at_35%_35%,#f6d2b8,#c98a62_55%,#5a3423)]",
        wert === "clay" &&
          "bg-[radial-gradient(circle_at_35%_35%,#f0f0f0,#9a9a9a_55%,#3a3a3a)]",
        wert === "mesh" &&
          "bg-black/60 bg-[repeating-linear-gradient(0deg,transparent_0_3px,rgba(255,255,255,.55)_3px_4px),repeating-linear-gradient(90deg,transparent_0_3px,rgba(255,255,255,.55)_3px_4px)]"
      )}
    />
  )
}

/** The choice of render art as balls with their name beside them. `richtung`: „waagerecht“ (one
    line, for wide previews like the Lichtstudio in the Blender Studio) or „senkrecht“ (one under
    the other, for the narrow live cards of the Abläufe). The chosen one gets an orange ring.
    `className` places the box (position, background, showing under the mouse). */
export function RenderArtBaelle({
  wert,
  onWert,
  richtung = "waagerecht",
  className,
}: {
  wert: RenderArt
  onWert: (wert: RenderArt) => void
  richtung?: "waagerecht" | "senkrecht"
  className?: string
}) {
  return (
    <div
      role="group"
      aria-label="Render-Art"
      className={cn(
        "flex",
        richtung === "senkrecht" ? "flex-col gap-0.5" : "flex-row items-center gap-1",
        className
      )}
    >
      {RENDER_ARTEN.map((a) => (
        <button
          key={a.wert}
          type="button"
          title={a.info}
          aria-pressed={wert === a.wert}
          onClick={() => onWert(a.wert)}
          className={cn(
            "flex items-center gap-2 rounded-md py-1 pr-2.5 pl-1 text-left text-[13px] font-bold whitespace-nowrap text-white transition-colors",
            wert === a.wert
              ? "bg-[#e87d0d]/25 [&>span]:ring-2 [&>span]:ring-[#e87d0d]"
              : "hover:bg-white/15"
          )}
        >
          <RenderArtKugel wert={a.wert} />
          {a.label}
        </button>
      ))}
    </div>
  )
}
