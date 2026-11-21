"use client"

/* eslint-disable @next/next/no-img-element -- local previews bypass the image proxy */

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react"
import { EyeOff, Footprints, Glasses, Layers, Shirt } from "lucide-react"

import {
  GW_ABSTAND_STANDARD,
  GW_HAARFARBEN,
  GW_SCHICHTEN,
} from "@/lib/studio/goldener-workflow"
import type {
  GwBibliothek,
  GwEintrag,
  GwVariante,
} from "@/lib/studio/goldener-workflow"
import type { VorlageDaz } from "@/lib/studio/blender-vorlagen"
import { create } from "zustand"

import { cn } from "@/lib/utils"
import { makeupBildAnfragen, useMakeupBild } from "./blender-modelle-gesicht"
import { useFsk18Fest } from "./fsk18"

/* ---------- sets ---------- */

const ordnerVon = (id: string) => id.slice(0, id.lastIndexOf("/"))

/** A set of the library (Number 08 Outfit = Body + Coat, JMR Susane Underwear = Bottom + Top,
    X-Fashion Sunshine in Cotton Set = Top + Bottom): its parts lie beside it in its folder. Hendrik
    (19.11.2026): no sets – the parts are chosen one by one, so nothing is worn twice. */
export function istSet(e: GwEintrag, alle: GwEintrag[]): boolean {
  const geschwister = alle.filter(
    (k) => k.id !== e.id && ordnerVon(k.id) === ordnerVon(e.id)
  )
  if (geschwister.length < 2) return false
  const teile = new Set((e.varianten ?? []).map((v) => v.teil).filter(Boolean))
  return teile.size >= 2 || /\b(set|outfit)\b/i.test(e.name)
}

const teileVon = (e: GwEintrag, alle: GwEintrag[]) =>
  alle.filter(
    (k) =>
      k.id !== e.id && ordnerVon(k.id) === ordnerVon(e.id) && !istSet(k, alle)
  )

/** A Vorlage that wears a set wears its parts instead – with the colours chosen for them (the set's
    colours are the parts' own presets). Unchanged when it wears no set. */
export function ohneSets(wert: VorlageDaz, bib: GwBibliothek): VorlageDaz {
  const alle = bib.kleidung
  if (
    !wert.kleidung.some((id) => {
      const e = alle.find((k) => k.id === id)
      return !!e && istSet(e, alle)
    })
  )
    return wert
  const kleidung: string[] = []
  const farbe: VorlageDaz["kleidungFarbe"] = { ...wert.kleidungFarbe }
  for (const id of wert.kleidung) {
    const e = alle.find((k) => k.id === id)
    if (!e || !istSet(e, alle)) {
      if (!kleidung.includes(id)) kleidung.push(id)
      continue
    }
    const teile = teileVon(e, alle)
    for (const t of teile) if (!kleidung.includes(t.id)) kleidung.push(t.id)
    for (const gewaehlt of Object.values(wert.kleidungFarbe[id] ?? {}))
      for (const t of teile)
        if (t.varianten?.some((v) => v.id === gewaehlt))
          farbe[t.id] = { ...farbe[t.id], "": gewaehlt }
    delete farbe[id]
  }
  return { ...wert, kleidung, kleidungFarbe: farbe }
}

/* ---------- always dressed ---------- */

const UNTERWAESCHE =
  /underwear|lingerie|bikini|panty|panties|briefs|thong|(^|[^a-z])bra([^a-z]|$)/
const GANZ =
  /(^|[^a-z])(body|bodysuit|outfit|dress|kleid|jumpsuit|overall|catsuit)([^a-z]|$)/
const OBEN =
  /(^|[^a-z])(shirt|tshirt|top|coat|jacket|blouse|sweater|pullover|hoodie|vest|blazer)([^a-z]|$)/
const UNTEN =
  /(^|[^a-z])(shorts|bottom|skirt|pant|pants|trousers|jeans|leggings)([^a-z]|$)/

/** Hausregel „geschmackvoll“ (19.11.2026): a figure always wears clothes for the upper body AND the
    hips – a body, dress or outfit covers both, otherwise a top and a bottom; underwear, shoes, gloves
    and belts do not count. By the file name; the same rule is enforced when the figure is built
    (bedeckung_fehlt in blender/daz/daz_auftrag.py). Gives what is still missing. */
export function dazBedeckung(kleidung: string[]): string[] {
  let oben = false
  let unten = false
  for (const id of kleidung) {
    const pfad = id.toLowerCase()
    if (UNTERWAESCHE.test(pfad)) continue
    const name = pfad.slice(pfad.lastIndexOf("/") + 1)
    if (GANZ.test(name)) oben = unten = true
    oben ||= OBEN.test(name)
    unten ||= UNTEN.test(name)
  }
  return [...(oben ? [] : ["Oberkörper"]), ...(unten ? [] : ["Hüfte"])]
}

/** FSK 18 (20.11.2026): a DAZ figure missing clothes for the upper body or the hips – its pictures
    are covered while the protection is on (components/studio/fsk18.tsx). */
export const dazFsk18 = (daz?: { kleidung: string[] }): boolean =>
  !!daz && dazBedeckung(daz.kleidung).length > 0

/* ---------- eyes and nails ---------- */

/** An eye colour of blender/daz/augen.json (Kleidungs-Shooting, 20.11.2026). */
type Auge = { id: string; name: string; gruppe: string; bild?: string }

const useAugen = create<{ liste: Auge[]; geladen: boolean }>()(() => ({
  liste: [],
  geladen: false,
}))

function augenLaden() {
  if (useAugen.getState().geladen) return
  useAugen.setState({ geladen: true })
  fetch("/api/goldener-workflow?augen=1")
    .then((r) => r.json())
    .then((d: { augen?: Auge[] }) =>
      useAugen.setState({ liste: Array.isArray(d.augen) ? d.augen : [] })
    )
    .catch(() => useAugen.setState({ geladen: false }))
}

/** Nail polish to pick from – any other colour through the colour field. */
const LACKE: [string, string][] = [
  ["Rot", "#b0141e"],
  ["Kirsche", "#7a0c1c"],
  ["Bordeaux", "#4e0c1a"],
  ["Rosé", "#e58ea0"],
  ["Pink", "#d81b7a"],
  ["Nude", "#d6a08b"],
  ["Weiß", "#f2efe8"],
  ["Schwarz", "#141414"],
  ["Blau", "#1f4fa8"],
  ["Gold", "#c9a24a"],
  ["Silber", "#b8bcc4"],
]

/** Eye colour (the round irises) and nail polish of a DAZ figure – render options, the figure itself
    stays as it is built (Hendrik 20.11.2026). */
function AugenNaegel({
  wert,
  setze,
}: {
  wert: VorlageDaz
  setze: (patch: Partial<VorlageDaz>) => void
}) {
  const augen = useAugen((s) => s.liste)
  useEffect(augenLaden, [])
  const ring = (an: boolean) =>
    cn(
      "flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 transition-colors",
      an ? "border-[#e87d0d]" : "border-white/10 hover:border-[#e87d0d]/60"
    )
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-white/8 bg-white/[0.02] p-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-20 text-[12px] text-q-text-secondary">Augen</span>
        <button
          type="button"
          title="Die Augen der Figur"
          aria-pressed={!wert.augen}
          onClick={() => setze({ augen: undefined })}
          className={cn(
            ring(!wert.augen),
            "size-9 bg-black/30 text-[9px] leading-tight text-q-text-secondary"
          )}
        >
          Figur
        </button>
        {augen.map((a) => (
          <button
            key={a.id}
            type="button"
            title={`${a.name} (${a.gruppe})`}
            aria-pressed={wert.augen === a.id}
            onClick={() => setze({ augen: a.id })}
            className={cn(ring(wert.augen === a.id), "size-9 bg-black/40")}
          >
            {a.bild ? (
              <img
                src={a.bild}
                alt={a.name}
                className="size-full object-cover"
              />
            ) : (
              <span className="text-[9px]">{a.id}</span>
            )}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-20 text-[12px] text-q-text-secondary">
          Nagellack
        </span>
        <button
          type="button"
          title="Natürliche Nägel"
          aria-pressed={!wert.naegel}
          onClick={() => setze({ naegel: undefined })}
          className={cn(
            "rounded-md border px-2 py-1 text-[11px]",
            !wert.naegel
              ? "border-[#e87d0d] bg-[#e87d0d]/15 text-foreground"
              : "border-white/10 text-q-text-secondary hover:text-foreground"
          )}
        >
          natürlich
        </button>
        {LACKE.map(([name, farbe]) => (
          <button
            key={farbe}
            type="button"
            title={name}
            aria-pressed={wert.naegel === farbe}
            onClick={() => setze({ naegel: farbe })}
            className={cn(ring(wert.naegel === farbe), "size-7")}
          >
            <span className="size-full" style={{ background: farbe }} />
          </button>
        ))}
        <label
          title="Eigene Farbe"
          className={cn(
            ring(!!wert.naegel && !LACKE.some(([, f]) => f === wert.naegel)),
            "relative size-7 cursor-pointer bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]"
          )}
        >
          <input
            type="color"
            value={wert.naegel ?? "#b0141e"}
            onChange={(e) => setze({ naegel: e.target.value })}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
      </div>
    </div>
  )
}

/* ---------- looks (blender/daz/aussehen.json) ---------- */

type AussehenEintrag = {
  id: string
  name: string
  farbe?: string
  bild?: string
  min?: number
  max?: number
  /** make-up: its row (Eight, Amelia komplett, Amelia Lidschatten …) */
  gruppe?: string
  /** lips with a gloss on top (Amelia) – the ring gets a little highlight */
  glanz?: boolean
}
type AussehenListe = Partial<
  Record<
    "brauen" | "lippen" | "makeup" | "lidstrich" | "kopf" | "koerper",
    AussehenEintrag[]
  >
>

const useAussehen = create<{ liste: AussehenListe; geladen: boolean }>()(
  () => ({ liste: {}, geladen: false })
)

function aussehenLaden() {
  if (useAussehen.getState().geladen) return
  useAussehen.setState({ geladen: true })
  fetch("/api/goldener-workflow?aussehen=1")
    .then((r) => r.json())
    .then((d: AussehenListe) => useAussehen.setState({ liste: d ?? {} }))
    .catch(() => useAussehen.setState({ geladen: false }))
}

/** Eyebrows, lips, make-up, eyeliner, head blends and body (Hendrik 20.11.2026): baked into the
    figure when the Vorlage is saved – a changed choice builds the figure anew (on the CPU, it lasts). */
function Aussehen({
  wert,
  setze,
}: {
  wert: VorlageDaz
  setze: (patch: Partial<VorlageDaz>) => void
}) {
  const liste = useAussehen((s) => s.liste)
  useEffect(aussehenLaden, [])
  // the figure's own make-up pictures (rendered when needed – app/api/gesicht-vorschau)
  const eigeneBilder = useMakeupBild(wert.figur)
  const ruhe = useRef(0)
  useEffect(() => () => window.clearTimeout(ruhe.current), [])
  const knopf = (an: boolean) =>
    cn(
      "rounded-md border px-2 py-1 text-[11px] transition-colors",
      an
        ? "border-[#e87d0d] bg-[#e87d0d]/15 text-foreground"
        : "border-white/10 text-q-text-secondary hover:text-foreground"
    )
  const ring = (an: boolean) =>
    cn(
      "flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 transition-colors",
      an ? "border-[#e87d0d]" : "border-white/10 hover:border-[#e87d0d]/60"
    )
  const farben = (
    titel: string,
    feld: "brauen" | "lippen" | "lidstrich",
    ohne: string
  ) =>
    liste[feld]?.length ? (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-20 text-[12px] text-q-text-secondary">{titel}</span>
        <button
          type="button"
          aria-pressed={!wert[feld]}
          onClick={() => setze({ [feld]: undefined })}
          className={knopf(!wert[feld])}
        >
          {ohne}
        </button>
        {liste[feld].map((e) => (
          <button
            key={e.id}
            type="button"
            title={e.name}
            aria-pressed={wert[feld] === e.id}
            onClick={() => setze({ [feld]: e.id })}
            className={ring(wert[feld] === e.id)}
          >
            <span
              className="size-full"
              style={{
                background: e.glanz
                  ? `radial-gradient(circle at 32% 30%, rgba(255,255,255,0.75) 0 12%, transparent 34%), ${e.farbe}`
                  : e.farbe,
              }}
            />
          </button>
        ))}
      </div>
    ) : null
  const regler = (
    titel: string,
    feld: "kopf" | "koerper",
    einheit: (v: number, id: string) => string
  ) =>
    liste[feld]?.length ? (
      <div className="flex flex-col gap-1">
        <span className="text-[12px] text-q-text-secondary">{titel}</span>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1">
          {liste[feld].map((e) => {
            const v = wert[feld]?.[e.id] ?? 0
            const setzeWert = (zahl: number) => {
              const neu = { ...wert[feld], [e.id]: zahl }
              if (!zahl) delete neu[e.id]
              setze({ [feld]: Object.keys(neu).length ? neu : undefined })
            }
            return (
              <label
                key={e.id}
                className="flex items-center gap-2 text-[11px] text-foreground"
              >
                <span className="w-28 shrink-0 truncate">{e.name}</span>
                <input
                  type="range"
                  min={e.min ?? 0}
                  max={e.max ?? 1}
                  step={0.05}
                  value={v}
                  onChange={(ev) => setzeWert(Number(ev.target.value))}
                  onDoubleClick={() => setzeWert(0)}
                  title="Doppelklick: zurück auf 0"
                  className="min-w-0 flex-1 accent-[#e87d0d]"
                />
                <span className="w-10 shrink-0 text-right text-[#f0a050] tabular-nums">
                  {einheit(v, e.id)}
                </span>
              </label>
            )
          })}
        </div>
      </div>
    ) : null
  // the make-ups in their groups, in the order of aussehen.json
  const makeupGruppen: [string, AussehenEintrag[]][] = []
  for (const e of liste.makeup ?? []) {
    const gruppe = e.gruppe ?? ""
    const da = makeupGruppen.find(([g]) => g === gruppe)
    if (da) da[1].push(e)
    else makeupGruppen.push([gruppe, [e]])
  }
  const makeupKachel = (e: AussehenEintrag) => (
    <button
      key={e.id}
      type="button"
      title={e.name}
      aria-pressed={wert.makeup === e.id}
      onClick={() => {
        // chosen: the face preview draws it (and gives the tile its picture) – no second job
        window.clearTimeout(ruhe.current)
        setze({ makeup: e.id })
      }}
      onPointerEnter={() => {
        window.clearTimeout(ruhe.current)
        if (wert.makeup !== e.id)
          ruhe.current = window.setTimeout(
            () => void makeupBildAnfragen(wert, e.id),
            1200
          )
      }}
      onPointerLeave={() => window.clearTimeout(ruhe.current)}
      className={cn(
        "size-11 shrink-0 overflow-hidden rounded-md border-2 bg-black/40 transition-colors",
        wert.makeup === e.id
          ? "border-[#e87d0d]"
          : "border-white/10 hover:border-[#e87d0d]/60"
      )}
    >
      {(eigeneBilder[e.id] ?? e.bild) ? (
        <img
          src={eigeneBilder[e.id] ?? e.bild}
          alt={e.name}
          draggable={false}
          className={cn(
            "size-full object-cover",
            // the figure's own portrait: the eyes in the middle of the small tile
            eigeneBilder[e.id] && "origin-[50%_42%] scale-[1.8]"
          )}
        />
      ) : (
        <span className="text-[10px]">{e.id}</span>
      )}
    </button>
  )
  if (!Object.keys(liste).length) return null
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-white/8 bg-white/[0.02] p-2.5">
      {farben("Brauen", "brauen", "wie Haar")}
      {farben("Lippen", "lippen", "natürlich")}
      {liste.makeup?.length ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <span className="w-20 text-[12px] text-q-text-secondary">
              Make-up
            </span>
            <button
              type="button"
              aria-pressed={!wert.makeup}
              onClick={() => setze({ makeup: undefined })}
              className={knopf(!wert.makeup)}
            >
              ohne
            </button>
          </div>
          {/* one row per group: Eight's sets, Amelia complete, eyeshadow, blush, foundation (21.11.2026) */}
          {makeupGruppen.map(([gruppe, eintraege]) => (
            <div key={gruppe} className="flex flex-wrap items-center gap-1.5">
              <span className="w-20 text-[10px] leading-tight text-q-text-tertiary">
                {gruppe}
              </span>
              {eintraege.map(makeupKachel)}
            </div>
          ))}
        </div>
      ) : null}
      {farben("Lidstrich", "lidstrich", "ohne")}
      {regler("Kopf wie …", "kopf", (v) => `${Math.round(v * 100)} %`)}
      {regler("Körper", "koerper", (v, id) =>
        // height: ±1 is ±8 % (blender/daz/aussehen.json)
        id === "groesse"
          ? `${v > 0 ? "+" : ""}${Math.round(v * 8)} %`
          : `${Math.round(v * 100)} %`
      )}
      <span className="text-[10px] leading-snug text-q-text-tertiary">
        Kommt beim Speichern fest in die Figur – eine andere Wahl baut sie neu
        (auf dem Prozessor, ein paar Minuten).
      </span>
    </div>
  )
}

/* ---------- pictures ---------- */

/** DAZ's little product pictures show the piece small in a lot of empty space (a body suit is a
    thin strip in the middle): cut to what is in them, so the tiles show the piece itself. */
const zuschnitte = new Map<string, string | null>()

function zuschneiden(bild: HTMLImageElement): string | null {
  const b = bild.naturalWidth
  const h = bild.naturalHeight
  if (!b || !h) return null
  const leinwand = document.createElement("canvas")
  leinwand.width = b
  leinwand.height = h
  const ctx = leinwand.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(bild, 0, 0)
  const { data } = ctx.getImageData(0, 0, b, h)
  let x0 = b
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < b; x++) {
      const i = (y * b + x) * 4
      // something there: not see-through and not the black backdrop
      if (
        data[i + 3] > 24 &&
        Math.max(data[i], data[i + 1], data[i + 2]) > 22
      ) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  if (x1 < 0) return null
  // a little room around it; a very thin piece keeps some width (a figure stays a figure)
  let w = (x1 - x0 + 1) * 1.08
  let hh = (y1 - y0 + 1) * 1.06
  w = Math.max(w, hh * 0.62)
  hh = Math.max(hh, w * 0.5)
  w = Math.min(w, b)
  hh = Math.min(hh, h)
  if (w * hh > b * h * 0.85) return null // fills the picture already
  const cx = Math.min(Math.max((x0 + x1) / 2, w / 2), b - w / 2)
  const cy = Math.min(Math.max((y0 + y1) / 2, hh / 2), h - hh / 2)
  const aus = document.createElement("canvas")
  aus.width = Math.round(w)
  aus.height = Math.round(hh)
  aus
    .getContext("2d")
    ?.drawImage(bild, cx - w / 2, cy - hh / 2, w, hh, 0, 0, w, hh)
  return aus.toDataURL("image/png")
}

function useZuschnitt(url: string | null): string | null {
  const [, neu] = useState(0)
  useEffect(() => {
    if (!url || zuschnitte.has(url)) return
    let aktiv = true
    const bild = new Image()
    bild.onload = () => {
      try {
        zuschnitte.set(url, zuschneiden(bild))
      } catch {
        zuschnitte.set(url, null)
      }
      if (aktiv) neu((n) => n + 1)
    }
    bild.onerror = () => zuschnitte.set(url, null)
    bild.src = url
    return () => {
      aktiv = false
    }
  }, [url])
  return url ? (zuschnitte.get(url) ?? url) : null
}

/** A picture cut to what is in it (see useZuschnitt) – for the pieces of a Blender model too. */
export function ZugeschnittenBild({
  src,
  className,
}: {
  src: string
  className?: string
}) {
  const bild = useZuschnitt(src)
  return <img src={bild ?? src} alt="" className={className} />
}

/* ---------- tiles ---------- */

/** A picture tile of the DAZ library – clothes, colours, hair; chosen: orange. In the list a
    hover shows „Auswählen“ above and an eye below that hides the piece (Hendrik 19.11.2026).
    Also the pieces of a Blender model (blender-modelle-teile.tsx). */
export function Kachel({
  eintrag,
  an,
  klein,
  gross,
  hinweis,
  gedimmt,
  laedt,
  altBild,
  offen,
  symbol,
  neu,
  wechsel,
  onClick,
  onAusblenden,
  onAusziehen,
  onHover,
  ecke,
}: {
  eintrag: { id: string; name: string; bild: string | null }
  an: boolean
  /** a colour or style in the strip above */
  klein?: boolean
  /** a small piece (jewellery, glasses): a bigger tile, so it can be seen */
  gross?: boolean
  /** a short note over the bottom of the picture („immer an“, „nur mit Jacke“) */
  hinweis?: string
  /** can not be worn now (its partner is off) */
  gedimmt?: boolean
  /** a style was just picked: a short bar, then the new picture fades in */
  laedt?: boolean
  /** while the bar runs: the old picture, fading out over the new one */
  altBild?: string | null
  /** its styles are in the strip: a thick white dashed line that runs round, a hover says „Schließen“ */
  offen?: boolean
  /** a picture of its own when there is none (the „Keine Haare“ sign) */
  symbol?: ReactNode
  /** just came back with „Alles aufdecken“: fades in */
  neu?: boolean
  /** a style change is running (the bar): the old style's orange fades out in the first half, the
      new one's in in the second, its white dashes fade away (Hendrik 19.11.2026) */
  wechsel?: boolean
  onClick: () => void
  onAusblenden?: () => void
  /** open: „Ausziehen“ beside the eye – takes the piece off */
  onAusziehen?: () => void
  /** the mouse over the tile (its picture) or gone (null) – for the big picture on the left */
  onHover?: (bild: string | null) => void
  /** something small in the top left corner of the picture (the layer of a piece worn) */
  ecke?: ReactNode
}) {
  const bild = useZuschnitt(eintrag.bild)
  const alt = useZuschnitt(altBild ?? null)
  // Hendrik 19.11.2026: orange says „chosen“ – no tick; the open piece and the style under the
  // mouse in the strip get the running white dashes
  const laufend = offen || klein
  // with a picture fading out: the old goes in the first half, the new comes in the second
  const wechselt = !!alt && alt !== bild
  return (
    <div
      className={cn(
        "group/kachel relative shrink-0",
        klein ? "w-28" : gross ? "w-44" : "w-32",
        gedimmt && "opacity-45",
        neu && "animate-in duration-500 zoom-in-95 fade-in"
      )}
      onPointerEnter={onHover ? () => onHover(eintrag.bild) : undefined}
      onPointerLeave={onHover ? () => onHover(null) : undefined}
    >
      <button
        type="button"
        aria-pressed={an}
        // the strip's styles: the orange is a block of its own that slides to the one picked
        data-marke={klein ? "" : undefined}
        onClick={onClick}
        title={eintrag.name}
        className={cn(
          "relative flex w-full min-w-0 flex-col overflow-hidden rounded-lg border text-left transition-colors",
          wechsel && !klein && "duration-[350ms] ease-in-out",
          wechsel && an && !klein && "delay-[350ms]",
          offen
            ? "border-transparent bg-black/20"
            : an && klein
              ? "border-transparent bg-transparent"
              : an
                ? "border-[#e87d0d] bg-[#e87d0d]/15"
                : klein
                  ? "border-white/10 bg-black/20 hover:border-transparent"
                  : "border-white/10 bg-black/20 hover:border-[#e87d0d]/60"
        )}
      >
        {bild ? (
          <img
            key={bild}
            src={bild}
            alt=""
            draggable={false}
            className="aspect-[4/5] w-full animate-in object-contain fill-mode-both fade-in"
            style={
              wechselt
                ? {
                    animationDuration: `${LADEN_MS / 2}ms`,
                    animationDelay: `${LADEN_MS / 2}ms`,
                  }
                : { animationDuration: `${LADEN_MS}ms` }
            }
          />
        ) : (
          <span className="flex aspect-[4/5] w-full items-center justify-center px-1 text-center text-[12px] text-q-text-secondary">
            {symbol ?? eintrag.name}
          </span>
        )}
        {alt && alt !== bild ? (
          <img
            key={`alt-${alt}`}
            src={alt}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-x-0 top-0 aspect-[4/5] w-full animate-out object-contain fill-mode-forwards fade-out"
            style={{ animationDuration: `${LADEN_MS / 2}ms` }}
          />
        ) : null}
        {hinweis ? (
          <span className="absolute inset-x-1.5 top-[calc(100%-3.6rem)] truncate rounded bg-black/70 px-1.5 py-0.5 text-center text-[10px] text-[#f0c090]">
            {hinweis}
          </span>
        ) : null}
        <span
          className={cn(
            "truncate px-1.5 py-1 text-[11px] leading-tight",
            an ? "text-foreground" : "text-q-text-secondary"
          )}
        >
          {eintrag.name}
        </span>
        {laedt ? (
          <span className="absolute inset-x-1.5 top-[calc(100%-2.25rem)] h-1 overflow-hidden rounded-full bg-white/10">
            <span
              className="block h-full w-full animate-in rounded-full bg-[#e87d0d] slide-in-from-left-full"
              style={{ animationDuration: `${LADEN_MS}ms` }}
            />
          </span>
        ) : null}
      </button>
      {onAusblenden ? (
        <>
          {/* over the picture: „Auswählen“ – open: „Schließen“ */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex aspect-[4/5] overflow-hidden rounded-t-lg opacity-0 transition-opacity group-hover/kachel:opacity-100">
            {offen ? (
              <span className="flex flex-1 items-center justify-center bg-red-500/30 text-[13px] font-semibold text-red-100">
                Schließen
              </span>
            ) : (
              <span className="flex flex-1 items-center justify-center bg-[#e87d0d]/25 text-[13px] font-semibold text-white">
                Auswählen
              </span>
            )}
          </div>
          {/* Hendrik 19.11.2026: a bar that slides up from the tile's bottom edge, flush with its
              round corners – left „Ausziehen“ (only when worn), right „Ausblenden“ */}
          <div className="pointer-events-none absolute inset-x-px bottom-px h-11 overflow-hidden rounded-b-[7px]">
            <div className="flex size-full translate-y-full bg-black/80 transition-transform duration-300 ease-out group-focus-within/kachel:translate-y-0 group-hover/kachel:translate-y-0">
              {an && onAusziehen ? (
                <button
                  type="button"
                  onClick={onAusziehen}
                  title="Ausziehen – die Figur trägt es nicht mehr"
                  aria-label="Ausziehen"
                  className="pointer-events-auto flex flex-1 items-center justify-center border-r border-white/15 text-red-200 transition-colors hover:bg-red-600 hover:text-black"
                >
                  <ShirtAus className="size-6" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={onAusblenden}
                title="Ausblenden – „Alles aufdecken“ holt es zurück"
                aria-label="Ausblenden"
                className="pointer-events-auto flex flex-1 items-center justify-center text-white transition-colors hover:bg-white/15"
              >
                <EyeOff className="size-6" />
              </button>
            </div>
          </div>
        </>
      ) : null}
      {ecke ? (
        <div className="absolute top-1 left-1 z-10 flex">{ecke}</div>
      ) : null}
      {laufend ? (
        <svg
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 size-full overflow-visible transition-opacity",
            wechsel ? "duration-[350ms]" : "duration-200",
            offen
              ? "opacity-100"
              : !an
                ? "opacity-0 group-hover/kachel:opacity-100"
                : "opacity-0"
          )}
        >
          <rect
            x="1.5"
            y="1.5"
            rx="8"
            style={{ width: "calc(100% - 3px)", height: "calc(100% - 3px)" }}
            fill="none"
            stroke="white"
            strokeWidth="3"
            strokeDasharray="9 4"
            className="gw-strichel"
          />
        </svg>
      ) : null}
    </div>
  )
}

/** how long the bar runs after a style was picked, and how long the fly-out takes */
export const LADEN_MS = 700
export const KLAPP_MS = 300

/** The strip above the list: click and hold drags it left and right, the wheel scrolls it –
    a drag never picks anything. */
export function Leiste({
  leer,
  children,
}: {
  leer: boolean
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const gezogen = useRef(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const rad = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return
      e.preventDefault()
      el.scrollLeft +=
        Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
    }
    el.addEventListener("wheel", rad, { passive: false })
    return () => el.removeEventListener("wheel", rad)
  }, [])
  const ziehen = (e: ReactPointerEvent) => {
    const el = box.current
    if (!el || e.button !== 0) return
    const start = e.clientX
    const links = el.scrollLeft
    gezogen.current = false
    const bewegt = (m: PointerEvent) => {
      if (Math.abs(m.clientX - start) > 4) gezogen.current = true
      if (gezogen.current) el.scrollLeft = links - (m.clientX - start)
    }
    const los = () => {
      window.removeEventListener("pointermove", bewegt)
      window.removeEventListener("pointerup", los)
    }
    window.addEventListener("pointermove", bewegt)
    window.addEventListener("pointerup", los)
  }
  return (
    <div
      ref={box}
      onPointerDown={ziehen}
      onClickCapture={(e) => {
        if (!gezogen.current) return
        e.stopPropagation()
        e.preventDefault()
        gezogen.current = false
      }}
      className={cn(
        "flex min-h-[11.5rem] [scrollbar-width:thin] items-start gap-1.5 overflow-x-auto rounded-xl border p-1.5 transition-colors duration-[350ms] ease-in-out select-none",
        leer
          ? "border-black/60 bg-white/[0.04]"
          : "cursor-grab border-[#e87d0d]/60 bg-[#e87d0d]/[0.06] active:cursor-grabbing"
      )}
    >
      {children}
    </div>
  )
}

/** „Ausziehen“: the shirt crossed out, like the eye of „Ausblenden“ (Hendrik 19.11.2026, Vorschlag B) */
function ShirtAus({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </svg>
  )
}

/** „Keine Haare“ as a sign: a head with hair, crossed out like a road sign (Hendrik 19.11.2026) */
function KeineHaareSchild() {
  // Hendrik 19.11.2026 (K5): a comb with a handle and loose curls, crossed out in red – in the
  // line style of „Ausziehen“ and „Ausblenden“
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-20 text-[#cfcfcf]"
      aria-label="Keine Haare"
    >
      <g transform="rotate(-42 12 11)">
        <path d="M2.5 9.2h7.2v2.4H2.5a1.2 1.2 0 0 1 0-2.4Z" />
        <path d="M9.7 8.4h10.6a1 1 0 0 1 1 1v1.4H9.7Z" />
        <path d="M11 10.8v3.6M13.1 10.8v3.6M15.2 10.8v3.6M17.3 10.8v3.6M19.4 10.8v3.6" />
      </g>
      <g opacity="0.65">
        <path d="M14.2 14.6c2.6-.4 3.6 1.6 2.6 3.1-1 1.6-3.2 1.2-3.4-.4" />
        <path d="M17.6 18.6c1.6.2 2.2 1.6 1.4 2.6" />
        <path d="M11.8 17.4c-1.4 1.2-1 3 .6 3.6" />
      </g>
      <line x1="3" y1="3" x2="21" y2="21" stroke="#e5383b" strokeWidth="2" />
    </svg>
  )
}

/** „Alles aufdecken“: a big light grey eye, the count in its middle (also the Professorin's pieces) */
export function AufdeckenAuge({ zahl }: { zahl: number }) {
  // the eye of „Ausblenden“ (lucide) without its slash – the count in the pupil (Hendrik 19.11.2026)
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="w-24 transition-transform duration-300 group-hover/auge:scale-105"
      aria-hidden
    >
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="4.4" />
      <text
        x="12"
        y="12.2"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={zahl > 99 ? 3.2 : 4.4}
        fontWeight="800"
        fill="currentColor"
        stroke="none"
      >
        {zahl}
      </text>
    </svg>
  )
}

/** pieces hidden from the list – per browser, one list for the whole library */
const VERSTECKT_KEY = "ki.daz-ausgeblendet"
const OHNE_HAARE = "ohne-haare"

function versteckteLesen(): string[] {
  try {
    const roh = window.localStorage.getItem(VERSTECKT_KEY)
    const liste: unknown = roh ? JSON.parse(roh) : []
    return Array.isArray(liste)
      ? liste.filter((x): x is string => typeof x === "string")
      : []
  } catch {
    return []
  }
}

// big like „STANDARD-POSE“, a little smaller – level with the person's name over the picture
// (Hendrik 19.11.2026)
const titel =
  "flex h-8 items-center text-[22px] leading-none font-black tracking-wide text-[#e87d0d] uppercase"

/**
 * Dressing a DAZ figure for a Vorlage – the Goldener Workflow's library (clothes with their
 * colours, hair with its colour). Building the figure stays the Goldener Workflow's
 * (art "vorlage" in app/api/goldener-workflow).
 *
 * Hendrik 19.11.2026: one list of everything (clothes, „Keine Haare“, hair); clicking a piece
 * shows its colours and styles in the strip above – the list itself never shifts. What he does
 * not like he hides with the eye; „Alles aufdecken“ brings it all back.
 */
/** The layer of a piece worn (Hendrik 21.11.2026): a small mark in the corner of its tile with
    the number; over it the five layers open to pick another one. Orange: changed by hand. */
function SchichtMarke({
  wert,
  vorschlag,
  onChange,
}: {
  wert: number
  vorschlag: number
  onChange: (schicht: number) => void
}) {
  const geaendert = wert !== vorschlag
  return (
    <div
      className={cn(
        "group/schicht flex items-center gap-0.5 rounded-md border bg-black/75 p-0.5 shadow",
        geaendert ? "border-[#e87d0d]" : "border-white/20"
      )}
    >
      <Layers
        aria-hidden
        className={cn(
          "mx-0.5 size-3.5",
          geaendert ? "text-[#f0a050]" : "text-white/70"
        )}
      />
      {GW_SCHICHTEN.map((name, n) => (
        <button
          key={n}
          type="button"
          aria-pressed={n === wert}
          onClick={() => onChange(n)}
          title={`Schicht ${n}: ${name}${n === vorschlag ? " (Vorschlag)" : ""} – eine höhere Schicht liegt weiter außen`}
          className={cn(
            "h-5 min-w-5 items-center justify-center rounded px-1 text-[11px] leading-none font-bold tabular-nums transition-colors",
            n === wert
              ? "flex bg-[#e87d0d] text-black"
              : "hidden text-white/75 group-hover/schicht:flex hover:bg-white/15",
            n === vorschlag && n !== wert && "underline underline-offset-2"
          )}
        >
          {n}
        </button>
      ))}
    </div>
  )
}

/** „Abstand“ of the layers for the whole figure, 0–5 mm (Hendrik 21.11.2026). */
function AbstandRegler({
  wert,
  onChange,
}: {
  wert: number | undefined
  onChange: (abstand: number | undefined) => void
}) {
  const v = wert ?? GW_ABSTAND_STANDARD
  const setzen = (zahl: number) =>
    onChange(zahl === GW_ABSTAND_STANDARD ? undefined : zahl)
  return (
    <label
      className="flex max-w-[34rem] items-center gap-2 text-[12px] text-q-text-secondary"
      title="Wie weit jede Kleidungsschicht von der Haut und von der Schicht darunter absteht. Mehr Abstand: weniger Durchstechen, die Kleidung sitzt etwas lockerer. Eine andere Wahl baut die Figur neu."
    >
      <Layers aria-hidden className="size-4 shrink-0 text-white/60" />
      <span className="shrink-0">Abstand der Schichten</span>
      <input
        type="range"
        min={0}
        max={5}
        step={0.5}
        value={v}
        onChange={(e) => setzen(Number(e.target.value))}
        onDoubleClick={() => setzen(GW_ABSTAND_STANDARD)}
        className="min-w-0 flex-1 accent-[#e87d0d]"
      />
      <span className="w-14 shrink-0 text-right text-[#f0a050] tabular-nums">
        {v.toLocaleString("de-DE", { minimumFractionDigits: 1 })} mm
      </span>
      {wert !== undefined ? (
        <button
          type="button"
          onClick={() => setzen(GW_ABSTAND_STANDARD)}
          className="shrink-0 rounded-md border border-white/10 px-1.5 py-0.5 text-[11px] hover:text-foreground"
        >
          Standard
        </button>
      ) : null}
    </label>
  )
}

export function DazAnziehen({
  bib,
  wert,
  onChange,
  onHover,
  vorTitel,
}: {
  bib: GwBibliothek
  wert: VorlageDaz
  onChange: (wert: VorlageDaz) => void
  /** the picture under the mouse (a piece or a style), null when it leaves – shown big on the left */
  onHover?: (bild: string | null) => void
  /** in front of the title, in the same line (the HD switch, Hendrik 20.11.2026) */
  vorTitel?: ReactNode
}) {
  const setze = (patch: Partial<VorlageDaz>) => onChange({ ...wert, ...patch })
  // FSK-18-Schutz fixed (kiste, the Professor's copy): the figure stays always dressed
  const fest = useFsk18Fest()
  /** only a layer that differs from the suggestion is kept (the figure stays the same file) */
  const schichtSetzen = (id: string, n: number, vorschlag: number) => {
    const neu = { ...wert.schichten, [id]: n }
    if (n === vorschlag) delete neu[id]
    setze({ schichten: Object.keys(neu).length ? neu : undefined })
  }
  const stuecke = bib.kleidung.filter((k) => !istSet(k, bib.kleidung))
  /** hair made of surfaces brings colours of its own; strand hair (dForce) takes the studio's */
  const haarEigen = (h: GwEintrag) =>
    h.id.includes("dForce")
      ? []
      : (h.varianten ?? []).filter((v) => v.art === "farbe")

  const [versteckt, setVersteckt] = useState<string[]>(() =>
    typeof window === "undefined" ? [] : versteckteLesen()
  )
  const verstecke = (liste: string[]) => {
    setVersteckt(liste)
    try {
      window.localStorage.setItem(VERSTECKT_KEY, JSON.stringify(liste))
    } catch {
      // private window: hidden only until the page closes
    }
  }

  // „Alles aufdecken“: the pieces that come back fade in
  const [neu, setNeu] = useState<string[]>([])
  useEffect(() => {
    if (!neu.length) return
    const t = window.setTimeout(() => setNeu([]), 600)
    return () => clearTimeout(t)
  }, [neu])

  // the piece whose styles are in the strip, the one showing its bar, the picture it keeps
  const [offen, setOffen] = useState<string | null>(null)
  const [laedt, setLaedt] = useState<{
    id: string
    bild: string | null
    schritt: "balken" | "zu"
  } | null>(null)
  // Hendrik 19.11.2026: the orange slides to the style picked, the whole strip fades out in the
  // first half (with the old picture below) and is gone at half time – the new picture fades in
  // during the second half
  useEffect(() => {
    if (!laedt) return
    const leeren =
      laedt.schritt === "balken"
        ? window.setTimeout(() => setOffen(null), LADEN_MS / 2)
        : 0
    const t = window.setTimeout(
      () => {
        if (laedt.schritt === "balken") setLaedt({ ...laedt, schritt: "zu" })
        else setLaedt(null)
      },
      laedt.schritt === "balken" ? LADEN_MS : KLAPP_MS
    )
    return () => {
      clearTimeout(leeren)
      clearTimeout(t)
    }
  }, [laedt])
  const blendetAus = laedt?.schritt === "balken"

  // the orange block behind the picked style(s) of the strip – one per part, it slides when another
  // one is picked
  const streifen = useRef<HTMLDivElement>(null)
  const [marken, setMarken] = useState<{
    fuer: string | null
    liste: { x: number; y: number; w: number; h: number }[]
  }>({ fuer: null, liste: [] })
  // every render: which style is pressed changes with the choice – set only when it moved
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = streifen.current
    const box = el?.getBoundingClientRect()
    const liste =
      el && box
        ? [
            ...el.querySelectorAll<HTMLElement>(
              '[data-marke][aria-pressed="true"]'
            ),
          ].map((b) => {
            const r = b.getBoundingClientRect()
            return {
              x: r.left - box.left,
              y: r.top - box.top,
              w: r.width,
              h: r.height,
            }
          })
        : []
    if (
      marken.fuer !== offen ||
      JSON.stringify(liste) !== JSON.stringify(marken.liste)
    )
      setMarken({ fuer: offen, liste })
  })

  /** the picture of a piece in the style it is worn in (the first part's style) */
  const bildVon = (k: GwEintrag) => {
    const liste = k.varianten ?? []
    const teil = liste[0]?.teil ?? ""
    const gewaehlt =
      wert.kleidungFarbe[k.id]?.[teil] ??
      liste.find((f) => (f.teil ?? "") === teil && f.standard)?.id
    return liste.find((f) => f.id === gewaehlt)?.bild ?? k.bild
  }
  const haarBild = (h: GwEintrag) =>
    (wert.haar[0] === h.id
      ? haarEigen(h).find((v) => v.id === wert.haarVariante)?.bild
      : null) ?? h.bild

  // on: worn, its styles in the strip (the last picked one still marked) – off: the tick goes
  const umschalten = (k: GwEintrag) => {
    if (laedt) return
    // open: „Schließen“ – only the strip closes
    if (offen === k.id) {
      setOffen(null)
      return
    }
    const an = wert.kleidung.includes(k.id)
    // worn already (e.g. back from another figure): a click opens its colours – taking it off is
    // „Ausziehen“ on the open piece (Hendrik 19.11.2026); without colours a click takes it off
    if (an && k.varianten?.length) {
      setOffen(k.id)
      return
    }
    setze({
      kleidung: an
        ? wert.kleidung.filter((x) => x !== k.id)
        : [...wert.kleidung, k.id],
    })
    setOffen(!an && k.varianten?.length ? k.id : null)
  }
  /** the open piece (or hair) taken off – its strip closes */
  const ausziehen = (id: string) => {
    if (laedt) return
    if (wert.kleidung.includes(id))
      setze({ kleidung: wert.kleidung.filter((x) => x !== id) })
    if (wert.haar[0] === id) setze({ haar: [], haarVariante: null })
    setOffen(null)
  }
  const haarWaehlen = (h: GwEintrag | null) => {
    if (laedt) return
    if (h && offen === h.id) {
      setOffen(null)
      return
    }
    if (!h) {
      setze({ haar: [], haarVariante: null })
      setOffen(null)
      return
    }
    // worn already: a click opens its colours („Ausziehen“ takes it off)
    if (wert.haar[0] === h.id) {
      setOffen(h.id)
      return
    }
    setze({ haar: [h.id], haarVariante: null })
    setOffen(h.id)
  }

  /** a style picked: the same one only closes; another one – bar, strip empties, new picture */
  const gewaehlt = (
    id: string,
    bild: string | null,
    gleich: boolean,
    aendern: () => void
  ) => {
    if (laedt) return
    if (gleich) {
      setOffen(null)
      return
    }
    setLaedt({ id, bild, schritt: "balken" })
    aendern()
  }

  const ausblenden = (id: string) => {
    if (laedt) return
    if (wert.kleidung.includes(id))
      setze({ kleidung: wert.kleidung.filter((x) => x !== id) })
    if (wert.haar[0] === id) setze({ haar: [], haarVariante: null })
    if (offen === id) setOffen(null)
    verstecke([...versteckt, id])
  }

  /** the colours of a chosen piece, part by part ("" = the piece) */
  const farben = (stueck: GwEintrag) => {
    const liste = stueck.varianten ?? []
    const teile = [...new Set(liste.map((f) => f.teil ?? ""))]
    return teile.map((teil) => {
      const eigene = liste.filter((f) => (f.teil ?? "") === teil)
      const an =
        wert.kleidungFarbe[stueck.id]?.[teil] ??
        eigene.find((f) => f.standard)?.id
      const waehle = (f: GwVariante | null) =>
        setze({
          kleidungFarbe: {
            ...wert.kleidungFarbe,
            [stueck.id]: f
              ? { ...wert.kleidungFarbe[stueck.id], [teil]: f.id }
              : Object.fromEntries(
                  Object.entries(wert.kleidungFarbe[stueck.id] ?? {}).filter(
                    ([t]) => t !== teil
                  )
                ),
          },
        })
      const vorher = bildVon(stueck)
      return (
        <div key={teil} className="contents">
          {teil ? (
            <span className="flex aspect-[4/5] w-12 shrink-0 items-center justify-center text-center text-[11px] text-q-text-tertiary">
              {teil === "Coat" ? "Jacke" : teil}
            </span>
          ) : null}
          {eigene.some((f) => f.standard) ? null : (
            <Kachel
              onHover={onHover}
              klein
              wechsel={!!laedt}
              eintrag={{ id: "", name: "wie geliefert", bild: stueck.bild }}
              an={!an}
              onClick={() =>
                gewaehlt(stueck.id, vorher, !an, () => waehle(null))
              }
            />
          )}
          {eigene.map((f) => (
            <Kachel
              onHover={onHover}
              key={f.id}
              klein
              wechsel={!!laedt}
              eintrag={f}
              an={f.id === an}
              onClick={() =>
                gewaehlt(stueck.id, vorher, f.id === an, () => waehle(f))
              }
            />
          ))}
        </div>
      )
    })
  }

  /** what the strip shows for the open piece or hair */
  const leiste = () => {
    const stueck = stuecke.find((k) => k.id === offen)
    if (stueck) return farben(stueck)
    const h = bib.haare.find((x) => x.id === offen)
    if (!h) return null
    const eigen = haarEigen(h)
    const vorher = haarBild(h)
    if (eigen.length)
      return (
        <>
          <Kachel
            onHover={onHover}
            klein
            wechsel={!!laedt}
            eintrag={{ id: "", name: "wie geliefert", bild: h.bild }}
            an={!wert.haarVariante}
            onClick={() =>
              gewaehlt(h.id, vorher, !wert.haarVariante, () =>
                setze({ haarVariante: null })
              )
            }
          />
          {eigen.map((v) => (
            <Kachel
              onHover={onHover}
              key={v.id}
              klein
              wechsel={!!laedt}
              eintrag={v}
              an={wert.haarVariante === v.id}
              onClick={() =>
                gewaehlt(h.id, vorher, wert.haarVariante === v.id, () =>
                  setze({ haarVariante: v.id })
                )
              }
            />
          ))}
        </>
      )
    return (
      <div className="flex flex-wrap items-center gap-1.5 self-center px-2">
        <span className="text-[12px] text-q-text-secondary">Haarfarbe</span>
        {GW_HAARFARBEN.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={wert.haarfarbe === f}
            onClick={() =>
              gewaehlt(h.id, vorher, wert.haarfarbe === f, () =>
                setze({ haarfarbe: f })
              )
            }
            className={cn(
              "rounded-md border px-3 py-1.5 text-[12px]",
              wert.haarfarbe === f
                ? "border-[#e87d0d] bg-[#e87d0d]/15 text-foreground"
                : "border-white/10 text-q-text-secondary hover:text-foreground"
            )}
          >
            {f}
          </button>
        ))}
      </div>
    )
  }
  const inLeiste = leiste()
  const offenName =
    stuecke.find((k) => k.id === offen)?.name ??
    bib.haare.find((h) => h.id === offen)?.name

  const sichtbar = (id: string) => !versteckt.includes(id)
  const zahlVersteckt = versteckt.filter(
    (id) =>
      id === OHNE_HAARE ||
      stuecke.some((k) => k.id === id) ||
      bib.haare.some((h) => h.id === id)
  ).length

  return (
    <div className="flex flex-col gap-2">
      {/* the open piece's name, big – otherwise the section's title */}
      <div className="flex h-8 min-w-0 items-center gap-2.5">
        {vorTitel}
        {offenName ? (
          <span
            key={offenName}
            className="flex h-8 min-w-0 animate-in items-center truncate text-[22px] leading-none font-black text-[#f0a050] transition-opacity ease-in-out fade-in"
            style={{
              opacity: blendetAus ? 0 : 1,
              transitionDuration: `${LADEN_MS / 2}ms`,
            }}
          >
            {offenName}
          </span>
        ) : (
          <span
            className={cn(titel, "animate-in fade-in")}
            style={{ animationDuration: `${LADEN_MS / 2}ms` }}
          >
            Kleidung und Haare
          </span>
        )}
      </div>

      {/* the strip: styles of the piece just clicked */}
      <Leiste leer={!inLeiste || blendetAus}>
        {inLeiste ? (
          <div
            key={offen ?? ""}
            ref={streifen}
            className="relative flex animate-in items-start gap-1.5 transition-opacity ease-in-out fade-in slide-in-from-left-4"
            style={{
              animationDuration: "300ms",
              opacity: blendetAus ? 0 : 1,
              transitionDuration: `${LADEN_MS / 2}ms`,
            }}
          >
            {marken.fuer === offen
              ? marken.liste.map((m, i) => (
                  <span
                    key={i}
                    aria-hidden
                    className="pointer-events-none absolute rounded-lg border border-[#e87d0d] bg-[#e87d0d]/15 transition-all duration-200 ease-out"
                    style={{ left: m.x, top: m.y, width: m.w, height: m.h }}
                  />
                ))
              : null}
            {inLeiste}
          </div>
        ) : (
          <span
            title="Ein Teil anklicken – hier erscheinen seine Farben und Stile"
            className="flex min-h-[10.5rem] w-full animate-in items-center justify-center gap-6 text-white/20 fade-in"
            style={{ animationDuration: `${LADEN_MS / 2}ms` }}
          >
            <Shirt className="size-10" strokeWidth={1.5} />
            <Footprints className="size-10" strokeWidth={1.5} />
            <Glasses className="size-10" strokeWidth={1.5} />
          </span>
        )}
      </Leiste>

      {dazBedeckung(wert.kleidung).length ? (
        fest ? (
          <p className="rounded-lg border border-[#e87d0d]/40 bg-[#e87d0d]/10 px-2.5 py-1.5 text-[11px] leading-snug text-[#f0c090]">
            Noch nötig: Kleidung für {dazBedeckung(wert.kleidung).join(" und ")}{" "}
            – die Figur ist im Studio immer angezogen (Unterwäsche, Schuhe und
            Handschuhe zählen nicht).
          </p>
        ) : (
          <p className="flex items-center gap-2 rounded-lg border border-[#d7262e]/50 bg-[#d7262e]/10 px-2.5 py-1.5 text-[11px] leading-snug text-[#ffb0b0]">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-[5px] border-2 border-white bg-[#d7262e] text-[11px] font-black text-white">
              18
            </span>
            Ohne Kleidung für {dazBedeckung(wert.kleidung).join(" und ")}: Die
            Bilder dieser Figur sind abgedeckt, solange der FSK-18-Schutz an
            ist.
          </p>
        )
      ) : null}

      {/* one list of everything */}
      <div className="flex flex-wrap items-start gap-2">
        {stuecke
          .filter((k) => sichtbar(k.id))
          .map((k) => {
            const an = wert.kleidung.includes(k.id)
            const halten = laedt?.id === k.id
            const vorschlag = k.schicht ?? 2
            return (
              <Kachel
                onHover={onHover}
                key={k.id}
                ecke={
                  an ? (
                    <SchichtMarke
                      wert={wert.schichten?.[k.id] ?? vorschlag}
                      vorschlag={vorschlag}
                      onChange={(n) => schichtSetzen(k.id, n, vorschlag)}
                    />
                  ) : null
                }
                eintrag={{ ...k, bild: an ? bildVon(k) : k.bild }}
                an={an}
                offen={offen === k.id}
                laedt={halten && laedt.schritt === "balken"}
                altBild={
                  halten && laedt.schritt === "balken" ? laedt.bild : null
                }
                neu={neu.includes(k.id)}
                onClick={() => umschalten(k)}
                onAusziehen={() => ausziehen(k.id)}
                onAusblenden={() => ausblenden(k.id)}
              />
            )
          })}
        {sichtbar(OHNE_HAARE) ? (
          <Kachel
            onHover={onHover}
            eintrag={{ id: OHNE_HAARE, name: "Keine Haare", bild: null }}
            symbol={<KeineHaareSchild />}
            neu={neu.includes(OHNE_HAARE)}
            an={!wert.haar.length}
            onClick={() => haarWaehlen(null)}
            onAusblenden={() => ausblenden(OHNE_HAARE)}
          />
        ) : null}
        {bib.haare
          .filter((h) => sichtbar(h.id))
          .map((h) => {
            const halten = laedt?.id === h.id
            return (
              <Kachel
                onHover={onHover}
                key={h.id}
                eintrag={{ ...h, bild: haarBild(h) }}
                an={wert.haar[0] === h.id}
                offen={offen === h.id}
                laedt={halten && laedt.schritt === "balken"}
                altBild={
                  halten && laedt.schritt === "balken" ? laedt.bild : null
                }
                neu={neu.includes(h.id)}
                onClick={() => haarWaehlen(h)}
                onAusziehen={() => ausziehen(h.id)}
                onAusblenden={() => ausblenden(h.id)}
              />
            )
          })}
        {zahlVersteckt ? (
          // Hendrik 19.11.2026: a dark grey tile like the others – a big light grey eye with the
          // count in its middle, „Alles aufdecken“ below
          <button
            type="button"
            onClick={() => {
              setNeu(versteckt)
              verstecke([])
            }}
            title="Alle ausgeblendeten Teile wieder zeigen"
            className="group/auge flex w-32 shrink-0 animate-in flex-col overflow-hidden rounded-lg border border-dashed border-white/25 bg-white/[0.02] text-left text-[#bdbdbd] transition-all duration-300 fade-in hover:border-white/45 hover:bg-white/[0.06] hover:text-[#e6e6e6]"
          >
            <span className="flex aspect-[4/5] w-full items-center justify-center">
              <AufdeckenAuge zahl={zahlVersteckt} />
            </span>
            <span className="truncate px-1.5 py-1 text-[11px] leading-tight">
              Alles aufdecken
            </span>
          </button>
        ) : null}
      </div>
      {wert.kleidung.length ? (
        <AbstandRegler
          wert={wert.abstand}
          onChange={(abstand) => setze({ abstand })}
        />
      ) : null}
    </div>
  )
}

/** „Aussehen“ (Hendrik 20.11.2026): eyes, nail polish, eyebrows, lips, make-up, eyeliner, head and
    body – its own section under the clothes, with the Gesichts-Vorschau beside it. */
export function DazAussehen({
  wert,
  onChange,
}: {
  wert: VorlageDaz
  onChange: (wert: VorlageDaz) => void
}) {
  const setze = (patch: Partial<VorlageDaz>) => onChange({ ...wert, ...patch })
  return (
    <div className="flex flex-col gap-2">
      <AugenNaegel wert={wert} setze={setze} />
      <Aussehen wert={wert} setze={setze} />
    </div>
  )
}
