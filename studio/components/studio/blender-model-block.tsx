"use client"

/**
 * Leinwand-Baustein „Blender-Modell“ und seine Teile: Posen (PosenWahl, PoseGross, PosenReiter), Mimik
 * (MimikWahl, Daten aus blender/daz/mimik.json über die Brücke), Prüfen einer .blend-Datei und die Eingabe
 * BlenderModelInput. Wird von der Leinwand, dem Kleiderschrank und dem Blender Studio benutzt.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { PointerEvent, ReactNode, RefObject } from "react"
import {
  Check,
  EyeOff,
  FolderOpen,
  Link,
  Loader2,
  PersonStanding,
  Smile,
  RefreshCw,
  SlidersHorizontal,
  Star,
  Unlink,
  X,
} from "lucide-react"
import { create } from "zustand"

import { listBlenderModels, listDazPoses } from "@/generation/actions"
import { checkBlenderModel } from "@/generation/live-blender-client"

import { useFashionFlows } from "@/lib/studio/fashion-flow"
import type { FlowId } from "@/lib/studio/fashion-flow"
import type {
  FlowBlock,
  ModelChoice,
  ModelCheck,
  ModelGroup,
} from "@/lib/studio/fashion-flow"
import {
  mitVorlage,
  personAusgeblendet,
  personEigen,
  useBlenderVorlagen,
  vorlageFuer,
  vorlagenDatei,
  zeigtHaut,
} from "@/lib/studio/blender-vorlagen"
import type { BlenderVorlage } from "@/lib/studio/blender-vorlagen"
import { useEigenePosen } from "@/lib/studio/posen-namen"
import { usePersonenWahl } from "@/lib/studio/personen-wahl"
import { nachFavoriten, usePosenFavoriten } from "@/lib/studio/posen-favoriten"
import { useStyleFavoriten } from "@/lib/studio/style-favoriten"
import { cn } from "@/lib/utils"
import {
  ArchivKnopf,
  ArchivZeile,
  dazFsk18,
  useRutschen,
} from "./blender-modelle-daz"
import { Fsk18 } from "./fsk18"
import { ModellRaster } from "./modell-raster"
import { PoseName } from "./pose-name"

/** A new model: nothing left out yet. */
const START: Omit<ModelChoice, "pfad"> = { ausblenden: [] }

const ROLE_LABEL = {
  kleidung: "Kleidung",
  accessoire: "Accessoires",
  umgebung: "Umgebung",
} as const

type Answer = { fehler?: string }

/** A pose for DAZ figures (daz_posen in comfy-bruecke.py). */
export type DazPose = {
  gruppe: string
  name: string
  pfad: string
  bild?: string
  /** the right side of a pose without its own mirrored file (all Grundposen): Blender mirrors it
      („…duf#gespiegelt“), its picture is the left one, shown mirrored (Hendrik 19.11.2026) */
  spiegeln?: boolean
  /** own names (lib/studio/posen-namen.ts): where the pose's name is kept, and the file's name */
  schluessel?: string
  urname?: string
}

/** The little blocks beside the Blender-Modell block. */
type Seitenblock = "imbild" | "pose" | "mimik"

/** A face for DAZ figures (blender/daz/mimik.json, Kleidung-Shooting 20.11.2026). */
export type DazMimik = {
  id: string
  name: string
  gruppe: string
  text: string
  /** the small portrait (blender/daz/mimik_vorschau.py), where one was made */
  bild?: string
}

/** The faces, read once for every block (they change only with mimik.json). */
const useMimikListe = create<{ liste: DazMimik[]; geladen: boolean }>()(() => ({
  liste: [],
  geladen: false,
}))

function mimikLaden() {
  if (useMimikListe.getState().geladen) return
  useMimikListe.setState({ geladen: true })
  fetch("/api/goldener-workflow?mimik=1")
    .then((r) => r.json())
    .then((d: { mimik?: DazMimik[] }) =>
      useMimikListe.setState({ liste: Array.isArray(d.mimik) ? d.mimik : [] })
    )
    .catch(() => useMimikListe.setState({ geladen: false }))
}

/** The faces once loaded (for the line's info: the chosen one's name – eyes and mouth together as
    „Lächelnde Augen + Zartes Lächeln“). */
export function useMimikName(id?: string): string | undefined {
  const liste = useMimikListe((s) => s.liste)
  useEffect(mimikLaden, [])
  return id
    ? id
        .split("+")
        .map((teil) => liste.find((m) => m.id === teil)?.name ?? teil)
        .join(" + ")
    : undefined
}

/** The faces in the shape of poses (the id as `pfad`), so the pose parts show them: PosenReiter,
    PosenWahl, PoseGross – no mirrored pairs, so no L/R (Hendrik 21.11.2026). */
function mimikAlsPose(m: DazMimik): DazPose {
  return { gruppe: m.gruppe, name: m.name, pfad: m.id, bild: m.bild }
}
/** The faces as poses (loaded once). */
export function useMimikAlsPosen(): DazPose[] {
  const liste = useMimikListe((s) => s.liste)
  useEffect(mimikLaden, [])
  return useMemo(() => liste.map(mimikAlsPose), [liste])
}
/** The group shown: the one clicked, else the chosen face's, else the first. */
export function mimikGruppe(
  posen: DazPose[],
  gewaehlt?: string,
  wahl?: string | null
): string {
  // eyes and mouth together („flirtaugen05+flirtmund11“): the eyes' group
  const erster = gewaehlt?.split("+")[0]
  return (
    wahl ??
    posen.find((p) => p.pfad === erster)?.gruppe ??
    posen[0]?.gruppe ??
    ""
  )
}

/** Runde 3 (Hendrik 22.11.2026): eyes and mouth combine. A group „… Augen“ or „… Mund“ holds one part of
    a face; a chosen value joins the two parts with „+“ („flirtaugen05+flirtmund11“) – the DAZ scripts lay
    their recipes together (mimik_rezept in daz_gemeinsam.py). A single face, as saved before, stays one
    id. */
export type MimikTeil = "augen" | "mund"
export function mimikTeil(gruppe?: string): MimikTeil | null {
  return !gruppe
    ? null
    : / Augen$/.test(gruppe)
      ? "augen"
      : / Mund$/.test(gruppe)
        ? "mund"
        : null
}
/** a chosen value in its parts: a whole face (a set, or one of „AI erstellt“) – or eyes and/or mouth */
export function mimikTeile(
  posen: DazPose[],
  wert?: string
): { ganz?: string; augen?: string; mund?: string } {
  const teile: { ganz?: string; augen?: string; mund?: string } = {}
  for (const id of wert ? wert.split("+") : []) {
    const teil = mimikTeil(posen.find((p) => p.pfad === id)?.gruppe)
    if (teil) teile[teil] = id
    else teile.ganz = id
  }
  return teile
}
/** eyes and mouth as one value – neither: the plain face („neutral“) */
export function mimikVerbinden(augen?: string, mund?: string): string {
  return [augen, mund].filter(Boolean).join("+") || "neutral"
}
/** a group's name on the slider over the grid: „Flirt Set | nur Augen | nur Mund“ */
function mimikGruppenName(gruppe: string): string {
  const teil = mimikTeil(gruppe)
  if (teil) return teil === "augen" ? "nur Augen" : "nur Mund"
  return mimikArt(gruppe) === "Gekauftes Bundle" ? `${gruppe} Set` : gruppe
}
/** what a value does, in orange on the big portrait (Runde 3 Punkt 5): „Flirt Set“, „Flirt Augen“,
    „Flirt Mund“ or „Flirt Augen + Flirt Mund“ – only for the bought bundle */
export function mimikWirkung(
  posen: DazPose[],
  wert?: string
): string | undefined {
  const teile = mimikTeile(posen, wert)
  const gruppe = (id?: string) => posen.find((p) => p.pfad === id)?.gruppe
  if (teile.augen || teile.mund)
    return [gruppe(teile.augen), gruppe(teile.mund)].filter(Boolean).join(" + ")
  const g = gruppe(teile.ganz)
  return g && mimikArt(g) === "Gekauftes Bundle" ? `${g} Set` : undefined
}

/** The groups of a kind as a slider (Runde 3 Punkt 2: „Flirt Set | nur Augen | nur Mund“): all parts the
    same width, an orange bubble behind the chosen word slides along. */
function GruppenSchieber({
  gruppen,
  gruppe,
  klein,
  onGruppe,
}: {
  gruppen: string[]
  gruppe: string
  klein?: boolean
  onGruppe: (gruppe: string) => void
}) {
  const index = Math.max(0, gruppen.indexOf(gruppe))
  return (
    <div
      className="relative grid rounded-xl border border-white/10 bg-[#161616] p-0.5 shadow-lg"
      style={{
        gridTemplateColumns: `repeat(${gruppen.length}, minmax(0, 1fr))`,
      }}
    >
      <span
        aria-hidden
        className="absolute top-0.5 bottom-0.5 left-0.5 rounded-[10px] bg-[#e87d0d] transition-transform duration-300 ease-out"
        style={{
          width: `calc((100% - 4px) / ${gruppen.length})`,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {gruppen.map((g) => (
        <button
          key={g}
          type="button"
          aria-pressed={g === gruppe}
          onClick={() => onGruppe(g)}
          className={cn(
            "relative truncate rounded-[10px] px-2 font-bold transition-colors",
            klein ? "py-1 text-[12px]" : "py-1.5 text-[14px]",
            g === gruppe
              ? "text-white"
              : "text-q-text-secondary hover:text-foreground"
          )}
        >
          {mimikGruppenName(g)}
        </button>
      ))}
    </div>
  )
}

/** The faces in two kinds (Hendrik 21.11.2026): „AI erstellt“ – our own recipes (Mode, Verspielt,
    Gefühle, Animation) – and „Gekauftes Bundle“ – the bought P3D Flirtatious faces („Flirt“). The
    kinds are the tabs in the block's header; the groups of a kind sit over the small portraits. */
export const MIMIK_ARTEN = ["AI erstellt", "Gekauftes Bundle"] as const
export type MimikArt = (typeof MIMIK_ARTEN)[number]
export function mimikArt(gruppe: string): MimikArt {
  return gruppe === "Flirt" || gruppe.startsWith("Flirt ")
    ? "Gekauftes Bundle"
    : "AI erstellt"
}
/** A kind's first group – where its tab leads (the chosen face's group, when it is of that kind). */
export function mimikGruppeVonArt(
  posen: DazPose[],
  art: string,
  jetzt: string
): string {
  if (mimikArt(jetzt) === art) return jetzt
  return posen.find((p) => mimikArt(p.gruppe) === art)?.gruppe ?? jetzt
}

/** The face of a DAZ figure, built like the poses (Hendrik 21.11.2026): on the left the big portrait with
    its name above and its description under it – the face under the mouse, else the chosen one –, on the
    right the small portraits, three side by side (`PosenWahl quer`); a click chooses. No L/R: faces have no
    mirrored side. Its own switch "Gesichtsausdruck" in the block, under "Pose"; switched off, the figure
    keeps its own face.
    Runde 3 (Hendrik 22.11.2026): over the grid a slider of the kind's groups („Flirt Set | nur Augen | nur
    Mund“; the kinds stay in the block's header) – the grid scrolls up under it like the poses. Eyes and
    mouth combine: in „nur Augen“ and „nur Mund“ the first tile „Ablegen“ chooses nothing of that part; a
    set clears both parts, a part clears the set. On the big portrait in orange what works now („Flirt
    Augen + Flirt Mund“); eyes and mouth together show the eyes' portrait above, the mouth's below.
    `klein` (the Shots block's fold-out): no big portrait – the kinds, the slider and two tiles across. */
export function MimikWahl({
  gewaehlt,
  gruppe,
  disabled,
  klein,
  onGruppe,
  onWahl,
}: {
  gewaehlt?: string
  gruppe: string
  disabled?: boolean
  klein?: boolean
  onGruppe: (gruppe: string) => void
  onWahl: (id: string) => void
}) {
  const liste = useMimikListe((s) => s.liste)
  const posen = useMimikAlsPosen()
  // the face under the mouse – kept a moment after the mouse leaves a tile, so moving across the
  // gaps between tiles does not flicker back to the chosen one (as with the poses)
  const [unter, setUnter] = useState<DazPose | null>(null)
  const weg = useRef(0)
  const hover = (p: DazPose | null) => {
    window.clearTimeout(weg.current)
    if (p) setUnter(p)
    else weg.current = window.setTimeout(() => setUnter(null), 160)
  }
  useEffect(() => () => window.clearTimeout(weg.current), [])

  if (!posen.length)
    return (
      <span className="flex items-center gap-1.5 px-0.5 text-[11px] text-q-text-tertiary">
        <Loader2 className="size-3 animate-spin" />
        Die Ausdrücke werden geladen …
      </span>
    )
  const teile = mimikTeile(posen, gewaehlt)
  const teil = mimikTeil(gruppe)
  // the tile chosen in the group shown: the part there, else the whole face
  const hier = teil ? teile[teil] : teile.ganz
  const wahl = (id: string) =>
    onWahl(
      teil === "augen"
        ? mimikVerbinden(id, teile.mund)
        : teil === "mund"
          ? mimikVerbinden(teile.augen, id)
          : id
    )
  const ablegen = teil
    ? {
        text: (
          <span className="flex flex-col items-center gap-1">
            <X className="size-6 text-white/40" strokeWidth={1.75} />
            {teil === "augen" ? "keine Augen" : "kein Mund"}
          </span>
        ),
        name: "Ablegen",
        onWahl: () =>
          onWahl(
            teil === "augen"
              ? mimikVerbinden(undefined, teile.mund)
              : mimikVerbinden(teile.augen, undefined)
          ),
      }
    : undefined
  const art = mimikArt(gruppe)
  const gruppen = [
    ...new Set(
      posen.filter((p) => mimikArt(p.gruppe) === art).map((p) => p.gruppe)
    ),
  ]
  const schieber =
    gruppen.length > 1 ? (
      <GruppenSchieber
        gruppen={gruppen}
        gruppe={gruppe}
        klein={klein}
        onGruppe={onGruppe}
      />
    ) : null

  if (klein) {
    const arten = MIMIK_ARTEN.filter((a) =>
      posen.some((p) => mimikArt(p.gruppe) === a)
    )
    const wirkung = mimikWirkung(posen, gewaehlt)
    return (
      <div className="flex flex-col gap-1.5">
        {arten.length > 1 ? (
          <PosenReiter
            posen={arten.map((a) => ({ gruppe: a }))}
            gruppe={art}
            onGruppe={(a) => onGruppe(mimikGruppeVonArt(posen, a, gruppe))}
          />
        ) : null}
        {schieber}
        {wirkung ? (
          <span className="text-center text-[12px] font-bold text-[#f0a050]">
            {wirkung}
          </span>
        ) : null}
        <PosenWahl
          ohneReiter
          posen={posen}
          gewaehlt={hier}
          gruppe={gruppe}
          disabled={disabled}
          ohne={ablegen}
          onGruppe={onGruppe}
          onWahl={wahl}
        />
      </div>
    )
  }

  // the big portrait: the face under the mouse – a part under the mouse together with the other part
  // chosen –, else the chosen face
  const zeigt = (() => {
    if (unter) {
      const t = mimikTeil(unter.gruppe)
      return t === "augen"
        ? mimikVerbinden(unter.pfad, teile.mund)
        : t === "mund"
          ? mimikVerbinden(teile.augen, unter.pfad)
          : unter.pfad
    }
    return gewaehlt
  })()
  const zeigtTeile = mimikTeile(posen, zeigt)
  const pose = (id?: string) => posen.find((p) => p.pfad === id)
  const augen = pose(zeigtTeile.augen)
  const mund = pose(zeigtTeile.mund)
  const gross: DazPose | null =
    augen || mund
      ? {
          gruppe: (augen ?? mund)!.gruppe,
          name: [augen?.name, mund?.name].filter(Boolean).join(" + "),
          pfad: zeigt ?? "",
          bild: augen?.bild ?? mund?.bild,
        }
      : (pose(zeigtTeile.ganz) ?? null)
  const text = (zeigt ?? "")
    .split("+")
    .map((id) => liste.find((m) => m.id === id)?.text)
    .filter(Boolean)
    .join(" · ")
  const wirkung = mimikWirkung(posen, zeigt)
  return (
    <div className="flex gap-3">
      <div className="flex w-[286px] shrink-0 flex-col gap-3">
        <PoseGross
          pose={gross}
          posen={posen}
          leer="eigenes Gesicht"
          ohneBild="kein Bild"
          // eyes and mouth together: the mouth's portrait over the lower half (the same framing)
          inhalt={(p) => {
            const t = p ? mimikTeile(posen, p.pfad) : {}
            const unten = t.augen && t.mund ? pose(t.mund)?.bild : undefined
            return unten ? (
              // eslint-disable-next-line @next/next/no-img-element -- the mouth's own portrait
              <img
                src={unten}
                alt=""
                className="absolute inset-0 size-full [mask-image:linear-gradient(to_bottom,transparent_44%,#000_56%)] object-cover"
              />
            ) : null
          }}
          marke={wirkung}
        />
        <span className="min-h-[2lh] px-1 text-center text-[12px] leading-snug text-q-text-secondary">
          {text}
        </span>
      </div>
      {/* the slider lies over the grid's upper fade – the grid scrolls up under it like the poses */}
      <div className="relative">
        {schieber ? (
          <div className="absolute inset-x-0 top-0 z-10 pr-3">{schieber}</div>
        ) : null}
        <PosenWahl
          quer
          posen={posen}
          gewaehlt={hier}
          gruppe={gruppe}
          disabled={disabled}
          ohne={ablegen}
          onGruppe={onGruppe}
          onHover={hover}
          onWahl={wahl}
        />
      </div>
    </div>
  )
}

export function isDazPosen(value: unknown): value is { posen: DazPose[] } {
  return (
    !!value &&
    typeof value === "object" &&
    Array.isArray((value as { posen?: unknown }).posen)
  )
}

/** The people of the Blender library, Bibliothek/Blender/Personen (modell_sammlung in comfy-bruecke.py). */
export type SammlungModell = {
  name: string
  ordner: string
  blend: string
  /** the preview of an earlier check – missing, the block makes it (on the CPU, one after another) */
  vorschau?: string
}

export type Sammlung = {
  ordner: string
  ordner_kurz: string
  modelle: SammlungModell[]
}

export function isSammlung(value: unknown): value is Sammlung {
  return (
    !!value &&
    typeof value === "object" &&
    Array.isArray((value as Sammlung).modelle) &&
    typeof (value as Sammlung).ordner_kurz === "string"
  )
}

/** The small picture of one piece (teile_vorschau in Blender), next to the model's preview. */
export function teilBild(check: ModelCheck, name: string): string | undefined {
  const datei = check.teile?.[name]
  return datei
    ? check.vorschau.replace(/vorschau\.png(?=\?|$)/, datei)
    : undefined
}

/** How far the little blocks stand left of the Blender-Modell block (mr-14). */
const LUECKE = 56
const ORANGE = "#e87d0d"

/** A little block beside the Blender-Modell block, on its left. Verbindungen joins it to the line of its
    switch in the block. Pulled by its title it moves freely; where it was let go is kept (versatz:
    how far from its own place, in canvas units). */
function Knoten({
  id,
  titel,
  versatz,
  onVersatz,
  kette,
  breite = "w-72",
  kopfLinks,
  children,
}: {
  id: string
  titel: string
  versatz?: [number, number]
  onVersatz: (versatz: [number, number]) => void
  /** the chain at the top right: joined, the little block and the Blender block are one stiff piece –
      pulled by its title, the little block takes the Blender block along (onStarr) */
  kette?: {
    verbunden: boolean
    onWechsel: () => void
    onStarr?: (event: PointerEvent<HTMLElement>) => void
  }
  /** how wide the little block is (the DAZ poses lie across: big picture beside the grid) */
  breite?: string
  /** the header split in two: on the left this (the pose tabs, over the big picture), the title in the
      middle of the right part (Hendrik 19.11.2026) */
  kopfLinks?: { inhalt: ReactNode; breite: string }
  children: ReactNode
}) {
  const [zug, setZug] = useState<[number, number] | null>(null)
  const [dx, dy] = zug ?? versatz ?? [0, 0]
  function ziehen(event: PointerEvent<HTMLSpanElement>) {
    if (event.button !== 0) return
    if (kette?.verbunden && kette.onStarr) {
      // joined: the whole Blender block moves, this little block with it
      kette.onStarr(event)
      event.stopPropagation()
      return
    }
    // the canvas would pan or move the Blender block otherwise
    event.stopPropagation()
    event.preventDefault()
    const karte = event.currentTarget.closest<HTMLElement>(".group\\/block")
    const massstab = karte
      ? karte.getBoundingClientRect().width / karte.offsetWidth || 1
      : 1
    const start = [event.clientX, event.clientY]
    const basis = [dx, dy]
    let jetzt: [number, number] = [dx, dy]
    const bewegen = (e: globalThis.PointerEvent) => {
      jetzt = [
        Math.round(basis[0] + (e.clientX - start[0]) / massstab),
        Math.round(basis[1] + (e.clientY - start[1]) / massstab),
      ]
      setZug(jetzt)
    }
    const loslassen = () => {
      window.removeEventListener("pointermove", bewegen)
      window.removeEventListener("pointerup", loslassen)
      window.removeEventListener("pointercancel", loslassen)
      setZug(null)
      if (jetzt[0] !== basis[0] || jetzt[1] !== basis[1]) onVersatz(jetzt)
    }
    window.addEventListener("pointermove", bewegen)
    window.addEventListener("pointerup", loslassen)
    window.addEventListener("pointercancel", loslassen)
  }
  return (
    <div
      aria-label={titel}
      data-knoten={id}
      className={cn(
        // all at one shared place left of the block (its top right corner), moved by versatz – none
        // pushes another (Hendrik 20.11.2026)
        "absolute top-0 right-0 flex flex-col rounded-2xl border border-[#e87d0d]/60 bg-card/95 shadow-xl backdrop-blur-sm",
        breite
      )}
      style={
        dx || dy ? { transform: `translate(${dx}px, ${dy}px)` } : undefined
      }
    >
      <span
        onPointerDown={ziehen}
        title={
          kette?.verbunden && kette.onStarr
            ? "Ziehen: Feld und Blender-Modell gemeinsam verschieben"
            : "Ziehen, um das Feld zu verschieben"
        }
        className={cn(
          "flex h-12 shrink-0 touch-none items-center justify-center border-b border-white/8 text-q-caption-sm-medium font-semibold text-foreground",
          zug ? "cursor-grabbing" : "cursor-grab"
        )}
      >
        {kopfLinks ? (
          <>
            <span
              // the tabs are clicked, not pulled
              onPointerDown={(event) => event.stopPropagation()}
              className={cn(
                "flex h-full shrink-0 cursor-default items-center justify-center",
                kopfLinks.breite
              )}
            >
              {kopfLinks.inhalt}
            </span>
            <span className="flex flex-1 items-center justify-center text-[18px] font-extrabold">
              {titel}
            </span>
          </>
        ) : (
          titel
        )}
      </span>
      {kette ? (
        <button
          type="button"
          aria-pressed={kette.verbunden}
          aria-label={
            kette.verbunden
              ? `${titel} vom Blender-Modell lösen`
              : `${titel} wieder mit dem Blender-Modell verbinden`
          }
          title={
            kette.verbunden
              ? "Verbunden: Feld und Blender-Modell bewegen sich gemeinsam – klicken zum Lösen"
              : "Gelöst: Feld und Blender-Modell lassen sich einzeln verschieben – klicken zum Verbinden"
          }
          // the title bar moves the little block: a press here only flips the chain
          onPointerDown={(event) => event.stopPropagation()}
          onClick={kette.onWechsel}
          className={cn(
            "absolute top-2.5 right-2.5 flex size-7 items-center justify-center rounded-lg border transition-colors",
            // Hendrik 22.11.2026: linked = a strong orange link, unlinked = a strong white broken
            // one – both without background or border
            kette.verbunden
              ? "border-transparent text-[#ff8a1a] drop-shadow-[0_0_6px_rgba(232,125,13,0.7)] hover:bg-white/[0.06]"
              : "border-transparent text-white hover:bg-white/[0.06]"
          )}
        >
          {kette.verbunden ? (
            <Link className="size-4" strokeWidth={2.5} />
          ) : (
            <Unlink className="size-4" strokeWidth={2.5} />
          )}
        </button>
      ) : null}
      <div className="flex flex-col gap-2.5 p-2">{children}</div>
    </div>
  )
}

/** The solid orange lines from the little blocks on the left to the line of their switch in the
    block, a port at each end – like the links between blocks, in Blender's colour. Measured after
    every render and whenever a block changes its size (pictures loading, groups switched on). */
function Verbindungen({
  wurzel,
}: {
  wurzel: RefObject<HTMLDivElement | null>
}) {
  const svg = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    const root = wurzel.current
    const karte = root?.closest<HTMLElement>(".group\\/block")
    if (!root || !karte || !svg.current) return
    const messen = () => {
      const k = karte.getBoundingClientRect()
      const massstab = k.width / karte.offsetWidth || 1
      const teile: string[] = []
      for (const id of ["imbild", "pose", "mimik"]) {
        const zeile = root.querySelector(`[data-anker="${id}"]`)
        const knoten = root.querySelector(`[data-knoten="${id}"]`)
        if (!zeile || !knoten) continue
        const z = zeile.getBoundingClientRect()
        const n = knoten.getBoundingClientRect()
        // in the svg's own units: it starts LUECKE left of the block
        const x1 = (n.right - k.left) / massstab + LUECKE
        const y1 = (n.top - k.top) / massstab + 24
        const y2 = (z.top + z.height / 2 - k.top) / massstab
        const bogen = Math.max(28, Math.abs(LUECKE - x1) / 2)
        teile.push(
          `<path d="M ${x1} ${y1} C ${x1 + bogen} ${y1}, ${LUECKE - bogen} ${y2}, ${LUECKE} ${y2}" fill="none" stroke="${ORANGE}" stroke-width="2.5"/>`,
          `<circle cx="${x1}" cy="${y1}" r="6" fill="${ORANGE}"/>`,
          `<circle cx="${LUECKE}" cy="${y2}" r="6" fill="${ORANGE}"/>`
        )
      }
      if (svg.current) svg.current.innerHTML = teile.join("")
    }
    messen()
    const beobachter = new ResizeObserver(messen)
    beobachter.observe(karte)
    root.querySelectorAll("[data-knoten]").forEach((n) => beobachter.observe(n))
    // a little block being pulled: its transform changes with every move – the line goes along live
    const zug = new MutationObserver(messen)
    zug.observe(root, {
      subtree: true,
      attributes: true,
      attributeFilter: ["style"],
    })
    return () => {
      beobachter.disconnect()
      zug.disconnect()
    }
  })
  return (
    <svg
      ref={svg}
      aria-hidden
      className="pointer-events-none absolute top-0 right-full h-px overflow-visible"
      style={{ width: LUECKE }}
    />
  )
}

/** The pose a DAZ figure gets when the pose is switched on: the first standing one of the Grundposen. */
export function standardPose(posen: DazPose[]): string | undefined {
  const grund = posen.filter((p) => p.gruppe === "Grundposen")
  return (grund.find((p) => /standing/i.test(p.name)) ?? grund[0] ?? posen[0])
    ?.pfad
}

/** Mirrored poses come in pairs („07“ and „07 gespiegelt“): one tile, L the pose, R its mirror – a pair
    counts as one pose (Hendrik 19.11.2026). */
export function poseBasis(p: DazPose): string {
  return p.name.replace(/ gespiegelt$/, "")
}
function istGespiegelt(p: DazPose): boolean {
  return / gespiegelt$/.test(p.name)
}
/** L or R when the pose has a mirrored partner, else null */
export function poseSeite(p: DazPose, posen: DazPose[]): "L" | "R" | null {
  const partner = posen.some(
    (q) =>
      q.pfad !== p.pfad &&
      q.gruppe === p.gruppe &&
      poseBasis(q) === poseBasis(p) &&
      istGespiegelt(q) !== istGespiegelt(p)
  )
  return partner ? (istGespiegelt(p) ? "R" : "L") : null
}
/** the pose's name for the big picture: „07 · L“ for a pair */
export function poseTitel(p: DazPose, posen: DazPose[]): string {
  const seite = poseSeite(p, posen)
  return seite ? `${poseBasis(p)} · ${seite}` : p.name
}
/** the chosen pose's name, small under „Pose“ in the block (the poses may still be loading) */
function posenName(posen: DazPose[], pfad?: string): string | undefined {
  const p = posen.find((q) => q.pfad === pfad)
  return p ? poseTitel(p, posen) : undefined
}
type PosenPaar = { basis: string; l: DazPose; r?: DazPose }
/** the tiles of a group: a pair as one, in the order the poses come */
export function posenPaare(posen: DazPose[], gruppe: string): PosenPaar[] {
  const liste: { basis: string; l?: DazPose; r?: DazPose }[] = []
  const nach = new Map<string, { basis: string; l?: DazPose; r?: DazPose }>()
  for (const p of posen) {
    if (p.gruppe !== gruppe) continue
    const basis = poseBasis(p)
    let e = nach.get(basis)
    if (!e || (istGespiegelt(p) ? e.r : e.l)) {
      e = { basis }
      nach.set(basis, e)
      liste.push(e)
    }
    if (istGespiegelt(p)) e.r = p
    else e.l = p
  }
  return liste.map((e) =>
    e.l
      ? { basis: e.basis, l: e.l, r: e.r }
      : { basis: e.basis, l: e.r as DazPose }
  )
}
/** two poses that are the same pose, one of them mirrored */
function sindPartner(a: DazPose, b: DazPose): boolean {
  return (
    a.pfad !== b.pfad && a.gruppe === b.gruppe && poseBasis(a) === poseBasis(b)
  )
}

/** A pose's big picture as a card. From L to its mirrored R (and back) the whole card turns over –
    to the right for L, to the left for R – on top of everything beside it; another pose fades out
    while the new one fades in (Hendrik 19.11.2026; the first picture softly with `weich`). Fills its parent, which must not clip (relative, z-30).
    `flaeche`: the card's frame and background; `inhalt`: what lies on the card besides the picture. */
export function PoseBild({
  pose,
  posen,
  weich,
  flaeche,
  leer,
  inhalt,
}: {
  pose: DazPose | null
  posen: DazPose[]
  weich?: boolean
  flaeche: string
  /** shown on the card when the pose has no picture */
  leer?: ReactNode
  inhalt?: (pose: DazPose | null) => ReactNode
}) {
  const [stand, setStand] = useState<{
    jetzt: DazPose | null
    vorher: DazPose | null
    richtung: "l" | "r" | null
    /** a change has happened: the cards move (no fade on the very first picture without `weich`) */
    wechsel: boolean
  }>({ jetzt: pose, vorher: null, richtung: null, wechsel: false })
  if ((stand.jetzt?.pfad ?? null) !== (pose?.pfad ?? null)) {
    const flip = !!pose && !!stand.jetzt && sindPartner(pose, stand.jetzt)
    setStand({
      jetzt: pose,
      vorher: stand.jetzt,
      // turned the other way round than at first (Hendrik 19.11.2026)
      richtung:
        flip && pose ? (poseSeite(pose, posen) === "R" ? "l" : "r") : null,
      wechsel: true,
    })
  }
  const { vorher, richtung, wechsel } = stand
  const karte = (p: DazPose | null, klasse: string | false, key: string) => (
    <div
      key={key}
      className={cn(
        "absolute inset-0 flex items-center justify-center overflow-hidden",
        flaeche,
        klasse
      )}
    >
      {p?.bild ? (
        // eslint-disable-next-line @next/next/no-img-element -- the pose's own picture
        <img
          src={p.bild}
          alt=""
          className={cn(
            "absolute inset-0 size-full object-cover",
            p.spiegeln && "-scale-x-100"
          )}
        />
      ) : (
        leer
      )}
      {inhalt?.(p)}
    </div>
  )
  return (
    <>
      {vorher && wechsel
        ? karte(
            vorher,
            richtung ? `pose-flip pose-raus-${richtung}` : "pose-weg",
            `raus-${vorher.pfad}`
          )
        : null}
      {karte(
        pose,
        richtung
          ? `pose-flip pose-rein-${richtung}`
          : wechsel
            ? "pose-da"
            : !!weich && "pose-da",
        `rein-${pose?.pfad ?? ""}`
      )}
    </>
  )
}

/** One tile of the poses. A mirrored pair: under the mouse a soft frosted layer with a short, faint
    white line in the middle – a grey L on the left, a grey R on the right, without a box; the letter of
    the half under the mouse grows and lights up orange, its pose is shown big. A click takes that side
    and the layer goes away; an orange L (bottom left) or R (bottom right) always tells which side the
    tile shows (Hendrik 19.11.2026). */
function PoseKachel({
  paar,
  gewaehlt,
  disabled,
  breit,
  quer,
  favorit,
  onFavorit,
  onHover,
  onWahl,
}: {
  paar: PosenPaar
  gewaehlt?: string
  disabled?: boolean
  breit?: boolean
  quer?: boolean
  /** Runde 5 Q5: a favourite – a yellow star top right, the tile at the front of its group */
  favorit?: boolean
  onFavorit?: () => void
  onHover?: (pose: DazPose | null) => void
  onWahl: (pfad: string) => void
}) {
  const { l, r } = paar
  const [seite, setSeite] = useState<"L" | "R" | null>(null)
  // clicked: the layer stays away until the mouse leaves the tile
  const [geklickt, setGeklickt] = useState(false)
  const an = !!gewaehlt && (l.pfad === gewaehlt || r?.pfad === gewaehlt)
  const gezeigt = r && r.pfad === gewaehlt ? r : l
  const unter = seite === "R" && r ? r : seite === "L" ? l : gezeigt
  const zeigen = (s: "L" | "R" | null) => {
    if (s === seite) return
    setSeite(s)
    onHover?.(s === null ? null : s === "R" && r ? r : l)
  }
  return (
    <button
      type="button"
      aria-pressed={an}
      disabled={disabled}
      onClick={(e) => {
        setGeklickt(true)
        // the side where the click lands – not only the one the mouse moved over last
        const box = e.currentTarget.getBoundingClientRect()
        const links = e.clientX - box.left < box.width / 2
        // (by keyboard there is no position: the side shown)
        onWahl(!r || e.detail === 0 ? unter.pfad : links ? l.pfad : r.pfad)
      }}
      onPointerMove={
        r
          ? (e) => {
              const box = e.currentTarget.getBoundingClientRect()
              zeigen(e.clientX - box.left < box.width / 2 ? "L" : "R")
            }
          : undefined
      }
      onMouseEnter={r ? undefined : () => onHover?.(l)}
      onMouseLeave={() => {
        setGeklickt(false)
        if (r) zeigen(null)
        else onHover?.(null)
      }}
      title={r ? `${paar.basis} – links L, rechts R (gespiegelt)` : l.name}
      className={cn(
        "group/pose relative flex min-w-0 flex-col overflow-hidden rounded-md border transition-colors disabled:opacity-60",
        an
          ? "border-[#e87d0d] bg-[#e87d0d]/15"
          : "border-white/10 bg-black/20 hover:border-[#e87d0d]/60"
      )}
    >
      <span className="relative block aspect-square w-full shrink-0 bg-black/30">
        {gezeigt.bild ? (
          // eslint-disable-next-line @next/next/no-img-element -- the pose's own small picture
          <img
            src={gezeigt.bild}
            alt=""
            className={cn(
              "absolute inset-0 size-full object-cover",
              gezeigt.spiegeln && "-scale-x-100"
            )}
          />
        ) : null}
        {r ? (
          <>
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-0 flex bg-white/[0.08] opacity-0 backdrop-blur-[3px] transition-opacity duration-200",
                !geklickt && "group-hover/pose:opacity-100"
              )}
            >
              {(["L", "R"] as const).map((s) => (
                <span
                  key={s}
                  className="flex flex-1 items-center justify-center"
                >
                  <span
                    className={cn(
                      "text-[18px] font-black transition-all duration-200",
                      seite === s
                        ? "scale-150 text-[#f0a050] [text-shadow:0_0_10px_rgba(232,125,13,0.9)]"
                        : "text-white/45 [text-shadow:0_1px_2px_rgba(0,0,0,0.5)]"
                    )}
                  >
                    {s}
                  </span>
                </span>
              ))}
              {/* the middle: short and faint */}
              <span className="absolute top-1/2 left-1/2 h-1/3 w-px -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/35" />
            </span>
            {/* which side the tile shows: an orange L bottom left or R bottom right, no box */}
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute bottom-1 text-[13px] leading-none font-black text-[#f0a050] transition-opacity duration-200 [text-shadow:0_0_6px_rgba(0,0,0,0.85),0_0_10px_rgba(232,125,13,0.6)] group-hover/pose:opacity-0",
                gezeigt === r ? "right-1.5" : "left-1.5"
              )}
            >
              {gezeigt === r ? "R" : "L"}
            </span>
          </>
        ) : null}
      </span>
      <span
        className={cn(
          "truncate px-1 leading-tight text-q-text-secondary",
          breit
            ? "py-1 text-[12px]"
            : quer
              ? "h-5 py-0.5 text-[10px]"
              : "py-0.5 text-[10px]"
        )}
      >
        {r && an ? `${paar.basis} · ${gezeigt === r ? "R" : "L"}` : paar.basis}
      </span>
      {/* chosen: a clear orange frame inside the tile (Runde 3 Punkt 4) – drawn over the picture, so
          the tile keeps its size and nothing is cut at the grid's edge */}
      {an ? <WahlRahmen /> : null}
      {onFavorit ? (
        <FavoritStern
          an={!!favorit}
          name={r ? paar.basis : l.name}
          onKlick={onFavorit}
        />
      ) : null}
    </button>
  )
}

/** Runde 5 Q5 (Hendrik 26.11.2026): the favourite star top right of a pose or face tile – under the mouse
    a grey outlined star, a favourite a yellow one (always shown). A span, not a button: the tile is one. */
function FavoritStern({
  an,
  name,
  onKlick,
}: {
  an: boolean
  name: string
  onKlick: () => void
}) {
  const klick = (e: {
    stopPropagation: () => void
    preventDefault: () => void
  }) => {
    e.stopPropagation()
    e.preventDefault()
    onKlick()
  }
  return (
    <span
      role="button"
      tabIndex={0}
      aria-pressed={an}
      aria-label={an ? `${name}: Favorit entfernen` : `${name} als Favorit`}
      title={
        an
          ? "Favorit – Klick: wieder an die normale Stelle"
          : "Als Favorit nach vorn"
      }
      onClick={klick}
      onPointerMove={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") klick(e)
      }}
      className={cn(
        // Runde 5b V9: only the star, no background behind it
        "absolute top-1 right-1 z-20 flex size-6 items-center justify-center rounded-full transition-opacity duration-150 outline-none focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[#e87d0d]",
        an ? "opacity-100" : "opacity-0 group-hover/pose:opacity-100"
      )}
    >
      <Star
        aria-hidden
        className={cn(
          "size-4 transition-colors",
          an
            ? "fill-[#facc15] text-[#facc15] drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
            : "fill-transparent text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] hover:fill-white/25"
        )}
        strokeWidth={2}
      />
    </span>
  )
}

/** the frame of a chosen tile: 2 px orange, inside its border */
function WahlRahmen() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 rounded-md ring-2 ring-[#e87d0d] ring-inset"
    />
  )
}

/** The poses of a DAZ figure: a tab per group (Grundposen, Karate), under it their pictures – one click
    and the figure takes the pose. */
/** The pose groups (Grundposen, Karate) as tabs – in the Pose block big, over its big picture. */
export function PosenReiter({
  posen,
  gruppe,
  breit,
  gross,
  eng,
  onGruppe,
}: {
  /** the poses – or anything else in groups (the faces) */
  posen: { gruppe: string }[]
  gruppe: string
  breit?: boolean
  gross?: boolean
  /** with `gross`: many groups (the five of the faces) – a little smaller, so they fit the header */
  eng?: boolean
  onGruppe: (gruppe: string) => void
}) {
  const gruppen = [...new Set(posen.map((p) => p.gruppe))]
  if (!gruppen.length) return null
  return (
    <div
      className={cn(
        "grid grid-flow-col gap-1 rounded-lg border border-white/10 bg-black/20 p-0.5",
        gross && "auto-cols-max self-center rounded-xl"
      )}
    >
      {gruppen.map((g) => (
        <button
          key={g}
          type="button"
          onClick={() => onGruppe(g)}
          className={cn(
            "rounded-md transition-colors",
            gross
              ? eng
                ? "rounded-lg px-2.5 py-1 text-[14px] font-bold"
                : "rounded-lg px-4 py-1 text-[15px] font-bold"
              : breit
                ? "py-1.5 text-[14px] font-semibold"
                : "py-0.5 text-[11px]",
            // the library you are in: the strong orange of the Blender block (Hendrik 19.11.2026)
            g === gruppe
              ? "bg-[#e87d0d] font-semibold text-white"
              : "text-q-text-secondary hover:text-foreground"
          )}
        >
          {g}
        </button>
      ))}
    </div>
  )
}

export function PosenWahl({
  posen,
  gewaehlt,
  gruppe,
  disabled,
  breit,
  quer,
  ohne,
  ohneReiter,
  onGruppe,
  onHover,
  onWahl,
}: {
  posen: DazPose[]
  gewaehlt?: string
  gruppe: string
  disabled?: boolean
  /** no tabs over the grid – the caller shows the groups itself (the faces' slider) */
  ohneReiter?: boolean
  /** the Vorlagen editor: tabs bigger, the poses over the whole width */
  breit?: boolean
  /** the Pose block on the canvas: three poses side by side, two rows in full view; above and below
      half a row more, where they slide in and out softly – no tabs (the block shows them itself) */
  quer?: boolean
  /** a first tile „no pose“ (chosen while `gewaehlt` is empty); `name` under it (default „ohne Pose“ –
      the faces' parts: „Ablegen“) */
  ohne?: { text: ReactNode; name?: string; onWahl: () => void }
  onGruppe: (gruppe: string) => void
  /** the pose under the mouse (null: none) – the editor shows it big */
  onHover?: (pose: DazPose | null) => void
  onWahl: (pfad: string) => void
}) {
  // Runde 5 Q5: favourites first (newest first), the rest in their order – a tile glides to its new place
  const favoriten = usePosenFavoriten((s) => s.liste)
  const favoritUmschalten = usePosenFavoriten((s) => s.umschalten)
  const paare = nachFavoriten(
    posenPaare(posen, gruppe),
    (paar) => paar.l.pfad,
    favoriten
  )
  const rutschBox = useRutschen(
    `${gruppe}|${paare.map((paar) => paar.l.pfad).join("|")}`
  )
  const kacheln = (liste: PosenPaar[]) =>
    liste.map((paar) => (
      <div
        key={paar.l.pfad}
        data-rutsch={paar.l.pfad}
        className="flex min-w-0 flex-col"
      >
        <PoseKachel
          paar={paar}
          gewaehlt={gewaehlt}
          disabled={disabled}
          breit={breit}
          quer={quer}
          favorit={favoriten.includes(paar.l.pfad)}
          onFavorit={() => favoritUmschalten(paar.l.pfad)}
          onHover={onHover}
          onWahl={onWahl}
        />
      </div>
    ))
  if (!posen.length)
    return (
      <span className="flex items-center gap-1.5 px-0.5 text-[10px] text-q-text-tertiary">
        <Loader2 className="size-3 animate-spin" />
        Posen werden gelesen …
      </span>
    )
  return (
    <>
      {quer || ohneReiter ? null : (
        <PosenReiter
          posen={posen}
          gruppe={gruppe}
          breit={breit}
          onGruppe={onGruppe}
        />
      )}
      <div
        ref={rutschBox}
        data-posen-raster
        className={cn(
          // the wheel scrolls the poses only – at their end it does not go on to the canvas behind
          "grid gap-1.5 overscroll-contain",
          breit
            ? // its own scroll area: poses fade out at the top and in at the bottom
              "min-h-0 flex-1 [scrollbar-width:thin] auto-rows-max grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] content-start gap-2 overflow-y-auto [mask-image:linear-gradient(to_bottom,transparent,#000_1.5rem,#000_calc(100%-2.5rem),transparent)] py-4 pr-1"
            : quer
              ? // a tile is 140 px high: 2 rows (286 px) in full view, 44 px above and below for the
                // fade – it scrolls freely (Hendrik: smoother than snapping; the fade narrower)
                "h-[374px] [scrollbar-color:#e87d0d_rgba(255,255,255,0.08)] auto-rows-max grid-cols-[repeat(3,120px)] overflow-y-auto [mask-image:linear-gradient(to_bottom,transparent,#000_44px,#000_calc(100%-44px),transparent)] py-[44px] pr-1"
              : "max-h-[30rem] [scrollbar-color:#e87d0d_rgba(255,255,255,0.08)] grid-cols-2 overflow-y-auto pr-0.5"
        )}
      >
        {/* Runde 5 Q5: the favourites at place 1 – top left, even before „ohne Pose“ */}
        {kacheln(paare.filter((paar) => favoriten.includes(paar.l.pfad)))}
        {ohne ? (
          <button
            type="button"
            aria-pressed={!gewaehlt}
            disabled={disabled}
            onClick={ohne.onWahl}
            className={cn(
              "relative flex min-w-0 flex-col overflow-hidden rounded-md border transition-colors disabled:opacity-60",
              !gewaehlt
                ? "border-[#e87d0d] bg-[#e87d0d]/15"
                : "border-white/10 bg-black/20 hover:border-[#e87d0d]/60"
            )}
          >
            <span className="flex aspect-square w-full shrink-0 items-center justify-center px-2 text-center text-[12px] text-q-text-secondary">
              {ohne.text}
            </span>
            <span
              className={cn(
                "truncate px-1 leading-tight text-q-text-secondary",
                breit
                  ? "py-1 text-[12px]"
                  : quer
                    ? "h-5 py-0.5 text-[10px]"
                    : "py-0.5 text-[10px]"
              )}
            >
              {ohne.name ?? "ohne Pose"}
            </span>
            {!gewaehlt ? <WahlRahmen /> : null}
          </button>
        ) : null}
        {kacheln(paare.filter((paar) => !favoriten.includes(paar.l.pfad)))}
      </div>
    </>
  )
}

/** The big picture of a pose with its name and pencil above it – the pose under the mouse, else the
    chosen one, else the figure's own stance. Shared by every Blender menu (Hendrik 19.11.2026: one
    state everywhere): use this one instead of building another. `groesse` sets the picture's box
    (default 286 px, as high as two rows of `PosenWahl quer`). */
export function PoseGross({
  pose,
  posen,
  groesse = "size-[286px]",
  leer = "wie im Modell",
  ohneBild = "Grundhaltung",
  inhalt,
  marke,
}: {
  pose: DazPose | null
  posen: DazPose[]
  groesse?: string
  /** what lies on the card besides the picture (the faces: the mouth's portrait over the lower half) */
  inhalt?: (pose: DazPose | null) => ReactNode
  /** a word in orange at the bottom of the card, in the middle (the faces: „Flirt Augen + Flirt Mund“) */
  marke?: string
  /** the name shown without a pose */
  leer?: string
  /** on the card where there is no picture */
  ohneBild?: string
}) {
  return (
    <>
      {/* over the card its name (Hendrik 19.11.2026) – as high as the fade over the grid, so the card
          sits beside the two full rows */}
      <div className="flex h-[32px] items-end justify-center">
        {/* the name and a pencil to rename it – L or R is shown by the little tile */}
        <PoseName pose={pose} leer={leer} />
      </div>
      {/* exactly as high as the two rows of poses in full view, beside them; no clipping – a turning
          card lies over the poses */}
      <div aria-hidden className={cn("relative z-30 shrink-0", groesse)}>
        <PoseBild
          pose={pose}
          posen={posen}
          flaeche="rounded-lg border border-white/10 bg-[#161616]"
          leer={
            <span className="text-[12px] text-q-text-tertiary">{ohneBild}</span>
          }
          inhalt={inhalt}
        />
        {marke ? (
          <span className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-2">
            <span className="truncate rounded-full bg-[#e87d0d] px-3 py-1 text-[13px] font-bold text-white shadow-[0_2px_10px_rgba(0,0,0,0.6)]">
              {marke}
            </span>
          </span>
        ) : null}
      </div>
    </>
  )
}

/** One line of the block: a group (or the pose) and its switch – orange like Blender's bar. */
function Zeile({
  label,
  info,
  an,
  disabled,
  title,
  anker,
  icon: Icon,
  onChange,
}: {
  /** the line a little block on the left is joined to */
  anker?: string
  /** a line with its own picture (the pose): a little higher, a bigger switch */
  icon?: typeof PersonStanding
  label: string
  info?: string
  an: boolean
  disabled?: boolean
  title: string
  onChange: (an: boolean) => void
}) {
  const schalter = (
    <span
      aria-hidden
      className={cn(
        "relative shrink-0 rounded-full border transition-colors",
        Icon ? "h-6 w-11" : "h-5 w-9",
        an ? "border-[#e87d0d] bg-[#e87d0d]" : "border-white/20 bg-white/[0.06]"
      )}
    >
      <span
        className={cn(
          "absolute top-px left-px rounded-full transition-transform",
          Icon ? "size-5" : "size-4",
          an
            ? cn(Icon ? "translate-x-5" : "translate-x-4", "bg-black")
            : "bg-white/60"
        )}
      />
    </span>
  )
  return (
    <button
      type="button"
      role="switch"
      aria-checked={an}
      aria-label={label}
      data-anker={anker}
      disabled={disabled}
      title={title}
      onClick={() => onChange(!an)}
      className={cn(
        "flex items-center rounded-md px-1 text-left hover:bg-white/[0.04] disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent",
        Icon ? "mt-1 gap-3 py-2" : "gap-2 py-1"
      )}
    >
      {Icon ? (
        // the pose: a big figure, the word in the middle, on the right the pose's name and under it
        // the switch
        <>
          <span
            aria-hidden
            className={cn(
              "flex size-14 shrink-0 items-center justify-center rounded-xl border transition-colors",
              an
                ? "border-[#e87d0d]/60 bg-[#e87d0d]/15 text-[#f0a050]"
                : "border-white/10 bg-white/[0.04] text-q-text-secondary"
            )}
          >
            <Icon className="size-10" strokeWidth={2} />
          </span>
          {/* the word in the middle, under it what is chosen; the switch on the far right
              (Professor 20.11.2026) */}
          <span className="flex min-w-0 flex-1 flex-col items-center gap-0.5 text-center">
            <span className="text-[15px] font-semibold text-foreground">
              {label}
            </span>
            {info ? (
              <span className="max-w-full truncate text-[11px] text-q-text-secondary">
                {info}
              </span>
            ) : null}
          </span>
          {schalter}
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate text-[12px] text-q-text-secondary">
            {label}
          </span>
          {info ? (
            <span className="shrink-0 text-[11px] text-q-text-tertiary">
              {info}
            </span>
          ) : null}
          {schalter}
        </>
      )}
    </button>
  )
}

function fehlerOf(answer: unknown): string | undefined {
  const said = (answer as Answer | null)?.fehler
  return typeof said === "string" ? said : undefined
}

export function isCheck(value: unknown): value is ModelCheck {
  const check = value as ModelCheck | null
  return (
    !!check && Array.isArray(check.objekte) && typeof check.blend === "string"
  )
}

/**
 * Baustein „Blender-Modell“: a person and its Vorlage from „Modelle Kleiderschrank“ (tiles on top), the bridge
 * looks into its .blend; then which parts are rendered and which shots –
 * every angle × distance × height × light becomes one picture.
 */
/** The flow „Ordner öffnen“ in a Blender-Modell block came from – „Modelle Kleiderschrank“ shows a red
    arrow back to it (Hendrik 19.11.2026). */
export const useZurueckZu = create<{
  von: FlowId | null
  setVon: (von: FlowId | null) => void
}>()((set) => ({ von: null, setVon: (von) => set({ von }) }))
// another page than „Modelle Kleiderschrank“ opened (the arrow, the sidebar): the way back is used up
if (typeof window !== "undefined")
  useFashionFlows.subscribe((s, vorher) => {
    if (s.active !== vorher.active && s.active !== "blender-modelle")
      useZurueckZu.getState().setVon(null)
  })

/** A person of the library as the Vorlagen name it ("<folder>/<file>"). */
export const personVon = (m: SammlungModell) => `${m.ordner}/${m.blend}`

/** Own models without "Hendrik4K's" in front (it is in the folder name), the professor's shorter. */
export const kurzName = (name: string) =>
  name.replace(/^Professor – /, "Prof. ").replace(/^Hendrik4K's /, "")

/** The Vorlagen of one person in a row instead of the person tiles: held down and pulled, or turned
    with the mouse wheel, it moves left and right; a click marks one ("Vorlage übernehmen" takes it). */
function VorlagenLeiste({
  vorlagen,
  markiert,
  aktuell,
  bildVon,
  onMarkiere,
}: {
  vorlagen: BlenderVorlage[]
  markiert: string | null
  aktuell?: string
  bildVon: (v: BlenderVorlage) => string | undefined
  onMarkiere: (id: string) => void
}) {
  const leiste = useRef<HTMLDivElement>(null)
  const zug = useRef<{
    x: number
    links: number
    bewegt: boolean
    massstab: number
  } | null>(null)
  useEffect(() => {
    const el = leiste.current
    if (!el) return
    // the wheel turns the row – not the canvas' zoom behind it
    const rad = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return
      e.preventDefault()
      e.stopPropagation()
      el.scrollLeft +=
        Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    }
    el.addEventListener("wheel", rad, { passive: false })
    return () => el.removeEventListener("wheel", rad)
  }, [])
  return (
    <div
      ref={leiste}
      role="listbox"
      aria-label="Vorlagen"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        // the canvas would pan otherwise
        e.stopPropagation()
        const karte = e.currentTarget.closest<HTMLElement>(".group\\/block")
        zug.current = {
          x: e.clientX,
          links: e.currentTarget.scrollLeft,
          bewegt: false,
          massstab: karte
            ? karte.getBoundingClientRect().width / karte.offsetWidth || 1
            : 1,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const z = zug.current
        if (!z) return
        const dx = e.clientX - z.x
        if (Math.abs(dx) > 4) z.bewegt = true
        if (z.bewegt) e.currentTarget.scrollLeft = z.links - dx / z.massstab
      }}
      onPointerUp={(e) => {
        const z = zug.current
        zug.current = null
        if (!z || z.bewegt) return
        // a click, not a pull: the Vorlage under the pointer
        const ziel = document
          .elementFromPoint(e.clientX, e.clientY)
          ?.closest<HTMLElement>("[data-vorlage]")
        if (ziel?.dataset.vorlage) onMarkiere(ziel.dataset.vorlage)
      }}
      onPointerCancel={() => (zug.current = null)}
      className="flex cursor-grab touch-none [scrollbar-width:thin] gap-1.5 overflow-x-auto pb-1 select-none active:cursor-grabbing"
    >
      {vorlagen.map((v) => {
        const an = v.id === markiert
        const bild = bildVon(v)
        return (
          <div
            key={v.id}
            role="option"
            aria-selected={an}
            data-vorlage={v.id}
            title={`${v.name}${v.id === aktuell ? " – in diesem Baustein" : ""}`}
            className={cn(
              "flex w-26 shrink-0 flex-col overflow-hidden rounded-lg border transition-colors",
              an
                ? "border-[#e87d0d] bg-[#e87d0d]/15"
                : "border-white/10 bg-black/20 hover:border-[#e87d0d]/60"
            )}
          >
            {bild ? (
              <Fsk18 an={dazFsk18(v.daz) || zeigtHaut(v)} klein>
                {/* eslint-disable-next-line @next/next/no-img-element -- the Vorlage's own picture */}
                <img
                  src={bild}
                  alt=""
                  draggable={false}
                  className="aspect-[4/5] w-full bg-black/30 object-cover"
                />
              </Fsk18>
            ) : (
              <span className="aspect-[4/5] w-full bg-black/30" />
            )}
            <span
              className={cn(
                "flex items-center gap-1 truncate px-1.5 py-1 text-[12px] leading-tight",
                an ? "text-foreground" : "text-q-text-secondary"
              )}
            >
              {v.id === aktuell ? (
                <Check
                  className="size-3.5 shrink-0 text-[#e87d0d]"
                  strokeWidth={3}
                />
              ) : null}
              <span className="truncate">{v.name}</span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

export function BlenderModelInput({
  block,
  disabled,
  onPatch,
  onDrag,
  ohnePoseMimik = false,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
  /** moves the whole block on the canvas (like its title bar) – for the little blocks joined to it */
  onDrag?: (event: PointerEvent<HTMLElement>) => void
  /** AI Studio (Hendrik 22.11.2026): the block feeds Shots – pose and face are inputs of the Shots
      there, not here (their choice stays saved in the block) */
  ohnePoseMimik?: boolean
}) {
  const choice = block.modell
  const check = choice?.pruefung
  const [busy, setBusy] = useState<string | null>(null)
  const ladeNr = useRef(0)
  const [problem, setProblem] = useState<string | null>(null)
  const wurzel = useRef<HTMLDivElement>(null)
  // the people of the Blender library (Desktop link „Blender“) – read again whenever the list is opened, so a
  // model just put there shows up
  const [sammlung, setSammlung] = useState<Sammlung | null>(null)
  // die Liste kam nicht: meist ein Tab von vor dem letzten Neubau (alte Server-Action-IDs) – dann ein
  // Hinweis mit „Neu laden“ statt ewigem Laden (Hendrik 08.12.2026)
  const [sammlungFehlt, setSammlungFehlt] = useState(false)
  const sammlungLesen = (oeffnen = false) =>
    listBlenderModels(oeffnen)
      .then((answer) => {
        if (isSammlung(answer)) {
          setSammlung(answer)
          setSammlungFehlt(false)
        } else setSammlungFehlt(true)
      })
      .catch(() => setSammlungFehlt(true))
  useEffect(() => {
    void sammlungLesen()
  }, [])
  // DAZ figures: the poses from the DAZ library (Grundposen, Karate) – read when such a figure is chosen
  const dazFigur = choice?.pruefung?.daz ?? null
  const [posenRoh, setPosen] = useState<DazPose[]>([])
  // with the names given in the studio (the files stay as they are)
  const posen = useEigenePosen(posenRoh)
  const [posenGruppe, setPosenGruppe] = useState<string | null>(null)
  // the chosen face's name, for the line in the block
  const mimikName = useMimikName(choice?.mimik)
  // the faces in the pose parts, and the group shown in the Gesichtsausdruck block
  const mimikPosen = useMimikAlsPosen()
  const [mimikWahl, setMimikWahl] = useState<string | null>(null)
  // the pose under the mouse, shown big in the Pose block – kept a moment after the mouse leaves a
  // tile, so moving across the gaps between tiles does not flicker back to the chosen one
  const [poseUnter, setPoseUnter] = useState<DazPose | null>(null)
  const poseWeg = useRef(0)
  const poseHover = (p: DazPose | null) => {
    window.clearTimeout(poseWeg.current)
    if (p) setPoseUnter(p)
    else poseWeg.current = window.setTimeout(() => setPoseUnter(null), 160)
  }
  useEffect(() => () => window.clearTimeout(poseWeg.current), [])
  useEffect(() => {
    if (!dazFigur) return
    let aktuell = true
    listDazPoses(dazFigur)
      .then((answer) => {
        if (aktuell && isDazPosen(answer)) setPosen(answer.posen)
      })
      .catch(() => undefined)
    return () => {
      aktuell = false
    }
  }, [dazFigur])
  // preload: a person without a preview is checked once in the background (Blender on the CPU, one at
  // a time, like the check when choosing it) – then its tile shows the picture
  const [ohneBild, setOhneBild] = useState<string[]>([])
  const vorladen = useRef(false)
  useEffect(() => {
    if (!sammlung || disabled || vorladen.current) return
    const fehlt = sammlung.modelle.find(
      (m) => !m.vorschau && !ohneBild.includes(m.blend)
    )
    if (!fehlt) return
    vorladen.current = true
    checkBlenderModel({ pfad: fehlt.ordner, blend: fehlt.blend })
      .catch(() => undefined)
      .finally(() => {
        // tried once: without a picture now (an old bridge, a broken file) it is not tried again
        setOhneBild((alt) => [...alt, fehlt.blend])
        vorladen.current = false
        void sammlungLesen()
      })
  }, [sammlung, disabled, ohneBild])

  // the Vorlagen of „Modelle Kleiderschrank“: the block is linked to one of them (lib/studio/blender-vorlagen.ts)
  const vorlagen = useBlenderVorlagen((s) => s.vorlagen)
  const vorlagenGeladen = useBlenderVorlagen((s) => s.geladen)
  useEffect(() => {
    if (!useBlenderVorlagen.getState().geladen)
      void useBlenderVorlagen.getState().laden()
  }, [])
  // every person of the library starts with a standard Vorlage – once: a person whose Vorlagen were
  // all deleted stays away (the bridge's list stays as it is)
  const angelegt = useRef(false)
  useEffect(() => {
    if (!sammlung || !vorlagenGeladen || angelegt.current) return
    angelegt.current = true
    const { standardAnlegen } = useBlenderVorlagen.getState()
    void (async () => {
      for (const m of sammlung.modelle)
        if (
          !personAusgeblendet(personVon(m)) &&
          !vorlagen.some((v) => v.person === personVon(m))
        )
          await standardAnlegen({
            name: "Standard",
            person: personVon(m),
            personName: kurzName(m.name),
            pfad: m.ordner,
            // die Professorin: her derived file with the suit in pieces (no picture of it yet)
            blend: vorlagenDatei(personVon(m), m.blend),
            ausblenden: [],
            ...(m.vorschau && vorlagenDatei(personVon(m), m.blend) === m.blend
              ? { vorschau: m.vorschau }
              : {}),
          }).catch(() => undefined)
    })()
  }, [sammlung, vorlagenGeladen, vorlagen])
  const aktuell = vorlagen.find((v) => v.id === choice?.vorlage)
  // Runde 5d: the Vorlage taken for each person, per flow and block – the person's tile shows it again
  const flowId = useFashionFlows((s) => s.active)
  const wahlKey = `${flowId}:${block.id}`
  const gemerkt = usePersonenWahl((s) => s.je[wahlKey])
  useEffect(() => {
    if (aktuell)
      usePersonenWahl.getState().merken(wahlKey, aktuell.person, aktuell.id)
  }, [wahlKey, aktuell])
  // a Tutorial's figure chosen by file before the Vorlagen links itself once to its Vorlage
  // (version 15 of the workshop) – the series render it anew from there
  useEffect(() => {
    if (!vorlagenGeladen || !choice?.vorlageSuchen || disabled) return
    const neu = vorlageFuer(choice, vorlagen)
    if (neu) onPatch({ modell: neu, status: "idle", error: undefined })
  }, [vorlagenGeladen, vorlagen, choice, disabled, onPatch])
  const [waehlen, setWaehlen] = useState(false)
  const [markiert, setMarkiert] = useState<string | null>(null)
  // another Vorlage than the block's is marked: the button takes it over (green)
  const anders = waehlen && !!markiert && markiert !== choice?.vorlage

  // where a little block on the left was moved to – only the layout: the renders stay as they are.
  // Unlinked (chain), it remembers where the block stood: moving the block then leaves it in place.
  const frei = choice?.knotenFrei
  const versatzVon = (id: Seitenblock): [number, number] | undefined => {
    const v = choice?.knoten?.[id]
    const anker = frei?.[id]
    if (!anker) return v
    return [
      (v?.[0] ?? 0) + anker[0] - block.x,
      (v?.[1] ?? 0) + anker[1] - block.y,
    ]
  }
  const verschieben = (id: Seitenblock, versatz: [number, number]) =>
    choice &&
    onPatch({
      modell: {
        ...choice,
        knoten: { ...choice.knoten, [id]: versatz },
        ...(frei?.[id]
          ? { knotenFrei: { ...frei, [id]: [block.x, block.y] } }
          : {}),
      },
    })
  /** the chain: unlinked, the little block stays where it is on the canvas; linked again, it moves
      along from where it stands now */
  const kette = (id: Seitenblock) => {
    if (!choice) return
    const rest = { ...frei }
    delete rest[id]
    onPatch({
      modell: frei?.[id]
        ? {
            ...choice,
            knoten: { ...choice.knoten, [id]: versatzVon(id) ?? [0, 0] },
            knotenFrei: rest,
          }
        : { ...choice, knotenFrei: { ...rest, [id]: [block.x, block.y] } },
    })
  }

  const set = (patch: Partial<ModelChoice>) =>
    choice &&
    onPatch({
      modell: { ...choice, ...patch },
      status: "idle",
      error: undefined,
    })

  /** reads the model; with `basis` (a Vorlage taken over) the block keeps the Vorlage's folder and
      file – the check only adds what is in it */
  async function load(pfad: string, blend?: string, basis?: ModelChoice) {
    setProblem(null)
    setBusy("Blender schaut in die Datei …")
    const nr = ++ladeNr.current
    try {
      const answer = await checkBlenderModel({ pfad, blend })
      if (nr !== ladeNr.current) return // abgebrochen
      const said = fehlerOf(answer)
      if (said || !isCheck(answer)) {
        setProblem(said ?? "Die Datei ließ sich nicht prüfen.")
        return
      }
      if (basis) {
        onPatch({
          modell: {
            ...basis,
            pruefung: answer,
            pruefKey: `${basis.pfad}/${basis.blend}`,
          },
          status: "idle",
          error: undefined,
        })
        return
      }
      const same = choice && choice.pfad === answer.ordner
      onPatch({
        modell: {
          ...START,
          ...(same ? choice : {}),
          pfad: answer.ordner,
          blend: answer.blend,
          pruefung: answer,
          // a folder chosen by hand: no longer linked to a Vorlage
          vorlage: undefined,
          pruefKey: undefined,
          // only names that are still in the file
          ausblenden: (same ? (choice.ausblenden ?? []) : []).filter((name) =>
            answer.objekte.some((o) => o.name === name)
          ),
        },
        status: "idle",
        error: undefined,
      })
    } catch {
      if (nr === ladeNr.current)
        setProblem("Keine Verbindung zur Brücke – läuft das Studio?")
    } finally {
      if (nr === ladeNr.current) setBusy(null)
    }
  }
  /** das Warten auf Blender abbrechen: das Ergebnis wird verworfen, der Baustein bleibt wie er war */
  function abbrechen() {
    ladeNr.current++
    setBusy(null)
  }

  /** a Vorlage taken over: what it says, read by Blender – another person starts with its own pose */
  async function vorlageNehmen(v: BlenderVorlage) {
    const gleich = aktuell?.person === v.person
    const basis = mitVorlage(
      {
        ...START,
        ...(choice ?? {}),
        pfad: v.pfad,
        ...(gleich
          ? {}
          : {
              poseEigen: false,
              pose: undefined,
              dazPose: undefined,
              knoten: choice?.knoten,
            }),
      },
      v
    )
    await load(v.pfad, v.blend, basis)
  }

  // the Vorlage changed in „Modelle Kleiderschrank“ (another file): read the model anew – once per file
  const versucht = useRef(new Set<string>())
  useEffect(() => {
    if (!choice?.vorlage || !choice.blend || busy || disabled) return
    const k = `${choice.pfad}/${choice.blend}`
    if (choice.pruefKey === k || versucht.current.has(k)) return
    versucht.current.add(k)
    void load(choice.pfad, choice.blend, choice)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load reads the choice it is given
  }, [choice, busy, disabled])

  // A little block switched on (again) in the block lands at its own place left of the block – at the
  // top, else under whatever already stands there – not where it was pulled to last time, and it moves
  // no other one (Hendrik 20.11.2026). While it is on, it can be pulled anywhere. Only switching it on
  // does this, never opening the page.
  const neuPlatzieren = useRef(new Set<Seitenblock>())
  const knotenFrisch = (id: Seitenblock) => {
    neuPlatzieren.current.add(id)
    const knoten = { ...choice?.knoten }
    delete knoten[id]
    const knotenFrei = { ...choice?.knotenFrei }
    delete knotenFrei[id]
    return { knoten, knotenFrei }
  }
  const posenDa = posenRoh.length > 0
  useLayoutEffect(() => {
    const platz = wurzel.current?.querySelector<HTMLElement>(
      "[data-knoten-platz]"
    )
    if (!choice || !platz) return
    const ids = ["imbild", "pose", "mimik"] as const
    const element = (id: Seitenblock) =>
      platz.querySelector<HTMLElement>(`:scope > [data-knoten="${id}"]`)
    const knoten = { ...choice.knoten }
    let geaendert = false
    // saved before 20.11.2026: the little blocks stood in a column, each under the ones before it –
    // add that once, so every block stays where Hendrik put it (the poses must be read first: their
    // block was that tall)
    if (choice.knotenLage !== 2) {
      if (choice.pruefung?.daz && element("pose") && !posenDa) return
      let oben = 0
      for (const id of ids) {
        const el = element(id)
        if (!el) continue
        if (oben) {
          const [x, y] = knoten[id] ?? [0, 0]
          knoten[id] = [x, y + oben]
        }
        oben += el.offsetHeight + 16
      }
      // nothing beside the block yet: nothing to carry over (marked once one is there)
      geaendert = oben > 0
    }
    const neu = [...neuPlatzieren.current].filter((id) => element(id))
    for (const id of neu) {
      neuPlatzieren.current.delete(id)
      const el = element(id)!
      const breite = el.offsetWidth
      const hoehe = el.offsetHeight
      // the others as they stand now, measured from the shared place (right edge, top)
      const andere = ids
        .filter((o) => o !== id && element(o) && !neuPlatzieren.current.has(o))
        .map((o) => {
          const v = knoten[o]
          const anker = choice.knotenFrei?.[o]
          const [dx, dy] = anker
            ? [
                (v?.[0] ?? 0) + anker[0] - block.x,
                (v?.[1] ?? 0) + anker[1] - block.y,
              ]
            : (v ?? [0, 0])
          const e = element(o)!
          return { l: dx - e.offsetWidth, r: dx, o: dy, u: dy + e.offsetHeight }
        })
      const abstand = 16
      const frei = (y: number) =>
        andere.every(
          (a) =>
            a.l >= abstand ||
            a.r <= -breite - abstand ||
            a.o >= y + hoehe + abstand ||
            a.u <= y - abstand
        )
      const y =
        [0, ...andere.map((a) => a.u + abstand)]
          .filter((wert) => wert >= 0)
          .sort((p, q) => p - q)
          .find(frei) ?? 0
      knoten[id] = [0, y]
      geaendert = true
    }
    if (geaendert) onPatch({ modell: { ...choice, knoten, knotenLage: 2 } })
  })

  /** „Ordner öffnen“ while choosing a Vorlage: „Modelle Kleiderschrank“ opens with the person – and a way back */
  const anpassen = (person: string) => {
    useBlenderVorlagen.getState().setPerson(person)
    useZurueckZu.getState().setVon(useFashionFlows.getState().active)
    useFashionFlows.getState().setActive("blender-modelle")
  }

  // the people that have a Vorlage – in the library's order, DAZ figures dressed in „Modelle Kleiderschrank“ after them
  const personen = [
    ...new Set([
      ...(sammlung?.modelle.map(personVon) ?? []),
      ...vorlagen.map((v) => v.person),
    ]),
  ].filter(
    (p) => !personAusgeblendet(p) && vorlagen.some((v) => v.person === p)
  )
  // Punkt 9 (Hendrik 22.11.2026, Runde 4): people hidden in this flow's block – they wait in its archive
  const personenAus = block.personenAus ?? []
  const [archivOffen, setArchivOffen] = useState(false)
  // Hendrik 09.12.2026: Styles marked with the star in „Modelle Kleiderschrank“ stand in front – their
  // person among the first 4 tiles, the newest marked first
  const styleFavoriten = useStyleFavoriten((s) => s.liste)
  const favoritPlatz = (person: string) => {
    const i = styleFavoriten.findIndex((id) =>
      vorlagen.some((v) => v.id === id && v.person === person)
    )
    return i < 0 ? Number.POSITIVE_INFINITY : i
  }
  const sichtbarePersonen = personen
    .filter((p) => !personenAus.includes(p))
    .map((p, i) => ({ p, i, platz: favoritPlatz(p) }))
    .sort((a, b) =>
      a.platz === b.platz ? a.i - b.i : a.platz < b.platz ? -1 : 1
    )
    .map(({ p }) => p)
  const vorlagenVon = (person: string) =>
    nachFavoriten(
      vorlagen.filter((v) => v.person === person),
      (v) => v.id,
      styleFavoriten
    )
  const standardVon = (person: string) =>
    vorlagenVon(person).find((v) => v.standard) ?? vorlagenVon(person)[0]
  const personBild = (person: string) =>
    personEigen(person)?.bild ??
    sammlung?.modelle.find((m) => personVon(m) === person)?.vorschau ??
    standardVon(person)?.vorschau
  const vorlageBild = (v: BlenderVorlage) => v.vorschau ?? personBild(v.person)
  /** Runde 5b V7 / 5d: the Style a person's tile shows and takes – the chosen one for the chosen person; for
      another one the Vorlage last taken for it in this block (Runde 5d fix: before, the one rendered last showed
      and was taken – switching back to the Professorin brought another Style); never taken: the standard, or
      while it has no picture the one rendered last */
  const kachelVorlage = (person: string) => {
    if (aktuell?.person === person) return aktuell
    const eigene = vorlagenVon(person)
    const zuletzt = eigene.find((v) => v.id === gemerkt?.[person])
    if (zuletzt) return zuletzt
    // a marked Style (the list puts it first) before the standard
    if (eigene[0] && styleFavoriten.includes(eigene[0].id)) return eigene[0]
    const standard = standardVon(person)
    if (standard?.vorschau) return standard
    const mitBild = eigene
      .filter((v) => v.vorschau)
      .sort((a, b) => b.zeit - a.zeit)
    return mitBild[0] ?? standard
  }
  const archivPersonen = personen
    .filter((p) => personenAus.includes(p))
    .map((p) => ({
      id: p,
      name: standardVon(p)?.personName ?? p,
      bild: personBild(p) ?? null,
    }))
  const legacy = sammlung?.modelle.find(
    (m) => m.ordner === check?.ordner && m.blend === check?.blend
  )
  const gewaehltePerson =
    aktuell?.person ?? (legacy ? personVon(legacy) : undefined)
  // Hendrik 08.12.2026: „Umgebung im Bild“ und das Laden stehen über den Personen – `mitte` kommt dorthin
  const sammlungMit = (mitte: ReactNode) =>
    sammlung ? (
      // the people as tiles with their preview – one click takes the Style the tile shows (V7);
      // "Vorlage wählen" shows the person's Vorlagen in a row instead
      <div className="flex flex-col gap-1">
        {/* Runde 5b V8: „Archiv“ top left, level with the „Bild“ label; opened, it shows under the pictures */}
        {!waehlen && archivPersonen.length ? (
          <ArchivKnopf
            offen={archivOffen}
            zahl={archivPersonen.length}
            onOffen={setArchivOffen}
            className="relative z-10 -mt-[31px] h-8 self-start"
          />
        ) : null}
        {waehlen && gewaehltePerson ? (
          // on the line of the „Bild“ output (Hendrik 19.11.2026): „Modelle Kleiderschrank“ with this person
          <button
            type="button"
            onClick={() => anpassen(gewaehltePerson)}
            title="In „Modelle Kleiderschrank“ öffnen: Kleidung, Farben, Haare, Pose – ein roter Pfeil führt hierher zurück"
            className="relative z-10 -mt-[31px] flex h-8 w-40 items-center gap-2 self-start rounded-md border border-[#e87d0d]/50 bg-black/40 px-2.5 text-[12px] font-medium text-[#f0a050] transition-colors hover:border-[#e87d0d] hover:bg-[#e87d0d]/15 hover:text-white"
          >
            <FolderOpen className="size-4.5 shrink-0" />
            Ordner öffnen
          </button>
        ) : null}
        {mitte}
        {waehlen && gewaehltePerson ? (
          <VorlagenLeiste
            vorlagen={vorlagenVon(gewaehltePerson)}
            markiert={markiert}
            aktuell={aktuell?.id}
            bildVon={vorlageBild}
            onMarkiere={setMarkiert}
          />
        ) : sichtbarePersonen.length ? (
          // big tiles like the Vorlagen row (Hendrik 19.11.2026) – Hendrik 09.12.2026: 2 × 2 visible, the
          // others roll in with the wheel (ModellRaster)
          <ModellRaster>
            {sichtbarePersonen.map((person) => {
              const an = person === gewaehltePerson
              const standard = kachelVorlage(person)
              const bild = standard?.vorschau ?? personBild(person)
              const ohne = sammlung.modelle.find((m) => personVon(m) === person)
              return (
                <div key={person} className="group/person relative min-w-0">
                  <button
                    type="button"
                    aria-pressed={an}
                    disabled={disabled || !!busy || !standard}
                    onClick={() =>
                      !an && standard && void vorlageNehmen(standard)
                    }
                    title={`${standard?.personName ?? person} – Vorlage „${standard?.name ?? ""}“`}
                    className={cn(
                      "flex w-full min-w-0 flex-col overflow-hidden rounded-lg border text-left transition-colors disabled:opacity-60",
                      an
                        ? "border-[#e87d0d] bg-[#e87d0d]/15"
                        : "border-white/10 bg-black/20 hover:border-[#e87d0d]/60"
                    )}
                  >
                    {bild ? (
                      <Fsk18
                        an={
                          !!standard?.vorschau &&
                          (dazFsk18(standard.daz) || zeigtHaut(standard))
                        }
                        klein
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- the bridge's own preview */}
                        <img
                          src={bild}
                          alt=""
                          className="aspect-[4/5] w-full bg-black/30 object-cover"
                        />
                      </Fsk18>
                    ) : (
                      <span className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-1 bg-black/30 px-1 text-center text-[10px] text-q-text-tertiary">
                        {ohne && !ohneBild.includes(ohne.blend) ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin text-[#e87d0d]" />
                            Vorschau entsteht
                          </>
                        ) : (
                          "keine Vorschau"
                        )}
                      </span>
                    )}
                    <span
                      className={cn(
                        "truncate px-1.5 py-1 text-[12px] leading-tight",
                        an ? "text-foreground" : "text-q-text-secondary"
                      )}
                    >
                      {standard?.personName ?? person}
                    </span>
                  </button>
                  {/* Punkt 9: like a piece of clothing – a bar slides up from the bottom edge, „Ausblenden“
                    puts the person into this flow's archive (the chosen one stays) */}
                  {!an && !disabled ? (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-9 overflow-hidden rounded-b-lg">
                      <div className="flex size-full translate-y-full bg-[#161616] transition-transform duration-300 ease-out group-focus-within/person:translate-y-0 group-hover/person:translate-y-0">
                        <button
                          type="button"
                          onClick={() =>
                            onPatch({ personenAus: [...personenAus, person] })
                          }
                          title={`„${standard?.personName ?? person}“ in diesem Ablauf ausblenden – das Archiv über „Vorlage wählen“ holt sie zurück`}
                          aria-label="Ausblenden"
                          className="pointer-events-auto flex flex-1 items-center justify-center gap-1.5 text-[11px] text-white transition-colors hover:bg-red-600 hover:text-black"
                        >
                          <EyeOff className="size-4.5" />
                          Ausblenden
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              )
            })}
          </ModellRaster>
        ) : personen.length ? (
          <span className="text-q-caption-sm-regular text-q-text-tertiary">
            Alle Personen sind in diesem Ablauf ausgeblendet – im Archiv
            zurückholen.
          </span>
        ) : (
          <span className="text-q-caption-sm-regular text-q-text-tertiary">
            {vorlagenGeladen
              ? "Noch keine Person mit Vorlage – in „Modelle Kleiderschrank“ anlegen oder Modelle in den Ordner legen."
              : "Vorlagen werden gelesen …"}
          </span>
        )}
        {/* Punkt 9: over „Vorlage wählen“ the archive of the people hidden in this flow – only while there are some */}
        {!waehlen && archivPersonen.length ? (
          <ArchivZeile
            ohneKopf
            offen={archivOffen}
            eintraege={archivPersonen}
            onZurueck={(id) =>
              onPatch({ personenAus: personenAus.filter((p) => p !== id) })
            }
            onAlle={() => onPatch({ personenAus: [] })}
          />
        ) : null}
        {gewaehltePerson ? (
          <button
            type="button"
            disabled={disabled || !!busy}
            onClick={() => {
              if (!waehlen) {
                setMarkiert(aktuell?.id ?? null)
                setWaehlen(true)
                return
              }
              const v = vorlagen.find((x) => x.id === markiert)
              setWaehlen(false)
              if (v && v.id !== aktuell?.id) void vorlageNehmen(v)
            }}
            title={
              anders
                ? "Die markierte Vorlage in diesen Baustein übernehmen"
                : waehlen
                  ? "Die Vorlagen wieder schließen – es bleibt, wie es ist"
                  : "Die Vorlagen dieser Person zeigen – angezogen und mit Pose aus „Modelle Kleiderschrank“"
            }
            className={cn(
              "flex items-center justify-center gap-2 rounded-md border px-2 py-1.5 text-[12px] transition-colors disabled:opacity-50",
              anders
                ? "border-primary bg-primary font-semibold text-black hover:brightness-110"
                : "border-white/10 bg-black/30 text-foreground hover:border-[#e87d0d]/60"
            )}
          >
            {anders ? (
              <Check className="size-4" strokeWidth={3} />
            ) : waehlen ? (
              <X className="size-4" />
            ) : (
              <SlidersHorizontal className="size-4" />
            )}
            {/* Hendrik 19.11.2026: nothing else marked – „Vorlagen schließen“; another one – green „übernehmen“ */}
            {anders
              ? "Vorlage übernehmen"
              : waehlen
                ? "Vorlagen schließen"
                : "Vorlage wählen"}
          </button>
        ) : null}
      </div>
    ) : null

  // what the block is doing (reading a Vorlage's model) – a folder of its own comes in through the
  // „+“ on the „Modelle Kleiderschrank“ page (Hendrik 19.11.2026), not here
  const busyZeile = busy ? (
    // der Ladekreis: darüberfahren zeigt ein X, ein Klick bricht das Warten ab (Hendrik 08.12.2026)
    <span className="flex items-center gap-2 text-q-caption-sm-regular text-q-text-secondary">
      <button
        type="button"
        onClick={abbrechen}
        title="Laden abbrechen"
        aria-label="Laden abbrechen"
        className="group/laden relative flex size-5 shrink-0 items-center justify-center rounded-full hover:bg-red-500/15"
      >
        <Loader2 className="size-4 animate-spin text-[#e87d0d] transition-opacity group-hover/laden:opacity-0" />
        <X className="absolute size-3.5 text-red-400 opacity-0 transition-opacity group-hover/laden:opacity-100" />
      </button>
      {busy}
    </span>
  ) : null
  const neuLadenZeile =
    !sammlung && sammlungFehlt ? (
      <span className="flex items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-2 py-1.5 text-q-caption-sm-regular text-amber-100">
        <span className="min-w-0 flex-1">
          Die Personen ließen sich nicht laden – meist wurde das Studio neu
          gebaut. Bitte die Seite neu laden.
        </span>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="flex shrink-0 items-center gap-1 rounded-md border border-white/15 px-2 py-1 text-[12px] text-foreground hover:bg-white/10"
        >
          <RefreshCw className="size-3.5" />
          Neu laden
        </button>
      </span>
    ) : null
  const oben = (inhalt: ReactNode) =>
    sammlung ? (
      sammlungMit(inhalt)
    ) : (
      <>
        {neuLadenZeile}
        {inhalt}
      </>
    )

  if (!choice || !check)
    return (
      <div className="flex flex-col gap-2">
        {oben(busyZeile)}
        {problem ? (
          <p className="text-q-caption-sm-regular text-red-400">{problem}</p>
        ) : null}
      </div>
    )

  const hidden = new Set(choice.ausblenden ?? [])
  // what is always worn (the bikini under the Professorin's suit) is no choice – Blender keeps it on
  const meshes = check.objekte.filter((o) => o.typ === "mesh" && !o.immer_an)
  // clothes and accessories come from the Vorlage (Hendrik 19.11.2026) – only the room a model brings
  // along is switched here; a model chosen by hand without a Vorlage still has all three
  const parts = (
    choice.vorlage
      ? (["umgebung"] as const)
      : (["kleidung", "accessoire", "umgebung"] as const)
  )
    .map((rolle) => ({
      rolle,
      objekte: meshes.filter((o) => o.rolle === rolle),
    }))
    .filter((group) => group.objekte.length)
  const aus = new Set<ModelGroup>(choice.aus ?? [])
  const poseAn = !ohnePoseMimik && !!(choice.pose || choice.dazPose)
  const mimikAn = !ohnePoseMimik && !!check.daz && !!choice.mimik
  const mimikGruppeJetzt = mimikGruppe(mimikPosen, choice.mimik, mimikWahl)
  const posenGruppeJetzt =
    posenGruppe ??
    posen.find((p) => p.pfad === choice.dazPose)?.gruppe ??
    "Grundposen"
  // the Pose block: back to the Vorlage's pose (with DAZ poses under the big picture)
  const vorlagePose =
    aktuell && choice.poseEigen ? (
      <button
        type="button"
        disabled={disabled}
        onClick={() =>
          set({
            poseEigen: false,
            pose: aktuell.pose,
            dazPose: aktuell.dazPose,
          })
        }
        title="Die Pose wieder aus der Vorlage nehmen"
        className="flex items-center justify-center gap-1 rounded-md border border-white/10 py-1 text-[10px] text-q-text-secondary hover:border-[#e87d0d]/60 hover:text-foreground disabled:opacity-50"
      >
        <RefreshCw className="size-3" />
        Pose der Vorlage „{aktuell.name}“
      </button>
    ) : null
  const offen = parts.filter((group) => !aus.has(group.rolle))

  return (
    <div ref={wurzel} className="flex flex-col gap-2.5">
      {oben(
        <>
          {parts.length ? (
            <div className="flex flex-col gap-1">
              {parts.map((group) => {
                const an = !aus.has(group.rolle)
                return (
                  <Zeile
                    key={group.rolle}
                    anker={
                      group.rolle === offen[0]?.rolle ? "imbild" : undefined
                    }
                    label={`${ROLE_LABEL[group.rolle]} im Bild`}
                    an={an}
                    disabled={disabled}
                    title={
                      an
                        ? `${ROLE_LABEL[group.rolle]} ausschalten – nichts davon kommt ins Bild`
                        : `${ROLE_LABEL[group.rolle]} einschalten – links daneben auswählen, was ins Bild kommt`
                    }
                    onChange={(next) =>
                      set({
                        aus: next
                          ? [...aus].filter((r) => r !== group.rolle)
                          : [...aus, group.rolle],
                        // the first group on: "Im Bild" appears – at its own place again
                        ...(next && !offen.length
                          ? knotenFrisch("imbild")
                          : {}),
                      })
                    }
                  />
                )
              })}
            </div>
          ) : null}
          {busyZeile}
        </>
      )}
      {check.fehlt.length ? (
        <span
          className="text-q-caption-sm-regular text-red-400"
          title={check.fehlt.join("\n")}
        >
          {check.fehlt.length} Textur{check.fehlt.length > 1 ? "en" : ""} der
          Figur fehlen
        </span>
      ) : null}
      {problem ? (
        <p className="text-q-caption-sm-regular text-red-400">{problem}</p>
      ) : null}

      {parts.length || check.rig ? (
        <div className="flex flex-col gap-1">
          {ohnePoseMimik ? (
            <span className="px-0.5 text-[10px] leading-tight text-q-text-tertiary">
              Pose und Gesichtsausdruck stellst du im Baustein „Shots“ ein.
            </span>
          ) : null}
          {ohnePoseMimik ? null : (
            <Zeile
              anker="pose"
              icon={PersonStanding}
              label="Pose"
              info={
                // a DAZ figure: the chosen pose small under the word, like the face (Professor 20.11.2026)
                check.daz
                  ? poseAn
                    ? posenName(posen, choice.dazPose)
                    : "Grundhaltung"
                  : check.arme_locker
                    ? choice.pose
                      ? "Arme locker"
                      : "wie im Modell"
                    : "keine im Modell"
              }
              an={poseAn}
              disabled={disabled || !(check.arme_locker || check.daz)}
              title={
                check.daz || check.arme_locker
                  ? "Pose einschalten – links daneben auswählen"
                  : "In diesem Modell sind keine Posen gespeichert, und sein Rig lässt sich nicht von hier aus bewegen."
              }
              onChange={(next) =>
                // set here, the pose belongs to this scene: the Vorlage's pose no longer replaces it
                set({
                  poseEigen: !!choice.vorlage,
                  ...(!next
                    ? { pose: undefined, dazPose: undefined }
                    : check.daz
                      ? { dazPose: aktuell?.dazPose ?? standardPose(posen) }
                      : { pose: "locker" }),
                  ...(next ? knotenFrisch("pose") : {}),
                })
              }
            />
          )}
          {check.daz && !ohnePoseMimik ? (
            <Zeile
              anker="mimik"
              icon={Smile}
              label="Gesichtsausdruck"
              info={mimikName}
              an={mimikAn}
              disabled={disabled}
              title={
                mimikAn
                  ? "Gesichtsausdruck ausschalten – die Figur behält ihr eigenes Gesicht"
                  : "Gesichtsausdruck einschalten – links daneben auswählen"
              }
              onChange={(next) =>
                set({
                  mimik: next ? (choice.mimik ?? "neutral") : undefined,
                  ...(next ? knotenFrisch("mimik") : {}),
                })
              }
            />
          ) : null}
        </div>
      ) : null}

      {offen.length || poseAn || mimikAn ? (
        // the choices beside the block, on its left: a little block of their own each – "Im Bild" and
        // "Pose" – joined to it by a solid orange line (Blender's colour). "Im Bild" grows downwards with
        // every group switched on.
        <>
          <Verbindungen wurzel={wurzel} />
          {/* the column itself lets the pointer through (the little blocks may be pulled far away from
              it, the empty room must still pan the canvas – Hendrik 19.11.2026), only the blocks catch it */}
          <div
            data-knoten-platz
            className="pointer-events-none absolute top-10 right-full mr-14 size-0 *:pointer-events-auto"
          >
            {offen.length ? (
              <Knoten
                id="imbild"
                titel="Im Bild"
                versatz={versatzVon("imbild")}
                onVersatz={(v) => verschieben("imbild", v)}
                kette={{
                  verbunden: !frei?.imbild,
                  onWechsel: () => kette("imbild"),
                  onStarr: onDrag,
                }}
              >
                {offen.map((group) => (
                  <section key={group.rolle} className="flex flex-col gap-1">
                    <span className="px-0.5 text-[10px] font-semibold tracking-wide text-[#f0a050] uppercase">
                      {ROLE_LABEL[group.rolle]}
                    </span>
                    {group.objekte.map((o) => {
                      const an = !hidden.has(o.name)
                      const bild = teilBild(check, o.name)
                      return (
                        <button
                          key={o.name}
                          type="button"
                          role="checkbox"
                          aria-checked={an}
                          disabled={disabled}
                          title={o.materialien?.join(", ")}
                          onClick={() =>
                            set({
                              ausblenden: an
                                ? [...hidden, o.name]
                                : [...hidden].filter((n) => n !== o.name),
                            })
                          }
                          className={cn(
                            "flex items-center gap-2 rounded-lg border p-1 text-left transition-colors disabled:opacity-50",
                            an
                              ? "border-[#e87d0d]/50 bg-[#e87d0d]/10"
                              : "border-white/8 bg-black/20 hover:border-white/20"
                          )}
                        >
                          {bild ? (
                            // eslint-disable-next-line @next/next/no-img-element -- the bridge's own preview
                            <img
                              src={bild}
                              alt=""
                              className={cn(
                                "size-14 shrink-0 rounded-md bg-black/30 object-contain",
                                !an && "opacity-40"
                              )}
                            />
                          ) : (
                            <span className="flex size-14 shrink-0 items-center justify-center rounded-md bg-black/30 text-[9px] text-q-text-tertiary">
                              kein Bild
                            </span>
                          )}
                          <span
                            className={cn(
                              "min-w-0 flex-1 truncate text-[11px]",
                              an ? "text-foreground" : "text-q-text-tertiary"
                            )}
                          >
                            {o.titel ?? o.name.replace(/_Geo$/i, "")}
                          </span>
                          <span
                            aria-hidden
                            className={cn(
                              "flex size-4 shrink-0 items-center justify-center rounded border",
                              an
                                ? "border-[#e87d0d] bg-[#e87d0d] text-black"
                                : "border-white/25"
                            )}
                          >
                            {an ? (
                              <Check className="size-3" strokeWidth={3} />
                            ) : null}
                          </span>
                        </button>
                      )
                    })}
                    {group.rolle === "umgebung" ? (
                      <span className="px-0.5 text-[10px] leading-tight text-q-text-tertiary">
                        Bei grauem Hintergrund (z. B. in den Lichtstufen) bleibt
                        die Umgebung immer weg.
                      </span>
                    ) : null}
                  </section>
                ))}
                {offen.length && !check.teile ? (
                  <button
                    type="button"
                    disabled={disabled || !!busy}
                    onClick={() => void load(check.ordner, check.blend)}
                    className="flex items-center justify-center gap-1 rounded-md border border-white/10 py-1 text-[10px] text-q-text-secondary hover:text-foreground disabled:opacity-50"
                  >
                    <RefreshCw
                      className={cn("size-3", busy && "animate-spin")}
                    />
                    Neu einlesen für die Bilder
                  </button>
                ) : null}
              </Knoten>
            ) : null}
            {poseAn ? (
              <Knoten
                id="pose"
                // no count – only the switch matters (Hendrik 19.11.2026)
                titel={check.daz ? "Posen" : "Pose"}
                breite={check.daz ? "w-max" : undefined}
                kopfLinks={
                  check.daz && posen.length
                    ? {
                        breite: "w-[294px] pl-2",
                        inhalt: (
                          <PosenReiter
                            gross
                            posen={posen}
                            gruppe={posenGruppeJetzt}
                            onGruppe={setPosenGruppe}
                          />
                        ),
                      }
                    : undefined
                }
                versatz={versatzVon("pose")}
                onVersatz={(v) => verschieben("pose", v)}
                kette={{
                  verbunden: !frei?.pose,
                  onWechsel: () => kette("pose"),
                  onStarr: onDrag,
                }}
              >
                {check.daz ? null : vorlagePose}
                {check.daz ? (
                  // across: on the left over the big picture the tabs, under it the Vorlage's pose; on
                  // the right the poses to choose from
                  <div className="flex gap-3">
                    <div className="flex w-[286px] shrink-0 flex-col gap-3">
                      {/* the name over the picture takes the room of the fade over the grid (the tabs are
                          in the header now) */}
                      <PoseGross
                        posen={posen}
                        pose={
                          poseUnter ??
                          posen.find((p) => p.pfad === choice.dazPose) ??
                          null
                        }
                      />
                      {vorlagePose}
                    </div>
                    <PosenWahl
                      quer
                      posen={posen}
                      gewaehlt={choice.dazPose}
                      gruppe={posenGruppeJetzt}
                      disabled={disabled}
                      onGruppe={setPosenGruppe}
                      onHover={poseHover}
                      onWahl={(pfad) =>
                        set({ dazPose: pfad, poseEigen: !!choice.vorlage })
                      }
                    />
                  </div>
                ) : (
                  <>
                    <span className="flex items-center gap-2 rounded-lg border border-[#e87d0d]/50 bg-[#e87d0d]/10 p-1.5 text-[11px] text-foreground">
                      <span className="min-w-0 flex-1">
                        Arme locker hängen lassen
                      </span>
                      <span className="flex size-4 shrink-0 items-center justify-center rounded border border-[#e87d0d] bg-[#e87d0d] text-black">
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                    </span>
                    <span className="px-0.5 text-[10px] leading-tight text-q-text-tertiary">
                      Statt der A- oder T-Haltung des Modells. Weitere Posen
                      sind in dieser Datei nicht gespeichert.
                    </span>
                  </>
                )}
              </Knoten>
            ) : null}
            {mimikAn ? (
              <Knoten
                id="mimik"
                titel="Gesichtsausdruck"
                // built like the Pose block: the groups over the big portrait, the small ones beside it
                // (Hendrik 21.11.2026)
                breite="w-max"
                kopfLinks={
                  mimikPosen.length
                    ? {
                        // the two kinds: „AI erstellt“ and „Gekauftes Bundle“ (Hendrik 21.11.2026)
                        breite: "w-[384px] pl-2",
                        inhalt: (
                          <PosenReiter
                            gross
                            posen={MIMIK_ARTEN.filter((art) =>
                              mimikPosen.some((p) => mimikArt(p.gruppe) === art)
                            ).map((art) => ({ gruppe: art }))}
                            gruppe={mimikArt(mimikGruppeJetzt)}
                            onGruppe={(art) =>
                              setMimikWahl(
                                mimikGruppeVonArt(
                                  mimikPosen,
                                  art,
                                  mimikGruppeJetzt
                                )
                              )
                            }
                          />
                        ),
                      }
                    : undefined
                }
                versatz={versatzVon("mimik")}
                onVersatz={(v) => verschieben("mimik", v)}
                kette={{
                  verbunden: !frei?.mimik,
                  onWechsel: () => kette("mimik"),
                  onStarr: onDrag,
                }}
              >
                <MimikWahl
                  gewaehlt={choice.mimik}
                  gruppe={mimikGruppeJetzt}
                  disabled={disabled}
                  onGruppe={setMimikWahl}
                  onWahl={(mimik) => set({ mimik })}
                />
              </Knoten>
            ) : null}
          </div>
        </>
      ) : null}

      {block.error ? (
        <p className="text-q-caption-sm-regular text-red-400">{block.error}</p>
      ) : null}
      <p className="text-q-caption-sm-regular text-q-text-tertiary">
        Die Puppe für den Baustein „Shots“ – dort stehen die Aufnahmen.
      </p>
    </div>
  )
}
