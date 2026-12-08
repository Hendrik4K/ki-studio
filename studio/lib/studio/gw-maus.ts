/**
 * Maus im Live-Bild des Blender Studios (Hendrik 08.12.2026): dieselben Griffe wie im Shot-Planer
 * (components/studio/maus-kamera.tsx), umgerechnet auf die Kamera des Blender Studios. Die steht frei im Raum:
 * Ort x/y/z in Metern, Blick (0° = Richtung +y, im Uhrzeigersinn), Neigung (+ = nach oben, ±45° wie der Regler) und
 * Brennweite – oder sie schaut von selbst auf die Person („aufPerson“). Gedreht wird um die Person (ihr Ort, etwa
 * Brusthöhe), mit denselben Faktoren wie im Shot-Planer (0,4° je Pixel drehen, 0,25° je Pixel neigen).
 */

import type { GwAuswahl } from "./goldener-workflow"

export type GwKamera = GwAuswahl["kamera"]
type Art = "hoehe" | "neigung" | "orbit" | "fahrt"

/** Grenzen wie die Regler im Baustein Kamera */
const HOEHE = { min: 0.2, max: 2.4 }
const NEIGUNG = { min: -45, max: 45 }
const BRENNWEITE = { min: 16, max: 105 }
/** wie weit die Kamera mindestens vor der Person bleibt */
const NAH = 0.4
/** etwa die Höhe der Figur: einmal Bildhöhe gezogen = so viele Meter hoch oder runter */
const FIGUR = 1.8

const grenze = (w: number, min: number, max: number) =>
  Math.min(max, Math.max(min, w))
const grad = (r: number) => (r * 180) / Math.PI
const bogen = (g: number) => (g * Math.PI) / 180
const r2 = (w: number) => Math.round(w * 100) / 100
const r1 = (w: number) => Math.round(w * 10) / 10
/** −180 … 180 wie der Regler „Drehen“ */
const winkel = (g: number) => r1(((((g + 180) % 360) + 360) % 360) - 180)

/** Worum die Kamera dreht: die Person auf dem Boden (Ort und Höhe des Bodens), etwa in Brusthöhe. */
export function gwDrehpunkt(a: Pick<GwAuswahl, "ort" | "hoehe">) {
  return { x: a.ort.x, y: a.ort.y, z: a.hoehe + 1.0 }
}

/** Blick und Neigung, mit denen die Kamera vom Ort `k` genau auf `p` schaut. */
function blickAuf(k: GwKamera, p: { x: number; y: number; z: number }) {
  const dx = p.x - k.x
  const dy = p.y - k.y
  return {
    blick: winkel(grad(Math.atan2(dx, dy))),
    neigung: r1(
      grenze(
        grad(Math.atan2(p.z - k.z, Math.hypot(dx, dy))),
        NEIGUNG.min,
        NEIGUNG.max
      )
    ),
  }
}

/**
 * Ziehen im Live-Bild, gerechnet vom Stand beim Drücken (dx/dy in Pixeln seit dem Drücken, `hoehe` = Bildhöhe):
 * - „hoehe“ (links): waagerecht um die Person drehen, senkrecht die Kamera hoch/runter (nach unten = höher), Blick bleibt
 * - „neigung“ (rechts): kippen (nach unten = mehr nach unten schauen); schaut sie von selbst auf die Person, wird der
 *   Blick zuerst fest auf die Person gestellt
 * - „orbit“ (Umschalt + links): frei um die Person, waagerecht drehen, senkrecht von oben/unten
 * - „fahrt“ (Alt/Strg + links): auf die Person zu (nach unten) oder weg
 */
export function gwKameraZiehen(
  k: GwKamera,
  p: { x: number; y: number; z: number },
  art: Art,
  dx: number,
  dy: number,
  hoehe: number
): GwKamera {
  const rx = k.x - p.x
  const ry = k.y - p.y
  const weit = Math.max(NAH, Math.hypot(rx, ry))
  // Richtung von der Person zur Kamera: 0° = +y, im Uhrzeigersinn (wie „Blick“)
  const richtung = grad(Math.atan2(rx, ry))
  const um = (d: number, abstand = weit) => ({
    x: r2(p.x + abstand * Math.sin(bogen(richtung + d))),
    y: r2(p.y + abstand * Math.cos(bogen(richtung + d))),
  })
  if (art === "neigung") {
    const fest = k.aufPerson ? { ...k, ...blickAuf(k, p), aufPerson: false } : k
    return {
      ...fest,
      neigung: r1(grenze(fest.neigung - dy * 0.25, NEIGUNG.min, NEIGUNG.max)),
    }
  }
  if (art === "fahrt") {
    const neu = Math.max(NAH, weit * Math.exp(-dy * 0.004))
    return { ...k, ...um(0, neu) }
  }
  // nach rechts gewischt = die Kamera wandert nach links um die Person (wie im Shot-Planer)
  const d = -dx * 0.4
  const blick = k.aufPerson ? k.blick : winkel(k.blick + d)
  if (art === "hoehe")
    return {
      ...k,
      ...um(d),
      blick,
      z: r2(grenze(k.z + (dy / Math.max(1, hoehe)) * FIGUR, HOEHE.min, HOEHE.max)),
    }
  // orbit: auf einer Kugel um die Person – senkrecht ändert sich die Höhe über die Neigung zur Person
  const abstand3 = Math.hypot(weit, k.z - p.z)
  const ueber = grenze(grad(Math.atan2(k.z - p.z, weit)) + dy * 0.25, -60, 75)
  const waag = Math.max(NAH, abstand3 * Math.cos(bogen(ueber)))
  const z = r2(
    grenze(p.z + abstand3 * Math.sin(bogen(ueber)), HOEHE.min, HOEHE.max)
  )
  const neu = { ...k, ...um(d, waag), blick, z }
  return k.aufPerson ? neu : { ...neu, ...blickAuf(neu, p) }
}

/** Mausrad: die Brennweite (nach oben gedreht = länger, näher heran), Grenzen wie der Regler. */
export function gwKameraZoomen(k: GwKamera, deltaY: number): GwKamera {
  return {
    ...k,
    brennweite: Math.round(
      grenze(
        k.brennweite * Math.exp(-deltaY * 0.0015),
        BRENNWEITE.min,
        BRENNWEITE.max
      )
    ),
  }
}
