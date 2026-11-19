"use client"

import "rrweb/dist/style.css"

import { useEffect, useRef, useState } from "react"
import type { eventWithTime, Replayer } from "rrweb"
import { Radio } from "lucide-react"

/** So viel später als die Fernansicht spielt das Fenster ab – fängt Schwankungen im Netz auf. */
const VERZUG_MS = 600
const ABFRAGE_MS = 300
const BANNER_PX = 36

/**
 * Zuschauerfenster auf dem Bildschirm von kiste: spielt live ab, was in der Fernansicht auf Hendriks PC
 * passiert (rrweb, Ereignisse von /api/spiegel). Nur Ansicht – die abgespielte Seite hat keine Skripte und
 * nimmt keine Eingaben an; das Studio selbst läuft hier nicht (keine eigenen Abfragen, keine Grafikkarte).
 */
export function Zuschauer() {
  const buehne = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState(false)

  useEffect(() => {
    const ziel = buehne.current
    if (!ziel) return
    let aus = false
    let seq = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let spieler: Replayer | null = null
    let groesse = { breite: 1920, hoehe: 1080 }

    const anpassen = () => {
      const huelle = ziel.querySelector<HTMLElement>(".replayer-wrapper")
      if (!huelle) return
      const platzB = window.innerWidth
      const platzH = window.innerHeight - BANNER_PX
      const faktor = Math.min(platzB / groesse.breite, platzH / groesse.hoehe)
      huelle.style.transformOrigin = "top left"
      huelle.style.transform = `scale(${faktor})`
      huelle.style.position = "absolute"
      huelle.style.left = `${Math.max(0, (platzB - groesse.breite * faktor) / 2)}px`
      huelle.style.top = `${Math.max(0, (platzH - groesse.hoehe * faktor) / 2)}px`
    }

    const neuAufbauen = async (ereignisse: eventWithTime[]) => {
      const { Replayer: Abspieler } = await import("rrweb")
      if (aus) return
      spieler?.destroy()
      ziel.replaceChildren()
      spieler = new Abspieler([], {
        root: ziel,
        liveMode: true,
        // aufgelaufene Änderungen (Fenster öffnet mitten in der Sitzung) direkt ins sichtbare Fenster: im
        // Live-Modus würde rrweb sie sonst nur in sein virtuelles DOM spielen und nie übertragen
        useVirtualDom: false,
        mouseTail: false,
        showWarning: false,
        triggerFocus: false,
        UNSAFE_replayCanvas: false,
      })
      spieler.on("resize", (daten) => {
        const d = daten as { width: number; height: number }
        groesse = { breite: d.width, hoehe: d.height }
        anpassen()
      })
      // Grundlinie = jüngstes Ereignis: Älteres im Puffer wird sofort nachgezogen, Neues kommt in Echtzeit
      const juengstes = ereignisse[ereignisse.length - 1]?.timestamp ?? Date.now()
      spieler.startLive(juengstes - VERZUG_MS)
      for (const ereignis of ereignisse) spieler.addEvent(ereignis)
      anpassen()
    }

    const holen = async () => {
      try {
        const antwort = await fetch(`/api/spiegel?ab=${seq}`, { cache: "no-store" })
        if (antwort.ok) {
          const daten = (await antwort.json()) as {
            seq: number
            neu: boolean
            aktiv: boolean
            ereignisse: eventWithTime[]
          }
          if (daten.neu || !spieler) {
            if (daten.ereignisse.length > 0) {
              await neuAufbauen(daten.ereignisse)
              setLive(true)
            }
          } else for (const ereignis of daten.ereignisse) spieler.addEvent(ereignis)
          seq = daten.seq
          if (!daten.aktiv && spieler) {
            // Fernansicht beendet: kein stehengebliebenes letztes Bild zeigen
            spieler.destroy()
            spieler = null
            ziel.replaceChildren()
            setLive(false)
          }
        }
      } catch {
        // Studio kurz weg (Neustart): gleich noch einmal
      }
      if (!aus) timer = setTimeout(() => void holen(), ABFRAGE_MS)
    }

    void holen()
    window.addEventListener("resize", anpassen)
    return () => {
      aus = true
      if (timer) clearTimeout(timer)
      window.removeEventListener("resize", anpassen)
      spieler?.destroy()
    }
  }, [])

  return (
    <div className="fixed inset-0 overflow-hidden bg-background">
      <div
        className="flex items-center gap-2 border-b border-white/8 px-4 text-sm text-muted-foreground"
        style={{ height: BANNER_PX }}
      >
        <Radio
          className={live ? "size-4 animate-pulse text-red-400" : "size-4"}
          aria-hidden
        />
        <span className="font-medium text-foreground">
          {live ? "Live" : "Warte auf die Fernansicht …"}
        </span>
        <span>– KI-Studio auf kiste, gesteuert von Hendriks PC. Hier nur zuschauen.</span>
      </div>
      <div
        ref={buehne}
        className="pointer-events-none relative select-none"
        style={{ height: `calc(100vh - ${BANNER_PX}px)` }}
        aria-label="Live-Ansicht der Fernsteuerung"
      />
    </div>
  )
}
