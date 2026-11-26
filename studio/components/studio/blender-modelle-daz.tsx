"use client"

/* eslint-disable @next/next/no-img-element -- local previews bypass the image proxy */

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react"
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Footprints,
  Glasses,
  Layers,
  Palette,
  ScanFace,
  Shirt,
  SlidersHorizontal,
  X,
} from "lucide-react"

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
import { BalkenRegler, Regler } from "./blender-modelle-stoff"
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
  // material zones (Schriftzug, Stitches …) are choices of the piece itself, not parts of a set
  const teile = new Set(
    (e.varianten ?? []).filter((v) => !v.zone).map((v) => v.teil).filter(Boolean)
  )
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

/* ---------- eyes ---------- */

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

/** Nail polish to pick from while aussehen.json brings none – any other colour through the colour field. */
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

/** Eyeliner colours of their own (Hendrik 22.11.2026, Punkt 18): the black eyeliner's mask in this colour
    (blender/daz/daz_gemeinsam.py schminke_schichten) – any other colour through the colour field. */
const LIDSTRICH_FARBEN: [string, string][] = [
  ["Braun", "#4a2c1d"],
  ["Grau", "#55524f"],
  ["Violett", "#4b2a6b"],
  ["Bordeaux", "#5a1020"],
  ["Petrol", "#0f4c55"],
  ["Gold", "#b08a3a"],
  ["Weiß", "#f2efe8"],
]

const prozentVorzeichen = (v: number) =>
  `${v > 0 ? "+" : ""}${Math.round(v * 100)} %`

/** A picture tile of the looks (K1 Punkt 7, K4 Punkt 17–19): the name below – `quadrat`: the picture 1:1 (the
    eyes), otherwise the clothes' format; `klein`: in the strip above. Without a picture `leer` fills it (a colour,
    a word); `unter` is a second, grey line (what is chosen in an area).
    Punkt 7 (Runde 2, 22.11.2026): the same handling as the clothes – `offen` (an area whose options are in the
    strip): the running white dashes, a hover says „Schließen“; an area not open says „Auswählen“ (`bereich`);
    the options in the strip get the dashes under the mouse. */
function AussehenKachel({
  an,
  offen,
  bereich,
  name,
  titel,
  bild,
  quadrat,
  klein,
  leer,
  unter,
  onClick,
  onAblegen,
}: {
  an: boolean
  offen?: boolean
  bereich?: boolean
  name: string
  titel?: string
  bild?: string | null
  quadrat?: boolean
  klein?: boolean
  leer?: ReactNode
  unter?: string
  onClick: () => void
  /** Runde 3 Punkt 1 (22.11.2026): a chosen area – under the mouse a bar slides up from the tile's
      bottom edge, over its whole width, „Ablegen“ in the middle: takes the choice off (no menu) */
  onAblegen?: () => void
}) {
  const laufend = offen || klein
  return (
    <div
      className={cn("group/kachel relative shrink-0", klein ? "w-28" : "w-32")}
    >
      <button
        type="button"
        title={titel ?? name}
        aria-pressed={an}
        aria-expanded={bereich ? !!offen : undefined}
        onClick={onClick}
        className={cn(
          "flex w-full flex-col overflow-hidden rounded-lg border text-left transition-colors",
          offen
            ? "border-transparent bg-black/20"
            : an
              ? "border-[#e87d0d] bg-[#e87d0d]/15"
              : klein
                ? "border-white/10 bg-black/20 hover:border-transparent"
                : "border-white/10 bg-black/20 hover:border-[#e87d0d]/60"
        )}
      >
        <span
          className={cn(
            "flex w-full items-center justify-center overflow-hidden bg-black/40",
            quadrat ? "aspect-square" : "aspect-[4/5]"
          )}
        >
          {bild ? (
            <img
              src={bild}
              alt=""
              draggable={false}
              className="size-full object-cover"
            />
          ) : (
            (leer ?? (
              <span className="px-2 text-center text-[12px] text-q-text-secondary">
                {name}
              </span>
            ))
          )}
        </span>
        <span
          className={cn(
            "truncate px-1.5 pt-1 text-[11px] leading-tight",
            !unter && "pb-1",
            an || offen ? "text-foreground" : "text-q-text-secondary"
          )}
        >
          {name}
        </span>
        {unter ? (
          <span
            className={cn(
              "truncate px-1.5 pb-1 text-[10px] leading-tight",
              an ? "text-[#f0c090]" : "text-q-text-tertiary"
            )}
          >
            {unter}
          </span>
        ) : null}
      </button>
      {bereich ? (
        // over the picture: „Auswählen“ – open: „Schließen“ (like the clothes)
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 flex overflow-hidden rounded-t-lg opacity-0 transition-opacity group-hover/kachel:opacity-100",
            quadrat ? "aspect-square" : "aspect-[4/5]"
          )}
        >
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
      ) : null}
      {an && onAblegen ? (
        // like „Ausziehen“ of the clothes: a dark bar from the bottom edge, red under the mouse
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-9 overflow-hidden rounded-b-lg">
          <button
            type="button"
            onClick={onAblegen}
            title={`${name} ablegen – die Auswahl entfernen`}
            className="pointer-events-auto flex size-full translate-y-full items-center justify-center gap-1.5 border-t border-white/10 bg-[#161616] text-[13px] font-semibold text-red-200 transition-[transform,background-color,color] duration-300 ease-out group-focus-within/kachel:translate-y-0 group-hover/kachel:translate-y-0 hover:bg-red-600 hover:text-black"
          >
            <X className="size-4" strokeWidth={2.5} />
            Ablegen
          </button>
        </div>
      ) : null}
      {laufend ? (
        <svg
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 size-full overflow-visible transition-opacity duration-200",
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

/** A nail polish without a picture: its colour with a little gloss. */
function LackFeld({ farbe }: { farbe: string }) {
  return (
    <span
      className="size-full"
      style={{
        background: `radial-gradient(ellipse at 35% 25%, rgba(255,255,255,0.55) 0 10%, transparent 38%), ${farbe}`,
      }}
    />
  )
}

/** An eyeliner without a picture: a swung line in its colour over skin. */
function StrichFeld({ farbe }: { farbe: string }) {
  return (
    <svg viewBox="0 0 40 50" className="size-full" aria-hidden>
      <rect width="40" height="50" fill="#d8b59e" />
      <path
        d="M5 29 C 13 21, 25 20, 33 24 L 37 20"
        fill="none"
        stroke={farbe}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M7 30 C 15 35, 25 35, 32 27"
        fill="none"
        stroke="#9b7563"
        strokeWidth="1"
      />
    </svg>
  )
}

/** „Eigene Farbe“: the colour field as a tile (nail polish, eyeliner). */
function EigeneFarbeKachel({
  an,
  farbe,
  feld,
  onFarbe,
}: {
  an: boolean
  farbe: string
  feld: (farbe: string) => ReactNode
  onFarbe: (farbe: string) => void
}) {
  return (
    <label
      title="Eigene Farbe"
      className={cn(
        "flex w-28 shrink-0 cursor-pointer flex-col overflow-hidden rounded-lg border transition-colors",
        an
          ? "border-[#e87d0d] bg-[#e87d0d]/15"
          : "border-white/10 bg-black/20 hover:border-[#e87d0d]/60"
      )}
    >
      <span className="relative flex aspect-[4/5] w-full items-center justify-center overflow-hidden">
        {an ? (
          feld(farbe)
        ) : (
          <span className="size-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] opacity-80" />
        )}
        <input
          type="color"
          value={farbe}
          onChange={(e) => onFarbe(e.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </span>
      <span
        className={cn(
          "truncate px-1.5 py-1 text-[11px] leading-tight",
          an ? "text-foreground" : "text-q-text-secondary"
        )}
      >
        Eigene Farbe
      </span>
    </label>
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
  /** lips with a gloss on top (Amelia) – the patch gets a little highlight */
  glanz?: boolean
  /** a fine slider: where it belongs – lippen, naegel, haut (K4) */
  bereich?: string
}
type AussehenListe = Partial<
  Record<
    | "brauen"
    | "brauenform"
    | "lippen"
    | "makeup"
    | "grundierung"
    | "rouge"
    | "lidschatten"
    | "lidstrich"
    | "naegel"
    | "feinregler"
    | "kopf"
    | "koerper",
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

/** The fine sliders of one place (aussehen.json „feinregler“: lips, nails, skin) – Kleiderschrank K4. */
function useFeinregler(
  wert: VorlageDaz,
  setze: (patch: Partial<VorlageDaz>) => void
) {
  const liste = useAussehen((s) => s.liste.feinregler)
  useEffect(aussehenLaden, [])
  const von = (bereich: string) =>
    (liste ?? []).filter((e) => e.bereich === bereich)
  const setzen = (id: string, v: number) => {
    const neu = { ...wert.feinregler, [id]: v }
    if (!v) delete neu[id]
    setze({ feinregler: Object.keys(neu).length ? neu : undefined })
  }
  return {
    da: (bereich: string) => von(bereich).length > 0,
    angepasst: (bereich: string) =>
      von(bereich).some((e) => !!wert.feinregler?.[e.id]),
    regler: (bereich: string) =>
      von(bereich).map((e) => (
        <Regler
          key={e.id}
          name={e.name}
          wert={wert.feinregler?.[e.id] ?? 0}
          min={e.min ?? -1}
          max={e.max ?? 1}
          schritt={0.05}
          anzeige={prozentVorzeichen}
          onChange={(v) => setzen(e.id, v)}
        />
      )),
  }
}

/** the sliders of an area, in the strip beside its tiles */
function ReglerFeld({
  breit,
  children,
}: {
  breit?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col justify-center gap-1.5 self-stretch rounded-lg border border-white/8 bg-black/30 px-2.5 py-2",
        breit ? "w-[26rem]" : "w-72"
      )}
    >
      {children}
    </div>
  )
}

/** the looks that are one choice of a list (an id, a colour) */
type AussehenFeld =
  | "augen"
  | "naegel"
  | "brauen"
  | "brauenform"
  | "lippen"
  | "lidstrich"
  | "lidschatten"
  | "rouge"
  | "grundierung"
  | "makeup"

/** the Genesis 9 base figure (daz_bibliothek.py „Genesis 9 (Grundfigur)“) */
const GRUNDFIGUR = "People/Genesis 9/Genesis 9.duf"
/** the areas that lie on the head material as make-up layers (daz_gemeinsam.schminke_setzen) */
const SCHMINK_BEREICHE = new Set([
  "lippen",
  "lidstrich",
  "lidschatten",
  "rouge",
  "grundierung",
  "makeup",
])

/** One area of the looks (Punkt 17): its tile in the list and what the strip shows once it is clicked. */
type Bereich = {
  id: string
  name: string
  /** the tile's picture: the chosen option's, else the area's standard picture */
  bild?: string | null
  feld?: ReactNode
  quadrat?: boolean
  /** what is chosen („wie Figur“, „ohne“ or the option's name) */
  wahl: string
  /** something is chosen in it (not „wie Figur“/„ohne“) – the tile is orange like a piece worn */
  gesetzt: boolean
  inhalt: ReactNode
  /** its strip content fills the strip's width (the „Kopf wie …“ sliders grow and shrink with it) */
  fuellt?: boolean
  /** takes the choice off again (Runde 3 Punkt 1: „Ablegen“ on the chosen tile) */
  ablegen: () => void
}

/**
 * „Aussehen“ like „Kleidung und Haare“ (Hendrik 22.11.2026, Punkt 17/18): one list of the areas – eyes, nails,
 * eyebrows (form and colour), lips, eyeliner, eyeshadow, blush, foundation, skin, head, shoulders – no layers.
 * A click on an area folds out its options in the strip above (the same strip as the clothes); the sliders of an
 * area (gloss, fullness …) sit in the strip beside its options. The complete make-up sets are gone: eyeshadow,
 * blush and foundation are chosen one by one (an older Vorlage still wearing a set shows it as „Make-up-Set (alt)“
 * to take it off). Everything is baked into the figure when it is built.
 *
 * Punkt 19: every figure of the library uses the same Genesis 9 UV („Base Multi UDIM“) and the make-up layers are
 * masks on that UV – every option fits every figure, so none is limited to one person.
 */
function Aussehen({
  wert,
  setze,
  gesichter,
}: {
  wert: VorlageDaz
  setze: (patch: Partial<VorlageDaz>) => void
  /** the faces of the heads to blend in (Kat, Amala, Laura – the characters' pictures), by the slider's id */
  gesichter?: Record<string, string>
}) {
  const liste = useAussehen((s) => s.liste)
  useEffect(aussehenLaden, [])
  const augen = useAugen((s) => s.liste)
  useEffect(augenLaden, [])
  const fein = useFeinregler(wert, setze)
  const [offen, setOffen] = useState<string | null>(null)

  const lacke: AussehenEintrag[] = liste.naegel?.length
    ? liste.naegel
    : LACKE.map(([name, farbe]) => ({ id: farbe, name, farbe }))
  const lidstriche: AussehenEintrag[] = [
    ...(liste.lidstrich ?? []),
    ...LIDSTRICH_FARBEN.map(([name, farbe]) => ({ id: farbe, name, farbe })),
  ]

  /** a colour patch when an option has no picture (a gloss for glossy lips) */
  const farbFeld = (e: AussehenEintrag) => (
    <span
      className="size-full"
      style={{
        background: e.glanz
          ? `radial-gradient(circle at 32% 30%, rgba(255,255,255,0.75) 0 12%, transparent 34%), ${e.farbe}`
          : e.farbe,
      }}
    />
  )

  /** an area whose options are tiles: the first one „none“, the strip shows them all */
  const waehlbar = ({
    id,
    name,
    feld,
    eintraege,
    ohne,
    standard,
    quadrat,
    leer = farbFeld,
    extra,
    regler,
  }: {
    id: string
    name: string
    feld: AussehenFeld
    eintraege: AussehenEintrag[]
    /** the first tile: nothing chosen */
    ohne: string
    /** the area's picture while nothing is chosen (Punkt 17: eyebrow colour – Fuchsia) */
    standard?: string
    quadrat?: boolean
    leer?: (e: AussehenEintrag) => ReactNode
    /** after the options (the colour field) */
    extra?: ReactNode
    /** the area's sliders, beside its options */
    regler?: ReactNode
  }): Bereich => {
    const gewaehlt = eintraege.find((e) => e.id === wert[feld])
    const vorbild = eintraege.find((e) => e.id === standard) ?? eintraege[0]
    const zeigt = gewaehlt ?? vorbild
    return {
      id,
      name,
      bild: zeigt?.bild ?? null,
      feld: zeigt ? leer(zeigt) : undefined,
      quadrat,
      wahl: gewaehlt?.name ?? (wert[feld] ? "eigene Farbe" : ohne),
      gesetzt: !!wert[feld],
      ablegen: () => setze({ [feld]: undefined }),
      inhalt: (
        <>
          <AussehenKachel
            klein
            quadrat={quadrat}
            name={ohne}
            an={!wert[feld]}
            onClick={() => setze({ [feld]: undefined })}
          />
          {eintraege.map((e) => (
            <AussehenKachel
              key={e.id}
              klein
              quadrat={quadrat}
              name={e.name}
              titel={e.gruppe ? `${e.name} (${e.gruppe})` : e.name}
              bild={e.bild}
              an={wert[feld] === e.id}
              onClick={() => setze({ [feld]: e.id })}
              leer={leer(e)}
            />
          ))}
          {extra}
          {regler}
        </>
      ),
    }
  }

  /**
   * „Kopf wie …“ (Punkt 8, Runde 2): the tile shows the three faces; in the strip – where the colours are otherwise
   * – on the left, in the middle of its height, wide bold bar sliders Kat/Amala/Laura, beside them the three faces
   * with their names white in the picture (the brighter, the more of that head is in).
   */
  const koepfe = liste.kopf ?? []
  const kopfSetzen = (id: string, zahl: number) => {
    const neu = { ...wert.kopf, [id]: zahl }
    if (!zahl) delete neu[id]
    setze({ kopf: Object.keys(neu).length ? neu : undefined })
  }
  const kopfGesetzt = !!wert.kopf && Object.values(wert.kopf).some(Boolean)
  const kopfBereich: Bereich = {
    id: "kopf",
    name: "Kopf wie …",
    feld: (
      <span className="flex size-full">
        {koepfe.map((e) =>
          gesichter?.[e.id] ? (
            <img
              key={e.id}
              src={gesichter[e.id]}
              alt=""
              draggable={false}
              className="h-full min-w-0 flex-1 object-cover"
            />
          ) : (
            <span
              key={e.id}
              className="flex h-full min-w-0 flex-1 items-center justify-center border-l border-white/5 text-white/25 first:border-l-0"
            >
              <ScanFace className="size-6" strokeWidth={1.5} />
            </span>
          )
        )}
      </span>
    ),
    wahl: kopfGesetzt
      ? koepfe
          .filter((e) => wert.kopf?.[e.id])
          .map(
            (e) => `${e.name} ${Math.round((wert.kopf?.[e.id] ?? 0) * 100)} %`
          )
          .join(" · ")
      : "wie Figur",
    gesetzt: kopfGesetzt,
    ablegen: () => setze({ kopf: undefined }),
    fuellt: true,
    inhalt: (
      // the sliders as wide as there is room (up to 26rem, at least 14rem), the faces keep their size
      <div className="flex h-[10.75rem] w-full min-w-0 items-center gap-4 pr-1 pl-2">
        <div className="flex w-[26rem] min-w-[14rem] shrink flex-col justify-center gap-3">
          {koepfe.map((e) => (
            <BalkenRegler
              key={e.id}
              gross
              name={e.name}
              titel={`Wie viel vom Kopf von ${e.name}`}
              wert={wert.kopf?.[e.id] ?? 0}
              min={e.min ?? 0}
              max={e.max ?? 1}
              schritt={0.05}
              anzeige={(v) => `${Math.round(v * 100)} %`}
              onChange={(v) => kopfSetzen(e.id, v)}
            />
          ))}
        </div>
        <div className="flex h-full shrink-0 gap-1.5">
          {koepfe.map((e) => {
            const anteil = wert.kopf?.[e.id] ?? 0
            return (
              <span
                key={e.id}
                title={e.name}
                className={cn(
                  "relative aspect-[4/5] h-full overflow-hidden rounded-lg border bg-black/40 transition-colors",
                  anteil ? "border-[#e87d0d]" : "border-white/10"
                )}
              >
                {gesichter?.[e.id] ? (
                  <img
                    src={gesichter[e.id]}
                    alt=""
                    draggable={false}
                    className="size-full object-cover transition-opacity duration-200"
                    style={{ opacity: 0.55 + 0.45 * Math.min(1, anteil * 2) }}
                  />
                ) : (
                  <span className="flex size-full items-center justify-center text-white/20">
                    <ScanFace className="size-10" strokeWidth={1.25} />
                  </span>
                )}
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-1 pt-6 pb-1.5 text-center text-[14px] font-black text-white">
                  {e.name}
                </span>
              </span>
            )
          })}
        </div>
      </div>
    ),
  }

  const bereiche: Bereich[] = [
    ...(augen.length
      ? [
          waehlbar({
            id: "augen",
            name: "Augen",
            feld: "augen",
            eintraege: augen,
            ohne: "wie Figur",
            standard: "10",
            quadrat: true,
          }),
        ]
      : []),
    waehlbar({
      id: "naegel",
      name: "Fingernägel",
      feld: "naegel",
      eintraege: lacke,
      ohne: "natürlich",
      standard: "#d81b7a",
      leer: (e) => <LackFeld farbe={e.farbe ?? e.id} />,
      extra: (
        <EigeneFarbeKachel
          an={!!wert.naegel && !lacke.some((l) => l.id === wert.naegel)}
          farbe={wert.naegel ?? "#b0141e"}
          feld={(f) => <LackFeld farbe={f} />}
          onFarbe={(naegel) => setze({ naegel })}
        />
      ),
      regler: fein.da("naegel") ? (
        <ReglerFeld>{fein.regler("naegel")}</ReglerFeld>
      ) : undefined,
    }),
    ...(liste.brauenform?.length
      ? [
          waehlbar({
            id: "brauenform",
            name: "Augenbrauen · Form",
            feld: "brauenform",
            eintraege: liste.brauenform,
            ohne: "wie Figur",
          }),
        ]
      : []),
    ...(liste.brauen?.length
      ? [
          waehlbar({
            id: "brauen",
            name: "Augenbrauen · Farbe",
            feld: "brauen",
            eintraege: liste.brauen,
            ohne: "wie Haar",
            standard: "fuchsia",
          }),
        ]
      : []),
    ...(liste.lippen?.length
      ? [
          waehlbar({
            id: "lippen",
            name: "Lippen",
            feld: "lippen",
            eintraege: liste.lippen,
            ohne: "natürlich",
            regler: fein.da("lippen") ? (
              <ReglerFeld>{fein.regler("lippen")}</ReglerFeld>
            ) : undefined,
          }),
        ]
      : []),
    waehlbar({
      id: "lidstrich",
      name: "Lidstrich",
      feld: "lidstrich",
      eintraege: lidstriche,
      ohne: "ohne",
      leer: (e) => <StrichFeld farbe={e.farbe ?? "#130c0d"} />,
      extra: (
        <EigeneFarbeKachel
          an={
            !!wert.lidstrich &&
            !lidstriche.some((l) => l.id === wert.lidstrich)
          }
          farbe={
            wert.lidstrich?.startsWith("#") ? wert.lidstrich : "#2a1f1e"
          }
          feld={(f) => <StrichFeld farbe={f} />}
          onFarbe={(lidstrich) => setze({ lidstrich })}
        />
      ),
    }),
    ...(
      [
        ["lidschatten", "Lidschatten"],
        ["rouge", "Rouge"],
        ["grundierung", "Grundierung"],
      ] as const
    ).flatMap(([feld, name]) =>
      liste[feld]?.length
        ? [
            waehlbar({
              id: feld,
              name,
              feld,
              eintraege: liste[feld],
              ohne: "ohne",
            }),
          ]
        : []
    ),
    // an older Vorlage still wearing a complete set: shown, so it can be taken off
    ...(wert.makeup
      ? [
          waehlbar({
            id: "makeup",
            name: "Make-up-Set (alt)",
            feld: "makeup",
            eintraege: (liste.makeup ?? []).filter(
              (e) => e.id === wert.makeup
            ),
            ohne: "ohne",
          }),
        ]
      : []),
    // Punkt 9 (Runde 2): skin and shoulders are the Body Transformer's under the face (AussehenKoerper)
    ...(koepfe.length ? [kopfBereich] : []),
  ]

  if (!Object.keys(liste).length) return null
  // Punkt 19: the Genesis 9 Grundfigur has no head material of its own (its skin is one material) – the make-up layers
  // have nothing to lie on there, so those areas are not offered for it (checked on the built figure, 22.11.2026)
  const ohneSchminke = wert.figur === GRUNDFIGUR
  const angebot = ohneSchminke
    ? bereiche.filter((b) => !SCHMINK_BEREICHE.has(b.id))
    : bereiche
  const auf = angebot.find((b) => b.id === offen) ?? null
  return (
    <div className="flex flex-col gap-3">
      {/* the open area's name, big – level with „Aussehen“ on the left */}
      <div className="flex h-10 min-w-0 items-center">
        {auf ? (
          <span
            key={auf.id}
            className="min-w-0 animate-in truncate text-[22px] leading-none font-black text-[#f0a050] duration-300 fade-in"
          >
            {auf.name}
          </span>
        ) : null}
      </div>
      {/* the strip: the options of the area just clicked */}
      <Leiste leer={!auf}>
        {auf ? (
          <div
            key={auf.id}
            className={cn(
              "flex animate-in items-start gap-1.5 duration-300 fade-in slide-in-from-left-4",
              auf.fuellt && "w-full min-w-0"
            )}
          >
            {auf.inhalt}
          </div>
        ) : (
          <span
            title="Einen Bereich anklicken – hier erscheinen seine Möglichkeiten"
            className="flex min-h-[10.5rem] w-full items-center justify-center gap-6 text-white/20"
          >
            <Eye className="size-10" strokeWidth={1.5} />
            <Palette className="size-10" strokeWidth={1.5} />
            <SlidersHorizontal className="size-10" strokeWidth={1.5} />
          </span>
        )}
      </Leiste>
      {/* the areas – like the pieces of the clothes, without layers */}
      <div className="flex flex-wrap items-start gap-2">
        {angebot.map((b) => (
          <AussehenKachel
            key={b.id}
            bereich
            an={b.gesetzt}
            offen={offen === b.id}
            name={b.name}
            unter={b.wahl}
            titel={`${b.name}: ${b.wahl}`}
            bild={b.bild}
            quadrat={b.quadrat}
            leer={
              b.feld ? (
                <span className="flex size-full items-center justify-center">
                  {b.feld}
                </span>
              ) : undefined
            }
            onClick={() => setOffen(offen === b.id ? null : b.id)}
            onAblegen={b.ablegen}
          />
        ))}
      </div>
    </div>
  )
}

/** the Body Transformer's box: a small orange heading, the bar sliders, „Wie die Figur“ when something is set */
function KoerperKasten({
  kopf,
  children,
  angepasst,
  onZurueck,
}: {
  kopf?: ReactNode
  children: ReactNode
  angepasst: boolean
  onZurueck: () => void
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-white/8 bg-black/25 px-2.5 py-2.5">
      {kopf}
      {children}
      {angepasst ? (
        <button
          type="button"
          onClick={onZurueck}
          className="self-end rounded-md border border-white/10 px-2 py-0.5 text-[11px] text-q-text-secondary hover:border-[#e87d0d]/60 hover:text-foreground"
        >
          Wie die Figur
        </button>
      ) : null}
    </div>
  )
}

const koerperTitel =
  "flex items-center gap-1.5 text-[12px] font-black tracking-wide text-[#f0a050] uppercase"

/** „Body Transformer“ as a fold-out: the orange heading with a chevron folds the box in and out (a dot when
    something is set) – in „Aussehen“ and at the top of the person's column (Runde 5, Punkt 4) */
function KoerperKlappe({
  auf,
  onAuf,
  angepasst,
  titel,
  children,
}: {
  auf: boolean
  onAuf: (auf: boolean) => void
  angepasst: boolean
  /** what is inside, as the closed heading's tooltip */
  titel: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={auf}
        onClick={() => onAuf(!auf)}
        title={auf ? "Zuklappen" : titel}
        className={cn(koerperTitel, "transition-colors hover:text-[#f5b56a]")}
      >
        <ChevronDown
          aria-hidden
          className={cn(
            "size-4 transition-transform duration-300 ease-out motion-reduce:transition-none",
            !auf && "-rotate-90"
          )}
        />
        Body Transformer
        {angepasst ? (
          <span
            title="Angepasst"
            className="size-1.5 rounded-full bg-[#f0a050]"
          />
        ) : null}
      </button>
      <div
        inert={!auf}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
          auf ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="min-h-0 overflow-hidden">{children}</div>
      </div>
    </div>
  )
}

/**
 * „Body Transformer“ (Hendrik 22.11.2026, Punkt 21): height, legs, upper body – they belong to the whole figure, so
 * at the bottom of the left column under „Angezogen“; the shoulders are in „Aussehen“ (AussehenKoerper).
 * Runde 2, Punkt 10/12: bold names and fat bars; the picture follows with Live-Render or „Anpassung anzeigen“.
 * Runde 5, Punkt 4 (Hendrik 26.11.2026): at the top of the person's column under „Name“ (above „Angezogen“), a
 * fold-out like the one in „Aussehen“ (KoerperKlappe) – folded in at first, so „Angezogen“ keeps its room.
 */
export function BodyTransformer({
  wert,
  onChange,
}: {
  wert: VorlageDaz
  onChange: (wert: VorlageDaz) => void
}) {
  const liste = useAussehen((s) => s.liste.koerper)
  useEffect(aussehenLaden, [])
  const [auf, setAuf] = useState(false)
  const regler = (liste ?? []).filter((e) => e.id !== "schultern")
  if (!regler.length) return null
  const angepasst = regler.some((e) => !!wert.koerper?.[e.id])
  const setzen = (id: string, v: number) => {
    const neu = { ...wert.koerper, [id]: v }
    if (!v) delete neu[id]
    onChange({
      ...wert,
      koerper: Object.keys(neu).length ? neu : undefined,
    })
  }
  return (
    <KoerperKlappe
      auf={auf}
      onAuf={setAuf}
      angepasst={angepasst}
      titel="Größe, Beine, Oberkörper"
    >
    <KoerperKasten
      angepasst={angepasst}
      onZurueck={() =>
        onChange({
          ...wert,
          koerper: wert.koerper?.schultern
            ? { schultern: wert.koerper.schultern }
            : undefined,
        })
      }
    >
      {regler.map((e) => (
        <BalkenRegler
          key={e.id}
          name={e.name}
          wert={wert.koerper?.[e.id] ?? 0}
          min={e.min ?? 0}
          max={e.max ?? 1}
          schritt={0.05}
          // height: ±1 is ±8 % (blender/daz/aussehen.json)
          anzeige={(v) =>
            e.id === "groesse"
              ? `${v > 0 ? "+" : ""}${Math.round(v * 8)} %`
              : `${Math.round(v * 100)} %`
          }
          onChange={(v) => setzen(e.id, v)}
        />
      ))}
    </KoerperKasten>
    </KoerperKlappe>
  )
}

/**
 * The Body Transformer of „Aussehen“ (Punkt 9, Runde 2): skin (pores, blush) and the shoulders – no area tiles any
 * more, under the face in the left column, folded out at first; the heading folds it in.
 */
export function AussehenKoerper({
  wert,
  onChange,
}: {
  wert: VorlageDaz
  onChange: (wert: VorlageDaz) => void
}) {
  const liste = useAussehen((s) => s.liste)
  useEffect(aussehenLaden, [])
  const [auf, setAuf] = useState(true)
  const haut = (liste.feinregler ?? []).filter((e) => e.bereich === "haut")
  const schultern = (liste.koerper ?? []).filter((e) => e.id === "schultern")
  if (!haut.length && !schultern.length) return null
  const angepasst =
    haut.some((e) => !!wert.feinregler?.[e.id]) || !!wert.koerper?.schultern
  const feinSetzen = (id: string, v: number) => {
    const neu = { ...wert.feinregler, [id]: v }
    if (!v) delete neu[id]
    onChange({
      ...wert,
      feinregler: Object.keys(neu).length ? neu : undefined,
    })
  }
  const schulterSetzen = (v: number) => {
    const neu: Record<string, number> = { ...wert.koerper, schultern: v }
    if (!v) delete neu.schultern
    onChange({
      ...wert,
      koerper: Object.keys(neu).length ? neu : undefined,
    })
  }
  const zurueck = () => {
    const fein = Object.fromEntries(
      Object.entries(wert.feinregler ?? {}).filter(
        ([id]) => !haut.some((e) => e.id === id)
      )
    )
    const koerper = Object.fromEntries(
      Object.entries(wert.koerper ?? {}).filter(([id]) => id !== "schultern")
    )
    onChange({
      ...wert,
      feinregler: Object.keys(fein).length ? fein : undefined,
      koerper: Object.keys(koerper).length ? koerper : undefined,
    })
  }
  const unterTitel =
    "text-[10px] font-semibold tracking-wide text-q-text-tertiary uppercase"
  return (
    <KoerperKlappe
      auf={auf}
      onAuf={setAuf}
      angepasst={angepasst}
      titel="Haut und Schultern"
    >
          <KoerperKasten angepasst={angepasst} onZurueck={zurueck}>
            {haut.length ? <span className={unterTitel}>Haut</span> : null}
            {haut.map((e) => (
              <BalkenRegler
                key={e.id}
                name={e.name}
                titel={`Haut: ${e.name}`}
                wert={wert.feinregler?.[e.id] ?? 0}
                min={e.min ?? -1}
                max={e.max ?? 1}
                schritt={0.05}
                anzeige={prozentVorzeichen}
                onChange={(v) => feinSetzen(e.id, v)}
              />
            ))}
            {schultern.length ? (
              <span className={cn(unterTitel, haut.length && "mt-1")}>
                Schultern
              </span>
            ) : null}
            {schultern.map((e) => (
              <BalkenRegler
                key={e.id}
                name={e.name}
                wert={wert.koerper?.schultern ?? 0}
                min={e.min ?? 0}
                max={e.max ?? 1}
                schritt={0.05}
                anzeige={(v) => `${Math.round(v * 100)} %`}
                onChange={schulterSetzen}
              />
            ))}
          </KoerperKasten>
    </KoerperKlappe>
  )
}

/**
 * Press and drag sideways (Hendrik 22.11.2026, Punkt 15): every row that scrolls sideways follows the mouse held
 * down – a drag never picks anything (the click after it is swallowed). Sliders and colour fields are left alone;
 * a finger scrolls by itself.
 */
export function useSeitwaertsZiehen() {
  const gezogen = useRef(false)
  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    const el = e.currentTarget
    if (e.button !== 0 || e.pointerType === "touch") return
    if ((e.target as HTMLElement).closest("input,textarea,select")) return
    if (el.scrollWidth <= el.clientWidth + 1) return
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
      window.removeEventListener("pointercancel", los)
    }
    window.addEventListener("pointermove", bewegt)
    window.addEventListener("pointerup", los)
    window.addEventListener("pointercancel", los)
  }
  const onClickCapture = (e: ReactMouseEvent) => {
    if (!gezogen.current) return
    e.stopPropagation()
    e.preventDefault()
    gezogen.current = false
  }
  return { onPointerDown, onClickCapture }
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

/** how long a tile glides to its new place */
const RUTSCH_MS = 380

/**
 * Punkt 6 (Hendrik 22.11.2026, Runde 2): the pieces worn come first – top left – so the first row shows what the
 * figure has on. When the order changes every tile (`data-rutsch`) glides from its old place to its new one (FLIP);
 * `reihenfolge` is the order as one string. Without motion (reduced motion) they just stand there.
 */
export function useRutschen(reihenfolge: string) {
  const box = useRef<HTMLDivElement>(null)
  const plaetze = useRef(new Map<string, { x: number; y: number }>())
  const messen = () => {
    const el = box.current
    if (!el) return new Map<string, { x: number; y: number }>()
    const neu = new Map<string, { x: number; y: number }>()
    for (const k of el.querySelectorAll<HTMLElement>("[data-rutsch]"))
      neu.set(k.dataset.rutsch ?? "", { x: k.offsetLeft, y: k.offsetTop })
    return neu
  }
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const alt = plaetze.current
    const neu = messen()
    plaetze.current = neu
    if (
      !alt.size ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return
    for (const k of el.querySelectorAll<HTMLElement>("[data-rutsch]")) {
      const vorher = alt.get(k.dataset.rutsch ?? "")
      const jetzt = neu.get(k.dataset.rutsch ?? "")
      if (!vorher || !jetzt) continue
      const dx = vorher.x - jetzt.x
      const dy = vorher.y - jetzt.y
      if (!dx && !dy) continue
      k.animate(
        [
          { transform: `translate(${dx}px, ${dy}px)` },
          { transform: "translate(0, 0)" },
        ],
        { duration: RUTSCH_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
      )
    }
  }, [reihenfolge])
  // a wider or narrower list moves the tiles too – that is no sorting: just remember where they are
  useEffect(() => {
    const el = box.current
    if (!el) return
    const beobachter = new ResizeObserver(() => {
      plaetze.current = messen()
    })
    beobachter.observe(el)
    return () => beobachter.disconnect()
  }, [])
  return box
}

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
  kopf,
  kopfZeile,
  rutschId,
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
  /** something small in the top left corner of the picture */
  ecke?: ReactNode
  /** a band in a line of its own over the picture, on the tile's own background like the name below (the
      layer of a piece, Hendrik 21.11.2026; 22.11.2026 Punkt 12: above the picture, no more over it) */
  kopf?: ReactNode
  /** the line for `kopf` without a band (a hair tile beside the clothes – all tiles stay the same height) */
  kopfZeile?: boolean
  /** its name for useRutschen: the tile glides to its new place when the list is sorted anew */
  rutschId?: string
}) {
  const bild = useZuschnitt(eintrag.bild)
  const alt = useZuschnitt(altBild ?? null)
  // Hendrik 19.11.2026: orange says „chosen“ – no tick; the open piece and the style under the
  // mouse in the strip get the running white dashes
  const laufend = offen || klein
  // with a picture fading out: the old goes in the first half, the new comes in the second
  const wechselt = !!alt && alt !== bild
  // Punkt 12: the band's own line over the picture
  const oben = !!kopf || !!kopfZeile
  return (
    <div
      data-rutsch={rutschId}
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
        {oben ? <span aria-hidden className="h-6 w-full shrink-0" /> : null}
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
            className={cn(
              "pointer-events-none absolute inset-x-0 aspect-[4/5] w-full animate-out object-contain fill-mode-forwards fade-out",
              oben ? "top-6" : "top-0"
            )}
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
          <div
            className={cn(
              "pointer-events-none absolute inset-x-0 flex aspect-[4/5] overflow-hidden opacity-0 transition-opacity group-hover/kachel:opacity-100",
              oben ? "top-6" : "top-0 rounded-t-lg"
            )}
          >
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
              round corners – left „Ausziehen“ (only when worn), right „Ausblenden“. K4 Punkt 16
              (21.11.2026): it lies over the tile's frame, so its edge has its own dark colour (not the
              orange of the frame); under the mouse both turn red */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-11 overflow-hidden rounded-b-lg">
            <div className="flex size-full translate-y-full bg-[#161616] transition-transform duration-300 ease-out group-focus-within/kachel:translate-y-0 group-hover/kachel:translate-y-0">
              {an && onAusziehen ? (
                <button
                  type="button"
                  onClick={onAusziehen}
                  title="Ausziehen – die Figur trägt es nicht mehr"
                  aria-label="Ausziehen"
                  className="pointer-events-auto flex flex-1 items-center justify-center border-r border-white/10 text-red-200 transition-colors hover:bg-red-600 hover:text-black"
                >
                  <ShirtAus className="size-6" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={onAusblenden}
                title="Ausblenden – „Alles aufdecken“ holt es zurück"
                aria-label="Ausblenden"
                className="pointer-events-auto flex flex-1 items-center justify-center text-white transition-colors hover:bg-red-600 hover:text-black"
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
      {kopf ? (
        <div className="pointer-events-none absolute inset-x-px top-px z-10 h-6">
          {kopf}
        </div>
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
  const ziehen = useSeitwaertsZiehen()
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
  return (
    <div
      ref={box}
      {...ziehen}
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
/** The layer of a piece (Hendrik 21.11.2026, K1 Punkt 6; 22.11.2026 Punkt 11/12): a band in its own line over
    the picture, on the tile's background. Worn: the stack and the chosen number glow orange; the number stands in its
    own place in the row 0–4, so one sees the layer at a glance. Over the band the other numbers fade in beside it
    (nothing moves), the stack turns white; the number under the mouse gets a light orange box. */
function SchichtBand({
  wert,
  vorschlag,
  onChange,
  frei,
}: {
  wert: number
  vorschlag: number
  onChange: (schicht: number) => void
  /** K4 Punkt 15 (21.11.2026): a piece not worn – the band only while the mouse is over the tile, all
      numbers at once; a click puts the piece on in that layer */
  frei?: boolean
}) {
  return (
    <div
      className={cn(
        // Hendrik 26.11.2026: stack and 0–4 spread evenly over the whole header – clear of the round corners
        "group/schicht pointer-events-auto flex h-6 w-full min-w-0 items-center gap-1 px-2.5",
        frei &&
          "opacity-0 transition-opacity duration-200 group-focus-within/kachel:opacity-100 group-hover/kachel:opacity-100"
      )}
      title={
        frei
          ? `In Schicht … anziehen – Vorschlag ${vorschlag}: ${GW_SCHICHTEN[vorschlag] ?? ""}`
          : `Schicht ${wert}: ${GW_SCHICHTEN[wert] ?? ""}${wert === vorschlag ? " (Vorschlag)" : ` – Vorschlag ${vorschlag}`}`
      }
    >
      <Layers
        aria-hidden
        className={cn(
          "size-3.5 shrink-0 transition-colors duration-200",
          frei
            ? "text-white/70"
            : "text-[#f0a050] group-hover/schicht:text-white"
        )}
      />
      <span className="flex min-w-0 flex-1 items-center justify-evenly">
        {GW_SCHICHTEN.map((name, n) => {
          const gewaehlt = !frei && n === wert
          return (
            <button
              key={n}
              type="button"
              aria-pressed={gewaehlt}
              onClick={() => onChange(n)}
              title={`${frei ? "Anziehen in " : ""}Schicht ${n}: ${name}${n === vorschlag ? " (Vorschlag)" : ""} – eine höhere Schicht liegt weiter außen`}
              aria-label={`Schicht ${n}: ${name}`}
              className={cn(
                "flex h-5 w-5 items-center justify-center rounded-sm text-[12px] leading-none font-bold tabular-nums transition-[opacity,color,background-color] duration-200 focus-visible:outline-none",
                gewaehlt
                  ? "text-[#f0a050]"
                  : "text-white/80 opacity-0 group-focus-within/schicht:opacity-100 group-hover/schicht:opacity-100 hover:bg-[#f5b56a]/35 hover:text-white focus-visible:bg-[#f5b56a]/35",
                frei && "group-hover/kachel:opacity-100",
                n === vorschlag && "underline underline-offset-2"
              )}
            >
              {n}
            </button>
          )
        })}
      </span>
    </div>
  )
}

/** Runde 5c W6: a DAZ figure of the library is a Genesis 9 character when its file lies under People/Genesis 9
    (daz_bibliothek.py offers no Genesis 3/8 and no Genesis 9 Toon) */
export const istGenesis9 = (figur: string | undefined | null) =>
  !!figur && /(^|\/)People\/Genesis 9\//.test(figur)

/** the small grey „Genesis 9“ mark beside a title */
export function Genesis9Marke() {
  return (
    <span
      title="Ein Genesis-9-Charakter (DAZ) – Kleidung, Haare und Posen für Genesis 9 passen"
      className="shrink-0 rounded-full border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[11px] leading-none font-semibold whitespace-nowrap text-q-text-secondary"
    >
      Genesis 9
    </span>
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
      className="flex max-w-[34rem] items-center gap-2 text-[12px] text-white"
      title="Wie weit jede Kleidungsschicht von der Haut und von der Schicht darunter absteht. Mehr Abstand: weniger Durchstechen, die Kleidung sitzt etwas lockerer. Eine andere Wahl baut die Figur neu."
    >
      <Layers aria-hidden className="size-4 shrink-0 text-white" />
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
          className="shrink-0 rounded-md border border-white/10 px-1.5 py-0.5 text-[11px] text-q-text-secondary hover:text-foreground"
        >
          Standard
        </button>
      ) : null}
    </label>
  )
}

/** a piece in the archive (hidden with the eye) */
export type ArchivEintrag = {
  id: string
  name: string
  bild: string | null
  symbol?: ReactNode
}

/**
 * The line under the pieces (Hendrik 21.11.2026, K1 Punkt 5): a grey underlined „Archiv“ with a wedge in
 * front – K4 Punkt 14: left-aligned at the end of the list – and beside it what belongs there (the
 * „Abstand der Schichten“ slider).
 * A click folds out the pieces hidden with the eye below it; a click on one brings it back. It sits
 * under the scrolling list – it never scrolls with it.
 */
/** „Archiv“ with its chevron and count – the head of ArchivZeile, also on its own (the Blender-Modell
    block puts it top left, level with its „Bild“ label – Runde 5b V8) */
export function ArchivKnopf({
  offen,
  zahl,
  className,
  onOffen,
}: {
  offen: boolean
  zahl: number
  className?: string
  onOffen: (offen: boolean) => void
}) {
  return (
    <button
      type="button"
      aria-expanded={offen}
      onClick={() => onOffen(!offen)}
      title={
        zahl
          ? "Die ausgeblendeten zeigen – ein Klick auf eines holt es zurück"
          : "Noch nichts ausgeblendet – das Auge unter einem Bild legt es hierher"
      }
      className={cn(
        "group/archiv flex shrink-0 items-center gap-1 text-[12px] text-q-text-secondary transition-colors hover:text-foreground",
        className
      )}
    >
      <ChevronRight
        aria-hidden
        className={cn(
          "size-3.5 transition-transform duration-300 ease-out motion-reduce:transition-none",
          offen && "rotate-90"
        )}
      />
      <span className="underline decoration-white/30 underline-offset-[3px] transition-colors group-hover/archiv:decoration-white/70">
        Archiv
      </span>
      {zahl ? <span className="text-white/40 tabular-nums">{zahl}</span> : null}
    </button>
  )
}

export function ArchivZeile({
  links,
  eintraege,
  offen: offenAussen,
  ohneKopf,
  onZurueck,
  onAlle,
}: {
  links?: ReactNode
  eintraege: ArchivEintrag[]
  /** opened from outside (with `ohneKopf`: the ArchivKnopf sits elsewhere) */
  offen?: boolean
  ohneKopf?: boolean
  onZurueck: (id: string) => void
  onAlle: () => void
}) {
  const [offenSelbst, setOffen] = useState(false)
  const offen = offenAussen ?? offenSelbst
  return (
    <div className="flex flex-col">
      {/* K4 Punkt 14 (21.11.2026): „Archiv“ left-aligned at the end of the list, the slider beside it */}
      {ohneKopf ? null : (
        <div className="flex min-h-7 items-center gap-6">
          <ArchivKnopf
            offen={offen}
            zahl={eintraege.length}
            onOffen={setOffen}
          />
          {links ? <div className="min-w-0 flex-1">{links}</div> : null}
        </div>
      )}
      <div
        inert={!offen}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
          offen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="mt-2 flex flex-col gap-2 rounded-xl border border-white/8 bg-white/[0.02] p-2.5">
            {eintraege.length ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {eintraege.map((e) => (
                    <ArchivKachel
                      key={e.id}
                      eintrag={e}
                      onClick={() => onZurueck(e.id)}
                    />
                  ))}
                </div>
                {eintraege.length > 1 ? (
                  <button
                    type="button"
                    onClick={onAlle}
                    className="self-start text-[11px] text-q-text-secondary underline decoration-white/25 underline-offset-[3px] hover:text-foreground"
                  >
                    Alle {eintraege.length} zurückholen
                  </button>
                ) : null}
              </>
            ) : (
              // Punkt 14 (22.11.2026): only this, in red
              <span className="text-[11px] font-semibold text-red-400">
                Nichts im Archiv
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** A piece in the archive: small, its picture; over it an eye – a click brings it back. */
function ArchivKachel({
  eintrag,
  onClick,
}: {
  eintrag: ArchivEintrag
  onClick: () => void
}) {
  const bild = useZuschnitt(eintrag.bild)
  return (
    <button
      type="button"
      onClick={onClick}
      title={`„${eintrag.name}“ zurückholen`}
      className="group/zurueck relative flex w-20 shrink-0 flex-col overflow-hidden rounded-lg border border-white/10 bg-black/20 text-left transition-colors hover:border-[#e87d0d]/60"
    >
      <span className="relative flex aspect-[4/5] w-full items-center justify-center overflow-hidden">
        {bild ? (
          <img
            src={bild}
            alt=""
            draggable={false}
            className="size-full object-contain opacity-60 transition-opacity duration-200 group-hover/zurueck:opacity-100"
          />
        ) : (
          <span className="scale-50 opacity-60">{eintrag.symbol}</span>
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-white opacity-0 transition-opacity duration-200 group-hover/zurueck:opacity-100">
          <Eye className="size-6" />
        </span>
      </span>
      <span className="truncate px-1 py-0.5 text-[10px] leading-tight text-q-text-secondary">
        {eintrag.name}
      </span>
    </button>
  )
}

/** how long the list's bar stays after the last scroll, and how long it takes to fade out */
const KASTEN_BALKEN_NACH_MS = 700
const KASTEN_BALKEN_AUS_MS = 600
/** how far the pieces fade out at the top and the bottom edge of the list */
const KASTEN_RAND_PX = 36

/**
 * The pieces of „Kleidung und Haare“ in a list of their own (Hendrik 21.11.2026, K1 Punkt 4): the
 * name, the title and the colour strip above stay where they are, only the pieces scroll – softly,
 * fading out under the strip. While it scrolls a slim orange bar shows how deep it goes. The wheel
 * first brings the section to the top of the page; at the end of the list the page scrolls on.
 */
export function TeileKasten({
  children,
  fuellen,
}: {
  children: ReactNode
  /** Punkt 11 (22.11.2026): as high as the room it is given (the „Angezogen“ list in the left column) */
  fuellen?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const [rand, setRand] = useState({ oben: false, unten: false })
  const [lage, setLage] = useState<{ top: number; hoehe: number } | null>(null)
  const [rollt, setRollt] = useState(false)
  const timer = useRef(0)
  const messen = () => {
    const el = box.current
    if (!el) return
    const { scrollTop, scrollHeight, clientHeight } = el
    const oben = scrollTop > 1
    const unten = scrollTop + clientHeight < scrollHeight - 1
    setRand((r) => (r.oben === oben && r.unten === unten ? r : { oben, unten }))
    if (scrollHeight <= clientHeight + 1) {
      setLage(null)
      return
    }
    const hoehe = Math.max(28, (clientHeight * clientHeight) / scrollHeight)
    const top =
      (scrollTop / (scrollHeight - clientHeight)) * (clientHeight - hoehe)
    setLage({ top, hoehe })
  }
  useEffect(() => {
    const el = box.current
    if (!el) return
    messen()
    const beobachter = new ResizeObserver(() => messen())
    beobachter.observe(el)
    if (el.firstElementChild) beobachter.observe(el.firstElementChild)
    // the wheel: first the page, until the section is at the top – then the pieces
    const rad = (e: WheelEvent) => {
      if (e.deltaY <= 0 || el.scrollHeight <= el.clientHeight + 1) return
      const anker = el.closest<HTMLElement>("[data-kleidung-anker]")
      let seite: HTMLElement | null = anker?.parentElement ?? null
      while (seite && !/(auto|scroll)/.test(getComputedStyle(seite).overflowY))
        seite = seite.parentElement
      if (!anker || !seite) return
      const abstand =
        anker.getBoundingClientRect().top - seite.getBoundingClientRect().top
      const kann = seite.scrollTop + seite.clientHeight < seite.scrollHeight - 1
      if (abstand > 1 && kann) {
        e.preventDefault()
        seite.scrollBy({
          top: Math.min(e.deltaY, abstand),
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "auto"
            : "smooth",
        })
      }
    }
    el.addEventListener("wheel", rad, { passive: false })
    return () => {
      beobachter.disconnect()
      el.removeEventListener("wheel", rad)
      window.clearTimeout(timer.current)
    }
  }, [])
  const maske = `linear-gradient(to bottom, transparent 0, #000 ${rand.oben ? KASTEN_RAND_PX : 0}px, #000 calc(100% - ${rand.unten ? KASTEN_RAND_PX : 0}px), transparent 100%)`
  const sichtbar = rollt && !!lage
  return (
    <div className={cn("relative", fuellen && "h-full")}>
      <div
        ref={box}
        onScroll={() => {
          messen()
          setRollt(true)
          window.clearTimeout(timer.current)
          timer.current = window.setTimeout(
            () => setRollt(false),
            KASTEN_BALKEN_NACH_MS
          )
        }}
        className={cn(
          "[scrollbar-width:none] overflow-y-auto pt-0.5 pb-1 [&::-webkit-scrollbar]:hidden",
          fuellen ? "h-full" : "max-h-[max(18rem,calc(100dvh-24rem))]"
        )}
        style={{ maskImage: maske, WebkitMaskImage: maske }}
      >
        {children}
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 -right-2 w-[3px] ease-out"
        style={{
          opacity: sichtbar ? 1 : 0,
          transition: `opacity ${sichtbar ? 150 : KASTEN_BALKEN_AUS_MS}ms`,
        }}
      >
        <span className="absolute inset-y-0 right-px w-px bg-[#e87d0d]/25" />
        {lage ? (
          <span
            className="absolute right-0 w-[3px] rounded-full bg-[#e87d0d]/80"
            style={{ top: lage.top, height: lage.hoehe }}
          />
        ) : null}
      </div>
    </div>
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
  /** K4 Punkt 15: a piece not worn put on right away in the layer clicked on its band */
  const anziehenInSchicht = (k: GwEintrag, n: number, vorschlag: number) => {
    if (laedt) return
    const schichten = { ...wert.schichten, [k.id]: n }
    if (n === vorschlag) delete schichten[k.id]
    setze({
      kleidung: [...wert.kleidung, k.id],
      schichten: Object.keys(schichten).length ? schichten : undefined,
    })
    setOffen(k.varianten?.length ? k.id : null)
  }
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
    const standard = liste.find(
      (f) => (f.teil ?? "") === teil && f.standard
    )?.id
    const gewaehlt = wert.kleidungFarbe[k.id]?.[teil] ?? standard
    // the delivered colour: the picture on the grey mannequin (Hendrik 21.11.2026)
    if (!gewaehlt || gewaehlt === standard) return k.bild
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
            <span
              lang="de"
              className="flex aspect-[4/5] w-14 shrink-0 items-center justify-center text-center text-[11px] leading-tight text-q-text-tertiary [overflow-wrap:anywhere] [hyphens:auto]"
            >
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
  // the archive: what was hidden with the eye, in the order it was hidden
  const archiv: ArchivEintrag[] = versteckt.flatMap((id): ArchivEintrag[] => {
    if (id === OHNE_HAARE)
      return [
        { id, name: "Keine Haare", bild: null, symbol: <KeineHaareSchild /> },
      ]
    const k = stuecke.find((x) => x.id === id)
    if (k) return [{ id, name: k.name, bild: k.bild }]
    const h = bib.haare.find((x) => x.id === id)
    return h ? [{ id, name: h.name, bild: h.bild }] : []
  })

  // the tiles of the list: clothes, „Keine Haare“, hair – Punkt 6 (Runde 2): the pieces worn and the hair chosen
  // glide to the top left (in the library's order), the rest stays in its order behind them
  const kacheln: { id: string; vorn: boolean; kachel: ReactNode }[] = [
    ...stuecke
      .filter((k) => sichtbar(k.id))
      .map((k) => {
        const an = wert.kleidung.includes(k.id)
        const halten = laedt?.id === k.id
        const vorschlag = k.schicht ?? 2
        return {
          id: k.id,
          vorn: an,
          kachel: (
            <Kachel
              onHover={onHover}
              key={k.id}
              rutschId={k.id}
              kopf={
                <SchichtBand
                  wert={wert.schichten?.[k.id] ?? vorschlag}
                  vorschlag={vorschlag}
                  frei={!an}
                  onChange={(n) =>
                    an
                      ? schichtSetzen(k.id, n, vorschlag)
                      : anziehenInSchicht(k, n, vorschlag)
                  }
                />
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
          ),
        }
      }),
    ...(sichtbar(OHNE_HAARE)
      ? [
          {
            id: OHNE_HAARE,
            vorn: false,
            kachel: (
              <Kachel
                onHover={onHover}
                key={OHNE_HAARE}
                rutschId={OHNE_HAARE}
                kopfZeile
                eintrag={{ id: OHNE_HAARE, name: "Keine Haare", bild: null }}
                symbol={<KeineHaareSchild />}
                neu={neu.includes(OHNE_HAARE)}
                an={!wert.haar.length}
                onClick={() => haarWaehlen(null)}
                onAusblenden={() => ausblenden(OHNE_HAARE)}
              />
            ),
          },
        ]
      : []),
    ...bib.haare
      .filter((h) => sichtbar(h.id))
      .map((h) => {
        const halten = laedt?.id === h.id
        const an = wert.haar[0] === h.id
        return {
          id: h.id,
          vorn: an,
          kachel: (
            <Kachel
              onHover={onHover}
              key={h.id}
              rutschId={h.id}
              kopfZeile
              eintrag={{ ...h, bild: haarBild(h) }}
              an={an}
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
          ),
        }
      }),
  ]
  // stable: the worn ones keep their order among themselves, so do the others
  kacheln.sort((a, b) => Number(b.vorn) - Number(a.vorn))
  const rutschBox = useRutschen(kacheln.map((k) => k.id).join("|"))

  return (
    <div data-kleidung-anker className="flex flex-col gap-2">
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
        {/* Runde 5c W6: the library's figures under People/Genesis 9 are Genesis 9 characters */}
        {istGenesis9(wert.figur) ? <Genesis9Marke /> : null}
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

      {/* Hendrik 26.11.2026 (Runde 5 Q3): no FSK-18 note any more – the cover stays (Fsk18, settings); with
          the protection fixed the figure still needs its clothes */}
      {dazBedeckung(wert.kleidung).length && fest ? (
        <p className="rounded-lg border border-[#e87d0d]/40 bg-[#e87d0d]/10 px-2.5 py-1.5 text-[11px] leading-snug text-[#f0c090]">
          Noch nötig: Kleidung für {dazBedeckung(wert.kleidung).join(" und ")}{" "}
          – die Figur ist im Studio immer angezogen (Unterwäsche, Schuhe und
          Handschuhe zählen nicht).
        </p>
      ) : null}

      {/* one list of everything – it scrolls on its own under the strip; Punkt 6 (Runde 2): what is worn first */}
      <TeileKasten>
        <div ref={rutschBox} className="relative flex flex-wrap items-start gap-2">
          {kacheln.map((k) => k.kachel)}
        </div>
      </TeileKasten>
      {/* under the list, never scrolling with it: the layers' distance and the archive */}
      <ArchivZeile
        links={
          wert.kleidung.length ? (
            <AbstandRegler
              wert={wert.abstand}
              onChange={(abstand) => setze({ abstand })}
            />
          ) : null
        }
        eintraege={archiv}
        onZurueck={(id) => {
          setNeu([id])
          verstecke(versteckt.filter((x) => x !== id))
        }}
        onAlle={() => {
          setNeu(versteckt)
          verstecke([])
        }}
      />
    </div>
  )
}

/** „Aussehen“ (Hendrik 20.11.2026; 22.11.2026 in areas like the clothes, Punkt 17): eyes, nails, eyebrows, lips,
    make-up in its parts, eyeliner, skin, head and shoulders – its own section under the clothes, with the
    Gesichts-Vorschau beside it. */
export function DazAussehen({
  wert,
  onChange,
  gesichter,
}: {
  wert: VorlageDaz
  onChange: (wert: VorlageDaz) => void
  /** „Kopf wie …“: the faces of the heads (Kat, Amala, Laura) by the slider's id – the characters' pictures */
  gesichter?: Record<string, string>
}) {
  return (
    <Aussehen
      wert={wert}
      setze={(patch) => onChange({ ...wert, ...patch })}
      gesichter={gesichter}
    />
  )
}
