"use client"

import { Star } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * Der Stern oben links auf einem Style im „Modelle Kleiderschrank“ (Hendrik 09.12.2026): unter der Maus ein
 * Umriss ohne Hintergrund, über dem Stern selbst bekommt er einen Hintergrund, ein Klick färbt ihn gelb
 * (gefüllt, wieder ohne Hintergrund) – markiert bleibt er immer sichtbar. Die Kachel braucht die Klasse
 * `group/vorlage`.
 */
export function StyleStern({
  an,
  name,
  onKlick,
}: {
  an: boolean
  name: string
  onKlick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={an}
      aria-label={
        an
          ? `Style „${name}“: Markierung entfernen`
          : `Style „${name}“ markieren`
      }
      title={
        an
          ? "Markiert – steht in den Bausteinen vorne. Klick: Markierung weg"
          : "Markieren – der Style steht dann in den Bausteinen vorne"
      }
      onClick={(e) => {
        e.stopPropagation()
        onKlick()
      }}
      className={cn(
        "absolute top-1 left-1 z-10 flex size-6 items-center justify-center rounded-md transition-[opacity,background-color] duration-150 outline-none focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[#e87d0d]",
        an
          ? "opacity-100"
          : "opacity-0 group-hover/vorlage:opacity-100 hover:bg-black/70 hover:backdrop-blur-sm"
      )}
    >
      <Star
        aria-hidden
        className={cn(
          "size-4 transition-colors",
          an
            ? "fill-[#facc15] text-[#facc15] drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
            : "fill-transparent text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
        )}
      />
    </button>
  )
}
