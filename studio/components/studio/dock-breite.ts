"use client"

import { useEffect, useState } from "react"

/** höchstens so viel breiter als sonst wird das Eingabefeld */
const HOECHSTENS = 480

/**
 * Das Eingabefeld nutzt erst die Breite, dann eine zweite Zeile (Hendrik 09.12.2026): passen die Einstellungen
 * unter dem Prompt nicht mehr in eine Zeile, wird die Hülle mit `data-dock-huelle` um genau so viel breiter
 * (CSS-Variable `--q-dock-mehr`), solange der Bildschirm Platz hat. Erst danach rutscht der Rest in eine zweite
 * Zeile. Werden es wieder weniger Einstellungen, schrumpft das Feld zurück.
 *
 * Gibt einen Ref-Rückruf für die Zeile zurück – die Zeile wird beim Seitenwechsel neu angelegt, der Rückruf
 * bekommt immer die aktuelle.
 */
export function useDockBreite() {
  const [z, setZ] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const huelle = z?.closest<HTMLElement>("[data-dock-huelle]")
    if (!z || !huelle) return
    let mehr = 0
    let bild = 0
    const messen = () => {
      cancelAnimationFrame(bild)
      bild = requestAnimationFrame(() => {
        const kinder = Array.from(z.children).filter(
          (kind): kind is HTMLElement =>
            kind instanceof HTMLElement && kind.offsetParent !== null
        )
        const luecke = parseFloat(getComputedStyle(z).columnGap) || 0
        const noetig =
          kinder.reduce((summe, kind) => summe + kind.getBoundingClientRect().width, 0) +
          luecke * Math.max(0, kinder.length - 1)
        // > 0: die Zeile ist zu schmal · < 0: es ist Platz übrig
        const fehlt = Math.ceil(noetig - z.clientWidth)
        let neu = Math.min(HOECHSTENS, Math.max(0, mehr + fehlt))
        // die Hülle ist schon so breit wie der Bildschirm erlaubt: nicht weiter wachsen, die zweite Zeile übernimmt
        const grenze = parseFloat(getComputedStyle(huelle).maxWidth)
        if (neu > mehr && huelle.getBoundingClientRect().width + 1 < grenze) neu = mehr
        if (Math.abs(neu - mehr) < 1) return
        mehr = neu
        huelle.style.setProperty("--q-dock-mehr", `${neu}px`)
        // noch einmal nachsehen: an der Bildschirmgrenze ändert sich die Breite nicht, der Beobachter meldet sich dann nicht
        messen()
      })
    }
    const groesse = new ResizeObserver(messen)
    const beobachten = () => {
      groesse.disconnect()
      groesse.observe(z)
      for (const kind of Array.from(z.children)) groesse.observe(kind)
      messen()
    }
    // Einstellungen kommen hinzu oder fallen weg (anderes Modell, Einstellung an- oder abgehakt)
    const aenderung = new MutationObserver(beobachten)
    aenderung.observe(z, { childList: true })
    beobachten()
    return () => {
      cancelAnimationFrame(bild)
      groesse.disconnect()
      aenderung.disconnect()
      huelle.style.removeProperty("--q-dock-mehr")
    }
  }, [z])
  return setZ
}
