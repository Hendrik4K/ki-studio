import { MODELS as ALL_MODELS } from "./models.generated"
import { parseSettings } from "./parse-settings"
import { autoModelEntry, type AutoModelSpec } from "./auto-models"
import type { ModelEntry } from "./types"

/** Only our own hardware: every model in generation/catalog/models/ runs locally or on the lab PC
    (the Higgsfield cloud models of the old template were removed on 28.11.2026). */
const OWN_MODELS = [...ALL_MODELS]

/** The studio on the lab PC "kiste" itself only offers what runs there: the "(Labor)" models.
    While the lab PC is paused (NEXT_PUBLIC_LABOR_PAUSIERT=1) this PC hides them instead. */
/** KI-Kiste (Hendriks eigenes Konto auf dem Labor-PC, NEXT_PUBLIC_KI_STANDORT=ki-kiste): nur Modelle, deren Dateien
    dort liegen. Die großen „(Labor)“-Modelle rechnen dort lokal; kleine von hier, die dort fehlen, bleiben weg. */
const KISTE_OHNE = new Set([
  "local-z-image-turbo",
  "local-krea-2",
  "local-qwen-image-2.1",
  "local-wan-2.2-5b",
  "local-tool-startend",
  "local-tool-bewegung",
  "local-tool-video-person",
  "local-tool-video-hintergrund",
  "local-gpt-oss",
  "local-devstral-small-2",
  "local-qwen3.6-coding",
])
const KISTE_LABOR = new Set([
  "labor-wan-2.2-14b",
  "labor-ltx-2.5",
  "labor-minimax-h3",
  "labor-flux2-dev",
  // Video-Werkzeuge, deren Dateien auf kiste liegen (21.11.2026): Wan Animate 2, BiRefNet, Storyboard (LTX-2.5)
  "labor-tool-bewegung",
  "labor-tool-video-freistellen",
  "labor-tool-schaerfer",
  // Sprechen lassen: auf kiste fehlt Wan S2V – die Brücke nimmt dort LTX-2.5 (Bild + Ton → Video)
  "labor-tool-sprechen",
  "labor-tool-storyboard",
])
/** Nur im Studio auf KI-Kiste: das Storyboard rechnet in der Brücke von kiste selbst (mehrere Aufträge
    nacheinander) – über den Tunnel vom PC aus geht das nicht. */
const NUR_KI_KISTE = new Set(["labor-tool-storyboard"])

function aufKiste(models: ModelEntry[]): ModelEntry[] {
  return models.flatMap((model): ModelEntry[] => {
    if (model.info?.runsOn === "vivix") return [] // Cloud mit Hendriks Guthaben: nur auf seinem PC
    if (model.info?.runsOn === "labor") {
      if (!KISTE_LABOR.has(model.id)) return []
      return [
        {
          ...model,
          label: model.label.replace("(Labor)", "(KI-Kiste)"),
          info: { ...model.info, runsOn: "local" },
        },
      ]
    }
    if (KISTE_OHNE.has(model.id)) return []
    // Qwen-Image-Edit 2511 (Bearbeiten-Werkzeuge): hier zu groß, auf kiste da – über den Labor-Weg der Brücke
    const original = model.toPlatform
    if (model.id.endsWith("~qwen-edit") && original)
      return [
        {
          ...model,
          info: model.info && { ...model.info, unavailable: undefined },
          toPlatform: (plane) => {
            const request = original(plane)
            return { ...request, path: request.path.replace(/^local\/tool\//, "labor/tool/") }
          },
        },
      ]
    return [model]
  })
}

export const MODELS: ModelEntry[] =
  process.env.NEXT_PUBLIC_KI_STANDORT === "ki-kiste"
    ? aufKiste(OWN_MODELS)
    : process.env.NEXT_PUBLIC_KI_STANDORT === "kiste"
    ? OWN_MODELS.filter((m) => m.info?.runsOn === "labor" && !NUR_KI_KISTE.has(m.id))
    : process.env.NEXT_PUBLIC_LABOR_PAUSIERT === "1"
      ? OWN_MODELS.filter((m) => m.info?.runsOn !== "labor")
      : OWN_MODELS.filter((m) => !NUR_KI_KISTE.has(m.id))

/** Models the bridge set up by itself (see auto-models.ts) join the catalog at runtime:
    replaces the previous set; answers whether anything changed. */
export function registerAutoModels(specs: AutoModelSpec[]): boolean {
  const next = specs
    .map((spec) => autoModelEntry(spec, ALL_MODELS))
    .filter((entry): entry is ModelEntry => entry !== undefined)
  const before = MODELS.filter((m) => m.id.startsWith("auto-"))
    .map((m) => `${m.id}:${m.info?.params}`)
    .join("|")
  const after = next.map((m) => `${m.id}:${m.info?.params}`).join("|")
  if (before === after) return false
  for (let i = MODELS.length - 1; i >= 0; i--)
    if (MODELS[i]!.id.startsWith("auto-")) MODELS.splice(i, 1)
  MODELS.push(...next)
  return true
}

/** What the bridge on KI-Kiste finds in its model folders (answer of /local/models/auto, field
    "faehigkeiten", bridge: kiste_faehigkeiten) – elsewhere it reports nothing and nothing changes:
    fluessiger – FILM: Wan 2.2 14B can make 32 instead of 16 frames per second;
    wan_ton – MMAudio: Wan 2.2 14B gets the loudspeaker (setting "ton", as LTX-2.5);
    s2v – Wan 2.2 S2V: "Sprechen lassen" offers LTX-2.5 (default) or Wan S2V. */
export type Faehigkeiten = { fluessiger?: boolean; wan_ton?: boolean; s2v?: boolean }

export function parseFaehigkeiten(value: unknown): Faehigkeiten {
  const raw = (value as { faehigkeiten?: unknown } | null)?.faehigkeiten
  if (!raw || typeof raw !== "object") return {}
  const read = (key: keyof Faehigkeiten) => (raw as Record<string, unknown>)[key] === true
  return { fluessiger: read("fluessiger"), wan_ton: read("wan_ton"), s2v: read("s2v") }
}

/** "Sprechen lassen" on KI-Kiste with Wan S2V there: which model makes the video (bridge: speak_workflow). */
export const SPRECH_MODELLE = ["LTX-2.5 (schnell, mit Ton)", "Wan S2V"] as const
export const WAN_FLUESSIGER = "32 (flüssiger)"
const FAEHIG_MODELLE = new Set(["labor-wan-2.2-14b", "labor-tool-sprechen"])
const ohneFaehigkeiten = new Map<string, ModelEntry>()
let faehigBekannt: string | null = null

function mitFaehigkeiten(model: ModelEntry, faehig: Faehigkeiten): ModelEntry {
  if (model.id === "labor-wan-2.2-14b") {
    const settings = { ...model.settings }
    if (faehig.fluessiger)
      settings.fps = { type: "enum", values: ["16", WAN_FLUESSIGER], default: "16" }
    if (faehig.wan_ton) settings.ton = { type: "boolean", default: false }
    return { ...model, settings }
  }
  if (model.id === "labor-tool-sprechen" && faehig.s2v)
    return {
      ...model,
      settings: {
        modell: { type: "enum", values: SPRECH_MODELLE, default: SPRECH_MODELLE[0] },
        ...model.settings,
      },
    }
  return model
}

/** Applies what the bridge reported to the catalog entries (new objects, so the dock redraws);
    answers whether anything changed. */
export function registerFaehigkeiten(faehig: Faehigkeiten): boolean {
  const key = JSON.stringify(faehig)
  if (key === faehigBekannt) return false
  faehigBekannt = key
  MODELS.forEach((model, i) => {
    if (!FAEHIG_MODELLE.has(model.id)) return
    const base = ohneFaehigkeiten.get(model.id) ?? model
    ohneFaehigkeiten.set(model.id, base)
    MODELS[i] = mitFaehigkeiten(base, faehig)
  })
  return true
}

/** Not asked yet (server just started): a request for these models first asks the bridge, or
    "ton"/"32 (flüssiger)"/"modell" would fall back to their defaults. */
export function needsFaehigkeiten(id: string): boolean {
  return faehigBekannt === null && FAEHIG_MODELLE.has(id)
}

export function getModel(id: string): ModelEntry {
  const model = MODELS.find((entry) => entry.id === id)
  if (!model) throw new Error(`Unknown model: ${id}`)
  return model
}

/** First video model, else the first model; undefined when no model files are installed. */
export function defaultModel(): ModelEntry | undefined {
  return MODELS.find((entry) => entry.surface === "video") ?? MODELS[0]
}

export type {
  GenerationPlane,
  MediaItem,
  MediaKind,
  MediaRole,
  ModelEntry,
  ModelInfo,
  PlatformPaths,
  PlatformRequest,
  Surface,
} from "./types"
export { parseSettings }
