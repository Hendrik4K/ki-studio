/** Vivix-Preise in Credits je Sekunde (1 Credit = 0,003 $), Stand der Doku 08.12.2026 – laut Vivix
    „befristete Black-Friday-Preise“. Vivix rechnet mit ungerundeten Sätzen; der Knopf zeigt gerundet. */
const JE_SEKUNDE: Record<string, Record<string, number>> = {
  "vivix-w1.2": { "720p": 5 / 3, "1080p": 10 / 3, "1440p": 5 },
  "vivix-w1.2-auto": { "720p": 3, "1080p": 19 / 3, "1440p": 9.5 },
  "vivix-w1.2-fast": { "720p": 16 / 3, "1080p": 10, "1440p": 15 },
  "vivix-w1.2-ultrafast": { "720p": 28 / 3, "1080p": 40 / 3, "1440p": 20 },
}

/** Referenzbilder: 1–5 kosten 5 Credits je Auftrag, jedes weitere 5 dazu. */
function referenzKosten(anzahl: number): number {
  if (anzahl <= 0) return 0
  return 5 + Math.max(0, anzahl - 5) * 5
}

export type VivixKonto = "W" | "A"

/** Kosten eines W1.2-Auftrags in Credits (undefined, wenn die Einstellungen unbekannt sind). */
export function vivixKosten(
  modell: string,
  aufloesung: string,
  sekunden: number,
  referenzen: number
): number | undefined {
  const satz = JE_SEKUNDE[modell]?.[aufloesung]
  if (satz === undefined || !Number.isFinite(sekunden)) return undefined
  return satz * sekunden + referenzKosten(referenzen)
}

/** 10800 → „10.800“, 13.33 → „13,3“ */
export function credits(wert: number): string {
  return wert.toLocaleString("de-DE", { maximumFractionDigits: wert < 100 ? 1 : 0 })
}
