/**
 * Shot-Planer (Character Sheet Pro, Hendrik 08.12.2026): die Plätze eines 16:9-Blatts, je Platz eine
 * Kamera auf die Blender-Figur. Reine Regeln ohne Oberfläche – der Baustein ist
 * components/studio/shot-planer-block.tsx, der Test scripts/shot-planer.test.mjs.
 *
 * Ein Platz („Shot“) hat seine Kamera (Drehung, Höhe, Ausschnitt, Brennweite, Ziel), sein Format und
 * seine Lage auf dem Blatt (Anteile 0 … 1 der Blattbreite und -höhe). „Pose speichern“ legt das
 * Clay-Bild der Live-Vorschau als `vorschau` ab, „Shots rendern“ das fertige Blender-Bild als `render`.
 * „Blatt fertigstellen“ (08.12.2026) veredelt jedes Render in der Brücke (`ki`), stellt ganze Figur und Gesicht frei
 * (`frei`) und setzt das fertige Blatt zusammen (comfy-bruecke.py, shot_blatt_zeichnen).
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
  /** Hendrik 08.12.2026, Mausrad: so viele Meter (bei 1,7 m Figur) ist die Kamera vom Stand für den Ausschnitt
      entlang ihrer Blickrichtung vorgefahren (+) oder zurückgefahren (−) – ohne Grenze vor der Figur, sie darf
      auch durch sie hindurch. Ohne: 0. */
  fahrt?: number
  ziel?: ShotZiel
  platz: ShotPlatz
  /** das Clay-Bild, mit „Pose speichern“ gemerkt */
  vorschau?: string
  /** das fertige Blender-Bild aus „Shots rendern“ */
  render?: string
  /** wofür das Render gilt (renderKey) – ändert sich die Kamera, gilt es nicht mehr */
  renderFuer?: string
  /** „Blatt fertigstellen“: das veredelte Bild (KI) … */
  ki?: string
  /** … und bei ganzer Figur und Gesicht freigestellt (PNG mit Alpha) */
  frei?: string
  /** wofür `ki`/`frei` gelten (kiKey: Render, Figur, Art) – ändert sich etwas davon, rechnet die Brücke neu */
  kiFuer?: string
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
  shot("vorne", "Vorne", "9:16", 0, 0, [0, 1], 50, {
    x: 0.02,
    y: 0.04,
    w: 0.15,
    h: 0.92,
  }),
  shot("seite", "Seite", "9:16", 90, 0, [0, 1], 50, {
    x: 0.18,
    y: 0.04,
    w: 0.15,
    h: 0.92,
  }),
  shot("hinten", "Hinten", "9:16", 180, 0, [0, 1], 50, {
    x: 0.34,
    y: 0.04,
    w: 0.15,
    h: 0.92,
  }),
  shot("gesicht", "Gesicht vorne", "1:1", 0, 0, GESICHT, 85, {
    x: 0.51,
    y: 0.03,
    w: 0.21,
    h: 0.43,
  }),
  shot("gesicht35", "Gesicht 35°", "1:1", 35, 0, GESICHT, 85, {
    x: 0.51,
    y: 0.51,
    w: 0.21,
    h: 0.43,
  }),
  shot("kette", "Kette", "3:4", 0, 0, [0.71, 0.83], 100, {
    x: 0.73,
    y: 0.03,
    w: 0.25,
    h: 0.4,
  }),
  shot(
    "hand",
    "Hand",
    "16:9",
    40,
    10,
    [0, 0.14],
    85,
    { x: 0.73, y: 0.48, w: 0.25, h: 0.2 },
    "hand_rechts"
  ),
  shot(
    "schuhe",
    "Schuhe",
    "16:9",
    25,
    20,
    [0, 0.16],
    70,
    { x: 0.73, y: 0.73, w: 0.25, h: 0.2 },
    "fuesse"
  ),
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
  return {
    id,
    name,
    format,
    winkel,
    neigung,
    rahmen,
    brennweite,
    platz,
    ...(ziel ? { ziel } : {}),
  }
}

const grenze = (w: number, min: number, max: number) =>
  Math.min(max, Math.max(min, w))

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
  return b >= h
    ? [acht(lang), acht((lang * h) / b)]
    : [acht((lang * b) / h), acht(lang)]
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

/* ------------------------------------------------------------------ Maus im Ausschnitt (Hendrik 08.12.2026) */

type MausKamera = Pick<
  PlanShot,
  "winkel" | "neigung" | "rahmen" | "brennweite" | "fahrt"
>

/** Die Figurhöhe, auf die sich `fahrt` bezieht (wie abstand_m in blender/modell_aufnahmen.py) */
const FIGUR_M = 1.7

/**
 * Wie weit die Kamera für den Ausschnitt vor der Bildmitte steht (Meter bei 1,7 m Figur), ohne Fahrt – wie
 * kamera_setzen: der Rahmen samt 12 % Luft füllt die Bildhöhe. Ohne Format gerechnet wie hochkant (der Abstand für
 * Querformat ist kleiner; für das Tempo des Rads reicht das).
 */
export function rahmenAbstand(
  k: Pick<PlanShot, "rahmen" | "brennweite">,
  breiteZuHoehe = 1
): number {
  const spanne = (k.rahmen[1] - k.rahmen[0]) * FIGUR_M * 1.12
  const halb = Math.atan(18 / k.brennweite)
  const halbHoch =
    breiteZuHoehe <= 1 ? halb : Math.atan(Math.tan(halb) / breiteZuHoehe)
  return spanne / 2 / Math.tan(halbHoch)
}

/** Grenzen der Fahrt: weit zurück, und vorn bis ein paar Meter hinter die Figur */
const FAHRT_ZURUECK = 20
const FAHRT_HINTER = 4

/**
 * Ziehen im Ausschnitt, gerechnet vom Stand beim Drücken (dx/dy in Pixeln seit dem Drücken, `hoehe` = Bildhöhe):
 * - „hoehe“ (links): waagerecht dreht die Kamera um die Figur (nach rechts gewischt = mehr von links),
 *   senkrecht fährt sie hoch/runter, ohne zu kippen (nach unten gewischt = höher; der Ausschnitt wandert)
 * - „neigung“ (rechts): senkrecht kippt die Kamera (nach unten gewischt = mehr von oben)
 * - „orbit“ (Umschalt + links): frei um die Figur, waagerecht Drehung, senkrecht Neigung
 * - „fahrt“ (Alt/Strg + links): senkrecht fährt die Kamera auf die Figur zu (nach unten) oder weg
 */
export function kameraZiehen(
  k: MausKamera,
  art: "hoehe" | "neigung" | "orbit" | "fahrt",
  dx: number,
  dy: number,
  hoehe: number
): MausKamera {
  const runde = (w: number) => Math.round(w * 10) / 10
  const drehen = (w: number) =>
    runde((((k.winkel + w * 0.4) % 360) + 360) % 360)
  const kippen = (w: number) =>
    runde(grenze(k.neigung + w * 0.25, NEIGUNG.min, NEIGUNG.max))
  const { mitte, groesse } = rahmenMitte(k.rahmen)
  const aus = {
    winkel: k.winkel,
    neigung: k.neigung,
    rahmen: k.rahmen,
    brennweite: k.brennweite,
    ...(k.fahrt ? { fahrt: k.fahrt } : {}),
  }
  if (art === "hoehe")
    return {
      ...aus,
      winkel: drehen(dx),
      rahmen: rahmenAus(mitte + (dy / Math.max(1, hoehe)) * groesse, groesse),
    }
  // rechts gezogen (Hendrik 08.12.2026): senkrecht kippen, waagerecht wie links um die Figur drehen – vorher tat
  // waagerecht nichts
  if (art === "neigung")
    return { ...aus, winkel: drehen(dx), neigung: kippen(dy) }
  if (art === "orbit")
    return { ...aus, winkel: drehen(dx), neigung: kippen(dy) }
  return { ...aus, rahmen: rahmenAus(mitte, groesse * Math.exp(-dy * 0.004)) }
}

/**
 * Mausrad im Ausschnitt (Hendrik 08.12.2026): die Kamera fährt vor oder zurück (Dolly), Brennweite und Ausschnitt
 * bleiben – so sind die Werte echte Kamera-Orte, die andere Anwendungen übernehmen können. Kein Halt vor der Figur:
 * je Rast etwa 12 % des Wegs bis zur Bildmitte, mindestens 6 cm, also auch durch die Figur hindurch.
 * `deltaY` < 0 (hineinrollen) = vor.
 */
export function kameraZoomen(k: MausKamera, deltaY: number): MausKamera {
  const vorne = rahmenAbstand(k)
  const fahrt = k.fahrt ?? 0
  const rest = vorne - fahrt
  const neu = grenze(
    fahrt + -deltaY * 0.0012 * Math.max(0.5, Math.abs(rest)),
    -FAHRT_ZURUECK,
    vorne + FAHRT_HINTER
  )
  const r = Math.round(neu * 1000) / 1000
  return {
    winkel: k.winkel,
    neigung: k.neigung,
    rahmen: k.rahmen,
    brennweite: k.brennweite,
    ...(r ? { fahrt: r } : {}),
  }
}

/** Wie viel der Figurhöhe die Bildhöhe (ohne Luft) mit der Fahrt zeigt; ≤ 0: die Bildmitte liegt hinter der Kamera */
function sichtbar(k: MausKamera) {
  const g = k.rahmen[1] - k.rahmen[0]
  const vorne = rahmenAbstand(k)
  return (g * (vorne - (k.fahrt ?? 0))) / vorne
}

/**
 * Wie das fertige Bild bis zur neuen Kamera ungefähr wandert (Hendrik 08.12.2026: beim Ziehen und Zoomen sofort etwas
 * sehen, Blender folgt nach dem Loslassen): x/y als Anteil der Bildbreite/-höhe (nach rechts/unten), s die Größe, um
 * die Bildmitte. Blender füllt das Bild mit dem Rahmen samt 12 % Luft (modell_aufnahmen.py, kamera_setzen) – also
 * verschiebt sich die Figur um den Weg der Rahmenmitte und wächst wie der Rahmen schrumpft. Drehen und Neigen lassen
 * sich so nicht zeigen: davon bleibt das Bild, wie es ist.
 */
export function shotVersatz(alt: MausKamera, neu: MausKamera): BildVersatz {
  const a = rahmenMitte(alt.rahmen)
  const n = rahmenMitte(neu.rahmen)
  // mit Fahrt: die Figur wächst, wie der sichtbare Teil schrumpft; liegt die Mitte hinter einer der Kameras (durch
  // die Figur gefahren), lässt sich das Bild nicht sinnvoll mitziehen – dann bleibt es, Blender folgt
  const ga = sichtbar(alt)
  const gn = sichtbar(neu)
  if (ga <= 0.005 || gn <= 0.005) return { x: 0, y: 0, s: 1 }
  return {
    x: 0,
    y: (n.mitte - a.mitte) / (1.12 * gn),
    s: Math.min(20, ga / gn),
  }
}

/** Ein Bild verschoben (x/y: Anteil der Bildbreite/-höhe nach rechts/unten) und vergrößert (s, um die Mitte). */
export type BildVersatz = { x: number; y: number; s: number }

/** Die Ausgangs-Kamera eines Platzes für „Zurück“: die Standard-Kamera, für eigene Plätze die gespeicherte. */
export function ausgangsKamera(s: PlanShot): PlanShot {
  return STANDARD_SHOTS.find((x) => x.id === s.id) ?? s
}

/** Die Kamera, wie die Brücke sie für `art: "shot"` liest. */
export function shotKamera(s: PlanShot) {
  return {
    art: "shot" as const,
    winkel: s.winkel,
    neigung: s.neigung,
    rahmen: [s.rahmen[0], s.rahmen[1]] as [number, number],
    brennweite: s.brennweite,
    ...(s.fahrt ? { fahrt: s.fahrt } : {}),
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
export function platzVerschieben(
  p: ShotPlatz,
  dx: number,
  dy: number
): ShotPlatz {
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
    platz: platzBegrenzen({
      x: 0.5 - breite / 2,
      y: 0.35,
      w: breite,
      h: hoehe,
    }),
  }
}

/** Mülleimer: ein Platz mit Bild wird wieder frei, ein freier Platz verschwindet. */
export function shotLeeren(shots: PlanShot[], id: string): PlanShot[] {
  const s = shots.find((x) => x.id === id)
  if (!s) return shots
  if (s.vorschau || s.render || s.ki || s.frei)
    return shots.map((x) =>
      x.id === id
        ? {
            ...x,
            vorschau: undefined,
            render: undefined,
            renderFuer: undefined,
            ki: undefined,
            frei: undefined,
            kiFuer: undefined,
          }
        : x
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
    // ein neues (oder kein) Render: die KI-Bilder gehörten zum alten
    if (neu.render !== x.render && !("ki" in patch)) {
      delete neu.ki
      delete neu.frei
      delete neu.kiFuer
    }
    return neu
  })
}

/** Das Bild, das ein Platz auf dem Blatt zeigt: freigestellt vor KI vor Render vor Clay-Bild. */
export function shotBild(s: PlanShot): string | undefined {
  return s.frei ?? s.ki ?? s.render ?? s.vorschau
}

/* ------------------------------------------------------------------ Blatt fertigstellen */

/** Was ein Platz fürs fertige Blatt ist – davon hängen Prompt und Freistellen in der Brücke ab. */
export type ShotArt = "ganz" | "gesicht" | "hand" | "fuesse" | "detail"

/** Hände und Füße nach Ziel; ein Ausschnitt über (fast) die ganze Figur ist „ganz“, oben am Kopf „gesicht“. */
export function shotArt(s: Pick<PlanShot, "ziel" | "rahmen">): ShotArt {
  if (s.ziel === "hand_links" || s.ziel === "hand_rechts") return "hand"
  if (s.ziel === "fuesse") return "fuesse"
  if (s.rahmen[1] - s.rahmen[0] >= 0.9) return "ganz"
  if (s.rahmen[0] >= 0.8) return "gesicht"
  return "detail"
}

/** Wofür die KI-Bilder eines Platzes gelten: sein Render, die Figur und (bei Details) sein Name im Prompt. */
export function kiKey(s: PlanShot, figur: string): string {
  const art = shotArt(s)
  return JSON.stringify([
    s.render ?? "",
    figur.trim(),
    art,
    art === "detail" ? s.name : "",
  ])
}

/** Die Plätze für POST /local/shot-blatt: nur gerenderte; die alten KI-Bilder nur, wenn sie noch gelten. */
export function blattShots(shots: PlanShot[], figur: string) {
  return shots
    .filter((s) => s.render)
    .map((s) => {
      const gilt = !!s.ki && s.kiFuer === kiKey(s, figur)
      return {
        id: s.id,
        name: s.name,
        art: shotArt(s),
        bild: s.render as string,
        platz: { ...s.platz },
        ...(gilt ? { ki: s.ki } : {}),
        ...(gilt && s.frei ? { frei: s.frei } : {}),
      }
    })
}

/** Kurz in Worten, für die Liste: „0° · 50 mm · ganze Figur“. */
export function shotKurz(s: PlanShot): string {
  const ziel = ZIELE.find((z) => z.id === zielWahl(s))?.text ?? ""
  return `${Math.round(s.winkel)}° · ${Math.round(s.brennweite)} mm · ${ziel}`
}

/* ------------------------------------------------------------------ Speed-Vorschau (three.js) */

export type Vec3 = [number, number, number]

/** Was die Brücke neben der GLB liefert (figur.json aus modell_aufnahmen.py „glb“), Blender-Koordinaten (Z oben). */
export type FigurInfo = {
  unten: Vec3
  oben: Vec3
  vorne: Vec3
  ziele: Partial<Record<string, Vec3>>
}

/** Die Kamera für three.js (Y oben, wie die GLB): Ort, Blickziel, senkrechter Bildwinkel, Nah-/Fernebene. */
export type SpeedKamera = {
  position: Vec3
  ziel: Vec3
  /** senkrechter Bildwinkel in Grad (PerspectiveCamera.fov) */
  fov: number
  near: number
  far: number
}

/** Liest figur.json – null, wenn etwas fehlt. */
export function figurInfoLesen(roh: unknown): FigurInfo | null {
  const o = roh as Record<string, unknown> | null
  const vec = (w: unknown): Vec3 | null =>
    Array.isArray(w) &&
    w.length === 3 &&
    w.every((x) => typeof x === "number" && Number.isFinite(x))
      ? [w[0] as number, w[1] as number, w[2] as number]
      : null
  if (!o || typeof o !== "object") return null
  const unten = vec(o.unten)
  const oben = vec(o.oben)
  const vorne = vec(o.vorne)
  if (!unten || !oben || !vorne) return null
  const ziele: Partial<Record<string, Vec3>> = {}
  if (o.ziele && typeof o.ziele === "object")
    for (const [name, w] of Object.entries(
      o.ziele as Record<string, unknown>
    )) {
      const v = vec(w)
      if (v) ziele[name] = v
    }
  return { unten, oben, vorne, ziele }
}

/** Blender (x, y, z) → GLB/three.js (x, z, −y) */
export const zuThree = ([x, y, z]: Vec3): Vec3 => [x, z, -y]

/**
 * Dieselbe Kamera wie kamera_setzen in blender/modell_aufnahmen.py für `art: "shot"` (winkel, neigung,
 * rahmen, brennweite, ziel), Sensor 36 mm über die kürzere Seite, umgerechnet für three.js.
 * `breiteZuHoehe` = Breite / Höhe des Bildes (wie die Live-Größe).
 */
export function speedKamera(
  info: FigurInfo,
  k: Pick<
    PlanShot,
    "winkel" | "neigung" | "rahmen" | "brennweite" | "ziel" | "fahrt"
  >,
  breiteZuHoehe: number
): SpeedKamera {
  const { unten, oben, vorne } = info
  const groesse = oben[2] - unten[2]
  const [von, bis] = k.rahmen
  const z0 = unten[2] + von * groesse
  const z1 = unten[2] + bis * groesse
  let ziel: Vec3 = [
    (unten[0] + oben[0]) / 2,
    (unten[1] + oben[1]) / 2,
    (z0 + z1) / 2,
  ]
  // etwas Luft über dem Kopf und unter den Füßen; mit Ziel bestimmt der Rahmen nur die Größe
  const spanne = (z1 - z0) * 1.12
  const punkt = k.ziel ? info.ziele[k.ziel] : undefined
  if (punkt) ziel = [punkt[0], punkt[1], punkt[2]]

  // halber Bildwinkel über die eingepasste Seite – im Querformat ist die Höhe die kürzere Seite
  const halb = Math.atan(18 / k.brennweite)
  const halbHoch =
    breiteZuHoehe <= 1 ? halb : Math.atan(Math.tan(halb) / breiteZuHoehe)
  const abstand = spanne / 2 / Math.tan(halbHoch)

  const grad = Math.PI / 180
  const winkel = (k.winkel || 0) * grad
  const neigung = Math.max(-89, Math.min(89, k.neigung || 0)) * grad
  // vorne um die senkrechte Achse gedreht: positiv = zur rechten Seite der Figur
  const rechts: Vec3 = [vorne[1], -vorne[0], 0]
  const w: Vec3 = [
    vorne[0] * Math.cos(winkel) + rechts[0] * Math.sin(winkel),
    vorne[1] * Math.cos(winkel) + rechts[1] * Math.sin(winkel),
    vorne[2] * Math.cos(winkel) + rechts[2] * Math.sin(winkel),
  ]
  const richtung: Vec3 = [
    w[0] * Math.cos(neigung),
    w[1] * Math.cos(neigung),
    w[2] * Math.cos(neigung) + Math.sin(neigung),
  ]
  // die Fahrt: entlang der Blickrichtung (−richtung) vor, in echten Metern der Figur (bei 1,7 m wie angegeben)
  const vor = abstand - ((k.fahrt ?? 0) * groesse) / FIGUR_M
  const ort: Vec3 = [
    ziel[0] + richtung[0] * vor,
    ziel[1] + richtung[1] * vor,
    ziel[2] + richtung[2] * vor,
  ]
  // wohin sie schaut: ein Punkt 1 m vor ihr (hinter der Figur wäre die Bildmitte sonst im Rücken)
  const blickPunkt: Vec3 = [
    ort[0] - richtung[0],
    ort[1] - richtung[1],
    ort[2] - richtung[2],
  ]
  return {
    position: zuThree(ort),
    ziel: zuThree(blickPunkt),
    fov: (2 * halbHoch) / grad,
    near: k.fahrt ? (0.01 * groesse) / FIGUR_M : abstand * 0.01,
    far: Math.max(abstand * 20, (60 * groesse) / 1.7),
  }
}
