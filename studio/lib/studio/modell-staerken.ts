/** Stärken-Fächer im Modell-Menü: je Bildmodell eine Handvoll Beispielbilder aus dem Dauerlauf
    (30.11.–01.12.2026, Hendriks Auswahl). Bilder und Liste (`staerken.json`) liegen seit 10.12.2026 nur
    lokal unter `~/ki-studio/Lokale-Vorschau/modell-staerken/` (nicht im Repo, Lizenzen mit Umsatzgrenze) und
    kommen über `/modell-staerken/*` → app/api/lokale-vorschau. Ohne den Ordner gibt es keinen Fächer. Alles ausgesuchte, bekleidete Motive
    ohne Markenbezug – deshalb ohne FSK-18-Hülle. */

export type StaerkenBild = { datei: string; titel: string }

/** Modell-ID aus dem Katalog → Ordner unter Lokale-Vorschau/modell-staerken. Modelle ohne Eintrag zeigen keinen Fächer. */
export const STAERKEN_ORDNER: Readonly<Record<string, string>> = {
  "local-krea-2": "krea-2",
  "local-z-image-turbo": "z-image",
  "local-qwen-image-2.1": "qwen-image-2-1",
  "local-flux2-klein-4b": "flux-3-klein",
}

/** wie viele Karten gleichzeitig im Fächer liegen */
export const FAECHER_KARTEN = 3
/** alle wie viele Millisekunden eine Karte wechselt */
export const FAECHER_TAKT_MS = 2600

let geladen: Promise<Record<string, StaerkenBild[]>> | null = null

/** Die Liste einmal je Seite laden; bei einem Fehler beim nächsten Mal neu versuchen. */
export function staerkenLaden(): Promise<Record<string, StaerkenBild[]>> {
  geladen ??= fetch("/modell-staerken/staerken.json")
    .then((antwort) => {
      if (!antwort.ok) throw new Error(String(antwort.status))
      return antwort.json() as Promise<Record<string, StaerkenBild[]>>
    })
    .catch(() => {
      geladen = null
      return {}
    })
  return geladen
}
