import { parseUploadTicket, requireUploadContentType } from "./upload-contract"

export async function uploadMedia(file: File): Promise<{ url: string }> {
  const contentType = requireUploadContentType(file.type)
  const res = await fetch("/api/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType }),
  })
  let payload: unknown
  try {
    payload = await res.json()
  } catch {
    throw new Error(
      `Der Upload ließ sich nicht vorbereiten (${res.status}). Versuch es noch einmal.`
    )
  }
  if (!res.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload
        ? payload.error
        : null
    throw new Error(
      typeof message === "string"
        ? message
        : `Der Upload ließ sich nicht vorbereiten (${res.status}). Versuch es noch einmal.`
    )
  }
  const ticket = parseUploadTicket(payload, contentType)
  // The storage request must not carry the platform key or browser cookies.
  const uploaded = await fetch(ticket.upload_url, {
    method: "PUT",
    headers: ticket.upload_headers,
    body: file,
    credentials: "omit",
  })
  if (!uploaded.ok)
    throw new Error(
      `Der Upload ist gescheitert (${uploaded.status}). Lade die Datei noch einmal hoch.`
    )
  return { url: ticket.public_url }
}
