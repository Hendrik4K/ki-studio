/** Baustein „Kamera & Schärfe“ (Shooting-Workflow, Hendrik 02.12.2026): eine schnelle 3D-Skizze statt
    Blender. Eine einfache Figur (Körper + Kopf) steht auf einem Boden, die Kamera kreist um sie, fährt
    heran und steigt hoch; Brennweite und Blende zeigen sofort, was scharf ist. Hier liegt alles ohne
    Oberfläche: der Stand, die Perspektive, die Schärfentiefe und die Worte für das Bildmodell.
    Maße in Metern, Winkel in Grad. Vollformat (36 × 24 mm). */

export type KameraStand = {
  /** wo die Person auf dem Boden steht (x nach rechts, z nach vorn zur Ausgangskamera) */
  personX: number
  personZ: number
  /** Kamera: Winkel im Kreis um die Person (0 = von vorn, 90 = von ihrer linken Seite) */
  winkel: number
  /** Abstand der Kamera zur Person (waagrecht) */
  abstand: number
  /** Höhe der Kamera über dem Boden */
  hoehe: number
  /** Brennweite in mm */
  brennweite: number
  /** Blendenzahl, z. B. 1.4 … 16 */
  blende: number
  /** Schärfe liegt auf der Person; aus: auf dem Raum dahinter */
  fokusPerson: boolean
  /** die Person schaut in die Kamera */
  blickKamera: boolean
}

export const KAMERA_START: KameraStand = {
  personX: 0,
  personZ: 0,
  winkel: 0,
  abstand: 4,
  hoehe: 1.6,
  brennweite: 50,
  blende: 2.8,
  fokusPerson: true,
  blickKamera: true,
}

export const BLENDEN = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16] as const
export const BRENNWEITE_MIN = 16
export const BRENNWEITE_MAX = 135
export const ABSTAND_MIN = 0.8
export const ABSTAND_MAX = 12
export const HOEHE_MIN = 0.2
export const HOEHE_MAX = 3
/** wie weit die Person laufen darf (der Boden der Skizze) */
export const BODEN = { xMin: -5, xMax: 5, zMin: -3.5, zMax: 5 }
/** die Rückwand des Raums */
export const WAND_Z = -4
/** Augenhöhe und Kopfmitte der Figur */
export const AUGEN = 1.62
const SENSOR_BREITE = 0.036
/** Unschärfekreis, ab dem etwas als unscharf gilt (Vollformat) */
const COC = 0.00003

const grenze = (wert: number, min: number, max: number) => Math.min(max, Math.max(min, wert))

/** einen Stand aus gespeicherten Daten lesen; Fehlendes oder Kaputtes kommt vom Start */
export function kameraStandLesen(roh: unknown): KameraStand {
  const r = (roh && typeof roh === "object" ? roh : {}) as Partial<Record<keyof KameraStand, unknown>>
  const zahl = (k: keyof KameraStand, min: number, max: number) => {
    const w = r[k]
    return typeof w === "number" && Number.isFinite(w) ? grenze(w, min, max) : (KAMERA_START[k] as number)
  }
  const ja = (k: keyof KameraStand) => (typeof r[k] === "boolean" ? (r[k] as boolean) : (KAMERA_START[k] as boolean))
  return {
    personX: zahl("personX", BODEN.xMin, BODEN.xMax),
    personZ: zahl("personZ", BODEN.zMin, BODEN.zMax),
    winkel: ((zahl("winkel", -100000, 100000) % 360) + 360) % 360,
    abstand: zahl("abstand", ABSTAND_MIN, ABSTAND_MAX),
    hoehe: zahl("hoehe", HOEHE_MIN, HOEHE_MAX),
    brennweite: zahl("brennweite", BRENNWEITE_MIN, BRENNWEITE_MAX),
    blende: zahl("blende", BLENDEN[0], BLENDEN[BLENDEN.length - 1]),
    fokusPerson: ja("fokusPerson"),
    blickKamera: ja("blickKamera"),
  }
}

export type Punkt3 = readonly [number, number, number]

export function kameraPosition(s: KameraStand): Punkt3 {
  const w = (s.winkel * Math.PI) / 180
  return [s.personX + Math.sin(w) * s.abstand, s.hoehe, s.personZ + Math.cos(w) * s.abstand]
}

/** Abstand Kamera → Augen der Person (schräg, in m) */
export function augenAbstand(s: KameraStand): number {
  return Math.hypot(s.abstand, s.hoehe - AUGEN)
}

/** waagrechter Bildwinkel in Grad */
export function bildwinkel(brennweite: number): number {
  return (2 * Math.atan(SENSOR_BREITE / 2 / (brennweite / 1000)) * 180) / Math.PI
}

export type Projektion = { x: number; y: number; tiefe: number; massstab: number }

/** Ein Punkt der Welt auf die Bildfläche (breite × hoehe Pixel); null, wenn er hinter der Kamera liegt.
    Die Kamera zielt immer auf die Brust der Person. `massstab`: Pixel je Meter in dieser Tiefe. */
export function projizieren(s: KameraStand, p: Punkt3, breite: number, hoehe: number): Projektion | null {
  const c = kameraPosition(s)
  let fx = s.personX - c[0]
  let fy = 1.2 - c[1]
  let fz = s.personZ - c[2]
  const l = Math.hypot(fx, fy, fz) || 1
  fx /= l
  fy /= l
  fz /= l
  // rechts = vorwärts × oben (waagrecht), oben = rechts × vorwärts
  let rx = -fz
  let rz = fx
  const rl = Math.hypot(rx, rz) || 1
  rx /= rl
  rz /= rl
  const ux = -rz * fy
  const uy = rz * fx - rx * fz
  const uz = rx * fy
  const dx = p[0] - c[0]
  const dy = p[1] - c[1]
  const dz = p[2] - c[2]
  const tiefe = dx * fx + dy * fy + dz * fz
  if (tiefe < 0.1) return null
  const x = dx * rx + dz * rz
  const y = dx * ux + dy * uy + dz * uz
  const k = breite / 2 / Math.tan((bildwinkel(s.brennweite) * Math.PI) / 360)
  return { x: breite / 2 + (x / tiefe) * k, y: hoehe / 2 - (y / tiefe) * k, tiefe, massstab: k / tiefe }
}

/** Worauf scharf gestellt ist (m): die Augen der Person – oder, ohne Fokus auf die Person, die Rückwand. */
export function fokusAbstand(s: KameraStand): number {
  if (s.fokusPerson) return augenAbstand(s)
  const c = kameraPosition(s)
  return Math.max(augenAbstand(s) + 0.5, c[2] - WAND_Z)
}

/** von wo bis wo es scharf ist (m, `fern` = Infinity: bis unendlich) */
export function schaerfebereich(s: KameraStand): { nah: number; fern: number } {
  const f = s.brennweite / 1000
  const d = fokusAbstand(s)
  const hyperfokal = (f * f) / (s.blende * COC) + f
  const nah = (d * (hyperfokal - f)) / (hyperfokal + d - 2 * f)
  const fern = d < hyperfokal ? (d * (hyperfokal - f)) / (hyperfokal - d) : Infinity
  return { nah, fern }
}

/** Wie unscharf etwas in dieser Entfernung wird – in Pixeln Weichzeichnung für eine Skizze der Breite `breite`. */
export function unschaerfePx(s: KameraStand, entfernung: number, breite: number): number {
  const f = s.brennweite / 1000
  const d = fokusAbstand(s)
  const kreis = ((Math.abs(entfernung - d) / Math.max(entfernung, 0.1)) * f * f) / (s.blende * Math.max(d - f, 0.01))
  return Math.min(16, (kreis / SENSOR_BREITE) * breite * 0.5)
}

/** Einstellungsgröße aus dem, was von der Person ins Bild passt (Bildhöhe in m auf Höhe der Person) */
export function einstellung(s: KameraStand): { de: string; en: string } {
  const f = s.brennweite / 1000
  const sichtbar = (augenAbstand(s) * 0.024) / f
  if (sichtbar < 0.35) return { de: "Detail", en: "extreme close-up of the face" }
  if (sichtbar < 0.7) return { de: "Großaufnahme", en: "close-up portrait, head and shoulders" }
  if (sichtbar < 1.2) return { de: "Nah", en: "medium close-up, from the chest up" }
  if (sichtbar < 1.7) return { de: "Halbnah", en: "medium shot, from the waist up" }
  if (sichtbar < 2.6) return { de: "Amerikanisch", en: "medium full shot, from the knees up" }
  if (sichtbar < 4.5) return { de: "Totale", en: "full body shot" }
  return { de: "Weit", en: "wide shot, the person small in the room" }
}

/** Kamerahöhe im Verhältnis zu den Augen */
export function perspektive(s: KameraStand): { de: string; en: string } {
  const grad = (Math.atan2(s.hoehe - AUGEN, s.abstand) * 180) / Math.PI
  if (grad > 45) return { de: "Vogelperspektive", en: "bird's-eye view from high above" }
  if (grad > 12) return { de: "Aufsicht", en: "high angle, looking down at the person" }
  if (grad < -35) return { de: "Froschperspektive", en: "worm's-eye view from the ground" }
  if (grad < -10) return { de: "Untersicht", en: "low angle, looking up at the person" }
  return { de: "Augenhöhe", en: "eye level" }
}

/** Von welcher Seite die Kamera die Person sieht */
export function seite(s: KameraStand): { de: string; en: string } {
  const w = s.winkel
  if (w < 22.5 || w >= 337.5) return { de: "von vorn", en: "from the front" }
  if (w < 67.5) return { de: "schräg von links", en: "three-quarter view from the front left" }
  if (w < 112.5) return { de: "von links", en: "side view from the left" }
  if (w < 157.5) return { de: "schräg von hinten links", en: "from behind, over the left shoulder" }
  if (w < 202.5) return { de: "von hinten", en: "from behind" }
  if (w < 247.5) return { de: "schräg von hinten rechts", en: "from behind, over the right shoulder" }
  if (w < 292.5) return { de: "von rechts", en: "side view from the right" }
  return { de: "schräg von rechts", en: "three-quarter view from the front right" }
}

const zahlText = (w: number) => (Number.isInteger(w) ? String(w) : w.toFixed(1))

/** Der Kamera-Satz für das Bildmodell (englisch, wie die übrigen Prompts der Shots). */
export function kameraPrompt(s: KameraStand): string {
  const { nah, fern } = schaerfebereich(s)
  const tief = fern - nah
  const schaerfe = s.fokusPerson
    ? tief < 1.2
      ? "sharp focus on the eyes, shallow depth of field, strongly blurred background with soft bokeh"
      : tief < 6
        ? "subject in sharp focus, background softly out of focus"
        : "deep focus, person and room both sharp"
    : "focus on the room behind, the person softly out of focus"
  return [
    `photo taken with a ${Math.round(s.brennweite)} mm lens at f/${zahlText(s.blende)}`,
    einstellung(s).en,
    perspektive(s).en,
    seite(s).en,
    `camera about ${zahlText(Math.round(augenAbstand(s) * 10) / 10)} m away`,
    schaerfe,
    s.blickKamera ? "the person looks directly into the camera" : "the person looks away from the camera",
  ].join(", ")
}

/** Kurz auf Deutsch für die Anzeige, z. B. „Halbnah · Augenhöhe · von vorn · 50 mm f/2.8“ */
export function kameraKurz(s: KameraStand): string {
  return `${einstellung(s).de} · ${perspektive(s).de} · ${seite(s).de} · ${Math.round(s.brennweite)} mm f/${zahlText(s.blende)}`
}

/** Was sich von einem Shot zum nächsten geändert hat – damit das Studio passend weiterrechnet. */
export function aenderung(vorher: KameraStand, jetzt: KameraStand): { kamera: boolean; person: boolean } {
  const anders = (a: number, b: number) => Math.abs(a - b) > 1e-3
  return {
    kamera:
      anders(vorher.winkel, jetzt.winkel) ||
      anders(vorher.abstand, jetzt.abstand) ||
      anders(vorher.hoehe, jetzt.hoehe) ||
      anders(vorher.brennweite, jetzt.brennweite) ||
      anders(vorher.blende, jetzt.blende),
    person:
      anders(vorher.personX, jetzt.personX) ||
      anders(vorher.personZ, jetzt.personZ) ||
      vorher.blickKamera !== jetzt.blickKamera,
  }
}

/** Ein kurzer Schlüssel für Kameras und Stil: ändert sich einer, rechnen die Shots neue Fotos. */
export function shootingSchluessel(staende: unknown, stil: string): string {
  // die Zahl vorn: steigt, wenn sich die Prompt-Worte der Shots ändern (3: Schärfentiefe danach, 02.12.2026)
  const text = JSON.stringify([3, staende ?? null, stil])
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

/** Offene Blende mit Fokus auf der Person: der Raum soll deutlich verschwimmen (scharf weniger als 1,5 m tief). */
export function starkUnscharf(s: KameraStand): boolean {
  if (!s.fokusPerson) return false
  const { nah, fern } = schaerfebereich(s)
  return fern - nah < 1.5
}

/** Wie stark der Raum hinter der Person verschwimmt: Durchmesser des Unschärfekreises als Anteil der Bildbreite
    (für die Brücke, „tiefenschaerfe“). Der Raum gilt als gut 3 m hinter der Person; ohne Fokus auf der Person 0. */
export function hintergrundStaerke(s: KameraStand): number {
  if (!s.fokusPerson) return 0
  const f = s.brennweite / 1000
  const d = fokusAbstand(s)
  const hinten = d + 3
  const kreis = (((hinten - d) / hinten) * f * f) / (s.blende * Math.max(d - f, 0.01))
  return Math.min(0.06, kreis / SENSOR_BREITE)
}
