import type { ModelEntry, ModelInfo } from "../types"

/** Local language models in Ollama, reached through ~/ki-studio/comfy-bruecke.py. The kind
    (preset) is the tab at the top of Code; the rest only shows where it fits (CODE_SETTING_FOR). */
const codeSettings = {
  preset: {
    type: "enum",
    values: ["Website", "Spiel", "Code"],
    default: "Website",
  },
  // Website and Spiel: index.html, style.css and script.js (and a ZIP) – portable, or one file
  files: {
    type: "enum",
    values: ["Getrennt", "Eine Datei"],
    default: "Getrennt",
  },
  // Spiel: plain canvas, or a framework from a CDN
  engine: {
    type: "enum",
    values: ["Canvas", "Phaser", "Three.js"],
    default: "Canvas",
  },
  // Website: own CSS or Tailwind; GSAP animations or none
  css: {
    type: "enum",
    values: ["Eigenes CSS", "Tailwind"],
    default: "Eigenes CSS",
  },
  animations: { type: "boolean", default: false },
  // Code: the programming language
  language: {
    type: "enum",
    values: [
      "Automatisch",
      "Python",
      "JavaScript",
      "TypeScript",
      "Java",
      "C#",
      "C++",
      "Rust",
      "Go",
      "PHP",
      "Bash",
    ],
    default: "Automatisch",
  },
} as const satisfies ModelEntry["settings"]

/** gpt-oss only: how long it thinks before answering */
const thinkingSetting = {
  thinking: {
    type: "enum",
    values: ["Niedrig", "Mittel", "Hoch"],
    default: "Mittel",
  },
} as const satisfies ModelEntry["settings"]

/** Which code setting belongs to which kind (tab); the others don't show there. */
export const CODE_SETTING_FOR: Record<string, readonly string[]> = {
  files: ["Website", "Spiel"],
  engine: ["Spiel"],
  css: ["Website"],
  animations: ["Website"],
  language: ["Code"],
}

function codeModel(
  id: string,
  label: string,
  path: string,
  order: number,
  info: ModelInfo,
  extra: ModelEntry["settings"] = {}
): ModelEntry {
  return {
    id,
    surface: "code",
    label,
    // pictures and clips from the studio to build into the page ("+ Bild", "+ Video")
    roles: { reference: 6, video: 3 },
    requirePrompt: true,
    settings: { ...codeSettings, ...extra },
    order,
    info,
    toPlatform: (plane) => ({
      path,
      body: {
        prompt: plane.prompt.text.trim(),
        preset: plane.settings.preset,
        medien: [
          ...(plane.media.reference ?? []),
          ...(plane.media.video ?? []),
        ].map((item) => ({ url: item.url, art: item.kind, name: item.name })),
        dateien: plane.settings.files,
        technik: plane.settings.engine,
        css: plane.settings.css,
        animationen: plane.settings.animations,
        ...(plane.settings.language !== "Automatisch"
          ? { sprache: plane.settings.language }
          : {}),
        ...(plane.settings.thinking ? { denken: plane.settings.thinking } : {}),
      },
    }),
  }
}

/** Text zu Blender on the lab PC: a language model writes a Blender script, Blender builds and renders the
    scene there; the result page offers the render, a 3D viewer and .blend/.glb downloads. */
const laborBlender: ModelEntry = {
  id: "labor-text-zu-blender",
  surface: "code",
  label: "Text zu Blender (Labor)",
  roles: {},
  requirePrompt: true,
  settings: {
    style: {
      type: "enum",
      values: ["Realistisch", "Low-Poly", "Stilisiert"],
      default: "Realistisch",
    },
    quality: {
      type: "enum",
      values: ["Vorschau", "Hoch"],
      default: "Vorschau",
    },
    languageModel: {
      type: "enum",
      values: ["Qwen3-Coder 30B", "Qwen2.5-Coder 32B"],
      default: "Qwen3-Coder 30B",
    },
  },
  order: 3,
  info: { runsOn: "labor", vramGb: 19, released: "Juli 2025" },
  toPlatform: (plane) => ({
    path: "labor/blender",
    body: {
      prompt: plane.prompt.text.trim(),
      style: plane.settings.style,
      quality: plane.settings.quality,
      model: plane.settings.languageModel,
    },
  }),
}

const models = [
  laborBlender,
  codeModel(
    "local-qwen3-coder",
    "Qwen3-Coder 30B (lokal)",
    "local/code/qwen3-coder",
    -2,
    {
      runsOn: "local",
      vramGb: 19,
      released: "Juli 2025",
      params: "30,5 Mrd. (3,3 aktiv)",
      strengths:
        "Solider Code und schnell trotz Größe (Testspiel in etwa 78 s); liegt teils im Arbeitsspeicher.",
    }
  ),
  codeModel(
    "local-gpt-oss",
    "gpt-oss 20B (lokal)",
    "local/code/gpt-oss",
    -3,
    {
      runsOn: "local",
      vramGb: 14,
      released: "Aug. 2025",
      params: "20,9 Mrd. (3,6 aktiv)",
      strengths:
        "Am schnellsten (Testspiel in etwa 42 s) und passt ganz in die Grafikkarte – gut für Websites und kleine Spiele.",
    },
    thinkingSetting
  ),
  codeModel(
    "local-devstral-small-2",
    "Devstral Small 2 (lokal)",
    "local/code/devstral-small-2",
    0,
    {
      runsOn: "local",
      vramGb: 15,
      released: "Dez. 2025",
      params: "24,0 Mrd.",
      strengths:
        "Auf Programmier-Aufgaben in mehreren Schritten trainiert; deutlich langsamer (Testspiel in etwa 5,5 min).",
    }
  ),
  codeModel(
    "local-qwen3.6-coding",
    "Qwen3.6 27B Coding (lokal)",
    "local/code/qwen3.6-coding",
    1,
    {
      runsOn: "local",
      vramGb: 18,
      released: "Apr. 2026",
      params: "27,3 Mrd.",
      strengths:
        "Allround-Sprachmodell mit Coding-Schwerpunkt; bei uns noch nicht fair gemessen.",
    }
  ),
  codeModel("local-gemma4", "Gemma 4 26B (lokal)", "local/code/gemma4", 2, {
    runsOn: "local",
    vramGb: 19,
    released: "März 2026",
    params: "25,2 Mrd. (ca. 4 aktiv)",
    strengths:
      "Googles offenes Modell, flott dank Experten-Aufbau (nur 4 Mrd. Parameter gleichzeitig aktiv); bei uns noch nicht gemessen.",
  }),
]
export default models
