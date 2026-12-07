"use client"

/**
 * Baustein „Kamera & Schärfe“ (Shooting, Hendrik 02.12.2026, neu geordnet 03.12.2026): oben eine Kachel je
 * Shot (Kamera 1, 2 … und „+“), darunter groß nebeneinander zwei Shots als 3D-Skizze (Frame 1 → Frame 2) –
 * eine einfache Figur vor der Rückwand, die Kamera kreist um sie – und rechts in Bildhöhe der
 * Blendenstreifen. Mittig darunter der Schieber „Personen schieben“ (weiß) / „Kamera fliegen“ (blau) und
 * die Einstellung in Worten. Unten links Brennweite, Höhe, Abstand und „Fokus auf die Person“ / „Blick zur
 * Kamera“, rechts der Plan von oben. Blau steht nur für die Kamera. Die Regler gleiten weich
 * (weicher-regler.tsx). Alles sofort, ohne Rechnen. Logik: lib/studio/kamera-skizze.ts.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import type { ReactNode } from "react"
import type { PointerEvent as ReactPointerEvent } from "react"
import { Eye, Focus, Move3d, Plus, RotateCcw, User, X } from "lucide-react"

import type { FlowBlock } from "@/lib/studio/fashion-flow"
import {
  ABSTAND_MAX,
  ABSTAND_MIN,
  AUGEN,
  BLENDEN,
  BODEN,
  BRENNWEITE_MAX,
  BRENNWEITE_MIN,
  HOEHE_MAX,
  HOEHE_MIN,
  KAMERA_START,
  type KameraStand,
  WAND_Z,
  aenderung,
  augenAbstand,
  bildwinkel,
  kameraKurz,
  kameraPosition,
  kameraStandLesen,
  projizieren,
  schaerfebereich,
  unschaerfePx,
} from "@/lib/studio/kamera-skizze"
import { cn } from "@/lib/utils"

import { mitAlpha } from "./punkte-leiste"
import {
  KAMERA_BLAU,
  ModusSchieber,
  PERSON_WEISS,
  WeicherRegler,
} from "./weicher-regler"

const BREITE = 720
const HOEHE = 405
const PLAN_B = 400
const PLAN_H = 272
/** höchstens so viele Kameras (Shots) */
const MAX_KAMERAS = 8
const FIGUR = "#f1f1ee"
const LINIE = "rgba(255,255,255,0.16)"
const WAND = "rgba(255,255,255,0.42)"
/** der scharfe Bereich im Plan: hell, nicht blau (Blau ist nur die Kamera) */
const SCHARF = "rgba(255,255,255,0.13)"

const grenze = (w: number, min: number, max: number) =>
  Math.min(max, Math.max(min, w))

/** die Kameras des Bausteins (mindestens eine) */
export function kamerasVon(
  block: Pick<FlowBlock, "kameraStaende">
): KameraStand[] {
  const liste = (block.kameraStaende ?? []).map(kameraStandLesen)
  return liste.length > 0 ? liste : [KAMERA_START]
}

/** Die Kamera für Shot i (ab 0): Shot 1 nimmt Kamera 1 …, die übrigen Shots die letzte. */
export function kameraFuerShot(
  block: Pick<FlowBlock, "kameraStaende">,
  i: number
): KameraStand {
  const liste = kamerasVon(block)
  return liste[Math.min(i, liste.length - 1)]!
}

function linie(
  g: CanvasRenderingContext2D,
  s: KameraStand,
  a: readonly [number, number, number],
  b: readonly [number, number, number]
) {
  // in Stücken, damit Linien hinter der Kamera sauber abbrechen
  const teile = 12
  for (let i = 0; i < teile; i++) {
    const t0 = i / teile
    const t1 = (i + 1) / teile
    const p = projizieren(
      s,
      [
        a[0] + (b[0] - a[0]) * t0,
        a[1] + (b[1] - a[1]) * t0,
        a[2] + (b[2] - a[2]) * t0,
      ],
      BREITE,
      HOEHE
    )
    const q = projizieren(
      s,
      [
        a[0] + (b[0] - a[0]) * t1,
        a[1] + (b[1] - a[1]) * t1,
        a[2] + (b[2] - a[2]) * t1,
      ],
      BREITE,
      HOEHE
    )
    if (!p || !q) continue
    g.beginPath()
    g.moveTo(p.x, p.y)
    g.lineTo(q.x, q.y)
    g.stroke()
  }
}

function zeichneSkizze(g: CanvasRenderingContext2D, s: KameraStand) {
  g.clearRect(0, 0, BREITE, HOEHE)
  g.fillStyle = "#17181a"
  g.fillRect(0, 0, BREITE, HOEHE)
  const c = kameraPosition(s)
  // Rückwand mit Pfeilern – unscharf je nach Abstand
  g.save()
  g.filter = `blur(${unschaerfePx(s, Math.max(0.5, c[2] - WAND_Z), BREITE).toFixed(1)}px)`
  g.strokeStyle = WAND
  g.lineWidth = 1.5
  for (let x = -6; x <= 6; x += 1.5) linie(g, s, [x, 0, WAND_Z], [x, 3, WAND_Z])
  linie(g, s, [-6, 3, WAND_Z], [6, 3, WAND_Z])
  linie(g, s, [-6, 0, WAND_Z], [6, 0, WAND_Z])
  g.restore()
  // Boden
  g.save()
  g.strokeStyle = LINIE
  for (let i = -6; i <= 6; i++) {
    linie(g, s, [i, 0, WAND_Z], [i, 0, 6])
    if (i >= WAND_Z) linie(g, s, [-6, 0, i], [6, 0, i])
  }
  g.restore()
  // Figur: Körper als abgerundeter Balken, Kopf als Kreis
  const fuss = projizieren(s, [s.personX, 0, s.personZ], BREITE, HOEHE)
  const schulter = projizieren(s, [s.personX, 1.42, s.personZ], BREITE, HOEHE)
  const kopf = projizieren(s, [s.personX, AUGEN, s.personZ], BREITE, HOEHE)
  if (!fuss || !schulter || !kopf) return
  g.save()
  g.filter = `blur(${unschaerfePx(s, augenAbstand(s), BREITE).toFixed(1)}px)`
  g.fillStyle = FIGUR
  const halb = 0.22 * fuss.massstab
  const r = Math.min(halb * 0.9, (fuss.y - schulter.y) / 2)
  g.beginPath()
  g.roundRect(
    fuss.x - halb,
    schulter.y,
    halb * 2,
    Math.max(2, fuss.y - schulter.y),
    r
  )
  g.fill()
  const kr = 0.12 * kopf.massstab
  g.beginPath()
  g.arc(kopf.x, kopf.y, kr, 0, Math.PI * 2)
  g.fill()
  if (s.blickKamera) {
    // zwei Augen: die Person schaut in die Kamera
    g.fillStyle = "#17181a"
    for (const seite of [-1, 1]) {
      g.beginPath()
      g.arc(
        kopf.x + seite * kr * 0.36,
        kopf.y - kr * 0.08,
        Math.max(1, kr * 0.13),
        0,
        Math.PI * 2
      )
      g.fill()
    }
  }
  g.restore()
}

function zeichnePlan(g: CanvasRenderingContext2D, s: KameraStand) {
  g.clearRect(0, 0, PLAN_B, PLAN_H)
  g.fillStyle = "#17181a"
  g.fillRect(0, 0, PLAN_B, PLAN_H)
  const m = PLAN_B / 17
  const X = (x: number) => PLAN_B / 2 + x * m
  const Z = (z: number) => PLAN_H * 0.07 + (z - WAND_Z) * m * 0.62
  const c = kameraPosition(s)
  const { nah, fern } = schaerfebereich(s)
  const blick = Math.atan2(s.personX - c[0], s.personZ - c[2])
  const halb = (bildwinkel(s.brennweite) * Math.PI) / 360
  const weit = 14
  // Bildwinkel als Kegel, darin der scharfe Bereich (hell, nicht blau – Blau ist nur die Kamera)
  const punkt = (d: number, w: number) =>
    [
      X(c[0] + Math.sin(blick + w) * d),
      Z(c[2] + Math.cos(blick + w) * d),
    ] as const
  g.fillStyle = SCHARF
  g.beginPath()
  const ende = Math.min(fern, weit)
  ;[
    punkt(nah, -halb),
    punkt(ende, -halb),
    punkt(ende, halb),
    punkt(nah, halb),
  ].forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)))
  g.fill()
  g.strokeStyle = mitAlpha(KAMERA_BLAU, 0.45)
  g.lineWidth = 1.5
  g.beginPath()
  for (const w of [-halb, halb]) {
    const [x, y] = punkt(weit, w)
    g.moveTo(X(c[0]), Z(c[2]))
    g.lineTo(x, y)
  }
  g.stroke()
  g.strokeStyle = WAND
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(X(-6), Z(WAND_Z))
  g.lineTo(X(6), Z(WAND_Z))
  g.stroke()
  const r = m * 0.4
  g.fillStyle = FIGUR
  g.beginPath()
  g.arc(X(s.personX), Z(s.personZ), r, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = KAMERA_BLAU
  g.beginPath()
  g.arc(X(c[0]), Z(c[2]), r, 0, Math.PI * 2)
  g.fill()
}

function Schalter({
  an,
  name,
  icon,
  disabled,
  onChange,
}: {
  an: boolean
  name: string
  icon: ReactNode
  disabled: boolean
  onChange: (an: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={an}
      disabled={disabled}
      onClick={() => onChange(!an)}
      className={cn(
        "flex h-11 items-center justify-center gap-2 rounded-xl border px-3 text-q-caption-sm-medium transition-colors",
        an
          ? "border-white/60 bg-white/12 text-foreground"
          : "border-white/15 text-q-text-secondary hover:border-white/30 hover:text-foreground"
      )}
    >
      {icon}
      {name}
    </button>
  )
}

export function KameraSkizzeEditor({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const gespeichert = kamerasVon(block)
  const anzahl = gespeichert.length
  const aktiv = grenze(block.kameraAktiv ?? 0, 0, anzahl - 1)
  // beim Ziehen und Schieben zeichnet die Skizze den Entwurf; gespeichert wird kurz danach
  const [entwurf, setEntwurf] = useState<KameraStand | null>(null)
  const s = entwurf ?? gespeichert[aktiv]!
  // der neueste Stand, auch zwischen zwei Bildern (die Regler melden bis zu 60-mal je Sekunde)
  const aktuell = useRef(s)
  useLayoutEffect(() => {
    aktuell.current = s
  }, [s])
  const [modus, setModus] = useState<"person" | "kamera">("person")
  const leinwaende = useRef<(HTMLCanvasElement | null)[]>([])
  const plan = useRef<HTMLCanvasElement>(null)
  const zug = useRef<{ x: number; y: number } | null>(null)
  const warte = useRef<number | undefined>(undefined)

  // groß nebeneinander: immer zwei Shots (Frame 1 → Frame 2); der gewählte ist einer davon
  const [paarStart, setPaarStart] = useState(0)
  let links = paarStart
  if (aktiv < links || aktiv > links + 1)
    links = aktiv === anzahl - 1 ? Math.max(0, aktiv - 1) : aktiv
  if (links !== paarStart) setPaarStart(links)
  const paar = [links, links + 1] as const

  const speichern = useCallback(
    (neu: KameraStand) => {
      const liste = [...kamerasVon(block)]
      liste[aktiv] = neu
      onPatch({ kameraStaende: liste, status: "idle", error: undefined })
    },
    [block, aktiv, onPatch]
  )
  const aendern = (teil: Partial<KameraStand>, sofort = false) => {
    const neu = kameraStandLesen({ ...aktuell.current, ...teil })
    aktuell.current = neu
    setEntwurf(neu)
    window.clearTimeout(warte.current)
    warte.current = window.setTimeout(
      () => {
        speichern(neu)
        setEntwurf(null)
      },
      sofort ? 0 : 350
    )
  }
  useEffect(() => () => window.clearTimeout(warte.current), [])
  // das Mausrad braucht immer das neueste aendern, ohne sich bei jedem Bild neu anzumelden
  const aendernNeu = useRef(aendern)
  useLayoutEffect(() => {
    aendernNeu.current = aendern
  })

  const kameraStaende = block.kameraStaende
  useEffect(() => {
    paar.forEach((i, platz) => {
      const g = leinwaende.current[platz]?.getContext("2d")
      const stand = i === aktiv ? s : kamerasVon({ kameraStaende })[i]
      if (g && stand) zeichneSkizze(g, stand)
    })
    const p = plan.current?.getContext("2d")
    if (p) zeichnePlan(p, s)
    // paar hängt nur an links
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, kameraStaende, aktiv, links])

  // das Mausrad fährt die Kamera des gewählten Shots heran – und zoomt nicht die Leinwand der Werkstatt
  useEffect(() => {
    const el = leinwaende.current[aktiv - links]
    if (!el) return
    const rad = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (disabled) return
      aendernNeu.current({
        abstand: grenze(
          aktuell.current.abstand + e.deltaY * 0.004,
          ABSTAND_MIN,
          ABSTAND_MAX
        ),
      })
    }
    el.addEventListener("wheel", rad, { passive: false })
    return () => el.removeEventListener("wheel", rad)
  }, [disabled, aktiv, links])

  const kameraWaehlen = (i: number) => {
    if (i === aktiv) return
    window.clearTimeout(warte.current)
    if (entwurf) speichern(entwurf)
    setEntwurf(null)
    aktuell.current = gespeichert[i] ?? aktuell.current
    onPatch({ kameraAktiv: i })
  }
  const kameraDazu = () => {
    window.clearTimeout(warte.current)
    const liste = [...kamerasVon(block)]
    if (entwurf) liste[aktiv] = entwurf
    setEntwurf(null)
    liste.push(liste[aktiv]!)
    onPatch({
      kameraStaende: liste,
      kameraAktiv: liste.length - 1,
      status: "idle",
      error: undefined,
    })
  }
  const kameraWeg = (i: number) => {
    window.clearTimeout(warte.current)
    setEntwurf(null)
    const liste = kamerasVon(block).filter((_, j) => j !== i)
    onPatch({
      kameraStaende: liste,
      kameraAktiv: Math.min(
        aktiv >= i && aktiv > 0 ? aktiv - 1 : aktiv,
        liste.length - 1
      ),
      status: "idle",
      error: undefined,
    })
  }

  const greifen = (i: number) => (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled || e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    // ein Griff in den anderen Shot wählt ihn und bewegt ihn gleich
    kameraWaehlen(i)
    e.currentTarget.setPointerCapture(e.pointerId)
    zug.current = { x: e.clientX, y: e.clientY }
  }
  const ziehen = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!zug.current) return
    const box = e.currentTarget.getBoundingClientRect()
    // in Pixeln der Skizze, auch wenn die Werkstatt gezoomt ist
    const dx = ((e.clientX - zug.current.x) * BREITE) / box.width
    const dy = ((e.clientY - zug.current.y) * HOEHE) / box.height
    zug.current = { x: e.clientX, y: e.clientY }
    const jetzt = aktuell.current
    if (modus === "person") {
      // nach rechts/links quer zur Kamera, nach oben/unten weg von ihr bzw. auf sie zu
      const w = (jetzt.winkel * Math.PI) / 180
      const quer = dx * 0.012
      const tief = dy * 0.02
      aendern({
        personX: grenze(
          jetzt.personX + Math.cos(w) * quer + Math.sin(w) * tief,
          BODEN.xMin,
          BODEN.xMax
        ),
        personZ: grenze(
          jetzt.personZ - Math.sin(w) * quer + Math.cos(w) * tief,
          BODEN.zMin,
          BODEN.zMax
        ),
      })
    } else {
      aendern({
        winkel: jetzt.winkel - dx * 0.5,
        abstand: grenze(jetzt.abstand + dy * 0.02, ABSTAND_MIN, ABSTAND_MAX),
      })
    }
  }
  const loslassen = () => {
    zug.current = null
  }

  const { nah, fern } = schaerfebereich(s)
  const vorher = aktiv > 0 ? gespeichert[aktiv - 1] : undefined
  const geaendert = vorher ? aenderung(vorher, s) : undefined
  const blendeStufe = BLENDEN.reduce(
    (beste, b, i) =>
      Math.abs(b - s.blende) < Math.abs(BLENDEN[beste]! - s.blende) ? i : beste,
    0
  )
  const kameraFarbe = modus === "kamera"

  return (
    <div className="flex w-[1240px] flex-col gap-4 p-3">
      {/* eine Kachel je Shot – die zwei großen darunter sind das gewählte Paar */}
      <div className="flex flex-wrap items-center gap-2">
        {gespeichert.map((k, i) => (
          <div
            key={i}
            className={cn(
              "group relative flex h-12 w-28 flex-col justify-center rounded-lg border px-2 text-left",
              i === aktiv
                ? "border-white/70 bg-white/10"
                : i === paar[0] || i === paar[1]
                  ? "border-white/30"
                  : "border-white/15 hover:border-white/35"
            )}
          >
            <button
              type="button"
              disabled={disabled}
              onClick={() => kameraWaehlen(i)}
              className="absolute inset-0 rounded-lg"
              aria-label={`Kamera für Shot ${i + 1} zeigen`}
            />
            <span className="pointer-events-none text-q-caption-sm-medium">
              Shot {i + 1}
            </span>
            <span className="pointer-events-none truncate text-[11px] text-q-text-secondary">
              {Math.round(k.brennweite)} mm · f/{k.blende}
            </span>
            {anzahl > 1 ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => kameraWeg(i)}
                aria-label={`Kamera ${i + 1} entfernen`}
                className="absolute -top-1.5 -right-1.5 hidden size-5 items-center justify-center rounded-full bg-neutral-800 text-q-text-secondary ring-1 ring-white/20 group-hover:flex hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            ) : null}
          </div>
        ))}
        {anzahl < MAX_KAMERAS ? (
          <button
            type="button"
            disabled={disabled}
            onClick={kameraDazu}
            title="Neuer Shot – übernimmt die gewählte Kamera"
            aria-label="Neuen Shot anlegen"
            className="flex h-12 w-12 items-center justify-center rounded-lg border border-dashed border-white/25 text-q-text-secondary hover:border-white/50 hover:text-foreground"
          >
            <Plus className="size-5" />
          </button>
        ) : null}
        <button
          type="button"
          disabled={disabled}
          onClick={() => aendern({ ...KAMERA_START }, true)}
          title="Diese Kamera zurücksetzen"
          aria-label="Kamera zurücksetzen"
          className="ml-auto flex size-8 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/5 hover:text-foreground"
        >
          <RotateCcw className="size-4" />
        </button>
      </div>

      {/* Shot und nächster Shot groß nebeneinander, rechts der Blendenstreifen in Bildhöhe */}
      <div className="grid grid-cols-[1fr_1fr_4rem] gap-3">
        {paar.map((i, platz) =>
          i < anzahl ? (
            <div key={platz} className="relative">
              <canvas
                ref={(el) => {
                  leinwaende.current[platz] = el
                }}
                width={BREITE}
                height={HOEHE}
                onPointerDown={greifen(i)}
                onPointerMove={ziehen}
                onPointerUp={loslassen}
                onPointerCancel={loslassen}
                className={cn(
                  "block w-full touch-none rounded-lg transition-shadow",
                  i === aktiv
                    ? kameraFarbe
                      ? "ring-2 ring-[#38bdf8]"
                      : "ring-2 ring-white/80"
                    : "opacity-80 ring-1 ring-white/10 hover:opacity-100 hover:ring-white/30",
                  disabled
                    ? "cursor-default"
                    : i === aktiv
                      ? "cursor-grab active:cursor-grabbing"
                      : "cursor-pointer"
                )}
                aria-label={`3D-Skizze Shot ${i + 1}: Person und Kamera mit der Maus verschieben`}
              />
              <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-black/55 px-2.5 py-0.5 text-q-caption-sm-medium text-foreground">
                Shot {i + 1}
              </span>
              <span className="pointer-events-none absolute top-2 right-2 rounded-full bg-black/55 px-2.5 py-0.5 text-[11px] text-q-text-secondary tabular-nums">
                {Math.round((i === aktiv ? s : gespeichert[i]!).brennweite)} mm
                · f/{(i === aktiv ? s : gespeichert[i]!).blende}
              </span>
            </div>
          ) : (
            <button
              key={platz}
              type="button"
              disabled={disabled || anzahl >= MAX_KAMERAS}
              onClick={kameraDazu}
              className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/20 text-q-text-secondary hover:border-white/45 hover:text-foreground"
            >
              <Plus className="size-6" />
              <span className="text-q-caption-sm-medium">
                Shot {i + 1} anlegen
              </span>
              <span className="text-[11px]">
                übernimmt Shot {aktiv + 1} – dann Kamera oder Person verändern
              </span>
            </button>
          )
        )}
        <WeicherRegler
          senkrecht
          name="Blende"
          wert={blendeStufe}
          text={`f/${BLENDEN[blendeStufe]}`}
          min={0}
          max={BLENDEN.length - 1}
          schritt={1}
          disabled={disabled}
          marken={BLENDEN.map((b, i) => ({ wert: i, text: String(b) }))}
          onChange={(stufe) => aendern({ blende: BLENDEN[stufe] })}
          className="h-full border border-white/10"
        />
      </div>

      {/* mittig: was die Maus bewegt, darunter die Einstellung in Worten */}
      <div className="flex flex-col items-center gap-2">
        <ModusSchieber
          wert={modus}
          onChange={setModus}
          stellungen={[
            {
              id: "person",
              name: "Personen schieben",
              icon: <User className="size-4" />,
              farbe: PERSON_WEISS,
            },
            {
              id: "kamera",
              name: "Kamera fliegen",
              icon: <Move3d className="size-4" />,
              farbe: KAMERA_BLAU,
            },
          ]}
        />
        <span className="text-q-body-md-medium text-foreground">
          {kameraKurz(s)}
        </span>
        {geaendert ? (
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            Gegenüber Shot {aktiv}:{" "}
            {geaendert.kamera && geaendert.person
              ? "Kamera und Person bewegt"
              : geaendert.kamera
                ? "nur die Kamera bewegt – Person und Raum bleiben"
                : geaendert.person
                  ? "die Person hat sich bewegt – die Kamera bleibt"
                  : "noch gleich wie Shot " + aktiv}
          </span>
        ) : null}
      </div>

      {/* links die Kamera-Regler und darunter Fokus/Blick, rechts der Plan von oben mit der Person */}
      <div className="grid grid-cols-[1fr_1fr_4rem] gap-3">
        <div className="flex flex-col gap-1">
          <WeicherRegler
            name="Brennweite"
            wert={s.brennweite}
            text={`${Math.round(s.brennweite)} mm`}
            min={BRENNWEITE_MIN}
            max={BRENNWEITE_MAX}
            schritt={1}
            disabled={disabled}
            onChange={(brennweite) => aendern({ brennweite })}
          />
          <WeicherRegler
            name="Kamerahöhe"
            wert={s.hoehe}
            text={`${s.hoehe.toFixed(1)} m`}
            min={HOEHE_MIN}
            max={HOEHE_MAX}
            schritt={0.05}
            disabled={disabled}
            onChange={(hoehe) => aendern({ hoehe })}
          />
          <WeicherRegler
            name="Abstand"
            wert={s.abstand}
            text={`${s.abstand.toFixed(1)} m`}
            min={ABSTAND_MIN}
            max={ABSTAND_MAX}
            schritt={0.1}
            disabled={disabled}
            onChange={(abstand) => aendern({ abstand })}
          />
          <div className="mt-2 grid grid-cols-2 gap-2 px-1">
            <Schalter
              an={s.fokusPerson}
              name="Fokus auf die Person"
              icon={<Focus className="size-4" />}
              disabled={disabled}
              onChange={(fokusPerson) => aendern({ fokusPerson }, true)}
            />
            <Schalter
              an={s.blickKamera}
              name="Blick zur Kamera"
              icon={<Eye className="size-4" />}
              disabled={disabled}
              onChange={(blickKamera) => aendern({ blickKamera }, true)}
            />
          </div>
        </div>
        <div className="flex flex-col items-center gap-2">
          <canvas
            ref={plan}
            width={PLAN_B}
            height={PLAN_H}
            className="w-full max-w-[400px] rounded-lg ring-1 ring-white/10"
            aria-label="Plan von oben: Person (weiß), Kamera (blau) und der scharfe Bereich"
          />
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            Scharf von {nah.toFixed(1)} bis{" "}
            {fern === Infinity || fern > 99 ? "∞" : fern.toFixed(1)} m
          </span>
        </div>
      </div>
    </div>
  )
}

/** Baustein „Stil & Ersetzen“: der Look in Worten und Ersetzungen, eine je Zeile. */
export function StilEditor({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const feld =
    "w-full resize-y rounded-lg border border-white/12 bg-black/20 px-2.5 py-2 text-q-caption-sm-regular text-foreground placeholder:text-q-text-tertiary focus:border-white/30 focus:outline-none"
  return (
    <div className="flex w-[320px] flex-col gap-3 p-3">
      <label className="flex flex-col gap-1 text-q-caption-sm-medium">
        Stil
        <textarea
          rows={3}
          disabled={disabled}
          value={block.stilText ?? ""}
          onChange={(e) =>
            onPatch({
              stilText: e.target.value,
              status: "idle",
              error: undefined,
            })
          }
          onPointerDown={(e) => e.stopPropagation()}
          placeholder="Filmkorn, warmes Abendlicht, Kodak Portra"
          className={feld}
        />
      </label>
      <label className="flex flex-col gap-1 text-q-caption-sm-medium">
        Ersetzen – eins je Zeile
        <textarea
          rows={4}
          disabled={disabled}
          value={block.ersetzenText ?? ""}
          onChange={(e) =>
            onPatch({
              ersetzenText: e.target.value,
              status: "idle",
              error: undefined,
            })
          }
          onPointerDown={(e) => e.stopPropagation()}
          placeholder={"Kleid rot färben\nHandtasche gegen Rucksack tauschen"}
          className={feld}
        />
      </label>
    </div>
  )
}

/** Was der Stil-Baustein den Shots mitgibt: ein Satz (deutsch, die Brücke übersetzt) oder nichts. */
export function stilSatz(
  block: Pick<FlowBlock, "stilText" | "ersetzenText" | "off"> | undefined
): string {
  if (!block || block.off) return ""
  const stil = (block.stilText ?? "").trim()
  const ersetzen = (block.ersetzenText ?? "")
    .split("\n")
    .map((z) => z.trim())
    .filter(Boolean)
  return [
    stil ? `Bildstil: ${stil}.` : "",
    ersetzen.length ? `Änderungen: ${ersetzen.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ")
}
