"use client"

/* eslint-disable @next/next/no-img-element -- local results bypass the image proxy */

import { useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react"
import {
  CircleDashed,
  Dices,
  Eye,
  EyeOff,
  FolderOpen,
  ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react"

import { projectAction } from "@/generation/actions"
import { DETAILS_MAX, FELDER, FESTE_FELDER, VORLAGEN } from "@/lib/studio/charakter-workflow"
import type { FlowBlock, NahEigen } from "@/lib/studio/fashion-flow"
import { cn } from "@/lib/utils"

import { Fsk18Sticker, useFsk18Zu } from "./fsk18"

/**
 * Charakter-Sheet als Knoten (Hendrik 19.11.2026): was die Bausteine „Nahaufnahmen“ und „Charakter-Sheet“
 * zeigen. Gerechnet wird in fashion-workshop.tsx (charakterFelder, charakterBlatt) – jedes Feld ist ein
 * Auftrag „local-tool-charakterkachel“, das Blatt setzt die Brücke zusammen („charakter-blatt“).
 */

/** The ids of the fields, in the bridge's order (CHARAKTER_KACHELN). */
export const FELD_IDS = FELDER.map((f) => f.id)

/** The detail fields of a Nahaufnahmen block (26.11.2026): what Gemma found on the start picture, or –
    before that – the old Hände, Kleidung, Schuhe. `motiv`: the English words for the picture model. */
export function detailFelder(block: FlowBlock): { id: string; titel: string; motiv?: string }[] {
  return block.details?.length
    ? block.details
    : FELDER.slice(FESTE_FELDER.length).map((f) => ({ id: f.id as string, titel: f.titel as string }))
}

/** Which fields a Nahaufnahmen block makes, in their order: the four fixed views, the figure's details,
    then the own close-ups (Runde 5b V6, key „eigen-<id>“). */
export function aktiveFelder(
  block: FlowBlock
): { id: string; titel: string; motiv?: string; eigen?: NahEigen }[] {
  const aus = new Set(block.felderAus ?? [])
  return [
    ...FESTE_FELDER.map((f) => ({ id: f.id as string, titel: f.titel as string })),
    ...detailFelder(block),
    ...(block.nahEigen ?? []).map((e) => ({
      id: eigenKey(e),
      titel: e.name,
      eigen: e,
    })),
  ].filter((f) => !aus.has(f.id))
}

/** The detail places on the sheet (four at most): the switched-on details and own close-ups. */
export function blattDetails(block: FlowBlock) {
  const fest = new Set<string>(FESTE_FELDER.map((f) => f.id))
  return aktiveFelder(block)
    .filter((f) => !fest.has(f.id))
    .slice(0, DETAILS_MAX)
}

/** where an own close-up's picture lives in result.felder */
export function eigenKey(e: Pick<NahEigen, "id">) {
  return `eigen-${e.id}`
}

/** The red circles on the start picture with their names (Runde 5b V6) – laid over a box exactly
    as big as the picture. They stay to be seen. */
function Kreise({
  eigen,
  klein,
  zieht,
}: {
  eigen: NahEigen[]
  klein?: boolean
  /** the circle being drawn right now */
  zieht?: NahEigen["kreis"]
}) {
  const alle = [
    ...eigen.filter((e) => e.kreis),
    ...(zieht ? [{ id: "zieht", name: "", kreis: zieht }] : []),
  ]
  if (!alle.length) return null
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      <svg
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible"
      >
        {alle.map((e) => (
          <ellipse
            key={e.id}
            cx={e.kreis!.x}
            cy={e.kreis!.y}
            rx={e.kreis!.rx}
            ry={e.kreis!.ry}
            fill="none"
            stroke="#ef4444"
            strokeWidth={klein ? 2 : 3}
            vectorEffect="non-scaling-stroke"
            strokeDasharray={e.id === "zieht" ? "6 4" : undefined}
          />
        ))}
      </svg>
      {klein
        ? null
        : alle
            .filter((e) => e.name)
            .map((e) => (
              <span
                key={e.id}
                className="absolute max-w-[45%] -translate-x-1/2 truncate rounded bg-red-500 px-1 text-[10px] leading-[14px] font-bold text-white shadow"
                style={{
                  left: `${e.kreis!.x * 100}%`,
                  top: `calc(${(e.kreis!.y + e.kreis!.ry) * 100}% + 3px)`,
                }}
              >
                {e.name}
              </span>
            ))}
    </span>
  )
}

/** The start picture with its circles in a tile (object-contain: the circles sit where they were
    drawn) – the box over the picture follows its shape. */
function StartMitKreisen({
  bild,
  eigen,
}: {
  bild: string
  eigen: NahEigen[]
}) {
  // width / height of the picture; the tile is 3 : 4
  const [seite, setSeite] = useState(0.75)
  const fsk18Zu = useFsk18Zu()
  const breit = seite > 0.75
  return (
    <span className="absolute inset-0">
      <img
        src={bild}
        alt="Startbild"
        // a picture gone from the disk: no broken symbol (Runde 5c W3)
        onError={(e) => {
          e.currentTarget.style.visibility = "hidden"
        }}
        onLoad={(e) => {
          const img = e.currentTarget
          if (img.naturalWidth && img.naturalHeight)
            setSeite(img.naturalWidth / img.naturalHeight)
        }}
        className={cn(
          "size-full object-contain",
          fsk18Zu && "blur-xl brightness-75 saturate-50"
        )}
      />
      {fsk18Zu ? <Fsk18Sticker /> : null}
      <span
        className="absolute"
        style={
          breit
            ? {
                left: 0,
                right: 0,
                height: `${(0.75 / seite) * 100}%`,
                top: `${((1 - 0.75 / seite) / 2) * 100}%`,
              }
            : {
                top: 0,
                bottom: 0,
                width: `${(seite / 0.75) * 100}%`,
                left: `${((1 - seite / 0.75) / 2) * 100}%`,
              }
        }
      >
        <Kreise eigen={eigen} klein />
      </span>
    </span>
  )
}

/** „Auf dem Startbild einkreisen“ (Runde 5b V6): the start picture big; dragging draws a red circle
    round a part – it becomes an own close-up („Close-up hiervon“, „Stofftextur“ …), named below. */
function Einkreisen({
  bild,
  eigen,
  disabled,
  onNeu,
}: {
  bild: string
  eigen: NahEigen[]
  disabled: boolean
  onNeu: (kreis: NonNullable<NahEigen["kreis"]>) => void
}) {
  const start = useRef<{ x: number; y: number } | null>(null)
  const [zieht, setZieht] = useState<NahEigen["kreis"]>()
  const fsk18Zu = useFsk18Zu()
  const lage = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
      y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)),
    }
  }
  const kreisVon = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    rx: Math.abs(a.x - b.x) / 2,
    ry: Math.abs(a.y - b.y) / 2,
  })
  return (
    <div
      // the canvas must not move the block while drawing
      onPointerDown={(event) => {
        event.stopPropagation()
        if (disabled) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = lage(event)
      }}
      onPointerMove={(event) => {
        if (start.current) setZieht(kreisVon(start.current, lage(event)))
      }}
      onPointerUp={(event) => {
        const a = start.current
        start.current = null
        setZieht(undefined)
        if (!a) return
        const kreis = kreisVon(a, lage(event))
        if (kreis.rx > 0.015 && kreis.ry > 0.015) onNeu(kreis)
      }}
      className={cn(
        "relative cursor-crosshair touch-none overflow-hidden rounded-lg select-none",
        disabled && "cursor-not-allowed opacity-60"
      )}
    >
      <img
        src={bild}
        alt="Startbild zum Einkreisen"
        draggable={false}
        onError={(e) => {
          e.currentTarget.style.visibility = "hidden"
        }}
        className={cn(
          "block h-auto w-full",
          fsk18Zu && "blur-xl brightness-75 saturate-50"
        )}
      />
      {fsk18Zu ? <Fsk18Sticker /> : null}
      <Kreise eigen={eigen} zieht={zieht} />
    </div>
  )
}

function Wahl<T extends string>({
  label,
  werte,
  wert,
  disabled,
  onChange,
}: {
  label: string
  werte: readonly T[]
  wert: T
  disabled: boolean
  onChange: (wert: T) => void
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-q-caption-sm-regular text-q-text-secondary">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-label={label}
        className="flex rounded-lg border border-white/10 bg-black/30 p-0.5"
      >
        {werte.map((w) => (
          <button
            key={w}
            type="button"
            role="radio"
            aria-checked={wert === w}
            disabled={disabled}
            onClick={() => onChange(w)}
            className={cn(
              "rounded-md px-2 py-1 text-[11px] leading-none font-semibold whitespace-nowrap transition-colors disabled:opacity-50",
              wert === w
                ? "bg-primary text-black"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {w}
          </button>
        ))}
      </div>
    </div>
  )
}

/** One tile: the start picture or a field – empty and grey until its picture comes. */
function Kachel({
  titel,
  bild,
  laeuft,
  aus,
  disabled,
  onWuerfeln,
  onSchalten,
  onText,
  mitText,
  gewaehlt,
  inhalt,
}: {
  titel: string
  bild?: string
  laeuft?: boolean
  aus?: boolean
  disabled: boolean
  onWuerfeln?: () => void
  onSchalten?: () => void
  /** Runde 5b V6: describe this close-up (opens the words below the tiles) */
  onText?: () => void
  /** it has own words: a small pencil stays on it */
  mitText?: boolean
  /** its words are open below */
  gewaehlt?: boolean
  /** in place of the plain picture (the start picture with its circles) */
  inhalt?: ReactNode
}) {
  // FSK 18: in a flow with such a figure the pictures stay covered (components/studio/fsk18.tsx)
  const fsk18Zu = useFsk18Zu()
  // Runde 5c W3: a picture that does not load (gone from the disk) shows the empty place, not the
  // browser's broken symbol with its alt text
  const [kaputt, setKaputt] = useState<string | null>(null)
  const zeigt = bild && kaputt !== bild ? bild : undefined
  return (
    <div className="group/kachel flex flex-col gap-1">
      <div
        className={cn(
          "relative aspect-[3/4] overflow-hidden rounded-lg border",
          zeigt
            ? "border-transparent bg-black/30"
            : "border-dashed border-white/10 bg-white/[0.03]",
          gewaehlt && "border-primary/70",
          aus && "opacity-35"
        )}
      >
        {inhalt && zeigt ? (
          inhalt
        ) : zeigt ? (
          <a href={zeigt} target="_blank" rel="noreferrer" title="Groß ansehen">
            <img
              src={zeigt}
              alt={titel}
              onError={() => setKaputt(zeigt)}
              className={cn(
                "size-full object-cover object-top",
                fsk18Zu && "blur-xl brightness-75 saturate-50"
              )}
            />
            {fsk18Zu ? <Fsk18Sticker /> : null}
          </a>
        ) : laeuft ? (
          <span className="absolute inset-0 flex items-center justify-center bg-primary/5">
            <Loader2 className="size-4 animate-spin text-primary" />
          </span>
        ) : (
          // still empty: the picture symbol where the close-up will go (as in the Lichtstudio)
          <span className="absolute inset-0 flex items-center justify-center bg-zinc-900">
            <ImageIcon
              aria-hidden
              className="h-auto w-1/3 max-w-12 text-white/20"
              strokeWidth={1.5}
            />
          </span>
        )}
        {mitText ? (
          <span
            title="Mit eigener Beschreibung"
            className="absolute bottom-1 left-1 flex size-5 items-center justify-center rounded-full bg-black/60 text-primary"
          >
            <Pencil className="size-3" />
          </span>
        ) : null}
        {onSchalten || onWuerfeln || onText ? (
          <span className="absolute top-1 right-1 flex gap-1 opacity-0 transition-opacity group-hover/kachel:opacity-100 focus-within:opacity-100">
            {onText ? (
              <button
                type="button"
                disabled={disabled}
                onClick={onText}
                title="Beschreiben – eigene Worte für diese Nahaufnahme"
                aria-label={`${titel} beschreiben`}
                className="flex size-6 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md hover:bg-black/75 disabled:opacity-40"
              >
                <Pencil className="size-3.5" />
              </button>
            ) : null}
            {onWuerfeln && !aus ? (
              <button
                type="button"
                disabled={disabled}
                onClick={onWuerfeln}
                title="Nur dieses Feld neu machen (neuer Zufallswert)"
                aria-label={`${titel} neu würfeln`}
                className="flex size-6 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md hover:bg-black/75 disabled:opacity-40"
              >
                <Dices className="size-3.5" />
              </button>
            ) : null}
            {onSchalten ? (
              <button
                type="button"
                disabled={disabled}
                onClick={onSchalten}
                title={
                  aus
                    ? "Feld wieder einschalten"
                    : "Feld ausschalten – es wird nicht gerechnet"
                }
                aria-label={
                  aus ? `${titel} einschalten` : `${titel} ausschalten`
                }
                className="flex size-6 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md hover:bg-black/75 disabled:opacity-40"
              >
                {aus ? (
                  <Eye className="size-3.5" />
                ) : (
                  <EyeOff className="size-3.5" />
                )}
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
      <span
        className={cn(
          "truncate text-center text-[11px] leading-none font-semibold",
          aus ? "text-q-text-tertiary line-through" : "text-q-text-secondary"
        )}
      >
        {titel}
      </span>
    </div>
  )
}

/** „Nahaufnahmen“: Vorlage and size, then the tiles – the start picture, the seven fields and the own
    close-ups. Runde 5b V6 (Hendrik 26.11.2026): every close-up can be described (pencil), own ones
    added („+“) – or circled red on the start picture and named; the circles stay to be seen. */
export function CharakterFelder({
  block,
  disabled,
  startbild,
  onPatch,
  onWuerfeln,
}: {
  block: FlowBlock
  disabled: boolean
  /** what arrived from the Figur (shown in the first tile until the run brings its own) */
  startbild?: string
  onPatch: (patch: Partial<FlowBlock>) => void
  onWuerfeln: (feld: string) => void
}) {
  const felder = block.result?.felder ?? {}
  const aus = new Set(block.felderAus ?? [])
  const laeuft = block.status === "running"
  const eigen = block.nahEigen ?? []
  const texte = block.feldTexte ?? {}
  // the close-up whose words are open below the tiles
  const [offen, setOffen] = useState<string | null>(null)
  const [kreisen, setKreisen] = useState(false)
  const start = block.result?.startbild ?? startbild
  // the field at work: the first switched on one without its picture
  const jetzt = laeuft
    ? aktiveFelder(block).find((f) => !felder[f.id])?.id
    : undefined
  const schalten = (id: string) =>
    onPatch({
      felderAus: aus.has(id)
        ? [...aus].filter((x) => x !== id)
        : [...aus, id],
    })
  const neuesEigenes = (kreis?: NahEigen["kreis"]) => {
    const e: NahEigen = {
      id: Math.random().toString(36).slice(2, 8),
      name: kreis ? "Close-up hiervon" : `Close-up ${eigen.length + 1}`,
      ...(kreis ? { kreis } : {}),
    }
    onPatch({ nahEigen: [...eigen, e] })
    setOffen(eigenKey(e))
  }
  const patchEigen = (id: string, patch: Partial<NahEigen>) =>
    onPatch({
      nahEigen: eigen.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    })
  const offenEigen = eigen.find((e) => eigenKey(e) === offen)
  const zeigeFelder = [...FESTE_FELDER, ...detailFelder(block)]
  const offenFeld = zeigeFelder.find((f) => f.id === offen)
  const feld =
    "rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-q-caption-sm-regular text-foreground outline-none placeholder:text-q-text-tertiary focus-visible:border-white/30 disabled:opacity-50"
  return (
    <div className="flex flex-col gap-2">
      <Wahl
        label="Vorlage"
        werte={VORLAGEN}
        wert={block.vorlage ?? "Wie Vorlage"}
        disabled={disabled}
        onChange={(vorlage) => onPatch({ vorlage })}
      />
      <Wahl
        label="Auflösung je Feld"
        werte={["1 MP", "2 MP"] as const}
        wert={block.aufloesung ?? "1 MP"}
        disabled={disabled}
        onChange={(aufloesung) => onPatch({ aufloesung })}
      />
      <div className="grid grid-cols-4 gap-1.5">
        <Kachel
          titel="Startbild"
          bild={start}
          disabled={disabled}
          inhalt={
            start && eigen.some((e) => e.kreis) ? (
              <StartMitKreisen bild={start} eigen={eigen} />
            ) : undefined
          }
        />
        {zeigeFelder.map((f) => (
          <Kachel
            key={f.id}
            titel={f.titel}
            bild={felder[f.id]}
            laeuft={jetzt === f.id}
            aus={aus.has(f.id)}
            disabled={disabled}
            mitText={!!texte[f.id]?.trim()}
            gewaehlt={offen === f.id}
            onText={() => setOffen(offen === f.id ? null : f.id)}
            onWuerfeln={
              felder[f.id] || block.status !== "idle"
                ? () => onWuerfeln(f.id)
                : undefined
            }
            onSchalten={() => schalten(f.id)}
          />
        ))}
        {eigen.map((e) => {
          const key = eigenKey(e)
          return (
            <Kachel
              key={key}
              titel={e.name || "Close-up"}
              bild={felder[key]}
              laeuft={jetzt === key}
              aus={aus.has(key)}
              disabled={disabled}
              mitText={!!e.text?.trim() || !!e.kreis}
              gewaehlt={offen === key}
              onText={() => setOffen(offen === key ? null : key)}
              onWuerfeln={
                felder[key] || block.status !== "idle"
                  ? () => onWuerfeln(key)
                  : undefined
              }
              onSchalten={() => schalten(key)}
            />
          )
        })}
        {/* add an own close-up: described, or circled on the start picture */}
        <div className="flex flex-col gap-1">
          <div className="grid aspect-[3/4] grid-rows-2 gap-1">
            <button
              type="button"
              disabled={disabled}
              onClick={() => neuesEigenes()}
              title="Eine eigene Nahaufnahme ergänzen – mit Namen und Beschreibung"
              className="flex flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed border-white/15 text-[10.5px] font-semibold text-q-text-secondary transition-colors hover:border-primary/60 hover:text-foreground disabled:opacity-40"
            >
              <Plus className="size-4" />
              Ergänzen
            </button>
            <button
              type="button"
              disabled={disabled || !start}
              aria-pressed={kreisen}
              onClick={() => setKreisen(!kreisen)}
              title={
                start
                  ? "Auf dem Startbild Stellen rot einkreisen – jede wird eine eigene Nahaufnahme"
                  : "Erst braucht es ein Startbild"
              }
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed text-[10.5px] font-semibold transition-colors disabled:opacity-40",
                kreisen
                  ? "border-red-400 bg-red-500/15 text-red-200"
                  : "border-white/15 text-q-text-secondary hover:border-red-400/70 hover:text-foreground"
              )}
            >
              <CircleDashed className="size-4" />
              Einkreisen
            </button>
          </div>
          <span className="truncate text-center text-[11px] leading-none font-semibold text-q-text-tertiary">
            Eigene
          </span>
        </div>
      </div>
      {kreisen && start ? (
        <div className="flex flex-col gap-1">
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            Mit der Maus einen Kreis um eine Stelle ziehen – sie wird eine eigene
            Nahaufnahme. Danach unten benennen (z. B. „Stofftextur“).
          </span>
          <Einkreisen
            bild={start}
            eigen={eigen}
            disabled={disabled}
            onNeu={(kreis) => neuesEigenes(kreis)}
          />
        </div>
      ) : null}
      {offenFeld ? (
        <div className="flex flex-col gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] p-2">
          <span className="text-q-caption-sm-medium text-foreground">
            {offenFeld.titel}: eigene Worte
          </span>
          <textarea
            value={texte[offenFeld.id] ?? ""}
            disabled={disabled}
            rows={2}
            placeholder="z. B. „mit dem silbernen Ring am Zeigefinger“ – kommt zum Text dieses Felds dazu"
            onChange={(e) =>
              onPatch({
                feldTexte: { ...texte, [offenFeld.id]: e.target.value },
              })
            }
            className={cn(feld, "resize-none")}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => onWuerfeln(offenFeld.id)}
            className="flex h-7 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] text-q-caption-sm-medium text-foreground hover:bg-white/[0.08] disabled:opacity-40"
          >
            <Dices className="size-3.5" />
            Mit diesen Worten neu machen
          </button>
        </div>
      ) : offenEigen ? (
        <div className="flex flex-col gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] p-2">
          <div className="flex items-center gap-1.5">
            <input
              value={offenEigen.name}
              disabled={disabled}
              placeholder="Name, z. B. „Stofftextur“"
              aria-label="Name der Nahaufnahme"
              onChange={(e) => patchEigen(offenEigen.id, { name: e.target.value })}
              className={cn(feld, "h-7 min-w-0 flex-1 py-0 font-semibold")}
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                const rest = { ...felder }
                delete rest[eigenKey(offenEigen)]
                onPatch({
                  nahEigen: eigen.filter((e) => e.id !== offenEigen.id),
                  felderAus: block.felderAus?.filter(
                    (id) => id !== eigenKey(offenEigen)
                  ),
                  ...(block.result
                    ? { result: { ...block.result, felder: rest } }
                    : {}),
                })
                setOffen(null)
              }}
              title="Diese Nahaufnahme (und ihren Kreis) entfernen"
              aria-label="Nahaufnahme entfernen"
              className="flex size-7 items-center justify-center rounded-lg text-q-text-secondary hover:bg-red-500/80 hover:text-white disabled:opacity-40"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
          <textarea
            value={offenEigen.text ?? ""}
            disabled={disabled}
            rows={2}
            placeholder={
              offenEigen.kreis
                ? "Was an der eingekreisten Stelle zu sehen sein soll, z. B. „die Webstruktur des Stoffs ganz nah“"
                : "Was diese Nahaufnahme zeigt, z. B. „die Ohrringe von der Seite“"
            }
            onChange={(e) => patchEigen(offenEigen.id, { text: e.target.value })}
            className={cn(feld, "resize-none")}
          />
          <span className="text-[11px] text-q-text-tertiary">
            {offenEigen.kreis
              ? "Der eingekreiste Ausschnitt des Startbilds geht als Vorlage mit."
              : "Tipp: mit „Einkreisen“ zeigst du die Stelle direkt auf dem Startbild."}{" "}
            Eigene Nahaufnahmen kommen in den Verlauf; auf das Blatt kommen
            nur die sieben festen Felder.
          </span>
          <button
            type="button"
            disabled={disabled || !offenEigen.name.trim()}
            onClick={() => onWuerfeln(eigenKey(offenEigen))}
            className="flex h-7 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] text-q-caption-sm-medium text-foreground hover:bg-white/[0.08] disabled:opacity-40"
          >
            <Dices className="size-3.5" />
            {felder[eigenKey(offenEigen)] ? "Neu machen" : "Jetzt machen"}
          </button>
        </div>
      ) : null}
      {laeuft && block.progress ? (
        <span className="text-center text-q-caption-sm-regular text-q-text-secondary">
          {block.progress}
        </span>
      ) : null}
    </div>
  )
}

/** „Charakter-Sheet“: the figure's name, the finished sheet and its folder. */
export function CharakterBlatt({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const [fehler, setFehler] = useState<string | null>(null)
  const bild = block.result?.bild
  const ordner = block.result?.ordner
  return (
    <div className="flex flex-col gap-2">
      <input
        value={block.name ?? ""}
        onChange={(e) => onPatch({ name: e.target.value || undefined })}
        disabled={disabled}
        placeholder="Name der Figur (für Blatt und Ordner)"
        aria-label="Name der Figur"
        className="h-8 rounded-lg border border-white/10 bg-black/30 px-2.5 text-q-caption-sm-regular text-foreground outline-none placeholder:text-q-text-tertiary focus-visible:border-white/30"
      />
      {block.status === "running" ? (
        <div className="flex aspect-[2/1] flex-col items-center justify-center gap-2 rounded-lg bg-primary/5">
          <Loader2 className="size-5 animate-spin text-primary" />
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            {block.progress ?? "setzt das Blatt zusammen"}
          </span>
        </div>
      ) : bild ? (
        <a href={bild} target="_blank" rel="noreferrer" title="Groß ansehen">
          <img
            src={bild}
            alt="Charakter-Sheet"
            className="block w-full rounded-lg bg-black/30"
          />
        </a>
      ) : (
        <div className="grid aspect-[2/1] grid-cols-[1fr_1fr_1fr_2.2fr] gap-1 rounded-lg border border-dashed border-white/10 bg-white/[0.02] p-1.5">
          {/* the sheet's layout, empty: three tall views, then face, hands and close-ups */}
          <span className="rounded bg-white/[0.04]" />
          <span className="rounded bg-white/[0.04]" />
          <span className="rounded bg-white/[0.04]" />
          <span className="grid grid-cols-2 grid-rows-2 gap-1">
            <span className="rounded bg-white/[0.04]" />
            <span className="rounded bg-white/[0.04]" />
            <span className="rounded bg-white/[0.04]" />
            <span className="rounded bg-white/[0.04]" />
          </span>
        </div>
      )}
      {ordner?.projekt && block.status !== "running" ? (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={() => {
              setFehler(null)
              projectAction(ordner.projekt, "zeigen", "zip").catch(
                (caught: unknown) =>
                  setFehler(
                    caught instanceof Error ? caught.message : String(caught)
                  )
              )
            }}
            className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] text-q-caption-sm-medium text-foreground transition-colors hover:bg-white/[0.08]"
          >
            <FolderOpen className="size-4" />
            Ordner zeigen
          </button>
          {ordner.ablage ? (
            <span
              title={ordner.ablage}
              className="truncate text-center text-[11px] text-q-text-tertiary"
            >
              {ordner.ablage}
            </span>
          ) : null}
          {fehler ? (
            <span className="text-q-caption-sm-regular text-red-400">
              {fehler}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
