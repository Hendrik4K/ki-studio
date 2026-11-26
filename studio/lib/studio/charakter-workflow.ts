import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "@/generation/stores/browser-storage"

/**
 * Charakter-Workflow (Hendrik 19.11.2026): das Charakter-Sheet „Blatt mit Details“ als eigener Workflow
 * in der Werkstatt – Figur (Foto oder neu erfunden, mit Prompt-Hilfe und vier Startbildern), Einstellungen,
 * sieben Felder einzeln (jedes für sich neu würfelbar) und am Ende Blatt + Ergebnis-Ordner.
 * Die Seite: components/studio/charakter-workflow.tsx. Felder und Texte: CHARAKTER_KACHELN in comfy-bruecke.py.
 */

/** The fields of the sheet, in the bridge's order (CHARAKTER_KACHELN). */
export const FELDER = [
  { id: "seite", titel: "Seite" },
  { id: "vorne", titel: "Vorne" },
  { id: "hinten", titel: "Hinten" },
  { id: "gesicht", titel: "Gesicht" },
  { id: "haende", titel: "Hände" },
  { id: "oben", titel: "Kleidung" },
  { id: "schuhe", titel: "Schuhe" },
] as const

export type FeldId = (typeof FELDER)[number]["id"]

/** Character Sheet Pro (Hendrik 26.11.2026): these four always; the rest are the figure's own details
    (d1 … d4) that Gemma finds on the start picture – not every figure has rings or visible shoes. */
export const FESTE_FELDER = FELDER.slice(0, 4)
export const DETAILS_MAX = 4

/** A detail of the figure: German title, English motif for the picture model (Gemma) or own words. */
export type Detail = {
  id: string
  titel: string
  motiv: string
  aktiv: boolean
  eigen?: boolean
}

/** The ready prompts at the Charakter-Sheet's pencil (TOOL_PROMPT_PRESETS) – the fields follow them. */
export const VORLAGEN = [
  "Wie Vorlage",
  "Fotorealistisch",
  "Anime",
  "3D-Animationsfilm",
  "Comic",
  "Aquarell-Skizze",
] as const
export type Vorlage = (typeof VORLAGEN)[number]

/** The prompt help's little fields: each adds a part to the person, all may stay empty. */
export const HILFE_FELDER = [
  { id: "typ", titel: "Typ und Alter", beispiel: "Frau Mitte 30" },
  {
    id: "gesicht",
    titel: "Gesicht und Haare",
    beispiel: "lange braune Haare, Sommersprossen",
  },
  { id: "koerper", titel: "Körperbau", beispiel: "schlank, groß" },
  { id: "kleidung", titel: "Kleidung", beispiel: "schwarzes ärmelloses Kleid" },
  {
    id: "schmuck",
    titel: "Schmuck und Nägel",
    beispiel: "goldene Kette, rote Nägel",
  },
  { id: "schuhe", titel: "Schuhe", beispiel: "schwarze Riemchensandalen" },
] as const

export type HilfeId = (typeof HILFE_FELDER)[number]["id"]

/** What every start picture needs so the fields can copy from it (learned in the tests of 19.11.2026:
    what the start picture lacks, the fields invent – e.g. hidden hands get rings). */
export const STARTBILD_ZUSATZ =
  "Full-body photo from the top of the head down to the shoes, standing upright in a relaxed neutral pose, " +
  "facing the camera, both hands visible beside the body, plain light grey studio background, soft even " +
  "light, sharp detail."

export const STARTBILDER = 4

type Start = "foto" | "prompt"

/** A picture being made: the run's id (useRuns) – its state and URL come from the run itself. */
export type Auftrag = { id: string; seed: number }

type CharakterState = {
  titel: string
  start: Start
  /** the person in the user's own words (German) */
  beschreibung: string
  hilfe: Partial<Record<HilfeId, string>>
  /** what goes to the picture model (English, from „Ausformulieren“ – editable) */
  prompt: string
  /** the four start pictures of the last „Startbilder erzeugen“ */
  kandidaten: Auftrag[]
  /** the chosen start picture (a URL – an uploaded photo or one of the candidates) */
  startbild: string | null
  vorlage: Vorlage
  aktiv: Record<FeldId, boolean>
  /** the figure's details (d1 …) and the start picture they were found on */
  details: Detail[]
  detailsVon: string | null
  aufloesung: "1 MP" | "2 MP"
  seed: number
  felder: Partial<Record<string, Auftrag>>
  ergebnis: { url: string; projekt: string; ablage: string } | null
  set: (patch: Partial<Omit<CharakterState, "set" | "reset">>) => void
  setHilfe: (id: HilfeId, text: string) => void
  setFeld: (id: string, auftrag: Auftrag | undefined) => void
  reset: () => void
}

const neuerSeed = () => Math.floor(Math.random() * 2 ** 31)

const START = {
  titel: "",
  start: "foto" as Start,
  beschreibung: "",
  hilfe: {},
  prompt: "",
  kandidaten: [],
  startbild: null,
  vorlage: "Wie Vorlage" as Vorlage,
  aktiv: Object.fromEntries(FELDER.map((f) => [f.id, true])) as Record<
    FeldId,
    boolean
  >,
  details: [] as Detail[],
  detailsVon: null as string | null,
  aufloesung: "1 MP" as const,
  felder: {},
  ergebnis: null,
}

export const useCharakterWorkflow = create<CharakterState>()(
  persist(
    (set) => ({
      ...START,
      seed: neuerSeed(),
      set: (patch) => set(patch),
      setHilfe: (id, text) =>
        set((s) => ({ hilfe: { ...s.hilfe, [id]: text } })),
      setFeld: (id, auftrag) =>
        set((s) => {
          const felder = { ...s.felder }
          if (auftrag) felder[id] = auftrag
          else delete felder[id]
          return { felder, ergebnis: null }
        }),
      reset: () => set({ ...START, seed: neuerSeed() }),
    }),
    { name: "ki.charakter-workflow.v1", storage: browserStorage() }
  )
)

export { neuerSeed }

/** The person from the help fields and the free text, as one German description for Gemma. */
export function personText(
  beschreibung: string,
  hilfe: CharakterState["hilfe"]
) {
  const teile = HILFE_FELDER.map((f) => hilfe[f.id]?.trim()).filter(
    (t): t is string => !!t
  )
  return [beschreibung.trim(), ...teile].filter(Boolean).join(", ")
}
