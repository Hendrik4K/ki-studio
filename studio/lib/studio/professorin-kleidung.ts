/**
 * Die Professorin: welche Kleidungsstücke sie ablegen darf (Hendrik 21.11.2026, Hausregel „geschmackvoll“).
 * Pure functions, used by the Kleiderschrank (components/studio/blender-modelle-teile.tsx), when a Vorlage is
 * saved (app/api/blender-vorlagen) and before every render (generation/actions.ts). Blender keeps to the same
 * rules on its own (blender/modell_aufnahmen.py, ausblend_regeln – read from the .blend's ki_* properties).
 *
 * - Paare (Hendrik 26.11.2026, PROF_PAARE): Jacke ↔ Bikini-Oberteil und Hose ↔ Bikini-Unterteil – von jedem Paar
 *   ist immer mindestens eins an. Wird das letzte abgelegt, zieht sie das andere an (statt gesperrt zu sein).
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

/** Pairs (Hendrik 26.11.2026): of each pair at least one piece is always worn – taking off the last one
    puts the other one on. In the .blend as mutual ki_pflicht_ohne (blender/professorin_teilen.py); here once
    more, so the Studio keeps to it even with an older derived file (where the bikini bottom was „immer an“). */
export const PROF_PAARE: readonly (readonly [string, string])[] = [
  [PROF_JACKE, PROF_OBERTEIL],
  [PROF_HOSE, PROF_UNTERTEIL],
]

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

/** A Blender model's pieces with the pair rules (PROF_PAARE) for the Professorin: a piece of a pair is
    never „immer an“, its partner is its pflicht_ohne. Other files: unchanged. */
export function mitPaaren<
  T extends { name: string; immer_an?: boolean; pflicht_ohne?: string[] },
>(stuecke: readonly T[], blend: unknown): T[] {
  if (!istProfessorinDatei(blend)) return [...stuecke]
  return stuecke.map((s) => {
    const partner = PROF_PAARE.flatMap(([a, b]) =>
      s.name === a ? [b] : s.name === b ? [a] : []
    )
    if (!partner.length) return s
    return {
      ...s,
      immer_an: false,
      pflicht_ohne: [...new Set([...(s.pflicht_ohne ?? []), ...partner])],
    }
  })
}

/** The pieces she leaves out, after the rules: the old one-piece bikini never; of each pair (jacket ↔
    bikini top, trousers ↔ bikini bottom) never both (both asked for: both stay on); with the protection
    fixed also the jacket and the trousers stay on. Sorted, each once. */
export function profAusblenden(
  ausblenden: readonly string[],
  fest = false
): string[] {
  let aus = new Set(ausblenden.filter((n) => n !== PROF_BIKINI_ALT))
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
  if (aus.has(PROF_UNTERTEIL) && aus.has(PROF_HOSE)) {
    aus.delete(PROF_UNTERTEIL)
    aus.delete(PROF_HOSE)
  }
  return [...aus].sort()
}
