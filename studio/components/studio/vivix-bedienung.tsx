"use client"

import { Crop, Film, Images, Info, Plus, X } from "lucide-react"

import { Slider } from "@/components/ui/slider"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  VIVIX_REFERENZEN,
  VIVIX_START_ENDE,
  VIVIX_TEMPO,
} from "@/generation/catalog/models/vivix"
import type {
  MediaItem,
  MediaRole,
  ModelEntry,
} from "@/generation/catalog/types"
import { useEingabeWahl } from "@/generation/stores/eingabe-wahl"
import type { AssetLibraryItem, AssetSelection } from "@/lib/studio/uploads"
import { credits, vivixKosten } from "@/lib/studio/vivix-preise"
import { cn } from "@/lib/utils"

import { AssetLibraryModal } from "./asset-library"
import { aspectRatioOf } from "./aspect-fix"
import { Fsk18Ergebnis } from "./fsk18"
import { PromptBox } from "./prompt-box"

/** Das Video-Menü von Vivix W1.2 (Hendrik 08.12.2026): Umschaltung Start-/Endbild ⇄ Referenzen,
    Dauer als Schieberegler, Bildfeld über und Tempo unter dem Generieren-Knopf. Die Prompt-Box
    (studio-prompt-box.tsx) setzt diese Teile nur ein. */

/** W1.2 mit seinen zwei Eingabe-Arten (A1 Avatar hat ein festes Startbild + Ton) */
export function istVivixW12(model: ModelEntry): boolean {
  return model.info?.runsOn === "vivix" && !!model.mediaModes
}

/** Welches Bild das Feld über Generate zeigt: das Startbild – oder bei „Referenzen“ das erste. */
export function bildfeldRolle(inputMode?: string): MediaRole {
  return inputMode === VIVIX_REFERENZEN ? "reference" : "start"
}

export function bildfeldBild(
  media: MediaItem[],
  inputMode?: string
): MediaItem | undefined {
  const rolle = bildfeldRolle(inputMode)
  return media.find(
    (item) => item.role === rolle && (item.kind ?? "image") === "image"
  )
}

function zielFormat(model: ModelEntry, settings: Record<string, unknown>) {
  const feld = model.settings.aspectRatio
  const text =
    feld?.type === "enum"
      ? String(settings.aspectRatio ?? feld.default)
      : "16:9"
  return { text, verhaeltnis: aspectRatioOf(text) ?? 16 / 9 }
}

/* ── Umschaltung Start-/Endbild ⇄ Referenzen ─────────────────────────────── */

/** Vivix kann Start-/Endbild und Referenzbilder nicht zusammen: zwei Knöpfe, einer ist an.
    Sind schon Bilder drin, wandern sie mit (Start/Ende → Referenzen; bis zu 2 Referenzen →
    Start und Ende). */
export function VivixEingabe({
  model,
  inputMode,
  media,
  onMediaChange,
}: {
  model: ModelEntry
  inputMode?: string
  media: MediaItem[]
  onMediaChange?: (update: (current: MediaItem[]) => MediaItem[]) => void
}) {
  const waehle = useEingabeWahl((state) => state.waehle)
  const bilder = media.filter(
    (item) =>
      item.role === "start" || item.role === "end" || item.role === "reference"
  )
  const referenzen = media.filter((item) => item.role === "reference")
  const aktiv =
    inputMode === VIVIX_REFERENZEN ? VIVIX_REFERENZEN : VIVIX_START_ENDE
  const wechsle = (ziel: string) => {
    if (ziel === aktiv) return
    waehle(model.id, ziel)
    if (!bilder.length || !onMediaChange) return
    if (ziel === VIVIX_REFERENZEN)
      onMediaChange((current) => [
        // das Startbild zuerst: es bleibt im Bildfeld vorn
        ...current
          .filter((item) => item.role === "start" || item.role === "end")
          .sort((a, b) =>
            a.role === "start" ? -1 : b.role === "start" ? 1 : 0
          )
          .map((item) => ({ ...item, role: "reference" as const })),
        ...current.filter(
          (item) => item.role !== "start" && item.role !== "end"
        ),
      ])
    else
      onMediaChange((current) => {
        let nummer = 0
        return current.map((item) =>
          item.role === "reference"
            ? {
                ...item,
                role: nummer++ === 0 ? ("start" as const) : ("end" as const),
              }
            : item
        )
      })
  }
  // mehr als zwei Referenzen passen nicht in Start + Ende
  const zuViele = aktiv === VIVIX_REFERENZEN && referenzen.length > 2
  const knopf =
    "flex h-full items-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap transition-colors"
  return (
    <div
      role="radiogroup"
      aria-label="Bilder für Vivix"
      title="Vivix nimmt entweder ein Start- und Endbild oder bis zu 8 Referenzbilder – nicht beides zusammen."
      className="flex h-8 items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.04] p-0.5"
    >
      <button
        type="button"
        role="radio"
        aria-checked={aktiv === VIVIX_START_ENDE}
        disabled={zuViele}
        onClick={() => wechsle(VIVIX_START_ENDE)}
        title={
          zuViele
            ? "Erst Referenzen herausnehmen: Start- und Endbild sind nur 2 Bilder."
            : "Das Video beginnt mit dem Startbild und endet (wenn du eins gibst) mit dem Endbild."
        }
        className={cn(
          knopf,
          aktiv === VIVIX_START_ENDE
            ? "bg-primary/15 text-primary"
            : "text-q-text-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        )}
      >
        <Film className="size-3.5" />
        Start-/Endbild
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={aktiv === VIVIX_REFERENZEN}
        onClick={() => wechsle(VIVIX_REFERENZEN)}
        title="Bis zu 8 Bilder als Vorlage für Figur, Ort oder Stil – sie sind nicht das erste Bild des Videos."
        className={cn(
          knopf,
          aktiv === VIVIX_REFERENZEN
            ? "bg-primary/15 text-primary"
            : "text-q-text-secondary hover:text-foreground"
        )}
      >
        <Images className="size-3.5" />
        Referenzen (bis 8)
      </button>
    </div>
  )
}

/* ── Dauer als Schieberegler ─────────────────────────────────────────────── */

export function VivixDauer({
  model,
  value,
  onChange,
}: {
  model: ModelEntry
  value: unknown
  onChange: (value: number) => void
}) {
  const feld = model.settings.duration
  if (feld?.type !== "range") return null
  const sekunden = typeof value === "number" ? value : feld.default
  return (
    <PromptBox.Pill render={<div role="group" aria-label="Dauer" />}>
      <span className="flex items-center gap-2.5">
        Dauer
        <span className="flex w-20 shrink-0 items-center">
          <Slider
            aria-label="Dauer in Sekunden"
            min={feld.min}
            max={feld.max}
            step={feld.step ?? 1}
            value={[sekunden]}
            onValueChange={(v) => onChange(Array.isArray(v) ? v[0]! : v)}
          />
        </span>
        <span className="w-8 text-right tabular-nums">{sekunden} s</span>
      </span>
    </PromptBox.Pill>
  )
}

/* ── Bildfeld über Generate ──────────────────────────────────────────────── */

/** So breit wie Generate und so geformt wie das gewählte Seitenverhältnis: das Startbild (oder die
    erste Referenz) als Vorschau. Ein hohes Format macht das Feld höher – die Leiste wächst nach oben. */
export function VivixBildfeld({
  model,
  settings,
  inputMode,
  media,
  library,
  onMediaAdd,
  onMediaRemove,
  unpassend,
  onAnpassen,
}: {
  model: ModelEntry
  settings: Record<string, unknown>
  inputMode?: string
  media: MediaItem[]
  library: {
    items: AssetLibraryItem[]
    onUpload: (file: File) => Promise<AssetSelection>
  }
  onMediaAdd: (role: MediaRole, selection: AssetSelection[]) => void
  onMediaRemove: (id: string) => void
  /** das Bild passt nicht zum Format (und die Blase ist gerade zu) */
  unpassend: boolean
  /** öffnet die Blase zum Zuschneiden / Erweitern wieder */
  onAnpassen: () => void
}) {
  const rolle = bildfeldRolle(inputMode)
  const bild = bildfeldBild(media, inputMode)
  const format = zielFormat(model, settings)
  const name = rolle === "reference" ? "Referenzbild" : "Startbild"
  const frei =
    rolle === "reference"
      ? 8 - media.filter((item) => item.role === "reference").length
      : 1
  const rahmen =
    "relative w-[var(--q-prompt-box-generate-width)] overflow-hidden rounded-[var(--hf-radius-300)] transition-[aspect-ratio] duration-300 motion-reduce:transition-none"
  if (!bild)
    return (
      <AssetLibraryModal
        items={library.items}
        onUpload={library.onUpload}
        accept={["image"]}
        maxSelections={Math.max(1, frei)}
        excludeIds={media.map((item) => item.url)}
        onSelectMany={(auswahl) => onMediaAdd(rolle, auswahl.slice(0, 1))}
        trigger={
          <button
            type="button"
            aria-label={`${name} hinzufügen`}
            title={`${name} hinzufügen – oder ein Bild auf die Leiste ziehen`}
            className={cn(
              rahmen,
              "flex flex-col items-center justify-center gap-0.5 border border-dashed border-white/20 bg-white/[0.03] text-q-text-secondary hover:border-primary/60 hover:text-primary"
            )}
            style={{ aspectRatio: format.verhaeltnis }}
          >
            <Plus className="size-4" />
            <span className="text-[10px] leading-tight font-semibold">
              {name}
            </span>
            <span className="text-[10px] leading-tight opacity-70">
              {format.text}
            </span>
          </button>
        }
      />
    )
  return (
    <div
      className={cn(rahmen, "group bg-black ring-1 ring-white/10")}
      style={{ aspectRatio: format.verhaeltnis }}
    >
      <Fsk18Ergebnis klein>
        {/* eslint-disable-next-line @next/next/no-img-element -- Brücken-Dateien laufen nicht durch den Bild-Proxy */}
        <img
          src={bild.url}
          alt={name}
          draggable={false}
          className="size-full object-contain"
          style={{ aspectRatio: format.verhaeltnis }}
        />
      </Fsk18Ergebnis>
      <span className="pointer-events-none absolute top-1 left-1 rounded-full bg-black/70 px-1.5 text-[9px] leading-4 font-semibold text-white">
        {name}
      </span>
      <button
        type="button"
        aria-label={`${name} entfernen`}
        title={`${name} entfernen`}
        onClick={() => onMediaRemove(bild.id)}
        className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-black/70 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      >
        <X className="size-3" />
      </button>
      {unpassend ? (
        <button
          type="button"
          onClick={onAnpassen}
          title={`Das ${name} hat nicht das Format ${format.text}: zuschneiden oder die Ränder ergänzen lassen`}
          className="absolute inset-x-1 bottom-1 flex items-center justify-center gap-1 rounded-full bg-amber-400/90 py-0.5 text-[10px] font-bold text-black hover:bg-amber-300"
        >
          <Crop className="size-3" />
          An {format.text} anpassen
        </button>
      ) : null}
    </div>
  )
}

/* ── Tempo unter Generate ────────────────────────────────────────────────── */

const STUFEN = Object.keys(VIVIX_TEMPO)

/** Standard · Auto · Fast · Ultra Fast als Regler; daneben (ⓘ) was jede Stufe kostet. */
export function VivixTempo({
  model,
  settings,
  media,
  onChange,
}: {
  model: ModelEntry
  settings: Record<string, unknown>
  media: MediaItem[]
  onChange: (stufe: string) => void
}) {
  const feld = model.settings.tempo
  if (feld?.type !== "enum") return null
  const stufe = STUFEN.includes(String(settings.tempo))
    ? String(settings.tempo)
    : feld.default
  const index = STUFEN.indexOf(stufe)
  const aufloesung = String(settings.resolution ?? "720p")
  const sekunden = Number(settings.duration ?? 5)
  const referenzen = media.filter((item) => item.role === "reference").length
  const jeStufe = STUFEN.map((name) => {
    const modell = VIVIX_TEMPO[name]!
    return {
      name,
      jeSekunde: vivixKosten(modell, aufloesung, 1, 0),
      gesamt: vivixKosten(modell, aufloesung, sekunden, referenzen),
    }
  })
  const jetzt = jeStufe[index]
  return (
    <div className="flex w-[var(--q-prompt-box-generate-width)] flex-col gap-1 px-1 pt-1.5">
      <div className="flex items-center justify-between gap-1 text-[10px] leading-none">
        <span className="font-semibold text-foreground">{stufe}</span>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label="Was kostet welches Tempo?"
                className="flex items-center gap-0.5 text-q-text-secondary hover:text-foreground"
              />
            }
          >
            {jetzt?.jeSekunde !== undefined
              ? `≈${credits(jetzt.jeSekunde)} W/s`
              : "Tempo"}
            <Info className="size-3" />
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-none">
            <div className="flex w-72 flex-col">
              <p className="mb-1 font-semibold">
                Tempo: schneller fertig, aber teurer (bei {aufloesung},{" "}
                {sekunden} s)
              </p>
              <ul className="flex flex-col gap-0.5">
                {jeStufe.map((eintrag) => (
                  <li
                    key={eintrag.name}
                    className={cn(
                      "flex justify-between gap-3 tabular-nums",
                      eintrag.name === stufe && "font-semibold"
                    )}
                  >
                    <span>{eintrag.name}</span>
                    <span>
                      {eintrag.jeSekunde === undefined
                        ? "–"
                        : `≈${credits(eintrag.jeSekunde)} W je s · ≈${credits(eintrag.gesamt ?? 0)} W`}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 opacity-80">
                1–5 Referenzbilder kosten 5 W dazu, jedes weitere 5 W mehr. 1 W
                ≈ 0,3 Cent.
              </p>
            </div>
          </TooltipContent>
        </Tooltip>
      </div>
      <Slider
        aria-label="Tempo"
        min={0}
        max={STUFEN.length - 1}
        step={1}
        value={[index]}
        onValueChange={(v) => {
          const neu = STUFEN[Array.isArray(v) ? v[0]! : v]
          if (neu) onChange(neu)
        }}
      />
    </div>
  )
}
