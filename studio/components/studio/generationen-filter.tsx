"use client"

/** „Alle Generationen“ (Home › Alle ansehen), rechts neben der Überschrift (Hendrik 03.12.2026):
    ein Schalter „Alle / Bilder / Videos“ und rechts davon die Modelle, von denen es dabei Ergebnisse
    gibt. Seit 04.12.2026 sind beide Schiebeschalter mit grüner Blase; „Alle Modelle“ hebt die Wahl auf.
    Liegt die Maus auf einem Modell, zeigt die Galerie dessen Beispielbilder (Modell-Vorschau).
    Die Bereiche Bild und Video selbst bleiben ohne diese Knöpfe. */

import { useEffect, useRef } from "react"

import { SchiebeSchalter } from "@/components/studio/schiebe-schalter"
import { VORSCHAU_VERZOEGERUNG_MS } from "@/lib/studio/modell-vorschau"

export type GenerationenArt = "alle" | "image" | "video"

const ARTEN = [
  { id: "alle", name: "Alle" },
  { id: "image", name: "Bilder" },
  { id: "video", name: "Videos" },
] as const satisfies readonly { id: GenerationenArt; name: string }[]

/** steht für „kein einzelnes Modell“ im Modell-Schalter */
const ALLE_MODELLE = "__alle__"

export function GenerationenFilter({
  art,
  onArt,
  modelle,
  modell,
  onModell,
  onModellZeigen,
}: {
  art: GenerationenArt
  onArt: (art: GenerationenArt) => void
  /** die Modelle mit Ergebnissen in dieser Art, in der Reihenfolge des Modell-Menüs */
  modelle: { id: string; name: string }[]
  modell: string | null
  onModell: (id: string | null) => void
  /** Maus auf einem Modell bzw. wieder weg */
  onModellZeigen?: (id: string | null) => void
}) {
  // wie beim Stärken-Fächer: erst nach kurzem Verweilen – kein Flackern beim Vorbeifahren
  const warten = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(warten.current), [])
  const zeigen = (id: string | null) => {
    window.clearTimeout(warten.current)
    if (!id) return onModellZeigen?.(null)
    warten.current = window.setTimeout(
      () => onModellZeigen?.(id),
      VORSCHAU_VERZOEGERUNG_MS
    )
  }
  return (
    <div className="flex min-w-0 items-center gap-3 overflow-x-auto [scrollbar-width:none]">
      <SchiebeSchalter
        label="Welche Ergebnisse"
        optionen={ARTEN}
        wert={art}
        onWert={onArt}
      />
      {modelle.length > 1 ? (
        <SchiebeSchalter
          label="Nur Ergebnisse eines Modells zeigen"
          optionen={[
            { id: ALLE_MODELLE, name: "Alle Modelle", title: "Ergebnisse aller Modelle" },
            ...modelle.map((m) => ({
              id: m.id,
              name: m.name,
              title: `Nur Ergebnisse von ${m.name} zeigen`,
            })),
          ]}
          wert={modell ?? ALLE_MODELLE}
          onWert={(id) => onModell(id === ALLE_MODELLE ? null : id)}
          onZeigen={
            onModellZeigen
              ? (id) => zeigen(id === ALLE_MODELLE ? null : id)
              : undefined
          }
        />
      ) : null}
    </div>
  )
}
