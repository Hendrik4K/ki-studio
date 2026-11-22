/**
 * Brennweiten-Studio, the chain between „Kamera wandert“ and „Objektiv wechselt“ (Hendrik 20.11.2026).
 *
 * Chained, the two blocks make one series „Kamera wandert + Brennweite“: every picture has a distance
 * (a point of Kamera wandert, which also sets how many pictures) and a focal length of its own – simple
 * camera moves. Each picture has a colour (KETTEN_FARBEN); a click on a camera point chooses it, and the
 * Objektiv block shows only that picture's focal length, in its colour. Switched on, every distance
 * starts with the focal length that keeps the head the same size.
 *
 * In the Vergleich the two series become one: the link Objektiv → Vergleich blinks and goes, the one
 * from Kamera wandert blinks, goes, comes back and blinks – then it carries the combined series.
 * Unchained everything is as before, the focal lengths in order.
 *
 * The chain is kept on the Vergleich (`kameraKette`), the chosen point on Kamera wandert (`kettenWahl`),
 * the focal lengths on Objektiv wechselt (`kameraPunkte`, one per camera point, in the same order).
 */
import type { Flow, FlowBlock, FlowLink } from "./fashion-flow"
import {
  KAMERA_ARTEN,
  KOMBI_TITEL,
  M_PRO_MM,
  punkteVon,
  runden,
} from "./kamera-weg"
import type { KameraModus } from "./kamera-weg"

export const modusVon = (
  block: Pick<FlowBlock, "kind">
): KameraModus | undefined =>
  block.kind === "kamerawandert"
    ? "wandert"
    : block.kind === "objektivwechsel"
      ? "objektiv"
      : undefined

const anderer = (modus: KameraModus): KameraModus =>
  modus === "wandert" ? "objektiv" : "wandert"

const begrenzen = (modus: KameraModus, wert: number) => {
  const art = KAMERA_ARTEN[modus]
  return runden(modus, Math.min(art.max, Math.max(art.min, wert)))
}

/** inside the bar and far enough apart, in order – what does not fit is pushed to its neighbour */
function spreizen(modus: KameraModus, werte: number[]): number[] {
  const art = KAMERA_ARTEN[modus]
  const n = werte.length
  const w = [...werte].sort((a, b) => a - b).map((v) => begrenzen(modus, v))
  // from the top: room for the ones above it …
  for (let i = n - 1; i >= 0; i--) {
    const oben = i < n - 1 ? w[i + 1] - art.abstand : art.max
    w[i] = runden(modus, Math.min(w[i], oben))
  }
  // … and from the bottom: room for the ones below
  for (let i = 0; i < n; i++) {
    const unten = i > 0 ? w[i - 1] + art.abstand : art.min
    w[i] = runden(modus, Math.max(w[i], unten))
  }
  return w
}

/** a series' points as its partner's: metres → mm or mm → metres, point for point */
export function umrechnen(von: KameraModus, punkte: number[]): number[] {
  const nach = anderer(von)
  return spreizen(
    nach,
    punkte.map((p) => (nach === "objektiv" ? p / M_PRO_MM : p * M_PRO_MM))
  )
}

export type KettenPaar = {
  reihe: FlowBlock
  wandert: FlowBlock
  objektiv: FlowBlock
}

/** the Vergleiche fed by both camera blocks – where a chain can be */
export function kettenPaare(
  flow: Pick<Flow, "blocks" | "links">
): KettenPaar[] {
  const paare: KettenPaar[] = []
  for (const reihe of flow.blocks) {
    if (reihe.kind !== "studioreihe") continue
    const von = (port: KameraModus) => {
      const link = flow.links.find((l) => l.to === reihe.id && l.port === port)
      const block = link && flow.blocks.find((b) => b.id === link.from)
      return block && modusVon(block) === port ? block : undefined
    }
    const wandert = von("wandert")
    const objektiv = von("objektiv")
    if (wandert && objektiv) paare.push({ reihe, wandert, objektiv })
  }
  return paare
}

/** the focal length of each camera point: as kept on the Objektiv block when there is one for each –
    otherwise the ones that keep the head the same size */
export function kombiBrennweiten(
  abstaende: number[],
  brennweiten: number[] | undefined
): number[] {
  if (
    Array.isArray(brennweiten) &&
    brennweiten.length === abstaende.length &&
    brennweiten.every((b) => Number.isFinite(b))
  )
    return brennweiten.map((b) => begrenzen("objektiv", b))
  return umrechnen("wandert", abstaende)
}

/** What a chained block needs to show: the distances, their focal lengths and the chosen picture. */
export type KettenStand = {
  abstaende: number[]
  brennweiten: number[]
  wahl: number
}

export function kettenStandVon(
  flow: Pick<Flow, "blocks" | "links">,
  block: FlowBlock
): KettenStand | undefined {
  const modus = modusVon(block)
  if (!modus) return undefined
  const paar = kettenPaare(flow).find(
    (p) => p.reihe.kameraKette && p[modus].id === block.id
  )
  if (!paar) return undefined
  const abstaende = punkteVon("wandert", paar.wandert.kameraPunkte)
  return {
    abstaende,
    brennweiten: kombiBrennweiten(abstaende, paar.objektiv.kameraPunkte),
    wahl: Math.min(
      abstaende.length - 1,
      Math.max(0, Math.round(paar.wandert.kettenWahl ?? 0))
    ),
  }
}

/** What else changes when a block is patched: chained, a new number of camera points gives each its
    focal length anew (the head the same size). */
export function kettenFolgen(
  flow: Pick<Flow, "blocks" | "links">,
  block: FlowBlock,
  patch: Partial<FlowBlock>
): [string, Partial<FlowBlock>][] {
  if (modusVon(block) !== "wandert" || !patch.kameraPunkte) return []
  const folgen: [string, Partial<FlowBlock>][] = []
  for (const paar of kettenPaare(flow)) {
    if (!paar.reihe.kameraKette || paar.wandert.id !== block.id) continue
    const neu = punkteVon("wandert", patch.kameraPunkte)
    if (paar.objektiv.kameraPunkte?.length === neu.length) continue
    folgen.push([
      paar.objektiv.id,
      {
        kameraPunkte: umrechnen("wandert", neu),
        status: "idle",
        error: undefined,
      },
    ])
  }
  return folgen
}

const NEU = { status: "idle" as const, error: undefined }

/** Chained: every distance gets the focal length that keeps the head the same size, to start with. */
export function ketteAn(paar: KettenPaar): [string, Partial<FlowBlock>][] {
  return [
    [paar.reihe.id, { kameraKette: true, ...NEU }],
    [
      paar.objektiv.id,
      {
        kameraPunkte: umrechnen(
          "wandert",
          punkteVon("wandert", paar.wandert.kameraPunkte)
        ),
        ...NEU,
      },
    ],
  ]
}

/** Unchained: two series again – the focal lengths in order and far enough apart for their bar. */
export function ketteAus(paar: KettenPaar): [string, Partial<FlowBlock>][] {
  const abstaende = punkteVon("wandert", paar.wandert.kameraPunkte)
  return [
    [paar.reihe.id, { kameraKette: false, ...NEU }],
    [
      paar.objektiv.id,
      {
        kameraPunkte: spreizen(
          "objektiv",
          kombiBrennweiten(abstaende, paar.objektiv.kameraPunkte)
        ),
        ...NEU,
      },
    ],
  ]
}

/* ---- the links blinking when the chain is switched (Hendrik 20.11.2026) ---------------------------- */

/** when a chain was switched last, by its Vergleich – only while the page is open */
const gewechselt = new Map<string, { an: boolean; zeit: number }>()
const DAUER_MS = 3200

/** the chain switch notes it, so the links blink once */
export function ketteGewechselt(reiheId: string, an: boolean) {
  gewechselt.set(reiheId, { an, zeit: Date.now() })
}

/** the CSS keyframes of the links' blinking (rendered once by KameraKetten) */
export const KETTEN_KEYFRAMES = `
@keyframes fw-kette-weg { 0%,25%,50%,75% { opacity: 1 } 12%,37%,62% { opacity: .12 } 100% { opacity: 0 } }
@keyframes fw-kette-neu { 0%,8.6%,17%,26% { opacity: 1 } 4.3%,12.8%,21.5% { opacity: .12 } 41%,58% { opacity: 0 } 69%,79%,89%,100% { opacity: 1 } 74%,84%,95% { opacity: .12 } }
@keyframes fw-kette-zurueck { 0% { opacity: 0 } 25%,50%,75%,100% { opacity: 1 } 37%,62%,87% { opacity: .12 } }
@keyframes fw-kette-blink { 0%,33%,66%,100% { opacity: 1 } 16%,50%,83% { opacity: .12 } }
`

/** How a link into a Vergleich is drawn while its camera blocks are chained: Objektiv → Vergleich is
    gone (it blinks out right after the switch), Kamera wandert → Vergleich carries both. */
export function kettenLinie(
  flow: Pick<Flow, "blocks" | "links">,
  link: FlowLink
): { versteckt?: boolean; animation?: string } {
  const paar = kettenPaare(flow).find((p) => p.reihe.id === link.to)
  if (!paar) return {}
  const objektiv = link.from === paar.objektiv.id && link.port === "objektiv"
  const wandert = link.from === paar.wandert.id && link.port === "wandert"
  if (!objektiv && !wandert) return {}
  const an = !!paar.reihe.kameraKette
  const w = gewechselt.get(paar.reihe.id)
  const frisch = !!w && w.an === an && Date.now() - w.zeit < DAUER_MS
  if (objektiv && an)
    return frisch
      ? { animation: "fw-kette-weg 1.2s ease-in-out forwards" }
      : { versteckt: true }
  if (!frisch) return {}
  if (objektiv) return { animation: "fw-kette-zurueck 1.2s ease-in-out both" }
  return an
    ? { animation: "fw-kette-neu 2.9s ease-in-out both" }
    : { animation: "fw-kette-blink 0.9s ease-in-out" }
}

/** A Vergleich's inputs while chained: Objektiv's goes, Kamera wandert's carries the combined name. */
export function kettenPort(
  flow: Pick<Flow, "blocks" | "links">,
  block: FlowBlock,
  port: string
): { versteckt?: boolean; label?: string } | undefined {
  if (block.kind !== "studioreihe" || !block.kameraKette) return undefined
  if (!kettenPaare(flow).some((p) => p.reihe.id === block.id)) return undefined
  if (port === "objektiv") return { versteckt: true }
  if (port === "wandert") return { label: KOMBI_TITEL }
  return undefined
}

/* ---- the Blender-Modell's two lines into the Vergleich (Hendrik 22.11.2026, Runde 4, Punkt 14) -------- */

/** How one of the Blender-Modell's lines into the Vergleich is drawn. */
export type LinienSicht = { versteckt?: boolean; animation?: string }

const WEG = "fw-kette-weg 1.2s ease-in-out forwards"
const ZURUECK = "fw-kette-zurueck 1.2s ease-in-out both"

/** when a camera series was switched on or off last, by its block – only while the page is open. The
    first look only notes the state (no blinking on load); undo blinks like a click. */
const geschaltet = new Map<string, { off: boolean; zeit: number }>()

function schaltStand(block: FlowBlock): { off: boolean; frisch: boolean } {
  const off = !!block.off
  const alt = geschaltet.get(block.id)
  if (!alt) {
    geschaltet.set(block.id, { off, zeit: 0 })
    return { off, frisch: false }
  }
  if (alt.off !== off) {
    geschaltet.set(block.id, { off, zeit: Date.now() })
    return { off, frisch: true }
  }
  return { off, frisch: Date.now() - alt.zeit < DAUER_MS }
}

/**
 * Brennweiten-Studio: the Blender-Modell feeds both series, so its link into the Vergleich is drawn as
 * two lines – one to the row of „Kamera wandert“ (the input „modell“, at the names of the first
 * series), one to the row of „Objektiv wechselt“ (at the names of the second, the place
 * „modell-objektiv“ in ReiheGrid). A series switched off loses its line, blinking out with the chain's
 * pattern (and blinking in again when switched on); chained, Objektiv's line goes with its series.
 * With no series on, the first line stays, so the model still shows as linked. Undefined: not a
 * Vergleich with both camera blocks – one line as before.
 */
export function modellLinien(
  flow: Pick<Flow, "blocks" | "links">,
  reiheId: string
): { wandert: LinienSicht; objektiv: LinienSicht } | undefined {
  const paar = kettenPaare(flow).find((p) => p.reihe.id === reiheId)
  if (!paar) return undefined
  const w = schaltStand(paar.wandert)
  const o = schaltStand(paar.objektiv)
  const sicht = (s: { off: boolean; frisch: boolean }): LinienSicht =>
    s.off
      ? s.frisch
        ? { animation: WEG }
        : { versteckt: true }
      : s.frisch
        ? { animation: ZURUECK }
        : {}
  const an = !!paar.reihe.kameraKette
  const k = gewechselt.get(paar.reihe.id)
  const ketteFrisch = !!k && k.an === an && Date.now() - k.zeit < DAUER_MS
  const objektiv: LinienSicht = an
    ? ketteFrisch
      ? { animation: WEG }
      : { versteckt: true }
    : ketteFrisch && !o.off
      ? { animation: ZURUECK }
      : sicht(o)
  const eineAn = an ? !w.off : !w.off || !o.off
  return { wandert: eineAn ? sicht(w) : {}, objektiv }
}
