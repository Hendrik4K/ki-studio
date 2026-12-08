"use client"

/**
 * Die Werkstatt-Leinwand: alle Abläufe mit Bausteinen (Fashion-Werkstatt, Lichtstudio, AI Studio,
 * Charakter-Sheet, Vergleiche, Blender Studio). Die Bausteine und fertigen Abläufe sind Daten in
 * lib/studio/fashion-flow.ts; hier wird gezeichnet und gerechnet.
 * Grobe Gliederung: ~330–1000 Konstanten und Helfer · ~1010 FashionWorkshop (wählt Leinwand oder eigene Seite)
 * · ~1110–5900 Workshop (Zustand, Aufträge an die Brücke, die Läufe je Baustein-Art – perform() und run() –,
 * Leinwand bearbeiten, Anzeige) · ~6060 BlockCard · ~7470 Dialoge · ~8700 Prompt-/Lichtzeilen · ~9060 Eingaben.
 * Sehr groß: nur gezielt mit grep lesen. Vorschläge zum Aufteilen: AUFRAEUMEN.md.
 */

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react"
import { createPortal } from "react-dom"
import {
  Aperture,
  ArrowLeft,
  Blocks,
  Box,
  Camera,
  Footprints,
  Check,
  ChevronDown,
  Clapperboard,
  Cpu,
  Download,
  Eraser,
  ExternalLink,
  FileText,
  FlaskConical,
  FolderOpen,
  Info,
  Layers,
  Loader2,
  Palette,
  Pause,
  PersonStanding,
  Play,
  Plus,
  RefreshCw,
  Rotate3d,
  RotateCcw,
  Ruler,
  Scissors,
  Search,
  Settings,
  Shirt,
  SkipForward,
  Sofa,
  Sparkles,
  Trash2,
  Undo2,
  User,
  Wand2,
  X,
  ZoomIn,
  Lamp,
  Lightbulb,
  Focus,
  IdCard,
  LayoutGrid,
  ImagePlus,
  Clock,
  ListPlus,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"

import {
  cancelBlenderModel,
  cancelGarment3d,
  cancelPattern,
  loadBlenderModelStatus,
  startBlenderModel,
  garment3dAction,
  getGenerationStatuses,
  loadGarment3dReady,
  loadGarment3dStatus,
  loadPatternStatus,
  makeProject,
  startGarment3d,
  startPattern,
  showLastSentWorkflow,
} from "@/generation/actions"
import type { GenerationStatus } from "@/generation/platform"
import { PromptFeld } from "@/components/studio/prompt-feld"
import { promptHilfeUngeprueft } from "@/lib/studio/prompt-hilfe"
import type { PromptHilfeKey } from "@/lib/studio/prompt-hilfe"
import { isStatusFault, unknownToBridge } from "@/generation/status-fault"
import { getModel } from "@/generation/catalog"
import type { GenerationPlane, MediaItem } from "@/generation/catalog"
import { groupMedia } from "@/generation/catalog/media-inputs"
import {
  translatesPrompt,
  usePromptLanguage,
} from "@/generation/stores/prompt-language"
import {
  AUFLOESUNGEN,
  BLENDER_MODELLE_ID,
  BLOCKS,
  portsOf,
  BLOCK_ORDER,
  RETIRED_BLOCKS,
  FORMATE,
  QUELLEN,
  FLOWS,
  MAIN_FLOW,
  NAEHE,
  accepts,
  fabricFromProfile,
  makesLoop,
  kreaOfRealismus,
  LICHT_KIS,
  LICHT_KI_STANDARD,
  fluxVeredeln,
  istFluxKi,
  LICHT_QUALITAETEN,
  lichtPixel,
  LICHT_STUFEN,
  modelHidden,
  naeheOfTreue,
  newBlockId,
  shotFromText,
  shotTexts,
  ablaufEinreihen,
  ablaufHerausnehmen,
  patchWorkshopRun,
  runOrder,
  useAblaufReihe,
  sceneLines,
  useFashionFlows,
  useWorkshopRun,
  type BlockJob,
  type BlockKind,
  type BlockQuestion,
  type BodyMeasures,
  type FabricChoice,
  type FabricGuess,
  type FabricPattern,
  type FabricProfile,
  type Flow,
  type FlowBlock,
  type FlowLink,
  type FlowId,
  type FolderResult,
  type Garment3dResult,
  type GarmentKind,
  type ModelRenderResult,
  type ModelShot,
  type Naehe,
  LICHT,
  type Licht,
  type SeriesLog,
  STAERKEN,
  WEGE,
  type Weg,
  type PatternResult,
  type PatternRoom,
  type PortType,
  type Aufloesung,
  type Format,
  type Quelle,
  type ModelChoice,
} from "@/lib/studio/fashion-flow"
import {
  kameraQuellenVon,
  lichtWahlVon,
  reihePromptVon,
  kreaVon,
  reiheVon,
  studioTeileVon,
} from "@/lib/studio/studio-reihen"
import {
  kettenFolgen,
  kettenLinie,
  kettenPort,
  kettenStandVon,
  modellLinien,
} from "@/lib/studio/kamera-kette"
import { downloadMedia } from "@/lib/studio/download-media"
import type { RunRecord } from "@/lib/studio/history"
import type { AssetLibraryItem, AssetSelection } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"
import { SystemGauges } from "@/components/studio/system-gauges"
import { Slider } from "@/components/ui/slider"

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

import type { CardAction } from "./generation-card"
import { GenerationDetailModal } from "./generation-detail"
import type { GenerationDetailRow } from "./generation-detail"
import { MarchingBorder } from "./marching-border"
import { WaveText } from "./wave-text"
import { AssetLibraryModal } from "./asset-library"
import { BlenderModelInput } from "./blender-model-block"
import {
  RoomInput,
  SHOTS_START,
  ShotsEditor,
  ShotsKiSchalter,
  ShotsModellSchalter,
} from "./shots-block"
import { KiBildBlock } from "./ki-bild-block"
import {
  AblaufBildMenue,
  bildMenueEinstellungen,
  bildMenueMedien,
} from "./ablauf-bild-menue"
import {
  KI_BILD_ARTEN,
  KI_BILD_VORLAGEN_SATZ,
  kiBildArt,
  kiBildAusgang,
  kiBildEigene,
  kiBildGross,
  kiBildModell,
  kiBildModellName,
  kiBildNamen,
  kiBildNeu,
  kiBildVorlagenMax,
  mitBildMenue,
  raumEinfarbig,
} from "@/lib/studio/ki-bild"
import {
  POSE_PUPPE_PROMPT,
  SHOTS_KI_FORMAT,
  SHOTS_KI_MODELL,
  portPflicht,
  portReihe,
  portUnbenutzt,
  portVersatz,
  portZeilen,
  blockUnbenutzt,
  shotKiPrompt,
  shotPlan,
  modellAnShots,
  shotsFigur,
  shotsKette,
  shotsKi,
  shotsKiCfg,
  shotsKiKey,
  shotsKiWerte,
  shotsKreaStaerke,
  shotsModellArt,
  shotsPoseArt,
} from "@/lib/studio/shots-ki"
import type { ShotsKiEingaenge } from "@/lib/studio/shots-ki"
import { ergebnisNamen, vergleichsBild } from "@/lib/studio/ergebnis-namen"
import { anotherWindowAtWork, runningHere } from "@/lib/studio/werkstatt-speicher"
import { lichtSetupKurz } from "@/lib/studio/licht-setup"
import { LichterKacheln, LiveKopf } from "./licht-panel"
import { dazFsk18 } from "./blender-modelle-daz"
import {
  Fsk18Bereich,
  Fsk18Ergebnis,
  Fsk18Sticker,
  useFsk18Zu,
} from "./fsk18"
import { useBlenderVorlagen, zeigtHaut } from "@/lib/studio/blender-vorlagen"
import {
  LightStagesEditor,
  lichtPromptVon,
  LightStagesGrid,
  LightStagesVergleich,
  LichtKiSchalter,
  NeuRendern,
  lichtKiKey,
  lichtKiName,
  lichtKiWerte,
  lichtNaehe,
  lichtVerfahren,
  lichtKrea,
  lichtKreaStaerke,
  lichtNeuNoetig,
  lichtNotiz,
  lichtSeite,
  naeheOfRealismus,
} from "./licht-stufen-block"
import {
  GW_FLOW,
  GW_ERGEBNIS_EVENT,
  GW_LIVE_BAUSTEINE,
  GwAnbindung,
  GwBaustein,
  GwLiveKopf,
  GwRenderKopf,
} from "./goldener-workflow"
import { CharakterBlatt, CharakterFelder, aktiveFelder, blattDetails } from "./charakter-bausteine"
import { STARTBILD_ZUSATZ } from "@/lib/studio/charakter-workflow"
import { BlenderModelle } from "./blender-modelle"
import {
  ReiheEditor,
  ReiheGrid,
  reiheFluxWeg,
  reiheKiKey,
  reiheKiWerte,
  reiheNeuNoetig,
} from "./studio-reihe-block"
import { portLagenMessen, usePortLagen } from "@/lib/studio/port-lagen"
import type { PortLagen } from "@/lib/studio/port-lagen"
import {
  KameraKetten,
  KameraWegEditor,
  ReiheSchalter,
} from "./kamera-weg-block"
import { BlendeEditor, BlendeInfo } from "./blenden-leiste"
import { KameraBogenEditor } from "./kamera-bogen-block"
import { ShotLiveKopf, ShotPlanerBlock } from "./shot-planer-block"
import {
  kameraFuerShot,
  KameraSkizzeEditor,
  StilEditor,
  stilSatz,
} from "./kamera-skizze-block"
import {
  hintergrundStaerke,
  kameraPrompt,
  shootingSchluessel,
  starkUnscharf,
} from "@/lib/studio/kamera-skizze"
import { useDropTarget } from "./tool-stage"
import {
  ProjectResult,
  ProjectsFolderButton,
  ProjectsView,
  RecentProjects,
  useProjects,
} from "./workshop-projects"
import { VORLAGE_GENAU_PROMPT } from "@/lib/studio/prompt-texte"

/**
 * Fashion-Werkstatt: building blocks on a canvas, joined by dotted links that one draws from
 * a block's output (right) to the next one's input (left). "Ablauf starten" runs them in
 * order – the working block glows, dots run along its links – using the studio's own image
 * tools, so every picture also lands in the gallery. Links can be loosened (click) and drawn
 * anew, blocks skipped or removed, so a flow runs either way round.
 */

const ICONS: Record<BlockKind, LucideIcon> = {
  person: User,
  kleidung: Shirt,
  herausloesen: Layers,
  freistellen: Eraser,
  anprobe: Wand2,
  szene: Sparkles,
  steckbrief: FileText,
  schnittmuster: Ruler,
  kleidung3d: Rotate3d,
  mappe: Scissors,
  video: Clapperboard,
  ansichten: Box,
  sammelordner: FolderOpen,
  veredeln: Camera,
  szenen: Clapperboard,
  fotoset: Rotate3d,
  blendermodell: PersonStanding,
  shots: Aperture,
  lichtstufen: Lightbulb,
  lichter: Lamp,
  studioreihe: Focus,
  kamerawandert: Footprints,
  objektivwechsel: Aperture,
  blende: Aperture,
  kamerabogen: Camera,
  raum: Sofa,
  gwpose: PersonStanding,
  gwraum: Sofa,
  gwkamera: Camera,
  gwposition: Footprints,
  gwlicht: Lamp,
  gwrender: Play,
  chfigur: User,
  chfelder: LayoutGrid,
  chblatt: IdCard,
  chshots: Camera,
  kibild: ImagePlus,
  kameraskizze: Rotate3d,
  stil: Palette,
}

/** how far the mouse wheel zooms the canvas out and in */
const ZOOM_MIN = 0.3
const ZOOM_MAX = 2
const WIDTH = 256
/** how much of the outermost block stays in view when the canvas is moved as far as it goes */
const VISIBLE = 120
/** pulling the canvas: how far the view may leave the outline of all blocks, in that outline's width
    and height, per side – half on each side, 200 % in all (Professor 20.11.2026, "200-fach") */
const PAN_UEBER = 0.5
/** a block held this close to the canvas' edge moves the view on – past the left or top edge,
    the canvas grows there */
const EDGE = 56
/** how far the view moves per frame with the pointer right at the edge */
const EDGE_STEP = 16
/** whether the list of building blocks is folded away into its bubble – per browser */
const FOLD_KEY = "ki.fashion-werkstatt.bausteine-eingeklappt"
/** how long each step of folding takes – as long as fw-einklappen and the canvas' slide
    (Professor 20.11.2026: slower, with a soft start and a soft stop) */
const FOLD_MS = 520
/** a block holding several pictures starts wider, so they show large enough uncut */
const WIDE = 272
/** how far a block with several pictures can be pulled wide */
const MAX_WIDTH = 640
/** The photos of a person or a garment ("Custom Bilder") sit like those of a Sammelordner: several
    can be dropped, the first one goes on as the block's picture. */
const FEW_PHOTOS = 9
const holdsMany = (kind: BlockKind) =>
  !!BLOCKS[kind].many || kind === "person" || kind === "kleidung"
/** the Blender-Modell block carries its preview and all shot settings */
const MODEL_WIDTH = 304
/** the Lichtstufen block shows its four pictures side by side – and the Lichter block above it
    its four lamps, in the same columns */
const LIGHT_WIDTH = 640
/** Objektiv wechselt: its bar (as wide as the Blender-Modell's) and the person big right of it */
const OBJEKTIV_WIDTH = 424
/** a Vergleich (Studio-Reihe) shows up to four variants in a row, Blender above KI */
const REIHE_WIDTH = 600
/** Goldener Workflow: its blocks hold maps, sliders and the live picture */
const GOLD_WIDTH: Partial<Record<BlockKind, number>> = {
  gwpose: 380,
  gwraum: 620,
  gwkamera: 620,
  gwposition: 620,
  gwlicht: 620,
  gwrender: 900,
}
/** Charakter-Sheet: the close-ups in two rows of four, the sheet (2 : 1) big enough to see */
const CHARAKTER_WIDTH: Partial<Record<BlockKind, number>> = {
  // Runde 5c W3: wider – the Vorlage row fits, the pictures get bigger
  chfelder: 600,
  chblatt: 520,
  // Shot-Planer (08.12.2026): oben Kamera, Liste und Live-Bild, darunter das 16:9-Blatt groß
  chshots: 2100,
}
/** KI-Bild (AI Studio): the big picture and, under it, the archive in four columns */
const KIBILD_WIDTH = 520
/** Raum, Andere Kleidung and Person with the picture menu (AI Studio, Runde 3: „etwa dreimal so
    breit“): the picture in use big, the others small beside and under it, the input bar over them */
const BILDMENUE_WIDTH = 1520
/** how narrow and how wide a block with the picture menu can be pulled */
const BILDMENUE_MIN = 720
const BILDMENUE_MAX = 2200
/** Shots (Runde 3): the model switch in the header, „Modell“ with its switch, the poses' grid */
const SHOTS_WIDTH = 520
/** Shooting: the 3D sketch of „Kamera & Schärfe“ and the words of „Stil & Ersetzen“ */
const KAMERASKIZZE_WIDTH = 1264
const STIL_WIDTH = 344
/** `flow`: a Raum or Sammelordner with the picture menu (AI Studio) is wide – its own width there is
    `wBild` (`w` stays the width of „Eigene Bilder“) */
const blockWidth = (b: FlowBlock | { kind: BlockKind; w?: number }, flow?: Flow) =>
  (flow && "id" in b && mitBildMenue(b, flow)
    ? (b.wBild ?? BILDMENUE_WIDTH)
    : undefined) ??
  b.w ??
  GOLD_WIDTH[b.kind] ??
  CHARAKTER_WIDTH[b.kind] ??
  (b.kind === "kibild"
    ? KIBILD_WIDTH
    : b.kind === "shots"
      ? SHOTS_WIDTH
      : b.kind === "kameraskizze"
        ? KAMERASKIZZE_WIDTH
        : b.kind === "stil"
          ? STIL_WIDTH
          : undefined) ??
  (holdsMany(b.kind)
    ? WIDE
    : b.kind === "objektivwechsel"
      ? // its bar and, right of it, the person big (Brennweiten-Studio)
        OBJEKTIV_WIDTH
      : b.kind === "blendermodell" ||
        b.kind === "kamerawandert" ||
        b.kind === "blende" ||
        b.kind === "kamerabogen"
      ? MODEL_WIDTH
      : b.kind === "lichtstufen" || b.kind === "lichter"
        ? LIGHT_WIDTH
        : b.kind === "studioreihe"
          ? REIHE_WIDTH
          : WIDTH)
const HEADER = 40
/** where the pointer holds a building block taken from the list: on its icon in the header */
const GRAB = { x: 24, y: 20 }
const ROW = 28
/** Einstell-Verbindungen (Hendrik 19.11.2026): a link that carries settings, not pictures, is
    orange like Blender's settings – line, its output and its input. Shared with the
    Brennweiten-Studio (its "Kamera-Weg"): add a port type here to make its links orange too. */
const EINSTELL_ORANGE = "#e87d0d"
const EINSTELL_TYPEN: ReadonlySet<string> = new Set([
  "licht",
  "kamera",
  "objektiv",
  "blende",
  "bogen",
  // Goldener Workflow: the scene from block to block
  "szene",
  // the Personen-Blender-Modell: a Blender module, its line orange too (Professor 20.11.2026)
  "modell",
  // Shooting: the camera of each shot and the look
  "aufnahme",
  "stil",
])

/** centre of port row i, from the block's top edge (1px border + header + 2px gap) */
const portY = (i: number) => 1 + HEADER + 2 + i * ROW + ROW / 2
/** Blocks whose ports sit beside their content (Hendrik 19.11.2026): the Vergleich (each input in the
    middle of its row of pictures) and the Kameraposition (its output beside „Aufnahmen“) – they mark
    the places (data-port-anker) and measure them, see lib/studio/port-lagen.ts. */
const SEITLICH: ReadonlySet<BlockKind> = new Set(["studioreihe", "kamerabogen"])
/** the measured places, when the block has them – otherwise its ports stay in their rows */
const seitlichVon = (kind: BlockKind, lagen: PortLagen | undefined) =>
  SEITLICH.has(kind) && !!lagen && Object.keys(lagen).length > 0
    ? lagen
    : undefined
/** where input i sits, from the block's top edge */
const inLage = (lagen: PortLagen | undefined, id: string, i: number) =>
  !lagen ? portY(i) : (lagen[id] ?? (lagen.modell ?? portY(0)) + i * ROW)
/** where the output sits */
const ausLage = (lagen: PortLagen | undefined) =>
  lagen?.["@aus"] ?? lagen?.modell ?? portY(0)

const TRY_ON =
  "The person from image 1 puts on the garment from image 2. Reproduce it faithfully – same cut, " +
  "length, color, fabric, pattern, print and details – fitted naturally to the body with realistic " +
  "folds; a short jacket stays short. It replaces only the garment it takes the place of, " +
  "completely: where that one was longer, show the person's own trousers or legs continuing " +
  "naturally – no leftover pieces of it. The person's trousers, shoes and every other piece of " +
  "clothing stay exactly as in image 1, in their own colors. Keep the face, hair, body, pose, " +
  "lighting and background of image 1."

const SCENE_DEFAULT = "Helles Fotostudio, weicher Schatten, Werbefoto"
const CLIP_DEFAULT =
  "Die Person bewegt sich leicht und lächelt, ruhige Kamerafahrt"
const CLIP_MODEL = "local-wan-2.2-5b"

/** "9:16", "16:9" or "1:1" – whichever fits the picture (the clip keeps its shape). */
function aspectOf(url: string): Promise<string> {
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = image
      resolve(h > 1.2 * w ? "9:16" : w > 1.2 * h ? "16:9" : "1:1")
    }
    image.onerror = () => resolve("16:9")
    image.src = url
  })
}

type Value = string | string[] | FabricProfile

function valueOf(block: FlowBlock): Value | undefined {
  if (block.off) return undefined
  // a Blender-Modell passes on its folder – the Shots block reads the model itself (see shotsRun)
  if (block.kind === "blendermodell")
    return block.modell?.pruefung ? block.modell.pfad : undefined
  // a Raum switched off gives no picture – the Shots block reads its colour itself; on „Beschreiben“
  // it passes on the big picture of its picture menu (Hendrik 22.11.2026)
  if (block.kind === "raum")
    return block.raumQuelle === "beschreiben"
      ? kiBildGross(block)?.url
      : block.raumAus
        ? undefined
        : block.image
  // a KI-Bild passes on its big picture – a Gegenstand all its starred ones (lib/studio/ki-bild.ts)
  if (block.kind === "kibild") return kiBildAusgang(block)
  // a Sammelordner "Beschreiben" passes on the picture Krea 2 made from its words – in the AI Studio
  // the big picture of its picture menu (Hendrik 22.11.2026)
  if (block.quelle === "beschreiben") {
    const made = block.kiBilder?.length
      ? kiBildGross(block)?.url
      : block.result?.bild
    if (!made) return undefined
    return BLOCKS[block.kind].many ? [made] : made
  }
  if (BLOCKS[block.kind].many)
    return block.images?.length ? block.images : undefined
  if (BLOCKS[block.kind].inputs.length === 0) return block.image
  return block.result?.bilder ?? block.result?.bild ?? block.result?.text
}

/** The pictures that arrived at an input: several, one, or none. */
function listOf(value: Value | undefined): string[] {
  if (typeof value === "string") return [value]
  return Array.isArray(value) ? value : []
}

/** Shots: what arrives at their inputs, for the block's notes on „AI-Modell“ (which Referenzbilder go
    along, which are left out) – several clothes count as one sheet, as in shotsKiRun. */
function shotsEingaenge(
  flow: Flow,
  block: FlowBlock
): ShotsKiEingaenge & {
  verbunden: Record<string, boolean>
  modell?: ModelChoice
} {
  const von = (port: string) => {
    const link = flow.links.find((l) => l.to === block.id && l.port === port)
    const from = link && flow.blocks.find((b) => b.id === link.from)
    return from && !from.off ? from : undefined
  }
  const bilder = (port: string) => {
    const from = von(port)
    return from ? listOf(valueOf(from)) : []
  }
  return {
    person: bilder("kiperson")[0],
    kleidung: bilder("kleidung")[0],
    raum: raumEinfarbig(von("raum")) ? undefined : bilder("raum")[0],
    gegenstaende: bilder("gegenstaende"),
    gegenstandNamen: kiBildNamen(von("gegenstaende"), bilder("gegenstaende")),
    // Punkt 23: the figure decides which poses and faces the Shots offer
    modell: von("modell")?.modell,
    verbunden: {
      modell: !!von("modell"),
      kiperson: !!von("kiperson"),
      gegenstaende: !!von("gegenstaende"),
    },
  }
}

/** Nahaufnahmen (Charakter-Sheet): the start picture its Figur gives – the first of its pictures. */
function charakterStart(flow: Flow, block: FlowBlock): string | undefined {
  const link = flow.links.find((l) => l.to === block.id && l.port === "figur")
  const from = link && flow.blocks.find((b) => b.id === link.from)
  return from ? listOf(valueOf(from))[0] : undefined
}

/** The Steckbrief that arrived at a text input – nothing else counts as one. */
function profileOf(value: Value | undefined): FabricProfile | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : undefined
}

/** Fotoserie: what each Sammelordner stands for – in this order they become @Bild2, @Bild3 … */
const SERIES_ROLES = ["person", "kleidung", "raum"] as const
type SeriesRole = (typeof SERIES_ROLES)[number]

/** One sentence per Sammelordner, German like the user's own words: the bridge translates the
    whole text once for the series (@Bild2 becomes "image 2"). `sheet`: several pictures on one
    sheet, `text`: what the user wrote into the Sammelordner. */
const SERIES_TEXT: Record<
  SeriesRole,
  (n: number, sheet: boolean, text: string) => string
> = {
  person: (n, sheet, text) =>
    `Die Person ist dieselbe wie auf @Bild${n}${sheet ? " (dieselbe Person aus mehreren Blickwinkeln)" : ""}: dasselbe Gesicht, dieselben Haare, dieselbe Figur${text ? ` – ${text}` : ""}.`,
  kleidung: (n, sheet, text) =>
    `Die Kleidung sieht genau so aus wie auf @Bild${n}${sheet ? " (dieselbe Kleidung aus mehreren Blickwinkeln)" : ""}: derselbe Schnitt, derselbe Stoff, dieselben Farben und Details${text ? ` – ${text}` : ""}.`,
  raum: (n, sheet, text) =>
    `Raum, Möbel und Gegenstände sehen genau so aus wie auf @Bild${n}${sheet ? " (mehrere Bilder davon)" : ""}${text ? ` – ${text}` : ""}.`,
}

/** A Sammelordner with words but no pictures yet: its words still count. */
/** The Sammelordner's name in the series' ZIP and its protocol. */
const SERIES_NAMES: Record<SeriesRole, string> = {
  person: "Model",
  kleidung: "Kleidung",
  raum: "Raum und Dinge",
}

const SERIES_WORDS: Record<SeriesRole, string> = {
  person: "Die Person",
  kleidung: "Die Kleidung",
  raum: "Raum und Gegenstände",
}

/** What a Sammelordner "Beschreiben" shows: what it feeds in the photo series, else what its name
    says – Gemma writes the picture for it (a room without people, a garment on its own …). */
type DescribeRole = SeriesRole | "frei"

function describeRole(flow: Flow, block: FlowBlock): DescribeRole {
  // a single photo of a person or of a garment says itself what it shows
  if (block.kind === "person" || block.kind === "chfigur") return "person"
  if (block.kind === "kleidung") return "kleidung"
  const port = flow.links.find(
    (l) =>
      l.from === block.id &&
      (SERIES_ROLES as readonly string[]).includes(l.port) &&
      flow.blocks.some(
        (b) =>
          b.id === l.to &&
          (b.kind === "veredeln" || b.kind === "szenen" || b.kind === "fotoset")
      )
  )?.port
  if (port) return port as SeriesRole
  const name = (block.name ?? "").toLowerCase()
  if (/raum|ding|ort|möbel|kulisse|set\b/.test(name)) return "raum"
  if (/kleid|outfit|look|mode|jacke|hose|rock|shirt/.test(name))
    return "kleidung"
  if (/model|person|frau|mann|gesicht/.test(name)) return "person"
  return "frei"
}

/** "Nähe zum Text" in the bridge's four steps (DESCRIBE_FREEDOM): how freely Gemma adds to the words. */
const CLOSENESS = [
  {
    upTo: 0.3,
    name: "frei",
    hint: "Gemma malt deine Idee frei weiter aus – Stil, Material, Licht und Stimmung.",
  },
  {
    upTo: 0.65,
    name: "ergänzt",
    hint: "Gemma behält alles, was du schreibst, und ergänzt passende Details wie Material, Licht und Blickwinkel.",
  },
  {
    upTo: 0.9,
    name: "nah",
    hint: "Gemma verbessert nur Rechtschreibung und Unklares und ergänzt Licht und Fotoqualität.",
  },
  {
    upTo: Infinity,
    name: "wörtlich",
    hint: "Nur deine Worte – sie werden bloß ins Englische übersetzt.",
  },
] as const
const closenessOf = (value: number) =>
  CLOSENESS.find((step) => value < step.upTo) ?? CLOSENESS[3]

/** What a described picture is made from – changed, it is made anew on the next run. */
const describedFrom = (b: FlowBlock) =>
  [
    b.prompt?.trim() ?? "",
    closenessOf(b.textnaehe ?? 0.5).name,
    b.format ?? "3D",
    b.aufloesung ?? "1 MP",
    // Figur (Charakter-Sheet): its Vorlagen go with the words
    ...(b.referenzen?.length ? [b.referenzen.join(",")] : []),
  ].join("|")

/** Does the described Sammelordner have to be painted (again)? */
const needsPainting = (b: FlowBlock) =>
  !!b.prompt?.trim() &&
  (!b.result?.bild || b.result.beschreibung?.aus !== describedFrom(b))

/** The bridge's answer to "beschreiben": Gemma's wording in German and English, or a note why the
    words were only translated. */
type Described = { deutsch?: string; englisch?: string; hinweis?: string }

/** width ÷ height of a picture (undefined when it does not load) */
function ratioOf(url: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () =>
      resolve(
        image.naturalHeight
          ? image.naturalWidth / image.naturalHeight
          : undefined
      )
    image.onerror = () => resolve(undefined)
    image.src = url
  })
}

/** Krea 2's shapes on this PC, as width ÷ height. */
const SHAPES: [string, number][] = [
  ["16:9", 16 / 9],
  ["4:3", 4 / 3],
  ["1:1", 1],
  ["3:4", 3 / 4],
  ["9:16", 9 / 16],
]

/** The shape of a described picture: its own choice, or "3D" – the nearest shape to the first 3D
    view of the series it feeds (nothing cut off, no black bars); without one a room is wide, a
    model or garment upright. */
async function shapeOf(flow: Flow, block: FlowBlock): Promise<string> {
  if (block.format && block.format !== "3D") return block.format
  for (const out of flow.links.filter((l) => l.from === block.id)) {
    const views = flow.links.find(
      (l) => l.to === out.to && l.port === "ansichten"
    )
    const from = views && flow.blocks.find((b) => b.id === views.from)
    const first = from ? listOf(valueOf(from))[0] : undefined
    const ratio = first ? await ratioOf(first) : undefined
    if (ratio)
      return SHAPES.reduce((best, shape) =>
        Math.abs(Math.log(shape[1] / ratio)) <
        Math.abs(Math.log(best[1] / ratio))
          ? shape
          : best
      )[0]
  }
  return describeRole(flow, block) === "raum" ? "16:9" : "3:4"
}

/** Fotoserie: a fresh random value for all its pictures. */
const newSeed = () => Math.floor(Math.random() * 2 ** 31)

function isFolder(value: unknown): value is FolderResult {
  const v = value as FolderResult | null
  return !!v && typeof v.pdf === "string" && typeof v.bild === "string"
}

/** The photo a flow started from: the nearest input block upstream (a person's photo first). */
function photoOf(flow: Flow, blockId: string): string | undefined {
  const seen = new Set<string>()
  const queue = [blockId]
  const found: FlowBlock[] = []
  while (queue.length) {
    const id = queue.shift()!
    for (const link of flow.links.filter((l) => l.to === id)) {
      if (seen.has(link.from)) continue
      seen.add(link.from)
      const from = flow.blocks.find((b) => b.id === link.from)
      if (!from) continue
      if (BLOCKS[from.kind].inputs.length === 0 && from.image) found.push(from)
      queue.push(from.id)
    }
  }
  return (found.find((b) => b.kind === "person") ?? found[0])?.image
}

/** All photos the flow started from (the folder shows every one): those of the nearest input blocks
    upstream, a person's first. */
function photosOf(flow: Flow, blockId: string): string[] {
  const seen = new Set<string>()
  const queue = [blockId]
  const found: FlowBlock[] = []
  while (queue.length) {
    const id = queue.shift()!
    for (const link of flow.links.filter((l) => l.to === id)) {
      if (seen.has(link.from)) continue
      seen.add(link.from)
      const from = flow.blocks.find((b) => b.id === link.from)
      if (!from) continue
      if (
        BLOCKS[from.kind].inputs.length === 0 &&
        !from.off &&
        (from.images?.length || from.image)
      )
        found.push(from)
      queue.push(from.id)
    }
  }
  const first = found.find((b) => b.kind === "person") ?? found[0]
  return first ? (first.images?.length ? first.images : [first.image!]) : []
}

function portCount(block: FlowBlock) {
  // Shots: „Modell“ and „KI-Person“ share one row (portZeilen)
  return Math.max(portZeilen(block), BLOCKS[block.kind].output ? 1 : 0)
}

function isFabric(value: unknown): value is FabricProfile {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as FabricProfile).teile)
  )
}

function isPattern(value: unknown): value is PatternResult {
  const pattern = value as PatternResult
  return (
    typeof value === "object" &&
    value !== null &&
    typeof pattern.bild === "string" &&
    typeof pattern.a4 === "string"
  )
}

function isModelRender(value: unknown): value is ModelRenderResult {
  const made = value as ModelRenderResult | null
  return !!made && Array.isArray(made.bilder) && made.bilder.length > 0
}

function isGarment3d(value: unknown): value is Garment3dResult {
  const garment = value as Garment3dResult
  return (
    typeof value === "object" &&
    value !== null &&
    typeof garment.bild === "string" &&
    Array.isArray(garment.teile)
  )
}

type PatternState = {
  status?: string
  schritt?: string
  sekunden?: number
  ergebnis?: unknown
  fehler?: string
  /** "failed" for lack of graphics memory: what the bridge measured */
  platz?: PatternRoom
  /** 3D-Kleidung: the bridge's own measure from 0 to 1 (frames simulated, then Blender) */
  fortschritt?: number
}

/** "5:12 min" */
function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} min`
}

/** How the user answers a block's question – or, asked for fabric, what they picked. */
type Answer =
  | "nochmal"
  | "ueberspringen"
  | { stoffe: Partial<Record<GarmentKind, FabricChoice>> }

/** Steps outside the bridge's queue: their progress bar runs on an estimate (seconds) –
    how long the same step took last time, at first this. */
const ESTIMATED: Partial<Record<BlockKind, number>> = { steckbrief: 120 }

/** Steps whose progress the bridge measures itself (the 3D garment: frames simulated). */
const OWN_PROGRESS: BlockKind[] = [
  "kleidung3d",
  "shots",
  "lichtstufen",
  "studioreihe",
]

/** The user chose to leave a step out: the block says why, the flow goes on without it. */
class SkippedStep extends Error {}

/** How long a job's status may stay unanswered (studio or bridge restarting, network gone) before
    the step gives up on it and cancels it – until then it is asked on, the job runs on there. */
const PATIENCE_MS = 3 * 60_000
/** Answers missed in a row before the block says it hears nothing – one is nothing to report. */
const QUIET_AFTER = 3
const NO_ANSWER = "Keine Antwort von der Brücke – frage weiter …"
const GAVE_UP = `Die Brücke hat ${PATIENCE_MS / 60_000} Minuten lang nicht geantwortet – der Schritt wurde abgebrochen.`

/** How a studio job ended, as the bridge tells it: its picture or clip, else why not.
    Still waiting or running: nothing. */
function endOf(
  status: GenerationStatus
): { url: string } | { error: string } | undefined {
  if (status.status === "completed") {
    const url = status.images?.[0]?.url ?? status.video?.url
    return url ? { url } : { error: "Ist nicht gelungen." }
  }
  if (status.status === "nsfw") return { error: "Vom Inhaltsfilter blockiert" }
  if (status.status === "canceled") return { error: "Abgebrochen" }
  if (status.status === "failed")
    return {
      error:
        typeof status.error === "string" && status.error
          ? status.error
          : "Ist nicht gelungen.",
    }
  return undefined
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** A new id for a bridge call that can be stopped (1–80 of [0-9A-Za-z_-], new for every call). */
const newAuftrag = () =>
  `werkstatt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

const messageOf = (caught: unknown) => {
  const text = caught instanceof Error ? caught.message : String(caught)
  // Runde 5d: a server action that broke off on the server comes back as React's „#441“
  // (Connection closed) – say it in words (the reason is in the log of ki-studio-oberflaeche)
  return /Minified React error #441|Connection closed/.test(text)
    ? "Der Studio-Server hat den Auftrag abgelehnt oder die Verbindung verloren – Grund im Protokoll der Oberfläche. Bitte noch einmal starten."
    : text
}

/** A call of the workshop that answers only when it is done (Gemma: up to two minutes) – through
    a route, not a server action, so it holds up no other action and can be stopped meanwhile. */
async function workshopCall(
  aktion:
    | "steckbrief"
    | "anprobe-text"
    | "mappe"
    | "sammelordner"
    | "ansichten"
    | "beschreiben"
    | "vorschlag"
    | "licht"
    | "charakter-blatt"
    | "charakter-details"
    | "schaerfe",
  body: Record<string, unknown>
): Promise<unknown> {
  const response = await fetch("/api/werkstatt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ aktion, ...body }),
  })
  const answer: unknown = await response.json().catch(() => null)
  if (!response.ok)
    throw new Error(
      (answer as { error?: string } | null)?.error ??
        `Die Anfrage an die Brücke ist gescheitert (${response.status}).`
    )
  return answer
}

/** Stops a job in the bridge – a queued request or a call sent with its `auftrag`. A route as
    well: as a server action it would wait behind the very call it stops. */
function cancelInBridge(auftrag: string) {
  void fetch("/api/abbrechen", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ auftrag }),
  }).catch(() => undefined)
}

/** What the browser and Next say in English, in German on the block. */
function reasonOf(caught: unknown): string {
  const said = messageOf(caught)
  if (/failed to fetch|fetch failed|networkerror|load failed/i.test(said))
    return "Keine Verbindung zum Studio – wurde es neu gestartet? Bitte noch einmal versuchen."
  if (/server components render|unexpected response/i.test(said))
    return "Die Brücke hat einen Fehler gemeldet – Näheres steht im Protokoll des Studios."
  if (/^invalid\b/i.test(said))
    return "Die Eingabe passt nicht (fehlt ein Bild?)."
  return said
}

type Linking = {
  from: string
  type: PortType
  x: number
  y: number
  /** started by a click (no drag): follows the pointer until the next click */
  sticky: boolean
}

/** A workflow whose canvas is not there (yet): nothing on it – one object, so the store's
    selector stays the same between renders. */
const EMPTY_FLOW: Flow = { blocks: [], links: [] }

type WorkshopProps = {
  records: RunRecord[]
  submit: (
    plane: GenerationPlane,
    /** the workflow it is made for – the gallery names it so */
    werkstatt?: RunRecord["werkstatt"]
  ) => Promise<RunRecord | null>
  cancel: (id: string) => Promise<void>
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
}

/** The workflows come from the KI-Studio on this PC (see werkstatt-speicher): the canvas opens
    once they arrived – never with the default recipes first. */
export function FashionWorkshop(props: WorkshopProps) {
  const golden = useFashionFlows((s) => s.active === GW_FLOW)
  const modelle = useFashionFlows((s) => s.active === BLENDER_MODELLE_ID)
  // Runde 6: while a workflow runs or waits, the canvas stays loaded (hidden behind the
  // Kleiderschrank) – its run goes on and knows itself again when one comes back
  const laeuft = useWorkshopRun((s) => s.run !== null)
  const wartet = useAblaufReihe((s) => s.reihe.length > 0)
  const loaded = useSyncExternalStore(
    (changed) => useFashionFlows.persist.onFinishHydration(changed),
    () => useFashionFlows.persist.hasHydrated(),
    () => false
  )
  if (!loaded)
    return (
      <div className="flex h-full items-center justify-center gap-2 text-q-body-sm-regular text-q-text-tertiary">
        <Loader2 className="size-4 animate-spin" />
        Abläufe werden geladen …
      </div>
    )
  // Runde 6: the canvas keeps its place in the tree for every workflow – switching to the Blender
  // Studio or the Kleiderschrank no longer builds it anew (that forgot a running workflow)
  return (
    <>
      {!modelle || laeuft || wartet ? (
        <div className={modelle ? "hidden" : "contents"}>
          <Workshop {...props} />
        </div>
      ) : null}
      {/* Hendrik's "Goldener Workflow": blocks on the canvas – what they share runs next to it */}
      {golden ? (
        <GwAnbindung
          records={props.records}
          // the KI-Render counts as the workflow's, out of the normal image history (Hendrik 21.11.2026)
          submit={(plane) =>
            props.submit(plane, { titel: "Blender Studio", icon: "crown" })
          }
          // Abbrechen in the Render stops its AI photo in the bridge too (Runde 4, 22.11.2026)
          cancel={props.cancel}
        />
      ) : null}
      {/* „Modelle Kleiderschrank“: the persons and their Vorlagen, a page of its own */}
      {modelle ? (
        <div className="h-full min-h-0 p-4">
          <BlenderModelle />
        </div>
      ) : null}
    </>
  )
}

const COMFY_ROHFORM_URL = `${process.env.NEXT_PUBLIC_COMFY_URL ?? "http://127.0.0.1:8188"}/?kistudio=1`

/** „ComfyUI-Rohform“: the bridge puts the workflow it last really sent to ComfyUI (API format,
    /prompt) into the ComfyUI window, whose extension ki-studio-workflow draws it as a graph.
    Same window as „Aktuellen Workflow anzeigen“ in the AI Studio. */
function ComfyRohform() {
  const [hint, setHint] = useState("")
  const show = async () => {
    let fehler: string | undefined
    try {
      fehler = (await showLastSentWorkflow()).fehler
    } catch {
      fehler = "Das Studio erreicht die Brücke gerade nicht."
    }
    if (fehler) {
      setHint(fehler)
      window.setTimeout(() => setHint(""), 6000)
      return
    }
    setHint("")
    const win = window.open("", "ki-studio-workflow")
    if (!win) return
    try {
      // a fresh window is still blank (same origin); an open ComfyUI window is another origin
      if (win.location.href === "about:blank") win.location.href = COMFY_ROHFORM_URL
    } catch {
      // already showing ComfyUI – its extension loads the workflow by itself
    }
    win.focus()
  }
  return (
    <span className="relative mr-3 flex shrink-0 items-center">
      <button
        type="button"
        onClick={() => void show()}
        title="Blick unter die Haube: der zuletzt an ComfyUI gesendete Workflow, genau so, wie ComfyUI ihn bekommen hat"
        className="text-q-body-sm-medium text-q-text-secondary underline underline-offset-4 transition-colors hover:text-primary"
      >
        ComfyUI-Rohform
      </button>
      {hint ? (
        <span className="absolute top-full right-0 z-50 mt-2 w-72 rounded-lg border border-white/10 bg-black/85 px-3 py-2 text-xs text-q-text-secondary backdrop-blur-md">
          {hint}
        </span>
      ) : null}
    </span>
  )
}

function Workshop({ records, submit, cancel, library, upload }: WorkshopProps) {
  const shownActive = useFashionFlows((s) => s.active)
  // Runde 6: a waiting workflow starts from the Warteschlange – for one moment the canvas works with
  // it (every step of a run keeps the workflow it began in), then shows again what is open
  const [startFlow, setStartFlow] = useState<FlowId | null>(null)
  const active = startFlow ?? shownActive
  const flow = useFashionFlows((s) => s.flows[active] ?? EMPTY_FLOW)
  const entry = useFashionFlows((s) => s.entries.find((e) => e.id === active))
  const { setActive, change, patchBlock, reset } = useFashionFlows()

  // Runde 6: the run lives in useWorkshopRun, not in this component – coming back to the canvas
  // (another area, the Blender Studio, the Kleiderschrank) it still shows „Anhalten“
  const running = useWorkshopRun((s) => s.run !== null)
  // Runde 6: workflows waiting for the running one (lib/studio/fashion-flow.ts, useAblaufReihe)
  const reihe = useAblaufReihe((s) => s.reihe)
  const platz = reihe.indexOf(active) + 1
  // Runde 5 Punkt 22 (Hendrik 26.11.2026): while a workflow runs, the others can be opened to look
  // at – their „Ablauf starten“ stays grey (one queue on the card), their blocks stay locked
  const laufFlow = useWorkshopRun((s) => s.run?.flow)
  const laeuftAnderswo = running && !!laufFlow && laufFlow !== active
  const laufName = useFashionFlows(
    (s) => s.entries.find((e) => e.id === laufFlow)?.title
  )
  // a flow stopped with "Anhalten": the big button says "Fortsetzen" instead of "Ablauf starten"
  const [pausedFlow, setPaused] = useState<FlowId | null>(null)
  // a reload forgets the state above, the stopped block keeps its red pause
  const paused =
    pausedFlow === active || flow.blocks.some((b) => b.status === "paused")
  const [linking, setLinking] = useState<Linking | null>(null)
  /** links just cut with the scissors: they open at the cut and fade, then go */
  const [cuts, setCuts] = useState<
    { id: string; d: string; x: number; y: number }[]
  >([])
  const [fabric, setFabric] = useState<FabricProfile | null>(null)
  // finished projects (folder PDF + ZIP); "Alle Projekte" shows them in place of the canvas
  const {
    projects,
    refresh: refreshProjects,
    remove: removeProject,
  } = useProjects()
  // Blender Studio: a finished render became a project – its Ergebnis box shows it (Runde 4, 22.11.2026)
  useEffect(() => {
    const neu = () => void refreshProjects()
    window.addEventListener(GW_ERGEBNIS_EVENT, neu)
    return () => window.removeEventListener(GW_ERGEBNIS_EVENT, neu)
  }, [refreshProjects])
  const [showProjects, setShowProjects] = useState(false)
  /** all workflow projects in place of the canvas (folder at the bottom left, „Alle Projekte“) */
  const openProjects = () => {
    setShowProjects(true)
    void refreshProjects()
  }
  // another workflow opened from the sidebar: its canvas, not the list of all projects
  const [shownFlow, setShownFlow] = useState(shownActive)
  if (shownFlow !== shownActive) {
    setShownFlow(shownActive)
    setShowProjects(false)
  }
  // after a run: bring its result into view once it is there
  const resultBox = useRef<HTMLDivElement>(null)
  const revealResult = useRef(false)
  const recordsRef = useRef(records)
  useEffect(() => {
    recordsRef.current = records
  }, [records])
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const stop = useRef(false)
  // calls without a job id that "Anhalten" lets go of at once (see stoppable)
  const onStop = useRef(new Set<() => void>())
  const job = useRef<string | null>(null)
  const patternJob = useRef<string | null>(null)
  const garmentJob = useRef<string | null>(null)
  const modelJob = useRef<string | null>(null)
  // the halt of the latest render: the run keeps its stop function for the sidebar's X, and an old
  // halt would cancel with an old list of runs that does not know the jobs started since
  const haltRef = useRef<() => void>(() => undefined)
  // 3D-Kleidung needs its own environment (~/ki-studio/kleidung3d) and Blender: what this PC lacks
  const [missing3d, setMissing3d] = useState<string[]>([])
  const missing3dRef = useRef<string[]>([])
  useEffect(() => {
    let alive = true
    loadGarment3dReady()
      .then((answer) => {
        const fehlt = (answer as { fehlt?: unknown }).fehlt
        const list = Array.isArray(fehlt)
          ? fehlt.filter((item): item is string => typeof item === "string")
          : []
        missing3dRef.current = list
        if (alive) setMissing3d(list)
      })
      .catch(() => {
        // the bridge is not reachable: every step says so when it runs
      })
    return () => {
      alive = false
    }
  }, [])
  const unavailable3d = missing3d.length
    ? `Auf diesem PC nicht eingerichtet – es fehlt ${missing3d.join(", ")}.`
    : undefined
  const answers = useRef(new Map<string, (answer: Answer) => void>())
  const setDuration = useFashionFlows((s) => s.setDuration)
  const plane = useRef<HTMLDivElement>(null)
  /** the scissors over a link: drawn in the canvas in the link's own colour, pulsing (Hendrik
      19.11.2026) – moved by hand, no React render for every pointer move */
  const schere = useRef<SVGGElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  // free room around the blocks, almost a whole view wide and high: the canvas moves in every
  // direction until only the edge of the outermost block still shows
  const pad = useRef<HTMLDivElement>(null)
  const [margin, setMargin] = useState({ x: 0, y: 0 })
  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const measure = () =>
      setMargin((m) => {
        const x = Math.max(0, box.clientWidth - VISIBLE)
        const y = Math.max(0, box.clientHeight - VISIBLE)
        return m.x === x && m.y === y ? m : { x, y }
      })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  // when the room changes (another window size), the blocks stay where they were on screen
  const placed = useRef({ x: 0, y: 0 })
  // the list of building blocks folded or unfolded: the canvas changes width at its left edge,
  // the blocks stay where they are on the screen (not where they are in the canvas)
  const keepPlace = useRef(false)
  // while the canvas grows or shrinks at its left edge (the list folding), every step keeps place
  const sliding = useRef(false)
  const slid = useRef(0)
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box) return
    box.scrollLeft +=
      keepPlace.current || sliding.current ? 0 : margin.x - placed.current.x
    box.scrollTop += margin.y - placed.current.y
    keepPlace.current = false
    placed.current = margin
  }, [margin])
  // the canvas grew to the left or top under a held block: the view moves along by the same
  // amount in the same frame, so nothing jumps on screen
  const grown = useRef({ x: 0, y: 0 })
  useLayoutEffect(() => {
    const box = scroller.current
    const g = grown.current
    if (!box || (!g.x && !g.y)) return
    grown.current = { x: 0, y: 0 }
    box.scrollLeft += g.x
    box.scrollTop += g.y
  })

  // the mouse wheel zooms the canvas (it no longer scrolls it – moving is done by dragging): the point
  // under the pointer stays where it is
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  const anchor = useRef<{
    u: { x: number; y: number }
    c: { x: number; y: number }
  } | null>(null)
  /** zoom to `next` around a point of the view (its distance from the view's top left corner) */
  const zoomTo = (next: number, around?: { x: number; y: number }) => {
    const box = scroller.current
    if (!box) return
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next))
    if (z === zoomRef.current) return
    const c = around ?? { x: box.clientWidth / 2, y: box.clientHeight / 2 }
    // where that point lies on the unscaled canvas
    anchor.current = {
      c,
      u: {
        x: (box.scrollLeft + c.x - margin.x) / zoomRef.current,
        y: (box.scrollTop + c.y - margin.y) / zoomRef.current,
      },
    }
    zoomRef.current = z
    setZoom(z)
  }
  useLayoutEffect(() => {
    const box = scroller.current
    const hold = anchor.current
    if (!box || !hold) return
    anchor.current = null
    box.scrollLeft = hold.u.x * zoom + margin.x - hold.c.x
    box.scrollTop = hold.u.y * zoom + margin.y - hold.c.y
  }, [zoom, margin])
  /** The view may leave the outline of all blocks (with the little blocks beside them and the result)
      by at most PAN_UEBER of its width and height on every side (Professor 20.11.2026, "200-fach" =
      200 % in all). The canvas itself starts at 0 and keeps a whole view of margin – with the blocks
      far from 0 (the Goldener Workflow's start at x 1569, room for the little blocks on the left)
      that was a long way into the void. Measured on screen, so the zoom is in it. Returns how far
      the content may move from where it is now: [least, most] per axis; null while hidden. */
  const grenze = () => {
    const box = scroller.current
    if (!box) return null
    const sicht = box.getBoundingClientRect()
    if (!sicht.width || !sicht.height) return null
    const umriss = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity }
    const teile = [
      ...(plane.current?.querySelectorAll<HTMLElement>(".group\\/block, [data-knoten]") ?? []),
      ...(resultBox.current ? [resultBox.current] : []),
    ]
      .map((teil) => teil.getBoundingClientRect())
      .filter((r) => r.width || r.height)
    for (const r of teile) {
      umriss.l = Math.min(umriss.l, r.left)
      umriss.t = Math.min(umriss.t, r.top)
      umriss.r = Math.max(umriss.r, r.right)
      umriss.b = Math.max(umriss.b, r.bottom)
    }
    if (!Number.isFinite(umriss.l)) return null
    const spanne = (vonA: number, bisA: number, vonS: number, bisS: number): [number, number] => {
      const extra = PAN_UEBER * (bisA - vonA)
      const a = vonS - (vonA - extra)
      const b = bisS - (bisA + extra)
      // a view bigger than the allowed room (zoomed out): the room stays inside the view instead.
      // And VISIBLE of the blocks stays in view – the old rule, now from the blocks, not from 0.
      const lo = Math.max(Math.min(a, b), vonS + VISIBLE - bisA)
      const hi = Math.min(Math.max(a, b), bisS - VISIBLE - vonA)
      return lo <= hi ? [lo, hi] : [Math.min(a, b), Math.max(a, b)]
    }
    /** moved by (x, y): does a block (or a little block, the result) still show – VISIBLE of it,
        or all of a smaller one? The outline alone may be empty where the view is (an L of blocks) */
    const zeigt = (x: number, y: number) =>
      teile.some(
        (r) =>
          Math.min(r.right + x, sicht.right) - Math.max(r.left + x, sicht.left) >=
            Math.min(VISIBLE, r.width) &&
          Math.min(r.bottom + y, sicht.bottom) - Math.max(r.top + y, sicht.top) >=
            Math.min(VISIBLE, r.height)
      )
    return {
      umriss,
      sicht,
      zeigt,
      x: spanne(umriss.l, umriss.r, sicht.left, sicht.right),
      y: spanne(umriss.t, umriss.b, sicht.top, sicht.bottom),
    }
  }
  // the window resized or zoomed (around a point far out): back inside the limit
  useLayoutEffect(() => {
    const box = scroller.current
    const g = grenze()
    if (!box || !g) return
    box.scrollLeft -= Math.min(g.x[1], Math.max(g.x[0], 0))
    box.scrollTop -= Math.min(g.y[1], Math.max(g.y[0], 0))
  }, [active, zoom, margin])
  const zoomAround = useRef(zoomTo)
  useEffect(() => {
    zoomAround.current = zoomTo
  })
  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const onWheel = (event: WheelEvent) => {
      // over something that scrolls itself (a list, a long text), the wheel scrolls that
      for (
        let el = event.target instanceof HTMLElement ? event.target : null;
        el && el !== box;
        el = el.parentElement
      ) {
        const overflow = getComputedStyle(el).overflowY
        if (
          (overflow === "auto" || overflow === "scroll") &&
          el.scrollHeight > el.clientHeight + 1
        )
          return
      }
      event.preventDefault()
      const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1
      const rect = box.getBoundingClientRect()
      zoomAround.current(
        zoomRef.current * Math.exp(-event.deltaY * lines * 0.0016),
        { x: event.clientX - rect.left, y: event.clientY - rect.top }
      )
    }
    box.addEventListener("wheel", onWheel, { passive: false })
    // Linux pastes the last selected text on a middle click – in the grid the middle
    // button only pans, so stop the paste (mouseup) and the scroll circle (mousedown)
    const noMiddlePaste = (event: MouseEvent) => {
      if (event.button === 1) event.preventDefault()
    }
    box.addEventListener("mousedown", noMiddlePaste, true)
    box.addEventListener("mouseup", noMiddlePaste, true)
    box.addEventListener("auxclick", noMiddlePaste, true)
    return () => {
      box.removeEventListener("wheel", onWheel)
      box.removeEventListener("mousedown", noMiddlePaste, true)
      box.removeEventListener("mouseup", noMiddlePaste, true)
      box.removeEventListener("auxclick", noMiddlePaste, true)
    }
  }, [])

  const point = (clientX: number, clientY: number) => {
    const rect = plane.current!.getBoundingClientRect()
    return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom }
  }
  // another workflow opens at its top left corner, as before the free room existed – the corner of
  // its blocks, not of the canvas: they need not start at 0 (the Goldener Workflow starts at x 1569,
  // the Tutorial Licht near 2800 – it opened in the void, Professor 20.11.2026)
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box) return
    box.scrollLeft = placed.current.x
    box.scrollTop = placed.current.y
    const g = grenze()
    if (!g) return
    box.scrollLeft += g.umriss.l - g.sicht.left - 48
    box.scrollTop += g.umriss.t - g.sicht.top - 48
  }, [active])

  // ---- running ----------------------------------------------------------------------

  /** The block's job from before a reload – the bridge still computes it: the step waits for
      that one instead of starting a second. */
  const keptJob = (blockId: string, art: BlockJob["art"]) => {
    const kept = useFashionFlows
      .getState()
      .flows[active].blocks.find((b) => b.id === blockId)?.job
    return kept?.art === art ? kept.id : undefined
  }
  const keepJob = (blockId: string, kept: BlockJob | undefined) =>
    patchBlock(active, blockId, { job: kept })

  /** A bridge call that answers only when it is done (Gemma's Steckbrief and try-on instruction,
      the folder): "Anhalten" lets go of it at once – the block stops, its answer is no longer
      waited for. Sent with an `auftrag`, the bridge is told to stop it too (it answers 400
      „Abgebrochen.“, which then counts as stopped, not as an error). */
  function stoppable<T>(work: Promise<T>, auftrag?: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const quit = () => {
        reject(new Error("Angehalten"))
        if (auftrag) cancelInBridge(auftrag)
      }
      if (stop.current) quit()
      else {
        onStop.current.add(quit)
        void work
          .then(resolve, reject)
          .finally(() => onStop.current.delete(quit))
      }
    })
  }

  /** Until a studio job is through. Its run in the history says so; when there is none (yet, or
      after reloading) or it failed, the bridge itself is asked – a status poll that failed (the
      studio restarting: "Failed to fetch") must not end a step the bridge still computes. */
  async function waitFor(blockId: string, requestId: string): Promise<string> {
    let asked = Date.now()
    let since: number | undefined
    let missed = 0
    for (;;) {
      if (stop.current) throw new Error("Angehalten")
      const record = recordsRef.current.find((r) => r.requestId === requestId)
      if (record?.status === "completed" && record.urls[0])
        return record.urls[0]
      // the canvas gone (its records no longer follow): the bridge is asked in any case
      if (
        (record?.status !== "running" || !mounted.current) &&
        Date.now() - asked >= 4000
      ) {
        asked = Date.now()
        const [answer] = await getGenerationStatuses({
          requestIds: [requestId],
        }).catch((caught: unknown) => [{ requestId, error: messageOf(caught) }])
        if (stop.current) throw new Error("Angehalten")
        if (answer && "status" in answer) {
          if (missed >= QUIET_AFTER)
            patchBlock(active, blockId, { progress: undefined })
          since = undefined
          missed = 0
          const end = endOf(answer.status)
          if (end && "url" in end) return end.url
          if (end) throw new Error(end.error)
        } else {
          const said = answer?.error ?? ""
          if (unknownToBridge(said)) throw new Error(said)
          since ??= Date.now()
          if (Date.now() - since > PATIENCE_MS) {
            cancelInBridge(requestId)
            throw new Error(GAVE_UP)
          }
          if (++missed >= QUIET_AFTER)
            patchBlock(active, blockId, { progress: NO_ANSWER })
        }
      }
      await pause(500)
    }
  }

  /** One status answer of a ChatGarment or 3D job. A failed call (the studio or the bridge
      restarting, the network gone) does not end the step: it is asked again – up to PATIENCE_MS,
      then the job is cancelled, else it would compute on unseen. */
  async function statusOf(
    blockId: string,
    load: () => Promise<unknown>,
    cancelJob: () => Promise<unknown>
  ): Promise<PatternState> {
    let since: number | undefined
    for (let missed = 1; ; missed++) {
      try {
        const answer = await load()
        // the bridge's own reason why asking failed (see status-fault) – handled as below
        if (isStatusFault(answer)) throw new Error(answer.fehler)
        return answer as PatternState
      } catch (caught) {
        if (stop.current) throw new Error("Angehalten")
        const said = messageOf(caught)
        if (unknownToBridge(said)) throw new Error(said)
        since ??= Date.now()
        if (Date.now() - since > PATIENCE_MS) {
          void cancelJob().catch(() => undefined)
          throw new Error(GAVE_UP)
        }
        if (missed >= QUIET_AFTER)
          patchBlock(active, blockId, { progress: NO_ANSWER })
        await pause(3000)
      }
    }
  }

  /** Shows the question on the block and waits for one of its buttons. */
  function ask(blockId: string, question: BlockQuestion): Promise<Answer> {
    patchBlock(active, blockId, {
      status: "question",
      question,
      progress: undefined,
    })
    return new Promise((resolve) => answers.current.set(blockId, resolve))
  }

  const answer = (blockId: string, choice: Answer) => {
    const resolve = answers.current.get(blockId)
    answers.current.delete(blockId)
    resolve?.(choice)
  }

  /** The current step's job in the bridge's queue: the sidebar shows its progress, and a studio
      run started here belongs to the workshop, not to "Bild". */
  const trackJob = (requestId: string, runId?: string) =>
    patchWorkshopRun((run) => ({
      step: run.step && { ...run.step, requestId },
      runIds: runId ? [...run.runIds, runId] : run.runIds,
    }))

  /** One ChatGarment job in the bridge's queue, until it is finished or failed. In the workshop
      the pattern has the card to itself: the bridge pauses ComfyUI and Ollama for it. */
  async function patternJobRun(
    blockId: string,
    url: string,
    options: { masse?: BodyMeasures; naht?: number; ablauf: FlowId }
  ): Promise<PatternState> {
    let id = keptJob(blockId, "schnitt")
    if (!id) {
      if (stop.current) throw new Error("Angehalten")
      const started = (await startPattern(url, true, options)) as {
        id?: string
      }
      if (!started?.id) throw new Error("ChatGarment konnte nicht starten.")
      id = started.id
      keepJob(blockId, { art: "schnitt", id })
    }
    const jobId = id
    patternJob.current = jobId
    trackJob(jobId)
    if (stop.current) haltRef.current() // stopped while it was starting: cancel it right away
    try {
      for (;;) {
        await pause(1500)
        const state = await statusOf(
          blockId,
          () => loadPatternStatus(jobId),
          () => cancelPattern(jobId)
        )
        if (state.status === "canceled" || stop.current)
          throw new Error("Angehalten")
        if (
          state.status === "completed" ||
          state.status === "failed" ||
          state.status === "permission"
        )
          return state
        patchBlock(active, blockId, {
          progress:
            (state.schritt ?? "läuft") +
            (state.sekunden ? ` · ${state.sekunden} s` : ""),
        })
      }
    } finally {
      patternJob.current = null
      keepJob(blockId, undefined)
    }
  }

  /** One 3D-Kleidung job: GarmentCode's cloth simulation on the processor, then Blender in the
      bridge's queue – until it is finished or failed. Its progress comes from the bridge. */
  async function garmentJobRun(
    blockId: string,
    body: Record<string, unknown>
  ): Promise<PatternState> {
    let id = keptJob(blockId, "kleidung3d")
    if (!id) {
      if (stop.current) throw new Error("Angehalten")
      const started = (await startGarment3d(body)) as { id?: string }
      if (!started?.id) throw new Error("Die 3D-Kleidung konnte nicht starten.")
      id = started.id
      keepJob(blockId, { art: "kleidung3d", id })
    }
    const jobId = id
    garmentJob.current = jobId
    if (stop.current) haltRef.current() // stopped while it was starting: cancel it right away
    try {
      for (;;) {
        await pause(2000)
        const state = await statusOf(
          blockId,
          () => loadGarment3dStatus(jobId),
          () => cancelGarment3d(jobId)
        )
        if (state.status === "canceled" || stop.current)
          throw new Error("Angehalten")
        if (state.status === "completed" || state.status === "failed")
          return state
        patchBlock(active, blockId, {
          progress:
            (state.schritt ?? "läuft") +
            (state.sekunden ? ` · ${clock(state.sekunden)}` : ""),
        })
        const value = state.fortschritt
        if (value !== undefined)
          patchWorkshopRun((run) => ({
            step: run.step && { ...run.step, progress: value },
          }))
      }
    } finally {
      garmentJob.current = null
      keepJob(blockId, undefined)
    }
  }

  /** One Blender-Modell job: Blender renders the shots in the bridge's GPU queue. */
  async function modelJobRun(
    blockId: string,
    body: Record<string, unknown>
  ): Promise<PatternState> {
    let id = keptJob(blockId, "modell")
    if (!id) {
      if (stop.current) throw new Error("Angehalten")
      const started = (await startBlenderModel(body)) as {
        id?: string
        fehler?: string
      }
      if (!started?.id)
        throw new Error(started?.fehler ?? "Blender konnte nicht starten.")
      id = started.id
      keepJob(blockId, { art: "modell", id })
    }
    const jobId = id
    modelJob.current = jobId
    if (stop.current) haltRef.current()
    try {
      for (;;) {
        await pause(1000)
        const state = await statusOf(
          blockId,
          () => loadBlenderModelStatus(jobId),
          () => cancelBlenderModel(jobId)
        )
        if (state.status === "canceled" || stop.current)
          throw new Error("Angehalten")
        if (state.status === "completed" || state.status === "failed")
          return state
        patchBlock(active, blockId, {
          progress:
            (state.schritt ?? "läuft") +
            (state.sekunden ? ` · ${clock(state.sekunden)}` : ""),
        })
        const value = state.fortschritt
        if (value !== undefined)
          patchWorkshopRun((run) => ({
            step: run.step && { ...run.step, progress: value },
          }))
      }
    } finally {
      modelJob.current = null
      keepJob(blockId, undefined)
    }
  }

  function tool(
    blockId: string,
    toolId: string,
    source: string,
    references: string[],
    prompt: string,
    translate: boolean,
    overrides: Record<string, unknown> = {},
    seed?: number
  ): Promise<string> {
    const item = (url: string, role: MediaItem["role"]): MediaItem => ({
      id: url,
      url,
      role,
      kind: "image",
    })
    return generate(
      blockId,
      `local-tool-${toolId}`,
      {
        source: [item(source, "source")],
        ...(references.length
          ? { reference: references.map((url) => item(url, "reference")) }
          : {}),
      },
      prompt,
      translate,
      overrides,
      seed
    )
  }

  /** One job of a studio model in the bridge's queue, with the model's default settings. */
  async function generate(
    blockId: string,
    modelId: string,
    media: GenerationPlane["media"],
    prompt: string,
    translate: boolean,
    overrides: Record<string, unknown> = {},
    /** a fixed random value (Fotoserie) – not a setting, the studio would drop it */
    seed?: number
  ): Promise<string> {
    const defaults = Object.fromEntries(
      Object.entries(getModel(modelId).settings).map(([key, field]) => [
        key,
        field.default,
      ])
    )
    let requestId = keptJob(blockId, "studio")
    if (!requestId) {
      if (stop.current) throw new Error("Angehalten")
      const record = await submit(
        {
          model: modelId,
          prompt: { text: prompt },
          media,
          settings: { ...defaults, ...overrides },
          translate,
          ...(seed !== undefined ? { seed } : {}),
        },
        // the gallery names the picture after this workflow, with its icon
        entry
          ? { titel: entry.title, icon: entry.icon }
          : { titel: useFashionFlows.getState().main.title, icon: "scissors" }
      )
      if (!record)
        throw new Error("Konnte nicht starten – läuft die ComfyUI-Brücke?")
      requestId = record.requestId
      keepJob(blockId, { art: "studio", id: requestId })
    }
    job.current = requestId
    trackJob(requestId, requestId)
    if (stop.current) haltRef.current() // stopped while it was starting: cancel it right away
    try {
      return await waitFor(blockId, requestId)
    } finally {
      job.current = null
      keepJob(blockId, undefined)
    }
  }

  /** The references of a series: one picture per Sammelordner (several pictures of one come
      together on a sheet) and the sentence that says what each shows. `base`: the number of
      pictures before them – the 3D view of a photo series is @Bild1, the first reference @Bild2;
      scenes have no view, their first reference is @Bild1. */
  async function gather(
    block: FlowBlock,
    input: Record<string, Value | undefined>,
    sources: Record<string, FlowBlock | undefined>,
    base: number
  ) {
    const references: string[] = []
    const sentences: string[] = []
    const vorlagen: SeriesLog["vorlagen"] = []
    for (const role of SERIES_ROLES) {
      const pictures = listOf(input[role])
      const from = sources[role]
      const text =
        from?.kind === "sammelordner" ? (from.prompt?.trim() ?? "") : ""
      if (!pictures.length) {
        if (text) sentences.push(`${SERIES_WORDS[role]}: ${text}.`)
        continue
      }
      let url = pictures[0]
      if (pictures.length > 1) {
        patchBlock(active, block.id, {
          progress: "legt die Bilder der Sammelordner zusammen",
        })
        const auftrag = newAuftrag()
        const sheet = (await stoppable(
          workshopCall("sammelordner", { urls: pictures, auftrag }),
          auftrag
        )) as { url?: string } | null
        if (!sheet?.url)
          throw new Error(
            "Die Bilder des Sammelordners ließen sich nicht zusammenlegen."
          )
        url = sheet.url
      }
      references.push(url)
      vorlagen.push({ rolle: SERIES_NAMES[role], url, text })
      sentences.push(
        SERIES_TEXT[role](references.length + base, pictures.length > 1, text)
      )
    }
    return { references, sentences, vorlagen }
  }

  /** Fotoserie: one photo per 3D view, all with the same references and the same random value.
      `made`: the photos of an interrupted run – it carries on after them. */
  async function series(
    block: FlowBlock,
    input: Record<string, Value | undefined>,
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const views = listOf(input.ansichten)
    if (!views.length)
      throw new Error("Bitte zuerst die 3D-Ansichten hinzufügen.")
    if (block.weg === "krea") return kreaSeries(block, views, sources, made)
    // FLUX.2 Klein takes four pictures: the view and one per Sammelordner – several pictures of
    // one Sammelordner come together on a sheet
    const { references, sentences, vorlagen } = await gather(
      block,
      input,
      sources,
      1
    )
    const extra = block.prompt?.trim()
    if (extra) sentences.push(extra)
    // kept on the block: a re-run or "Fortsetzen" gives matching pictures
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })
    const licht = block.licht ?? "wie 3D"
    const naehe = block.naehe ?? "nah"
    const protokoll: SeriesLog = {
      ansichten: views,
      vorlagen,
      prompt: sentences.join(" "),
      naehe,
      licht,
      seed,
      weg: "flux",
    }
    const done = made.slice(0, views.length)
    // Gemma says once for every view which way the person faces and how close it is – the bridge puts
    // it into each picture's instruction (front and back view look alike to the picture model). Without
    // Gemma the series runs without those sentences.
    if (done.length < views.length) {
      patchBlock(active, block.id, {
        progress: "Gemma schaut sich die Ansichten an",
      })
      const auftrag = newAuftrag()
      await stoppable(
        workshopCall("ansichten", { urls: views.slice(done.length), auftrag }),
        auftrag
      ).catch(() => null)
    }
    for (let i = done.length; i < views.length; i++) {
      if (stop.current) throw new Error("Angehalten")
      patchBlock(active, block.id, {
        progress: `Ansicht ${i + 1} von ${views.length}`,
      })
      done.push(
        await tool(
          block.id,
          "veredeln",
          views[i],
          references,
          sentences.join(" "),
          true,
          { naehe, licht },
          seed
        )
      )
      // shown while it works – and kept when it is stopped, "Fortsetzen" goes on from here
      patchBlock(active, block.id, {
        result: { bilder: [...done], bild: done[0], protokoll },
      })
    }
    return { bilder: done, bild: done[0], protokoll }
  }

  /** Shots: Blender renders the model once per line (camera read from the words), each render goes
      into its room (or before its colour). FLUX.2 Klein first makes the anchor – a photo of the whole
      figure from the front (a shot like that is its own anchor, else an extra render) – and then every
      other shot with the anchor as the person's reference: face, glasses and hair come from the same
      photo in every picture, close-ups included. Detail and portrait shots keep their tight framing.
      Krea 2 makes them more realistic if wanted. One random value for all; renders and anchor are
      kept, a stopped run carries on after the photos it has. */
  async function shotsRun(
    block: FlowBlock,
    input: Record<string, Value | undefined>,
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const modell = sources.modell?.modell
    if (!modell?.pruefung)
      throw new Error("Bitte zuerst im Blender-Modell einen Ordner wählen.")
    const texts = shotTexts({ shots: block.shots ?? SHOTS_START })
    if (!texts.length)
      throw new Error("Bitte zuerst mindestens einen Shot beschreiben.")
    const shots = texts.map(shotFromText)
    // pose and face: the Shots' own inputs (Hendrik 22.11.2026), else as the Blender-Modell had them
    const figur = shotsFigur(block, modell).render
    // the anchor: the first shot of the whole figure from the front at eye level – or one more render
    const ownAnchor = shots.findIndex(
      (s) => s.abstand === "ganz" && s.winkel === 0 && s.hoehe === "auge"
    )
    const anchorShot = {
      winkel: 0,
      hoehe: "auge" as const,
      abstand: "ganz" as const,
      licht: "studio" as const,
    }
    const room = sources.raum
    const off = raumEinfarbig(room)
    const raum = off ? undefined : listOf(input.raum)[0]
    // without a Raum block at all: before white
    const farbe = off ? (room?.farbe ?? "#ffffff") : "#ffffff"
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })

    // 1. Blender: every shot (and the anchor, if it is none of them) from the same model – kept
    //    while nothing it depends on changed
    const aufnahmen = ownAnchor >= 0 ? shots : [...shots, anchorShot]
    const key = JSON.stringify([
      modell.pfad,
      modell.blend,
      modelHidden(modell),
      aufnahmen,
      raum ?? farbe,
      ...(figur.pose ? [figur.pose] : []),
      ...(figur.dazPose ? [figur.dazPose] : []),
      ...(modell.farben ? [modell.farben] : []),
      ...(figur.mimik ? [figur.mimik] : []),
    ])
    const same = block.result?.modellKey === key
    // Runde 3: the picture model chosen at the top – photos (and the anchor) of another model go
    const ki = shotsKi(block)
    const kiKey = shotsKiKey(block)
    const gleicheKi = (block.result?.kiKey ?? JSON.stringify(["flux"])) === kiKey
    if (!gleicheKi) made = []
    let renders = same ? block.result?.modell : undefined
    if (!renders) {
      made = []
      patchBlock(active, block.id, { progress: "wartet auf Blender" })
      const answer = await modelJobRun(block.id, {
        pfad: modell.pfad,
        blend: modell.blend ?? modell.pruefung.blend,
        aufnahmen,
        ausblenden: modelHidden(modell),
        format: "4:5",
        qualitaet: "schnell",
        szene: { raum: raum ?? null, farbe },
        ...(figur.pose ? { pose: figur.pose } : {}),
        ...(figur.dazPose ? { daz_pose: figur.dazPose } : {}),
        ...(figur.mimik ? { mimik: figur.mimik } : {}),
        ...(modell.farben ? { farben: modell.farben } : {}),
      })
      if (answer.status !== "completed" || !isModelRender(answer.ergebnis))
        throw new Error(
          answer.fehler ?? "Blender hat keine Aufnahmen geliefert."
        )
      renders = answer.ergebnis
      patchBlock(active, block.id, {
        result: { modell: renders, modellKey: key, bilder: [], kiKey },
      })
    }
    const renderOf = (i: number) => renders!.bilder[i]!.url
    const anchorRender = renderOf(ownAnchor >= 0 ? ownAnchor : shots.length)

    // 2. the references after the shot's render (@Bild1): the anchor (not for the anchor itself),
    //    the room, other clothes – several pictures of the clothes on one sheet
    const extra: { url: string; sentence: (n: number) => string }[] = []
    if (raum)
      extra.push({
        url: raum,
        sentence: (n) =>
          `Der Raum sieht genau so aus wie auf @Bild${n}, die Person steht natürlich darin, mit passendem Licht und Schatten.`,
      })
    const clothes = listOf(input.kleidung)
    if (clothes.length) {
      let sheet = clothes[0]
      if (clothes.length > 1) {
        patchBlock(active, block.id, { progress: "legt die Kleidung zusammen" })
        const auftrag = newAuftrag()
        const joined = (await stoppable(
          workshopCall("sammelordner", { urls: clothes, auftrag }),
          auftrag
        )) as { url?: string } | null
        if (!joined?.url)
          throw new Error(
            "Die Bilder der Kleidung ließen sich nicht zusammenlegen."
          )
        sheet = joined.url
      }
      extra.push({
        url: sheet,
        sentence: (n) =>
          `Statt ihrer eigenen Kleidung trägt sie genau die Kleidung von @Bild${n}: derselbe Schnitt, derselbe Stoff, dieselben Farben und Details.`,
      })
    }
    const background = raum
      ? []
      : [
          `Einfarbiger, nahtloser Studiohintergrund in der Farbe ${farbe}, weiches Studiolicht.`,
        ]
    /** what a shot's words say about its framing – a close-up must not zoom out to show the face */
    const framing = (abstand: (typeof shots)[number]["abstand"]) =>
      abstand === "detail"
        ? "Eine Detailaufnahme: genau derselbe enge Bildausschnitt wie auf @Bild1 – nur Stoff, Knöpfe und Details, nicht weiter herausgezoomt, der Kopf ist nicht im Bild."
        : abstand === "nah"
          ? "Genau derselbe Bildausschnitt wie auf @Bild1 (Kopf und Oberkörper), nicht weiter herausgezoomt."
          : "Derselbe Bildausschnitt und dieselbe Perspektive wie auf @Bild1."
    const naeheFor = (abstand: (typeof shots)[number]["abstand"]) =>
      // a portrait keeps its framing and the anchor's face: always the closest
      abstand === "nah" ? "sehr nah" : naeheOfTreue(block.treue ?? 0.35)
    // Krea 2: the second pass after FLUX – or, with „Krea 2“ chosen at the top, the painter itself
    const krea = shotsKreaStaerke(block)

    /** one photo: FLUX.2 Klein from the render, the anchor (if given) and the other references */
    const photo = async (
      render: string,
      text: string,
      abstand: (typeof shots)[number]["abstand"],
      anchor: string | undefined,
      step: string
    ) => {
      const references = [
        ...(anchor ? [anchor] : []),
        ...extra.map((e) => e.url),
      ]
      const sentences = [
        "Mach aus @Bild1 ein echtes Foto.",
        anchor
          ? "Die Person ist genau dieselbe wie auf @Bild2: dasselbe Gesicht, dieselbe Frisur, dieselbe Brille und derselbe Schmuck, dieselbe Figur, dieselbe Kleidung."
          : "Dieselbe Person mit demselben Gesicht, derselben Frisur, derselben Figur und derselben Kleidung wie auf @Bild1.",
        ...extra.map((e, i) => e.sentence(i + (anchor ? 3 : 2))),
        ...background,
        framing(abstand),
        `Der Shot: ${text}.`,
      ]
      patchBlock(active, block.id, {
        progress: `${step} · ${LICHT_KIS[ki].name}`,
      })
      return tool(
        block.id,
        "veredeln",
        render,
        references,
        sentences.join(" "),
        true,
        {
          naehe: naeheFor(abstand),
          licht: "wie 3D",
          // FLUX.2 Klein (Runde 3): the fast distilled one – few steps, as in the Lichtstufen
          ...(ki === "flux2" ? { modell: "flux2", steps: 4 } : {}),
          // the settings of the chosen model changed by hand in the block (Hendrik 22.11.2026)
          ...shotsKiWerte(block),
        },
        seed
      )
    }
    const realer = async (url: string, text: string, step: string) => {
      if (!krea) return url
      patchBlock(active, block.id, {
        progress: `${step} · Krea 2 (Fotorealismus)`,
      })
      return generate(
        block.id,
        "local-krea-2",
        { source: [{ id: url, url, role: "source", kind: "image" }] },
        `${KREA_BASE} ${text}.`,
        true,
        { strength: krea },
        seed
      )
    }

    // Runde 3: „Krea 2“ chosen at the top – Krea 2 paints every render anew as a photo (no anchor:
    // the Blender doll keeps face and clothes the same); other clothes cannot go along (no references)
    if (ki === "krea") {
      const done = made.slice(0, shots.length)
      for (let i = done.length; i < shots.length; i++) {
        if (stop.current) throw new Error("Angehalten")
        const step = `Shot ${i + 1} von ${shots.length}`
        patchBlock(active, block.id, {
          progress: `${step} · Krea 2 (Stärke ${krea})`,
        })
        done.push(
          await generate(
            block.id,
            "local-krea-2",
            {
              source: [
                {
                  id: renderOf(i),
                  url: renderOf(i),
                  role: "source",
                  kind: "image",
                },
              ],
            },
            `${KREA_BASE} ${shots[i].abstand === "detail" ? "Fotorealistische Detailaufnahme von Stoff, Nähten und Knöpfen, echte Stoffstruktur, weiche Tiefenschärfe. " : "Krass inszenierter, fotorealistischer Mode-Shot mit echtem Licht, echter Haut, echten Haaren und echtem Stoff – kein 3D-Look. "}${texts[i]}.`,
            true,
            { ...shotsKiWerte(block), strength: krea },
            seed
          )
        )
        patchBlock(active, block.id, {
          result: {
            bilder: [...done],
            bild: done[0],
            modell: renders,
            modellKey: key,
            kiKey,
          },
        })
      }
      return { bilder: done, bild: done[0], modell: renders, modellKey: key, kiKey }
    }

    // 3. the anchor first – kept on the block, a re-run with the same renders (and the same model)
    //    needs no new one
    let anker = same && gleicheKi ? block.result?.anker : undefined
    if (!anker) {
      if (stop.current) throw new Error("Angehalten")
      anker = await photo(
        anchorRender,
        ownAnchor >= 0
          ? texts[ownAnchor]
          : "ganze Figur von vorne, ruhig stehend",
        "ganz",
        undefined,
        "Anker (ganze Figur)"
      )
      patchBlock(active, block.id, {
        result: { modell: renders, modellKey: key, bilder: [], anker, kiKey },
      })
    }

    // 4. one photo per shot – the anchor shot is the anchor itself, made more realistic
    const done = made.slice(0, shots.length)
    for (let i = done.length; i < shots.length; i++) {
      if (stop.current) throw new Error("Angehalten")
      const step = `Shot ${i + 1} von ${shots.length}`
      if (shots[i].abstand === "detail") {
        // a detail shows no face – the anchor is not needed. FLUX.2 Klein would paint the picture anew
        // and zoom out; Krea 2 keeps the render's tight framing and makes fabric and buttons real
        const staerke =
          Math.round((0.35 + 0.3 * (block.realismus ?? 0.3)) * 100) / 100
        patchBlock(active, block.id, {
          progress: `${step} · Krea 2 (Detail, Stärke ${staerke})`,
        })
        done.push(
          await generate(
            block.id,
            "local-krea-2",
            {
              source: [
                {
                  id: renderOf(i),
                  url: renderOf(i),
                  role: "source",
                  kind: "image",
                },
              ],
            },
            `${KREA_BASE} Fotorealistische Detailaufnahme von Stoff, Nähten und Knöpfen, echte Stoffstruktur, weiche Tiefenschärfe. ${texts[i]}.`,
            true,
            { strength: staerke },
            seed
          )
        )
      } else {
        const flux =
          i === ownAnchor
            ? anker
            : await photo(renderOf(i), texts[i], shots[i].abstand, anker, step)
        done.push(await realer(flux, texts[i], step))
      }
      patchBlock(active, block.id, {
        result: {
          bilder: [...done],
          bild: done[0],
          modell: renders,
          modellKey: key,
          anker,
          kiKey,
        },
      })
    }
    return {
      bilder: done,
      bild: done[0],
      modell: renders,
      modellKey: key,
      anker,
      kiKey,
    }
  }

  /** Shots with „AI-Modell“ (AI Studio, Schritt 2, 21.11.2026): no Blender – FLUX 3 Klein paints every
      shot from the KI-Person as Referenzbild, with the clothes (several on one sheet), the Gegenstände
      the words name with @1, @2 …, the room and – with „Blender-Pose“ – the grey mannequin of the
      shot's DAZ pose (made once per pose and kept on the block, like the Szenen). At most four
      Referenzbilder; what is more is left out (lib/studio/shots-ki.ts, the block tells which). One
      random value for all; a stopped run carries on after the photos it has. */
  async function shotsKiRun(
    block: FlowBlock,
    input: Record<string, Value | undefined>,
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const person = listOf(input.kiperson)[0]
    if (!person)
      throw new Error(
        "Bitte an den Eingang „KI-Person“ einen Baustein „KI-Bild“ (Art Person) anschließen und dort ein Bild erzeugen."
      )
    // the shots that count, each with its pose (by the shot's place in the list – empty ones left out)
    const posen = shotsPoseArt(block) === "blender"
    const zeilen = (block.shots ?? SHOTS_START)
      .map((text, i) => ({
        text: text.trim(),
        pose: posen ? (block.shotPosen?.[i] ?? null) : null,
      }))
      .filter((z) => z.text)
    if (!zeilen.length)
      throw new Error("Bitte zuerst mindestens einen Shot beschreiben.")
    // Runde 3: „Krea 2“ chosen at the top – FLUX 3 Klein paints, Krea 2 makes it photorealistic
    const krea = shotsKreaStaerke(block)
    // Runde 6: „Prompt-Treue“ sets FLUX 3 Klein's CFG (a CFG set by hand wins); not 1 – in the key, so
    // photos made with another one are not carried on
    const handWerte = shotsKiWerte(block)
    const cfg = typeof handWerte.cfg === "number" ? handWerte.cfg : shotsKiCfg(block)
    // Shooting: the camera of each shot and the look – a change in them means new photos
    const kameraBlock = sources.kamera && !sources.kamera.off ? sources.kamera : undefined
    const kameraVon = (i: number) =>
      kameraBlock ? kameraPrompt(kameraFuerShot(kameraBlock, i)) : undefined
    const stil = stilSatz(sources.stil)
    const shootingKey =
      kameraBlock || stil
        ? `-sh-${shootingSchluessel(kameraBlock?.kameraStaende, stil)}`
        : ""
    const kiKey =
      (krea ? `shots-ki-krea-${krea}` : "shots-ki") +
      (cfg !== 1 ? `-cfg-${cfg}` : "") +
      shootingKey
    // photos of a Blender run (or of another model) do not go on here
    if (block.result?.kiKey !== kiKey) made = []
    const room = sources.raum
    const off = raumEinfarbig(room)
    const raum = off ? undefined : listOf(input.raum)[0]
    const farbe = off ? (room?.farbe ?? "#ffffff") : "#ffffff"
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })
    const item = (url: string): MediaItem => ({
      id: url,
      url,
      role: "reference",
      kind: "image",
    })
    const settings = {
      aspectRatio: SHOTS_KI_FORMAT,
      resolution: "1 MP",
      // the settings of FLUX 3 Klein changed by hand in the block (Hendrik 22.11.2026)
      ...handWerte,
      ...(cfg !== 1 ? { cfg } : {}),
    }
    // the shots build on each other (Hendrik 22.11.2026): shot 1's picture keeps the scene
    const kette = shotsKette(block)

    // the clothes: several pictures on one sheet, so they take one place
    const clothes = listOf(input.kleidung)
    let kleidung = clothes[0]
    if (clothes.length > 1 && made.length < zeilen.length) {
      patchBlock(active, block.id, { progress: "legt die Kleidung zusammen" })
      const auftrag = newAuftrag()
      const joined = (await stoppable(
        workshopCall("sammelordner", { urls: clothes, auftrag }),
        auftrag
      )) as { url?: string } | null
      if (!joined?.url)
        throw new Error("Die Bilder der Kleidung ließen sich nicht zusammenlegen.")
      kleidung = joined.url
    }
    const ein: ShotsKiEingaenge = {
      person,
      kleidung,
      raum,
      gegenstaende: listOf(input.gegenstaende),
      gegenstandNamen: kiBildNamen(
        sources.gegenstaende,
        listOf(input.gegenstaende)
      ),
    }
    // pose picture → its grey mannequin (a pose used again needs no new one)
    const puppets: Record<string, string> = { ...block.puppen }

    const done = made.slice(0, zeilen.length)
    for (let i = done.length; i < zeilen.length; i++) {
      if (stop.current) throw new Error("Angehalten")
      const step = `Shot ${i + 1} von ${zeilen.length}`
      const { text, pose } = zeilen[i]
      const plan = shotPlan(
        text,
        pose?.bild,
        ein,
        undefined,
        kette && i > 0 ? done[0] : undefined
      )
      // several Gegenstände for one shot, more pictures than FLUX takes: they go on one sheet first
      const blattRef = plan.refs.find((r) => r.was === "gegenstaende")
      if (blattRef && !blattRef.url) {
        patchBlock(active, block.id, {
          progress: `${step} · legt die Gegenstände auf ein Blatt`,
        })
        const auftrag = newAuftrag()
        const sheet = (await stoppable(
          workshopCall("sammelordner", {
            urls: (blattRef.teile ?? []).map((t) => t.url),
            auftrag,
          }),
          auftrag
        )) as { url?: string } | null
        if (!sheet?.url)
          throw new Error("Die Gegenstände ließen sich nicht auf ein Blatt legen.")
        blattRef.url = sheet.url
      }
      const poseRef = plan.refs.find((r) => r.was === "pose")
      if (poseRef) {
        if (!puppets[poseRef.url]) {
          patchBlock(active, block.id, {
            progress: `${step} · macht aus der Pose eine Puppe`,
          })
          puppets[poseRef.url] = await generate(
            block.id,
            SHOTS_KI_MODELL,
            { reference: [item(poseRef.url)] },
            POSE_PUPPE_PROMPT,
            true,
            settings,
            seed
          )
          patchBlock(active, block.id, { puppen: { ...puppets } })
        }
      }
      patchBlock(active, block.id, { progress: `${step} · FLUX 3 Klein` })
      const gemalt = await generate(
        block.id,
        SHOTS_KI_MODELL,
        {
          reference: plan.refs.map((r) =>
            item(r === poseRef ? puppets[r.url] : r.url)
          ),
        },
        shotKiPrompt(text, plan, {
          farbe,
          spiegeln: pose?.spiegeln,
          kamera: kameraVon(i),
          stil,
          unscharf: kameraBlock ? starkUnscharf(kameraFuerShot(kameraBlock, i)) : false,
        }),
        true,
        settings,
        seed
      )
      // Shooting: FLUX copies the room sharp – the depth of field comes afterwards, like a lens: the
      // person cut out (Hintergrund entfernen) stays sharp, the bridge blurs the room behind her
      const staerke = kameraBlock ? hintergrundStaerke(kameraFuerShot(kameraBlock, i)) : 0
      let scharf = gemalt
      if (staerke >= 0.003) {
        if (stop.current) throw new Error("Angehalten")
        patchBlock(active, block.id, { progress: `${step} · Schärfentiefe` })
        const maske = await tool(block.id, "freistellen", gemalt, [], "", false)
        const fertig = (await workshopCall("schaerfe", { bild: gemalt, maske, staerke })) as {
          url?: string
        } | null
        if (fertig?.url) scharf = fertig.url
      }
      if (krea && stop.current) throw new Error("Angehalten")
      if (krea)
        patchBlock(active, block.id, {
          progress: `${step} · Krea 2 (Fotorealismus ${krea})`,
        })
      done.push(
        krea
          ? await generate(
              block.id,
              "local-krea-2",
              { source: [{ id: scharf, url: scharf, role: "source", kind: "image" }] },
              `${KREA_BASE} Krass inszenierter, fotorealistischer Mode-Shot mit echtem Licht, echter Haut, echten Haaren und echtem Stoff. ${text}.`,
              true,
              { strength: krea },
              seed
            )
          : scharf
      )
      // shown while it works – and kept when it is stopped, "Fortsetzen" goes on from here
      patchBlock(active, block.id, {
        result: { bilder: [...done], bild: done[0], kiKey },
      })
    }
    return { bilder: done, bild: done[0], kiKey }
  }

  /** Lichtstufen: Blender renders the figure four times from the same camera, one light more each
      time (Führungslicht, + Aufhelllicht, + Streiflicht, + Hintergrundlicht). With "Realismus der
      Figur" FLUX.2 Klein makes a photo of each (the render as source, all with one random value),
      then the bridge puts the light of the stage back on it – FLUX keeps the figure best but
      lights anew (comparison 19.11.2026). The renders are kept while the model and the framing
      stay; a stopped run carries on. */
  async function lightStagesRun(
    block: FlowBlock,
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const modell = sources.modell?.modell
    if (!modell?.pruefung)
      throw new Error("Bitte zuerst im Blender-Modell einen Ordner wählen.")
    // always head and shoulders – the close-up is not needed to compare the light (Hendrik 19.11.2026)
    const abstand = "portraet"
    const qualitaet = LICHT_QUALITAETEN[block.lichtQualitaet ?? "normal"]
    // an own size (gear in the Format row) takes the place of format and megapixels; an own shape
    // that of the format – its size follows from the resolution
    const verhaeltnis = block.lichtGroesse ? undefined : block.lichtVerhaeltnis
    const groesse =
      block.lichtGroesse ??
      (verhaeltnis ? lichtPixel(verhaeltnis, block.lichtMp ?? 1) : undefined)
    const format = groesse ? `${groesse[0]}:${groesse[1]}` : (block.lichtFormat ?? "4:5")
    const mp = groesse
      ? Math.round((groesse[0] * groesse[1]) / 10_000) / 100
      : (block.lichtMp ?? 1)
    const ki = block.lichtKi ?? LICHT_KI_STANDARD
    const shots: ModelShot[] = LICHT_STUFEN.map((stufe) => ({
      winkel: 0,
      hoehe: "auge",
      abstand,
      licht: stufe.licht,
    }))
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })
    // the Lichter block: only what differs from the standard (old runs keep their key)
    const lichter = lichtSetupKurz(sources.licht?.lichter ?? block.lichter)
    const key = JSON.stringify([
      modell.pfad,
      modell.blend,
      modelHidden(modell),
      shots,
      ...(lichter ? [lichter] : []),
      ...(modell.pose ? [modell.pose] : []),
      ...(modell.dazPose ? [modell.dazPose] : []),
      ...(modell.farben ? [modell.farben] : []),
      [format, mp, qualitaet.blender],
    ])
    // Krea 2: strength, steps and words from „Realismus“ (licht-stufen-block.tsx, Professor 20.11.2026)
    const krea = lichtKreaStaerke(block.realismus ?? 0)
    const kreaWeg = lichtKrea(block.realismus ?? 0)
    // which AI made the photos and how: photos made otherwise are not carried on
    const kiKey = lichtKiKey(block)
    let renders =
      block.result?.modellKey === key ? block.result.modell : undefined
    // „Neu rendern“: the project only goes on while Blender's pictures are used again
    const projekt = renders ? block.result?.projekt : undefined
    if (
      !renders ||
      block.result?.krea !== krea ||
      (block.result?.kiKey ?? kiKey) !== kiKey
    )
      made = []
    // what Blender gets – the same for the Clay pass of „neuer Mensch“ (Runde 6)
    const blenderAuftrag = {
      pfad: modell.pfad,
      blend: modell.blend ?? modell.pruefung.blend,
      aufnahmen: shots,
      ausblenden: modelHidden(modell),
      ...(groesse ? { groesse } : { format, mp }),
      qualitaet: qualitaet.blender,
      hintergrund: "grau",
      ...(lichter ? { lichter } : {}),
      ...(modell.pose ? { pose: modell.pose } : {}),
      ...(modell.dazPose ? { daz_pose: modell.dazPose } : {}),
      ...(modell.mimik ? { mimik: modell.mimik } : {}),
      ...(modell.farben ? { farben: modell.farben } : {}),
    }
    if (!renders) {
      patchBlock(active, block.id, { progress: "wartet auf Blender" })
      const answer = await modelJobRun(block.id, blenderAuftrag)
      if (answer.status !== "completed" || !isModelRender(answer.ergebnis))
        throw new Error(answer.fehler ?? "Blender hat keine Bilder geliefert.")
      renders = answer.ergebnis
    }
    const raw = renders.bilder.map((b) => b.url)
    // "wie in Blender": the renders are the result
    if (!krea)
      return {
        bilder: raw,
        bild: raw[0],
        modell: renders,
        modellKey: key,
        krea,
        ...(projekt ? { projekt } : {}),
      }
    patchBlock(active, block.id, {
      result: {
        modell: renders,
        modellKey: key,
        krea,
        kiKey,
        bilder: made,
        ...(projekt ? { projekt } : {}),
      },
    })
    const done = made.slice(0, raw.length)
    // Runde 6: the realism slider's way (FLUX only; Krea keeps its own) and how close FLUX starts
    const verfahren = istFluxKi(ki)
      ? lichtVerfahren(block.realismus ?? 0)
      : "bisher"
    const naehe = istFluxKi(ki)
      ? lichtNaehe(block.realismus ?? 0)
      : (naeheOfRealismus(block.realismus ?? 0) ?? "nah")
    const prompt = lichtPromptVon(block)
    const fluxWerte = {
      licht: "wie 3D",
      ...fluxVeredeln(ki, block.lichtQualitaet ?? "normal"),
      // the settings of FLUX Klein changed by hand in the block (Hendrik 22.11.2026)
      ...lichtKiWerte(block),
      resolution: `${mp} MP`,
    }
    // „neuer Mensch“ (s3): Blender renders the stages once more in Clay – grey, no skin or fabric, only
    // light, pose and framing for the AI. Kept with the result (felder „clay0“ …, under the render's key);
    // if it fails the stages' own renders stand in.
    let clay: string[] | undefined
    if (verfahren === "s3") {
      const alt = block.result?.felder
      const gemerkt =
        alt?.clayKey === key ? raw.map((_, i) => alt[`clay${i}`] ?? "") : []
      if (gemerkt.length && gemerkt.every(Boolean)) clay = gemerkt
      else {
        if (stop.current) throw new Error("Angehalten")
        patchBlock(active, block.id, { progress: "Blender rendert Clay (nur Licht)" })
        const antwort = await modelJobRun(block.id, {
          ...blenderAuftrag,
          ansicht: "clay",
        })
        if (
          antwort.status === "completed" &&
          isModelRender(antwort.ergebnis) &&
          antwort.ergebnis.bilder.length === raw.length
        )
          clay = antwort.ergebnis.bilder.map((b) => b.url)
      }
    }
    // Runde 6: Clay and the photo model ride along in the result (felder / startbild – not shown)
    const zusatz = (fotomodell?: string) => ({
      ...(clay
        ? {
            felder: {
              clayKey: key,
              ...Object.fromEntries(clay.map((url, i) => [`clay${i}`, url])),
            },
          }
        : {}),
      ...(fotomodell ? { startbild: fotomodell } : {}),
    })
    // „neuer Mensch“: ONE photo model from the brightest stage (all four lights, the most even), then
    // every stage is that person under the stage's light – the same human in all four pictures.
    // A run carried on keeps its photo model.
    let fotomodell: string | undefined =
      verfahren === "s3" && done.length ? block.result?.startbild : undefined
    if (verfahren === "s3" && !fotomodell && done.length < raw.length) {
      if (stop.current) throw new Error("Angehalten")
      patchBlock(active, block.id, {
        progress: `${LICHT_KIS[ki].name} · Fotomodell`,
        result: {
          modell: renders,
          modellKey: key,
          krea,
          kiKey,
          bilder: [],
          ...(projekt ? { projekt } : {}),
          ...zusatz(),
        },
      })
      fotomodell = await tool(
        block.id,
        "veredeln",
        raw[raw.length - 1],
        [],
        `${prompt} Weiches, gleichmäßiges Studiolicht von vorne.`,
        true,
        { ...fluxWerte, naehe: "frei", verfahren: "s3" },
        seed
      )
    }
    // Krea „fotorealistisch“: ONE photo from the brightest stage, every stage gets its light on it
    // (else Krea invents another person in the dark stage 1 – test 20.11.2026)
    let einFoto: string | undefined
    for (let i = done.length; i < raw.length; i++) {
      if (stop.current) throw new Error("Angehalten")
      const step = `Bild ${i + 1} von ${raw.length} (${LICHT_STUFEN[i].kurz.replace(/^\+ /, "")})`
      patchBlock(active, block.id, {
        progress: `${LICHT_KIS[ki].name} · ${step}`,
      })
      const quelle =
        ki === "krea" && kreaWeg.einFoto ? raw[raw.length - 1] : raw[i]
      const foto =
        ki === "krea"
          ? // Krea 2 starts from the Blender picture itself: the strength comes from "Realismus"
            (einFoto ??
            (await generate(
              block.id,
              "local-krea-2",
              {
                source: [
                  { id: quelle, url: quelle, role: "source", kind: "image" },
                ],
              },
              `${kreaWeg.basis} ${prompt} ${STUFEN_TEXT[kreaWeg.einFoto ? raw.length - 1 : i]}`,
              true,
              {
                strength: krea,
                steps: kreaWeg.schritte,
                // the settings of Krea 2 changed by hand in the block (Hendrik 22.11.2026)
                ...lichtKiWerte(block),
                aspectRatio: format,
                resolution: `${mp} MP`,
              },
              seed
            )))
          : fotomodell
            ? // „neuer Mensch“ (Runde 6): image 1 the stage in Clay (light, pose, framing), image 2
              // the photo model (who is photographed)
              await tool(
                block.id,
                "veredeln",
                clay?.[i] ?? raw[i],
                [fotomodell],
                `${prompt} ${STUFEN_TEXT[i]}`,
                true,
                { ...fluxWerte, naehe: "frei", verfahren: "multiref" },
                seed
              )
            : await tool(
                block.id,
                "veredeln",
                raw[i],
                [],
                `${prompt} ${STUFEN_TEXT[i]}`,
                true,
                {
                  naehe,
                  ...fluxWerte,
                  // Runde 6: s1/s2 – their own words in the bridge; „bisher“ sends nothing (old way)
                  ...(verfahren === "bisher" ? {} : { verfahren }),
                },
                seed
              )
      if (ki === "krea" && kreaWeg.einFoto) einFoto = foto
      if (stop.current) throw new Error("Angehalten")
      patchBlock(active, block.id, { progress: `Licht aus Blender · ${step}` })
      const licht = (await workshopCall("licht", {
        ki: foto,
        vorlage: raw[i],
        // on the one photo only the light's broad course – the render's edges would bring back
        // glare, necklace and earring as ghosts
        // Runde 6: „fotorealistisch“ and „neuer Mensch“ too – the fine transfer stamped the 3D face's
        // shading back on the photo
        ...((ki === "krea" && kreaWeg.weich) ||
        verfahren === "s2" ||
        verfahren === "s3"
          ? { weich: true }
          : {}),
      })) as { url?: string } | null
      done.push(licht?.url ?? foto)
      patchBlock(active, block.id, {
        result: {
          modell: renders,
          modellKey: key,
          krea,
          kiKey,
          bilder: [...done],
          ...(projekt ? { projekt } : {}),
          ...zusatz(fotomodell),
        },
      })
    }
    return {
      bilder: done,
      bild: done[0],
      modell: renders,
      modellKey: key,
      krea,
      kiKey,
      ...(projekt ? { projekt } : {}),
      ...zusatz(fotomodell),
    }
  }

  /** Vergleich (the professor's teaching studios, see lib/studio/studio-reihen.ts): Blender renders
      the figure once per variant of the series (focal length, shot size, aperture, camera height);
      with "Realismus der Figur" Krea 2 makes a photo of each, all with one random value, so only
      the variant differs. The renders are kept while model, series and choices stay; a stopped
      run carries on after the photos it has. */
  async function reiheRun(
    block: FlowBlock,
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const modell = sources.modell?.modell
    if (!modell?.pruefung)
      throw new Error("Bitte zuerst im Blender-Modell einen Ordner wählen.")
    const reihe = reiheVon(block)
    // Brennweiten-Studio: the series whose blocks are switched on, one after the other
    const flowNow = useFashionFlows.getState().flows[active]
    const teile = studioTeileVon(
      block,
      flowNow ? kameraQuellenVon(flowNow, block) : {}
    ).filter((t) => !t.aus)
    if (!teile.length)
      throw new Error(
        reihe.titel === "Tiefenschärfe"
          ? "Die Blende ist ausgeschaltet – bitte den Baustein „Blende“ einschalten."
          : "Beide Reihen sind ausgeschaltet – bitte „Kamera wandert“ oder „Objektiv wechselt“ einschalten."
      )
    const reiheAufbau = teile.map((t) => ({
      teil: t.teil,
      anzahl: t.varianten.length,
    }))
    const varianten = teile.flatMap((t) => t.varianten)
    const aufnahmen = varianten.map((v) => ({
      winkel: 0,
      hoehe: "auge",
      abstand: "ganz",
      licht: "studio",
      ...v.aufnahme,
    }))
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })
    const hintergrund = reihe.hintergrund ?? "grau"
    // Tutorial Kameraposition: the AI settings of the Lichtstufen (Qualität, Format/eigene Größe,
    // Auflösung) – the other studios keep their own format; since Runde 3 every one chooses its AI in
    // the header (FLUX.2 Klein, FLUX 3 Klein, Krea 2), with all its settings and the prompt
    const wieLicht = reihe.kiWie === "licht"
    // what was chosen in the block, else the series' kiVorgabe (Tiefenschärfe: Krea 2 Turbo, Fein)
    const lichtWahl = lichtWahlVon(block)
    const qualitaet = LICHT_QUALITAETEN[lichtWahl.lichtQualitaet]
    // an own size in pixels, or an own ratio at the chosen resolution (lichtPixel) – as in lightStagesRun
    const verhaeltnis =
      wieLicht && !block.lichtGroesse ? block.lichtVerhaeltnis : undefined
    const groesse = wieLicht
      ? (block.lichtGroesse ??
        (verhaeltnis ? lichtPixel(verhaeltnis, block.lichtMp ?? 1) : undefined))
      : undefined
    const format = groesse
      ? `${groesse[0]}:${groesse[1]}`
      : wieLicht
        ? (block.lichtFormat ?? reihe.format ?? "4:5")
        : (reihe.format ?? "4:5")
    const mp = groesse
      ? Math.round((groesse[0] * groesse[1]) / 10_000) / 100
      : (block.lichtMp ?? 1)
    const blenderQualitaet = wieLicht
      ? qualitaet.blender
      : (reihe.qualitaet ?? "schnell")
    // what was chosen in the header, else the series' kiVorgabe (classic series: Krea 2)
    const ki = lichtWahl.lichtKi
    const key = JSON.stringify([
      modell.pfad,
      modell.blend,
      modelHidden(modell),
      aufnahmen,
      hintergrund,
      format,
      reihe.pose ?? modell.pose ?? "",
      ...(modell.dazPose ? [modell.dazPose] : []),
      ...(modell.farben ? [modell.farben] : []),
      blenderQualitaet,
      reihe.raum ?? "",
      ...(wieLicht ? [[format, mp]] : []),
    ])
    const krea = kreaVon(block)
    // how close FLUX starts – and in the Kamerapositionen (kiVerfahren, Runde 6) the Licht-Studio's
    // way s1/s2/s3 for the realism; every other series keeps only its Nähe
    const fluxWeg = reiheFluxWeg(block)
    const naehe = fluxWeg.naehe
    const verfahren = istFluxKi(ki) ? fluxWeg.verfahren : undefined
    // which AI made the photos and how: photos made otherwise are not carried on (without an own
    // prompt or own settings the key of before – saved results stay valid)
    const kiKey = reiheKiKey(block)
    // the AI settings changed by hand in the block (Hendrik 22.11.2026, Runde 3)
    const kiWerte = reiheKiWerte(block)
    // the same frame as Blender's: 4:5 at 1.25 MP is exactly 1024 × 1280 (1 MP gave 896 × 1152,
    // about 2 % cut off at the edges – Brennweiten-Studio, 19.11.2026)
    const aufloesung = wieLicht
      ? `${mp} MP`
      : format === "4:5"
        ? "1.25 MP"
        : "1 MP"
    let renders =
      block.result?.modellKey === key ? block.result.modell : undefined
    // photos made from other renders or with another strength are not carried on
    if (
      !renders ||
      block.result?.krea !== krea ||
      block.result?.kiKey !== kiKey
    )
      made = []
    // what Blender gets – the same for the Clay pass of „neuer Mensch“ (Kamerapositionen, Runde 6)
    const blenderAuftrag = {
      pfad: modell.pfad,
      blend: modell.blend ?? modell.pruefung.blend,
      aufnahmen,
      ausblenden: modelHidden(modell),
      ...(groesse ? { groesse } : wieLicht ? { format, mp } : { format }),
      qualitaet: blenderQualitaet,
      hintergrund,
      ...((reihe.pose ?? modell.pose)
        ? { pose: reihe.pose ?? modell.pose }
        : {}),
      ...(modell.dazPose ? { daz_pose: modell.dazPose } : {}),
      ...(modell.mimik ? { mimik: modell.mimik } : {}),
      ...(modell.farben ? { farben: modell.farben } : {}),
      // the figure stands in this room (bridge: MODELL_RAEUME) – without the file it keeps the HDR
      ...(reihe.raum ? { raum: reihe.raum } : {}),
    }
    if (!renders) {
      patchBlock(active, block.id, {
        progress: "wartet auf Blender",
        result: undefined,
      })
      const answer = await modelJobRun(block.id, blenderAuftrag)
      if (answer.status !== "completed" || !isModelRender(answer.ergebnis))
        throw new Error(answer.fehler ?? "Blender hat keine Bilder geliefert.")
      renders = answer.ergebnis
    }
    const raw = renders.bilder.map((b) => b.url)
    // "wie in Blender": the renders are the result
    if (!krea)
      return {
        bilder: raw,
        bild: raw[0],
        modell: renders,
        modellKey: key,
        krea,
        reiheAufbau,
      }
    patchBlock(active, block.id, {
      result: {
        modell: renders,
        modellKey: key,
        krea,
        kiKey,
        bilder: made,
        reiheAufbau,
      },
    })
    const done = made.slice(0, raw.length)
    // „neuer Mensch“ (s3, Kamerapositionen – as in the Lichtstudio's lightStagesRun): Blender renders the
    // positions once more in Clay (only light, pose, framing), FLUX makes ONE photo model from the
    // eye-level picture, then every position is that person („multiref“). Clay and the photo model ride
    // along in the result (felder / startbild); without Clay the renders stand in.
    let clay: string[] | undefined
    let fotomodell: string | undefined
    if (verfahren === "s3" && done.length < raw.length) {
      const alt = block.result?.felder
      const gemerkt =
        alt?.clayKey === key ? raw.map((_, i) => alt[`clay${i}`] ?? "") : []
      if (gemerkt.length && gemerkt.every(Boolean)) clay = gemerkt
      else {
        if (stop.current) throw new Error("Angehalten")
        patchBlock(active, block.id, {
          progress: "Blender rendert Clay (nur Licht)",
        })
        const antwort = await modelJobRun(block.id, {
          ...blenderAuftrag,
          ansicht: "clay",
        })
        if (
          antwort.status === "completed" &&
          isModelRender(antwort.ergebnis) &&
          antwort.ergebnis.bilder.length === raw.length
        )
          clay = antwort.ergebnis.bilder.map((b) => b.url)
      }
      fotomodell = done.length ? block.result?.startbild : undefined
      if (!fotomodell) {
        if (stop.current) throw new Error("Angehalten")
        // the picture closest to eye level: the face is seen best there
        const auge = aufnahmen.reduce(
          (best, a, i) =>
            Math.abs(a.neigung ?? 0) < Math.abs(aufnahmen[best].neigung ?? 0)
              ? i
              : best,
          0
        )
        patchBlock(active, block.id, {
          progress: `${LICHT_KIS[ki].name} · Fotomodell`,
        })
        fotomodell = await tool(
          block.id,
          "veredeln",
          raw[auge],
          [],
          `${reihePromptVon(block)} Weiches, gleichmäßiges Studiolicht von vorne.`,
          true,
          {
            licht: "wie 3D",
            ...fluxVeredeln(ki, lichtWahl.lichtQualitaet),
            ...kiWerte,
            resolution: aufloesung,
            naehe: "frei",
            verfahren: "s3",
          },
          seed
        )
      }
    }
    const zusatz = {
      ...(clay
        ? {
            felder: {
              clayKey: key,
              ...Object.fromEntries(clay.map((url, i) => [`clay${i}`, url])),
            },
          }
        : {}),
      ...(fotomodell ? { startbild: fotomodell } : {}),
    }
    for (let i = done.length; i < raw.length; i++) {
      if (stop.current) throw new Error("Angehalten")
      const schritt = `Bild ${i + 1} von ${raw.length} (${varianten[i]?.kurz ?? ""})`
      // the block's prompt (else KREA_BASE and the series' kiBasis), then the variant's own words
      const worte = [reihePromptVon(block), varianten[i]?.kiText]
        .filter(Boolean)
        .join(" ")
      if (wieLicht || istFluxKi(ki)) {
        // as in the Lichtstufen: FLUX 3 Klein paints the photo, then the bridge puts Blender's light
        // back on it – or Krea 2 Turbo starts from the render (at most the series' kiMax)
        patchBlock(active, block.id, {
          progress: `${LICHT_KIS[ki].name} · ${schritt}`,
        })
        const foto =
          ki === "krea"
            ? await generate(
                block.id,
                "local-krea-2",
                {
                  source: [
                    { id: raw[i], url: raw[i], role: "source", kind: "image" },
                  ],
                },
                worte,
                true,
                {
                  ...kiWerte,
                  strength: krea,
                  aspectRatio: format,
                  resolution: aufloesung,
                },
                seed
              )
            : fotomodell
              ? // „neuer Mensch“: image 1 the position in Clay, image 2 the photo model
                await tool(
                  block.id,
                  "veredeln",
                  clay?.[i] ?? raw[i],
                  [fotomodell],
                  worte,
                  true,
                  {
                    licht: "wie 3D",
                    ...fluxVeredeln(ki, lichtWahl.lichtQualitaet),
                    ...kiWerte,
                    resolution: aufloesung,
                    naehe: "frei",
                    verfahren: "multiref",
                  },
                  seed
                )
              : await tool(
                  block.id,
                  "veredeln",
                  raw[i],
                  [],
                  worte,
                  true,
                  {
                    naehe,
                    licht: "wie 3D",
                    ...fluxVeredeln(ki, lichtWahl.lichtQualitaet),
                    ...kiWerte,
                    resolution: aufloesung,
                    // Runde 6: s1/s2 – their own words in the bridge (Kamerapositionen only)
                    ...(verfahren ? { verfahren } : {}),
                  },
                  seed
                )
        if (stop.current) throw new Error("Angehalten")
        let fertig = foto
        if (istFluxKi(ki)) {
          patchBlock(active, block.id, {
            progress: `Licht aus Blender · ${schritt}`,
          })
          // the bridge checks first whether photo and render lie on each other (else a ghost head):
          // fine, only the light's broad course, or none. With s2/s3 at most the broad course – the
          // fine transfer would stamp the 3D face's shading back on the photo (as in the Lichtstudio)
          const licht = (await workshopCall("licht", {
            ki: foto,
            vorlage: raw[i],
            ...(verfahren === "s2" || verfahren === "s3"
              ? { hoechstensWeich: true }
              : {}),
          })) as { url?: string } | null
          fertig = licht?.url ?? foto
        }
        done.push(fertig)
        patchBlock(active, block.id, {
          result: {
            modell: renders,
            modellKey: key,
            krea,
            kiKey,
            bilder: [...done],
            reiheAufbau,
            ...zusatz,
          },
        })
        continue
      }
      patchBlock(active, block.id, {
        progress: `Krea 2 · ${schritt}`,
      })
      done.push(
        await generate(
          block.id,
          "local-krea-2",
          { source: [{ id: raw[i], url: raw[i], role: "source", kind: "image" }] },
          worte,
          true,
          // the same frame as Blender's (aufloesung)
          {
            ...kiWerte,
            strength: krea,
            aspectRatio: format,
            resolution: aufloesung,
          },
          seed
        )
      )
      patchBlock(active, block.id, {
        result: {
          modell: renders,
          modellKey: key,
          krea,
          ...(kiKey ? { kiKey } : {}),
          bilder: [...done],
          reiheAufbau,
        },
      })
    }
    return {
      bilder: done,
      bild: done[0],
      modell: renders,
      modellKey: key,
      krea,
      kiKey,
      reiheAufbau,
      ...zusatz,
    }
  }

  /** "Person → Fotoset": FLUX.2 Klein makes a character sheet from the photos of the person – front,
      side, back, three-quarter view and the face. With clothes, their picture comes as the second
      reference. Several photos of one Sammelordner come together on a sheet first. */
  async function characterSheet(
    block: FlowBlock,
    input: Record<string, Value | undefined>
  ): Promise<FlowBlock["result"]> {
    const sheetOf = async (pictures: string[]) => {
      if (pictures.length < 2) return pictures[0]
      patchBlock(active, block.id, {
        progress: "legt die Bilder zusammen",
      })
      const auftrag = newAuftrag()
      const sheet = (await stoppable(
        workshopCall("sammelordner", { urls: pictures, auftrag }),
        auftrag
      )) as { url?: string } | null
      if (!sheet?.url)
        throw new Error("Die Bilder ließen sich nicht zusammenlegen.")
      return sheet.url
    }
    const person = listOf(input.person)
    if (!person.length)
      throw new Error("Bitte zuerst Fotos der Person hinzufügen.")
    const clothes = listOf(input.kleidung)
    const references = [await sheetOf(person)]
    if (clothes.length) references.push(await sheetOf(clothes))
    const extra = block.prompt?.trim()
    const prompt = [
      // the sheet tool treats a second picture as another view of the character – this says what it is
      ...(clothes.length
        ? [
            "Das zweite Bild zeigt nur die Kleidung, keine weitere Ansicht der Figur: die Figur trägt genau diese Kleidung – derselbe Schnitt, Stoff und dieselben Farben.",
          ]
        : []),
      ...(extra ? [extra] : []),
    ].join(" ")
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })
    patchBlock(active, block.id, { progress: "FLUX.2 Klein malt das Sheet" })
    const url = await generate(
      block.id,
      "local-tool-charakter",
      {
        reference: references.map((u): MediaItem => ({
          id: u,
          url: u,
          role: "reference",
          kind: "image",
        })),
      },
      prompt,
      true,
      { aspectRatio: "16:9" },
      seed
    )
    return { bilder: [url], bild: url }
  }

  /** Charakter-Sheet „Nahaufnahmen“: each switched-on field of the sheet as a picture of its own
      (local-tool-charakterkachel), the Figur's photos as Vorlagen, all with one random value – a field
      rolled with the dice has its own. Fields already made from the same start picture stay (after
      „Anhalten“, an error or the dice); a new run of the whole flow makes them all anew. */
  /** Runde 5b V6: the circled part of the start picture (with some room round it) as a picture of
      its own – uploaded like a dropped file, so it can go to the AI as a Vorlage. */
  async function kreisAusschnitt(
    url: string,
    kreis: { x: number; y: number; rx: number; ry: number }
  ): Promise<string> {
    const blob = await (await fetch(url)).blob()
    const bild = await createImageBitmap(blob)
    const rand = 1.25
    const w = bild.width
    const h = bild.height
    const x0 = Math.max(0, (kreis.x - kreis.rx * rand) * w)
    const y0 = Math.max(0, (kreis.y - kreis.ry * rand) * h)
    const x1 = Math.min(w, (kreis.x + kreis.rx * rand) * w)
    const y1 = Math.min(h, (kreis.y + kreis.ry * rand) * h)
    const bw = Math.max(1, Math.round(x1 - x0))
    const bh = Math.max(1, Math.round(y1 - y0))
    // small parts are scaled up a little, so the AI sees them well
    const mal = Math.max(1, 512 / Math.max(bw, bh))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bw * mal)
    canvas.height = Math.round(bh * mal)
    canvas
      .getContext("2d")
      ?.drawImage(bild, x0, y0, bw, bh, 0, 0, canvas.width, canvas.height)
    bild.close()
    const png = await new Promise<Blob | null>((fertig) =>
      canvas.toBlob(fertig, "image/png")
    )
    if (!png) throw new Error("Der eingekreiste Ausschnitt ließ sich nicht ausschneiden.")
    const datei = new File([png], "close-up-ausschnitt.png", { type: "image/png" })
    return (await upload(datei)).src
  }

  async function charakterFelder(
    block: FlowBlock,
    input: Record<string, Value | undefined>
  ): Promise<FlowBlock["result"]> {
    const bilder = listOf(input.figur).slice(0, 4)
    if (!bilder.length)
      throw new Error("Bitte zuerst die Figur hinzufügen – Fotos oder beschrieben.")
    const startbild = bilder[0]
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })
    const felder: Record<string, string> =
      block.result?.startbild === startbild ? { ...block.result.felder } : {}
    // 26.11.2026: which details this figure really has (Gemma on the processor looks at the start
    // picture) – once per start picture; without an answer the old Hände, Kleidung, Schuhe stay
    if (block.detailsVon !== startbild) {
      patchBlock(active, block.id, { progress: "Gemma schaut, welche Details die Figur hat" })
      try {
        const antwort = (await workshopCall("charakter-details", { startbild })) as {
          details?: { titel?: string; motiv?: string }[]
        } | null
        const stamp = Date.now().toString(36)
        const details = (antwort?.details ?? [])
          .filter((d) => d?.titel && d?.motiv)
          .map((d, i) => ({ id: `d-${stamp}-${i}`, titel: String(d.titel), motiv: String(d.motiv) }))
        block = { ...block, details: details.length ? details : undefined, detailsVon: startbild }
        patchBlock(active, block.id, { details: block.details, detailsVon: startbild })
      } catch (e) {
        if (stop.current) throw e
      }
    }
    const reihe = aktiveFelder(block)
    const amBlatt = blattDetails(block).map((f) => f.id)
    if (!reihe.length) throw new Error("Alle Felder sind ausgeschaltet.")
    const fertig = () => {
      const liste = reihe.map((f) => felder[f.id]).filter(Boolean)
      return { felder: { ...felder }, startbild, bilder: liste, bild: liste[0] }
    }
    for (const [i, f] of reihe.entries()) {
      if (felder[f.id]) continue
      if (stop.current) throw new Error("Angehalten")
      patchBlock(active, block.id, {
        progress: `Feld ${i + 1} von ${reihe.length}: ${f.titel}`,
        result: fertig(),
      })
      const vorlagen = (urls: string[]) =>
        urls.map(
          (url): MediaItem => ({ id: url, url, role: "reference", kind: "image" })
        )
      // Runde 5b V6: own close-ups – FLUX 3 Klein with the figure's pictures and, when circled on
      // the start picture, that part of it as one more Vorlage
      const e = f.eigen
      if (e) {
        const ausschnitt = e.kreis
          ? await kreisAusschnitt(startbild, e.kreis)
          : undefined
        const refs = ausschnitt
          ? [...bilder.slice(0, 3), ausschnitt]
          : bilder.slice(0, 4)
        const stil =
          block.vorlage && block.vorlage !== "Wie Vorlage"
            ? ` Style: ${block.vorlage}.`
            : ""
        felder[f.id] = await generate(
          block.id,
          "local-flux2-klein-4b",
          { reference: vorlagen(refs) },
          [
            // Runde 6: Hendrik's own words in «…» – the bridge translates only those
            `Close-up detail shot of the person in image 1: «${e.name.trim()}».`,
            e.text?.trim() ? `«${e.text.trim()}»` : "",
            ausschnitt
              ? `Show exactly the part of the person marked in image ${refs.length}, filling the frame.`
              : "",
            "The same person with the same clothes, materials, colours and accessories as in image 1, nothing added. Sharp macro detail, soft even studio light, plain light grey background." +
              stil,
          ]
            .filter(Boolean)
            .join(" "),
          true,
          { aspectRatio: "3:4", resolution: block.aufloesung ?? "1 MP" },
          block.feldSeeds?.[f.id] ?? seed
        )
        patchBlock(active, block.id, { result: fertig() })
        continue
      }
      // a found detail: the bridge's detail text with its motif, shaped for its place on the sheet
      const nr = amBlatt.indexOf(f.id)
      felder[f.id] = await generate(
        block.id,
        "local-tool-charakterkachel",
        { reference: vorlagen(bilder) },
        // Runde 5b V6: the field's own words go after its text (the bridge appends the prompt)
        f.motiv
          ? [f.motiv, block.feldTexte?.[f.id]?.trim()].filter(Boolean).join(", ")
          : (block.feldTexte?.[f.id]?.trim() ?? ""),
        true,
        {
          kachel: f.motiv ? "detail" : f.id,
          ...(f.motiv
            ? {
                detail_nr: Math.min(Math.max(nr + 1, 1), 4),
                detail_anzahl: Math.min(Math.max(amBlatt.length, 1), 4),
              }
            : {}),
          vorlage: block.vorlage ?? "Wie Vorlage",
          resolution: block.aufloesung ?? "1 MP",
        },
        block.feldSeeds?.[f.id] ?? seed
      )
      patchBlock(active, block.id, { result: fertig() })
    }
    return fertig()
  }

  /** Charakter-Sheet: the bridge puts the close-ups on one sheet and everything into a project
      (Ergebnisse/Workflows/Charakter-Sheet, ZIP or folder like the Werkstatt) – sheet, start picture,
      each field and a Protokoll. */
  async function charakterBlatt(
    block: FlowBlock,
    sources: Record<string, FlowBlock | undefined>
  ): Promise<FlowBlock["result"]> {
    const von = sources.felder
    const felder = von?.result?.felder
    if (!von || !felder || !Object.keys(felder).length)
      throw new Error("Es ist noch keine Nahaufnahme fertig.")
    const flow = useFashionFlows.getState().flows[active]
    const figurLink = flow?.links.find((l) => l.to === von.id && l.port === "figur")
    const figur = figurLink && flow.blocks.find((b) => b.id === figurLink.from)
    const beschrieben =
      figur?.quelle === "beschreiben" ? figur.result?.beschreibung?.text : undefined
    patchBlock(active, block.id, { progress: "setzt das Blatt zusammen" })
    // the detail places: found details, old fields and own close-ups (four at most, in their order)
    const details = blattDetails(von).map((f) => ({
      id: f.id,
      titel: f.titel,
      motiv: f.motiv ?? f.eigen?.text ?? f.titel,
    }))
    const antwort = (await workshopCall("charakter-blatt", {
      kacheln: felder,
      details,
      startbild: von.result?.startbild ?? "",
      titel: block.name?.trim() || entry?.title || "Charakter-Sheet",
      ablauf: active,
      protokoll: {
        Vorlage: von.vorlage ?? "Wie Vorlage",
        Auflösung: von.aufloesung ?? "1 MP",
        Zufallswert: von.seed ?? "",
        Details: details.map((d) => d.titel).join(", "),
        ...(beschrieben ? { Person: beschrieben } : {}),
        Startbild: von.result?.startbild ?? "",
      },
    })) as { url?: string; projekt?: string; ablage?: string } | null
    if (!antwort?.url)
      throw new Error("Das Blatt ließ sich nicht zusammensetzen.")
    return {
      bild: antwort.url,
      ordner: { projekt: String(antwort.projekt ?? ""), ablage: String(antwort.ablage ?? "") },
    }
  }

  /** Photoshoot: one picture per line – FLUX.2 Klein gets the person, the clothes and the place as
      references (a sheet each, four at most) and the scene as words; every picture the same random
      value. The place can be changed once first ("Herbst"): that picture goes into every scene.
      `made`: the pictures of an interrupted run – it carries on after them. */
  async function scenesRun(
    block: FlowBlock,
    input: Record<string, Value | undefined>,
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const lines = sceneLines(block.scenes)
    // a reference pose per scene (in the order of the lines): the fourth picture of that scene
    const poses = lines.map((_, i) => block.posen?.[i] ?? null)
    // pose photo → its grey mannequin, made before (a pose used again needs no new one)
    const puppets: Record<string, string> = { ...block.puppen }
    if (!lines.length)
      throw new Error("Bitte zuerst Szenen aufschreiben – eine pro Zeile.")
    const { references, sentences, vorlagen } = await gather(
      block,
      input,
      sources,
      0
    )
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })
    const aspectRatio =
      block.format && block.format !== "3D" ? block.format : "3:4"
    const resolution = block.aufloesung ?? "1 MP"
    const item = (url: string): MediaItem => ({
      id: url,
      url,
      role: "reference",
      kind: "image",
    })
    // the place, changed once: the new picture takes the old one's place in every scene
    const place = sources.raum
    const change =
      place?.kind === "sammelordner" ? (place.anpassen?.trim() ?? "") : ""
    const at = vorlagen.findIndex((v) => v.rolle === SERIES_NAMES.raum)
    if (change && at >= 0 && made.length === 0) {
      patchBlock(active, block.id, { progress: "ändert das Ambiente" })
      references[at] = await generate(
        block.id,
        "local-flux2-klein-4b",
        { reference: [item(references[at])] },
        `Ändere das Bild @Bild1: ${change}. Der Ort, seine Gegenstände und die Perspektive bleiben sonst genau gleich.`,
        true,
        { aspectRatio, resolution },
        seed
      )
      vorlagen[at] = { ...vorlagen[at], url: references[at] }
    } else if (change && at < 0) sentences.push(`Der Ort: ${change}.`)
    const extra = block.prompt?.trim()
    const protokoll: SeriesLog = {
      ansichten: [],
      vorlagen,
      prompt: [...sentences, "Szene: …", ...(extra ? [extra] : [])].join(" "),
      naehe: "nah",
      licht: "wie 3D",
      seed,
      weg: "szenen",
      szenen: lines,
      ...(poses.some(Boolean) ? { posen: poses } : {}),
      ...(change ? { angepasst: change } : {}),
    }
    const done = made.slice(0, lines.length)
    for (let i = done.length; i < lines.length; i++) {
      if (stop.current) throw new Error("Angehalten")
      patchBlock(active, block.id, {
        progress: `Szene ${i + 1} von ${lines.length}`,
      })
      // the pose comes last: the person takes the figure's posture, nothing else of that picture.
      // A photo as it is gives its face and clothes away (test 18.11.2026: the woman of the pose
      // photo stood in the scene) – it goes in as a grey mannequin, made once and kept on the block
      let pose = poses[i]
      if (pose) {
        const known = puppets[pose]
        if (!known) {
          patchBlock(active, block.id, {
            progress: `Szene ${i + 1} von ${lines.length}: macht aus der Pose eine Puppe`,
          })
          puppets[pose] = await generate(
            block.id,
            "local-flux2-klein-4b",
            { reference: [item(pose)] },
            POSE_PUPPE_PROMPT,
            true,
            { aspectRatio, resolution },
            seed
          )
          patchBlock(active, block.id, { puppen: { ...puppets } })
        }
        pose = puppets[pose]
      }
      const pictures = pose
        ? [...references.slice(0, 3), pose]
        : references.slice(0, 4)
      const posed = pose
        ? [
            `Die Körperhaltung übernimmt die Person genau von der grauen Gliederpuppe auf @Bild${pictures.length}: dieselbe Haltung von Kopf, Oberkörper, Armen, Händen und Beinen. Die Puppe selbst kommt nicht ins Bild.`,
          ]
        : []
      done.push(
        await generate(
          block.id,
          "local-flux2-klein-4b",
          { reference: pictures.map(item) },
          [
            ...sentences,
            `Szene: ${lines[i]}.`,
            ...posed,
            ...(extra ? [extra] : []),
          ].join(" "),
          true,
          { aspectRatio, resolution },
          seed
        )
      )
      patchBlock(active, block.id, {
        result: { bilder: [...done], bild: done[0], protokoll },
      })
    }
    return { bilder: done, bild: done[0], protokoll }
  }

  /** Fotoserie the professor's way: every 3D view through Krea 2 "Bild als Vorlage" at one low
      strength – the render stays, only more photographic. No reference pictures (Krea takes
      none): the Sammelordner add only their words. */
  async function kreaSeries(
    block: FlowBlock,
    views: string[],
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const sentences = [KREA_BASE]
    for (const role of SERIES_ROLES) {
      const from = sources[role]
      const text =
        from?.kind === "sammelordner" ? (from.prompt?.trim() ?? "") : ""
      if (text) sentences.push(`${SERIES_WORDS[role]}: ${text}.`)
    }
    const extra = block.prompt?.trim()
    if (extra) sentences.push(extra)
    const licht = block.licht ?? "wie 3D"
    if (LICHT_TEXT[licht]) sentences.push(LICHT_TEXT[licht])
    const seed = block.seed ?? newSeed()
    if (block.seed === undefined) patchBlock(active, block.id, { seed })
    const staerke = block.staerke ?? 0.3
    const prompt = sentences.join(" ")
    const protokoll: SeriesLog = {
      ansichten: views,
      vorlagen: [],
      prompt,
      naehe: block.naehe ?? "nah",
      licht,
      seed,
      weg: "krea",
      staerke,
    }
    const done = made.slice(0, views.length)
    for (let i = done.length; i < views.length; i++) {
      if (stop.current) throw new Error("Angehalten")
      patchBlock(active, block.id, {
        progress: `Ansicht ${i + 1} von ${views.length} (Krea 2, Stärke ${staerke})`,
      })
      done.push(
        await generate(
          block.id,
          "local-krea-2",
          {
            source: [
              { id: views[i], url: views[i], role: "source", kind: "image" },
            ],
          },
          prompt,
          true,
          { strength: staerke },
          seed
        )
      )
      patchBlock(active, block.id, {
        result: { bilder: [...done], bild: done[0], protokoll },
      })
    }
    return { bilder: done, bild: done[0], protokoll }
  }

  async function perform(
    block: FlowBlock,
    input: Record<string, Value | undefined>,
    sources: Record<string, FlowBlock | undefined>,
    made: string[]
  ): Promise<FlowBlock["result"]> {
    const picture = (key: string) => {
      const value = input[key]
      if (typeof value !== "string")
        throw new Error("Hier braucht es ein Bild als Eingang.")
      return value
    }
    switch (block.kind) {
      case "veredeln":
        return series(block, input, sources, made)
      case "shots":
        // „AI-Modell“ (AI Studio, 21.11.2026): FLUX 3 Klein paints from the KI-Person, no Blender
        return shotsModellArt(block) === "ki"
          ? shotsKiRun(block, input, sources, made)
          : shotsRun(block, input, sources, made)
      case "lichtstufen":
        return lightStagesRun(block, sources, made)
      case "studioreihe":
        return reiheRun(block, sources, made)
      case "szenen":
        return scenesRun(block, input, sources, made)
      case "fotoset":
        return characterSheet(block, input)
      case "chfelder":
        return charakterFelder(block, input)
      case "chblatt":
        return charakterBlatt(block, sources)
      case "herausloesen":
        return {
          bild: await tool(block.id, "fashion", picture("bild"), [], "", false),
        }
      case "freistellen":
        return {
          bild: await tool(
            block.id,
            "freistellen",
            picture("bild"),
            [],
            "",
            false
          ),
        }
      case "anprobe": {
        // the small picture model follows concrete names, not rules: Gemma names first what
        // the garment replaces and what stays; without Gemma the general instruction.
        // Reloaded while the picture was made: Gemma is not asked again
        let named: { anweisung?: string } | null = null
        if (!keptJob(block.id, "studio")) {
          patchBlock(active, block.id, {
            progress: "Gemma schaut sich beide Bilder an",
          })
          const auftrag = newAuftrag()
          named = (await stoppable(
            workshopCall("anprobe-text", {
              person: picture("person"),
              kleidung: picture("kleidung"),
              auftrag,
            }).catch(() => null),
            auftrag
          )) as { anweisung?: string } | null
          patchBlock(active, block.id, { progress: undefined })
        }
        return {
          bild: await tool(
            block.id,
            "bearbeiten",
            picture("person"),
            [picture("kleidung")],
            named?.anweisung || TRY_ON,
            false
          ),
        }
      }
      case "szene":
        return {
          bild: await tool(
            block.id,
            "hintergrund",
            picture("bild"),
            [],
            block.prompt?.trim() || SCENE_DEFAULT,
            true
          ),
        }
      case "schnittmuster": {
        // runs in the bridge's queue (about two minutes). Before loading the model the bridge
        // measures the graphics memory – only other programs can stand in the way
        for (;;) {
          const state = await patternJobRun(block.id, picture("bild"), {
            masse: usesOwnMeasures(block) ? block.masse : undefined,
            naht: block.naht ?? 1,
            ablauf: active,
          })
          if (state.status === "completed") {
            if (!isPattern(state.ergebnis))
              throw new Error("Das Schnittmuster kam unvollständig an.")
            return { bild: state.ergebnis.bild, pattern: state.ergebnis }
          }
          if (!state.platz)
            throw new Error(state.fehler ?? "ChatGarment ist gescheitert.")
          const choice = await ask(block.id, {
            platz: state.platz,
            text: state.fehler,
          })
          if (stop.current) throw new Error("Angehalten")
          if (choice === "ueberspringen")
            throw new SkippedStep(
              "Übersprungen, weil andere Programme den Grafikspeicher belegt haben. Mit ▶ „Nur diesen Schritt ausführen“ kannst du es später nachholen."
            )
          patchBlock(active, block.id, {
            status: "running",
            question: undefined,
            progress: undefined,
          })
        }
      }
      case "kleidung3d": {
        // the pattern block's own data – the pieces and seams the PDFs are drawn from –, not its picture
        const pattern = sources.schnitt?.result?.pattern
        if (!pattern)
          throw new Error(
            "Hier gehört der Ausgang eines „Schnittmuster“-Bausteins hin."
          )
        // the fabric per garment: what the user picked, else what the Steckbrief says –
        // and what neither knows, the block asks for (red, with the choice inside it)
        const garments = garmentsOf(
          useFashionFlows.getState().flows[active],
          block
        )
        const profile = profileOf(input.text)
        const guesses = profile ? fabricFromProfile(profile, garments) : {}
        const stoffe: Partial<Record<GarmentKind, FabricChoice>> = {}
        const open: NonNullable<BlockQuestion["stoff"]> = []
        // reloaded while the bridge simulated: its job is waited for, nothing is asked again
        if (!keptJob(block.id, "kleidung3d"))
          for (const g of garments) {
            const chosen = clothOf(block, guesses, g.kind)
            if (chosen) stoffe[g.kind] = chosen
            else open.push({ ...g, guess: guesses[g.kind] ?? {} })
          }
        if (open.length) {
          const names = open.map((g) => `„${g.name}“`).join(" und ")
          const reply = await ask(block.id, {
            stoff: open,
            text: profile
              ? `Im Stoff-Steckbrief steht zu ${names} nichts Eindeutiges.`
              : sources.text
                ? "Der Stoff-Steckbrief hat nichts geliefert."
                : "Kein Stoff-Steckbrief angeschlossen.",
          })
          if (stop.current) throw new Error("Angehalten")
          if (typeof reply !== "object")
            throw new SkippedStep(
              "Übersprungen, ohne Stoff. Mit ▶ „Nur diesen Schritt ausführen“ kannst du es nachholen."
            )
          Object.assign(stoffe, reply.stoffe)
          // kept on the block: the next run does not ask again
          patchBlock(active, block.id, {
            stoffe: { ...block.stoffe, ...reply.stoffe },
            status: "running",
            question: undefined,
          })
        }
        const state = await garmentJobRun(block.id, {
          schnitt: pattern,
          stoffe,
          ablauf: active,
        })
        if (state.status !== "completed" || !isGarment3d(state.ergebnis))
          throw new Error(state.fehler ?? "Die 3D-Kleidung ist nicht gelungen.")
        return { bild: state.ergebnis.bild, kleidung3d: state.ergebnis }
      }
      case "mappe": {
        // whatever is connected and arrived; the pattern comes whole from its block
        const auftrag = newAuftrag()
        const folder = await stoppable(
          workshopCall("mappe", {
            auftrag,
            kleidung: typeof input.bild === "string" ? input.bild : undefined,
            steckbrief: profileOf(input.text),
            schnitt: sources.schnitt?.result?.pattern,
            drei_d: sources.drei_d?.result?.kleidung3d,
            foto: photoOf(useFashionFlows.getState().flows[active], block.id),
            fotos: photosOf(useFashionFlows.getState().flows[active], block.id),
            ablauf: active,
          }),
          auftrag
        )
        if (!isFolder(folder))
          throw new Error("Die Mappe kam unvollständig an.")
        return { bild: folder.bild, mappe: folder }
      }
      case "video": {
        // Wan 2.2 animates the picture: same shape as the picture, 5 seconds in 480p
        const start = picture("bild")
        const clip = await generate(
          block.id,
          CLIP_MODEL,
          { start: [{ id: start, url: start, role: "start", kind: "image" }] },
          block.prompt?.trim() || CLIP_DEFAULT,
          true,
          {
            aspectRatio: await aspectOf(start),
            resolution: "480p",
            duration: 5,
          }
        )
        return { video: clip }
      }
      case "steckbrief": {
        const auftrag = newAuftrag()
        const answer = await stoppable(
          workshopCall("steckbrief", { url: picture("bild"), auftrag }),
          auftrag
        )
        if (!isFabric(answer))
          throw new Error("Der Steckbrief kam unvollständig an.")
        return { text: answer }
      }
      case "gwpose":
      case "gwraum":
      case "gwkamera":
      case "gwposition":
      case "gwlicht":
      case "gwrender":
        // the Goldener Workflow's blocks hold its scene; the render starts in the Render block
        return block.result ?? {}
      default:
        throw new Error("Dieser Baustein rechnet noch nicht.")
    }
  }

  /** `resume`: after "Anhalten" – finished steps keep their results, the rest runs on */
  async function run(only?: string, resume = false, anew = false) {
    const id = active
    const state = () => useFashionFlows.getState().flows[id]
    // 27.11.2026: a single picture (KI-Gegenstand, Raum …) stopped half way: „Fortsetzen“ paints it
    // again – before, it counted as nothing to do and the workflow stayed paused for good
    if (resume && only && state()?.blocks.find((b) => b.id === only)?.status === "paused")
      anew = true
    stop.current = false
    setPaused(null)
    change(id, (f) => ({
      ...f,
      // a single step remembers it is one: stopped, "Fortsetzen" runs only it again
      onlyStep: only,
      blocks:
        only || resume
          ? f.blocks
          : f.blocks.map((b) => ({
              ...b,
              status: "idle",
              error: undefined,
              job: undefined,
              // Lichtstudio and Vergleich keep their result (Runde 5d): their run uses Blender's
              // pictures again while they fit (modellKey) and makes only the AI photos anew
              result:
                b.kind === "lichtstufen" || b.kind === "studioreihe"
                  ? b.result
                  : BLOCKS[b.kind].inputs.length
                    ? undefined
                    : b.result,
            })),
    }))
    const order = runOrder(state()).filter((b) => !only || b.id === only)
    // the steps that will compute – the sidebar counts them ("1 von 3")
    const computes = (b: FlowBlock) => {
      const spec = BLOCKS[b.kind]
      // AI Studio: a Raum or Sammelordner with the picture menu paints like a KI-Bild (below)
      if (mitBildMenue(b, state()))
        return (
          (anew && b.id === only && !!b.prompt?.trim()) ||
          (resume && b.status === "running" && !!b.job)
        )
      // a described Sammelordner without its picture (or with "Neu erzeugen") paints it first
      if (b.quelle === "beschreiben")
        return (
          !!b.prompt?.trim() && (needsPainting(b) || (anew && b.id === only))
        )
      // a KI-Bild paints only on its own „Bild erzeugen“ (or takes up its job after a reload) – on
      // „Eigene Bilder“ never (it gives its own pictures on)
      if (b.kind === "kibild")
        return (
          (anew && b.id === only && !kiBildEigene(b) && !!b.prompt?.trim()) ||
          (resume && b.status === "running" && !!b.job)
        )
      return (
        spec.inputs.length > 0 &&
        spec.inputs.some(
          (p) =>
            portPflicht(b, p) &&
            state().links.some((l) => l.to === b.id && l.port === p.id)
        ) &&
        !b.off &&
        !b.skip &&
        !spec.soon &&
        !(b.kind === "kleidung3d" && missing3dRef.current.length) &&
        !(resume && b.status === "done")
      )
    }
    const counted = new Set(order.filter(computes).map((b) => b.id))
    let made = 0
    useWorkshopRun.setState({
      run: {
        total: counted.size,
        done: 0,
        step: null,
        runIds: [],
        stop: () => haltRef.current(),
        flow: id,
      },
    })

    /** Sammelordner "Beschreiben": Gemma improves the words, Krea 2 paints the picture – only when
        there is none yet, the words or settings changed since, or "Neu erzeugen" was clicked. The
        picture from before stays when it fails or is stopped. */
    const paint = async (
      block: FlowBlock,
      patch: (p: Partial<FlowBlock>) => void
    ) => {
      const prompt = block.prompt?.trim() ?? ""
      if (!prompt || !(needsPainting(block) || (anew && block.id === only))) {
        patch({
          status: block.result?.bild ? "done" : "idle",
          error: undefined,
          progress: undefined,
        })
        return
      }
      // reloaded while Krea 2 painted: its job is taken up again, Gemma is not asked twice
      const kept = resume && block.status === "running" ? block.job : undefined
      const maler = block.kind === "chfigur" ? "FLUX 3 Klein" : "Krea 2"
      patch({
        status: "running",
        error: undefined,
        job: kept,
        progress: kept
          ? `${maler} malt das Bild`
          : "Gemma verbessert die Beschreibung",
      })
      patchWorkshopRun(() => ({ step: { id: `${block.id}-${Date.now()}` } }))
      const aus = describedFrom(block)
      try {
        let words: Described | null = null
        if (!kept) {
          const auftrag = newAuftrag()
          words = (await stoppable(
            workshopCall("beschreiben", {
              text: prompt,
              rolle: describeRole(state(), block),
              naehe: block.textnaehe ?? 0.5,
              auftrag,
            }),
            auftrag
          )) as Described | null
          patch({ progress: `${maler} malt das Bild (etwa 1 Minute)` })
        }
        const english = words?.englisch?.trim()
        // Figur (Charakter-Sheet): FLUX 3 Klein paints the whole person upright – everything the
        // close-ups copy (hands, shoes) has to be in the picture – with the Vorlagen beside the words
        const figur = block.kind === "chfigur"
        const vorlagen = figur ? (block.referenzen ?? []).slice(0, 4) : []
        const url = await generate(
          block.id,
          figur ? "local-flux2-klein-4b" : "local-krea-2",
          vorlagen.length
            ? {
                reference: vorlagen.map(
                  (u): MediaItem => ({ id: u, url: u, role: "reference", kind: "image" })
                ),
              }
            : {},
          figur
            ? [
                english || prompt,
                vorlagen.length
                  ? "Take the look of the person from the reference images: the same face, hair, clothes, jewellery and shoes."
                  : "",
                STARTBILD_ZUSATZ,
              ]
                .filter(Boolean)
                .join(" ")
            : english || prompt,
          !english,
          {
            aspectRatio: figur ? "3:4" : await shapeOf(state(), block),
            resolution: block.aufloesung ?? "1 MP",
          },
          newSeed()
        )
        patch({
          status: "done",
          progress: undefined,
          result: {
            bild: url,
            beschreibung: {
              text: words?.deutsch?.trim() || prompt,
              aus,
              ...(words?.hinweis ? { hinweis: words.hinweis } : {}),
            },
          },
        })
      } catch (caught) {
        // stopped with "Anhalten": a pause, not an error
        patch(
          stop.current
            ? {
                status: "paused",
                progress: undefined,
                error: undefined,
                job: undefined,
              }
            : {
                status: "error",
                progress: undefined,
                error: reasonOf(caught),
                job: undefined,
              }
        )
      }
    }

    /** KI-Bild (AI Studio): its picture model paints a new picture from the words, the kind's own
        sentence and the Referenzbilder – only on its own „Bild erzeugen“. The new picture becomes
        the big one, the one before goes into the archive (lib/studio/ki-bild.ts). A whole run
        passes the chosen picture on as it is. */
    const kiBildMalen = async (
      block: FlowBlock,
      patch: (p: Partial<FlowBlock>) => void,
      used: boolean
    ) => {
      // reloaded while it painted: its job in the bridge's queue is taken up again
      const kept = resume && block.status === "running" ? block.job : undefined
      const prompt = block.prompt?.trim() ?? ""
      const model = kiBildModell(block)
      if (!kept && !(anew && block.id === only && prompt && model)) {
        patch(
          kiBildGross(block)
            ? { status: "done", error: undefined, progress: undefined }
            : used
              ? {
                  status: "error",
                  error: "Bitte zuerst ein Bild erzeugen.",
                  progress: undefined,
                }
              : { status: "idle", error: undefined, progress: undefined }
        )
        return
      }
      if (!model) {
        patch({
          status: "error",
          error: "Kein lokales Bildmodell gefunden.",
          job: undefined,
          progress: undefined,
        })
        return
      }
      const name = kiBildModellName(model)
      patch({
        status: "running",
        error: undefined,
        job: kept,
        progress: `${name} malt das Bild`,
      })
      patchWorkshopRun(() => ({ step: { id: `${block.id}-${Date.now()}` } }))
      try {
        // the picture menu of a Raum or a Sammelordner (AI Studio): its pictures in the roles the
        // model takes, all its settings, translated as the flag in the menu says
        const menue = block.kind !== "kibild"
        const vorlagen = menue
          ? bildMenueMedien(block, model)
          : (block.referenzen ?? [])
              .slice(0, kiBildVorlagenMax(model))
              .map(
                (u): MediaItem => ({ id: u, url: u, role: "reference", kind: "image" })
              )
        const url = await generate(
          block.id,
          model.id,
          groupMedia(vorlagen),
          [
            prompt,
            KI_BILD_ARTEN[kiBildArt(block)].zusatz,
            vorlagen.length ? KI_BILD_VORLAGEN_SATZ : "",
          ]
            .filter(Boolean)
            .join(" "),
          menue
            ? translatesPrompt(model, usePromptLanguage.getState().language)
            : true,
          // the KI-Bild too (Runde 5c W2): format, size and every setting of its card
          bildMenueEinstellungen(block, model),
          newSeed()
        )
        // the newest archive – it may have changed (a star, a deletion) while the picture was painted
        const now = state().blocks.find((b) => b.id === block.id) ?? block
        patch({
          status: "done",
          progress: undefined,
          ...kiBildNeu(now, {
            url,
            prompt,
            modell: model.id,
            zeit: Date.now(),
          }),
        })
      } catch (caught) {
        // a job taken up after a reload that the bridge no longer has (or that failed): the block
        // simply waits again – its big picture from before stays, no error, no hanging
        const now = state().blocks.find((b) => b.id === block.id) ?? block
        patch(
          stop.current
            ? {
                status: "paused",
                progress: undefined,
                error: undefined,
                job: undefined,
              }
            : kept
              ? {
                  status: kiBildGross(now) ? "done" : "idle",
                  progress: undefined,
                  error: undefined,
                  job: undefined,
                }
              : {
                  status: "error",
                  progress: undefined,
                  error: reasonOf(caught),
                  job: undefined,
                }
        )
      }
    }

    const step = async (planned: FlowBlock) => {
      const current = state()
      const block = current.blocks.find((b) => b.id === planned.id)
      if (!block) return
      const spec = BLOCKS[block.kind]
      // carrying on after a pause: what is finished stays as it is
      if (resume && block.status === "done") return
      const patch = (p: Partial<FlowBlock>) => patchBlock(id, block.id, p)
      const linked = (port: string) =>
        current.links.find((l) => l.to === block.id && l.port === port)
      const input: Record<string, Value | undefined> = {}
      const sources: Record<string, FlowBlock | undefined> = {}
      for (const port of spec.inputs) {
        const link = linked(port.id)
        const from = link && current.blocks.find((b) => b.id === link.from)
        // a block switched off gives nothing on – not even what it made before it was
        sources[port.id] = from && !from.off ? from : undefined
        input[port.id] = from ? valueOf(from) : undefined
      }

      // Shot-Planer: rechnet nur auf seine eigenen Knöpfe (Live-Bild, „Shots rendern“) – im Ablauf
      // ist er einfach bereit, der Weg über die Fotos läuft ohne ihn
      if (block.kind === "chshots") {
        patch({ status: block.off ? "off" : "done", error: undefined })
        return
      }
      if (spec.inputs.length === 0) {
        // the Lichter are always ready: what is not set is the standard portrait light
        if (block.kind === "lichter") {
          patch({ status: "done", error: undefined })
          return
        }
        // Kamera wandert / Objektiv wechselt: their points are always set (the classic four first)
        if (
          block.kind === "kamerawandert" ||
          block.kind === "objektivwechsel" ||
          block.kind === "blende" ||
          block.kind === "kamerabogen" ||
          // Shooting: the camera sketch and the look are always set
          block.kind === "kameraskizze" ||
          block.kind === "stil"
        ) {
          patch({ status: block.off ? "off" : "done", error: undefined })
          return
        }
        // AI Studio (Hendrik 22.11.2026): a Raum or a Sammelordner on „Beschreiben“ paints with its
        // picture menu, like a KI-Bild – only on its own „Generate“
        if (mitBildMenue(block, current)) {
          await kiBildMalen(
            block,
            patch,
            current.links.some((l) => l.from === block.id)
          )
          return
        }
        // the Blender-Modell and the Raum are ready when chosen – the Shots block renders
        if (block.kind === "blendermodell" || block.kind === "raum") {
          const ready =
            block.kind === "blendermodell"
              ? !!block.modell?.pruefung
              : !!block.raumAus || !!block.image
          // die Figur des Shot-Planers ist kein Schritt des Ablaufs: ohne Wahl kein Fehler
          const used = current.links.some(
            (l) =>
              l.from === block.id &&
              current.blocks.find((b) => b.id === l.to)?.kind !== "chshots"
          )
          patch(
            ready
              ? { status: "done", error: undefined }
              : used
                ? {
                    status: "error",
                    error:
                      block.kind === "blendermodell"
                        ? "Bitte zuerst einen Ordner mit einem Blender-Modell hineinziehen oder wählen."
                        : "Bitte einen Raum wählen – oder auf „Einfarbig“ stellen.",
                  }
                : { status: "idle", error: undefined }
          )
          return
        }
        if (block.quelle === "beschreiben") {
          await paint(block, patch)
          return
        }
        if (block.kind === "kibild") {
          await kiBildMalen(
            block,
            patch,
            current.links.some((l) => l.from === block.id)
          )
          return
        }
        // an empty Sammelordner is fine: the series runs without it
        const used =
          block.kind !== "sammelordner" &&
          current.links.some((l) => l.from === block.id)
        patch(
          (spec.many ? block.images?.length : block.image)
            ? { status: "done", error: undefined }
            : used
              ? {
                  status: "error",
                  error: spec.many
                    ? "Bitte zuerst Bilder hinzufügen."
                    : "Bitte zuerst ein Bild hinzufügen.",
                }
              : { status: "idle", error: undefined }
        )
        return
      }
      if (
        spec.inputs.every(
          (port) => !portPflicht(block, port) || !linked(port.id)
        )
      ) {
        patch({ status: "idle", error: undefined })
        return
      }
      if (block.off) {
        patch({ status: "off", error: undefined, result: undefined })
        return
      }
      // a block with optional inputs only waits when nothing at all arrived
      const waiting = spec.optional
        ? spec.inputs.every((p) => !input[p.id]) &&
          spec.inputs.find((p) => linked(p.id))
        : spec.inputs.find(
            (p) => portPflicht(block, p) && linked(p.id) && !input[p.id]
          )
      if (waiting) {
        const from = current.blocks.find(
          (b) => b.id === linked(waiting.id)!.from
        )
        patch({
          status: "blocked",
          error: from?.off
            ? `„${BLOCKS[from.kind].title}“ ist ausgeschaltet.`
            : from?.status === "skipped"
              ? `„${BLOCKS[from.kind].title}“ wurde übersprungen.`
              : "Wartet auf den Schritt davor.",
          result: undefined,
        })
        return
      }
      if (block.skip) {
        const through = spec.inputs.find(
          (p) => p.type === spec.output && input[p.id]
        )
        const value = through ? input[through.id] : undefined
        patch({
          status: "skipped",
          error: undefined,
          result:
            typeof value === "string"
              ? { bild: value }
              : Array.isArray(value)
                ? { bilder: value, bild: value[0] }
                : value
                  ? { text: value }
                  : undefined,
        })
        return
      }
      if (spec.soon) {
        patch({ status: "soon", error: undefined })
        return
      }
      if (block.kind === "kleidung3d" && missing3dRef.current.length) {
        patch({
          status: "blocked",
          error: `Auf diesem PC nicht eingerichtet – es fehlt ${missing3dRef.current.join(", ")}.`,
          result: undefined,
        })
        return
      }
      const missing =
        !spec.optional &&
        spec.inputs.find((p) => portPflicht(block, p) && !linked(p.id))
      if (missing) {
        patch({
          status: "error",
          error: `Eingang „${missing.label}“ ist nicht verbunden.`,
        })
        return
      }
      // reloaded in the middle of this step: its job in the bridge is taken up again (see keptJob);
      // any other run starts a job of its own
      patch({
        status: "running",
        error: undefined,
        progress: undefined,
        job: resume && block.status === "running" ? block.job : undefined,
      })
      const started = Date.now()
      const estimate =
        useFashionFlows.getState().durations[block.kind] ??
        ESTIMATED[block.kind]
      patchWorkshopRun(() => ({ step: { id: `${block.id}-${started}` } }))
      const ticker =
        estimate && !OWN_PROGRESS.includes(block.kind)
          ? window.setInterval(
              () =>
                patchWorkshopRun((run) => ({
                  step: run.step && {
                    ...run.step,
                    progress: Math.min(
                      0.97,
                      (Date.now() - started) / (estimate * 1000)
                    ),
                  },
                })),
              1000
            )
          : undefined
      // a photo series stopped (or reloaded) half way carries on after the photos it has; any
      // other run of it starts anew
      const partial =
        (block.kind === "veredeln" ||
          block.kind === "szenen" ||
          block.kind === "shots" ||
          block.kind === "lichtstufen" ||
          block.kind === "studioreihe") &&
        (block.status === "paused" ||
          block.status === "running" ||
          block.status === "error")
          ? (block.result?.bilder ?? [])
          : []
      try {
        const result = await perform(block, input, sources, partial)
        setDuration(block.kind, Math.round((Date.now() - started) / 1000))
        patch({
          status: "done",
          result,
          progress: undefined,
          question: undefined,
        })
        made += 1
      } catch (caught) {
        // the photos a series made so far stay – it carries on after them
        const kept =
          block.kind === "veredeln" ||
          block.kind === "chfelder" ||
          block.kind === "szenen" ||
          block.kind === "shots" ||
          block.kind === "lichtstufen" ||
          block.kind === "studioreihe"
            ? {}
            : { result: undefined }
        // stopped with "Anhalten": a pause, not an error – "Fortsetzen" runs it again
        patch(
          stop.current
            ? {
                status: "paused",
                progress: undefined,
                question: undefined,
                ...kept,
                error: undefined,
                job: undefined,
              }
            : {
                status: caught instanceof SkippedStep ? "skipped" : "error",
                progress: undefined,
                question: undefined,
                ...kept,
                error: reasonOf(caught),
                job: undefined,
              }
        )
      } finally {
        window.clearInterval(ticker)
      }
    }

    try {
      for (const planned of order) {
        if (stop.current) break
        await step(planned)
        if (counted.has(planned.id))
          patchWorkshopRun((run) => ({ done: run.done + 1, step: null }))
      }
      if (made && !stop.current) await saveFlowProject(id)
      if (stop.current && !only) setPaused(id)
      // 27.11.2026: ran through without „Anhalten“ – no step may stay paused (else the workflow
      // shows „Fortsetzen“ forever with nothing left that would compute)
      if (!stop.current)
        change(id, (f) => ({
          ...f,
          blocks: f.blocks.map((b) =>
            b.status === "paused"
              ? { ...b, status: b.result ? "done" : "idle", progress: undefined }
              : b
          ),
        }))
    } finally {
      useWorkshopRun.setState({ run: null })
      // only when its workflow is the one on screen (another may be looked at meanwhile)
      revealResult.current = useFashionFlows.getState().active === id
      void refreshProjects()
    }
  }

  /** A flow without a tailor's folder (try-on, own flow) still ends as a project: its target –
      the last finished picture and, if there is one, the clip. */
  async function saveFlowProject(flowId: FlowId) {
    const flow = useFashionFlows.getState().flows[flowId]
    const done = [...flow.blocks]
      .filter((b) => !b.off && b.status === "done")
      .sort((a, b) => a.x - b.x || a.y - b.y)
    // the folder, the pattern and the Charakter-Sheet make their own projects
    if (
      done.some((b) => b.result?.mappe || b.result?.pattern || b.result?.ordner)
    )
      return
    // a photo series: all its photos together (a ZIP), the first one as the cover
    const maker = done.filter((b) => b.result?.bilder?.length).at(-1)
    const made = maker?.result
    const serie = made?.bilder
    if (serie) {
      const log = made?.protokoll
      try {
        const antwort = (await makeProject({
          ablauf: flowId,
          titel:
            maker?.kind === "studioreihe"
              ? `${reiheVon(maker).titel} – ${serie.length} Bilder${made?.krea ? " (fotorealistisch)" : ""}`
              : maker?.kind === "lichtstufen"
              ? `Lichtstufen – ${serie.length} Bilder${made?.krea ? " (fotorealistisch)" : ""}`
              : log?.weg === "szenen"
                ? `Photoshoot – ${serie.length} ${serie.length === 1 ? "Szene" : "Szenen"}`
                : `Fotoserie – ${serie.length} ${serie.length === 1 ? "Ansicht" : "Ansichten"}`,
          bilder: serie,
          // Lichtstufen and Vergleich with AI: Blender's pictures go into the folder too
          ...(!log && made?.krea && made.modell?.bilder.length
            ? {
                ansichten: made.modell.bilder.map((b) => b.url),
                ansichten_ordner: "Blender",
              }
            : {}),
          // every picture named with the AI model that made it (Hendrik 22.11.2026, Runde 2, Punkt 17);
          // the Lichtstufen also with the light – Blender and the AI photo of a stage side by side
          // ("01 Führungslicht – Blender", "02 Führungslicht – FLUX.2 Klein"): lib/studio/ergebnis-namen.ts
          ...(maker ? { namen: ergebnisNamen(maker, SHOTS_START) } : {}),
          // Runde 4, Punkt 11: Lichtstudio and Vergleich – all pictures in one labelled picture
          // („00 Vergleich.jpg“), laid out as the block shows them (lib/studio/ergebnis-namen.ts)
          ...(maker ? { vergleichsbild: vergleichsBild(maker, flow) } : {}),
          ...(log
            ? {
                ansichten: log.ansichten,
                vorlagen: log.vorlagen,
                protokoll: {
                  prompt: log.prompt,
                  naehe: log.naehe,
                  licht: log.licht,
                  seed: log.seed,
                  weg: log.weg,
                  staerke: log.staerke,
                  szenen: log.szenen,
                  posen: log.posen,
                  angepasst: log.angepasst,
                },
              }
            : {}),
          // Lichtstufen „Neu rendern“: into the last run's project („Neu gerendert 2/“ …) – the
          // bridge makes a new one if that project is gone
          ...(maker?.kind === "lichtstufen" && made?.projekt
            ? { dazu: made.projekt, notiz: lichtNotiz(maker) }
            : {}),
        })) as { projekt?: string } | null
        // remember the project, so the next „Neu rendern“ adds to it
        if (maker?.kind === "lichtstufen" && antwort?.projekt && made)
          patchBlock(flowId, maker.id, {
            result: { ...made, projekt: antwort.projekt },
          })
      } catch {
        // the photos are in the gallery anyway; only the project is missing
      }
      return
    }
    const last = (pick: (b: FlowBlock) => string | undefined) =>
      done
        .filter((b) => BLOCKS[b.kind].inputs.length > 0)
        .map(pick)
        .filter((url): url is string => !!url)
        .at(-1)
    const bild = last((b) => b.result?.bild)
    if (!bild) return
    const scene = flow.blocks.find((b) => b.kind === "szene")?.prompt?.trim()
    const base =
      flowId === "anprobe"
        ? "Anprobe"
        : flowId === MAIN_FLOW
          ? "Eigener Ablauf"
          : (useFashionFlows.getState().entries.find((e) => e.id === flowId)
              ?.title ?? "Eigener Ablauf")
    try {
      await makeProject({
        ablauf: flowId,
        titel: scene ? `${base} – ${scene}` : base,
        bild,
        video: last((b) => b.result?.video),
      })
    } catch {
      // the picture is in the gallery anyway; only the project is missing
    }
  }

  const halt = () => {
    stop.current = true
    // Steckbrief, folder, Gemma's try-on instruction: the block stops now, not when Gemma is done
    for (const quit of [...onStop.current]) quit()
    if (job.current) {
      const requestId = job.current
      const record = recordsRef.current.find((r) => r.requestId === requestId)
      // a job taken up again after reloading, or whose status poll failed, is not running in the
      // history – useRuns' cancel would leave it alone
      if (record?.status === "running") void cancel(record.id)
      else cancelInBridge(requestId)
    }
    if (patternJob.current) void cancelPattern(patternJob.current)
    if (garmentJob.current) void cancelGarment3d(garmentJob.current)
    if (modelJob.current) void cancelBlenderModel(modelJob.current)
    for (const blockId of [...answers.current.keys()])
      answer(blockId, "ueberspringen")
  }
  useEffect(() => {
    haltRef.current = halt
  })

  // while a run goes on, this window says so to the bridge every 15 s – a second window (or this
  // one reloaded) then does not run the same jobs again, even during a long Blender render
  useEffect(() => {
    if (!running) return
    runningHere()
    const timer = window.setInterval(() => runningHere(), 15_000)
    return () => {
      window.clearInterval(timer)
      runningHere(true)
    }
  }, [running])

  // reloaded in the middle of a run: the bridge computes the step's job on – the run carries on
  // with it (in the flow it was in), instead of leaving it to compute unseen. Not when a run of
  // this tab is still going (the workshop was only left and opened again)
  const resumed = useRef(false)
  useEffect(() => {
    if (resumed.current || running) return
    if (!useFashionFlows.persist.hasHydrated()) return
    if (useWorkshopRun.getState().run) {
      resumed.current = true
      return
    }
    const flows = useFashionFlows.getState().flows
    const busy = Object.keys(flows).find((f) =>
      flows[f]!.blocks.some((b) => b.status === "running" && b.job)
    )
    // another window (or browser) runs it right now – it is not left over from a reload here; the
    // next time this window comes to the front it reads the workflows again and looks once more
    if (busy && anotherWindowAtWork()) return
    if (busy && busy !== active) return setActive(busy)
    resumed.current = true
    // started after this render, not inside the effect
    if (busy) window.setTimeout(() => void run(flows[busy]!.onlyStep, true))
  })

  // Runde 6: the running workflow is through (finished, stopped or failed) – the first one waiting
  // in the Warteschlange starts by itself. Two renders: first the canvas works with that workflow
  // (startFlow), then its run starts – every step keeps the workflow it began in – and the canvas
  // shows again what is open
  useEffect(() => {
    if (running) return
    if (startFlow) {
      if (active !== startFlow) return
      const id = startFlow
      // started after this render, not inside the effect (as the resume above); a second timer of
      // the same start finds the run going and does nothing
      window.setTimeout(() => {
        if (useWorkshopRun.getState().run) return
        if (useFashionFlows.getState().flows[id]) void run()
        ablaufHerausnehmen(id)
        setStartFlow(null)
      })
      return
    }
    const next = reihe[0]
    if (!next) return
    // deleted meanwhile (or no canvas): out of the list, the next one moves up
    if (!useFashionFlows.getState().flows[next] || next === BLENDER_MODELLE_ID)
      ablaufHerausnehmen(next)
    else window.setTimeout(() => setStartFlow(next))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run belongs to this render on purpose
  }, [running, startFlow, reihe, active])

  /** "Anhalten" in the top row: the run's own stop (useWorkshopRun) – it reaches the jobs of the
      run in the bridge even when the canvas was built anew since it started */
  const stopRun = () => {
    const laufend = useWorkshopRun.getState().run
    if (laufend) laufend.stop()
    else halt()
  }

  /** "Abbrechen" after a pause: what the run made is dropped, every block waits again */
  const discard = () => {
    setPaused(null)
    change(active, (f) => ({
      ...f,
      onlyStep: undefined,
      blocks: f.blocks.map((b) => ({
        ...b,
        status: "idle",
        error: undefined,
        progress: undefined,
        question: undefined,
        job: undefined,
        result: BLOCKS[b.kind].inputs.length ? undefined : b.result,
      })),
    }))
  }

  // ---- editing ----------------------------------------------------------------------

  // Rückgängig: the flow before each of one's own changes (moving, adding, linking, typing,
  // resetting) – up to UNDO_STEPS per flow, kept only while the page is open. Typing in a
  // block counts as one step until it pauses for a moment.
  const [undoStacks, setUndoStacks] = useState<Partial<Record<FlowId, Flow[]>>>(
    {}
  )
  const typing = useRef<number | null>(null)
  const remember = (whileTyping = false) => {
    // one step for a run of keystrokes: a new one only after a short pause
    const merge = whileTyping && typing.current !== null
    if (typing.current !== null) window.clearTimeout(typing.current)
    typing.current = whileTyping
      ? window.setTimeout(() => (typing.current = null), 800)
      : null
    if (merge) return
    const current = useFashionFlows.getState().flows[active]
    setUndoStacks((stacks) => {
      const stack = stacks[active] ?? []
      if (stack.at(-1) === current) return stacks
      return { ...stacks, [active]: [...stack, current].slice(-UNDO_STEPS) }
    })
  }
  const canUndo = !running && (undoStacks[active]?.length ?? 0) > 0
  const undo = () => {
    const stack = undoStacks[active] ?? []
    const before = stack.at(-1)
    if (!before || running) return
    setLinking(null) // the block the line starts at may be gone after this
    setUndoStacks((stacks) => ({ ...stacks, [active]: stack.slice(0, -1) }))
    // the layout goes back; what a run found out (status, results) stays with each block
    const live = new Map(
      useFashionFlows.getState().flows[active].blocks.map((b) => [b.id, b])
    )
    change(active, () => ({
      ...before,
      blocks: before.blocks.map((b) => {
        const now = live.get(b.id)
        return now
          ? {
              ...b,
              status: now.status,
              // a picture deleted by hand (a described Sammelordner's) comes back with it
              result:
                now.result ??
                (BLOCKS[b.kind].inputs.length ? undefined : b.result),
              error: now.error,
              progress: now.progress,
              question: now.question,
            }
          : b
      }),
    }))
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key !== "z") return
      const target = event.target as HTMLElement
      if (target.closest("input, textarea, [contenteditable]")) return
      event.preventDefault()
      undo()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  const edit = (fn: (f: Flow) => Flow) => {
    remember()
    change(active, fn)
  }

  /** `at`: where it was dropped on the canvas – otherwise in view, a little apart from the last */
  const addBlock = (kind: BlockKind, at?: { x: number; y: number }) => {
    // the top left corner of what is in view, on the canvas
    const box = scroller.current?.getBoundingClientRect()
    const view =
      box && plane.current ? point(box.left, box.top) : { x: 0, y: 0 }
    const n = flow.blocks.length
    const id = newBlockId(kind)
    edit((f) => ({
      ...f,
      blocks: [
        ...f.blocks,
        {
          id,
          kind,
          x: at
            ? Math.max(0, Math.round(at.x))
            : Math.max(0, Math.round(view.x)) + 40 + (n % 6) * 24,
          y: at
            ? Math.max(0, Math.round(at.y))
            : Math.max(0, Math.round(view.y)) + 40 + (n % 6) * 24,
          status: "idle",
          ...(kind === "szene" ? { prompt: SCENE_DEFAULT } : {}),
        },
      ],
    }))
  }

  const removeBlock = (id: string) =>
    edit((f) => ({
      // keep the rest of the flow (e.g. resultShift, the moved result box)
      ...f,
      blocks: f.blocks.filter((b) => b.id !== id),
      links: f.links.filter((l) => l.from !== id && l.to !== id),
    }))

  const connect = (from: string, to: string, port: string) =>
    edit((f) => {
      if (from === to || makesLoop(f, from, to)) return f
      return {
        ...f,
        // an input takes one link; an output feeds as many as one likes
        links: [
          ...f.links.filter((l) => !(l.to === to && l.port === port)),
          { id: `${from}>${to}.${port}`, from, to, port },
        ],
      }
    })

  /** Shots on „AI“ (Runde 3, Hendrik 22.11.2026): a Personen-Baustein – a Sammelordner „Person“ on
      „Beschreiben“ (the picture menu, like „Andere Kleidung“; „Eigene Bilder“ takes own photos) –
      left of the Shots (below everything when there is no room), linked to the green connector of
      „Modell“ */
  const personAnlegen = (shots: FlowBlock) => {
    const id = newBlockId("sammelordner")
    edit((f) => {
      const links = f.links.filter(
        (l) => !(l.to === shots.id && l.port === "kiperson")
      )
      const platz = shots.x - BILDMENUE_WIDTH - 120
      // below everything: the blocks' height is not known here – the Shots are long
      const unten = Math.max(...f.blocks.map((b) => b.y)) + 1400
      return {
        ...f,
        blocks: [
          ...f.blocks,
          {
            id,
            kind: "sammelordner",
            name: "Person",
            quelle: "beschreiben",
            x: platz >= 0 ? platz : 0,
            y: platz >= 0 ? shots.y : unten,
            status: "idle",
          },
        ],
        links: [
          ...links,
          { id: `${id}>${shots.id}.kiperson`, from: id, to: shots.id, port: "kiperson" },
        ],
      }
    })
  }

  const dropLink = (to: string, port: string) =>
    edit((f) => ({
      ...f,
      links: f.links.filter((l) => !(l.to === to && l.port === port)),
    }))

  /** the scissors: the link comes apart where it was clicked, then it is gone */
  const zeigeSchere = (event: ReactPointerEvent, farbe: string) => {
    const g = schere.current
    if (!g) return
    const at = point(event.clientX, event.clientY)
    g.setAttribute(
      "transform",
      `translate(${at.x} ${at.y}) scale(${1 / zoomRef.current})`
    )
    g.style.color = farbe
    g.style.display = ""
  }
  const versteckeSchere = () => {
    if (schere.current) schere.current.style.display = "none"
  }

  const cutLink = (event: ReactMouseEvent, link: FlowLink, d: string) => {
    versteckeSchere()
    const at = point(event.clientX, event.clientY)
    const id = `${link.id}-${Math.round(event.timeStamp)}`
    setCuts((all) => [...all, { id, d, ...at }])
    window.setTimeout(
      () => setCuts((all) => all.filter((c) => c.id !== id)),
      600
    )
    dropLink(link.to, link.port)
  }

  /** the input port under the pointer, when it may take this link */
  const portAt = (clientX: number, clientY: number, from: Linking) => {
    const el = document
      .elementFromPoint(clientX, clientY)
      ?.closest<HTMLElement>("[data-port]")
    if (!el || !accepts(el.dataset.type, from.type)) return null
    const to = el.dataset.block!
    if (to === from.from) return null
    return { to, port: el.dataset.port! }
  }

  const startLink = (
    event: ReactPointerEvent,
    from: string,
    type: PortType
  ) => {
    event.preventDefault()
    event.stopPropagation()
    const start = { x: event.clientX, y: event.clientY }
    const at = point(event.clientX, event.clientY)
    let current: Linking = { from, type, ...at, sticky: false }
    setLinking(current)
    const move = (e: PointerEvent) => {
      current = { ...current, ...point(e.clientX, e.clientY) }
      setLinking(current)
    }
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      const target = portAt(e.clientX, e.clientY, current)
      if (target) {
        connect(from, target.to, target.port)
        setLinking(null)
      } else if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) {
        setLinking({ ...current, sticky: true }) // a click: the line waits for the next one
      } else setLinking(null)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  // a line started by a click follows the pointer; the next click ends it
  useEffect(() => {
    if (!linking?.sticky) return
    const from = linking
    const move = (e: PointerEvent) =>
      setLinking((l) => (l ? { ...l, ...point(e.clientX, e.clientY) } : l))
    const down = (e: PointerEvent) => {
      const target = portAt(e.clientX, e.clientY, from)
      if (target) {
        e.preventDefault()
        e.stopPropagation()
        connect(from.from, target.to, target.port)
      }
      setLinking(null)
    }
    const key = (e: KeyboardEvent) => e.key === "Escape" && setLinking(null)
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerdown", down, true)
    window.addEventListener("keydown", key)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerdown", down, true)
      window.removeEventListener("keydown", key)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a sticky line starts
  }, [linking?.sticky, linking?.from])

  /** grabbing an input that has a link loosens it and carries it on from its source */
  const regrab = (event: ReactPointerEvent, block: FlowBlock, port: string) => {
    const link = flow.links.find((l) => l.to === block.id && l.port === port)
    if (!link) return
    const type = BLOCKS[block.kind].inputs.find((p) => p.id === port)!.type
    dropLink(block.id, port)
    startLink(event, link.from, type)
  }

  /** The result box moves like a block; its place is kept relative to the last block. */
  const dragResult = (event: ReactPointerEvent) => {
    if ((event.target as HTMLElement).closest("button, a, video, input")) return
    event.preventDefault()
    const start = point(event.clientX, event.clientY)
    const origin = flow.resultShift ?? { x: 0, y: 0 }
    let moved = false
    const move = (e: PointerEvent) => {
      const now = point(e.clientX, e.clientY)
      if (!moved) remember()
      moved = true
      change(active, (f) => ({
        ...f,
        resultShift: {
          x: origin.x + now.x - start.x,
          y: origin.y + now.y - start.y,
        },
      }))
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  /** The right edge of a block with several pictures: dragging it makes the block wider or
      narrower – its pictures grow with it. */
  /** A block pulled wider or narrower at a side or a corner: from the left, its right edge stays
      where it is; the height follows the content. */
  const resizeBlock = (
    event: ReactPointerEvent,
    block: FlowBlock,
    side: "l" | "r"
  ) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const start = point(event.clientX, event.clientY).x
    const origin = blockWidth(block, flow)
    const right = block.x + origin
    let moved = false
    const move = (e: PointerEvent) => {
      if (!moved) remember()
      moved = true
      const dx = point(e.clientX, e.clientY).x - start
      // from the left edge the block grows to the left: not past the canvas' left edge
      // Beleuchtung and Lichtstufen may grow much wider: their pictures become bigger (Hendrik 19.11.2026)
      // the picture menu of the AI Studio (Runde 3): its own width, far wider
      const menue = mitBildMenue(block, flow)
      const max = menue
        ? BILDMENUE_MAX
        : block.kind === "lichter" || block.kind === "lichtstufen"
          ? 1280
          : MAX_WIDTH
      const limit = side === "l" ? Math.min(max, right) : max
      const w = Math.round(
        Math.min(
          limit,
          Math.max(menue ? BILDMENUE_MIN : WIDTH, side === "l" ? origin - dx : origin + dx)
        )
      )
      const breite = menue ? { wBild: w } : { w }
      patchBlock(
        active,
        block.id,
        side === "l" ? { ...breite, x: right - w } : breite
      )
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  const dragBlock = (event: ReactPointerEvent, block: FlowBlock) => {
    if ((event.target as HTMLElement).closest("button, input")) return
    event.preventDefault()
    const start = point(event.clientX, event.clientY)
    const origin = { x: block.x, y: block.y }
    let moved = false
    let held = { x: event.clientX, y: event.clientY }
    let frame = 0
    const place = () => {
      const now = point(held.x, held.y)
      // a growth not on screen yet: the canvas is about to move by that much
      now.x += grown.current.x / zoomRef.current
      now.y += grown.current.y / zoomRef.current
      const x = origin.x + now.x - start.x
      const y = origin.y + now.y - start.y
      // past the left or top edge the canvas grows there: everything else in this flow moves
      // right or down by as much (the view along with it), the block in hand stays under the
      // pointer – one "Rückgängig" puts it all back
      const gx = Math.max(0, -x)
      const gy = Math.max(0, -y)
      if (!gx && !gy) {
        patchBlock(active, block.id, { x, y })
        return
      }
      grown.current = {
        x: grown.current.x + gx * zoomRef.current,
        y: grown.current.y + gy * zoomRef.current,
      }
      change(active, (f) => ({
        ...f,
        blocks: f.blocks.map((b) =>
          b.id === block.id
            ? { ...b, x: Math.max(0, x), y: Math.max(0, y) }
            : { ...b, x: b.x + gx, y: b.y + gy }
        ),
      }))
    }
    // held still in a strip along the canvas' edge: the view moves on (and the canvas grows
    // at the left and top) for as long as the block is held there
    const tick = () => {
      frame = 0
      const box = scroller.current
      const edge = box?.getBoundingClientRect()
      if (!box || !edge) return
      const push = (inside: number) =>
        Math.min(1, Math.max(0, (EDGE - inside) / EDGE))
      const dx = push(edge.right - held.x) - push(held.x - edge.left)
      const dy = push(edge.bottom - held.y) - push(held.y - edge.top)
      if (!dx && !dy) return
      box.scrollLeft += dx * EDGE_STEP
      box.scrollTop += dy * EDGE_STEP
      place()
      frame = requestAnimationFrame(tick)
    }
    const move = (e: PointerEvent) => {
      held = { x: e.clientX, y: e.clientY }
      if (!moved) remember()
      moved = true
      place()
      if (!frame) frame = requestAnimationFrame(tick)
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      cancelAnimationFrame(frame)
      frame = 0
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  /** A building block from the list: a click adds it in view, dragging it puts it where one
      lets go on the canvas (anywhere else: nothing happens). */
  const dragFromList = (event: ReactPointerEvent, kind: BlockKind) => {
    if (event.button !== 0) return
    dragged.current = false
    const start = { x: event.clientX, y: event.clientY }
    const overCanvas = (clientX: number, clientY: number) => {
      const box = scroller.current?.getBoundingClientRect()
      return (
        !!box &&
        box.width > 0 &&
        clientX >= box.left &&
        clientX <= box.right &&
        clientY >= box.top &&
        clientY <= box.bottom
      )
    }
    const stop = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", stop)
      setCarrying(null)
    }
    const move = (e: PointerEvent) => {
      // a few pixels first, so a slightly shaky click stays a click
      if (
        !dragged.current &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5
      )
        return
      dragged.current = true
      setCarrying({
        kind,
        x: e.clientX,
        y: e.clientY,
        over: overCanvas(e.clientX, e.clientY),
      })
    }
    const up = (e: PointerEvent) => {
      stop()
      if (!dragged.current || !overCanvas(e.clientX, e.clientY)) return
      const at = point(e.clientX, e.clientY)
      addBlock(kind, { x: at.x - GRAB.x, y: at.y - GRAB.y })
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", stop)
  }

  // Pressing on the free dotted grid (not on a block or a link) and dragging moves the view;
  // where one lets go, it stays – the canvas needs no scroll bars.
  const [panning, setPanning] = useState(false)
  // a building block from the list in hand, on its way to the canvas
  // The list of building blocks (with the recent projects) reaches from the top to the bottom.
  // Folded, it waits as a button at the top left beside the flow's title – remembered per browser.
  // Folding: first the list goes up into that button (motion "ein"), then the canvas grows to
  // the left into the free room (wide). Unfolding the other way round: the canvas first, then
  // the list (motion "aus").
  const [folded, setFolded] = useState(false)
  const [motion, setMotion] = useState<"ein" | "aus" | null>(null)
  const [wide, setWide] = useState(false)
  const [slide, setSlide] = useState(false)
  useEffect(() => {
    // read right after the first paint (the server never sees this browser's storage)
    const timer = window.setTimeout(() => {
      try {
        if (window.localStorage.getItem(FOLD_KEY) === "1") {
          setFolded(true)
          setWide(true)
        }
      } catch {
        // no storage (private window): the list starts open
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])
  const still = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  /** the canvas changes width at its left edge: the blocks stay where they are on the screen */
  const widen = (next: boolean) => {
    sliding.current = true
    window.clearTimeout(slid.current)
    slid.current = window.setTimeout(
      () => (sliding.current = false),
      FOLD_MS + 200
    )
    setSlide(!still())
    setWide(next)
  }
  // the steps follow each other by the clock (as long as each movement takes), not by the
  // browser's "animation over" – that one does not come while the window is hidden
  const step = useRef(0)
  const after = (then: () => void) => {
    window.clearTimeout(step.current)
    step.current = window.setTimeout(then, FOLD_MS)
  }
  const fold = (next: boolean) => {
    try {
      window.localStorage.setItem(FOLD_KEY, next ? "1" : "0")
    } catch {
      // no storage: folded only until the page reloads
    }
    if (still()) {
      window.clearTimeout(step.current)
      setMotion(null)
      setFolded(next)
      widen(next)
      return
    }
    if (next) {
      // folding: first the list goes up into its button, then the canvas takes the room
      setMotion("ein")
      after(() => {
        setFolded(true)
        setMotion(null)
        widen(true)
        after(() => setSlide(false))
      })
    } else {
      // unfolding: first the canvas makes room, then the list comes down from its button
      widen(false)
      after(() => {
        setSlide(false)
        setFolded(false)
        setMotion("aus")
        after(() => setMotion(null))
      })
    }
  }
  const [carrying, setCarrying] = useState<{
    kind: BlockKind
    x: number
    y: number
    over: boolean
  } | null>(null)
  // a drag from the list ends with a click on the same entry – that one adds nothing
  const dragged = useRef(false)
  const panView = (event: ReactPointerEvent) => {
    // middle button pans from anywhere (also over a block); left button only on the free grid
    const middle = event.button === 1
    if (
      !middle &&
      event.target !== plane.current &&
      event.target !== pad.current &&
      event.target !== scroller.current
    )
      return
    const box = scroller.current
    if (!box || (event.button !== 0 && !middle)) return
    if (!middle) event.preventDefault()
    const start = { x: event.clientX, y: event.clientY }
    const origin = { left: box.scrollLeft, top: box.scrollTop }
    // not into the void with one pull (see grenze): already further away, the pull only goes back
    const g = grenze()
    const [linksMin, linksMax] = g ? [Math.min(g.x[0], 0), Math.max(g.x[1], 0)] : [-Infinity, Infinity]
    const [obenMin, obenMax] = g ? [Math.min(g.y[0], 0), Math.max(g.y[1], 0)] : [-Infinity, Infinity]
    // and a block stays in view: where none would, the view stops – or slides along that edge
    // (nothing in view already: free within the limit, to find the way back)
    const halten = !!g && g.zeigt(0, 0)
    let jetzt: [number, number] = [0, 0]
    setPanning(true)
    const move = (e: PointerEvent) => {
      const x = Math.min(linksMax, Math.max(linksMin, e.clientX - start.x))
      const y = Math.min(obenMax, Math.max(obenMin, e.clientY - start.y))
      if (!halten || g.zeigt(x, y)) jetzt = [x, y]
      else if (g.zeigt(x, jetzt[1])) jetzt = [x, jetzt[1]]
      else if (g.zeigt(jetzt[0], y)) jetzt = [jetzt[0], y]
      box.scrollLeft = origin.left - jetzt[0]
      box.scrollTop = origin.top - jetzt[1]
    }
    const up = () => {
      setPanning(false)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  // ---- drawing ----------------------------------------------------------------------

  // ports measured beside their content (the Vergleich, the Kameraposition)
  const portLagen = usePortLagen((s) => s.lagen)
  // FSK 18 (20.11.2026): a figure without clothes for the upper body or the hips in this flow – all
  // its result pictures are covered while the protection is on (components/studio/fsk18.tsx)
  const vorlagenListe = useBlenderVorlagen((s) => s.vorlagen)
  const flowFsk18 = flow.blocks.some((b) => {
    const id = b.modell?.vorlage
    const v = id ? vorlagenListe.find((x) => x.id === id) : undefined
    // die Professorin without jacket or trousers counts too (lib/studio/blender-vorlagen.ts zeigtHaut)
    return !!v && (dazFsk18(v.daz) || zeigtHaut(v))
  })
  const byId = new Map(flow.blocks.map((b) => [b.id, b]))
  const outPoint = (b: FlowBlock) => ({
    x: b.x + blockWidth(b, flow),
    y: b.y + ausLage(seitlichVon(b.kind, portLagen[b.id])),
  })
  const inPoint = (b: FlowBlock, port: string) => {
    // its row among the inputs shown (Shots: „Modell“ and „KI-Person“ share the first, one connector
    // above the other – portVersatz)
    const index = portReihe(b, port)
    return {
      x: b.x,
      y:
        b.y +
        inLage(seitlichVon(b.kind, portLagen[b.id]), port, Math.max(0, index)) +
        portVersatz(b, port),
    }
  }
  const curve = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const dx = Math.max(50, Math.abs(b.x - a.x) / 2)
    return `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`
  }
  // what this flow made last – right of its last block; the recent projects below the
  // building blocks are this flow's too
  const flowProjects = projects.filter((p) => p.ablauf === active)
  const result = running ? undefined : flowProjects[0]
  // Blender Studio: right of the Render, wherever it stands (Hendrik 22.11.2026, Runde 4 Punkt 8)
  const last = flow.blocks.find((b) => b.kind === "gwrender") ?? flow.blocks.reduce<FlowBlock | undefined>(
    (a, b) => (!a || b.x > a.x ? b : a),
    undefined
  )
  // Charakter-Sheet: the result box twice as big – the 16:9 sheet is readable (Hendrik 08.12.2026)
  const resultBreite = active === "charakter-sheet" ? 680 : 340
  const resultAt = {
    x: Math.max(
      0,
      (last?.x ?? 0) +
        (last ? blockWidth(last, flow) : WIDTH) +
        56 +
        (flow.resultShift?.x ?? 0)
    ),
    y: Math.max(0, (last?.y ?? 0) + portY(0) - 30 + (flow.resultShift?.y ?? 0)),
  }
  useEffect(() => {
    if (!result || !revealResult.current) return
    revealResult.current = false
    resultBox.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "nearest",
    })
  }, [result])
  const width = Math.max(
    ...flow.blocks.map((b) => b.x + blockWidth(b, flow) + 160),
    result ? resultAt.x + resultBreite + 40 : 0,
    900
  )
  const height = Math.max(
    ...flow.blocks.map((b) => b.y + 420),
    result ? resultAt.y + resultBreite - 20 : 0,
    600
  )
  // how far the blocks and the result really reach (their height is only known on screen):
  // right and below, the free room ends where the outermost one still shows a little
  const [extent, setExtent] = useState({ right: 0, bottom: 0 })
  useLayoutEffect(() => {
    let right = 0
    let bottom = 0
    for (const child of plane.current?.children ?? []) {
      if (!(child instanceof HTMLElement)) continue
      right = Math.max(right, child.offsetLeft + child.offsetWidth)
      bottom = Math.max(bottom, child.offsetTop + child.offsetHeight)
    }
    setExtent((e) =>
      e.right === right && e.bottom === bottom ? e : { right, bottom }
    )
  }, [flow.blocks, result, resultAt.x, resultAt.y])
  const room = {
    right: Math.max(0, extent.right * zoom + margin.x - width * zoom),
    bottom: Math.max(0, extent.bottom * zoom + margin.y - height * zoom),
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-3 px-4 pt-4 pb-4">
      {/* the top row: the folded list's button, the flow's title and right beside it the start */}
      <div className="flex h-10 shrink-0 items-center gap-3 whitespace-nowrap">
        {/* which workflow is open is chosen in the sidebar, right under Home */}
        <div className="flex w-48 shrink-0">
          {/* Professor 21.11.2026: with the projects open, „Zurück zum Ablauf“ stands right here,
              exactly as wide and high as „Bausteine“ – closing them, „Bausteine“ is back, no jump */}
          {folded && showProjects ? (
            <button
              type="button"
              onClick={() => setShowProjects(false)}
              title="Zurück zum Ablauf"
              className="flex h-[30px] w-full items-center justify-between gap-1.5 rounded-full border border-red-500/70 bg-black/40 px-3 text-[11px] leading-none font-bold tracking-wide text-red-400 uppercase backdrop-blur-md transition-colors hover:border-red-400 hover:bg-red-500/15 hover:text-red-300"
            >
              <span className="flex items-center gap-1.5">
                <ArrowLeft className="size-3.5" />
                Zurück zum Ablauf
              </span>
            </button>
          ) : folded ? (
            <button
              type="button"
              onClick={() => fold(false)}
              title="Bausteine wieder ausklappen"
              aria-label="Bausteine ausklappen"
              // as wide as the list it stands for, a little lower than the title beside it
              className="flex h-[30px] w-full items-center justify-between gap-1.5 rounded-full border border-white/10 bg-black/40 px-3 text-[11px] leading-none font-semibold tracking-wide text-q-text-secondary uppercase backdrop-blur-md transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <span className="flex items-center gap-1.5">
                <Blocks className="size-3.5" />
                Bausteine
              </span>
              <ChevronDown className="size-3.5" />
            </button>
          ) : null}
        </div>
        <h1
          className="min-w-0 truncate text-2xl font-bold tracking-tight text-foreground"
          title={
            entry ? FLOWS.find((f) => f.id === entry.preset)?.hint : undefined
          }
        >
          {entry?.title ?? "Fashion Max Planck"}
        </h1>
        {/* Professor 21.11.2026: on the projects page only the title stays – no start, no reset */}
        <div className={cn("flex shrink-0 items-center gap-2", showProjects && "hidden")}>
          {laeuftAnderswo && platz ? (
            // Runde 6: waiting in the Warteschlange – its place; a click takes it out again
            <WartetButton
              platz={platz}
              onClick={() => ablaufHerausnehmen(active)}
            />
          ) : laeuftAnderswo ? (
            // Runde 6: grey while another runs – hovering it: „In Warteschlange schicken“
            <EinreihenButton
              title={`Gerade läuft ${laufName ? `„${laufName}“` : "ein anderer Ablauf"} – es gibt nur eine Warteschlange für die Grafikkarte. Ein Klick reiht diesen Ablauf ein: er startet von selbst, sobald der laufende fertig ist.`}
              onClick={() => ablaufEinreihen(active)}
            />
          ) : running ? (
            <>
              <button
                type="button"
                onClick={stopRun}
                title="Anhalten – beendet auch den Auftrag, den die Brücke gerade dafür rechnet"
                className="flex h-10 w-52 items-center justify-center gap-2 rounded-full border-2 border-red-400/60 bg-black/50 px-5 text-base font-semibold text-red-300 backdrop-blur-md hover:bg-red-500/15"
              >
                <Pause className="size-4 fill-current" />
                Anhalten
              </button>
              {/* Runde 6: how many workflows wait behind this one */}
              {reihe.length ? (
                <span
                  title={`In der Warteschlange: ${reihe
                    .map(
                      (f) =>
                        useFashionFlows
                          .getState()
                          .entries.find((e) => e.id === f)?.title ?? f
                    )
                    .join(", ")}`}
                  className="flex h-10 items-center rounded-full border-2 border-primary/50 bg-black/50 px-3 text-base font-bold text-primary tabular-nums backdrop-blur-md"
                >
                  +{reihe.length}
                </span>
              ) : null}
            </>
          ) : paused ? (
            <>
              {/* Hendrik 19.11.2026: „Fortsetzen“ where „Anhalten“ was, bin and pause to its right */}
              <StartButton
                onClick={() => void run(flow.onlyStep, true)}
              >
                Fortsetzen
              </StartButton>
              {/* one oval: throw the run away | the red pause it is in */}
              <span className="flex h-10 items-stretch overflow-hidden rounded-full border-2 border-red-400/60 bg-black/50 backdrop-blur-md">
                <button
                  type="button"
                  onClick={discard}
                  title="Abbrechen – alles von diesem Durchlauf verwerfen und aufräumen"
                  aria-label="Abbrechen und aufräumen"
                  className="flex items-center px-4 py-1 text-red-300 transition-colors hover:bg-red-500 hover:text-black"
                >
                  <Trash2 className="size-4" />
                </button>
                <span aria-hidden className="my-1.5 w-px bg-white/20" />
                <span
                  title="Angehalten"
                  className="flex items-center px-4 py-1 text-red-400"
                >
                  <Pause className="size-4 fill-current" />
                </span>
              </span>
            </>
          ) : (
            <StartButton
              disabled={flow.blocks.length === 0}
              onClick={() => void run()}
            >
              Ablauf starten
            </StartButton>
          )}
        </div>
        {/* Professor 20.11.2026: „Alle Projekte“ no longer up here – it is the folder left of the
            zoom at the bottom left and the wide button under the result; back with „Zurück zum
            Ablauf“ on the projects page. This gap keeps „Zurücksetzen“ on the right. */}
        <div className="min-w-0 flex-1" />
        {/* Hendrik 27.11.2026: a look under the hood – the workflow exactly as it went to ComfyUI */}
        {!showProjects ? <ComfyRohform /> : null}
        {/* Hendrik 19.11.2026: „Zurücksetzen“ in the top row, „Rückgängig“ in the canvas */}
        {entry && !showProjects ? (
          <button
            type="button"
            disabled={running}
            onClick={() => {
              remember()
              setPaused(null)
              reset(active)
            }}
            title={
              entry.preset
                ? "Bausteine und Verbindungen wie am Anfang"
                : "Fläche leeren – alle Bausteine und Verbindungen gehen"
            }
            aria-label="Zurücksetzen – Bausteine und Verbindungen wie am Anfang"
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-black/40 px-4 py-1.5 text-q-body-sm-medium text-q-text-secondary backdrop-blur-md hover:text-foreground disabled:opacity-40"
          >
            <RotateCcw className="size-4" />
            Zurücksetzen
          </button>
        ) : null}
      </div>

      <div
        className={cn(
          "flex min-h-0 flex-1",
          // the list's width and the gap beside it – folded, the canvas takes that room
          wide ? "ml-0" : "ml-[204px]",
          slide &&
            "transition-[margin-left] duration-[520ms] ease-[cubic-bezier(0.65,0,0.35,1)] motion-reduce:transition-none"
        )}
      >
        <div className="relative min-h-0 min-w-0 flex-1">
          {/* bottom left: the zoom – big, without a bubble (Hendrik 19.11.2026: about half the gauge's height);
              left of it the folder to all projects, as big and bold as the digits (Professor 20.11.2026) */}
          <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1">
            {showProjects ? null : (
              <ProjectsFolderButton count={projects.length} onClick={openProjects} />
            )}
            {showProjects ? null : (
              <button
                type="button"
                onClick={() => zoomTo(1)}
                title="Mausrad: rein- und rauszoomen – Klick: zurück auf 100 %"
                aria-label={`Ansicht ${Math.round(zoom * 100)} Prozent – auf 100 Prozent zurücksetzen`}
                className="px-1 text-[36px] leading-none font-black text-white/45 tabular-nums drop-shadow-[0_1px_6px_rgba(0,0,0,0.7)] transition-colors hover:text-white"
              >
                {Math.round(zoom * 100)} %
              </button>
            )}
          </div>
          {showProjects ? (
            <ProjectsView
              projects={projects}
              onDelete={(id) => void removeProject(id)}
            />
          ) : null}
          <div
            hidden={showProjects}
            ref={scroller}
            onPointerDown={panView}
            className={cn(
              "relative h-full touch-none [scrollbar-width:none] overflow-auto rounded-2xl border border-white/10 bg-[radial-gradient(circle,rgba(255,255,255,0.07)_1px,transparent_1px)] [background-size:22px_22px] bg-local fw-raster transition-[border-color,box-shadow] [&::-webkit-scrollbar]:hidden",
              panning ? "cursor-grabbing select-none" : "cursor-grab",
              carrying?.over &&
                "border-primary/60 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--primary)_40%,transparent)]"
            )}
          >
            <div
              ref={pad}
              className="w-max"
              style={{
                padding: `${margin.y}px ${room.right}px ${room.bottom}px ${margin.x}px`,
              }}
            >
              <div
                ref={plane}
                className="relative"
                style={{
                  width,
                  height,
                  transform: `scale(${zoom})`,
                  transformOrigin: "0 0",
                  // the scaled canvas takes the room it shows, not the one it is laid out in
                  marginRight: width * (zoom - 1),
                  marginBottom: height * (zoom - 1),
                }}
              >
                <svg
                  className="pointer-events-none absolute inset-0"
                  width={width}
                  height={height}
                >
                  {flow.links.flatMap((l) => {
                    const a = byId.get(l.from)
                    const b = byId.get(l.to)
                    if (!a || !b) return []
                    // Brennweiten-Studio chained: Objektiv → Vergleich is gone, both blink on the switch
                    const kette = kettenLinie(flow, l)
                    if (kette.versteckt) return []
                    // Brennweiten-Studio (Hendrik 22.11.2026, Runde 4, Punkt 14): the Blender-Modell
                    // feeds both series – two lines, one to each row; a series switched off loses
                    // its line (blinking, see modellLinien in lib/studio/kamera-kette.ts)
                    const zweiLinien =
                      l.port === "modell" && b.kind === "studioreihe"
                        ? modellLinien(flow, b.id)
                        : undefined
                    const zweiteLage = portLagen[b.id]?.["modell-objektiv"]
                    const ziele = (
                      zweiLinien
                        ? [
                            {
                              key: l.id,
                              ende: inPoint(b, l.port),
                              sicht: zweiLinien.wandert,
                            },
                            ...(zweiteLage !== undefined
                              ? [
                                  {
                                    key: `${l.id}-objektiv`,
                                    ende: { x: b.x, y: b.y + zweiteLage },
                                    sicht: zweiLinien.objektiv,
                                  },
                                ]
                              : []),
                          ]
                        : [{ key: l.id, ende: inPoint(b, l.port), sicht: kette }]
                    )
                      .filter((z) => !z.sicht.versteckt)
                      .map((z) => ({ ...z, l, a, b }))
                    return ziele
                  }).map(({ key, ende, sicht, l, a, b }) => {
                    const einstell = EINSTELL_TYPEN.has(
                      BLOCKS[a.kind].output ?? ""
                    )
                    const flowing = b.status === "running"
                    const held =
                      !flowing &&
                      valueOf(a) !== undefined &&
                      !flow.links.some((o) => o.from === b.id)
                    const d = curve(outPoint(a), ende)
                    return (
                      <g
                        key={key}
                        // Shots: a line to the input the switch does not use is faint
                        className={cn(
                          "group",
                          portUnbenutzt(b, l.port) && "opacity-30"
                        )}
                        style={
                          sicht.animation
                            ? {
                                animation: sicht.animation,
                                pointerEvents: "none",
                              }
                            : undefined
                        }
                      >
                        <path
                          d={d}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={14}
                          className="fw-schere"
                          style={{ pointerEvents: running ? "none" : "stroke" }}
                          onClick={(event) => cutLink(event, l, d)}
                          onPointerMove={(event) =>
                            // Hendrik 26.11.2026: immer rot – derselbe Ton wie die rot leuchtende Linie
                            zeigeSchere(event, "var(--color-red-400)")
                          }
                          onPointerLeave={versteckeSchere}
                        >
                          <title>Verbindung durchschneiden</title>
                        </path>
                        <path
                          d={d}
                          fill="none"
                          strokeWidth={flowing ? 3.5 : 2.5}
                          strokeLinecap="round"
                          strokeDasharray={held ? undefined : "0.1 10"}
                          className={cn(
                            "transition-[stroke] group-hover:stroke-red-400",
                            flowing && "fw-flow"
                          )}
                          stroke={
                            // a settings block switched off: its series is left out, the line grey
                            einstell && a.off
                              ? "rgba(255,255,255,0.18)"
                              : flowing || held
                              ? einstell
                                ? EINSTELL_ORANGE
                                : "var(--primary)"
                              : einstell
                                ? "rgba(232,125,13,0.55)"
                                : "rgba(255,255,255,0.35)"
                          }
                        />
                      </g>
                    )
                  })}
                  {/* the scissors: their middle is the cut */}
                  <g
                    ref={schere}
                    aria-hidden
                    style={{ display: "none", pointerEvents: "none" }}
                  >
                    <g className="fw-schere-puls">
                      <g
                        transform="translate(-14 -14) scale(1.1667)"
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        {[
                          { stroke: "#000", width: 4, opacity: 0.75 },
                          { stroke: "currentColor", width: 2, opacity: 1 },
                        ].map((s) => (
                          <g
                            key={s.width}
                            stroke={s.stroke}
                            strokeWidth={s.width}
                            strokeOpacity={s.opacity}
                          >
                            <circle cx={6} cy={6} r={3} />
                            <circle cx={6} cy={18} r={3} />
                            <path d="M8.12 8.12 12 12M20 4 8.12 15.88M14.8 14.8 20 20" />
                          </g>
                        ))}
                      </g>
                    </g>
                  </g>
                  {cuts.map((c) => (
                    <g key={c.id} className="fw-cut">
                      <mask
                        id={`schnitt-${c.id}`}
                        maskUnits="userSpaceOnUse"
                        x={0}
                        y={0}
                        width={width}
                        height={height}
                      >
                        <rect width={width} height={height} fill="white" />
                        <circle
                          cx={c.x}
                          cy={c.y}
                          className="fw-cut-gap"
                          fill="black"
                        />
                      </mask>
                      <path
                        d={c.d}
                        fill="none"
                        stroke="var(--color-red-400)"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeDasharray="0.1 10"
                        mask={`url(#schnitt-${c.id})`}
                      />
                    </g>
                  ))}
                  {result && last ? (
                    <path
                      d={curve(outPoint(last), {
                        x: resultAt.x,
                        y: resultAt.y + 30,
                      })}
                      fill="none"
                      stroke="var(--primary)"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                    />
                  ) : null}
                  {linking && byId.get(linking.from) ? (
                    <path
                      d={curve(outPoint(byId.get(linking.from)!), linking)}
                      fill="none"
                      stroke={
                        EINSTELL_TYPEN.has(linking.type)
                          ? EINSTELL_ORANGE
                          : "var(--primary)"
                      }
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeDasharray="0.1 10"
                      className="fw-flow"
                    />
                  ) : null}
                </svg>

                <Fsk18Bereich.Provider value={flowFsk18}>
                {flow.blocks.map((block) => (
                  <BlockCard
                    key={block.id}
                    block={block}
                    flow={flow}
                    running={running}
                    unavailable={
                      block.kind === "kleidung3d" ? unavailable3d : undefined
                    }
                    linking={linking}
                    library={library}
                    upload={upload}
                    onDrag={(event) => dragBlock(event, block)}
                    onResize={(event, side) => resizeBlock(event, block, side)}
                    onLinkStart={(event) =>
                      startLink(event, block.id, BLOCKS[block.kind].output!)
                    }
                    onRegrab={(event, port) => regrab(event, block, port)}
                    onPatch={(patch) => {
                      remember(true)
                      patchBlock(active, block.id, patch)
                      // Brennweiten-Studio chained: the partner's points move along
                      for (const [id, folge] of kettenFolgen(flow, block, patch))
                        patchBlock(active, id, folge)
                    }}
                    onRemove={() => removeBlock(block.id)}
                    onRun={() => void run(block.id)}
                    onPaint={() => void run(block.id, false, true)}
                    onWeiter={() => {
                      // a close-up rolled anew: it and what it feeds (the sheet) run again,
                      // everything else keeps what it made
                      const now = useFashionFlows.getState().flows[active]
                      for (const l of now?.links ?? [])
                        if (l.from === block.id)
                          patchBlock(active, l.to, { status: "paused" })
                      void run(undefined, true)
                    }}
                    onFabric={setFabric}
                    onAnswer={(choice) => answer(block.id, choice)}
                    onStop={halt}
                    onPersonAnlegen={() => personAnlegen(block)}
                  />
                ))}
                </Fsk18Bereich.Provider>
                <KameraKetten
                  flow={flow}
                  punktVon={outPoint}
                  disabled={running}
                  onPatch={(patches) => {
                    remember()
                    for (const [id, patch] of patches)
                      patchBlock(active, id, patch)
                  }}
                />
                {result && last ? (
                  <div
                    ref={resultBox}
                    onPointerDown={dragResult}
                    title="Zum Verschieben ziehen"
                    className="absolute cursor-grab active:cursor-grabbing"
                    style={{ left: resultAt.x, top: resultAt.y }}
                  >
                    <Fsk18Bereich.Provider value={flowFsk18}>
                      <ProjectResult
                        project={result}
                        onDelete={(id) => void removeProject(id)}
                        onShowAll={openProjects}
                        breite={resultBreite}
                      />
                    </Fsk18Bereich.Provider>
                  </div>
                ) : null}
                {flow.blocks.length === 0 ? (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-q-body-sm-regular text-q-text-tertiary">
                    Links einen Baustein anklicken, um anzufangen.
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          {showProjects ? null : (
            <>
              {/* top right in the canvas: one step back („Zurücksetzen“ is in the top row) */}
              <div className="absolute top-3 right-3 flex items-center gap-2">
                {/* one step back – red, so it is found at once */}
                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={undo}
                  title="Rückgängig (Strg+Z) – den letzten Schritt zurücknehmen"
                  aria-label="Rückgängig"
                  className="flex shrink-0 items-center gap-1.5 rounded-full border-2 border-red-500/80 bg-black/40 px-4 py-1.5 text-q-body-sm-medium font-semibold text-red-300 backdrop-blur-md transition-all hover:bg-red-500 hover:text-black hover:shadow-[0_0_16px_rgba(239,68,68,0.55)] disabled:opacity-40 disabled:hover:bg-black/40 disabled:hover:text-red-300 disabled:hover:shadow-none"
                >
                  <Undo2 className="size-4" />
                  Rückgängig
                </button>
              </div>
              {/* bottom right: the graphics card's needles (the start button sits beside the title) */}
              <div className="pointer-events-none absolute right-4 bottom-4">
                {/* what the graphics card is doing – only the needles, no panel behind them */}
                <div className="[&>*]:pointer-events-auto">
                  <SystemGauges />
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* the list of building blocks, from the top to the bottom */}
      {folded ? null : (
        <div className="absolute top-4 bottom-4 left-4 flex w-48">
          <aside
            className={cn(
              "flex w-full flex-col gap-1 rounded-2xl border border-white/10 bg-white/[0.02] p-2",
              // folding: the list keeps its size and shape, only its visible part goes up until it
              // is exactly the button beside the title (fw-einklappen, clip-path) – and back down
              motion ? "overflow-hidden" : "overflow-y-auto",
              motion === "ein" && "fw-einklappen",
              motion === "aus" && "fw-ausklappen",
              carrying && "select-none"
            )}
          >
            {/* the whole heading folds the list – word, gap and arrow. With the projects open it is
                „Zurück zum Ablauf“, in the very same place and size (Professor 21.11.2026) */}
            {showProjects ? (
              <button
                type="button"
                onClick={() => setShowProjects(false)}
                title="Zurück zum Ablauf"
                className="-mx-0.5 flex shrink-0 items-center gap-2 rounded-lg bg-white/[0.06] pt-1 pr-1.5 pb-1.5 pl-2.5 text-red-400 transition-colors hover:bg-red-500/15 hover:text-red-300"
              >
                <ArrowLeft className="size-4" />
                <span className="text-xs font-bold tracking-wide uppercase">
                  Zurück zum Ablauf
                </span>
              </button>
            ) : (
            <button
              type="button"
              onClick={() => fold(true)}
              title="Bausteine einklappen – sie warten oben neben dem Titel, die Fläche wird breiter"
              aria-label="Bausteine einklappen"
              className="group/fold -mx-0.5 flex shrink-0 items-center justify-between gap-2 rounded-lg pt-1 pr-1.5 pb-1.5 pl-2.5 text-q-text-tertiary transition-colors hover:bg-white/[0.06] hover:text-foreground"
            >
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase group-hover/fold:text-foreground">
                Bausteine
              </span>
              <ChevronDown className="size-4" />
            </button>
            )}
            {[...BLOCK_ORDER, ...RETIRED_BLOCKS]
              .filter(
                (kind) =>
                  // what the flow already has, it can always get once more
                  flow.blocks.some((b) => b.kind === kind) ||
                  (!RETIRED_BLOCKS.includes(kind) &&
                    (!entry?.preset ||
                      !BLOCKS[kind].only ||
                      BLOCKS[kind].only.includes(entry.preset)))
              )
              .map((kind) => {
                const Icon = ICONS[kind]
                const missing =
                  kind === "kleidung3d" ? unavailable3d : undefined
                return (
                  <button
                    key={kind}
                    type="button"
                    disabled={running || !!missing}
                    onPointerDown={(event) =>
                      !running && !missing && dragFromList(event, kind)
                    }
                    onClick={() => {
                      if (dragged.current) dragged.current = false
                      else addBlock(kind)
                    }}
                    title={missing ?? BLOCKS[kind].hint}
                    // Professor 20.11.2026: white and clear like the workflows in the sidebar, not grey
                    className="group flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-q-body-sm-medium text-white hover:bg-white/[0.08] disabled:opacity-50"
                  >
                    <Icon className="size-4 shrink-0 text-white/90 group-hover:text-primary" />
                    <span className="min-w-0 flex-1 truncate">
                      {BLOCKS[kind].title}
                    </span>
                    {BLOCKS[kind].soon || missing ? (
                      <span className="text-[10px] text-q-text-tertiary">
                        {missing ? "fehlt" : "bald"}
                      </span>
                    ) : (
                      <Plus className="size-3.5 text-q-text-tertiary opacity-0 group-hover:opacity-100" />
                    )}
                  </button>
                )
              })}
            <div className="mt-auto pb-2" />
            <RecentProjects
              projects={flowProjects}
              total={projects.length}
              open={showProjects}
              onDelete={(id) => void removeProject(id)}
            />
          </aside>
        </div>
        )}

      <FabricDialog profile={fabric} onClose={() => setFabric(null)} />
      {/* the building block in hand follows the pointer – above everything, so in <body> */}
      {carrying
        ? createPortal(
            <CarriedBlock
              kind={carrying.kind}
              x={carrying.x}
              y={carrying.y}
              over={carrying.over}
            />,
            document.body
          )
        : null}
    </div>
  )
}

/** A building block from the list on its way to the canvas: its header under the pointer –
    clear over the canvas (it lands there), faint elsewhere (letting go does nothing). */
function CarriedBlock({
  kind,
  x,
  y,
  over,
}: {
  kind: BlockKind
  x: number
  y: number
  over: boolean
}) {
  const Icon = ICONS[kind]
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none fixed z-[100] flex h-10 items-center gap-2 rounded-2xl border bg-card/95 pr-3 pl-2.5 shadow-2xl backdrop-blur-sm transition-[opacity,border-color]",
        over ? "border-primary/70 opacity-100" : "border-white/20 opacity-60"
      )}
      style={{ left: x - GRAB.x, top: y - GRAB.y, width: blockWidth({ kind }) }}
    >
      <span className="flex size-6 items-center justify-center rounded-md bg-white/8 text-q-text-secondary">
        <Icon className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1 truncate text-q-body-sm-medium text-foreground">
        {BLOCKS[kind].title}
      </span>
    </div>
  )
}

// how many own changes "Rückgängig" can take back, per flow
const UNDO_STEPS = 20

/** "Ablauf starten" / "Fortsetzen": green, with a light running shimmer – beside the title. */
function StartButton({
  disabled,
  onClick,
  children,
  title,
}: {
  disabled?: boolean
  onClick: () => void
  children: string
  title?: string
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={title}
      // Professor 20.11.2026: bigger – as high as the top row (h-10), so the canvas stays as it is
      className="group relative flex h-10 w-52 items-center justify-center gap-2.5 overflow-hidden rounded-full bg-primary px-6 text-base font-bold text-black shadow-[0_0_18px_1px_color-mix(in_oklab,var(--primary)_40%,transparent)] transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:bg-zinc-600 disabled:text-white/55 disabled:shadow-none disabled:hover:brightness-100"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-[q-shimmer_3s_ease-in-out_infinite] group-disabled:hidden bg-gradient-to-r from-transparent via-white/50 to-transparent motion-reduce:hidden"
      />
      <Play className="relative size-[18px] fill-current" />
      <span className="relative">
        <WaveText text={children} />
      </span>
    </button>
  )
}

/** Runde 6: „Ablauf starten“ while another workflow runs – grey like a disabled StartButton, green on
    hover with „In Warteschlange schicken“. */
function EinreihenButton({
  onClick,
  title,
}: {
  onClick: () => void
  title: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label="In Warteschlange schicken"
      className="group relative flex h-10 w-52 items-center justify-center overflow-hidden rounded-full bg-zinc-600 px-4 font-bold text-white/55 transition-colors hover:bg-primary hover:text-black hover:shadow-[0_0_18px_1px_color-mix(in_oklab,var(--primary)_40%,transparent)] focus-visible:bg-primary focus-visible:text-black"
    >
      <span className="flex items-center gap-2.5 text-base group-hover:hidden group-focus-visible:hidden">
        <Play className="size-[18px] fill-current" />
        Ablauf starten
      </span>
      <span className="hidden items-center gap-2 text-sm group-hover:flex group-focus-visible:flex">
        <ListPlus className="size-[18px]" />
        In Warteschlange schicken
      </span>
    </button>
  )
}

/** Runde 6: a workflow in the Warteschlange – its place („+1“, „+2“ …); hovering it: „Herausnehmen“. */
function WartetButton({
  platz,
  onClick,
}: {
  platz: number
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Wartet, bis der laufende Ablauf fertig ist – ein Klick nimmt ihn wieder heraus"
      aria-label={`In der Warteschlange, Platz ${platz} – herausnehmen`}
      className="group flex h-10 w-52 items-center justify-center rounded-full border-2 border-primary/50 bg-black/50 px-5 text-base font-semibold text-primary backdrop-blur-md transition-colors hover:border-red-400/60 hover:bg-red-500/15 hover:text-red-300"
    >
      <span className="flex items-center gap-2 group-hover:hidden group-focus-visible:hidden">
        <Clock className="size-4" />
        In Warteschlange
        <b className="tabular-nums">+{platz}</b>
      </span>
      <span className="hidden items-center gap-2 group-hover:flex group-focus-visible:flex">
        <X className="size-4" />
        Herausnehmen
      </span>
    </button>
  )
}

/** the block's buttons show while hovering it (or with the keyboard on them) */
const HOVER_ONLY =
  "pointer-events-none opacity-0 transition-opacity duration-500 group-hover/block:pointer-events-auto group-hover/block:opacity-100 group-focus-within/block:pointer-events-auto group-focus-within/block:opacity-100"

const STATUS_LABEL: Partial<Record<FlowBlock["status"], string>> = {
  running: "läuft …",
  done: "fertig",
  skipped: "übersprungen",
  blocked: "wartet",
  soon: "kommt bald",
  error: "Fehler",
  off: "ausgeschaltet",
  question: "wartet auf dich",
}

/** Lichtstufen: the AI chosen in the block takes the place of the one its text names. */
function kiText(block: FlowBlock, text: string) {
  return block.kind === "lichtstufen"
    ? text.replaceAll("FLUX.2 Klein", LICHT_KIS[block.lichtKi ?? LICHT_KI_STANDARD].name)
    : // Vergleich: the AI chosen in its header (Hendrik 22.11.2026, Runde 3)
      block.kind === "studioreihe" && lichtWahlVon(block).lichtKi !== "krea"
      ? text.replaceAll("Krea 2", LICHT_KIS[lichtWahlVon(block).lichtKi].name)
      : block.kind === "kibild"
      ? text.replaceAll("FLUX 3 Klein", kiBildModellName(kiBildModell(block)))
      : block.kind === "shots" && shotsModellArt(block) === "ki"
        ? // „AI-Modell“: no Blender – FLUX 3 Klein paints each shot from the KI-Person
          text
            .replace("Blender + FLUX 3 Klein", "FLUX 3 Klein")
            .replace(
              "rendert jeden Shot und macht ein Foto daraus",
              "malt jeden Shot mit der KI-Person als Vorlage"
            )
        : text
}

function BlockCard({
  block,
  flow,
  running,
  unavailable,
  linking,
  library,
  upload,
  onDrag,
  onResize,
  onLinkStart,
  onRegrab,
  onPatch,
  onRemove,
  onRun,
  onPaint,
  onWeiter,
  onFabric,
  onAnswer,
  onStop,
  onPersonAnlegen,
}: {
  block: FlowBlock
  flow: Flow
  running: boolean
  /** this PC lacks what the block needs: it says so instead of offering to run */
  unavailable?: string
  linking: Linking | null
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  onDrag: (event: ReactPointerEvent) => void
  /** its right edge in hand: wider or narrower (blocks with several pictures) */
  onResize: (event: ReactPointerEvent, side: "l" | "r") => void
  onLinkStart: (event: ReactPointerEvent) => void
  onRegrab: (event: ReactPointerEvent, port: string) => void
  onPatch: (patch: Partial<FlowBlock>) => void
  onRemove: () => void
  onRun: () => void
  /** a Sammelordner "Beschreiben": make its picture (again) */
  onPaint: () => void
  /** carry on after a close-up was rolled anew: that step and what it feeds run again, the rest keeps its results */
  onWeiter: () => void
  onFabric: (profile: FabricProfile) => void
  onAnswer: (answer: Answer) => void
  /** stops what runs now (the picture menu's Cancel) */
  onStop: () => void
  /** Shots on „AI“: puts a Personen-Baustein at the green connector of „Modell“ */
  onPersonAnlegen: () => void
}) {
  // FSK 18: a flow with a figure without clothes – its results are covered
  const fsk18Zu = useFsk18Zu()
  const spec = BLOCKS[block.kind]
  const Icon = ICONS[block.kind]
  const isInput = spec.inputs.length === 0
  // a block of the Goldener Workflow shows and changes its scene – it is not run step by step
  const gold = block.kind in GOLD_WIDTH
  const label = block.status === "done" ? undefined : STATUS_LABEL[block.status]
  const finished = block.status === "done" && !isInput && !gold
  // „Neu rendern“ beside „Fertig“: only the AI photos anew (Lichtstudio and Vergleich, Runde 5)
  // Runde 5b V3: in the Vergleich-Studios (Brennweite, Schärfentiefe, Kameraposition) always once
  // there are AI photos – with the same settings it throws a new seed (neuWuerfeln)
  const reiheGeaendert = block.kind === "studioreihe" && reiheNeuNoetig(block)
  const neuWuerfeln =
    block.kind === "studioreihe" &&
    !reiheGeaendert &&
    (block.result?.krea ?? 0) > 0 &&
    !!block.result?.bilder?.length
  const neuRendern =
    finished &&
    (block.kind === "lichtstufen"
      ? lichtNeuNoetig(block)
      : reiheGeaendert || neuWuerfeln)
  const picture = isInput ? block.image : block.result?.bild
  const text = block.result?.text
  const pattern = block.result?.pattern
  const folder = block.result?.mappe
  const garment = block.result?.kleidung3d
  // the (i): the long hint opens in a panel right of the block
  const [infoOpen, setInfoOpen] = useState(false)
  // AI Studio: a Raum or Sammelordner painting with the picture menu – wide, „Beschreiben | Eigene
  // Bilder“ in the middle of its header (Runde 3, Hendrik 22.11.2026)
  const bildMenue =
    (block.kind === "raum" ||
      block.kind === "sammelordner" ||
      block.kind === "kibild") &&
    mitBildMenue(block, flow)
  // the KI-Bild too (Hendrik 26.11.2026): „Beschreiben“ paints as before, „Eigene Bilder“ takes own
  // pictures – like Person and Andere Kleidung, on the line of its output
  const quelleSchalter =
    block.kind === "sammelordner" ||
    block.kind === "raum" ||
    block.kind === "kibild" ? (
      <SourceSwitch
        value={
          block.kind === "raum"
            ? block.raumQuelle === "beschreiben"
              ? "beschreiben"
              : "fotos"
            : block.kind === "kibild"
              ? kiBildEigene(block)
                ? "fotos"
                : "beschreiben"
              : (block.quelle ?? "fotos")
        }
        disabled={running}
        gross={bildMenue}
        beschreibenHinweis={
          block.kind === "raum" ||
          block.kind === "kibild" ||
          mitBildMenue({ ...block, quelle: "beschreiben" }, flow)
            ? "Du beschreibst es, ein Bildmodell deiner Wahl malt es – das Menü „Bild erzeugen“ im Baustein"
            : undefined
        }
        onChange={(quelle) =>
          onPatch(
            block.kind === "raum"
              ? {
                  raumQuelle: quelle === "beschreiben" ? "beschreiben" : undefined,
                  status: "idle",
                  error: undefined,
                }
              : block.kind === "kibild"
                ? {
                    // not set = „Beschreiben“: saved flows stay as they were
                    kiQuelle: quelle === "fotos" ? "fotos" : undefined,
                    status: "idle",
                    error: undefined,
                  }
                : { quelle, status: "idle", error: undefined }
          )
        }
      />
    ) : null
  const iconButton =
    "relative flex size-6 shrink-0 items-center justify-center rounded-md text-q-text-secondary hover:bg-white/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
  // the ports beside the content (Vergleich, Kameraposition): measured after every drawing and when
  // a picture changes its size – the lines read the same places (see lib/studio/port-lagen.ts)
  const rahmen = useRef<HTMLDivElement>(null)
  const setzeLagen = usePortLagen((s) => s.setzen)
  const lagen = seitlichVon(
    block.kind,
    usePortLagen((s) => s.lagen[block.id])
  )
  // Brennweiten-Studio (Hendrik 22.11.2026, Runde 4, Punkt 14): the Blender-Modell's line into each
  // series – the second ends by the names of „Objektiv wechselt“, at a dot of its own
  const modellZiele =
    block.kind === "studioreihe" ? modellLinien(flow, block.id) : undefined
  const zweiterModellPunkt =
    modellZiele &&
    flow.links.some((l) => l.to === block.id && l.port === "modell")
      ? lagen?.["modell-objektiv"]
      : undefined
  useLayoutEffect(() => {
    const root = rahmen.current
    if (!root || !SEITLICH.has(block.kind)) return
    const messen = () => setzeLagen(block.id, portLagenMessen(root))
    messen()
    const beobachter = new ResizeObserver(messen)
    beobachter.observe(root)
    root
      .querySelectorAll("[data-port-anker]")
      .forEach((anker) => beobachter.observe(anker))
    return () => beobachter.disconnect()
  })

  return (
    <div
      ref={rahmen}
      className={cn(
        "group/block absolute flex flex-col rounded-2xl border bg-card/95 shadow-xl backdrop-blur-sm transition-[border-color,opacity]",
        block.status === "running" && "fw-glow border-primary",
        block.status === "done" && !neuRendern && "border-primary/50",
        // Runde 5b V1: with „Neu rendern“ the rim is a clean grey, not green
        neuRendern && "border-white/15",
        (block.status === "error" || block.status === "paused") &&
          "border-red-400/70",
        block.status === "blocked" && "border-amber-300/50",
        block.status === "question" &&
          (block.question?.stoff
            ? "border-red-400 ring-2 ring-red-400/40"
            : "border-amber-300/80"),
        (block.status === "skipped" || block.skip) &&
          "border-dashed opacity-60",
        (spec.soon || block.status === "soon") &&
          "border-dashed border-white/20",
        block.off && "border-dashed border-white/20 opacity-60",
        block.status === "idle" &&
          !spec.soon &&
          !block.skip &&
          "border-white/12",
        // an experimental block has an orange frame – the colour behind it stays
        spec.experimental &&
          (block.status === "idle" || block.status === "off" || block.off) &&
          "border-orange-400/70",
        // Blender modules are orange, green belongs to results and the AI (Professor 20.11.2026)
        block.kind === "blendermodell" &&
          !block.off &&
          (block.status === "idle" || block.status === "done" || block.status === "running") &&
          "border-[#e87d0d]/70",
        // Shots (Runde 3): hangs only on the connector „Blender | AI“ does not use – completely grey
        !linking &&
          blockUnbenutzt(flow, block.id) &&
          "opacity-40 grayscale hover:opacity-75"
      )}
      style={{ left: block.x, top: block.y, width: blockWidth(block, flow) }}
    >
      {/* the four corners: a round grip about them, the cursor shows it – pulled sideways the block
          gets wider or narrower (the height follows its content) */}
      {(
        [
          ["l", "-top-3 -left-3", "cursor-nwse-resize"],
          ["r", "-top-3 -right-3", "cursor-nesw-resize"],
          ["l", "-bottom-3 -left-3", "cursor-nesw-resize"],
          ["r", "-right-3 -bottom-3", "cursor-nwse-resize"],
        ] as const
      ).map(([side, place, cursor]) => (
        <span
          key={place}
          aria-hidden
          onPointerDown={(event) => !running && onResize(event, side)}
          className={cn(
            "absolute size-6 touch-none rounded-full",
            place,
            cursor
          )}
        />
      ))}
      <div
        onPointerDown={onDrag}
        className="relative flex h-10 cursor-grab items-center gap-2 border-b border-white/8 pr-1.5 pl-2.5 active:cursor-grabbing"
      >
        <span
          className={cn(
            // its own place left of the title, in the middle of the header (Hendrik 26.11.2026)
            "size-6 shrink-0 items-center justify-center self-center rounded-md",
            // the block's own glyph is left out; only what it is doing shows (at work, done, paused) –
            // Beleuchtung shows no lamp when done (Hendrik 19.11.2026)
            // Lichtstufen neither (Professor 20.11.2026): only the spinner while it works
            // Lichtstufen and Vergleich not even that (Hendrik 22.11.2026, Runde 4, Punkt 12): their
            // pictures have spinners of their own
            (block.status === "running" &&
              block.kind !== "lichtstufen" &&
              block.kind !== "studioreihe") ||
              (block.status === "done" &&
                block.kind !== "lichter" &&
                block.kind !== "lichtstufen" &&
                // nor the Vergleich: on the left its view choice (Hendrik 22.11.2026, Runde 3)
                block.kind !== "studioreihe" &&
                // nor the Personen-Blender-Modell: its name says it (Hendrik 21.11.2026)
                block.kind !== "blendermodell") ||
              block.status === "paused"
              ? "flex"
              : "hidden",
            block.status === "running" || block.status === "done"
              ? "bg-primary text-black"
              : "bg-red-500/15 text-red-400"
          )}
        >
          {block.status === "running" ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : block.status === "paused" ? (
            <Pause className="size-3.5 fill-current" />
          ) : (
            <Icon className="size-3.5" />
          )}
        </span>
        {block.kind === "kamerawandert" ||
        block.kind === "objektivwechsel" ? (
          // Brennweiten-Studio: the series on or off, left in the header (Hendrik 19.11.2026)
          <ReiheSchalter block={block} disabled={running} onPatch={onPatch} />
        ) : null}
        {block.kind === "chshots" ? (
          // Shot-Planer: Live-Blender oben links im Kopf, wie bei der Beleuchtung (Hendrik 08.12.2026)
          <ShotLiveKopf block={block} />
        ) : null}
        {block.kind === "lichter" ? (
          // Tutorial Licht: Live-Blender left in the header, on the line of „Beleuchtung“ (Hendrik 19.11.2026)
          <LiveKopf />
        ) : null}
        {GW_LIVE_BAUSTEINE.includes(block.kind) ? (
          // Goldener Workflow: Live-Blender left in the header of Kamera, Position and Beleuchtung –
          // only one at a time (Hendrik 19.11.2026)
          <GwLiveKopf block={block} />
        ) : null}
        {block.kind === "gwrender" ? (
          // Blender Studio: „Render vs. AI“ on the left, the AI chooser beside it (Hendrik 22.11.2026, Runde 4)
          <GwRenderKopf block={block} />
        ) : null}
        {block.kind === "kamerabogen" ? (
          // Tutorial Kameraposition: everything back to the start – 3 pictures, their angles, the whole
          // arc (Hendrik 19.11.2026)
          <button
            type="button"
            disabled={running}
            onClick={() =>
              onPatch({
                kameraBogen: undefined,
                kameraGrenzen: undefined,
                status: "idle",
                error: undefined,
              })
            }
            title="Alles zurücksetzen: 3 Aufnahmen, Startwinkel, ganzer Bogen"
            aria-label={`${spec.title}: alles zurücksetzen`}
            className={cn(iconButton, HOVER_ONLY)}
          >
            <RotateCcw className="size-3.5" />
          </button>
        ) : null}
        {block.kind === "studioreihe" || block.kind === "lichtstufen" ? (
          // Lichtstudio and Vergleich (Hendrik 22.11.2026, Runde 3): on the left how to compare
          // (Übereinander, Nebeneinander, Schieber), in the middle the AI, on the right only the bin
          <span
            className="relative z-10 shrink-0"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <LightStagesVergleich
              block={block}
              mitKi={
                block.kind === "studioreihe"
                  ? kreaVon(block) > 0 || (block.result?.krea ?? 0) > 0
                  : undefined
              }
              onPatch={onPatch}
            />
          </span>
        ) : null}
        {!isInput &&
        !gold &&
        !spec.soon &&
        !unavailable &&
        // Lichtstufen: „Neu rendern“ instead; Vergleich: no ▶ on hover (Hendrik 22.11.2026, Runde 3);
        // Shots: none either – the AI Studio's run makes them anyway (Runde 5b V4)
        block.kind !== "lichtstufen" &&
        block.kind !== "studioreihe" &&
        block.kind !== "shots" ? (
          <button
            type="button"
            disabled={running}
            onClick={onRun}
            title="Nur diesen Schritt ausführen"
            aria-label={`${spec.title}: nur diesen Schritt ausführen`}
            className={cn(iconButton, HOVER_ONLY)}
          >
            <Play className="size-3.5" />
          </button>
        ) : null}
        {/* Lichtstufen/Vergleich: no ▶ – „Neu rendern“ sits beside „Fertig“ at the bottom (Runde 5) */}
        {block.kind === "sammelordner" ? (
          <BlockName
            name={block.name}
            title={spec.title}
            disabled={running}
            // the picture menu (Runde 3): the name on the left, „Beschreiben | Eigene Bilder“ in the middle
            links={bildMenue}
            onRename={(name) => onPatch({ name })}
          />
        ) : block.kind === "shots" ? (
          // Runde 5b V4: only the name up here – the picture model moved down beside „Blender | AI“
          <span className="min-w-0 flex-1 truncate text-q-body-sm-medium text-foreground">
            {block.name ?? spec.title}
          </span>
        ) : block.kind === "lichtstufen" || block.kind === "studioreihe" ? (
          // Lichtstudio and Vergleich (Hendrik 22.11.2026, Runde 3): no title („Führungslicht“ … and
          // the variants say it) – the AI switch in the middle, using the whole room up to the bin
          <div
            className="flex min-w-0 flex-1 justify-center px-1"
            title={block.name ? `${spec.title}: ${block.name}` : spec.title}
          >
            <LichtKiSchalter
              block={block}
              ki={
                block.kind === "studioreihe"
                  ? lichtWahlVon(block).lichtKi
                  : undefined
              }
              breit
              disabled={running}
              onPatch={onPatch}
            />
          </div>
        ) : (
          <span
            title={block.name ? `${spec.title}: ${block.name}` : undefined}
            className={cn(
              bildMenue ? TITLE_LINKS : TITLE_CENTER,
              // Goldener Workflow: Live-Blender and its quality fill the left – the name moves right
              GW_LIVE_BAUSTEINE.includes(block.kind) && "left-auto text-right",
              // Blender Studio's Render: like the AI blocks no title – its chooser says it („Nur Render“ …)
              block.kind === "gwrender" && "hidden",
              // bigger, „Blender“ bold (Hendrik 21.11.2026)
              block.kind === "blendermodell" && !block.name && "text-[17px]"
            )}
          >
            {block.name ??
              (block.kind === "blendermodell" ? (
                // Hendrik 19.11.2026: „Personen“ moved into the header, „Blender“ in orange
                <>
                  Personen-
                  <span className="font-extrabold text-[#e87d0d]">Blender</span>
                  -Modell
                </>
              ) : block.kind === "kibild" ? (
                // AI Studio: the title says what it paints – KI-Person, KI-Kleidung …
                KI_BILD_ARTEN[kiBildArt(block)].titel
              ) : (
                spec.title
              ))}
          </span>
        )}
        {quelleSchalter && bildMenue ? (
          // Runde 3: „Beschreiben | Eigene Bilder“ in the middle of the header
          <div
            className="absolute top-1/2 left-1/2 z-10 w-72 -translate-x-1/2 -translate-y-1/2"
            onPointerDown={(event) => event.stopPropagation()}
          >
            {quelleSchalter}
          </div>
        ) : null}
        {block.kind === "sammelordner" ||
        block.kind === "shots" ||
        block.kind === "lichtstufen" ||
        block.kind === "studioreihe" ? null : (
          <span className="flex-1" />
        )}
        {!isInput &&
        !gold &&
        // Lichtstudio and Vergleich: on the right only the bin – „Überspringen“ shows only while it
        // is on, so it can be switched off again (Hendrik 22.11.2026, Runde 3)
        ((block.kind !== "lichtstufen" &&
          block.kind !== "studioreihe" &&
          // Shot-Planer: nichts zu überspringen, er gibt nichts weiter
          block.kind !== "chshots") ||
          block.skip) ? (
          <button
            type="button"
            disabled={running}
            aria-pressed={!!block.skip}
            onClick={() => onPatch({ skip: !block.skip })}
            title={
              block.skip
                ? "Wieder mitlaufen lassen"
                : "Überspringen – reicht den Eingang unverändert weiter"
            }
            aria-label={`${spec.title} überspringen`}
            className={cn(
              iconButton,
              block.skip ? "bg-white/10 text-primary" : HOVER_ONLY
            )}
          >
            <SkipForward className="size-3.5" />
          </button>
        ) : null}
        <button
          type="button"
          disabled={running}
          onClick={onRemove}
          title="Baustein entfernen"
          aria-label={`${spec.title} entfernen`}
          className={cn(
            iconButton,
            HOVER_ONLY,
            "text-red-400 hover:bg-red-500/20 hover:text-red-300"
          )}
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>

      {/* ports: inputs on the left edge, the output on the right */}
      {/* Shots (Runde 5c W1): a little more room under „Blender | AI“ and the models */}
      <div
        style={{
          height: lagen
            ? 6
            : portCount(block) * ROW + 4 + (block.kind === "shots" ? 10 : 0),
        }}
      />
      {quelleSchalter && !bildMenue ? (
        // Hendrik 22.11.2026: „Beschreiben | Eigene Bilder“ on the line of the picture output
        <div
          className="absolute left-3 -translate-y-1/2"
          style={{ top: portY(0) }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {quelleSchalter}
        </div>
      ) : null}
      {block.kind === "blende" ? (
        // Tiefenschärfe-Studio: the "i" on the left of the port row, across from the output – on
        // hover the Blende above the bar opens fully (f/1)
        <div
          className="absolute left-3 -translate-y-1/2"
          style={{ top: portY(0) }}
        >
          <BlendeInfo />
        </div>
      ) : null}
      {spec.experimental ? (
        <div
          title={spec.experimental}
          className="mx-2.5 mb-2 flex items-center gap-2 rounded-lg border border-amber-300/25 bg-amber-300/[0.06] px-2 py-1.5"
        >
          <FlaskConical className="size-3.5 shrink-0 text-amber-200" />
          <span className="min-w-0 flex-1 text-q-caption-sm-medium text-amber-100">
            Experimentell
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={!block.off}
            aria-label={`${spec.title} ${block.off ? "einschalten" : "ausschalten"}`}
            disabled={running}
            onClick={() =>
              onPatch({ off: !block.off, status: "idle", error: undefined })
            }
            className={cn(
              "relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50",
              block.off ? "bg-white/15" : "bg-primary"
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform",
                !block.off && "translate-x-4"
              )}
            />
          </button>
        </div>
      ) : null}
      {block.kind === "schnittmuster" && !block.off ? (
        <MeasuresRow block={block} disabled={running} onPatch={onPatch} />
      ) : null}
      {block.kind === "kleidung3d" && !block.off && !unavailable ? (
        <ClothRow
          block={block}
          flow={flow}
          disabled={running}
          onPatch={onPatch}
        />
      ) : null}
      {portsOf(block).map((port) => {
        // Brennweiten-Studio chained: one input carries both series, the other goes
        const kette = kettenPort(flow, block, port.id)
        if (kette?.versteckt) return null
        // Shots (Runde 3, Hendrik 22.11.2026): „Modell“ has two connectors, one above the other –
        // orange takes the Blender-Modell, green the Person; the one the switch uses glows
        const i = portReihe(block, port.id)
        const versatz = portVersatz(block, port.id)
        const shotsModellZeile =
          block.kind === "shots" && (port.id === "modell" || port.id === "kiperson")
        const taken = flow.links.some(
          (l) => l.to === block.id && l.port === port.id
        )
        const fits = linking
          ? accepts(port.type, linking.type) && linking.from !== block.id
          : true
        // Shots: the input the switch „Blender-Modell | AI-Modell“ does not use is grey
        const unbenutzt = portUnbenutzt(block, port.id)
        return (
          <div
            key={port.id}
            className={cn(
              unbenutzt && !linking && !shotsModellZeile && "opacity-35",
              // Brennweiten-Studio: „Kamera wandert“ off – the model's line there is gone, its dot faint
              port.id === "modell" &&
                !linking &&
                zweiterModellPunkt !== undefined &&
                modellZiele?.wandert.versteckt &&
                "opacity-35"
            )}
          >
            <span
              data-port={port.id}
              data-block={block.id}
              data-type={port.type}
              onPointerDown={(event) => !running && onRegrab(event, port.id)}
              title={
                shotsModellZeile
                  ? port.id === "modell"
                    ? `Oranger Anschluss: das Blender-Modell${unbenutzt ? " – wird bei „AI“ nicht genutzt" : ""}`
                    : `Grüner Anschluss: die Person (Personen-Baustein oder KI-Bild der Art Person)${unbenutzt ? " – wird bei „Blender“ nicht genutzt" : ""}`
                  : unbenutzt
                  ? `${port.label} – wird bei „${shotsModellArt(block) === "ki" ? "AI" : "Blender"}“ nicht genutzt`
                  : taken
                    ? "Ziehen, um die Verbindung umzustecken"
                    : !portPflicht(block, port)
                      ? `${port.label} – darf frei bleiben`
                      : port.label
              }
              className={cn(
                "absolute -left-[7px] size-3.5 rounded-full border-2 transition-[transform,box-shadow,background-color,border-color]",
                shotsModellZeile
                  ? // Shots: orange for Blender, green for AI – the used one glows, the other is grey
                    unbenutzt && !linking
                    ? cn(
                        "border-white/25",
                        taken ? "cursor-grab bg-white/25" : "bg-card"
                      )
                    : port.id === "modell"
                      ? cn(
                          "border-[#e87d0d] shadow-[0_0_10px_2px_#e87d0d]",
                          taken ? "cursor-grab bg-[#e87d0d]" : "bg-card"
                        )
                      : cn(
                          "border-primary shadow-[0_0_10px_2px_var(--primary)]",
                          taken ? "cursor-grab bg-primary" : "bg-card"
                        )
                  : taken
                    ? EINSTELL_TYPEN.has(port.type)
                      ? "cursor-grab border-[#e87d0d] bg-[#e87d0d]"
                      : "cursor-grab border-primary bg-primary"
                    : "border-white/50 bg-card",
                linking && fits && "scale-125 border-primary",
                linking && !fits && "opacity-30"
              )}
              style={{ top: inLage(lagen, port.id, i) - 7 + versatz }}
            />
            {shotsModellZeile && port.id !== "modell" ? null : shotsModellZeile ? (
              // Shots (Runde 5b V4, Hendrik 26.11.2026): „Blender | AI“ one over the other, right at
              // the two connectors (Blender by the orange, AI by the green one); right of it, in the
              // middle, „Modelle“ with the picture model's choice
              <div
                className="absolute right-16 left-3 flex -translate-y-1/2 items-center gap-3"
                style={{ top: portY(i) }}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <ShotsModellSchalter
                  block={block}
                  disabled={running}
                  onPatch={onPatch}
                  hoch
                />
                <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
                  <span className="shrink-0 text-[12px] leading-none font-bold text-white">
                    Modelle
                  </span>
                  <ShotsKiSchalter
                    block={block}
                    disabled={running}
                    onPatch={onPatch}
                  />
                </div>
              </div>
            ) : !lagen ? (
              <span
                className="pointer-events-none absolute left-3 text-q-caption-sm-regular text-q-text-secondary"
                style={{ top: portY(i) - 8 }}
              >
                {kette?.label ?? port.label}
                {port.type === "text" ? " (Text)" : ""}
              </span>
            ) : port.id !== "modell" ? (
              // beside its row of pictures: the name written upwards, the dot and it in the middle
              <span
                className="pointer-events-none absolute left-[9px] text-[12px] leading-none font-semibold whitespace-nowrap text-q-text-secondary"
                style={{
                  top: inLage(lagen, port.id, i),
                  writingMode: "vertical-rl",
                  transform: "translateY(-50%) rotate(180deg)",
                }}
              >
                {kette?.label ?? port.label}
              </span>
            ) : null}
          </div>
        )
      })}
      {modellZiele && zweiterModellPunkt !== undefined ? (
        // Brennweiten-Studio: where the Blender-Modell's second line ends – by the names of „Objektiv
        // wechselt“; it is the same input („Modell“), so it can be regrabbed and dropped on as well
        <span
          data-port="modell"
          data-block={block.id}
          data-type="modell"
          onPointerDown={(event) => !running && onRegrab(event, "modell")}
          title={
            modellZiele.objektiv.versteckt
              ? "Modell – „Objektiv wechselt“ ist aus, die Linie ist ausgeblendet"
              : "Modell – auch für „Objektiv wechselt“. Ziehen, um die Verbindung umzustecken"
          }
          className={cn(
            "absolute -left-[7px] size-3.5 cursor-grab rounded-full border-2 border-[#e87d0d] bg-[#e87d0d] transition-[transform,opacity,border-color]",
            modellZiele.objektiv.versteckt && !linking && "opacity-35",
            linking &&
              (accepts("modell", linking.type) && linking.from !== block.id
                ? "scale-125 border-primary"
                : "opacity-30")
          )}
          style={{ top: zweiterModellPunkt - 7 }}
        />
      ) : null}
      {spec.output ? (
        <>
          <span
            onPointerDown={(event) => !running && onLinkStart(event)}
            title="Zum Eingang eines anderen Bausteins ziehen"
            className={cn(
              "absolute -right-[7px] size-3.5 cursor-crosshair rounded-full border-2 transition-transform hover:scale-125",
              EINSTELL_TYPEN.has(spec.output)
                ? cn(
                    "border-[#e87d0d]",
                    valueOf(block) !== undefined ? "bg-[#e87d0d]" : "bg-card"
                  )
                : cn(
                    "border-primary",
                    valueOf(block) !== undefined ? "bg-primary" : "bg-card"
                  )
            )}
            style={{ top: ausLage(lagen) - 7 }}
          />
          <span
            className={cn(
              "pointer-events-none absolute right-3 text-q-caption-sm-regular text-q-text-secondary",
              // beside the content the dot says it alone (title) – the names of the pictures need the room
              lagen && "hidden"
            )}
            style={{ top: portY(0) - 8 }}
          >
            {spec.output === "text"
              ? "Steckbrief"
              : spec.output === "kamera"
                ? "Kamera"
                : spec.output === "objektiv"
                  ? "Objektiv"
                  : spec.output === "blende"
                    ? "Blende"
                  : spec.output === "szene"
                    ? "Szene"
                  : spec.output === "aufnahme"
                    ? "Kamera"
                  : spec.output === "stil"
                    ? "Stil"
                  : spec.output === "bilder"
                ? "Bilder"
                : "Bild"}
          </span>
        </>
      ) : null}
      {spec.many ? (
        <span
          onPointerDown={(event) => !running && onResize(event, "r")}
          onDoubleClick={() =>
            !running && onPatch(bildMenue ? { wBild: undefined } : { w: undefined })
          }
          title="Ziehen: breiter oder schmaler – Doppelklick: wieder normal breit"
          aria-hidden
          className="group/edge absolute -right-1.5 bottom-3 flex w-3 cursor-ew-resize touch-none justify-center"
          style={{ top: portY(0) + 14 }}
        >
          <span className="h-full w-0.5 rounded-full bg-transparent transition-colors group-hover/block:bg-white/15 group-hover/edge:bg-primary" />
        </span>
      ) : null}

      <div
        className={cn(
          "flex flex-col gap-2 px-2.5",
          finished ? "pb-0" : "pb-2.5"
        )}
      >
        {/* the Sammelordner and the Raum have it in the row of their output (bildQuelleZeile) */}
        {block.kind === "person" ||
        block.kind === "kleidung" ||
        block.kind === "chfigur" ? (
          <SourceSwitch
            value={block.quelle ?? "fotos"}
            disabled={running}
            onChange={(quelle) =>
              onPatch({ quelle, status: "idle", error: undefined })
            }
          />
        ) : null}
        {gold ? (
          <GwBaustein block={block} />
        ) : isInput && mitBildMenue(block, flow) ? (
          // AI Studio (Hendrik 22.11.2026): the whole menu „Bild erzeugen“, what it makes stays here
          <AblaufBildMenue
            block={block}
            disabled={running}
            library={library}
            upload={upload}
            onPatch={onPatch}
            onErzeugen={onPaint}
            onStop={onStop}
          />
        ) : isInput && block.quelle === "beschreiben" ? (
          <DescribeInput
            block={block}
            role={describeRole(flow, block)}
            disabled={running}
            onPatch={onPatch}
            onPaint={onPaint}
            vorlagen={
              // Figur (Charakter-Sheet): pictures that go with the words – a face, a dress, shoes …
              block.kind === "chfigur" ? (
                <div className="flex flex-col gap-1">
                  <span
                    className="text-q-caption-sm-regular text-q-text-secondary"
                    title="Bilder, an denen sich FLUX 3 Klein orientiert – z. B. ein Gesicht, ein Kleid oder Schuhe. Leer lassen geht auch."
                  >
                    Referenzbilder (optional)
                  </span>
                  <ManyImagesInput
                    images={block.referenzen ?? []}
                    max={4}
                    symbol={DROP_BY_ROLE.person}
                    library={library}
                    upload={upload}
                    disabled={running}
                    onChange={(referenzen) =>
                      onPatch({
                        referenzen: referenzen.length ? referenzen : undefined,
                      })
                    }
                  />
                </div>
              ) : undefined
            }
          />
        ) : isInput &&
          (block.kind === "kamerawandert" ||
            block.kind === "objektivwechsel") ? (
          <KameraWegEditor
            block={block}
            modus={block.kind === "kamerawandert" ? "wandert" : "objektiv"}
            disabled={running}
            onPatch={onPatch}
            kette={kettenStandVon(flow, block)}
          />
        ) : isInput && block.kind === "blende" ? (
          <BlendeEditor block={block} disabled={running} onPatch={onPatch} />
        ) : isInput && block.kind === "kamerabogen" ? (
          <KameraBogenEditor
            block={block}
            disabled={running}
            onPatch={onPatch}
          />
        ) : isInput && block.kind === "kameraskizze" ? (
          <KameraSkizzeEditor block={block} disabled={running} onPatch={onPatch} />
        ) : isInput && block.kind === "stil" ? (
          <StilEditor block={block} disabled={running} onPatch={onPatch} />
        ) : isInput && block.kind === "lichter" ? (
          <LichterKacheln
            setup={block.lichter}
            disabled={running}
            onChange={(lichter) => onPatch({ lichter })}
          />
        ) : isInput && block.kind === "blendermodell" ? (
          <BlenderModelInput
            block={block}
            disabled={running}
            onPatch={onPatch}
            onDrag={onDrag}
            // AI Studio (Hendrik 22.11.2026, Punkt 23): feeding Shots, pose and face sit there
            ohnePoseMimik={modellAnShots(flow, block.id)}
          />
        ) : isInput && block.kind === "raum" ? (
          // „Eigene Bilder“: the examples, an own picture or „Einfarbig“ (on „Beschreiben“ the
          // picture menu above takes its place)
          <RoomInput
            block={block}
            disabled={running}
            onPatch={onPatch}
            drop={
              <ManyImagesInput
                images={block.image && !block.raumBeispiel ? [block.image] : []}
                max={1}
                symbol="ecke"
                library={library}
                upload={upload}
                disabled={running}
                onChange={(images) =>
                  onPatch({
                    image: images[0],
                    raumBeispiel: undefined,
                    // an own picture dropped in: the room is on again (not „Einfarbig“)
                    ...(images[0] ? { raumAus: false } : {}),
                    status: "idle",
                    error: undefined,
                  })
                }
              />
            }
          />
        ) : isInput && block.kind === "kibild" ? (
          <KiBildBlock
            block={block}
            disabled={running}
            onPatch={onPatch}
            onErzeugen={onPaint}
            referenzen={
              <ManyImagesInput
                images={block.referenzen ?? []}
                max={kiBildVorlagenMax(kiBildModell(block)) || 4}
                symbol={
                  kiBildArt(block) === "hintergrund"
                    ? "ecke"
                    : kiBildArt(block) === "kleidung"
                      ? DROP_BY_ROLE.kleidung
                      : DROP_BY_ROLE.person
                }
                library={library}
                upload={upload}
                disabled={running}
                onChange={(referenzen) =>
                  onPatch({
                    referenzen: referenzen.length ? referenzen : undefined,
                  })
                }
              />
            }
            eigeneBilder={
              // „Eigene Bilder“: the same place as Person and Andere Kleidung – a Gegenstand's
              // pictures green with their number (@1 …), as the stars on „Beschreiben“
              <ManyImagesInput
                images={block.images ?? []}
                max={FEW_PHOTOS}
                symbol={
                  kiBildArt(block) === "hintergrund"
                    ? "ecke"
                    : kiBildArt(block) === "kleidung"
                      ? DROP_BY_ROLE.kleidung
                      : kiBildArt(block) === "gegenstand"
                        ? DROP_BY_ROLE.frei
                        : DROP_BY_ROLE.person
                }
                marken={kiBildArt(block) === "gegenstand"}
                library={library}
                upload={upload}
                disabled={running}
                onChange={(images) =>
                  onPatch({
                    images: images.length ? images : undefined,
                    status: "idle",
                    error: undefined,
                  })
                }
              />
            }
          />
        ) : isInput ? (
          <ManyImagesInput
            // a block saved with one picture only shows it as the first of the list
            images={
              block.images ?? (spec.many || !block.image ? [] : [block.image])
            }
            max={spec.many ?? FEW_PHOTOS}
            symbol={
              block.kind === "ansichten"
                ? "puppe"
                : DROP_BY_ROLE[describeRole(flow, block)]
            }
            library={library}
            upload={upload}
            disabled={running}
            onChange={(images) =>
              onPatch({
                images,
                // the first photo is the block's picture for everything after it
                ...(spec.many ? {} : { image: images[0] }),
                status: "idle",
                error: undefined,
              })
            }
          />
        ) : block.kind === "chfelder" ? (
          <CharakterFelder
            block={block}
            disabled={running}
            startbild={charakterStart(flow, block)}
            onPatch={onPatch}
            onWuerfeln={(feld) => {
              const felder = { ...block.result?.felder }
              delete felder[feld]
              onPatch({
                feldSeeds: { ...block.feldSeeds, [feld]: newSeed() },
                felderAus: block.felderAus?.filter((id) => id !== feld),
                result: block.result && { ...block.result, felder },
                status: "paused",
                error: undefined,
              })
              onWeiter()
            }}
          />
        ) : block.kind === "chblatt" ? (
          <CharakterBlatt block={block} disabled={running} onPatch={onPatch} />
        ) : block.kind === "chshots" ? (
          <ShotPlanerBlock
            block={block}
            flow={flow}
            disabled={running}
            onPatch={onPatch}
          />
        ) : block.off ? (
          <p className="text-q-caption-sm-regular text-q-text-tertiary">
            Ausgeschaltet – wird beim Ablauf übersprungen und gibt nichts
            weiter.
          </p>
        ) : block.status === "question" && block.question?.stoff ? (
          <ClothQuestion
            garments={block.question.stoff}
            text={block.question.text}
            onAnswer={onAnswer}
          />
        ) : block.status === "question" && block.question?.platz ? (
          <QuestionPanel
            question={{ ...block.question, platz: block.question.platz }}
            onAnswer={onAnswer}
          />
        ) : block.kind === "studioreihe" ? (
          // the series, Blender above KI, also while it comes – before the first run its places
          // wait empty, so the block shows what will come (Hendrik 19.11.2026)
          <>
            <ReiheGrid
              block={block}
              teile={studioTeileVon(block, kameraQuellenVon(flow, block))}
              working={block.status === "running"}
              // the inputs beside the pictures: the only series takes the first settings input
              einPort={
                portsOf(block).find((p) => p.id !== "modell")?.id ?? ""
              }
            />
            {block.status === "running" && block.progress ? (
              <span className="text-center text-q-caption-sm-regular text-q-text-secondary">
                {block.progress}
              </span>
            ) : null}
          </>
        ) : block.kind === "lichtstufen" ? (
          // the four light stages side by side, also while they come – before the first run (or
          // after a change cleared them) grey places show what will come (Hendrik 21.11.2026)
          <>
            <LightStagesGrid
              images={block.result?.bilder ?? []}
              renders={block.result?.modell?.bilder.map((b) => b.url)}
              krea={
                block.status === "running" || !block.result?.bilder?.length
                  ? kreaOfRealismus(block.realismus ?? 0)
                  : (block.result?.krea ?? 0)
              }
              working={block.status === "running"}
              vergleich={block.vergleich ?? "uebereinander"}
              kiName={
                block.status === "running"
                  ? LICHT_KIS[block.lichtKi ?? LICHT_KI_STANDARD].name
                  : lichtKiName(block.result?.kiKey)
              }
              // the pictures and empty places in the format set (Runde 5 Punkt 17)
              aspect={lichtSeite(block)}
            />
            {block.status === "running" && block.progress ? (
              <span className="text-center text-q-caption-sm-regular text-q-text-secondary">
                {block.progress}
              </span>
            ) : null}
          </>
        ) : block.status === "running" ? (
          <>
            {/* a photo series shows its photos as they come */}
            {block.result?.bilder?.length ? (
              <SeriesGrid images={block.result.bilder} label={spec.title} />
            ) : null}
            <div
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-lg bg-primary/5 px-2 text-center",
                block.result?.bilder?.length ? "h-16" : "h-28"
              )}
            >
              <Loader2 className="size-5 animate-spin text-primary" />
              {block.progress ? (
                <span className="text-q-caption-sm-regular text-q-text-secondary">
                  {block.progress}
                </span>
              ) : null}
            </div>
          </>
        ) : block.result?.bilder?.length ? (
          <SeriesGrid images={block.result.bilder} label={spec.title} />
        ) : block.result?.video ? (
          <video
            src={block.result.video}
            controls
            loop
            muted
            playsInline
            aria-label={`Ergebnis: ${spec.title}`}
            className="max-h-56 w-full rounded-lg bg-black/30"
          />
        ) : garment?.drehung.length ? (
          <Garment3dPreview
            result={garment}
            label={`Ergebnis: ${spec.title}`}
          />
        ) : picture ? (
          <a
            href={pattern ? pattern.bild : (folder?.pdf ?? picture)}
            target="_blank"
            rel="noreferrer"
            title={folder ? "Mappe öffnen (PDF)" : "Groß ansehen"}
            onClick={fsk18Zu ? (e) => e.preventDefault() : undefined}
          >
            <Fsk18Ergebnis>
              {/* eslint-disable-next-line @next/next/no-img-element -- local results bypass the image proxy */}
              <img
                src={picture}
                alt={`Ergebnis: ${spec.title}`}
                className="block max-h-48 w-full rounded-lg object-cover"
              />
            </Fsk18Ergebnis>
          </a>
        ) : text ? null : (
          <>
            {block.kind === "kleidung3d" && !unavailable && !spec.soon ? (
              // nothing to drop here: the figure only turns, without the "+"
              <div className="relative h-28">
                <DropSymbol kind="strich" glowing={false} />
              </div>
            ) : HINT_SYMBOL[block.kind] && !unavailable && !spec.soon ? (
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.4}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mx-auto size-14 text-white/35"
              >
                {HINT_SYMBOL[block.kind]}
              </svg>
            ) : null}
            {/* a block with a short description above has its long hint behind the (i) */}
            {spec.ki && !unavailable && !spec.soon ? null : (
              <p className="text-q-caption-sm-regular text-q-text-tertiary">
                {unavailable ?? spec.soon ?? spec.hint}
              </p>
            )}
          </>
        )}

        {spec.ki &&
        // Hendrik 19.11.2026: with „Custom Bilder“ nothing is painted – no AI under the block
        !(
          (block.kind === "sammelordner" ||
            block.kind === "person" ||
            block.kind === "kleidung" ||
            block.kind === "chfigur") &&
          (block.quelle ?? "fotos") === "fotos"
        ) ? (
          // what makes the result, under the illustration or the preview and centred: the model's name
          // on one line (white, bold), the short sentence under it (grey); the (i) opens the long text
          // under that, inside the block, and closes it again
          // Blender (no AI): an orange bar along the block's bottom, its corners those of the block
          // (Hendrik 19.11.2026)
          <div
            className={cn(
              "flex flex-col items-center gap-1.5 text-center",
              // Lichtstufen: the model's name on the block's bottom edge, under the settings
              // (Hendrik 19.11.2026)
              block.kind === "lichtstufen" && "order-last",
              spec.ki[0] === "Blender" &&
                cn(
                  "-mx-2.5 mt-1 rounded-b-[calc(1rem-1px)] bg-[#e87d0d] px-3 py-2 [&_p]:text-white/85 [&_span]:text-white",
                  !finished && "-mb-2.5"
                )
            )}
          >
            <p className="text-q-caption-sm-regular leading-snug text-q-text-tertiary">
              <span className="flex items-center justify-center gap-1.5 font-bold text-foreground">
                {kiText(block, spec.ki[0])}
                <button
                  type="button"
                  onClick={() => setInfoOpen((open) => !open)}
                  aria-expanded={infoOpen}
                  aria-label={`Mehr zu „${spec.title}“`}
                  title={
                    infoOpen
                      ? "Zuklappen"
                      : "Mehr dazu – was der Baustein macht und was er nicht kann"
                  }
                  className={cn(
                    "flex size-4 shrink-0 items-center justify-center rounded-full font-normal transition-colors hover:text-foreground",
                    infoOpen ? "text-primary" : "text-q-text-tertiary"
                  )}
                >
                  <Info className="size-3.5" />
                </button>
              </span>
              {kiText(block, spec.ki[1])}
              {spec.ki[2] ? (
                // what the block cannot do, so it is seen at once
                <>
                  {" "}
                  <span className="font-semibold text-red-400">
                    {spec.ki[2]}
                  </span>
                </>
              ) : null}
            </p>
            {infoOpen ? (
              <div className="flex w-full flex-col gap-1.5 rounded-lg bg-white/[0.04] p-2 text-left text-q-caption-sm-regular text-q-text-secondary">
                <p>{spec.hint}</p>
                {promptHilfeUngeprueft(promptHilfenOf(block)) ? (
                  // the prompt field's loop and wand are not tried out for this block yet (Hendrik 19.11.2026)
                  <p className="font-semibold text-red-400">
                    Prompt-Hilfe noch nicht geprüft
                  </p>
                ) : null}
                {spec.experimental ? (
                  <p className="rounded-md border border-orange-400/30 bg-orange-400/[0.06] p-1.5 text-amber-100/90">
                    {spec.experimental}
                  </p>
                ) : null}
                {spec.links?.length ? (
                  <ul className="flex flex-col gap-0.5">
                    {spec.links.map((link) => (
                      <li key={link.url}>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noreferrer"
                          onPointerDown={(event) => event.stopPropagation()}
                          className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                        >
                          {link.label}
                          <ExternalLink className="size-3 shrink-0" />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {pattern && !block.off && block.status !== "running" ? (
          <PatternInfo pattern={pattern} />
        ) : null}
        {folder && block.status !== "running" ? (
          <FolderInfo folder={folder} />
        ) : null}
        {garment && !block.off && block.status !== "running" ? (
          <Garment3dInfo result={garment} />
        ) : null}

        {text ? (
          <div className="flex flex-col gap-1.5">
            {text.teile.slice(0, 4).map((part) => (
              <div key={part.name} className="flex items-start gap-2">
                <span
                  className="mt-0.5 size-3 shrink-0 rounded-full border border-white/20"
                  style={{ backgroundColor: part.farbcode }}
                />
                <span className="min-w-0 text-q-caption-sm-regular">
                  <span className="text-foreground">{part.name}</span>
                  <span className="block truncate text-q-text-secondary">
                    {part.oberstoff.replace(/^Schätzung:\s*/i, "")}
                  </span>
                </span>
              </div>
            ))}
            <button
              type="button"
              onClick={() => onFabric(text)}
              className="mt-0.5 rounded-lg border border-white/10 px-2 py-1 text-q-caption-sm-medium text-foreground hover:bg-white/[0.06]"
            >
              Ganzen Steckbrief ansehen
            </button>
          </div>
        ) : null}

        {block.kind === "shots" ? (
          <ShotsEditor
            block={block}
            disabled={running}
            onPatch={onPatch}
            eingaenge={shotsEingaenge(flow, block)}
            onPersonAnlegen={onPersonAnlegen}
          />
        ) : null}
        {block.kind === "studioreihe" ? (
          <ReiheEditor block={block} disabled={running} onPatch={onPatch} />
        ) : null}
        {block.kind === "lichtstufen" ? (
          <LightStagesEditor
            block={block}
            disabled={running}
            onPatch={onPatch}
          />
        ) : null}
        {block.kind === "veredeln" ? (
          <>
            <WegRow block={block} disabled={running} onPatch={onPatch} />
            {block.weg === "krea" ? null : (
              <NaeheRow block={block} disabled={running} onPatch={onPatch} />
            )}
            <LichtRow block={block} disabled={running} onPatch={onPatch} />
          </>
        ) : null}
        {block.kind === "szenen" ? (
          <>
            <PromptFeld
              value={block.scenes}
              onChange={(scenes) => onPatch({ scenes: scenes ?? "" })}
              hilfe="szenen-liste"
              label="Szenen – eine pro Zeile"
              placeholder={
                "Eine Szene pro Zeile, zum Beispiel:\ngeht durch den Park\nkniet im Gras\numarmt einen Baum"
              }
              standardLeer={false}
              disabled={running}
              hinweisImInfo={!!spec.ki}
            />
            <ScenePoses
              lines={sceneLines(block.scenes)}
              poses={block.posen ?? []}
              library={library}
              upload={upload}
              disabled={running}
              onChange={(posen) => onPatch({ posen })}
            />
            <ShapeSelects
              block={block}
              disabled={running}
              onPatch={onPatch}
              like3d={false}
            />
          </>
        ) : null}
        {block.kind === "sammelordner" &&
        flow.links.some(
          (l) =>
            l.from === block.id &&
            l.port === "raum" &&
            flow.blocks.some((b) => b.id === l.to && b.kind === "szenen")
        ) ? (
          // the place of the scenes can be changed once: "Herbst", "bei Nacht" – the result goes into every scene
          <PromptFeld
            value={block.anpassen}
            onChange={(anpassen) => onPatch({ anpassen })}
            hilfe="ambiente"
            label="Ambiente anpassen"
            placeholder="z. B. „Herbst, die Blätter sind gelb“"
            zeilen={3}
            disabled={running}
          />
        ) : null}
        {block.kind in PROMPT_FIELD && block.quelle !== "beschreiben" ? (
          <PromptFeld
            value={block.prompt}
            onChange={(prompt) => onPatch({ prompt })}
            hilfe={block.kind as PromptHilfeKey}
            label={PROMPT_FIELD[block.kind]![0]}
            placeholder={PROMPT_FIELD[block.kind]![1]}
            disabled={running}
            hinweisImInfo={!!spec.ki}
          />
        ) : null}

        {block.status !== "paused" &&
        (label || block.error) &&
        // Blender Studio: no „Wartet auf den Schritt davor.“ (Hendrik 22.11.2026, Runde 4 Punkt 5)
        !(gold && block.status === "blocked") ? (
          // cn would merge the type style away against the colour (both text-…)
          <span
            role={block.status === "error" ? "alert" : undefined}
            className={
              "text-q-caption-sm-regular " +
              (block.status === "error"
                ? "text-q-state-error-fg"
                : block.status === "done" || block.status === "running"
                  ? "text-primary"
                  : "text-q-text-secondary")
            }
          >
            {block.error ?? label}
          </span>
        ) : null}
      </div>
      {finished ? (
        // the step is done: a thick green bar at the bottom, softly running up into the picture
        <div className="relative">
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute bottom-full left-0 h-16 bg-gradient-to-t from-primary/50 via-primary/15 to-transparent",
              // Runde 5b V1: the green glow only over „Fertig“, the grey „Neu rendern“ stays clean
              neuRendern ? "w-1/2" : "right-0"
            )}
          />
          {/* where the bar meets the block's sides it curves up a little, like the rounded
              picture (or button) above it */}
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-full left-0 size-2.5 bg-[radial-gradient(circle_at_100%_0,transparent_9.5px,var(--primary)_10px)]"
          />
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute right-0 bottom-full size-2.5",
              neuRendern
                ? "bg-[radial-gradient(circle_at_0_0,transparent_9.5px,var(--color-zinc-900)_10px)]"
                : "bg-[radial-gradient(circle_at_0_0,transparent_9.5px,var(--primary)_10px)]"
            )}
          />
          {/* Runde 5 Punkt 20 (Hendrik 26.11.2026): once an AI setting no longer fits the photos,
              „Neu rendern“ (only the AI anew, Blender stays) shares the bar with „Fertig“ */}
          <div className="flex h-8 items-stretch overflow-hidden rounded-b-[calc(1rem-1px)] bg-primary text-sm font-bold text-black">
            <span className="flex flex-1 items-center justify-center">
              Fertig
            </span>
            {neuRendern ? (
              <NeuRendern
                disabled={running}
                onRun={() => {
                  // same settings: a new seed, else the same photos would come again
                  if (neuWuerfeln) onPatch({ seed: undefined })
                  onRun()
                }}
                title={
                  block.kind === "lichtstufen"
                    ? "Die KI-Einstellungen sind geändert: nur die KI-Fotos neu rechnen – die Bilder aus Blender bleiben. Die neuen Fotos kommen zusätzlich in das Ergebnis-Projekt („Neu gerendert 2“ …)."
                    : neuWuerfeln
                      ? "Die KI-Fotos mit einem neuen Zufallswert noch einmal rechnen – die Bilder aus Blender bleiben."
                      : undefined
                }
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** Inside the block: other programs fill the graphics card – which ones, and what now. */
function QuestionPanel({
  question,
  onAnswer,
}: {
  question: BlockQuestion & { platz: PatternRoom }
  onAnswer: (answer: Answer) => void
}) {
  const list = question.platz.andere
    .map((p) => `${p.name} (${p.gb} GB)`)
    .join(", ")
  const button =
    "flex-1 rounded-lg border px-2 py-1.5 text-q-caption-sm-medium transition-colors"
  return (
    <div
      role="alertdialog"
      aria-label="Grafikspeicher knapp"
      className="flex flex-col gap-2 rounded-lg border border-amber-300/30 bg-amber-300/[0.07] p-2.5"
    >
      <span className="flex items-center gap-1.5 text-q-caption-sm-medium text-amber-100">
        <Cpu className="size-3.5 shrink-0" />
        Grafikspeicher knapp
      </span>
      <p className="text-q-caption-sm-regular text-q-text-secondary">
        {question.text ??
          `Es fehlt Grafikspeicher. Gerade belegen ihn vor allem: ${list}.`}{" "}
        Andere Programme schließt die Werkstatt nie selbst – da könnte
        Ungespeichertes verloren gehen.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onAnswer("nochmal")}
          className={
            button + " border-primary/60 text-primary hover:bg-primary/10"
          }
        >
          Nochmal versuchen
        </button>
        <button
          type="button"
          onClick={() => onAnswer("ueberspringen")}
          className={
            button +
            " border-white/15 text-q-text-secondary hover:bg-white/[0.06] hover:text-foreground"
          }
        >
          Überspringen
        </button>
      </div>
    </div>
  )
}

/** "Maße: Durchschnitt · Naht 1 cm" – a click opens the measurements. */
/** Are the block's own body measures used (the slider on "Körpermaße")? */
const usesOwnMeasures = (block: FlowBlock) =>
  block.eigeneMasse ?? Object.values(block.masse ?? {}).some(Boolean)

function MeasuresRow({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const [open, setOpen] = useState(false)
  const hasMeasures = MEASURES.some((m) => block.masse?.[m.key])
  const ownOn = usesOwnMeasures(block)
  const naht = block.naht ?? 1
  return (
    <>
      <div className="mx-2.5 mb-2 flex flex-col gap-1.5">
        {/* left: the average body, right: the own measures; the gear opens where they are entered */}
        <div className="flex items-center gap-1.5">
          <div
            role="radiogroup"
            aria-label="Körper für das Schnittmuster"
            className="relative grid min-w-0 flex-1 grid-cols-2 rounded-lg border border-white/10 bg-black/30 p-0.5"
          >
            <span
              aria-hidden
              className="absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-primary shadow-md transition-transform duration-300 ease-out motion-reduce:transition-none"
              style={{ transform: `translateX(${ownOn ? 100 : 0}%)` }}
            />
            <button
              type="button"
              role="radio"
              aria-checked={!ownOn}
              disabled={disabled}
              title="Durchschnittskörper"
              onClick={() => onPatch({ eigeneMasse: false })}
              className={cn(
                "relative flex items-center justify-center gap-1 rounded-md px-1 py-1.5 text-[11px] leading-none font-semibold whitespace-nowrap transition-colors duration-300 disabled:opacity-50",
                ownOn
                  ? "text-q-text-secondary hover:text-foreground"
                  : "text-black"
              )}
            >
              <Ruler className="size-3" />
              Standard
            </button>
            {/* the right half: the word and, in the same bar, the gear for the settings */}
            <div className="relative flex min-w-0">
              <button
                type="button"
                role="radio"
                aria-checked={ownOn}
                disabled={disabled}
                title="Deine eigenen Körpermaße – öffnet die Eingabe"
                onClick={() => {
                  // the measures are asked for every time one switches to them
                  onPatch({ eigeneMasse: true })
                  setOpen(true)
                }}
                className={cn(
                  "relative min-w-0 flex-1 rounded-md py-1.5 pr-5 pl-1 text-[11px] leading-none font-semibold whitespace-nowrap transition-colors duration-300 disabled:opacity-50",
                  ownOn
                    ? "text-black"
                    : "text-q-text-secondary hover:text-foreground"
                )}
              >
                Körpermaße
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setOpen(true)}
                title="Körpermaße einstellen"
                aria-label="Einstellungen: Körpermaße"
                className={cn(
                  "absolute top-1/2 right-1 flex size-5 -translate-y-1/2 items-center justify-center rounded transition-colors disabled:opacity-50",
                  ownOn
                    ? "text-black hover:bg-black/10"
                    : "text-q-text-secondary hover:text-foreground"
                )}
              >
                <Settings className="size-3.5" />
              </button>
            </div>
          </div>
        </div>
        {/* the seam allowance is always in sight: it is added to every piece */}
        <div className="flex flex-col gap-1">
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            Nahtzugabe
          </span>
          <div
            role="radiogroup"
            aria-label="Nahtzugabe"
            className="flex rounded-lg border border-white/10 bg-black/20 p-0.5"
          >
            {SEAMS.map((seam) => (
              <button
                key={seam.value}
                type="button"
                role="radio"
                aria-checked={naht === seam.value}
                disabled={disabled}
                onClick={() =>
                  onPatch({
                    naht: seam.value,
                    status: "idle",
                    error: undefined,
                  })
                }
                className={cn(
                  "flex-1 rounded-md px-1 py-1 text-[11px] leading-none whitespace-nowrap transition-colors disabled:opacity-50",
                  naht === seam.value
                    ? "bg-primary font-semibold text-black"
                    : "text-q-text-secondary hover:text-foreground"
                )}
              >
                {seam.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <MeasuresDialog
        open={open}
        block={block}
        onClose={() => {
          setOpen(false)
          // asked for the measures and entered none: back to the average body
          if (!hasMeasures && ownOn) onPatch({ eigeneMasse: false })
        }}
        onStandard={() => {
          // back to the average body: the saved measures stay, they are just not used
          onPatch({ eigeneMasse: false, status: "idle", error: undefined })
          setOpen(false)
        }}
        onSave={(masse) => {
          onPatch({
            masse,
            eigeneMasse: !!masse,
            status: "idle",
            error: undefined,
          })
          setOpen(false)
        }}
      />
    </>
  )
}

const MEASURES: {
  key: keyof BodyMeasures
  label: string
  average: number
  how: string
}[] = [
  { key: "groesse", label: "Körpergröße", average: 172, how: "ohne Schuhe" },
  {
    key: "brust",
    label: "Brustumfang",
    average: 100,
    how: "an der stärksten Stelle",
  },
  {
    key: "taille",
    label: "Taillenumfang",
    average: 84,
    how: "an der schmalsten Stelle",
  },
  {
    key: "huefte",
    label: "Hüftumfang",
    average: 103,
    how: "an der stärksten Stelle des Pos",
  },
]

const SEAMS = [
  { value: 0, label: "ohne" },
  { value: 1, label: "1 cm" },
  { value: 1.5, label: "1,5 cm" },
]

function MeasuresDialog({
  open,
  block,
  onClose,
  onSave,
  onStandard,
}: {
  open: boolean
  block: FlowBlock
  onClose: () => void
  onSave: (masse: BodyMeasures | undefined) => void
  onStandard: () => void
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    // fill the form from the block each time it opens
    setWasOpen(open)
    if (open) {
      setValues(
        Object.fromEntries(
          MEASURES.map((m) => [m.key, block.masse?.[m.key]?.toString() ?? ""])
        )
      )
    }
  }
  const parsed = MEASURES.map((m) => {
    const text = (values[m.key] ?? "").replace(",", ".").trim()
    const value = text ? Number(text) : undefined
    const bad = value !== undefined && !(value >= 40 && value <= 220)
    return { ...m, value, bad }
  })
  const invalid = parsed.some((m) => m.bad)
  const save = () => {
    const masse = Object.fromEntries(
      parsed.filter((m) => m.value !== undefined).map((m) => [m.key, m.value])
    ) as BodyMeasures
    onSave(Object.keys(masse).length ? masse : undefined)
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Maße für das Schnittmuster</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">
            <p className="text-q-body-sm-regular text-q-text-secondary">
              In Zentimetern, mit dem Maßband gemessen. Leere Felder bleiben
              beim Durchschnittskörper (grau). Die übrigen Körpermaße passt die
              Werkstatt daran an.
            </p>
            <div className="grid grid-cols-2 gap-3">
              {parsed.map((m) => (
                <label key={m.key} className="flex flex-col gap-1">
                  <span className="text-q-body-sm-medium text-foreground">
                    {m.label}
                  </span>
                  <span className="flex items-center gap-2">
                    <input
                      inputMode="decimal"
                      value={values[m.key] ?? ""}
                      placeholder={String(m.average)}
                      onChange={(event) =>
                        setValues({ ...values, [m.key]: event.target.value })
                      }
                      aria-invalid={m.bad || undefined}
                      className={
                        "w-24 rounded-lg border bg-black/20 px-2 py-1.5 text-q-body-sm-regular text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60 " +
                        (m.bad ? "border-red-400/70" : "border-white/10")
                      }
                    />
                    <span className="text-q-caption-sm-regular text-q-text-secondary">
                      cm
                    </span>
                  </span>
                  <span className="text-q-caption-sm-regular text-q-text-tertiary">
                    {m.bad ? "Bitte zwischen 40 und 220 cm." : m.how}
                  </span>
                </label>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onStandard}
                className="rounded-full px-2 py-1.5 text-q-body-sm-medium text-red-400 hover:bg-red-500/10 hover:text-red-300"
              >
                Zurück auf Durchschnitt
              </button>
              <button
                type="button"
                disabled={invalid}
                onClick={save}
                className="rounded-full border border-primary/60 px-4 py-1.5 text-q-body-sm-medium text-primary hover:bg-primary/10 disabled:opacity-50"
              >
                Übernehmen
              </button>
            </div>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

function FolderInfo({ folder }: { folder: FolderResult }) {
  return (
    <div className="flex flex-col gap-1.5">
      <a
        href={folder.pdf}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1 text-q-caption-sm-medium text-foreground hover:bg-white/[0.06]"
      >
        <FileText className="size-3.5 shrink-0" />
        Mappe öffnen ({folder.seiten} S.)
      </a>
      <span className="text-q-caption-sm-regular text-q-text-tertiary">
        Liegt unter {folder.ablage.replace(/\/[^/]+$/, "")}
      </span>
    </div>
  )
}

function PatternInfo({ pattern }: { pattern: PatternResult }) {
  const link =
    "flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1 text-q-caption-sm-medium text-foreground hover:bg-white/[0.06]"
  const stoff = pattern.stoffbedarf_m?.toLocaleString("de-DE", {
    minimumFractionDigits: 2,
  })
  return (
    <div className="flex flex-col gap-1.5">
      {pattern.kleidung.length ? (
        <span
          className="text-q-caption-sm-regular text-q-text-secondary"
          title={pattern.kleidung
            .map((k) => `${k.name}: ${k.merkmale.join(", ")}`)
            .join("\n")}
        >
          Erkannt:{" "}
          <span className="text-foreground">
            {pattern.kleidung.map((k) => k.name).join(", ")}
          </span>
        </span>
      ) : null}
      <span className="text-q-caption-sm-regular text-q-text-secondary">
        {pattern.schnittteile.length} Schnittteile
        {stoff ? ` · ca. ${stoff} m Stoff (140 cm breit)` : ""}
        {pattern.nahtzugabe_cm
          ? ` · mit ${String(pattern.nahtzugabe_cm).replace(".", ",")} cm Naht`
          : ""}
        {pattern.eigene_masse ? " · eigene Maße" : ""}
      </span>
      <a href={pattern.a4} target="_blank" rel="noreferrer" className={link}>
        <ExternalLink className="size-3.5 shrink-0" />
        A4 zum Ausdrucken
        {pattern.a4_seiten ? ` (${pattern.a4_seiten} S.)` : ""}
      </a>
      {pattern.gross.map((part) => (
        <a
          key={part.url}
          href={part.url}
          target="_blank"
          rel="noreferrer"
          className={link}
        >
          <ExternalLink className="size-3.5 shrink-0" />
          Originalgröße · {part.teil}
        </a>
      ))}
    </div>
  )
}

const CLOTH_PATTERNS: { value: FabricPattern; label: string; hint: string }[] =
  [
    {
      value: "uni",
      label: "Uni",
      hint: "einfarbig, mit feiner Leinwandbindung",
    },
    {
      value: "karo",
      label: "Karo",
      hint: "Vichy-Karo – zeigt am deutlichsten Fadenlauf und Nähte",
    },
    {
      value: "streifen",
      label: "Streifen",
      hint: "Längsstreifen im Fadenlauf",
    },
    { value: "jeans", label: "Jeans", hint: "Köperbindung mit Schrägrippen" },
  ]

const CLOTH_COLORS = [
  "#b5482f",
  "#2f4f7f",
  "#1f2a44",
  "#4b3f72",
  "#3f6b4e",
  "#c9a227",
  "#8a8a8a",
  "#f4f4f1",
  "#e8e2d6",
  "#1b1b1b",
]

const KIND_LABEL: Record<GarmentKind, string> = {
  upper: "Oberteil",
  lower: "Unterteil",
  wholebody: "Ganzkörper",
}

/** The garments of the pattern linked to the block (its PDFs name the part, its description
    the garment, both in the same order) – before the pattern is there: top and bottom. */
function garmentsOf(
  flow: Flow,
  block: FlowBlock
): { kind: GarmentKind; name: string }[] {
  const link = flow.links.find((l) => l.to === block.id && l.port === "schnitt")
  const pattern = flow.blocks.find((b) => b.id === link?.from)?.result?.pattern
  const kinds = Object.entries(KIND_LABEL)
  const known = (pattern?.gross ?? []).flatMap((part, i) => {
    const kind = kinds.find(([, label]) => label === part.teil)?.[0]
    if (!kind) return []
    const named =
      pattern?.kleidung.length === pattern?.gross.length
        ? pattern?.kleidung[i]?.name
        : undefined
    return [{ kind: kind as GarmentKind, name: named ?? part.teil }]
  })
  return known.length
    ? known
    : [
        { kind: "upper", name: KIND_LABEL.upper },
        { kind: "lower", name: KIND_LABEL.lower },
      ]
}

type Garment = { kind: GarmentKind; name: string }

const complete = (guess?: FabricGuess): guess is FabricChoice =>
  !!guess?.muster && !!guess.farbe

/** A garment's fabric: what the user picked, else what the Steckbrief says (when it says both). */
function clothOf(
  block: FlowBlock,
  guesses: Partial<Record<GarmentKind, FabricGuess>>,
  kind: GarmentKind
): FabricChoice | undefined {
  const guess = guesses[kind]
  return block.stoffe?.[kind] ?? (complete(guess) ? guess : undefined)
}

/** The Steckbrief linked to the 3D block: is there one, and what it says once it is through. */
function steckbriefOf(flow: Flow, block: FlowBlock, garments: Garment[]) {
  const link = flow.links.find((l) => l.to === block.id && l.port === "text")
  const from = flow.blocks.find((b) => b.id === link?.from)
  const profile = from && !from.off ? from.result?.text : undefined
  return {
    linked: !!from && !from.off,
    guesses: profile ? fabricFromProfile(profile, garments) : {},
  }
}

/** "Stoff ● Uni · ● Jeans – aus dem Steckbrief" – a click opens the fabric per garment. */
function ClothRow({
  block,
  flow,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  flow: Flow
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const [open, setOpen] = useState(false)
  const garments = garmentsOf(flow, block)
  const { linked, guesses } = steckbriefOf(flow, block, garments)
  const from = (kind: GarmentKind) =>
    block.stoffe?.[kind]
      ? "selbst gewählt"
      : complete(guesses[kind])
        ? "aus dem Steckbrief"
        : linked
          ? "kommt aus dem Steckbrief"
          : "wird beim Start gefragt"
  const sources = [...new Set(garments.map((g) => from(g.kind)))]
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        title="Stoffmuster und Farbe je Kleidungsstück – ohne eigene Wahl aus dem Stoff-Steckbrief"
        className="mx-2.5 mb-2 flex items-center gap-2 rounded-lg border border-white/10 px-2 py-1.5 text-left text-q-caption-sm-regular text-q-text-secondary hover:bg-white/[0.05] hover:text-foreground disabled:opacity-50"
      >
        <Palette className="size-3.5 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-1 truncate">
            {garments.map((g, i) => {
              const cloth = clothOf(block, guesses, g.kind)
              return (
                <span key={g.kind} className="flex items-center gap-1">
                  {i ? <span aria-hidden>·</span> : null}
                  <span
                    className={cn(
                      "size-2.5 shrink-0 rounded-full border",
                      cloth
                        ? "border-white/30"
                        : "border-dashed border-white/40"
                    )}
                    style={{ backgroundColor: cloth?.farbe }}
                  />
                  {cloth
                    ? CLOTH_PATTERNS.find((p) => p.value === cloth.muster)
                        ?.label
                    : KIND_LABEL[g.kind]}
                </span>
              )
            })}
          </span>
          <span className="truncate text-q-text-tertiary">
            {sources.join(" · ")}
          </span>
        </span>
        <Settings
          className="size-4 shrink-0 text-foreground"
          aria-label="Einstellungen"
        />
      </button>
      <ClothDialog
        open={open}
        garments={garments}
        stoffe={block.stoffe}
        guesses={guesses}
        onClose={() => setOpen(false)}
        onSave={(stoffe) => {
          onPatch({ stoffe, status: "idle", error: undefined })
          setOpen(false)
        }}
      />
    </>
  )
}

/** Pattern and color of one garment – in the dialog and in the block when it asks. */
function ClothPicker({
  name,
  value,
  small,
  onChange,
}: {
  name: string
  value: FabricGuess
  small?: boolean
  onChange: (patch: FabricGuess) => void
}) {
  return (
    <>
      <div
        role="radiogroup"
        aria-label={`Muster für ${name}`}
        className={cn(
          "flex flex-wrap",
          // narrow in the block: single chips that wrap; in the dialog one bar
          small ? "gap-1" : "w-fit rounded-full border border-white/10 p-1"
        )}
      >
        {CLOTH_PATTERNS.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={value.muster === p.value}
            title={p.hint}
            onClick={() => onChange({ muster: p.value })}
            className={cn(
              "rounded-full",
              small
                ? "border border-white/10 px-2 py-0.5 text-q-caption-sm-medium"
                : "px-3 py-1 text-q-body-sm-medium",
              value.muster === p.value
                ? "bg-white/15 text-foreground"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div
        role="radiogroup"
        aria-label={`Farbe für ${name}`}
        className="flex flex-wrap items-center gap-1.5"
      >
        {CLOTH_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={value.farbe === color}
            aria-label={color}
            onClick={() => onChange({ farbe: color })}
            className={cn(
              "rounded-full border-2",
              small ? "size-5" : "size-6",
              value.farbe === color
                ? "border-primary"
                : "border-white/15 hover:border-white/40"
            )}
            style={{ backgroundColor: color }}
          />
        ))}
        <label
          title="Eigene Farbe wählen"
          className="ml-1 flex cursor-pointer items-center gap-1.5 text-q-caption-sm-regular text-q-text-secondary hover:text-foreground"
        >
          <input
            type="color"
            value={value.farbe ?? "#888888"}
            onChange={(event) => onChange({ farbe: event.target.value })}
            className={cn(
              "cursor-pointer rounded-full border-0 bg-transparent p-0",
              small ? "size-5" : "size-6",
              value.farbe &&
                !CLOTH_COLORS.includes(value.farbe) &&
                "ring-2 ring-primary"
            )}
          />
          eigene
        </label>
      </div>
    </>
  )
}

function ClothDialog({
  open,
  garments,
  stoffe,
  guesses,
  onClose,
  onSave,
}: {
  open: boolean
  garments: Garment[]
  stoffe?: FlowBlock["stoffe"]
  guesses: Partial<Record<GarmentKind, FabricGuess>>
  onClose: () => void
  onSave: (stoffe: FlowBlock["stoffe"]) => void
}) {
  const [values, setValues] = useState<
    Partial<Record<GarmentKind, FabricGuess>>
  >({})
  const [wasOpen, setWasOpen] = useState(false)
  const automatic = () =>
    Object.fromEntries(garments.map((g) => [g.kind, guesses[g.kind] ?? {}]))
  if (open !== wasOpen) {
    // fill the form from the block each time it opens
    setWasOpen(open)
    if (open)
      setValues(
        Object.fromEntries(
          garments.map((g) => [
            g.kind,
            stoffe?.[g.kind] ?? guesses[g.kind] ?? {},
          ])
        )
      )
  }
  const change = (kind: GarmentKind, patch: FabricGuess) =>
    setValues((current) => ({
      ...current,
      [kind]: { ...current[kind], ...patch },
    }))
  /** kept as the user's own only where it differs from the Steckbrief – the rest follows it */
  const save = () => {
    const next = { ...stoffe }
    for (const g of garments) {
      const value = values[g.kind]
      const guess = guesses[g.kind]
      const same =
        complete(guess) &&
        value?.muster === guess.muster &&
        value?.farbe === guess.farbe
      if (complete(value) && !same) next[g.kind] = value
      else delete next[g.kind]
    }
    onSave(next)
  }
  const anyGuess = garments.some((g) => guesses[g.kind])
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Stoff für die 3D-Kleidung</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Ohne eigene Wahl nimmt der Baustein Farbe und Stoffart aus dem
              angeschlossenen Stoff-Steckbrief (Denim wird Jeans, kariert Karo,
              gestreift Streifen, sonst Uni). Was dort fehlt, fragt er beim
              Start. Das Muster folgt dem Fadenlauf der Schnittteile; gerechnet
              wird mit GarmentCodes Standardstoff.
            </p>
            {garments.map((g) => (
              <div key={g.kind} className="flex flex-col gap-2">
                <span className="text-q-body-sm-medium text-foreground">
                  {g.name}
                  {g.name !== KIND_LABEL[g.kind]
                    ? ` (${KIND_LABEL[g.kind]})`
                    : ""}
                </span>
                <ClothPicker
                  name={g.name}
                  value={values[g.kind] ?? {}}
                  onChange={(patch) => change(g.kind, patch)}
                />
              </div>
            ))}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setValues(automatic())}
                className="rounded-full border border-white/10 px-3 py-1.5 text-q-body-sm-medium text-q-text-secondary hover:text-foreground"
              >
                {anyGuess ? "Wie im Steckbrief" : "Auswahl leeren"}
              </button>
              <button
                type="button"
                onClick={save}
                className="rounded-full border border-primary/60 px-4 py-1.5 text-q-body-sm-medium text-primary hover:bg-primary/10"
              >
                Übernehmen
              </button>
            </div>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

/** Inside the block (framed red): neither the user nor the Steckbrief named a garment's fabric –
    pick it here, the run waits. */
function ClothQuestion({
  garments,
  text,
  onAnswer,
}: {
  garments: NonNullable<BlockQuestion["stoff"]>
  text?: string
  onAnswer: (answer: Answer) => void
}) {
  const [values, setValues] = useState<
    Partial<Record<GarmentKind, FabricGuess>>
  >(() => Object.fromEntries(garments.map((g) => [g.kind, g.guess])))
  const chosen = garments.flatMap((g) => {
    const value = values[g.kind]
    return complete(value) ? [[g.kind, value] as const] : []
  })
  const button =
    "flex-1 rounded-lg border px-2 py-1.5 text-q-caption-sm-medium transition-colors disabled:opacity-40"
  return (
    <div
      role="alertdialog"
      aria-label="Stoff wählen"
      className="flex flex-col gap-2.5 rounded-lg border border-red-400/40 bg-red-400/[0.07] p-2.5"
    >
      <span className="flex items-center gap-1.5 text-q-caption-sm-medium text-red-100">
        <Palette className="size-3.5 shrink-0" />
        Welcher Stoff?
      </span>
      <p className="text-q-caption-sm-regular text-q-text-secondary">
        {text} Wähle Muster und Farbe – dann geht es weiter.
      </p>
      {garments.map((g) => (
        <div key={g.kind} className="flex flex-col gap-1.5">
          <span className="text-q-caption-sm-medium text-foreground">
            {g.name}
          </span>
          <ClothPicker
            name={g.name}
            value={values[g.kind] ?? {}}
            small
            onChange={(patch) =>
              setValues((current) => ({
                ...current,
                [g.kind]: { ...current[g.kind], ...patch },
              }))
            }
          />
        </div>
      ))}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={chosen.length < garments.length}
          onClick={() => onAnswer({ stoffe: Object.fromEntries(chosen) })}
          className={
            button + " border-primary/60 text-primary hover:bg-primary/10"
          }
        >
          Weiter
        </button>
        <button
          type="button"
          onClick={() => onAnswer("ueberspringen")}
          className={
            button +
            " border-white/15 text-q-text-secondary hover:bg-white/[0.06] hover:text-foreground"
          }
        >
          Überspringen
        </button>
      </div>
    </div>
  )
}

/** The 3D preview: renders all around the garment. It turns by itself (one turn in about four seconds, not with
    reduced motion) until the pointer or the keyboard focus is on it; dragging (or the arrow keys) turns it,
    a click without dragging opens the large view. */
function Turntable({
  frames,
  onOpen,
  label,
}: {
  frames: string[]
  onOpen: () => void
  label: string
}) {
  // FSK 18: a flow with a figure without clothes – its results are covered
  const fsk18Zu = useFsk18Zu()
  const [index, setIndex] = useState(0)
  const [held, setHeld] = useState(false)
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null)
  const count = frames.length
  const turn = (to: number) => setIndex(((to % count) + count) % count)
  const degrees = Math.round((index * 360) / count)
  useEffect(() => {
    if (held || count < 2) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    // 96 views (new results) at 24 a second; the twelve of older results a bit slower than that
    const timer = window.setInterval(
      () => setIndex((i) => (i + 1) % count),
      Math.max(4000 / count, 1000 / 24)
    )
    return () => window.clearInterval(timer)
  }, [held, count])
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`${label}: zum Drehen ziehen oder Pfeiltasten`}
      aria-valuemin={0}
      aria-valuemax={360 - 360 / count}
      aria-valuenow={degrees}
      aria-valuetext={`${degrees} Grad`}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") turn(index - 1)
        else if (event.key === "ArrowRight") turn(index + 1)
        else if (event.key === "Enter") onOpen()
        else return
        event.preventDefault()
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, from: index, moved: false }
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (!start) return
        // a hand trembling while clicking is no turn: only from a few pixels on (the click
        // still opens the large view)
        const dx = event.clientX - start.x
        if (!start.moved && Math.abs(dx) < 4) return
        start.moved = true
        // one full turn per 192 px, dragging right turns it towards the viewer's right
        turn(start.from - Math.round((dx * count) / 192))
      }}
      onPointerUp={() => {
        const start = drag.current
        drag.current = null
        if (start && !start.moved) onOpen()
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="relative aspect-[4/5] w-full cursor-ew-resize touch-none overflow-hidden rounded-lg bg-black/30 outline-none select-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {fsk18Zu ? <Fsk18Sticker /> : null}
      {frames.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element -- local results bypass the image proxy
        <img
          key={src}
          src={src}
          alt=""
          draggable={false}
          className={cn(
            "absolute inset-0 size-full object-cover",
            fsk18Zu && "blur-xl brightness-75 saturate-50",
            i === index ? "opacity-100" : "opacity-0"
          )}
        />
      ))}
      <span className="pointer-events-none absolute bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] whitespace-nowrap text-white/85">
        <Rotate3d className="size-3" />
        ziehen zum Drehen
      </span>
    </div>
  )
}

/** The turntable in the block and, on a click, the large view as in Bild zu 3D: the 360° video in the
    studio light (older results without one: the main view), the close-up, the files and the numbers. */
function Garment3dPreview({
  result,
  label,
}: {
  result: Garment3dResult
  label: string
}) {
  const [view, setView] = useState<"drehung" | "nah" | null>(null)
  const clip = view === "drehung" ? result.video : undefined
  const folder = result.bild.replace(/\/[^/]+$/, "")
  const actions: CardAction[] = [
    view === "nah"
      ? {
          id: "turn",
          label: "360°-Drehung",
          icon: Rotate3d,
          onSelect: () => setView("drehung"),
        }
      : {
          id: "close",
          label: "Nahaufnahme",
          icon: ZoomIn,
          onSelect: () => setView("nah"),
        },
    {
      id: "glb",
      label: "GLB herunterladen",
      icon: Download,
      onSelect: () => void downloadMedia(result.glb, "3D-Kleidung.glb"),
    },
    {
      id: "blender",
      label: "In Blender öffnen",
      icon: Box,
      onSelect: () => void garment3dAction(result.id, "blender"),
    },
    {
      id: "folder",
      label: "Im Ordner zeigen",
      icon: FolderOpen,
      onSelect: () => void garment3dAction(result.id, "zeigen"),
    },
  ]
  const rows: GenerationDetailRow[] = [
    { id: "type", label: "Art", value: "3D-Kleidung (Stoffsimulation)" },
    { id: "model", label: "Modell", value: "GarmentCode · Blender EEVEE" },
    ...result.teile.map((part) => ({
      id: `teil-${part.name}`,
      label: part.name,
      value: `${part.teile} Schnittteile · ${part.naehte} Nähte · ${
        part.im_koerper
          ? `${part.im_koerper} Punkte im Körper`
          : "nichts im Körper"
      }`,
    })),
    {
      id: "body",
      label: "Körper",
      value:
        result.koerper === "angepasst"
          ? "Durchschnittskörper, an die Maße angenähert"
          : "Durchschnittskörper",
    },
    { id: "device", label: "Gerechnet auf", value: result.geraet },
    {
      id: "time",
      label: "Rechenzeit",
      value: `${Math.round(result.sekunden / 60)} min`,
    },
    {
      id: "location",
      label: "Gespeichert in",
      value: (
        <span className="block text-right break-all whitespace-normal">
          {result.ablage ?? folder}
        </span>
      ),
    },
  ]
  return (
    <>
      <Turntable
        frames={result.drehung}
        onOpen={() => setView("drehung")}
        label={label}
      />
      {view ? (
        <GenerationDetailModal
          open
          onOpenChange={(open) => {
            if (!open) setView(null)
          }}
          generation={{
            src: clip ?? (view === "nah" ? result.detail : result.bild),
            mediaType: clip ? "video" : "image",
            poster: result.bild,
            aspectRatio: 4 / 5,
            model: "GarmentCode · Blender EEVEE",
            purpose: "3D-Kleidung",
            createdAt: idTime(result.id),
          }}
          rows={rows}
          stageActions={actions}
        />
      ) : null}
    </>
  )
}

/** "2026-11-08_03-35-42" → its time in ms (the folder name is when the job started). */
function idTime(id: string) {
  const m = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)/.exec(id)
  return m
    ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime()
    : undefined
}

function Garment3dInfo({ result }: { result: Garment3dResult }) {
  const [busy, setBusy] = useState<"blender" | "zeigen" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const link =
    "flex items-center justify-center gap-1.5 rounded-lg border border-white/10 px-2 py-1 text-q-caption-sm-medium text-foreground hover:bg-white/[0.06] disabled:opacity-50"
  const number = (value?: number, digits = 1) =>
    value === undefined || value === null
      ? "–"
      : value.toLocaleString("de-DE", { maximumFractionDigits: digits })
  const act = async (aktion: "blender" | "zeigen") => {
    setBusy(aktion)
    setError(null)
    try {
      await garment3dAction(result.id, aktion)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="flex flex-col gap-1.5">
      <span
        className="flex items-center gap-1.5 text-q-caption-sm-medium text-primary"
        title="GarmentCode hat genau diese Schnittteile entlang ihrer Nähte zusammengenäht und auf den Körper fallen lassen – keine nur geometrische 3D-Ansicht."
      >
        <Check className="size-3.5 shrink-0" strokeWidth={3} />
        Echte Stoffsimulation
      </span>
      {result.teile.map((part) => (
        <span
          key={part.name}
          className="text-q-caption-sm-regular text-q-text-secondary"
          title={
            `${part.teile} Schnittteile, ${part.punkte} Punkte, ${part.dreiecke} Dreiecke` +
            (part.bilder ? ` · ${part.bilder} Simulationsbilder` : "") +
            ` · Abstand zum Körper mindestens ${number(part.abstand_min_cm, 2)} cm` +
            ` · Dehnung: 95 % der Kanten unter ${number(part.dehnung_95)} %` +
            ` · Stofffläche ${number(part.schnitt_m2, 2)} → ${number(part.drapiert_m2, 2)} m²`
          }
        >
          <span className="text-foreground">{part.name}</span>: {part.naehte}{" "}
          Nähte ·{" "}
          {part.im_koerper
            ? `${part.im_koerper} Punkte im Körper`
            : "nichts im Körper"}{" "}
          · Dehnung ⌀ {number(part.dehnung_median)} %
          {part.ueber?.length
            ? ` · über „${part.ueber.join(" und ")}“ simuliert`
            : ""}
          {part.hinweise.length ? ` · ${part.hinweise.join(", ")}` : ""}
        </span>
      ))}
      {result.fehlgeschlagen.map((part) => (
        <span
          key={part.name}
          className="text-q-caption-sm-regular text-q-state-error-fg"
        >
          {part.name}: {part.fehler}
        </span>
      ))}
      <span className="text-q-caption-sm-regular text-q-text-tertiary">
        {result.koerper === "angepasst"
          ? "Durchschnittskörper, an die Maße angenähert"
          : "Durchschnittskörper"}{" "}
        · Stoffwerte: GarmentCode-Standard
      </span>
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          title="3D-Modell mit Körper und Stoffmuster – für Webseiten und 3D-Programme"
          onClick={() => void downloadMedia(result.glb, "3D-Kleidung.glb")}
          className={link}
        >
          <Download className="size-3.5 shrink-0" />
          GLB
        </button>
        <button
          type="button"
          title="Die Blender-Szene: Stoffmaterial, Licht und Kamera"
          onClick={() => void downloadMedia(result.blend, "3D-Kleidung.blend")}
          className={link}
        >
          <Download className="size-3.5 shrink-0" />
          Blender
        </button>
        <a
          href={result.detail}
          target="_blank"
          rel="noreferrer"
          title="Stoff und Faltenwurf aus der Nähe"
          className={link}
        >
          <ExternalLink className="size-3.5 shrink-0" />
          Nahaufnahme
        </a>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void act("zeigen")}
          title="Den Ordner mit allen Dateien öffnen (auch OBJ und Prüfbericht)"
          className={link}
        >
          <FolderOpen className="size-3.5 shrink-0" />
          Ordner
        </button>
      </div>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void act("blender")}
        title="Im offenen Blender dazuladen – sonst Blender mit der ganzen Szene starten"
        className={link}
      >
        {busy === "blender" ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Rotate3d className="size-3.5 shrink-0" />
        )}
        In Blender öffnen
      </button>
      {error ? (
        <span
          role="alert"
          className="text-q-caption-sm-regular text-q-state-error-fg"
        >
          {error}
        </span>
      ) : null}
      {result.ablage ? (
        <span className="text-q-caption-sm-regular text-q-text-tertiary">
          Auch im ZIP unter {result.ablage.replace(/\/[^/]+$/, "")}
        </span>
      ) : null}
    </div>
  )
}

/** Blocks with a text field: its name for screen readers and its example. */
const PROMPT_FIELD: Partial<
  Record<BlockKind, [label: string, example: string]>
> = {
  szene: ["Neuer Hintergrund", "Neuer Hintergrund, z. B. Großstadt bei Nacht"],
  video: [
    "Was im Video passiert",
    "Was passiert im Clip, z. B. sie dreht sich und lacht",
  ],
  sammelordner: [
    "Was die Bilder zeigen",
    "Kurz beschreiben, z. B. „kurzer platinblonder Bob“ oder „schwarzer Nadelstreifenanzug“",
  ],
  fotoset: [
    "Zusätzlich",
    "Zusätzlich, z. B. „freundlicher Blick, die Hände sichtbar“",
  ],
  szenen: [
    "Für alle Bilder",
    "Für alle Bilder, z. B. „Herbst, goldenes Abendlicht“",
  ],
  veredeln: [
    "Für alle Bilder",
    "Für alle Bilder, z. B. „weiches Tageslicht, auf dem Tisch eine Vase mit Tulpen“",
  ],
}

/** The prompt fields of a block with an (i) – what its red "Prompt-Hilfe noch nicht geprüft" is about. */
function promptHilfenOf(block: FlowBlock): PromptHilfeKey[] {
  if (block.kind === "lichtstufen") return ["lichtstufen"]
  if (block.kind === "studioreihe") return ["vergleich"]
  if (block.kind === "shots") return ["shots"]
  if (block.kind === "szenen") return ["szenen-liste", "szenen"]
  if (block.kind === "video" || block.kind === "fotoset") return [block.kind]
  if (block.kind === "kibild") return [KI_BILD_ARTEN[kiBildArt(block)].hilfe]
  return []
}

const NAEHE_HINT: Record<Naehe, string> = {
  "sehr nah":
    "Behält noch mehr von der 3D-Ausgabe – wirkt dafür etwas weniger wie ein Foto.",
  nah: "Pose, Blickwinkel und Bildausschnitt bleiben, die KI macht ein Foto daraus (empfohlen).",
  locker:
    "Die KI malt freier – eine Rückansicht kann sich dabei schon nach vorne drehen.",
  frei: "Nur noch die Vorlagen zählen – der Blickwinkel kann deutlich abweichen.",
}

/** Krea 2's prompt for every view (German like the user's words – the bridge translates it). */
const KREA_BASE = VORLAGE_GENAU_PROMPT

/** Lichtstufen: each stage's light as words for the AI – it must keep it, not light anew. The words
    follow Blender's set-up (lichtstufe() in blender/modell_aufnahmen.py): key about 45° from the side
    and above, fill from the other side at about 3 : 1, a strip light behind on the shadow side, a
    spot on the dark grey wall. */
const STUFEN_TEXT = [
  "Das Licht genau wie in der Vorlage: nur ein einziges Führungslicht von vorne seitlich oben, etwa 45 Grad, die andere Gesichtshälfte liegt in tiefem Schatten, kein Aufheller, dunkler Hintergrund.",
  "Das Licht genau wie in der Vorlage: ein Führungslicht von vorne seitlich oben und ein großes, weiches Aufhelllicht von der anderen Seite, das die Schatten auf etwa ein Drittel der Helligkeit aufhellt, dunkelgrauer Hintergrund.",
  "Das Licht genau wie in der Vorlage: Führungslicht und Aufhelllicht, dazu ein schmales Streiflicht schräg von hinten oben, das eine helle Kante an Haaren, Wange und Schulter zeichnet, dunkelgrauer Hintergrund.",
  "Das Licht genau wie in der Vorlage: Führungslicht, Aufhelllicht und Streiflicht, dazu ein Hintergrundlicht, das auf der grauen Wand hinter Kopf und Schultern einen hellen Schein macht.",
]

/** The light as words for Krea 2 (FLUX gets the bridge's VEREDELN_LICHT); "wie 3D": keep it. */
const LICHT_TEXT: Record<Licht, string> = {
  "wie 3D": "Das Licht genau wie in der Vorlage.",
  Führungslicht:
    "Licht: ein weiches Hauptlicht von vorne seitlich, tiefe natürliche Schatten auf der anderen Seite.",
  Studio:
    "Studiolicht: ein weiches Hauptlicht von vorne seitlich und ein Aufheller von der Seite, der die Schatten sanft aufhellt.",
  "Studio + Reflex":
    "Studiolicht: weiches Hauptlicht von vorne seitlich, Aufheller von der Seite, ein Reflexlicht von hinten, das Haare, Schultern und Kanten umrandet, und ein eigenes Licht auf dem Hintergrund.",
  Tageslicht:
    "Licht: weiches natürliches Tageslicht von einem großen Fenster an der Seite, sanfte Schatten.",
  Kamerablitz:
    "Licht: direkter Kamerablitz von vorne, hartes Licht, klare Schatten direkt hinter der Person.",
}

const WEG_LABEL: Record<Weg, string> = {
  flux: "FLUX + Vorlagen",
  krea: "Krea 2 + Stärke",
}
const WEG_HINT: Record<Weg, string> = {
  flux: "FLUX.2 Klein bekommt die Bilder der Sammelordner als Vorlagen – Model, Kleidung und Raum bleiben gleich.",
  krea: "Wie beim Professor: jede 3D-Ansicht mit derselben niedrigen Stärke durch Krea 2 – das Rendering bleibt, wird nur fotografischer. Krea nimmt keine Vorlagenbilder, nur der Text der Sammelordner zählt.",
}

/** Fotoserie: FLUX.2 Klein with references or Krea 2 at a fixed strength – and that strength. */
function WegRow({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const weg = block.weg ?? "flux"
  const staerke = block.staerke ?? 0.3
  const pill = (active: boolean) =>
    cn(
      "flex-1 rounded-md px-1 py-1 text-[11px] leading-none whitespace-nowrap transition-colors disabled:opacity-50",
      active
        ? "bg-primary font-semibold text-black"
        : "text-q-text-secondary hover:text-foreground"
    )
  return (
    <div className="flex flex-col gap-1">
      <span className="text-q-caption-sm-regular text-q-text-secondary">
        Bild-KI
      </span>
      <div
        role="group"
        aria-label="Bild-KI der Fotoserie"
        className="flex rounded-lg border border-white/10 bg-black/20 p-0.5"
      >
        {WEGE.map((choice) => (
          <button
            key={choice}
            type="button"
            disabled={disabled}
            aria-pressed={weg === choice}
            title={WEG_HINT[choice]}
            onClick={() => onPatch({ weg: choice })}
            className={pill(weg === choice)}
          >
            {WEG_LABEL[choice]}
          </button>
        ))}
      </div>
      {weg === "krea" ? (
        <>
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            Stärke (wie viel neu gemalt wird)
          </span>
          <div
            role="group"
            aria-label="Stärke der Fotoserie"
            className="flex rounded-lg border border-white/10 bg-black/20 p-0.5"
          >
            {STAERKEN.map((value) => (
              <button
                key={value}
                type="button"
                disabled={disabled}
                aria-pressed={staerke === value}
                title={
                  value <= 0.3
                    ? "Niedrig: das Rendering bleibt fast 1:1, nur fotorealistischer (Startwert des Professors: 0,3)"
                    : value >= 0.6
                      ? "Hoch: lebendiger, aber Gesicht und Kleidung können sich verändern"
                      : "Mittel: etwas freier gemalt"
                }
                onClick={() => onPatch({ staerke: value })}
                className={pill(staerke === value)}
              >
                {value.toLocaleString("de-DE")}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}

const LICHT_HINT: Record<Licht, string> = {
  "wie 3D": "Kein eigenes Licht – die KI nimmt das Licht der 3D-Ansicht.",
  Führungslicht:
    "Ein weiches Hauptlicht von vorne seitlich, tiefe Schatten auf der anderen Seite.",
  Studio:
    "Hauptlicht plus Aufheller von der Seite – die Schatten werden weicher.",
  "Studio + Reflex":
    "Hauptlicht, Aufheller, ein Reflex von hinten auf Haaren und Mantelkanten und Licht auf dem Hintergrund.",
  Tageslicht: "Weiches Tageslicht von einem großen Fenster an der Seite.",
  Kamerablitz:
    "Direkter Blitz von vorne: hartes Licht, klare Schatten direkt hinter der Person.",
}

/** Fotoserie: the light set for every picture – the professor's light series. */
function LichtRow({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const chosen = block.licht ?? "wie 3D"
  return (
    <div className="flex flex-col gap-1">
      <span className="text-q-caption-sm-regular text-q-text-secondary">
        Licht
      </span>
      <div
        role="group"
        aria-label="Licht der Fotoserie"
        className="grid grid-cols-2 gap-0.5 rounded-lg border border-white/10 bg-black/20 p-0.5"
      >
        {LICHT.map((light) => (
          <button
            key={light}
            type="button"
            disabled={disabled}
            aria-pressed={chosen === light}
            title={LICHT_HINT[light]}
            onClick={() => onPatch({ licht: light })}
            className={cn(
              "rounded-md px-1 py-1 text-[11px] leading-none whitespace-nowrap transition-colors disabled:opacity-50",
              chosen === light
                ? "bg-primary font-semibold text-black"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {light}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Fotoserie: how close the photos stay to the 3D views, and a new variant of the whole series. */
function NaeheRow({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const chosen = block.naehe ?? "nah"
  return (
    <div className="flex flex-col gap-1">
      <span className="text-q-caption-sm-regular text-q-text-secondary">
        Nähe zur 3D-Ansicht
      </span>
      <div className="flex items-center gap-1">
        <div
          role="group"
          aria-label="Nähe zur 3D-Ansicht"
          className="flex flex-1 rounded-lg border border-white/10 bg-black/20 p-0.5"
        >
          {NAEHE.map((level) => (
            <button
              key={level}
              type="button"
              disabled={disabled}
              aria-pressed={chosen === level}
              title={NAEHE_HINT[level]}
              onClick={() => onPatch({ naehe: level })}
              className={cn(
                "flex-1 rounded-md px-1 py-1 text-[11px] leading-none whitespace-nowrap transition-colors disabled:opacity-50",
                chosen === level
                  ? "bg-primary font-semibold text-black"
                  : "text-q-text-secondary hover:text-foreground"
              )}
            >
              {level}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={disabled || block.seed === undefined}
          onClick={() =>
            onPatch({ seed: undefined, status: "idle", result: undefined })
          }
          title="Andere Variante: beim nächsten Start ein neuer Zufallswert für die ganze Serie"
          aria-label="Andere Variante der Fotoserie"
          className="flex size-7 shrink-0 items-center justify-center rounded-lg text-q-text-secondary hover:bg-white/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
        >
          <RotateCcw className="size-3.5" />
        </button>
      </div>
    </div>
  )
}

/** A Sammelordner's own name, e.g. "Ananas": the pencil or a double click makes it editable –
    Enter or a click elsewhere keeps it, Esc leaves it as it was, empty goes back to the title. */
/** A block's name in the middle of its whole header (the icon left and the buttons on hover right
    float on their own side). */
const TITLE_CENTER =
  "pointer-events-none absolute inset-x-10 truncate text-center text-q-body-sm-medium text-foreground [&:is(span)]:pointer-events-auto"
/** the name on the left – the middle of the header holds a switch (the picture menu, Runde 3) */
const TITLE_LINKS =
  // in the row (not absolute, Hendrik 26.11.2026): it starts right of the status icon, never under it
  "pointer-events-auto min-w-0 max-w-[calc(50%-185px)] truncate text-left text-q-body-sm-medium text-foreground"

function BlockName({
  name,
  title,
  disabled,
  links,
  onRename,
}: {
  name?: string
  title: string
  disabled: boolean
  /** the name on the left (the middle holds a switch) */
  links?: boolean
  onRename: (name: string | undefined) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancelled = useRef(false)
  const edit = () => {
    if (disabled) return
    cancelled.current = false
    setDraft(name ?? "")
  }
  if (draft !== null)
    return (
      <input
        autoFocus
        value={draft}
        maxLength={40}
        placeholder={title}
        aria-label="Name der Sammlung"
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.target.select()}
        onKeyDown={(event) => {
          if (event.key === "Escape") cancelled.current = true
          if (event.key === "Enter" || event.key === "Escape")
            event.currentTarget.blur()
        }}
        onBlur={() => {
          const kept = draft.trim()
          if (!cancelled.current && kept !== (name ?? ""))
            onRename(kept || undefined)
          setDraft(null)
        }}
        className="h-7 min-w-0 flex-1 rounded-md border border-primary/60 bg-black/30 px-1.5 text-q-body-sm-medium text-foreground outline-none"
      />
    )
  return (
    <>
      <span
        title={
          name
            ? `${title}: ${name} – Doppelklick zum Umbenennen`
            : "Doppelklick zum Umbenennen"
        }
        onDoubleClick={edit}
        className={links ? TITLE_LINKS : TITLE_CENTER}
      >
        {name ?? title}
      </span>
      {/* no pencil any more (Hendrik 26.11.2026) – a double click on the name renames */}
      <span className="flex-1" />
    </>
  )
}

/** A photo series: every photo small, a click opens it large. */
const QUELLE_LABEL: Record<Quelle, string> = {
  beschreiben: "Beschreiben",
  // Hendrik 22.11.2026: „Custom Bilder“ → „Eigene Bilder“
  fotos: "Eigene Bilder",
}
const QUELLE_HINT: Record<Quelle, string> = {
  beschreiben: "Du beschreibst es, Krea 2 macht das Bild daraus",
  fotos: "Eigene Bilder hineinziehen oder aus der Bibliothek holen",
}

/** A Sammelordner's toggle: its picture made from words, or own photos – a green thumb slides over. */
function SourceSwitch({
  value,
  disabled,
  beschreibenHinweis,
  gross,
  onChange,
}: {
  value: Quelle
  disabled: boolean
  /** what „Beschreiben“ does here, when not Krea 2 (the picture menu of the AI Studio) */
  beschreibenHinweis?: string
  /** in the middle of a wide header (the picture menu): bigger words */
  gross?: boolean
  onChange: (quelle: Quelle) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Woher das Bild kommt"
      className="relative grid grid-cols-2 rounded-lg border border-white/10 bg-black/30 p-0.5"
    >
      <span
        aria-hidden
        className="absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-primary shadow-md transition-transform duration-300 ease-out motion-reduce:transition-none"
        style={{ transform: `translateX(${QUELLEN.indexOf(value) * 100}%)` }}
      />
      {QUELLEN.map((quelle) => (
        <button
          key={quelle}
          type="button"
          role="radio"
          aria-checked={value === quelle}
          disabled={disabled}
          title={
            quelle === "beschreiben" && beschreibenHinweis
              ? beschreibenHinweis
              : QUELLE_HINT[quelle]
          }
          onClick={() => onChange(quelle)}
          className={cn(
            "relative rounded-md px-1 leading-none font-semibold whitespace-nowrap transition-colors duration-300 disabled:opacity-50",
            gross ? "py-[7px] text-[12.5px] font-bold" : "py-1.5 text-[11px]",
            value === quelle
              ? "text-black"
              : "text-q-text-secondary hover:text-foreground"
          )}
        >
          {QUELLE_LABEL[quelle]}
        </button>
      ))}
    </div>
  )
}

/** What the fields of a Sammelordner "Beschreiben" say, by what it shows. */
const DESCRIBE_WORDS: Record<
  DescribeRole,
  { label: string; example: string; empty: string; short: string }
> = {
  raum: {
    label: "Beschreibung des Raums",
    example:
      "z. B. „heller Loft mit Betonboden, großen Fenstern und einem braunen Ledersessel“",
    empty: "Beschreibe detailliert den Raum",
    short: "Beschreibe den Raum",
  },
  kleidung: {
    label: "Beschreibung der Kleidung",
    example: "z. B. „knielanger Trenchcoat in Sand mit Gürtel“",
    empty: "Beschreibe detailliert die Kleidung",
    short: "Beschreibe die Kleidung",
  },
  person: {
    label: "Beschreibung des Models",
    example: "z. B. „Frau Ende zwanzig, kurzer platinblonder Bob, schlank“",
    empty: "Beschreibe detailliert deine Person",
    short: "Beschreibe deine Person",
  },
  frei: {
    label: "Beschreibung des Bilds",
    example: "z. B. „ein Mann im grauen Anzug vor einer Backsteinwand“",
    empty: "Beschreibe detailliert das Bild",
    short: "Beschreibe das Bild",
  },
}

const FORMAT_LABEL: Record<Format, string> = {
  "3D": "wie 3D",
  "16:9": "16:9 quer",
  "4:3": "4:3 quer",
  "1:1": "1:1",
  "3:4": "3:4 hoch",
  "9:16": "9:16 hoch",
}
const AUFLOESUNG_LABEL: Record<Aufloesung, string> = {
  "1 MP": "1 MP",
  "2 MP": "2 MP (schärfer)",
}

/** A Sammelordner "Beschreiben": the picture (or where it will appear – nothing to drop here), the
    words, how close the picture stays to them, its shape and size, and the button that makes it. */
function DescribeInput({
  block,
  role,
  disabled,
  onPatch,
  onPaint,
  vorlagen,
}: {
  block: FlowBlock
  role: DescribeRole
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
  onPaint: () => void
  /** reference pictures that go with the words (Figur of the Charakter-Sheet) – above the words */
  vorlagen?: ReactNode
}) {
  // FSK 18: a flow with a figure without clothes – its results are covered
  const fsk18Zu = useFsk18Zu()
  const picture = block.result?.bild
  const said = block.result?.beschreibung
  const words = DESCRIBE_WORDS[role]
  const prompt = block.prompt?.trim() ?? ""
  const closeness = closenessOf(block.textnaehe ?? 0.5)
  const stale = !!picture && !!prompt && said?.aus !== describedFrom(block)
  return (
    <div className="flex flex-col gap-2">
      {block.status === "running" ? (
        <div className="flex h-28 flex-col items-center justify-center gap-2 rounded-lg bg-primary/5 px-2 text-center">
          <Loader2 className="size-5 animate-spin text-primary" />
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            {block.progress ?? "läuft …"}
          </span>
        </div>
      ) : picture ? (
        <div className="group/pic relative">
          <a
            href={picture}
            target="_blank"
            rel="noreferrer"
            title="Groß ansehen"
            onClick={fsk18Zu ? (e) => e.preventDefault() : undefined}
          >
            <Fsk18Ergebnis>
              {/* eslint-disable-next-line @next/next/no-img-element -- local results bypass the image proxy */}
              <img
                src={picture}
                alt={words.label}
                className="block h-auto w-full rounded-lg"
              />
            </Fsk18Ergebnis>
          </a>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onPatch({ result: undefined, status: "idle", error: undefined })
            }
            title="Bild löschen"
            aria-label="Bild löschen"
            className="absolute right-2 bottom-2 flex size-8 items-center justify-center rounded-full bg-black/40 text-white opacity-0 backdrop-blur-md transition-opacity group-hover/pic:opacity-100 hover:bg-black/60 focus-visible:opacity-100"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      ) : (
        <div className="@container flex h-28 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-3 text-center">
          <Search className="size-5 text-q-text-tertiary" />
          {/* one line: the long wording when the block is wide enough for it, else the short one */}
          <span className="text-sm font-bold whitespace-nowrap text-foreground/70">
            <span className="@[15rem]:hidden">{words.short}</span>
            <span className="hidden @[15rem]:inline">{words.empty}</span>
          </span>
        </div>
      )}
      {block.status === "running" ? null : picture && said?.hinweis ? (
        <span className="text-q-caption-sm-regular text-amber-300/80">
          {said.hinweis}
        </span>
      ) : picture && said && said.text !== prompt ? (
        // what Gemma made of the words – the picture was painted from this
        <p
          title={said.text}
          className="line-clamp-3 text-q-caption-sm-regular text-q-text-tertiary"
        >
          <Sparkles className="mr-1 inline size-3 align-[-2px] text-primary/70" />
          Gemma: {said.text}
        </p>
      ) : null}
      {stale && block.status !== "running" ? (
        <span className="text-q-caption-sm-regular text-amber-300/80">
          Beschreibung geändert – beim nächsten Start wird das Bild neu gemacht.
        </span>
      ) : null}
      {vorlagen}
      <PromptFeld
        value={block.prompt}
        onChange={(text) => onPatch({ prompt: text ?? "" })}
        hilfe={`beschreiben-${role}`}
        label={words.label}
        placeholder={words.example}
        standardLeer={false}
        disabled={disabled}
      />
      <div className="flex flex-col" title={closeness.hint}>
        <span className="flex items-baseline justify-between text-q-caption-sm-regular">
          <span className="text-q-text-secondary">Nähe zum Text</span>
          <span className="font-semibold text-primary">{closeness.name}</span>
        </span>
        {/* a tall control: a click near the line moves the knob there too */}
        <Slider
          aria-label="Nähe zum Text"
          min={0}
          max={1}
          step={0.01}
          disabled={disabled}
          value={[block.textnaehe ?? 0.5]}
          onValueChange={(value) =>
            onPatch({ textnaehe: Array.isArray(value) ? value[0] : value })
          }
          className="cursor-pointer [&>div]:py-2.5"
        />
        <span className="flex justify-between text-[10px] leading-none text-q-text-tertiary">
          <span>frei</span>
          <span>wörtlich</span>
        </span>
      </div>
      {block.kind === "chfigur" ? null : (
        <ShapeSelects block={block} disabled={disabled} onPatch={onPatch} />
      )}
      <button
        type="button"
        disabled={disabled || !prompt}
        onClick={onPaint}
        title={`Gemma verbessert die Beschreibung, ${block.kind === "chfigur" ? "FLUX 3 Klein" : "Krea 2"} malt das Bild – lokal, etwa eine Minute`}
        className="flex h-8 items-center justify-center gap-1.5 rounded-lg bg-primary text-sm font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
      >
        {picture ? (
          <RefreshCw className="size-3.5" />
        ) : (
          <Sparkles className="size-3.5" />
        )}
        {picture ? "Neu erzeugen" : "Bild erzeugen"}
      </button>
    </div>
  )
}

/** Format and size of a picture made from words (a described Sammelordner, the scenes): "wie 3D" only
    where there are 3D views to take the shape from. */
function ShapeSelects({
  block,
  disabled,
  onPatch,
  like3d = true,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
  like3d?: boolean
}) {
  const select =
    "w-full cursor-pointer appearance-none rounded-md border border-white/10 bg-black/30 py-1 pr-5 pl-1.5 text-[11px] text-foreground outline-none focus:border-primary/60 disabled:cursor-default disabled:opacity-50 [&>option]:bg-neutral-900"
  return (
    <div className="flex gap-1.5">
      <label className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-q-caption-sm-regular text-q-text-secondary">
          Format
        </span>
        <span className="relative">
          <select
            value={block.format ?? (like3d ? "3D" : "3:4")}
            disabled={disabled}
            onChange={(event) =>
              onPatch({ format: event.target.value as Format })
            }
            title="„wie 3D“: dasselbe Seitenverhältnis wie die 3D-Ansichten – nichts wird abgeschnitten, keine schwarzen Balken"
            className={select}
          >
            {FORMATE.filter((format) => like3d || format !== "3D").map(
              (format) => (
                <option key={format} value={format}>
                  {FORMAT_LABEL[format]}
                </option>
              )
            )}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-1.5 size-3 -translate-y-1/2 text-q-text-tertiary" />
        </span>
      </label>
      <label className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-q-caption-sm-regular text-q-text-secondary">
          Größe
        </span>
        <span className="relative">
          <select
            value={block.aufloesung ?? "1 MP"}
            disabled={disabled}
            onChange={(event) =>
              onPatch({ aufloesung: event.target.value as Aufloesung })
            }
            title="1 Megapixel reicht als Vorlage; 2 Megapixel ist schärfer, rechnet aber länger"
            className={select}
          >
            {AUFLOESUNGEN.map((size) => (
              <option key={size} value={size}>
                {AUFLOESUNG_LABEL[size]}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-1.5 size-3 -translate-y-1/2 text-q-text-tertiary" />
        </span>
      </label>
    </div>
  )
}

function SeriesGrid({ images, label }: { images: string[]; label: string }) {
  // FSK 18: a flow with a figure without clothes – its results are covered
  const fsk18Zu = useFsk18Zu()
  return (
    <div className="grid grid-cols-3 gap-1">
      {images.map((url, i) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noreferrer"
          title={`Ansicht ${i + 1} groß ansehen`}
          onClick={fsk18Zu ? (e) => e.preventDefault() : undefined}
        >
          <Fsk18Ergebnis klein>
            {/* eslint-disable-next-line @next/next/no-img-element -- local results bypass the image proxy */}
            <img
              src={url}
              alt={`${label}: Ansicht ${i + 1}`}
              className="block aspect-[3/4] w-full rounded-md bg-black/30 object-cover"
            />
          </Fsk18Ergebnis>
        </a>
      ))}
    </div>
  )
}

/** The symbol turning in the empty drop of a block with several pictures – what goes in there:
    the dress form for 3D views, a figure for the model, a T-shirt for clothes, a room's corner for
    the room, a stack of photos for any other Sammelordner. Line drawings like lucide's (24 × 24). */
type DropKind = "puppe" | "model" | "shirt" | "ecke" | "fotos" | "strich"

const DROP_SYMBOL: Record<DropKind, ReactNode> = {
  puppe: (
    <>
      <path d="M11 2.5h2v1.8h-2z" />
      <path d="M8.2 5.2c1.2-.6 2.4-.9 3.8-.9s2.6.3 3.8.9c.4 1.8 0 3.3-.8 4.6.9 1.4 1.3 3 1.1 4.8H7.9c-.2-1.8.2-3.4 1.1-4.8-.8-1.3-1.2-2.8-.8-4.6z" />
      <path d="M12 14.6v5.2M8.5 20.6h7" />
    </>
  ),
  // a stick figure with arms and legs, for blocks that make something (3D garment)
  strich: (
    <>
      <circle cx="12" cy="4.5" r="2.3" />
      <path d="M12 6.8v8M12 9.2 7.2 12.5M12 9.2l4.8 3.3M12 14.8 8.2 21M12 14.8l3.8 6.2" />
    </>
  ),
  model: (
    <>
      <circle cx="12" cy="4.2" r="2.2" />
      <path d="M12 7.6c-1.9 0-3.1.9-3.4 2.7L8 14.6h2.2l.6 6.6h2.4l.6-6.6H16l-.6-4.3C15.1 8.5 13.9 7.6 12 7.6z" />
    </>
  ),
  shirt: (
    <path d="M8.5 3.5 4 5.8 2.7 10l3.1 1.2.9-1.6v10.9h10.6V9.6l.9 1.6 3.1-1.2L20 5.8l-4.5-2.3a3.5 3.5 0 0 1-7 0z" />
  ),
  ecke: (
    <>
      <path d="M12 3v11M12 3 3 7v11l9-4M12 3l9 4v11l-9-4" />
      <path d="M15 8.4l3.6 1.5v3.4L15 11.8z" />
    </>
  ),
  fotos: (
    <>
      <path d="M6.5 5.5h12a2 2 0 0 1 2 2v9" />
      <rect x="3" y="8.5" width="14" height="11" rx="1.5" />
      <path d="M3.5 17l4-3.8 3.2 2.8 2.3-2 3.5 3.3" />
      <circle cx="12.8" cy="11.6" r="1.1" />
    </>
  ),
}

/** Quiet symbols (no turning) for blocks that make something: they stand over the hint while the
    block has not run – a fabric swatch, a pattern sheet, a hanger. Line drawings (24 × 24). */
const HINT_SYMBOL: Partial<Record<BlockKind, ReactNode>> = {
  // a small weave of warp and weft threads, fraying out at the right and bottom edge
  steckbrief: (
    <>
      <path d="M4 4.5h12.5M4 8.5h12.5M4 12.5h12.5M4 16.5h12.5" />
      <path d="M4.5 4v12.5M8.5 4v12.5M12.5 4v12.5M16.5 4v12.5" />
      <path d="M16.5 8.5c1.6 0 2.6.4 3.6 1.3M16.5 12.5h3.4c.6 0 1 .4 1.2 1M16.5 4.5h2.6" />
      <path d="M8.5 16.5c0 1.5.4 2.6 1.2 3.5M12.5 16.5v3.2c0 .6.4 1 1 1.3M4.5 16.5v2.6" />
    </>
  ),
  schnittmuster: (
    <>
      <path d="M6.5 3h7l4 4.6V21h-11z" />
      <path d="M13.5 3v4.6h4" />
      <path d="M9.5 12h5M9.5 15h5M9.5 18h3" strokeDasharray="1.6 1.6" />
    </>
  ),
}

/** A Sammelordner's symbol by what it feeds (or what its name says). */
const DROP_BY_ROLE: Record<DescribeRole, DropKind> = {
  person: "model",
  kleidung: "shirt",
  raum: "ecke",
  frei: "fotos",
}

/** Turns round its own axis like on a turntable – quicker and green while a file is dragged. */
function DropSymbol({ kind, glowing }: { kind: DropKind; glowing: boolean }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 flex items-center justify-center [perspective:260px]"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={cn(
          "size-[5.5rem] transition-colors duration-200 motion-reduce:animate-none",
          glowing
            ? "animate-[fw-spin-y_1.4s_linear_infinite] text-primary"
            : "animate-[fw-spin-y_5s_linear_infinite] text-white/40"
        )}
      >
        {DROP_SYMBOL[kind]}
      </svg>
    </span>
  )
}

/** Tiles side by side in a block holding several pictures (pictures, the "+", grey free places). */
const COLUMNS = 4

/** An input block that holds several pictures (3D views, a Sammelordner): small tiles, each with
    its own ×, a tile to add more and grey ones for the room left – several files can be dropped
    at once, several pictures picked in the library at once. */
function ManyImagesInput({
  images,
  max,
  symbol,
  marken,
  library,
  upload,
  disabled,
  onChange,
}: {
  images: string[]
  max: number
  /** what turns in the empty drop */
  symbol: DropKind
  /** KI-Gegenstand on „Eigene Bilder“: every picture green with its number (@1, @2 …), as in the Shots */
  marken?: boolean
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  disabled: boolean
  onChange: (images: string[]) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // the newest list – two uploads in a row each add to what the other one added
  const latest = useRef(images)
  useEffect(() => {
    latest.current = images
  }, [images])
  const add = (urls: string[]) => {
    const fresh = urls.filter((url) => url && !latest.current.includes(url))
    if (!fresh.length) return
    latest.current = [...latest.current, ...fresh].slice(0, max)
    onChange(latest.current)
  }
  // a note that is no error: more pictures were dropped than there is room for, or files that are
  // no pictures were left out – it stays until something is dragged again or a picture is removed
  const [note, setNote] = useState<string | null>(null)
  // was it a folder? (known only while the drop event is going on)
  const fromFolder = useRef(false)
  const take = async (files: File[]) => {
    const pictures = files.filter((f) => f.type.startsWith("image/"))
    const others = files.length - pictures.length
    const room = Math.max(0, max - latest.current.length)
    const parts: string[] = []
    if (pictures.length > room)
      parts.push(
        room
          ? `${pictures.length} Bilder ${fromFolder.current ? "im Ordner" : "gezogen"} – die ersten ${room}${fromFolder.current ? " (nach Name)" : ""} übernommen, ${pictures.length - room} ausgelassen`
          : `Alle Plätze belegt – ${pictures.length} ${pictures.length === 1 ? "Bild" : "Bilder"} ausgelassen`
      )
    if (others)
      parts.push(
        `${others} ${others === 1 ? "andere Datei" : "andere Dateien"} übersprungen`
      )
    setNote(parts.length ? parts.join(" · ") : null)
    if (!pictures.length) return
    setBusy(true)
    setError(null)
    try {
      for (const file of pictures.slice(0, room))
        add([(await upload(file)).src])
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }
  const { over, armed, handlers } = useDropTarget(
    (files) => void take(files),
    (urls) => add(urls)
  )
  const free = max - images.length
  // while something is dragged over: what still fits, small at the bottom left of the place
  const roomHint =
    free <= 0
      ? "alle Plätze belegt"
      : images.length
        ? `noch ${free} frei`
        : `höchstens ${max} ${max === 1 ? "Bild" : "Bilder"}`
  // the place for the next picture is framed (green now and then), grey ones beside it say there
  // is room for more: empty, a row of four under the large field; with pictures, the rest of the
  // row the "+" is in. While a file or picture is dragged, all of them glow green – it can go anywhere.
  const greys = Math.max(
    0,
    Math.min(
      free - 1,
      images.length
        ? (COLUMNS - ((images.length + 1) % COLUMNS)) % COLUMNS
        : COLUMNS
    )
  )
  const glowing = over || armed
  const [picking, setPicking] = useState(false)
  // a place for a few pictures (Figur, Referenzbilder – Hendrik 19.11.2026): the first one large on
  // top, the others share the row under it evenly – three places for four pictures, no gap
  const featured = max >= 2 && max <= 5
  const remove = (url: string, i: number, big: boolean) => (
    // a rounded corner at the top right, big enough to hit at once – not a little round button
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        setNote(null)
        onChange(latest.current.filter((other) => other !== url))
      }}
      aria-label={`Bild ${i + 1} entfernen`}
      title="Bild entfernen"
      className={cn(
        "absolute top-0 right-0 z-10 flex items-center justify-center rounded-bl-lg bg-black/60 text-white backdrop-blur-sm transition-colors hover:bg-red-500/90 focus-visible:bg-red-500/90 focus-visible:outline-none disabled:opacity-40",
        big ? "size-8" : "size-6"
      )}
    >
      <X className={big ? "size-4" : "size-3.5"} strokeWidth={2.5} />
    </button>
  )
  const addTile = (
    <button
      type="button"
      disabled={disabled || busy}
      onClick={() => setPicking(true)}
      aria-label="Bilder hinzufügen"
      title={
        images.length
          ? undefined
          : "Bilder hinzufügen – klicken oder hierher ziehen"
      }
      className={cn(
        "relative flex w-full flex-col items-center justify-center gap-1 rounded-lg text-center transition-[background-color,transform] duration-200",
        images.length
          ? featured
            ? "aspect-[3/4]"
            : "aspect-square"
          : featured
            ? "h-32"
            : "h-24",
        glowing && "scale-[1.03] bg-primary/5"
      )}
    >
      <MarchingBorder active={glowing} radius={8} />
      {images.length ? (
        busy ? (
          <Loader2 className="size-5 animate-spin text-q-text-secondary" />
        ) : (
          <Plus className="size-5 text-q-text-secondary" />
        )
      ) : (
        // empty: what goes here turns behind the "+" – no words needed
        <>
          <DropSymbol kind={symbol} glowing={glowing} />
          <span
            className={cn(
              "absolute right-2 bottom-1.5 flex size-5 items-center justify-center transition-colors duration-200",
              glowing
                ? "text-primary"
                : "animate-[fw-plus-pulse_3.6s_ease-in-out_infinite] motion-reduce:animate-none"
            )}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Plus className="size-5" strokeWidth={2.5} />
            )}
          </span>
        </>
      )}
    </button>
  )
  // only for the eye and the mouse – the "+" is the one place for the keyboard and screen readers
  const greyTile = (i: number) => (
    <button
      key={`frei-${i}`}
      type="button"
      tabIndex={-1}
      aria-hidden
      disabled={disabled || busy}
      onClick={() => setPicking(true)}
      title="Platz für weitere Bilder – klicken oder hierher ziehen"
      className={cn(
        "relative w-full rounded-md transition-[background-color,border-color] duration-200 focus-visible:outline-none",
        featured ? "aspect-[3/4]" : "aspect-square",
        glowing
          ? "bg-primary/5"
          : "border border-dashed border-white/10 hover:border-white/25"
      )}
    >
      {glowing ? <MarchingBorder active radius={6} /> : null}
    </button>
  )
  const greyTiles = Array.from({ length: greys }, (_, i) => greyTile(i))
  // the same green @-number as the starred pictures of a KI-Gegenstand (BildKnoepfe)
  const marke = (i: number) =>
    marken ? (
      <span
        title={`Später in den Shots mit @${i + 1} ansprechbar`}
        className="pointer-events-none absolute bottom-1 left-1 rounded-md bg-emerald-400 px-2 py-1 text-[15px] leading-none font-extrabold text-black shadow-[0_0_8px_rgba(52,211,153,0.6)]"
      >
        @{i + 1}
      </span>
    ) : null
  return (
    <>
      <div
        {...handlers}
        onDrop={(event) => {
          fromFolder.current = Array.from(event.dataTransfer.items).some(
            (item) => item.webkitGetAsEntry?.()?.isDirectory
          )
          handlers.onDrop(event)
        }}
        className="relative flex flex-col gap-1.5"
      >
        {glowing ? (
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-1 left-1 z-30 rounded bg-black/70 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-primary"
          >
            {roomHint}
          </span>
        ) : null}
        {featured ? (
          <>
            {images[0] ? (
              <div
                className={cn(
                  "relative overflow-hidden rounded-lg bg-black/30",
                  marken && "border-2 border-emerald-400"
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- user uploads bypass the image proxy */}
                <img
                  src={images[0]}
                  alt="Bild 1"
                  className="block max-h-80 w-full object-contain"
                />
                {remove(images[0], 0, true)}
                {marke(0)}
              </div>
            ) : (
              addTile
            )}
            <div
              className="grid gap-1.5"
              style={{
                gridTemplateColumns: `repeat(${max - 1}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: max - 1 }, (_, k) => {
                const i = k + 1
                const url = images[i]
                if (url)
                  return (
                    <div
                      key={url}
                      className={cn(
                        "relative aspect-[3/4] overflow-hidden rounded-md bg-black/30",
                        marken && "border-2 border-emerald-400"
                      )}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- user uploads bypass the image proxy */}
                      <img
                        src={url}
                        alt={`Bild ${i + 1}`}
                        className="size-full object-cover object-top"
                      />
                      {remove(url, i, false)}
                      {marke(i)}
                    </div>
                  )
                // the next free place gets the "+", the ones after it stay grey
                return images.length && i === images.length ? (
                  <div key="plus">{addTile}</div>
                ) : (
                  greyTile(i)
                )
              })}
            </div>
          </>
        ) : images.length ? (
          // uncut, only smaller: four side by side across the block's whole width, each picture
          // in its own proportions – a block pulled wider shows them larger
          <div className="grid grid-cols-4 items-start gap-1.5">
            {images.map((url, i) => (
              <div
                key={url}
                className={cn(
                  "group/thumb relative overflow-hidden rounded-md bg-black/30",
                  marken && "border-2 border-emerald-400"
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- user uploads bypass the image proxy */}
                <img
                  src={url}
                  alt={`Bild ${i + 1}`}
                  className="block h-auto w-full"
                />
                {remove(url, i, false)}
                {marke(i)}
              </div>
            ))}
            {free > 0 ? addTile : null}
            {greyTiles}
          </div>
        ) : (
          <>
            {addTile}
            {greys ? (
              <div className="grid grid-cols-4 gap-1.5">{greyTiles}</div>
            ) : null}
          </>
        )}
        {images.length ? (
          <span className="text-q-caption-sm-regular text-q-text-tertiary">
            {images.length} {images.length === 1 ? "Bild" : "Bilder"} ·
            höchstens {max}
          </span>
        ) : null}
        {note ? (
          <span className="text-q-caption-sm-regular text-amber-300/80">
            {note}
          </span>
        ) : null}
        {error ? (
          <span
            role="alert"
            className="text-q-caption-sm-regular text-q-state-error-fg"
          >
            {error}
          </span>
        ) : null}
      </div>
      {/* outside the drop place: a file dropped into the library must not land here a second time */}
      {free > 0 ? (
        <AssetLibraryModal
          open={picking}
          onOpenChange={setPicking}
          items={library}
          onUpload={upload}
          accept={["image"]}
          maxSelections={free}
          onSelectMany={(selection: AssetSelection[]) =>
            add(selection.map((item) => item.src))
          }
        />
      ) : null}
    </>
  )
}

/** Szenen: a reference pose for each scene – a small place beside the scene's words. A picture is
    dropped on it or picked from the library; the person of that scene takes the figure's posture. */
function ScenePoses({
  lines,
  poses,
  library,
  upload,
  disabled,
  onChange,
}: {
  lines: string[]
  poses: (string | null)[]
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  disabled: boolean
  onChange: (poses: (string | null)[]) => void
}) {
  // the newest list – a drop on one place while another one is still uploading keeps both
  const latest = useRef(poses)
  useEffect(() => {
    latest.current = poses
  }, [poses])
  const set = (index: number, url: string | null) => {
    const next = Array.from(
      { length: Math.max(latest.current.length, index + 1) },
      (_, i) => latest.current[i] ?? null
    )
    next[index] = url
    // nothing after the last pose: a flow without poses saves no list of empty places
    while (next.length && !next[next.length - 1]) next.pop()
    latest.current = next
    onChange(next)
  }
  if (!lines.length) return null
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-q-caption-sm-medium text-q-text-secondary">
        Referenz-Pose{" "}
        <span className="text-q-text-tertiary">(optional, je Szene)</span>
      </span>
      {lines.map((line, i) => (
        <PoseRow
          key={i}
          index={i}
          line={line}
          pose={poses[i] ?? null}
          library={library}
          upload={upload}
          disabled={disabled}
          onSet={(url) => set(i, url)}
        />
      ))}
    </div>
  )
}

function PoseRow({
  index,
  line,
  pose,
  library,
  upload,
  disabled,
  onSet,
}: {
  index: number
  line: string
  pose: string | null
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  disabled: boolean
  onSet: (url: string | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const take = async (files: File[]) => {
    const picture = files.find((f) => f.type.startsWith("image/"))
    if (!picture) return
    setBusy(true)
    setError(null)
    try {
      onSet((await upload(picture)).src)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }
  const { over, armed, handlers } = useDropTarget(
    (files) => void take(files),
    (urls) => urls[0] && onSet(urls[0])
  )
  const glowing = !disabled && (over || armed)
  return (
    <>
      <div {...handlers} className="flex items-center gap-2">
        <div className="group/pose relative h-12 w-9 shrink-0">
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => setPicking(true)}
            aria-label={`Referenz-Pose für Szene ${index + 1}${pose ? " ändern" : " hinzufügen"}`}
            title={
              pose
                ? "Andere Pose – klicken oder ein Bild hierher ziehen"
                : "Pose hinzufügen – klicken oder ein Bild hierher ziehen"
            }
            className={cn(
              "relative flex size-full items-center justify-center overflow-hidden rounded-md transition-[background-color,border-color] duration-200",
              pose
                ? "bg-black/30"
                : glowing
                  ? "bg-primary/5"
                  : "border border-dashed border-white/15 text-q-text-tertiary hover:border-white/30 hover:text-q-text-secondary"
            )}
          >
            {glowing ? <MarchingBorder active radius={6} /> : null}
            {busy ? (
              <Loader2 className="size-4 animate-spin text-q-text-secondary" />
            ) : pose ? (
              // eslint-disable-next-line @next/next/no-img-element -- user uploads bypass the image proxy
              <img
                src={pose}
                alt={`Pose für Szene ${index + 1}`}
                className="size-full object-cover"
              />
            ) : (
              <PersonStanding
                className={cn("size-4", glowing && "text-primary")}
              />
            )}
          </button>
          {pose ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSet(null)}
              aria-label={`Pose von Szene ${index + 1} entfernen`}
              className="absolute right-0.5 bottom-0.5 flex size-5 items-center justify-center rounded-full bg-black/70 text-white opacity-0 group-hover/pose:opacity-100 hover:bg-black/90 hover:text-red-400 focus-visible:opacity-100"
            >
              <Trash2 className="size-3" />
            </button>
          ) : null}
        </div>
        <span className="min-w-0 flex-1 text-q-caption-sm-regular">
          <span className="text-q-text-tertiary">{index + 1}. </span>
          <span className={pose ? "text-foreground" : "text-q-text-secondary"}>
            {line}
          </span>
          {error ? (
            <span
              role="alert"
              className="block text-q-caption-sm-regular text-q-state-error-fg"
            >
              {error}
            </span>
          ) : null}
        </span>
      </div>
      {/* outside the drop place: a file dropped into the library must not land here a second time */}
      <AssetLibraryModal
        open={picking}
        onOpenChange={setPicking}
        items={library}
        onUpload={upload}
        accept={["image"]}
        onSelect={(selection: AssetSelection) => onSet(selection.src)}
      />
    </>
  )
}

const FABRIC_ROWS: {
  key: keyof FabricProfile["teile"][number]
  label: string
}[] = [
  { key: "oberstoff", label: "Oberstoff" },
  { key: "webart", label: "Webart" },
  { key: "gewicht", label: "Gewicht" },
  { key: "dehnbar", label: "Dehnbarkeit" },
  { key: "farbe", label: "Farbe" },
  { key: "verschluesse", label: "Verschlüsse" },
  { key: "details", label: "Details" },
  { key: "stoffbedarf", label: "Stoffbedarf" },
  { key: "naehhinweise", label: "Nähhinweise" },
]

function FabricDialog({
  profile,
  onClose,
}: {
  profile: FabricProfile | null
  onClose: () => void
}) {
  return (
    <Dialog open={profile !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>Stoff-Steckbrief</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {profile ? (
            <div className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1">
              <p className="rounded-lg border border-amber-300/30 bg-amber-300/5 px-3 py-2 text-q-body-sm-regular text-amber-100">
                {profile.hinweis} Maße kann man aus einem Foto nicht ablesen –
                die Schneiderei braucht echte Körpermaße.
              </p>
              {profile.teile.map((part) => (
                <section key={part.name} className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-q-body-md-medium text-foreground">
                    <span
                      className="size-4 rounded-full border border-white/20"
                      style={{ backgroundColor: part.farbcode }}
                    />
                    {part.name}
                  </h3>
                  <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-q-body-sm-regular">
                    {FABRIC_ROWS.map((row) => (
                      <div key={row.key} className="contents">
                        <dt className="text-q-text-secondary">{row.label}</dt>
                        <dd className="text-foreground">
                          {String(part[row.key])}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <table className="mt-1 w-full text-left text-q-body-sm-regular">
                    <thead className="text-q-text-secondary">
                      <tr className="border-b border-white/10">
                        <th className="py-1 pr-3 font-normal">Schnittteil</th>
                        <th className="py-1 pr-3 font-normal">Anzahl</th>
                        <th className="py-1 font-normal">Stoff</th>
                      </tr>
                    </thead>
                    <tbody>
                      {part.schnittteile.map((piece) => (
                        <tr
                          key={piece.teil}
                          className="border-b border-white/5"
                        >
                          <td className="py-1 pr-3 text-foreground">
                            {piece.teil}
                          </td>
                          <td className="py-1 pr-3 text-foreground">
                            {piece.anzahl}×
                          </td>
                          <td className="py-1 text-foreground">
                            {piece.stoff}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))}
              {profile.sekunden ? (
                <span className="text-q-caption-sm-regular text-q-text-tertiary">
                  Geschätzt von {profile.modell ?? "Gemma 4"} in{" "}
                  {Math.round(profile.sekunden)} s – aus dem Foto, nicht
                  gemessen.
                </span>
              ) : null}
            </div>
          ) : null}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
