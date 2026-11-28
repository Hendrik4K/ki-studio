/**
 * Charakter-Sheet (Hendrik 19.11.2026): Felder, Vorlagen und der Startbild-Zusatz, die die Leinwand-Bausteine
 * „Nahaufnahmen“ und „Charakter-Sheet“ nutzen (components/studio/charakter-bausteine.tsx, gerechnet in
 * fashion-workshop.tsx). Felder und Texte auf der Brückenseite: CHARAKTER_KACHELN in comfy-bruecke.py.
 * (Die frühere eigene Seite charakter-workflow.tsx mit ihrem Speicher wurde nirgends mehr angezeigt und ist
 * beim Aufräumen am 28.11.2026 entfallen.)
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

/** What every start picture needs so the fields can copy from it (learned in the tests of 19.11.2026:
    what the start picture lacks, the fields invent – e.g. hidden hands get rings). */
export const STARTBILD_ZUSATZ =
  "Full-body photo from the top of the head down to the shoes, standing upright in a relaxed neutral pose, " +
  "facing the camera, both hands visible beside the body, plain light grey studio background, soft even " +
  "light, sharp detail."
