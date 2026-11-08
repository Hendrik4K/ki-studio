"use client"

import { cn } from "@/lib/utils"

/**
 * A dashed frame that keeps moving round its box: grey while it waits for a picture, pulsing
 * green now and then – here something goes, the eye is drawn to it – and green with a soft glow
 * while a file is dragged over it. Lies over the box's edge, above whatever is inside (a title
 * band must not hide it); the box needs `relative` (and the same rounding as `radius`).
 */
export function MarchingBorder({
  active = false,
  radius = 16,
  color,
  className,
}: {
  /** a file is over the box */
  active?: boolean
  /** corner rounding in px, like the box's */
  radius?: number
  /** the idle colour instead of grey, e.g. a template place's own colour */
  color?: string
  className?: string
}) {
  return (
    <svg
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 z-10 size-full overflow-visible transition-[filter] duration-200",
        active
          ? "drop-shadow-[0_0_6px_color-mix(in_oklab,var(--primary)_70%,transparent)]"
          : !color &&
              "animate-[q-border-glow_3.6s_ease-in-out_infinite] motion-reduce:animate-none",
        className
      )}
    >
      <rect
        rx={radius}
        ry={radius}
        fill="none"
        strokeWidth={2}
        strokeDasharray="10 8"
        className={cn(
          "transition-[stroke] duration-200 motion-reduce:animate-none",
          active
            ? "animate-[q-ants_0.7s_linear_infinite] stroke-primary"
            : color
              ? "animate-[q-ants_1.6s_linear_infinite]"
              : "animate-[q-ants_1.6s_linear_infinite,q-border-pulse_3.6s_ease-in-out_infinite] stroke-white/25"
        )}
        // 1 px in from the edge, so the 2 px line lies exactly on the box's border
        style={{
          ...(color && !active ? { stroke: color } : {}),
          x: 1,
          y: 1,
          width: "calc(100% - 2px)",
          height: "calc(100% - 2px)",
        }}
      />
    </svg>
  )
}
