import { VIVIX_TEMPO } from "@/generation/catalog/models/vivix"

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

/** A1 (Avatar) in A-Credits je Sekunde Video – nicht dokumentiert, gemessen am 08.12.2026:
    ein Clip mit 3,9 s Ton (4,1 s Video) kostete 9,99 A. Das Video ist etwas länger als der Ton. */
export const A1_JE_SEKUNDE = 2.44
const A1_ZUSCHLAG_SEKUNDEN = 0.2

/** geschätzte A-Credits eines A1-Auftrags aus der Länge der Tonspur */
export function a1Kosten(tonSekunden: number): number | undefined {
  if (!Number.isFinite(tonSekunden) || tonSekunden <= 0) return undefined
  return (tonSekunden + A1_ZUSCHLAG_SEKUNDEN) * A1_JE_SEKUNDE
}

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

/** Ungefähre Kosten eines fertigen Vivix-Videos für die Galerie (Schalter „In Euro“, Hendrik 09.12.2026), in
    Euro aus dem Preis je Credit des letzten Kaufs (`euroJeCredit`). W1.2: aus Tempo, Auflösung und Dauer
    (Referenzbilder kennt die Galerie nicht, sie fehlen also). A1: aus der Länge des Videos. */
export function vivixLaufPreis(
  modelId: string | undefined,
  settings: Record<string, unknown>,
  euroJeCredit: number
): string | undefined {
  const sekunden = Number(settings.duration)
  let anzahl: number | undefined
  if (modelId === "vivix-a1") anzahl = a1Kosten(sekunden - A1_ZUSCHLAG_SEKUNDEN)
  else if (modelId === "vivix-w1.2") {
    const modell = VIVIX_TEMPO[String(settings.tempo ?? "Standard")] ?? "vivix-w1.2"
    anzahl = vivixKosten(modell, String(settings.resolution ?? "720p"), sekunden, 0)
  }
  if (anzahl === undefined || !(euroJeCredit > 0)) return undefined
  return euroText(anzahl * euroJeCredit)
}

/** Unter 1 € in ganzen Cent („≈ 2 ct“, mindestens „≈ 1 ct“), ab 1 € in Euro („≈ 1,25 €“) – Hendrik 09.12.2026:
    Leerzeichen nach dem ≈, 0,9 ct einfach als 1 ct. */
export function euroText(euro: number): string {
  if (euro >= 0.995) {
    return `≈ ${euro.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
  }
  return `≈ ${Math.max(1, Math.round(euro * 100))} ct`
}
