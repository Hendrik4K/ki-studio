import { SEED_FELD, seedBody, tuningBody, tuningSettings } from "../tuning"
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
    Text only → text to video; a start frame → image to video; start + end frame → a transition.
    "Qualität": Schnell = 4 steps, Fein = 8 steps (bridge: WAN14_QUALITAET, tests on kiste 21.11.2026). */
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
    qualitaet: {
      type: "enum",
      values: ["Schnell", "Fein"],
      default: "Schnell",
    },
    duration: { type: "range", min: 1, max: 5, default: 5, step: 1 },
    // Wan 2.2 14B always makes 16 frames per second – shown, so one sees it is fixed
    fps: { type: "enum", values: ["16 (fest)"], default: "16 (fest)" },
    seed: SEED_FELD,
  },
  order: -2,
  info: {
    runsOn: "labor",
    vramGb: 30,
    released: "Juli 2025",
    params: "14 Mrd. (zwei Hälften)",
    strengths:
      "Video aus Text, einem Startbild oder Start- und Endbild – 480p oder 720p, bis 5 Sekunden; Schnell mit 4, Fein mit 8 Schritten.",
  },
  toPlatform: (plane) => ({
    path: "labor/wan-2.2-14b",
    body: {
      prompt: plane.prompt.text.trim(),
      aspect_ratio: plane.settings.aspectRatio,
      resolution: plane.settings.resolution,
      qualitaet: plane.settings.qualitaet,
      duration: plane.settings.duration,
      // only on KI-Kiste, once the bridge reports FILM / MMAudio (catalog: registerFaehigkeiten):
      // "32 (flüssiger)" and the loudspeaker; elsewhere "16 (fest)" and no sound
      fps: plane.settings.fps,
      ton: plane.settings.ton,
      start_image_url: plane.media.start?.[0]?.url,
      end_image_url: plane.media.end?.[0]?.url,
      ...seedBody(plane),
    },
  }),
}

/** Camera move for LTX-2.5: the bridge adds a matching sentence to the prompt (LTX25_KAMERA) –
    there are no camera LoRAs for LTX-2.5 on kiste. */
const LTX_KAMERA = {
  type: "enum",
  values: [
    "Keine Vorgabe",
    "Heranfahren",
    "Herausfahren",
    "Schwenk nach links",
    "Schwenk nach rechts",
    "Orbit",
    "Kranfahrt nach oben",
    "Kranfahrt nach unten",
    "Kamerafahrt seitlich",
    "Handkamera",
    "Statisch",
  ],
  default: "Keine Vorgabe",
} as const

/** LTX-2.5 22B distilled (Lightricks) on the lab PC "kiste": text or a start frame to video, with
    matching sound. Two stages (half size, then ×2) as in the official ComfyUI template – 720p/5 s
    took about 2.5 minutes on the W7900 (bridge: ltx25_workflow). */
const laborLtx25: ModelEntry = {
  id: "labor-ltx-2.5",
  surface: "video",
  label: "LTX-2.5 22B (Labor)",
  roles: { start: 1, end: 1 },
  requirePrompt: true,
  settings: {
    aspectRatio: {
      type: "enum",
      values: ["16:9", "9:16", "1:1"],
      default: "16:9",
    },
    resolution: {
      type: "enum",
      values: ["480p", "720p", "1080p"],
      default: "720p",
    },
    duration: { type: "range", min: 1, max: 10, default: 5, step: 1 },
    fps: { type: "enum", values: ["24", "25", "30"], default: "24" },
    kamera: LTX_KAMERA,
    ton: { type: "boolean", default: true },
    seed: SEED_FELD,
  },
  order: -3,
  icon: "ltx",
  info: {
    runsOn: "labor",
    vramGb: 30,
    params: "22 Mrd.",
    strengths:
      "Schnellster Weg zu gutem Video: 5 Sekunden in 720p in etwa 2½ Minuten, mit passendem Ton – aus Text, einem Startbild oder Start- und Endbild (Clip von A nach B), bis 10 Sekunden und 1080p.",
  },
  toPlatform: (plane) => ({
    path: "labor/ltx-2.5",
    body: {
      prompt: plane.prompt.text.trim(),
      aspect_ratio: plane.settings.aspectRatio,
      resolution: plane.settings.resolution,
      duration: plane.settings.duration,
      fps: plane.settings.fps,
      ton: plane.settings.ton,
      kamera: plane.settings.kamera,
      start_image_url: plane.media.start?.[0]?.url,
      end_image_url: plane.media.end?.[0]?.url,
      ...seedBody(plane),
    },
  }),
}

/** MiniMax H3 Video (fl2va) on the lab PC "kiste": text, a start frame and/or an end frame to video with sound
    (video + audio come out of one model). int8 weights, Turbo LoRA = 8 steps (bridge: minimax_h3_workflow).
    Needs ~44 GB of the 48 GB card, so it only runs alone. Commercial use needs a MiniMax licence. */
const laborMinimaxH3: ModelEntry = {
  id: "labor-minimax-h3",
  surface: "video",
  label: "MiniMax H3 Video (Labor)",
  roles: { start: 1, end: 1 },
  requirePrompt: true,
  settings: {
    aspectRatio: {
      type: "enum",
      values: ["16:9", "9:16", "1:1"],
      default: "16:9",
    },
    resolution: { type: "enum", values: ["480p", "768p"], default: "480p" },
    qualitaet: {
      type: "enum",
      values: ["Turbo", "Standard"],
      default: "Turbo",
    },
    duration: { type: "range", min: 5, max: 15, default: 5, step: 1 },
    // MiniMax H3 always renders 24 frames per second
    fps: { type: "enum", values: ["24 (fest)"], default: "24 (fest)" },
    ton: { type: "boolean", default: true },
    seed: SEED_FELD,
  },
  order: -4,
  icon: "minimax",
  info: {
    runsOn: "labor",
    vramGb: 44,
    params: "int8",
    strengths:
      "Video mit Ton aus Text, einem Startbild oder Start- und Endbild – 480p oder 768p, 5 bis 15 Sekunden; Turbo mit 8, Standard mit 20 Schritten. Braucht fast die ganze Karte, darum läuft nichts daneben. Kommerzielle Nutzung braucht eine MiniMax-Lizenz.",
  },
  toPlatform: (plane) => ({
    path: "labor/minimax-h3",
    body: {
      prompt: plane.prompt.text.trim(),
      aspect_ratio: plane.settings.aspectRatio,
      resolution: plane.settings.resolution,
      qualitaet: plane.settings.qualitaet,
      duration: plane.settings.duration,
      fps: plane.settings.fps,
      ton: plane.settings.ton,
      start_image_url: plane.media.start?.[0]?.url,
      end_image_url: plane.media.end?.[0]?.url,
      ...seedBody(plane),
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
    "schaerfer",
    "Schärfer machen",
    "Video hinzufügen – SeedVR2 rechnet es auf 1080p (oder 1440p) hoch und ergänzt feine Details. Ton und Bildrate bleiben.",
    { source: 1 },
    ["source"],
    false,
    { ziel: { type: "enum", values: ["1080p", "1440p"], default: "1080p" } },
    21
  ),
  videoTool(
    "sprechen",
    "Sprechen lassen",
    "Ein Porträt und eine Sprachaufnahme (WAV) hinzufügen – die Person spricht lippensynchron (Labor: knapp 5 Sekunden, KI-Kiste mit LTX-2.5: bis 10 Sekunden, mit Wan S2V: knapp 5 Sekunden).",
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

/** One storyboard section as the bridge takes it (enqueue_storyboard). */
export type StoryboardSection = {
  prompt: string
  duration?: number
  /** 1-based index into the reference pictures (Bild 1, Bild 2 …) */
  start?: number
  end?: number
}

const BILD = String.raw`@\s?Bild\s?(\d)`

/** Storyboard text → sections: one line per section. In front an optional duration ("4s:",
    "4 Sek. –"), then "@Bild2" right at the start = the section's start frame, "@Bild3" (or
    "→ @Bild3") right at the end = its end frame. Other @Bild mentions are dropped. */
export function storyboardSections(text: string): StoryboardSection[] {
  return text
    .split(/\n+/)
    .map((line) => line.trim().replace(/^[-•*]\s*/, ""))
    .filter(Boolean)
    .map((line) => {
      let rest = line
      const section: StoryboardSection = { prompt: "" }
      const time = /^\(?(\d{1,2})\s*(?:s|sek\.?|sekunden)\)?(?=[\s:–-]|$)\s*[:–-]?\s*/i.exec(rest)
      if (time) {
        section.duration = Math.max(1, Math.min(10, Number(time[1])))
        rest = rest.slice(time[0].length)
      }
      const start = new RegExp(`^${BILD}\\s*[:–-]?\\s*`, "i").exec(rest)
      if (start) {
        section.start = Number(start[1])
        rest = rest.slice(start[0].length)
      }
      const end = new RegExp(`\\s*(?:→|->|bis)?\\s*${BILD}\\s*[.!]?$`, "i").exec(rest)
      if (end && end.index > 0) {
        section.end = Number(end[1])
        rest = rest.slice(0, end.index)
      }
      section.prompt = rest
        .replace(new RegExp(BILD, "gi"), "")
        .replace(/\s{2,}/g, " ")
        .trim()
      return section
    })
    .filter((section) => section.prompt)
}

/** Storyboard / Multishot on KI-Kiste: several sections with LTX-2.5, each with its own text,
    duration and optional start/end frame, made one after another and joined by ffmpeg
    (bridge: enqueue_storyboard). Bild 1 is the person – the same in every section. */
const laborStoryboard: ModelEntry = {
  id: "labor-tool-storyboard",
  surface: "video",
  label: "Storyboard (Labor)",
  roles: { reference: 9 },
  requirePrompt: true,
  settings: {
    uebergang: {
      type: "enum",
      values: ["Fortlaufend", "Neue Szene", "Personenbild"],
      default: "Fortlaufend",
    },
    aspectRatio: {
      type: "enum",
      values: ["16:9", "9:16", "1:1"],
      default: "16:9",
    },
    resolution: {
      type: "enum",
      values: ["480p", "720p", "1080p"],
      default: "720p",
    },
    duration: { type: "range", min: 1, max: 10, default: 4, step: 1 },
    fps: { type: "enum", values: ["24", "25", "30"], default: "24" },
    kamera: LTX_KAMERA,
    ton: { type: "boolean", default: true },
  },
  order: 19,
  info: { runsOn: "labor", vramGb: 30, params: "22 Mrd." },
  tool: {
    id: "storyboard",
    title: "Storyboard",
    hint: "Eine Zeile pro Abschnitt, vorne die Dauer („4s: Sie betritt das Café“). Bild 1 ist die Person – in jedem Abschnitt dieselbe. Eigenes Startbild: @Bild2 an den Zeilenanfang, Endbild: @Bild3 ans Zeilenende.",
    engine: "LTX-2.5 22B",
  },
  toPlatform: (plane) => {
    const urls = (plane.media.reference ?? []).map((item) => item.url)
    const pick = (n?: number) => (n ? urls[n - 1] : undefined)
    return {
      path: "labor/ltx-2.5-storyboard",
      body: {
        prompt: plane.prompt.text.trim(),
        abschnitte: storyboardSections(plane.prompt.text).map((s) => ({
          prompt: s.prompt,
          duration: s.duration,
          start_image_url: pick(s.start),
          end_image_url: pick(s.end),
        })),
        person_image_url: urls[0],
        uebergang: plane.settings.uebergang,
        aspect_ratio: plane.settings.aspectRatio,
        resolution: plane.settings.resolution,
        duration: plane.settings.duration,
        fps: plane.settings.fps,
        kamera: plane.settings.kamera,
        ton: plane.settings.ton,
      },
    }
  },
}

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
  laborLtx25,
  laborWan14b,
  laborMinimaxH3,
  laborStoryboard,
  ...videoTools,
]
export default models
