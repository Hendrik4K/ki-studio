"use client"

/** Stärken-Fächer: rechts neben einem Bildmodell im Modell-Menü liegen drei kleine Beispielbilder leicht
    übereinander gefächert (weißer Rand, jedes in seinem eigenen Format). Alle paar Sekunden wird eine
    Karte weich durch das nächste Bild ersetzt, so laufen nach und nach alle Favoriten durch.
    Bei „weniger Bewegung“ im System bleibt der Fächer stehen. Daten: `lib/studio/modell-staerken.ts`.
    Liegt die Maus auf dem Fächer, zeigt die Galerie dahinter die eigenen Bilder des Modells
    (`lib/studio/modell-vorschau.ts`). Ein Klick auf den Fächer öffnet die Beispielgalerie des Modells
    (`lib/studio/modell-galerie.ts`, Hendrik 04.12.2026) – das Modell bleibt dabei unverändert. */

import { useEffect, useRef, useState } from "react"

import { useReducedMotion } from "@/components/studio/gallery/use-reduced-motion"
import {
  FAECHER_KARTEN,
  FAECHER_TAKT_MS,
  STAERKEN_ORDNER,
  staerkenLaden,
  type StaerkenBild,
} from "@/lib/studio/modell-staerken"
import { galerieLaden, useGalerieOeffnen } from "@/lib/studio/modell-galerie"
import {
  useModellVorschau,
  VORSCHAU_VERZOEGERUNG_MS,
} from "@/lib/studio/modell-vorschau"

// Lage der drei Karten: links nach hinten gekippt, Mitte vorn, rechts nach vorn gekippt
const LAGE = [
  { x: 0, dreh: -9, z: 1 },
  { x: 22, dreh: 1, z: 3 },
  { x: 44, dreh: 10, z: 2 },
] as const

export function StaerkenFaecher({ modelId }: { modelId: string }) {
  const ordner = STAERKEN_ORDNER[modelId]
  const [bilder, setBilder] = useState<StaerkenBild[]>([])
  // welches Bild (Nummer in der Liste) in welcher Karte liegt, und wie oft schon gewechselt wurde
  const [stand, setStand] = useState({ karten: [0, 1, 2], schritt: 0 })
  const still = useReducedMotion()
  const vorschauZeigen = useModellVorschau((s) => s.zeigen)
  const vorschauLoesen = useModellVorschau((s) => s.loesen)
  const galerieOeffnen = useGalerieOeffnen((s) => s.oeffnen)
  const warten = useRef<number | undefined>(undefined)

  // die Beispielbilder schon laden, solange das Menü offen ist – die Vorschau steht dann sofort
  useEffect(() => {
    void galerieLaden(modelId)
  }, [modelId])

  // Menü zu oder anderes Modell: die Vorschau endet mit dem Fächer
  useEffect(
    () => () => {
      window.clearTimeout(warten.current)
      vorschauLoesen(modelId)
    },
    [modelId, vorschauLoesen]
  )

  useEffect(() => {
    if (!ordner) return
    let aktiv = true
    void staerkenLaden().then((liste) => {
      if (aktiv) setBilder(liste[ordner] ?? [])
    })
    return () => {
      aktiv = false
    }
  }, [ordner])

  useEffect(() => {
    if (still || bilder.length <= FAECHER_KARTEN) return
    const takt = window.setInterval(() => {
      setStand(({ karten, schritt }) => {
        // reihum eine Karte tauschen; das nächste Bild ist das erste, das gerade nicht liegt
        const platz = schritt % FAECHER_KARTEN
        const hoechstes = Math.max(...karten)
        let naechstes = (hoechstes + 1) % bilder.length
        while (karten.includes(naechstes)) naechstes = (naechstes + 1) % bilder.length
        const neu = [...karten]
        neu[platz] = naechstes
        return { karten: neu, schritt: schritt + 1 }
      })
    }, FAECHER_TAKT_MS)
    return () => window.clearInterval(takt)
  }, [still, bilder.length])

  if (!ordner || bilder.length === 0) return null
  return (
    <span
      aria-hidden
      title="Alle Beispielbilder ansehen"
      className="relative ml-3 block h-14 w-28 shrink-0 cursor-pointer self-center"
      // die Liste wählt sonst beim Loslassen das Modell: hier nur die Galerie öffnen und das Menü schließen
      onPointerDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onPointerUp={(event) => {
        event.stopPropagation()
        window.clearTimeout(warten.current)
        vorschauLoesen(modelId)
        galerieOeffnen(modelId)
        event.currentTarget.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
        )
      }}
      onClick={(event) => event.stopPropagation()}
      onPointerEnter={() => {
        window.clearTimeout(warten.current)
        warten.current = window.setTimeout(
          () => vorschauZeigen(modelId),
          VORSCHAU_VERZOEGERUNG_MS
        )
      }}
      onPointerLeave={() => {
        window.clearTimeout(warten.current)
        vorschauLoesen(modelId)
      }}
    >
      {stand.karten.slice(0, Math.min(FAECHER_KARTEN, bilder.length)).map((nummer, platz) => {
        const bild = bilder[nummer]
        const lage = LAGE[platz]
        if (!bild || !lage) return null
        return (
          // die Lage sitzt außen, das Einblenden innen – sonst überschreibt die Einblend-Animation die Drehung
          <span
            key={`${platz}-${nummer}`}
            className="pointer-events-none absolute top-1/2"
            style={{
              left: lage.x,
              zIndex: lage.z,
              transform: `translateY(-50%) rotate(${lage.dreh}deg)`,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- kleine feste webp-Dateien */}
            <img
              src={`/modell-staerken/${bild.datei}`}
              alt=""
              title={bild.titel}
              loading="lazy"
              draggable={false}
              // die Bilder liegen nur lokal (app/api/lokale-vorschau): fehlt eines, nicht als schwarzes Feld zeigen
              onError={(event) => {
                event.currentTarget.style.display = "none"
              }}
              className="block h-11 w-auto max-w-16 rounded-[3px] border-2 border-white object-cover shadow-[0_2px_6px_rgba(0,0,0,0.55)] animate-in fade-in duration-700"
            />
          </span>
        )
      })}
    </span>
  )
}
