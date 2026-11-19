import { toAuthorizationHeader } from "@/generation/credentials"
import { NextResponse } from "next/server"

/** The open studio page says "still here" to the local bridge once a minute. Without it for
    15 minutes, the ComfyUI tray lets ComfyUI sleep; the next sign of life wakes it again
    (see idle_info in comfy-bruecke.py and comfyui-tray.py). */
export async function POST(): Promise<NextResponse> {
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl) return NextResponse.json({ ok: false }, { status: 500 })
  try {
    // The bridge ignores the key's value; it only has to come from the studio server.
    const response = await fetch(
      `${baseUrl.replace(/\/$/, "")}/local/lebenszeichen`,
      {
        method: "POST",
        headers: { Authorization: toAuthorizationHeader("lokal") },
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      }
    )
    return NextResponse.json({ ok: response.ok })
  } catch {
    return NextResponse.json({ ok: false }, { status: 502 })
  }
}
