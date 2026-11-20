/**
 * Brennweiten-Studio (Hendrik 19.11.2026): the two settings blocks beside the Vergleich, each joined to
 * it by an orange link.
 *
 * „Kamera wandert“: the head stays the same size, the camera walks – each point on the bar is how far
 * the camera stands from the person; the focal length that keeps the portrait frame follows from it.
 * „Objektiv wechselt“: the camera stays 2 m in front of the person – each point is a focal length,
 * only the frame changes.
 *
 * In Blender (kamera_setzen in blender/modell_aufnahmen.py) the camera's distance to the middle of the
 * frame grows exactly with the focal length: for the portrait frame [0.72, 1.01] 135 mm stands 2.05 m
 * away – so metres = mm × M_PRO_MM, both ways.
 */

export type KameraModus = "wandert" | "objektiv"

/** metres of distance per mm of focal length, for the portrait frame (135 mm ↔ 2.05 m) */
export const M_PRO_MM = 2.05 / 135

/** „Objektiv wechselt“: where the camera stands – where 135 mm makes the portrait */
export const STANDORT_MM = 135
export const STANDORT_M = STANDORT_MM * M_PRO_MM

export const ANZAHL_MIN = 2
export const ANZAHL_MAX = 6

/** Chained (Hendrik 20.11.2026): one colour per picture – its camera point, its focal length and what
    belongs to it shine in it. Red, green, yellow, pink, turquoise, lime: none of them the purple of
    Kamera wandert, the blue of Objektiv wechselt or the orange of the links. */
export const KETTEN_FARBEN = [
  "#f43f5e",
  "#22c55e",
  "#facc15",
  "#f472b6",
  "#2dd4bf",
  "#a3e635",
]
/** the one series a chained pair makes, in the Vergleich */
export const KOMBI_TITEL = "Kamera wandert + Brennweite"

export type KameraArt = {
  titel: string
  /** what stays and what changes – the small line under the title */
  untertitel: string
  /** the words inside the bar */
  leiste: string
  einheit: "m" | "mm"
  min: number
  max: number
  /** two points may not come closer than this */
  abstand: number
  /** the four classic focal lengths 24 / 50 / 85 / 135 mm */
  standard: number[]
}

/** The salon of Step03.blend leaves about 3.4 m behind the figure: 3.2 m is the farthest place. */
export const KAMERA_ARTEN: Record<KameraModus, KameraArt> = {
  wandert: {
    titel: "Kamera wandert",
    untertitel: "Kopf bleibt gleich groß",
    // short and big: it gives the bar its meaning (Hendrik 20.11.2026)
    leiste: "Abstand",
    einheit: "m",
    min: 0.3,
    max: 3.2,
    abstand: 0.05,
    standard: [24, 50, 85, 135].map((mm) => runden("wandert", mm * M_PRO_MM)),
  },
  objektiv: {
    titel: "Objektiv wechselt",
    untertitel: "Kamera bleibt stehen",
    leiste: "Brennweite",
    einheit: "mm",
    min: 18,
    max: 200,
    abstand: 2,
    standard: [24, 50, 85, 135],
  },
}

export function runden(modus: KameraModus, wert: number): number {
  return modus === "wandert" ? Math.round(wert * 100) / 100 : Math.round(wert)
}

/** n points: the classic four for n = 4, otherwise spread evenly (by ratio) from 24 to 135 mm. */
export function verteilen(modus: KameraModus, n: number): number[] {
  const art = KAMERA_ARTEN[modus]
  if (n === art.standard.length) return [...art.standard]
  const a = art.standard[0]
  const b = art.standard[art.standard.length - 1]
  return Array.from({ length: n }, (_, i) =>
    runden(modus, a * Math.pow(b / a, n === 1 ? 0 : i / (n - 1)))
  )
}

/** The block's points, checked: 2–6 inside the bar, otherwise the classic four. */
export function punkteVon(
  modus: KameraModus,
  punkte: number[] | undefined
): number[] {
  const art = KAMERA_ARTEN[modus]
  const gut =
    Array.isArray(punkte) &&
    punkte.length >= ANZAHL_MIN &&
    punkte.length <= ANZAHL_MAX &&
    punkte.every((p) => Number.isFinite(p))
  if (!gut) return [...art.standard]
  return punkte.map((p) =>
    runden(modus, Math.min(art.max, Math.max(art.min, p)))
  )
}

/** the focal length of a point */
export function mmVon(modus: KameraModus, wert: number): number {
  return Math.round(modus === "wandert" ? wert / M_PRO_MM : wert)
}

/** the camera's distance to the person for a point */
export function meterVon(modus: KameraModus, wert: number): number {
  return modus === "wandert" ? wert : STANDORT_M
}

export function meterText(m: number): string {
  return m < 1
    ? `${Math.round(m * 100)} cm`
    : `${m.toFixed(2).replace(".", ",")} m`
}

export function wertText(modus: KameraModus, wert: number): string {
  return modus === "wandert" ? meterText(wert) : `${Math.round(wert)} mm`
}

/** what kind of lens it is (36 × 24 mm sensor) */
export function artVon(mm: number): string {
  if (mm < 30) return "Weitwinkel"
  if (mm < 42) return "leichter Weitwinkel"
  if (mm < 65) return "Normalbrennweite"
  if (mm < 110) return "Porträt-Tele"
  return "Tele"
}

/** Kamera wandert: how the face looks from that far */
export function perspektiveVon(m: number): string {
  if (m < 0.55)
    return "Nase und Gesichtsmitte wirken groß, die Ohren verschwinden, viel Zimmer im Bild"
  if (m < 1)
    return "das Gesicht wirkt leicht gewölbt, fast natürliche Proportionen"
  if (m < 1.6) return "natürliche, schmeichelnde Proportionen"
  return "das Gesicht wirkt flacher und breiter, ein großes Stück Fenster rückt nah an den Kopf"
}

/** Objektiv wechselt: what fits into the picture from 2 m – or from m metres (chained) – its height:
    36 mm sensor, upright */
export function ausschnittVon(mm: number, m: number = STANDORT_M): string {
  const hoehe = (m * 36) / mm
  if (hoehe > 2.4) return "Totale – die ganze Person im Raum"
  if (hoehe > 1.3) return "Halbtotale – bis zu den Knien"
  if (hoehe > 0.8) return "Halbnah – der Oberkörper"
  if (hoehe > 0.45) return "Nah – Kopf und Schultern"
  return "Groß – nur das Gesicht"
}
