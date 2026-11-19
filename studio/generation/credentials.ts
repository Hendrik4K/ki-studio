export const PLATFORM_KEY_COOKIE = "api_key"

export const PLATFORM_KEY_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 24 * 30,
}

export class MissingCredentialsError extends Error {
  constructor() {
    super("Für Cloud-Modelle fehlt der Higgsfield-Schlüssel – in der Seitenleiste unten eintragen.")
    this.name = "MissingCredentialsError"
  }
}

export function encodeCredentials(apiKey: string): string {
  return JSON.stringify({ apiKey })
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

export function parseCredentialInput(data: unknown): { apiKey: string } {
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Bitte einen Schlüssel eingeben")
  }
  const record = data as { apiKey?: unknown; api_key?: unknown }
  const apiKey = record.apiKey ?? record.api_key
  if (typeof apiKey !== "string" || !apiKey.trim())
    throw new Error("Bitte einen Schlüssel eingeben")
  return { apiKey: requireApiKey(apiKey) }
}

export function toAuthorizationHeader(apiKey: string): string {
  // KI-Kiste: die Brücke dort nimmt nur den Zugangsschlüssel an (studio/lib/studio/zugang.ts)
  if (apiKey === "lokal" && process.env.KI_ZUGANG) return `Key ${process.env.KI_ZUGANG}`
  return `Key ${requireApiKey(apiKey)}`
}

function requireApiKey(apiKey: string): string {
  const key = apiKey.trim()
  if (!key) throw new Error("Bitte einen Schlüssel eingeben")
  if (/[^\x21-\x7E]/.test(key))
    throw new Error(
      "Füge den Schlüssel genau so ein, wie er auf open.higgsfield.ai kopiert wurde"
    )
  return key
}
