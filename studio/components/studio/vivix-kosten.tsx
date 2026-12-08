"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"

import { VIVIX_TEMPO } from "@/generation/catalog/models/vivix"
import type { MediaItem, ModelEntry } from "@/generation/catalog/types"
import { a1Kosten, credits, vivixKosten } from "@/lib/studio/vivix-preise"
import { useVivixGuthaben, vivixGuthabenNeu } from "@/lib/studio/use-vivix-guthaben"

/** Länge einer Tonspur in Sekunden (für den A1-Preis); undefined, solange unbekannt. */
function useTonDauer(url: string | undefined): number | undefined {
  const [dauer, setDauer] = useState<{ url: string; sekunden: number }>()
  useEffect(() => {
    if (!url) return
    const ton = new Audio()
    ton.preload = "metadata"
    ton.onloadedmetadata = () => setDauer({ url, sekunden: ton.duration })
    ton.src = url
    return () => {
      ton.onloadedmetadata = null
      ton.removeAttribute("src")
    }
  }, [url])
  return dauer && dauer.url === url ? dauer.sekunden : undefined
}

/** Generieren-Knopf eines Vivix-Modells (Hendrik 08.12.2026): was der Auftrag kostet und was danach
    auf dem Konto bleibt – W1.2 zahlt mit W-Credits, A1 mit A-Credits. Ohne Vivix-Modell: undefined. */
export function useVivixKnopf(
  model: ModelEntry,
  settings: Record<string, unknown>,
  media: MediaItem[],
  generating: boolean
): { cost?: ReactNode; title?: string } {
  const vivix = model.info?.runsOn === "vivix"
  const guthaben = useVivixGuthaben(vivix)
  const tonDauer = useTonDauer(
    model.id === "vivix-a1" ? media.find((item) => item.role === "audio")?.url : undefined
  )
  // ein Auftrag ist fertig (oder abgebrochen): gleich den neuen Kontostand holen
  const vorher = useRef(generating)
  useEffect(() => {
    if (vivix && vorher.current && !generating) vivixGuthabenNeu()
    vorher.current = generating
  }, [generating, vivix])
  if (!vivix) return {}
  if (guthaben && guthaben.schluessel === false)
    return { cost: "Schlüssel fehlt", title: "Vivix-Schlüssel fehlt: ~/.config/ki-studio/vivix-api-key" }
  const a1 = model.id === "vivix-a1"
  const konto = a1 ? guthaben?.A : guthaben?.W
  const rest = typeof konto === "number" ? `${credits(konto)} ${a1 ? "A" : "W"}` : "…"
  if (a1) {
    const kostenA1 = tonDauer === undefined ? undefined : a1Kosten(tonDauer)
    return {
      cost: kostenA1 === undefined ? `A1 · ${rest}` : `≈${credits(kostenA1)} · ${rest}`,
      title:
        kostenA1 === undefined
          ? "A1 zahlt mit A-Credits, etwa 2,4 A je Sekunde Ton. Mit Tonspur zeigt der Knopf den Preis."
          : `Kostet ≈${credits(kostenA1)} A-Credits (${credits(tonDauer ?? 0)} s Ton, ≈2,4 A je Sekunde, ` +
            `von Vivix nicht veröffentlicht, am 08.12. gemessen). Auf dem Konto: ${rest}.`,
    }
  }
  const kosten = vivixKosten(
    VIVIX_TEMPO[String(settings.tempo)] ?? "vivix-w1.2",
    String(settings.resolution ?? "720p"),
    Number(settings.duration ?? 5),
    media.filter((item) => item.role === "reference").length
  )
  return {
    cost: kosten === undefined ? rest : `≈${credits(kosten)} · ${rest}`,
    title:
      kosten === undefined
        ? undefined
        : `Kostet ≈${credits(kosten)} W-Credits (≈${(kosten * 0.003).toLocaleString("de-DE", {
            style: "currency",
            currency: "USD",
          })}). Auf dem Konto: ${rest}.${guthaben?.fehler ? ` ${guthaben.fehler}` : ""}`,
  }
}
