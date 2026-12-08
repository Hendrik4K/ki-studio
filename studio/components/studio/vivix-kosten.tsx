"use client"

import { useEffect, useRef, type ReactNode } from "react"

import { VIVIX_TEMPO } from "@/generation/catalog/models/vivix"
import type { MediaItem, ModelEntry } from "@/generation/catalog/types"
import { credits, vivixKosten } from "@/lib/studio/vivix-preise"
import { useVivixGuthaben, vivixGuthabenNeu } from "@/lib/studio/use-vivix-guthaben"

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
  if (a1)
    return {
      cost: `A1 · ${rest}`,
      title: "A1 zahlt mit A-Credits. Den Preis je Video nennt Vivix nicht – der Kontostand zeigt es danach.",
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
