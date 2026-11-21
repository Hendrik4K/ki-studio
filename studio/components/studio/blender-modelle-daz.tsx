"use client"

/* eslint-disable @next/next/no-img-element -- local previews bypass the image proxy */

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react"
import {
  ChevronRight,
  Eye,
  EyeOff,
  Footprints,
  Glasses,
  Layers,
  Shirt,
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
import { makeupBildAnfragen, useMakeupBild } from "./blender-modelle-gesicht"
import { Regler } from "./blender-modelle-stoff"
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

const prozentVorzeichen = (v: number) =>
  `${v > 0 ? "+" : ""}${Math.round(v * 100)} %`

/** A picture tile of the looks (K1 Punkt 7, K4 Punkt 17–19): as wide as the clothes tiles, the name below –
    `quadrat`: the picture 1:1 (the eyes), otherwise the clothes' format. Without a picture `leer` fills it
    (a colour, a word). */
function AussehenKachel({
  an,
  name,
  titel,
  bild,
  quadrat,
  bildKlasse,
  leer,
  onClick,
  onPointerEnter,
  onPointerLeave,
}: {
  an: boolean
  name: string
  titel?: string
  bild?: string | null
  quadrat?: boolean
  bildKlasse?: string
  leer?: ReactNode
  onClick: () => void
  onPointerEnter?: () => void
  onPointerLeave?: () => void
}) {
  return (
    <button
      type="button"
      title={titel ?? name}
      aria-pressed={an}
      onClick={onClick}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      className={cn(
        "flex w-32 shrink-0 flex-col overflow-hidden rounded-lg border text-left transition-colors",
        an
          ? "border-[#e87d0d] bg-[#e87d0d]/15"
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
            className={cn("size-full object-cover", bildKlasse)}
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
          "truncate px-1.5 py-1 text-[11px] leading-tight",
          an ? "text-foreground" : "text-q-text-secondary"
        )}
      >
        {name}
      </span>
    </button>
  )
}

/** One row of the looks: its name above, the tiles in a row that scrolls sideways softly. With `regler`
    a „Regler“ arrow on the right folds out sliders under the row, like the fabric sliders of the clothes
    (K3) – Nagellack and Lippen (K4 Punkt 18/19); the dot says something is set. */
function AussehenZeile({
  titel,
  regler,
  angepasst,
  children,
}: {
  titel: string
  regler?: ReactNode
  angepasst?: boolean
  children: ReactNode
}) {
  const [auf, setAuf] = useState(false)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-h-6 items-center gap-2">
        <span className="text-[12px] text-q-text-secondary">{titel}</span>
        {regler ? (
          <button
            type="button"
            aria-expanded={auf}
            onClick={() => setAuf(!auf)}
            title={auf ? "Regler zuklappen" : `Regler für ${titel}`}
            className="group/regler ml-auto flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-q-text-secondary transition-colors hover:text-foreground aria-expanded:text-foreground"
          >
            {angepasst ? (
              <span
                title="Angepasst"
                className="size-1.5 rounded-full bg-[#f0a050]"
              />
            ) : null}
            Regler
            <ChevronRight
              aria-hidden
              className={cn(
                "size-4 transition-transform duration-300 ease-out motion-reduce:transition-none",
                auf && "rotate-90 text-[#e87d0d]"
              )}
            />
          </button>
        ) : null}
      </div>
      <WeicheReihe>{children}</WeicheReihe>
      {regler ? (
        <div
          inert={!auf}
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
            auf ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
          )}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="mt-1 flex max-w-[34rem] flex-col gap-1.5 rounded-lg border border-white/8 bg-black/25 px-2.5 py-2">
              {regler}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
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

/** Eye colour (the irises) and nail polish of a DAZ figure (Hendrik 20.11.2026). K4 (21.11.2026): the eye
    tiles as wide as the make-up tiles, 1:1; the nail polish with pictures and its sliders (gloss). */
function AugenNaegel({
  wert,
  setze,
}: {
  wert: VorlageDaz
  setze: (patch: Partial<VorlageDaz>) => void
}) {
  const augen = useAugen((s) => s.liste)
  useEffect(augenLaden, [])
  const lackListe = useAussehen((s) => s.liste.naegel)
  useEffect(aussehenLaden, [])
  const fein = useFeinregler(wert, setze)
  const lacke: AussehenEintrag[] = lackListe?.length
    ? lackListe
    : LACKE.map(([name, farbe]) => ({ id: farbe, name, farbe }))
  const eigen = !!wert.naegel && !lacke.some((l) => l.id === wert.naegel)
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-white/8 bg-white/[0.02] p-2.5">
      <AussehenZeile titel="Augen">
        <AussehenKachel
          quadrat
          name="wie Figur"
          titel="Die Augen der Figur"
          an={!wert.augen}
          onClick={() => setze({ augen: undefined })}
        />
        {augen.map((a) => (
          <AussehenKachel
            key={a.id}
            quadrat
            name={a.name}
            titel={`${a.name} (${a.gruppe})`}
            bild={a.bild}
            an={wert.augen === a.id}
            onClick={() => setze({ augen: a.id })}
          />
        ))}
      </AussehenZeile>
      <AussehenZeile
        titel="Nagellack"
        regler={fein.da("naegel") ? fein.regler("naegel") : undefined}
        angepasst={fein.angepasst("naegel")}
      >
        <AussehenKachel
          name="natürlich"
          titel="Natürliche Nägel"
          an={!wert.naegel}
          onClick={() => setze({ naegel: undefined })}
        />
        {lacke.map((l) => (
          <AussehenKachel
            key={l.id}
            name={l.name}
            bild={l.bild}
            an={wert.naegel === l.id}
            onClick={() => setze({ naegel: l.id })}
            leer={<LackFeld farbe={l.farbe ?? l.id} />}
          />
        ))}
        {/* any other colour: the colour field */}
        <label
          title="Eigene Farbe"
          className={cn(
            "flex w-32 shrink-0 cursor-pointer flex-col overflow-hidden rounded-lg border transition-colors",
            eigen
              ? "border-[#e87d0d] bg-[#e87d0d]/15"
              : "border-white/10 bg-black/20 hover:border-[#e87d0d]/60"
          )}
        >
          <span className="relative flex aspect-[4/5] w-full items-center justify-center overflow-hidden">
            {eigen ? (
              <LackFeld farbe={wert.naegel ?? "#b0141e"} />
            ) : (
              <span className="size-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] opacity-80" />
            )}
            <input
              type="color"
              value={wert.naegel ?? "#b0141e"}
              onChange={(e) => setze({ naegel: e.target.value })}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </span>
          <span
            className={cn(
              "truncate px-1.5 py-1 text-[11px] leading-tight",
              eigen ? "text-foreground" : "text-q-text-secondary"
            )}
          >
            Eigene Farbe
          </span>
        </label>
      </AussehenZeile>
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
  /** a fine slider: where it belongs – lippen, naegel, haut (K4) */
  bereich?: string
}
type AussehenListe = Partial<
  Record<
    | "brauen"
    | "brauenform"
    | "lippen"
    | "makeup"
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

/** Eyebrows, lips, make-up, eyeliner, skin, head blends and body (Hendrik 20.11.2026): baked into the
    figure when the Vorlage is saved – a changed choice builds the figure anew (on the CPU, it lasts).
    K4 (21.11.2026): eyebrows (colour and form) and lips as pictures, the lips with their sliders (fullness,
    matt ↔ glossy), the skin's sliders (smooth ↔ pores, blush). */
function Aussehen({
  wert,
  setze,
}: {
  wert: VorlageDaz
  setze: (patch: Partial<VorlageDaz>) => void
}) {
  const liste = useAussehen((s) => s.liste)
  useEffect(aussehenLaden, [])
  const fein = useFeinregler(wert, setze)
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
  /** a colour of its own when a row has no picture: a round patch (with a gloss for glossy lips) */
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
  /** eyebrows, their form and the lips: pictures to pick (K4 Punkt 19) */
  const bilder = (
    titel: string,
    feld: "brauen" | "brauenform" | "lippen",
    ohne: string,
    regler?: string
  ) =>
    liste[feld]?.length ? (
      <AussehenZeile
        titel={titel}
        regler={regler && fein.da(regler) ? fein.regler(regler) : undefined}
        angepasst={regler ? fein.angepasst(regler) : false}
      >
        <AussehenKachel
          name={ohne}
          an={!wert[feld]}
          onClick={() => setze({ [feld]: undefined })}
        />
        {liste[feld].map((e) => (
          <AussehenKachel
            key={e.id}
            name={e.name}
            bild={e.bild}
            an={wert[feld] === e.id}
            onClick={() => setze({ [feld]: e.id })}
            leer={farbFeld(e)}
          />
        ))}
      </AussehenZeile>
    ) : null
  const farben = (titel: string, feld: "lidstrich", ohne: string) =>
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
            {farbFeld(e)}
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
    <AussehenKachel
      key={e.id}
      name={e.name}
      an={wert.makeup === e.id}
      bild={eigeneBilder[e.id] ?? e.bild}
      // the figure's own portrait: the eyes a little bigger in the middle of the tile
      bildKlasse={
        eigeneBilder[e.id] ? "origin-[50%_42%] scale-[1.3]" : undefined
      }
      leer={<span className="text-[10px] text-q-text-tertiary">{e.id}</span>}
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
    />
  )
  if (!Object.keys(liste).length) return null
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-white/8 bg-white/[0.02] p-2.5">
      {bilder("Brauen", "brauen", "wie Haar")}
      {bilder("Brauen-Form", "brauenform", "wie Figur")}
      {bilder("Lippen", "lippen", "natürlich", "lippen")}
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
          {/* one row per group: Eight's sets, Amelia complete, eyeshadow, blush, foundation (21.11.2026)
              – a row that does not fit scrolls sideways, softly, its tiles fading in and out */}
          {makeupGruppen.map(([gruppe, eintraege]) => (
            <div key={gruppe} className="flex min-w-0 flex-col gap-1">
              {gruppe ? (
                <span className="text-[11px] leading-tight text-q-text-tertiary">
                  {gruppe}
                </span>
              ) : null}
              <WeicheReihe>{eintraege.map(makeupKachel)}</WeicheReihe>
            </div>
          ))}
        </div>
      ) : null}
      {farben("Lidstrich", "lidstrich", "ohne")}
      {/* K4 Punkt 20: the skin – only what the DAZ skin gives (its fine structure, a blush layer) */}
      {fein.da("haut") ? (
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-q-text-secondary">Haut</span>
          <div className="flex max-w-[34rem] flex-col gap-1.5">
            {fein.regler("haut")}
          </div>
        </div>
      ) : null}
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

/** how wide the tiles fade in and out at the edges of a row that scrolls sideways */
const REIHE_RAND_PX = 56

/** A row that scrolls sideways when it does not fit (Aussehen, K1 Punkt 7): the wheel and a swipe
    move it softly, the tiles fade in and out at its edges; at either end the page scrolls on. */
function WeicheReihe({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [rand, setRand] = useState({ links: false, rechts: false })
  const messen = () => {
    const el = box.current
    if (!el) return
    const links = el.scrollLeft > 1
    const rechts = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setRand((r) =>
      r.links === links && r.rechts === rechts ? r : { links, rechts }
    )
  }
  useEffect(() => {
    const el = box.current
    if (!el) return
    messen()
    const beobachter = new ResizeObserver(() => messen())
    beobachter.observe(el)
    // the wheel moves the row towards a target, softly – several turns add up
    let ziel = el.scrollLeft
    let zuletzt = 0
    const rad = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return
      const weg = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
      // a sideways swipe (touchpad) scrolls by itself
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
      const max = el.scrollWidth - el.clientWidth
      if (performance.now() - zuletzt > 400) ziel = el.scrollLeft
      const kann = weg < 0 ? ziel > 0 : ziel < max - 1
      if (!kann) return
      e.preventDefault()
      zuletzt = performance.now()
      ziel = Math.min(max, Math.max(0, ziel + weg * 1.5))
      el.scrollTo({
        left: ziel,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      })
    }
    el.addEventListener("wheel", rad, { passive: false })
    return () => {
      beobachter.disconnect()
      el.removeEventListener("wheel", rad)
    }
  }, [])
  const maske = `linear-gradient(to right, transparent 0, #000 ${rand.links ? REIHE_RAND_PX : 0}px, #000 calc(100% - ${rand.rechts ? REIHE_RAND_PX : 0}px), transparent 100%)`
  return (
    <div
      ref={box}
      onScroll={messen}
      className="flex [scrollbar-width:none] gap-2 overflow-x-auto overscroll-x-contain [&::-webkit-scrollbar]:hidden"
      style={{ maskImage: maske, WebkitMaskImage: maske }}
    >
      {children}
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
  kopf,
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
  /** a band across the top of the picture, flush with the frame like the name below (the layer of a
      piece worn, Hendrik 21.11.2026) */
  kopf?: ReactNode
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
        <div className="pointer-events-none absolute inset-x-px top-px z-10 overflow-hidden rounded-t-[7px]">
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
/** The layer of a piece worn (Hendrik 21.11.2026, K1 Punkt 6): a band across the top of its tile,
    flush with the frame – at rest only the stack and a grey number on the left. Over it the stack
    turns white, the chosen number orange beside it, and the other layers fade in on the right (no
    movement, no grey box); the number under the mouse gets a light orange box. */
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
        "group/schicht pointer-events-auto flex h-6 items-center gap-1 bg-gradient-to-b from-black/80 to-black/45 pr-1 pl-1.5",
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
        className="size-3.5 shrink-0 text-white/45 transition-colors duration-200 group-hover/schicht:text-white"
      />
      {/* not worn: every number is in the row on the right – no number of its own here */}
      {frei ? null : (
        <span className="w-3 shrink-0 text-center text-[11px] leading-none font-bold text-white/45 tabular-nums transition-colors duration-200 group-hover/schicht:text-[#f0a050]">
          {wert}
        </span>
      )}
      <span
        className={cn(
          "ml-auto flex items-center gap-0.5 opacity-0 transition-opacity duration-200 group-focus-within/schicht:opacity-100 group-hover/schicht:opacity-100",
          frei && "group-hover/kachel:opacity-100"
        )}
      >
        {GW_SCHICHTEN.map((name, n) =>
          n === wert && !frei ? null : (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              title={`${frei ? "Anziehen in " : ""}Schicht ${n}: ${name}${n === vorschlag ? " (Vorschlag)" : ""} – eine höhere Schicht liegt weiter außen`}
              aria-label={`Schicht ${n}: ${name}`}
              className={cn(
                "flex h-5 min-w-5 items-center justify-center rounded px-1 text-[11px] leading-none font-bold text-white/80 tabular-nums transition-colors duration-150 hover:bg-[#f5b56a]/35 hover:text-white focus-visible:bg-[#f5b56a]/35 focus-visible:outline-none",
                n === vorschlag && "underline underline-offset-2"
              )}
            >
              {n}
            </button>
          )
        )}
      </span>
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
export function ArchivZeile({
  links,
  eintraege,
  onZurueck,
  onAlle,
}: {
  links?: ReactNode
  eintraege: ArchivEintrag[]
  onZurueck: (id: string) => void
  onAlle: () => void
}) {
  const [offen, setOffen] = useState(false)
  return (
    <div className="flex flex-col">
      {/* K4 Punkt 14 (21.11.2026): „Archiv“ left-aligned at the end of the list, the slider beside it */}
      <div className="flex min-h-7 items-center gap-6">
        <button
          type="button"
          aria-expanded={offen}
          onClick={() => setOffen(!offen)}
          title={
            eintraege.length
              ? "Die ausgeblendeten Teile zeigen – ein Klick auf eines holt es zurück"
              : "Noch nichts ausgeblendet – das Auge unter einem Bild legt es hierher"
          }
          className="group/archiv flex shrink-0 items-center gap-1 text-[12px] text-q-text-secondary transition-colors hover:text-foreground"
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
          {eintraege.length ? (
            <span className="text-white/40 tabular-nums">
              {eintraege.length}
            </span>
          ) : null}
        </button>
        {links ? <div className="min-w-0 flex-1">{links}</div> : null}
      </div>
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
              <span className="text-[11px] text-q-text-tertiary">
                Nichts im Archiv – das Auge unter einem Bild legt ein Teil
                hierher.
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
export function TeileKasten({ children }: { children: ReactNode }) {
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
    <div className="relative">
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
        className="max-h-[max(18rem,calc(100dvh-24rem))] [scrollbar-width:none] overflow-y-auto pt-0.5 pb-1 [&::-webkit-scrollbar]:hidden"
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

      {/* one list of everything – it scrolls on its own under the strip */}
      <TeileKasten>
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
