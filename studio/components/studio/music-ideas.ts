/**
 * Ideas for the Musik generator: dice for title, prompt and style, the style cards, keys and
 * time signatures, and the melody measurement behind "Melodie summen".
 *
 * The melody measurement (YIN pitch over a hummed recording) is ported from static/app.js of the
 * "Music Generator" (MIT License): Copyright (c) 2026 EdgeBird-Lab, Copyright (c) 2026 ALPHATESTER
 * (original project "music-generator"); full text in musik/LIZENZ-music-generator.txt.
 */

/** Style cards, by kind; ACE-Step reads English tags best. */
export const STYLE_GROUPS: { name: string; tags: string[] }[] = [
  {
    name: "Genre",
    tags: [
      "pop",
      "german pop",
      "schlager",
      "rock",
      "indie rock",
      "punk",
      "metal",
      "hip hop",
      "german rap",
      "trap",
      "boom bap",
      "r&b",
      "soul",
      "funk",
      "disco",
      "house",
      "deep house",
      "techno",
      "drum and bass",
      "edm",
      "synthwave",
      "lo-fi",
      "trip hop",
      "jazz",
      "blues",
      "folk",
      "country",
      "reggae",
      "latin",
      "k-pop",
      "ambient",
      "cinematic",
      "classical",
      "musical",
    ],
  },
  {
    name: "Stimme",
    tags: [
      "female vocals",
      "male vocals",
      "duet",
      "choir",
      "raspy voice",
      "soft voice",
      "powerful voice",
      "rap vocals",
    ],
  },
  {
    name: "Instrumente",
    tags: [
      "piano",
      "acoustic guitar",
      "electric guitar",
      "bass guitar",
      "808 bass",
      "drums",
      "strings",
      "synth",
      "brass",
      "saxophone",
      "accordion",
      "violin",
    ],
  },
  {
    name: "Stimmung",
    tags: [
      "upbeat",
      "melancholic",
      "dark",
      "dreamy",
      "energetic",
      "romantic",
      "epic",
      "aggressive",
      "chill",
      "nostalgic",
      "hopeful",
      "sarcastic",
    ],
  },
  { name: "Tempo", tags: ["slow", "mid-tempo", "fast"] },
]

export const KEYS = [
  "C major",
  "G major",
  "D major",
  "A major",
  "E major",
  "F major",
  "B♭ major",
  "E♭ major",
  "A minor",
  "E minor",
  "B minor",
  "D minor",
  "G minor",
  "C minor",
  "F minor",
]

export const TIME_SIGNATURES = [
  { value: "4", label: "4/4" },
  { value: "3", label: "3/4 (Walzer)" },
  { value: "6", label: "6/8" },
  { value: "2", label: "2/4 (Marsch)" },
]

const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)]!

const SCENES = [
  "eine nächtliche Autofahrt durch eine Neonstadt",
  "der erste warme Abend am Baggersee",
  "ein verregneter Sonntag in der Großstadt",
  "ein Roadtrip ohne Ziel",
  "ein Boxkeller vor dem großen Kampf",
  "eine einsame Tankstelle im Schnee",
  "ein Dachgarten im Sommerregen",
  "der Morgen nach einer Trennung",
  "ein Jahrmarkt in der Dämmerung",
  "eine Hafenkneipe kurz vor Sperrstunde",
  "ein U-Bahn-Tunnel um vier Uhr früh",
  "ein Klassentreffen nach zwanzig Jahren",
  "ein Leuchtturm im Sturm",
  "eine WG-Party, die aus dem Ruder läuft",
  "der letzte Tag der Sommerferien",
  "ein Montagmorgen im Großraumbüro",
]
const MOODS = [
  "langsam und hypnotisch",
  "voller Aufbruch",
  "bittersüß",
  "laut und wütend",
  "verträumt",
  "euphorisch",
  "düster und schwer",
  "mit einem Augenzwinkern",
  "zärtlich",
  "rastlos",
]
const ADDS = [
  "mit einem Refrain zum Mitsingen",
  "mit Handclaps und Stampfen",
  "mit einem langsamen Aufbau und großem Finale",
  "mit einer Melodie, die wehtut",
  "mit Chor im letzten Refrain",
  "mit einem Gitarrensolo in der Mitte",
]

/** Würfel: a prompt from a scene, a mood and sometimes one more idea. */
export function randomPrompt(): string {
  const parts = [pick(SCENES), pick(MOODS)]
  if (Math.random() < 0.5) parts.push(pick(ADDS))
  return parts.join(", ")
}

/** Würfel: one genre plus up to two cards from the other groups. */
export function randomStyle(withVocals: boolean): string {
  const [genres, ...rest] = STYLE_GROUPS
  const out = [pick(genres!.tags)]
  const pool = rest
    .filter((group) => withVocals || group.name !== "Stimme")
    .flatMap((group) => group.tags)
  for (let i = Math.floor(Math.random() * 3); i > 0; i--) {
    const tag = pick(pool)
    if (!out.includes(tag)) out.push(tag)
  }
  return out.join(", ")
}

const TITLE_ADJ = [
  "Letzte",
  "Kalte",
  "Goldene",
  "Wilde",
  "Stille",
  "Neue",
  "Blaue",
  "Leise",
  "Laute",
  "Verlorene",
]
const TITLE_NOUN = [
  "Nacht",
  "Stadt",
  "Spur",
  "Welle",
  "Sonne",
  "Liebe",
  "Straße",
  "Stunde",
  "Grenze",
  "Brücke",
]

export function randomTitle(): string {
  return `${pick(TITLE_ADJ)} ${pick(TITLE_NOUN)}`
}

/** The measured shape of a hummed melody. */
export type MelodyShape = {
  /** from the lowest to the highest note, in semitones (5th to 95th percentile) */
  range: number
  /** note changes per second */
  rate: number
  /** rising (> 0) or falling over the whole recording, in semitones */
  drift: number
  /** share of the sounding frames with a steady pitch – bound (legato) above 0.6 */
  legato: number
}

/** YIN over a mono recording: pitch per frame (70 Hz … 2.5 kHz), then range, pace, direction
    and binding. null when too little has a pitch (nothing hummed). */
export function measureMelody(mono: Float32Array, rate: number): MelodyShape | null {
  const step = Math.max(1, Math.round(rate / 16000))
  const sr = rate / step // about 16 kHz
  const x = new Float32Array(Math.floor(mono.length / step))
  for (let i = 0; i < x.length; i++) {
    let sum = 0
    for (let k = 0; k < step; k++) sum += mono[i * step + k]!
    x[i] = sum / step
  }
  const W = 1024
  const H = 256
  const tauMin = Math.floor(sr / 2500)
  const tauMax = Math.ceil(sr / 70)
  let peak = 0
  for (const v of x) peak = Math.max(peak, Math.abs(v))
  const frames: { t: number; pitch: number | null; loud: boolean }[] = []
  const d = new Float32Array(tauMax + 1)
  for (let start = 0; start + W + tauMax < x.length; start += H) {
    let energy = 0
    for (let i = 0; i < W; i++) energy += x[start + i]! ** 2
    const rms = Math.sqrt(energy / W)
    let pitch: number | null = null
    if (rms > peak * 0.04) {
      let run = 0
      for (let tau = 1; tau <= tauMax; tau++) {
        let sum = 0
        for (let i = 0; i < W; i++) {
          const diff = x[start + i]! - x[start + i + tau]!
          sum += diff * diff
        }
        run += sum
        d[tau] = run ? (sum * tau) / run : 1 // cumulative mean normalized difference
      }
      for (let tau = tauMin; tau < tauMax; tau++) {
        if (d[tau]! < 0.15) {
          while (tau + 1 < tauMax && d[tau + 1]! < d[tau]!) tau++
          pitch = 69 + 12 * Math.log2(sr / tau / 440)
          break
        }
      }
    }
    frames.push({ t: start / sr, pitch, loud: rms > peak * 0.04 })
  }
  const voiced = frames.filter((f) => f.pitch !== null) as {
    t: number
    pitch: number
  }[]
  if (voiced.length < 10) return null
  const sorted = voiced.map((f) => f.pitch).sort((a, b) => a - b)
  const q = (p: number) => sorted[Math.floor(p * (sorted.length - 1))]!
  // a note change: a jump of more than three quarters of a semitone from the running note
  let notes = 1
  let current = voiced[0]!.pitch
  for (const f of voiced)
    if (Math.abs(f.pitch - current) > 0.75) {
      notes++
      current = f.pitch
    }
  const n = voiced.length
  const meanT = voiced.reduce((a, f) => a + f.t, 0) / n
  const meanP = voiced.reduce((a, f) => a + f.pitch, 0) / n
  const slope =
    voiced.reduce((a, f) => a + (f.t - meanT) * (f.pitch - meanP), 0) /
    Math.max(1e-9, voiced.reduce((a, f) => a + (f.t - meanT) ** 2, 0))
  const duration = (frames.length * H) / sr
  return {
    range: q(0.95) - q(0.05),
    rate: notes / duration,
    drift: slope * duration,
    legato: voiced.length / Math.max(1, frames.filter((f) => f.loud).length),
  }
}

const IDEA_MOODS = [
  "melancholic",
  "dreamy",
  "dark",
  "hopeful",
  "joyful",
  "epic",
  "calm",
  "romantic",
  "energetic",
  "nostalgic",
  "playful",
  "mysterious",
]

/** A prompt from the measured melody, with mood words from the model's description. The
    model's description itself is not taken: it hears humming as glockenspiel or synth
    (EdgeBird-Lab, Okt. 2026). */
export function describeIdea(shape: MelodyShape, caption: string): string {
  const parts = [
    shape.range > 9
      ? "eine weit geschwungene Melodie"
      : shape.range > 4
        ? "eine eingängige Melodie"
        : "eine schlichte, enge Melodie",
    shape.rate > 3 ? "mit schnellen Tonfolgen" : "mit ruhigen, langen Tönen",
    shape.legato > 0.6 ? "gebunden gesungen" : "rhythmisch gestoßen",
  ]
  if (shape.drift > 3) parts.push("die nach oben steigt")
  else if (shape.drift < -3) parts.push("die nach unten fällt")
  const moods = IDEA_MOODS.filter((mood) =>
    caption.toLowerCase().includes(mood)
  ).slice(0, 2)
  return `Song um ${parts.join(", ")}${moods.length ? ` – Stimmung: ${moods.join(", ")}` : ""}`
}
