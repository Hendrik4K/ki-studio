"use client"

import { useEffect, useState } from "react"
import type { ReactNode } from "react"
import { Check, Plus, X } from "lucide-react"

import { listRooms } from "@/generation/actions"
import {
  kreaOfRealismus,
  naeheOfTreue,
  shotFromText,
  shotLabel,
} from "@/lib/studio/fashion-flow"
import type { FlowBlock } from "@/lib/studio/fashion-flow"
import { cn } from "@/lib/utils"
import { Slider } from "@/components/ui/slider"
import { PromptFeld } from "@/components/studio/prompt-feld"

/** what a new Shots block starts with – two shots to show how it goes */
export const SHOTS_START = [
  "Fernshot, ganze Figur von vorne",
  "Closeup vom Knopf an der Jacke",
]

const TREUE_NAME = {
  "sehr nah": "beim Render",
  nah: "nah",
  locker: "locker",
  frei: "frei",
} as const

function SliderRow({
  title,
  value,
  shown,
  hint,
  left,
  right,
  disabled,
  onChange,
}: {
  title: string
  value: number
  shown: string
  hint: string
  left: string
  right: string
  disabled: boolean
  onChange: (value: number) => void
}) {
  return (
    <div className="flex flex-col" title={hint}>
      <span className="flex items-baseline justify-between text-q-caption-sm-regular">
        <span className="text-q-text-secondary">{title}</span>
        <span className="font-semibold text-primary">{shown}</span>
      </span>
      <Slider
        aria-label={title}
        min={0}
        max={1}
        step={0.01}
        disabled={disabled}
        value={[value]}
        onValueChange={(next) => onChange(Array.isArray(next) ? next[0] : next)}
        className="cursor-pointer [&>div]:py-2.5"
      />
      <span className="flex justify-between text-[10px] leading-none text-q-text-tertiary">
        <span>{left}</span>
        <span>{right}</span>
      </span>
    </div>
  )
}

/**
 * Baustein „Shots“: one text field per picture, "+" adds one. Under each field what the camera
 * will do (read from the words), under all of them the two sliders.
 */
export function ShotsEditor({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const shots = block.shots ?? SHOTS_START
  const treue = block.treue ?? 0.35
  const realismus = block.realismus ?? 0.3
  const set = (next: string[]) => onPatch({ shots: next })
  const krea = kreaOfRealismus(realismus)

  return (
    <div className="flex flex-col gap-2">
      {shots.map((text, i) => (
        <div key={i} className="flex flex-col gap-0.5">
          <PromptFeld
            value={text}
            onChange={(next) =>
              set(shots.map((s, j) => (j === i ? (next ?? "") : s)))
            }
            hilfe="shots"
            label={`Shot ${i + 1}`}
            placeholder="z. B. „Closeup vom Knopf“, „Fernshot von schräg hinten“, „Porträt von unten, Gegenlicht“"
            standardLeer={false}
            zeilen={3}
            disabled={disabled}
            hinweisImInfo
            zeigerHalten
            kopfEnde={
              shots.length > 1 ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => set(shots.filter((_, j) => j !== i))}
                  title="Diesen Shot entfernen"
                  aria-label={`Shot ${i + 1} entfernen`}
                  className="flex size-5 items-center justify-center rounded text-q-text-tertiary hover:bg-white/10 hover:text-foreground disabled:opacity-40"
                >
                  <X className="size-3" />
                </button>
              ) : null
            }
          />
          {text.trim() ? (
            <span
              className="pl-1 text-[10px] leading-tight text-q-text-tertiary"
              title="So stellt Blender die Kamera – Wörter wie Detail, Porträt, Hüfte, Fernshot, seitlich, von hinten, von oben, Gegenlicht ändern das"
            >
              Kamera: {shotLabel(shotFromText(text))}
            </span>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        disabled={disabled || shots.length >= 24}
        onClick={() => set([...shots, ""])}
        title="Noch einen Shot"
        className="flex h-7 items-center justify-center gap-1 rounded-lg border border-dashed border-white/15 text-[11px] text-q-text-secondary hover:border-primary/60 hover:text-foreground disabled:opacity-40"
      >
        <Plus className="size-3.5" />
        Shot
      </button>
      <SliderRow
        title="Prompt-Treue"
        value={treue}
        shown={TREUE_NAME[naeheOfTreue(treue)]}
        hint="Wie frei die KI den Text umsetzt: links bleibt sie genau beim Render (Pose, Ausschnitt), rechts setzt sie Pose und Ausdruck aus dem Text freier um – Gesicht und Kleidung kommen weiter vom Modell."
        left="beim Render"
        right="frei nach Text"
        disabled={disabled}
        onChange={(value) => onPatch({ treue: value })}
      />
      <SliderRow
        title="Fotorealismus"
        value={realismus}
        shown={krea ? `Krea 2 · ${krea}` : "aus"}
        hint="Ein zweiter Durchgang mit Krea 2, der Haut, Haare und Stoff echter macht – wichtig, wenn das Modell grob (low poly) ist. Stärker = realistischer, weicht aber etwas mehr ab."
        left="aus"
        right="stark"
        disabled={disabled}
        onChange={(value) => onPatch({ realismus: value })}
      />
    </div>
  )
}

type Room = { name: string; titel: string; url: string }

const COLORS = [
  ["#ffffff", "Weiß"],
  ["#e9e6e1", "Hellgrau"],
  ["#d8cbb8", "Beige"],
  ["#1c1c1e", "Schwarz"],
] as const

/**
 * Baustein „Raum“: on – an example room or an own picture (dropped in `drop`; then the examples
 * go); off – a plain colour, white unless chosen.
 */
export function RoomInput({
  block,
  disabled,
  onPatch,
  drop,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
  /** the studio's own picture drop, holding the own room picture */
  drop: ReactNode
}) {
  const [rooms, setRooms] = useState<Room[] | null>(null)
  useEffect(() => {
    let live = true
    listRooms()
      .then((answer) => {
        const list = (answer as { raeume?: Room[] } | null)?.raeume
        if (live) setRooms(Array.isArray(list) ? list : [])
      })
      .catch(() => live && setRooms([]))
    return () => {
      live = false
    }
  }, [])
  const off = !!block.raumAus
  const own = !!block.image && !block.raumBeispiel
  const farbe = block.farbe ?? "#ffffff"
  const mode = (raumAus: boolean) =>
    onPatch({ raumAus, status: "idle", error: undefined })

  return (
    <div className="flex flex-col gap-2">
      <div
        role="radiogroup"
        aria-label="Raum oder einfarbig"
        className="grid grid-cols-2 rounded-lg border border-white/10 bg-black/30 p-0.5"
      >
        {(
          [
            [false, "Raum"],
            [true, "Einfarbig"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={off === value}
            disabled={disabled}
            onClick={() => mode(value)}
            className={cn(
              "rounded-md px-1 py-1.5 text-[11px] leading-none font-semibold transition-colors disabled:opacity-50",
              off === value
                ? "bg-primary text-black"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {off ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-1.5">
            {COLORS.map(([hex, name]) => (
              <button
                key={hex}
                type="button"
                disabled={disabled}
                onClick={() => onPatch({ farbe: hex })}
                title={name}
                aria-label={name}
                aria-pressed={farbe === hex}
                className={cn(
                  "flex size-8 items-center justify-center rounded-md border",
                  farbe === hex ? "border-primary" : "border-white/15"
                )}
                style={{ background: hex }}
              >
                {farbe === hex ? (
                  <Check
                    className={cn(
                      "size-3.5",
                      hex === "#1c1c1e" ? "text-white" : "text-black"
                    )}
                  />
                ) : null}
              </button>
            ))}
            <label
              title="Eigene Farbe"
              className="relative flex size-8 cursor-pointer items-center justify-center rounded-md border border-dashed border-white/20 text-[10px] text-q-text-secondary"
            >
              <input
                type="color"
                value={farbe}
                disabled={disabled}
                onChange={(event) => onPatch({ farbe: event.target.value })}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
              <Plus className="size-3" />
            </label>
          </div>
          <span className="text-q-caption-sm-regular text-q-text-tertiary">
            Die Figur steht vor einer einfarbigen Fläche ({farbe}).
          </span>
        </div>
      ) : (
        <>
          {drop}
          {own ? null : (
            <div className="grid grid-cols-4 gap-1">
              {(rooms ?? []).slice(0, 4).map((room) => {
                const chosen = block.raumBeispiel === room.name
                return (
                  <button
                    key={room.name}
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      onPatch({
                        image: room.url,
                        raumBeispiel: room.name,
                        status: "idle",
                        error: undefined,
                      })
                    }
                    title={room.titel}
                    aria-label={`Beispiel-Raum ${room.titel}`}
                    aria-pressed={chosen}
                    className={cn(
                      "relative aspect-square overflow-hidden rounded-md border-2 disabled:opacity-50",
                      chosen ? "border-primary" : "border-transparent"
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- the bridge's own files */}
                    <img
                      src={room.url}
                      alt=""
                      className="size-full object-cover"
                    />
                    {chosen ? (
                      <span className="absolute top-0.5 right-0.5 flex size-3.5 items-center justify-center rounded-full bg-primary">
                        <Check className="size-2.5 text-black" />
                      </span>
                    ) : null}
                  </button>
                )
              })}
              {rooms && !rooms.length ? (
                <span className="col-span-4 text-q-caption-sm-regular text-q-text-tertiary">
                  Keine Beispiel-Räume in ~/ki-studio/werkstatt-raeume.
                </span>
              ) : null}
            </div>
          )}
          {own ? null : (
            <span className="text-q-caption-sm-regular text-q-text-tertiary">
              Beispiel anklicken – oder ein eigenes Bild hineinziehen.
            </span>
          )}
        </>
      )}
    </div>
  )
}
