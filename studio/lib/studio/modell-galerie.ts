/** Modell-Vorschau als feste Beispielgalerie (Hendrik 04.12.2026), Seite: Bilder laden (einmal je Modell),
    als Galerie-Kacheln für die Hover-Vorschau umformen, und welche Galerie gerade offen ist.
    Ordner und Route: `modell-galerie-ordner.ts`, `app/api/modell-vorschau/route.ts`. */

import { useEffect, useState } from "react"
import { create } from "zustand"

import type { GalleryItem } from "@/components/studio/gallery/gallery-types"

import { GALERIE_ORDNER, type GalerieBild } from "./modell-galerie-ordner"

export { GALERIE_ORDNER, type GalerieBild }

const geladen = new Map<string, Promise<GalerieBild[]>>()
const fertig = new Map<string, GalerieBild[]>()

/** die Bilder eines Modells – einmal je Seite; bei einem Fehler beim nächsten Mal neu versuchen */
export function galerieLaden(modelId: string): Promise<GalerieBild[]> {
  if (!GALERIE_ORDNER[modelId]) return Promise.resolve([])
  let laden = geladen.get(modelId)
  if (!laden) {
    laden = fetch(`/api/modell-vorschau?modell=${encodeURIComponent(modelId)}`)
      .then((antwort) => {
        if (!antwort.ok) throw new Error(String(antwort.status))
        return antwort.json() as Promise<GalerieBild[]>
      })
      .then((bilder) => {
        fertig.set(modelId, bilder)
        return bilder
      })
      .catch(() => {
        geladen.delete(modelId)
        return []
      })
    geladen.set(modelId, laden)
  }
  return laden
}

/** neu einlesen (Hendrik hat im Ordner etwas gelöscht oder dazugelegt) */
export function galerieVergessen(modelId: string) {
  geladen.delete(modelId)
  fertig.delete(modelId)
}

/** Die Bilder eines Modells; `undefined`, solange sie laden oder es keine Galerie gibt. */
export function useGalerieBilder(
  modelId: string | null,
  neu = 0
): GalerieBild[] | undefined {
  const [stand, setStand] = useState<{ id: string; bilder: GalerieBild[] } | null>(null)
  useEffect(() => {
    if (!modelId || !GALERIE_ORDNER[modelId]) return
    let aktiv = true
    void galerieLaden(modelId).then((bilder) => {
      if (aktiv) setStand({ id: modelId, bilder })
    })
    return () => {
      aktiv = false
    }
  }, [modelId, neu])
  if (!modelId) return undefined
  if (stand?.id === modelId) return stand.bilder
  return fertig.get(modelId)
}

/** Galerie-Bilder als Kacheln für die Hover-Vorschau der Galerie */
export function galerieAlsKacheln(
  modelId: string,
  name: string,
  bilder: GalerieBild[]
): GalleryItem[] {
  return bilder.map((bild) => ({
    id: `vorschau-${modelId}-${bild.datei}`,
    runId: `vorschau-${modelId}`,
    createdAt: 0,
    kind: "image",
    status: "ready",
    src: bild.src,
    width: bild.breite,
    height: bild.hoehe,
    prompt: bild.prompt,
    alt: bild.prompt || name,
    modelLabel: name,
    modelId,
    settings: {},
    groupId: `vorschau-${modelId}`,
    groupLabel: name,
  }))
}

/** Klick auf den Stärken-Fächer im Modell-Menü: diese Galerie öffnen (layouts/studio.tsx zeigt sie). */
export const useGalerieOeffnen = create<{
  modelId: string | null
  mal: number
  oeffnen: (modelId: string) => void
}>((set) => ({
  modelId: null,
  mal: 0,
  oeffnen: (modelId) => set((s) => ({ modelId, mal: s.mal + 1 })),
}))
