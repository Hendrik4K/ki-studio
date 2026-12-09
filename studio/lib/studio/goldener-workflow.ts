"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"

/**
 * Hendrik's "Goldener Workflow" (19.11.2026): bought DAZ assets → Blender → picture, top to bottom:
 * Person → Kleidung → Pose → Raum/Zimmer → Kamera → Position → Beleuchtung → Render.
 * What is chosen lives here; the library and the pictures come from /api/goldener-workflow
 * (blender/daz/*.py do the work). Nothing can be broken: every change can be taken back
 * ("Schritt zurück") and everything goes back to the start values ("Zurücksetzen").
 */
export type GwEintrag = {
  id: string
  name: string
  bild: string | null
  gruppe?: string
  /** a pose: the mirrored version of its group */
  gespiegelt?: boolean
  /** a figure: "w" or "m" */
  geschlecht?: string | null
  varianten?: GwVariante[]
  /** a figure with a bought HD level: its file (see daz_hd.py) */
  hd?: string
  /** bikini, base bra, base briefs (09.12.2026): offered only while the FSK-18 protection is off */
  fsk18?: boolean
  /** Genesis 8 (09.12.2026): figures, clothes, hair and poses of Genesis 8 Female/Male carry "g8f"/"g8m" –
      clothes and hair fit only the same family, poses any Genesis 8 figure (daz_bibliothek.familie); without it
      an entry is Genesis 9 */
  familie?: "g8f" | "g8m"
  /** a piece of clothing: its suggested layer 0–4 (daz_bibliothek.schicht_vorschlag) – 0 underwear,
      1 tight, 2 normal, 3 over it, 4 outside/accessories */
  schicht?: number
}

/** The layers of the clothes (Hendrik 21.11.2026): name and what goes there. */
export const GW_SCHICHTEN = [
  "Unterwäsche",
  "eng (Leggings, Body, Handschuhe)",
  "normal (Hose, Rock, Shirt, Schuhe)",
  "darüber (Jacke, Weste, Mantel)",
  "außen (Gürtel, Zubehör)",
] as const
/** "Abstand" of the layers in mm (0–5): each layer is blown up by a step more – the scripts'
    standard (ABSTAND_STANDARD in blender/daz/daz_bibliothek.py), sent as nothing. */
export const GW_ABSTAND_STANDARD = 2
/** A colour of a piece of clothing; `teil` names the part of a set it belongs to ("" = the piece). */
export type GwVariante = {
  id: string
  name: string
  bild: string | null
  teil?: string
  standard?: boolean
  /** `teil` is a material zone of the piece itself (Girl Boxers: „Unterwäsche-Farbe“, „Schriftzug“, „Stitches“ –
      26.11.2026): one choice per zone, all applied together – not a part of a set */
  zone?: boolean
  /** hair: "farbe" (a colour of its own) or "stil" */
  art?: string
}
export type GwZimmer = {
  bild?: string | null
  name: string
  art: string
  x: [number, number]
  y: [number, number]
  boden: number
  kameras: string[]
}
export type GwRaum = GwEintrag & {
  bereit: boolean
  /** from someone else's .blend (the Professor's Salon, blender/daz/daz_fremdraum.py): one part, lights added */
  fremd?: boolean
  blend?: string
  zimmer?: GwZimmer[]
  lampen?: string[]
  kameras?: {
    name: string
    ort: [number, number, number]
    brennweite: number
    zimmer: string | null
  }[]
  moebel?: {
    name: string
    umriss: [[number, number, number], [number, number, number]]
    zimmer: string | null
  }[]
}
export type GwBibliothek = {
  figuren: GwEintrag[]
  formen: GwEintrag[]
  kleidung: GwEintrag[]
  haare: GwEintrag[]
  posen: GwEintrag[]
  raeume: GwRaum[]
  ordner: string[]
}

/** Genesis 8 (09.12.2026): the DAZ family of a library path – "g8f"/"g8m" under People/Genesis 8 Female|Male,
    else "g9" (like daz_bibliothek.familie) */
export const gwFamilie = (
  id: string | null | undefined
): "g8f" | "g8m" | "g9" => {
  const m = id?.match(/(^|\/)People\/Genesis 8 (Female|Male)\//)
  return m ? (m[2] === "Female" ? "g8f" : "g8m") : "g9"
}

/** The library as one figure sees it: only the clothes and hair of its own family (Genesis 8 Female, Genesis 8
    Male or Genesis 9) and the poses of its generation. */
export function gwBibFuerFigur(
  bib: GwBibliothek,
  figur: string | null | undefined
): GwBibliothek {
  const fam = gwFamilie(figur)
  const passt = (e: GwEintrag) => (e.familie ?? "g9") === fam
  const generation = (e: GwEintrag) => (e.familie ?? "g9").slice(0, 2) === fam.slice(0, 2)
  return {
    ...bib,
    kleidung: bib.kleidung.filter(passt),
    haare: bib.haare.filter(passt),
    posen: bib.posen.filter(generation),
  }
}

export const GW_HAARFARBEN = [
  "blond",
  "hellblond",
  "dunkelblond",
  "braun",
  "schwarz",
  "rot",
  "grau",
] as const
export const GW_LICHTVORLAGEN = [
  { id: "tag", name: "Tageslicht", hint: "Helles Licht durch die Fenster" },
  { id: "abend", name: "Goldene Stunde", hint: "Warme, tiefe Sonne, Lampen an" },
  { id: "nacht", name: "Nacht", hint: "Dunkel, nur die Lampen des Raums" },
  { id: "studio", name: "Studio", hint: "Kräftiges Hauptlicht auf der Figur" },
] as const
export const GW_FORMATE = ["16:9", "3:2", "1:1", "4:5", "9:16"] as const

export type GwLicht = {
  vorlage: string
  /** main light on the figure in watts */
  haupt: number
  /** daylight (sun and sky) as a factor */
  tag: number
  /** all lamps of the room as a factor */
  lampen: number
  /** single lamps: object name → factor (0: off) */
  einzeln: Record<string, number>
  /** HDRI environment instead of sky and sun (21.11.2026): path under the DAZ library – empty: none */
  hdri?: string | null
  /** its strength as a factor (1 = as the HDRI is) */
  hdriStaerke?: number
  /** its turn in degrees (0–360) */
  hdriDrehung?: number
}
export type GwAuswahl = {
  figur: string | null
  /** render with the figure's HD level (finest detail, a little slower) */
  hd: boolean
  haar: string[]
  haarfarbe: string
  /** a colour that comes with the hairstyle (hair made of surfaces, e.g. Kin Hair) – none: as delivered */
  haarVariante: string | null
  kleidung: string[]
  /** chosen colours: piece → part ("" = the piece itself) → colour */
  kleidungFarbe: Record<string, Record<string, string>>
  pose: string | null
  posenGruppe: string
  /** show the mirrored poses */
  posenGespiegelt: boolean
  raum: string | null
  zimmer: string | null
  kamera: {
    x: number
    y: number
    z: number
    blick: number
    neigung: number
    brennweite: number
    /** the camera turns to the person by itself */
    aufPerson: boolean
    /** depth of field like a photo: the f-number (sharp on the eyes) – null: everything sharp */
    blende: number | null
  }
  ort: { x: number; y: number }
  drehung: number
  hoehe: number
  augenkontakt: boolean
  /** the live picture like Blender's viewport shading: wireframe, solid (one colour) or with colours */
  ansicht: "draht" | "solid" | "farbe"
  lichtAn: boolean
  licht: GwLicht
  render: {
    /** „Nur Render“ (blender) or Blender + an AI (ki) – which AI, its settings, its prompt and its
        Realismus live on the Render block itself (FlowBlock lichtKi, kiWerte, prompt, realismus,
        lichtMp), like the Lichtstudio (Hendrik 22.11.2026, Runde 4 Punkt 6) */
    art: "blender" | "ki"
    /** „Render vs. AI“ in the block's header: on – both, as a slider (Blender under the AI photo);
        off – only the AI photo */
    vergleich: boolean
    lichtUebernehmen: boolean
    qualitaet: number
    realismus: number
    format: string
  }
}

export const GW_LICHT_STANDARD: GwLicht = {
  vorlage: "tag",
  haupt: 160,
  tag: 1,
  lampen: 1,
  einzeln: {},
}
export const GW_STANDARD: GwAuswahl = {
  figur: null,
  hd: false,
  haar: [],
  haarfarbe: "blond",
  haarVariante: null,
  kleidung: [],
  kleidungFarbe: {},
  pose: null,
  posenGruppe: "Grundposen",
  posenGespiegelt: false,
  raum: null,
  zimmer: null,
  kamera: {
    x: 0,
    y: -2,
    z: 1.4,
    blick: 0,
    neigung: 0,
    brennweite: 28,
    aufPerson: true,
    blende: null,
  },
  ort: { x: 0, y: 0 },
  drehung: 180,
  hoehe: 0,
  augenkontakt: false,
  ansicht: "farbe",
  lichtAn: false,
  licht: GW_LICHT_STANDARD,
  render: {
    art: "blender",
    vergleich: true,
    lichtUebernehmen: true,
    qualitaet: 0.5,
    realismus: 0.4,
    format: "16:9",
  },
}

export type GwErgebnis = {
  id: string
  /** shown in the browser (through the route) */
  bild: string
  /** the KI photo made of it, once there */
  ki?: string
  /** which AI made it („FLUX.2 Klein“ …) – older results: Krea 2 */
  kiName?: string
  /** the Blender picture as the bridge serves it – for the result project */
  quelle?: string
  art: "blender" | "ki"
  zeit: number
  sekunden?: number
  fehler?: string
  /** made with a figure without clothes for the upper body or the hips: covered by the FSK-18 sticker */
  fsk18?: boolean
}

type GwState = {
  auswahl: GwAuswahl
  /** earlier states, newest last – "Schritt zurück" */
  verlauf: GwAuswahl[]
  letzte: number
  /** which fields the last change touched: dragging one control is one step */
  letzteFelder: string
  ergebnisse: GwErgebnis[]
  offen: Record<string, boolean>
  aendern: (teil: Partial<GwAuswahl>) => void
  zurueck: () => void
  zuruecksetzen: () => void
  oeffnen: (id: string, auf?: boolean) => void
  ergebnis: (e: GwErgebnis) => void
  ergebnisWeg: (id: string) => void
}

export const useGoldenerWorkflow = create<GwState>()(
  persist(
    (set) => ({
      auswahl: GW_STANDARD,
      verlauf: [],
      letzte: 0,
      letzteFelder: "",
      ergebnisse: [],
      offen: { person: true },
      aendern: (teil) =>
        set((s) => {
          // a slider or a point being dragged is one step back, not fifty
          const jetzt = Date.now()
          const felder = Object.keys(teil).sort().join(",")
          const neu =
            jetzt - s.letzte > (felder === s.letzteFelder ? 2500 : 300)
          return {
            auswahl: { ...s.auswahl, ...teil },
            verlauf: neu ? [...s.verlauf, s.auswahl].slice(-40) : s.verlauf,
            letzte: jetzt,
            letzteFelder: felder,
          }
        }),
      zurueck: () =>
        set((s) =>
          s.verlauf.length
            ? {
                auswahl: s.verlauf[s.verlauf.length - 1],
                verlauf: s.verlauf.slice(0, -1),
                letzte: 0,
              }
            : s
        ),
      zuruecksetzen: () =>
        set((s) => ({
          auswahl: GW_STANDARD,
          verlauf: [...s.verlauf, s.auswahl].slice(-40),
          letzte: 0,
        })),
      oeffnen: (id, auf) =>
        set((s) => ({ offen: { ...s.offen, [id]: auf ?? !s.offen[id] } })),
      ergebnis: (e) =>
        set((s) => ({
          ergebnisse: [e, ...s.ergebnisse.filter((x) => x.id !== e.id)].slice(
            0,
            24
          ),
        })),
      ergebnisWeg: (id) =>
        set((s) => ({ ergebnisse: s.ergebnisse.filter((x) => x.id !== id) })),
    }),
    {
      name: "ki.goldener-workflow.v1",
      version: 1,
      partialize: (s) => ({
        auswahl: s.auswahl,
        ergebnisse: s.ergebnisse,
        offen: s.offen,
      }),
      // a saved choice from an older build lacks newer fields: the start values fill them
      merge: (gespeichert, start) => {
        const g = (gespeichert ?? {}) as Partial<GwState>
        return {
          ...start,
          ...g,
          auswahl: {
            ...GW_STANDARD,
            ...g.auswahl,
            kamera: { ...GW_STANDARD.kamera, ...g.auswahl?.kamera },
            licht: { ...GW_LICHT_STANDARD, ...g.auswahl?.licht },
            render: { ...GW_STANDARD.render, ...g.auswahl?.render },
          },
        }
      },
    }
  )
)

/** Hendrik's test motif: Eight in a fighting pose in the Lotus Suite's bedroom. */
export function gwTestmotiv(bib: GwBibliothek): Partial<GwAuswahl> {
  // by file name: "Number 08 Outfit" is also the folder of its parts
  const finde = (liste: GwEintrag[], datei: string) =>
    liste.find((e) => e.id.endsWith(`/${datei}.duf`))?.id
  const raum =
    bib.raeume.find((r) => r.bereit && r.zimmer?.some((z) => z.name === "Schlafzimmer")) ??
    bib.raeume.find((r) => r.bereit)
  const zimmer = raum?.zimmer?.find((z) => z.name === "Schlafzimmer") ?? raum?.zimmer?.[0]
  return {
    figur: finde(bib.figuren, "CHT Eight 9 Feminine") ?? bib.figuren[0]?.id ?? null,
    kleidung: [
      finde(bib.kleidung, "CHT Number 08 Outfit"),
      finde(bib.kleidung, "KLY Bootooth 08 Footwear"),
    ].filter((x): x is string => !!x),
    haar: [finde(bib.haare, "G9 Base dForce Pixie Hair")].filter((x): x is string => !!x),
    haarfarbe: "blond",
    pose: finde(bib.posen, "Z MIXMA Full 16 G9F Martial Art Pose") ?? null,
    posenGruppe: "Ganzkörper",
    posenGespiegelt: false,
    raum: raum?.id ?? null,
    zimmer: zimmer?.name ?? null,
    ort: { x: 0.2, y: -2.5 },
    drehung: 40,
    hoehe: 0,
    kamera: {
      x: 1.0,
      y: -5.2,
      z: 1.1,
      blick: 0,
      neigung: 0,
      brennweite: 26,
      aufPerson: true,
      blende: null,
    },
    augenkontakt: true,
  }
}

/** Where person and camera start in a room just chosen: the person in the middle, the camera in
    front of the lower wall, looking at her. */
export function gwZimmerStart(z: GwZimmer): Partial<GwAuswahl> {
  const mx = (z.x[0] + z.x[1]) / 2
  const my = (z.y[0] + z.y[1]) / 2
  return {
    zimmer: z.name,
    ort: { x: round(mx), y: round(my) },
    drehung: 180,
    hoehe: 0,
    kamera: {
      ...GW_STANDARD.kamera,
      x: round(mx),
      y: round(z.y[0] + (z.y[1] - z.y[0]) * 0.12),
    },
  }
}

const round = (n: number) => Math.round(n * 100) / 100

/** The colours each piece comes with – sent as nothing, so the built figure stays the same one. */
export function gwStandardFarben(bib: GwBibliothek | null | undefined): Set<string> {
  return new Set(
    (bib?.kleidung ?? []).flatMap((k) =>
      (k.varianten ?? []).filter((v) => v.standard).map((v) => v.id)
    )
  )
}

/** What makes a built figure (KERN in blender/daz/daz_auftrag.py): person, clothes with their
    colours, hair with its colour. Also used by the Licht-Studio's Blender templates. */
export function gwFigurAuftrag(
  a: Pick<GwAuswahl, "figur" | "kleidung" | "kleidungFarbe" | "haar" | "haarfarbe" | "haarVariante"> & {
    /** eye colour and nail polish of a Vorlage (blender/daz/augen.json, "#rrggbb") – render options */
    augen?: string
    naegel?: string
    /** the looks (blender/daz/aussehen.json), baked into the figure */
    brauen?: string
    lippen?: string
    makeup?: string
    lidstrich?: string
    /** the make-up in its parts (Kleiderschrank 22.11.2026) */
    grundierung?: string
    rouge?: string
    lidschatten?: string
    kopf?: Record<string, number>
    koerper?: Record<string, number>
    /** eyebrow style and the fine sliders of the looks (Kleiderschrank K4, blender/daz/daz_feinregler.py) */
    brauenform?: string
    feinregler?: Record<string, number>
    /** layers that differ from the suggestion (piece → 0–4) and the distance in mm (none = 2) */
    schichten?: Record<string, number>
    abstand?: number
    /** fabric sliders per piece worn (Kleiderschrank K3) – baked into the figure (blender/daz/daz_stoff.py) */
    stoff?: Record<string, Record<string, unknown>>
  },
  standard: Set<string> = new Set()
) {
  const schichten = Object.fromEntries(
    Object.entries(a.schichten ?? {}).filter(([k]) => a.kleidung.includes(k))
  )
  const stoff = Object.fromEntries(
    Object.entries(a.stoff ?? {}).filter(
      ([k, v]) => a.kleidung.includes(k) && Object.keys(v).length > 0
    )
  )
  return {
    ...(Object.keys(schichten).length ? { schichten } : {}),
    ...(Object.keys(stoff).length ? { stoff } : {}),
    ...(a.abstand !== undefined && a.abstand !== GW_ABSTAND_STANDARD
      ? { abstand_mm: a.abstand }
      : {}),
    ...(a.augen ? { augen: a.augen } : {}),
    ...(a.naegel ? { naegel: a.naegel } : {}),
    ...(a.brauen ? { brauen: a.brauen } : {}),
    ...(a.lippen ? { lippen: a.lippen } : {}),
    ...(a.makeup ? { makeup: a.makeup } : {}),
    ...(a.grundierung ? { grundierung: a.grundierung } : {}),
    ...(a.rouge ? { rouge: a.rouge } : {}),
    ...(a.lidschatten ? { lidschatten: a.lidschatten } : {}),
    ...(a.lidstrich ? { lidstrich: a.lidstrich } : {}),
    ...(a.kopf && Object.values(a.kopf).some(Boolean) ? { kopf: a.kopf } : {}),
    ...(a.koerper && Object.values(a.koerper).some(Boolean) ? { koerper: a.koerper } : {}),
    ...(a.brauenform ? { brauenform: a.brauenform } : {}),
    ...(a.feinregler && Object.values(a.feinregler).some(Boolean) ? { feinregler: a.feinregler } : {}),
    figur: a.figur,
    kleidung: a.kleidung,
    kleidung_farbe: a.kleidung
      .flatMap((k) => Object.values(a.kleidungFarbe[k] ?? {}))
      .filter((f) => !standard.has(f))
      .concat(a.haar.length && a.haarVariante ? [a.haarVariante] : []),
    haar: a.haar,
    haarfarbe: a.haarfarbe,
  }
}
