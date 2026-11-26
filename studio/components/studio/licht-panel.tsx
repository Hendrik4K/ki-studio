"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react"
import {
  Check,
  ChevronDown,
  Loader2,
  Pencil,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react"
import { ContextMenu } from "@base-ui/react/context-menu"

import {
  cancelBlenderModel,
  endLiveBlender,
  loadBlenderModelStatus,
  loadLiveBlender,
  loadSceneCopyState,
  openSceneCopy,
  orderLiveBlender,
  startBlenderModel,
  startLiveBlender,
} from "@/generation/actions"
import {
  LICHT_STUFEN,
  modelHidden,
  useFashionFlows,
} from "@/lib/studio/fashion-flow"

import {
  LICHT_AB_STUFE,
  LICHT_BEREICH,
  LICHT_NAME,
  LICHT_ROLLEN,
  LICHT_STANDARD,
  blendenAmGesicht,
  lichtGeaendert,
  lichtSetupKurz,
  lichtWerte,
} from "@/lib/studio/licht-setup"
import type {
  LichtRolle,
  LichtSetup,
  LichtWerte,
} from "@/lib/studio/licht-setup"
import { naechsterName, useLichtPresets } from "@/lib/studio/licht-presets"
import { useBlenderVorlagen } from "@/lib/studio/blender-vorlagen"
import {
  useLiveAn as useLiveVorschauAn,
  useLiveVorschau,
} from "@/lib/studio/live-vorschau"
import type { EigenesPreset } from "@/lib/studio/licht-presets"
import { create } from "zustand"
import { cn } from "@/lib/utils"
import { Slider } from "@/components/ui/slider"
import { Fsk18Sticker, useFsk18Zu } from "./fsk18"
import { HdriWahl, useHdris } from "./hdri-wahl"

/**
 * Baustein „Lichter“ (Tutorial Licht): the four lamps of the portrait set, one tile each – in
 * the same four columns as the Lichtstufen below it, so every lamp stands right over the picture
 * it joins in. On top of a tile a small plan shows the lamp: from above while turning or moving
 * it, from the side while changing its height – its dot can be pulled by hand (only the tile's own
 * lamp). A softer lamp is a bigger, blurrier dot, a brighter one a brighter dot. The header
 * carries the lamp's name (the pencil renames it) and the reset button, which glows red once the
 * lamp is moved. Under the plan the sliders: Drehung, Abstand, Höhe, Weichheit, Helligkeit; under
 * the tiles the presets, own ones saved, updated and deleted there. Blender places the lamps
 * exactly so (lichtstufe() in blender/modell_aufnahmen.py).
 */

const FARBE: Record<LichtRolle, string> = {
  fuehrung: "#ffd27a",
  aufheller: "#8fc7ff",
  streif: "#d6a8ff",
  hintergrund: "#7ee0b0",
}

/** the header of a tile: the lamp's colour, stronger – white letters stand out on it */
const KOPF: Record<LichtRolle, string> = {
  fuehrung: "#c98a12",
  aufheller: "#2f7fd0",
  streif: "#8a4fd0",
  hintergrund: "#1f9e66",
}

const KURZ: Record<LichtRolle, string> = {
  fuehrung: "Führung",
  aufheller: "Aufheller",
  streif: "Streif",
  hintergrund: "Hintergrund",
}

const ERKLAERUNG: Record<LichtRolle, string> = {
  fuehrung:
    "Führungslicht – das Hauptlicht: eine Softbox seitlich über den Augen. Sie formt das Gesicht. Weiter zur Seite gedreht wird die Schattenseite größer, höher gestellt werden die Schatten unter Nase und Kinn länger.",
  aufheller:
    "Aufhelllicht: hellt die Schatten auf der Gegenseite auf. Näher dran oder heller: weniger Kontrast. Weiter weg oder dunkler: mehr Drama.",
  streif:
    "Streiflicht: steht schräg hinter der Figur und zeichnet eine helle Kante an Haar, Wange und Schulter. Es löst die Figur vom Hintergrund.",
  hintergrund:
    "Hintergrundlicht: steht hinter der Figur und leuchtet auf die graue Wand. Dreht man es zur Seite, wandert der helle Schein mit.",
}

/** Presets: classic lighting set-ups for all four lamps – only what differs from the standard
    portrait light (Loop), which the X goes back to. */
const PRESETS: { name: string; info: string; setup: LichtSetup }[] = [
  {
    name: "Rembrandt",
    info: "Führungslicht weiter seitlich und höher: ein kleines Lichtdreieck unter dem Auge auf der Schattenseite. Weniger Aufheller, mehr Tiefe.",
    setup: { fuehrung: { winkel: 55, hoehe: 45 }, aufheller: { hell: -1 } },
  },
  {
    name: "Butterfly",
    info: "Führungslicht von vorne oben: ein Schatten wie ein Schmetterling unter der Nase. Der Aufheller kommt von unten, wie ein Reflektor.",
    setup: {
      fuehrung: { winkel: 0, hoehe: 45 },
      aufheller: { winkel: 0, hoehe: -20, hell: -0.5 },
    },
  },
  {
    name: "Split",
    info: "Führungslicht genau von der Seite: eine Gesichtshälfte hell, die andere dunkel. Der Aufheller ist fast aus.",
    setup: { fuehrung: { winkel: 90, hoehe: 5 }, aufheller: { hell: -2 } },
  },
  {
    name: "Clamshell",
    info: "Beauty-Licht: weiche Softbox von vorne oben, darunter eine zweite von unten – wie eine offene Muschel. Fast keine Schatten.",
    setup: {
      fuehrung: { winkel: 0, hoehe: 40, weich: 0.8 },
      aufheller: {
        winkel: 0,
        hoehe: -25,
        abstand: 1.2,
        hell: -0.5,
        weich: 0.8,
      },
    },
  },
  {
    name: "High-Key",
    info: "Hell und freundlich: weiches Führungslicht, kräftiger Aufheller, die Wand fast weiß.",
    setup: {
      fuehrung: { weich: 0.8 },
      aufheller: { abstand: 1.6, hell: 1 },
      hintergrund: { hell: 2 },
    },
  },
  {
    name: "Low-Key",
    info: "Dunkel und dramatisch: hartes Führungslicht von der Seite, kaum Aufheller, dunkle Wand – das Streiflicht zeichnet die Kante.",
    setup: {
      fuehrung: { winkel: 60, weich: 0.3 },
      aufheller: { hell: -2 },
      streif: { hell: 0.5 },
      hintergrund: { hell: -2 },
    },
  },
]

/** Does the lamps' setting match a preset (or the standard: setup null)? */
function gleich(a: LichtSetup | undefined, b: LichtSetup | undefined) {
  return LICHT_ROLLEN.every((r) => {
    const x = lichtWerte(a, r)
    const y = lichtWerte(b, r)
    return (Object.keys(x) as (keyof LichtWerte)[]).every(
      (k) => Math.abs(x[k] - y[k]) < 1e-6
    )
  })
}

/** What is chosen in the preset bar: "x" the standard, a built-in preset's (original) name, "c:<id>"
    an own one, "custom" a setting made by hand that matches none of them. */
type Wahl = string

/** A preset as it stands now: a built-in one with what was changed by hand, or an own one. */
type Preset = {
  wahl: Wahl
  name: string
  setup: LichtSetup
  info?: string
  /** built in – it can go back to how it came, not be deleted */
  fest: boolean
  /** built in and renamed or overwritten by hand */
  geaendert: boolean
}

type Fest = Record<string, { name?: string; setup?: LichtSetup }>

function allePresets(fest: Fest, eigene: EigenesPreset[]): Preset[] {
  return [
    ...PRESETS.map((p) => {
      const f = fest[p.name]
      return {
        wahl: p.name,
        name: f?.name || p.name,
        setup: f?.setup ?? p.setup,
        info: p.info,
        fest: true,
        geaendert:
          !!f &&
          ((!!f.name && f.name !== p.name) ||
            (!!f.setup && !gleich(f.setup, p.setup))),
      }
    }),
    ...eigene.map((p) => ({
      wahl: `c:${p.id}`,
      name: p.name,
      setup: p.setup,
      fest: false,
      geaendert: false,
    })),
  ]
}

function wahlVon(setup: LichtSetup | undefined, liste: Preset[]): Wahl {
  if (gleich(setup, undefined)) return "x"
  return liste.find((p) => gleich(setup, p.setup))?.wahl ?? "custom"
}

/** Change a built-in preset (undefined: back to how it came) or an own one. */
function presetAendern(
  wahl: Wahl,
  aenderung: { name?: string; setup?: LichtSetup } | undefined
) {
  const { presets, fest, aendern } = useLichtPresets.getState()
  if (wahl.startsWith("c:")) {
    const id = wahl.slice(2)
    aendern({
      presets: aenderung
        ? presets.map((p) => (p.id === id ? { ...p, ...aenderung } : p))
        : presets.filter((p) => p.id !== id),
    })
    return
  }
  const original = PRESETS.find((p) => p.name === wahl)
  if (!original) return
  const rest = { ...fest }
  if (!aenderung) delete rest[wahl]
  else {
    const neu = { ...rest[wahl], ...aenderung }
    if (neu.name === original.name) delete neu.name
    if (neu.setup && gleich(neu.setup, original.setup)) delete neu.setup
    if (Object.keys(neu).length) rest[wahl] = neu
    else delete rest[wahl]
  }
  aendern({ fest: rest })
}

const KNOPF =
  "relative rounded-md px-2.5 py-1.5 text-[12px] transition-colors disabled:opacity-50"

/** A name to type in: no box, a thick grey line under the letters – once when it shows up (and
    when it is about another preset) a light runs along it, so one sees: here goes a name. */
function NamensFeld({
  wert,
  welle,
  disabled,
  autoFocus,
  hell,
  placeholder,
  label,
  className,
  inputClassName,
  onWert,
  onEnter,
  onEscape,
  onBlur,
}: {
  wert: string
  /** whenever this changes the light runs along the line once */
  welle: string
  disabled?: boolean
  autoFocus?: boolean
  /** on a coloured header: white line */
  hell?: boolean
  placeholder?: string
  label: string
  className?: string
  inputClassName?: string
  onWert: (wert: string) => void
  onEnter?: () => void
  onEscape?: () => void
  onBlur?: () => void
}) {
  const glanz = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (disabled || !glanz.current) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    glanz.current.animate(
      [
        { transform: "translateX(-100%)", opacity: 0 },
        { opacity: 1, offset: 0.25 },
        { opacity: 1, offset: 0.75 },
        { transform: "translateX(220%)", opacity: 0 },
      ],
      { duration: 1300, easing: "ease-in-out" }
    )
  }, [welle, disabled])
  return (
    <span className={cn("relative inline-flex min-w-0", className)}>
      <input
        value={wert}
        maxLength={40}
        disabled={disabled}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => onWert(e.target.value)}
        onBlur={onBlur}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === "Enter") onEnter?.()
          if (e.key === "Escape") onEscape?.()
        }}
        className={cn(
          "peer w-full min-w-0 bg-transparent pt-0.5 pb-1.5 text-[12px] font-semibold outline-none disabled:opacity-40",
          hell
            ? "text-white placeholder:text-white/50"
            : "text-foreground placeholder:text-q-text-tertiary",
          inputClassName
        )}
      />
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden rounded-full transition-colors",
          hell
            ? "bg-white/45 peer-focus:bg-white/90"
            : "bg-white/20 peer-focus:bg-primary/70",
          disabled && "opacity-40"
        )}
      >
        <span
          ref={glanz}
          className="absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white to-transparent opacity-0"
        />
      </span>
    </span>
  )
}

/** "Presets" (bottom left): one rounded bar – the classic set-ups, the own ones, „Custom“ (the last
    setting made by hand, always there to go back to) and the X (standard); the green mark glides
    to the one chosen. A right click on a preset: rename, overwrite with the lamps as they stand,
    reset (built in) or delete (own). Hanging on the bar's right: the name and „Preset speichern“ /
    „aktualisieren“ / „umbenennen“, beside it the bin (own preset) or the red arrow (built-in preset
    moved or changed: back to it). The bin asks „Wirklich löschen?“ in the button's own place – a
    second click on the bin, the button or between them deletes; nothing moves. */
function PresetLeiste({
  setup,
  disabled,
  basis,
  onWahl,
  onBasis,
}: {
  setup: LichtSetup | undefined
  disabled: boolean
  /** the preset chosen last (what „aktualisieren“ changes) */
  basis: Wahl | null
  onWahl: (setup: LichtSetup | undefined, wahl: Wahl) => void
  onBasis: (wahl: Wahl | null) => void
}) {
  const eigene = useLichtPresets((s) => s.presets)
  const fest = useLichtPresets((s) => s.fest)
  const custom = useLichtPresets((s) => s.custom)
  const liste = allePresets(fest, eigene)
  const leiste = useRef<HTMLDivElement>(null)
  const [marke, setMarke] = useState<CSSProperties | null>(null)
  const presetVon = (w: Wahl | null) => liste.find((p) => p.wahl === w)
  // the preset clicked last, as long as the lamps still stand so – „mein licht“ may light exactly
  // like Low-Key, and then the one clicked is marked, not the first that fits
  const setupVon = (w: Wahl): LichtSetup | undefined | null =>
    w === "x"
      ? undefined
      : w === "custom"
        ? (custom ?? null)
        : (presetVon(w)?.setup ?? null)
  const vonBasis = basis ? setupVon(basis) : null
  const gewaehlt =
    basis && vonBasis !== null && gleich(setup, vonBasis)
      ? basis
      : wahlVon(setup, liste)
  const [umbenennt, setUmbenennt] = useState<{
    wahl: Wahl
    text: string
  } | null>(null)
  useLayoutEffect(() => {
    const knopf = leiste.current?.querySelector<HTMLElement>(
      `[data-preset="${CSS.escape(gewaehlt)}"]`
    )
    setMarke(
      knopf
        ? {
            left: knopf.offsetLeft,
            width: knopf.offsetWidth,
            top: knopf.offsetTop,
            height: knopf.offsetHeight,
          }
        : null
    )
  }, [gewaehlt, eigene, fest, umbenennt])

  // the preset this is about: the one chosen, or the one chosen before the lamps moved
  const bezug =
    presetVon(gewaehlt) ??
    (gewaehlt === "custom" ? presetVon(basis) : undefined)
  const [eingabe, setEingabe] = useState<{ fuer: string; text: string } | null>(
    null
  )
  const fuer = bezug?.wahl ?? gewaehlt
  const vorschlag = bezug?.name ?? naechsterName(eigene)
  const text = eingabe && eingabe.fuer === fuer ? eingabe.text : vorschlag
  const name = text.trim()
  const gleichnamig = liste.find((p) => p.name === name)

  // what the button does
  const aktion: "speichern" | "aktualisieren" | "umbenennen" | null =
    !name || gewaehlt === "x"
      ? null
      : gleichnamig
        ? gleich(gleichnamig.setup, setup)
          ? null
          : "aktualisieren"
        : bezug && gleich(setup, bezug.setup)
          ? "umbenennen"
          : "speichern"

  function ausfuehren() {
    const kurz = lichtSetupKurz(setup) ?? {}
    if (aktion === "umbenennen" && bezug) {
      presetAendern(bezug.wahl, { name })
      onBasis(bezug.wahl)
    } else if (aktion === "aktualisieren" && gleichnamig) {
      presetAendern(gleichnamig.wahl, { setup: kurz })
      onBasis(gleichnamig.wahl)
    } else if (aktion === "speichern") {
      const { presets, aendern } = useLichtPresets.getState()
      const neu = { id: crypto.randomUUID(), name, setup: kurz }
      aendern({ presets: [...presets, neu] })
      onBasis(`c:${neu.id}`)
    }
    setEingabe(null)
  }

  // „Wirklich löschen?“: shown in the button's place; gone again after a while or a click elsewhere
  const [loeschenFuer, setLoeschenFuer] = useState<string | null>(null)
  const loeschen = loeschenFuer === fuer
  const setLoeschen = (an: boolean) => setLoeschenFuer(an ? fuer : null)
  const bestaetigen = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!loeschen) return
    const zeit = window.setTimeout(() => setLoeschenFuer(null), 4000)
    const weg = (e: PointerEvent) => {
      if (!bestaetigen.current?.contains(e.target as Node))
        setLoeschenFuer(null)
    }
    document.addEventListener("pointerdown", weg, true)
    return () => {
      window.clearTimeout(zeit)
      document.removeEventListener("pointerdown", weg, true)
    }
  }, [loeschen])
  const eigenes = bezug && !bezug.fest ? bezug : undefined
  function wirklichLoeschen() {
    if (!eigenes) return
    presetAendern(eigenes.wahl, undefined)
    onBasis(null)
    setLoeschen(false)
  }

  // the red arrow for a built-in preset: lamps moved → back to the preset; preset itself renamed or
  // overwritten → back to how it came
  const festes = bezug?.fest ? bezug : undefined
  const zurueck: "lampen" | "preset" | null = !festes
    ? null
    : !gleich(setup, festes.setup)
      ? "lampen"
      : festes.geaendert
        ? "preset"
        : null
  function zuruecksetzen(p: Preset, ganz: boolean) {
    if (ganz) {
      presetAendern(p.wahl, undefined)
      const original = PRESETS.find((o) => o.name === p.wahl)
      if (original && (gewaehlt === p.wahl || bezug?.wahl === p.wahl))
        onWahl(lichtSetupKurz(original.setup), p.wahl)
    } else onWahl(lichtSetupKurz(p.setup), p.wahl)
  }

  // right click: the menu for this preset
  const [menuFuer, setMenuFuer] = useState<Wahl | null>(null)
  const [menuLoeschen, setMenuLoeschen] = useState(false)
  const imMenu = menuFuer ? presetVon(menuFuer) : undefined

  function umbenennen() {
    if (!umbenennt) return
    const neu = umbenennt.text.trim()
    const p = presetVon(umbenennt.wahl)
    if (p && neu && neu !== p.name && !liste.some((q) => q.name === neu))
      presetAendern(p.wahl, { name: neu })
    setUmbenennt(null)
  }

  const chip = (p: Preset) =>
    umbenennt?.wahl === p.wahl ? (
      <span
        key={p.wahl}
        data-preset={p.wahl}
        className="relative flex items-center px-2.5 py-1"
      >
        <NamensFeld
          wert={umbenennt.text}
          welle={p.wahl}
          autoFocus
          label={`Neuer Name für ${p.name}`}
          className="w-28"
          onWert={(text) => setUmbenennt({ wahl: p.wahl, text })}
          onEnter={umbenennen}
          onEscape={() => setUmbenennt(null)}
          onBlur={umbenennen}
        />
      </span>
    ) : (
      <button
        key={p.wahl}
        type="button"
        role="radio"
        aria-checked={gewaehlt === p.wahl}
        data-preset={p.wahl}
        disabled={disabled}
        title={
          (p.info ?? "Ein eigenes Preset") +
          (p.geaendert ? " (von Hand geändert)" : "") +
          " – Rechtsklick: umbenennen, überschreiben, " +
          (p.fest ? "zurücksetzen" : "löschen")
        }
        onClick={() => onWahl(lichtSetupKurz(p.setup), p.wahl)}
        className={cn(
          KNOPF,
          !p.fest && "italic",
          gewaehlt === p.wahl
            ? "font-semibold text-foreground"
            : "text-q-text-secondary hover:text-foreground"
        )}
      >
        {p.name}
        {p.geaendert ? (
          <span
            aria-hidden
            className="absolute top-1 right-1 size-1 rounded-full bg-primary/80"
          />
        ) : null}
      </button>
    )

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
      <span className="text-[15px] font-bold text-white">Presets</span>
      <div className="flex flex-wrap items-center gap-y-2">
        <ContextMenu.Root
          disabled={disabled}
          onOpenChange={(offen) => {
            if (!offen) setMenuLoeschen(false)
          }}
        >
          <ContextMenu.Trigger
            ref={leiste}
            role="radiogroup"
            aria-label="Presets"
            onContextMenuCapture={(e) => {
              const knopf = (e.target as HTMLElement).closest<HTMLElement>(
                "[data-preset]"
              )
              setMenuFuer(knopf?.dataset.preset ?? null)
              setMenuLoeschen(false)
            }}
            className="relative flex flex-wrap items-center gap-0.5 rounded-lg border border-white/10 bg-black/30 p-1"
          >
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute rounded-md bg-primary/25 ring-1 ring-primary/70 transition-[left,width,top,height,opacity] duration-300 ease-out",
                marke ? "opacity-100" : "opacity-0"
              )}
              style={marke ?? undefined}
            />
            {liste.map(chip)}
            <button
              type="button"
              role="radio"
              aria-checked={gewaehlt === "custom"}
              data-preset="custom"
              disabled={disabled || (gewaehlt !== "custom" && !custom)}
              title="Custom: die zuletzt von Hand gemachte Einstellung – sie wird immer gemerkt. Rechtsklick: als Preset speichern"
              onClick={() => custom && onWahl(lichtSetupKurz(custom), "custom")}
              className={cn(
                KNOPF,
                gewaehlt === "custom"
                  ? "font-semibold text-foreground"
                  : "text-q-text-secondary hover:text-foreground"
              )}
            >
              Custom
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={gewaehlt === "x"}
              data-preset="x"
              disabled={disabled}
              title="Kein Preset – alle Lampen zurück auf das klassische Porträt-Licht (Loop)"
              aria-label="Kein Preset"
              onClick={() => onWahl(undefined, "x")}
              className={cn(
                "relative flex items-center rounded-md px-2 py-2 transition-colors disabled:opacity-50",
                gewaehlt === "x"
                  ? "text-foreground"
                  : "text-q-text-secondary hover:text-foreground"
              )}
            >
              <X className="size-4" />
            </button>
          </ContextMenu.Trigger>
          <ContextMenu.Portal>
            <ContextMenu.Positioner className="isolate z-q-dropdown outline-none">
              <ContextMenu.Popup className="q-dropdown-content min-w-52">
                {imMenu ? (
                  <>
                    <ContextMenu.Item
                      className="q-menu-item"
                      onClick={() =>
                        setUmbenennt({ wahl: imMenu.wahl, text: imMenu.name })
                      }
                    >
                      <Pencil className="size-4" />
                      Umbenennen
                    </ContextMenu.Item>
                    <ContextMenu.Item
                      className="q-menu-item"
                      disabled={gewaehlt === "x" || gleich(setup, imMenu.setup)}
                      onClick={() => {
                        presetAendern(imMenu.wahl, {
                          setup: lichtSetupKurz(setup) ?? {},
                        })
                        onBasis(imMenu.wahl)
                      }}
                    >
                      <Save className="size-4" />
                      Mit jetzigen Lampen überschreiben
                    </ContextMenu.Item>
                    {imMenu.fest ? (
                      <ContextMenu.Item
                        className="q-menu-item"
                        disabled={!imMenu.geaendert}
                        onClick={() => zuruecksetzen(imMenu, true)}
                      >
                        <RotateCcw className="size-4 text-red-400" />
                        Zurücksetzen
                      </ContextMenu.Item>
                    ) : (
                      <ContextMenu.Item
                        className="q-menu-item-danger q-menu-item"
                        closeOnClick={menuLoeschen}
                        onClick={() => {
                          if (!menuLoeschen) {
                            setMenuLoeschen(true)
                            return
                          }
                          presetAendern(imMenu.wahl, undefined)
                          if (basis === imMenu.wahl) onBasis(null)
                        }}
                      >
                        <Trash2 className="size-4" />
                        {menuLoeschen ? "Wirklich löschen?" : "Löschen"}
                      </ContextMenu.Item>
                    )}
                  </>
                ) : menuFuer === "custom" ? (
                  <ContextMenu.Item
                    className="q-menu-item"
                    disabled={!custom}
                    onClick={() => {
                      if (!custom) return
                      const { presets, aendern } = useLichtPresets.getState()
                      const neu = {
                        id: crypto.randomUUID(),
                        name: naechsterName(presets),
                        setup: lichtSetupKurz(custom) ?? {},
                      }
                      aendern({ presets: [...presets, neu] })
                      if (gewaehlt === "custom") onBasis(`c:${neu.id}`)
                    }}
                  >
                    <Save className="size-4" />
                    Als Preset speichern
                  </ContextMenu.Item>
                ) : (
                  <ContextMenu.Item className="q-menu-item" disabled>
                    Rechtsklick auf ein Preset
                  </ContextMenu.Item>
                )}
              </ContextMenu.Popup>
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
        </ContextMenu.Root>

        {/* hanging on the bar: the name, save / update / rename, and the bin or the arrow */}
        <span aria-hidden className="h-px w-3 bg-white/20" />
        <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 py-1 pr-1 pl-3">
          <NamensFeld
            wert={text}
            welle={fuer}
            disabled={disabled || gewaehlt === "x"}
            label="Name des Presets"
            className="w-36"
            onWert={(t) => setEingabe({ fuer, text: t })}
            onEnter={() => aktion && ausfuehren()}
          />
          {/* while „Wirklich löschen?“ shows, a click anywhere here – bin, button or between – deletes */}
          <div
            ref={bestaetigen}
            className="flex items-center gap-1"
            onClickCapture={
              loeschen
                ? (e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    wirklichLoeschen()
                  }
                : undefined
            }
          >
            <button
              type="button"
              disabled={disabled || (!loeschen && !aktion)}
              onClick={ausfuehren}
              className={cn(
                "flex w-44 items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] transition-all duration-300",
                loeschen
                  ? "border-red-400/80 bg-red-500/20 font-semibold text-red-100 shadow-[0_0_12px_rgba(239,68,68,0.45)]"
                  : "border-white/10 bg-black/30 text-foreground hover:border-primary/60 disabled:opacity-40"
              )}
            >
              {loeschen ? (
                <Trash2 className="size-4" />
              ) : aktion ? (
                <Save className="size-4" />
              ) : (
                <Check className="size-4 text-primary" />
              )}
              {loeschen
                ? "Wirklich löschen?"
                : aktion === "aktualisieren"
                  ? "Preset aktualisieren"
                  : aktion === "umbenennen"
                    ? "Preset umbenennen"
                    : aktion === "speichern" || gewaehlt === "x"
                      ? "Preset speichern"
                      : "Gespeichert"}
            </button>
            {/* always the same room: the bin (own preset) or the red arrow (built-in preset) */}
            <span className="flex size-9 items-center justify-center">
              {eigenes ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setLoeschen(true)}
                  title={`Das Preset „${eigenes.name}“ löschen`}
                  aria-label={`Preset ${eigenes.name} löschen`}
                  className={cn(
                    "flex size-8 items-center justify-center rounded-md text-red-500 transition-all duration-300 hover:text-red-400 disabled:opacity-40",
                    loeschen
                      ? "drop-shadow-[0_0_10px_rgba(239,68,68,1)]"
                      : "drop-shadow-[0_0_6px_rgba(239,68,68,0.85)] hover:drop-shadow-[0_0_10px_rgba(239,68,68,1)]"
                  )}
                >
                  <Trash2 className="size-5" />
                </button>
              ) : festes && zurueck ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => zuruecksetzen(festes, zurueck === "preset")}
                  title={
                    zurueck === "lampen"
                      ? `Alle Lampen zurück auf „${festes.name}“`
                      : `„${festes.name}“ zurück, wie es mitgeliefert wurde`
                  }
                  aria-label={`${festes.name} zurücksetzen`}
                  className="flex size-8 items-center justify-center rounded-md text-red-500 drop-shadow-[0_0_6px_rgba(239,68,68,0.7)] transition-all hover:text-red-400 hover:drop-shadow-[0_0_10px_rgba(239,68,68,1)] disabled:opacity-40"
                >
                  <RotateCcw className="size-5" />
                </button>
              ) : null}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

type Ansicht = "oben" | "seite"

/** how many changes Strg+Z can take back */
const RUECK_SCHRITTE = 10
type Regler = keyof LichtWerte

const REGLER: { key: Regler; label: string; ansicht: Ansicht }[] = [
  { key: "winkel", label: "Drehung", ansicht: "oben" },
  { key: "abstand", label: "Abstand", ansicht: "oben" },
  { key: "hoehe", label: "Höhe", ansicht: "seite" },
  { key: "weich", label: "Weichheit", ansicht: "oben" },
  { key: "hell", label: "Helligkeit", ansicht: "oben" },
]

const komma = (n: number, stellen = 1) =>
  n.toFixed(stellen).replace(".", ",").replace(/,0+$/, "")

function blenden(n: number, kurz = false) {
  if (Math.abs(n) < 0.05) return "Standard"
  const zahl = `${n > 0 ? "+" : "−"}${komma(Math.abs(n), 2)}`
  if (kurz) return `${zahl} Bl.`
  return `${zahl} ${Math.abs(Math.abs(n) - 1) < 0.01 ? "Blende" : "Blenden"}`
}

/** short, so it fits a tile a quarter of the block wide */
function wertText(key: Regler, v: number): string {
  switch (key) {
    case "winkel":
      if (Math.abs(v) < 1) return "von vorne"
      if (Math.abs(v) > 179) return "von hinten"
      return `${Math.abs(Math.round(v))}° ${v > 0 ? "rechts" : "links"}`
    case "abstand":
      return `${komma(v)} m`
    case "hoehe":
      if (Math.abs(v) < 1) return "Augenhöhe"
      return `${Math.abs(Math.round(v))}° ${v > 0 ? "hoch" : "tief"}`
    case "weich":
      return v < 0.2
        ? "hart"
        : v < 0.45
          ? "eher hart"
          : v <= 0.55
            ? "Standard"
            : v < 0.8
              ? "weich"
              : "sehr weich"
    case "hell":
      return blenden(v, true)
  }
}

const REGLER_INFO: Record<Regler, string> = {
  winkel:
    "Drehung: die Lampe im Kreis um die Figur – von vorne über die Seite bis nach hinten. Rechts und links wie im Bild gesehen.",
  abstand:
    "Abstand: wie weit die Lampe von den Augen weg steht (bei einer 1,70 m großen Figur). Weiter weg wird das Licht auf dem Gesicht dunkler – doppelter Abstand, ein Viertel Licht.",
  hoehe:
    "Höhe: wie viel Grad die Lampe über (hoch) oder unter (tief) den Augen steht. Der Plan zeigt dafür die Seitenansicht.",
  weich:
    "Weichheit: die Größe der Softbox. Groß = weiche Schatten mit sanftem Übergang, klein = harte, scharfe Schatten.",
  hell: "Helligkeit in Blenden: +1 ist doppelt so hell, −1 halb so hell.",
}

/* ---------------------------------------------------------------- plan */

// the plan's own units; a tile shows a part of it around the figure, zoomed to its lamp
const B = 360
const H = 260
const MITTE = { x: B / 2, y: 140 }
const K = 25 // units per metre
/** a tile is about 150 px wide for the 360 units of the plan: dots, lines and letters are drawn
    this many units big per screen pixel, so they keep their size however far the tile zooms in */
const PX = B / 150

function punkt(w: LichtWerte, ansicht: Ansicht) {
  const a = (w.winkel * Math.PI) / 180
  const h = (w.hoehe * Math.PI) / 180
  if (ansicht === "oben") {
    const flach = w.abstand * Math.cos(h) * K
    return {
      x: MITTE.x + Math.sin(a) * flach,
      y: MITTE.y + Math.cos(a) * flach,
    }
  }
  // from the side: the camera on the right, the wall on the left
  return {
    x: MITTE.x + Math.cos(a) * Math.cos(h) * w.abstand * K,
    y: MITTE.y - Math.sin(h) * w.abstand * K,
  }
}

/** The lamp's dot: pulled by hand it moves the lamp (from above: Drehung and Abstand, from the
    side: Höhe). A larger see-through ring around it makes it easy to grab. */
function LichtPunkt({
  rolle,
  werte,
  ansicht,
  zoom,
  ziehbar,
  zieht,
  onGreifen,
}: {
  rolle: LichtRolle
  werte: LichtWerte
  ansicht: Ansicht
  zoom: number
  ziehbar: boolean
  zieht: boolean
  onGreifen: (e: ReactPointerEvent<SVGGElement>) => void
}) {
  const { x, y } = punkt(werte, ansicht)
  // dots, lines and letters keep their size on screen however far the tile zooms in
  const s = PX / zoom
  // softer = bigger and blurrier, brighter = brighter
  const r = (5 + werte.weich * 11) * s
  const kern = Math.max(0.05, (1 - werte.weich) * 0.8)
  const hell = 0.3 + 0.7 * ((werte.hell + 2) / 4)
  const id = `licht-glanz-${rolle}-${ansicht}`
  const ziel =
    rolle === "hintergrund"
      ? ansicht === "oben"
        ? { x: MITTE.x + (x - MITTE.x) * 1.5, y: MITTE.y - 2.4 * K }
        : { x: MITTE.x - 2.4 * K, y: MITTE.y + 0.1 * K }
      : MITTE
  return (
    <g>
      <defs>
        <radialGradient id={id}>
          <stop offset="0%" stopColor={FARBE[rolle]} stopOpacity={hell} />
          <stop
            offset={`${Math.round(kern * 100)}%`}
            stopColor={FARBE[rolle]}
            stopOpacity={hell}
          />
          <stop offset="100%" stopColor={FARBE[rolle]} stopOpacity={0} />
        </radialGradient>
      </defs>
      <line
        x1={x}
        y1={y}
        x2={ziel.x}
        y2={ziel.y}
        stroke={FARBE[rolle]}
        strokeOpacity={0.4}
        strokeWidth={s}
        strokeDasharray={`${3 * s} ${3 * s}`}
        className="pointer-events-none"
      />
      <circle
        cx={x}
        cy={y}
        r={r}
        fill={`url(#${id})`}
        className="pointer-events-none"
      />
      {/* the handle: a ring that shows on hover and while pulling */}
      <g
        onPointerDown={ziehbar ? onGreifen : undefined}
        className={cn(
          "group/punkt",
          ziehbar && (zieht ? "cursor-grabbing" : "cursor-grab")
        )}
      >
        <title>
          {ziehbar
            ? `${LICHT_NAME[rolle]} – mit der Maus verschieben`
            : LICHT_NAME[rolle]}
        </title>
        <circle
          cx={x}
          cy={y}
          r={Math.max(r, 9 * s) + 6 * s}
          fill="transparent"
        />
        {ziehbar ? (
          <circle
            cx={x}
            cy={y}
            r={Math.max(r * 0.75, 7 * s)}
            fill="none"
            stroke="#ffffff"
            strokeWidth={1.2 * s}
            className={cn(
              "transition-opacity",
              zieht ? "opacity-90" : "opacity-0 group-hover/punkt:opacity-60"
            )}
          />
        ) : null}
      </g>
    </g>
  )
}

const rund = (v: number, schritt: number) => Math.round(v / schritt) * schritt
const begrenzt = (key: keyof LichtWerte, v: number) => {
  const b = LICHT_BEREICH[key]
  return Math.min(b.max, Math.max(b.min, rund(v, b.step)))
}

/** The plan of one tile: its lamp bright, the others of its stage faint. All tiles share one
    zoom (the farthest of the four lamps fits), so they look alike side by side. */
function LichtPlan({
  rolle,
  setup,
  ansicht,
  disabled,
  onZiehen,
}: {
  rolle: LichtRolle
  setup: LichtSetup | undefined
  ansicht: Ansicht
  disabled: boolean
  /** the lamp pulled by hand – only the tile's own lamp */
  onZiehen: (werte: Partial<LichtWerte>) => void
}) {
  const svg = useRef<SVGSVGElement>(null)
  // while pulling, the plan keeps its zoom – it would follow the lamp and run away from the mouse
  const [halt, setHalt] = useState<number | null>(null)
  const werte = lichtWerte(setup, rolle)
  const noetig =
    Math.max(
      ...LICHT_ROLLEN.map((r) => {
        const p = punkt(lichtWerte(setup, r), ansicht)
        return Math.max(Math.abs(p.x - MITTE.x), Math.abs(p.y - MITTE.y) * 1.25)
      })
    ) + 26
  const zoom = halt ?? Math.min(2.6, Math.max(0.75, 120 / noetig))

  /** where the mouse is, in the plan's units → the lamp's values */
  function ziehen(e: ReactPointerEvent) {
    const m = svg.current?.getScreenCTM()
    if (!m) return
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    if (ansicht === "oben") {
      const dx = p.x - MITTE.x
      const dy = p.y - MITTE.y
      const flach = Math.hypot(dx, dy) / K
      const steil = Math.max(0.2, Math.cos((werte.hoehe * Math.PI) / 180))
      onZiehen({
        winkel: begrenzt("winkel", (Math.atan2(dx, dy) * 180) / Math.PI),
        abstand: begrenzt("abstand", flach / steil),
      })
    } else {
      // from the side only the height: the angle over the eyes, seen from where the lamp stands
      const vorne = Math.cos((werte.winkel * Math.PI) / 180)
      const quer =
        Math.abs(vorne) < 0.2
          ? Math.abs(p.x - MITTE.x)
          : (p.x - MITTE.x) * Math.sign(vorne)
      onZiehen({
        hoehe: begrenzt(
          "hoehe",
          (Math.atan2(MITTE.y - p.y, Math.max(2, quer)) * 180) / Math.PI
        ),
      })
    }
  }
  const w = B / zoom
  const h = (B * 0.8) / zoom
  const box = `${MITTE.x - w / 2} ${MITTE.y - h / 2} ${w} ${h}`
  const s = PX / zoom
  const wandOben = MITTE.y - 2.4 * K
  const wandSeite = MITTE.x - 2.4 * K
  const augen = MITTE.y
  const boden = augen + 1.58 * K
  return (
    <svg
      ref={svg}
      viewBox={box}
      onPointerMove={(e) => {
        if (halt !== null) ziehen(e)
      }}
      onPointerUp={() => setHalt(null)}
      onPointerCancel={() => setHalt(null)}
      className="block aspect-[5/4] w-full touch-none select-none"
      role="img"
      aria-label={`${LICHT_NAME[rolle]} ${ansicht === "oben" ? "von oben" : "von der Seite"}`}
    >
      {ansicht === "oben" ? (
        <>
          <rect
            x={-B}
            y={-H}
            width={3 * B}
            height={wandOben + H}
            fill="#ffffff"
            opacity={0.03}
          />
          <line
            x1={-B}
            x2={2 * B}
            y1={wandOben}
            y2={wandOben}
            stroke="#71717a"
            strokeWidth={3 * s}
          />
          {[1, 2, 3].map((m) => (
            <circle
              key={m}
              cx={MITTE.x}
              cy={MITTE.y}
              r={m * K}
              fill="none"
              stroke="#ffffff"
              strokeOpacity={0.07}
              strokeWidth={s}
            />
          ))}
          {/* the camera in front */}
          <g
            transform={`translate(${MITTE.x} ${MITTE.y + 3.2 * K}) scale(${s})`}
          >
            <rect x={-9} y={-5} width={18} height={10} rx={2} fill="#3f3f46" />
            <circle cx={0} cy={-5} r={3.5} fill="#52525b" />
          </g>
          {/* the figure from above: shoulders, head, nose towards the camera */}
          <g transform={`translate(${MITTE.x} ${MITTE.y}) scale(${s * 1.3})`}>
            <ellipse rx={15} ry={5.5} fill="#52525b" />
            <circle r={6.5} fill="#a1a1aa" />
            <path d="M -2.5 5.5 L 0 9.5 L 2.5 5.5 Z" fill="#a1a1aa" />
          </g>
        </>
      ) : (
        <>
          <rect
            x={-B}
            y={-H}
            width={wandSeite + B}
            height={boden + H}
            fill="#ffffff"
            opacity={0.03}
          />
          <line
            x1={wandSeite}
            x2={wandSeite}
            y1={-H}
            y2={boden}
            stroke="#71717a"
            strokeWidth={3 * s}
          />
          <line
            x1={-B}
            x2={2 * B}
            y1={boden}
            y2={boden}
            stroke="#3f3f46"
            strokeWidth={s}
          />
          <line
            x1={-B}
            x2={2 * B}
            y1={augen}
            y2={augen}
            stroke="#ffffff"
            strokeOpacity={0.1}
            strokeWidth={s}
            strokeDasharray={`${4 * s} ${4 * s}`}
          />
          {/* the camera on the right, at eye level */}
          <g transform={`translate(${MITTE.x + 3.2 * K} ${augen}) scale(${s})`}>
            <rect x={-9} y={-5} width={18} height={10} rx={2} fill="#3f3f46" />
            <circle cx={-9} cy={0} r={3.5} fill="#52525b" />
          </g>
          {/* the figure from the side, looking right: the body down to the floor, the head big
              enough to see in a small tile */}
          <rect
            x={MITTE.x - 5 * s}
            y={augen + 8 * s}
            width={10 * s}
            height={Math.max(0, boden - augen - 8 * s)}
            rx={4 * s}
            fill="#52525b"
          />
          <g transform={`translate(${MITTE.x} ${augen}) scale(${s})`}>
            <circle r={7} fill="#a1a1aa" />
            <path d="M 6 -2 L 10 2 L 6 3.5 Z" fill="#a1a1aa" />
          </g>
        </>
      )}
      {/* the other lamps that are on in this tile's stage, faint – stage 1 has the key light
          alone, stage 4 all four */}
      {LICHT_ROLLEN.filter(
        (r) => r !== rolle && LICHT_AB_STUFE[r] <= LICHT_AB_STUFE[rolle]
      ).map((r) => {
        const q = punkt(lichtWerte(setup, r), ansicht)
        return (
          <circle
            key={r}
            cx={q.x}
            cy={q.y}
            r={3.5 * s}
            fill={FARBE[r]}
            opacity={0.3}
          >
            <title>{LICHT_NAME[r]}</title>
          </circle>
        )
      })}
      <LichtPunkt
        rolle={rolle}
        werte={werte}
        ansicht={ansicht}
        zoom={zoom}
        ziehbar={!disabled}
        zieht={halt !== null}
        onGreifen={(e) => {
          if (e.button !== 0) return
          // the canvas would move the block otherwise
          e.stopPropagation()
          e.preventDefault()
          svg.current?.setPointerCapture(e.pointerId)
          setHalt(zoom)
        }}
      />
    </svg>
  )
}

/* ---------------------------------------------------------------- tiles */

function LichtKachel({
  rolle,
  setup,
  name,
  disabled,
  onWert,
  onZiehen,
  onReset,
  onName,
  live,
  liveAn,
  onAktiv,
}: {
  rolle: LichtRolle
  setup: LichtSetup | undefined
  /** the name given by hand (none: Führung, Aufheller …) */
  name?: string
  disabled: boolean
  onWert: (key: Regler, wert: number) => void
  onZiehen: (werte: Partial<LichtWerte>) => void
  onReset: () => void
  onName: (name: string) => void
  /** Live-Blender: what the window between the header and the plan shows */
  live: LiveKachel
  /** Live-Blender switched on: the window is open */
  liveAn: boolean
  /** the tile is being worked in: Live-Blender renders its stage */
  onAktiv: () => void
}) {
  const [ansicht, setAnsicht] = useState<Ansicht>("oben")
  const [umbenennen, setUmbenennen] = useState<string | null>(null)
  const werte = lichtWerte(setup, rolle)
  const geaendert = lichtGeaendert(setup, rolle)
  const amGesicht = blendenAmGesicht(rolle, werte)
  const titel = name || KURZ[rolle]
  const fertig = () => {
    if (umbenennen === null) return
    onName(umbenennen.trim())
    setUmbenennen(null)
  }
  return (
    <section
      aria-label={LICHT_NAME[rolle]}
      className="flex min-w-0 flex-col gap-2 rounded-md border border-white/10 bg-black/20 p-1.5"
      style={{ "--farbe": FARBE[rolle] } as CSSProperties}
      onPointerDownCapture={onAktiv}
      onFocusCapture={onAktiv}
    >
      {/* the header in the lamp's own colour, like a tab – the name in the middle, over the plan;
          on hover a pencil on the left renames it, on the right the reset button */}
      <header
        className="group/kopf relative -mx-1.5 -mt-1.5 flex min-h-11 items-center justify-center rounded-t-[5px] px-10 py-2"
        style={{ background: KOPF[rolle] }}
        title={umbenennen === null ? ERKLAERUNG[rolle] : undefined}
      >
        {umbenennen === null ? (
          <>
            <button
              type="button"
              disabled={disabled}
              onClick={() => setUmbenennen(titel)}
              title="Umbenennen"
              aria-label={`${LICHT_NAME[rolle]} umbenennen`}
              className="absolute left-1.5 flex size-7 items-center justify-center rounded-md text-white opacity-0 transition-opacity group-hover/kopf:opacity-90 hover:bg-black/20 focus-visible:opacity-90 disabled:hidden"
            >
              <Pencil className="size-4" />
            </button>
            <span className="truncate text-[17px] font-extrabold text-white drop-shadow-sm">
              {titel}
            </span>
          </>
        ) : (
          <NamensFeld
            wert={umbenennen}
            welle={rolle}
            autoFocus
            hell
            placeholder={KURZ[rolle]}
            label={`Neuer Name für ${LICHT_NAME[rolle]}`}
            className="w-full"
            inputClassName="text-center text-[17px] font-extrabold"
            onWert={(t) => setUmbenennen(t.slice(0, 24))}
            onEnter={fertig}
            onEscape={() => setUmbenennen(null)}
            onBlur={fertig}
          />
        )}
        {/* grey while the lamp stands on standard; once it is moved it glows red */}
        <button
          type="button"
          disabled={disabled || !geaendert}
          onClick={onReset}
          title={
            geaendert
              ? `${titel} auf Standard zurücksetzen`
              : "Steht auf Standard"
          }
          aria-label={`${LICHT_NAME[rolle]} zurücksetzen`}
          className={cn(
            "absolute right-1.5 flex size-7 shrink-0 items-center justify-center rounded-md transition-all duration-1000",
            geaendert
              ? "bg-red-500 text-white shadow-[0_0_12px_2px_rgba(239,68,68,0.75)] hover:bg-red-400"
              : "bg-black/15 text-white/45"
          )}
        >
          <RotateCcw className="size-4" />
        </button>
      </header>
      <div className="flex flex-col">
        {/* Live-Blender: slides out over the plan when switched on, back in when off */}
        <div
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-500 ease-out motion-reduce:transition-none",
            liveAn ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
          )}
          aria-hidden={!liveAn}
        >
          <div className="min-h-0 overflow-hidden">
            <LiveFenster rolle={rolle} live={live} />
          </div>
        </div>
        <div className="overflow-hidden rounded bg-black/40">
          <LichtPlan
            rolle={rolle}
            setup={setup}
            ansicht={ansicht}
            disabled={disabled}
            onZiehen={onZiehen}
          />
        </div>
      </div>
      {REGLER.map(({ key, label, ansicht: zeigt }) => {
        const bereich = LICHT_BEREICH[key]
        const anders = Math.abs(werte[key] - LICHT_STANDARD[rolle][key]) > 1e-6
        return (
          <div
            key={key}
            className="flex flex-col gap-0.5"
            title={REGLER_INFO[key]}
            onPointerDownCapture={() => setAnsicht(zeigt)}
            onFocusCapture={() => setAnsicht(zeigt)}
          >
            {/* bigger (Hendrik 20.11.2026) without moving the sliders: the line keeps its 13.75 px, the
                taller text grows upward into the free room over it */}
            <span className="flex h-[13.75px] items-end justify-between gap-1 text-[14px] leading-tight text-[var(--farbe)]">
              <span className="truncate opacity-80">{label}</span>
              <span
                className={cn(
                  "shrink-0",
                  anders ? "font-semibold" : "opacity-60"
                )}
              >
                {wertText(key, werte[key])}
              </span>
            </span>
            <Slider
              aria-label={`${LICHT_NAME[rolle]}: ${label}`}
              min={bereich.min}
              max={bereich.max}
              step={bereich.step}
              disabled={disabled}
              value={[werte[key]]}
              onValueChange={(next) => {
                setAnsicht(zeigt)
                onWert(key, Array.isArray(next) ? next[0] : next)
              }}
              className="cursor-pointer [&_[data-slot=slider-range]]:bg-[var(--farbe)]/70 [&_[data-slot=slider-thumb]]:border-[var(--farbe)] [&_[data-slot=slider-track]]:bg-white/10 [&>div]:py-2"
            />
          </div>
        )
      })}
      <span
        className="truncate text-[10px] leading-tight text-q-text-tertiary"
        title="Helligkeit und Abstand zusammen: doppelter Abstand gibt nur ein Viertel Licht (−2 Blenden)."
      >
        {rolle === "hintergrund" ? "Wand" : "Gesicht"}:{" "}
        <span className={Math.abs(amGesicht) >= 0.05 ? "text-foreground" : ""}>
          {blenden(amGesicht)}
        </span>
      </span>
    </section>
  )
}

/* ---------------------------------------------------------------- live */

/** The quality slider beside the Live-Blender switch: the picture's size (5 : 4 like the plan), at the
    top Cycles („Fein“). Measured 19.11.2026 (protokoll.txt in output/studio/blendermodell): EEVEE needs
    about as long for 384×480 as for 1408×1408 – some 10 s a picture for the DAZ figure, 0.4 s for the
    Professorin. The time goes into the figure, not the pixels: 640 px (the green dot) is sharp and no
    slower. Only „Fein“ (Cycles) costs clearly more. */
const LIVE_QUALITAET = [
  { kurz: "320 px", groesse: [320, 256], qualitaet: "schnell", samples: 10 },
  { kurz: "480 px", groesse: [480, 384], qualitaet: "schnell", samples: 12 },
  { kurz: "640 px", groesse: [640, 512], qualitaet: "schnell", samples: 16 },
  { kurz: "960 px", groesse: [960, 768], qualitaet: "schnell", samples: 24 },
  { kurz: "Fein", groesse: [960, 768], qualitaet: "fein", samples: 48 },
] as const
const LIVE_EMPFOHLEN = 2
/** one Blender per picture (an older bridge): wait a moment longer, a start costs half a minute */
const LIVE_WARTEN = 900
/** the open session: a picture costs little – order soon after a change */
const LIVE_WARTEN_SITZUNG = 250

/** How the figure looks in the live window – changed on the window itself (Hendrik 19.11.2026). */
type LiveAnsicht = "textur" | "clay" | "mesh" | "flach"
const LIVE_ANSICHTEN: { wert: LiveAnsicht; label: string; info: string }[] = [
  {
    wert: "textur",
    label: "Textur",
    info: "Wie sie ist: Haut, Haare, Kleidung – im Licht der Lampen",
  },
  {
    wert: "clay",
    label: "Clay",
    info: "Grau wie Ton – das Licht der Lampen ist am besten zu sehen",
  },
  { wert: "mesh", label: "Mesh", info: "Nur das Drahtgitter der Figur" },
  // „Ohne Licht“ (flach) is left out of the choice (Hendrik 26.11.2026); a stored „flach“ falls back
  // to Textur
]

/** The little ball in front of each view (Hendrik 26.11.2026): how the figure looks in that view. */
function AnsichtKugel({ wert }: { wert: LiveAnsicht }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-block size-4 shrink-0 overflow-hidden rounded-full ring-1 ring-white/30",
        wert === "textur" &&
          "bg-[radial-gradient(circle_at_35%_35%,#f6d2b8,#c98a62_55%,#5a3423)]",
        wert === "clay" &&
          "bg-[radial-gradient(circle_at_35%_35%,#f0f0f0,#9a9a9a_55%,#3a3a3a)]",
        wert === "mesh" &&
          "bg-black/60 bg-[repeating-linear-gradient(0deg,transparent_0_3px,rgba(255,255,255,.55)_3px_4px),repeating-linear-gradient(90deg,transparent_0_3px,rgba(255,255,255,.55)_3px_4px)]"
      )}
    />
  )
}

export function QualitaetsRegler({
  wert,
  onWert,
  stand,
}: {
  wert: number
  onWert: (wert: number) => void
  /** the open Blender: „Qual.“ glows green when ready, pulses orange while starting (Hendrik
      19.11.2026: the word glows instead of a dot beside it) */
  stand?: "startet" | "bereit" | null
}) {
  const n = LIVE_QUALITAET.length
  // the slider's thumb (12 px) stays inside the track: its middle runs from 6 px to the width − 6 px
  const lage = (i: number) => `calc(6px + (100% - 12px) * ${i / (n - 1)})`
  return (
    <div
      className="flex items-center gap-2"
      title="Qualität der Live-Ansicht: links klein, rechts groß, ganz rechts „Fein“ (Cycles, langsamer). Der grüne Bereich in der Leiste: scharf und genauso schnell – die Zeit steckt in der Figur, nicht in den Pixeln. „Qual.“ leuchtet grün, wenn Blender offen und bereit ist."
    >
      <span
        aria-label={
          stand === "bereit"
            ? "Qualität – Blender bereit"
            : stand === "startet"
              ? "Qualität – Blender startet"
              : undefined
        }
        className={cn(
          "text-[12px] font-bold transition-[color,text-shadow] duration-300",
          stand === "bereit"
            ? "text-emerald-300 [text-shadow:0_0_8px_rgba(52,211,153,0.9)]"
            : stand === "startet"
              ? "animate-pulse text-[#f0a050]"
              : "text-q-text-secondary"
        )}
      >
        Qual.
      </span>
      <div className="relative w-40">
        <Slider
          aria-label="Qualität der Live-Ansicht"
          min={0}
          max={n - 1}
          step={1}
          value={[wert]}
          onValueChange={(next) => onWert(Array.isArray(next) ? next[0] : next)}
          className="cursor-pointer [&_[data-slot=slider-range]]:bg-[#e87d0d] [&_[data-slot=slider-thumb]]:z-10 [&_[data-slot=slider-thumb]]:border-[#e87d0d] [&_[data-slot=slider-track]]:bg-white/15 [&>div]:py-3"
        />
        {/* the recommended range lies in the track itself: a green glowing piece around its stop */}
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 z-[5] h-1.5 -translate-y-1/2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
          style={{
            left: lage(LIVE_EMPFOHLEN - 0.4),
            width: `calc((100% - 12px) * ${0.8 / (n - 1)})`,
          }}
        />
      </div>
      <span
        className={cn(
          "w-12 text-[12px] font-bold tabular-nums transition-colors",
          wert === LIVE_EMPFOHLEN ? "text-emerald-300" : "text-foreground"
        )}
      >
        {LIVE_QUALITAET[wert].kurz}
      </span>
    </div>
  )
}

type LiveLauf = {
  /** the request this is about */
  fuer: string
  laeuft: boolean
  text?: string
  fehler?: string
  /** Blender's samples of the picture being rendered („7 von 16“) */
  fortschritt?: LiveFortschritt
}

/** Blender's samples (live_fortschritt in blender/modell_aufnahmen.py, Hendrik 21.11.2026): x of y,
    `je` the seconds one sample took in the last picture with the same settings (EEVEE reports only
    the 1st, every 25th and the last sample – in between the circle counts on with it), `seit` when
    x came in here. */
type LiveFortschritt = { x: number; y: number; je?: number; seit: number }

/** What one tile's live window shows. */
type LiveKachel = {
  /** a Blender-Modell is linked to the Lichtstufen */
  modell: boolean
  bild?: string
  /** the picture shows the lamps as they stand now */
  aktuell: boolean
  /** the tile being worked in – only its stage is rendered */
  aktiv: boolean
  /** its lamps one by one: a new brightness is mixed at once while Blender renders */
  mix?: { teile: LiveTeile; hell: Record<string, number> }
  laeuft: boolean
  text?: string
  fehler?: string
  fortschritt?: LiveFortschritt
  ansicht: LiveAnsicht
  onAnsicht: (ansicht: LiveAnsicht) => void
}

/* ------------------------------------------- brightness without waiting */

/** Each lamp of the stage rendered alone, plus everything without lamps („rest“) – Blender sends
    them after a picture whose lamps moved (live_teile in blender/modell_aufnahmen.py). Light adds
    up, so a new brightness is mixed here at once: lamp × 2^(new − old stops), then the same view
    transform as Blender (Khronos PBR Neutral). The real picture follows a moment later and looks
    the same (Hendrik 20.11.2026). */
type LiveTeile = {
  /** the request without brightness these parts belong to */
  fuer: string
  nummer: number
  /** the brightness (stops) each lamp had in its part */
  hell: Record<string, number>
  /** the parts lie this many stops darker (8 bit, nothing burns out) */
  kopf: number
  urls: Record<string, string>
}

const SRGB_ZU_LINEAR = (() => {
  const t = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    const v = i / 255
    t[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  return t
})()
const LINEAR_ZU_SRGB = (() => {
  const t = new Uint8ClampedArray(4096)
  for (let i = 0; i < 4096; i++) {
    const v = i / 4095
    t[i] = Math.round(
      255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)
    )
  }
  return t
})()

/** One part as linear light (RGB floats). The bridge allows the studio's origin (CORS). */
async function teilLaden(url: string) {
  let antwort: Response
  try {
    antwort = await fetch(url, { credentials: "include" })
  } catch {
    antwort = await fetch(url)
  }
  if (!antwort.ok) throw new Error(`Teil fehlt (${antwort.status})`)
  const bild = await createImageBitmap(await antwort.blob())
  const leinwand = new OffscreenCanvas(bild.width, bild.height)
  const ctx = leinwand.getContext("2d")
  if (!ctx) throw new Error("Kein Canvas")
  ctx.drawImage(bild, 0, 0)
  const px = ctx.getImageData(0, 0, bild.width, bild.height).data
  const daten = new Float32Array(bild.width * bild.height * 3)
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) {
    daten[j] = SRGB_ZU_LINEAR[px[i]]
    daten[j + 1] = SRGB_ZU_LINEAR[px[i + 1]]
    daten[j + 2] = SRGB_ZU_LINEAR[px[i + 2]]
  }
  return { b: bild.width, h: bild.height, daten }
}

/** Mix the parts with their factors and show them as Blender would: Khronos PBR Neutral (the formula
    of the Khronos spec – Blender's view transform), then sRGB. */
function teileMischen(
  teile: { daten: Float32Array; faktor: number }[],
  ziel: ImageData
) {
  const out = ziel.data
  const n = ziel.width * ziel.height
  for (let p = 0, j = 0, o = 0; p < n; p++, j += 3, o += 4) {
    let r = 0
    let g = 0
    let b = 0
    for (const t of teile) {
      r += t.daten[j] * t.faktor
      g += t.daten[j + 1] * t.faktor
      b += t.daten[j + 2] * t.faktor
    }
    const x = Math.min(r, g, b)
    const versatz = x < 0.08 ? x - 6.25 * x * x : 0.04
    r -= versatz
    g -= versatz
    b -= versatz
    const spitze = Math.max(r, g, b)
    if (spitze >= 0.76) {
      const d = 0.24
      const neu = 1 - (d * d) / (spitze + d - 0.76)
      const k = neu / spitze
      const grau = 1 - 1 / (0.15 * (spitze - neu) + 1)
      r = r * k * (1 - grau) + neu * grau
      g = g * k * (1 - grau) + neu * grau
      b = b * k * (1 - grau) + neu * grau
    }
    out[o] = LINEAR_ZU_SRGB[Math.max(0, Math.min(4095, Math.round(r * 4095)))]
    out[o + 1] = LINEAR_ZU_SRGB[Math.max(0, Math.min(4095, Math.round(g * 4095)))]
    out[o + 2] = LINEAR_ZU_SRGB[Math.max(0, Math.min(4095, Math.round(b * 4095)))]
    out[o + 3] = 255
  }
}

/** The mixed picture over the live window while the real one is still on its way. */
function TeileMix({
  teile,
  hell,
  sichtbar,
}: {
  teile: LiveTeile
  hell: Record<string, number>
  /** hidden it is already loaded – the first move of the brightness is instant too */
  sichtbar: boolean
}) {
  const leinwand = useRef<HTMLCanvasElement>(null)
  const [geladen, setGeladen] = useState<{
    nummer: number
    b: number
    h: number
    teile: Record<string, Float32Array>
  } | null>(null)
  useEffect(() => {
    let weg = false
    void Promise.all(
      Object.entries(teile.urls).map(
        async ([teil, url]) => [teil, await teilLaden(url)] as const
      )
    )
      .then((liste) => {
        if (weg || !liste.length) return
        const { b, h } = liste[0][1]
        if (liste.some(([, t]) => t.b !== b || t.h !== h)) return
        setGeladen({
          nummer: teile.nummer,
          b,
          h,
          teile: Object.fromEntries(liste.map(([teil, t]) => [teil, t.daten])),
        })
      })
      .catch(() => undefined)
    return () => {
      weg = true
    }
  }, [teile])
  const hellText = JSON.stringify(hell)
  useEffect(() => {
    const c = leinwand.current
    if (!c || !geladen || geladen.nummer !== teile.nummer) return
    const ctx = c.getContext("2d")
    if (!ctx) return
    const zurueck = 2 ** teile.kopf
    const liste = Object.entries(geladen.teile).map(([teil, daten]) => ({
      daten,
      faktor:
        teil === "rest"
          ? zurueck
          : zurueck *
            2 ** (Math.max(-3, Math.min(3, hell[teil] ?? 0)) - (teile.hell[teil] ?? 0)),
    }))
    const bild = ctx.createImageData(geladen.b, geladen.h)
    teileMischen(liste, bild)
    ctx.putImageData(bild, 0, 0)
    // the brightness is its text
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geladen, hellText, teile])
  if (!geladen || geladen.nummer !== teile.nummer) return null
  return (
    <canvas
      ref={leinwand}
      width={geladen.b}
      height={geladen.h}
      aria-hidden
      className={cn(
        "absolute inset-0 size-full object-cover",
        !sichtbar && "invisible"
      )}
    />
  )
}

/** Live-Blender (Hendrik 19.11.2026): Blender renders ONE light stage – that of the tile being worked
    in (at first Führung, right when it is switched on), the face looking straight at you at
    eye level. Again a moment after every change, an older job still waiting is cancelled; every stage
    keeps its last picture, so going back to a tile is instant while nothing changed. The model is the
    one linked to the Lichtstufen of this workflow. Through the bridge's queue like every render. */
function useLiveBlender({
  an,
  setup,
  aktiv,
  qualitaet,
  ansicht,
}: {
  an: boolean
  setup: LichtSetup | undefined
  aktiv: LichtRolle
  qualitaet: number
  ansicht: LiveAnsicht
}) {
  const [bilder, setBilder] = useState<
    Partial<Record<LichtRolle, { url: string; fuer: string }>>
  >({})
  const [stand, setStand] = useState<LiveLauf | null>(null)
  const [teile, setTeile] = useState<LiveTeile | null>(null)
  // the parts wanted last (a newer request makes the waiting for older ones stop)
  const teileWunsch = useRef(0)
  // the model: the Blender-Modell linked into the Lichtstufen of the open workflow
  const modell = useFashionFlows((s) => {
    const flow = s.flows[s.active]
    const stufen = flow?.blocks.find((b) => b.kind === "lichtstufen")
    const link = flow?.links.find(
      (l) => l.to === stufen?.id && l.port === "modell"
    )
    return flow?.blocks.find((b) => b.id === link?.from)?.modell
  })
  const lichter = lichtSetupKurz(setup)
  const q = LIVE_QUALITAET[qualitaet] ?? LIVE_QUALITAET[LIVE_EMPFOHLEN]
  const auftragFuer = (rolle: LichtRolle) =>
    modell?.pruefung && modell.blend
      ? {
          pfad: modell.pfad,
          blend: modell.blend,
          aufnahmen: [
            {
              winkel: 0,
              hoehe: "auge",
              abstand: "closeup",
              licht: LICHT_STUFEN[LICHT_AB_STUFE[rolle] - 1].licht,
            },
          ],
          ausblenden: modelHidden(modell),
          groesse: [...q.groesse],
          qualitaet: q.qualitaet,
          hintergrund: "grau",
          ...(ansicht !== "textur" ? { ansicht } : {}),
          ...(lichter ? { lichter } : {}),
          ...(modell.pose ? { pose: modell.pose } : {}),
          ...(modell.dazPose ? { daz_pose: modell.dazPose } : {}),
          ...(modell.mimik ? { mimik: modell.mimik } : {}),
          ...(modell.farben ? { farben: modell.farben } : {}),
        }
      : null
  const keyFuer = (rolle: LichtRolle) => {
    const a = auftragFuer(rolle)
    return a ? JSON.stringify(a) : ""
  }
  // the same request without the brightness: what the lamp parts depend on
  const ohneHell = (rolle: LichtRolle) => {
    const a = auftragFuer(rolle)
    if (!a) return ""
    // (the HDRI environment stays in: another one needs new parts – its "rest" carries the world)
    const rest = Object.entries(a.lichter ?? {}).flatMap(([r, w]) => {
      const uebrig = Object.fromEntries(
        Object.entries(w ?? {}).filter(([k]) => r === "umgebung" || k !== "hell")
      )
      return Object.keys(uebrig).length ? [[r, uebrig] as const] : []
    })
    return JSON.stringify({
      ...a,
      lichter: rest.length ? Object.fromEntries(rest) : undefined,
    })
  }
  const hellJetzt: Record<string, number> = Object.fromEntries(
    LICHT_ROLLEN.map((r) => [r, lichter?.[r]?.hell ?? 0])
  )
  const auftrag = an ? auftragFuer(aktiv) : null
  const key = auftrag ? JSON.stringify(auftrag) : ""
  const aktuell = bilder[aktiv]?.fuer === key

  // Live session (docs/live-blender-plan.md): one Blender stays open with the figure, a change only
  // sends the lamps. What makes the session: the figure and how it stands – another one ends it.
  const sitzungAuftrag =
    modell?.pruefung && modell.blend
      ? {
          pfad: modell.pfad,
          blend: modell.blend,
          ausblenden: modelHidden(modell),
          ...(modell.pose ? { pose: modell.pose } : {}),
          ...(modell.dazPose ? { daz_pose: modell.dazPose } : {}),
          ...(modell.mimik ? { mimik: modell.mimik } : {}),
          ...(modell.farben ? { farben: modell.farben } : {}),
        }
      : null
  const sitzungKey = sitzungAuftrag ? JSON.stringify(sitzungAuftrag) : ""
  const sitzung = useRef<{ id: string; fuer: string } | null>(null)
  // the bridge has no sessions yet (not restarted): one Blender per picture, as before
  const einzeln = useRef(false)
  const sitzungGing = useRef(false)
  const einzelId = useRef<string | null>(null)
  const setSitzungStand = useLiveAn((s) => s.setStand)

  const sitzungBeenden = () => {
    const alt = sitzung.current
    sitzung.current = null
    if (alt) void endLiveBlender(alt.id).catch(() => undefined)
    setSitzungStand(null)
  }

  async function einzelBild(
    a: NonNullable<ReturnType<typeof auftragFuer>>,
    istMeiner: () => boolean,
    schritt: (text: string) => void
  ): Promise<string | null> {
    if (einzelId.current)
      void cancelBlenderModel(einzelId.current).catch(() => undefined)
    const start = (await startBlenderModel(a)) as {
      id?: string
      fehler?: string
    }
    if (!start?.id)
      throw new Error(start?.fehler ?? "Blender konnte nicht starten.")
    einzelId.current = start.id
    for (;;) {
      await new Promise((r) => setTimeout(r, 1000))
      if (!istMeiner()) return null
      const st = (await loadBlenderModelStatus(start.id)) as {
        status?: string
        schritt?: string
        fehler?: string
        ergebnis?: { bilder?: { url: string }[] }
      }
      if (!istMeiner()) return null
      if (st.status === "completed") {
        einzelId.current = null
        const url = st.ergebnis?.bilder?.[0]?.url
        if (!url) throw new Error("Blender hat kein Bild geliefert.")
        return url
      }
      if (st.status === "failed" || st.status === "canceled")
        throw new Error(st.fehler ?? "Blender hat kein Bild geliefert.")
      if (st.schritt) schritt(st.schritt)
    }
  }

  /** After the picture: wait for its lamp parts (a few seconds; a newer request stops it). */
  async function teileHolen(id: string, nummer: number, fuer: string) {
    teileWunsch.current = nummer
    for (let i = 0; i < 40 && teileWunsch.current === nummer; i++) {
      await new Promise((r) => setTimeout(r, 500))
      const st = (await loadLiveBlender(id).catch(() => null)) as {
        status?: string
        teile?: {
          nummer: number
          hell?: Record<string, number>
          kopf?: number
          urls?: Record<string, string>
        }
      } | null
      if (!st || st.status === "ende" || st.status === "fehler") return
      const t = st.teile
      if (t && t.nummer >= nummer && t.urls) {
        if (teileWunsch.current !== nummer) return
        setTeile({
          fuer,
          nummer: t.nummer,
          hell: t.hell ?? {},
          kopf: t.kopf ?? 2,
          urls: t.urls,
        })
        return
      }
    }
  }

  async function sitzungBild(
    rolle: LichtRolle,
    istMeiner: () => boolean,
    schritt: (text: string) => void,
    teileFuer: string | null,
    proben: (f: { x: number; y: number; je?: number }) => void
  ): Promise<string | null> {
    for (let versuch = 0; versuch < 3; versuch++) {
      let id = sitzung.current?.fuer === sitzungKey ? sitzung.current.id : null
      if (!id) {
        sitzungBeenden()
        setSitzungStand("startet")
        const r = (await startLiveBlender(sitzungAuftrag)) as {
          id?: string
          fehler?: string
        }
        if (!r?.id) {
          setSitzungStand(null)
          // only a bridge that does not know Live sessions (not restarted) – not a bridge that is
          // just restarting („fetch failed“): that one is tried again with the next change
          if (
            !sitzungGing.current &&
            /404|not found|nicht gefunden|unbekannt/i.test(r?.fehler ?? "")
          ) {
            einzeln.current = true
            const a = auftragFuer(rolle)
            return a ? einzelBild(a, istMeiner, schritt) : null
          }
          throw new Error(r?.fehler ?? "Live-Blender konnte nicht starten.")
        }
        sitzungGing.current = true
        sitzung.current = { id: r.id, fuer: sitzungKey }
        id = r.id
      }
      const o = (await orderLiveBlender(id, {
        licht: LICHT_STUFEN[LICHT_AB_STUFE[rolle] - 1].licht,
        ansicht,
        groesse: [...q.groesse],
        samples: q.samples,
        ...(lichter ? { lichter } : {}),
        ...(teileFuer ? { teile: true } : {}),
      })) as { nummer?: number; fehler?: string }
      if (!o?.nummer) {
        // the session is over (another job came first, a pause, the bridge restarted): a new one
        sitzung.current = null
        continue
      }
      for (;;) {
        await new Promise((r) => setTimeout(r, 400))
        if (!istMeiner()) return null
        const st = (await loadLiveBlender(id)) as {
          status?: string
          schritt?: string
          bild?: { nummer: number; url: string }
          fehler?: { nummer?: number; text?: string } | string
          fortschritt?: { nummer: number; x: number; y: number; je?: number }
        }
        if (typeof st.fehler === "string") {
          sitzung.current = null
          break
        }
        if (st.status === "bereit") setSitzungStand("bereit")
        else if (st.status === "wartet" || st.status === "startet")
          setSitzungStand("startet")
        if (st.fehler && st.fehler.nummer === o.nummer)
          throw new Error(st.fehler.text ?? "Blender hat kein Bild geliefert.")
        if (st.bild && st.bild.nummer >= o.nummer) {
          if (teileFuer) void teileHolen(id, o.nummer, teileFuer)
          return st.bild.url
        }
        if (st.status === "fehler") {
          sitzung.current = null
          setSitzungStand(null)
          throw new Error(st.schritt ?? "Blender ist gescheitert.")
        }
        if (st.status === "ende") {
          sitzung.current = null
          setSitzungStand(null)
          break
        }
        // a newer order may be waiting behind this one: only the samples of this picture
        if (st.fortschritt?.nummer === o.nummer) proben(st.fortschritt)
        schritt(st.status === "bereit" ? "rendert" : (st.schritt ?? "startet"))
      }
    }
    throw new Error("Live-Blender konnte nicht starten.")
  }

  // the request being worked on now
  const lauf = useRef<{ fuer: string } | null>(null)
  useEffect(() => {
    if (!auftrag || aktuell) return
    // this request is already being rendered
    if (lauf.current?.fuer === key) return
    const rolle = aktiv
    // the lamp parts: only for the quick views with light, and only when they would be new (a change
    // of brightness alone keeps the old ones – they are mixed here)
    const fuer = ohneHell(rolle)
    const teileFuer =
      q.qualitaet === "schnell" &&
      (ansicht === "textur" || ansicht === "clay") &&
      teile?.fuer !== fuer
        ? fuer
        : null
    const warten = window.setTimeout(
      () => {
        const meiner = { fuer: key }
        lauf.current = meiner
        const istMeiner = () => lauf.current === meiner
        const schritt = (text: string) =>
          setStand((alt) => (alt?.fuer === key ? { ...alt, text } : alt))
        const proben = ({ x, y, je }: { x: number; y: number; je?: number }) =>
          setStand((alt) => {
            if (alt?.fuer !== key) return alt
            const f = alt.fortschritt
            if (f && f.x === x && f.y === y) return alt
            return { ...alt, fortschritt: { x, y, je, seit: Date.now() } }
          })
        setStand({ fuer: key, laeuft: true, text: "wartet auf Blender" })
        void (async () => {
          try {
            const url = einzeln.current
              ? await einzelBild(auftrag, istMeiner, schritt)
              : await sitzungBild(rolle, istMeiner, schritt, teileFuer, proben)
            if (!istMeiner() || !url) return
            lauf.current = null
            setBilder((b) => ({ ...b, [rolle]: { url, fuer: key } }))
            setStand(null)
          } catch (caught) {
            if (!istMeiner()) return
            lauf.current = null
            setStand({
              fuer: key,
              laeuft: false,
              fehler: caught instanceof Error ? caught.message : String(caught),
            })
          }
        })()
      },
      einzeln.current ? LIVE_WARTEN : LIVE_WARTEN_SITZUNG
    )
    return () => window.clearTimeout(warten)
    // the request is its key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, aktuell])
  // switched off or gone: the session ends (the card is free at once), a single job is cancelled
  useEffect(() => {
    if (an) return
    lauf.current = null
    sitzungBeenden()
    if (einzelId.current)
      void cancelBlenderModel(einzelId.current).catch(() => undefined)
    einzelId.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [an])
  useEffect(
    () => () => {
      lauf.current = null
      sitzungBeenden()
      if (einzelId.current)
        void cancelBlenderModel(einzelId.current).catch(() => undefined)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  const meins = stand?.fuer === key ? stand : null
  return (rolle: LichtRolle): Omit<LiveKachel, "ansicht" | "onAnsicht"> => {
    const bild = bilder[rolle]
    const istAktiv = rolle === aktiv
    return {
      modell: !!(modell?.pruefung && modell.blend),
      bild: bild?.url,
      aktuell: !!bild && bild.fuer === (istAktiv ? key : keyFuer(rolle)),
      aktiv: istAktiv,
      mix:
        istAktiv && teile && teile.fuer === ohneHell(rolle)
          ? { teile, hell: hellJetzt }
          : undefined,
      laeuft: istAktiv && !!meins?.laeuft,
      text: istAktiv ? meins?.text : undefined,
      fehler: istAktiv ? meins?.fehler : undefined,
      fortschritt: istAktiv ? meins?.fortschritt : undefined,
    }
  }
}

/** The live window of a tile: as big as the plan under it. Under the mouse the ways to look at the
    figure (Textur, Clay, Mesh). */
function LiveFenster({ rolle, live }: { rolle: LichtRolle; live: LiveKachel }) {
  // FSK 18 (Hendrik 20.11.2026): a figure without clothes for the upper body or hips – while the
  // protection is on, the live picture is blurred under the sticker (the picture fills its own box, so
  // the sticker lies over it instead of wrapping it)
  const fsk18Zu = useFsk18Zu()
  return (
    <div className="group/live relative mb-2 aspect-[5/4] overflow-hidden rounded border border-[#e87d0d]/40 bg-black/50">
      {live.bild ? (
        // eslint-disable-next-line @next/next/no-img-element -- the bridge's own render
        <img
          src={live.bild}
          alt={`Live: ${LICHT_NAME[rolle]}`}
          className={cn(
            "absolute inset-0 size-full object-cover transition-[opacity,filter] duration-300",
            !live.aktuell && "opacity-55",
            fsk18Zu && "blur-xl brightness-75 saturate-50"
          )}
        />
      ) : null}
      {live.mix && !fsk18Zu ? (
        <TeileMix
          teile={live.mix.teile}
          hell={live.mix.hell}
          sichtbar={!live.aktuell}
        />
      ) : null}
      {live.bild && fsk18Zu ? <Fsk18Sticker /> : null}
      {!live.modell ? (
        <p className="absolute inset-0 flex items-center justify-center p-3 text-center text-[11px] font-semibold text-q-text-tertiary">
          Für die Live-Ansicht ein Blender-Modell mit den Lichtstufen verbinden.
        </p>
      ) : live.fehler ? (
        <p className="absolute inset-x-0 bottom-0 bg-black/70 p-1.5 text-center text-[11px] font-semibold text-red-300">
          {live.fehler}
        </p>
      ) : !live.bild && !live.aktiv ? (
        <p className="absolute inset-0 flex items-center justify-center p-3 text-center text-[11px] font-semibold text-q-text-tertiary">
          Hier etwas einstellen – dann rendert Blender diese Stufe.
        </p>
      ) : null}
      {live.aktiv && !live.aktuell && !live.fehler && live.modell ? (
        <LiveKreis
          laeuft={live.laeuft}
          text={live.text}
          fortschritt={live.fortschritt}
        />
      ) : null}
      {/* under the mouse: how to look at the figure */}
      {/* over the whole width, big (Hendrik 19.11.2026); only under the mouse – or for the keyboard
          (a clicked button keeping the focus does not hold it open) */}
      {/* the views one under the other, the ball left, the name in white right of it (Hendrik
          26.11.2026); the chosen one gets an orange ring */}
      <div className="absolute bottom-0 left-0 flex flex-col gap-0.5 rounded-tr-lg bg-gradient-to-tr from-black/85 via-black/60 to-black/30 p-1.5 opacity-0 transition-opacity duration-200 group-hover/live:opacity-100 has-[:focus-visible]:opacity-100">
        {LIVE_ANSICHTEN.map((a) => (
          <button
            key={a.wert}
            type="button"
            title={a.info}
            aria-pressed={live.ansicht === a.wert}
            onClick={() => live.onAnsicht(a.wert)}
            className={cn(
              "flex items-center gap-2 rounded-md py-1 pr-2.5 pl-1 text-left text-[13px] font-bold whitespace-nowrap text-white transition-colors",
              live.ansicht === a.wert
                ? "bg-[#e87d0d]/25 [&>span]:ring-2 [&>span]:ring-[#e87d0d]"
                : "hover:bg-white/15"
            )}
          >
            <AnsichtKugel wert={a.wert} />
            {a.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** While Blender renders (Hendrik 21.11.2026): an orange circle in the middle of the live window
    that fills with the samples, „7 von 16“ under it. Before the first sample (waiting for the card,
    Blender opening the figure, preparing the scene) a turning arc with the step under it. „Gleich“ –
    a change waits to be rendered – a calm circle without a number. EEVEE reports few samples: in
    between the circle counts on at the speed of the last picture, never up to the end. */
function LiveKreis({
  laeuft,
  text,
  fortschritt,
}: {
  laeuft: boolean
  text?: string
  fortschritt?: LiveFortschritt
}) {
  const [jetzt, setJetzt] = useState(() => Date.now())
  const zaehlt = laeuft && !!fortschritt?.je && fortschritt.x < fortschritt.y
  useEffect(() => {
    if (!zaehlt) return
    const uhr = window.setInterval(() => setJetzt(Date.now()), 100)
    return () => window.clearInterval(uhr)
  }, [zaehlt])
  const f = laeuft ? fortschritt : undefined
  const x = f
    ? zaehlt && f.je
      ? Math.min(
          f.y - 1,
          f.x + Math.floor(Math.max(0, jetzt - f.seit) / (f.je * 1000))
        )
      : f.x
    : 0
  const R = 20
  const U = 2 * Math.PI * R
  const unten = f
    ? `${x} von ${f.y}`
    : laeuft
      ? text === "rendert" || !text
        ? "bereitet vor"
        : text
      : null
  return (
    <div
      className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-2"
      title={
        laeuft
          ? `Blender: ${f ? `Sample ${x} von ${f.y}` : (text ?? "rendert")}`
          : "Gleich rendert Blender neu"
      }
    >
      <svg
        viewBox="0 0 52 52"
        className={cn(
          "size-12 -rotate-90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]",
          laeuft && !f && "animate-spin motion-reduce:animate-none"
        )}
      >
        <circle cx="26" cy="26" r={R + 4} fill="rgba(0,0,0,0.5)" />
        <circle
          cx="26"
          cy="26"
          r={R}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="4"
        />
        {laeuft ? (
          <circle
            cx="26"
            cy="26"
            r={R}
            fill="none"
            stroke="#e87d0d"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={U}
            strokeDashoffset={f ? U * (1 - Math.min(1, x / f.y)) : U * 0.72}
            style={{ transition: "stroke-dashoffset 300ms ease-out" }}
          />
        ) : null}
      </svg>
      {unten ? (
        <span
          className={cn(
            "max-w-full truncate rounded-full bg-black/60 px-2 py-0.5 font-semibold text-[#f0a050]",
            f ? "text-[13px] tabular-nums" : "text-[11px]"
          )}
        >
          {unten}
        </span>
      ) : null}
    </div>
  )
}

/** The open Blender (starting, ready – null: none) and the tile worked in last – shared by the block's
    header (the switch) and the tiles (the windows). Not kept: a new page starts without. */
const useLiveAn = create<{
  stand: "startet" | "bereit" | null
  setStand: (stand: "startet" | "bereit" | null) => void
  aktiv: LichtRolle
  setAktiv: (aktiv: LichtRolle) => void
}>()((set) => ({
  stand: null,
  setStand: (stand) => set({ stand }),
  aktiv: "fuehrung",
  setAktiv: (aktiv) => set({ aktiv }),
}))

/** On or off: only ONE live preview in the whole studio (lib/studio/live-vorschau.ts, shared with the
    Goldener Workflow) – switching this one on switches any other off. The workflow open and its
    Beleuchtung block name it. */
function useLichterLive() {
  const flow = useFashionFlows((s) => s.active)
  const block = useFashionFlows(
    (s) => s.flows[s.active]?.blocks.find((b) => b.kind === "lichter")?.id ?? ""
  )
  const an = useLiveVorschauAn(flow, block)
  const setAn = (wert: boolean) =>
    wert
      ? useLiveVorschau.getState().einschalten(flow, block)
      : useLiveVorschau.getState().ausschalten(flow)
  // the view of last time (Textur, Clay …) – kept per workflow
  const gemerkt = useLiveVorschau((s) => s.zuletzt[flow]?.ansicht)
  const ansicht: LiveAnsicht = LIVE_ANSICHTEN.some((a) => a.wert === gemerkt)
    ? (gemerkt as LiveAnsicht)
    : "textur"
  const setAnsicht = (wert: LiveAnsicht) =>
    useLiveVorschau.getState().merke(flow, { ansicht: wert })
  return { flow, an, setAn, ansicht, setAnsicht }
}

/** The quality chosen for Live-Blender (kept with the presets), or the recommended one. */
function useLiveQualitaet() {
  const gespeichert = useLichtPresets((s) => s.liveQualitaet)
  return gespeichert !== null && gespeichert < LIVE_QUALITAET.length
    ? gespeichert
    : LIVE_EMPFOHLEN
}

/** What the bridge says about the scene copy (comfy-bruecke.py, szene_kopie_stand). */
type SzenenKopie = {
  status?: "zu" | "baut" | "offen" | "fehler"
  schritt?: string
  fehler?: string
  datei?: string
  mb?: number
}

/** „Blend“ (bottom right, Professor 20.11.2026): opens this block's scene – the figure linked to the
    Lichtstufen, the grey wall, the four lamps as set here, the camera – in Blender on this PC. The
    bridge builds it as a COPY under Ergebnisse/Blender-Szenen (on the processor, no render); what is
    moved there only changes that copy, never the figure's or the room's files. One Blender at a time. */
function BlendKnopf({ setup }: { setup: LichtSetup | undefined }) {
  const modell = useFashionFlows((s) => {
    const flow = s.flows[s.active]
    const stufen = flow?.blocks.find((b) => b.kind === "lichtstufen")
    const link = flow?.links.find(
      (l) => l.to === stufen?.id && l.port === "modell"
    )
    return flow?.blocks.find((b) => b.id === link?.from)?.modell
  })
  const name = useBlenderVorlagen(
    (s) => s.vorlagen.find((v) => v.id === modell?.vorlage)?.name
  )
  const [stand, setStand] = useState<SzenenKopie>({})
  const bereit = !!(modell?.pruefung && modell.blend)
  const laeuft = stand.status === "baut" || stand.status === "offen"

  // while the copy is built or Blender is open: ask the bridge now and then (opened, closed, failed)
  useEffect(() => {
    let weg = false
    const fragen = async () => {
      const r = (await loadSceneCopyState().catch(() => null)) as
        | (SzenenKopie & { fehler?: string })
        | null
      // an old failure is not shown again when the block opens – only one of this click
      if (!weg && r?.status && (r.status !== "fehler" || laeuft)) setStand(r)
    }
    void fragen()
    if (!laeuft) return () => void (weg = true)
    const takt = window.setInterval(
      () => void fragen(),
      stand.status === "baut" ? 1500 : 4000
    )
    return () => {
      weg = true
      window.clearInterval(takt)
    }
  }, [laeuft, stand.status])

  async function oeffnen() {
    if (!modell?.pruefung || !modell.blend || laeuft) return
    const lichter = lichtSetupKurz(setup)
    setStand({ status: "baut", schritt: "Blender baut die Szene auf" })
    const r = (await openSceneCopy({
      pfad: modell.pfad,
      blend: modell.blend,
      ausblenden: modelHidden(modell),
      ...(name ? { name } : {}),
      ...(lichter ? { lichter } : {}),
      ...(modell.pose ? { pose: modell.pose } : {}),
      ...(modell.dazPose ? { daz_pose: modell.dazPose } : {}),
      ...(modell.mimik ? { mimik: modell.mimik } : {}),
      ...(modell.farben ? { farben: modell.farben } : {}),
    }).catch((caught: unknown) => ({
      fehler: caught instanceof Error ? caught.message : String(caught),
    }))) as SzenenKopie
    setStand(
      r?.status
        ? r
        : { status: "fehler", fehler: r?.fehler ?? "Blender konnte nicht starten." }
    )
  }

  const titel = !bereit
    ? "Blend: erst an die Lichtstufen ein Blender-Modell anschließen"
    : stand.status === "baut"
      ? `${stand.schritt ?? "Blender baut die Szene auf"} …`
      : stand.status === "offen"
        ? `Blender ist offen mit der Kopie${stand.datei ? ` ${stand.datei}` : ""} – erst das Blender-Fenster schließen, dann geht eine neue`
        : stand.status === "fehler"
          ? `Das hat nicht geklappt: ${stand.fehler ?? "unbekannter Fehler"} – nochmal klicken`
          : "Blend: diese Szene (Figur, Wand, die vier Lampen wie eingestellt, Kamera) in Blender öffnen – als Kopie unter Ergebnisse/Blender-Szenen. Was du dort änderst, betrifft nur die Kopie."
  return (
    <button
      type="button"
      onClick={() => void oeffnen()}
      disabled={!bereit || laeuft}
      title={titel}
      aria-label={titel}
      className={cn(
        "flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-4 text-[14px] font-bold transition-colors",
        stand.status === "fehler"
          ? "border-red-400/70 bg-[#e87d0d]/20 text-[#f0a050] hover:bg-[#e87d0d]/35"
          : laeuft
            ? "border-[#e87d0d]/60 bg-[#e87d0d]/25 text-[#ffe3c4]"
            : "border-[#e87d0d] bg-[#e87d0d] text-white shadow-[0_0_12px_rgba(232,125,13,0.35)] hover:bg-[#f08a20]",
        !bereit && "cursor-not-allowed opacity-40"
      )}
    >
      {stand.status === "baut" ? (
        <Loader2 className="size-4 animate-spin" />
      ) : stand.status === "offen" ? (
        <span
          aria-hidden
          className="size-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
        />
      ) : null}
      Blend
    </button>
  )
}

/** Live-Blender in the Beleuchtung block's header, on the left (Hendrik 19.11.2026). */
export function LiveKopf() {
  const { an, setAn } = useLichterLive()
  const qualitaet = useLiveQualitaet()
  return (
    // the header moves the block: the switch and the slider only switch and slide
    <div
      className="relative z-10"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <LiveSchalter
        an={an}
        qualitaet={qualitaet}
        onAn={setAn}
        onQualitaet={(wert) =>
          useLichtPresets.getState().aendern({ liveQualitaet: wert })
        }
      />
    </div>
  )
}

/** Live-Blender on and off (left in the block's header), beside it the quality while it is on. */
export function LiveSchalter({
  an,
  qualitaet,
  onAn,
  onQualitaet,
  stand: eigenerStand,
}: {
  an: boolean
  qualitaet: number
  onAn: (an: boolean) => void
  onQualitaet: (wert: number) => void
  /** „Qual.“ glows: Blender starting or ready (others, e.g. the Goldener Workflow, give
      their own; without: the Licht-Studio's session) */
  stand?: "startet" | "bereit" | null
}) {
  const sitzungsStand = useLiveAn((s) => s.stand)
  const stand = eigenerStand === undefined ? sitzungsStand : eigenerStand
  return (
    <div className="flex items-center gap-x-4">
      <button
        type="button"
        role="switch"
        aria-checked={an}
        onClick={() => onAn(!an)}
        title="Live-Blender: über jeder Lampe das Gesicht, wie Blender es gerade beleuchtet – gerendert wird die Lampe, an der du gerade arbeitest"
        className="flex items-center gap-2.5"
      >
        <span
          aria-hidden
          className={cn(
            "relative h-6 w-11 shrink-0 rounded-full border transition-colors",
            // Hendrik 22.11.2026 (Runde 2, Punkt 13): off – grey inside, an orange rim, a grey knob, so
            // it shows Live-Blender can be switched on; on – orange with the white knob on the right
            an
              ? "border-[#e87d0d] bg-[#e87d0d] shadow-[0_0_12px_rgba(232,125,13,0.5)]"
              : "border-[#e87d0d] bg-white/[0.12]"
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 size-[18px] rounded-full shadow transition-[left,background-color]",
              an ? "left-[22px] bg-white" : "left-0.5 bg-[#8a8a8e]"
            )}
          />
        </span>
        <span className="text-[14px] font-bold text-[#f0a050]">
          Live-Blender
        </span>
      </button>
      <div
        className={cn(
          "transition-opacity duration-300",
          an ? "opacity-100" : "pointer-events-none opacity-0"
        )}
        aria-hidden={!an}
      >
        <QualitaetsRegler
          wert={qualitaet}
          onWert={onQualitaet}
          stand={an ? stand : null}
        />
      </div>
    </div>
  )
}

/** The four tiles side by side, under them the presets (the Live-Blender switch is in the header: LiveKopf). */
export function LichterKacheln({
  setup,
  disabled,
  onChange,
}: {
  setup: LichtSetup | undefined
  disabled: boolean
  onChange: (setup: LichtSetup | undefined) => void
}) {
  const namen = useLichtPresets((s) => s.namen)
  useEffect(() => {
    if (!useLichtPresets.getState().geladen)
      void useLichtPresets.getState().laden()
  }, [])
  // the preset chosen last – „Preset aktualisieren“ changes it after the lamps moved
  const basis = useLichtPresets((s) => s.wahl)
  const setBasis = (wahl: Wahl | null) =>
    useLichtPresets.getState().aendern({ wahl })
  const qualitaet = useLiveQualitaet()
  const { flow, an: live, ansicht, setAnsicht } = useLichterLive()
  // leaving the workflow switches its Live-Blender off (the settings stay kept)
  useEffect(() => () => useLiveVorschau.getState().ausschalten(flow), [flow])
  // the tile worked in last: Live-Blender shows its stage
  const aktiv = useLiveAn((s) => s.aktiv)
  const setAktiv = useLiveAn((s) => s.setAktiv)
  const liveVon = useLiveBlender({
    an: live,
    setup,
    aktiv,
    qualitaet,
    ansicht,
  })
  // Strg+Z: the last RUECK_SCHRITTE settings before a change, while the page is open. One drag
  // of a slider (or a run of arrow keys on it) is one step: a new step begins with another
  // slider or after a short pause.
  const verlauf = useRef<(LichtSetup | undefined)[]>([])
  const zuletzt = useRef({ gruppe: "", pause: 0 })
  function aendern(next: LichtSetup | undefined, gruppe = "") {
    const z = zuletzt.current
    if (!gruppe || gruppe !== z.gruppe)
      verlauf.current = [...verlauf.current, setup].slice(-RUECK_SCHRITTE)
    window.clearTimeout(z.pause)
    zuletzt.current = {
      gruppe,
      // after a short pause the same slider starts a new step
      pause: gruppe
        ? window.setTimeout(() => (zuletzt.current.gruppe = ""), 800)
        : 0,
    }
    onChange(next)
    // „Custom“: a setting made by hand that is no preset is always remembered
    const { presets, fest, aendern: merken } = useLichtPresets.getState()
    if (wahlVon(next, allePresets(fest, presets)) === "custom")
      merken({ custom: next ?? null })
  }
  function rueckgaengig() {
    const vorher = verlauf.current.at(-1)
    if (!verlauf.current.length) return false
    verlauf.current = verlauf.current.slice(0, -1)
    zuletzt.current.gruppe = ""
    onChange(vorher)
    return true
  }
  function setzen(rolle: LichtRolle, werte: Partial<LichtWerte>, gruppe = "") {
    setAktiv(rolle)
    aendern(
      lichtSetupKurz({
        ...setup,
        [rolle]: { ...lichtWerte(setup, rolle), ...werte },
      }),
      gruppe
    )
  }
  function zuruecksetzen(rolle: LichtRolle) {
    setAktiv(rolle)
    const rest = { ...setup }
    delete rest[rolle]
    aendern(lichtSetupKurz(rest))
  }
  return (
    <div
      className="flex flex-col gap-2.5 outline-none"
      // clicking anywhere in the block focuses it, so Strg+Z lands here and not in the flow
      tabIndex={-1}
      onKeyDown={(e) => {
        if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return
        if (e.key.toLowerCase() !== "z" || disabled) return
        if (rueckgaengig()) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
    >
      <div className="grid grid-cols-4 gap-1.5">
        {LICHT_ROLLEN.map((rolle) => (
          <LichtKachel
            key={rolle}
            rolle={rolle}
            setup={setup}
            name={namen[rolle]}
            disabled={disabled}
            onWert={(key, wert) =>
              setzen(rolle, { [key]: wert }, `${rolle}.${key}`)
            }
            onZiehen={(werte) => setzen(rolle, werte, `${rolle}.ziehen`)}
            onReset={() => zuruecksetzen(rolle)}
            onName={(name) => {
              const rest = { ...useLichtPresets.getState().namen }
              if (name && name !== KURZ[rolle]) rest[rolle] = name
              else delete rest[rolle]
              useLichtPresets.getState().aendern({ namen: rest })
            }}
            liveAn={live}
            live={{ ...liveVon(rolle), ansicht, onAnsicht: setAnsicht }}
            onAktiv={() => setAktiv(rolle)}
          />
        ))}
      </div>
      {/* under the tiles: the presets with their name and save in the middle of the room left of
          „Blend“ (bottom right) */}
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 justify-center">
          <PresetLeiste
            setup={setup}
            disabled={disabled}
            basis={basis}
            onBasis={setBasis}
            onWahl={(next, wahl) => {
              // the HDRI environment is no part of a preset: it stays when the lamps change
              aendern(lichtSetupKurz({ ...next, umgebung: setup?.umgebung }))
              setBasis(wahl)
            }}
          />
        </div>
        <BlendKnopf setup={setup} />
      </div>
      <UmgebungLeiste
        setup={setup}
        disabled={disabled}
        onChange={(umgebung) =>
          aendern(lichtSetupKurz({ ...setup, umgebung }), "umgebung")
        }
      />
    </div>
  )
}

/** Under the presets (Hendrik 21.11.2026): an HDRI as natural light around the figure, next to
    the four lamps – folded away until it is needed. Blender: umgebung_setzen in
    blender/modell_aufnahmen.py; the light meter measures without it, so one sees what it adds. */
function UmgebungLeiste({
  setup,
  disabled,
  onChange,
}: {
  setup: LichtSetup | undefined
  disabled: boolean
  onChange: (umgebung: LichtSetup["umgebung"]) => void
}) {
  const u = setup?.umgebung
  const [offen, setOffen] = useState(false)
  const { liste } = useHdris()
  const name = u ? (liste?.find((h) => h.datei === u.datei)?.name ?? "HDRI") : null
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02]">
      <button
        type="button"
        onClick={() => setOffen(!offen)}
        className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs text-white/70 hover:text-white"
      >
        <ChevronDown
          className={cn("size-3.5 transition-transform", !offen && "-rotate-90")}
        />
        Umgebung (HDRI)
        <span className={cn("ml-auto", u ? "text-[#f0a050]" : "text-white/40")}>
          {u ? `${name} · ${(u.staerke ?? 1).toFixed(2)}×` : "aus – nur die Lampen"}
        </span>
      </button>
      {offen ? (
        <div className={cn("px-2 pb-2", disabled && "pointer-events-none opacity-40")}>
          <HdriWahl
            spalten={6}
            mitHintergrund
            titel={false}
            hinweis="Natürliches Licht von allen Seiten zu den vier Lampen. Die Belichtung misst ohne HDRI – man sieht, was es dazugibt."
            wert={{
              hdri: u?.datei ?? null,
              staerke: u?.staerke ?? 1,
              drehung: u?.drehung ?? 0,
              hintergrund: u?.hintergrund ?? false,
            }}
            setze={(w) =>
              onChange(
                w.hdri
                  ? {
                      datei: w.hdri,
                      staerke: w.staerke,
                      drehung: w.drehung,
                      ...(w.hintergrund ? { hintergrund: true } : {}),
                    }
                  : undefined
              )
            }
          />
        </div>
      ) : null}
    </div>
  )
}
