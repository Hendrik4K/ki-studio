import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "@/generation/stores/browser-storage"

/**
 * Fashion-Werkstatt: small workflows made of building blocks ("Bausteine") joined by dotted
 * links. Every block has at most one output on its right and its inputs on its left; a link
 * runs from an output to an input of the same type. Three canvases – the two recipes and an
 * own one – are kept in this browser.
 */

/** "bilder": several pictures at once (3D views, a Sammelordner, a photo series). An input for
    them also takes a single "bild" – as a list of one. */
export type PortType = "bild" | "bilder" | "text"

/** May an output of type `output` be linked to an input of type `input`? */
export function accepts(input: string | undefined, output: PortType) {
  return input === output || (input === "bilder" && output === "bild")
}

export type BlockKind =
  | "person"
  | "kleidung"
  | "herausloesen"
  | "freistellen"
  | "anprobe"
  | "szene"
  | "steckbrief"
  | "schnittmuster"
  | "kleidung3d"
  | "mappe"
  | "video"
  | "ansichten"
  | "sammelordner"
  | "veredeln"

export type BlockSpec = {
  title: string
  hint: string
  /** an optional input may stay unlinked or empty: the block runs without it */
  inputs: { id: string; label: string; type: PortType; optional?: boolean }[]
  output?: PortType
  /** not built yet: shown with this note, the flow stops there */
  soon?: string
  /** proof of concept that does not always work: the block gets an on/off switch with this note */
  experimental?: string
  /** its inputs may stay empty – it works with whatever is connected and arrives */
  optional?: boolean
  /** an input block that holds several pictures (up to this many) instead of one */
  many?: number
}

export const BLOCKS: Record<BlockKind, BlockSpec> = {
  person: {
    title: "Foto einer Person",
    hint: "Ein echtes Foto – z. B. von einer Influencerin oder einem Model. Fürs Schnittmuster am besten die ganze Person von vorne.",
    inputs: [],
    output: "bild",
  },
  kleidung: {
    title: "Kleidungsstück",
    hint: "Ein Bild aus dem Webshop – am besten das Teil allein auf hellem Grund.",
    inputs: [],
    output: "bild",
  },
  herausloesen: {
    title: "Kleidung herauslösen",
    hint: "Alle Kleidungsstücke einzeln, vorne und hinten, ohne Person (Fashion-Sheet).",
    inputs: [{ id: "bild", label: "Foto", type: "bild" }],
    output: "bild",
  },
  freistellen: {
    title: "Hintergrund entfernen",
    hint: "Ergibt ein PNG mit durchsichtigem Hintergrund.",
    inputs: [{ id: "bild", label: "Bild", type: "bild" }],
    output: "bild",
  },
  anprobe: {
    title: "Anprobe",
    hint: "Die Person trägt das Kleidungsstück – Gesicht, Pose und Hintergrund bleiben.",
    inputs: [
      { id: "person", label: "Person", type: "bild" },
      { id: "kleidung", label: "Kleidung", type: "bild" },
    ],
    output: "bild",
  },
  szene: {
    title: "Werbe-Szene",
    hint: "Neuer Hintergrund für das Werbebild – die Person bleibt gleich.",
    inputs: [{ id: "bild", label: "Bild", type: "bild" }],
    output: "bild",
  },
  steckbrief: {
    title: "Stoff-Steckbrief",
    hint: "Gemma 4 schätzt Stoff, Gewicht, Schnittteile und welcher Stoff wohin gehört.",
    inputs: [{ id: "bild", label: "Bild", type: "bild" }],
    output: "text",
  },
  schnittmuster: {
    title: "Schnittmuster",
    hint: "ChatGarment liest den Schnitt aus einem Ganzkörperfoto von vorne, GarmentCode zeichnet die Teile – Zuschnittplan und PDF zum Ausdrucken (ca. 2 Minuten).",
    inputs: [{ id: "bild", label: "Foto", type: "bild" }],
    output: "bild",
    experimental:
      "Forschungs-KI (ChatGarment, CVPR 2025): kennt Shirts, Kleider, Röcke, Hosen und Kapuzen – keine Jacken, Mäntel, Taschen oder Knöpfe. Maße für einen Durchschnittskörper, ohne Nahtzugabe.",
  },
  kleidung3d: {
    title: "3D-Kleidung simulieren",
    hint: "GarmentCode näht die Schnittteile entlang ihrer Nähte zusammen und lässt den Stoff auf einen Körper fallen (echte Stoffsimulation); Blender rendert ihn mit Stoffmuster – Drehansicht, GLB, OBJ und Blender-Datei (je Kleidungsstück etwa 3 bis 5 Minuten).",
    inputs: [
      { id: "schnitt", label: "Schnitt", type: "bild" },
      // color and fabric per garment; without it the block asks
      { id: "text", label: "Steckbrief", type: "text", optional: true },
    ],
    output: "bild",
    experimental:
      "Forschungscode: GarmentCodes Stoffsimulation mit dem NVIDIA-Warp-Fork von GarmentCodeData, hier auf dem Prozessor (die AMD-Karte kann kein CUDA) – nur für Forschung und Evaluation (NVIDIA-Lizenz). Körper: GarmentCodes Durchschnitt, bei eigenen Maßen angenähert; Stoffwerte: GarmentCodes Standard.",
  },
  mappe: {
    title: "Schneider-Mappe",
    hint: "Foto, Fashion-Sheet, Steckbrief, Zuschnittplan und Maße als PDF für die Schneiderei – nimmt, was angeschlossen ist.",
    inputs: [
      { id: "bild", label: "Kleidung", type: "bild" },
      { id: "schnitt", label: "Schnitt", type: "bild" },
      { id: "text", label: "Steckbrief", type: "text" },
      { id: "drei_d", label: "3D-Kleidung", type: "bild" },
    ],
    optional: true,
  },
  video: {
    title: "Video",
    hint: "Das Werbebild als kurzer Clip (Wan 2.2, 5 Sekunden) – rechnet einige Minuten.",
    inputs: [{ id: "bild", label: "Bild", type: "bild" }],
  },
  ansichten: {
    title: "3D-Ansichten",
    hint: "Die Ausgaben aus dem 3D-Programm (z. B. CLO 3D) – jede wird ein Foto: vorne, seitlich, hinten, nah …",
    inputs: [],
    output: "bilder",
    many: 24,
  },
  sammelordner: {
    title: "Sammelordner",
    hint: "Alle Bilder einer Sache, z. B. Fotos des Models aus mehreren Richtungen – sie kommen zusammen auf ein Blatt.",
    inputs: [],
    output: "bilder",
    many: 9,
  },
  veredeln: {
    title: "Fotoserie veredeln",
    hint: "Macht aus jeder 3D-Ansicht ein Foto – Pose, Blickwinkel und Bildausschnitt bleiben, Model, Kleidung und Raum kommen aus den Sammelordnern. Alle Bilder mit demselben Zufallswert, damit sie zusammenpassen.",
    inputs: [
      { id: "ansichten", label: "3D-Ansichten", type: "bilder" },
      { id: "person", label: "Model", type: "bilder", optional: true },
      { id: "kleidung", label: "Kleidung", type: "bilder", optional: true },
      { id: "raum", label: "Raum & Dinge", type: "bilder", optional: true },
    ],
    output: "bilder",
  },
}

/** "Nähe zur 3D-Ansicht" of the photo series – the bridge's VEREDELN_NAEHE. */
export const NAEHE = ["sehr nah", "nah", "locker", "frei"] as const
export type Naehe = (typeof NAEHE)[number]

/** "Licht" of the photo series – the bridge's VEREDELN_LICHT. The professor's light series
    (key light, + side fill, + rim, + background light, on-camera flash); "wie 3D" adds nothing. */
export const LICHT = [
  "wie 3D",
  "Führungslicht",
  "Studio",
  "Studio + Reflex",
  "Tageslicht",
  "Kamerablitz",
] as const
export type Licht = (typeof LICHT)[number]

/** How the photo series is painted: "flux" – FLUX.2 Klein with the Sammelordner pictures as
    references ("Nähe" sets how much stays); "krea" – Krea 2 "Bild als Vorlage" at a fixed
    strength, the professor's way (Kurs 17.11.2026: CG render first, then the picture model at
    low strength, start 0.3). Krea takes no reference pictures – only the words count. */
export const WEGE = ["flux", "krea"] as const
export type Weg = (typeof WEGE)[number]
/** Krea 2's strengths offered for a series (the model's range is 0.2 … 0.9). */
export const STAERKEN = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7] as const

/** What a photo series was made from – it goes into the series' ZIP as "Protokoll.txt", with
    the 3D views and the Sammelordner pictures, so the series can be followed and repeated. */
export type SeriesLog = {
  ansichten: string[]
  vorlagen: { rolle: string; url: string; text: string }[]
  prompt: string
  naehe: Naehe
  licht: Licht
  seed: number
  weg: Weg
  /** Krea 2: how much was painted anew */
  staerke?: number
}

/** What the order of the palette shows. */
export const BLOCK_ORDER: BlockKind[] = [
  "person",
  "kleidung",
  "herausloesen",
  "freistellen",
  "anprobe",
  "szene",
  "steckbrief",
  "schnittmuster",
  "kleidung3d",
  "mappe",
  "video",
  "ansichten",
  "sammelordner",
  "veredeln",
]

export type FabricPart = {
  name: string
  oberstoff: string
  webart: string
  gewicht: string
  dehnbar: string
  farbe: string
  farbcode: string
  verschluesse: string
  details: string
  schnittteile: { teil: string; anzahl: number; stoff: string }[]
  stoffbedarf: string
  naehhinweise: string
}

export type FabricProfile = {
  teile: FabricPart[]
  hinweis: string
  modell?: string
  sekunden?: number
}

export type BlockStatus =
  | "idle"
  | "running"
  | "done"
  | "error"
  | "skipped"
  | "blocked"
  | "soon"
  | "off"
  | "question"
  /** stopped with "Anhalten": "Fortsetzen" carries on from here */
  | "paused"

/** What the bridge answers for a finished sewing pattern (ChatGarment + GarmentCode). */
export type PatternResult = {
  /** cutting plan on 140 cm fabric (PNG) */
  bild: string
  /** the pattern tiled onto A4 pages, with an overview */
  a4: string
  a4_seiten?: number
  stoffbedarf_m?: number
  /** one PDF in full size per garment, for a plotter or copy shop */
  gross: { teil: string; url: string }[]
  kleidung: { art: string; name: string; merkmale: string[] }[]
  schnittteile: string[]
  sekunden?: number
  /** the project its files went into (a ZIP under Ergebnisse/KI-Schneider-Mappen) */
  projekt?: string
  ablage?: string
  /** the body the pattern was drawn for (cm), and whether these are the user's own */
  masse?: BodyMeasures
  eigene_masse?: boolean
  nahtzugabe_cm?: number
}

/** 3D-Kleidung: the fabric painted on one garment – the pattern runs along each piece's grain. */
export type FabricPattern = "uni" | "karo" | "streifen" | "jeans"
export type GarmentKind = "upper" | "lower" | "wholebody"
export type FabricChoice = { muster: FabricPattern; farbe: string }

/** What the Stoff-Steckbrief says about a garment's fabric – either may be missing. */
export type FabricGuess = Partial<FabricChoice>

/** The garment a Steckbrief part describes, from its name. German names end in what they are
    ("Jeansjacke" is a jacket, "Strickrock" a skirt): the word found last wins. */
const KIND_WORDS: [GarmentKind, RegExp][] = [
  ["wholebody", /kleid|overall|jumpsuit|einteiler|dress/gi],
  [
    "upper",
    /shirt|pullover|pulli|hemd|bluse|top|hoodie|kapuze|sweat|jacke|weste|oberteil|strick|cardigan|polo|tunika|sakko|blazer/gi,
  ],
  [
    "lower",
    /hose|jeans|rock|shorts|unterteil|leggings|chino|jogger|skirt|pants/gi,
  ],
]

function kindOf(name: string): GarmentKind | undefined {
  let best: { kind: GarmentKind; at: number } | undefined
  for (const [kind, words] of KIND_WORDS)
    for (const match of name.matchAll(words))
      if (!best || match.index >= best.at) best = { kind, at: match.index }
  return best?.kind
}

/** Denim is jeans, checks and stripes are named – everything else is plain cloth. */
function patternOf(part: FabricPart): FabricPattern {
  const said = [part.name, part.oberstoff, part.webart, part.farbe].join(" ")
  if (/denim|jeans/i.test(said)) return "jeans"
  if (/karo|kariert|plaid|tartan|vichy|gingham|schotten/i.test(said))
    return "karo"
  if (/streif|gestreift|ringel|stripe/i.test(said)) return "streifen"
  return "uni"
}

/** "#1F3A5F", "1f3a5f" or "#fff" → "#1f3a5f"; anything else is no color. */
function hexOf(code: string): string | undefined {
  const found = /#?\b([0-9a-f]{6}|[0-9a-f]{3})\b/i
    .exec(code)?.[1]
    ?.toLowerCase()
  if (!found) return undefined
  return (
    "#" + (found.length === 3 ? [...found].map((c) => c + c).join("") : found)
  )
}

/** The Steckbrief's fabric for each garment of the pattern: matched by kind (T-Shirt → top,
    Jeans → bottom); a single garment left over takes a single part left over. */
export function fabricFromProfile(
  profile: FabricProfile,
  garments: { kind: GarmentKind }[]
): Partial<Record<GarmentKind, FabricGuess>> {
  const parts = profile.teile.map((part) => ({ part, kind: kindOf(part.name) }))
  const used = new Set<number>()
  const pick = (kind: GarmentKind) => {
    const i = parts.findIndex((p, i) => !used.has(i) && p.kind === kind)
    if (i >= 0) used.add(i)
    return i
  }
  const found = new Map(garments.map((g) => [g.kind, pick(g.kind)]))
  const open = garments.filter((g) => found.get(g.kind)! < 0)
  const left = parts.flatMap((_, i) => (used.has(i) ? [] : [i]))
  if (open.length === 1 && left.length === 1) found.set(open[0].kind, left[0])
  return Object.fromEntries(
    [...found].flatMap(([kind, i]) => {
      if (i < 0) return []
      const part = parts[i].part
      return [[kind, { muster: patternOf(part), farbe: hexOf(part.farbcode) }]]
    })
  )
}

/** One simulated garment and what the check found (GarmentCode's own and the bridge's). */
export type Garment3dPart = {
  name: string
  art: GarmentKind
  teile: number
  naehte: number
  punkte: number
  dreiecke: number
  bilder?: number
  sekunden?: number
  /** "nicht ganz zur Ruhe gekommen" … – GarmentCode's notes that still leave a usable garment */
  hinweise: string[]
  /** the garments it fell over: the trousers were simulated first, a top then drapes over them */
  ueber?: string[]
  /** fabric points deeper in the body than the collision thickness */
  im_koerper?: number
  abstand_min_cm?: number
  /** edge stretch against the flat pattern, in % */
  dehnung_median?: number
  dehnung_95?: number
  schnitt_m2?: number
  drapiert_m2?: number
}

/** What the bridge answers for a simulated garment (GarmentCode cloth simulation + Blender). */
export type Garment3dResult = {
  id: string
  /** Blender renders: the main view, a close-up, and views all around it (96 – one turn at 24 a second;
      older results have twelve) */
  bild: string
  detail: string
  drehung: string[]
  /** the views as a looping MP4 (results with 96 views) */
  video?: string
  glb: string
  blend: string
  teile: Garment3dPart[]
  fehlgeschlagen: { name: string; fehler: string }[]
  /** the average body, or the average body stretched to the pattern's own measurements */
  koerper: "durchschnitt" | "angepasst"
  geraet: string
  sekunden: number
  /** the project ZIP the files went into, if the pattern had one of its own */
  ablage?: string
}

/** Own body measurements in cm – empty ones stay at the average body. */
export type BodyMeasures = {
  groesse?: number
  brust?: number
  taille?: number
  huefte?: number
}

/** The tailor's folder: one PDF, a preview of its first page. */
export type FolderResult = {
  pdf: string
  bild: string
  seiten: number
  titel: string
  /** where it lies under Ergebnisse */
  ablage: string
  /** its project: the PDF and a ZIP of the same name with all files */
  projekt?: string
}

/** A finished project of the workshop under Ergebnisse/KI-Schneider-Mappen: the tailor's folder
    (PDF) and/or all its files packed as a ZIP of the same name. */
export type Project = {
  id: string
  titel: string
  /** cover of the folder, or the cutting plan when there is no folder */
  bild: string | null
  pdf: string | null
  pdf_name: string | null
  seiten: number
  zip: string | null
  zip_name: string | null
  zip_groesse: number
  dateien: string[]
  /** where both lie */
  ordner: string
  /** the flow it came from – the recent projects are shown per flow */
  ablauf: FlowId
  /** a tailor's folder, a pattern alone, or the picture (and clip) of a try-on or own flow */
  art: "mappe" | "schnitt" | "bilder"
  /** try-on and own flow: the finished clip next to the picture, instead of a ZIP */
  video: string | null
  video_name: string | null
  bild_name: string | null
}

/** What the bridge measured on the graphics card before starting ChatGarment. */
export type PatternRoom = {
  frei_gb: string
  braucht_gb: string
  /** ComfyUI and Ollama: what they give back when paused */
  pausieren: { name: string; gb: string }[]
  /** programs the bridge never touches – only the user can close them */
  andere: { name: string; gb: string }[]
}

/** A block waiting for the user: other programs fill the graphics card – try again or skip?
    Or (3D garment) nobody said which fabric a garment is – the user picks it. */
export type BlockQuestion = {
  platz?: PatternRoom
  text?: string
  stoff?: { kind: GarmentKind; name: string; guess: FabricGuess }[]
}

/** The bridge job a block waits for. Kept with the block: after reloading the page the run takes
    it up again – the bridge computes on – instead of leaving it unseen or starting a second one. */
export type BlockJob = {
  /** a studio model in the bridge's queue (its request id), ChatGarment, or the 3D garment */
  art: "studio" | "schnitt" | "kleidung3d"
  id: string
}

export type FlowBlock = {
  id: string
  kind: BlockKind
  x: number
  y: number
  /** passes its input on unchanged */
  skip?: boolean
  /** an experimental block switched off: it gives nothing on */
  off?: boolean
  /** what a long-running block is doing right now */
  progress?: string
  /** the picture of an input block */
  image?: string
  /** the pictures of an input block that holds several (3D views, Sammelordner) */
  images?: string[]
  /** shown after the block's title – which Sammelordner it is ("Model", "Kleidung" …) */
  name?: string
  /** Werbe-Szene: the new background; Video: what happens in the clip; Sammelordner: what its
      pictures show; Fotoserie: light, mood and small things for every picture */
  prompt?: string
  /** Fotoserie: how close the photos stay to the 3D views */
  naehe?: Naehe
  /** Fotoserie: the light set for every picture */
  licht?: Licht
  /** Fotoserie: FLUX.2 Klein with references or Krea 2 at a fixed strength */
  weg?: Weg
  /** Fotoserie with Krea 2: how much is painted anew (0.3 if not set) */
  staerke?: number
  /** Fotoserie: the one random value of all its pictures – kept, so a re-run matches */
  seed?: number
  /** Schnittmuster: own body measurements and seam allowance in cm (1 if not set) */
  masse?: BodyMeasures
  naht?: number
  /** 3D-Kleidung: the fabric per kind of garment (the bridge has a default for each) */
  stoffe?: Partial<Record<GarmentKind, FabricChoice>>
  result?: {
    bild?: string
    text?: FabricProfile
    pattern?: PatternResult
    mappe?: FolderResult
    kleidung3d?: Garment3dResult
    /** Video: the clip */
    video?: string
    /** Fotoserie: one photo per 3D view, in their order (also while it is still at work) */
    bilder?: string[]
    /** Fotoserie: what it was made from (for the project's ZIP) */
    protokoll?: SeriesLog
  }
  /** status "question": what the block asks */
  question?: BlockQuestion
  /** status "running": its job in the bridge */
  job?: BlockJob
  status: BlockStatus
  error?: string
}

export type FlowLink = { id: string; from: string; to: string; port: string }

export type Flow = {
  blocks: FlowBlock[]
  links: FlowLink[]
  /** the result box, moved by hand away from its place beside the last block */
  resultShift?: { x: number; y: number }
  /** the last run was ▶ „Nur diesen Schritt ausführen“ on this block: stopped (or reloaded),
      „Fortsetzen“ runs only it again, not the whole flow */
  onlyStep?: string
}

/** A flow of the Fashion-Werkstatt: "eigen" is the workshop's own canvas, every entry under it
    in the sidebar has one more ("schneiderei", "anprobe", "fotoserie" or "ablauf-…"). */
export type FlowId = string

/** The canvas of the Fashion-Werkstatt row itself – free, no recipe. */
export const MAIN_FLOW = "eigen"

/** The recipes an entry can start from. */
export type FlowPreset = "schneiderei" | "anprobe" | "fotoserie"

export const FLOWS: { id: FlowPreset; title: string; hint: string }[] = [
  {
    id: "schneiderei",
    title: "Foto → Schneiderei",
    hint: "Kleidung von einem Foto herauslösen und für die Schneiderei beschreiben.",
  },
  {
    id: "anprobe",
    title: "Webshop → Anprobe",
    hint: "Ein Kleidungsstück aus dem Webshop an einer echten Person zeigen.",
  },
  {
    id: "fotoserie",
    title: "3D → Fotoserie",
    hint: "Aus 3D-Ansichten (z. B. CLO 3D) eine Fotoserie machen – Model, Kleidung und Raum bleiben in jedem Bild gleich.",
  },
]

/** One workflow under the Fashion-Werkstatt in the sidebar. */
export type WorkshopEntry = {
  id: FlowId
  title: string
  /** a glyph's name (see ENTRY_ICONS in workshop-entries.tsx) or an uploaded picture (data URL) */
  icon: string
  /** the recipe "Zurücksetzen" goes back to – none: an empty canvas */
  preset?: FlowPreset
  /** "Anheften": on top of the entries, with a red pin */
  pinned?: boolean
  /** "Ablegen": folded away under "Abgelegt" – nothing is deleted */
  hidden?: boolean
}

const DEFAULT_ENTRIES: WorkshopEntry[] = [
  {
    id: "schneiderei",
    title: "Foto → Schneiderei",
    icon: "ruler",
    preset: "schneiderei",
  },
  {
    id: "anprobe",
    title: "Webshop → Anprobe",
    icon: "shirt",
    preset: "anprobe",
  },
  {
    id: "fotoserie",
    title: "3D → Fotoserie",
    icon: "camera",
    preset: "fotoserie",
  },
]

/** The Fashion-Werkstatt row itself: its name, where it sits and whether its entries show. */
export type WorkshopMain = {
  title: string
  /** "Anheften": right under Home (otherwise below this PC's areas) */
  pinned: boolean
  /** "Ablegen": its entries folded in – only the row itself shows */
  hidden: boolean
}

const COL = 285

function block(
  id: string,
  kind: BlockKind,
  column: number,
  y: number,
  extra: Partial<FlowBlock> = {}
): FlowBlock {
  return { id, kind, x: 24 + column * COL, y, status: "idle", ...extra }
}

function link(from: string, to: string, port: string): FlowLink {
  return { id: `${from}>${to}.${port}`, from, to, port }
}

export function presetFlow(id: FlowPreset | undefined): Flow {
  if (id === "schneiderei")
    return {
      // one photo feeds three blocks side by side; the folder collects them
      blocks: [
        block("foto", "person", 0, 300),
        block("raus", "herausloesen", 1, 24),
        block("stoff", "steckbrief", 1, 330),
        block("schnitt", "schnittmuster", 1, 620),
        // optional and slow (minutes on the processor): there, but switched off
        block("drei", "kleidung3d", 2, 620, { off: true }),
        block("mappe", "mappe", 3, 300),
      ],
      links: [
        link("foto", "raus", "bild"),
        // the fabric shows best on the real photo
        link("foto", "stoff", "bild"),
        // ChatGarment learned from photos of people wearing the clothes
        link("foto", "schnitt", "bild"),
        link("raus", "mappe", "bild"),
        link("schnitt", "mappe", "schnitt"),
        link("stoff", "mappe", "text"),
        link("schnitt", "drei", "schnitt"),
        link("stoff", "drei", "text"),
        link("drei", "mappe", "drei_d"),
      ],
    }
  if (id === "anprobe")
    return {
      blocks: [
        block("model", "person", 0, 24),
        block("teil", "kleidung", 0, 330),
        block("probe", "anprobe", 1, 150),
        block("szene", "szene", 2, 150, {
          prompt: "Helles Fotostudio, weicher Schatten, Werbefoto",
        }),
        block("clip", "video", 3, 150, {
          prompt:
            "Die Person dreht sich langsam zur Seite und lächelt, ruhige Kamerafahrt",
        }),
      ],
      links: [
        link("teil", "probe", "kleidung"),
        link("model", "probe", "person"),
        link("probe", "szene", "bild"),
        link("szene", "clip", "bild"),
      ],
    }
  if (id === "fotoserie")
    return {
      // the professor's "Sammelordner": one per thing that has to stay the same in every photo
      // the views alone in the first column: there may be many, the block grows downwards
      blocks: [
        block("ansichten", "ansichten", 0, 24),
        block("model", "sammelordner", 1, 24, { name: "Model" }),
        block("outfit", "sammelordner", 1, 444, { name: "Kleidung" }),
        block("raum", "sammelordner", 1, 864, { name: "Raum & Dinge" }),
        block("serie", "veredeln", 2, 300, { naehe: "nah" }),
      ],
      links: [
        link("ansichten", "serie", "ansichten"),
        link("model", "serie", "person"),
        link("outfit", "serie", "kleidung"),
        link("raum", "serie", "raum"),
      ],
    }
  return { blocks: [], links: [] }
}

/** A flow saved before the 3D garment existed gets one: right of its pattern block, fed by it and
    feeding the folder, switched on – nothing else in the flow changes, only the folder moves a
    column to the right when it would sit under the new block. A flow with one already stays as it is. */
export function withGarment3d(flow: Flow): Flow {
  if (flow.blocks.some((b) => b.kind === "kleidung3d")) return flow
  const schnitt = flow.blocks.find((b) => b.kind === "schnittmuster")
  if (!schnitt) return flow
  const mappe = flow.blocks.find((b) => b.kind === "mappe")
  const drei = block(newBlockId("kleidung3d"), "kleidung3d", 0, schnitt.y, {
    x: schnitt.x + COL,
  })
  return {
    ...flow,
    blocks: [
      ...flow.blocks.map((b) =>
        b === mappe && Math.abs(b.x - drei.x) < COL
          ? { ...b, x: drei.x + COL }
          : b
      ),
      drei,
    ],
    links: [
      ...flow.links,
      link(schnitt.id, drei.id, "schnitt"),
      ...(mappe ? [link(drei.id, mappe.id, "drei_d")] : []),
    ],
  }
}

/** A 3D block saved before it read the Steckbrief gets its link – when the flow has exactly one
    Steckbrief and the block's input is still free. */
export function withFabricLink(flow: Flow): Flow {
  const steckbriefe = flow.blocks.filter((b) => b.kind === "steckbrief")
  if (steckbriefe.length !== 1) return flow
  const fed = flow.blocks.filter(
    (b) =>
      b.kind === "kleidung3d" &&
      !flow.links.some((l) => l.to === b.id && l.port === "text")
  )
  return {
    ...flow,
    links: [
      ...flow.links,
      ...fed.map((b) => link(steckbriefe[0].id, b.id, "text")),
    ],
  }
}

export function newBlockId(kind: BlockKind): string {
  return `${kind}-${Date.now().toString(36)}`
}

/** Blocks in an order where each comes after everything feeding it (links forming a
    loop are left out at the end). */
export function runOrder(flow: Flow): FlowBlock[] {
  const incoming = new Map(flow.blocks.map((b) => [b.id, 0]))
  for (const l of flow.links) incoming.set(l.to, (incoming.get(l.to) ?? 0) + 1)
  const ready = flow.blocks.filter((b) => incoming.get(b.id) === 0)
  const order: FlowBlock[] = []
  while (ready.length) {
    const next = ready.shift()!
    order.push(next)
    for (const l of flow.links.filter((l) => l.from === next.id)) {
      const left = (incoming.get(l.to) ?? 0) - 1
      incoming.set(l.to, left)
      const target = flow.blocks.find((b) => b.id === l.to)
      if (left === 0 && target) ready.push(target)
    }
  }
  return order
}

/** Every block this one feeds, directly or further along the links. */
export function downstream(flow: Flow, blockId: string): Set<string> {
  const found = new Set<string>()
  const queue = [blockId]
  while (queue.length) {
    const id = queue.shift()!
    for (const l of flow.links)
      if (l.from === id && !found.has(l.to)) {
        found.add(l.to)
        queue.push(l.to)
      }
  }
  return found
}

/** What a block passes on (its photo, switched off or skipped): changed, everything after it is out of date. */
const FEEDS: (keyof FlowBlock)[] = ["image", "images", "off", "skip"]
/** What a block computes from: changed, its own result is out of date too. */
const OWN_INPUTS: (keyof FlowBlock)[] = [
  "prompt",
  "masse",
  "naht",
  "stoffe",
  "naehe",
  "licht",
  "weg",
  "staerke",
]

/** Would a link from → to close a loop? */
export function makesLoop(flow: Flow, from: string, to: string): boolean {
  const seen = new Set<string>()
  const walk = (id: string): boolean => {
    if (id === from) return true
    if (seen.has(id)) return false
    seen.add(id)
    return flow.links.filter((l) => l.from === id).some((l) => walk(l.to))
  }
  return walk(to)
}

type FlowState = {
  active: FlowId
  /** how long each kind of block took last time, in seconds (for the sidebar's progress bar) */
  durations: Partial<Record<BlockKind, number>>
  setDuration: (kind: BlockKind, seconds: number) => void
  flows: Record<FlowId, Flow>
  /** the workflows under the Fashion-Werkstatt, in the order they were made */
  entries: WorkshopEntry[]
  main: WorkshopMain
  setActive: (id: FlowId) => void
  change: (id: FlowId, change: (flow: Flow) => Flow) => void
  patchBlock: (id: FlowId, blockId: string, patch: Partial<FlowBlock>) => void
  reset: (id: FlowId) => void
  /** a new workflow (from a recipe or empty) – it opens right away; returns its id */
  addEntry: (entry: Omit<WorkshopEntry, "id">) => FlowId
  patchEntry: (id: FlowId, patch: Partial<WorkshopEntry>) => void
  /** the entry and its canvas go; the workshop's own canvas opens if it was open */
  removeEntry: (id: FlowId) => void
  patchMain: (patch: Partial<WorkshopMain>) => void
  /** Ergebnisse: a project's files as its ZIP, or unpacked as a normal folder in Downloads */
  packen: "zip" | "ordner"
  setPacken: (packen: "zip" | "ordner") => void
}

export const useFashionFlows = create<FlowState>()(
  persist(
    (set) => ({
      active: "schneiderei",
      entries: DEFAULT_ENTRIES,
      main: { title: "Fashion-Werkstatt", pinned: true, hidden: false },
      durations: {},
      setDuration: (kind, seconds) =>
        set((s) => ({ durations: { ...s.durations, [kind]: seconds } })),
      flows: {
        schneiderei: presetFlow("schneiderei"),
        anprobe: presetFlow("anprobe"),
        fotoserie: presetFlow("fotoserie"),
        [MAIN_FLOW]: presetFlow(undefined),
      },
      setActive: (active) => set({ active }),
      change: (id, change) =>
        set((s) => ({
          flows: {
            ...s.flows,
            [id]: change(s.flows[id] ?? presetFlow(undefined)),
          },
        })),
      patchBlock: (id, blockId, patch) =>
        set((s) => {
          const flow = s.flows[id]
          if (!flow) return {}
          const before = flow.blocks.find((b) => b.id === blockId)
          const changed = (key: keyof FlowBlock) =>
            !!before &&
            key in patch &&
            JSON.stringify(patch[key]) !== JSON.stringify(before[key])
          // another photo is another outfit: a fabric picked for the old one would dress it wrong
          const newPhoto = changed("image")
          // results made from the old photo (or prompt, measures …) go – "Fortsetzen" after a pause
          // would otherwise mix them with new ones. A block at work right now is left alone.
          const ownInput = OWN_INPUTS.some(changed)
          const stale =
            ownInput || FEEDS.some(changed)
              ? downstream(flow, blockId)
              : new Set<string>()
          if (ownInput) stale.add(blockId)
          const outdated = (b: FlowBlock): FlowBlock =>
            stale.has(b.id) && b.status !== "running" && b.status !== "question"
              ? {
                  ...b,
                  status: "idle",
                  result: undefined,
                  error: undefined,
                  progress: undefined,
                  job: undefined,
                }
              : b
          return {
            flows: {
              ...s.flows,
              [id]: {
                ...flow,
                blocks: flow.blocks.map((b) =>
                  b.id === blockId
                    ? { ...outdated(b), ...patch }
                    : newPhoto && b.kind === "kleidung3d" && b.stoffe
                      ? { ...outdated(b), stoffe: undefined }
                      : outdated(b)
                ),
              },
            },
          }
        }),
      reset: (id) =>
        set((s) => ({
          flows: {
            ...s.flows,
            [id]: presetFlow(s.entries.find((e) => e.id === id)?.preset),
          },
        })),
      addEntry: (entry) => {
        const id = `ablauf-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
        set((s) => ({
          entries: [...s.entries, { ...entry, id }],
          flows: { ...s.flows, [id]: presetFlow(entry.preset) },
          active: id,
        }))
        return id
      },
      patchEntry: (id, patch) =>
        set((s) => ({
          entries: s.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)),
        })),
      removeEntry: (id) =>
        set((s) => {
          const flows = { ...s.flows }
          delete flows[id]
          return {
            entries: s.entries.filter((e) => e.id !== id),
            flows,
            active: s.active === id ? MAIN_FLOW : s.active,
          }
        }),
      patchMain: (patch) => set((s) => ({ main: { ...s.main, ...patch } })),
      packen: "ordner",
      setPacken: (packen) => set({ packen }),
    }),
    {
      name: "ki.fashion-werkstatt.v3",
      storage: browserStorage(),
      // 1: the 3D garment – once, a saved "Foto → Schneiderei" gets the block (see withGarment3d)
      // 2: it reads the Steckbrief (see withFabricLink)
      version: 2,
      migrate: (stored, version) => {
        const state = stored as Partial<FlowState>
        try {
          if (version < 1 && state?.flows?.schneiderei)
            state.flows.schneiderei = withGarment3d(state.flows.schneiderei)
          if (version < 2 && state?.flows?.schneiderei)
            state.flows.schneiderei = withFabricLink(state.flows.schneiderei)
        } catch {
          // a flow in an unexpected shape stays as it was
        }
        return state as FlowState
      },
      // a reload never leaves a block glowing as if it still ran (or asking a question nobody waits
      // for): it was stopped there – "Fortsetzen" carries on. A block whose job the bridge still
      // computes stays running: the workshop takes the job up again (see FashionWorkshop)
      merge: (stored, current) => {
        const state = { ...current, ...(stored as Partial<FlowState>) }
        // a flow added since this browser saved its canvases (3D → Fotoserie) starts as its recipe –
        // but not one whose entry was deleted (saved with entries, without that one)
        const saved = (stored as Partial<FlowState>)?.entries
        const recipes = Object.fromEntries(
          Object.entries(current.flows).filter(
            ([id]) =>
              id === MAIN_FLOW || !saved || saved.some((e) => e.id === id)
          )
        )
        state.flows = { ...recipes, ...state.flows }
        for (const entry of state.entries)
          state.flows[entry.id] ??= presetFlow(entry.preset)
        if (
          state.active !== MAIN_FLOW &&
          !state.entries.some((e) => e.id === state.active)
        )
          state.active = MAIN_FLOW
        for (const flow of Object.values(state.flows))
          for (const b of flow.blocks)
            if (b.status === "question" || (b.status === "running" && !b.job)) {
              b.status = "paused"
              b.progress = undefined
              b.question = undefined
              b.job = undefined
            } else if (b.status === "running")
              b.progress = "wird wieder abgefragt …"
            else b.job = undefined
        return state
      },
    }
  )
)

/** What the workshop is doing right now – for the sidebar. Lives only in this tab. */
export type WorkshopRun = {
  /** the steps that compute in this run, and how many of them are through */
  total: number
  done: number
  /** the step running now: its job in the bridge's queue (whose progress the queue reports),
      or its own estimate from 0 to 1 for steps outside the queue */
  step: { id: string; requestId?: string; progress?: number } | null
  /** studio runs the workshop started – they belong to the workshop, not to "Bild" */
  runIds: string[]
  /** stops the run (the X on the sidebar row) */
  stop: () => void
}

export const useWorkshopRun = create<{ run: WorkshopRun | null }>(() => ({
  run: null,
}))

export function patchWorkshopRun(
  patch: (run: WorkshopRun) => Partial<WorkshopRun>
) {
  const run = useWorkshopRun.getState().run
  if (run) useWorkshopRun.setState({ run: { ...run, ...patch(run) } })
}
