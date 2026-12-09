/**
 * Live-Blender und „Blender schaut in die Datei“ aus dem Browser – über die Route /api/live-blender
 * statt über Server-Actions (die laufen pro Fenster nacheinander und stauten z. B. die Personenliste).
 * Gleiche Namen und Antworten wie die alten Actions in actions.ts, damit die Aufrufer nur den Import
 * tauschen.
 */
async function rufe(daten: Record<string, unknown>): Promise<unknown> {
  const r = await fetch("/api/live-blender", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(daten),
    cache: "no-store",
  })
  const json: unknown = await r.json().catch(() => null)
  if (!r.ok) {
    const fehler =
      json && typeof json === "object" && "error" in json
        ? String((json as { error: unknown }).error)
        : `Fehler ${r.status}`
    return { fehler }
  }
  return json
}

export const checkBlenderModel = (body: unknown) =>
  rufe({ art: "pruefen", body })
export const startLiveBlender = (body: unknown) => rufe({ art: "start", body })
export const orderLiveBlender = (id: unknown, body: unknown) =>
  rufe({ art: "bild", id, body })
export const loadLiveBlender = (id: unknown) => rufe({ art: "status", id })
export async function endLiveBlender(id: unknown): Promise<unknown> {
  const r = await rufe({ art: "ende", id })
  if (r && typeof r === "object" && "fehler" in r)
    throw new Error(String((r as { fehler: unknown }).fehler))
  return r
}
/** Shot-Planer „Speed“: die Figur als GLB – `{ status: "fertig", glb, info }`, `{ status: "laeuft" }`
    (nochmal fragen), `{ status: "fehler", text }` oder `{ fehler }`. */
export const loadFigurGlb = (body: unknown) => rufe({ art: "glb", body })
/** Shot-Planer „Blatt fertigstellen“: `{ request_id }` oder `{ fehler }`. */
export const startShotBlatt = (body: unknown) => rufe({ art: "blatt", body })
/** Stand: `{ status, position?, schritt?, url?, felder? }` oder `{ fehler }`. */
export const loadShotBlatt = (id: unknown) => rufe({ art: "blatt-status", id })
export const cancelShotBlatt = (id: unknown) =>
  rufe({ art: "blatt-abbrechen", id })
