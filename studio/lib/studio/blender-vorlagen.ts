"use client"

import { create } from "zustand"

import { useFashionFlows } from "@/lib/studio/fashion-flow"
import type { FlowBlock, ModelChoice } from "@/lib/studio/fashion-flow"
import { profBedeckung } from "@/lib/studio/professorin-kleidung"

/**
 * „Blender-Modelle“ (Hendrik 19.11.2026): a person dressed once – clothes, colours, hair, standard
 * pose – kept as a named Vorlage. The Blender-Modell block of every workflow picks a Vorlage and stays
 * LINKED to it: a change to the Vorlage reaches every block that uses it (only a pose set in the
 * block itself stays, it belongs to the scene). The Vorlagen live on this PC in
 * ~/ki-studio/Bibliothek/Blender/vorlagen.json (app/api/blender-vorlagen) – never in git.
 */

/** DAZ figures: what the Goldener Workflow builds the figure from (its library, lib/studio/goldener-workflow). */
export type VorlageDaz = {
  /** the character (.duf, relative to the DAZ library) */
  figur: string
  hd?: boolean
  kleidung: string[]
  /** piece → part ("" = the piece) → colour preset */
  kleidungFarbe: Record<string, Record<string, string>>
  haar: string[]
  haarfarbe: string
  haarVariante: string | null
  /** eye colour: id from blender/daz/augen.json ("01"…"16"), none = the figure's own eyes */
  augen?: string
  /** nail polish "#rrggbb", none = natural nails */
  naegel?: string
  /** the looks of blender/daz/aussehen.json (Hendrik 20.11.2026) – baked into the figure when it is
      built; none = as before: eyebrow colour (else the hair's), lip colour, make-up set, eyeliner */
  brauen?: string
  lippen?: string
  /** a complete make-up set (Eight, Amelia komplett) – only older Vorlagen still wear one (22.11.2026: in parts) */
  makeup?: string
  /** eyeliner: an id from aussehen.json „lidstrich“ or a colour of its own "#rrggbb" (22.11.2026) */
  lidstrich?: string
  /** the make-up in its parts (Kleiderschrank 22.11.2026): ids from aussehen.json „grundierung“, „rouge“, „lidschatten“ */
  grundierung?: string
  rouge?: string
  lidschatten?: string
  /** eyebrow style (Kleiderschrank K4): id from blender/daz/aussehen.json „brauenform“, none = the figure's own */
  brauenform?: string
  /** fine sliders of the looks (K4): lip fullness and gloss, nail gloss, skin structure, blush – id → value, only
      what is not 0 (blender/daz/daz_feinregler.py) */
  feinregler?: Record<string, number>
  /** head blends of other Genesis 9 figures, id → 0…1 */
  kopf?: Record<string, number>
  /** height (−1…1) and proportions (0…1), id → value */
  koerper?: Record<string, number>
  /** layers of the clothes (Hendrik 21.11.2026): piece → 0…4, only where it differs from the
      suggestion of the library (GwEintrag.schicht) – baked into the figure */
  schichten?: Record<string, number>
  /** distance of the layers in mm (0…5), none = GW_ABSTAND_STANDARD */
  abstand?: number
  /** fabric sliders per piece worn (Kleiderschrank K3, Hendrik 21.11.2026): piece → its sliders, only what
      differs from neutral – baked into the figure (blender/daz/daz_stoff.py) */
  stoff?: Record<string, DazStoff>
}

/** The fabric sliders of one piece (blender/daz/daz_stoff.py): brightness −0.5…0.5, colour strength −1…1,
    gloss −1 (matt) … 1, extra distance −2…6 mm, the piece's own shapes (id → value). 0 = as delivered. */
export type DazStoff = {
  hell?: number
  satt?: number
  glanz?: number
  abstand?: number
  formen?: Record<string, number>
  /** cloth simulation values changed by hand (blender/daz/daz_stoffsim.py, only dForce pieces; missing = the
      manufacturer's value): stiffness (bending) 0…1, weight in g/m², stretch firmness 0…1, friction 0…1 */
  sim?: DazStoffSim
}

export type DazStoffSim = {
  steif?: number
  dichte?: number
  dehnung?: number
  reibung?: number
}

export type BlenderVorlage = {
  id: string
  name: string
  /** the person it dresses: "<folder>/<file>" of a model in Bibliothek/Blender/Personen, or
      "daz:<character .duf>" for a DAZ figure */
  person: string
  personName: string
  /** what Blender renders: the model's folder and file (for a DAZ figure the figure built from `daz`) */
  pfad: string
  blend: string
  /** clothes and accessories left out */
  ausblenden: string[]
  /** a piece's colour (object name → "#rrggbb"): one of the colours the piece offers itself
      (ki_farben in the .blend, e.g. die Professorin) – Blender tints its material when rendering */
  farben?: Record<string, string>
  /** the standard pose: a DAZ pose (.duf) or the arms hanging down (Auto-Rig Pro) */
  dazPose?: string
  pose?: "locker"
  daz?: VorlageDaz
  /** its picture (a URL the studio can show) */
  vorschau?: string
  /** what the picture shows (auswahlSchluessel) – a picture of another choice is not shown as hers */
  vorschauFuer?: string
  /** the person's first Vorlage – the one a block takes when only the person is chosen */
  standard?: boolean
  /** last change (ms) */
  zeit: number
}

/** The first exported DAZ figures (Bibliothek/DAZ/Blender, linked into Blender/Personen as
    „Eight“ and „Eight HD“): replaced by the figure dressed from the DAZ library here, so they are
    left out of every choice. Nothing is deleted – blocks that still use them keep working. The same
    for the Professor's FemaleBase: another woman, her Vorlagen became the Professorin's. */
export const personAusgeblendet = (person: string) =>
  person.includes("/Bibliothek/DAZ/Blender/") ||
  person.endsWith(PROFESSORIN.alt)

/** Die Professorin (Hendrik 19.11.2026): ONE model – the woman in the suit with glasses
    (ProfessionalGirl). Blender renders her from a derived copy of that file, where the suit is split
    into its pieces (blender/professorin_teilen.py): Jacke, Bluse, Hose, Schuhe – chosen one by one
    like Eight's clothes; the bikini under the suit is always on. The original file is never changed.
    Her picture is Hendrik's photo. The FemaleBase file (another woman) is gone – its Vorlagen became
    hers (app/api/blender-vorlagen). */
export const PROFESSORIN = {
  anzug: "/Professor – ProfessionalGirl/ProfessionalGirl(AutoRig).blend",
  /** the derived file beside the original, with the suit in pieces */
  teile: "ProfessionalGirl-Teile.blend",
  alt: "/Professor – FemaleBase/FemapleBase(AutoRig).blend",
  name: "Professorin",
  bild: "/api/blender-vorlagen?passbild=professor-frau-anzug.webp",
} as const

export const istProfessorin = (person: string) =>
  person.endsWith(PROFESSORIN.anzug)

/** Does the Vorlage's picture show uncovered skin? Die Professorin without her jacket (bikini top,
    bare midriff) or without her trousers (the bikini bottom) – as strict as Eight's FSK 18 (a bikini is
    underwear and does not count, lib/studio/professorin-kleidung.ts): the picture waits behind the
    „18“ sticker while the protection is on (the „NO FAB!“ penguin is no longer shown since 26.11.2026). */
export const zeigtHaut = (v: { person: string; ausblenden: string[] }) =>
  istProfessorin(v.person) && profBedeckung(v.ausblenden).length > 0

/** The file a person's Vorlagen render: for the Professorin the derived file with the suit in pieces,
    otherwise the library's own. */
export function vorlagenDatei(person: string, blend: string): string {
  return istProfessorin(person) ? PROFESSORIN.teile : blend
}

/** Two files of the same figure? (the Professorin's original and her derived file count as one) */
const figurDatei = (blend: string | undefined) =>
  blend === PROFESSORIN.teile ? PROFESSORIN.anzug.split("/").at(-1) : blend

/** What a Vorlage's picture depends on: file, what is worn (a piece that only works with another
    goes with it – nurMit), colours, pose. Two choices with the same key look the same. */
export function auswahlSchluessel(
  v: Pick<
    BlenderVorlage,
    "blend" | "ausblenden" | "farben" | "pose" | "dazPose"
  >,
  stuecke: {
    name: string
    immer_an?: boolean
    nur_mit?: string
    pflicht_ohne?: string[]
  }[] = []
): string {
  const aus = new Set(v.ausblenden)
  for (const s of stuecke) if (s.immer_an) aus.delete(s.name)
  // a piece that must stay on while what covers it is off (the bikini top without the jacket)
  const bleibt = stuecke.filter((s) =>
    s.pflicht_ohne?.some(
      (n) => aus.has(n) || !stuecke.some((x) => x.name === n)
    )
  )
  for (const s of bleibt) aus.delete(s.name)
  for (const s of stuecke)
    if (s.nur_mit && aus.has(s.nur_mit) && !s.immer_an) aus.add(s.name)
  const farben = Object.entries(v.farben ?? {})
    .filter(([name]) => !aus.has(name))
    .sort(([a], [b]) => a.localeCompare(b))
  return JSON.stringify([
    v.blend,
    [...aus].sort(),
    farben,
    v.pose ?? "",
    v.dazPose ?? "",
  ])
}

/** A person's own name and picture, where Hendrik gave one (instead of the file's). */
export const personEigen = (
  person: string
): { name: string; bild: string } | undefined =>
  istProfessorin(person)
    ? { name: PROFESSORIN.name, bild: PROFESSORIN.bild }
    : undefined

const API = "/api/blender-vorlagen"

async function ruf<T>(body?: unknown): Promise<T> {
  const antwort = await fetch(API, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  })
  const daten = (await antwort.json().catch(() => ({}))) as T & {
    error?: string
  }
  if (!antwort.ok) throw new Error(daten.error ?? "Das hat nicht geklappt.")
  return daten
}

/** What a block takes from its Vorlage – the block's own pose (poseEigen) stays. */
export function mitVorlage(
  modell: ModelChoice,
  v: BlenderVorlage
): ModelChoice {
  const eigen = modell.poseEigen
  return {
    ...modell,
    vorlage: v.id,
    pfad: v.pfad,
    blend: v.blend,
    ausblenden: v.ausblenden,
    farben: v.farben && Object.keys(v.farben).length ? v.farben : undefined,
    // groups switched off belong to the old block design: the Vorlage says what is worn
    aus: modell.aus?.filter((g) => g === "umgebung"),
    ...(eigen ? {} : { pose: v.pose, dazPose: v.dazPose }),
  }
}

/** A Tutorial's figure chosen by file before the Vorlagen (vorlageSuchen, version 15): the Vorlage
    of the same file – a shown person's, its standard first (Eight-Number08-HD → the DAZ Eight,
    ProfessionalGirl anywhere → the Professorin, whose Vorlagen render her derived file). The block's own pose stays its own. Nothing
    found: null (it is tried again next time). */
export function vorlageFuer(
  modell: ModelChoice,
  vorlagen: BlenderVorlage[]
): ModelChoice | null {
  const passend = vorlagen
    .filter(
      (v) =>
        figurDatei(v.blend) === figurDatei(modell.blend) &&
        !personAusgeblendet(v.person)
    )
    .sort(
      (a, b) =>
        Number(b.pfad === modell.pfad) - Number(a.pfad === modell.pfad) ||
        Number(!!b.standard) - Number(!!a.standard)
    )
  const v = passend[0]
  if (!v) return null
  const eigen =
    (!!modell.pose && modell.pose !== v.pose) ||
    (!!modell.dazPose && modell.dazPose !== v.dazPose)
  return mitVorlage(
    { ...modell, vorlageSuchen: undefined, poseEigen: eigen },
    v
  )
}

/** Does the block still show what its Vorlage says? */
function stimmt(modell: ModelChoice, v: BlenderVorlage) {
  const neu = mitVorlage(modell, v)
  return (
    neu.pfad === modell.pfad &&
    neu.blend === modell.blend &&
    neu.pose === modell.pose &&
    neu.dazPose === modell.dazPose &&
    JSON.stringify(neu.ausblenden ?? []) ===
      JSON.stringify(modell.ausblenden ?? []) &&
    JSON.stringify(neu.farben ?? {}) === JSON.stringify(modell.farben ?? {})
  )
}

/** Every Blender-Modell block of every workflow that uses a Vorlage takes its current state (the
    renders made from the old one are not carried on – the model's key changes). */
export function vorlagenAbgleichen(vorlagen: BlenderVorlage[]) {
  const byId = new Map(vorlagen.map((v) => [v.id, v]))
  const store = useFashionFlows.getState()
  for (const [flowId, flow] of Object.entries(store.flows)) {
    if (!flow?.blocks) continue
    const alt = flow.blocks.filter(
      (b): b is FlowBlock & { modell: ModelChoice } => {
        const v = b.modell?.vorlage ? byId.get(b.modell.vorlage) : undefined
        return !!v && !stimmt(b.modell!, v)
      }
    )
    if (!alt.length) continue
    store.change(flowId, (f) => ({
      ...f,
      blocks: f.blocks.map((b) => {
        const v = b.modell?.vorlage ? byId.get(b.modell.vorlage) : undefined
        return v && b.modell && !stimmt(b.modell, v)
          ? {
              ...b,
              modell: mitVorlage(b.modell, v),
              status: "idle",
              error: undefined,
            }
          : b
      }),
    }))
  }
}

/** How many blocks in all workflows use a Vorlage. */
export function vorlageBenutzt(id: string): number {
  return Object.values(useFashionFlows.getState().flows).reduce(
    (n, flow) =>
      n + (flow?.blocks?.filter((b) => b.modell?.vorlage === id).length ?? 0),
    0
  )
}

type VorlagenState = {
  vorlagen: BlenderVorlage[]
  /** pictures rendered for a choice (auswahlSchluessel → URL) – going back to a choice shows its picture */
  bilder: Record<string, string>
  /** keeps a picture for a choice (on this PC, beside the Vorlagen) */
  bildMerken: (schluessel: string, url: string) => Promise<void>
  geladen: boolean
  fehler: string | null
  /** the person the „Blender-Modelle“ page shows (the block's folder button jumps there) */
  person: string | null
  setPerson: (person: string | null) => void
  laden: () => Promise<void>
  /** saves (new or changed) – linked blocks follow at once */
  speichern: (
    v: Omit<BlenderVorlage, "id" | "zeit"> & { id?: string }
  ) => Promise<BlenderVorlage>
  loeschen: (id: string) => Promise<void>
  /** a person without any Vorlage gets its standard one (nothing happens when it has one) */
  standardAnlegen: (v: Omit<BlenderVorlage, "id" | "zeit">) => Promise<void>
}

export const useBlenderVorlagen = create<VorlagenState>()((set) => ({
  vorlagen: [],
  bilder: {},
  geladen: false,
  fehler: null,
  person: null,
  setPerson: (person) => set({ person }),
  laden: async () => {
    try {
      const { vorlagen, bilder } = await ruf<{
        vorlagen: BlenderVorlage[]
        bilder?: Record<string, string>
      }>()
      set({ vorlagen, bilder: bilder ?? {}, geladen: true, fehler: null })
      vorlagenAbgleichen(vorlagen)
    } catch (caught) {
      set({
        geladen: true,
        fehler: caught instanceof Error ? caught.message : String(caught),
      })
    }
  },
  bildMerken: async (schluessel, url) => {
    set((s) => ({ bilder: { ...s.bilder, [schluessel]: url } }))
    const { bilder } = await ruf<{ bilder: Record<string, string> }>({
      aktion: "bild",
      schluessel,
      url,
    })
    set({ bilder })
  },
  speichern: async (v) => {
    const { vorlage, vorlagen } = await ruf<{
      vorlage: BlenderVorlage
      vorlagen: BlenderVorlage[]
    }>({ aktion: "speichern", vorlage: v })
    set({ vorlagen })
    vorlagenAbgleichen(vorlagen)
    return vorlage
  },
  standardAnlegen: async (v) => {
    const { vorlagen } = await ruf<{ vorlagen: BlenderVorlage[] }>({
      aktion: "standard",
      vorlage: v,
    })
    set({ vorlagen })
  },
  loeschen: async (id) => {
    const { vorlagen } = await ruf<{ vorlagen: BlenderVorlage[] }>({
      aktion: "loeschen",
      id,
    })
    set({ vorlagen })
    // blocks that used it keep what they have, but are no longer linked
    const store = useFashionFlows.getState()
    for (const [flowId, flow] of Object.entries(store.flows))
      if (flow?.blocks?.some((b) => b.modell?.vorlage === id))
        store.change(flowId, (f) => ({
          ...f,
          blocks: f.blocks.map((b) =>
            b.modell?.vorlage === id
              ? { ...b, modell: { ...b.modell, vorlage: undefined } }
              : b
          ),
        }))
  },
}))
