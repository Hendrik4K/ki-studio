import type { ModelEntry } from "@/generation/catalog"

/**
 * Was das Modellmenü zu einem Modell zusätzlich zeigt (Professor-Feedback 20.11.2026):
 * - eine kleine Krone am Symbol des stärksten Modells,
 * - eine weiße Box „x–y Sek.“: schnellste bis langsamste typische Dauer eines Auftrags.
 *
 * Die Dauern stammen aus den echten Läufen der Brücke auf diesem PC (Stand 20.11.2026):
 * ~/ki-studio/dauer.json (die letzten fünf Läufe je Modell und Auflösung) und
 * ~/ki-studio/rechenzeiten.json (je Ergebnisdatei). Einzelne Ausreißer – meist der erste Lauf,
 * der das Modell erst in die Grafikkarte lädt – sind weggelassen. Wo es keine Messung gibt,
 * steht „geschätzt“ dabei. Neue Messungen: die Zahlen hier von Hand nachziehen.
 */

/** Das stärkste Bildmodell: bekommt die Krone am Kamera-Symbol. */
export const STAERKSTE_MODELLE = new Set(["local-flux2-klein-4b"])

/** [schnellste, langsamste] typische Dauer in Sekunden, nach Modell-Kennung. */
const MODELL_DAUER: Record<string, [number, number]> = {
  // FLUX 3 Klein: 1 MP 28–73 s, 2 MP 49–55 s, 4 MP 72–123 s (einmal 118 s bei 1 MP: Laden)
  "local-flux2-klein-4b": [30, 120],
  // Krea 2 Turbo: 1 MP 45–75 s, 2 MP 86–110 s (einmal 175 s: Laden)
  "local-krea-2": [45, 110],
  // Z-Image-Turbo: 1 MP 30–65 s, 2 MP 56–98 s
  "local-z-image-turbo": [30, 95],
  // Qwen-Image 2.1 Turbo: bisher ein Lauf (1 MP, 28 s) – 2 MP geschätzt
  "local-qwen-image-2.1": [25, 60],
  // FLUX.2 Klein Base 4B (automatisch eingebunden): bisher ein Lauf (1 MP, 34 s) – Rest geschätzt
  "auto-flux-2-klein-base-4b": [30, 70],
  // Labor-PC „kiste“ (W7900): keine Messung hier – geschätzt
  "labor-flux2-dev": [60, 180],
  "labor-qwen-image-2512": [40, 120],
  "labor-z-image-turbo": [15, 45],
  // Wan 2.2 5B: 480p 142–423 s, 720p rund 2300 s
  "local-wan-2.2-5b": [140, 2300],
}

/** Werkzeuge auf diesem PC (Kennung local-tool-<werkzeug>, egal welches KI-Modell dahinter). */
const WERKZEUG_DAUER: Record<string, [number, number]> = {
  bearbeiten: [22, 80],
  hintergrund: [20, 90],
  person: [13, 62],
  freistellen: [2, 8],
  fashion: [14, 40],
  charakter: [14, 50],
  charakterkachel: [42, 50],
  veredeln: [30, 165],
  hochskalieren: [16, 75],
}

export function modellDauer(model: ModelEntry): [number, number] | undefined {
  const own = MODELL_DAUER[model.id]
  if (own) return own
  if (model.tool && model.info?.runsOn === "local")
    return WERKZEUG_DAUER[model.tool.id]
  return undefined
}

/** „30–120 Sek.“; ab drei Minuten in Minuten: „2–38 Min.“ */
export function dauerText([von, bis]: [number, number]): string {
  if (bis < 180) return `${Math.round(von)}–${Math.round(bis)} Sek.`
  return `${Math.max(1, Math.round(von / 60))}–${Math.round(bis / 60)} Min.`
}
