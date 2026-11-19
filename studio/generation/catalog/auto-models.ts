import type { ModelEntry } from "./types"

/** A model file the bridge found and set up by itself (auto-modelle.json in ~/ki-studio,
    see "Neue Modelle automatisch einbinden" in comfy-bruecke.py). */
export interface AutoModelSpec {
  /** e.g. "auto-juggernaut-xl-v9" */
  id: string
  datei: string
  name: string
  /** sdxl | zimage | krea2 | flux2-klein | wan22-5b – unset when unknown */
  familie?: string
  art?: "image" | "video"
  /** test = probe image pending, bereit = unlocked, fehler / unbekannt = not usable */
  status: "test" | "bereit" | "fehler" | "unbekannt"
  meldung?: string
  parameter?: string
  vram_gb?: number
  erkannt?: string
  /** family "flux2-klein-charakter": the trained character (Modelltraining) this entry renders */
  charakter?: string
}

/** Each family behaves like the built-in model of that family: same settings, same
    workflow – only the model file differs. */
const FAMILY_BASE: Record<string, { model: string; name: string }> = {
  zimage: { model: "local-z-image-turbo", name: "Z-Image" },
  krea2: { model: "local-krea-2", name: "Krea 2" },
  "flux2-klein": { model: "local-flux2-klein-4b", name: "FLUX 3 Klein" },
  "wan22-5b": { model: "local-wan-2.2-5b", name: "Wan 2.2 5B" },
  // own characters from the Modelltraining: FLUX.2 Klein plus a LoRA (see modelltraining/bruecke_training.py)
  "flux2-klein-charakter": {
    model: "local-flux2-klein-4b",
    name: "FLUX.2 Klein",
  },
}

export function parseAutoModels(value: unknown): AutoModelSpec[] {
  const list = (value as { modelle?: unknown } | null)?.modelle
  if (!Array.isArray(list)) return []
  return list.filter(
    (item): item is AutoModelSpec =>
      !!item &&
      typeof item === "object" &&
      typeof (item as AutoModelSpec).datei === "string" &&
      typeof (item as AutoModelSpec).status === "string"
  )
}

/** The picker entry of an unlocked auto model, built from its family's own model. */
export function autoModelEntry(
  spec: AutoModelSpec,
  all: readonly ModelEntry[]
): ModelEntry | undefined {
  if (spec.status !== "bereit" || !spec.familie) return undefined
  const family = FAMILY_BASE[spec.familie]
  const base = family && all.find((m) => m.id === family.model)
  if (!base?.toPlatform) return undefined
  const baseMap = base.toPlatform
  if (spec.familie === "flux2-klein-charakter" && spec.charakter)
    return characterEntry(spec, spec.charakter, base, baseMap)
  return {
    ...base,
    id: spec.id,
    label: `${spec.name} (lokal)`,
    order: (base.order ?? 0) + 0.5,
    info: {
      runsOn: "local",
      vramGb: spec.vram_gb ?? base.info?.vramGb ?? 8,
      // the day the bridge found it ("2026-11-17 14:03" → "17.11.2026")
      released: spec.erkannt
        ? spec.erkannt.slice(0, 10).split("-").reverse().join(".")
        : "automatisch",
      language: base.info?.language,
      params: spec.parameter,
      strengths: `Automatisch eingebunden als ${family.name}-Modell${
        spec.erkannt ? ` am ${spec.erkannt}` : ""
      } – das Probebild ist gelungen. Einstellungen wie bei ${family.name}.`,
    },
    toPlatform: (plane) => ({
      ...baseMap(plane),
      path: `auto/${spec.id}`,
    }),
  }
}

/** An own character: same model, settings and workflow as FLUX.2 Klein, plus its LoRA (the bridge hangs it in
    and puts the character's trigger word in front of the prompt). */
function characterEntry(
  spec: AutoModelSpec,
  charakter: string,
  base: ModelEntry,
  baseMap: NonNullable<ModelEntry["toPlatform"]>
): ModelEntry {
  return {
    ...base,
    id: spec.id,
    label: `${spec.name} · FLUX.2 Klein`,
    order: (base.order ?? 0) + 0.4,
    settings: {
      ...base.settings,
      characterStrength: {
        type: "range",
        min: 0.4,
        max: 1.4,
        step: 0.1,
        default: 1,
      },
    },
    info: {
      ...base.info,
      runsOn: "local",
      vramGb: spec.vram_gb ?? base.info?.vramGb ?? 9,
      released: "eigener Charakter",
      params: spec.parameter,
      strengths: `Dein Charakter „${spec.name}“ aus dem Modelltraining${
        spec.erkannt ? ` (gewählt am ${spec.erkannt})` : ""
      } – beschreib einfach Szene, Kleidung und Licht, die Person kommt von selbst.`,
    },
    toPlatform: (plane) => {
      const mapped = baseMap(plane)
      return {
        ...mapped,
        body: {
          ...mapped.body,
          charakter,
          charakter_staerke: plane.settings.characterStrength,
        },
      }
    },
  }
}
