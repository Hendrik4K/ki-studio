"use client"

/** „Alle Generationen“ (Home › Alle ansehen), rechts neben der Überschrift (Hendrik 03.12.2026):
    ein Schalter „Alle / Bilder / Videos“ und rechts davon die Modelle, von denen es dabei Ergebnisse
    gibt. Ein Modell-Knopf wird grün und zeigt nur dessen Ergebnisse; immer nur eines, ein zweiter
    Klick hebt die Wahl auf. Die Bereiche Bild und Video selbst bleiben ohne diese Knöpfe. */

import { cn } from "@/lib/utils"

export type GenerationenArt = "alle" | "image" | "video"

const ARTEN: { id: GenerationenArt; name: string }[] = [
  { id: "alle", name: "Alle" },
  { id: "image", name: "Bilder" },
  { id: "video", name: "Videos" },
]

export function GenerationenFilter({
  art,
  onArt,
  modelle,
  modell,
  onModell,
}: {
  art: GenerationenArt
  onArt: (art: GenerationenArt) => void
  /** die Modelle mit Ergebnissen in dieser Art, in der Reihenfolge des Modell-Menüs */
  modelle: { id: string; name: string }[]
  modell: string | null
  onModell: (id: string | null) => void
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 overflow-x-auto [scrollbar-width:none]">
      <div
        role="radiogroup"
        aria-label="Welche Ergebnisse"
        className="flex shrink-0 items-center rounded-full border border-white/10 p-0.5"
      >
        {ARTEN.map((eintrag) => (
          <button
            key={eintrag.id}
            type="button"
            role="radio"
            aria-checked={art === eintrag.id}
            onClick={() => onArt(eintrag.id)}
            className={cn(
              "h-7 rounded-full px-3 text-xs font-medium transition-colors",
              art === eintrag.id
                ? "bg-white/12 text-foreground"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {eintrag.name}
          </button>
        ))}
      </div>
      {modelle.length > 1 ? (
        <div
          role="group"
          aria-label="Nur Ergebnisse eines Modells zeigen"
          className="flex shrink-0 items-center gap-1.5"
        >
          {modelle.map((eintrag) => {
            const an = modell === eintrag.id
            return (
              <button
                key={eintrag.id}
                type="button"
                aria-pressed={an}
                onClick={() => onModell(an ? null : eintrag.id)}
                title={
                  an
                    ? `Gerade nur ${eintrag.name} – klicken für alle Modelle`
                    : `Nur Ergebnisse von ${eintrag.name} zeigen`
                }
                className={cn(
                  "flex h-8 items-center rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors",
                  an
                    ? "border-primary/60 bg-primary/10 text-primary"
                    : "border-white/10 text-q-text-secondary hover:text-foreground"
                )}
              >
                {eintrag.name}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
