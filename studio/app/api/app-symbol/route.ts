import { toAuthorizationHeader } from "@/generation/credentials"
import { NextResponse, type NextRequest } from "next/server"

/** The chosen app symbol (or the one named in ?name=) as PNG – sidebar, settings page and browser tab. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl) return new NextResponse(null, { status: 500 })
  const name = request.nextUrl.searchParams.get("name") ?? ""
  try {
    const response = await fetch(
      `${baseUrl.replace(/\/$/, "")}/local/app-symbol-bild?name=${encodeURIComponent(name)}`,
      {
        headers: { Authorization: toAuthorizationHeader("lokal") },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      }
    )
    if (!response.ok) return new NextResponse(null, { status: 404 })
    return new NextResponse(await response.arrayBuffer(), {
      headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
    })
  } catch {
    return new NextResponse(null, { status: 502 })
  }
}
