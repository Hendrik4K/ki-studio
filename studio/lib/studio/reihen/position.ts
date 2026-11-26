import type { FlowBlock } from "../fashion-flow"
import type { ReiheVariante, StudioReihe } from "../studio-reihen"

/**
 * Positions-Studio: wo die Kamera zum Kopf steht – Aufsicht, Augenhöhe, Untersicht (Notiz des
 * Professors), auf Wunsch mit den Extremen Vogel- und Froschperspektive.
 *
 * Nur die Höhe der Kamera ändert sich: Sie kreist auf einem Bogen um die Mitte zwischen den Augen,
 * immer 1,4 m entfernt, mit 50 mm (Normalobjektiv) – so bleibt der Kopf in jedem Bild gleich groß.
 * Die Augen liegen per Objektiv-Verschiebung auf dem oberen Drittel. 1,4 m, damit die Kamera in der
 * Froschperspektive (−60°) noch 0,36 m über dem Boden steht. Die graue Hohlkehle zeigt von oben den
 * Boden mit dem Schatten, von unten die Wand; die Arme hängen locker statt in der A-Pose des Rigs.
 * Licht: Lichtstufe 3 und ein Reflektor von unten – es bleibt stehen, wenn die Kamera wandert.
 * KI-Test 18.11.2026: Krea 2 hält die Perspektive bis Stärke 0,4 (Realismus ≈ 70 %) auch steil von
 * oben und unten.
 */

export type Position = {
  kurz: string
  name: string
  neigung: number
  bild: string
  /** der Erklärtext unter der Kachel im Baustein „Kameraposition“: bis zum Doppelpunkt eine Zeile, der
      Rest darunter; **so** markierte Wörter stehen orange – das, was die Position bewirkt */
  erklaerung: string
}

const POSITIONEN: Record<string, Position> = {
  vogel: {
    kurz: "Vogel",
    name: "Vogelperspektive: steil von oben (+60°, Kamera ca. 2,8 m) – die Person wirkt klein und ausgeliefert",
    neigung: 60,
    bild: "Vogelperspektive: Die Kamera ist hoch über der Person und blickt steil von oben auf sie herab – man sieht Scheitel, Schultern, den Studioboden und den Schatten um die Füße.",
    erklaerung:
      "Steil von oben: Die Person wirkt **klein** und **ausgeliefert**, der Boden wird zum Hintergrund.",
  },
  aufsicht: {
    kurz: "Aufsicht",
    name: "Aufsicht: leicht von oben (+30°, Kamera ca. 2,3 m) – die Person wirkt kleiner und unterlegen",
    neigung: 30,
    bild: "Aufsicht: Die Kamera ist etwas über den Augen der Person und blickt schräg von oben auf sie herab.",
    erklaerung:
      "Wir schauen auf sie herab: Die Person wirkt **kleiner** und **unterlegen**.",
  },
  auge: {
    kurz: "Augenhöhe",
    name: "Augenhöhe (0°, Kamera ca. 1,6 m) – neutral, Begegnung auf Augenhöhe",
    neigung: 0,
    bild: "Normalsicht: Die Kamera ist genau auf Augenhöhe der Person.",
    erklaerung:
      "Begegnung auf **Augenhöhe**: Die Person wirkt **neutral**, sachlich und gleichberechtigt.",
  },
  untersicht: {
    kurz: "Untersicht",
    name: "Untersicht: leicht von unten (−30°, Kamera ca. 0,9 m) – die Person wirkt größer, selbstbewusst, dominant",
    neigung: -30,
    bild: "Untersicht: Die Kamera ist auf Hüfthöhe und blickt schräg nach oben zur Person hinauf.",
    erklaerung:
      "Wir schauen zu ihr auf: Die Person wirkt **größer**, **selbstbewusst** und **dominant**.",
  },
  frosch: {
    kurz: "Frosch",
    name: "Froschperspektive: steil von unten (−60°, Kamera ca. 0,4 m) – die Person wirkt übermächtig, monumental",
    neigung: -60,
    bild: "Froschperspektive: Die Kamera ist knapp über dem Boden und blickt steil nach oben – die Person ragt hoch über dem Betrachter auf, darüber die dunkle Studiodecke.",
    erklaerung:
      "Steil von unten: Die Person ragt auf und wirkt **übermächtig** und **monumental**.",
  },
}

/* ------------------------------------------------------------------ Baustein „Kameraposition“ */

/** So weit lässt sich die Kamera im Baustein „Kameraposition“ auf dem Bogen ziehen (Grad über bzw. unter
    den Augen). Unten −60°: bei 1,4 m Abstand steht die Kamera dann 0,36 m über dem Boden; oben 75°:
    steiler sieht man nur noch Haare (Test 18.11.2026). */
export const BOGEN = { min: -60, max: 75 } as const
/** zwei bis sechs Kacheln (Schalter „Aufnahmen“ oben im Baustein), von oben nach unten – so stehen die
    Bilder im Vergleich von links nach rechts; ohne Angabe drei */
export const BOGEN_ANZAHL = { min: 2, max: 6, start: 3 } as const
/** wohin die Kamera einer Kachel zurückspringt; eine neue Kachel beginnt dort */
export const BOGEN_STANDARD: readonly number[] = [30, 0, -30, 60, -55, 15]
/** der Abstand der Kamera zu den Augen und die Augenhöhe der Figur (ProfessionalGirl), in Metern */
export const BOGEN_ABSTAND_M = 1.4
export const AUGEN_HOEHE_M = 1.57

/** Wie weit die Kameras fahren dürfen (Min/Max unten im Baustein): in 5°-Schritten, mindestens 10° breit. */
export type BogenGrenzen = { min: number; max: number }
export const GRENZEN_SCHRITT = 5
export const GRENZEN_MINDEST = 10

export function grenzenVon(
  block: Pick<FlowBlock, "kameraGrenzen">
): BogenGrenzen {
  const g = block.kameraGrenzen
  if (
    !Array.isArray(g) ||
    !Number.isFinite(g[0]) ||
    !Number.isFinite(g[1]) ||
    g[0] < BOGEN.min ||
    g[1] > BOGEN.max ||
    g[1] - g[0] < GRENZEN_MINDEST
  )
    return { min: BOGEN.min, max: BOGEN.max }
  return { min: Math.round(g[0]), max: Math.round(g[1]) }
}

/** ein Winkel, ganz, innerhalb der Grenzen */
export function inGrenzen(winkel: number, g: BogenGrenzen): number {
  return Math.min(g.max, Math.max(g.min, bogenRunden(winkel)))
}

/** Die gespeicherten Neigungen des Bausteins (ganze Grad, + von oben, innerhalb von Min/Max), ohne Angabe
    Aufsicht · Augenhöhe · Untersicht. */
export function bogenVon(
  block: Pick<FlowBlock, "kameraBogen" | "kameraGrenzen">
): number[] {
  const g = grenzenVon(block)
  const gespeichert = block.kameraBogen
  if (
    !Array.isArray(gespeichert) ||
    gespeichert.length < BOGEN_ANZAHL.min ||
    gespeichert.length > BOGEN_ANZAHL.max ||
    !gespeichert.every((w) => Number.isFinite(w))
  )
    return BOGEN_STANDARD.slice(0, BOGEN_ANZAHL.start).map((w) =>
      inGrenzen(w, g)
    )
  return gespeichert.map((w) => inGrenzen(w, g))
}

/** Eine andere Zahl von Kacheln: die eingestellten bleiben, neue kommen unten dazu (mit ihrem Startwinkel). */
export function bogenMitAnzahl(
  winkel: readonly number[],
  n: number,
  g: BogenGrenzen = BOGEN
): number[] {
  const anzahl = Math.min(BOGEN_ANZAHL.max, Math.max(BOGEN_ANZAHL.min, n))
  return Array.from({ length: anzahl }, (_, i) =>
    inGrenzen(winkel[i] ?? BOGEN_STANDARD[i] ?? 0, g)
  )
}

export function bogenRunden(winkel: number): number {
  return Math.round(Math.min(BOGEN.max, Math.max(BOGEN.min, winkel)))
}

/** Wie hoch die Kamera über dem Boden steht (Meter) – auf dem Bogen um die Augen. */
export function kameraHoeheM(winkel: number): number {
  return AUGEN_HOEHE_M + BOGEN_ABSTAND_M * Math.sin((winkel * Math.PI) / 180)
}

/** „+30°“, „0°“, „−30°“ */
export function winkelText(winkel: number): string {
  return winkel > 0 ? `+${winkel}°` : winkel < 0 ? `−${-winkel}°` : "0°"
}

/** „2,3 m“ */
export function hoeheText(m: number): string {
  return `${m.toFixed(1).replace(".", ",")} m`
}

/** Welche der fünf klassischen Positionen ein Winkel ist. */
export function positionVon(winkel: number): Position {
  const id =
    winkel >= 45
      ? "vogel"
      : winkel >= 10
        ? "aufsicht"
        : winkel > -10
          ? "auge"
          : winkel > -45
            ? "untersicht"
            : "frosch"
  return POSITIONEN[id]
}

/** Was die Position bewirkt – kurz, für die Kachel und den Hinweis (der Teil hinter dem Gedankenstrich). */
export function wirkungVon(winkel: number): string {
  return positionVon(winkel).name.split(" – ")[1] ?? ""
}

export type ErklaerTeil = { text: string; wichtig: boolean }

/** Der Erklärtext einer Position in Stücken: wichtig = orange (im Text **so** markiert). Getrennt am
    ersten Doppelpunkt – „Wir schauen auf sie herab:“ steht in einer Zeile für sich, der Rest darunter. */
export function erklaerungVon(winkel: number): {
  einleitung: ErklaerTeil[]
  text: ErklaerTeil[]
} {
  const stuecke = (s: string): ErklaerTeil[] =>
    s
      .split("**")
      .map((text, i) => ({ text, wichtig: i % 2 === 1 }))
      .filter((teil) => teil.text)
  const ganz = positionVon(winkel).erklaerung
  const doppelpunkt = ganz.indexOf(":")
  if (doppelpunkt < 0) return { einleitung: [], text: stuecke(ganz) }
  return {
    einleitung: stuecke(ganz.slice(0, doppelpunkt + 1)),
    text: stuecke(ganz.slice(doppelpunkt + 1).trim()),
  }
}

/** Eine Aufnahme je Kachel: dieselbe Kamera wie in der festen Reihe, nur die Neigung kommt aus der Kachel. */
export function variantenAusBogen(winkel: readonly number[]): ReiheVariante[] {
  return winkel.map((w) => {
    const p = positionVon(w)
    const hoehe = hoeheText(kameraHoeheM(w))
    const lage =
      w === 0
        ? "auf Augenhöhe"
        : `${Math.abs(w)}° ${w > 0 ? "über" : "unter"} den Augen`
    return {
      kurz: `${p.kurz} ${winkelText(w)}`,
      name: `${p.kurz}: Kamera ${lage}, etwa ${hoehe} hoch – ${wirkungVon(w)}`,
      aufnahme: {
        winkel: 0,
        neigung: w,
        brennweite: 50,
        drehpunkt: "augen",
        abstand_m: BOGEN_ABSTAND_M,
        drittel: true,
        licht: "portraet",
      },
      kiText: p.bild,
    }
  })
}

export const POSITION: StudioReihe = {
  titel: "Kamerapositionen",
  hinweis:
    "Die Kamera wandert auf einem Bogen um die Augen – gleicher Abstand (1,4 m), gleiches Objektiv (50 mm), gleiches Licht. Von unten wirkt die Person groß und mächtig, auf Augenhöhe neutral, von oben klein und unterlegen.",
  // die Neigungen (2 bis 6) kommen aus dem Baustein „Kameraposition“ (orange Verbindung); ohne ihn Aufsicht ·
  // Augenhöhe · Untersicht
  hintergrund: "hohlkehle",
  pose: "locker",
  format: "4:5",
  // KI-Test 18.11.2026: Krea 2 · 0,4 hält die Perspektive an allen fünf Positionen; ab 0,5 ändert sich die
  // Kleidung (aus dem Jackenärmel wird ein Hemdärmel) – Krea geht deshalb nicht über 0,4. Der Regler startet
  // bei 0,5: FLUX 3 Klein mit Nähe „nah“ (wie im Licht-Studio), Krea 2 Turbo mit 0,33
  kiStart: 0.5,
  kiMax: 0.4,
  // die KI-Einstellungen des Licht-Studios: Qualität, Format, Auflösung, FLUX 3 Klein oder Krea 2 Turbo
  kiWie: "licht",
  // Runde 6 (26.11.2026): mit FLUX das Verfahren des Lichtstudios (s1/s2/s3) – der Regler startet bei 0,5, also
  // s2 „fotorealistisch“; vorher blieben Mund, Nase und orange Haut der 3D-Figur
  kiVerfahren: true,
  kiBasis:
    "Studiofoto vor einer grauen Studio-Hohlkehle. Echte Haut, echte Haare, echter Stoff.",
  varianten: (): ReiheVariante[] =>
    variantenAusBogen(BOGEN_STANDARD.slice(0, BOGEN_ANZAHL.start)),
}
