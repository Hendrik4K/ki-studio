import { Play } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * Marks a preview as a video: a larger half-transparent grey circle with a white arrow in the
 * middle. It steps aside while the pointer is over the tile (the video plays then) – the tile
 * needs the `group` class.
 */
export function VideoBadge({
  size = "md",
  className,
}: {
  size?: "sm" | "md"
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-neutral-500/45 text-white backdrop-blur-[2px] transition-opacity duration-200 group-hover:opacity-0",
        size === "sm" ? "size-9" : "size-14",
        className
      )}
    >
      <Play
        className={cn("translate-x-[6%]", size === "sm" ? "size-4" : "size-6")}
        fill="currentColor"
        strokeWidth={0}
      />
    </span>
  )
}
