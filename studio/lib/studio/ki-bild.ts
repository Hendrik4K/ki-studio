import { MODELS } from "@/generation/catalog"
import type { ModelEntry } from "@/generation/catalog"

import type { FlowBlock } from "./fashion-flow"
import type { PromptHilfeKey } from "./prompt-hilfe"
import { MODELL_FLUX2_KLEIN } from "./modell-ids"

/**
 * Baustein „KI-Bild mit Archiv“ (AI Studio, Hendrik 21.11.2026): a picture model paints a Person,
 * Kleidung, a Gegenstand or a Hintergrund from words (and Referenzbilder). The newest picture is
 * shown big; the ones before wait in an archive of at most twelve. A click in the archive makes a
 * picture the big one, a star keeps it for good: when the archive is full, the oldest picture
 * WITHOUT a star drops out – starred ones never go by themselves.
 *
 * Everything lives in the block (FlowBlock.kiBilder, newest first, the big one among them), so it
 * is saved with the flow. Deleting only takes a picture out of the list – the file stays in the
 * studio's results.
 *
 * Output ("bilder"): the big picture. A Gegenstand gives all its starred pictures instead (oldest
 * first, so their numbers @1, @2 … stay the same when more come) – none starred: the big one.
 * On „Eigene Bilder“ (kiQuelle "fotos") it gives its own pictures (`images`) in their order instead.
 */

export type KiBildArt = "person" | "kleidung" | "gegenstand" | "hintergrund"

export type KiBildEintrag = {
  url: string
  /** never dropped by itself when the archive is full */
  favorit?: boolean
  /** what it was made from – shown when the pointer rests on it */
  prompt?: string
  modell?: string
  /** when it was made (ms) */
  zeit: number
}

/** how many pictures the archive under the big one holds (3 rows × 4) */
export const KI_BILD_ARCHIV_MAX = 12

/** FLUX 3 Klein: takes up to four Referenzbilder (@Bild1 … @Bild4) */
export const KI_BILD_STANDARD_MODELL = MODELL_FLUX2_KLEIN

export const KI_BILD_ARTEN: Record<
  KiBildArt,
  {
    /** on the switch */
    name: string
    /** in the block's header */
    titel: string
    /** above the prompt field */
    label: string
    /** grey in the empty prompt field */
    beispiel: string
    /** what is always added to the words, so the picture works as a Vorlage (German – the bridge
        translates it with the words) */
    zusatz: string
    /** the shape it starts with */
    format: string
    hilfe: PromptHilfeKey
  }
> = {
  person: {
    name: "Person",
    titel: "KI-Person",
    label: "Wie sieht die Person aus?",
    beispiel:
      "z. B. „Frau Mitte zwanzig, lange dunkle Locken, Sommersprossen, freundlicher Blick“",
    zusatz:
      "Ganzkörperfoto einer einzelnen Person von Kopf bis Fuß, aufrecht stehend, ruhige Pose, schlichter heller Studiohintergrund, fotorealistisch.",
    format: "3:4",
    hilfe: "beschreiben-person",
  },
  kleidung: {
    name: "Kleidung",
    titel: "KI-Kleidung",
    label: "Welches Kleidungsstück?",
    beispiel:
      "z. B. „Taillierter Blazer aus rostrotem Cord mit breitem Revers und Hornknöpfen“",
    zusatz:
      "Produktfoto des Kleidungsstücks allein, ohne Person, vollständig sichtbar, auf schlichtem hellem Hintergrund, fotorealistisch.",
    format: "3:4",
    hilfe: "beschreiben-kleidung",
  },
  gegenstand: {
    name: "Gegenstand",
    titel: "KI-Gegenstände",
    label: "Welcher Gegenstand?",
    beispiel:
      "z. B. „Kleine Handtasche aus cognacfarbenem Leder mit goldener Schnalle“",
    zusatz:
      "Produktfoto eines einzelnen Gegenstands, vollständig sichtbar, ohne Person, auf schlichtem hellem Hintergrund, fotorealistisch.",
    format: "1:1",
    hilfe: "kibild-gegenstand",
  },
  hintergrund: {
    name: "Hintergrund",
    titel: "KI-Hintergrund",
    label: "Welcher Raum oder Ort?",
    beispiel:
      "z. B. „Heller Altbau-Salon mit Fischgrätparkett und hohen Sprossenfenstern, Morgensonne“",
    zusatz:
      "Leerer Raum ohne Menschen, als Hintergrund für ein Modefoto, fotorealistisch.",
    format: "16:9",
    hilfe: "beschreiben-raum",
  },
}

/** added to the words when Referenzbilder go along */
export const KI_BILD_VORLAGEN_SATZ =
  "Übernimm Aussehen, Farben und Details aus den Referenzbildern."

export function kiBildArt(block: FlowBlock): KiBildArt {
  if (block.kiArt && block.kiArt in KI_BILD_ARTEN) return block.kiArt
  // the picture menu of a Raum or a Sammelordner (AI Studio): what it is for
  if (block.kind === "raum") return "hintergrund"
  if (block.kind === "sammelordner") {
    const name = (block.name ?? "").toLowerCase()
    if (/raum|ort|hintergrund|kulisse|ambiente/.test(name)) return "hintergrund"
    if (/person|model|frau|mann|gesicht/.test(name)) return "person"
    if (/ding|gegenstand|tasche|schmuck/.test(name)) return "gegenstand"
    return "kleidung"
  }
  return "person"
}

/** AI Studio (Hendrik 22.11.2026): a Raum on „Beschreiben“, and a Sammelordner on „Beschreiben“ in a
    flow with Shots, paint with the picture menu („Bild erzeugen“: model, words, translation, format)
    and keep what they made in their archive – like a KI-Bild. Elsewhere a Sammelordner „Beschreiben“
    stays as it was (Gemma writes, Krea 2 paints). */
export function mitBildMenue(
  block: FlowBlock,
  flow: { blocks: Pick<FlowBlock, "kind">[] }
): boolean {
  if (block.kind === "raum") return block.raumQuelle === "beschreiben"
  // Hendrik 26.11.2026: ein KI-Bild (z. B. KI-Gegenstand) neben den Shots so breit und mit demselben
  // Bildmenü wie Person und Andere Kleidung
  if (block.kind === "kibild")
    return !kiBildEigene(block) && flow.blocks.some((b) => b.kind === "shots")
  return (
    block.kind === "sammelordner" &&
    block.quelle === "beschreiben" &&
    flow.blocks.some((b) => b.kind === "shots")
  )
}

/** A Raum stands for a plain colour: „Einfarbig“ chosen – not while it paints its own picture. */
export function raumEinfarbig(block: FlowBlock | undefined): boolean {
  return !!block?.raumAus && block.raumQuelle !== "beschreiben"
}

/** The local picture models, as on the Bild page – FLUX 3 Klein first (no tools, nothing on the
    lab PC, no models the bridge set up by itself). */
export function kiBildModelle(): ModelEntry[] {
  return MODELS.filter(
    (m) =>
      m.surface === "image" &&
      !m.tool &&
      !m.hidden &&
      m.info?.runsOn === "local" &&
      !m.info.unavailable &&
      !m.id.startsWith("auto-")
  ).sort(
    (a, b) =>
      Number(b.id === KI_BILD_STANDARD_MODELL) -
        Number(a.id === KI_BILD_STANDARD_MODELL) ||
      (a.order ?? 0) - (b.order ?? 0)
  )
}

/** The block's model – FLUX 3 Klein when none is chosen or the chosen one is gone. */
export function kiBildModell(block: FlowBlock): ModelEntry | undefined {
  const alle = kiBildModelle()
  return (
    alle.find((m) => m.id === block.kiModell) ??
    alle.find((m) => m.id === KI_BILD_STANDARD_MODELL) ??
    alle[0]
  )
}

/** „FLUX 3 Klein (lokal)“ → „FLUX 3 Klein“ */
export function kiBildModellName(model: ModelEntry | undefined): string {
  return model ? model.label.replace(/\s*\((lokal|Labor)\)\s*$/, "") : "KI"
}

/** how many Referenzbilder the model takes (0: none) */
export function kiBildVorlagenMax(model: ModelEntry | undefined): number {
  return model?.roles.reference ?? 0
}

function werteVon(model: ModelEntry | undefined, key: string): string[] {
  const field = model?.settings[key]
  return field?.type === "enum" ? field.values.map(String) : []
}

export function kiBildFormate(model: ModelEntry | undefined): string[] {
  return werteVon(model, "aspectRatio")
}

export function kiBildGroessen(model: ModelEntry | undefined): string[] {
  return werteVon(model, "resolution")
}

/** The shape: the chosen one, else the kind's own – each only if the model has it. */
export function kiBildFormat(
  block: FlowBlock,
  model: ModelEntry | undefined
): string {
  const formate = kiBildFormate(model)
  const art = KI_BILD_ARTEN[kiBildArt(block)].format
  return (
    [block.kiFormat, art].find((f) => f && formate.includes(f)) ??
    formate[0] ??
    art
  )
}

export function kiBildGroesse(
  block: FlowBlock,
  model: ModelEntry | undefined
): string {
  const groessen = kiBildGroessen(model)
  return (
    [block.kiGroesse, "1 MP"].find((g) => g && groessen.includes(g)) ??
    groessen[0] ??
    "1 MP"
  )
}

/** The big, chosen picture – the newest when none was chosen (or the chosen one was deleted). */
export function kiBildGross(block: FlowBlock): KiBildEintrag | undefined {
  const bilder = block.kiBilder ?? []
  return bilder.find((b) => b.url === block.kiGross) ?? bilder[0]
}

/** The archive under the big picture: all others, newest first. */
export function kiBildArchiv(block: FlowBlock): KiBildEintrag[] {
  const gross = kiBildGross(block)
  return (block.kiBilder ?? []).filter((b) => b !== gross)
}

/** A full archive lets the oldest picture without a star go – starred ones stay, even past twelve. */
function gekuerzt(bilder: KiBildEintrag[], gross: string | undefined) {
  const liste = [...bilder]
  for (;;) {
    const archiv = liste.filter((b) => b.url !== gross)
    if (archiv.length <= KI_BILD_ARCHIV_MAX) return liste
    const raus = archiv.filter((b) => !b.favorit).pop()
    if (!raus) return liste
    liste.splice(liste.indexOf(raus), 1)
  }
}

/** A new picture: it becomes the big one, the one before goes into the archive. */
export function kiBildNeu(
  block: FlowBlock,
  eintrag: KiBildEintrag
): Pick<FlowBlock, "kiBilder" | "kiGross"> {
  const bilder = [
    eintrag,
    ...(block.kiBilder ?? []).filter((b) => b.url !== eintrag.url),
  ]
  return { kiBilder: gekuerzt(bilder, eintrag.url), kiGross: eintrag.url }
}

/** Out of the list only – the file stays in the studio's results. */
export function kiBildLoeschen(
  block: FlowBlock,
  url: string
): Pick<FlowBlock, "kiBilder" | "kiGross"> {
  const bilder = (block.kiBilder ?? []).filter((b) => b.url !== url)
  return {
    kiBilder: bilder.length ? bilder : undefined,
    kiGross:
      block.kiGross === url || !bilder.some((b) => b.url === block.kiGross)
        ? bilder[0]?.url
        : block.kiGross,
  }
}

export function kiBildFavorit(
  block: FlowBlock,
  url: string
): Pick<FlowBlock, "kiBilder"> {
  return {
    kiBilder: (block.kiBilder ?? []).map((b) =>
      b.url === url ? { ...b, favorit: !b.favorit || undefined } : b
    ),
  }
}

/** „Eigene Bilder“ (Hendrik 26.11.2026): the block holds own pictures (`images`) instead of painting –
    like Person and Andere Kleidung. Not set: „Beschreiben“. */
export function kiBildEigene(block: FlowBlock): boolean {
  return block.kiQuelle === "fotos"
}

/** A Gegenstand's starred pictures, oldest first – @1, @2 … (for the Shots later). */
export function kiBildMarken(block: FlowBlock): KiBildEintrag[] {
  if (kiBildArt(block) !== "gegenstand") return []
  return (block.kiBilder ?? []).filter((b) => b.favorit).reverse()
}

/** What the block gives on: the big picture – a Gegenstand all its starred ones (none: the big one).
    „Eigene Bilder“: all own pictures in their order (a Gegenstand: @1, @2 … in that order). */
export function kiBildAusgang(block: FlowBlock): string[] | undefined {
  if (kiBildEigene(block)) return block.images?.length ? block.images : undefined
  const marken = kiBildMarken(block)
  if (marken.length) return marken.map((b) => b.url)
  const gross = kiBildGross(block)
  return gross ? [gross.url] : undefined
}

/** Hendrik 26.11.2026: what a picture of a KI-Gegenstand shows, in a few words (from what it was made
    from) – the Shots name the Gegenstand with it, so two of them are not mixed up. Own pictures: none. */
export function kiBildNamen(
  block: FlowBlock | undefined,
  urls: string[]
): (string | undefined)[] {
  return urls.map((url) => {
    const text = block?.kiBilder
      ?.find((b) => b.url === url)
      ?.prompt?.trim()
    if (!text || text === "hineingezogen") return undefined
    const kurz = text.split(/[.\n]/)[0].trim()
    return kurz.length > 80 ? `${kurz.slice(0, 77).trimEnd()} …` : kurz
  })
}

/** Hendrik 26.11.2026: one word for a Gegenstand, for the @ menu in the Shots – „Kleine Handtasche aus
    cognacfarbenem Leder“ → „Handtasche“ (the last word before „ aus | mit | in | für | von | ,“).
    Without words (own pictures): the file name without its ending if it is short and readable,
    else „Gegenstand N“. */
export function kiBildKurzname(
  text: string | undefined,
  nummer: number,
  url?: string
): string {
  const kopf = (text ?? "")
    .split(/\s+(?:aus|mit|in|im|für|von|vom|zum|zur)\s+|[,;:.\n(–—]/i)[0]
    .trim()
  const wort = kopf
    .split(/\s+/)
    .filter(Boolean)
    .pop()
    ?.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "")
  if (wort && wort.length > 1) return wort
  const datei = url
    ? decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() ?? "")
        .replace(/\.[a-z0-9]{2,5}$/i, "")
        .replace(/[_-]+/g, " ")
        .trim()
    : ""
  // a readable name: short, with letters, not a hash or a numbered camera file
  if (
    datei &&
    datei.length <= 20 &&
    /\p{L}{3}/u.test(datei) &&
    !/[0-9a-f]{8}/i.test(datei) &&
    !/^(img|dsc|pxl|image|bild|foto)\s?\d/i.test(datei)
  )
    return datei
  return `Gegenstand ${nummer}`
}
