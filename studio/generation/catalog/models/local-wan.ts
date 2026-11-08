import { tuningBody, tuningSettings } from "../tuning"
import type { ModelEntry } from "../types"

/** Wan 2.2 TI2V 5B on the local ComfyUI through ~/ki-studio/comfy-bruecke.py. */
const localWan: ModelEntry = {
  id: "local-wan-2.2-5b",
  surface: "video",
  label: "Wan 2.2 5B (lokal)",
  roles: { start: 1 },
  requirePrompt: true,
  settings: {
    aspectRatio: {
      type: "enum",
      values: ["16:9", "9:16", "4:3", "3:4", "1:1"],
      default: "16:9",
      // the bridge sizes any other shape to the same area (wan_size)
      custom: true,
    },
    resolution: { type: "enum", values: ["480p", "720p"], default: "480p" },
    duration: { type: "range", min: 1, max: 5, default: 5, step: 1 },
    // Wan 2.2 5B always makes 24 frames per second – shown, so one sees it is fixed
    fps: { type: "enum", values: ["24 (fest)"], default: "24 (fest)" },
    ...tuningSettings({
      steps: [10, 40, 20, 1],
      cfg: [1, 8, 5, 0.5],
      samplers: ["uni_pc", "euler", "dpmpp_2m"],
      schedulers: ["simple", "normal", "beta"],
      shift: [1, 12, 8, 0.5],
    }),
  },
  order: -1,
  info: {
    runsOn: "local",
    vramGb: 12,
    released: "Juli 2025",
    params: "5,0 Mrd.",
    strengths:
      "Kurze Videos aus Text oder einem Startbild – bis 5 Sekunden in 480p oder 720p; rechnet einige Minuten.",
  },
  toPlatform: (plane) => ({
    path: "local/wan-2.2-5b",
    body: {
      prompt: plane.prompt.text.trim(),
      aspect_ratio: plane.settings.aspectRatio,
      resolution: plane.settings.resolution,
      duration: plane.settings.duration,
      start_image_url: plane.media.start?.[0]?.url,
      ...tuningBody(plane),
    },
  }),
}

/** Wan 2.2 14B with the 4-step lightx2v LoRA on the lab PC "kiste" (W7900, 48 GB).
    Text only → text to video; a start frame → image to video; start + end frame → a transition. */
const laborWan14b: ModelEntry = {
  id: "labor-wan-2.2-14b",
  surface: "video",
  label: "Wan 2.2 14B (Labor)",
  roles: { start: 1, end: 1 },
  requirePrompt: true,
  settings: {
    aspectRatio: {
      type: "enum",
      values: ["16:9", "9:16", "1:1"],
      default: "16:9",
    },
    resolution: { type: "enum", values: ["480p", "720p"], default: "480p" },
    duration: { type: "range", min: 1, max: 5, default: 5, step: 1 },
  },
  order: -2,
  info: { runsOn: "labor", vramGb: 30, released: "Juli 2025" },
  toPlatform: (plane) => ({
    path: "labor/wan-2.2-14b",
    body: {
      prompt: plane.prompt.text.trim(),
      aspect_ratio: plane.settings.aspectRatio,
      resolution: plane.settings.resolution,
      duration: plane.settings.duration,
      start_image_url: plane.media.start?.[0]?.url,
      end_image_url: plane.media.end?.[0]?.url,
    },
  }),
}

const RESOLUTION = {
  type: "enum",
  values: ["480p", "720p"],
  default: "480p",
} as const
const DURATION = {
  type: "range",
  min: 1,
  max: 5,
  default: 5,
  step: 1,
} as const

/** Video tools on the lab PC (bridge path "labor/tool/<id>", all with Wan 2.2 14B or BiRefNet). */
function videoTool(
  id: string,
  title: string,
  hint: string,
  roles: ModelEntry["roles"],
  requiredRoles: ModelEntry["requiredRoles"],
  requirePrompt: boolean,
  settings: ModelEntry["settings"],
  order: number
): ModelEntry {
  return {
    id: `labor-tool-${id}`,
    surface: "video",
    label: `${title} (Labor)`,
    roles,
    requiredRoles,
    requirePrompt,
    settings,
    order,
    info: { runsOn: "labor", vramGb: 30 },
    tool: { id, title, hint },
    toPlatform: (plane) => ({
      path: `labor/tool/${id}`,
      body: {
        prompt: plane.prompt.text.trim(),
        source_video_url: plane.media.source?.[0]?.url,
        start_image_url: plane.media.start?.[0]?.url,
        reference_image_urls: (plane.media.reference ?? []).map(
          (item) => item.url
        ),
        audio_url: plane.media.audio?.[0]?.url,
        ...plane.settings,
      },
    }),
  }
}

const videoTools = [
  videoTool(
    "verlaengern",
    "Video verlängern",
    "Video hinzufügen und beschreiben, wie es weitergehen soll – das letzte Bild wird zum Start der Fortsetzung.",
    { source: 1 },
    ["source"],
    true,
    { resolution: RESOLUTION, duration: DURATION },
    20
  ),
  videoTool(
    "video-freistellen",
    "Hintergrund entfernen",
    "Video hinzufügen – das Motiv bleibt, der Hintergrund wird Greenscreen, Weiß oder Schwarz. Der Ton bleibt erhalten.",
    { source: 1 },
    ["source"],
    false,
    {
      background: {
        type: "enum",
        values: ["Greenscreen", "Weiß", "Schwarz"],
        default: "Greenscreen",
      },
    },
    21
  ),
  videoTool(
    "sprechen",
    "Sprechen lassen",
    "Ein Porträt und eine Sprachaufnahme (WAV) hinzufügen – die Person spricht lippensynchron, knapp 5 Sekunden.",
    { reference: 1, audio: 1 },
    ["reference", "audio"],
    false,
    { resolution: RESOLUTION },
    22
  ),
  videoTool(
    "kamera",
    "Kamerafahrt",
    "Startbild hinzufügen und eine Kamerafahrt wählen – optional beschreiben, was im Bild passiert.",
    { start: 1 },
    ["start"],
    false,
    {
      camera: {
        type: "enum",
        values: [
          "Heranzoomen",
          "Herauszoomen",
          "Schwenk nach links",
          "Schwenk nach rechts",
          "Schwenk nach oben",
          "Schwenk nach unten",
          "Drehung links herum",
          "Drehung rechts herum",
        ],
        default: "Heranzoomen",
      },
      resolution: RESOLUTION,
      duration: DURATION,
    },
    23
  ),
  videoTool(
    "bewegung",
    "Bewegung übertragen",
    "Bewegungsvideo und ein Bild der Figur hinzufügen – die Figur macht Körperbewegung, Hände und Mimik nach. Hintergrund und Aussehen optional beschreiben.",
    { source: 1, reference: 1 },
    ["source", "reference"],
    false,
    { duration: { type: "range", min: 2, max: 10, default: 5, step: 1 } },
    24
  ),
  videoTool(
    "video-person",
    "Person tauschen",
    "Video und ein Foto der neuen Person hinzufügen – Bewegung, Szene und Licht bleiben, nur die Person wird ersetzt.",
    { source: 1, reference: 1 },
    ["source", "reference"],
    false,
    { duration: { type: "range", min: 2, max: 10, default: 5, step: 1 } },
    25
  ),
  videoTool(
    "kleidung",
    "Kleidung ändern",
    "Video hinzufügen, das Kleidungsstück wählen und die neue Kleidung beschreiben – optional ein Foto der Kleidung als Vorlage. Bis 5 Sekunden.",
    { source: 1, reference: 1 },
    ["source"],
    true,
    {
      garment: {
        type: "enum",
        values: [
          "Ganze Kleidung",
          "Oberteil",
          "Jacke",
          "Hose",
          "Kleid",
          "Rock",
          "Schuhe",
        ],
        default: "Ganze Kleidung",
      },
    },
    26
  ),
]

/** Start- und Endframe on this PC: Wan 2.2 Fun Inpaint 5B makes the video between two pictures.
    More pictures make a chain – every end frame starts the next part (up to 10 pictures). */
const localKeyframes: ModelEntry = {
  id: "local-tool-startend",
  surface: "video",
  label: "Start- und Endframe (lokal)",
  roles: { reference: 10 },
  requiredRoles: ["reference"],
  requirePrompt: true,
  settings: {
    aspectRatio: {
      type: "enum",
      values: ["auto", "16:9", "9:16", "1:1"],
      default: "auto",
    },
    resolution: { type: "enum", values: ["480p", "720p"], default: "480p" },
    duration: { type: "range", min: 2, max: 5, default: 3, step: 1 },
    ...tuningSettings({
      steps: [10, 40, 20, 1],
      cfg: [1, 8, 6, 0.5],
      samplers: ["uni_pc", "euler", "dpmpp_2m"],
      schedulers: ["simple", "normal", "beta"],
      shift: [1, 12, 8, 0.5],
    }),
  },
  order: 5,
  info: {
    runsOn: "local",
    vramGb: 12,
    released: "Juli 2025",
    params: "5,0 Mrd.",
    strengths:
      "Das Video zwischen Start- und Endbild – mit mehr Bildern eine Kette aus mehreren Abschnitten.",
  },
  tool: {
    id: "startend",
    title: "Start- und Endframe",
    hint: "Bilder nebeneinander legen – zwischen je zwei Bildern entsteht ein Abschnitt, alle zusammen ergeben ein Video.",
    engine: "Wan 2.2 Fun Inpaint 5B",
  },
  toPlatform: (plane) => ({
    path: "local/wan-2.2-5b-kette",
    body: {
      prompt: plane.prompt.text.trim(),
      keyframe_urls: (plane.media.reference ?? []).map((item) => item.url),
      aspect_ratio: plane.settings.aspectRatio,
      resolution: plane.settings.resolution,
      duration: plane.settings.duration,
      ...tuningBody(plane),
    },
  }),
}

/** Video tools that need the big 14B models: on this PC's card (16 GB) they show a lock and say
    how much graphics memory they would need; on the lab PC they run (see videoTools). */
function lockedTool(
  id: string,
  title: string,
  hint: string,
  minVramGb: number,
  order: number
): ModelEntry {
  return {
    id: `local-tool-${id}`,
    surface: "video",
    label: `${title} (lokal)`,
    roles: {},
    requirePrompt: false,
    settings: {},
    order,
    info: { runsOn: "local", vramGb: minVramGb, minVramGb },
    tool: { id, title, hint },
    toPlatform: () => ({ path: `local/tool/${id}`, body: {} }),
  }
}

const lockedTools = [
  lockedTool(
    "bewegung",
    "Bewegung übertragen",
    "Ein Video mit einer Bewegung (z. B. einem Tanz) und ein Bild einer Person – die Person macht die Bewegung nach. Braucht Wan Animate 2 (14B).",
    24,
    6
  ),
  lockedTool(
    "video-person",
    "Person tauschen",
    "In einem Video wird die Person gegen die von einem Foto getauscht – Bewegung, Licht und Ort bleiben. Braucht SCAIL-2 (14B).",
    24,
    7
  ),
  lockedTool(
    "video-hintergrund",
    "Hintergrund tauschen",
    "Die Person bewegt sich wie im Video, steht aber an einem neuen Ort – Licht und Farben passen sich an. Braucht Wan VACE (14B).",
    24,
    8
  ),
]

const models = [
  localWan,
  localKeyframes,
  ...lockedTools,
  laborWan14b,
  ...videoTools,
]
export default models
