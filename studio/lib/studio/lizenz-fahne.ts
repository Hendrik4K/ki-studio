import liste from "./eingeschraenkte-modelle.json"

/**
 * Rote Fahne (10.12.2026): Modelle mit Lizenz-Einschränkung. Die Liste steht nur in
 * `eingeschraenkte-modelle.json` (die Brücke und die Skripte lesen dieselbe Datei über
 * `lizenz_fahne.py`). Keine Sperre: das Modell bleibt wählbar, seine Ergebnisse tragen eine Fahne.
 */
export type Einschraenkung = {
  kennung: string
  name: string
  grund: string
  regionen: string[]
  bedingung: string
  quelle: string
  /** Studio-Modelle (Katalog-Kennungen), deren Ergebnisse die Fahne bekommen */
  studio_modelle: string[]
  dateien: string[]
  namen: string[]
}

export const EINGESCHRAENKTE_MODELLE = liste.modelle as Einschraenkung[]

/** Die Einschränkungen eines Ergebnisses oder Modells: nach seiner Katalog-Kennung und/oder den
    Kennungen, die die Brücke im Verlauf eingetragen hat (Feld „lizenz“). */
export function einschraenkungenFuer(
  modelId?: string,
  kennungen?: readonly string[]
): Einschraenkung[] {
  return EINGESCHRAENKTE_MODELLE.filter(
    (e) =>
      (modelId !== undefined && e.studio_modelle.includes(modelId)) ||
      (kennungen?.includes(e.kennung) ?? false)
  )
}

/** „Nicht weitergeben/veröffentlichen – Lizenz: <Grund>“; undefined ohne Einschränkung. */
export function fahnenText(
  eintraege: readonly Einschraenkung[]
): string | undefined {
  if (!eintraege.length) return undefined
  const gruende = [
    ...new Set(
      eintraege.map((e) =>
        eintraege.length > 1 ? `${e.name}: ${e.grund}` : e.grund
      )
    ),
  ]
  return liste.fahne.replace("{grund}", gruende.join("; "))
}

/** Kurzform: der Fahnen-Text für ein Modell bzw. Ergebnis, sonst undefined. */
export function lizenzFahne(
  modelId?: string,
  kennungen?: readonly string[]
): string | undefined {
  return fahnenText(einschraenkungenFuer(modelId, kennungen))
}
