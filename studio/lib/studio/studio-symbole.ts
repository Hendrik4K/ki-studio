"use client"

import {
  Aperture,
  AudioLines,
  Box,
  Boxes,
  Braces,
  Brush,
  Camera,
  Clapperboard,
  CodeXml,
  Film,
  Folder,
  Gem,
  Headphones,
  Heart,
  ImageIcon,
  Images,
  Layers,
  Mic,
  Music4,
  Palette,
  Rocket,
  Scissors,
  Shapes,
  Shirt,
  Sparkles,
  Star,
  Terminal,
  Video,
  WandSparkles,
  Zap,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { create } from "zustand"

import { changeStorageSettings, loadStudioSymbols } from "@/generation/actions"

/**
 * Own symbols (Speichereinstellungen, Hendrik 19.11.2026): every area (Bild, Video, Code, 3D, Workflows,
 * Vocals) can show another glyph – its colour stays – and every model another picture: one of the
 * brand logos in /public/model-icons or an own picture, made a 96 px PNG here. The bridge keeps them
 * on this PC (~/ki-studio/studio-symbole.json), so every browser shows the same.
 */

/** The glyphs an area can show, by the name the bridge stores. */
export const AREA_GLYPHS: Record<string, { icon: LucideIcon; label: string }> =
  {
    bild: { icon: ImageIcon, label: "Bild" },
    bilder: { icon: Images, label: "Bilder" },
    kamera: { icon: Camera, label: "Kamera" },
    blende: { icon: Aperture, label: "Blende" },
    palette: { icon: Palette, label: "Farbpalette" },
    pinsel: { icon: Brush, label: "Pinsel" },
    klappe: { icon: Clapperboard, label: "Filmklappe" },
    film: { icon: Film, label: "Filmstreifen" },
    videokamera: { icon: Video, label: "Videokamera" },
    code: { icon: CodeXml, label: "Code" },
    klammern: { icon: Braces, label: "Klammern" },
    konsole: { icon: Terminal, label: "Konsole" },
    wuerfel: { icon: Box, label: "Würfel" },
    "wuerfel-stapel": { icon: Boxes, label: "Würfel-Stapel" },
    formen: { icon: Shapes, label: "Formen" },
    ebenen: { icon: Layers, label: "Ebenen" },
    schere: { icon: Scissors, label: "Schere" },
    shirt: { icon: Shirt, label: "Shirt" },
    stimme: { icon: AudioLines, label: "Stimme" },
    mikrofon: { icon: Mic, label: "Mikrofon" },
    kopfhoerer: { icon: Headphones, label: "Kopfhörer" },
    noten: { icon: Music4, label: "Noten" },
    funkeln: { icon: Sparkles, label: "Funkeln" },
    zauberstab: { icon: WandSparkles, label: "Zauberstab" },
    stern: { icon: Star, label: "Stern" },
    herz: { icon: Heart, label: "Herz" },
    blitz: { icon: Zap, label: "Blitz" },
    rakete: { icon: Rocket, label: "Rakete" },
    edelstein: { icon: Gem, label: "Edelstein" },
    ordner: { icon: Folder, label: "Ordner" },
  }

/** The brand logos a model can show (files in /public/model-icons). */
export const BRAND_ICONS: Record<string, string> = {
  flux: "FLUX",
  "z-image": "Z-Image",
  qwen: "Qwen",
  wan: "Wan",
  ltx: "LTX",
  kling: "Kling",
  seedance: "Seedance",
  minimax: "MiniMax",
  pixverse: "PixVerse",
  "happy-horse": "Happy Horse",
  grok: "Grok",
  ideogram: "Ideogram",
  recraft: "Recraft",
  higgsfield: "Higgsfield",
}

/** What an own picture needs – shown where it is uploaded. */
export const PICTURE_RULES =
  "PNG, JPG, WebP oder SVG, höchstens 2 MB, am besten quadratisch und mindestens 64 × 64 Pixel. Ein Bild, das nicht quadratisch ist, wird auf die Mitte zugeschnitten. Gespeichert wird es als 96 × 96 Pixel großes PNG."

const PNG_URL = "data:image/png;base64,"

type Symbols = {
  bereiche: Record<string, string>
  modelle: Record<string, string>
}

function strings(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {}
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string"
    )
  )
}

function symbolsOf(value: unknown): Symbols | null {
  if (!value || typeof value !== "object") return null
  const record = value as Record<string, unknown>
  return {
    bereiche: strings(record.bereiche),
    modelle: strings(record.modelle),
  }
}

interface SymbolState extends Symbols {
  loaded: boolean
  /** reads the symbols from the bridge (once per page, again after a change elsewhere) */
  load: () => Promise<void>
  /** the settings page's answer carries them too */
  take: (value: unknown) => void
  /** an area's glyph – null: the usual one again */
  setArea: (art: string, name: string | null) => Promise<void>
  /** a model's picture: a brand logo's name or an own PNG – null: its usual logo again */
  setModel: (id: string, picture: string | null) => Promise<void>
}

export const useStudioSymbols = create<SymbolState>()((set, get) => {
  const save = async (body: Record<string, unknown>, before: Symbols) => {
    try {
      const answer = (await changeStorageSettings(body)) as {
        symbole?: unknown
      }
      const symbols = symbolsOf(answer?.symbole)
      if (symbols) set(symbols)
    } catch (caught) {
      set(before)
      throw caught
    }
  }
  return {
    bereiche: {},
    modelle: {},
    loaded: false,
    load: async () => {
      try {
        const symbols = symbolsOf(await loadStudioSymbols())
        if (symbols) set({ ...symbols, loaded: true })
      } catch {
        // the bridge is away: the usual symbols stay
      }
    },
    take: (value) => {
      const symbols = symbolsOf(value)
      if (symbols) set({ ...symbols, loaded: true })
    },
    setArea: async (art, name) => {
      const before = { bereiche: get().bereiche, modelle: get().modelle }
      const bereiche = { ...before.bereiche }
      if (name) bereiche[art] = name
      else delete bereiche[art]
      set({ bereiche })
      await save({ symbol: { art, name } }, before)
    },
    setModel: async (id, picture) => {
      const before = { bereiche: get().bereiche, modelle: get().modelle }
      const modelle = { ...before.modelle }
      if (picture) modelle[id] = picture
      else delete modelle[id]
      set({ modelle })
      await save({ modellbild: { id, bild: picture } }, before)
    },
  }
})

/** The glyph an area shows: its own choice, else its usual one. */
export function areaGlyph(
  chosen: string | undefined,
  usual: LucideIcon
): LucideIcon {
  return (chosen ? AREA_GLYPHS[chosen]?.icon : undefined) ?? usual
}

export function useAreaGlyph(art: string, usual: LucideIcon): LucideIcon {
  const chosen = useStudioSymbols((state) => state.bereiche[art])
  return areaGlyph(chosen, usual)
}

/** A model's picture: its own (an uploaded PNG or another brand's logo), else its brand logo.
    brand: a white-on-dark logo (shown inverted), not a photo. */
export function modelPicture(
  chosen: string | undefined,
  brand: string | undefined
): { src: string; brand: boolean } | undefined {
  if (chosen?.startsWith(PNG_URL)) return { src: chosen, brand: false }
  const name = chosen && BRAND_ICONS[chosen] ? chosen : brand
  return name ? { src: `/model-icons/${name}.svg`, brand: true } : undefined
}

export function useModelPicture(
  id: string | undefined,
  brand: string | undefined
): { src: string; brand: boolean } | undefined {
  const chosen = useStudioSymbols((state) =>
    id ? state.modelle[id] : undefined
  )
  return modelPicture(chosen, brand)
}

const ACCEPTED = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"]

/** An uploaded picture as the 96 px PNG the bridge keeps – the middle of it when it is not square. */
export async function squarePicture(file: File): Promise<string> {
  if (!ACCEPTED.includes(file.type))
    throw new Error("Bitte ein PNG, JPG, WebP oder SVG.")
  if (file.size > 2 * 1024 * 1024)
    throw new Error("Das Bild ist größer als 2 MB.")
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const width = image.naturalWidth || 96
    const height = image.naturalHeight || 96
    if (file.type !== "image/svg+xml" && Math.min(width, height) < 64)
      throw new Error(
        `Das Bild ist zu klein (${width} × ${height} Pixel) – mindestens 64 × 64.`
      )
    const side = Math.min(width, height)
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 96
    const context = canvas.getContext("2d")
    if (!context) throw new Error("Das Bild lässt sich hier nicht umrechnen.")
    context.drawImage(
      image,
      (width - side) / 2,
      (height - side) / 2,
      side,
      side,
      0,
      0,
      96,
      96
    )
    return canvas.toDataURL("image/png")
  } catch (caught) {
    if (caught instanceof Error && caught.message.startsWith("Das Bild"))
      throw caught
    throw new Error("Dieses Bild lässt sich nicht lesen.")
  } finally {
    URL.revokeObjectURL(url)
  }
}
