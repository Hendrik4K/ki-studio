"use client"

import { useEffect, useState } from "react"
import {
  AudioLines,
  Box,
  ChevronDown,
  Clapperboard,
  CodeXml,
  FolderOpen,
  FolderSearch,
  ImageIcon,
  Loader2,
  Monitor,
  Music4,
  RotateCcw,
  Scissors,
  Settings,
  Sparkles,
  type LucideIcon,
} from "lucide-react"

import {
  changeStorageSettings,
  chooseStorageFolder,
  loadStorageSettings,
  setStorageDesktopLink,
} from "@/generation/actions"
import { useWatermark } from "@/generation/stores/watermark"
import { cn } from "@/lib/utils"
import { useRolle } from "@/lib/studio/use-fernansicht"
import { VIDEO01_NAME } from "@/lib/studio/zugang-namen"
import { STUDIO_SIGNATURE } from "@/lib/studio/signature"
import { areaGlyph, useStudioSymbols } from "@/lib/studio/studio-symbole"

import { AppSymbolSection } from "./app-symbol-section"
import { RamSection, type RamInfo } from "./ram-section"
import { Fsk18Einstellung } from "./fsk18"
import { LizenzFahne } from "./lizenz-fahne"
import { type IconTileGradient } from "./icon-tile"
import { AreaSymbolButton, ModelPictures } from "./symbol-picker"

/** The areas the naming applies to, as bubbles below the switch. */
const AREAS: { key: string; title: string; icon: LucideIcon }[] = [
  { key: "image", title: "Bild", icon: ImageIcon },
  { key: "video", title: "Video", icon: Clapperboard },
  { key: "code", title: "Code", icon: CodeXml },
  { key: "3d", title: "3D", icon: Box },
  { key: "vocals", title: "Vocals", icon: AudioLines },
]

/** Where an area's results go under Ergebnisse – or a folder of one's own (bridge: speicherorte). */
type Place = {
  art: "image" | "video" | "code" | "3d" | "fashion" | "vocals" | "musik"
  titel: string
  pfad: string
  anzeige: string
  standard: string
  eigener: boolean
  frei_gb: number | null
  /** how big the folder is right now (GB, counted by the bridge) */
  groesse_gb?: number
  /** a link with the folder's name on the desktop points here */
  schreibtisch?: boolean
  /** Hochschul- oder Website-Ordner: Ergebnisse mit roter Fahne kommen hier nicht hinein (Brücke) */
  weitergabe?: string | null
}

type StoredSettings = {
  ki_namen?: boolean
  bereiche?: Record<string, boolean>
  speicherorte?: Place[]
  /** after moving an area's own files: how many moved, what stayed (name taken at the new place) */
  umzug?: { art: string; verschoben: number; liegen_geblieben: string[] }
  ram?: RamInfo
  ram_prozent?: number
  /** the own symbols of the areas and models (see studio-symbole) */
  symbole?: unknown
  /** DAZ figures: wide dForce clothing falls into the pose with Blender Cloth (fine render only) */
  stoffsim?: boolean
}

/** Icon and gradient of each area – as in the sidebar. */
const PLACE_LOOK: Record<
  Place["art"],
  { icon: LucideIcon; gradient: IconTileGradient; outline?: boolean }
> = {
  image: { icon: ImageIcon, gradient: "pink" },
  video: { icon: Clapperboard, gradient: "orange" },
  code: { icon: CodeXml, gradient: "teal" },
  "3d": { icon: Box, gradient: "indigo" },
  fashion: { icon: Scissors, gradient: "red" },
  vocals: { icon: AudioLines, gradient: "purple" },
  musik: { icon: Music4, gradient: "amber", outline: true },
}
const FALLBACK_LOOK = { icon: FolderOpen, gradient: "blue" as const }

/** "540 MB", "2,4 GB", "37 GB": how big a folder is – megabytes below 1 GB (Hendrik), whole
    gigabytes from 10 on, never a thousands separator. */
function sizeLabel(gb: number): string {
  if (gb <= 0) return "0 MB"
  if (gb < 0.001) return "<1 MB"
  if (gb < 1) return `${Math.round(gb * 1000)} MB`
  if (gb < 10) return `${gb.toFixed(1).replace(".", ",")} GB`
  return `${Math.round(gb)} GB`
}

/** Musik lives on the KI-Kiste only – on this PC its place is not shown (as its sidebar row,
    Hendrik 19.11.2026). */
const MUSIK_SICHTBAR = process.env.NEXT_PUBLIC_KI_STANDORT === "ki-kiste"

/** Speichereinstellungen – für Video 01 nur ein Hinweis: ändern darf sie nur Hendrik (die Brücke lehnt es ohnehin ab). */
export function StorageSettingsPage() {
  const rolle = useRolle()
  if (rolle === "video01")
    return (
      <div className="mx-auto max-w-2xl p-8 text-sm text-muted-foreground">
        <h1 className="mb-2 text-lg font-semibold text-foreground">Speichereinstellungen</h1>
        <p>
          Die Einstellungen von KI-Kiste ändert nur Hendrik. Deine Ergebnisse von {VIDEO01_NAME} liegen auf
          KI-Kiste unter „Ergebnisse/KI-Bilder/{VIDEO01_NAME}“ bzw. „Ergebnisse/KI-Videos/{VIDEO01_NAME}“. Herunterladen
          kannst du jedes Ergebnis direkt im Studio.
        </p>
      </div>
    )
  return <StorageSettingsInhalt />
}

/** Speichereinstellungen: how new results are named – under Ergebnisse and when downloaded. */
function StorageSettingsInhalt() {
  const [aiNames, setAiNames] = useState<boolean | null>(null)
  const [areas, setAreas] = useState<Record<string, boolean>>({})
  const [places, setPlaces] = useState<Place[]>([])
  const [ram, setRam] = useState<RamInfo | undefined>()
  const [clothSim, setClothSim] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // the areas' own glyphs (Symbol ändern) – the naming bubbles show them too
  const glyphs = useStudioSymbols((state) => state.bereiche)

  function take(value: StoredSettings) {
    setAiNames(!!value.ki_namen)
    setAreas(value.bereiche ?? {})
    if (value.speicherorte) setPlaces(value.speicherorte)
    if (value.ram) setRam(value.ram)
    if (typeof value.stoffsim === "boolean") setClothSim(value.stoffsim)
    if (value.symbole) useStudioSymbols.getState().take(value.symbole)
    const moved = value.umzug
    if (moved) {
      const title =
        value.speicherorte?.find((place) => place.art === moved.art)?.titel ??
        moved.art
      const left = moved.liegen_geblieben
      setNotice(
        `${title}: ${moved.verschoben} ${moved.verschoben === 1 ? "Eintrag" : "Einträge"} an den neuen Ort verschoben.` +
          (left.length
            ? ` ${left.length} ${left.length === 1 ? "blieb" : "blieben"} am alten Ort liegen, weil es den Namen dort schon gibt: ${left.join(", ")}`
            : "")
      )
    }
  }

  useEffect(() => {
    loadStorageSettings()
      .then((value) => take(value as StoredSettings))
      .catch(() =>
        setError("Die ComfyUI-Brücke antwortet nicht – läuft sie gerade?")
      )
  }, [])

  const save = (body: StoredSettings) => {
    setError(null)
    changeStorageSettings(body)
      .then((value) => take(value as StoredSettings))
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught))
      )
  }
  const change = (on: boolean) => {
    setAiNames(on)
    save({ ki_namen: on })
  }
  const toggleArea = (key: string) => {
    const on = !(areas[key] ?? true)
    setAreas((old) => ({ ...old, [key]: on }))
    save({ bereiche: { [key]: on } })
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-10">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <header className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white/5">
            <Settings className="size-5" />
          </span>
          <div className="flex flex-col">
            <h1 className="text-q-headline-sm-semi-bold">
              Speichereinstellungen
            </h1>
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Wie neue Ergebnisse heißen und wo sie auf diesem PC liegen.
            </p>
          </div>
        </header>

        <Fsk18Einstellung />

        <section className="flex flex-col gap-4 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
          <div className="flex items-start gap-4">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="size-4.5" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h2 className="text-q-body-md-medium text-foreground">
                KI darf meine Generationen benennen
              </h2>
              <p className="text-q-caption-sm-regular text-q-text-secondary">
                Gemma 4 gibt jedem neuen Bild, Video, jeder Webseite und
                Sprachaufnahme einen kurzen, treffenden Namen – aus dem Prompt,
                ohne Prompt aus dem Bild – und hängt einen kurzen Code an, damit
                jeder Name nur einmal vorkommt. Es läuft dafür nur auf dem
                Prozessor (etwa 20 Sekunden, im Hintergrund), die Grafikkarte
                bleibt frei. Bis der Name da ist, trägt die Datei kurz ihren
                bisherigen Namen.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!!aiNames}
              aria-label="KI darf meine Generationen benennen"
              disabled={aiNames === null}
              onClick={() => change(!aiNames)}
              className={cn(
                "relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40",
                aiNames ? "bg-primary" : "bg-white/15"
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform",
                  aiNames && "translate-x-5"
                )}
              />
            </button>
          </div>

          {/* where it applies: every area a bubble, green = named as set above */}
          <div className="flex flex-col gap-2">
            <span
              className={cn(
                "text-q-caption-sm-medium text-q-text-secondary transition-opacity",
                !aiNames && "opacity-40"
              )}
            >
              Gilt für
            </span>
            <div className="flex flex-wrap gap-2">
              {AREAS.map((area) => {
                const on = areas[area.key] ?? true
                const Glyph = areaGlyph(glyphs[area.key], area.icon)
                return (
                  <button
                    key={area.key}
                    type="button"
                    aria-pressed={on}
                    // with the switch off there is nothing to apply: greyed out
                    disabled={!aiNames}
                    onClick={() => toggleArea(area.key)}
                    title={
                      on
                        ? `${area.title}: neue Ergebnisse werden so benannt – klicken zum Ausschalten`
                        : `${area.title}: benennt wie früher (Datum und Prompt) – klicken zum Einschalten`
                    }
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-[color,background-color,border-color,opacity,box-shadow] disabled:opacity-35 disabled:shadow-none disabled:grayscale",
                      on
                        ? "border-primary/60 bg-primary/15 text-primary shadow-[0_0_14px_-2px_color-mix(in_oklab,var(--primary)_45%,transparent)]"
                        : "border-white/10 text-q-text-tertiary hover:text-foreground"
                    )}
                  >
                    <Glyph className="size-4" />
                    {area.title}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <Example
              on={aiNames === true}
              title="An"
              names={[
                "Mann im hellen Sakko 7K3.png",
                "Frau läuft hin und her Q4M.mp4",
              ]}
            />
            <Example
              on={aiNames === false}
              title="Aus – oder wenn Gemma nicht antwortet"
              names={["Bild 12.png", "Video 4.mp4", "Sprache 7.wav"]}
            />
          </div>
          <p className="text-q-caption-sm-regular text-q-text-tertiary">
            Gilt für alles, was ab jetzt entsteht. Was schon da ist, behält
            seinen Namen. Ein ausgeschalteter Bereich benennt wie früher, mit
            Datum und Prompt.
          </p>
          {error ? (
            <p role="alert" className="text-sm text-red-300">
              {error}
            </p>
          ) : null}
        </section>

        <RamSection
          info={ram}
          onChange={(percent) => save({ ram_prozent: percent })}
        />
        <ClothSimSection
          on={clothSim}
          onChange={(on) => {
            setClothSim(on)
            save({ stoffsim: on })
          }}
        />
        <AppSymbolSection />

        <section className="flex flex-col gap-4 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-q-body-md-medium text-foreground">
              Speicherorte
            </h2>
            <p className="text-q-caption-sm-regular text-q-text-secondary">
              Wohin die Ergebnisse jedes Bereichs kommen. Ein neuer Ort gilt
              sofort für alles, was das Studio ablegt – auch für die bisherigen
              Ergebnisse: Bei Bildern, Videos und Code legt die Brücke sie dort
              neu ab und nimmt ihre alten Einträge weg, eigene Dateien im alten
              Ordner bleiben, wo sie sind. Bei 3D, Fashion Max Planck
              {MUSIK_SICHTBAR ? ", Vocals und Musik" : " und Vocals"} zieht der
              ganze Ordner um; überschrieben wird dabei nichts.
            </p>
          </div>
          <WatermarkSwitch onError={setError} />
          {notice ? (
            <p role="status" className="text-xs text-q-text-secondary">
              {notice}
            </p>
          ) : null}
          {places.length === 0 ? (
            <p className="text-sm text-q-text-tertiary">
              Lädt … (die Brücke muss laufen)
            </p>
          ) : (
            places
              .filter((place) => MUSIK_SICHTBAR || place.art !== "musik")
              .map((place) => (
                <PlaceRow
                  key={place.art}
                  place={place}
                  onChange={take}
                  onError={setError}
                />
              ))
          )}
          <p className="text-q-caption-sm-regular text-q-text-tertiary">
            Auf derselben Festplatte kostet das keinen Platz (zweiter Name für
            dieselbe Datei). Auf einem anderen Laufwerk wird kopiert – das
            braucht so viel Platz wie die Ergebnisse selbst.
          </p>
        </section>
        {/* the studio's signature – also in the page metadata, the bridge and every tailor folder */}
        <p className="text-center text-q-caption-sm-regular text-q-text-tertiary">
          {STUDIO_SIGNATURE}
        </p>
      </div>
    </div>
  )
}

/** „Modell-Wasserzeichen“: the model's name on every tile and on downloaded copies of pictures,
    to tell the models apart – the files themselves stay untouched. The photo icon with the wedge
    below it opens every model's picture (Hendrik 19.11.2026): the rest of the page moves down. */
function WatermarkSwitch({
  onError,
}: {
  onError: (message: string | null) => void
}) {
  const on = useWatermark((state) => state.on)
  const setOn = useWatermark((state) => state.setOn)
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col">
    <div
      className={cn(
        "relative z-10 flex items-start gap-4 border border-white/10 bg-[#1b1b1d] px-3 py-3",
        open
          ? "rounded-t-xl shadow-[0_6px_10px_-6px_rgba(0,0,0,0.8)]"
          : "rounded-xl"
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls="modell-bilder"
        aria-label={open ? "Modellbilder einklappen" : "Modellbilder zeigen"}
        title={
          open
            ? "Modellbilder einklappen"
            : "Modellbilder zeigen – jedes Modell mit seinem Bild, änderbar"
        }
        onClick={() => setOpen((was) => !was)}
        className="group/bilder flex shrink-0 flex-col items-center gap-0.5 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="flex size-8 items-center justify-center rounded-lg bg-white/5 text-q-text-secondary transition-colors group-hover/bilder:bg-white/10 group-hover/bilder:text-foreground">
          <ImageIcon className="size-4" />
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 text-q-text-tertiary transition-transform group-hover/bilder:text-foreground motion-reduce:transition-none",
            open && "rotate-180"
          )}
        />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-q-body-sm-medium text-foreground">
          Modell-Wasserzeichen
        </span>
        <span className="text-xs text-q-text-tertiary">
          Zeigt auf jeder Kachel klein, welches Modell das Ergebnis gemacht hat,
          und schreibt es unten links auf heruntergeladene Bilder. Deine Dateien
          und die unter Ergebnisse bleiben ohne. Gilt in diesem Browser.
        </span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Modell-Wasserzeichen"
        onClick={() => setOn(!on)}
        className={cn(
          "relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors",
          on ? "bg-primary" : "bg-white/15"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform",
            on && "translate-x-5"
          )}
        />
      </button>
    </div>
      {open ? (
        <div
          id="modell-bilder"
          className="-mt-3 animate-[q-drawer-down_360ms_cubic-bezier(0.2,0.7,0.2,1)] rounded-b-xl border border-t-0 border-white/12 bg-[#0c0c0e] px-3 pt-[calc(0.75rem+8px)] pb-3 shadow-[inset_0_8px_10px_-8px_rgba(0,0,0,0.9)] motion-reduce:animate-none"
        >
          <ModelPictures onError={onError} />
        </div>
      ) : null}
    </div>
  )
}

/** One area's storage place: where it is now, the free space there, a path field, the folder dialog
    of this PC ("Ordner wählen …") and the way back to the standard folder under Ergebnisse. */
function PlaceRow({
  place,
  onChange,
  onError,
}: {
  place: Place
  onChange: (value: StoredSettings) => void
  onError: (message: string | null) => void
}) {
  const [draft, setDraft] = useState(place.pfad)
  const [busy, setBusy] = useState<
    "waehlen" | "speichern" | "schreibtisch" | null
  >(null)
  const look = PLACE_LOOK[place.art] ?? FALLBACK_LOOK
  useEffect(() => {
    const timer = window.setTimeout(() => setDraft(place.pfad), 0)
    return () => window.clearTimeout(timer)
  }, [place.pfad])

  const save = (pfad: string | null) => {
    setBusy("speichern")
    onError(null)
    changeStorageSettings({ speicherort: { art: place.art, pfad } })
      .then((value) => onChange(value as StoredSettings))
      .catch((caught: unknown) => {
        onError(caught instanceof Error ? caught.message : String(caught))
        setDraft(place.pfad)
      })
      .finally(() => setBusy(null))
  }
  const toggleDesktop = () => {
    setBusy("schreibtisch")
    onError(null)
    setStorageDesktopLink(place.art, !place.schreibtisch)
      .then((value) => onChange(value as StoredSettings))
      .catch((caught: unknown) =>
        onError(caught instanceof Error ? caught.message : String(caught))
      )
      .finally(() => setBusy(null))
  }
  const choose = () => {
    setBusy("waehlen")
    onError(null)
    chooseStorageFolder(place.art)
      .then((value) => {
        const picked = (value as { pfad?: string }).pfad
        if (picked) save(picked)
        else setBusy(null)
      })
      .catch((caught: unknown) => {
        onError(caught instanceof Error ? caught.message : String(caught))
        setBusy(null)
      })
  }

  const changed = !!draft.trim() && draft.trim() !== place.pfad
  return (
    <div className="flex flex-col">
      {/* the area on a lighter card: what it is, the free space, and right beside it the folder
          dialog and the way back to the standard */}
      <div className="relative z-10 flex items-center gap-3 rounded-t-xl border border-white/10 bg-[#1b1b1d] px-3 py-2.5 shadow-[0_6px_10px_-6px_rgba(0,0,0,0.8)]">
        <AreaSymbolButton
          art={place.art}
          title={place.titel}
          usual={look.icon}
          gradient={look.gradient}
          outline={"outline" in look ? look.outline : undefined}
          onError={onError}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline gap-2">
            <span className="text-q-body-sm-medium text-foreground">
              {place.titel}
            </span>
            {place.groesse_gb != null ? (
              <span
                title="So viel liegt gerade in diesem Ordner"
                className="text-xs text-q-text-secondary tabular-nums"
              >
                {sizeLabel(place.groesse_gb)}
              </span>
            ) : null}
          </span>
          <span className="truncate text-xs text-q-text-tertiary">
            {place.eigener ? "Eigener Ort" : "Standard"}
            {place.frei_gb != null
              ? ` · ${place.frei_gb.toLocaleString("de-DE")} GB frei`
              : ""}
          </span>
          {place.weitergabe ? (
            <span className="flex items-center gap-1.5 text-xs text-red-400">
              <LizenzFahne text={place.weitergabe} klein />
              <span className="min-w-0">{place.weitergabe}</span>
            </span>
          ) : null}
        </div>
        {place.eigener ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => save(null)}
            title={`Zurück zu ${place.standard}`}
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-q-text-secondary hover:bg-white/5 hover:text-foreground disabled:opacity-40"
          >
            <RotateCcw className="size-3.5" />
            Standard
          </button>
        ) : null}
        <button data-nur-vor-ort
          type="button"
          aria-pressed={!!place.schreibtisch}
          aria-label={`${place.titel}: Auf den Schreibtisch`}
          disabled={busy !== null}
          onClick={toggleDesktop}
          title={
            place.schreibtisch
              ? `Auf dem Schreibtisch liegt eine Verknüpfung zu diesem Ordner – klicken zum Entfernen (der Ordner bleibt)`
              : `Legt eine Verknüpfung zu diesem Ordner auf den Schreibtisch`
          }
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs disabled:opacity-40",
            place.schreibtisch
              ? "border-primary/60 bg-primary/15 text-primary hover:bg-primary/20"
              : "border-white/10 text-q-text-secondary hover:bg-white/5 hover:text-foreground"
          )}
        >
          {busy === "schreibtisch" ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Monitor className="size-3.5" />
          )}
          <span className="hidden sm:inline">Auf den Schreibtisch</span>
        </button>
        <button data-nur-vor-ort
          type="button"
          disabled={busy !== null}
          onClick={choose}
          title="Öffnet den Ordner-Dialog auf dem Bildschirm dieses PCs"
          className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs text-foreground hover:bg-white/5 disabled:opacity-40"
        >
          {busy === "waehlen" || busy === "speichern" ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <FolderSearch className="size-3.5" />
          )}
          {busy === "waehlen"
            ? "Dialog offen …"
            : busy === "speichern"
              ? "Zieht um …"
              : "Ordner wählen …"}
        </button>
      </div>
      {/* the path: a dark drawer pulled out from under the card (like the gauges and the voice
          presets), exactly as wide as the card and square where it meets it; type a path and
          press Enter to move there */}
      <form
        className="-mt-3 flex animate-[q-drawer-down_360ms_cubic-bezier(0.2,0.7,0.2,1)] items-center gap-2 rounded-b-xl border border-t-0 border-white/12 bg-[#0c0c0e] px-3 pt-[calc(0.75rem+8px)] pb-2.5 shadow-[inset_0_8px_10px_-8px_rgba(0,0,0,0.9)] motion-reduce:animate-none"
        onSubmit={(event) => {
          event.preventDefault()
          if (changed) save(draft.trim())
        }}
      >
        <FolderOpen className="size-3.5 shrink-0 text-q-text-tertiary" />
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          spellCheck={false}
          aria-label={`Speicherort für ${place.titel}`}
          className="min-w-0 flex-1 bg-transparent font-mono text-[12.5px] text-foreground/80 outline-none placeholder:text-q-text-tertiary focus:text-foreground"
        />
        {changed ? (
          <button
            type="submit"
            disabled={busy !== null}
            className="shrink-0 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-black hover:brightness-110 disabled:opacity-40"
          >
            Übernehmen
          </button>
        ) : null}
      </form>
    </div>
  )
}

function Example({
  on,
  title,
  names,
}: {
  on: boolean
  title: string
  names: string[]
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 rounded-xl border p-3 transition-colors",
        on ? "border-primary/50 bg-primary/[0.06]" : "border-white/10"
      )}
    >
      <span
        className={cn(
          "text-q-caption-sm-medium",
          on ? "text-primary" : "text-q-text-secondary"
        )}
      >
        {title}
      </span>
      {names.map((name) => (
        <span
          key={name}
          className="truncate font-mono text-xs text-q-text-secondary"
        >
          {name}
        </span>
      ))}
    </div>
  )
}


/** „Stoffsimulation“ (Pilot 26.11.2026, blender/daz/daz_stoffsim.py): with a DAZ pose and the fine
    render, wide dForce clothing (Angie Top, skirts) falls into the pose with Blender Cloth instead of
    only following the skeleton – sleeves no longer cut through bent forearms. CPU, ~40–60 s more. */
function ClothSimSection({
  on,
  onChange,
}: {
  on: boolean | null
  onChange: (on: boolean) => void
}) {
  return (
    <section className="flex items-start gap-4 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 className="text-q-body-md-medium text-foreground">
          Stoffsimulation für DAZ-Kleidung
        </h2>
        <p className="text-q-caption-sm-regular text-q-text-secondary">
          Beim feinen Render mit einer DAZ-Pose fällt alle dForce-Kleidung
          (Genesis 8 und 9, weit oder eng) wie echter Stoff in die Pose: Ärmel
          stecken dann nicht mehr im angewinkelten Arm, Röcke und Mäntel
          hängen natürlich. Kostet etwa eine Minute mehr pro Render
          (Prozessor, nicht die Grafikkarte). Aus = wieder wie vorher.
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={!!on}
        aria-label="Stoffsimulation für DAZ-Kleidung"
        disabled={on === null}
        onClick={() => onChange(!on)}
        className={cn(
          "relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40",
          on ? "bg-primary" : "bg-white/15"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform",
            on && "translate-x-5"
          )}
        />
      </button>
    </section>
  )
}
