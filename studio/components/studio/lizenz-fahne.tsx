import { Flag } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * Die kleine rote Fahne für Ergebnisse (und Modelle) mit eingeschränkter Lizenz – der Grund steht
 * im Tooltip („Nicht weitergeben/veröffentlichen – Lizenz: …“). Liegt über dem Bild, nie darin:
 * kein Wasserzeichen. Die Liste: lib/studio/eingeschraenkte-modelle.json.
 */
export function LizenzFahne({
  text,
  className,
  klein = false,
}: {
  text: string
  className?: string
  /** in der Modellauswahl: dezent, ohne Hintergrund */
  klein?: boolean
}) {
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      className={cn(
        "pointer-events-auto flex shrink-0 items-center justify-center",
        klein
          ? "size-4 text-red-500"
          : "size-6 rounded-md bg-red-600 text-white shadow-md",
        className
      )}
    >
      <Flag
        className={klein ? "size-3" : "size-3.5"}
        fill="currentColor"
        strokeWidth={2.5}
      />
    </span>
  )
}
