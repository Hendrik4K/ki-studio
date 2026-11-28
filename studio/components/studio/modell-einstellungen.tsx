"use client"

import { ChevronDown, RotateCcw } from "lucide-react"

import type { ModelEntry, SettingField } from "@/generation/catalog/types"
import { gueltigeWerte, modellFelder } from "@/lib/studio/modell-werte"
import type { ModellWert } from "@/lib/studio/modell-werte"
import { cn } from "@/lib/utils"
import { Slider } from "@/components/ui/slider"
import { BubbleWahl } from "@/components/studio/bubble-wahl"
import {
  settingHint,
  settingLabel,
} from "@/components/studio/settings-dialog"

/**
 * Lichtstudio und Shots (Hendrik 22.11.2026): ALLE Einstellungen, die das gewählte Bildmodell kann,
 * klein untereinander – sie kommen aus dem Katalog (generation/catalog/models/*.ts), wechselt das
 * Modell, werden es mehr oder weniger. Was der Baustein selbst schon regelt (Format, Auflösung,
 * Realismus …), lässt er mit `ausser` weg. Gespeichert wird nur, was von Hand verstellt ist
 * (FlowBlock.kiWerte) – der Rest läuft mit dem Standard.
 */

const SELECT =
  "w-full cursor-pointer appearance-none rounded-md border border-white/10 bg-black/30 py-0.5 pr-5 pl-1.5 text-[12.5px] font-medium text-foreground outline-none focus:border-primary/60 disabled:cursor-default disabled:opacity-50 [&>option]:bg-neutral-900"

/** Runde 6 (Hendrik 26.11.2026): bis zu so vielen Werten Pillen mit gleitender Bubble (BubbleWahl),
    bei mehr bleibt das Ausklappfeld */
const BUBBLE_BIS = 6

const zahl = (wert: number) =>
  wert.toLocaleString("de-DE", { maximumFractionDigits: 2 })

export function ModellEinstellungen({
  titel,
  model,
  felder,
  ausser,
  standard = {},
  werte,
  hinweis,
  disabled,
  onChange,
  onZuruecksetzen,
}: {
  /** the model's name in the heading */
  titel: string
  model: ModelEntry | undefined
  /** fields that differ for this use (e.g. FLUX.2 Klein's few steps) */
  felder?: Record<string, SettingField>
  /** what the block sets itself */
  ausser?: readonly string[]
  /** what the block runs with when nothing is set (e.g. the steps of its „Qualität“) */
  standard?: Record<string, ModellWert>
  werte: Record<string, ModellWert>
  /** a grey line under the heading – what the block sets itself */
  hinweis?: string
  disabled: boolean
  onChange: (key: string, wert: ModellWert | undefined) => void
  onZuruecksetzen: () => void
}) {
  const liste = modellFelder(model, felder, ausser)
  const geaendert = Object.keys(gueltigeWerte(liste, werte)).length > 0
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-white/10 bg-black/15 px-2 py-1.5">
      <div className="flex items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-foreground">
          Einstellungen von {titel}
        </span>
        <button
          type="button"
          disabled={disabled || !geaendert}
          onClick={onZuruecksetzen}
          title={
            geaendert
              ? "Alle Einstellungen dieses Modells auf Standard zurücksetzen"
              : "Alles steht auf Standard"
          }
          aria-label={`Einstellungen von ${titel} zurücksetzen`}
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-35",
            geaendert
              ? "text-red-300 hover:bg-red-500/20"
              : "text-q-text-tertiary"
          )}
        >
          <RotateCcw className="size-3" />
        </button>
      </div>
      {hinweis ? (
        <span className="text-[11px] leading-tight text-q-text-tertiary">
          {hinweis}
        </span>
      ) : null}
      {liste.length === 0 ? (
        <span className="text-[11px] text-q-text-tertiary">
          Keine weiteren Einstellungen.
        </span>
      ) : (
        liste.map(([key, field]) => {
          const basis = standard[key] ?? field.default
          const roh = werte[key]
          const wert = gueltigeWerte([[key, field]], { [key]: roh ?? basis })[
            key
          ]
          // the standard again: nothing stored
          const setzen = (neu: ModellWert) =>
            onChange(key, neu === basis ? undefined : neu)
          const eigen = roh !== undefined && roh !== basis
          return (
            <div
              key={key}
              className="flex min-h-7 items-center gap-2"
              title={settingHint(key)}
            >
              <span
                className={cn(
                  // Hendrik 22.11.2026 (Runde 3): bigger and bolder, still one line – the fields get narrower
                  "w-[4.75rem] shrink-0 truncate text-[13px] leading-tight font-semibold",
                  eigen ? "text-primary" : "text-zinc-200"
                )}
              >
                {settingLabel(key)}
              </span>
              {field.type === "enum" && field.values.length <= BUBBLE_BIS ? (
                <BubbleWahl
                  label={settingLabel(key)}
                  werte={field.values}
                  wert={String(wert ?? basis)}
                  disabled={disabled}
                  onWahl={setzen}
                />
              ) : field.type === "enum" ? (
                <span className="relative min-w-0 flex-1">
                  <select
                    aria-label={settingLabel(key)}
                    value={String(wert ?? basis)}
                    disabled={disabled}
                    onChange={(event) => setzen(event.target.value)}
                    className={SELECT}
                  >
                    {field.values.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-1 size-3 -translate-y-1/2 text-q-text-tertiary" />
                </span>
              ) : field.type === "range" ? (
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <Slider
                    aria-label={settingLabel(key)}
                    min={field.min}
                    max={field.max}
                    step={field.step ?? 1}
                    disabled={disabled}
                    value={[Number(wert ?? basis)]}
                    onValueChange={(next) =>
                      setzen(Array.isArray(next) ? next[0]! : next)
                    }
                    className="min-w-0 flex-1 cursor-pointer [&_[data-slot=slider-thumb]]:size-3.5! [&_[data-slot=slider-track]]:h-1.5! [&>div]:py-1.5"
                  />
                  <span className="w-9 shrink-0 text-right text-[13px] font-bold text-foreground tabular-nums">
                    {zahl(Number(wert ?? basis))}
                  </span>
                </span>
              ) : (
                <span className="flex flex-1 justify-end">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={!!wert}
                    aria-label={settingLabel(key)}
                    disabled={disabled}
                    onClick={() => setzen(!wert)}
                    className={cn(
                      "relative h-4 w-7 shrink-0 rounded-full transition-colors disabled:opacity-50",
                      wert ? "bg-primary" : "bg-white/15"
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-0.5 left-0.5 size-3 rounded-full bg-white shadow transition-transform",
                        !!wert && "translate-x-3"
                      )}
                    />
                  </button>
                </span>
              )}
            </div>
          )
        })
      )}
    </div>
  )
}
