export const CLAUDE_MODELLE = [
  { id: "claude-opus-5-5", titel: "Opus 5.5" },
  { id: "claude-sonnet-5-5", titel: "Sonnet 5.5" },
  { id: "claude-haiku-5-5", titel: "Haiku 5.5" },
  { id: "claude-fable-5-2", titel: "Fable 5.2" },
] as const
export const CLAUDE_EFFORT = ["low", "medium", "high", "xhigh", "max"] as const
export const CLAUDE_ORDNER = "/home/hendrik/ki-studio"
export const KONSOLE_MODI = ["chat", "bearbeiten"] as const
export type KonsoleModus = (typeof KONSOLE_MODI)[number]
export const BILD_MAX_BYTES = 10 * 1024 * 1024
/** Festes lokales API-Budget in US-Dollar (Anthropic rechnet in USD ab). Lokale Schutzgrenze, kein Live-Kontostand. */
export const BUDGET_USD = 100
export const EFFORT_TEXT: Record<(typeof CLAUDE_EFFORT)[number], string> = {
  low: "Niedrig", medium: "Mittel", high: "Hoch", xhigh: "Sehr hoch", max: "Maximum",
}

export type KonsoleEreignis = {
  art: "text" | "werkzeug" | "fehler" | "hinweis"
  text: string
  /** Nur bei art "werkzeug": Name des Claude-Code-Werkzeugs (Read, Bash …). */
  werkzeug?: string
  /** Nur bei art "werkzeug": kurzer Inhalt, z. B. Befehl, Pfad oder Suchmuster. */
  detail?: string
}
export type KonsoleJob = {
  id: string
  status: "laeuft" | "fertig" | "fehler" | "gestoppt"
  ordner: string
  prompt: string
  modell: string
  effort: string
  modus: KonsoleModus
  /** „Alles erlauben“: nur im Bearbeiten-Modus wirksam. */
  auto?: boolean
  chat_titel?: string
  session?: string
  zugang: "abo" | "api"
  abo_reset?: number
  abo_nutzung?: KonsoleAboNutzung
  kopie?: boolean
  dateien: KonsoleDatei[]
  freigaben: KonsoleFreigabe[]
  kosten_usd?: number
  /** Belegter Kontext der letzten Claude-Antwort (Tokens) und, falls gemeldet, die Fenstergröße. */
  kontext?: KonsoleKontext
  ereignisse: KonsoleEreignis[]
  basis: number
  naechster: number
}
export type KonsoleStand = {
  api_vorzeitig: boolean
  abo_nutzung: Record<string, KonsoleAboNutzung>
  schluessel: boolean
  ende: string
  spent_usd: number
  heute_usd: number
  letzte_usd: number
  budget_eur: number
  /** Festes lokales Budget in USD (siehe BUDGET_USD). */
  budget_usd: number
  rate: number
  ordner: string[]
  job: string | null
}

export type KonsoleChat = {
  id: string
  titel: string
  datum: string
  ordner: string
  kosten_usd: number
  quelle: "studio" | "konsole"
  kopie?: boolean
}
export type KonsoleDatei = {
  id: string
  pfad: string
  art: "neu" | "geaendert" | "geloescht"
  rueckgaengig: boolean
  hinweis?: string
}
export type KonsoleFreigabe = {
  id: string
  befehl: string
  werkzeug: string
  /** Gesetzt, wenn Claude über AskUserQuestion etwas fragt statt eine Aktion freigeben zu lassen. */
  fragen?: KonsoleFrage[]
}
export type KonsoleFrage = {
  frage: string
  kopf?: string
  mehrfach: boolean
  optionen: { label: string; beschreibung?: string }[]
}
export type KonsoleKontext = { benutzt: number; fenster?: number }
export type KonsoleVergleich = { vorher: string | null; nachher: string | null; hinweis?: string }


export type KonsoleAboNutzung = {
  auslastung: number
  gemeldet: string
  reset?: number
}
/** Eine frühere Anfrage mit Dateiänderungen im Projektordner (gespeicherter Verlauf). */
export type KonsoleVerlaufEintrag = { id: string; zeit: string; auftrag: string; dateien: KonsoleDatei[] }
export type KonsoleVorschau = { url: string; seiten: string[] }
