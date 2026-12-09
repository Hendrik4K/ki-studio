"use client"

import { useState } from "react"
import type { ReactElement, ReactNode } from "react"
import { Check, TriangleAlert } from "lucide-react"

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { SeedFeld, seedText } from "@/components/studio/seed-feld"
import { CODE_SETTING_FOR } from "@/generation/catalog/models/local-code"
import type { ModelEntry, SettingField } from "@/generation/catalog/types"
import {
  useDockSettings,
  useShownSettings,
} from "@/generation/stores/dock-settings"
import { cn } from "@/lib/utils"

/** Every setting the active model declares, rendered from the catalog. */
export interface SettingsDialogProps {
  /** Opens the dialog; leave it out when a menu opens it through `open`. */
  trigger?: ReactElement
  model: ModelEntry
  values: Record<string, unknown>
  onChange: (key: string, value: unknown) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Tick boxes on the right: which settings sit in the dock as pills. Those are
      set down there, the rest here. */
  pickShown?: boolean
}

export function SettingsDialog({
  trigger,
  model,
  values,
  onChange,
  open: controlledOpen,
  onOpenChange,
  pickShown = false,
}: SettingsDialogProps) {
  const [ownOpen, setOwnOpen] = useState(false)
  const open = controlledOpen ?? ownOpen
  const setOpen = onOpenChange ?? setOwnOpen
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger ? <DialogTrigger render={trigger} /> : null}
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Einstellungen · {model.label}</DialogTitle>
          <DialogDescription>
            {pickShown
              ? "Mit Häkchen gilt die Einstellung und steht unten in der Leiste; ohne Häkchen nimmt das Modell seinen Standardwert."
              : "Gilt ab der nächsten Generierung."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <SettingsList
            model={model}
            values={values}
            onChange={onChange}
            pickShown={pickShown}
          />
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

/** Every setting of a model with its control; with `pickShown` each gets a tick box
    for "sits in the dock as a pill" (those show only their value here). As `tiles`
    they are laid out two per row – the panel above the prompt uses that. */
export function SettingsList({
  model,
  values,
  onChange,
  pickShown = false,
  tiles = false,
}: {
  model: ModelEntry
  values: Record<string, unknown>
  onChange: (key: string, value: unknown) => void
  pickShown?: boolean
  tiles?: boolean
}) {
  // Code's kind (Website / Spiel / Code) is the tab at the top of the page, not a setting here;
  // the other code settings only where they fit that kind
  const kind = String(values.preset ?? "Website")
  const entries = Object.entries(model.settings).filter(
    ([key]) =>
      // own control in the dock (Vivix: tempo, duration) – not here
      !model.dockFixed?.includes(key) &&
      !(model.surface === "code" && key === "preset") &&
      !(
        model.surface === "code" &&
        CODE_SETTING_FOR[key] &&
        !CODE_SETTING_FOR[key].includes(kind)
      )
  )
  const shown = useShownSettings(model)
  const setShown = useDockSettings((state) => state.setShown)
  const toggleShown = (key: string) =>
    setShown(
      model.id,
      shown.includes(key) ? shown.filter((k) => k !== key) : [...shown, key]
    )
  if (entries.length === 0)
    return (
      <p className="flex h-full min-h-24 items-center justify-center gap-2 text-q-body-sm-medium font-semibold text-foreground">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        Keine Parameter und Einstellungen
      </p>
    )
  return (
    <div className="flex flex-col gap-1">
      <div className={tiles ? "grid grid-cols-2 gap-2" : "flex flex-col gap-1"}>
        {entries.map(([key, field]) => {
          const inDock = pickShown && shown.includes(key)
          if (tiles)
            return (
              <SettingTile
                key={key}
                name={key}
                field={field}
                value={values[key]}
                onChange={(v) => onChange(key, v)}
                inDock={inDock}
                onToggle={pickShown ? () => toggleShown(key) : undefined}
              />
            )
          return (
            <div key={key} className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                {inDock ? (
                  <ShownRow name={key} field={field} value={values[key]} />
                ) : (
                  <SettingRow
                    name={key}
                    field={field}
                    value={values[key]}
                    onChange={(v) => onChange(key, v)}
                  />
                )}
              </div>
              {pickShown && field.type !== "boolean" ? (
                <ShowToggle
                  label={settingLabel(key)}
                  checked={inDock}
                  onToggle={() => toggleShown(key)}
                />
              ) : null}
            </div>
          )
        })}
      </div>
      <button
        type="button"
        className="mt-1 self-start rounded-md px-1 text-q-caption-sm-medium text-q-text-secondary underline-offset-2 hover:text-foreground hover:underline"
        onClick={() => {
          for (const [key, field] of entries)
            if (key !== "aspectRatio" && key !== "resolution")
              onChange(key, field.default)
        }}
      >
        Feineinstellungen auf Standard zurücksetzen
      </button>
    </div>
  )
}

/** German name and a one-line explanation of the settings our models use. */
const SETTING_TEXT: Record<string, [label: string, hint?: string]> = {
  seed: [
    "Seed",
    "Startwert des Zufalls: gleiche Zahl, gleicher Prompt und gleiche Einstellungen ergeben das gleiche Bild – leer = jedes Mal neu",
  ],
  aspectRatio: [
    "Seitenverhältnis",
    "Form des Bildes: quer, hoch oder quadratisch",
  ],
  resolution: [
    "Auflösung",
    "Bildgröße – mehr Pixel = schärfer, aber langsamer und mehr VRAM",
  ],
  steps: ["Schritte", "mehr = feiner, aber langsamer"],
  cfg: ["CFG", "wie streng das Bild dem Prompt folgt"],
  sampler: ["Sampler", "Rechenverfahren beim Entrauschen"],
  scheduler: ["Scheduler", "wie die Schritte verteilt werden"],
  shift: ["Shift", "mehr Gewicht auf grobe Formen und Aufbau"],
  strength: [
    "Stärke",
    "Bild als Vorlage: wie viel neu gemalt wird – wenig bleibt nah an der Vorlage, viel nimmt nur grob ihren Aufbau",
  ],
  characterStrength: [
    "Charakter-Stärke",
    "wie stark der eigene Charakter (Modelltraining) wirkt – 1 ist normal, weniger lässt Pose und Stil mehr Freiheit, mehr hält das Gesicht strenger",
  ],
  duration: ["Dauer", "Sekunden"],
  fps: [
    "Bilder pro Sekunde",
    "mehr = flüssiger, aber langsamer · „fest“: das Modell rechnet immer mit dieser Bildrate · „32 (flüssiger)“: FILM rechnet zwischen je zwei Bildern eines dazu",
  ],
  qualitaet: [
    "Qualität",
    "Schnell: 4 Schritte, der kürzeste Weg zu einem guten Video · Fein: 8 Schritte – feinere Details, rechnet etwa doppelt so lange",
  ],
  transparent: [
    "Transparent",
    "durchsichtiger Hintergrund: ein PNG mit Alphakanal, z. B. für Sticker, Logos und Freisteller (Qwen-Image 2.1)",
  ],
  ton: [
    "Ton",
    "passender Ton zum Video (Geräusche, Stimmung) – bei Wan entsteht er danach mit MMAudio",
  ],
  modell: [
    "Modell",
    "LTX-2.5: schnell, bis 10 Sekunden · Wan S2V: Lippen genauer, aber langsam (einige Minuten), knapp 5 Sekunden",
  ],
  kamera: [
    "Kamera",
    "Kamerafahrt, die das Video machen soll – wird dem Text als Anweisung angehängt",
  ],
  ziel: ["Zielgröße", "längere Seite: 1080p = 1920 Pixel, 1440p = 2560 Pixel"],
  uebergang: [
    "Übergang",
    "Fortlaufend: jeder Abschnitt beginnt mit dem letzten Bild des vorigen · Neue Szene: aus Bild 1 entsteht für jeden Abschnitt ein neues Startbild mit derselben Person (harter Schnitt) · Personenbild: jeder Abschnitt beginnt mit Bild 1",
  ],
  preset: ["Art"],
  files: [
    "Dateien",
    "Getrennt: index.html, style.css und script.js plus ZIP – portabel, überall veröffentlichbar",
  ],
  engine: [
    "Spiel-Technik",
    "Canvas: reines JavaScript · Phaser: 2D-Spiele-Framework · Three.js: 3D",
  ],
  css: ["Gestaltung", "eigenes CSS oder Tailwind (aus dem Netz geladen)"],
  animations: ["Animationen", "Scroll- und Einblend-Animationen mit GSAP"],
  language: ["Programmiersprache"],
  thinking: [
    "Denktiefe",
    "wie lange gpt-oss vorher nachdenkt – hoch: durchdachter, aber langsamer",
  ],
  factor: ["Faktor"],
  naehe: [
    "Nähe zur 3D-Ansicht",
    "nah: Pose, Blickwinkel und Bildausschnitt bleiben, die KI macht ein Foto daraus · sehr nah: behält noch mehr von der 3D-Ausgabe · locker/frei: malt freier nach den Vorlagen, der Blickwinkel kann abweichen",
  ],
  style: ["Stil"],
  background: ["Hintergrund"],
  camera: ["Kamerafahrt"],
}

export function settingHint(key: string): string | undefined {
  return SETTING_TEXT[key]?.[1]
}

function SettingName({ name }: { name: string }) {
  const hint = settingHint(name)
  return (
    <span className="flex min-w-0 flex-col">
      <span>{settingLabel(name)}</span>
      {hint ? (
        <span className="text-q-caption-sm-regular text-q-text-secondary">
          {hint}
        </span>
      ) : null}
    </span>
  )
}

/** A setting that sits in the dock: only its name and current value here. */
function ShownRow({
  name,
  field,
  value,
}: {
  name: string
  field: SettingField
  value: unknown
}) {
  const current =
    field.type === "boolean"
      ? undefined
      : field.type === "seed"
        ? seedText(value)
        : typeof value === "string" || typeof value === "number"
          ? value
          : field.default
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 px-1 text-q-body-sm-medium">
      <SettingName name={name} />
      <span className="text-q-caption-sm-regular whitespace-nowrap text-q-text-secondary">
        in der Leiste: {String(current)}
      </span>
    </div>
  )
}

function ShowToggle({
  label,
  checked,
  onToggle,
}: {
  label: string
  checked: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={`${label} in der Leiste anzeigen`}
      onClick={onToggle}
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        checked
          ? "border-primary bg-primary text-primary-foreground"
          : "border-white/25 hover:border-white/50"
      )}
    >
      {checked ? <Check className="size-3.5" /> : null}
    </button>
  )
}

export function settingLabel(key: string): string {
  const german = SETTING_TEXT[key]?.[0]
  if (german) return german
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase())
}

/** One setting as a tile: name, tick and explanation. Ticked, it applies – its control
    unfolds here and it sits in the dock as a pill; unticked, the model uses its
    default and the control stays folded away. */
function SettingTile({
  name,
  field,
  value,
  onChange,
  inDock,
  onToggle,
}: {
  name: string
  field: SettingField
  value: unknown
  onChange: (v: unknown) => void
  inDock: boolean
  onToggle?: () => void
}) {
  const hint = settingHint(name)
  const label = settingLabel(name)
  // without a tick box (booleans, or no picking) the control is always there
  const open = !onToggle || field.type === "boolean" || inDock
  let control: ReactNode
  if (field.type === "enum") {
    const current = typeof value === "string" ? value : field.default
    control = (
      <Select value={current} onValueChange={(v) => onChange(v)}>
        <SelectTrigger size="sm" className="w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent variant="picker" surface="solid" layer="popover">
          {field.values.map((v) => (
            <SelectItem key={v} value={v}>
              {v}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  } else if (field.type === "range") {
    const current = typeof value === "number" ? value : field.default
    control = (
      <div className="flex items-center gap-2">
        <Slider
          className="flex-1"
          aria-label={label}
          min={field.min}
          max={field.max}
          step={field.step ?? 1}
          value={[current]}
          onValueChange={(v) => onChange(Array.isArray(v) ? v[0] : v)}
        />
        <span className="w-8 text-right text-q-caption-sm-medium tabular-nums">
          {current.toLocaleString("de-DE")}
        </span>
      </div>
    )
  } else if (field.type === "seed") {
    control = <SeedFeld value={value} onChange={onChange} />
  } else {
    control = (
      <SettingRow name={name} field={field} value={value} onChange={onChange} />
    )
  }
  return (
    <div className="flex flex-col rounded-xl border border-white/8 bg-white/[0.03] p-2.5">
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <span className="text-q-body-sm-medium">{label}</span>
          {hint ? (
            <span className="text-q-caption-sm-regular text-q-text-secondary">
              {hint}
            </span>
          ) : null}
          {!open ? (
            <span className="text-q-caption-sm-regular text-q-text-secondary/70">
              Standard:{" "}
              {field.type === "seed"
                ? "Zufall"
                : String(field.default).replace(".", ",")}
            </span>
          ) : null}
        </span>
        {onToggle && field.type !== "boolean" ? (
          <ShowToggle label={label} checked={inDock} onToggle={onToggle} />
        ) : null}
      </div>
      {/* unfolds smoothly when ticked */}
      <div
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        )}
        aria-hidden={!open}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="pt-2">{control}</div>
        </div>
      </div>
    </div>
  )
}

function SettingRow({
  name,
  field,
  value,
  onChange,
}: {
  name: string
  field: SettingField
  value: unknown
  onChange: (v: unknown) => void
}) {
  const label = settingLabel(name)
  if (field.type === "enum") {
    const current = typeof value === "string" ? value : field.default
    return (
      <label className="flex min-h-11 items-center justify-between gap-4 px-1 text-q-body-sm-medium">
        <SettingName name={name} />
        <Select value={current} onValueChange={(v) => onChange(v)}>
          <SelectTrigger size="sm" className="w-auto min-w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent
            variant="picker"
            surface="solid"
            align="end"
            layer="popover"
          >
            {field.values.map((v) => (
              <SelectItem key={v} value={v}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
    )
  }
  if (field.type === "range") {
    const current = typeof value === "number" ? value : field.default
    return (
      <div className="flex flex-col gap-2 px-1 py-2 text-q-body-sm-medium">
        <div className="flex items-center justify-between">
          <SettingName name={name} />
          <span className="text-q-caption-sm-regular text-q-text-secondary tabular-nums">
            {current}
          </span>
        </div>
        <Slider
          min={field.min}
          max={field.max}
          step={field.step ?? 1}
          value={[current]}
          onValueChange={(v) => onChange(Array.isArray(v) ? v[0] : v)}
        />
      </div>
    )
  }
  if (field.type === "seed")
    return (
      <div className="flex min-h-11 items-center justify-between gap-4 px-1 text-q-body-sm-medium">
        <SettingName name={name} />
        <SeedFeld value={value} onChange={onChange} className="w-48" />
      </div>
    )
  const current = typeof value === "boolean" ? value : field.default
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 px-1 text-q-body-sm-medium">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={current}
        onClick={() => onChange(!current)}
        className={cn(
          "relative h-6 w-10 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          current ? "bg-q-brand-primary" : "bg-q-transparent-light-15"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-5 rounded-full bg-background transition-transform",
            current ? "translate-x-4" : "translate-x-0"
          )}
        />
      </button>
    </div>
  )
}
