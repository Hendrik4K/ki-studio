import { tuningBody, tuningSettings } from "../tuning"
import type { MediaRole, ModelEntry, ModelInfo } from "../types"

const LOCAL_ASPECTS = ["1:1", "4:3", "3:4", "16:9", "9:16"] as const
// The 48 GB lab card has room for wider formats and two megapixels.
const LABOR_ASPECTS = [
  "1:1",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "16:9",
  "9:16",
  "21:9",
] as const

/** Image models in our own ComfyUI, reached through ~/ki-studio/comfy-bruecke.py.
    Each runs with its own fixed, distilled step count; the bridge sizes the image
    from aspect ratio and megapixels. "(Labor)" models run on the W7900 of the lab PC "kiste". */
function localImageModel(
  id: string,
  label: string,
  path: string,
  order: number,
  info: ModelInfo,
  /** Megapixel steps the model handles well; the bridge sizes width × height from them. */
  resolutions: readonly string[] = ["1 MP", "2 MP"],
  tuning: Parameters<typeof tuningSettings>[0] = {},
  /** "Bild als Vorlage": starts from a picture instead of noise; "Stärke" says how much is
      painted anew (a text-to-image model has no references – this is what it can do) */
  fromPicture = false,
  /** reference pictures it takes while generating (FLUX.2 Klein: up to four, @Bild1 … @Bild4) –
      a dropped picture then stays in "Bild erzeugen" instead of switching to "Bild bearbeiten" */
  references = 0
): ModelEntry {
  const labor = info.runsOn === "labor"
  return {
    id,
    surface: "image",
    label,
    roles: fromPicture
      ? { source: 1 }
      : references
        ? { reference: references }
        : {},
    requirePrompt: true,
    settings: {
      aspectRatio: {
        type: "enum",
        values: labor ? LABOR_ASPECTS : LOCAL_ASPECTS,
        default: "1:1",
        // on this PC the bridge sizes any shape (image_size): one's own ratio works too
        custom: !labor,
      },
      resolution: { type: "enum", values: resolutions, default: "1 MP" },
      ...(fromPicture
        ? {
            strength: {
              type: "range",
              min: 0.2,
              max: 0.9,
              step: 0.1,
              default: 0.6,
            },
          }
        : {}),
      ...tuningSettings(tuning),
    },
    order,
    info,
    toPlatform: (plane) => ({
      path,
      body: {
        prompt: plane.prompt.text.trim(),
        aspect_ratio: plane.settings.aspectRatio,
        resolution: plane.settings.resolution,
        ...(fromPicture && plane.media.source?.[0]
          ? {
              source_image_url: plane.media.source[0].url,
              strength: plane.settings.strength,
            }
          : {}),
        ...(references && plane.media.reference?.length
          ? {
              reference_image_urls: plane.media.reference
                .slice(0, references)
                .map((item) => item.url),
            }
          : {}),
        ...tuningBody(plane),
      },
    }),
  }
}

/** "Transparent" (Qwen-Image 2.1, Hendrik 04.12.2026): the bridge wraps the prompt in the model card's RGBA
    frame and keeps the alpha channel – a PNG with a see-through background. The dock shows it as its own pill. */
function withTransparency(model: ModelEntry): ModelEntry {
  const toPlatform = model.toPlatform
  return {
    ...model,
    settings: {
      ...model.settings,
      transparent: { type: "boolean", default: false },
    },
    ...(toPlatform
      ? {
          toPlatform: (plane) => {
            const request = toPlatform(plane)
            return {
              ...request,
              body: {
                ...request.body,
                transparent: plane.settings.transparent === true,
              },
            }
          },
        }
      : {}),
  }
}

/** An AI model a tool can run on. */
type Engine = {
  key: string
  name: string
  vramGb: number
  /** counted from its file */
  params: string
  strengths: string
  released?: string
  /** fixed request fields for this model (the upscaler's style) */
  body?: Record<string, unknown>
  /** can't run here: listed greyed out with this reason */
  unavailable?: string
  /** settings that differ on this model (replace the tool's own of the same name) */
  settings?: ModelEntry["settings"]
  /** all settings of this model instead of the tool's (a model with fixed steps has no step slider) */
  ownSettings?: ModelEntry["settings"]
}

const BIREFNET: Engine = {
  key: "birefnet",
  name: "BiRefNet",
  vramGb: 2,
  params: "220 Mio.",
  strengths:
    "Spezialist fürs Freistellen: erkennt das Motiv und schneidet es sauber aus – auch Haare und feine Kanten; erzeugt nichts Neues dazu.",
}
const LUCIDA: Engine = {
  key: "lucida",
  name: "Lucida",
  vramGb: 3,
  params: "221 Mio.",
  strengths:
    "Verfeinertes BiRefNet für schwierige Fälle: Haare, Fell, feine Kanten und durchscheinende Stellen.",
  body: { modell: "lucida" },
}
const FLUX_EDIT: Engine = {
  key: "flux2-klein",
  name: "FLUX 3 Klein",
  vramGb: 8,
  params: "5,6 Mrd.",
  released: "Okt. 2026",
  strengths:
    "Bearbeitet nach Anweisung und hält Gesichter, Kleidung und Stil gut fest; bis zu drei Bilder als Vorlage, schnell.",
}
const QWEN_EDIT: Engine = {
  key: "qwen-edit",
  name: "Qwen-Image-Edit 2511",
  vramGb: 30,
  params: "20 Mrd.",
  strengths:
    "Das große Bearbeitungsmodell: sehr genaue Änderungen, auch Text im Bild – braucht etwa 30 GB VRAM und läuft nur auf dem Labor-PC.",
}
const SEEDVR2: Engine = {
  key: "seedvr2",
  name: "SeedVR2 3B",
  vramGb: 12,
  params: "3,4 Mrd.",
  strengths:
    "KI-Hochskalierung: ergänzt beim Vergrößern passende Details in einem einzigen Schritt – deutlich schärfer als klassische Upscaler, braucht aber mehr Zeit und VRAM. Vergrößert hier immer 2-fach: mehr passt nicht in 16 GB.",
  body: { style: "SeedVR2" },
  // the bridge always runs it 2x (2x from 1 MP already takes 13.8 GB); Bildtest 7.11.2026: "4x" came out 2x
  settings: { factor: { type: "enum", values: ["2x"], default: "2x" } },
}
const ULTRASHARP: Engine = {
  key: "ultrasharp",
  name: "4x-UltraSharp V2",
  vramGb: 2,
  params: "30 Mio.",
  strengths:
    "Für Grafiken, Illustrationen und KI-Bilder: scharfe Kanten und feine Details.",
  body: { style: "Detailtreu" },
}
const REALESRGAN: Engine = {
  key: "realesrgan",
  name: "RealESRGAN x4",
  vramGb: 2,
  params: "17 Mio.",
  strengths:
    "Für echte Fotos: natürlicher Look, glättet Rauschen und Kompressionsspuren.",
  body: { style: "Foto" },
}
/** Qwen-Image 2.1 Turbo edits with the same weights it generates with (comfy-bruecke.py qwen21_edit_workflow):
    8 fixed steps and CFG 1 – only the resolution (the pixel budget of the pictures) and the seed. */
const QWEN21_EDIT: Engine = {
  key: "qwen21",
  name: "Qwen-Image 2.1 Turbo",
  vramGb: 10,
  params: "7 Mrd.",
  released: "Nov. 2026",
  strengths:
    "Dasselbe Modell wie bei „Bild erzeugen“: bearbeitet genau nach Anweisung, hält Personen und Produkte erkennbar und kann Schrift im Bild ändern; bis zu drei Bilder als Vorlage. Ein durchsichtiges PNG bleibt durchsichtig. Nur Forschung und Ausprobieren (Qwen Research License).",
  body: { modell: "qwen21" },
  ownSettings: {
    resolution: { type: "enum", values: ["1 MP", "2 MP"], default: "1 MP" },
    ...tuningSettings({}),
  },
}
/** Edits need the big model's file and memory: listed on this PC, but not selectable. */
const QWEN_EDIT_HERE: Engine = {
  ...QWEN_EDIT,
  unavailable: "Zu groß für diesen PC – läuft nur auf dem Labor-PC (48 GB).",
}
const EDIT_ENGINES = [FLUX_EDIT, QWEN_EDIT_HERE]

/** FLUX.2 Klein's own settings for edits – the same defaults the bridge always used
    (edit_workflow in comfy-bruecke.py); the resolution scales the input and the result. */
const EDIT_SETTINGS: ModelEntry["settings"] = {
  resolution: { type: "enum", values: ["1 MP", "2 MP"], default: "1 MP" },
  ...tuningSettings({
    // FLUX 3 Klein (seit 19.11.2026): Vorlage 16 Schritte; unter 8 nimmt die Brücke 16
    steps: [8, 24, 16, 2],
    // Parametertest 2.11.2026: ab CFG 3 grell und kratzig
    cfg: [1, 2, 1, 0.5],
    samplers: ["euler", "res_multistep", "dpmpp_2m"],
  }),
}

type ToolSpec = {
  id: string
  title: string
  hint: string
  roles: Partial<Record<MediaRole, number>>
  requiredRoles: MediaRole[]
  requirePrompt: boolean
  /** the AI models it can run on here; the first is the default */
  engines: Engine[]
  /** on the lab PC (edits there use the large Qwen-Image-Edit 2511) */
  laborEngine?: Engine
  /** needs what only FLUX.2 Klein here can do: no "(Labor)" twin */
  localOnly?: boolean
  /** only the Fashion-Werkstatt uses it (by id): not in the tool bar */
  hidden?: boolean
  settings: ModelEntry["settings"]
}

/** Image tools of the bridge (path "<local|labor>/tool/<id>"). In the prompt, @Bild1 is the
    source image and @Bild2, @Bild3 … the further reference images. */
const TOOLS: ToolSpec[] = [
  // Reihenfolge = Reihenfolge der Werkzeugleiste (Hendrik 21.11.2026: Bild erzeugen, Charakter-Sheet,
  // Fashion-Sheet, der Rest, dann Hochskalieren, Hintergrund entfernen und ganz rechts Bild bearbeiten)
  {
    id: "charakter",
    title: "Charakter-Sheet",
    // kein Erklärtext unter der Leiste (Hendrik 21.11.2026: die Ablagefelder erklären es)
    hint: "",
    // FLUX.2 Klein nimmt laut Black Forest Labs bis zu 4 Vorlagen
    roles: { reference: 4 },
    requiredRoles: ["reference"],
    requirePrompt: false,
    engines: EDIT_ENGINES,
    laborEngine: QWEN_EDIT,
    settings: {
      // der Aufbau des Blatts – die Texte stehen in comfy-bruecke.py (CHARAKTER_STILE), Bildtest 19.11.2026;
      // „Blatt mit Details“ (jede Kachel einzeln) ist seit 19.11.2026 ein eigener Workflow
      // „Charakter-Sheet“ (Werkstatt) – die Brücke versteht den Stil weiterhin
      style: {
        type: "enum",
        values: ["Ansichten + Gesicht", "Turnaround", "Modellblatt"],
        default: "Ansichten + Gesicht",
      },
      aspectRatio: {
        type: "enum",
        values: ["16:9", "4:3", "1:1"],
        default: "16:9",
      },
      ...EDIT_SETTINGS,
    },
  },
  {
    id: "fashion",
    title: "Fashion-Sheet",
    hint: "Foto mit Kleidung hinzufügen – ergibt die Kleidung der Person einzeln und fotorealistisch, ohne die Person. Unter „Stil“: unsichtbare Puppe (vorne und hinten), Flatlay, Produktblatt oder technische Zeichnung.",
    roles: { source: 1 },
    requiredRoles: ["source"],
    requirePrompt: false,
    engines: EDIT_ENGINES,
    laborEngine: QWEN_EDIT,
    settings: {
      // die Texte dazu stehen in comfy-bruecke.py (FASHION_STILE); 19.11.2026 mit FLUX 3 Klein getestet
      style: {
        type: "enum",
        values: [
          "Unsichtbare Puppe",
          "Flatlay",
          "Produktblatt",
          "Technische Zeichnung",
        ],
        default: "Unsichtbare Puppe",
      },
      // „wie Foto“: Format des Fotos; sonst ein eigenes Blatt (die Brücke kennt 3:4, 1:1, 4:3, 16:9)
      aspectRatio: {
        type: "enum",
        values: ["wie Foto", "3:4", "1:1", "4:3", "16:9"],
        default: "wie Foto",
      },
      ...EDIT_SETTINGS,
    },
  },
  {
    id: "hintergrund",
    title: "Hintergrund tauschen",
    hint: "Bild hinzufügen und den neuen Hintergrund beschreiben – die Person oder das Motiv bleibt gleich.",
    roles: { source: 1, reference: 1 },
    requiredRoles: ["source"],
    requirePrompt: true,
    engines: EDIT_ENGINES,
    laborEngine: QWEN_EDIT,
    settings: EDIT_SETTINGS,
  },
  {
    id: "person",
    title: "Person tauschen",
    hint: "Quelle = das Bild mit der Szene, Vorlage = ein Foto der neuen Person. Pose, Licht und Hintergrund bleiben.",
    roles: { source: 1, reference: 1 },
    requiredRoles: ["source", "reference"],
    requirePrompt: false,
    engines: EDIT_ENGINES,
    laborEngine: QWEN_EDIT,
    settings: EDIT_SETTINGS,
  },
  {
    // Fashion-Pipeline: the 3D output (e.g. from CLO 3D) sets everything, the AI only makes it a
    // photo. FLUX.2 Klein starts from the view itself (see VEREDELN_NAEHE in comfy-bruecke.py)
    id: "veredeln",
    title: "3D-Ansicht veredeln",
    // the workshop's „Fotoserie veredeln“ and „Shots“ still run on it – the image page no longer offers it
    hidden: true,
    hint: "Die 3D-Ansicht (z. B. aus CLO 3D) als Quelle hinzufügen, dazu bis zu drei Vorlagen: Model, Kleidung, Raum. Unten sagen, was jede zeigt – z. B. „@Bild2 ist das Model: kurzer blonder Bob“. Pose, Blickwinkel und Bildausschnitt bleiben, die KI macht daraus ein Foto.",
    roles: { source: 1, reference: 3 },
    requiredRoles: ["source"],
    requirePrompt: false,
    engines: [FLUX_EDIT],
    localOnly: true,
    settings: {
      naehe: {
        type: "enum",
        values: ["sehr nah", "nah", "locker", "frei"],
        default: "nah",
      },
      // the professor's light series (comfy-bruecke.py VEREDELN_LICHT); "wie 3D" adds nothing
      licht: {
        type: "enum",
        values: [
          "wie 3D",
          "Führungslicht",
          "Studio",
          "Studio + Reflex",
          "Tageslicht",
          "Kamerablitz",
        ],
        default: "wie 3D",
      },
      ...EDIT_SETTINGS,
      // Runde 5d (26.11.2026): FLUX.2 Klein (the studios' standard AI) runs as „veredeln“ with
      // modell „flux2“ and 4 steps (fluxVeredeln in lib/studio/fashion-flow.ts). Without these two
      // the server dropped „modell“ (FLUX 3 Klein painted instead) and threw „Invalid steps“ at 4 –
      // the Lichtstudio's AI stage ended without a single photo. Under 8 steps the bridge gives
      // FLUX 3 Klein its 16 (klein_steps); FLUX.2 Klein takes them as they are.
      steps: { type: "range", min: 2, max: 24, default: 16, step: 1 },
      modell: { type: "enum", values: ["flux3", "flux2"], default: "flux3" },
      // Lichtstudio Runde 6: which way the realism slider takes (comfy-bruecke.py LICHT_VERFAHREN) –
      // „bisher“ is the old way (fallback), s1/s2/s3 the slider's three stages, „multiref“ one light
      // stage of „neuer Mensch“ (image 1 Clay = light, image 2 = the photo model)
      verfahren: {
        type: "enum",
        values: ["bisher", "s1", "s2", "s3", "multiref"],
        default: "bisher",
      },
    },
  },
  {
    // Charakter-Sheet (Werkstatt-Leinwand, components/studio/charakter-bausteine.tsx): ein Feld des Blatts
    // für sich – so lässt sich jedes Feld einzeln neu würfeln. Nicht in der Werkzeugleiste.
    // Texte und Felder: CHARAKTER_KACHELN in comfy-bruecke.py
    id: "charakterkachel",
    title: "Charakter-Sheet: ein Feld",
    hidden: true,
    hint: "Ein Feld des Charakter-Sheets (Seite, vorne, hinten, Gesicht, Hände, Kleidung, Schuhe) aus dem Startbild.",
    roles: { reference: 4 },
    requiredRoles: ["reference"],
    requirePrompt: false,
    engines: [FLUX_EDIT],
    localOnly: true,
    settings: {
      kachel: {
        type: "enum",
        values: [
          "seite",
          "vorne",
          "hinten",
          "gesicht",
          "haende",
          "oben",
          "schuhe",
          // a detail of the figure (Gemma or own words) – its motif is the prompt
          "detail",
        ],
        default: "vorne",
      },
      // the detail's place on the sheet: which of how many (comfy-bruecke.py charakter_platz)
      detail_nr: { type: "range", min: 1, max: 4, default: 1, step: 1 },
      detail_anzahl: { type: "range", min: 1, max: 4, default: 1, step: 1 },
      // die Vorlagen am Stift des Charakter-Sheets (TOOL_PROMPT_PRESETS)
      vorlage: {
        type: "enum",
        values: ["Wie Vorlage", "Fotorealistisch"],
        default: "Wie Vorlage",
      },
      ...EDIT_SETTINGS,
    },
  },
  {
    id: "hochskalieren",
    title: "Hochskalieren",
    hint: "Bild hinzufügen und den Faktor wählen. Das Modell entscheidet den Stil: UltraSharp für Grafiken und KI-Bilder, RealESRGAN für echte Fotos, SeedVR2 ergänzt Details per KI.",
    roles: { source: 1 },
    requiredRoles: ["source"],
    requirePrompt: false,
    engines: [ULTRASHARP, REALESRGAN, SEEDVR2],
    settings: {
      factor: { type: "enum", values: ["2x", "4x"], default: "2x" },
    },
  },
  {
    id: "freistellen",
    title: "Hintergrund entfernen",
    hint: "Bild als Quelle hinzufügen – ergibt ein PNG mit durchsichtigem Hintergrund.",
    roles: { source: 1 },
    requiredRoles: ["source"],
    requirePrompt: false,
    engines: [BIREFNET, LUCIDA],
    settings: {},
  },
  {
    id: "bearbeiten",
    title: "Bild bearbeiten",
    hint: "Oben links ein Bild hinzufügen oder eines deiner Bilder anklicken, dann unten beschreiben, was sich ändern soll.",
    // FLUX.2 Klein nimmt bis zu 4 Bilder: das zu bearbeitende und drei Vorlagen (@Bild2 … @Bild4)
    roles: { source: 1, reference: 3 },
    requiredRoles: ["source"],
    requirePrompt: true,
    // Qwen-Image 2.1 Turbo als zweites Modell (Hendrik 04.12.2026)
    engines: [FLUX_EDIT, QWEN21_EDIT, QWEN_EDIT_HERE],
    laborEngine: QWEN_EDIT,
    settings: EDIT_SETTINGS,
  },
]

/** Tools that pass the prompt to the model. Editing understood German poorly (a German
    instruction often changed nothing), so their prompts count as English-only. */
const PROMPT_TOOLS = new Set([
  "bearbeiten",
  "hintergrund",
  "person",
  "charakter",
  "fashion",
  "veredeln",
])

/** One tool on one AI model. The default model keeps the plain id ("local-tool-bearbeiten"),
    alternatives add "~<model>" – the part before "~" is always the tool. */
function toolModel(
  spec: ToolSpec,
  runsOn: ModelInfo["runsOn"],
  engine: Engine,
  isDefault: boolean,
  order: number
): ModelEntry {
  const where = runsOn === "labor" ? "Labor" : "lokal"
  return {
    id: `${runsOn}-tool-${spec.id}${isDefault ? "" : `~${engine.key}`}`,
    surface: "image",
    label: `${spec.title} (${where})`,
    roles: spec.roles,
    requiredRoles: spec.requiredRoles,
    requirePrompt: spec.requirePrompt,
    settings: engine.ownSettings ?? { ...spec.settings, ...engine.settings },
    order,
    ...(spec.hidden ? { hidden: true } : {}),
    info: {
      runsOn,
      vramGb: engine.vramGb,
      language: PROMPT_TOOLS.has(spec.id) ? "english" : "none",
      params: engine.params,
      strengths: engine.strengths,
      released: engine.released,
      unavailable: engine.unavailable,
    },
    tool: {
      id: spec.id,
      title: spec.title,
      hint: spec.hint,
      engine: engine.name,
    },
    toPlatform: (plane) => ({
      path: `${runsOn}/tool/${spec.id}`,
      body: {
        prompt: plane.prompt.text.trim(),
        source_image_url: plane.media.source?.[0]?.url,
        reference_image_urls: (plane.media.reference ?? []).map(
          (item) => item.url
        ),
        ...plane.settings,
        ...engine.body,
        aspect_ratio: plane.settings.aspectRatio,
      },
    }),
  }
}

const tools = [
  ...TOOLS.flatMap((spec, index) =>
    spec.engines.map((engine, choice) =>
      toolModel(spec, "local", engine, choice === 0, 20 + index + choice / 10)
    )
  ),
  ...TOOLS.flatMap((spec, index) =>
    spec.localOnly
      ? []
      : [
          toolModel(
            spec,
            "labor",
            spec.laborEngine ?? spec.engines[0]!,
            true,
            20 + index
          ),
        ]
  ),
]

const models = [
  ...tools,
  // FLUX.2 dev (32B, 35 GB + 18 GB Textkodierer): nur für die 48-GB-Karte des Labor-PCs (Studio „KI-Kiste“)
  localImageModel(
    "labor-flux2-dev",
    "FLUX.2 dev 32B (Labor)",
    "labor/flux2-dev",
    -8,
    {
      runsOn: "labor",
      vramGb: 36,
      released: "Nov. 2025",
      params: "32 Mrd.",
      strengths:
        "Das große FLUX.2: sehr detailreich, versteht lange Beschreibungen und Schrift im Bild, bis 4 Megapixel und bis zu vier Referenzbilder (@Bild1 … @Bild4). Der Regler „CFG“ ist hier die Führungsstärke (Standard 4).",
    },
    ["1 MP", "2 MP", "4 MP"],
    {
      steps: [16, 50, 28, 1],
      cfg: [1.5, 6, 4, 0.5],
      samplers: ["euler", "res_multistep"],
    },
    false,
    4
  ),
  localImageModel(
    "labor-qwen-image-2512",
    "Qwen-Image 2512 (Labor)",
    "labor/qwen-image-2512",
    -7,
    { runsOn: "labor", vramGb: 30, released: "Dez. 2025" }
  ),
  localImageModel(
    "labor-z-image-turbo",
    "Z-Image-Turbo (Labor)",
    "labor/z-image-turbo",
    -6,
    { runsOn: "labor", vramGb: 20, released: "Nov. 2025" }
  ),
  localImageModel(
    "local-z-image-turbo",
    "Z-Image-Turbo (lokal)",
    "local/z-image-turbo",
    -5,
    {
      runsOn: "local",
      vramGb: 13,
      released: "Nov. 2025",
      params: "6,2 Mrd.",
      strengths:
        // Bildtest 7.11.2026: beste Hände, alle Gegenstände da; Wörter richtig, aber oft doppelt („OPEOPEN“)
        "Fotorealistisch, sichere Hände und viele einzelne Gegenstände; schreibt Wörter richtig, wiederholt sie aber gern. Eher helle, glatte Optik.",
    },
    ["1 MP", "2 MP"],
    {
      steps: [4, 16, 8, 1],
      // Parametertest 2.11.2026: ab CFG 3 hart und überkontrastiert
      cfg: [1, 2.5, 1, 0.5],
      // kein dpmpp_2m: Modelltest 5.11.2026 – überschärft und übersättigt, mit 1 wie mit 2 MP
      samplers: ["res_multistep", "euler"],
      schedulers: ["simple", "beta", "normal"],
      shift: [1, 6, 3, 0.5],
    },
    true
  ),
  localImageModel(
    "local-krea-2",
    "Krea 2 Turbo (lokal)",
    "local/krea-2",
    -4,
    {
      runsOn: "local",
      vramGb: 13,
      params: "12,8 Mrd.",
      strengths:
        // Bildtest 7.11.2026: 5 von 10 Benchmark-Motiven gewonnen, Plakat-Schrift als einziges fehlerfrei
        "Beste Bildqualität in unserem Test: Licht, Haut, Atmosphäre und Ordnung – schreibt auch kurze Schrift sauber. Dafür am langsamsten (etwa 60 s).",
    },
    ["1 MP", "2 MP"],
    {
      steps: [4, 16, 8, 1],
      // kein CFG-Regler: Parametertest 2.11.2026 – schon ab CFG 1,5 Körnung, ab 2 starkes Rauschen
      // (Turbo-Modell, für CFG 1 trainiert; die Brücke nimmt dann immer 1)
      // kein dpmpp_2m: Modelltest 5.11.2026 – mit normal und beta schon bei 1 MP verbrannt/überbelichtet
      samplers: ["euler", "res_multistep"],
      schedulers: ["simple", "beta", "normal"],
    },
    true
  ),
  withTransparency(
    localImageModel(
      "local-qwen-image-2.1",
      "Qwen-Image 2.1 Turbo (lokal)",
      "local/qwen-image-2.1",
      -5,
      {
        runsOn: "local",
        vramGb: 10,
        released: "Nov. 2026",
        params: "7 Mrd.",
        strengths:
          "Neues Bildmodell von Alibaba: bis 2K, sehr gut bei Schrift im Bild und genauen Anweisungen; 8 feste Schritte. Kann Bilder mit durchsichtigem Hintergrund (PNG) und nimmt bis zu vier Referenzbilder (@Bild1 … @Bild4). Nur Forschung und Ausprobieren (Qwen Research License).",
      },
      ["1 MP", "2 MP"],
      {},
      false,
      4
    )
  ),
  // Qwen-Image 2512 (20 GB) is too large for the 16 GB RX 7800 XT: offloading it crashed the GPU
  // on 2026-10-30. It runs on the lab PC instead (see above).
  localImageModel(
    "local-flux2-klein-4b",
    "FLUX 3 Klein (lokal)",
    "local/flux2-klein-4b",
    -6,
    {
      runsOn: "local",
      vramGb: 8,
      released: "Okt. 2026",
      params: "5,6 Mrd.",
      strengths:
        // seit 19.11.2026 FLUX 3 Image [klein] statt FLUX.2 Klein 4B (gleicher Schlüssel, gleiche Route)
        "Allrounder von Black Forest Labs (FLUX 3): erzeugt und bearbeitet, stark bei Produkten, Material und Kunststilen, bis 4 Megapixel, nimmt bis zu vier Referenzbilder (@Bild1 … @Bild4).",
    },
    // FLUX.2 is trained up to 4 megapixels; the 4B model leaves room for it on 16 GB.
    ["1 MP", "2 MP", "4 MP"],
    // the bridge spaces the steps itself (BasicScheduler "simple"): no scheduler choice here.
    {
      steps: [8, 24, 16, 2],
      // Parametertest 2.11.2026: ab CFG 3 verbrannt/orange
      cfg: [1, 2, 1, 0.5],
      samplers: ["euler", "res_multistep", "dpmpp_2m"],
    },
    false,
    4
  ),
]
export default models
