import { toAuthorizationHeader } from "@/generation/credentials"
import { NextResponse } from "next/server"

/** List of app symbols (templates and own uploads) and the chosen one; POST chooses or uploads. */
async function bridge(init?: RequestInit): Promise<NextResponse> {
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl)
    return NextResponse.json({ detail: "HF_API_BASE_URL fehlt" }, { status: 500 })
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/local/app-symbole`, {
      ...init,
      headers: { Authorization: toAuthorizationHeader("lokal"), "Content-Type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    })
    return NextResponse.json(await response.json(), { status: response.status })
  } catch {
    return NextResponse.json({ detail: "Die Brücke antwortet nicht" }, { status: 502 })
  }
}

export async function GET(): Promise<NextResponse> {
  return bridge()
}

export async function POST(request: Request): Promise<NextResponse> {
  return bridge({ method: "POST", body: await request.text() })
}
