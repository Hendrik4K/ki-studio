"use client"

/* eslint-disable @next/next/no-img-element -- local results bypass the image proxy */

import { useState } from "react"
import { Dices, Eye, EyeOff, FolderOpen, Loader2 } from "lucide-react"

import { projectAction } from "@/generation/actions"
import { FELDER, VORLAGEN } from "@/lib/studio/charakter-workflow"
import type { FlowBlock } from "@/lib/studio/fashion-flow"
import { cn } from "@/lib/utils"

/**
 * Charakter-Sheet als Knoten (Hendrik 19.11.2026): was die Bausteine „Nahaufnahmen“ und „Charakter-Sheet“
 * zeigen. Gerechnet wird in fashion-workshop.tsx (charakterFelder, charakterBlatt) – jedes Feld ist ein
 * Auftrag „local-tool-charakterkachel“, das Blatt setzt die Brücke zusammen („charakter-blatt“).
 */

/** The ids of the fields, in the bridge's order (CHARAKTER_KACHELN). */
export const FELD_IDS = FELDER.map((f) => f.id)

/** Which fields a Nahaufnahmen block makes, in their order. */
export function aktiveFelder(block: FlowBlock) {
  const aus = new Set(block.felderAus ?? [])
  return FELDER.filter((f) => !aus.has(f.id))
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
}: {
  titel: string
  bild?: string
  laeuft?: boolean
  aus?: boolean
  disabled: boolean
  onWuerfeln?: () => void
  onSchalten?: () => void
}) {
  return (
    <div className="group/kachel flex flex-col gap-1">
      <div
        className={cn(
          "relative aspect-[3/4] overflow-hidden rounded-lg border",
          bild
            ? "border-transparent bg-black/30"
            : "border-dashed border-white/10 bg-white/[0.03]",
          aus && "opacity-35"
        )}
      >
        {bild ? (
          <a href={bild} target="_blank" rel="noreferrer" title="Groß ansehen">
            <img
              src={bild}
              alt={titel}
              className="size-full object-cover object-top"
            />
          </a>
        ) : laeuft ? (
          <span className="absolute inset-0 flex items-center justify-center bg-primary/5">
            <Loader2 className="size-4 animate-spin text-primary" />
          </span>
        ) : null}
        {onSchalten || onWuerfeln ? (
          <span className="absolute top-1 right-1 flex gap-1 opacity-0 transition-opacity group-hover/kachel:opacity-100 focus-within:opacity-100">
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

/** „Nahaufnahmen“: Vorlage and size, then eight tiles – the start picture and the seven fields. */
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
  // the field at work: the first switched on one without its picture
  const jetzt = laeuft
    ? aktiveFelder(block).find((f) => !felder[f.id])?.id
    : undefined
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
          bild={block.result?.startbild ?? startbild}
          disabled={disabled}
        />
        {FELDER.map((f) => (
          <Kachel
            key={f.id}
            titel={f.titel}
            bild={felder[f.id]}
            laeuft={jetzt === f.id}
            aus={aus.has(f.id)}
            disabled={disabled}
            onWuerfeln={
              felder[f.id] || block.status !== "idle"
                ? () => onWuerfeln(f.id)
                : undefined
            }
            onSchalten={() =>
              onPatch({
                felderAus: aus.has(f.id)
                  ? [...aus].filter((id) => id !== f.id)
                  : [...aus, f.id],
              })
            }
          />
        ))}
      </div>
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
