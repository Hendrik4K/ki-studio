import { tuningBody, tuningSettings } from "../tuning"
import type { ModelEntry } from "../types"

/** Runs on the local ComfyUI through ~/ki-studio/comfy-bruecke.py, not on the Higgsfield cloud. */
const localSdxl: ModelEntry = {
  id: "local-sdxl",
  surface: "image",
  label: "SDXL (lokal)",
  roles: {},
  requirePrompt: true,
  settings: {
    aspectRatio: {
      type: "enum",
      values: ["1:1", "4:3", "3:4", "16:9", "9:16"],
      default: "1:1",
    },
    steps: { type: "range", min: 10, max: 60, default: 30, step: 5 },
    ...tuningSettings({
      cfg: [1, 12, 7, 0.5],
      samplers: [
        "dpmpp_2m",
        "euler",
        "euler_ancestral",
        "dpmpp_2m_sde",
        "dpmpp_sde",
        "ddim",
      ],
      schedulers: ["karras", "normal", "simple", "exponential", "sgm_uniform"],
    }),
  },
  order: -1,
  info: {
    runsOn: "local",
    vramGb: 7,
    // CLIP text encoders: English only
    language: "english",
    released: "Juli 2023",
    // the image model (UNet) alone; with both text encoders 3.5 billion
    params: "2,6 Mrd.",
    strengths:
      "Der Klassiker: riesige Auswahl an Zusatz-Stilen (LoRAs) im Netz, Schritte frei einstellbar; Text im Bild unlesbar.",
  },
  toPlatform: (plane) => ({
    path: "local/sdxl",
    body: {
      prompt: plane.prompt.text.trim(),
      aspect_ratio: plane.settings.aspectRatio,
      ...tuningBody(plane),
    },
  }),
}

export default localSdxl
