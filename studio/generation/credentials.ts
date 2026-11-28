/**
 * Schlüssel für die Brücke. Die Brücke auf diesem PC und auf kiste braucht keinen eigenen Schlüssel:
 * Server-Code schickt „lokal“ (auf kiste wird daraus KI_ZUGANG). Der Zugang zu kiste selbst läuft über
 * das signierte Cookie aus `lib/studio/zugang.ts`, nicht hierüber.
 *
 * Das Cookie `api_key` stammt aus der Zeit der Higgsfield-Cloud (Dialog am 28.11.2026 entfernt). Ein noch
 * gespeichertes wird weiter gelesen, damit sich nichts ändert; neu gesetzt wird es nicht mehr.
 */
export const PLATFORM_KEY_COOKIE = "api_key"

export class MissingCredentialsError extends Error {
  constructor() {
    super("Die Brücke ist weder auf diesem PC noch auf kiste eingestellt – HF_API_BASE_URL prüfen.")
    this.name = "MissingCredentialsError"
  }
}

export function decodeCredentials(
  raw: string | undefined
): { apiKey: string } | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
      return null
    const apiKey = (parsed as { apiKey?: unknown }).apiKey
    if (typeof apiKey !== "string" || !apiKey.trim()) return null
    return { apiKey: requireApiKey(apiKey) }
  } catch {
    return null
  }
}

export function toAuthorizationHeader(apiKey: string): string {
  // KI-Kiste: die Brücke dort nimmt nur den Zugangsschlüssel an (studio/lib/studio/zugang.ts)
  if (apiKey === "lokal" && process.env.KI_ZUGANG) return `Key ${process.env.KI_ZUGANG}`
  return `Key ${requireApiKey(apiKey)}`
}

function requireApiKey(apiKey: string): string {
  const key = apiKey.trim()
  if (!key) throw new Error("Der Schlüssel fehlt")
  if (/[^\x21-\x7E]/.test(key)) throw new Error("Der Schlüssel enthält ungültige Zeichen")
  return key
}
