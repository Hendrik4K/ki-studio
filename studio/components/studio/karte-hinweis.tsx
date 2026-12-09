"use client"

import { useEffect, useState } from "react"

import { useRolle } from "@/lib/studio/use-fernansicht"
import { AUF_KISTE, VIDEO01_NAME } from "@/lib/studio/zugang-namen"

/** Zustand der Grafikkarte von kiste (ki-studio-dienst karte): frei, KI_User-Tag, KI_User rechnet, Wechsel. */
export type Karte = {
  frei: boolean
  grund: "tag" | "ki_user" | "wechsel" | null
  bis: number | null
  ki_user_gb?: number
  text: string
}

const ALLE_MS = 30_000

/**
 * Studio auf kiste: ein schmaler Hinweis oben, solange die Karte nicht frei ist – „KI_User-Tag bis …“,
 * „KI_User rechnet“ oder „gleich Wechsel“. Aufträge warten dann in der Brücke (Video 01) bzw. sollten warten.
 * Für Video 01 zusätzlich ein kleines Schild „Video 01“, damit klar ist, wo man arbeitet.
 */
export function KarteHinweis() {
  const rolle = useRolle()
  const [karte, setKarte] = useState<Karte | null>(null)
  const zeigen = AUF_KISTE && (rolle === "video01" || rolle === "fern" || rolle === "vor-ort")

  useEffect(() => {
    if (!zeigen) return
    let aus = false
    const laden = () => {
      if (document.visibilityState !== "visible") return
      void fetch("/api/kiste", { cache: "no-store" })
        .then((r) => r.json() as Promise<{ kiste?: { karte?: Karte } }>)
        .then((d) => {
          if (!aus) setKarte(d.kiste?.karte ?? null)
        })
        .catch(() => {})
    }
    laden()
    const timer = window.setInterval(laden, ALLE_MS)
    document.addEventListener("visibilitychange", laden)
    return () => {
      aus = true
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", laden)
    }
  }, [zeigen])

  if (!zeigen) return null
  const belegt = karte && !karte.frei
  if (!belegt && rolle !== "video01") return null
  return (
    <div
      role="status"
      className={
        "pointer-events-none fixed left-1/2 top-2 z-50 -translate-x-1/2 rounded-full px-3 py-1 text-xs shadow-sm " +
        (belegt
          ? "bg-amber-100 text-amber-900 dark:bg-amber-900/80 dark:text-amber-50"
          : "bg-muted/90 text-muted-foreground")
      }
    >
      {rolle === "video01" ? <strong className="mr-1">{VIDEO01_NAME}</strong> : null}
      {belegt
        ? `${karte.text}${rolle === "video01" ? " Dein Auftrag wartet in der Warteschlange." : ""}`
        : karte
          ? karte.text
          : "rechnet auf KI-Kiste"}
    </div>
  )
}
