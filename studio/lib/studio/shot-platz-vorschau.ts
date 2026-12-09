import { STANDARD_SHOTS, type PlanShot } from "./shot-planer"

/**
 * Ausgegraute Vorschau für leere Plätze im Shot-Planer (Hendrik 08.12.2026): statt nur „frei“ eine blasse Figur in der
 * Perspektive des Platzes. Notlösung aus den Blender-Renders der Professorin (studio/public/shot-platz/), später durch
 * einen neutralen Render ersetzen. Gilt nur für die acht Standard-Plätze, solange ihre Kamera unverändert ist.
 */
export function platzVorschau(s: PlanShot): string | undefined {
  const std = STANDARD_SHOTS.find((x) => x.id === s.id)
  if (!std) return undefined
  const gleich =
    std.winkel === s.winkel &&
    std.neigung === s.neigung &&
    std.brennweite === s.brennweite &&
    std.rahmen[0] === s.rahmen[0] &&
    std.rahmen[1] === s.rahmen[1] &&
    (std.ziel ?? "") === (s.ziel ?? "")
  return gleich ? `/shot-platz/${s.id}.webp` : undefined
}
