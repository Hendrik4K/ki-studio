import { AUF_KISTE } from "./zugang-namen"
const EXTENSION_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
}

function filenameFromUrl(url: string, contentType?: string | null): string {
  try {
    const name = new URL(url, window.location.href).pathname.split("/").pop()
    if (name && name.includes(".")) return decodeURIComponent(name)
  } catch {}

  const extension = contentType
    ? EXTENSION_BY_TYPE[contentType.split(";")[0] ?? ""]
    : undefined
  return `generation.${extension ?? "bin"}`
}

function clickDownload(href: string, filename: string, openInNewTab = false) {
  const anchor = document.createElement("a")
  anchor.href = href
  anchor.download = filename
  anchor.rel = "noopener"
  if (openInNewTab) anchor.target = "_blank"
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

/**
 * Download a generated image or video. Fetching to a blob makes `download`
 * reliable for same-origin and CORS-enabled media; the direct-link fallback
 * still handles storage URLs that intentionally disallow fetch access.
 */
/** The name a result has under ~/ki-studio/Ergebnisse ("Mann im hellen Sakko 7K3.png") – the
    download carries it instead of the generator's file name ("flux2klein_00046_.png"). */
export function nameOf(location?: string): string | undefined {
  return location?.split("/").pop() || undefined
}

/** „Modell-Wasserzeichen“: the model's name in a dark pill at the bottom left of the downloaded
    copy – sized to the picture, transparency kept (a cut-out stays a cut-out). */
async function stamp(blob: Blob, text: string): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement("canvas")
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext("2d")
  if (!ctx) return blob
  ctx.drawImage(bitmap, 0, 0)
  const size = Math.max(
    14,
    Math.round(Math.min(bitmap.width, bitmap.height) * 0.026)
  )
  ctx.font = `600 ${size}px "Inter", system-ui, sans-serif`
  const pad = Math.round(size * 0.6)
  const margin = Math.round(size * 0.9)
  const width = ctx.measureText(text).width + pad * 2
  const height = Math.round(size * 1.7)
  const x = margin
  const y = bitmap.height - margin - height
  ctx.fillStyle = "rgba(0, 0, 0, 0.5)"
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, height / 2)
  ctx.fill()
  ctx.fillStyle = "rgba(255, 255, 255, 0.92)"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + pad, y + height / 2 + size * 0.04)
  const type = /^image\/(jpeg|webp)$/.test(blob.type) ? blob.type : "image/png"
  return new Promise((done) =>
    canvas.toBlob((out) => done(out ?? blob), type, 0.95)
  )
}

/** "2026-11-17 16-28 " – like the names under Ergebnisse that carry a date (Vocals, projects). */
function datePrefix(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}-${two(date.getMinutes())} `
}

/** A downloaded file keeps the day it was made: names without a date ("Mann im Sakko 7K3.png",
    "krea2_00079_.png") get the time the bridge made the file (its Last-Modified) in front. */
function dated(name: string, lastModified: string | null): string {
  if (/\d{4}-\d{2}-\d{2}/.test(name) || !lastModified) return name
  const made = new Date(lastModified)
  return Number.isNaN(made.getTime()) ? name : datePrefix(made) + name
}

export async function downloadMedia(
  url: string,
  filename?: string,
  /** stamp this text on a downloaded picture (Speichereinstellungen › Modell-Wasserzeichen) */
  watermark?: string
): Promise<void> {
  if (typeof document === "undefined" || !url) return

  try {
    // Fresh, not from the cache: the feed loaded the same file without CORS headers,
    // and that cached copy would make this read fail.
    const response = await fetch(url, {
      cache: "no-store",
      credentials: AUF_KISTE ? "include" : "same-origin",
    })
    if (!response.ok) throw new Error(`Download failed with ${response.status}`)

    const fetched = await response.blob()
    const blob =
      watermark && /^image\/(png|jpeg|webp)$/.test(fetched.type)
        ? await stamp(fetched, watermark).catch(() => fetched)
        : fetched
    const objectUrl = URL.createObjectURL(blob)
    clickDownload(
      objectUrl,
      dated(
        filename ?? filenameFromUrl(url, blob.type),
        response.headers.get("Last-Modified")
      )
    )
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  } catch {
    clickDownload(url, filename ?? filenameFromUrl(url), true)
  }
}
