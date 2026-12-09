export type Surface = "image" | "video" | "code"
export type MediaKind = "image" | "video" | "audio"
export type MediaRole =
  "start" | "end" | "reference" | "video" | "audio" | "source"

export type MediaItem = {
  id: string
  url: string
  role: MediaRole
  kind?: MediaKind
  name?: string
}

export type MediaMode = {
  id: string
  label: string
  roles: Partial<Record<MediaRole, number>>
  requireAny?: boolean
}

export type SettingField =
  | {
      type: "enum"
      values: readonly string[]
      default: string
      /** the aspect ratio of a model that makes any shape: one's own "w:h" counts too */
      custom?: boolean
    }
  | { type: "range"; min: number; max: number; default: number; step?: number }
  | { type: "boolean"; default: boolean }
  /** Seed (Hendrik 04.12.2026): eine feste ganze Zahl oder −1 = Zufall – `components/studio/seed-feld.tsx` */
  | { type: "seed"; default: number }

export type PlatformPaths = {
  text?: string
  image?: string
  firstLast?: string
  reference?: string
}

/** Platform request: model path (appended to HF_API_BASE_URL) and JSON body. */
export type PlatformRequest = { path: string; body: Record<string, unknown> }

export type ModelEntry = {
  id: string
  surface: Surface
  label: string
  roles: Partial<Record<MediaRole, number>>
  mediaModes?: MediaMode[]
  requiredRoles?: MediaRole[]
  requirePrompt?: boolean
  settings: Record<string, SettingField>
  /** Einstellungen mit einem eigenen, festen Regler im Dock (Vivix: Tempo unter Generate,
      Dauer als Schieberegler – Hendrik 08.12.2026): gelten immer, ohne Häkchen, und stehen
      nicht in „Alle Einstellungen“. */
  dockFixed?: string[]
  /** Submit paths when the shared mapper is enough. Soul, Kling 3, and Seedance keep custom maps. */
  paths?: PlatformPaths
  /** Custom mapper; wins over `paths`. */
  toPlatform?: (plane: GenerationPlane) => PlatformRequest
  /** Brand file name in /public/model-icons (without .svg). */
  icon?: string
  /** Picker order, lower first. Unset sorts last. */
  order?: number
  /** Own hardware only (unset = Higgsfield cloud): where it runs, rough graphics memory need, release. */
  info?: ModelInfo
  /** Image tools (remove background, upscale …) instead of a free generator; shown in the tool
      bar. `engine` names the AI model this entry runs the tool on. */
  tool?: { id: string; title: string; hint: string; engine?: string }
  /** Kept for callers that use it by id (the Fashion-Werkstatt), but not offered in the tool bar. */
  hidden?: boolean
}

export type ModelInfo = {
  runsOn: "local" | "labor" | "vivix"
  vramGb: number
  /** e.g. "Dez. 2025" */
  released?: string
  /** What it is good for, in a sentence – shown (scrolling) when hovering it in the picker. */
  strengths?: string
  /** Can't run here (e.g. too big): listed greyed out with this reason, not selectable. */
  unavailable?: string
  /** Needs a card with at least this much graphics memory: on a smaller one the tool shows a
      lock and explains how much it would need. */
  minVramGb?: number
  /** Model size for comparing, e.g. "3,9 Mrd." or "30,5 Mrd. (3,3 aktiv)" – counted from
      the model files (safetensors header, `ollama show`). */
  params?: string
  /** Which prompt language its text encoder understands: "english" – only English (with
      German chosen, prompts are translated for it), "none" – it ignores the prompt (e.g.
      remove background). Unset: it understands German too (Qwen, umT5). */
  language?: "english" | "none"
}

export type GenerationPlane = {
  model: string
  inputMode?: string
  prompt: { text: string }
  media: Partial<Record<MediaRole, MediaItem[]>>
  settings: Record<string, unknown>
  /** Translate the prompt to English first (local models; see stores/prompt-language). */
  translate?: boolean
  /** Code: the earlier result to build on ("Weiterbauen") – its URL from the local bridge */
  basis?: string
  /** Local bridge: a fixed random value instead of a new one – a Fotoserie gives all its
      pictures the same, so they match */
  seed?: number
}
