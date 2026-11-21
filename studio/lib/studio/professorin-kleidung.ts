/**
 * Die Professorin: welche Kleidungsstücke sie ablegen darf (Hendrik 21.11.2026, Hausregel „geschmackvoll“).
 * Pure functions, used by the Kleiderschrank (components/studio/blender-modelle-teile.tsx), when a Vorlage is
 * saved (app/api/blender-vorlagen) and before every render (generation/actions.ts). Blender keeps to the same
 * rules on its own (blender/modell_aufnahmen.py, ausblend_regeln – read from the .blend's ki_* properties).
 *
 * - Das Bikini-Unterteil ist immer an.
 * - Oben bleibt immer Bikini-Oberteil ODER Jacke an: beide dürfen an sein, das letzte bleibt.
 * - Die Hose ist frei an- und ablegbar (das Bikini-Unterteil bleibt darunter).
 * - FSK-18-Schutz fest (Professor-Fassung, kiste – SCHUTZ_FEST): so streng wie bei Eight – Kleidung für den
 *   Oberkörper (Jacke) und die Hüfte (Hose) bleibt an; ein Bikini zählt dort nicht.
 */

export const PROF_JACKE = "Jacket_Geo"
export const PROF_BLUSE = "Blouse_Geo"
export const PROF_HOSE = "Pants_Geo"
export const PROF_OBERTEIL = "Bra_Geo"
export const PROF_UNTERTEIL = "Panty_Geo"
/** the old one-piece bikini, and the old suit in one piece (the original file) */
const PROF_BIKINI_ALT = "BraPanty_Geo"
const PROF_ANZUG_ALT = "CoatPaintOutfit"

/** the files Blender renders her from: her derived file, and the two the bridge sends there */
const PROF_DATEIEN = [
  "ProfessionalGirl-Teile.blend",
  "ProfessionalGirl(AutoRig).blend",
  "FemapleBase(AutoRig).blend",
]

/** Is this file the Professorin (by its name)? */
export const istProfessorinDatei = (blend: unknown): boolean =>
  typeof blend === "string" &&
  PROF_DATEIEN.includes(blend.slice(blend.lastIndexOf("/") + 1))

/** Clothes she misses for the upper body or the hips, like dazBedeckung for Eight: the jacket and the
    trousers – a bikini is underwear and does not count. */
export function profBedeckung(ausblenden: readonly string[]): string[] {
  const aus = new Set(ausblenden)
  const oben = aus.has(PROF_JACKE) || aus.has(PROF_ANZUG_ALT)
  const unten = aus.has(PROF_HOSE)
  return [...(oben ? ["Oberkörper"] : []), ...(unten ? ["Hüfte"] : [])]
}

/** The pieces she leaves out, after the rules: the bikini bottom never; the bikini top and the jacket
    never both (both asked for: both stay on); with the protection fixed also the jacket and the trousers
    stay on. Sorted, each once. */
export function profAusblenden(
  ausblenden: readonly string[],
  fest = false
): string[] {
  let aus = new Set(
    ausblenden.filter((n) => n !== PROF_UNTERTEIL && n !== PROF_BIKINI_ALT)
  )
  if (fest) {
    aus.delete(PROF_JACKE)
    aus.delete(PROF_HOSE)
    aus.delete(PROF_ANZUG_ALT)
  }
  if (
    aus.has(PROF_OBERTEIL) &&
    (aus.has(PROF_JACKE) || aus.has(PROF_ANZUG_ALT))
  ) {
    aus = new Set(
      [...aus].filter(
        (n) => n !== PROF_OBERTEIL && n !== PROF_JACKE && n !== PROF_ANZUG_ALT
      )
    )
  }
  return [...aus].sort()
}
