/**
 * Maus im Live-Bild des Blender Studios (Hendrik 08.12.2026): dieselben Griffe wie im Shot-Planer
 * (components/studio/maus-kamera.tsx), umgerechnet auf die Kamera des Blender Studios. Die steht frei im Raum:
 * Ort x/y/z in Metern, Blick (0° = Richtung +y, im Uhrzeigersinn), Neigung (+ = nach oben, ±45° wie der Regler) und
 * Brennweite – oder sie schaut von selbst auf die Person („aufPerson“). Gedreht wird um die Person (ihr Ort, etwa
 * Brusthöhe), mit denselben Faktoren wie im Shot-Planer (0,4° je Pixel drehen, 0,25° je Pixel neigen).
 */

import type { GwAuswahl } from "./goldener-workflow"
import {
  zuThree,
  type BildVersatz,
  type FigurInfo,
  type SpeedKamera,
} from "./shot-planer"

export type GwKamera = GwAuswahl["kamera"]
type Art = "hoehe" | "neigung" | "orbit" | "fahrt"

/** Grenzen wie die Regler im Baustein Kamera */
const HOEHE = { min: 0.2, max: 2.4 }
const NEIGUNG = { min: -45, max: 45 }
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
 * - „neigung“ (rechts): senkrecht kippen (nach unten = mehr nach unten schauen), waagerecht schwenken (nach rechts =
 *   mehr nach rechts schauen); schaut sie von selbst auf die Person, wird der Blick zuerst fest auf die Person gestellt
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
      // Hendrik 08.12.2026: waagerecht tat rechts gezogen vorher nichts
      blick: winkel(fest.blick + dx * 0.25),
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

/** Wohin die Kamera schaut (Einheitsvektor): von selbst auf die Person `p` oder nach Blick und Neigung. */
function blickRichtung(k: GwKamera, p: Punkt): [number, number, number] {
  if (k.aufPerson) {
    const d = [p.x - k.x, p.y - k.y, p.z - k.z]
    const l = Math.hypot(d[0], d[1], d[2]) || 1
    return [d[0] / l, d[1] / l, d[2] / l]
  }
  const b = bogen(k.blick)
  const n = bogen(k.neigung)
  return [Math.sin(b) * Math.cos(n), Math.cos(b) * Math.cos(n), Math.sin(n)]
}

/**
 * Mausrad (Hendrik 08.12.2026): die Kamera fährt entlang ihrer Blickrichtung vor oder zurück (Dolly), die Brennweite
 * bleibt – so sind Ort und Blick echte Werte für andere Anwendungen. Kein Halt vor der Person: je Rast etwa 12 % des
 * Wegs bis zu ihr, mindestens 6 cm, auch durch sie hindurch. Schaut die Kamera von selbst auf die Person und kommt
 * ihr näher als 40 cm, bleibt der Blick dort stehen (sonst drehte sie sich beim Durchfahren um).
 * `deltaY` < 0 (hineinrollen) = vor.
 */
export function gwKameraZoomen(
  k: GwKamera,
  deltaY: number,
  p: Punkt
): GwKamera {
  const f = blickRichtung(k, p)
  const bis = (p.x - k.x) * f[0] + (p.y - k.y) * f[1] + (p.z - k.z) * f[2]
  const schritt = -deltaY * 0.0012 * Math.max(0.5, Math.abs(bis))
  const z = grenze(k.z + f[2] * schritt, HOEHE.min, HOEHE.max)
  const neu = {
    ...k,
    x: r2(k.x + f[0] * schritt),
    y: r2(k.y + f[1] * schritt),
    z: r2(z),
  }
  if (k.aufPerson && Math.hypot(neu.x - p.x, neu.y - p.y) < NAH)
    return { ...neu, ...blickAuf(k, p), aufPerson: false }
  return neu
}

type Punkt = { x: number; y: number; z: number }

/**
 * Wo der Punkt `q` im Bild der Kamera `k` landet: x/y in Bildhöhen ab der Mitte (nach rechts/unten); null, wenn er
 * hinter der Kamera liegt. Wie daz_render.py: 36 mm Sensor über die längere Bildseite, Blick 0° = +y im
 * Uhrzeigersinn, Neigung + = nach oben; schaut sie von selbst auf die Person, zielt sie auf den Drehpunkt `p`.
 * `seiten` = Breite durch Höhe des Bildes.
 */
function abbilden(k: GwKamera, p: Punkt, q: Punkt, seiten: number) {
  const f = blickRichtung(k, p)
  // rechts: waagerecht, quer zum Blick; oben = rechts × Blick
  const h = Math.hypot(f[0], f[1]) || 1e-6
  const r = [f[1] / h, -f[0] / h, 0]
  const o = [r[1] * f[2], -r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
  const d = [q.x - k.x, q.y - k.y, q.z - k.z]
  const tief = d[0] * f[0] + d[1] * f[1] + d[2] * f[2]
  if (tief < 0.05) return null
  const linse = (k.brennweite / 36) * Math.max(1, seiten)
  return {
    x: ((d[0] * r[0] + d[1] * r[1]) / tief) * linse,
    y: (-(d[0] * o[0] + d[1] * o[1] + d[2] * o[2]) / tief) * linse,
  }
}

/**
 * Wie das fertige Live-Bild bis zur neuen Kamera ungefähr wandert (Hendrik 08.12.2026: beim Ziehen und Zoomen sofort
 * etwas sehen, Blender folgt nach dem Loslassen): aus zwei Punkten der Person (Drehpunkt und 60 cm tiefer), wie beide
 * Kameras sie sehen. x/y als Anteil der Bildbreite/-höhe, s die Größe um die Bildmitte; null, wenn die Person hinter
 * einer der Kameras liegt.
 */
export function gwVersatz(
  alt: GwKamera,
  neu: GwKamera,
  p: Punkt,
  seiten: number
): BildVersatz | null {
  const unten = { ...p, z: p.z - 0.6 }
  const a0 = abbilden(alt, p, p, seiten)
  const b0 = abbilden(alt, p, unten, seiten)
  const a1 = abbilden(neu, p, p, seiten)
  const b1 = abbilden(neu, p, unten, seiten)
  if (!a0 || !b0 || !a1 || !b1) return null
  const vorher = Math.hypot(b0.x - a0.x, b0.y - a0.y)
  const s = Math.hypot(b1.x - a1.x, b1.y - a1.y) / Math.max(vorher, 1e-6)
  if (!(s > 0.05 && s < 20)) return null
  return { x: (a1.x - s * a0.x) / seiten, y: a1.y - s * a0.y, s }
}

/**
 * Speed im Blender Studio (Hendrik 08.12.2026): die Figur als graue GLB (speed-vorschau.tsx) folgt der Maus sofort,
 * Blenders Bild nach dem Loslassen. Die GLB liegt in ihren eigenen Koordinaten (Sohle bei `info.unten`); im Studio
 * steht sie wie in blender/daz/daz_render.py am Ort, um `drehung` Grad gedreht (gegen den Uhrzeigersinn von oben, wie
 * rotation_euler.z), die Sohle auf `hoehe`. Statt die Figur zu bewegen, wird die Kamera in die Koordinaten der Figur
 * zurückgerechnet. Schaut sie von selbst auf die Person, zielt sie wie daz_render.py: im Raum je nach Abstand 55–88 %
 * der Kopfhöhe, sonst 52 %. `seiten` = Breite durch Höhe des Bildes (36 mm über die längere Seite).
 */
export function gwSpeedKamera(
  k: GwKamera,
  figur: { ort: { x: number; y: number }; drehung: number; hoehe: number; raum: boolean },
  info: FigurInfo,
  seiten: number
): SpeedKamera {
  const { unten, oben } = info
  // die Kopfhöhe über der Sohle (Kopf-Knochen ≈ 87 % der Figur)
  const kopf = 0.87 * (oben[2] - unten[2])
  const weit = Math.hypot(k.x - figur.ort.x, k.y - figur.ort.y)
  const anteil = figur.raum
    ? 0.55 + 0.33 * grenze((4 - weit) / 2.2, 0, 1)
    : 0.52
  const ziel = { x: figur.ort.x, y: figur.ort.y, z: figur.hoehe + kopf * anteil }
  const f = blickRichtung(k, ziel)
  // Welt → Figur: verschieben, um −drehung drehen, auf die Sohle der GLB setzen
  const r = bogen(-figur.drehung)
  const drehen = (x: number, y: number) =>
    [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)] as const
  const [ox, oy] = drehen(k.x - figur.ort.x, k.y - figur.ort.y)
  const ort: [number, number, number] = [
    unten[0] + ox,
    unten[1] + oy,
    unten[2] + k.z - figur.hoehe,
  ]
  const [fx, fy] = drehen(f[0], f[1])
  const vor: [number, number, number] = [ort[0] + fx, ort[1] + fy, ort[2] + f[2]]
  const halb = Math.atan(18 / (k.brennweite * Math.max(1, seiten)))
  return {
    position: zuThree(ort),
    ziel: zuThree(vor),
    fov: (2 * halb * 180) / Math.PI,
    near: 0.05,
    far: 200,
  }
}
