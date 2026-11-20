"use client"

import { useRef, useState } from "react"
import type { KeyboardEvent, PointerEvent } from "react"
import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react"

import type { FlowBlock } from "@/lib/studio/fashion-flow"
import {
  BOGEN,
  BOGEN_ABSTAND_M,
  BOGEN_ANZAHL,
  BOGEN_STANDARD,
  AUGEN_HOEHE_M,
  type BogenGrenzen,
  bogenMitAnzahl,
  bogenVon,
  erklaerungVon,
  type ErklaerTeil,
  GRENZEN_MINDEST,
  GRENZEN_SCHRITT,
  grenzenVon,
  inGrenzen,
  hoeheText,
  kameraHoeheM,
  positionVon,
  winkelText,
} from "@/lib/studio/reihen/position"
import { cn } from "@/lib/utils"

import { EINSTELL_ORANGE as ORANGE, mitAlpha } from "./punkte-leiste"

/**
 * Baustein „Kameraposition“ (Tutorial Kameraposition, Hendrik 19.11.2026): oben der Schalter
 * „Aufnahmen“ (2 bis 6), darunter je Aufnahme eine Kachel – neue kommen unten dazu. In jeder Kachel steht die Person von der Seite, links davon die
 * Kamera. Die Kamera lässt sich anklicken und auf einem festen Bogen um die Augen nach oben und unten
 * ziehen (Nullpunkt = Augenhöhe, Abstand immer 1,4 m) – sie zielt dabei immer auf den Kopf. Ein Klick
 * auf den Bogen holt die Kamera dorthin, die Pfeiltasten verschieben sie um 1° (mit Umschalt 5°), ein
 * Doppelklick setzt die Kachel zurück. Der Lichtkegel zeigt, was aufs Bild kommt: die Augen liegen auf
 * dem oberen Drittel, darunter mehr vom Körper (wie in Blender mit Objektiv-Verschiebung).
 */

/** die Zeichnung: 50 Punkte je Meter, Augen bei (AX, AY), der Bogen mit 1,4 m Halbmesser; links davon
    (ab X0) Platz für den Winkel oben und die Kamerahöhe unten */
const X0 = -64
const W = 150
const H = 166
const PRO_M = 50
const AX = 124
const AY = 80
const R = BOGEN_ABSTAND_M * PRO_M
const BODEN = AY + AUGEN_HOEHE_M * PRO_M
/** 50 mm, Hochformat 4:5 mit den Augen auf dem oberen Drittel: Winkel über und unter der Achse */
const OBEN_GRAD = (Math.atan(36 / 3 / 50) * 180) / Math.PI
const UNTEN_GRAD = (Math.atan((2 * 36) / 3 / 50) * 180) / Math.PI

const rad = (grad: number) => (grad * Math.PI) / 180
/** wo die Kamera bei diesem Winkel steht (+ über den Augen) */
const ort = (winkel: number) => ({
  x: AX - R * Math.cos(rad(winkel)),
  y: AY - R * Math.sin(rad(winkel)),
})
/** der Winkel unter einer Stelle der Zeichnung, innerhalb von Min/Max – nahe Augenhöhe rastet er auf 0° ein */
function winkelBei(x: number, y: number, g: BogenGrenzen): number {
  const w = (Math.atan2(AY - y, AX - x) * 180) / Math.PI
  const gerundet = inGrenzen(w, g)
  return Math.abs(gerundet) <= 2 ? inGrenzen(0, g) : gerundet
}
/** der Weg auf dem Bogen von einem Winkel zum anderen (von unten nach oben) */
function bogenPfad(von: number, bis: number) {
  const a = ort(von)
  const b = ort(bis)
  return `M ${a.x} ${a.y} A ${R} ${R} 0 0 1 ${b.x} ${b.y}`
}

const RAHMEN = "rgba(232,125,13,0.55)"

export function KameraBogenEditor({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const grenzen = grenzenVon(block)
  const gespeichert = bogenVon(block)
  const setzen = (i: number, winkel: number) => {
    if (winkel === gespeichert[i]) return
    const neu = [...gespeichert]
    neu[i] = winkel
    onPatch({ kameraBogen: neu, status: "idle", error: undefined })
  }
  return (
    <div className="flex flex-col gap-1.5">
      <AufnahmenZeile
        anzahl={gespeichert.length}
        disabled={disabled}
        onChange={(n) =>
          onPatch({
            kameraBogen: bogenMitAnzahl(gespeichert, n, grenzen),
            status: "idle",
            error: undefined,
          })
        }
      />
      {gespeichert.map((winkel, i) => (
        <Kachel
          key={i}
          nummer={i + 1}
          winkel={winkel}
          standard={inGrenzen(BOGEN_STANDARD[i] ?? 0, grenzen)}
          grenzen={grenzen}
          disabled={disabled}
          onWinkel={(w) => setzen(i, w)}
        />
      ))}
      <GrenzenLeiste
        grenzen={grenzen}
        disabled={disabled}
        onChange={(g) =>
          onPatch({
            kameraGrenzen:
              g.min === BOGEN.min && g.max === BOGEN.max
                ? undefined
                : [g.min, g.max],
            // die Kameras rücken mit, wenn sie jetzt außerhalb stehen
            kameraBogen: gespeichert.map((w) => inGrenzen(w, g)),
            status: "idle",
            error: undefined,
          })
        }
      />
    </div>
  )
}

/**
 * Oben im Baustein: „Aufnahmen ‹ 3 ›“ – die Zahl genau in der Mitte des Bausteins, die Pfeile gleich
 * weit links und rechts davon. Rechts daneben, auf derselben Höhe, sitzt der Ausgang „Bild“ (data-port-anker
 * „@aus“, siehe lib/studio/port-lagen.ts); der Hintergrund endet vorher, damit er Platz hat.
 */
function AufnahmenZeile({
  anzahl,
  disabled,
  onChange,
}: {
  anzahl: number
  disabled: boolean
  onChange: (n: number) => void
}) {
  const pfeil =
    "flex size-7 items-center justify-center rounded-full text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
  return (
    <div data-port-anker="@aus" className="relative h-9">
      <div className="absolute inset-y-0 right-4 left-0 rounded-full border border-white/12 bg-black/25" />
      <span className="absolute top-1/2 left-3 -translate-y-1/2 text-q-caption-sm-regular text-q-text-secondary">
        Aufnahmen
      </span>
      <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1">
        <button
          type="button"
          aria-label="Eine Aufnahme weniger"
          disabled={disabled || anzahl <= BOGEN_ANZAHL.min}
          onClick={() => onChange(anzahl - 1)}
          className={pfeil}
        >
          <ChevronLeft className="size-4" />
        </button>
        <span
          aria-live="polite"
          aria-label={`${anzahl} Aufnahmen`}
          className="w-6 text-center text-[15px] font-bold text-foreground tabular-nums"
        >
          {anzahl}
        </span>
        <button
          type="button"
          aria-label="Eine Aufnahme mehr"
          disabled={disabled || anzahl >= BOGEN_ANZAHL.max}
          onClick={() => onChange(anzahl + 1)}
          className={pfeil}
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  )
}

/**
 * Unten im Baustein: wie weit die Kameras auf dem Bogen fahren dürfen – „Min ‹ −60° ›“ und
 * „Max ‹ +75° ›“, je Klick 5°, mindestens 10° auseinander. Zurück auf den ganzen Bogen geht es mit dem
 * Zurücksetzen-Kreis oben im Baustein.
 */
function GrenzenLeiste({
  grenzen,
  disabled,
  onChange,
}: {
  grenzen: BogenGrenzen
  disabled: boolean
  onChange: (g: BogenGrenzen) => void
}) {
  const schritt = (wert: number, richtung: 1 | -1) =>
    Math.round(wert / GRENZEN_SCHRITT) * GRENZEN_SCHRITT +
    richtung * GRENZEN_SCHRITT
  const teile = [
    {
      name: "Min",
      lang: "Untere Grenze",
      wert: grenzen.min,
      weniger: Math.max(BOGEN.min, schritt(grenzen.min, -1)),
      mehr: Math.min(grenzen.max - GRENZEN_MINDEST, schritt(grenzen.min, 1)),
      setzen: (min: number) => onChange({ ...grenzen, min }),
    },
    {
      name: "Max",
      lang: "Obere Grenze",
      wert: grenzen.max,
      weniger: Math.max(
        grenzen.min + GRENZEN_MINDEST,
        schritt(grenzen.max, -1)
      ),
      mehr: Math.min(BOGEN.max, schritt(grenzen.max, 1)),
      setzen: (max: number) => onChange({ ...grenzen, max }),
    },
  ]
  const pfeil =
    "flex size-7 items-center justify-center rounded-full text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
  return (
    <div
      className="flex h-9 items-center rounded-full border border-white/12 bg-black/25 px-1"
      title="Wie weit die Kameras auf dem Bogen fahren dürfen"
    >
      {teile.map((t, i) => (
        <div
          key={t.name}
          className={cn(
            "flex flex-1 items-center justify-center gap-0.5",
            i > 0 && "border-l border-white/10"
          )}
        >
          <span className="pr-0.5 text-q-caption-sm-regular text-q-text-secondary">
            {t.name}
          </span>
          <button
            type="button"
            aria-label={`${t.lang} ${GRENZEN_SCHRITT}° tiefer`}
            disabled={disabled || t.weniger >= t.wert}
            onClick={() => t.setzen(t.weniger)}
            className={pfeil}
          >
            <ChevronLeft className="size-4" />
          </button>
          <span
            className="w-10 text-center text-[14px] font-bold tabular-nums"
            style={{
              color:
                t.wert === (i === 0 ? BOGEN.min : BOGEN.max)
                  ? undefined
                  : ORANGE,
            }}
          >
            {winkelText(t.wert)}
          </span>
          <button
            type="button"
            aria-label={`${t.lang} ${GRENZEN_SCHRITT}° höher`}
            disabled={disabled || t.mehr <= t.wert}
            onClick={() => t.setzen(t.mehr)}
            className={pfeil}
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      ))}
    </div>
  )
}

function Kachel({
  nummer,
  winkel,
  standard,
  grenzen,
  disabled,
  onWinkel,
}: {
  nummer: number
  winkel: number
  standard: number
  grenzen: BogenGrenzen
  disabled: boolean
  onWinkel: (winkel: number) => void
}) {
  const svg = useRef<SVGSVGElement>(null)
  // while the camera moves it lives here; the block gets the angle on release
  const [zieht, setZieht] = useState<number | null>(null)
  const w = zieht ?? winkel
  const p = positionVon(w)
  const k = ort(w)
  const erklaerung = erklaerungVon(w)

  const winkelVonMaus = (event: PointerEvent) => {
    const box = svg.current
    const matrix = box?.getScreenCTM()
    if (!box || !matrix) return w
    const punkt = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      matrix.inverse()
    )
    return winkelBei(punkt.x, punkt.y, grenzen)
  }
  const greifen = (event: PointerEvent<SVGElement>) => {
    if (disabled || event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    svg.current?.setPointerCapture(event.pointerId)
    setZieht(winkelVonMaus(event))
  }
  const loslassen = () => {
    if (zieht === null) return
    const neu = zieht
    setZieht(null)
    onWinkel(neu)
  }
  const taste = (event: KeyboardEvent) => {
    const schritt = event.shiftKey ? 5 : 1
    const neu =
      event.key === "ArrowUp" || event.key === "ArrowRight"
        ? w + schritt
        : event.key === "ArrowDown" || event.key === "ArrowLeft"
          ? w - schritt
          : event.key === "Home"
            ? 0
            : null
    if (neu === null) return
    event.preventDefault()
    onWinkel(inGrenzen(neu, grenzen))
  }

  const weg = bogenPfad(grenzen.min, grenzen.max)
  return (
    <div
      className={cn(
        "flex flex-col gap-0.5 rounded-lg border border-white/10 bg-black/20 px-2 pt-1.5 pb-2",
        zieht !== null && "border-[#e87d0d]/60"
      )}
    >
      {/* oben: welches Bild, welche Position – rechts jederzeit zurück auf den Anfang */}
      <div className="flex items-center gap-2">
        <span className="text-[13px] leading-none font-bold text-q-text-secondary tabular-nums">
          {String(nummer).padStart(2, "0")}
        </span>
        <span className="flex-1 truncate text-[19px] leading-tight font-bold text-foreground">
          {p.kurz}
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onWinkel(standard)}
          title={`Kamera zurücksetzen auf ${winkelText(standard)}`}
          aria-label={`Kamera von Bild ${nummer} zurücksetzen auf ${winkelText(standard)}`}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground disabled:opacity-40"
        >
          <RotateCcw className="size-[18px]" />
        </button>
      </div>
      <div className="relative">
        {/* der Winkel groß oben links */}
        <span
          className="pointer-events-none absolute top-1 left-0 text-[30px] leading-none font-bold tabular-nums"
          style={{ color: ORANGE }}
        >
          {winkelText(w)}
        </span>
        <svg
          ref={svg}
          viewBox={`${X0} 0 ${W - X0} ${H}`}
          className={cn(
            "block w-full touch-none select-none",
            disabled && "opacity-60"
          )}
          role="img"
          aria-label={`Bild ${nummer}: ${p.kurz}, Kamera ${winkelText(w)} auf dem Bogen um die Augen`}
          onPointerMove={(event) => {
            if (zieht !== null) setZieht(winkelVonMaus(event))
          }}
          onPointerUp={loslassen}
          onPointerCancel={loslassen}
        >
          {/* der Boden und die Augenhöhe (Nullpunkt) */}
          <line
            x1={X0}
            x2={W}
            y1={BODEN}
            y2={BODEN}
            stroke="rgba(255,255,255,0.18)"
          />
          <line
            x1={X0 + 1}
            x2={AX}
            y1={AY}
            y2={AY}
            stroke="rgba(255,255,255,0.22)"
            strokeDasharray="2 3"
          />
          <text
            x={X0 + 1}
            y={AY - 3.5}
            fontSize={8}
            fill="rgba(255,255,255,0.45)"
          >
            Augenhöhe{" "}
            <tspan fontWeight={700} fill="#fff">
              0°
            </tspan>
          </text>
          {/* wie hoch die Kamera steht – unten links über dem Boden */}
          <text
            x={X0 + 1}
            y={BODEN - 5}
            fontSize={9}
            fill="rgba(255,255,255,0.55)"
          >
            Kamerahöhe{" "}
            <tspan fontWeight={700} fill="#fff">
              {hoeheText(kameraHoeheM(w))}
            </tspan>
          </text>
          {/* der Bogen, auf dem die Kamera fährt (zwischen Min und Max; der Rest ganz blass) – breit
              unsichtbar zum Anklicken */}
          <path
            d={bogenPfad(BOGEN.min, BOGEN.max)}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth={1}
            strokeDasharray="1 3"
            strokeLinecap="round"
          />
          <path
            d={weg}
            fill="none"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth={1}
            strokeDasharray="1 3"
            strokeLinecap="round"
          />
          <path
            d={weg}
            fill="none"
            stroke="transparent"
            strokeWidth={16}
            className={disabled ? undefined : "cursor-pointer"}
            onPointerDown={greifen}
          />
          {/* die Enden von Min und Max, wenn sie enger als der ganze Bogen sind */}
          {[grenzen.min, grenzen.max]
            .filter((m) => m !== BOGEN.min && m !== BOGEN.max)
            .map((m) => {
              const a = {
                x: AX - (R - 5) * Math.cos(rad(m)),
                y: AY - (R - 5) * Math.sin(rad(m)),
              }
              const b = {
                x: AX - (R + 5) * Math.cos(rad(m)),
                y: AY - (R + 5) * Math.sin(rad(m)),
              }
              return (
                <line
                  key={`grenze${m}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={mitAlpha(ORANGE, 0.8)}
                  strokeWidth={1.4}
                  strokeLinecap="round"
                />
              )
            })}
          {[-60, -30, 30, 60]
            .filter((m) => m >= grenzen.min && m <= grenzen.max)
            .map((m) => {
              const a = ort(m)
              const b = {
                x: AX - (R + 4) * Math.cos(rad(m)),
                y: AY - (R + 4) * Math.sin(rad(m)),
              }
              return (
                <line
                  key={m}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="rgba(255,255,255,0.35)"
                />
              )
            })}

          <Person />

          {/* was aufs Bild kommt: oben bis knapp über den Kopf, unten mehr vom Körper */}
          <g
            transform={`translate(${k.x} ${k.y}) rotate(${w})`}
            pointerEvents="none"
          >
            <path
              d={`M 8 0 L ${R} ${-Math.tan(rad(OBEN_GRAD)) * R} L ${R} ${Math.tan(rad(UNTEN_GRAD)) * R} Z`}
              fill="rgba(232,125,13,0.13)"
              stroke={RAHMEN}
              strokeWidth={0.6}
            />
            <line
              x1={8}
              x2={R}
              y1={0}
              y2={0}
              stroke={ORANGE}
              strokeWidth={0.8}
              strokeDasharray="2 2"
            />
          </g>

          {/* die Kamera: Objektiv nach rechts, immer auf die Augen gerichtet */}
          <g
            transform={`translate(${k.x} ${k.y}) rotate(${w})`}
            tabIndex={disabled ? -1 : 0}
            role="slider"
            aria-label={`Kamera von Bild ${nummer}`}
            aria-valuemin={grenzen.min}
            aria-valuemax={grenzen.max}
            aria-valuenow={w}
            aria-valuetext={`${winkelText(w)}, ${p.kurz}`}
            onPointerDown={greifen}
            onKeyDown={taste}
            onDoubleClick={() => !disabled && onWinkel(standard)}
            className={cn(
              "outline-none",
              disabled
                ? undefined
                : zieht !== null
                  ? "cursor-grabbing"
                  : "cursor-grab"
            )}
          >
            <circle r={14} fill="transparent" />
            <rect x={-10} y={-6} width={15} height={12} rx={2} fill={ORANGE} />
            <rect x={-6} y={-9} width={6} height={4} rx={1} fill={ORANGE} />
            <rect x={5} y={-4} width={6} height={8} rx={1.2} fill={ORANGE} />
            <rect
              x={10.5}
              y={-4.5}
              width={1.6}
              height={9}
              rx={0.6}
              fill="#fbbf77"
            />
          </g>
        </svg>
      </div>
      {/* was die Position bewirkt: „Wir schauen auf sie herab:“ für sich, darunter die Wirkung (orange) */}
      <div className="min-h-[3lh] text-[12px] leading-snug text-white/90">
        <p className="font-semibold text-foreground">
          <Teile teile={erklaerung.einleitung} />
        </p>
        <p className="line-clamp-2">
          <Teile teile={erklaerung.text} />
        </p>
      </div>
    </div>
  )
}

function Teile({ teile }: { teile: ErklaerTeil[] }) {
  return teile.map((teil, i) =>
    teil.wichtig ? (
      <span key={i} className="font-semibold" style={{ color: ORANGE }}>
        {teil.text}
      </span>
    ) : (
      <span key={i}>{teil.text}</span>
    )
  )
}

/** die Person von der Seite, Blick nach links zur Kamera; die Augen bei (AX, AY), Maße in Metern */
function Person() {
  const y = (m: number) => BODEN - m * PRO_M
  return (
    <g fill="rgba(255,255,255,0.72)" pointerEvents="none">
      {/* Beine und Schuhe */}
      <path
        d={`M ${AX - 4} ${y(0.92)} L ${AX + 5} ${y(0.92)} L ${AX + 4} ${y(0.05)} L ${AX + 4} ${y(0)} L ${AX - 8} ${y(0)} L ${AX - 8} ${y(0.03)} L ${AX - 3} ${y(0.06)} Z`}
      />
      {/* Rumpf */}
      <path
        d={`M ${AX - 4} ${y(1.44)} Q ${AX + 1} ${y(1.47)} ${AX + 6} ${y(1.43)} L ${AX + 6.5} ${y(0.9)} L ${AX - 5} ${y(0.9)} Q ${AX - 7} ${y(1.2)} ${AX - 4} ${y(1.44)} Z`}
      />
      {/* Hals und Kopf, Nase nach links */}
      <rect x={AX - 1} y={y(1.5)} width={4.5} height={4} />
      <circle cx={AX + 1.5} cy={AY - 2} r={6.6} />
      <path
        d={`M ${AX - 4.5} ${AY - 1.5} L ${AX - 7.5} ${AY + 2.2} L ${AX - 4} ${AY + 2.6} Z`}
      />
      {/* der Arm hängt locker an der Seite */}
      <path
        d={`M ${AX - 1} ${y(1.4)} L ${AX + 3.5} ${y(1.4)} L ${AX + 3} ${y(0.82)} L ${AX - 0.5} ${y(0.82)} Z`}
        fill="rgba(0,0,0,0.22)"
      />
      {/* das Auge, auf das die Kamera zielt */}
      <circle cx={AX - 2.6} cy={AY} r={1.1} fill={ORANGE} />
    </g>
  )
}
