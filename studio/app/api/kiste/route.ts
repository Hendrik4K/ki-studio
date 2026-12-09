import { execFile } from "node:child_process"
import os from "node:os"
import path from "node:path"

import { NextResponse } from "next/server"

import { zugangPflicht } from "@/lib/studio/zugang"
import { anfrageRolle } from "@/lib/studio/zugang-anfrage"
import { AUF_KISTE } from "@/lib/studio/zugang-namen"

/**
 * KI-Kiste im Fuß der Seitenleiste (nur das Studio auf Hendriks PC): Zustand von kiste abfragen und die
 * Fernansicht öffnen. Die Arbeit macht ~/ki-studio/kiste/kiste-verbindung über den eingeschränkten
 * SSH-Schlüssel (Studio auf kiste starten, Tunnel 127.0.0.2:3100/8199, Einmal-Code).
 *
 * Im Studio auf kiste gibt es nur GET: derselbe Zustand (GPU-Verlauf, Anwesenheit) direkt von
 * ~/.local/bin/ki-studio-dienst status – für die Kurve im Umschalt-Menü (Rollen fern und vor-ort).
 */

export const dynamic = "force-dynamic"

const SKRIPT = path.join(os.homedir(), "ki-studio", "kiste", "kiste-verbindung")
const DIENST = path.join(os.homedir(), ".local", "bin", "ki-studio-dienst")

/** Auf kiste: „ki-studio-dienst status“ hier ausführen, verpackt wie die Antwort auf Hendriks PC.
    Video 01 bekommt nur Kurve und Kartenzustand (keine Anwesenheit, Dienste, offenen Türen). */
function aufKisteStatus(nurKarte = false): Promise<NextResponse> {
  return new Promise((resolve) => {
    execFile(DIENST, ["status"], { timeout: 20_000 }, (_fehler, stdout) => {
      const zeile = String(stdout).trim().split("\n").pop() ?? ""
      try {
        const alles = JSON.parse(zeile) as Record<string, unknown>
        const kiste = nurKarte
          ? { gpu_verlauf: alles.gpu_verlauf, karte: alles.karte, zeit: alles.zeit }
          : alles
        resolve(NextResponse.json({ ok: true, erreichbar: true, kiste }))
      } catch {
        resolve(NextResponse.json({ ok: false, fehler: "Kein Zustand von ki-studio-dienst" }, { status: 502 }))
      }
    })
  })
}

function ausfuehren(args: string[], timeout: number): Promise<NextResponse> {
  return new Promise((resolve) => {
    execFile(SKRIPT, args, { timeout }, (fehler, stdout) => {
      const zeile = String(stdout).trim().split("\n").pop() ?? ""
      try {
        const daten = JSON.parse(zeile) as { ok?: boolean }
        resolve(NextResponse.json(daten, { status: daten.ok ? 200 : 502 }))
      } catch {
        resolve(
          NextResponse.json(
            {
              ok: false,
              fehler: fehler?.killed
                ? "kiste hat zu lange nicht geantwortet"
                : "Die Verbindung zu kiste ließ sich nicht prüfen.",
            },
            { status: 502 }
          )
        )
      }
    })
  })
}

function erlaubt(request: Request): NextResponse | null {
  if (AUF_KISTE || zugangPflicht())
    return new NextResponse("Nicht gefunden", { status: 404 })
  // wie /api/upload: nur die eigenen Seiten des Studios
  const origin = request.headers.get("origin")
  if (origin && new URL(origin).host !== request.headers.get("host"))
    return NextResponse.json({ ok: false, fehler: "Nicht erlaubt" }, { status: 403 })
  return null
}

export async function GET(request: Request) {
  if (AUF_KISTE) {
    const rolle = await anfrageRolle()
    if (rolle !== "fern" && rolle !== "vor-ort" && rolle !== "video01")
      return NextResponse.json({ ok: false, fehler: "Kein Zugang" }, { status: 403 })
    return aufKisteStatus(rolle === "video01")
  }
  return erlaubt(request) ?? ausfuehren(["status"], 25_000)
}

export async function POST(request: Request) {
  const nein = erlaubt(request)
  if (nein) return nein
  let aktion: unknown
  try {
    aktion = ((await request.json()) as { aktion?: unknown }).aktion
  } catch {
    aktion = null
  }
  if (aktion === "verbinden") return ausfuehren(["verbinden"], 150_000)
  if (aktion === "trennen") return ausfuehren(["trennen"], 40_000)
  return NextResponse.json({ ok: false, fehler: "Unbekannte Aktion" }, { status: 400 })
}
