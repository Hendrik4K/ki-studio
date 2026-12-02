"use client"

/**
 * Baustein „Kamera & Schärfe“ (Shooting, Hendrik 02.12.2026): oben eine Kachel je Shot (Kamera 1, 2 … und
 * „+“), darunter die 3D-Skizze – eine einfache Figur auf dem Boden vor der Rückwand, die Kamera kreist um
 * sie. „Person schieben“ zieht die Figur über den Boden, „Kamera fliegen“ dreht die Kamera um sie und
 * fährt heran, das Mausrad zoomt. Darunter Brennweite, Blende und Höhe, rechts der Plan von oben mit dem
 * Bereich, der scharf ist. Alles sofort, ohne Rechnen. Logik: lib/studio/kamera-skizze.ts.
 */

import { useCallback, useEffect, useRef, useState } from "react"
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

import { EINSTELL_ORANGE as ORANGE } from "./punkte-leiste"

const BREITE = 720
const HOEHE = 405
const PLAN_B = 220
const PLAN_H = 150
/** höchstens so viele Kameras (Shots) */
const MAX_KAMERAS = 8
const FIGUR = "#f1f1ee"
const LINIE = "rgba(255,255,255,0.16)"
const WAND = "rgba(255,255,255,0.42)"
const SCHARF = "rgba(96,165,250,0.32)"

const grenze = (w: number, min: number, max: number) => Math.min(max, Math.max(min, w))

/** die Kameras des Bausteins (mindestens eine) */
export function kamerasVon(block: Pick<FlowBlock, "kameraStaende">): KameraStand[] {
  const liste = (block.kameraStaende ?? []).map(kameraStandLesen)
  return liste.length > 0 ? liste : [KAMERA_START]
}

/** Die Kamera für Shot i (ab 0): Shot 1 nimmt Kamera 1 …, die übrigen Shots die letzte. */
export function kameraFuerShot(block: Pick<FlowBlock, "kameraStaende">, i: number): KameraStand {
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
    const p = projizieren(s, [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, a[2] + (b[2] - a[2]) * t0], BREITE, HOEHE)
    const q = projizieren(s, [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1, a[2] + (b[2] - a[2]) * t1], BREITE, HOEHE)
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
  g.roundRect(fuss.x - halb, schulter.y, halb * 2, Math.max(2, fuss.y - schulter.y), r)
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
      g.arc(kopf.x + seite * kr * 0.36, kopf.y - kr * 0.08, Math.max(1, kr * 0.13), 0, Math.PI * 2)
      g.fill()
    }
  }
  g.restore()
}

function zeichnePlan(g: CanvasRenderingContext2D, s: KameraStand) {
  g.clearRect(0, 0, PLAN_B, PLAN_H)
  g.fillStyle = "#17181a"
  g.fillRect(0, 0, PLAN_B, PLAN_H)
  const m = 13
  const X = (x: number) => PLAN_B / 2 + x * m
  const Z = (z: number) => 18 + (z - WAND_Z) * m * 0.62
  const c = kameraPosition(s)
  const { nah, fern } = schaerfebereich(s)
  const blick = Math.atan2(s.personX - c[0], s.personZ - c[2])
  const halb = (bildwinkel(s.brennweite) * Math.PI) / 360
  const weit = 14
  // Bildwinkel als Kegel, darin der scharfe Bereich
  const punkt = (d: number, w: number) => [X(c[0] + Math.sin(blick + w) * d), Z(c[2] + Math.cos(blick + w) * d)] as const
  g.fillStyle = SCHARF
  g.beginPath()
  const ende = Math.min(fern, weit)
  ;[punkt(nah, -halb), punkt(ende, -halb), punkt(ende, halb), punkt(nah, halb)].forEach(([x, y], i) =>
    i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)
  )
  g.fill()
  g.strokeStyle = "rgba(255,255,255,0.35)"
  g.beginPath()
  for (const w of [-halb, halb]) {
    const [x, y] = punkt(weit, w)
    g.moveTo(X(c[0]), Z(c[2]))
    g.lineTo(x, y)
  }
  g.stroke()
  g.strokeStyle = WAND
  g.beginPath()
  g.moveTo(X(-6), Z(WAND_Z))
  g.lineTo(X(6), Z(WAND_Z))
  g.stroke()
  g.fillStyle = FIGUR
  g.beginPath()
  g.arc(X(s.personX), Z(s.personZ), 4.5, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = ORANGE
  g.beginPath()
  g.arc(X(c[0]), Z(c[2]), 4.5, 0, Math.PI * 2)
  g.fill()
}

function Regler({
  name,
  wert,
  text,
  min,
  max,
  schritt,
  disabled,
  onChange,
}: {
  name: string
  wert: number
  text: string
  min: number
  max: number
  schritt: number
  disabled: boolean
  onChange: (wert: number) => void
}) {
  return (
    <label className="grid grid-cols-[5.5rem_1fr_3.5rem] items-center gap-2 text-q-caption-sm-regular text-q-text-secondary">
      {name}
      <input
        type="range"
        min={min}
        max={max}
        step={schritt}
        value={wert}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={(e) => e.stopPropagation()}
        className="accent-primary"
      />
      <span className="text-right text-foreground tabular-nums">{text}</span>
    </label>
  )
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
        "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-q-caption-sm-medium transition-colors",
        an
          ? "border-primary/60 bg-primary/15 text-foreground"
          : "border-white/15 text-q-text-secondary hover:text-foreground"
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
  const aktiv = grenze(block.kameraAktiv ?? 0, 0, gespeichert.length - 1)
  // beim Ziehen und Schieben zeichnet die Skizze den Entwurf; gespeichert wird kurz danach
  const [entwurf, setEntwurf] = useState<KameraStand | null>(null)
  const s = entwurf ?? gespeichert[aktiv]!
  const [modus, setModus] = useState<"person" | "kamera">("person")
  const leinwand = useRef<HTMLCanvasElement>(null)
  const plan = useRef<HTMLCanvasElement>(null)
  const zug = useRef<{ x: number; y: number } | null>(null)
  const warte = useRef<number | undefined>(undefined)

  const speichern = useCallback(
    (neu: KameraStand) => {
      const liste = [...kamerasVon(block)]
      liste[aktiv] = neu
      onPatch({ kameraStaende: liste, status: "idle", error: undefined })
    },
    [block, aktiv, onPatch]
  )
  const aendern = useCallback(
    (teil: Partial<KameraStand>, sofort = false) => {
      const neu = kameraStandLesen({ ...(entwurf ?? gespeichert[aktiv]), ...teil })
      setEntwurf(neu)
      window.clearTimeout(warte.current)
      warte.current = window.setTimeout(
        () => {
          speichern(neu)
          setEntwurf(null)
        },
        sofort ? 0 : 350
      )
    },
    [entwurf, gespeichert, aktiv, speichern]
  )
  useEffect(() => () => window.clearTimeout(warte.current), [])

  useEffect(() => {
    const g = leinwand.current?.getContext("2d")
    const p = plan.current?.getContext("2d")
    if (g) zeichneSkizze(g, s)
    if (p) zeichnePlan(p, s)
  }, [s])

  // das Mausrad fährt die Kamera heran – und zoomt nicht die Leinwand der Werkstatt
  useEffect(() => {
    const el = leinwand.current
    if (!el) return
    const rad = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (disabled) return
      aendern({ abstand: grenze(s.abstand + e.deltaY * 0.004, ABSTAND_MIN, ABSTAND_MAX) })
    }
    el.addEventListener("wheel", rad, { passive: false })
    return () => el.removeEventListener("wheel", rad)
  }, [aendern, disabled, s.abstand])

  const greifen = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled || e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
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
    if (modus === "person") {
      // nach rechts/links quer zur Kamera, nach oben/unten weg von ihr bzw. auf sie zu
      const w = (s.winkel * Math.PI) / 180
      const quer = dx * 0.012
      const tief = dy * 0.02
      aendern({
        personX: grenze(s.personX + Math.cos(w) * quer + Math.sin(w) * tief, BODEN.xMin, BODEN.xMax),
        personZ: grenze(s.personZ - Math.sin(w) * quer + Math.cos(w) * tief, BODEN.zMin, BODEN.zMax),
      })
    } else {
      aendern({
        winkel: s.winkel - dx * 0.5,
        abstand: grenze(s.abstand + dy * 0.02, ABSTAND_MIN, ABSTAND_MAX),
      })
    }
  }
  const loslassen = () => {
    zug.current = null
  }

  const kameraWaehlen = (i: number) => {
    window.clearTimeout(warte.current)
    if (entwurf) speichern(entwurf)
    setEntwurf(null)
    onPatch({ kameraAktiv: i })
  }
  const kameraDazu = () => {
    window.clearTimeout(warte.current)
    const liste = [...kamerasVon(block)]
    if (entwurf) liste[aktiv] = entwurf
    setEntwurf(null)
    liste.push(liste[aktiv]!)
    onPatch({ kameraStaende: liste, kameraAktiv: liste.length - 1, status: "idle", error: undefined })
  }
  const kameraWeg = (i: number) => {
    window.clearTimeout(warte.current)
    setEntwurf(null)
    const liste = kamerasVon(block).filter((_, j) => j !== i)
    onPatch({
      kameraStaende: liste,
      kameraAktiv: Math.min(aktiv >= i && aktiv > 0 ? aktiv - 1 : aktiv, liste.length - 1),
      status: "idle",
      error: undefined,
    })
  }

  const { nah, fern } = schaerfebereich(s)
  const vorher = aktiv > 0 ? gespeichert[aktiv - 1] : undefined
  const geaendert = vorher ? aenderung(vorher, s) : undefined
  const blendeStufe = BLENDEN.reduce((beste, b, i) => (Math.abs(b - s.blende) < Math.abs(BLENDEN[beste]! - s.blende) ? i : beste), 0)

  return (
    <div className="flex w-[760px] flex-col gap-3 p-3">
      {/* eine Kachel je Shot */}
      <div className="flex flex-wrap items-center gap-2">
        {gespeichert.map((k, i) => (
          <div
            key={i}
            className={cn(
              "group relative flex h-12 w-28 flex-col justify-center rounded-lg border px-2 text-left",
              i === aktiv ? "border-primary bg-primary/10" : "border-white/15 hover:border-white/35"
            )}
          >
            <button
              type="button"
              disabled={disabled}
              onClick={() => kameraWaehlen(i)}
              className="absolute inset-0 rounded-lg"
              aria-label={`Kamera für Shot ${i + 1} zeigen`}
            />
            <span className="pointer-events-none text-q-caption-sm-medium">Shot {i + 1}</span>
            <span className="pointer-events-none truncate text-[11px] text-q-text-secondary">
              {Math.round(k.brennweite)} mm · f/{k.blende}
            </span>
            {gespeichert.length > 1 ? (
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
        {gespeichert.length < MAX_KAMERAS ? (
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

      <div className="flex items-center justify-between gap-2">
        <div className="flex overflow-hidden rounded-full border border-white/15">
          {(
            [
              ["person", "Person schieben", <User key="p" className="size-3.5" />],
              ["kamera", "Kamera fliegen", <Move3d key="k" className="size-3.5" />],
            ] as const
          ).map(([art, name, icon]) => (
            <button
              key={art}
              type="button"
              onClick={() => setModus(art)}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1 text-q-caption-sm-medium",
                modus === art ? "bg-white/12 text-foreground" : "text-q-text-secondary hover:text-foreground"
              )}
            >
              {icon}
              {name}
            </button>
          ))}
        </div>
        <span className="truncate text-q-caption-sm-regular text-q-text-secondary">{kameraKurz(s)}</span>
      </div>

      <canvas
        ref={leinwand}
        width={BREITE}
        height={HOEHE}
        onPointerDown={greifen}
        onPointerMove={ziehen}
        onPointerUp={loslassen}
        onPointerCancel={loslassen}
        className={cn(
          "w-full touch-none rounded-lg ring-1 ring-white/10",
          disabled ? "cursor-default" : "cursor-grab active:cursor-grabbing"
        )}
        aria-label="3D-Skizze: Person und Kamera mit der Maus verschieben"
      />

      <div className="grid grid-cols-[1fr_220px] gap-3">
        <div className="flex flex-col gap-1.5">
          <Regler
            name="Brennweite"
            wert={s.brennweite}
            text={`${Math.round(s.brennweite)} mm`}
            min={BRENNWEITE_MIN}
            max={BRENNWEITE_MAX}
            schritt={1}
            disabled={disabled}
            onChange={(brennweite) => aendern({ brennweite })}
          />
          <Regler
            name="Blende"
            wert={blendeStufe}
            text={`f/${BLENDEN[blendeStufe]}`}
            min={0}
            max={BLENDEN.length - 1}
            schritt={1}
            disabled={disabled}
            onChange={(stufe) => aendern({ blende: BLENDEN[stufe] })}
          />
          <Regler
            name="Kamerahöhe"
            wert={s.hoehe}
            text={`${s.hoehe.toFixed(1)} m`}
            min={HOEHE_MIN}
            max={HOEHE_MAX}
            schritt={0.05}
            disabled={disabled}
            onChange={(hoehe) => aendern({ hoehe })}
          />
          <Regler
            name="Abstand"
            wert={s.abstand}
            text={`${s.abstand.toFixed(1)} m`}
            min={ABSTAND_MIN}
            max={ABSTAND_MAX}
            schritt={0.1}
            disabled={disabled}
            onChange={(abstand) => aendern({ abstand })}
          />
          <div className="mt-1 flex flex-wrap gap-2">
            <Schalter
              an={s.fokusPerson}
              name="Fokus auf Person"
              icon={<Focus className="size-3.5" />}
              disabled={disabled}
              onChange={(fokusPerson) => aendern({ fokusPerson }, true)}
            />
            <Schalter
              an={s.blickKamera}
              name="Blick zur Kamera"
              icon={<Eye className="size-3.5" />}
              disabled={disabled}
              onChange={(blickKamera) => aendern({ blickKamera }, true)}
            />
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <canvas
            ref={plan}
            width={PLAN_B}
            height={PLAN_H}
            className="w-full rounded-lg ring-1 ring-white/10"
            aria-label="Plan von oben: Kamera, Person und der scharfe Bereich"
          />
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            Scharf von {nah.toFixed(1)} bis {fern === Infinity || fern > 99 ? "∞" : fern.toFixed(1)} m
          </span>
        </div>
      </div>

      {geaendert ? (
        <p className="text-q-caption-sm-regular text-q-text-secondary">
          Gegenüber Shot {aktiv}:{" "}
          {geaendert.kamera && geaendert.person
            ? "Kamera und Person bewegt"
            : geaendert.kamera
              ? "nur die Kamera bewegt – Person und Raum bleiben"
              : geaendert.person
                ? "die Person hat sich bewegt – die Kamera bleibt"
                : "noch gleich wie Shot " + aktiv}
        </p>
      ) : null}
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
          onChange={(e) => onPatch({ stilText: e.target.value, status: "idle", error: undefined })}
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
          onChange={(e) => onPatch({ ersetzenText: e.target.value, status: "idle", error: undefined })}
          onPointerDown={(e) => e.stopPropagation()}
          placeholder={"Kleid rot färben\nHandtasche gegen Rucksack tauschen"}
          className={feld}
        />
      </label>
    </div>
  )
}

/** Was der Stil-Baustein den Shots mitgibt: ein Satz (deutsch, die Brücke übersetzt) oder nichts. */
export function stilSatz(block: Pick<FlowBlock, "stilText" | "ersetzenText" | "off"> | undefined): string {
  if (!block || block.off) return ""
  const stil = (block.stilText ?? "").trim()
  const ersetzen = (block.ersetzenText ?? "")
    .split("\n")
    .map((z) => z.trim())
    .filter(Boolean)
  return [stil ? `Bildstil: ${stil}.` : "", ersetzen.length ? `Änderungen: ${ersetzen.join("; ")}.` : ""]
    .filter(Boolean)
    .join(" ")
}
