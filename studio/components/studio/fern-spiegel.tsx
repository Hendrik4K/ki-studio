"use client"

import { useEffect } from "react"

import { useRolle } from "@/lib/studio/use-fernansicht"

/**
 * Fernansicht (Hendriks PC über den Tunnel, Rolle „fern“): zeichnet die Oberfläche mit rrweb auf und schickt
 * sie an /api/spiegel – das Zuschauerfenster auf kiste spielt sie live ab. Nur ein Tab zeichnet auf
 * (navigator.locks); jeder offene Tab meldet Lebenszeichen, beim Schließen kommt „ende“.
 * Passwortfelder blendet rrweb von sich aus aus; Leinwände (Canvas) werden nicht mitgeschickt.
 */
export function FernSpiegel() {
  const rolle = useRolle()
  useEffect(() => {
    if (rolle !== "fern") return
    const tab = crypto.randomUUID()
    let aus = false
    let warteschlange: unknown[] = []
    let stopAufnahme: (() => void) | undefined
    let vollbild: (() => void) | undefined
    let freigeben: () => void = () => {}

    const post = (art: string, extra: Record<string, unknown> = {}) =>
      fetch("/api/spiegel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ art, tab, ...extra }),
      })

    let sendet = false
    const leeren = async () => {
      if (sendet || warteschlange.length === 0) return
      sendet = true
      const ereignisse = warteschlange
      warteschlange = []
      try {
        const antwort = await post("ereignisse", { ereignisse })
        if (antwort.ok && ((await antwort.json()) as { checkout?: boolean }).checkout)
          vollbild?.()
      } catch {
        warteschlange = ereignisse.concat(warteschlange) // beim nächsten Mal noch einmal
      } finally {
        sendet = false
      }
    }

    const aufnehmen = async () => {
      const { record } = await import("rrweb")
      if (aus) return
      stopAufnahme =
        record({
          emit(ereignis) {
            warteschlange.push(ereignis)
          },
          checkoutEveryNms: 5 * 60_000, // regelmäßig ein Vollbild, damit ein neues Fenster schnell einsteigt
          inlineStylesheet: false, // beide Seiten laden dieselben Stylesheets vom Studio
          recordCanvas: false,
          sampling: { mousemove: 60, scroll: 120, input: "last" },
        }) ?? undefined
      vollbild = () => record.takeFullSnapshot(true)
    }

    if (navigator.locks) {
      void navigator.locks.request(
        "ki-studio-fernansicht",
        () =>
          new Promise<void>((resolve) => {
            freigeben = resolve
            if (aus) resolve()
            else void aufnehmen()
          })
      )
    } else void aufnehmen()

    const lebenszeichen = () => void post("puls").catch(() => {})
    lebenszeichen()
    const senden = window.setInterval(() => void leeren(), 250)
    const pulsen = window.setInterval(lebenszeichen, 5_000)
    const ende = () => {
      navigator.sendBeacon("/api/spiegel", JSON.stringify({ art: "ende", tab }))
    }
    const zurueck = (ereignis: PageTransitionEvent) => {
      if (ereignis.persisted) lebenszeichen()
    }
    window.addEventListener("pagehide", ende)
    window.addEventListener("pageshow", zurueck)
    return () => {
      aus = true
      window.clearInterval(senden)
      window.clearInterval(pulsen)
      window.removeEventListener("pagehide", ende)
      window.removeEventListener("pageshow", zurueck)
      stopAufnahme?.()
      freigeben()
    }
  }, [rolle])
  // Knöpfe, die etwas auf dem Bildschirm von kiste öffnen würden (data-nur-vor-ort), in der Fernansicht weg
  return rolle === "fern" || rolle === "zuschauer" ? (
    <style>{"[data-nur-vor-ort]{display:none!important}"}</style>
  ) : null
}
