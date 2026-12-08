/**
 * Shot-Planer (Character Sheet Pro, Hendrik 08.12.2026): die Plätze eines 16:9-Blatts, je Platz eine
 * Kamera auf die Blender-Figur. Reine Regeln ohne Oberfläche – der Baustein ist
 * components/studio/shot-planer-block.tsx, der Test scripts/shot-planer.test.mjs.
 *
 * Ein Platz („Shot“) hat seine Kamera (Drehung, Höhe, Ausschnitt, Brennweite, Ziel), sein Format und
 * seine Lage auf dem Blatt (Anteile 0 … 1 der Blattbreite und -höhe). „Pose speichern“ legt das
 * Clay-Bild der Live-Vorschau als `vorschau` ab, „Shots rendern“ das fertige Blender-Bild als `render`.
 */

/** Wohin die Kamera schaut: nicht gesetzt = die Figur (der Ausschnitt sagt, welcher Teil). */
export type ShotZiel = "hand_links" | "hand_rechts" | "fuesse"

export type ShotPlatz = { x: number; y: number; w: number; h: number }

export type PlanShot = {
  id: string
  name: string
  /** Seitenverhältnis „B:H“, z. B. „9:16“ */
  format: string
  /** Drehung um die Figur, 0 = von vorne, 90 = ihre rechte Seite (Grad, 0 … 360) */
  winkel: number
  /** Höhe der Kamera als Neigung, + = von oben (Grad, −45 … 60) */
  neigung: number
  /** Ausschnitt [von, bis] als Anteil der Figurhöhe (0 = Füße, 1 = Scheitel) */
  rahmen: [number, number]
  /** Brennweite in mm (24 … 200) */
  brennweite: number
  ziel?: ShotZiel
  platz: ShotPlatz
  /** das Clay-Bild, mit „Pose speichern“ gemerkt */
  vorschau?: string
  /** das fertige Blender-Bild aus „Shots rendern“ */
  render?: string
  /** wofür das Render gilt (renderKey) – ändert sich die Kamera, gilt es nicht mehr */
  renderFuer?: string
}

export const WINKEL = { min: 0, max: 360 } as const
export const NEIGUNG = { min: -45, max: 60 } as const
export const BRENNWEITE = { min: 24, max: 200 } as const
/** kleinste Größe eines Platzes auf dem Blatt (Anteil) */
export const PLATZ_MIN = 0.04
/** das Blatt */
export const BLATT_FORMAT: [number, number] = [16, 9]
export const BLATT_FARBE = "#CECCC8"
export const RAHMEN_FARBE = "#EF9F27"
/** höchstens so viele Plätze */
export const MAX_SHOTS = 16

/** Ziel-Wahl im Baustein: „Gesicht“ ist kein eigenes Ziel der Brücke, sondern ein Ausschnitt */
export const ZIELE = [
  { id: "ganz", text: "Ganze Figur" },
  { id: "gesicht", text: "Gesicht" },
  { id: "hand_links", text: "Hand links" },
  { id: "hand_rechts", text: "Hand rechts" },
  { id: "fuesse", text: "Füße" },
] as const
export type ZielWahl = (typeof ZIELE)[number]["id"]

const GESICHT: [number, number] = [0.84, 1]

/** Die acht Plätze, mit denen ein neuer Shot-Planer startet. */
export const STANDARD_SHOTS: PlanShot[] = [
  shot("vorne", "Vorne", "9:16", 0, 0, [0, 1], 50, { x: 0.02, y: 0.04, w: 0.15, h: 0.92 }),
  shot("seite", "Seite", "9:16", 90, 0, [0, 1], 50, { x: 0.18, y: 0.04, w: 0.15, h: 0.92 }),
  shot("hinten", "Hinten", "9:16", 180, 0, [0, 1], 50, { x: 0.34, y: 0.04, w: 0.15, h: 0.92 }),
  shot("gesicht", "Gesicht vorne", "1:1", 0, 0, GESICHT, 85, { x: 0.51, y: 0.04, w: 0.23, h: 0.46 }),
  shot("gesicht35", "Gesicht 35°", "1:1", 35, 0, GESICHT, 85, { x: 0.75, y: 0.04, w: 0.23, h: 0.46 }),
  shot("kette", "Kette", "3:4", 0, 0, [0.71, 0.83], 100, { x: 0.51, y: 0.52, w: 0.18, h: 0.44 }),
  shot("hand", "Hand", "3:2", 40, 10, [0, 0.14], 85, { x: 0.7, y: 0.52, w: 0.28, h: 0.21 }, "hand_rechts"),
  shot("schuhe", "Schuhe", "3:2", 25, 20, [0, 0.16], 70, { x: 0.7, y: 0.75, w: 0.28, h: 0.21 }, "fuesse"),
]

function shot(
  id: string,
  name: string,
  format: string,
  winkel: number,
  neigung: number,
  rahmen: [number, number],
  brennweite: number,
  platz: ShotPlatz,
  ziel?: ShotZiel
): PlanShot {
  return { id, name, format, winkel, neigung, rahmen, brennweite, platz, ...(ziel ? { ziel } : {}) }
}

const grenze = (w: number, min: number, max: number) => Math.min(max, Math.max(min, w))

/** Die Plätze eines Blocks – ohne eigene die acht Standard-Plätze. */
export function shotsVon(block: { planShots?: PlanShot[] }): PlanShot[] {
  return block.planShots ?? STANDARD_SHOTS
}

/** „B:H“ → [B, H]; Unlesbares wird 1:1. */
export function verhaeltnis(format: string): [number, number] {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*:\s*(\d+(?:[.,]\d+)?)\s*$/.exec(format)
  const b = m ? Number(m[1].replace(",", ".")) : 1
  const h = m ? Number(m[2].replace(",", ".")) : 1
  return b > 0 && h > 0 ? [b, h] : [1, 1]
}

/** Bildgröße in Pixeln für ein Format, die lange Seite `lang`, Seiten ein Vielfaches von 8. */
export function pixelGroesse(format: string, lang: number): [number, number] {
  const [b, h] = verhaeltnis(format)
  const acht = (w: number) => Math.max(64, Math.round(w / 8) * 8)
  return b >= h ? [acht(lang), acht((lang * h) / b)] : [acht((lang * b) / h), acht(lang)]
}

/** Was die Ziel-Chips gerade zeigen. */
export function zielWahl(s: Pick<PlanShot, "ziel" | "rahmen">): ZielWahl {
  if (s.ziel) return s.ziel
  return s.rahmen[0] >= 0.8 ? "gesicht" : "ganz"
}

/** Ein Ziel-Chip geklickt: Ziel und passender Ausschnitt. */
export function zielSetzen(wahl: ZielWahl): Pick<PlanShot, "ziel" | "rahmen"> {
  if (wahl === "ganz") return { ziel: undefined, rahmen: [0, 1] }
  if (wahl === "gesicht") return { ziel: undefined, rahmen: [...GESICHT] }
  if (wahl === "fuesse") return { ziel: "fuesse", rahmen: [0, 0.16] }
  return { ziel: wahl, rahmen: [0, 0.14] }
}

/** Ausschnitt aus Mitte und Größe (die Regler) – bleibt innerhalb 0 … 1. */
export function rahmenAus(mitte: number, groesse: number): [number, number] {
  const g = grenze(groesse, 0.04, 1)
  const m = grenze(mitte, g / 2, 1 - g / 2)
  const r = (w: number) => Math.round(w * 1000) / 1000
  return [r(m - g / 2), r(m + g / 2)]
}

/** Mitte und Größe eines Ausschnitts. */
export function rahmenMitte(rahmen: [number, number]) {
  return { mitte: (rahmen[0] + rahmen[1]) / 2, groesse: rahmen[1] - rahmen[0] }
}

/** Die Kamera, wie die Brücke sie für `art: "shot"` liest. */
export function shotKamera(s: PlanShot) {
  return {
    art: "shot" as const,
    winkel: s.winkel,
    neigung: s.neigung,
    rahmen: [s.rahmen[0], s.rahmen[1]] as [number, number],
    brennweite: s.brennweite,
    ...(s.ziel ? { ziel: s.ziel } : {}),
  }
}

/** Was ein Render festlegt – ändert sich davon etwas, gilt das alte Render nicht mehr. */
export function renderKey(s: PlanShot, modell: string): string {
  return JSON.stringify([modell, s.format, shotKamera(s)])
}

/** Ein Platz bleibt auf dem Blatt und wird nicht zu klein. */
export function platzBegrenzen(p: ShotPlatz): ShotPlatz {
  const w = grenze(p.w, PLATZ_MIN, 1)
  const h = grenze(p.h, PLATZ_MIN, 1)
  const r = (v: number) => Math.round(v * 10000) / 10000
  return {
    x: r(grenze(p.x, 0, 1 - w)),
    y: r(grenze(p.y, 0, 1 - h)),
    w: r(w),
    h: r(h),
  }
}

/** Ein Platz verschoben (dx, dy als Anteil des Blatts) – die Größe bleibt. */
export function platzVerschieben(p: ShotPlatz, dx: number, dy: number): ShotPlatz {
  return platzBegrenzen({ ...p, x: p.x + dx, y: p.y + dy })
}

/** Ein Platz an seiner rechten unteren Ecke größer oder kleiner gezogen. */
export function platzGroesse(p: ShotPlatz, dw: number, dh: number): ShotPlatz {
  const w = grenze(p.w + dw, PLATZ_MIN, 1 - p.x)
  const h = grenze(p.h + dh, PLATZ_MIN, 1 - p.y)
  return platzBegrenzen({ ...p, w, h })
}

/** Ein neuer Platz: übernimmt die Kamera des gewählten (oder „Vorne“), steht mittig auf dem Blatt. */
export function neuerShot(shots: PlanShot[], vorbild?: PlanShot): PlanShot {
  const basis = vorbild ?? STANDARD_SHOTS[0]
  let n = shots.length + 1
  const ids = new Set(shots.map((s) => s.id))
  while (ids.has(`platz${n}`)) n++
  const [b, h] = verhaeltnis(basis.format)
  // Größe passend zum Format, rund ein Fünftel der Blatthöhe hoch (das Blatt ist 16:9)
  const hoehe = 0.3
  const breite = grenze((hoehe * 9 * b) / (16 * h), PLATZ_MIN, 0.5)
  return {
    id: `platz${n}`,
    name: `Platz ${shots.length + 1}`,
    format: basis.format,
    winkel: basis.winkel,
    neigung: basis.neigung,
    rahmen: [basis.rahmen[0], basis.rahmen[1]],
    brennweite: basis.brennweite,
    ...(basis.ziel ? { ziel: basis.ziel } : {}),
    platz: platzBegrenzen({ x: 0.5 - breite / 2, y: 0.35, w: breite, h: hoehe }),
  }
}

/** Mülleimer: ein Platz mit Bild wird wieder frei, ein freier Platz verschwindet. */
export function shotLeeren(shots: PlanShot[], id: string): PlanShot[] {
  const s = shots.find((x) => x.id === id)
  if (!s) return shots
  if (s.vorschau || s.render)
    return shots.map((x) =>
      x.id === id ? { ...x, vorschau: undefined, render: undefined, renderFuer: undefined } : x
    )
  return shots.filter((x) => x.id !== id)
}

/** Ein Platz geändert. Ändert sich die Kamera oder das Format, gilt sein Render nicht mehr. */
export function shotAendern(
  shots: PlanShot[],
  id: string,
  patch: Partial<PlanShot>
): PlanShot[] {
  const kamera =
    "winkel" in patch ||
    "neigung" in patch ||
    "rahmen" in patch ||
    "brennweite" in patch ||
    "ziel" in patch ||
    "format" in patch
  return shots.map((x) => {
    if (x.id !== id) return x
    const neu = { ...x, ...patch }
    if (!("ziel" in neu) || neu.ziel === undefined) delete neu.ziel
    if (kamera && !("render" in patch)) {
      delete neu.render
      delete neu.renderFuer
    }
    return neu
  })
}

/** Das Bild, das ein Platz auf dem Blatt zeigt: das Render vor dem Clay-Bild. */
export function shotBild(s: PlanShot): string | undefined {
  return s.render ?? s.vorschau
}

/** Kurz in Worten, für die Liste: „0° · 50 mm · ganze Figur“. */
export function shotKurz(s: PlanShot): string {
  const ziel = ZIELE.find((z) => z.id === zielWahl(s))?.text ?? ""
  return `${Math.round(s.winkel)}° · ${Math.round(s.brennweite)} mm · ${ziel}`
}
