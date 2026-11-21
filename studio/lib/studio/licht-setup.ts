/**
 * Licht-Panel der Lichtstufen: where each of the four lamps stands. The defaults are exactly the
 * classic portrait set in Blender (LICHT_STANDARD and lichtstufe() in blender/modell_aufnahmen.py);
 * the bridge checks the numbers (lichter_lesen in comfy-bruecke.py).
 *
 *   winkel  degrees from the front, + towards the figure's left side (right in the picture)
 *   abstand metres from the eyes, for a figure 1.70 m tall (Blender scales it with the figure)
 *   hoehe   degrees above the eyes (negative: below)
 *   weich   0 hard … 1 very soft (0.5 standard) – the size of the softbox
 *   hell    stops brighter (+) or darker (−) than the standard
 */

export const LICHT_ROLLEN = [
  "fuehrung",
  "aufheller",
  "streif",
  "hintergrund",
] as const
export type LichtRolle = (typeof LICHT_ROLLEN)[number]

export type LichtWerte = {
  winkel: number
  abstand: number
  hoehe: number
  weich: number
  hell: number
}
/** HDRI environment (21.11.2026): an HDRI as natural light around the figure – the world in Blender
    (umgebung_setzen in blender/modell_aufnahmen.py). datei: path under the DAZ library. */
export type LichtUmgebung = {
  datei: string
  /** strength as a factor (1 = as the HDRI is) */
  staerke?: number
  /** degrees; 0 = the middle of the panorama behind the figure */
  drehung?: number
  /** no grey wall: the HDRI shows behind the figure */
  hintergrund?: boolean
}
export type LichtSetup = Partial<Record<LichtRolle, Partial<LichtWerte>>> & {
  umgebung?: LichtUmgebung
}

export const LICHT_STANDARD: Record<LichtRolle, LichtWerte> = {
  fuehrung: { winkel: 40, abstand: 1.5, hoehe: 35, weich: 0.5, hell: 0 },
  aufheller: { winkel: -35, abstand: 2.2, hoehe: 28, weich: 0.5, hell: 0 },
  streif: { winkel: -150, abstand: 1.6, hoehe: 50, weich: 0.5, hell: 0 },
  hintergrund: { winkel: 180, abstand: 0.9, hoehe: -30, weich: 0.5, hell: 0 },
}

export const LICHT_NAME: Record<LichtRolle, string> = {
  fuehrung: "Führungslicht",
  aufheller: "Aufhelllicht",
  streif: "Streiflicht",
  hintergrund: "Hintergrundlicht",
}

/** from which light stage on the lamp is switched on */
export const LICHT_AB_STUFE: Record<LichtRolle, number> = {
  fuehrung: 1,
  aufheller: 2,
  streif: 3,
  hintergrund: 4,
}

/** Slider ranges – the bridge allows a little more, so nothing is cut off on the way. */
export const LICHT_BEREICH: Record<
  keyof LichtWerte,
  { min: number; max: number; step: number }
> = {
  winkel: { min: -180, max: 180, step: 1 },
  abstand: { min: 0.4, max: 4, step: 0.1 },
  hoehe: { min: -45, max: 80, step: 1 },
  weich: { min: 0, max: 1, step: 0.05 },
  hell: { min: -2, max: 2, step: 0.25 },
}

/** The lamp's values: what the panel changed, the rest standard. */
export function lichtWerte(
  setup: LichtSetup | undefined,
  rolle: LichtRolle
): LichtWerte {
  return { ...LICHT_STANDARD[rolle], ...(setup?.[rolle] ?? {}) }
}

/** The lamp differs from the standard. */
export function lichtGeaendert(
  setup: LichtSetup | undefined,
  rolle: LichtRolle
): boolean {
  const werte = lichtWerte(setup, rolle)
  const standard = LICHT_STANDARD[rolle]
  return (Object.keys(standard) as (keyof LichtWerte)[]).some(
    (k) => Math.abs(werte[k] - standard[k]) > 1e-6
  )
}

/** Only what differs from the standard – undefined when everything is standard (old runs stay
    valid and the cache key does not change for them). */
export function lichtSetupKurz(
  setup: LichtSetup | undefined
): LichtSetup | undefined {
  const out: LichtSetup = {}
  for (const rolle of LICHT_ROLLEN) {
    const werte = setup?.[rolle]
    if (!werte) continue
    const diff: Partial<LichtWerte> = {}
    for (const k of Object.keys(LICHT_STANDARD[rolle]) as (keyof LichtWerte)[])
      if (
        werte[k] !== undefined &&
        Math.abs((werte[k] as number) - LICHT_STANDARD[rolle][k]) > 1e-6
      )
        diff[k] = werte[k]
    if (Object.keys(diff).length) out[rolle] = diff
  }
  if (setup?.umgebung?.datei) out.umgebung = setup.umgebung
  return Object.keys(out).length ? out : undefined
}

/** How much brighter or darker the lamp falls on the face than the standard, in stops: its own
    brightness plus the inverse-square law of the distance. */
export function blendenAmGesicht(rolle: LichtRolle, werte: LichtWerte): number {
  return (
    werte.hell +
    2 * Math.log2(LICHT_STANDARD[rolle].abstand / Math.max(0.1, werte.abstand))
  )
}
