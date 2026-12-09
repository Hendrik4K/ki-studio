/**
 * Daten und Regeln der Werkstatt-Leinwand (ohne Oberfläche): Baustein-Arten (BlockKind, BLOCKS, BLOCK_ORDER),
 * Anschlüsse, Konstanten der Bausteine (Licht, Kamera, Formate), die Einträge der Seitenleiste (FLOWS,
 * STUDIO_ENTRIES, GOLDEN_ENTRY, CHARAKTER_ENTRY, ENTRY_ORDER), fertige Abläufe (presetFlow, with*), und der
 * gespeicherte Zustand useFashionFlows mit seinen Umzügen (migrate – bei neuen eingebauten Einträgen die
 * Version erhöhen). Gezeichnet und gerechnet wird in components/studio/fashion-workshop.tsx.
 */

import { create } from "zustand"
import { persist } from "zustand/middleware"

import { studioStorage } from "./werkstatt-speicher"
import { AUF_KISTE } from "./zugang-namen"
import type { LichtSetup } from "./licht-setup"
import type { ReiheId } from "./studio-reihen"
import type { KiBildArt, KiBildEintrag } from "./ki-bild"
import type { ShotPose, ShotsModellArt, ShotsPoseArt } from "./shots-ki"
import type { KameraStand } from "./kamera-skizze"
import type { PlanShot } from "./shot-planer"

/**
 * Fashion-Werkstatt: small workflows made of building blocks ("Bausteine") joined by dotted
 * links. Every block has at most one output on its right and its inputs on its left; a link
 * runs from an output to an input of the same type. Three canvases – the two recipes and an
 * own one – are kept in this browser.
 */

/** "bilder": several pictures at once (3D views, a Sammelordner, a photo series). An input for
    them also takes a single "bild" – as a list of one. */
export type PortType =
  | "bild"
  | "bilder"
  | "text"
  | "modell"
  | "licht"
  // Brennweiten-Studio: the settings of „Kamera wandert“ and „Objektiv wechselt“ (orange links)
  | "kamera"
  | "objektiv"
  // Tiefenschärfe-Studio: the f-stops of the Blende block (orange link)
  | "blende"
  // Tutorial Kameraposition: the three camera tilts of the Kameraposition block (orange link)
  | "bogen"
  // Goldener Workflow: the scene as it grows block by block – figure, pose, room, camera … (gold link)
  | "szene"
  // Shooting (Hendrik 02.12.2026): the camera of each shot from „Kamera & Schärfe“, the look from „Stil“
  | "aufnahme"
  | "stil"

/** The inputs a block shows: a Vergleich has some only for its series (the Brennweiten-Studio's
    „Kamera wandert“ and „Objektiv wechselt“). */
export function portsOf(block: Pick<FlowBlock, "kind" | "reihe">) {
  return BLOCKS[block.kind].inputs.filter(
    (p) => !p.reihe || p.reihe === (block.reihe ?? "brennweite")
  )
}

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
  | "szenen"
  | "fotoset"
  | "blendermodell"
  | "shots"
  | "lichtstufen"
  | "lichter"
  | "studioreihe"
  | "kamerawandert"
  | "objektivwechsel"
  | "blende"
  | "kamerabogen"
  | "raum"
  // Goldener Workflow (Hendrik 19.11.2026): its connectors as blocks – the choice lives in
  // lib/studio/goldener-workflow (one scene), the blocks show and change it
  | "gwpose"
  | "gwraum"
  | "gwkamera"
  | "gwposition"
  | "gwlicht"
  | "gwrender"
  // Charakter-Sheet (Hendrik 19.11.2026): Figur → Nahaufnahmen → Blatt + Ordner, as blocks
  | "chfigur"
  | "chfelder"
  | "chblatt"
  // Shot-Planer (Hendrik 08.12.2026): die Plätze eines 16:9-Blatts mit Kamera je Platz, an der Blender-Figur
  // (lib/studio/shot-planer.ts)
  | "chshots"
  // AI Studio (Hendrik 21.11.2026): a picture model paints a Person, Kleidung, a Gegenstand or a
  // Hintergrund – the big picture plus an archive of twelve (see lib/studio/ki-bild.ts)
  | "kibild"
  // Shooting (Hendrik 02.12.2026): a quick 3D sketch for camera, position and sharpness of each shot,
  // and the look of all shots (style words, „färbe um“, „tausche … gegen …“) – see lib/studio/kamera-skizze.ts
  | "kameraskizze"
  | "stil"

export type BlockSpec = {
  title: string
  hint: string
  /** an optional input may stay unlinked or empty: the block runs without it */
  inputs: {
    id: string
    label: string
    type: PortType
    optional?: boolean
    /** a Vergleich input only this series has (see portsOf) */
    reihe?: ReiheId
  }[]
  output?: PortType
  /** not built yet: shown with this note, the flow stops there */
  soon?: string
  /** proof of concept that does not always work: the block gets an on/off switch with this note */
  experimental?: string
  /** its inputs may stay empty – it works with whatever is connected and arrives */
  optional?: boolean
  /** what makes the result, shown under the title: the model's name (white, bold) and a short grey
      sentence – the long hint opens on the (i) */
  ki?: [name: string, sentence: string, limit?: string]
  /** where to read more: opened in a new tab from the (i) */
  links?: { label: string; url: string }[]
  /** offered in the list of building blocks only in flows made from these recipes (a flow
      without a recipe offers everything in BLOCK_ORDER; a block a flow already has stays offered
      there) – [] for a block that belongs to no recipe */
  only?: FlowPreset[]
  /** an input block that holds several pictures (up to this many) instead of one */
  many?: number
}

/** The professor's teaching studios beside the Licht-Studio – each a Blender-Modell and a Vergleich. */
export const STUDIO_PRESETS = [
  "brennweitenstudio",
  "einstellungsstudio",
  "tiefenschaerfestudio",
  "positionsstudio",
] as const
export type StudioPreset = (typeof STUDIO_PRESETS)[number]
const STUDIO_REIHE: Record<StudioPreset, ReiheId> = {
  brennweitenstudio: "brennweite",
  einstellungsstudio: "einstellung",
  tiefenschaerfestudio: "tiefenschaerfe",
  positionsstudio: "position",
}

export const BLOCKS: Record<BlockKind, BlockSpec> = {
  person: {
    title: "Foto einer Person",
    hint: "Ein echtes Foto – z. B. von einer Influencerin oder einem Model. Fürs Schnittmuster am besten die ganze Person von vorne.",
    inputs: [],
    output: "bild",
    only: ["schneiderei"],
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
    ki: ["Gemma 4 AI", "schätzt Stoffdetails"],
    hint: "Gemma 4 schätzt Stoff, Gewicht, Schnittteile und welcher Stoff wohin gehört.",
    inputs: [{ id: "bild", label: "Bild", type: "bild" }],
    output: "text",
    only: ["schneiderei"],
  },
  schnittmuster: {
    title: "Schnittmuster",
    ki: [
      "ChatGarment AI",
      "liest Shirts, Kleider, Röcke und Hosen –",
      "keine Jacken oder Mäntel",
    ],
    links: [
      {
        label: "Projektseite (CVPR 2025)",
        url: "https://chatgarment.github.io/",
      },
      {
        label: "Code auf GitHub",
        url: "https://github.com/biansy000/ChatGarment",
      },
    ],
    hint: "ChatGarment liest den Schnitt aus einem Ganzkörperfoto von vorne, GarmentCode zeichnet die Teile – Zuschnittplan und PDF zum Ausdrucken (ca. 2 Minuten).",
    inputs: [{ id: "bild", label: "Foto", type: "bild" }],
    output: "bild",
    experimental:
      "Forschungs-KI (ChatGarment, CVPR 2025): kennt Shirts, Kleider, Röcke, Hosen und Kapuzen – keine Jacken, Mäntel, Taschen oder Knöpfe. Maße für einen Durchschnittskörper, ohne Nahtzugabe.",
    only: ["schneiderei"],
  },
  kleidung3d: {
    title: "3D-Kleidung simulieren",
    links: [
      {
        label: "GarmentCode (ETH Zürich)",
        url: "https://igl.ethz.ch/projects/garmentcode/",
      },
      {
        label: "GarmentCode auf GitHub",
        url: "https://github.com/maria-korosteleva/GarmentCode",
      },
      {
        label: "GarmentCodeData (Stoffsimulation)",
        url: "https://igl.ethz.ch/projects/GarmentCodeData/",
      },
      { label: "Blender", url: "https://www.blender.org/" },
    ],
    ki: [
      "GarmentCode + Blender",
      "simuliert den Stoff und zeigt ihn auf einem Körper – keine KI",
    ],
    hint: "GarmentCode näht die Schnittteile entlang ihrer Nähte zusammen und lässt den Stoff auf einen Körper fallen (echte Stoffsimulation); Blender rendert ihn mit Stoffmuster – Drehansicht, GLB, OBJ und Blender-Datei (je Kleidungsstück etwa 3 bis 5 Minuten).",
    inputs: [
      // color and fabric per garment; without it the block asks
      { id: "text", label: "Steckbrief", type: "text", optional: true },
      { id: "schnitt", label: "Schnitt", type: "bild" },
    ],
    output: "bild",
    experimental:
      "Forschungscode: GarmentCodes Stoffsimulation mit dem NVIDIA-Warp-Fork von GarmentCodeData, hier auf dem Prozessor (die AMD-Karte kann kein CUDA) – nur für Forschung und Evaluation (NVIDIA-Lizenz). Körper: GarmentCodes Durchschnitt, bei eigenen Maßen angenähert; Stoffwerte: GarmentCodes Standard.",
    only: ["schneiderei"],
  },
  mappe: {
    title: "Schneider-Mappe",
    hint: "Foto, Fashion-Sheet, Steckbrief, Zuschnittplan und Maße als PDF für die Schneiderei – nimmt, was angeschlossen ist.",
    inputs: [
      { id: "bild", label: "Kleidung", type: "bild" },
      { id: "text", label: "Steckbrief", type: "text" },
      { id: "schnitt", label: "Schnitt", type: "bild" },
      { id: "drei_d", label: "3D-Kleidung", type: "bild" },
    ],
    optional: true,
    only: ["schneiderei"],
  },
  video: {
    title: "Video",
    ki: ["Wan 2.2 AI", "macht aus dem Bild einen kurzen Clip"],
    hint: "Das Werbebild als kurzer Clip (Wan 2.2, 5 Sekunden) – rechnet einige Minuten.",
    inputs: [{ id: "bild", label: "Bild", type: "bild" }],
  },
  ansichten: {
    title: "3D-Ansichten",
    hint: "Die Ausgaben aus dem 3D-Programm (z. B. CLO 3D) – jede wird ein Foto: vorne, seitlich, hinten, nah …",
    inputs: [],
    output: "bilder",
    many: 24,
    only: ["fotoserie"],
  },
  sammelordner: {
    title: "Sammelordner",
    hint: "Alle Bilder einer Sache, z. B. Fotos des Models aus mehreren Richtungen – sie kommen zusammen auf ein Blatt.",
    inputs: [],
    output: "bilder",
    many: 9,
    only: ["fotoserie", "photoshoot"],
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
    only: ["fotoserie"],
  },
  fotoset: {
    title: "Person → Fotoset",
    hint: "Aus einem oder mehreren Fotos der Person entsteht ein Charakter-Sheet: vorne, seitlich, hinten und Dreiviertelansicht, dazu das Gesicht. Auf Wunsch mit Kleidung: sie kommt als zweite Vorlage dazu. Das Sheet ersetzt in den Szenen die Fotos der Person – so bleiben Gesicht und Figur in jedem Bild gleich.",
    inputs: [
      { id: "person", label: "Person", type: "bilder" },
      { id: "kleidung", label: "Kleidung", type: "bilder", optional: true },
    ],
    output: "bilder",
    only: ["photoshoot"],
    ki: [
      "FLUX.2 Klein AI",
      "macht aus Fotos der Person ein Sheet: vorne, seitlich, hinten",
    ],
  },
  blendermodell: {
    title: "Blender-Modell",
    hint: "Die Puppe für die Shots: ein Ordner mit einer fertigen Figur aus Blender (.blend mit Person, Kleidung und Texturen) – hineinziehen oder wählen. Kleidung und Accessoires lassen sich einzeln ausblenden. Weil jedes Bild aus demselben Modell kommt, bleiben Gesicht, Figur und Kleidung in allen Shots gleich. Die .blend wird nur gelesen, nie verändert.",
    inputs: [],
    output: "modell",
    ki: ["Blender", "die Figur als 3D-Puppe – keine KI"],
    links: [{ label: "Blender", url: "https://www.blender.org/" }],
    only: ["lichtstudio", "goldener", "charakter", ...STUDIO_PRESETS],
  },
  gwpose: {
    title: "Pose",
    hint: "Die Pose der Figur aus der DAZ-Bibliothek – Grundposen zuerst. Ohne Wahl gilt die Standard-Pose der Vorlage aus „Modelle Kleiderschrank“.",
    inputs: [{ id: "modell", label: "Modell", type: "modell" }],
    output: "szene",
    // no longer offered: the pose is chosen in the Blender-Modell block itself, which links
    // straight into the Raum (Hendrik 19.11.2026)
    only: [],
  },
  gwraum: {
    title: "Raum",
    hint: "Ein vorbereiteter Raum und darin das Zimmer – ohne Raum steht die Figur im Fotostudio. Die Figur samt Pose kommt direkt aus dem Blender-Modell.",
    inputs: [{ id: "modell", label: "Modell", type: "modell" }],
    output: "szene",
    only: ["goldener"],
  },
  gwkamera: {
    title: "Kamera",
    hint: "Wo die Kamera im Zimmer steht (goldener Punkt auf der Karte), wie hoch, wohin sie schaut und welche Brennweite – mit Live-Bild aus Blender.",
    inputs: [{ id: "szene", label: "Szene", type: "szene" }],
    output: "szene",
    only: ["goldener"],
  },
  gwposition: {
    title: "Position der Person",
    hint: "Wo die Person im Zimmer steht – immer auf dem Boden –, wie sie gedreht ist und ob sie in die Kamera schaut.",
    inputs: [{ id: "szene", label: "Szene", type: "szene" }],
    output: "szene",
    // no longer offered: the Kamera block moves the person too (Hendrik 21.11.2026)
    only: [],
  },
  gwlicht: {
    title: "Beleuchtung",
    hint: "Optional: Lichtvorlage, Hauptlicht, Tageslicht und jede Lampe des Raums einzeln – ohne gilt das Standardlicht.",
    inputs: [{ id: "szene", label: "Szene", type: "szene" }],
    output: "szene",
    only: ["goldener"],
  },
  gwrender: {
    title: "Render",
    hint: "Blender rendert die Szene. Mit „Render + AI“ (grün = an) macht danach FLUX.2 Klein, FLUX 3 Klein oder Krea 2 ein Foto daraus – mit allen Einstellungen des Modells und eigenem Prompt; der Vergleich zeigt das Blender-Bild unter dem AI-Foto, der Balken folgt der Maus. Das Format kommt aus der Kamera. Jedes fertige Bild kommt als Projekt in den Ergebnis-Ordner rechts.",
    inputs: [{ id: "szene", label: "Szene", type: "szene" }],
    ki: ["Blender + FLUX/Krea AI", "rendert die Szene, auf Wunsch fotorealistisch"],
    only: ["goldener"],
  },
  chfigur: {
    title: "Figur",
    hint: "Die Person des Charakter-Sheets: eigene Fotos hineinziehen (das erste ist das Startbild) – oder auf „Beschreiben“ stellen, dann malt FLUX 3 Klein sie von Kopf bis Fuß nach deinen Worten. Beim Beschreiben helfen Referenzbilder (z. B. ein Gesicht oder ein Kleid): sie gehen als Vorlage mit. Alles, was das Startbild zeigt, übernehmen die Nahaufnahmen – was fehlt, erfinden sie.",
    inputs: [],
    output: "bilder",
    // up to four photos of the person – the fields take all of them as Vorlagen (FLUX 3 Klein: four at most)
    many: 4,
    ki: ["FLUX 3 Klein AI", "malt die Figur, wenn du sie beschreibst"],
    only: ["charakter"],
  },
  chfelder: {
    title: "Nahaufnahmen",
    hint: "Aus dem Startbild entstehen sieben Felder, jedes für sich: Seite, vorne, hinten, Gesicht bis zum Ausschnitt, Hände, Kleidung und Schuhe – alle mit demselben Zufallswert, damit sie zusammenpassen. Einzelne Felder lassen sich abschalten oder mit dem Würfel neu machen.",
    inputs: [{ id: "figur", label: "Figur", type: "bilder" }],
    output: "bilder",
    ki: ["FLUX 3 Klein AI", "macht jedes Feld des Blatts einzeln"],
    only: ["charakter"],
  },
  chblatt: {
    title: "Charakter-Sheet",
    hint: "Setzt die fertigen Nahaufnahmen zu einem Blatt zusammen und legt alles in einen Ordner unter Ergebnisse/Workflows/Charakter-Sheet: das Blatt, das Startbild, jedes Feld einzeln und ein Protokoll.",
    inputs: [{ id: "felder", label: "Nahaufnahmen", type: "bilder" }],
    output: "bild",
    ki: ["Zusammensetzen", "Blatt + Ordner – keine KI"],
    only: ["charakter"],
  },
  chshots: {
    title: "Shot-Planer",
    hint: "Plant das Charakter-Blatt (16:9) mit der Blender-Figur. Links „Kamera“: Drehung, Höhe, Ausschnitt, Brennweite, Ziel und Format des gewählten Platzes. In der Mitte die Shot-Liste – ein Klick wählt einen Platz. Rechts das Live-Bild in Clay (grau, nur Form und Licht); „Pose speichern“ merkt sich Kamera und Bild für den Platz. Unten das Blatt: Plätze mit der Maus verschieben, an der Ecke rechts unten größer ziehen, der rote Mülleimer leert einen Platz (ein freier Platz verschwindet). „Shots rendern“ rendert jeden gefüllten Platz fein in Blender.",
    inputs: [{ id: "modell", label: "Modell", type: "modell" }],
    ki: ["Blender", "Live-Bild in Clay und fertige Renders – keine KI"],
    links: [{ label: "Blender", url: "https://www.blender.org/" }],
    only: ["charakter"],
  },
  shots: {
    title: "Shots",
    hint: "Jede Zeile ein Bild, z. B. „Closeup vom Knopf an der Jacke“ oder „Fernshot von schräg vorne“. Oben die Modellwahl wie im Lichtstudio (FLUX.2 Klein, FLUX 3 Klein, Krea 2). Im Eingang „Modell“ der Schalter „Blender | AI“ und zwei Anschlüsse – orange für das Blender-Modell, grün für die Person; der nicht genutzte ist grau, samt der Bausteine daran. „Blender“ – am orangen Anschluss hängt das Blender-Modell; aus den Wörtern wird Kamera, Abstand und Licht, Blender rendert die Puppe genau so, dann macht FLUX 3 Klein ein Foto daraus, im gewählten Raum. Ein Anker (die ganze Figur von vorne) hält Gesicht und Kleidung in allen Shots gleich. „Prompt-Treue“: wie frei die KI den Text umsetzen darf (Pose, Ausdruck) – niedrig bleibt sie beim Render. „Fotorealismus“: ein zweiter Durchgang mit Krea 2, der eine grobe Figur realistisch macht. „AI“ – am grünen Anschluss hängt die Person (ein Personen-Baustein „Beschreiben | Eigene Bilder“ oder ein KI-Bild der Art Person); FLUX 3 Klein malt jeden Shot direkt mit ihr als Vorlage (mit „Krea 2“ macht Krea 2 ihn danach fotorealistisch), dazu Kleidung, Raum und die Gegenstände, die der Shot mit @1, @2 … nennt (Eingang „Gegenstände“, die Bilder mit Stern). Die Pose steht im Text („Pose beschreiben“) oder kommt aus der DAZ-Posen-Bibliothek („Blender-Pose“). „Shots bauen aufeinander auf“: das Bild von Shot 1 geht bei jedem weiteren Shot mit, so bleibt die Szene gleich (z. B. Shot 1 nah, Shot 2 weiter weg). FLUX 3 Klein nimmt höchstens vier Referenzbilder – was darüber hinausgeht, nennt der Baustein. Unten alle Einstellungen des Bildmodells.",
    inputs: [
      { id: "modell", label: "Modell", type: "modell" },
      { id: "kleidung", label: "Andere Kleidung", type: "bilder", optional: true },
      // "bilder" (21.11.2026): a KI-Bild „Hintergrund“ links here too – the Shots take its first picture
      { id: "raum", label: "Raum", type: "bilder", optional: true },
      // AI Studio, Schritt 2 (21.11.2026): „AI-Modell“ paints from a KI-Person instead of the Blender
      // doll; the Gegenstände are the @1, @2 … of the words (lib/studio/shots-ki.ts). Needed or not
      // by the switch: see portPflicht
      { id: "kiperson", label: "KI-Person", type: "bilder", optional: true },
      { id: "gegenstaende", label: "Gegenstände", type: "bilder", optional: true },
      // Shooting: shot 1 takes camera 1 of the sketch, shot 2 camera 2 … (the last one for the rest)
      { id: "kamera", label: "Kamera & Schärfe", type: "aufnahme", optional: true },
      { id: "stil", label: "Stil", type: "stil", optional: true },
    ],
    output: "bilder",
    // FLUX 3 Klein since 19.11.2026 („3D-Ansicht veredeln“ runs on it) – Hendrik 22.11.2026
    ki: [
      "Blender + FLUX 3 Klein AI",
      "rendert jeden Shot und macht ein Foto daraus",
    ],
    only: ["shooting"],
  },
  lichtstufen: {
    title: "Lichtstufen",
    hint: "Die klassische Lichtreihe der Porträtfotografie, in Blender aufgebaut: Bild 1 nur mit Führungslicht (Softbox etwa 45° seitlich oben), Bild 2 dazu das Aufhelllicht von der Gegenseite (etwa 3 : 1), Bild 3 dazu das Streiflicht schräg von hinten, Bild 4 dazu das Hintergrundlicht auf der dunkelgrauen Studiowand. Ein Belichtungsmesser stellt die Belichtung einmal im Führungslicht ein. Kamera und Figur bleiben in allen vier Bildern gleich – nur das Licht kommt dazu. Gezeigt werden immer Kopf und Schultern (Porträt). „Realismus der Figur“: ganz links bleibt das Blender-Bild, wie es ist; weiter rechts macht die KI über dem Regler (FLUX 3 Klein oder Krea 2 Turbo) aus jedem Bild ein Foto, danach kommt das Licht der Stufe aus Blender zurück aufs Foto (alle vier mit demselben Zufallswert, damit sich nur das Licht unterscheidet).",
    inputs: [
      { id: "modell", label: "Modell", type: "modell" },
      // the Lichter block: where each lamp stands – without it the standard portrait set
      { id: "licht", label: "Beleuchtung", type: "licht", optional: true },
    ],
    output: "bilder",
    ki: [
      "Blender + FLUX.2 Klein AI",
      "baut das Licht Stufe für Stufe auf, FLUX.2 Klein macht es auf Wunsch fotorealistisch – das Licht bleibt das aus Blender",
    ],
    links: [{ label: "Blender", url: "https://www.blender.org/" }],
    only: ["lichtstudio"],
  },
  lichter: {
    title: "Beleuchtung",
    hint: "Wo die vier Lampen der Lichtstufen stehen – eine Kachel je Licht, genau über dem Bild, in dem es dazukommt. Oben zeigt ein kleiner Plan die Lampe: von oben, beim Höhe-Regler von der Seite. Darunter die Regler: Drehung (im Kreis um die Figur), Abstand, Höhe über den Augen, Weichheit (große, weiche oder kleine, harte Softbox) und Helligkeit in Blenden. Fährt man mit der Maus auf eine verstellte Lampe, blinkt ein Knopf zum Zurücksetzen. Am Anfang steht alles auf dem klassischen Porträt-Licht; unten links wählen „Presets“ fertige Lichtsetzungen (Rembrandt, Butterfly, Split …), das X geht zurück zum klassischen Porträt-Licht.",
    inputs: [],
    output: "licht",
    only: ["lichtstudio"],
  },
  studioreihe: {
    title: "Vergleich",
    hint: "Ein Lehr-Studio des Professors: Blender rendert dieselbe Figur einmal je Variante (Brennweite, Einstellungsgröße, Blende oder Kameraposition) – oben jeweils das Blender-Bild ohne KI, darunter dieselbe Variante fotorealistisch mit Krea 2. „Realismus der Figur“ ganz links: nur Blender. Alle Bilder mit demselben Zufallswert, damit sich nur die Variante unterscheidet.",
    inputs: [
      { id: "modell", label: "Modell", type: "modell" },
      // Brennweiten-Studio: the two series, each from its own settings block (orange link)
      {
        id: "wandert",
        label: "Kamera wandert",
        type: "kamera",
        optional: true,
        reihe: "brennweite",
      },
      {
        id: "objektiv",
        label: "Objektiv wechselt",
        type: "objektiv",
        optional: true,
        reihe: "brennweite",
      },
      // Tiefenschärfe-Studio: the f-stops from the Blende block (orange link)
      {
        id: "blende",
        label: "Blende",
        type: "blende",
        optional: true,
        reihe: "tiefenschaerfe",
      },
      // Tutorial Kameraposition: the three camera tilts from the Kameraposition block (orange link)
      {
        id: "bogen",
        label: "Kameraposition",
        type: "bogen",
        optional: true,
        reihe: "position",
      },
    ],
    output: "bilder",
    ki: [
      "Blender + Krea 2 AI",
      "rendert die Reihe, Krea 2 macht sie auf Wunsch fotorealistisch",
    ],
    links: [{ label: "Blender", url: "https://www.blender.org/" }],
    only: [...STUDIO_PRESETS],
  },
  kamerawandert: {
    title: "Kamera wandert",
    hint: "Die erste Reihe des Brennweiten-Studios: der Kopf bleibt in jedem Bild gleich groß, die Kamera wandert. Jeder Punkt auf der Leiste ist ein Standort der Kamera – wie weit sie vor der Person steht. Die Brennweite, mit der der Kopf gleich groß bleibt, rechnet das Studio aus (doppelter Abstand = doppelte Brennweite). Oben die Zahl der Aufnahmen, die Punkte lassen sich mit der Maus verschieben; beim Drüberfahren klappen die Abstände auf. Ausgeschaltet wird die Reihe nicht gerendert.",
    inputs: [],
    output: "kamera",
    only: ["brennweitenstudio"],
  },
  objektivwechsel: {
    title: "Objektiv wechselt",
    hint: "Die zweite Reihe des Brennweiten-Studios: die Kamera bleibt 2 m vor der Person stehen, nur das Objektiv wechselt. Jeder Punkt auf der Leiste ist eine Brennweite – die Grafik zeigt, wie weit die Linse dafür vor dem Sensor steht. Aus der Totale mit 24 mm wird so das Porträt mit 135 mm; die Proportionen bleiben gleich, jedes Bild ist ein Ausschnitt des Weitwinkelbilds. Ausgeschaltet wird die Reihe nicht gerendert.",
    inputs: [],
    output: "objektiv",
    only: ["brennweitenstudio"],
  },
  blende: {
    title: "Blende",
    hint: "Die Blenden des Tiefenschärfe-Studios: jeder Punkt auf der Leiste ist eine Aufnahme – links f/1.4 (weit offen: nur die Augen scharf, der Raum verschwimmt), rechts „ohne“ (Blenders Standard: alles scharf). Oben die Zahl der Aufnahmen, die Punkte lassen sich mit der Maus oder den Pfeiltasten verschieben; über der Leiste geht die Blende des gezogenen Punkts auf und zu. Fokus immer auf den Augen.",
    inputs: [],
    output: "blende",
    only: ["tiefenschaerfestudio"],
  },
  kamerabogen: {
    title: "Kameraposition",
    hint: "Oben die Zahl der Aufnahmen (2 bis 6), darunter je Bild eine Kachel: die Person von der Seite, links die Kamera auf Augenhöhe. Die Kamera anklicken und auf dem Bogen nach oben oder unten ziehen – sie bleibt immer 1,4 m von den Augen entfernt und zielt auf den Kopf (50 mm, gleiches Licht). Nach oben: Aufsicht bis Vogelperspektive (die Person wirkt kleiner), nach unten: Untersicht bis Froschperspektive (sie wirkt größer und mächtiger). Ein Klick auf den Bogen holt die Kamera dorthin, die Pfeiltasten verschieben sie um 1° (mit Umschalt 5°), ein Doppelklick setzt die Kachel zurück. Der orange Kegel zeigt, was aufs Bild kommt. Unten Min und Max: wie weit die Kameras auf dem Bogen fahren dürfen. Der Kreis oben links im Baustein setzt alles zurück.",
    inputs: [],
    output: "bogen",
    only: ["positionsstudio"],
  },
  raum: {
    title: "Raum",
    hint: "Der Hintergrund der Shots. Oben der Schalter „Beschreiben | Eigene Bilder“. „Eigene Bilder“: eins der Beispiele anklicken, ein eigenes Bild hineinziehen (dann verschwinden die Beispiele) – oder unter den Beispielen „Einfarbig“ wählen, dann steht die Figur vor einer einfarbigen Fläche (Standard: Weiß). Die Beispiele liegen in ~/ki-studio/werkstatt-raeume und lassen sich dort austauschen. „Beschreiben“: das Menü „Bild erzeugen“ (Modell, Übersetzung, Format) malt den Raum; die Bilder bleiben im Baustein – mit Stern gemerkt, ohne Stern fällt bei vollem Archiv das älteste heraus.",
    inputs: [],
    output: "bild",
    only: ["shooting"],
  },
  kibild: {
    title: "KI-Bild mit Archiv",
    hint: "Eine Person, ein Kleidungsstück, ein Gegenstand oder ein Hintergrund. Oben der Schalter „Beschreiben | Eigene Bilder“ – bei „Eigene Bilder“ eigene Bilder hineinziehen oder anklicken und aus der Bibliothek holen; weitergegeben werden alle der Reihe nach (beim Gegenstand als @1, @2 …). „Beschreiben“: mit KI gemalt – oben die Art wählen, beschreiben (auf Wunsch mit Referenzbildern – die nimmt FLUX 3 Klein) und „Bild erzeugen“. Das neue Bild steht groß da, das vorige rutscht ins Archiv darunter (höchstens 12 Bilder). Ein Klick im Archiv macht ein Bild wieder groß; der Stern merkt es sich – ist das Archiv voll, fällt das älteste Bild OHNE Stern heraus, Bilder mit Stern nie. Löschen nimmt ein Bild nur aus dem Archiv, die Datei bleibt in den Ergebnissen. Weitergegeben wird das große Bild – beim Gegenstand alle Bilder mit Stern (@1, @2 …), ohne Stern das große. Damit das Bild als Vorlage taugt, kommt je nach Art ein kurzer Satz dazu (z. B. „ganze Figur, heller Hintergrund“).",
    inputs: [],
    output: "bilder",
    ki: ["FLUX 3 Klein AI", "malt das Bild aus deinen Worten"],
    only: ["fotoserie", "shooting"],
  },
  kameraskizze: {
    title: "Kamera & Schärfe",
    hint: "Eine schnelle 3D-Skizze statt Blender: die Figur (Körper und Kopf) steht auf dem Boden, die Kamera kreist um sie. „Person schieben“: die Figur mit der Maus über den Boden ziehen, nach vorn oder nach hinten. „Kamera fliegen“: ziehen dreht die Kamera um die Person, nach oben oder unten fährt sie heran; das Mausrad zoomt. Darunter Brennweite, Blende und Kamerahöhe – die Unschärfe ändert sich sofort, der Plan rechts zeigt von oben, was scharf ist (blaues Feld). „Fokus auf Person“ stellt auf die Augen scharf, sonst auf den Raum; „Blick zur Kamera“ lässt die Person in die Kamera schauen. Oben eine Kachel je Shot: „+“ legt eine weitere Kamera an (sie übernimmt die gerade gewählte). Shot 1 in den Shots nimmt Kamera 1, Shot 2 Kamera 2 … – die Kamera geht als Satz mit in den Prompt (Brennweite, Blende, Einstellungsgröße, Perspektive, Seite, Schärfe, Blick).",
    inputs: [],
    output: "aufnahme",
    ki: ["3D-Skizze", "sofort, ohne Rechnen – die Shots machen das Foto"],
    only: ["shooting"],
  },
  stil: {
    title: "Stil & Ersetzen",
    hint: "Der Look aller Shots: oben der Stil in Worten (z. B. „Filmkorn, warmes Abendlicht, Kodak Portra“), darunter Ersetzungen, eine je Zeile – z. B. „Kleid rot färben“ oder „Handtasche gegen Rucksack tauschen“. Beides geht in jeden Shot mit. Ausgeschaltet bleibt alles wie im Raum und an der Person.",
    inputs: [],
    output: "stil",
    ki: ["Worte", "gehen mit in jeden Shot"],
    only: ["shooting"],
  },
  szenen: {
    title: "Szenen",
    hint: "Aus Person, Kleidung und Ambiente entsteht zu jeder Zeile ein Bild – dieselbe Person, dieselbe Kleidung, derselbe Ort. Alle Bilder mit demselben Zufallswert; FLUX.2 Klein bekommt höchstens vier Vorlagen (je ein Blatt für Person, Kleidung und Ambiente). Jede Szene kann dazu eine Referenz-Pose bekommen: ein Bild, dessen Körperhaltung die Person übernimmt.",
    // whatever is connected and has arrived: a place alone or a person alone also works
    inputs: [
      { id: "person", label: "Person", type: "bilder" },
      { id: "kleidung", label: "Kleidung", type: "bilder" },
      { id: "raum", label: "Ambiente", type: "bilder" },
    ],
    optional: true,
    output: "bilder",
    ki: [
      "FLUX.2 Klein AI",
      "malt jede Szene mit derselben Person, Kleidung und Umgebung",
    ],
    only: ["photoshoot"],
  },
}

/** Where a Sammelordner's picture comes from: made by Krea 2 from the words, or own photos. */
export const QUELLEN = ["beschreiben", "fotos"] as const
export type Quelle = (typeof QUELLEN)[number]
/** The shapes a described picture can take – "3D": like the photo series' 3D views. */
export const FORMATE = ["3D", "16:9", "4:3", "1:1", "3:4", "9:16"] as const
export type Format = (typeof FORMATE)[number]
export const AUFLOESUNGEN = ["1 MP", "2 MP"] as const
export type Aufloesung = (typeof AUFLOESUNGEN)[number]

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
  weg: Weg | "szenen"
  /** Krea 2: how much was painted anew */
  staerke?: number
  /** Szenen: the lines, and what the place was changed by */
  szenen?: string[]
  /** Szenen: the reference pose of each line (null: none) */
  posen?: (string | null)[]
  angepasst?: string
}

/** The scenes of a Szenen block: one per line, empty lines left out – the order the poses follow. */
export function sceneLines(scenes?: string) {
  return (scenes ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
}

/** What the order of the palette shows. */
export const BLOCK_ORDER: BlockKind[] = [
  "person",
  "steckbrief",
  "schnittmuster",
  "kleidung3d",
  "mappe",
  "ansichten",
  "blendermodell",
  "shots",
  "lichter",
  "lichtstufen",
  "kamerawandert",
  "objektivwechsel",
  "blende",
  "kamerabogen",
  "studioreihe",
  "raum",
  "kibild",
  "kameraskizze",
  "stil",
  "gwpose",
  "gwraum",
  "gwkamera",
  "gwposition",
  "gwlicht",
  "gwrender",
  "sammelordner",
  "veredeln",
  "fotoset",
  "szenen",
  "chfigur",
  "chfelder",
  "chblatt",
  "chshots",
]

/** Blocks no recipe uses any more: out of the palette, but kept – saved flows (e.g. „Webshop →
    Anprobe“ under „Abgelegt“) still show and run them, and their list offers them again. */
export const RETIRED_BLOCKS: BlockKind[] = [
  "kleidung",
  "herausloesen",
  "freistellen",
  "anprobe",
  "szene",
  "video",
]

/* ---------------------------------------------------------------- Blender-Modell */

/** Where the camera stands, seen from the figure's front (0) clockwise from above: 90 is her right side. */
export const MODEL_ANGLE_LABEL: Record<number, string> = {
  0: "vorne",
  45: "schräg rechts",
  90: "rechts",
  135: "hinten rechts",
  180: "hinten",
  [-135]: "hinten links",
  [-90]: "links",
  [-45]: "schräg links",
}
export const MODEL_DISTANCES = [
  "ganz",
  "halbnah",
  "nah",
  "detail",
  "portraet",
  "closeup",
] as const
export type ModelDistance = (typeof MODEL_DISTANCES)[number]
export const MODEL_DISTANCE_LABEL: Record<ModelDistance, string> = {
  ganz: "Ganze Figur",
  halbnah: "Ab Hüfte",
  nah: "Brust & Kopf",
  detail: "Stoff-Detail",
  portraet: "Kopf & Schultern",
  closeup: "Close-up Kopf",
}
export const MODEL_HEIGHTS = ["auge", "oben", "unten"] as const
export type ModelHeight = (typeof MODEL_HEIGHTS)[number]
export const MODEL_HEIGHT_LABEL: Record<ModelHeight, string> = {
  auge: "Augenhöhe",
  oben: "von oben",
  unten: "von unten",
}
export const MODEL_LIGHTS = [
  "studio",
  "hdr",
  "seitenlicht",
  "gegenlicht",
  "datei",
] as const
/** Lichtstufen: the portrait light series, one light more each – what each picture shows. */
export const LICHT_STUFEN = [
  { licht: "stufe1", name: "Führungslicht", kurz: "Führungslicht" },
  { licht: "stufe2", name: "Führungslicht + Aufhelllicht", kurz: "+ Aufhelllicht" },
  { licht: "stufe3", name: "Führungs-, Aufhell- und Streiflicht", kurz: "+ Streiflicht" },
  { licht: "stufe4", name: "Alle drei + Hintergrundlicht", kurz: "+ Hintergrundlicht" },
] as const
export type LichtStufe = (typeof LICHT_STUFEN)[number]["licht"]
/** Lichtstufen: what the camera shows – head and shoulders, or the head alone. */
/** Lichtstufen: how fine they are rendered – Blender's way and the AI's steps (FLUX 3 Klein since
    19.11.2026: 8 to 24, its template takes 16; Krea 2 Turbo keeps its own). */
export const LICHT_QUALITAETEN = {
  entwurf: { label: "Entwurf", blender: "schnell", schritte: 8 },
  normal: { label: "Normal", blender: "schnell", schritte: 16 },
  fein: { label: "Fein", blender: "fein", schritte: 24 },
} as const
/** Lichtstufen: the AI that makes a photo of each Blender picture, and what it can make – the
    smallest and largest picture in megapixels (comfy-bruecke.py: edit_workflow and image_size). */
export const LICHT_KIS = {
  // the fast FLUX.2 Klein 4B (fp8), back since 21.11.2026 – its photos looked best (Hendrik)
  flux2: { name: "FLUX.2 Klein", minMp: 0.5, maxMp: 4 },
  flux: { name: "FLUX 3 Klein", minMp: 0.5, maxMp: 4 },
  krea: { name: "Krea 2 Turbo", minMp: 0.25, maxMp: 4 },
} as const
export type LichtKi = keyof typeof LICHT_KIS
/** The Lichtstufen' AI when none is chosen (Hendrik 21.11.2026: FLUX.2 Klein). */
export const LICHT_KI_STANDARD: LichtKi = "flux2"
/** The AI chooser in the headers of Lichtstufen, Shots and the Blender Studio's Render, in its order –
    the short names shown there (LICHT_KIS has the long ones). One list for all three (Aufräumen 28.11.2026). */
export const KI_WAHL: readonly [LichtKi, string][] = [
    ["flux2", "FLUX.2 Klein"],
    ["flux", "FLUX 3 Klein"],
    ["krea", "Krea 2"],
]
/** FLUX.2 Klein's standard words in the Lichtstudio, Schärfentiefe-, Brennweiten- and Kamerapositionsstudio
    (Hendrik 26.11.2026, Runde 6 – tested in all four: real person, same pose and light, no smears). English,
    no backdrop (the studio's own background stays) and „person“: the flows do not know a figure's gender
    (only the Blender Studio's library does), the guide image shows it anyway. „guide image“ is image 1 –
    the bridge names it so for its ways s1–s3 and „multiref“ (comfy-bruecke.py, fuehrungsbild). FLUX 3 Klein
    and Krea 2 keep their own standards. */
export const FLUX2_FOTO_PROMPT =
  "Sharp natural studio portrait photograph of a real person, keeping exactly the clothing, hairstyle, hair colour and styling shown in the guide image, rendered with real fabric texture, real skin with fine natural texture and real hair strands. Soft balanced exposure with lifted shadows. Same pose, framing and light direction as the guide image, facing the camera."
/** Switching the AI in the header (Lichtstudio, Vergleich): the own words written for the AI before are
    kept under its key (kiPrompte), the field shows the words kept for the new one – or its standard. */
export function kiWechselPatch(
  block: Pick<FlowBlock, "prompt" | "kiPrompte">,
  von: LichtKi,
  nach: LichtKi
): Partial<FlowBlock> {
  if (von === nach) return {}
  const gemerkt: Partial<Record<LichtKi, string>> = { ...block.kiPrompte }
  if (block.prompt !== undefined) gemerkt[von] = block.prompt
  else delete gemerkt[von]
  const prompt = gemerkt[nach]
  delete gemerkt[nach]
  return {
    lichtKi: nach,
    prompt,
    kiPrompte: Object.keys(gemerkt).length ? gemerkt : undefined,
  }
}
/** A FLUX Klein: it refines each Blender picture („veredeln“), then Blender's light goes back on it. */
export function istFluxKi(ki: LichtKi): boolean {
  return ki !== "krea"
}
/** What „veredeln“ gets for this AI: its steps for the quality, and the model (FLUX.2 Klein is
    distilled – 4 steps, 8 for „Fein“). */
export function fluxVeredeln(ki: LichtKi, qualitaet: LichtQualitaet) {
  return ki === "flux2"
    ? { modell: "flux2", steps: qualitaet === "fein" ? 8 : 4 }
    : { steps: LICHT_QUALITAETEN[qualitaet].schritte }
}
/** Lichtstufen: an own picture size – each side in pixels, what Blender can render. */
export const LICHT_SEITE = { min: 256, max: 2048 } as const

/** An own shape at a resolution: the picture's size in pixels (sides a multiple of 8, like Blender). */
export function lichtPixel(
  verhaeltnis: [number, number],
  mp: number
): [number, number] {
  const [b, h] = verhaeltnis
  const breite = Math.sqrt((mp * 1_000_000 * b) / h)
  return [Math.floor(breite / 8) * 8, Math.floor((breite * h) / b / 8) * 8]
}
export type LichtQualitaet = keyof typeof LICHT_QUALITAETEN
export const LICHT_FORMATE = ["4:5", "2:3", "1:1", "16:9", "9:16"] as const
export type LichtFormat = (typeof LICHT_FORMATE)[number]
export const LICHT_VERGLEICHE = {
  uebereinander: "Übereinander",
  nebeneinander: "Nebeneinander",
  schieber: "Schieber",
} as const
export type LichtVergleich = keyof typeof LICHT_VERGLEICHE

export const AUSSCHNITTE = ["portraet", "closeup"] as const
export type Ausschnitt = (typeof AUSSCHNITTE)[number]
export type ModelLight = (typeof MODEL_LIGHTS)[number] | LichtStufe
export const MODEL_LIGHT_LABEL: Record<ModelLight, string> = {
  stufe1: "Führungslicht",
  stufe2: "+ Aufhelllicht",
  stufe3: "+ Streiflicht",
  stufe4: "+ Hintergrundlicht",
  studio: "Studio",
  hdr: "HDR aus dem Ordner",
  seitenlicht: "Seitenlicht",
  gegenlicht: "Gegenlicht",
  datei: "wie in der Datei",
}
export const MODEL_BACKGROUNDS = ["grau", "transparent", "datei"] as const
export type ModelBackground = (typeof MODEL_BACKGROUNDS)[number]
export const MODEL_FORMATS = ["4:5", "2:3", "1:1", "9:16", "16:9"] as const
export type ModelFormat = (typeof MODEL_FORMATS)[number]

/** What the bridge found in the .blend. */
export type ModelCheck = {
  ordner: string
  ordner_kurz: string
  blend: string
  blends: string[]
  objekte: {
    name: string
    typ: string
    rolle:
      | "person"
      | "kleidung"
      | "accessoire"
      | "umgebung"
      | "steuerung"
      | "licht"
      | "kamera"
    punkte?: number
    materialien?: string[]
    /** the piece's name for the tiles (ki_titel in the .blend, e.g. „Jacke“) */
    titel?: string
    /** colours the piece offers (ki_farben): tinted when rendering */
    farben?: { name: string; farbe: string }[]
    /** never left out (the bikini under the Professorin's suit) – Blender ignores hiding it */
    immer_an?: boolean
    /** only worn with this other piece (her blouse is an insert under the jacket) */
    nur_mit?: string
  }[]
  hdr: string | null
  rig: boolean
  repariert: { bild: string; war: string; jetzt: string }[]
  fehlt: string[]
  vorschau: string
  /** a small picture of each piece of clothing, accessory and surrounding alone: object name → file
      next to the preview (teile_vorschau in blender/modell_aufnahmen.py) */
  teile?: Record<string, string>
  /** the same pictures in the piece's colours: object name → "#rrggbb" → file */
  teile_farben?: Record<string, Record<string, string>>
  /** Auto-Rig Pro: the arms can hang down loosely (pose "locker") */
  arme_locker?: boolean
  /** a DAZ figure (Hendrik4K's Eight …): poses from the DAZ library fit it (daz_figur in Blender) */
  daz?: "Genesis 9" | "Genesis 8" | null
}

/** The groups of a model that can be switched off as a whole in the Blender-Modell block. */
export const MODEL_GROUPS = ["kleidung", "accessoire", "umgebung"] as const
export type ModelGroup = (typeof MODEL_GROUPS)[number]

/** Every object left out of the renders: the single ones and those of a group switched off. Sorted. */
export function modelHidden(choice: ModelChoice): string[] {
  const aus = new Set<string>(choice.aus ?? [])
  return [
    ...new Set([
      ...(choice.ausblenden ?? []),
      ...(choice.pruefung?.objekte ?? [])
        .filter((o) => aus.has(o.rolle))
        .map((o) => o.name),
    ]),
  ].sort()
}

/** The Blender-Modell block's choice: the folder, what is left out, and the shots to render. */
export type ModelChoice = {
  pfad: string
  blend?: string
  pruefung?: ModelCheck
  /** objects not rendered – e.g. the jacket, to show what is under it */
  ausblenden?: string[]
  /** colours of single pieces from the Vorlage (object name → "#rrggbb", see BlenderVorlage.farben) */
  farben?: Record<string, string>
  /** groups switched off as a whole (their single choices stay for switching on again) */
  aus?: ModelGroup[]
  /** "locker": the arms hang down instead of the A or T pose (only Auto-Rig Pro) */
  pose?: "locker"
  /** DAZ figures: a pose (.duf) from the DAZ library, its path under Bibliothek/DAZ/Inhalte */
  dazPose?: string
  /** DAZ figures: a face from blender/daz/mimik.json (its id) – used by the Goldener Workflow */
  mimik?: string
  /** the Vorlage from „Blender-Modelle“ it is linked to (lib/studio/blender-vorlagen.ts) */
  vorlage?: string
  /** which folder/file `pruefung` was read from ("<pfad>/<blend>") – a Vorlage that changed them reads anew */
  pruefKey?: string
  /** the pose was set in the block itself (it belongs to the scene): the Vorlage's pose does not replace it */
  poseEigen?: boolean
  /** a Tutorial's model chosen by file before the Vorlagen (version 15): the block links itself once
      to the Vorlage of that file (see vorlageFuer in lib/studio/blender-vorlagen.ts) */
  vorlageSuchen?: boolean
  /** where the little blocks "Im Bild" and "Pose" beside the block were moved to (canvas units) */
  knoten?: Partial<Record<"imbild" | "pose" | "mimik", [number, number]>>
  /** a little block unlinked from the block (chain icon, Hendrik 19.11.2026): where the block stood when
      it was unlinked or the little block last moved – from there it keeps its own place on the canvas */
  knotenFrei?: Partial<Record<"imbild" | "pose" | "mimik", [number, number]>>
  /** 2: `knoten` counts from one shared place left of the block (each little block on its own, Hendrik
      20.11.2026); before, the little blocks stood in a column, each under the one before */
  knotenLage?: 2
  winkel?: number[]
  abstaende?: ModelDistance[]
  hoehen?: ModelHeight[]
  lichter?: ModelLight[]
  hintergrund?: ModelBackground
  format?: ModelFormat
  qualitaet?: "schnell" | "fein"
}

export type ModelShot = {
  winkel: number
  hoehe: ModelHeight
  abstand: ModelDistance
  licht: ModelLight
}

/** Every angle × distance × height × light – one picture each, in this order. */
export function modelShots(choice: ModelChoice): ModelShot[] {
  const shots: ModelShot[] = []
  for (const licht of choice.lichter?.length ? choice.lichter : ["studio" as const])
    for (const abstand of choice.abstaende?.length ? choice.abstaende : ["ganz" as const])
      for (const hoehe of choice.hoehen?.length ? choice.hoehen : ["auge" as const])
        for (const winkel of choice.winkel?.length ? choice.winkel : [0])
          shots.push({ winkel, hoehe, abstand, licht })
  return shots
}

/** What the renders depend on – changed, the next run renders anew; the same, the pictures stay. */
export function modelKey(choice: ModelChoice): string {
  return JSON.stringify([
    choice.pfad,
    choice.blend ?? choice.pruefung?.blend,
    modelHidden(choice),
    modelShots(choice),
    ...(choice.pose ? [choice.pose] : []),
    ...(choice.dazPose ? [choice.dazPose] : []),
    ...(choice.mimik ? [{ mimik: choice.mimik }] : []),
    ...(choice.farben ? [choice.farben] : []),
    choice.hintergrund ?? "grau",
    choice.format ?? "4:5",
    choice.qualitaet ?? "schnell",
  ])
}

/** How a Shots line becomes a camera: the words that count (German and English). The first rule that
    matches wins – a close-up of a button is a detail, not a full shot. */
const SHOT_DISTANCE: [ModelDistance, RegExp][] = [
  ["detail", /detail|close.?up|makro|macro|nahaufnahme|knopf|kn(ö|oe)pfe|button|stoff|naht|n(ä|ae)hte|tasche|kragen|revers|(ä|ae)rmel|manschette|struktur|muster/i],
  ["nah", /portr(ä|ae)t|portrait|gesicht|kopf|face|head|brust|schulter|nah\b|nahe/i],
  ["halbnah", /halbnah|halbtotale|h(ü|ue)fte|taille|oberk(ö|oe)rper|medium|waist|amerikanisch/i],
  ["ganz", /fern|totale|ganzk(ö|oe)rper|ganze figur|full|weit|wide|long shot|von kopf bis fu(ß|ss)/i],
]
const SHOT_ANGLE: [number, RegExp][] = [
  [180, /hinten|r(ü|ue)cken|back|von hinten|behind/i],
  [-45, /schr(ä|ae)g links|links schr(ä|ae)g|dreiviertel links/i],
  [45, /schr(ä|ae)g|dreiviertel|3\/4|three.?quarter/i],
  [-90, /von links|links|left/i],
  [90, /von rechts|rechts|seitlich|seite|profil|side|right/i],
]
const SHOT_HEIGHT: [ModelHeight, RegExp][] = [
  ["oben", /von oben|vogel|high.?angle|aufsicht|top.?down/i],
  ["unten", /von unten|frosch|low.?angle|untersicht|heroisch/i],
]
const SHOT_LIGHT: [ModelLight, RegExp][] = [
  ["gegenlicht", /gegenlicht|backlight|silhouette|rim/i],
  ["seitenlicht", /seitenlicht|dramatisch|dramatic|low.?key|schatten/i],
]

export function shotFromText(text: string): ModelShot {
  const pick = <T>(rules: [T, RegExp][], fallback: T) =>
    rules.find(([, words]) => words.test(text))?.[0] ?? fallback
  return {
    abstand: pick(SHOT_DISTANCE, "ganz" as ModelDistance),
    winkel: pick(SHOT_ANGLE, 0),
    hoehe: pick(SHOT_HEIGHT, "auge" as ModelHeight),
    licht: pick(SHOT_LIGHT, "studio" as ModelLight),
  }
}

/** "Stoff-Detail · schräg rechts · Augenhöhe" – what the camera will do, under each Shots line. */
export function shotLabel(shot: ModelShot) {
  return [
    MODEL_DISTANCE_LABEL[shot.abstand],
    MODEL_ANGLE_LABEL[shot.winkel],
    MODEL_HEIGHT_LABEL[shot.hoehe],
    ...(shot.licht === "studio" ? [] : [MODEL_LIGHT_LABEL[shot.licht]]),
  ].join(" · ")
}

/** The Shots lines that count – empty ones are left out. */
export function shotTexts(block: { shots?: string[] }) {
  return (block.shots ?? []).map((s) => s.trim()).filter(Boolean)
}

/** "Prompt-Treue" → how close FLUX.2 Klein stays to the render (the bridge's VEREDELN_NAEHE). */
export function naeheOfTreue(treue: number): Naehe {
  return treue < 0.25 ? "sehr nah" : treue < 0.5 ? "nah" : treue < 0.75 ? "locker" : "frei"
}

/** "Fotorealismus" → Krea 2's strength for the second pass, 0 when it is off. */
export function kreaOfRealismus(realismus: number) {
  return realismus < 0.05 ? 0 : Math.round((0.15 + 0.35 * realismus) * 100) / 100
}

/** What the bridge answers for finished renders. */
export type ModelRenderResult = {
  id: string
  /** url: the render in its room (or before its colour); roh: the figure alone (transparent) */
  bilder: (ModelShot & { url: string; roh?: string })[]
  geraet: string
  sekunden: number
  ordner: string
  repariert: { bild: string; war: string; jetzt: string }[]
  fehlt: string[]
}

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
  /** „00 Vergleich.jpg“ of the folder (Licht-, Brennweiten-, … studio), shown big on a click */
  vergleich?: string | null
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
  art: "studio" | "schnitt" | "kleidung3d" | "modell"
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
  /** a block holding several pictures, pulled wider at its right edge (otherwise its kind's width) */
  w?: number
  /** Raum or Sammelordner with the picture menu of the AI Studio (Runde 3): its own width, pulled at a
      corner – the wide one of the menu when not set; `w` stays the width of „Eigene Bilder“ */
  wBild?: number
  /** Werbe-Szene: the new background; Video: what happens in the clip; Sammelordner: what its
      pictures show; Fotoserie: light, mood and small things for every picture */
  prompt?: string
  /** Sammelordner: its picture is made from the words ("beschreiben") or it holds own photos */
  quelle?: Quelle
  /** Sammelordner "beschreiben": how close the picture stays to the words – 0 Gemma adds freely,
      1 only the words, translated (0.5 if not set) */
  textnaehe?: number
  /** Sammelordner "beschreiben": the picture's shape ("3D": like the 3D views, the default) and size */
  format?: Format
  aufloesung?: Aufloesung
  /** Szenen: one scene per line – each makes a picture */
  scenes?: string
  /** Szenen: a reference pose per scene, in the order of the lines (empty lines left out) – the
      person takes the pose of the figure in that picture */
  posen?: (string | null)[]
  /** Szenen and Shots („Blender-Pose“): each pose photo's grey mannequin (photo → mannequin) – only the posture goes into a
      scene, not the face or the clothes of the photo; made once, kept for the next run */
  puppen?: Record<string, string>
  /** Sammelordner "Ambiente": changes the place once before the scenes ("Herbst") – the picture
      with the change goes into every scene; empty: the original goes through */
  anpassen?: string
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
  /** Schnittmuster: the slider "Standard | Körpermaße" – on: the measures above count, off: the average
      body (the measures stay saved). Not set: on when there are measures. */
  eigeneMasse?: boolean
  naht?: number
  /** 3D-Kleidung: the fabric per kind of garment (the bridge has a default for each) */
  stoffe?: Partial<Record<GarmentKind, FabricChoice>>
  /** Blender-Modell: the folder and what is left out */
  modell?: ModelChoice
  /** Blender-Modell (Hendrik 22.11.2026, Runde 4 Punkt 9): the people hidden in this flow's block with
      „Ausblenden“ – they wait in its „Archiv“ over „Vorlage wählen“ (only this flow, not the others) */
  personenAus?: string[]
  /** Shots: one picture per entry, in this order */
  shots?: string[]
  /** Shots: how freely the picture model follows the words (0 stays at the render, 1 free) */
  treue?: number
  /** Shots: a second pass with Krea 2 that makes a coarse figure realistic (0 off) */
  realismus?: number
  /** Shots (AI Studio, 21.11.2026): „Blender-Modell“ renders the doll (not set), „AI-Modell“ paints
      every shot from the KI-Person (lib/studio/shots-ki.ts) */
  shotsModell?: ShotsModellArt
  /** Shots with „AI-Modell“: the pose from the words (not set) or a DAZ pose per shot */
  shotsPose?: ShotsPoseArt
  /** Shots with „Blender-Pose“: each shot's DAZ pose, in the order of the shots (null: none) */
  shotPosen?: (ShotPose | null)[]
  /** Shots (Hendrik 22.11.2026, AI Studio): pose and face of the Blender figure are inputs of the Shots,
      not of the Blender-Modell – each with its switch „übernehmen“. Not set: as the Blender-Modell
      had them (flows saved before keep their choice, see shotsFigur in lib/studio/shots-ki.ts). */
  shotsFigurPose?: { an: boolean; dazPose?: string; locker?: boolean }
  shotsFigurMimik?: { an: boolean; mimik?: string }
  /** Shots with „AI-Modell“ (Hendrik 22.11.2026): the shots build on each other – shot 1's picture
      goes along with every later shot, so the scene stays (not set: on; false: off) */
  shotsKette?: boolean
  /** Shots (Runde 3, Hendrik 22.11.2026): the picture model chosen at the top of the block, like the
      Lichtstudio – FLUX 3 Klein when not set (lib/studio/shots-ki.ts, shotsKi) */
  shotsKi?: LichtKi
  /** Lichtstufen: head and shoulders or the head alone (old runs; the block now always shows Porträt) */
  ausschnitt?: Ausschnitt
  /** Lichtstufen: how fine – Entwurf/Normal (EEVEE) or Fein (Cycles); the AI takes more steps for finer */
  lichtQualitaet?: LichtQualitaet
  /** Lichtstufen: the shape and size of the pictures – the same for Blender and the AI */
  lichtFormat?: LichtFormat
  lichtMp?: 1 | 2
  /** Lichtstufen: an own size in pixels [width, height] – takes the place of format and resolution */
  lichtGroesse?: [number, number]
  /** Lichtstufen: an own shape [width, height] (e.g. 3 : 4) – takes the place of the format, the
      resolution stays */
  lichtVerhaeltnis?: [number, number]
  /** Lichtstufen: the AI for the photos (FLUX 3 Klein when not set) */
  lichtKi?: LichtKi
  /** Lichtstufen and Vergleich (Runde 6): the own prompt of each AI not chosen now – switching back
      brings it back (kiWechselPatch); `prompt` holds the one of the AI chosen */
  kiPrompte?: Partial<Record<LichtKi, string>>
  /** Lichtstufen, Shots and the picture menus of the AI Studio (Hendrik 22.11.2026): the settings of
      each picture model changed by hand, by the model's key in the block (Lichtstufen: its LichtKi,
      Shots: „blender“ / „ki“, picture menus: the model's id) – what is missing runs at the standard */
  kiWerte?: Record<string, Record<string, string | number | boolean>>
  /** Lichtstufen: how the Blender pictures and the AI photos are compared */
  vergleich?: LichtVergleich
  /** Lichter: where each lamp of the Lichtstufen stands (licht-setup.ts), standard when missing */
  lichter?: LichtSetup
  /** Vergleich (Studio-Reihe): which series it shows and the choices made in it (see studio-reihen.ts) */
  reihe?: ReiheId
  reiheWahl?: Record<string, string>
  /** Kamera wandert (metres from the person) / Objektiv wechselt (mm): the points on the bar */
  kameraPunkte?: number[]
  /** Vergleich (Brennweiten-Studio): its two camera series chained – the same focal lengths in both,
      a point moved in one moves its partner (see kamera-kette.ts) */
  kameraKette?: boolean
  /** Kamera wandert, chained: which of its points is chosen – the Objektiv block sets that one's
      focal length (see kamera-kette.ts) */
  kettenWahl?: number
  /** Blende (Tiefenschärfe-Studio): the f-number of each picture, null = without depth of field */
  blenden?: (number | null)[]
  /** Kameraposition (Tutorial Kameraposition): the camera's tilt on the arc around the eyes for each of
      the pictures (2 to 6), whole degrees, + from above (see reihen/position.ts) */
  kameraBogen?: number[]
  /** Kameraposition: how far the cameras may go on the arc, [min, max] in degrees (unset: −60 … +75) */
  kameraGrenzen?: [number, number]
  /** Raum: switched off – the figure stands before a plain colour */
  raumAus?: boolean
  /** Kamera & Schärfe (Shooting): one camera per shot (read with kameraStandLesen) and the one shown */
  kameraStaende?: KameraStand[]
  kameraAktiv?: number
  /** Stil & Ersetzen (Shooting): the look in words and one replacement per line */
  stilText?: string
  ersetzenText?: string
  /** Raum switched off: its colour (#rrggbb, white if not set) */
  farbe?: string
  /** Raum: the chosen example room (its file name) – an own picture (image) takes its place */
  raumBeispiel?: string
  /** Raum (Hendrik 22.11.2026): „Beschreiben“ – its picture comes from the picture menu (model, words,
      format) like a KI-Bild, with the archive (kiBilder); not set: „Eigene Bilder“ (examples, an own
      picture or „Einfarbig“) */
  raumQuelle?: "beschreiben"
  /** KI-Bild (AI Studio): what it paints – Person if not set */
  kiArt?: KiBildArt
  /** KI-Bild (Hendrik 26.11.2026): „Eigene Bilder“ – it gives on its own pictures (`images`, in
      order) instead of painting; not set: „Beschreiben“ (the model paints, the archive) */
  kiQuelle?: "fotos"
  /** KI-Bild: the picture model (FLUX 3 Klein if not set or gone) */
  kiModell?: string
  /** KI-Bild: its shape (the kind's own if not set) and size (1 MP if not set) */
  kiFormat?: string
  kiGroesse?: string
  /** KI-Bild: every picture it made, newest first – the big one and the archive (lib/studio/ki-bild.ts) */
  kiBilder?: KiBildEintrag[]
  /** KI-Bild: the big, chosen picture (its URL) – the newest if not set */
  kiGross?: string
  /** Figur (Charakter-Sheet) „Beschreiben“ and KI-Bild: pictures that go with the words as Vorlagen (a face, a dress …) */
  referenzen?: string[]
  /** Nahaufnahmen (Charakter-Sheet): the ready prompt the fields follow („Wie Vorlage“ if not set) */
  vorlage?:
    | "Wie Vorlage"
    | "Fotorealistisch"
    | "Anime"
    | "3D-Animationsfilm"
    | "Comic"
    | "Aquarell-Skizze"
  /** Nahaufnahmen: the fields switched off (ids of CHARAKTER_KACHELN) */
  felderAus?: string[]
  /** Nahaufnahmen (26.11.2026): the figure's own details Gemma found on the start picture (they replace
      Hände, Kleidung, Schuhe) – and which start picture they belong to */
  details?: { id: string; titel: string; motiv: string }[]
  detailsVon?: string
  /** Shot-Planer (08.12.2026): die Plätze des Blatts mit Kamera, Lage und Bildern (lib/studio/shot-planer.ts) –
      nicht gesetzt: die acht Standard-Plätze; und der gewählte Platz (seine id) */
  planShots?: PlanShot[]
  planAktiv?: string
  /** Shot-Planer „Blatt fertigstellen“: die Figur in Worten (geht in jeden Prompt) und das zuletzt fertige Blatt (URL) */
  planFigur?: string
  planBlatt?: string
  /** Nahaufnahmen: a field rolled anew with the dice keeps its own random value */
  feldSeeds?: Record<string, number>
  /** Nahaufnahmen (Runde 5b V6): own words per field – they go with the field's text to the AI */
  feldTexte?: Record<string, string>
  /** Nahaufnahmen (Runde 5b V6): own close-ups – named, described, maybe circled red on the start
      picture (the circle's part of the picture goes with it as a Vorlage). Results under „eigen-<id>“. */
  nahEigen?: NahEigen[]
  result?: {
    bild?: string
    text?: FabricProfile
    pattern?: PatternResult
    mappe?: FolderResult
    kleidung3d?: Garment3dResult
    /** Blender-Modell: the renders, and what they were made from (see modelKey) */
    modell?: ModelRenderResult
    modellKey?: string
    /** Shots: the photo of the whole figure every other shot takes the person from */
    anker?: string
    /** Lichtstufen: Krea 2's strength the pictures were made with (0: the renders as they are) */
    krea?: number
    /** Lichtstufen: which AI made the photos, and how (photos made otherwise are not carried on) */
    kiKey?: string
    /** Lichtstufen: the project the pictures went into – „Neu rendern“ adds the new photos there
        (comfy-bruecke.py, projekt_ergaenzen) instead of making another one */
    projekt?: string
    /** Vergleich (Brennweiten-Studio): which series the pictures are, in their order, how many each */
    reiheAufbau?: { teil: string; anzahl: number }[]
    /** Video: the clip */
    video?: string
    /** Fotoserie: one photo per 3D view, in their order (also while it is still at work) */
    bilder?: string[]
    /** Fotoserie: what it was made from (for the project's ZIP) */
    protokoll?: SeriesLog
    /** Sammelordner "beschreiben": Gemma's wording of the picture (German) and what it was made
        from (words and settings – changed, the picture is made anew on the next run) */
    beschreibung?: { text: string; aus: string; hinweis?: string }
    /** Nahaufnahmen (Charakter-Sheet): each field's picture by its id, and the start picture they came from */
    felder?: Record<string, string>
    startbild?: string
    /** Charakter-Sheet: the project the sheet was put into (Ergebnisse/Workflows/Charakter-Sheet) */
    ordner?: { projekt: string; ablage: string }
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
export type FlowPreset =
  | "schneiderei"
  | "anprobe"
  | "fotoserie"
  | "photoshoot"
  | "lichtstudio"
  | "goldener"
  | "charakter"
  | "shooting"
  | StudioPreset


/** What the Fashion-Werkstatt is called on screen (Hendrik 26.11.2026, Runde 5 Punkt 24: its
    pattern AI ChatGarment comes partly from the Max-Planck-Institut für Intelligente Systeme) – the
    ids („schneiderei“, „fashion“ …) stay. */
export const FASHION_NAME = "Fashion Max Planck"

/** An own close-up of the Charakter-Sheet (Runde 5b V6): a circle on the start picture (0 … 1 of its
    width and height: middle and radii) marks what it shows. */
export type NahEigen = {
  id: string
  name: string
  text?: string
  kreis?: { x: number; y: number; rx: number; ry: number }
}
/** What the Charakter-Sheet workflow is called on screen (Runde 5b V5) – ids and folders stay. */
export const CHARAKTER_NAME = "Character Sheet Pro"

export const FLOWS: { id: FlowPreset; title: string; hint: string }[] = [
  {
    id: "shooting",
    title: "Shooting",
    hint: "Ein Fotoshooting in fünf Bausteinen: Person, Raum, Kamera & Schärfe (eine Kamera je Shot, live als Skizze), Stil & Ersetzen – und die Shots, die alles zu Fotos rechnen.",
  },
  {
    id: "schneiderei",
    title: FASHION_NAME,
    hint: "Kleidung von einem Foto für die Schneiderei aufbereiten: Stoff-Steckbrief, Schnittmuster, auf Wunsch 3D-Kleidung und die Schneider-Mappe.",
  },
  {
    id: "anprobe",
    title: "Webshop → Anprobe",
    hint: "Ein Kleidungsstück aus dem Webshop an einer echten Person zeigen.",
  },
  {
    id: "photoshoot",
    title: "Photoshoot",
    hint: "Person, Kleidung und Ambiente vorgeben und Szenen aufschreiben – am Ende Bilder derselben Person am selben Ort, zum Beispiel „läuft durch den Park“, „kniet im Gras“.",
  },
  {
    id: "fotoserie",
    title: "3D → Fotoserie",
    hint: "Aus 3D-Ansichten (z. B. CLO 3D) eine Fotoserie machen – Model, Kleidung und Raum bleiben in jedem Bild gleich.",
  },
  {
    id: "charakter",
    title: CHARAKTER_NAME,
    hint: "Eine Figur von allen Seiten: Fotos hineinziehen oder die Person beschreiben – daraus entstehen sieben Nahaufnahmen (Seite, vorne, hinten, Gesicht, Hände, Kleidung, Schuhe), ein Blatt und ein Ordner mit allem.",
  },
  {
    id: "lichtstudio",
    title: "Lichtstudio",
    hint: "Eine 3D-Figur aus Blender Schritt für Schritt belichten: Führungslicht, dazu Aufhelllicht, Streiflicht und Hintergrundlicht – vier Bilder nebeneinander, als Porträt oder Close-up, auf Wunsch fotorealistisch.",
  },
  {
    id: "brennweitenstudio",
    title: "Brennweitenstudio",
    hint: "Kleine gegen große Brennweite an einer Blender-Figur: was Weitwinkel und Tele mit Gesicht, Perspektive und Hintergrund machen – jeweils Blender und darunter fotorealistisch.",
  },
  {
    id: "einstellungsstudio",
    title: "Einstellungs-Studio",
    hint: "Die Einstellungsgrößen von der Totale bis zur Nahaufnahme an einer Blender-Figur – jeweils Blender und darunter fotorealistisch.",
  },
  {
    id: "tiefenschaerfestudio",
    title: "Schärfentiefestudio",
    hint: "Mit gegen ohne Schärfentiefe, Fokus auf den Augen – die Figur im Raum, jeweils Blender und darunter fotorealistisch.",
  },
  {
    id: "positionsstudio",
    title: "Kamerapositionsstudio",
    hint: "Aufsicht, Augenhöhe und Untersicht: wie die Kamerahöhe die Wirkung einer Person verändert – jeweils Blender und darunter fotorealistisch.",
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

/** Finished workflows that ship with the studio: every browser shows them (version 4 adds them to
    saved workshops that lack them) – nobody has to make them by hand with "+" first. The
    "Photoshoot" was one of them until 19.11.2026 (see RETIRED). */
const BUILT_IN_ENTRIES: WorkshopEntry[] = [
  {
    id: "lichtstudio",
    title: "Lichtstudio",
    icon: "sun",
    preset: "lichtstudio",
  },
]

/** The professor's teaching studios (version 5 adds them to saved workshops that lack them) –
    Einstellungs- and Positions-Studio wait under "Abgelegt" since 19.11.2026 (see SHELVED_NOW). */
const STUDIO_ENTRIES: WorkshopEntry[] = [
  {
    id: "brennweitenstudio",
    title: "Brennweitenstudio",
    icon: "zoom",
    preset: "brennweitenstudio",
  },
  {
    id: "einstellungsstudio",
    title: "Einstellungs-Studio",
    icon: "frame",
    preset: "einstellungsstudio",
    hidden: true,
  },
  {
    id: "tiefenschaerfestudio",
    title: "Schärfentiefestudio",
    icon: "aperture",
    preset: "tiefenschaerfestudio",
  },
  {
    id: "positionsstudio",
    title: "Kamerapositionsstudio",
    icon: "angle",
    preset: "positionsstudio",
    hidden: true,
  },
]

/** Hendrik's own, most important workflow (19.11.2026): Blender-Modell (a Vorlage of „Blender-Modelle“:
    DAZ figure, clothes, hair) → Pose → Raum → Kamera → Position → Licht → Blender-/KI-Render, as
    blocks on the canvas (version 14; before that a page of its own). */
const GOLDEN_ENTRY: WorkshopEntry = {
  id: "goldener-workflow",
  // „Blender Studio“ since 21.11.2026 (Hendrik); the id stays
  title: "Blender Studio",
  icon: "crown",
  preset: "goldener",
}

/** „Blender-Modelle“ (Hendrik 19.11.2026): the persons and their Vorlagen – dressed once, every
    Blender-Modell block picks one (components/studio/blender-modelle.tsx). A page of its own, not a
    canvas; it cannot be deleted (sidebar.tsx). */
export const BLENDER_MODELLE_ID = "blender-modelle"
/** „Modelle Kleiderschrank“ since Runde 6 (Hendrik 26.11.2026, version 24); the id stays */
export const KLEIDERSCHRANK_NAME = "Modelle Kleiderschrank"
const BLENDER_MODELLE_ENTRY: WorkshopEntry = {
  id: BLENDER_MODELLE_ID,
  title: KLEIDERSCHRANK_NAME,
  icon: "user",
}

/** „Charakter-Sheet“ (Hendrik 19.11.2026): the detailed character sheet as a workflow – Figur (photos or
    described, with Vorlagen), seven close-ups made one by one, sheet + folder. Blocks on the canvas since
    version 18 (presetFlow("charakter")); the icon is the Charakter-Sheet tool's (IdCard). */
export const CHARAKTER_ID = "charakter-sheet"
/** Shooting (Hendrik 02.12.2026): Person, Raum, Kamera & Schärfe, Stil and the Shots – version 25. */
export const SHOOTING_ID = "shooting"
const SHOOTING_ENTRY: WorkshopEntry = {
  id: SHOOTING_ID,
  title: "Shooting",
  icon: "camera",
  preset: "shooting",
}
const CHARAKTER_ENTRY: WorkshopEntry = {
  id: CHARAKTER_ID,
  title: CHARAKTER_NAME,
  icon: "idcard",
  preset: "charakter",
}

/** Hendrik's order of the workflows (18.11.2026): the Fashion-Werkstatt, then the professor's
    studios; what is not in it keeps its place behind them. The Goldene Workflow comes first. */
const ENTRY_ORDER = [
  SHOOTING_ID,
  "goldener-workflow",
  BLENDER_MODELLE_ID,
  CHARAKTER_ID,
  "schneiderei",
  "lichtstudio",
  ...STUDIO_PRESETS,
] as readonly string[]

/** The four Tutorials (Licht, Brennweite, Tiefenschärfe, Kameraposition): their figure comes from a
    Vorlage of „Blender-Modelle“ like in the Goldener Workflow (Hendrik 19.11.2026, version 15). */
const TUTORIAL_FIGUREN: readonly string[] = [
  "lichtstudio",
  "brennweitenstudio",
  "tiefenschaerfestudio",
  "positionsstudio",
]
/** Is this saved flow one of the Tutorials (by its recipe)? */
function istTutorial(state: Partial<FlowState>, key: string): boolean {
  const preset = state.entries?.find((e) => e.id === key)?.preset ?? key
  return TUTORIAL_FIGUREN.includes(preset)
}

/** Workflows put away with the clean-up of 18.11.2026 – under "Abgelegt", nothing deleted. */
const SHELVED = ["anprobe", "fotoserie", "photoshoot"]

/** The clean-up of 19.11.2026 (Hendrik): the teaching studios were called "Tutorial …" – a name
    changed by hand since stays as it is. Since 22.11.2026 straight to their studio names (STUDIO_NAMEN). */
const RENAMED: Record<string, [from: string, to: string]> = {
  lichtstudio: ["Licht-Studio", "Lichtstudio"],
  brennweitenstudio: ["Brennweiten-Studio", "Brennweitenstudio"],
  tiefenschaerfestudio: ["Tiefenschärfe-Studio", "Schärfentiefestudio"],
}

/** Hendrik 22.11.2026 (version 21): the Tutorials are studios again, in one word – „Tutorial Licht“ →
    „Lichtstudio“, „Tutorial Brennweite“ → „Brennweitenstudio“, „Tutorial Tiefenschärfe“ →
    „Schärfentiefestudio“, „Tutorial Kameraposition“ → „Kamerapositionsstudio“. By the recipe, so a copy
    made with „+“ is renamed too; a name without „Tutorial“ (given by hand) stays. */
const STUDIO_NAMEN: Record<string, string> = {
  lichtstudio: "Lichtstudio",
  brennweitenstudio: "Brennweitenstudio",
  tiefenschaerfestudio: "Schärfentiefestudio",
  positionsstudio: "Kamerapositionsstudio",
}
const ALTE_STUDIO_NAMEN = new Set([
  "Licht-Studio",
  "Brennweiten-Studio",
  "Tiefenschärfe-Studio",
  "Positions-Studio",
])
/** the four names as the sidebar showed them – also renamed when the recipe is unknown */
const TUTORIAL_TITEL: Record<string, string> = {
  "Tutorial Licht": "Lichtstudio",
  "Tutorial Studio": "Lichtstudio",
  "Tutorial Brennweite": "Brennweitenstudio",
  "Tutorial Tiefenschärfe": "Schärfentiefestudio",
  "Tutorial Kameraposition": "Kamerapositionsstudio",
}
function studioName(entry: WorkshopEntry): WorkshopEntry {
  const neu = STUDIO_NAMEN[entry.preset ?? entry.id]
  if (
    neu &&
    (/^Tutorial\b/.test(entry.title) || ALTE_STUDIO_NAMEN.has(entry.title))
  )
    return { ...entry, title: neu }
  const nachTitel = TUTORIAL_TITEL[entry.title]
  return nachTitel ? { ...entry, title: nachTitel } : entry
}

/** …the Einstellungs- and Positions-Studio go under "Abgelegt" (one shown again by hand since –
    hidden: false – stays shown)… */
const SHELVED_NOW = ["einstellungsstudio", "positionsstudio"]

/** …and the old try-on, photo series and photoshoot workflows leave "Abgelegt" for good. What they
    made stays: under "Alle Projekte" and in Ergebnisse/Workflows on the disk. */
function retired(entry: WorkshopEntry): boolean {
  return (
    !!entry.hidden &&
    (SHELVED.includes(entry.id) || /^Photoshoot (Test|Fotoset)$/.test(entry.title))
  )
}

/** The clean-up of 19.11.2026 on saved workflows (version 7) – also when a window still open from
    before wrote the old state back (it saves as version 6): every step finds its work done then. */
function tidy(state: Partial<FlowState>) {
  if (!state.entries) return
  const gone = new Set(state.entries.filter(retired).map((e) => e.id))
  state.entries = state.entries
    .filter((e) => !gone.has(e.id))
    .map((e) => {
      const rename = RENAMED[e.id]
      const named =
        rename && e.title === rename[0] ? { ...e, title: rename[1] } : e
      return SHELVED_NOW.includes(e.id) && e.hidden === undefined
        ? { ...named, hidden: true, pinned: false }
        : named
    })
  if (state.flows) for (const id of gone) delete state.flows[id]
}

const DEFAULT_ENTRIES: WorkshopEntry[] = sortEntries([
  SHOOTING_ENTRY,
  GOLDEN_ENTRY,
  BLENDER_MODELLE_ENTRY,
  CHARAKTER_ENTRY,
  {
    id: "schneiderei",
    title: FASHION_NAME,
    icon: "ruler",
    preset: "schneiderei",
  },
  ...BUILT_IN_ENTRIES,
  ...STUDIO_ENTRIES,
])

/** The clean-up of 18.11.2026: the old try-on, photo series and photoshoot entries go under
    "Abgelegt" (pinned ones stay), "Foto → Schneiderei" is called "Fashion-Werkstatt". */
function shelve(entries: WorkshopEntry[]): WorkshopEntry[] {
  return entries.map((e) =>
    e.id === "schneiderei" && e.title === "Foto → Schneiderei"
      ? { ...e, title: FASHION_NAME }
      : !e.pinned &&
          (SHELVED.includes(e.id) || /^Photoshoot (Test|Fotoset)$/.test(e.title))
        ? { ...e, hidden: true }
        : e
  )
}

/** Hendrik's order first (ENTRY_ORDER), every other entry after them in its own order. */
function sortEntries(entries: WorkshopEntry[]): WorkshopEntry[] {
  const rank = (e: WorkshopEntry) => {
    const i = ENTRY_ORDER.indexOf(e.id)
    return i < 0 ? ENTRY_ORDER.length : i
  }
  return entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
    .map(({ e }) => e)
}

/** set after the first load of the saved workshop – see merge in useFashionFlows */
let hydratedOnce = false

/** The Fashion-Werkstatt row itself: its name, where it sits and whether its entries show. */
export type WorkshopMain = {
  title: string
  /** "Anheften": right under Home (otherwise below this PC's areas) */
  pinned: boolean
  /** "Ablegen": its entries folded in – only the row itself shows */
  hidden: boolean
}

const COL = 285

/** How much room a Kamera block of the Brennweiten-Studio takes above the next (its height and a gap). */
const KAMERA_HOEHE = 440

/** How much room the Lichter block takes above the Lichtstufen (its height and a gap). */
const LICHTER_HOEHE = 470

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

/** Shot-Planer im Character Sheet Pro: die Blender-Figur und der Planer, eine Zeile unter den Fotos. */
const SHOT_MODELL_ID = "shotmodell"
const SHOT_PLANER_ID = "shotplaner"
const SHOT_ZEILE_Y = 1150
function shotPlanerBloecke(y = SHOT_ZEILE_Y): FlowBlock[] {
  return [
    block(SHOT_MODELL_ID, "blendermodell", 0, y),
    block(SHOT_PLANER_ID, "chshots", 0, y, { x: 24 + 304 + 96 }),
  ]
}

/** Ein gespeichertes Character Sheet Pro ohne Shot-Planer bekommt ihn (Version 27): eine eigene Zeile
    unter allem, was schon da ist – der Weg über Fotos bleibt, wie er war. */
export function withShotPlaner(flow: Flow): Flow {
  if (flow.blocks.some((b) => b.kind === "chshots")) return flow
  if (flow.blocks.some((b) => b.id === SHOT_MODELL_ID || b.id === SHOT_PLANER_ID)) return flow
  const y = Math.max(SHOT_ZEILE_Y, ...flow.blocks.map((b) => b.y + 1100))
  return {
    ...flow,
    blocks: [...flow.blocks, ...shotPlanerBloecke(y)],
    links: [...flow.links, link(SHOT_MODELL_ID, SHOT_PLANER_ID, "modell")],
  }
}

export function presetFlow(id: FlowPreset | undefined): Flow {
  if (id === "schneiderei")
    return {
      // one photo feeds the blocks side by side; the folder collects them. The photo itself goes
      // into the folder: the AI "Fashion-Sheet" of "Kleidung herauslösen" is not part of the recipe
      // any more (the professor found such pictures unrealistic) – the block stays in the list
      blocks: [
        block("foto", "person", 0, 170),
        block("stoff", "steckbrief", 1, 24),
        block("schnitt", "schnittmuster", 1, 330),
        // optional and slow (minutes on the processor): there, but switched off
        block("drei", "kleidung3d", 2, 330, { off: true }),
        block("mappe", "mappe", 3, 170),
      ],
      links: [
        // the fabric shows best on the real photo
        link("foto", "stoff", "bild"),
        // ChatGarment learned from photos of people wearing the clothes
        link("foto", "schnitt", "bild"),
        link("foto", "mappe", "bild"),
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
  if (id === "photoshoot")
    return {
      // the same three Sammelordner as the photo series, without 3D views: scenes written as words
      blocks: [
        block("person", "sammelordner", 0, 24, { name: "Person" }),
        block("outfit", "sammelordner", 0, 444, { name: "Kleidung" }),
        block("ort", "sammelordner", 0, 864, { name: "Ambiente" }),
        // the person becomes a sheet (front, side, back), which stands for her in every scene
        block("set", "fotoset", 1, 24),
        block("szenen", "szenen", 2, 300, {
          scenes: "geht durch den Park\nkniet im Gras\numarmt einen Baum",
          format: "3:4",
          aufloesung: "1 MP",
        }),
      ],
      links: [
        link("person", "set", "person"),
        link("outfit", "set", "kleidung"),
        link("set", "szenen", "person"),
        link("outfit", "szenen", "kleidung"),
        link("ort", "szenen", "raum"),
      ],
    }
  if (id === "brennweitenstudio")
    return {
      // the figure on the left, the two settings blocks in the middle (orange links), the
      // Vergleich with both series on the right
      blocks: [
        block("figur", "blendermodell", 0, 24),
        block("wandert", "kamerawandert", 1, 24, { x: 24 + 304 + 96 }),
        block("objektiv", "objektivwechsel", 1, 24 + KAMERA_HOEHE, {
          x: 24 + 304 + 96,
        }),
        // right of Objektiv wechselt, which is wider (its person big on the right)
        block("reihe", "studioreihe", 2, 24, {
          x: 24 + 304 + 96 + 424 + 96,
          reihe: "brennweite",
        }),
      ],
      links: [
        link("figur", "reihe", "modell"),
        link("wandert", "reihe", "wandert"),
        link("objektiv", "reihe", "objektiv"),
      ],
    }
  if (id === "tiefenschaerfestudio")
    return {
      // the figure on the left, the Blende in the middle (orange link), the Vergleich on the right
      blocks: [
        block("figur", "blendermodell", 0, 24),
        block("blende", "blende", 1, 24, { x: 24 + 304 + 96 }),
        block("reihe", "studioreihe", 2, 24, {
          x: 24 + 2 * (304 + 96),
          reihe: "tiefenschaerfe",
        }),
      ],
      links: [
        link("figur", "reihe", "modell"),
        link("blende", "reihe", "blende"),
      ],
    }
  if (id === "positionsstudio")
    return {
      // the figure on the left, the Kameraposition in the middle (orange link), the Vergleich right
      blocks: [
        block("figur", "blendermodell", 0, 24),
        block("bogen", "kamerabogen", 1, 24, { x: 24 + 304 + 96 }),
        block("reihe", "studioreihe", 2, 24, {
          x: 24 + 2 * (304 + 96),
          reihe: "position",
        }),
      ],
      links: [
        link("figur", "reihe", "modell"),
        link("bogen", "reihe", "bogen"),
      ],
    }
  if (id && (STUDIO_PRESETS as readonly string[]).includes(id))
    return {
      // the figure on the left, the series to the right of it
      blocks: [
        block("figur", "blendermodell", 0, 24),
        // "Realismus der Figur" not set: the series' start value – Blender and Blender + KI from
        // the first run, as the professor wants (see realismusVon in studio-reihen.ts)
        block("reihe", "studioreihe", 1, 24, {
          x: 24 + 304 + 96,
          reihe: STUDIO_REIHE[id as StudioPreset],
        }),
      ],
      links: [link("figur", "reihe", "modell")],
    }
  if (id === "goldener")
    return {
      // left to right in rows: the figure (with its pose) and the room – the camera, where the
      // person stands and the light – at the end the render (Hendrik 19.11.2026)
      blocks: [
        block("figur", "blendermodell", 0, 24),
        block("raum", "gwraum", 0, 24, { x: 24 + 304 + 72 }),
        block("kamera", "gwkamera", 0, 900),
        block("licht", "gwlicht", 0, 900, { x: 24 + 620 + 72 }),
        block("render", "gwrender", 0, 1720),
      ],
      links: [
        link("figur", "raum", "modell"),
        link("raum", "kamera", "szene"),
        link("kamera", "licht", "szene"),
        link("licht", "render", "szene"),
      ],
    }
  if (id === "shooting")
    return {
      // top: the person (with the picture menu, wide); below it the room, the camera sketch and the
      // look side by side; the Shots on the right take all four (Hendrik 02.12.2026)
      blocks: [
        block("person", "kibild", 0, 24, { kiArt: "person", quelle: "beschreiben" }),
        block("raum", "raum", 0, 1000),
        block("kamera", "kameraskizze", 0, 1000, { x: 24 + 256 + 72 }),
        block("stil", "stil", 0, 1000, { x: 24 + 256 + 72 + 1240 + 72 }),
        block("shots", "shots", 0, 1000, { x: 24 + 256 + 72 + 1240 + 72 + 320 + 96, shotsModell: "ki" }),
      ],
      links: [
        link("person", "shots", "kiperson"),
        link("raum", "shots", "raum"),
        link("kamera", "shots", "kamera"),
        link("stil", "shots", "stil"),
      ],
    }
  if (id === "charakter")
    return {
      // left to right: the figure (photos or described), its seven close-ups, the sheet with its folder
      blocks: [
        block("figur", "chfigur", 0, 24, { quelle: "fotos" }),
        block("felder", "chfelder", 0, 24, { x: 24 + 272 + 96 }),
        block("blatt", "chblatt", 0, 24, { x: 24 + 272 + 96 + 440 + 96 }),
        // darunter, eigene Zeile: die Blender-Figur und der Shot-Planer (Hendrik 08.12.2026)
        ...shotPlanerBloecke(),
      ],
      links: [
        link("figur", "felder", "figur"),
        link("felder", "blatt", "felder"),
        link(SHOT_MODELL_ID, SHOT_PLANER_ID, "modell"),
      ],
    }
  if (id === "lichtstudio")
    return {
      // the figure on the left, its four light stages on the right of it – and above them the
      // Lichter, one tile per lamp right over the picture it joins in
      blocks: [
        block("figur", "blendermodell", 0, 24),
        block("lampen", "lichter", 1, 24, { x: 24 + COL + 120 }),
        block("licht", "lichtstufen", 1, 24 + LICHTER_HOEHE, {
          x: 24 + COL + 120,
          ausschnitt: "portraet",
          realismus: 0,
        }),
      ],
      links: [
        link("figur", "licht", "modell"),
        link("lampen", "licht", "licht"),
      ],
    }
  return { blocks: [], links: [] }
}

/** A Licht-Studio saved before the Lichter block existed gets one: where its Lichtstufen stood,
    which move down to make room, with the lamps the Lichtstufen had (the Licht-Panel of
    19.11.2026). A flow whose Lichtstufen already have Lichter stays as it is. */
export function withLichter(flow: Flow): Flow {
  const stufen = flow.blocks.filter(
    (b) =>
      b.kind === "lichtstufen" &&
      !flow.links.some((l) => l.to === b.id && l.port === "licht")
  )
  if (!stufen.length) return flow
  const neu = stufen.map((s) =>
    block(newBlockId("lichter"), "lichter", 0, s.y, {
      x: s.x,
      ...(s.lichter ? { lichter: s.lichter } : {}),
    })
  )
  return {
    ...flow,
    blocks: [
      ...flow.blocks.map((b) => {
        if (!stufen.includes(b)) return b
        // the lamps now live in the Lichter block
        const rest = { ...b, y: b.y + LICHTER_HOEHE }
        delete rest.lichter
        return rest
      }),
      ...neu,
    ],
    links: [
      ...flow.links,
      ...neu.map((n, i) => link(n.id, stufen[i].id, "licht")),
    ],
  }
}

/** A Tiefenschärfe-Studio saved before the Blende had its own block (19.11.2026) gets one: where its
    Vergleich stood, the Vergleich moves to the right of it. Its choice „Mit gegen ohne“ becomes the
    two points f/1.4 and „ohne“, „Blendenreihe“ the four. A Vergleich that has one stays as it is. */
export function withBlende(flow: Flow): Flow {
  const reihen = flow.blocks.filter(
    (b) =>
      b.kind === "studioreihe" &&
      b.reihe === "tiefenschaerfe" &&
      !flow.links.some((l) => l.to === b.id && l.port === "blende")
  )
  if (!reihen.length) return flow
  const neu = reihen.map((r) =>
    block(newBlockId("blende"), "blende", 0, r.y, {
      x: r.x,
      blenden:
        r.reiheWahl?.reihe === "reihe" ? [1.4, 2.8, 8, null] : [1.4, null],
    })
  )
  return {
    ...flow,
    blocks: [
      ...flow.blocks.map((b) =>
        reihen.includes(b)
          ? {
              ...b,
              x: b.x + 304 + 96,
              status: "idle" as const,
              error: undefined,
              job: undefined,
              result: undefined,
            }
          : b
      ),
      ...neu,
    ],
    links: [
      ...flow.links,
      ...neu.map((n, i) => link(n.id, reihen[i].id, "blende")),
    ],
  }
}

/** A Tutorial Kameraposition saved before the Kameraposition block (19.11.2026) gets one: where its
    Vergleich stood, the Vergleich moves to the right of it. Its old choice „Mit Extremen“ becomes the
    three tilts Vogel · Augenhöhe · Frosch, otherwise Aufsicht · Augenhöhe · Untersicht. A Vergleich
    that has one stays as it is. */
export function withKamerabogen(flow: Flow): Flow {
  const reihen = flow.blocks.filter(
    (b) =>
      b.kind === "studioreihe" &&
      b.reihe === "position" &&
      !flow.links.some((l) => l.to === b.id && l.port === "bogen")
  )
  if (!reihen.length) return flow
  const neu = reihen.map((r) =>
    block(newBlockId("kamerabogen"), "kamerabogen", 0, r.y, {
      x: r.x,
      ...(r.reiheWahl?.reihe === "fuenf" ? { kameraBogen: [60, 0, -60] } : {}),
    })
  )
  return {
    ...flow,
    blocks: [
      ...flow.blocks.map((b) =>
        reihen.includes(b)
          ? {
              ...b,
              x: b.x + 304 + 96,
              status: "idle" as const,
              error: undefined,
              job: undefined,
              result: undefined,
            }
          : b
      ),
      ...neu,
    ],
    links: [
      ...flow.links,
      ...neu.map((n, i) => link(n.id, reihen[i].id, "bogen")),
    ],
  }
}

/** A Brennweiten-Studio saved before the two series had their own blocks (19.11.2026) gets them:
    „Kamera wandert“ and „Objektiv wechselt“ where its Vergleich stood, the Vergleich moves to the
    right of them. A Vergleich that already has one stays as it is. */
export function withKameraweg(flow: Flow): Flow {
  const reihen = flow.blocks.filter(
    (b) =>
      b.kind === "studioreihe" &&
      (b.reihe ?? "brennweite") === "brennweite" &&
      !flow.links.some(
        (l) => l.to === b.id && (l.port === "wandert" || l.port === "objektiv")
      )
  )
  if (!reihen.length) return flow
  const neu = reihen.flatMap((r) => [
    block(newBlockId("kamerawandert"), "kamerawandert", 0, r.y, { x: r.x }),
    block(newBlockId("objektivwechsel"), "objektivwechsel", 0, r.y + KAMERA_HOEHE, {
      x: r.x,
    }),
  ])
  return {
    ...flow,
    blocks: [
      ...flow.blocks.map((b) =>
        reihen.includes(b)
          ? {
              ...b,
              x: b.x + 304 + 96,
              status: "idle" as const,
              error: undefined,
              job: undefined,
              result: undefined,
            }
          : b
      ),
      ...neu,
    ],
    links: [
      ...flow.links,
      ...reihen.flatMap((r, i) => [
        link(neu[2 * i].id, r.id, "wandert"),
        link(neu[2 * i + 1].id, r.id, "objektiv"),
      ]),
    ],
  }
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

/** The recipe "Foto → Schneiderei" lost its "Kleidung herauslösen" block: a saved one that still
    has it as the recipe made it (two links, nothing else) loses it, and the photo goes straight into
    the folder. Where the blocks also still sit where the recipe put them, they take the new places
    (no gap); a flow rebuilt by hand keeps its layout. */
export function withoutExtraction(flow: Flow): Flow {
  const raus = flow.blocks.find(
    (b) => b.id === "raus" && b.kind === "herausloesen"
  )
  if (!raus) return flow
  const own = flow.links.filter((l) => l.from === raus.id || l.to === raus.id)
  const mappe = flow.blocks.find((b) => b.kind === "mappe")
  const fedBy = flow.links.find((l) => l.to === raus.id && l.port === "bild")
  const feeds = own.find((l) => l.from === raus.id)
  if (own.length !== 2 || !fedBy || !feeds || feeds.to !== mappe?.id)
    return flow
  const links = [
    ...flow.links.filter((l) => !own.includes(l)),
    link(fedBy.from, mappe.id, "bild"),
  ]
  // where the recipe once put each block (column, y) and where it puts it now
  const was: Record<string, [number, number]> = {
    foto: [0, 300],
    stoff: [1, 330],
    schnitt: [1, 620],
    drei: [2, 620],
    mappe: [3, 300],
  }
  const now: Record<string, [number, number]> = {
    foto: [0, 170],
    stoff: [1, 24],
    schnitt: [1, 330],
    drei: [2, 330],
    mappe: [3, 170],
  }
  const rest = flow.blocks.filter((b) => b !== raus)
  const unmoved = rest.every((b) => {
    const at = was[b.id]
    return !!at && b.x === 24 + at[0] * COL && b.y === at[1]
  })
  return {
    ...flow,
    blocks: unmoved
      ? rest.map((b) => ({ ...b, x: 24 + now[b.id][0] * COL, y: now[b.id][1] }))
      : rest,
    links,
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
const FEEDS: (keyof FlowBlock)[] = [
  "image",
  "images",
  "off",
  "skip",
  "quelle",
  "lichter",
  "kameraPunkte",
  "blenden",
  "kameraStaende",
  "stilText",
  "ersetzenText",
]
/** What a block computes from: changed, its own result is out of date too. */
const OWN_INPUTS: (keyof FlowBlock)[] = [
  "prompt",
  "scenes",
  "anpassen",
  "format",
  "aufloesung",
  "masse",
  "eigeneMasse",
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
      // KI-Kiste: nur das Grundgerüst – dort entstehen eigene, größere Abläufe
      active: AUF_KISTE ? MAIN_FLOW : "schneiderei",
      entries: AUF_KISTE ? [] : DEFAULT_ENTRIES,
      main: { title: FASHION_NAME, pinned: true, hidden: false },
      durations: {},
      setDuration: (kind, seconds) =>
        set((s) => ({ durations: { ...s.durations, [kind]: seconds } })),
      flows: {
        schneiderei: presetFlow("schneiderei"),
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
          // an input block's own picture (a described Sammelordner's) feeds what comes after it
          const input = !!before && BLOCKS[before.kind].inputs.length === 0
          const stale =
            ownInput || FEEDS.some(changed) || (input && changed("result"))
              ? downstream(flow, blockId)
              : new Set<string>()
          // an input block keeps its picture while its words change – the next run makes it anew
          if (ownInput && !input) stale.add(blockId)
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
          const entries = s.entries.filter((e) => e.id !== id)
          return {
            entries,
            flows,
            // the next workflow opens – the bare canvas only once none is left
            active: s.active === id ? (entries[0]?.id ?? MAIN_FLOW) : s.active,
          }
        }),
      patchMain: (patch) => set((s) => ({ main: { ...s.main, ...patch } })),
      packen: "ordner",
      setPacken: (packen) => set({ packen }),
    }),
    {
      name: "ki.fashion-werkstatt.v3",
      // in the KI-Studio on this PC, not in the browser (see werkstatt-speicher)
      storage: studioStorage(),
      // 1: the 3D garment – once, a saved "Foto → Schneiderei" gets the block (see withGarment3d)
      // 2: it reads the Steckbrief (see withFabricLink)
      // 3: "Kleidung herauslösen" left the recipe "Foto → Schneiderei" (see withoutExtraction)
      // 4: the finished workflows "Photoshoot" and "Licht-Studio" are there (see BUILT_IN_ENTRIES)
      // 5: the clean-up of 18.11.2026 – the four teaching studios, "Fashion-Werkstatt", old ones shelved
      // 6: the studios' "Realismus der Figur" starts at the series' value (both rows), not at 0
      // 7: the clean-up of 19.11.2026 – "Tutorial Licht/Brennweite/Tiefenschärfe", Einstellungs- and
      //    Positions-Studio under "Abgelegt", the old try-on/photo series/photoshoot workflows gone
      // 8: the Lichtstufen get their own Lichter block (see withLichter)
      // 9: Hendrik's "Goldener Workflow" is there, on top (see GOLDEN_ENTRY)
      // 10: the Brennweiten-Studio's two series get their own blocks (see withKameraweg)
      // 11: the Tiefenschärfe-Studio gets its Blende block (see withBlende)
      // 13: the Tutorial Kameraposition gets its Kameraposition block (see withKamerabogen)
      // 14: the Goldener Workflow becomes blocks on the canvas (see presetFlow("goldener"))
      // 15: the four Tutorials' figures link to their Vorlage of „Blender-Modelle“ (see TUTORIAL_FIGUREN)
      // 16: the Goldener Workflow loses its Pose block, the figure links into the Raum
      // 17: „Charakter-Sheet“, under „Blender-Modelle“ (see CHARAKTER_ENTRY)
      // 18: „Charakter-Sheet“ becomes blocks on the canvas, with the tool's icon (see presetFlow("charakter"))
      // 19: „Blender-Modelle“ is called „Blender-Modelle Kleiderschrank“ (Hendrik 20.11.2026)
      // 20: „Goldener Workflow“ → „Blender Studio“, „CCAII“ → „AI Studio“; the Blender Studio loses its
      //     Position block – the Kamera block moves the person (Hendrik 21.11.2026)
      // 21: the Tutorials are called „Lichtstudio“, „Brennweitenstudio“, „Schärfentiefestudio“ and
      //     „Kamerapositionsstudio“ (Hendrik 22.11.2026, see STUDIO_NAMEN)
      // 22: „Fashion-Werkstatt“ is called „Fashion Max Planck“ (Hendrik 26.11.2026, see FASHION_NAME)
      // 23: „Charakter-Sheet“ is called „Character Sheet Pro“ (Runde 5b V5, see CHARAKTER_NAME)
      // 24: „Blender-Modelle Kleiderschrank“ is called „Modelle Kleiderschrank“ (Runde 6, see KLEIDERSCHRANK_NAME)
      // 25: „Shooting“ on top of the workflows (Hendrik 02.12.2026, see SHOOTING_ENTRY)
      // 26: „Kamera & Schärfe“ zeigt zwei Shots nebeneinander und ist 480 px breiter – die Bausteine
      //     rechts daneben rücken mit (Hendrik 03.12.2026)
      // 27: Character Sheet Pro bekommt eine Zeile mit Blender-Figur und Shot-Planer (Hendrik 08.12.2026,
      //     see withShotPlaner)
      version: 27,
      migrate: (stored, version) => {
        const state = stored as Partial<FlowState>
        try {
          if (version < 1 && state?.flows?.schneiderei)
            state.flows.schneiderei = withGarment3d(state.flows.schneiderei)
          if (version < 2 && state?.flows?.schneiderei)
            state.flows.schneiderei = withFabricLink(state.flows.schneiderei)
          if (version < 3 && state?.flows?.schneiderei)
            state.flows.schneiderei = withoutExtraction(state.flows.schneiderei)
          if (version < 4 && state?.entries && !AUF_KISTE)
            for (const entry of BUILT_IN_ENTRIES)
              if (
                !state.entries.some(
                  (e) => e.id === entry.id || e.preset === entry.preset
                )
              )
                state.entries = [...state.entries, entry]
          if (version < 5 && state?.entries && !AUF_KISTE) {
            for (const entry of STUDIO_ENTRIES)
              if (
                !state.entries.some(
                  (e) => e.id === entry.id || e.preset === entry.preset
                )
              )
                state.entries = [...state.entries, entry]
            state.entries = sortEntries(shelve(state.entries))
          }
          if (version < 6 && state?.flows)
            for (const flow of Object.values(state.flows))
              for (const b of flow?.blocks ?? [])
                if (b.kind === "studioreihe" && b.realismus === 0)
                  delete b.realismus
          if (version < 7 && !AUF_KISTE) tidy(state)
          if (version < 19 && state?.entries)
            state.entries = state.entries.map((e) =>
              e.id === BLENDER_MODELLE_ID && e.title === "Blender-Modelle"
                ? { ...e, title: BLENDER_MODELLE_ENTRY.title }
                : e
            )
          if (version < 8 && state?.flows)
            for (const [key, flow] of Object.entries(state.flows))
              if (flow?.blocks) state.flows[key] = withLichter(flow)
          if (version < 10 && state?.flows)
            for (const [key, flow] of Object.entries(state.flows))
              if (flow?.blocks) state.flows[key] = withKameraweg(flow)
          if (version < 11 && state?.flows)
            for (const [key, flow] of Object.entries(state.flows))
              if (flow?.blocks) state.flows[key] = withBlende(flow)
          if (
            version < 9 &&
            state?.entries &&
            !AUF_KISTE &&
            !state.entries.some((e) => e.id === GOLDEN_ENTRY.id)
          )
            state.entries = sortEntries([GOLDEN_ENTRY, ...state.entries])
          // 12: „Blender-Modelle“, under the Goldener Workflow (see BLENDER_MODELLE_ENTRY)
          if (
            version < 12 &&
            state?.entries &&
            !AUF_KISTE &&
            !state.entries.some((e) => e.id === BLENDER_MODELLE_ID)
          )
            state.entries = sortEntries([BLENDER_MODELLE_ENTRY, ...state.entries])
          if (
            version < 17 &&
            state?.entries &&
            !AUF_KISTE &&
            !state.entries.some((e) => e.id === CHARAKTER_ID)
          )
            state.entries = sortEntries([CHARAKTER_ENTRY, ...state.entries])
          if (version < 18 && state?.entries) {
            state.entries = state.entries.map((e) =>
              e.id === CHARAKTER_ID
                ? {
                    ...e,
                    preset: "charakter",
                    icon: e.icon === "layers" ? "idcard" : e.icon,
                  }
                : e
            )
            // it was an empty canvas behind its own page: now its blocks
            if (state.flows && !state.flows[CHARAKTER_ID]?.blocks?.length)
              state.flows[CHARAKTER_ID] = presetFlow("charakter")
          }
          if (version < 13 && state?.flows)
            for (const [key, flow] of Object.entries(state.flows))
              if (flow?.blocks) state.flows[key] = withKamerabogen(flow)
          if (version < 15 && state?.flows)
            for (const [key, flow] of Object.entries(state.flows))
              if (istTutorial(state, key))
                for (const b of flow?.blocks ?? [])
                  if (
                    b.kind === "blendermodell" &&
                    b.modell?.pfad &&
                    b.modell.blend &&
                    !b.modell.vorlage
                  )
                    b.modell.vorlageSuchen = true
          if (version < 14 && state?.entries) {
            state.entries = state.entries.map((e) =>
              e.id === GOLDEN_ENTRY.id && !e.preset ? { ...e, preset: "goldener" } : e
            )
            // it was an empty canvas behind its own page: now its blocks
            if (state.flows && !state.flows[GOLDEN_ENTRY.id]?.blocks?.length)
              state.flows[GOLDEN_ENTRY.id] = presetFlow("goldener")
          }
          // 16: the Pose block is gone – the Blender-Modell links straight into the Raum
          const gw = state.flows?.[GOLDEN_ENTRY.id]
          if (version < 16 && gw?.blocks && gw.links) {
            const weg = new Set(gw.blocks.filter((b) => b.kind === "gwpose").map((b) => b.id))
            gw.blocks = gw.blocks.filter((b) => !weg.has(b.id))
            const raum = new Set(gw.blocks.filter((b) => b.kind === "gwraum").map((b) => b.id))
            gw.links = gw.links.filter(
              (l) => !weg.has(l.from) && !weg.has(l.to) && !(raum.has(l.to) && l.port === "szene")
            )
            const figur = gw.blocks.find((b) => b.kind === "blendermodell")
            for (const r of raum)
              if (figur && !gw.links.some((l) => l.to === r))
                gw.links.push(link(figur.id, r, "modell"))
          }
          if (version < 20 && state?.entries)
            state.entries = state.entries.map((e) =>
              e.id === GOLDEN_ENTRY.id && e.title === "Goldener Workflow"
                ? { ...e, title: GOLDEN_ENTRY.title }
                : e.preset === "fotoserie" && e.title === "CCAII"
                  ? { ...e, title: "AI Studio" }
                  : e
            )
          if (version < 21 && state?.entries)
            state.entries = state.entries.map(studioName)
          if (version < 22) {
            if (state?.entries)
              state.entries = state.entries.map((e) =>
                e.id === "schneiderei" && e.title === "Fashion-Werkstatt"
                  ? { ...e, title: FASHION_NAME }
                  : e
              )
            if (state?.main?.title === "Fashion-Werkstatt")
              state.main = { ...state.main, title: FASHION_NAME }
          }
          if (version < 23 && state?.entries)
            state.entries = state.entries.map((e) =>
              e.id === CHARAKTER_ID && e.title === "Charakter-Sheet"
                ? { ...e, title: CHARAKTER_NAME }
                : e
            )
          if (
            version < 25 &&
            state?.entries &&
            !AUF_KISTE &&
            !state.entries.some((e) => e.id === SHOOTING_ID)
          )
            state.entries = sortEntries([SHOOTING_ENTRY, ...state.entries])
          if (version < 24 && state?.entries)
            state.entries = state.entries.map((e) =>
              e.id === BLENDER_MODELLE_ID &&
              (e.title === "Blender-Modelle Kleiderschrank" || e.title === "Blender-Modelle")
                ? { ...e, title: KLEIDERSCHRANK_NAME }
                : e
            )
          if (version < 26 && state?.flows)
            for (const flow of Object.values(state.flows)) {
              if (!flow?.blocks) continue
              for (const kamera of flow.blocks.filter((b) => b.kind === "kameraskizze" && b.w === undefined)) {
                // alles rechts der Kamera in ihrer Höhe rückt mit, wenn es sonst unter ihr läge
                const rechts = flow.blocks.filter(
                  (b) => b !== kamera && b.x > kamera.x && Math.abs(b.y - kamera.y) < 1200
                )
                if (rechts.length && Math.min(...rechts.map((b) => b.x)) < kamera.x + 1264 + 24)
                  for (const b of rechts) b.x += 480
              }
            }
          if (version < 27 && state?.flows) {
            const charakter = new Set([
              CHARAKTER_ID,
              ...(state.entries ?? []).filter((e) => e.preset === "charakter").map((e) => e.id),
            ])
            for (const [key, flow] of Object.entries(state.flows))
              if (charakter.has(key) && flow?.blocks) state.flows[key] = withShotPlaner(flow)
          }
          // 20: the Position block is gone – the Kamera block links straight into the light
          const gw20 = state.flows?.[GOLDEN_ENTRY.id]
          if (version < 20 && gw20?.blocks && gw20.links) {
            const weg = new Set(gw20.blocks.filter((b) => b.kind === "gwposition").map((b) => b.id))
            if (weg.size) {
              const vor = gw20.links.filter((l) => weg.has(l.to)).map((l) => l.from)
              const nach = gw20.links.filter((l) => weg.has(l.from)).map((l) => ({ to: l.to, port: l.port }))
              gw20.blocks = gw20.blocks.filter((b) => !weg.has(b.id))
              gw20.links = gw20.links.filter((l) => !weg.has(l.from) && !weg.has(l.to))
              for (const from of vor)
                for (const n of nach)
                  if (!weg.has(from) && !gw20.links.some((l) => l.from === from && l.to === n.to))
                    gw20.links.push(link(from, n.to, n.port))
              // the light moves left into the Position block's place
              const kamera = gw20.blocks.find((b) => b.kind === "gwkamera")
              const licht = gw20.blocks.find((b) => b.kind === "gwlicht")
              if (kamera && licht && licht.x > kamera.x + 620 + 72) licht.x = kamera.x + 620 + 72
            }
          }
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
        // which workflow is open belongs to this window: the first load restores the last one,
        // a later reload (another window saved something newer) keeps the one open here – two
        // windows no longer switch each other's canvas (19.11.2026)
        if (hydratedOnce) state.active = current.active
        hydratedOnce = true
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
        // the free canvas of the old "Fashion-Werkstatt" row: kept as a workflow of its own when
        // something is on it (that row is gone, its canvas would be out of reach otherwise)
        const free = state.flows[MAIN_FLOW]
        if (
          free?.blocks.length &&
          !state.entries.some((e) => e.id === MAIN_FLOW)
        )
          state.entries = [
            ...state.entries,
            { id: MAIN_FLOW, title: "Eigener Ablauf", icon: "sparkles" },
          ]
        for (const entry of state.entries)
          state.flows[entry.id] ??= presetFlow(entry.preset)
        if (!state.entries.some((e) => e.id === state.active))
          state.active = state.entries[0]?.id ?? MAIN_FLOW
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
  /** the workflow that runs (Runde 5 Punkt 22: the others stay open to look at meanwhile – their
      „Ablauf starten“ is grey, there is only one queue on the card) */
  flow?: string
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

/** Runde 6 (Hendrik 26.11.2026): workflows waiting for the running one – „In Warteschlange schicken“
    on a grey „Ablauf starten“. When the run ends, the first of them starts by itself (the workshop
    stays loaded meanwhile, layouts/studio.tsx). Each workflow at most once; lives only in this tab. */
export const useAblaufReihe = create<{ reihe: string[] }>(() => ({
  reihe: [],
}))

export function ablaufEinreihen(flow: string) {
  useAblaufReihe.setState((s) =>
    s.reihe.includes(flow) ? s : { reihe: [...s.reihe, flow] }
  )
}

/** out of the waiting list – the ones after it move up */
export function ablaufHerausnehmen(flow: string) {
  useAblaufReihe.setState((s) => ({ reihe: s.reihe.filter((f) => f !== flow) }))
}
