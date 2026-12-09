"use client"

/* eslint-disable @next/next/no-img-element -- local previews bypass the image proxy */

/**
 * „Modelle Kleiderschrank“: Vorlagen (angezogene Personen) anlegen und bearbeiten – Figur, Kleidung, Aussehen,
 * Pose, Licht – mit Vorschau aus Blender. Die Teile stehen in blender-modelle-daz.tsx (DAZ-Kleidung, Aussehen),
 * blender-modelle-teile.tsx (Teile eines Blender-Modells), blender-modelle-stoff.tsx (Stoff, Nahansicht) und
 * blender-modelle-gesicht.tsx (Gesichts-Vorschau). Gespeichert über app/api/blender-vorlagen.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Star,
  Trash2,
  User,
  X,
} from "lucide-react"

import {
  cancelBlenderModel,
  chooseBlenderModelFolder,
  listBlenderModels,
  listDazPoses,
  loadBlenderModelStatus,
  startBlenderModel,
} from "@/generation/actions"
import {
  checkBlenderModel,
} from "@/generation/live-blender-client"
import type { ModelCheck } from "@/lib/studio/fashion-flow"
import { KLEIDERSCHRANK_NAME, useFashionFlows } from "@/lib/studio/fashion-flow"
import { useKleiderschrankLauf } from "@/lib/studio/kleiderschrank-lauf"
import { useStyleFavoriten } from "@/lib/studio/style-favoriten"
import {
  auswahlSchluessel,
  personAusgeblendet,
  personEigen,
  useBlenderVorlagen,
  vorlageBenutzt,
  vorlagenDatei,
  zeigtHaut,
} from "@/lib/studio/blender-vorlagen"
import type { BlenderVorlage, VorlageDaz } from "@/lib/studio/blender-vorlagen"
import {
  GW_STANDARD,
  gwBibFuerFigur,
  gwFamilie,
  gwFigurAuftrag,
  gwStandardFarben,
  gwTestmotiv,
} from "@/lib/studio/goldener-workflow"
import type { GwBibliothek } from "@/lib/studio/goldener-workflow"
import { useEigenePosen } from "@/lib/studio/posen-namen"
import { mitPaaren } from "@/lib/studio/professorin-kleidung"
import { cn } from "@/lib/utils"
import {
  AussehenKoerper,
  BodyTransformer,
  DazAnziehen,
  DazAussehen,
  dazBedeckung,
  dazFsk18,
  istSet,
  ohneSets,
  useSeitwaertsZiehen,
} from "./blender-modelle-daz"
import {
  ABBRECHEN_PILLE,
  GesichtVorschau,
  LiveRenderSchalter,
} from "./blender-modelle-gesicht"
import {
  NahBild,
  StoffMenue,
  useNahbild,
  useNahModus,
} from "./blender-modelle-stoff"
import { TeileAnziehen, teileVon } from "./blender-modelle-teile"
import {
  MAUS_TITEL,
  gleicheKamera,
  useMausKamera,
  useSpeedFigur,
} from "./maus-kamera"
import type { MausKamera } from "./maus-kamera"
import { Fsk18, useFsk18Fest } from "./fsk18"
import { StyleStern } from "./style-stern"
// Hendrik 26.11.2026: the „NO FAB!“ penguin is no longer shown (no-fab.tsx removed 28.11.2026) – her pairs keep her dressed
import {
  PosenWahl,
  PoseGross,
  isCheck,
  isDazPosen,
  isSammlung,
  kurzName,
  personVon,
  useZurueckZu,
} from "./blender-model-block"
import type { DazPose, Sammlung } from "./blender-model-block"
import { warte } from "@/lib/studio/helfer"

const ORANGE = "#e87d0d"

/** the unsaved draft of the Vorlage being edited, kept over a reload */
const ENTWURF_KEY = "ki.blender-vorlage-entwurf"

/** What is being edited: a Vorlage (its id) or a new one (no id yet). */
type Entwurf = Omit<BlenderVorlage, "id" | "zeit"> & { id?: string }

/** DAZ figures dressed here are named after their character file: "daz:<.duf>" */
const DAZ = "daz:"

/** the Goldener Workflow's route: its library and its figure builder (art "vorlage") */
const GW_API = "/api/goldener-workflow"
async function gwRuf<T>(init?: RequestInit, frage = ""): Promise<T> {
  const antwort = await fetch(`${GW_API}${frage}`, {
    cache: "no-store",
    ...init,
  })
  const daten = (await antwort.json().catch(() => ({}))) as T & {
    error?: string
  }
  if (!antwort.ok)
    throw new Error(daten.error ?? "Das Blender Studio antwortet nicht.")
  return daten
}

/**
 * „Blender-Modelle“ (a fixed entry under Workflows, Hendrik 19.11.2026): the persons of the Blender
 * library and their Vorlagen. A Vorlage says what the person wears and how it stands; the
 * Blender-Modell block of every workflow picks one and stays linked to it – „Speichern“ changes it
 * everywhere, „Als neue Vorlage“ keeps the old one and makes a variant.
 */
/** no poses yet – one array, so the names are not worked out again on every render */
const KEINE_POSEN: DazPose[] = []

/** Hendrik's own order of the persons (Kleiderschrank, 20.11.2026) – kept in this browser. */
const usePersonenReihenfolge = create<{
  ids: string[]
  setIds: (ids: string[]) => void
}>()(
  persist((set) => ({ ids: [], setIds: (ids) => set({ ids }) }), {
    name: "ki.personen-reihenfolge",
  })
)

/** „Live-Render“ (K1 Punkt 8, Hendrik 21.11.2026): on, every change is rendered – kept in this browser. Punkt 16
    (22.11.2026): on in ONE place only – the picture of the figure („kleidung“) or the face („aussehen“). */
type LiveOrt = "kleidung" | "aussehen" | null
const useLiveRender = create<{ wo: LiveOrt; setWo: (wo: LiveOrt) => void }>()(
  persist((set) => ({ wo: null, setWo: (wo) => set({ wo }) }), {
    name: "ki.kleiderschrank-live-render",
    version: 1,
    // before: { an: true } – that was the figure's picture
    migrate: (alt) => ({
      wo:
        alt && typeof alt === "object" && (alt as { an?: unknown }).an === true
          ? "kleidung"
          : null,
    }),
  })
)
/** Punkt 20 (Hendrik 22.11.2026): how many pieces a Blender model of one's own has (read when it was chosen) –
    kept in this browser, so the characters show „X Items“ without Blender reading every model again */
const useItemZahlen = create<{
  je: Record<string, number>
  setze: (person: string, zahl: number) => void
}>()(
  persist(
    (set) => ({
      je: {},
      setze: (person, zahl) => set((s) => ({ je: { ...s.je, [person]: zahl } })),
    }),
    { name: "ki.kleiderschrank-items" }
  )
)
/** „12 Items“ – unknown yet (a model never chosen here): „Items …“ */
const itemsText = (zahl: number | null) =>
  zahl === null ? "Items …" : `${zahl} Item${zahl === 1 ? "" : "s"}`

/** Punkt 22 (Hendrik 22.11.2026): the first pose after „Grundhaltung“ is „12 Standing“ (DAZ's first is a running
    one) – the order of the Kleiderschrank only, the poses themselves stay */
const ERSTE_POSE = /G9 Base Pose 12 Standing/i

/** Hendrik 08.12.2026: the camera of the live picture at the start (whole figure from the front, like the
    Shot-Planer's „Vorne“) – the mouse turns it, „Zurück“ brings it back */
const AUSGANG_KAMERA: MausKamera = {
  winkel: 0,
  neigung: 0,
  rahmen: [0, 1],
  brennweite: 50,
}

/** Live-Render waits this long after the last change, so a few clicks make one render */
const LIVE_WARTEN_MS = 1200

/** A render stopped with „Abbrechen“ (or replaced by a newer one): its result is thrown away. */
class Abgebrochen extends Error {
  constructor() {
    super("Abgebrochen – das alte Bild bleibt.")
  }
}
/** the render running for the picture: what it is for, and how the bridge stops it */
type Lauf = { fuer: string; verworfen: boolean; stoppen?: () => void }

/**
 * Wunsch 21 (Hendrik 26.11.2026): „Als (neue) Vorlage speichern“ runs in the background – its ring sits in the
 * Style tile itself (a new one gets a tile of its own until it is saved), hovering the ring shows a red square =
 * „Abbrechen“. Meanwhile the next character can be designed or another area visited: the jobs live here, outside
 * the component, so they survive leaving the Kleiderschrank (only a reload of the page loses them).
 */
type SpeicherJob = {
  id: string
  person: string
  /** the Vorlage being saved over – none: a new one */
  vorlageId?: string
  name: string
  bild?: string
  text: string
}
const useSpeicherJobs = create<{ jobs: SpeicherJob[] }>()(() => ({
  jobs: [],
}))
// Runde 6: the sidebar's orange circle counts the saves going on (lib/studio/kleiderschrank-lauf.ts)
useSpeicherJobs.subscribe((s) =>
  useKleiderschrankLauf.setState({ hintergrund: s.jobs.length })
)
/** each job's run – „Abbrechen“ stops it (outside the store: it holds functions) */
const speicherLaeufe = new Map<string, Lauf>()
function speicherJobSetzen(id: string, patch: Partial<SpeicherJob>) {
  useSpeicherJobs.setState((s) => ({
    jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)),
  }))
}
function speicherJobEnde(id: string) {
  speicherLaeufe.delete(id)
  useSpeicherJobs.setState((s) => ({
    jobs: s.jobs.filter((j) => j.id !== id),
  }))
}
function speichernAbbrechen(id: string) {
  const l = speicherLaeufe.get(id)
  if (l) {
    l.verworfen = true
    l.stoppen?.()
    l.stoppen = () => undefined
  }
  speicherJobEnde(id)
}
/** a background job's run and where its words go (instead of the picture's ring) */
type SpeicherLauf = { l: Lauf; text: (text: string) => void }

export function BlenderModelle() {
  // FSK-18-Schutz fixed (kiste, the Professor's copy): DAZ figures stay always dressed
  const schutzFest = useFsk18Fest()
  const vorlagen = useBlenderVorlagen((s) => s.vorlagen)
  const geladen = useBlenderVorlagen((s) => s.geladen)
  const bilder = useBlenderVorlagen((s) => s.bilder)
  const person = useBlenderVorlagen((s) => s.person)
  const setPerson = useBlenderVorlagen((s) => s.setPerson)
  const [sammlung, setSammlung] = useState<Sammlung | null>(null)
  // what Blender read, and the poses of a DAZ figure – each for the file / figure it belongs to
  const [gelesen, setGelesen] = useState<{
    key: string
    check?: ModelCheck
    fehler?: string
  } | null>(null)
  const [posenVon, setPosenVon] = useState<{
    figur: string
    posen: DazPose[]
  } | null>(null)
  const [posenGruppe, setPosenGruppe] = useState<string | null>(null)
  // K1 Punkt 1 (Hendrik 21.11.2026): the chosen pose is always shown big on the left, the pose under
  // the mouse instead while it is there – kept a moment after the mouse leaves a tile, so moving
  // across the gaps does not flicker back to the chosen one
  const [poseUnter, setPoseUnter] = useState<DazPose | null>(null)
  const poseWeg = useRef(0)
  const poseHover = (p: DazPose | null) => {
    window.clearTimeout(poseWeg.current)
    if (p) setPoseUnter(p)
    else poseWeg.current = window.setTimeout(() => setPoseUnter(null), 160)
  }
  useEffect(() => () => window.clearTimeout(poseWeg.current), [])
  // the clothes under the mouse: big over the picture on the left, soft in and out (Hendrik 19.11.2026)
  const [kleidUnter, setKleidUnter] = useState<string | null>(null)
  const [kleidLetzte, setKleidLetzte] = useState<string | null>(null)
  const [kleidSichtbar, setKleidSichtbar] = useState(false)
  const kleidHover = (bild: string | null) => {
    setKleidUnter(bild)
    if (bild) {
      setKleidLetzte(bild)
      setKleidSichtbar(true)
    }
  }
  useEffect(() => {
    if (kleidUnter) return
    const t = window.setTimeout(() => setKleidSichtbar(false), 160)
    return () => clearTimeout(t)
  }, [kleidUnter])
  // the wheel over the poses: first the page, until the pose row reaches the top – then the poses
  const posenZeile = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const zeile = posenZeile.current
    if (!zeile) return
    const rad = (e: WheelEvent) => {
      const raster = zeile.querySelector<HTMLElement>("[data-posen-raster]")
      if (!raster || !raster.contains(e.target as Node)) return
      let seite: HTMLElement | null = zeile.parentElement
      while (seite && !/(auto|scroll)/.test(getComputedStyle(seite).overflowY))
        seite = seite.parentElement
      if (!seite) return
      const abstand =
        zeile.getBoundingClientRect().top - seite.getBoundingClientRect().top
      const seiteKannRunter =
        seite.scrollTop + seite.clientHeight < seite.scrollHeight - 1
      if (e.deltaY > 0 && abstand > 1 && seiteKannRunter) {
        e.preventDefault()
        seite.scrollTop += Math.min(e.deltaY, abstand)
      }
    }
    zeile.addEventListener("wheel", rad, { passive: false })
    return () => zeile.removeEventListener("wheel", rad)
  })
  // the Vorlage being edited – none (or another person's): the person's standard one
  const [bearbeitet, setEntwurf] = useState<Entwurf | null>(null)
  // Hendrik 19.11.2026: an unsaved draft survives a reload (a new build, a restart) – kept in this
  // browser until it is saved, thrown away or another person is chosen
  const wiederhergestellt = useRef(false)
  useEffect(() => {
    if (!wiederhergestellt.current) return
    try {
      if (bearbeitet)
        window.localStorage.setItem(ENTWURF_KEY, JSON.stringify(bearbeitet))
      else window.localStorage.removeItem(ENTWURF_KEY)
    } catch {
      // storage full or blocked: the draft only lives on this page
    }
  }, [bearbeitet])
  useEffect(() => {
    // after the first paint: the page starts as usual, then the kept draft comes back
    const t = window.setTimeout(() => {
      try {
        const roh = window.localStorage.getItem(ENTWURF_KEY)
        const alt = roh ? (JSON.parse(roh) as unknown) : null
        if (
          alt &&
          typeof alt === "object" &&
          typeof (alt as Entwurf).person === "string"
        ) {
          setEntwurf(alt as Entwurf)
          setPerson((alt as Entwurf).person)
        }
      } catch {
        // nothing kept, or unreadable: start as usual
      }
      wiederhergestellt.current = true
    }, 0)
    return () => window.clearTimeout(t)
  }, [setPerson])
  const [arbeit, setArbeit] = useState<string | null>(null)
  const [fehler, setFehler] = useState<string | null>(null)
  // the Vorlage whose bin was clicked: its tile asks „Löschen? Ja / Nein“
  const [loeschFrage, setLoeschFrage] = useState<string | null>(null)
  // the DAZ library of the Goldener Workflow – clothes, hair, the figures
  const [bib, setBib] = useState<GwBibliothek | null>(null)
  // the figure last built for the open Vorlage (its recipe) – saving needs no second build then
  const [gebautFuer, setGebautFuer] = useState<string | null>(null)
  /** Hendrik 08.12.2026: the figure file just built for a choice (bauKey), before its CPU picture is done */
  const [frisch, setFrisch] = useState<{
    fuer: string
    person: string
    pfad: string
    blend: string
  } | null>(null)
  // „+“: a model of one's own being read in, or why it was not
  const [einlesen, setEinlesen] = useState<{
    arbeit?: string
    fehler?: string
  } | null>(null)

  useEffect(() => {
    void useBlenderVorlagen.getState().laden()
    listBlenderModels()
      .then((a) => isSammlung(a) && setSammlung(a))
      .catch(() => undefined)
    gwRuf<GwBibliothek>()
      .then((b) => Array.isArray(b.figuren) && setBib(b))
      .catch(() => undefined)
  }, [])

  // every person of the library, and the DAZ figures dressed here, in the library's order
  const personen = useMemo(() => {
    const liste = new Map<string, { name: string; bild?: string }>()
    for (const m of sammlung?.modelle ?? [])
      if (!personAusgeblendet(personVon(m)))
        liste.set(
          personVon(m),
          personEigen(personVon(m)) ?? {
            name: kurzName(m.name),
            bild: m.vorschau,
          }
        )
    for (const v of vorlagen)
      if (!liste.has(v.person) && !personAusgeblendet(v.person))
        liste.set(
          v.person,
          personEigen(v.person) ?? { name: v.personName, bild: v.vorschau }
        )
    // every DAZ figure of the library can be dressed here
    // (named "… (DAZ)" when a built model of the library has the same name, e.g. Eight)
    const namen = new Set([...liste.values()].map((p) => p.name))
    for (const f of bib?.figuren ?? [])
      if (!liste.has(DAZ + f.id))
        liste.set(DAZ + f.id, {
          name: namen.has(f.name) ? `${f.name} (DAZ)` : f.name,
          bild: f.bild ?? undefined,
        })
    return [...liste.entries()].map(([id, p]) => ({ id, ...p }))
  }, [sammlung, vorlagen, bib])

  // the persons in Hendrik's own order (held and swapped, see halten)
  const reihenfolge = usePersonenReihenfolge((s) => s.ids)
  const personenSortiert = useMemo(() => {
    const platz = new Map(reihenfolge.map((id, i) => [id, i]))
    return personen
      .map((p, i) => ({ p, i }))
      .sort(
        (a, b) =>
          (platz.get(a.p.id) ?? 1e6 + a.i) - (platz.get(b.p.id) ?? 1e6 + b.i)
      )
      .map(({ p }) => p)
  }, [personen, reihenfolge])

  // Hendrik 20.11.2026: press and drag at once (a few pixels make it a drag, less stays a click);
  // carried onto another person and let go, the two glide to each other's places (FLIP)
  const [zug, setZug] = useState<{
    id: string
    gehoben: boolean
    x: number
    y: number
    dx: number
    dy: number
    ziel: string | null
  } | null>(null)
  const getragen = useRef(false)
  const personenRaster = useRef<HTMLDivElement>(null)
  /** where every person tile was just before a swap – the swap glides from there */
  const flipVorher = useRef<Map<string, DOMRect> | null>(null)
  // „Mehr Charaktere“ (K1 Punkt 2): folded out by a click (stays) or by the mouse resting on the
  // arrow (folds in again a moment after the mouse leaves)
  const [mehr, setMehr] = useState<"klick" | "hover" | null>(null)
  const mehrUhr = useRef(0)
  useEffect(() => () => window.clearTimeout(mehrUhr.current), [])
  const mehrKlick = () => {
    window.clearTimeout(mehrUhr.current)
    // opened by the mouse: a click keeps it open; open by a click: a click folds it in
    setMehr(mehr === "hover" ? "klick" : mehr ? null : "klick")
  }
  function halten(e: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (e.button !== 0) return
    setZug({
      id,
      gehoben: false,
      x: e.clientX,
      y: e.clientY,
      dx: 0,
      dy: 0,
      ziel: null,
    })
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function ziehen(e: ReactPointerEvent<HTMLButtonElement>) {
    if (!zug) return
    const dx = e.clientX - zug.x
    const dy = e.clientY - zug.y
    // a few pixels: a click that wobbles stays a click
    if (!zug.gehoben && Math.hypot(dx, dy) < 5) return
    const unter = document
      .elementsFromPoint(e.clientX, e.clientY)
      .map((el) => el.closest<HTMLElement>("[data-person]"))
      .find((el) => el && el.dataset.person !== zug.id)
    setZug({
      ...zug,
      gehoben: true,
      dx,
      dy,
      ziel: unter?.dataset.person ?? null,
    })
  }
  function loslassen() {
    if (zug?.gehoben) {
      getragen.current = true
      if (zug.ziel) {
        const ids = personenSortiert.map((p) => p.id)
        const a = ids.indexOf(zug.id)
        const b = ids.indexOf(zug.ziel)
        if (a >= 0 && b >= 0) {
          // First: where each tile is now (the carried one where it was let go)
          const vorher = new Map<string, DOMRect>()
          for (const el of personenRaster.current?.querySelectorAll<HTMLElement>(
            "[data-person]"
          ) ?? [])
            vorher.set(el.dataset.person ?? "", el.getBoundingClientRect())
          flipVorher.current = vorher
          ;[ids[a], ids[b]] = [ids[b], ids[a]]
          usePersonenReihenfolge.getState().setIds(ids)
        }
      }
    }
    setZug(null)
  }
  function abbrechen() {
    setZug(null)
  }
  // Last, Invert, Play: each tile jumps back to where it was and glides to its new place
  useLayoutEffect(() => {
    const vorher = flipVorher.current
    const raster = personenRaster.current
    if (!vorher || !raster) return
    flipVorher.current = null
    const gleiten = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? 0
      : 300
    for (const el of raster.querySelectorAll<HTMLElement>("[data-person]")) {
      const alt = vorher.get(el.dataset.person ?? "")
      if (!alt) continue
      const jetzt = el.getBoundingClientRect()
      const dx = alt.left - jetzt.left
      const dy = alt.top - jetzt.top
      if (!gleiten || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) continue
      el.style.transition = "none"
      el.style.transform = `translate(${dx}px, ${dy}px)`
      el.style.zIndex = "20"
      void el.offsetWidth
      el.style.transition = `transform ${gleiten}ms cubic-bezier(0.2, 0.8, 0.2, 1)`
      el.style.transform = ""
      const fertig = () => {
        el.style.transition = ""
        el.style.zIndex = ""
        el.removeEventListener("transitionend", fertig)
      }
      el.addEventListener("transitionend", fertig)
      window.setTimeout(fertig, gleiten + 80)
    }
  }, [personenSortiert])

  const gewaehlt = personen.find((p) => p.id === person) ?? personen[0]
  const ihre = vorlagen.filter((v) => v.person === gewaehlt?.id)
  const styleFavoriten = useStyleFavoriten((s) => s.liste)
  const styleFavoritUmschalten = useStyleFavoriten((s) => s.umschalten)

  const istDaz = !!gewaehlt?.id.startsWith(DAZ)
  // the chosen person: read by Blender (its pieces and poses) – once per person; a DAZ figure is
  // dressed from the library instead
  const quelle = useMemo(() => {
    if (!gewaehlt || gewaehlt.id.startsWith(DAZ)) return null
    const m = sammlung?.modelle.find((x) => personVon(x) === gewaehlt.id)
    // die Professorin: her derived file, with the suit in pieces
    if (m) return { pfad: m.ordner, blend: vorlagenDatei(gewaehlt.id, m.blend) }
    const v = ihre[0]
    return v ? { pfad: v.pfad, blend: v.blend } : null
  }, [gewaehlt, sammlung, ihre])
  const quelleKey = quelle ? `${quelle.pfad}/${quelle.blend}` : ""
  useEffect(() => {
    if (!quelle) return
    let aktuell = true
    const key = `${quelle.pfad}/${quelle.blend}`
    checkBlenderModel(quelle)
      .then((a) => {
        if (aktuell)
          setGelesen(
            isCheck(a)
              ? { key, check: a }
              : { key, fehler: "Blender konnte das Modell nicht lesen." }
          )
      })
      .catch(
        () =>
          aktuell && setGelesen({ key, fehler: "Keine Verbindung zur Brücke." })
      )
    return () => {
      aktuell = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per file
  }, [quelleKey])
  const check = gelesen?.key === quelleKey ? (gelesen.check ?? null) : null
  // Runde 6: Blender works for this page (reading the model, or what „arbeit“ tells) – the sidebar's
  // orange circle (lib/studio/kleiderschrank-lauf.ts); leaving the page ends it
  const seiteArbeitet = !!arbeit || (!!quelle && gelesen?.key !== quelleKey)
  useEffect(() => {
    useKleiderschrankLauf.setState({ seite: seiteArbeitet })
  }, [seiteArbeitet])
  useEffect(() => () => useKleiderschrankLauf.setState({ seite: false }), [])
  const lesefehler = gelesen?.key === quelleKey ? gelesen.fehler : undefined
  // Punkt 20: the pieces a person can wear – a DAZ figure: every piece and hair of the library (a set counts by its
  // parts, colours do not count); a Blender model: its pieces, kept once it was read
  const gewaehltId = gewaehlt?.id
  useEffect(() => {
    if (check && gewaehltId && !gewaehltId.startsWith(DAZ))
      useItemZahlen.getState().setze(gewaehltId, teileVon(check).length)
  }, [check, gewaehltId])
  const itemZahlen = useItemZahlen((s) => s.je)
  // the items a DAZ figure can wear: those of its own family (Genesis 8 or 9, 09.12.2026)
  const dazItems = (figur: string) => {
    if (!bib) return null
    const b = gwBibFuerFigur(bib, figur)
    return b.kleidung.filter((k) => !istSet(k, b.kleidung)).length + b.haare.length
  }
  const itemsVon = (id: string) =>
    id.startsWith(DAZ)
      ? dazItems(id.slice(DAZ.length))
      : (itemZahlen[id] ?? null)
  // DAZ figures of the library are Genesis 9 – or Genesis 8 (09.12.2026): the bridge has poses for both
  const posenFigur =
    check?.daz ??
    (istDaz
      ? gwFamilie(gewaehlt?.id.slice(DAZ.length)) !== "g9"
        ? "Genesis 8"
        : "Genesis 9"
      : undefined)
  useEffect(() => {
    const figur = posenFigur
    if (!figur) return
    let aktuell = true
    listDazPoses(figur)
      .then(
        (a) =>
          aktuell && isDazPosen(a) && setPosenVon({ figur, posen: a.posen })
      )
      .catch(() => undefined)
    return () => {
      aktuell = false
    }
  }, [posenFigur])
  // with the names given in the studio (lib/studio/posen-namen.ts) – the same as in the workflows; „12 Standing“
  // first (Punkt 22)
  const posenRoh = useEigenePosen(
    posenVon && posenVon.figur === posenFigur ? posenVon.posen : KEINE_POSEN
  )
  const posen = useMemo(
    () => [
      ...posenRoh.filter((p) => ERSTE_POSE.test(p.pfad)),
      ...posenRoh.filter((p) => !ERSTE_POSE.test(p.pfad)),
    ],
    [posenRoh]
  )
  const standardFarben = useMemo(() => gwStandardFarben(bib), [bib])
  const hdVon = (figur: string) => bib?.figuren.find((f) => f.id === figur)?.hd
  // „Kopf wie …“ (Punkt 8, Runde 2): the faces of Kat, Amala, Laura – the pictures of the character strip above,
  // by the first word of the name („Kat 9“ → kat); the DAZ library's portraits first
  const gesichter = useMemo(() => {
    const raus: Record<string, string> = {}
    for (const p of [
      ...(bib?.figuren ?? []).map((f) => ({ name: f.name, bild: f.bild })),
      ...personen,
    ]) {
      const schluessel = p.name.split(" ")[0]?.toLowerCase()
      if (schluessel && p.bild && !raus[schluessel]) raus[schluessel] = p.bild
    }
    return raus
  }, [bib, personen])
  /** what a DAZ Vorlage's figure and picture are made from */
  const bauKey = (e: Entwurf | BlenderVorlage | undefined) =>
    e?.daz
      ? JSON.stringify([
          gwFigurAuftrag(e.daz, standardFarben),
          !!e.daz.hd,
          e.dazPose ?? "",
        ])
      : ""

  // a Vorlage that still wears a set (Number 08 Outfit …) wears its parts in the editor – sets are
  // gone (Hendrik 19.11.2026); „Speichern“ dresses the figure anew
  const entwurfVon = (v: BlenderVorlage): Entwurf =>
    v.daz && bib ? { ...v, daz: ohneSets(v.daz, bib) } : { ...v }
  const standard = ihre.find((v) => v.standard) ?? ihre[0]
  const entwurf =
    bearbeitet && bearbeitet.person === gewaehlt?.id
      ? bearbeitet
      : standard
        ? entwurfVon(standard)
        : null

  // Genesis 8 (09.12.2026): the open figure sees only the clothes, hair and poses of its own family; the looks
  // (make-up, eyes, brows) and the Body Transformer are built for Genesis 9 and stay hidden
  const entwurfFigur = entwurf?.daz?.figur
  const istG8 = istDaz && gwFamilie(entwurfFigur) !== "g9"
  const bibF = useMemo(
    () => (bib ? gwBibFuerFigur(bib, entwurfFigur) : null),
    [bib, entwurfFigur]
  )

  const gespeichert = vorlagen.find((v) => v.id === entwurf?.id)
  const geaendert =
    !!entwurf &&
    (!gespeichert ||
      JSON.stringify({ ...gespeichert, zeit: 0 }) !==
        JSON.stringify({ ...gespeichert, ...entwurf, zeit: 0 }))

  // the saved Vorlage wears a set the editor has split into its parts: say why „Speichern“ is lit
  const aufgeteilt =
    gespeichert?.daz && bib && entwurf?.id === gespeichert.id
      ? gespeichert.daz.kleidung
          .map((id) => bib.kleidung.find((k) => k.id === id))
          .filter(
            (e): e is NonNullable<typeof e> => !!e && istSet(e, bib.kleidung)
          )
          .map((e) => e.name)
      : []

  const neueVorlage = () => {
    if (!gewaehlt || (!quelle && !istDaz)) return
    const basis = ihre.find((v) => v.standard) ?? ihre[0]
    const figur = gewaehlt.id.slice(DAZ.length)
    // a figure bought with its outfit (Eight) starts dressed in all of it: Number 08 Outfit (body,
    // zips, coat) and the Bootooth boots, Pixie hair blond – as in the Goldener Workflow
    const motiv = bib ? gwTestmotiv(bib) : {}
    const eigen = motiv.figur === figur
    const daz: VorlageDaz = {
      figur,
      hd: !!bib?.figuren.find((f) => f.id === figur)?.hd,
      kleidung: eigen ? (motiv.kleidung ?? []) : [],
      kleidungFarbe: {},
      haar: eigen ? (motiv.haar ?? []) : [],
      haarfarbe: (eigen && motiv.haarfarbe) || GW_STANDARD.haarfarbe,
      haarVariante: null,
    }
    setEntwurf({
      ...(basis
        ? entwurfVon(basis)
        : {
            person: gewaehlt.id,
            personName: gewaehlt.name,
            // a DAZ figure gets its file when it is built (saving does that)
            pfad: quelle?.pfad ?? "",
            blend: quelle?.blend ?? "",
            ausblenden: [],
            ...(istDaz ? { daz: bib ? ohneSets(daz, bib) : daz } : {}),
          }),
      id: undefined,
      standard: false,
      name: `Vorlage ${ihre.length + 1}`,
    })
  }

  /** „+“ (Hendrik 19.11.2026, moved here from the block): a folder with a model of one's own –
      linked into Bibliothek/Blender/Personen, it gets its standard Vorlage and is chosen. */
  async function modellEinlesen() {
    setEinlesen({ arbeit: "Ordner-Dialog ist offen …" })
    try {
      const wahl = (await chooseBlenderModelFolder("")) as {
        pfad?: string
        fehler?: string
      }
      if (wahl?.fehler) throw new Error(wahl.fehler)
      if (!wahl?.pfad) {
        setEinlesen(null)
        return
      }
      setEinlesen({ arbeit: "Das Modell wird eingelesen …" })
      const antwort = await fetch("/api/blender-vorlagen", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aktion: "einlesen", pfad: wahl.pfad }),
      })
      const daten = (await antwort.json().catch(() => ({}))) as {
        name?: string
        error?: string
      }
      if (!antwort.ok || !daten.name)
        throw new Error(daten.error ?? "Das Modell ließ sich nicht einlesen.")
      const liste = await listBlenderModels()
      if (!isSammlung(liste)) throw new Error("Keine Verbindung zur Brücke.")
      setSammlung(liste)
      const m = liste.modelle.find((x) => x.name === daten.name)
      if (m) {
        if (!vorlagen.some((v) => v.person === personVon(m)))
          await useBlenderVorlagen.getState().standardAnlegen({
            name: "Standard",
            person: personVon(m),
            personName: kurzName(m.name),
            pfad: m.ordner,
            blend: m.blend,
            ausblenden: [],
            ...(m.vorschau ? { vorschau: m.vorschau } : {}),
          })
        setPerson(personVon(m))
        setEntwurf(null)
      }
      setEinlesen(null)
    } catch (caught) {
      setEinlesen({
        fehler: caught instanceof Error ? caught.message : String(caught),
      })
    }
  }

  /** A DAZ Vorlage: the Goldener Workflow builds the dressed figure (or takes the one built before)
      and draws it once in its photo studio – on the CPU, it lasts. Gives the Vorlage with its file
      and picture. */
  async function dazBauen(e: Entwurf, job?: SpeicherLauf): Promise<Entwurf> {
    if (!e.daz) return e
    const fehlt = dazBedeckung(e.daz.kleidung)
    if (fehlt.length && schutzFest)
      throw new Error(
        `Die Figur braucht noch Kleidung für ${fehlt.join(" und ")} – sie ist im Studio immer angezogen.`
      )
    const sagen = job ? job.text : setArbeit
    sagen("Die Figur wird angezogen …")
    // saving (Wunsch 21): its own run, not the picture's – Live-Render and „Abbrechen“ there leave it alone
    const l = job ? job.l : laufBeginnen(bauKey(e))
    try {
      const { auftrag } = await gwRuf<{ auftrag: string }>({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aktion: "render",
          art: "vorlage",
          auswahl: {
            ...gwFigurAuftrag(e.daz, standardFarben),
            ...(e.dazPose ? { pose: e.dazPose } : {}),
            // HD: the Vorlage's file is the figure with its HD level (built once, ~2 min)
            ...(e.daz.hd && hdVon(e.daz.figur)
              ? { hd: hdVon(e.daz.figur) }
              : {}),
          },
        }),
      })
      // „Abbrechen“: the Goldener Workflow ends this one job (its own way, app/api/goldener-workflow)
      l.stoppen = () =>
        void gwRuf({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ aktion: "abbrechen", auftrag }),
        }).catch(() => undefined)
      for (;;) {
        if (l.verworfen) {
          l.stoppen()
          throw new Abgebrochen()
        }
        await warte(1500)
        if (l.verworfen) continue
        const stand = await gwRuf<{
          stand: string
          text?: string
          bild?: string
          quelle?: string
          figur?: string
        }>(undefined, `?auftrag=${encodeURIComponent(auftrag)}`)
        if (l.verworfen) continue
        // Hendrik 08.12.2026: the figure is built, the CPU still draws the Vorlage's picture (~30 s) – with
        // Live-Render on, the live picture shows the new figure already now
        if (!job && stand.figur && stand.stand !== "fertig") {
          const teile = stand.figur.split("/")
          setFrisch({
            fuer: bauKey(e),
            person: e.person,
            pfad: teile.slice(0, -1).join("/"),
            blend: teile.at(-1) ?? "",
          })
        }
        if (stand.stand === "fertig" && stand.figur) {
          const teile = stand.figur.split("/")
          const gebaut = {
            pfad: teile.slice(0, -1).join("/"),
            blend: teile.at(-1) ?? "",
            vorschau: stand.quelle ?? stand.bild ?? e.vorschau,
          }
          const fertig = { ...e, ...gebaut }
          // changed meanwhile (Live-Render): the new choice stays as it is – its own render follows
          const jetzt = entwurfJetzt.current
          if (
            !jetzt ||
            (jetzt.person === e.person &&
              jetzt.id === e.id &&
              bauKey(jetzt) === bauKey(e))
          ) {
            setGebautFuer(bauKey(fertig))
            setEntwurf((alt) =>
              alt && alt.person === e.person ? { ...alt, ...gebaut } : fertig
            )
          }
          return fertig
        }
        if (stand.stand === "fehler" || stand.stand === "abgebrochen")
          throw new Error(stand.text || "Die Figur ist nicht entstanden.")
        if (stand.text) sagen(stand.text)
      }
    } finally {
      if (!job) laufEnde(l)
    }
  }

  /** what the picture of a (non-DAZ) Vorlage depends on – see auswahlSchluessel */
  const schluesselVon = (e: Entwurf | BlenderVorlage) =>
    auswahlSchluessel(e, mitPaaren(check?.objekte ?? [], check?.blend))
  function passendesBild(e: Entwurf | null): string | undefined {
    if (!e) return undefined
    if (e.daz) return e.vorschau
    const k = schluesselVon(e)
    const alt = vorlagen.find((v) => v.id === e.id)
    const eigen =
      e.vorschauFuer ??
      (alt && !alt.vorschauFuer && alt.vorschau === e.vorschau
        ? schluesselVon(alt)
        : undefined)
    return (e.vorschau && eigen === k ? e.vorschau : undefined) ?? bilder[k]
  }

  /** the same choice (what the picture and the Vorlage depend on) and the same name */
  const gleicheWahl = (a: Entwurf, b: Entwurf) =>
    a.person === b.person &&
    a.id === b.id &&
    a.name === b.name &&
    (a.daz || b.daz
      ? bauKey(a) === bauKey(b)
      : !check || schluesselVon(a) === schluesselVon(b))

  /** Wunsch 21: saving runs in the background (useSpeicherJobs) – the draft is taken as it is now; whatever is
      changed or chosen meanwhile stays untouched. */
  async function speichern(alsNeue: boolean) {
    const start = entwurf
    if (!start) return
    setFehler(null)
    const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const l: Lauf = { fuer: `speichern:${jobId}`, verworfen: false }
    speicherLaeufe.set(jobId, l)
    const name =
      alsNeue && start.name === gespeichert?.name
        ? `${start.name} (Variante)`
        : start.name
    useSpeicherJobs.setState((s) => ({
      jobs: [
        ...s.jobs,
        {
          id: jobId,
          person: start.person,
          vorlageId: alsNeue ? undefined : start.id,
          name,
          bild: bild ?? undefined,
          text: "Speichert …",
        },
      ],
    }))
    const job: SpeicherLauf = {
      l,
      text: (text) => speicherJobSetzen(jobId, { text }),
    }
    try {
      // a DAZ figure dressed anew is built first – the block needs its file
      const k = bauKey(start)
      let fertig: Entwurf =
        start.daz &&
        (!start.blend || (k !== bauKey(gespeichert) && k !== gebautFuer))
          ? await dazBauen(start, job)
          : start
      // every choice gets its picture: one rendered for it before, or Blender renders it now
      if (!fertig.daz) {
        // the picture's choice needs the model's pieces (what is always worn, what goes together)
        if (!check)
          throw new Error("Blender liest das Modell noch – gleich noch einmal.")
        const da = passendesBild(fertig)
        fertig = da
          ? { ...fertig, vorschau: da, vorschauFuer: schluesselVon(fertig) }
          : await vorschauRendern(fertig, job).then((e) => {
              if (!e) throw new Error("Die Vorschau ist nicht entstanden.")
              return e
            })
      }
      if (l.verworfen) throw new Abgebrochen()
      job.text("Speichert …")
      const v = await useBlenderVorlagen.getState().speichern({
        ...fertig,
        ...(alsNeue ? { id: undefined, standard: false, name } : {}),
      })
      // still looking at this very choice: it becomes the saved Vorlage – otherwise nothing is changed
      const jetzt = entwurfJetzt.current
      if (jetzt && gleicheWahl(jetzt, start)) setEntwurf(entwurfVon(v))
    } catch (caught) {
      if (caught instanceof Abgebrochen || l.verworfen)
        setNotiz("Abgebrochen – nichts gespeichert.")
      else setFehler(caught instanceof Error ? caught.message : String(caught))
    } finally {
      speicherJobEnde(jobId)
    }
  }
  const speicherJobs = useSpeicherJobs((s) => s.jobs)

  async function loeschen(id: string) {
    setArbeit("Löscht …")
    try {
      await useBlenderVorlagen.getState().loeschen(id)
      if (entwurf?.id === id) setEntwurf(null)
    } catch (caught) {
      setFehler(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setArbeit(null)
      setLoeschFrage(null)
    }
  }

  /** a picture of the Vorlage: Blender renders the person once, front, whole figure (the bridge's
      queue – the graphics card only through it). Kept for the choice it shows (auswahlSchluessel):
      going back to that choice shows it again at once. Gives the Vorlage with its picture. */
  async function vorschauRendern(
    e: Entwurf | null = entwurf,
    job?: SpeicherLauf
  ): Promise<Entwurf | null> {
    if (!e) return null
    // saving in the background (Wunsch 21): its own run and words; errors go to the saving
    const sagen = job ? job.text : setArbeit
    sagen("Blender rendert die Vorschau …")
    if (!job) {
      setFehler(null)
      setNotiz(null)
    }
    let l: Lauf | null = null
    try {
      if (e.daz) return await dazBauen(e, job)
      const fuer = schluesselVon(e)
      l = job ? job.l : laufBeginnen(fuer)
      const start = (await startBlenderModel({
        pfad: e.pfad,
        blend: e.blend,
        aufnahmen: [
          { winkel: 0, hoehe: "auge", abstand: "ganz", licht: "studio" },
        ],
        ausblenden: e.ausblenden,
        format: "4:5",
        mp: 1,
        qualitaet: "schnell",
        hintergrund: "grau",
        ...(e.pose ? { pose: e.pose } : {}),
        ...(e.dazPose ? { daz_pose: e.dazPose } : {}),
        ...(e.farben ? { farben: e.farben } : {}),
      })) as { id?: string; fehler?: string }
      if (!start?.id)
        throw new Error(start?.fehler ?? "Blender konnte nicht starten.")
      // „Abbrechen“: the bridge takes the job out of its queue or stops Blender
      const id = start.id
      l.stoppen = () => void cancelBlenderModel(id).catch(() => undefined)
      for (;;) {
        if (l.verworfen) {
          l.stoppen()
          throw new Abgebrochen()
        }
        await warte(1500)
        if (l.verworfen) continue
        const stand = (await loadBlenderModelStatus(id)) as {
          status?: string
          schritt?: string
          fehler?: string
          ergebnis?: { bilder?: { url: string }[] }
        }
        if (l.verworfen) continue
        if (stand.status === "completed") {
          const url = stand.ergebnis?.bilder?.[0]?.url
          if (!url) throw new Error("Blender hat kein Bild geliefert.")
          void useBlenderVorlagen
            .getState()
            .bildMerken(fuer, url)
            .catch(() => undefined)
          // the picture belongs to the choice it was rendered for – changed meanwhile: only kept
          setEntwurf((jetzt) =>
            jetzt && schluesselVon(jetzt) === fuer
              ? { ...jetzt, vorschau: url, vorschauFuer: fuer }
              : jetzt
          )
          return { ...e, vorschau: url, vorschauFuer: fuer }
        }
        if (stand.status === "failed" || stand.status === "canceled")
          throw new Error(stand.fehler ?? "Die Vorschau ist nicht entstanden.")
        if (stand.schritt) sagen(`Vorschau: ${stand.schritt}`)
      }
    } catch (caught) {
      if (job) throw caught
      if (caught instanceof Abgebrochen) setNotiz(caught.message)
      else setFehler(caught instanceof Error ? caught.message : String(caught))
      return null
    } finally {
      if (!job) {
        if (l) laufEnde(l)
        // a newer render already runs (Live-Render): its text stays
        if (!lauf.current) setArbeit(null)
      }
    }
  }

  // K1 Punkt 8: the render running for the picture – „Abbrechen“ throws it away (the old picture
  // stays), a newer Live-Render replaces it
  const lauf = useRef<Lauf | null>(null)
  const [rendert, setRendert] = useState(false)
  // K4 Punkt 12: when the render for the picture began – the ring over the picture fills from there
  const [ladeSeit, setLadeSeit] = useState(0)
  const [notiz, setNotiz] = useState<string | null>(null)
  useEffect(() => {
    if (!notiz) return
    const t = window.setTimeout(() => setNotiz(null), 4000)
    return () => window.clearTimeout(t)
  }, [notiz])
  function laufBeginnen(fuer: string): Lauf {
    const l: Lauf = { fuer, verworfen: false }
    lauf.current = l
    setRendert(true)
    setLadeSeit(Date.now())
    return l
  }
  function laufEnde(l: Lauf) {
    if (lauf.current !== l) return
    lauf.current = null
    setRendert(false)
  }
  function laufVerwerfen() {
    const l = lauf.current
    if (!l) return
    l.verworfen = true
    l.stoppen?.()
    // stopped at once: the loop only notices it a moment later
    l.stoppen = () => undefined
    lauf.current = null
    setRendert(false)
    setArbeit(null)
  }

  // the flow „Ordner öffnen“ came from (a Blender-Modell block) – a red arrow leads back to it
  const zurueck = useZurueckZu((s) => s.von)
  const zurueckTitel = useFashionFlows(
    (s) => s.entries.find((e) => e.id === zurueck)?.title ?? "Ablauf"
  )
  // the picture that shows exactly this choice: the Vorlage's own (when it shows this choice – an old
  // one without its choice counts while nothing was changed) or one rendered for it before
  const passend = passendesBild(entwurf)
  const bild = passend ?? entwurf?.vorschau ?? gewaehlt?.bild

  // K1 Punkt 8: does the picture show the choice as it is now? (a DAZ figure: built for exactly
  // this recipe, or the picture of a saved Style with the same recipe)
  const renderFuer = !entwurf
    ? ""
    : entwurf.daz
      ? bauKey(entwurf)
      : check
        ? schluesselVon(entwurf)
        : ""
  const bildAktuell =
    !entwurf ||
    !renderFuer ||
    (entwurf.daz
      ? renderFuer === gebautFuer ||
        ihre.some(
          (v) =>
            v.vorschau === entwurf.vorschau &&
            bauKey(entwurfVon(v)) === renderFuer
        )
      : !!passend)
  const entwurfJetzt = useRef(entwurf)
  const arbeitJetzt = useRef(arbeit)
  useEffect(() => {
    entwurfJetzt.current = entwurf
    arbeitJetzt.current = arbeit
  })
  const liveWo = useLiveRender((s) => s.wo)
  const live = liveWo === "kleidung"

  // K3 (Hendrik 21.11.2026): the piece whose fabric sliders are folded out – with Live-Render on, the picture
  // turns into a close-up of it from a Live-Blender session; folded in again, the whole figure (live, until the
  // Vorlage's own picture shows the new choice)
  // (kept per person: another person starts with nothing folded out and no close-up)
  const [nahWahl, setNahWahl] = useState<{
    person: string
    offen: string | null
    drehung: number
    genutzt: boolean
    /** Hendrik 08.12.2026: the camera of the whole figure (mouse in the picture) */
    kamera?: MausKamera
  } | null>(null)
  const nahEigen = nahWahl && nahWahl.person === gewaehlt?.id ? nahWahl : null
  const stoffOffen = nahEigen?.offen ?? null
  const nahDrehung = nahEigen?.drehung ?? 0
  const nahGenutzt = !!nahEigen?.genutzt
  const nahKamera = nahEigen?.kamera ?? AUSGANG_KAMERA
  const kameraBewegt = !gleicheKamera(nahKamera, AUSGANG_KAMERA)
  const nahModus = useNahModus((s) => s.modus)
  const offenesTeil =
    stoffOffen && entwurf?.daz?.kleidung.includes(stoffOffen)
      ? stoffOffen
      : null
  // the figure the close-up shows: the one built last for this Vorlage (its file), in its standard pose
  // (Hendrik 08.12.2026: or the one just built for the choice now, while the CPU still draws its picture)
  const frischPasst =
    !!frisch &&
    !!entwurf?.daz &&
    frisch.person === entwurf.person &&
    frisch.fuer === bauKey(entwurf)
  const nahFigur =
    istDaz && entwurf?.daz && (frischPasst || entwurf.blend)
      ? {
          pfad: frischPasst && frisch ? frisch.pfad : entwurf.pfad,
          blend: frischPasst && frisch ? frisch.blend : entwurf.blend,
          ...(entwurf.dazPose ? { dazPose: entwurf.dazPose } : {}),
        }
      : null
  const nahOffen = live && !!nahFigur && !!offenesTeil
  // the live picture: a piece folded out, the camera moved with the mouse, or the picture is not new yet (the
  // close-up was used, or the figure for this choice is built and its CPU picture still comes)
  const nahZeigen =
    nahOffen ||
    (live &&
      !!nahFigur &&
      (kameraBewegt ||
        ((nahGenutzt || frischPasst) && !bildAktuell)))
  // Speed: the built figure as GLB – the camera follows the mouse at once, Blender's picture after letting go
  const speedFigur = useSpeedFigur(
    live && nahFigur && !offenesTeil
      ? {
          pfad: nahFigur.pfad,
          blend: nahFigur.blend,
          ...(nahFigur.dazPose ? { daz_pose: nahFigur.dazPose } : {}),
        }
      : null
  )
  const speed = speedFigur && "glb" in speedFigur ? speedFigur : null
  const mausAn = live && !!nahFigur && !offenesTeil
  const nahKameraSetzen = (kamera: MausKamera) =>
    setNahWahl({
      person: gewaehlt?.id ?? "",
      offen: stoffOffen,
      drehung: nahDrehung,
      genutzt: true,
      kamera,
    })
  const maus = useMausKamera({
    kamera: mausAn ? nahKamera : null,
    onKamera: nahKameraSetzen,
  })
  const nah = useNahbild({
    an: live && !!nahFigur && (nahGenutzt || nahZeigen),
    figur: nahFigur,
    wahl: nahZeigen
      ? offenesTeil
        ? {
            art: "teil",
            teil: offenesTeil,
            drehung: nahDrehung,
            modus: nahModus,
          }
        : {
            art: "ganz",
            drehung: nahDrehung,
            modus: nahModus,
            kamera: nahKamera,
          }
      : null,
    stoff: entwurf?.daz?.stoff,
    // Hendrik 08.12.2026: while the mouse is down the picture follows it at once (Speed or the last picture moved),
    // Blender renders after letting go
    warten: maus.zieht,
  })
  const stoffAufklappen = (stueck: string | null) =>
    setNahWahl({
      person: gewaehlt?.id ?? "",
      offen: stueck,
      drehung: 0,
      genutzt: nahGenutzt || (!!stueck && live),
      kamera: nahEigen?.kamera,
    })
  const nahDrehen = (drehung: number) =>
    setNahWahl({
      person: gewaehlt?.id ?? "",
      offen: stoffOffen,
      drehung,
      genutzt: nahGenutzt,
      kamera: nahEigen?.kamera,
    })

  /** „Anpassung anzeigen“: every change made since the last picture, rendered once */
  const anpassungZeigen = () => {
    const e = entwurfJetzt.current
    if (!e || lauf.current) return
    setNotiz(null)
    void vorschauRendern(e)
  }
  /** Hendrik 26.11.2026: „Bild neu rendern“ (beim Darüberfahren über das Bild) – rendert die jetzige Wahl
      auf jeden Fall neu, auch wenn das Bild schon passt (es hing z. B.). Ist die Wahl die gespeicherte Vorlage,
      bekommt die Vorlage das neue Bild – Stil-Kachel und Personen-Vorschau folgen. */
  const neuRendern = async () => {
    const e = entwurfJetzt.current
    if (!e || lauf.current || arbeitJetzt.current) return
    setNotiz(null)
    const alt = vorlagen.find((v) => v.id === e.id)
    const unveraendert = !!alt && gleicheWahl(entwurfVon(alt), e)
    const fertig = await vorschauRendern(e)
    if (!fertig || !unveraendert) return
    try {
      const v = await useBlenderVorlagen.getState().speichern(fertig)
      const jetzt = entwurfJetzt.current
      if (jetzt && gleicheWahl(jetzt, e)) setEntwurf(entwurfVon(v))
    } catch (caught) {
      setFehler(caught instanceof Error ? caught.message : String(caught))
    }
  }
  // Live-Render: a moment after the last change the picture is rendered; a render still running for
  // an older choice is thrown away first. Saving or deleting is never interrupted.
  useEffect(() => {
    // K3: while a piece is folded out in the close-up its sliders show live – the figure is built once it is
    // folded in again
    if (!live || !renderFuer || nahOffen) return
    if (bildAktuell) {
      // back to the choice the picture shows: a render for another one is not wanted any more
      if (lauf.current) laufVerwerfen()
      return
    }
    const t = window.setTimeout(() => {
      const l = lauf.current
      if (l?.fuer === renderFuer) return
      if (l) laufVerwerfen()
      else if (arbeitJetzt.current) return
      anpassungZeigen()
    }, LIVE_WARTEN_MS)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the choice or the switch changes
  }, [live, renderFuer, bildAktuell, nahOffen])
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <header className="flex flex-col gap-0.5">
        <div className="flex items-center gap-2.5">
          {zurueck ? (
            // came here through „Ordner öffnen“ in a Blender-Modell block: back to that flow
            <button
              type="button"
              onClick={() => {
                useZurueckZu.getState().setVon(null)
                useFashionFlows.getState().setActive(zurueck)
              }}
              title={`Zurück zu „${zurueckTitel}“`}
              aria-label={`Zurück zu ${zurueckTitel}`}
              className="flex size-8 shrink-0 animate-pulse items-center justify-center rounded-full border-2 border-red-500 bg-red-500/15 text-red-400 shadow-[0_0_14px_rgba(239,68,68,0.55)] transition-colors hover:animate-none hover:bg-red-500 hover:text-black"
            >
              <ArrowLeft className="size-4.5" strokeWidth={2.75} />
            </button>
          ) : null}
          <h1 className="text-[28px] leading-tight font-black text-foreground">
            {KLEIDERSCHRANK_NAME}
          </h1>
        </div>
        {/* K4 Punkt 13 (Hendrik 21.11.2026): no explanation – the page explains itself */}
      </header>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
        {/* K1 Punkt 2 (Hendrik 21.11.2026): „Person : <Name>“ level with the „Styles“ (the person's
            Vorlagen) – only the chosen person, as big as a Vorlage tile; the arrow beside it folds
            out the other characters (a click, or the mouse resting on it) */}
        <div
          onPointerEnter={() => window.clearTimeout(mehrUhr.current)}
          onPointerLeave={() => {
            window.clearTimeout(mehrUhr.current)
            if (mehr === "hover" && !zug)
              mehrUhr.current = window.setTimeout(() => setMehr(null), 450)
          }}
          className="flex shrink-0 flex-col"
        >
          <div className="flex items-start gap-6">
            <div className="flex shrink-0 flex-col gap-1.5">
              <h2 className="flex h-5 items-center gap-1.5 text-q-body-sm-medium font-semibold text-q-text-secondary">
                Person :
                <span
                  key={gewaehlt?.id ?? ""}
                  className="max-w-48 animate-in truncate font-black text-white duration-500 fade-in motion-reduce:animate-none"
                >
                  {gewaehlt?.name ?? "–"}
                </span>
              </h2>
              <div className="flex items-stretch gap-1.5">
                {gewaehlt ? (
                  <button
                    key={gewaehlt.id}
                    type="button"
                    onClick={mehrKlick}
                    title="Eine andere Person wählen"
                    className="flex w-24 shrink-0 animate-in flex-col overflow-hidden rounded-lg border border-[#e87d0d] bg-[#e87d0d]/15 text-left duration-500 fade-in motion-reduce:animate-none"
                  >
                    {gewaehlt.bild ? (
                      <img
                        src={gewaehlt.bild}
                        alt=""
                        draggable={false}
                        className="aspect-[4/5] w-full bg-black/30 object-cover"
                      />
                    ) : (
                      <span className="flex aspect-[4/5] w-full items-center justify-center bg-black/30">
                        <User className="size-5 text-q-text-tertiary" />
                      </span>
                    )}
                    <span className="truncate px-1 py-0.5 text-[11px] text-foreground">
                      {itemsText(itemsVon(gewaehlt.id))}
                    </span>
                  </button>
                ) : !sammlung && !geladen ? (
                  <span className="flex aspect-[4/5] w-24 items-center justify-center rounded-lg border border-white/10">
                    <Loader2 className="size-4 animate-spin text-[#e87d0d]" />
                  </span>
                ) : null}
                <button
                  type="button"
                  aria-expanded={!!mehr}
                  onClick={mehrKlick}
                  onPointerEnter={() => {
                    window.clearTimeout(mehrUhr.current)
                    if (!mehr)
                      mehrUhr.current = window.setTimeout(
                        () => setMehr("hover"),
                        220
                      )
                  }}
                  onPointerLeave={() => {
                    if (!mehr) window.clearTimeout(mehrUhr.current)
                  }}
                  title={
                    mehr === "klick"
                      ? "Die Charaktere wieder einklappen"
                      : "Alle Charaktere zeigen"
                  }
                  className="group/mehr flex w-[4.5rem] shrink-0 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/15 px-1 text-center text-[10px] leading-tight text-q-text-secondary transition-colors hover:border-[#e87d0d]/60 hover:text-foreground aria-expanded:border-[#e87d0d]/50 aria-expanded:text-foreground"
                >
                  <ChevronRight
                    aria-hidden
                    className={cn(
                      "size-6 transition-transform duration-300 ease-out motion-reduce:transition-none",
                      mehr && "rotate-180 text-[#e87d0d]"
                    )}
                  />
                  {mehr ? "Einklappen" : "Mehr Charaktere"}
                </button>
              </div>
            </div>
            {gewaehlt ? (
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <h2 className="flex h-5 items-center text-q-body-sm-medium font-semibold text-q-text-secondary">
                  Styles
                </h2>
                <WaagerechteReihe>
                  {ihre.map((v) => {
                    const an = v.id === entwurf?.id
                    const fragt = loeschFrage === v.id
                    const inBausteinen = vorlageBenutzt(v.id)
                    const speichertHier = speicherJobs.find(
                      (j) => j.vorlageId === v.id
                    )
                    return (
                      <div
                        key={v.id}
                        className="group/vorlage relative w-24 shrink-0"
                      >
                        <button
                          type="button"
                          aria-pressed={an}
                          onClick={() => {
                            setEntwurf(entwurfVon(v))
                            setLoeschFrage(null)
                          }}
                          onDragStart={(e) => e.preventDefault()}
                          className={cn(
                            "flex w-full flex-col overflow-hidden rounded-lg border text-left transition-colors select-none",
                            an
                              ? "border-[#e87d0d] bg-[#e87d0d]/15"
                              : "border-white/10 bg-black/20 hover:border-[#e87d0d]/60"
                          )}
                        >
                          {/* without a picture of its own: the person's photo only while it wears everything */}
                          {(v.vorschau ??
                          (v.ausblenden.length ? undefined : gewaehlt.bild)) ? (
                            <Fsk18 an={dazFsk18(v.daz) || zeigtHaut(v)} klein>
                                <img
                                  src={
                                    v.vorschau ??
                                    (v.ausblenden.length
                                      ? undefined
                                      : gewaehlt.bild)
                                  }
                                  alt=""
                                  draggable={false}
                                  className="aspect-[4/5] w-full bg-black/30 object-cover"
                                />
                            </Fsk18>
                          ) : (
                            <span className="aspect-[4/5] w-full bg-black/30" />
                          )}
                          <span className="flex items-center gap-1 truncate px-1 py-0.5 text-[11px] text-foreground">
                            {v.standard ? (
                              <Star className="size-3 shrink-0 fill-[#e87d0d] text-[#e87d0d]" />
                            ) : null}
                            <span className="truncate">{v.name}</span>
                          </span>
                        </button>
                        {/* Hendrik 09.12.2026: the star top left marks the Style – it stands in front in the blocks */}
                        {fragt ? null : (
                          <StyleStern
                            an={styleFavoriten.includes(v.id)}
                            name={v.name}
                            onKlick={() => styleFavoritUmschalten(v.id)}
                          />
                        )}
                        {speichertHier ? (
                          <SpeicherRing job={speichertHier} />
                        ) : null}
                        {/* Hendrik 20.11.2026: a bin top right on hover – asks in the tile, then deletes,
                          without choosing the Vorlage first */}
                        {speichertHier ? null : fragt ? (
                          <div className="absolute inset-0 z-10 flex animate-in flex-col items-center justify-center gap-1.5 rounded-lg border border-red-400/70 bg-black/85 px-1 text-center duration-150 fade-in">
                            <span className="text-[11px] leading-tight font-semibold text-red-100">
                              Löschen?
                            </span>
                            {inBausteinen ? (
                              <span className="text-[9px] leading-tight text-q-text-tertiary">
                                in {inBausteinen} Baustein
                                {inBausteinen > 1 ? "en" : ""} gewählt
                              </span>
                            ) : null}
                            <span className="flex gap-1">
                              <button
                                type="button"
                                disabled={!!arbeit}
                                onClick={() => void loeschen(v.id)}
                                className="rounded-md bg-red-500 px-2 py-0.5 text-[11px] font-semibold text-black hover:bg-red-400 disabled:opacity-50"
                              >
                                Ja
                              </button>
                              <button
                                type="button"
                                onClick={() => setLoeschFrage(null)}
                                className="rounded-md border border-white/20 px-2 py-0.5 text-[11px] text-foreground hover:bg-white/10"
                              >
                                Nein
                              </button>
                            </span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setLoeschFrage(v.id)}
                            title={
                              inBausteinen
                                ? `Vorlage löschen – wird in ${inBausteinen} Baustein${inBausteinen > 1 ? "en" : ""} benutzt; die behalten ihre Einstellungen, sind dann aber nicht mehr verknüpft`
                                : "Vorlage löschen"
                            }
                            aria-label={`Vorlage „${v.name}“ löschen`}
                            className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-md bg-black/70 text-white/80 opacity-0 backdrop-blur-sm transition-opacity group-hover/vorlage:opacity-100 hover:bg-red-500 hover:text-black focus-visible:opacity-100"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                    )
                  })}
                  {/* Wunsch 21: a new Vorlage being saved – its own tile with the ring until it is there */}
                  {speicherJobs
                    .filter((j) => !j.vorlageId && j.person === gewaehlt.id)
                    .map((j) => (
                      <div
                        key={j.id}
                        className="relative flex w-24 shrink-0 animate-in flex-col overflow-hidden rounded-lg border border-[#e87d0d]/60 bg-black/20 duration-300 fade-in"
                      >
                        {j.bild ? (
                          <img
                            src={j.bild}
                            alt=""
                            draggable={false}
                            className="aspect-[4/5] w-full bg-black/30 object-cover"
                          />
                        ) : (
                          <span className="aspect-[4/5] w-full bg-black/30" />
                        )}
                        <span className="truncate px-1 py-0.5 text-[11px] text-foreground">
                          {j.name}
                        </span>
                        <SpeicherRing job={j} />
                      </div>
                    ))}
                  <button
                    type="button"
                    onClick={neueVorlage}
                    disabled={!quelle && !istDaz}
                    className="flex aspect-[4/5] w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-white/15 text-[11px] text-q-text-secondary hover:border-[#e87d0d]/60 hover:text-foreground disabled:opacity-50"
                  >
                    <Plus className="size-4" />
                    Neue Vorlage
                  </button>
                </WaagerechteReihe>
              </div>
            ) : null}
          </div>

          {/* „Mehr Charaktere“: every person, folding out softly under the two lines; a choice folds
              it in again and the chosen person fades in top left */}
          <div
            inert={!mehr}
            className={cn(
              "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
              mehr ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
            )}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="mt-3 flex flex-col gap-2 rounded-2xl border border-white/8 bg-black/25 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                  <span className="text-[13px] font-semibold text-white">
                    Charaktere
                  </span>
                  <span className="text-[10px] leading-snug text-q-text-tertiary">
                    Eine Person anfassen und ziehen – auf einer anderen
                    losgelassen tauschen die beiden ihren Platz.
                  </span>
                </div>
                <div ref={personenRaster} className="flex flex-wrap gap-2">
                  {personenSortiert.map((p) => {
                    const an = p.id === gewaehlt?.id
                    const anzahl = vorlagen.filter(
                      (v) => v.person === p.id
                    ).length
                    const gehoben = zug?.id === p.id && zug.gehoben
                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-person={p.id}
                        aria-pressed={an}
                        onPointerDown={(e) => halten(e, p.id)}
                        onPointerMove={ziehen}
                        onPointerUp={loslassen}
                        onPointerCancel={abbrechen}
                        onContextMenu={(e) => zug && e.preventDefault()}
                        // never dragged out as a browser picture
                        onDragStart={(e) => e.preventDefault()}
                        onClick={() => {
                          // a tile just carried and let go is not chosen by that
                          if (getragen.current) {
                            getragen.current = false
                            return
                          }
                          window.clearTimeout(mehrUhr.current)
                          setMehr(null)
                          if (p.id === gewaehlt?.id) return
                          setPerson(p.id)
                          setEntwurf(null)
                        }}
                        style={
                          gehoben
                            ? {
                                transform: `translate(${zug.dx}px, ${zug.dy - 10}px) scale(1.08)`,
                              }
                            : undefined
                        }
                        title={
                          anzahl
                            ? `${anzahl} Style${anzahl > 1 ? "s" : ""}`
                            : "Noch kein Style – erscheint so in keinem Baustein"
                        }
                        className={cn(
                          "flex w-24 min-w-0 cursor-grab touch-none flex-col overflow-hidden rounded-lg border text-left transition-[border-color,background-color,box-shadow,scale,opacity] select-none",
                          an
                            ? "border-[#e87d0d] bg-[#e87d0d]/15"
                            : "border-white/10 bg-black/20 hover:border-[#e87d0d]/60",
                          !anzahl && !gehoben && "opacity-50",
                          // lifted: it hovers over the others, follows the pointer (Hendrik 20.11.2026)
                          gehoben &&
                            "relative z-20 cursor-grabbing border-[#e87d0d] shadow-[0_18px_40px_rgba(0,0,0,0.7)] transition-none",
                          zug?.gehoben &&
                            zug.ziel === p.id &&
                            "scale-95 ring-2 ring-[#e87d0d] ring-offset-2 ring-offset-black"
                        )}
                      >
                        {/* the name in the picture, bottom left (Hendrik 19.11.2026) */}
                        <span className="relative block">
                          {p.bild ? (
                            <img
                              src={p.bild}
                              alt=""
                              draggable={false}
                              className="pointer-events-none aspect-[4/5] w-full bg-black/30 object-cover select-none"
                            />
                          ) : (
                            <span className="flex aspect-[4/5] w-full items-center justify-center bg-black/30">
                              <User className="size-5 text-q-text-tertiary" />
                            </span>
                          )}
                          <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/85 via-black/45 to-transparent px-1.5 pt-5 pb-1 text-[12px] font-semibold text-white">
                            {p.name}
                          </span>
                        </span>
                        {/* Punkt 20 (22.11.2026): the pieces it can wear, not its Styles (they show in the title) */}
                        <span className="truncate px-1 py-0.5 text-[10px] text-q-text-tertiary">
                          {itemsText(itemsVon(p.id))}
                        </span>
                      </button>
                    )
                  })}
                  {/* a model of one's own: after the persons */}
                  <button
                    type="button"
                    disabled={!!einlesen?.arbeit}
                    onClick={() => {
                      // the folder dialog takes the mouse away: the characters stay open
                      setMehr("klick")
                      void modellEinlesen()
                    }}
                    title="Ein eigenes Blender-Modell einlesen: den Ordner mit der .blend wählen – er kommt als Verknüpfung in „Blender/Personen“, nichts wird kopiert. Eine Person ohne Style erscheint in keinem Baustein."
                    className="flex w-24 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/15 px-1 text-center text-[11px] text-q-text-secondary transition-colors hover:border-[#e87d0d]/60 hover:text-foreground disabled:opacity-60"
                  >
                    {einlesen?.arbeit ? (
                      <Loader2 className="size-6 animate-spin text-[#e87d0d]" />
                    ) : (
                      <Plus className="size-6" />
                    )}
                    {einlesen?.arbeit ?? "Eigenes Modell einlesen"}
                  </button>
                </div>
                {einlesen?.fehler ? (
                  <p className="text-[11px] leading-snug text-red-400">
                    {einlesen.fehler}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {!gewaehlt ? (
          <p className="text-q-caption-sm-regular text-q-text-tertiary">
            Noch keine Personen – Modelle in den Ordner „Blender/Personen“
            legen.
          </p>
        ) : entwurf ? (
          <div className="flex flex-wrap gap-4 rounded-2xl border border-[#e87d0d]/40 bg-card/80 p-3">
            {/* picture and name – bigger, far left where the persons were (K1 Punkt 3) */}
            <div className="flex w-72 shrink-0 flex-col gap-2">
              {/* the person's name, big and white – the picture below starts level with the
                      clothes strip (Hendrik 19.11.2026) */}
              <span
                title={gewaehlt.name}
                className="flex h-8 items-center truncate text-[24px] leading-none font-black text-white"
              >
                {gewaehlt.name}
              </span>
              <div
                ref={maus.ref}
                {...(mausAn ? maus.griffe : {})}
                title={mausAn ? MAUS_TITEL : undefined}
                className={cn(
                  "group/vorschau relative",
                  mausAn &&
                    "cursor-grab touch-none select-none active:cursor-grabbing"
                )}
              >
                {nahZeigen && entwurf.daz ? (
                  // K3: the close-up of the piece folded out (or the whole figure, live, until the picture is new)
                  <Fsk18 an={dazFsk18(entwurf.daz)}>
                    <NahBild
                      stand={nah}
                      titel={
                        (offenesTeil &&
                          bib?.kleidung.find((k) => k.id === offenesTeil)
                            ?.name) ||
                        "Ganze Figur"
                      }
                      modus={nahModus}
                      onModus={(m) => useNahModus.getState().setModus(m)}
                      drehung={nahDrehung}
                      onDrehung={nahDrehen}
                      nebenbei={
                        arbeit
                          ? {
                              text: arbeit,
                              // the picture of the Vorlage: from its start, as long as a figure usually takes
                              ...(rendert
                                ? { seit: ladeSeit, dauer: LADEN_DAUER_MS }
                                : {}),
                            }
                          : null
                      }
                      {...(offenesTeil
                        ? {}
                        : {
                            kamera: nahKamera,
                            speed,
                            zieht: maus.zieht,
                            onZurueck: kameraBewegt
                              ? () => nahKameraSetzen(AUSGANG_KAMERA)
                              : undefined,
                          })}
                    />
                  </Fsk18>
                ) : bild ? (
                  // uncovered skin (her jacket off): the penguin first – also while an older
                  // picture of such a choice is shown
                  <Fsk18
                    an={
                      dazFsk18(entwurf.daz) ||
                      zeigtHaut(entwurf) ||
                      (!!gespeichert && dazFsk18(gespeichert.daz)) ||
                      (bild !== passend &&
                        !!gespeichert &&
                        zeigtHaut(gespeichert))
                    }
                  >
                      <WeichesBild
                        src={bild}
                        gedimmt={!entwurf.daz && !passend}
                      />
                  </Fsk18>
                ) : (
                  <span className="flex aspect-[4/5] w-full items-center justify-center rounded-lg bg-black/30 text-[11px] text-q-text-tertiary">
                    noch keine Vorschau
                  </span>
                )}
                {/* K4 Punkt 12 (Hendrik 21.11.2026): the figure loads – the last picture stays under a
                    milky grey veil, the ring of the flows on it and below it, in orange, why */}
                {rendert && arbeit && !nahZeigen ? (
                  <LadeSchleier text={arbeit} seit={ladeSeit} />
                ) : null}
                {kleidLetzte ? (
                  <KleidGross bild={kleidLetzte} sichtbar={kleidSichtbar} />
                ) : null}
                {/* Hendrik 26.11.2026: beim Darüberfahren unten mittig „Bild neu rendern“ – falls das Bild hängt */}
                {!rendert && !arbeit && !nahZeigen ? (
                  <button
                    type="button"
                    onClick={() => void neuRendern()}
                    title="Die Figur mit der jetzigen Auswahl neu rendern – Stil und Personen-Vorschau bekommen das neue Bild"
                    className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-[#e87d0d] px-3 py-1.5 text-[12px] font-bold whitespace-nowrap text-black opacity-0 shadow-lg transition-opacity duration-200 group-hover/vorschau:opacity-100 hover:bg-[#f59a3a] focus-visible:opacity-100"
                  >
                    <RefreshCw className="size-3.5" strokeWidth={2.75} />
                    Bild neu rendern
                  </button>
                ) : null}
                {/* each choice has its own picture: none yet for this one */}
                {!entwurf.daz && !passend && check ? (
                  <span className="absolute inset-x-2 top-2 rounded-md bg-black/80 px-2 py-1 text-center text-[10px] leading-snug text-[#f0c090]">
                    Für diese Auswahl gibt es noch kein Bild – „Anpassung
                    anzeigen“ oder Speichern rendert es.
                  </span>
                ) : null}
              </div>
              {/* K1 Punkt 8 (Hendrik 21.11.2026): left „Live-Render“ (every change is rendered),
                      the rest of the line „Anpassung anzeigen“ – all changes rendered once; while
                      Blender renders it says „Abbrechen“: the render is thrown away, the old
                      picture stays */}
              <div className="flex items-center gap-1.5">
                {/* Punkt 10 (Hendrik 22.11.2026): round, like Live-Blender in the studios */}
                <LiveRenderSchalter
                  an={live}
                  onAn={(an) =>
                    useLiveRender.getState().setWo(an ? "kleidung" : null)
                  }
                  titel={
                    live
                      ? "Live-Render an: jede Änderung wird gleich gerendert. Klick: aus"
                      : `Live-Render: jede Änderung gleich rendern${istDaz ? " (eine DAZ-Figur wird dafür jedes Mal neu angezogen – auf dem Prozessor, ein paar Minuten)" : ""} – dann ist es beim Gesicht aus`
                  }
                />
                {rendert ? (
                  <button
                    key="abbrechen"
                    type="button"
                    onClick={() => {
                      laufVerwerfen()
                      setNotiz("Abgebrochen – das alte Bild bleibt.")
                    }}
                    title="Den Render abbrechen – das alte Bild bleibt"
                    className={ABBRECHEN_PILLE}
                  >
                    <X className="size-3.5 shrink-0" strokeWidth={2.75} />
                    Abbrechen
                  </button>
                ) : (
                  <button
                    key="anzeigen"
                    type="button"
                    disabled={(live && !nahOffen) || bildAktuell || !!arbeit}
                    onClick={anpassungZeigen}
                    title={
                      live && !nahOffen
                        ? "Live-Render ist an – jede Änderung wird schon gerendert"
                        : bildAktuell
                          ? "Das Bild zeigt schon die jetzige Auswahl"
                          : "Alle Änderungen seit dem letzten Bild einmal gesammelt rendern"
                    }
                    className="flex min-w-0 flex-1 animate-in items-center justify-center gap-1.5 rounded-md border border-white/15 bg-black/30 px-2 py-1.5 text-[12px] text-foreground transition-colors duration-200 fade-in hover:border-[#e87d0d]/60 disabled:opacity-40 disabled:hover:border-white/15 motion-reduce:animate-none"
                  >
                    <RefreshCw className="size-3.5 shrink-0" />
                    <span className="truncate">Anpassung anzeigen</span>
                  </button>
                )}
              </div>
              {/* Hendrik 20.11.2026: a new Vorlage first – orange and bold right under the
                      picture; „Speichern“ (changes the Vorlage everywhere) grey below it */}
              <button
                type="button"
                // Wunsch 21: saving runs in the background – only reading in or deleting holds it back
                disabled={!!arbeit && !rendert}
                onClick={() => void speichern(!!entwurf.id)}
                title={
                  entwurf.id
                    ? "Die alte Vorlage bleibt, wie sie ist – das hier wird eine neue"
                    : "Diese Auswahl als Vorlage anlegen"
                }
                className="flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-bold text-black transition-[filter] hover:brightness-110 disabled:opacity-40"
                style={{ background: ORANGE }}
              >
                <Speicherkarte className="size-4" />
                Als neue Vorlage speichern
              </button>
              {entwurf.id ? (
                <button
                  type="button"
                  disabled={
                    (!!arbeit && !rendert) ||
                    !geaendert ||
                    speicherJobs.some((j) => j.vorlageId === entwurf.id)
                  }
                  onClick={() => void speichern(false)}
                  title="Ändert diese Vorlage – auch in allen Bausteinen, die sie gewählt haben"
                  className="flex items-center justify-center gap-1.5 rounded-md border border-white/10 bg-black/30 px-3 py-1.5 text-[12px] text-foreground hover:border-[#e87d0d]/60 disabled:opacity-40"
                >
                  <Save className="size-3.5" />
                  Speichern
                </button>
              ) : (
                <span className="text-[10px] leading-snug text-[#f0a050]">
                  Neu – noch nicht gespeichert.
                </span>
              )}
              {/* Hendrik 08.12.2026: with the close-up shown, this stands in the picture (NahBild „nebenbei“) */}
              {arbeit && !rendert && !nahZeigen ? (
                <span className="flex items-center gap-1.5 text-[11px] text-q-text-secondary">
                  <Loader2 className="size-3.5 animate-spin text-[#e87d0d]" />
                  {arbeit}
                </span>
              ) : notiz ? (
                <span className="animate-in text-[11px] text-[#f0c090] duration-300 fade-in motion-reduce:animate-none">
                  {notiz}
                </span>
              ) : null}
              <label className="mt-1 flex items-center gap-2">
                <span className="text-[12px] font-semibold text-foreground">
                  Name
                </span>
                <input
                  value={entwurf.name}
                  maxLength={80}
                  onChange={(e) =>
                    setEntwurf({ ...entwurf, name: e.target.value })
                  }
                  className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/30 px-2 py-1 text-[12px] text-foreground outline-none focus:border-[#e87d0d]/70"
                />
              </label>
              {/* Runde 5, Punkt 4 (Hendrik 26.11.2026): height, legs and upper body belong to the whole figure –
                  a fold-out right under „Name“, „Angezogen“ below it */}
              {istDaz && entwurf.daz && !istG8 ? (
                <div className="mt-1">
                  <BodyTransformer
                    wert={entwurf.daz}
                    onChange={(daz) => setEntwurf({ ...entwurf, daz })}
                  />
                </div>
              ) : null}
              {/* K3 Punkt 10: the pieces worn, each with its fabric sliders – Punkt 11 (Runde 2): the list fills
                  the column down to the Body Transformer and scrolls there (it never makes the column longer) */}
              {istDaz && entwurf.daz && bib ? (
                <div className="relative mt-2 min-h-[8.5rem] flex-1">
                  <div className="absolute inset-0">
                    <StoffMenue
                      fuellen
                      bib={bibF ?? bib}
                      wert={entwurf.daz}
                      onChange={(daz) => setEntwurf({ ...entwurf, daz })}
                      offen={offenesTeil}
                      onOffen={stoffAufklappen}
                      live={live}
                      simStand={nah.sim}
                    />
                  </div>
                </div>
              ) : null}
            </div>

            {/* clothes and pose */}
            <div className="flex min-w-64 flex-1 flex-col gap-3">
              {istDaz && entwurf.daz ? (
                bib ? (
                  <>
                    <DazAnziehen
                      bib={bibF ?? bib}
                      wert={entwurf.daz}
                      onChange={(daz) => setEntwurf({ ...entwurf, daz })}
                      onHover={kleidHover}
                      vorTitel={
                        // HD: a slim switch in front of the title (Hendrik 20.11.2026)
                        hdVon(entwurf.daz.figur) ? (
                          <button
                            type="button"
                            aria-pressed={!!entwurf.daz.hd}
                            onClick={() =>
                              entwurf.daz &&
                              setEntwurf({
                                ...entwurf,
                                daz: {
                                  ...entwurf.daz,
                                  hd: !entwurf.daz.hd,
                                },
                              })
                            }
                            title={
                              entwurf.daz.hd
                                ? "HD-Körper an – feinste Details an Lippen, Augen und Händen. Klick: aus"
                                : "HD-Körper aus – Klick: an (einmal ~2 Minuten rechnen, danach etwas langsamer im Bild)"
                            }
                            className={cn(
                              "flex h-7 shrink-0 items-center rounded-md border-2 px-2 text-[13px] leading-none font-black tracking-wider transition-colors",
                              entwurf.daz.hd
                                ? "border-[#e87d0d] bg-[#e87d0d] text-black shadow-[0_0_12px_rgba(232,125,13,0.45)] hover:bg-[#f08a1f]"
                                : "border-white/20 bg-transparent text-white/40 hover:border-white/45 hover:text-white/70"
                            )}
                          >
                            HD
                          </button>
                        ) : null
                      }
                    />
                  </>
                ) : (
                  <span className="flex items-center gap-2 text-q-caption-sm-regular text-q-text-secondary">
                    <Loader2 className="size-3.5 animate-spin text-[#e87d0d]" />
                    Die DAZ-Bibliothek wird gelesen …
                  </span>
                )
              ) : !check ? (
                <span className="flex items-center gap-2 text-q-caption-sm-regular text-q-text-secondary">
                  <Loader2 className="size-3.5 animate-spin text-[#e87d0d]" />
                  Blender liest das Modell …
                </span>
              ) : (
                <>
                  <TeileAnziehen
                    check={check}
                    wert={entwurf}
                    onChange={({ ausblenden, farben }) =>
                      setEntwurf({ ...entwurf, ausblenden, farben })
                    }
                  />
                  {check.daz ? null : (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-semibold tracking-wide text-[#f0a050] uppercase">
                        Standard-Pose
                      </span>
                      {check.arme_locker ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={entwurf.pose === "locker"}
                          onClick={() =>
                            setEntwurf({
                              ...entwurf,
                              pose: entwurf.pose ? undefined : "locker",
                            })
                          }
                          className={cn(
                            "flex w-fit items-center gap-2 rounded-lg border px-2 py-1 text-[11px]",
                            entwurf.pose
                              ? "border-[#e87d0d]/60 bg-[#e87d0d]/10 text-foreground"
                              : "border-white/10 text-q-text-secondary"
                          )}
                        >
                          Arme locker hängen lassen
                          {entwurf.pose ? (
                            <Check
                              className="size-3 text-[#e87d0d]"
                              strokeWidth={3}
                            />
                          ) : null}
                        </button>
                      ) : (
                        <span className="text-q-caption-sm-regular text-q-text-tertiary">
                          Dieses Modell hat keine Posen.
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Aussehen: its own section under the clothes, with a face preview on the left – like
                    the standard pose below (Hendrik 20.11.2026) */}
            {istG8 ? (
              <div className="mt-3 flex w-full flex-col gap-1 border-t border-white/8 pt-4">
                <span className="flex h-10 items-center text-[24px] leading-none font-black tracking-wide text-[#f0a050] uppercase">
                  Aussehen
                </span>
                <span className="text-[12px] text-q-text-secondary">
                  Make-up, Augen, Brauen und Körperformen gibt es nur für Genesis-9-Figuren. Diese
                  Genesis-8-Figur trägt ihr eigenes Aussehen.
                </span>
              </div>
            ) : istDaz && entwurf.daz && bib ? (
              <div className="mt-3 flex w-full gap-4 border-t border-white/8 pt-4">
                <div className="flex w-72 shrink-0 flex-col">
                  {/* title and face stay top left while the looks scroll (Hendrik 21.11.2026) */}
                  <div className="sticky top-2 flex flex-col gap-3">
                    <span className="flex h-10 items-center text-[24px] leading-none font-black tracking-wide text-[#f0a050] uppercase">
                      Aussehen
                    </span>
                    {/* Punkt 16 (Hendrik 22.11.2026): Live-Render and „Anpassung anzeigen“ for the face, then only
                        „Speichern“ – it builds the figure with the face, so the picture above shows it too */}
                    <GesichtVorschau
                      daz={entwurf.daz}
                      live={liveWo === "aussehen"}
                      onLive={(an) =>
                        useLiveRender.getState().setWo(an ? "aussehen" : null)
                      }
                    >
                      <button
                        type="button"
                        disabled={!!arbeit || (!!entwurf.id && !geaendert)}
                        onClick={() => void speichern(false)}
                        title={
                          entwurf.id
                            ? "Ändert diese Vorlage – die Figur wird mit dem neuen Aussehen gebaut, das Bild oben zeigt es danach"
                            : "Diese Auswahl als Vorlage anlegen"
                        }
                        className="flex items-center justify-center gap-1.5 rounded-md border border-white/10 bg-black/30 px-3 py-1.5 text-[12px] text-foreground hover:border-[#e87d0d]/60 disabled:opacity-40"
                      >
                        <Save className="size-3.5" />
                        Speichern
                      </button>
                    </GesichtVorschau>
                    {/* Punkt 9 (Runde 2): skin and shoulders – the Body Transformer of the face, folded out */}
                    <AussehenKoerper
                      wert={entwurf.daz}
                      onChange={(daz) => setEntwurf({ ...entwurf, daz })}
                    />
                  </div>
                </div>
                <div className="flex min-w-64 flex-1 flex-col gap-2">
                  <DazAussehen
                    wert={entwurf.daz}
                    onChange={(daz) => setEntwurf({ ...entwurf, daz })}
                    gesichter={gesichter}
                  />
                </div>
              </div>
            ) : null}

            {/* the standard pose: its name and a big preview on the left (Hendrik 19.11.2026) */}
            {(istDaz && entwurf.daz && bib) || (!istDaz && check?.daz) ? (
              // as high as the visible area: scrolled up to the top, the poses scroll inside
              // (soft edges above and below) and the name and preview stay where they are
              <div
                ref={posenZeile}
                className="mt-3 flex h-[calc(100dvh-8rem)] min-h-[26rem] w-full gap-4 border-t border-white/8 pt-4"
              >
                <div className="flex w-72 shrink-0 flex-col gap-3">
                  <span className="flex h-10 items-center text-[24px] leading-none font-black tracking-wide text-[#f0a050] uppercase">
                    Standard-Pose
                  </span>
                  {/* the shared pose card of blender-model-block (name with pencil above): the
                          pose under the mouse, else the chosen one */}
                  <div className="sticky top-2 flex flex-col">
                    <PoseGross
                      pose={
                        poseUnter ??
                        posen.find((p) => p.pfad === entwurf.dazPose) ??
                        null
                      }
                      posen={posen}
                      groesse="aspect-square w-full"
                      leer={istDaz ? "Grundhaltung" : "wie im Modell"}
                      ohneBild={istDaz ? "Grundhaltung" : "wie im Modell"}
                    />
                  </div>
                </div>
                <div className="flex min-h-0 min-w-64 flex-1 flex-col gap-2">
                  <PosenWahl
                    breit
                    posen={posen}
                    gewaehlt={entwurf.dazPose}
                    gruppe={
                      posenGruppe ??
                      posen.find((p) => p.pfad === entwurf.dazPose)?.gruppe ??
                      "Grundposen"
                    }
                    ohne={{
                      text: istDaz ? "Grundhaltung" : "wie im Modell",
                      onWahl: () =>
                        setEntwurf({ ...entwurf, dazPose: undefined }),
                    }}
                    onGruppe={setPosenGruppe}
                    onHover={poseHover}
                    onWahl={(pfad) => setEntwurf({ ...entwurf, dazPose: pfad })}
                  />
                </div>
              </div>
            ) : null}

            {aufgeteilt.length ? (
              <p className="w-full rounded-lg border border-[#e87d0d]/40 bg-[#e87d0d]/10 px-2.5 py-1.5 text-[11px] leading-snug text-[#f0c090]">
                {aufgeteilt.map((n) => `„${n}“`).join(", ")}{" "}
                {aufgeteilt.length > 1 ? "sind Sets" : "ist ein Set"} – hier
                jetzt als Einzelteile gewählt, damit nichts doppelt getragen
                wird. „Speichern“ zieht die Figur einmal neu an (auf dem
                Prozessor, ein paar Minuten).
              </p>
            ) : null}
            {(fehler ?? lesefehler) ? (
              <p className="w-full text-q-caption-sm-regular text-red-400">
                {fehler ?? lesefehler}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-q-caption-sm-regular text-q-text-tertiary">
            {quelle || istDaz
              ? "Diese Person hat keine Vorlage – „Neue Vorlage“ legt eine an."
              : "Diese Person ist nicht mehr in der Bibliothek."}
          </p>
        )}
      </section>
    </div>
  )
}

/** The Vorlage's picture: a new one fades in over the old one (no hard jump between choices); a
    picture of another choice is dimmed. */
function WeichesBild({ src, gedimmt }: { src: string; gedimmt: boolean }) {
  const [alt, setAlt] = useState<{ jetzt: string; vorher: string | null }>({
    jetzt: src,
    vorher: null,
  })
  if (alt.jetzt !== src) setAlt({ jetzt: src, vorher: alt.jetzt })
  return (
    <div className="relative aspect-[4/5] w-full overflow-hidden rounded-lg bg-black/30">
      {alt.vorher ? (
        <img
          key={`vorher-${alt.vorher}`}
          src={alt.vorher}
          alt=""
          className="absolute inset-0 size-full animate-out object-cover duration-500 fill-mode-forwards fade-out"
        />
      ) : null}
      <img
        key={src}
        src={src}
        alt="Vorschau der Vorlage"
        className={cn(
          "relative size-full animate-in object-cover transition-opacity duration-500 fade-in",
          gedimmt && "opacity-45"
        )}
      />
    </div>
  )
}

/** how long a figure usually takes until its picture is there – the ring is at 90 % by then */
const LADEN_DAUER_MS = 150_000

/**
 * The figure loads (K4 Punkt 12, Hendrik 21.11.2026): over the last picture a milky grey veil, on it the
 * ring of the flows (goldener-workflow.tsx „Fortschritt“: grey circle filling with orange) and under it the
 * job's own words in orange – one sees in the picture why it loads. While Blender draws, the ring follows
 * its samples („… Sample 7 von 16“, blender/daz/daz_auftrag.py); before that (dressing the figure, the HD
 * level) it fills by the time a figure usually takes, ever slower – it never stands still and is never full
 * before the picture is there.
 */
function LadeSchleier({ text, seit }: { text: string; seit: number }) {
  const samples = /Sample (\d+) von (\d+)/.exec(text)
  // the samples reach the last part of the ring (from where the time left it)
  const nachSamples = samples
    ? 0.65 + (0.33 * Number(samples[1])) / Math.max(1, Number(samples[2]))
    : 0
  const [stand, setStand] = useState({ seit, wert: 0 })
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const t = (Date.now() - (seit || Date.now())) / LADEN_DAUER_MS
      const nachZeit =
        t < 1
          ? 0.55 * (1 - (1 - t) * (1 - t))
          : 0.55 + 0.1 * (1 - Math.exp(-(t - 1) * 1.5))
      // never back: a new render starts at 0, otherwise the ring only grows
      setStand((alt) => {
        const wert = Math.max(
          alt.seit === seit ? alt.wert : 0,
          nachZeit,
          nachSamples
        )
        return alt.seit === seit && alt.wert === wert ? alt : { seit, wert }
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [seit, nachSamples])
  const wert = stand.seit === seit ? stand.wert : 0
  const R = 20
  const U = 2 * Math.PI * R
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-0 flex animate-in flex-col items-center justify-center gap-3 overflow-hidden rounded-lg bg-zinc-300/20 px-4 text-center backdrop-blur-[6px] backdrop-saturate-50 duration-300 fade-in motion-reduce:animate-none"
    >
      <svg
        viewBox="0 0 52 52"
        aria-hidden
        className="size-16 -rotate-90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]"
      >
        <circle cx="26" cy="26" r={R + 4} fill="rgba(0,0,0,0.45)" />
        <circle
          cx="26"
          cy="26"
          r={R}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="4"
        />
        <circle
          cx="26"
          cy="26"
          r={R}
          fill="none"
          stroke={ORANGE}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={U}
          strokeDashoffset={U * (1 - wert)}
        />
      </svg>
      <span className="max-w-full text-[14px] leading-snug font-semibold text-[#f5a04a] [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]">
        {samples ? text.replace(/\s*Sample \d+ von \d+/, "") : text}
      </span>
      {samples ? (
        <span className="-mt-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[12px] font-semibold text-[#f0a050] tabular-nums">
          {samples[1]} von {samples[2]}
        </span>
      ) : null}
    </div>
  )
}

/** The clothes under the mouse, big over the Vorlage's picture: fades in, swaps softly from one
    piece to the next, fades out – no flicker. */
function KleidGross({ bild, sichtbar }: { bild: string; sichtbar: boolean }) {
  const [stand, setStand] = useState<{ jetzt: string; vorher: string | null }>({
    jetzt: bild,
    vorher: null,
  })
  if (stand.jetzt !== bild) setStand({ jetzt: bild, vorher: stand.jetzt })
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg bg-[#141414] transition-opacity duration-300"
      style={{ opacity: sichtbar ? 1 : 0 }}
    >
      {stand.vorher ? (
        <img
          key={`vorher-${stand.vorher}`}
          src={stand.vorher}
          alt=""
          className="absolute inset-0 size-full animate-out object-contain duration-300 fill-mode-forwards fade-out"
        />
      ) : null}
      <img
        key={bild}
        src={bild}
        alt=""
        className="absolute inset-0 size-full animate-in object-contain duration-300 fade-in"
      />
    </div>
  )
}

/** The Vorlagen in one row: when it is full it scrolls sideways – with the wheel and by swiping, no
    thick bar (Hendrik 20.11.2026). (The persons column is gone – K1, 21.11.2026: the characters fold
    out under „Person“.) */
function WaagerechteReihe({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  // Punkt 15 (22.11.2026): press and drag it sideways
  const ziehen = useSeitwaertsZiehen()
  useEffect(() => {
    const el = box.current
    if (!el) return
    const rad = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return
      const weg = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
      const kann =
        weg < 0
          ? el.scrollLeft > 0
          : el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      // at either end the page scrolls on as usual
      if (!kann) return
      e.preventDefault()
      el.scrollLeft += weg
    }
    el.addEventListener("wheel", rad, { passive: false })
    return () => el.removeEventListener("wheel", rad)
  }, [])
  return (
    <div
      ref={box}
      {...ziehen}
      className="flex [scrollbar-width:none] gap-2 overflow-x-auto overscroll-x-contain pb-1 select-none [&::-webkit-scrollbar]:hidden"
    >
      {children}
    </div>
  )
}

/** Wunsch 21 (Hendrik 26.11.2026): the ring of a Vorlage being saved, in its Style tile – the picture dimmed, an
    orange ring turning; under the mouse a red square in the ring = „Abbrechen“ (nothing is saved). */
function SpeicherRing({ job }: { job: SpeicherJob }) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 rounded-lg bg-black/45 backdrop-blur-[2px]">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          speichernAbbrechen(job.id)
        }}
        title={`${job.text} – Klick: Abbrechen, nichts wird gespeichert`}
        aria-label={`Speichern von „${job.name}“ abbrechen`}
        className="group/ring relative flex size-11 items-center justify-center rounded-full bg-black/55 outline-none focus-visible:ring-2 focus-visible:ring-[#e87d0d]"
      >
        <svg
          viewBox="0 0 44 44"
          aria-hidden
          className="absolute inset-0 size-full animate-spin [animation-duration:1.1s] motion-reduce:animate-none"
        >
          <circle
            cx="22"
            cy="22"
            r="17"
            fill="none"
            stroke="rgba(255,255,255,0.2)"
            strokeWidth="4"
          />
          <circle
            cx="22"
            cy="22"
            r="17"
            fill="none"
            stroke={ORANGE}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray="30 77"
          />
        </svg>
        <span className="size-3.5 scale-50 rounded-[3px] bg-red-500 opacity-0 transition-[opacity,transform] duration-150 group-hover/ring:scale-100 group-hover/ring:opacity-100 group-focus-visible/ring:scale-100 group-focus-visible/ring:opacity-100" />
      </button>
      <span className="max-w-full truncate px-1 text-[9px] leading-tight text-[#f0c090]">
        {job.text}
      </span>
    </div>
  )
}

/** „Als neue Vorlage speichern“: a memory card (lucide line style) */
function Speicherkarte({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M9 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6Z" />
      <path d="M10 6v3M13 6v3M16 6v3" />
    </svg>
  )
}
