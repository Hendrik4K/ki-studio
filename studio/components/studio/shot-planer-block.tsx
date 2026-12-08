"use client"

/**
 * Baustein „Shot-Planer“ (Character Sheet Pro, Hendrik 08.12.2026): oben drei Felder nebeneinander –
 * „Kamera“ (Drehung, Höhe, Ausschnitt, Brennweite, Ziel, Format des gewählten Platzes), die Shot-Liste
 * und „Ausschnitt“ mit dem Live-Bild in Clay aus Blender und „Pose speichern → Platz N“. Darunter groß das
 * 16:9-Blatt: gelbe Rahmen je Platz mit Nummer, frei oder mit dem gemerkten Bild; Plätze verschieben, an
 * der Ecke größer ziehen, roter Mülleimer leert. „Shots rendern“ rendert jeden gefüllten Platz in Blender.
 * Regeln: lib/studio/shot-planer.ts. Das Live-Bild nutzt dieselbe Live-Sitzung der Brücke wie das
 * Licht-Panel (licht-panel.tsx, useLiveBlender) – mit `kamera: { art: "shot", … }`.
 * „Speed“ (08.12.2026): die Figur einmal als GLB, im Browser mit three.js gezeichnet (speed-vorschau.tsx) – die
 * Kamera folgt jedem Regler sofort, das Blender-Bild (Clay oder Licht) kommt kurz nach dem Loslassen.
 *
 * „Blatt fertigstellen“ (08.12.2026): rendert, was noch fehlt, dann veredelt die Brücke jeden Platz (KI), stellt
 * ganze Figur und Gesicht frei und setzt das fertige 16:9-Blatt zusammen – ein Auftrag in ihrer Warteschlange
 * (POST /local/shot-blatt über die Route /api/live-blender). Ein zweiter Klick rechnet nur geänderte Plätze neu.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import type { PointerEvent as ReactPointerEvent } from "react"
import {
  CornerDownLeft,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react"

import {
  cancelBlenderModel,
  loadBlenderModelStatus,
  startBlenderModel,
} from "@/generation/actions"
import {
  cancelShotBlatt,
  endLiveBlender,
  loadFigurGlb,
  loadLiveBlender,
  loadShotBlatt,
  orderLiveBlender,
  startLiveBlender,
  startShotBlatt,
} from "@/generation/live-blender-client"
import { uploadMedia } from "@/generation/upload"
import {
  LICHT_FORMATE,
  modelHidden,
  useFashionFlows,
  type Flow,
  type FlowBlock,
  type ModelChoice,
} from "@/lib/studio/fashion-flow"
import { useLiveAn, useLiveVorschau } from "@/lib/studio/live-vorschau"
import {
  BLATT_FARBE,
  BRENNWEITE,
  MAX_SHOTS,
  NEIGUNG,
  RAHMEN_FARBE,
  STANDARD_SHOTS,
  WINKEL,
  ZIELE,
  ausgangsKamera,
  blattShots,
  figurInfoLesen,
  kameraZiehen,
  kameraZoomen,
  kiKey,
  neuerShot,
  pixelGroesse,
  platzGroesse,
  platzVerschieben,
  rahmenAus,
  rahmenMitte,
  renderKey,
  shotAendern,
  shotBild,
  shotKamera,
  shotLeeren,
  shotsVon,
  verhaeltnis,
  zielSetzen,
  zielWahl,
  type FigurInfo,
  type PlanShot,
  type ShotPlatz,
} from "@/lib/studio/shot-planer"
import { platzVorschau } from "@/lib/studio/shot-platz-vorschau"
import { AUF_KISTE } from "@/lib/studio/zugang-namen"
import { cn } from "@/lib/utils"

import { Fsk18Ergebnis, Fsk18Sticker, useFsk18Zu } from "./fsk18"
import { SpeedVorschau } from "./speed-vorschau"
import { WeicherRegler } from "./weicher-regler"

/** Live-Bild: lange Seite in Pixeln und Proben (schnell, nur zum Einrichten) */
const LIVE_LANG = 480
const LIVE_PROBEN = 8
/** so lange nach der letzten Änderung, bis Blender ein neues Bild bekommt */
const LIVE_WARTEN = 400
/** fertige Shots: lange Seite in Pixeln */
const RENDER_LANG = 1536

/** was der Entwurf in „Kamera“ hält – gespeichert wird er mit „Pose speichern“ */
type Kamera = Pick<
  PlanShot,
  "format" | "winkel" | "neigung" | "rahmen" | "brennweite" | "ziel"
>

const kameraVon = (s: PlanShot): Kamera => ({
  format: s.format,
  winkel: s.winkel,
  neigung: s.neigung,
  rahmen: [s.rahmen[0], s.rahmen[1]],
  brennweite: s.brennweite,
  ...(s.ziel ? { ziel: s.ziel } : {}),
})
const gleich = (a: Kamera, b: Kamera) =>
  JSON.stringify(kameraVon(a as PlanShot)) ===
  JSON.stringify(kameraVon(b as PlanShot))

const FELD =
  "flex min-h-0 flex-col gap-2 rounded-xl border border-white/10 bg-black/20 p-3"
const TITEL = "text-[13px] font-semibold text-zinc-200"
const LEISTE =
  "flex min-w-0 flex-1 items-center gap-0.5 rounded-lg border border-white/10 bg-black/20 p-0.5"
const CHIP =
  "min-w-0 truncate rounded-md px-1 py-0.5 text-[12.5px] whitespace-nowrap transition-colors disabled:opacity-50"
const CHIP_AN = "bg-primary/20 font-bold text-foreground"
const CHIP_AUS = "font-medium text-zinc-300 hover:text-foreground"
const KNOPF =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/12 px-3 py-1.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40"

const warte = (ms: number) => new Promise((r) => setTimeout(r, ms))
const meldung = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Die Live-Sitzung der Brücke für diese Figur: was die Sitzung ausmacht (wie im Licht-Panel). */
function sitzungVon(modell: ModelChoice | undefined) {
  const blend = modell?.blend ?? modell?.pruefung?.blend
  if (!modell?.pruefung || !blend) return null
  return {
    pfad: modell.pfad,
    blend,
    ausblenden: modelHidden(modell),
    ...(modell.pose ? { pose: modell.pose } : {}),
    ...(modell.dazPose ? { daz_pose: modell.dazPose } : {}),
    ...(modell.mimik ? { mimik: modell.mimik } : {}),
    ...(modell.farben ? { farben: modell.farben } : {}),
  }
}
type Sitzung = NonNullable<ReturnType<typeof sitzungVon>>

type LiveStand = { fuer: string; text?: string; fehler?: string }

/**
 * Live-Bild in Clay: eine Blender-Sitzung bleibt offen, jede Änderung schickt nur die Kamera. Kurz nach
 * der letzten Änderung (LIVE_WARTEN) geht der Auftrag hinaus; ein neuerer ersetzt den älteren.
 */
function useShotLive(
  an: boolean,
  sitzung: Sitzung | null,
  k: Kamera,
  /** „Licht“: echte Materialien im Studiolicht statt Clay */
  licht: boolean,
  /** „Speed“ gewählt: keine Blender-Bilder bestellen, die Sitzung bleibt aber offen */
  pausiert: boolean
) {
  const [bild, setBild] = useState<{ url: string; fuer: string } | null>(null)
  const [stand, setStand] = useState<LiveStand | null>(null)
  const sitzungKey = sitzung ? JSON.stringify(sitzung) : ""
  const auftrag = {
    ansicht: licht ? "textur" : "clay",
    licht: licht ? "studio" : "stufe1",
    groesse: pixelGroesse(k.format, LIVE_LANG),
    samples: LIVE_PROBEN,
    kamera: shotKamera(k as PlanShot),
  }
  const key =
    an && sitzung && !pausiert ? JSON.stringify([sitzungKey, auftrag]) : ""
  const offen = useRef<{ id: string; fuer: string } | null>(null)
  const lauf = useRef<object | null>(null)

  const beenden = useCallback(() => {
    const alt = offen.current
    offen.current = null
    if (alt) void endLiveBlender(alt.id).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!key || !sitzung || bild?.fuer === key) return
    const warten = window.setTimeout(() => {
      const meiner = {}
      lauf.current = meiner
      const istMeiner = () => lauf.current === meiner
      setStand({ fuer: key, text: "wartet auf Blender" })
      const schritt = (text: string) =>
        setStand((alt) =>
          alt?.fuer === key && !alt.fehler ? { ...alt, text } : alt
        )
      void (async () => {
        try {
          let letzter: string | undefined
          for (let versuch = 0; versuch < 3; versuch++) {
            let id =
              offen.current?.fuer === sitzungKey ? offen.current.id : null
            if (!id) {
              beenden()
              schritt("Blender startet")
              const r = (await startLiveBlender(sitzung)) as {
                id?: string
                fehler?: string
              }
              if (!r?.id)
                throw new Error(
                  r?.fehler ?? "Live-Blender konnte nicht starten."
                )
              offen.current = { id: r.id, fuer: sitzungKey }
              id = r.id
            }
            if (!istMeiner()) return
            const o = (await orderLiveBlender(id, auftrag)) as {
              nummer?: number
              fehler?: string
            }
            if (!o?.nummer) {
              // die Sitzung ist vorbei (ein anderer Auftrag kam zuerst, Neustart): eine neue
              letzter = o?.fehler
              offen.current = null
              continue
            }
            for (;;) {
              await warte(400)
              if (!istMeiner()) return
              const st = (await loadLiveBlender(id)) as {
                status?: string
                schritt?: string
                bild?: { nummer: number; url: string }
                fehler?: { nummer?: number; text?: string } | string
              }
              if (!istMeiner()) return
              if (typeof st.fehler === "string") {
                letzter = st.fehler
                offen.current = null
                break
              }
              if (st.fehler && st.fehler.nummer === o.nummer)
                throw new Error(
                  st.fehler.text ?? "Blender hat kein Bild geliefert."
                )
              if (st.bild && st.bild.nummer >= o.nummer) {
                lauf.current = null
                setBild({ url: st.bild.url, fuer: key })
                setStand(null)
                return
              }
              if (st.status === "fehler") {
                offen.current = null
                throw new Error(st.schritt ?? "Blender ist gescheitert.")
              }
              if (st.status === "ende") {
                offen.current = null
                break
              }
              schritt(
                st.status === "bereit" ? "rendert" : (st.schritt ?? "startet")
              )
            }
          }
          throw new Error(letzter ?? "Live-Blender konnte nicht starten.")
        } catch (caught) {
          if (!istMeiner()) return
          lauf.current = null
          setStand({ fuer: key, fehler: meldung(caught) })
        }
      })()
    }, LIVE_WARTEN)
    return () => window.clearTimeout(warten)
    // der Auftrag ist sein Schlüssel
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // ausgeschaltet oder weg: die Sitzung endet (die Grafikkarte ist sofort frei)
  useEffect(() => {
    if (an) return
    lauf.current = null
    beenden()
  }, [an, beenden])
  useEffect(
    () => () => {
      lauf.current = null
      beenden()
    },
    [beenden]
  )

  return {
    /** das Bild genau zu diesem Entwurf – sonst das letzte (grau überdeckt) */
    bild: bild?.fuer === key ? bild.url : undefined,
    altesBild: bild?.url,
    stand: stand?.fuer === key ? stand : null,
  }
}

type FigurStand =
  | { fuer: string; glb: string; info: FigurInfo }
  | { fuer: string; laedt: true; text: string }
  | { fuer: string; fehler: string }

/**
 * Speed: die Figur als GLB über die Brücke (einmal in Blender auf der CPU exportiert, danach aus dem
 * Zwischenspeicher sofort) – sobald eine Figur gewählt ist, auch ohne Live-Blender.
 */
function useFigurGlb(sitzung: Sitzung | null) {
  const key = sitzung ? JSON.stringify(sitzung) : ""
  const [stand, setStand] = useState<FigurStand | null>(null)
  useEffect(() => {
    if (!key || !sitzung) return
    let aus = false
    void (async () => {
      const start = Date.now()
      try {
        for (;;) {
          const r = (await loadFigurGlb(sitzung)) as {
            status?: string
            glb?: string
            info?: string
            text?: string
            fehler?: string
          } | null
          if (aus) return
          if (r?.status === "fertig" && r.glb && r.info) {
            const antwort = await fetch(r.info, {
              credentials: AUF_KISTE ? "include" : "same-origin",
              cache: "no-store",
            })
            const info = figurInfoLesen(
              antwort.ok ? await antwort.json() : null
            )
            if (!info) throw new Error("Die Maße der Figur fehlen.")
            if (!aus) setStand({ fuer: key, glb: r.glb, info })
            return
          }
          if (r?.status !== "laeuft")
            throw new Error(
              r?.text ??
                r?.fehler ??
                "Die Brücke kennt die Speed-Vorschau noch nicht (erst nach ihrem Neustart)."
            )
          const sek = Math.round((Date.now() - start) / 1000)
          setStand({
            fuer: key,
            laedt: true,
            text: `Speed: Blender speichert die Figur als 3D-Datei … ${sek} s`,
          })
          await warte(1500)
          if (aus) return
        }
      } catch (caught) {
        if (!aus) setStand({ fuer: key, fehler: meldung(caught) })
      }
    })()
    return () => {
      aus = true
    }
    // die Sitzung ist ihr Schlüssel
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return stand?.fuer === key ? stand : null
}

/** Kann dieser Browser WebGL? Seit Chrome 137 gibt es keinen Software-Ersatz mehr: ohne Grafikbeschleunigung (z. B.
 * im eingebauten Browser der Claude-App) fehlt WebGL ganz – dann gibt es kein Speed, nur Clay und Licht aus Blender. */
let webglGeprueft: boolean | undefined
function webglMoeglich(): boolean {
  if (webglGeprueft !== undefined) return webglGeprueft
  try {
    const c = document.createElement("canvas")
    const gl = c.getContext("webgl2") ?? c.getContext("webgl")
    gl?.getExtension("WEBGL_lose_context")?.loseContext()
    webglGeprueft = !!gl
  } catch {
    webglGeprueft = false
  }
  return webglGeprueft
}
const nieAendern = () => () => {}

/** Ausschnitt-Ansicht: Speed (three.js), Clay oder Licht (beide aus Blender) */
const ANSICHTEN = [
  {
    id: "speed",
    text: "Speed",
    titel:
      "Speed: die Figur in Grau, im Browser gezeichnet – folgt jedem Regler sofort",
  },
  {
    id: "clay",
    text: "Clay",
    titel:
      "Clay: das Bild aus Blender in Grau – kommt kurz nach dem Loslassen eines Reglers",
  },
  {
    id: "licht",
    text: "Licht",
    titel:
      "Licht: das Bild aus Blender mit Stoffen und Studiolicht wie bei „Shots rendern“",
  },
] as const
type Ansicht = (typeof ANSICHTEN)[number]["id"]

export function ShotPlanerBlock({
  block,
  flow,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  flow: Flow
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const flowId = useFashionFlows((s) => s.active)
  const shots = shotsVon(block)
  const aktivIndex = Math.max(
    0,
    shots.findIndex((s) => s.id === block.planAktiv)
  )
  const aktiv = shots[aktivIndex] as PlanShot | undefined

  // Shot-Liste: welcher Name gerade per Stift umbenannt wird
  const [umbenennen, setUmbenennen] = useState<string | null>(null)

  // der Entwurf in „Kamera“ – gehört zum gewählten Platz, gespeichert mit „Pose speichern“
  const [entwurf, setEntwurf] = useState<{ fuer: string; k: Kamera } | null>(
    null
  )
  const k: Kamera | undefined =
    aktiv && entwurf?.fuer === aktiv.id ? entwurf.k : aktiv && kameraVon(aktiv)
  const geaendert = !!aktiv && !!k && !gleich(k, kameraVon(aktiv))

  // die Figur: der Blender-Modell-Baustein am Eingang „Modell“
  const quelle = flow.links.find(
    (l) => l.to === block.id && l.port === "modell"
  )
  const figur = flow.blocks.find((b) => b.id === quelle?.from)
  const modell = figur && !figur.off ? figur.modell : undefined
  const sitzung = sitzungVon(modell)
  const modellKey = sitzung ? JSON.stringify(sitzung) : ""

  // nur EIN Live-Bild im Studio (live-vorschau.ts): Einschalten schaltet die anderen aus
  const liveAn = useLiveAn(flowId, block.id)
  const einschalten = useLiveVorschau((s) => s.einschalten)
  const liveWecken = () => {
    if (!liveAn && sitzung) einschalten(flowId, block.id)
  }
  // den Workflow verlassen: das Live-Bild geht aus
  useEffect(
    () => () => {
      const an = useLiveVorschau.getState().an
      if (an?.flow === flowId && an.block === block.id)
        useLiveVorschau.getState().ausschalten(flowId)
    },
    [flowId, block.id]
  )
  // Ausschnitt: Speed / Clay / Licht (Chips beim Darüberfahren); Clay und Licht zeigen Speed, bis Blender so weit ist
  const [ansichtGewaehlt, setAnsicht] = useState<Ansicht>("clay")
  const [speedStand, setSpeedStand] = useState<{
    laedt: boolean
    fehler?: string
  } | null>(null)
  // ohne WebGL oder wenn Speed scheitert: Clay aus Blender statt eines Fehlerkastens, der Speed-Chip ist dann aus
  const webgl = useSyncExternalStore(nieAendern, webglMoeglich, () => true)
  const speedKaputt = !webgl
    ? "Speed geht gerade nicht: dein Browser hat kein WebGL (meist nach einem Grafik-Absturz). Starte den Browser neu – in Chrome „chrome://restart“ in die Adresszeile. Bis dahin zeigt Clay das Bild aus Blender."
    : speedStand?.fehler
      ? `Speed klappt gerade nicht (${speedStand.fehler}). Starte den Browser neu – in Chrome „chrome://restart“ in die Adresszeile. Bis dahin zeigt Clay das Bild aus Blender.`
      : null
  const ansicht: Ansicht =
    ansichtGewaehlt === "speed" && speedKaputt ? "clay" : ansichtGewaehlt
  const live = useShotLive(
    liveAn && !!aktiv,
    sitzung,
    k ?? kameraVon(STANDARD_SHOTS[0]!),
    ansicht === "licht",
    ansicht === "speed"
  )
  const figurGlb = useFigurGlb(sitzung)
  const speed = figurGlb && "glb" in figurGlb ? figurGlb : null
  const standbild = useRef<(() => string | null) | null>(null)
  const speedZeigen =
    !!speed && !speedKaputt && (ansicht === "speed" || !live.bild)
  const blenderBild = ansicht === "speed" ? undefined : live.bild
  const [speichert, setSpeichert] = useState(false)
  const fskZu = useFsk18Zu()

  const aendern = (teil: Partial<Kamera>) => {
    if (!aktiv || !k) return
    setEntwurf({ fuer: aktiv.id, k: { ...k, ...teil } })
    liveWecken()
  }
  // Maus im Ausschnitt (Hendrik 08.12.2026): Ziehen und Rad stellen die Kamera wie die Regler
  const ausgang = aktiv ? kameraVon(ausgangsKamera(aktiv)) : undefined
  const zurueckDa = !!k && !!ausgang && !gleich(k, ausgang)
  const mausZug = useRef<{
    id: number
    x: number
    y: number
    hoehe: number
    art: "hoehe" | "neigung" | "orbit" | "fahrt"
    k: Kamera
  } | null>(null)
  const ausschnitt = useRef<HTMLDivElement>(null)
  const rad = useRef<(e: WheelEvent) => void>(() => {})
  useEffect(() => {
    rad.current = (e) => {
      if (!k || disabled) return
      e.preventDefault()
      e.stopPropagation()
      aendern(kameraZoomen(k, e.deltaY))
    }
  })
  const mitAusschnitt = !!aktiv
  useEffect(() => {
    const el = ausschnitt.current
    if (!el) return
    // das Rad zoomt die Kamera – nicht die Arbeitsfläche dahinter
    const drehen = (e: WheelEvent) => rad.current(e)
    el.addEventListener("wheel", drehen, { passive: false })
    return () => el.removeEventListener("wheel", drehen)
  }, [mitAusschnitt])
  const waehlen = (id: string) => {
    if (id === block.planAktiv) return
    onPatch({ planAktiv: id })
    liveWecken()
  }
  const shotsSpeichern = (
    planShots: PlanShot[],
    extra: Partial<FlowBlock> = {}
  ) => onPatch({ planShots, ...extra })

  const poseSpeichern = async () => {
    if (!aktiv || !k) return
    let vorschau = blenderBild ?? (geaendert ? undefined : aktiv.vorschau)
    // kein Blender-Bild: ein Standbild aus Speed (hochgeladen wie ein Anhang, sonst als data:-URL)
    const roh = !vorschau && speed ? standbild.current?.() : null
    if (roh) {
      setSpeichert(true)
      try {
        const blob = await (await fetch(roh)).blob()
        vorschau = (
          await uploadMedia(
            new File([blob], "speed-standbild.png", { type: "image/png" })
          )
        ).url
      } catch {
        vorschau = roh
      } finally {
        setSpeichert(false)
      }
    }
    shotsSpeichern(
      shotAendern(shots, aktiv.id, {
        ...k,
        ziel: k.ziel,
        vorschau,
        // dieselbe Kamera: ein fertiges Render bleibt gültig
        ...(geaendert
          ? {}
          : { render: aktiv.render, renderFuer: aktiv.renderFuer }),
      })
    )
    setEntwurf(null)
  }

  /* ------------------------------------------------ Shots rendern (einer nach dem anderen) */
  const [rendern, setRendern] = useState<{
    text: string
    fehler?: boolean
  } | null>(null)
  const renderJob = useRef<string | null>(null)
  const renderStop = useRef(false)
  const zuRendern = shots.filter(
    (s) => s.vorschau && s.renderFuer !== renderKey(s, modellKey)
  )
  const renderLaeuft = !!rendern && !rendern.fehler && rendern.text !== ""
  /** der Baustein, wie er jetzt gespeichert ist (lange Läufe: nicht der Stand beim Klick) */
  const blockJetzt = (fid = flowId) =>
    useFashionFlows.getState().flows[fid]?.blocks.find((b) => b.id === block.id)
  /** true, wenn alle offenen Plätze fertig gerendert sind (nicht abgebrochen, kein Fehler) */
  const shotsRendern = async (nur?: string): Promise<boolean> => {
    if (!sitzung || renderLaeuft) return false
    const fid = flowId
    renderStop.current = false
    // nur: der eine Platz, dessen Pfeil geklickt wurde (Hendrik 09.12.2026) – die anderen bleiben, wie sie sind
    const liste = nur ? zuRendern.filter((s) => s.id === nur) : zuRendern
    try {
      for (const [i, s] of liste.entries()) {
        if (renderStop.current) break
        const nr =
          shotsVon(blockJetzt(fid) ?? block).findIndex((x) => x.id === s.id) + 1
        setRendern({
          text: `Platz ${nr} (${i + 1} von ${liste.length}): wartet auf Blender`,
        })
        const { art: _art, ...kamera } = shotKamera(s)
        void _art
        const start = (await startBlenderModel({
          pfad: sitzung.pfad,
          blend: sitzung.blend,
          aufnahmen: [{ ...kamera, licht: "studio" }],
          ausblenden: sitzung.ausblenden,
          groesse: pixelGroesse(s.format, RENDER_LANG),
          qualitaet: "fein",
          hintergrund: "grau",
          ...(sitzung.pose ? { pose: sitzung.pose } : {}),
          ...(sitzung.daz_pose ? { daz_pose: sitzung.daz_pose } : {}),
          ...(sitzung.mimik ? { mimik: sitzung.mimik } : {}),
          ...(sitzung.farben ? { farben: sitzung.farben } : {}),
        })) as { id?: string; fehler?: string }
        if (!start?.id)
          throw new Error(start?.fehler ?? "Blender konnte nicht starten.")
        renderJob.current = start.id
        let url: string | undefined
        for (;;) {
          await warte(1500)
          const st = (await loadBlenderModelStatus(start.id)) as {
            status?: string
            schritt?: string
            fehler?: string
            ergebnis?: { bilder?: { url: string }[] }
          }
          if (st.status === "completed") {
            url = st.ergebnis?.bilder?.[0]?.url
            if (!url) throw new Error("Blender hat kein Bild geliefert.")
            break
          }
          if (st.status === "canceled") break
          if (st.status === "failed")
            throw new Error(st.fehler ?? "Blender hat kein Bild geliefert.")
          setRendern({
            text: `Platz ${nr} (${i + 1} von ${liste.length}): ${st.schritt ?? "rendert"}`,
          })
        }
        renderJob.current = null
        if (!url) break
        const jetzt = blockJetzt(fid)
        if (!jetzt) break
        useFashionFlows.getState().patchBlock(fid, block.id, {
          planShots: shotAendern(shotsVon(jetzt), s.id, {
            render: url,
            renderFuer: renderKey(s, modellKey),
          }),
        })
      }
      setRendern(null)
      return !renderStop.current
    } catch (caught) {
      renderJob.current = null
      setRendern({
        text: `Rendern ging nicht: ${meldung(caught)}`,
        fehler: true,
      })
      return false
    }
  }

  /* ------------------------------------------------ Blatt fertigstellen (KI je Platz und das fertige Blatt) */
  const blattJob = useRef<string | null>(null)
  const figurText = block.planFigur ?? ""
  const blattTitel =
    (sitzung?.blend.split("/").pop() ?? "").replace(/\.blend$/i, "").trim() ||
    "Charakter-Sheet"
  const blattFertigstellen = async (nur?: string) => {
    if (renderLaeuft) return
    const fid = flowId
    const figur = figurText.trim()
    // erst rendern, was noch fehlt (dieselbe Logik wie „Shots rendern“)
    if (zuRendern.length && sitzung && !(await shotsRendern(nur))) return
    const liste = blattShots(shotsVon(blockJetzt(fid) ?? block), figur)
    if (!liste.length) {
      setRendern({
        text: "Blatt ging nicht: Es ist noch kein Platz gerendert – erst eine Pose speichern.",
        fehler: true,
      })
      return
    }
    renderStop.current = false
    setRendern({ text: "Blatt: wird eingereiht …" })
    try {
      const start = (await startShotBlatt({
        shots: liste,
        figur,
        titel: blattTitel,
      })) as { request_id?: string; fehler?: string }
      if (!start?.request_id)
        throw new Error(
          start?.fehler ?? "Die Brücke hat den Auftrag nicht angenommen."
        )
      blattJob.current = start.request_id
      if (renderStop.current) void cancelShotBlatt(start.request_id)
      for (;;) {
        await warte(2000)
        const st = (await loadShotBlatt(start.request_id)) as {
          status?: string
          position?: number
          schritt?: string
          url?: string
          felder?: { id: string; ki: string; frei?: string | null }[]
          error?: { detail?: string }
          fehler?: string
        }
        if (st.fehler) throw new Error(st.fehler)
        if (st.status === "canceled") {
          setRendern(null)
          return
        }
        if (st.status === "failed")
          throw new Error(
            st.error?.detail ?? "Die Brücke hat kein Blatt geliefert."
          )
        if (st.status === "completed" && st.url) {
          const jetzt = blockJetzt(fid)
          if (jetzt) {
            // die KI-Bilder je Platz – nur, wenn sein Render noch dasselbe ist wie beim Abschicken
            let neu = shotsVon(jetzt)
            for (const f of st.felder ?? []) {
              const s = neu.find((x) => x.id === f.id)
              const gesendet = liste.find((x) => x.id === f.id)
              if (!s || !gesendet || s.render !== gesendet.bild) continue
              neu = shotAendern(neu, s.id, {
                ki: f.ki,
                frei: f.frei ?? undefined,
                kiFuer: kiKey(s, figur),
              })
            }
            useFashionFlows
              .getState()
              .patchBlock(fid, block.id, { planShots: neu, planBlatt: st.url })
          }
          setRendern(null)
          return
        }
        setRendern({
          text:
            st.status === "queued"
              ? `Blatt: wartet in der Warteschlange${st.position ? ` (Platz ${st.position})` : ""}`
              : `Blatt – ${st.schritt ?? "rechnet …"}`,
        })
      }
    } catch (caught) {
      setRendern({ text: `Blatt ging nicht: ${meldung(caught)}`, fehler: true })
    } finally {
      blattJob.current = null
    }
  }

  const renderAbbrechen = () => {
    renderStop.current = true
    if (renderJob.current)
      void cancelBlenderModel(renderJob.current).catch(() => undefined)
    if (blattJob.current)
      void cancelShotBlatt(blattJob.current).catch(() => undefined)
  }

  /* ------------------------------------------------ das Blatt: verschieben und größer ziehen */
  const blatt = useRef<HTMLDivElement>(null)
  const [zug, setZug] = useState<{ id: string; platz: ShotPlatz } | null>(null)
  const zugJetzt = useRef<{ id: string; platz: ShotPlatz } | null>(null)
  const zugStart = useRef<{
    id: string
    art: "schieben" | "groesse"
    x0: number
    y0: number
    p0: ShotPlatz
    bw: number
    bh: number
    bewegt: boolean
  } | null>(null)
  const runter = (
    e: ReactPointerEvent<HTMLElement>,
    s: PlanShot,
    art: "schieben" | "groesse"
  ) => {
    if (e.button !== 0) return
    // die Leinwand darunter soll den Baustein nicht mitziehen
    e.stopPropagation()
    if (disabled || !blatt.current) return
    e.preventDefault()
    const box = blatt.current.getBoundingClientRect()
    e.currentTarget.setPointerCapture(e.pointerId)
    zugStart.current = {
      id: s.id,
      art,
      x0: e.clientX,
      y0: e.clientY,
      p0: s.platz,
      bw: box.width,
      bh: box.height,
      bewegt: false,
    }
  }
  const bewegen = (e: ReactPointerEvent<HTMLElement>) => {
    const z = zugStart.current
    if (!z) return
    const px = e.clientX - z.x0
    const py = e.clientY - z.y0
    if (!z.bewegt && Math.hypot(px, py) < 3) return
    z.bewegt = true
    const dx = px / z.bw
    const dy = py / z.bh
    const platz =
      z.art === "schieben"
        ? platzVerschieben(z.p0, dx, dy)
        : platzGroesse(z.p0, dx, dy)
    zugJetzt.current = { id: z.id, platz }
    setZug(zugJetzt.current)
  }
  const los = () => {
    const z = zugStart.current
    zugStart.current = null
    if (!z) return
    const fertig = zugJetzt.current
    zugJetzt.current = null
    setZug(null)
    if (z.bewegt && fertig)
      shotsSpeichern(
        shots.map((s) =>
          s.id === fertig.id ? { ...s, platz: fertig.platz } : s
        ),
        { planAktiv: fertig.id }
      )
    else if (!z.bewegt) waehlen(z.id)
  }

  const leeren = (id: string) => {
    const neu = shotLeeren(shots, id)
    shotsSpeichern(
      neu,
      neu.some((s) => s.id === block.planAktiv) ? {} : { planAktiv: neu[0]?.id }
    )
  }
  const hinzufuegen = () => {
    if (shots.length >= MAX_SHOTS) return
    const neu = neuerShot(shots, aktiv && k ? { ...aktiv, ...k } : undefined)
    shotsSpeichern([...shots, neu], { planAktiv: neu.id })
    setEntwurf(null)
  }

  const fertigRender = shots.filter((s) => s.render).length

  return (
    <div
      className="flex flex-col gap-3"
      // Regler, Listen und das Blatt: Ziehen darin bewegt nicht den Baustein
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="grid grid-cols-[15rem_minmax(0,1.15fr)_minmax(0,1.6fr)] items-stretch gap-3">
        {/* 1 – Shot-Liste */}
        <section className={FELD} aria-label="Shot-Liste">
          <span className={TITEL}>Shot-Liste</span>
          <ol className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1">
            {shots.map((s, i) => {
              const gewaehlt = s.id === aktiv?.id
              return (
                <li key={s.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => waehlen(s.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") waehlen(s.id)
                    }}
                    className={cn(
                      "group flex w-full cursor-pointer items-center gap-3 rounded-lg border px-2.5 py-2.5 text-left transition-colors",
                      gewaehlt
                        ? "border-[#EF9F27]/70 bg-[#EF9F27]/10"
                        : "border-white/8 hover:border-white/20 hover:bg-white/5"
                    )}
                  >
                    <span
                      className="flex size-8 shrink-0 items-center justify-center rounded-md text-[17px] font-bold text-black"
                      style={{ background: RAHMEN_FARBE }}
                    >
                      {i + 1}
                    </span>
                    {umbenennen === s.id ? (
                      <input
                        autoFocus
                        value={s.name}
                        disabled={disabled}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          e.stopPropagation()
                          if (e.key === "Enter" || e.key === "Escape")
                            setUmbenennen(null)
                        }}
                        onBlur={() => setUmbenennen(null)}
                        onChange={(e) =>
                          shotsSpeichern(
                            shots.map((x) =>
                              x.id === s.id ? { ...x, name: e.target.value } : x
                            )
                          )
                        }
                        aria-label={`Name von Platz ${i + 1}`}
                        className="min-w-0 flex-1 rounded bg-black/30 px-1 text-[15px] font-semibold text-foreground outline-none focus:ring-1 focus:ring-white/30"
                      />
                    ) : (
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate text-[15px]",
                          gewaehlt
                            ? "font-semibold text-foreground"
                            : "font-medium text-zinc-200"
                        )}
                      >
                        {s.name}
                      </span>
                    )}
                    {umbenennen !== s.id ? (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={(e) => {
                          e.stopPropagation()
                          setUmbenennen(s.id)
                        }}
                        title="Umbenennen"
                        aria-label={`Platz ${i + 1} umbenennen`}
                        className="flex size-6 shrink-0 items-center justify-center rounded-md text-q-text-secondary opacity-0 transition-opacity group-hover:opacity-100 hover:bg-white/10 hover:text-foreground focus-visible:opacity-100"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                    ) : null}
                    <span
                      title={
                        s.render
                          ? "gerendert"
                          : s.vorschau
                            ? "Pose gespeichert"
                            : "frei"
                      }
                      className={cn(
                        "size-2.5 shrink-0 rounded-full",
                        s.render
                          ? "bg-emerald-400"
                          : s.vorschau
                            ? "bg-[#EF9F27]"
                            : "bg-white/15"
                      )}
                    />
                  </div>
                </li>
              )
            })}
          </ol>
        </section>

        {/* 2 – Ausschnitt (Live-Bild in Clay) und rechts daneben die Kamera-Regler */}
        <section className={FELD} aria-label="Ausschnitt und Kamera">
          <div className="grid grid-cols-[minmax(0,1fr)_16rem] gap-3">
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex h-[36rem] items-center justify-center">
                <div
                  ref={ausschnitt}
                  title={
                    k
                      ? "Linke Maustaste ziehen: waagerecht um die Figur drehen, senkrecht Kamera hoch/runter · Rechte Maustaste: neigen · Umschalt + links: frei drehen · Alt oder Strg + links: hin- und wegfahren · Mausrad: zoomen"
                      : undefined
                  }
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={(e) => {
                    if (!k || disabled || (e.button !== 0 && e.button !== 2))
                      return
                    if ((e.target as HTMLElement).closest("button")) return
                    e.preventDefault()
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId)
                    } catch {
                      // ohne Einfangen geht das Ziehen auch, nur nicht über den Rand hinaus
                    }
                    mausZug.current = {
                      id: e.pointerId,
                      x: e.clientX,
                      y: e.clientY,
                      hoehe: e.currentTarget.clientHeight,
                      art:
                        e.button === 2
                          ? "neigung"
                          : e.altKey || e.ctrlKey
                            ? "fahrt"
                            : e.shiftKey
                              ? "orbit"
                              : "hoehe",
                      k,
                    }
                  }}
                  onPointerMove={(e) => {
                    const z = mausZug.current
                    if (!z || z.id !== e.pointerId) return
                    aendern(
                      kameraZiehen(
                        z.k,
                        z.art,
                        e.clientX - z.x,
                        e.clientY - z.y,
                        z.hoehe
                      )
                    )
                  }}
                  onPointerUp={() => {
                    mausZug.current = null
                  }}
                  onPointerCancel={() => {
                    mausZug.current = null
                  }}
                  className="group relative flex max-h-full max-w-full cursor-grab touch-none items-center justify-center overflow-hidden rounded-md border border-white/10 bg-[#3a3936] select-none active:cursor-grabbing"
                  style={{
                    aspectRatio: k
                      ? `${verhaeltnis(k.format)[0]} / ${verhaeltnis(k.format)[1]}`
                      : "1",
                    height:
                      k &&
                      verhaeltnis(k.format)[0] / verhaeltnis(k.format)[1] > 1.4
                        ? "auto"
                        : "100%",
                    width:
                      k &&
                      verhaeltnis(k.format)[0] / verhaeltnis(k.format)[1] > 1.4
                        ? "100%"
                        : "auto",
                  }}
                >
                  {!speedZeigen &&
                  ansicht !== "speed" &&
                  (live.bild || live.altesBild) ? (
                    <Fsk18Ergebnis klein>
                      {/* eslint-disable-next-line @next/next/no-img-element -- das Live-Bild der Brücke */}
                      <img
                        src={live.bild ?? live.altesBild}
                        alt={
                          ansicht === "licht"
                            ? "Live-Bild mit Studiolicht"
                            : "Live-Bild in Clay"
                        }
                        className={cn(
                          "size-full object-contain transition-opacity",
                          !live.bild && "opacity-40"
                        )}
                      />
                    </Fsk18Ergebnis>
                  ) : null}
                  {speed && k && webgl ? (
                    // bleibt geladen, auch wenn gerade das Blender-Bild zu sehen ist (sofort wieder da)
                    <div
                      className={cn(
                        "absolute inset-0",
                        !speedZeigen && "invisible"
                      )}
                    >
                      {/* FSK 18: eine Leinwand lässt sich nicht einpacken (keine eigene Höhe) – Unschärfe und Sticker direkt */}
                      <SpeedVorschau
                        glb={speed.glb}
                        info={speed.info}
                        kamera={k}
                        breiteZuHoehe={
                          pixelGroesse(k.format, LIVE_LANG)[0] /
                          pixelGroesse(k.format, LIVE_LANG)[1]
                        }
                        onStandbild={(holen) => {
                          standbild.current = holen
                        }}
                        onStand={setSpeedStand}
                        className={cn(
                          "block size-full transition-[filter] duration-500",
                          fskZu && "blur-xl brightness-75 saturate-50"
                        )}
                      />
                      {fskZu ? <Fsk18Sticker /> : null}
                    </div>
                  ) : null}
                  {ansicht === "speed" || speedZeigen ? (
                    <SpeedHinweis
                      sitzung={!!sitzung}
                      figur={figurGlb}
                      stand={speedStand}
                      blender={
                        ansicht !== "speed" && live.stand && !live.stand.fehler
                          ? (live.stand.text ?? "wartet auf Blender")
                          : null
                      }
                    />
                  ) : (
                    <LiveHinweis
                      sitzung={!!sitzung}
                      an={liveAn}
                      hatBild={!!live.bild}
                      stand={live.stand}
                    />
                  )}
                  {zurueckDa && ausgang ? (
                    <button
                      type="button"
                      disabled={disabled}
                      title={`Zurück zur Ausgangs-Kamera von „${aktiv?.name ?? "Platz"}“`}
                      onClick={() => {
                        if (!aktiv) return
                        setEntwurf({ fuer: aktiv.id, k: ausgang })
                        liveWecken()
                      }}
                      className="absolute top-2 right-2 z-20 inline-flex items-center gap-1 rounded-md border border-white/20 bg-black/60 px-2 py-1 text-[11.5px] font-semibold text-zinc-100 backdrop-blur transition-colors hover:bg-black/80"
                    >
                      <RotateCcw className="size-3.5" />
                      Zurück
                    </button>
                  ) : null}
                  {sitzung ? (
                    <div
                      role="radiogroup"
                      aria-label="Ansicht im Ausschnitt"
                      className="absolute inset-x-0 bottom-2 z-20 flex justify-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
                    >
                      {ANSICHTEN.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          role="radio"
                          aria-checked={ansicht === a.id}
                          disabled={a.id === "speed" && !!speedKaputt}
                          title={
                            a.id === "speed" && speedKaputt
                              ? speedKaputt
                              : a.titel
                          }
                          onClick={() => {
                            setAnsicht(a.id)
                            if (a.id !== "speed") liveWecken()
                          }}
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold backdrop-blur transition-colors",
                            ansicht === a.id
                              ? "border-[#EF9F27] bg-[#EF9F27]/85 text-black"
                              : "border-white/25 bg-black/55 text-zinc-200 hover:bg-black/75",
                            "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-black/55"
                          )}
                        >
                          {a.text}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {aktiv && k ? (
                  <>
                    <ChipZeile
                      label="Ziel"
                      werte={ZIELE.map((z) => ({ wert: z.id, text: z.text }))}
                      wert={zielWahl(k)}
                      disabled={disabled}
                      onWahl={(wahl) => aendern(zielSetzen(wahl))}
                    />
                    <FormatZeile
                      format={k.format}
                      disabled={disabled}
                      onFormat={(format) => aendern({ format })}
                    />
                  </>
                ) : null}
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-1 flex-col justify-center gap-2">
                <span className="text-[18px] font-bold text-foreground">
                  Kamera
                  {aktiv ? (
                    <span className="ml-2 text-[#f0a050]">
                      Platz {aktivIndex + 1}
                    </span>
                  ) : null}
                </span>
                {geaendert ? (
                  <span className="text-[11px] text-amber-200/90">
                    geändert – noch nicht gespeichert
                  </span>
                ) : null}
                {aktiv && k ? (
                  <>
                    <div className="flex flex-col gap-1">
                      <WeicherRegler
                        dick
                        name="Drehung"
                        wert={k.winkel}
                        text={`${Math.round(k.winkel)}°`}
                        min={WINKEL.min}
                        max={WINKEL.max}
                        schritt={1}
                        disabled={disabled}
                        onChange={(winkel) => aendern({ winkel })}
                      />
                      <WeicherRegler
                        dick
                        name="Höhe"
                        wert={k.neigung}
                        text={`${Math.round(k.neigung)}°${k.neigung > 0 ? " von oben" : k.neigung < 0 ? " von unten" : ""}`}
                        min={NEIGUNG.min}
                        max={NEIGUNG.max}
                        schritt={1}
                        disabled={disabled}
                        onChange={(neigung) => aendern({ neigung })}
                      />
                      <WeicherRegler
                        dick
                        name="Ausschnitt Mitte"
                        wert={rahmenMitte(k.rahmen).mitte}
                        text={`${Math.round(rahmenMitte(k.rahmen).mitte * 100)} % der Höhe`}
                        min={0}
                        max={1}
                        schritt={0.01}
                        disabled={disabled}
                        onChange={(mitte) =>
                          aendern({
                            rahmen: rahmenAus(
                              mitte,
                              rahmenMitte(k.rahmen).groesse
                            ),
                          })
                        }
                      />
                      <WeicherRegler
                        dick
                        name="Ausschnitt Größe"
                        wert={rahmenMitte(k.rahmen).groesse}
                        text={`${Math.round(rahmenMitte(k.rahmen).groesse * 100)} % der Figur`}
                        min={0.04}
                        max={1}
                        schritt={0.01}
                        disabled={disabled}
                        onChange={(groesse) =>
                          aendern({
                            rahmen: rahmenAus(
                              rahmenMitte(k.rahmen).mitte,
                              groesse
                            ),
                          })
                        }
                      />
                      <WeicherRegler
                        dick
                        name="Brennweite"
                        wert={k.brennweite}
                        text={`${Math.round(k.brennweite)} mm`}
                        min={BRENNWEITE.min}
                        max={BRENNWEITE.max}
                        schritt={1}
                        disabled={disabled}
                        onChange={(brennweite) => aendern({ brennweite })}
                      />
                    </div>
                  </>
                ) : (
                  <p className="text-q-caption-sm-regular text-q-text-secondary">
                    Kein Platz da – unten „Platz hinzufügen“.
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={
                  disabled ||
                  !aktiv ||
                  speichert ||
                  (!geaendert && !blenderBild && !speed)
                }
                onClick={() => void poseSpeichern()}
                className="flex h-[4.25rem] w-full shrink-0 items-center justify-center gap-3 rounded-lg border border-[#EF9F27]/60 px-3.5 text-left text-[#ffd79a] transition-colors hover:bg-[#EF9F27]/15 disabled:pointer-events-none disabled:opacity-40"
                title={`Merkt sich die Kamera-Werte und das Bild aus Blender für Platz ${aktivIndex + 1} – ohne Blender-Bild ein Standbild aus Speed`}
              >
                {speichert ? (
                  <Loader2 className="size-6 animate-spin" />
                ) : (
                  <Save className="size-6" />
                )}
                <span className="flex flex-col text-[13px] leading-tight font-semibold">
                  <span>Pose</span>
                  <span>speichern</span>
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* 3 – Blatt 16:9 */}
        <section className={FELD} aria-label="Blatt 16:9">
          <div className="flex items-center gap-2">
            <span className={TITEL}>Blatt 16:9</span>
            <span className="flex-1" />
            <button
              type="button"
              disabled={disabled || shots.length >= MAX_SHOTS}
              onClick={hinzufuegen}
              className={KNOPF}
              title={
                shots.length >= MAX_SHOTS
                  ? `Höchstens ${MAX_SHOTS} Plätze`
                  : "Neuer Platz mit der Kamera des gewählten"
              }
            >
              <Plus className="size-3.5" />
              Platz hinzufügen
            </button>
            <span className="flex-1" />
            {rendern ? (
              <span
                className={cn(
                  "max-w-[28rem] truncate text-[11.5px]",
                  rendern.fehler ? "text-red-300" : "text-q-text-secondary"
                )}
                title={rendern.text}
              >
                {rendern.text}
              </span>
            ) : fertigRender ? (
              <span className="text-[11.5px] text-q-text-secondary">
                {fertigRender} von {shots.length} gerendert
              </span>
            ) : null}

            {renderLaeuft ? (
              <button type="button" onClick={renderAbbrechen} className={KNOPF}>
                <Square className="size-3.5" />
                Abbrechen
              </button>
            ) : (
              <button
                type="button"
                disabled={disabled || !sitzung || !zuRendern.length}
                onClick={() => void shotsRendern()}
                className={cn(
                  KNOPF,
                  "border-primary/50 bg-primary/15 hover:bg-primary/25"
                )}
                title={
                  !sitzung
                    ? "Zuerst im Blender-Modell eine Figur wählen"
                    : !zuRendern.length
                      ? "Alle gefüllten Plätze sind schon gerendert – erst eine Pose speichern"
                      : `Blender rendert ${zuRendern.length} Platz/Plätze fein (je ${RENDER_LANG} px lange Seite)`
                }
              >
                Shots rendern
              </button>
            )}
            {renderLaeuft ? null : (
              <button
                type="button"
                disabled={
                  disabled ||
                  (!shots.some((s) => s.render) &&
                    !(sitzung && zuRendern.length))
                }
                onClick={() => void blattFertigstellen()}
                className={cn(
                  KNOPF,
                  "border-primary bg-primary text-primary-foreground hover:bg-primary/85"
                )}
                title={
                  !shots.some((s) => s.render) && !(sitzung && zuRendern.length)
                    ? "Zuerst Posen speichern und eine Figur wählen"
                    : "Rendert, was fehlt, veredelt jeden Platz mit KI, stellt Figuren und Gesichter frei und setzt das fertige Blatt zusammen (je Platz etwa 50 s)"
                }
              >
                <Sparkles className="size-3.5" />
                Blatt fertigstellen
              </button>
            )}
          </div>
          <label className="flex items-center gap-2">
            <span className="shrink-0 text-[12.5px] font-medium text-zinc-300">
              Figur
            </span>
            <input
              type="text"
              value={figurText}
              disabled={disabled}
              onChange={(e) => onPatch({ planFigur: e.target.value })}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="z. B. Frau Mitte dreißig, gestreifter Hosenanzug, ovale Brille …"
              title="Geht bei „Blatt fertigstellen“ in den Text jedes Platzes"
              className="min-w-0 flex-1 rounded-lg border border-white/12 bg-black/20 px-2.5 py-1.5 text-[12.5px] text-foreground outline-none placeholder:text-zinc-500 focus:border-white/30"
            />
          </label>
          <div
            ref={blatt}
            className="relative aspect-video w-full overflow-hidden rounded-md shadow-[0_6px_24px_rgba(0,0,0,0.45)]"
            style={{ background: BLATT_FARBE }}
          >
            {shots.map((s, i) => {
              const platz = zug?.id === s.id ? zug.platz : s.platz
              const bild = shotBild(s)
              // Kamera (oder Pose) geändert, seit das Bild gerechnet wurde: altes Bild ausgegraut, Pfeil rechnet nur diesen Platz neu
              const veraltet =
                !!s.render &&
                !!s.vorschau &&
                s.renderFuer !== renderKey(s, modellKey)
              const gewaehlt = s.id === aktiv?.id
              return (
                <div
                  key={s.id}
                  onPointerDown={(e) => runter(e, s, "schieben")}
                  onPointerMove={bewegen}
                  onPointerUp={los}
                  onPointerCancel={los}
                  className={cn(
                    "absolute flex touch-none items-center justify-center select-none",
                    disabled ? "cursor-default" : "cursor-move",
                    zug?.id === s.id && "z-10"
                  )}
                  style={{
                    left: `${platz.x * 100}%`,
                    top: `${platz.y * 100}%`,
                    width: `${platz.w * 100}%`,
                    height: `${platz.h * 100}%`,
                    border: `${gewaehlt ? 3 : 2}px solid ${RAHMEN_FARBE}`,
                    boxShadow: gewaehlt
                      ? `0 0 0 3px ${RAHMEN_FARBE}55`
                      : undefined,
                  }}
                >
                  {bild ? (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
                      <Fsk18Ergebnis klein>
                        {/* eslint-disable-next-line @next/next/no-img-element -- Bild der Brücke */}
                        <img
                          src={bild}
                          alt={s.name}
                          draggable={false}
                          className={cn(
                            "max-h-full max-w-full object-contain",
                            veraltet && "opacity-45 grayscale"
                          )}
                        />
                      </Fsk18Ergebnis>
                    </div>
                  ) : (
                    <div className="pointer-events-none absolute inset-1 flex items-center justify-center overflow-hidden rounded-sm bg-[#b5b3ae]">
                      {platzVorschau(s) ? (
                        // eslint-disable-next-line @next/next/no-img-element -- feste, bekleidete Vorschau aus public/ (kein FSK-Inhalt)
                        <img
                          src={platzVorschau(s)}
                          alt=""
                          draggable={false}
                          className="absolute inset-0 size-full object-cover"
                        />
                      ) : null}
                      <span
                        className={cn(
                          "text-[13px] font-medium tracking-wide text-[#6f6d68]",
                          platzVorschau(s)
                            ? "absolute bottom-1.5 left-2 rounded bg-[#b5b3ae]/80 px-1 text-[12px]"
                            : "relative"
                        )}
                      >
                        frei
                      </span>
                    </div>
                  )}
                  <span
                    className="pointer-events-none absolute top-0 left-0 px-1.5 py-0.5 text-[12px] leading-none font-bold text-black"
                    style={{ background: RAHMEN_FARBE }}
                  >
                    {i + 1}
                  </span>
                  <button
                    type="button"
                    disabled={disabled}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => leeren(s.id)}
                    title={
                      bild
                        ? `Platz ${i + 1} leeren`
                        : `Platz ${i + 1} entfernen`
                    }
                    aria-label={
                      bild
                        ? `Platz ${i + 1} leeren`
                        : `Platz ${i + 1} entfernen`
                    }
                    className="absolute right-3.5 bottom-1 flex size-6 items-center justify-center rounded-md bg-white/80 text-red-600 shadow transition-colors hover:bg-red-600 hover:text-white disabled:opacity-40"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                  {veraltet ? (
                    <button
                      type="button"
                      disabled={disabled || renderLaeuft || !sitzung}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => void blattFertigstellen(s.id)}
                      title={
                        sitzung
                          ? `Kamera geändert – nur Platz ${i + 1} neu rendern und veredeln, dann das Blatt neu setzen`
                          : "Kamera geändert – zum Neurechnen im Blender-Modell eine Figur wählen"
                      }
                      aria-label={`Platz ${i + 1} neu rechnen`}
                      className="absolute top-1 right-1 flex size-7 items-center justify-center rounded-full bg-emerald-500 text-white shadow transition-colors hover:bg-emerald-400 disabled:opacity-40"
                    >
                      <RefreshCw className="size-4" />
                    </button>
                  ) : null}
                  <span
                    onPointerDown={(e) => runter(e, s, "groesse")}
                    onPointerMove={bewegen}
                    onPointerUp={los}
                    onPointerCancel={los}
                    title="Ziehen: Platz größer oder kleiner"
                    className={cn(
                      "absolute -right-[2px] -bottom-[2px] size-3 touch-none",
                      disabled ? "cursor-default" : "cursor-nwse-resize"
                    )}
                    style={{ background: RAHMEN_FARBE }}
                  />
                </div>
              )
            })}
          </div>
          <p className="text-center text-[13.5px] text-zinc-300">
            Plätze ziehen zum Verschieben · gelbe Ecke rechts unten ziehen zum
            Vergrößern · Mülleimer leert den Platz
          </p>
          {block.planBlatt ? (
            <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-black/20 p-2">
              <div className="aspect-video h-20 shrink-0 overflow-hidden rounded-md">
                <Fsk18Ergebnis klein>
                  {/* eslint-disable-next-line @next/next/no-img-element -- das fertige Blatt der Brücke */}
                  <img
                    src={block.planBlatt}
                    alt="Fertiges Blatt"
                    className="size-full object-cover"
                  />
                </Fsk18Ergebnis>
              </div>
              <span className="flex-1 text-[13px] font-semibold text-zinc-200">
                Fertiges Blatt
              </span>
              <a
                href={block.planBlatt}
                target="_blank"
                rel="noopener noreferrer"
                className={KNOPF}
              >
                <ExternalLink className="size-3.5" />
                Öffnen
              </a>
            </div>
          ) : null}
          {!sitzung ? (
            <p className="text-q-caption-sm-regular text-q-text-secondary">
              Für das Live-Bild und „Shots rendern“ links im Baustein
              „Blender-Modell“ eine Figur wählen und ihn mit dem Eingang
              „Modell“ verbinden.
            </p>
          ) : null}
        </section>
      </div>
    </div>
  )
}

/** Was über dem Live-Bild steht: wartet, rendert – oder warum es keins gibt. */
function LiveHinweis({
  sitzung,
  an,
  hatBild,
  stand,
}: {
  sitzung: boolean
  an: boolean
  hatBild: boolean
  stand: LiveStand | null
}) {
  const text = !sitzung
    ? "Erst eine Blender-Figur verbinden"
    : !an
      ? "Live-Bild ist aus – „Live-Blender“ oben links einschalten oder einen Regler bewegen"
      : null
  if (text)
    return (
      <span className="absolute inset-x-3 text-center text-[12px] text-q-text-secondary">
        {text}
      </span>
    )
  if (stand?.fehler)
    return (
      <span
        className="absolute inset-x-3 flex flex-col gap-1 rounded-md bg-black/70 p-2 text-center text-[12px] text-amber-100"
        title={stand.fehler}
      >
        <span>
          Das Live-Bild für den Shot-Planer klappt noch nicht. Die Brücke kennt
          die neue Kamera „shot“ vermutlich erst nach ihrem nächsten Neustart.
        </span>
        <span className="truncate text-[10.5px] text-amber-100/60">
          {stand.fehler}
        </span>
      </span>
    )
  if (stand && !hatBild)
    return (
      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[11px] text-zinc-200">
        <Loader2 className="size-3 animate-spin" />
        {stand.text ?? "wartet auf Blender"}
      </span>
    )
  return null
}

/** Was über Speed steht: die 3D-Datei entsteht, ein Fehler – oder dass Blender gerade nachzieht. */
function SpeedHinweis({
  sitzung,
  figur,
  stand,
  blender,
}: {
  sitzung: boolean
  figur: FigurStand | null
  stand: { laedt: boolean; fehler?: string } | null
  blender: string | null
}) {
  if (!sitzung)
    return (
      <span className="absolute inset-x-3 text-center text-[12px] text-q-text-secondary">
        Erst eine Blender-Figur verbinden
      </span>
    )
  const fehler =
    (figur && "fehler" in figur ? figur.fehler : undefined) ?? stand?.fehler
  if (fehler)
    return (
      <span
        className="absolute inset-x-3 flex flex-col gap-1 rounded-md bg-black/70 p-2 text-center text-[12px] text-amber-100"
        title={fehler}
      >
        <span>Die Speed-Vorschau klappt gerade nicht.</span>
        <span className="text-[10.5px] text-amber-100/70">{fehler}</span>
      </span>
    )
  const text =
    figur && "laedt" in figur
      ? figur.text
      : !figur || stand?.laedt
        ? "Speed: die 3D-Figur wird geladen"
        : blender
          ? `Blender: ${blender}`
          : null
  if (!text) return null
  return (
    <span className="absolute top-2 left-2 z-10 inline-flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[11px] text-zinc-200">
      <Loader2 className="size-3 shrink-0 animate-spin" />
      <span className="truncate">{text}</span>
    </span>
  )
}

/** Eine Reihe Chips, einer gewählt – aussehend wie die Zeilen der Lichtstufen. */
function ChipZeile<T extends string>({
  label,
  werte,
  wert,
  disabled,
  onWahl,
}: {
  label: string
  werte: { wert: T; text: string }[]
  wert: T
  disabled: boolean
  onWahl: (wert: T) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-[4.5rem] shrink-0 text-[13px] font-semibold text-zinc-200">
        {label}
      </span>
      <div className={LEISTE}>
        <div
          role="radiogroup"
          aria-label={label}
          className="grid min-w-0 flex-1 auto-cols-[minmax(0,1fr)] grid-flow-col gap-0.5"
        >
          {werte.map((w) => (
            <button
              key={w.wert}
              type="button"
              role="radio"
              aria-checked={w.wert === wert}
              disabled={disabled}
              onClick={() => onWahl(w.wert)}
              className={cn(CHIP, w.wert === wert ? CHIP_AN : CHIP_AUS)}
            >
              {w.text}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

const ARTEN = { pixel: "Pixel", verhaeltnis: "Verhältnis" } as const
type Art = keyof typeof ARTEN

/** Format wie im Lichtstudio (Hendrik 08.12.2026): die festen Formate, „Eigenes“ öffnet die Leiste mit
    Pixel/Verhältnis und Breite × Höhe; der grüne Pfeil übernimmt, das X schließt. Gespeichert wird immer
    das Seitenverhältnis (die Bildgröße ergibt sich aus Live-Bild und Render). */
function FormatZeile({
  format,
  disabled,
  onFormat,
}: {
  format: string
  disabled: boolean
  onFormat: (format: string) => void
}) {
  const fest = (LICHT_FORMATE as readonly string[]).includes(format)
  const [offen, setOffen] = useState(!fest)
  const [art, setArt] = useState<Art>("verhaeltnis")
  const [breite, setBreite] = useState(
    fest ? "" : String(verhaeltnis(format)[0])
  )
  const [hoehe, setHoehe] = useState(fest ? "" : String(verhaeltnis(format)[1]))
  const [uebernommen, setUebernommen] = useState(false)
  const [zuletzt, setZuletzt] = useState(fest ? format : "4:5")
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const b = Number(breite.replace(",", "."))
  const h = Number(hoehe.replace(",", "."))
  const ausgefuellt = breite !== "" && hoehe !== ""
  const fehler = !ausgefuellt
    ? null
    : !(b > 0 && h > 0)
      ? "Bitte zwei Zahlen größer als 0."
      : art === "pixel" && (b < 64 || h < 64 || b > 4096 || h > 4096)
        ? "Pixel zwischen 64 und 4096."
        : art === "verhaeltnis" && (b > 100 || h > 100)
          ? "Höchstens 100 – z. B. 21 × 9."
          : Math.max(b / h, h / b) > 4
            ? "Höchstens 4-mal so breit wie hoch (oder umgekehrt)."
            : null
  const wert = ausgefuellt && !fehler ? `${b}:${h}` : null
  const neu = !!wert && wert !== format

  const uebernehmen = () => {
    if (!neu || !wert) return
    onFormat(wert)
    setUebernommen(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setUebernommen(false), 1400)
  }
  const schliessen = () => {
    setOffen(false)
    setBreite("")
    setHoehe("")
    setUebernommen(false)
    if (!fest) onFormat(zuletzt) // zurück zum zuletzt gewählten festen Format
  }
  const knopf =
    "flex size-5 shrink-0 items-center justify-center rounded-md text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground disabled:opacity-40"

  if (!offen)
    return (
      <div className="flex items-center gap-2">
        <span className="w-[4.5rem] shrink-0 text-[13px] font-semibold text-zinc-200">
          Format
        </span>
        <div className={LEISTE}>
          <div
            role="radiogroup"
            aria-label="Format"
            className="grid min-w-0 flex-1 auto-cols-[minmax(0,1fr)] grid-flow-col gap-0.5"
          >
            {LICHT_FORMATE.map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={f === format}
                disabled={disabled}
                onClick={() => {
                  setZuletzt(f)
                  onFormat(f)
                }}
                className={cn(CHIP, f === format ? CHIP_AN : CHIP_AUS)}
              >
                {f}
              </button>
            ))}
            <button
              type="button"
              disabled={disabled}
              onClick={() => setOffen(true)}
              title="Eigenes Format eintragen – in Pixeln oder als Verhältnis"
              className={cn(CHIP, CHIP_AUS)}
            >
              Eigenes
            </button>
          </div>
        </div>
      </div>
    )

  // die Zahlen stehen direkt in der Leiste, weiß, beim Tippen leuchtend (wie im Lichtstudio)
  const feld =
    "w-14 min-w-0 bg-transparent py-px text-[12px] font-semibold text-white tabular-nums outline-none [appearance:textfield] placeholder:font-normal placeholder:text-white/30 focus:[text-shadow:0_0_8px_rgba(255,255,255,0.75)] disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none"
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-2">
        <div
          role="radiogroup"
          aria-label="Eigenes Format in"
          className="relative grid w-[8.5rem] shrink-0 grid-cols-2 self-stretch overflow-hidden rounded-lg border border-white/10 bg-black/50 p-0.5"
        >
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-white/15 transition-transform duration-300 ease-out",
              art === "verhaeltnis" ? "translate-x-full" : "translate-x-0"
            )}
          />
          {(Object.keys(ARTEN) as Art[]).map((a) => (
            <button
              key={a}
              type="button"
              role="radio"
              aria-checked={art === a}
              disabled={disabled}
              onClick={() => {
                if (a === art) return
                setArt(a)
                setBreite("")
                setHoehe("")
              }}
              className={cn(
                "relative py-1 text-[11px] leading-none transition-colors",
                art === a
                  ? "font-semibold text-foreground"
                  : "text-q-text-secondary hover:text-foreground"
              )}
            >
              {ARTEN[a]}
            </button>
          ))}
        </div>
        <div className={cn(LEISTE, "relative")}>
          <div
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 self-stretch transition-opacity duration-300",
              uebernommen && "opacity-0"
            )}
          >
            <label className="flex flex-1 cursor-text items-center justify-end self-stretch">
              <input
                type="number"
                inputMode="numeric"
                value={breite}
                disabled={disabled}
                placeholder={art === "pixel" ? "Breite" : "3"}
                aria-label={
                  art === "pixel" ? "Breite in Pixeln" : "Verhältnis: Breite"
                }
                onChange={(e) => setBreite(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && uebernehmen()}
                className={cn(feld, "text-right")}
              />
            </label>
            <X
              className="size-3 shrink-0 text-white"
              strokeWidth={3}
              aria-hidden
            />
            <label className="flex flex-1 cursor-text items-center justify-start gap-1.5 self-stretch">
              <input
                type="number"
                inputMode="numeric"
                value={hoehe}
                disabled={disabled}
                placeholder={art === "pixel" ? "Höhe" : "4"}
                aria-label={
                  art === "pixel" ? "Höhe in Pixeln" : "Verhältnis: Höhe"
                }
                onChange={(e) => setHoehe(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && uebernehmen()}
                className={cn(feld, "text-left")}
              />
              {art === "pixel" ? (
                <span className="text-[10px] text-q-text-tertiary">px</span>
              ) : null}
            </label>
          </div>
          <span
            aria-live="polite"
            className={cn(
              "pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-emerald-400 transition-opacity duration-300",
              uebernommen ? "opacity-100" : "opacity-0"
            )}
          >
            {uebernommen ? "übernommen" : ""}
          </span>
          <button
            type="button"
            disabled={disabled || !neu}
            onClick={uebernehmen}
            title="Übernehmen"
            aria-label="Eigenes Format übernehmen"
            tabIndex={neu ? 0 : -1}
            className={cn(
              "flex h-5 shrink-0 items-center justify-center overflow-hidden rounded-md text-emerald-400 transition-all duration-300 hover:bg-emerald-400/15",
              neu ? "w-5 opacity-100" : "pointer-events-none w-0 opacity-0"
            )}
          >
            <CornerDownLeft className="size-3 shrink-0" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={schliessen}
            title="Schließen – das eigene Format gilt dann nicht mehr"
            aria-label="Eigenes Format schließen"
            className={knopf}
          >
            <X className="size-3" />
          </button>
        </div>
      </div>
      {fehler ? (
        <span className="pl-[9rem] text-[10px] leading-tight text-red-400">
          {fehler}
        </span>
      ) : !fest ? (
        <span className="pl-[9rem] text-[10px] leading-tight text-q-text-secondary">
          gilt: {format}
        </span>
      ) : null}
    </div>
  )
}

/**
 * Live-Blender oben links im Kopf des Shot-Planers – derselbe runde Schalter wie in der Beleuchtung
 * (Hendrik 08.12.2026). Nur ein Live-Bild im Studio: Einschalten schaltet die anderen aus.
 */
export function ShotLiveKopf({ block }: { block: FlowBlock }) {
  const flowId = useFashionFlows((s) => s.active)
  const an = useLiveAn(flowId, block.id)
  const live = useLiveVorschau.getState
  return (
    // der Kopf verschiebt den Baustein: der Schalter schaltet nur
    <div
      className="relative z-10 flex items-center"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        role="switch"
        aria-checked={an}
        onClick={() =>
          an ? live().ausschalten(flowId) : live().einschalten(flowId, block.id)
        }
        title="Live-Blender: das Clay-Bild im Ausschnitt folgt jeder Kamera-Änderung – Ausschalten gibt die Grafikkarte frei"
        className="flex items-center gap-2.5"
      >
        <span
          aria-hidden
          className={cn(
            "relative h-6 w-11 shrink-0 rounded-full border transition-colors",
            an
              ? "border-[#e87d0d] bg-[#e87d0d] shadow-[0_0_12px_rgba(232,125,13,0.5)]"
              : "border-[#e87d0d] bg-white/[0.12]"
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 size-[18px] rounded-full shadow transition-[left,background-color]",
              an ? "left-[22px] bg-white" : "left-0.5 bg-[#8a8a8e]"
            )}
          />
        </span>
        <span className="text-[14px] font-bold text-[#f0a050]">
          Live-Blender
        </span>
      </button>
    </div>
  )
}
