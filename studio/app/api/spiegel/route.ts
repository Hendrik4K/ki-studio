import { execFile } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import { NextResponse } from "next/server"

import { zugangPflicht } from "@/lib/studio/zugang"
import { anfrageRolle } from "@/lib/studio/zugang-anfrage"

/**
 * Live-Spiegel für das Zuschauerfenster auf kiste (nur Studio-Profil „ki-kiste“).
 *
 * Die Fernansicht (Rolle „fern“, Hendriks PC über den Tunnel) zeichnet ihre Oberfläche mit rrweb auf und
 * schickt die Ereignisse hierher; das Zuschauerfenster (Rolle „zuschauer“, Chromium auf dem Bildschirm von
 * kiste) holt sie ab und spielt sie live ab. Gehalten wird nur alles seit dem letzten Vollbild (Arbeitsspeicher).
 *
 * Das Fenster öffnet ~/.local/bin/ki-studio-dienst beim ersten Lebenszeichen der Fernansicht und schließt es
 * 15 s nach „ende“ (Tab zu, zurück zu „Dieser PC“; ein Neuladen schickt sofort wieder Lebenszeichen) oder
 * 90 s ohne Lebenszeichen (Verbindung weg).
 */

export const dynamic = "force-dynamic"

type Zuschauer = "aus" | "startet" | "offen" | "gesperrt" | "abgemeldet" | "fehler"
type Eintrag = { seq: number; e: unknown }
type Zustand = {
  puffer: Eintrag[]
  bytes: number
  seq: number
  letzterPuls: number
  endeTimer: ReturnType<typeof setTimeout> | null
  zuschauer: Zuschauer
  letzterStart: number
  letzteStatusfrage: number
  dateiGeschrieben: number
  waechter: ReturnType<typeof setInterval> | null
}

const g = globalThis as typeof globalThis & { kiSpiegel?: Zustand }
const z: Zustand = (g.kiSpiegel ??= {
  puffer: [],
  bytes: 0,
  seq: 0,
  letzterPuls: 0,
  endeTimer: null,
  zuschauer: "aus",
  letzterStart: 0,
  letzteStatusfrage: 0,
  dateiGeschrieben: 0,
  waechter: null,
})

const DIENST = path.join(os.homedir(), ".local", "bin", "ki-studio-dienst")
const FERN_DATEI = path.join(os.homedir(), ".cache", "ki-studio", "fern.json")
const PULS_WEG_MS = 90_000
const ENDE_WARTEN_MS = 15_000
const NEUSTART_FRUEHESTENS_MS = 30_000
/** Über so viel seit dem letzten Vollbild: die Fernansicht soll ein neues schicken (dann fängt der Puffer neu an). */
const MAX_BYTES = 48 * 1024 * 1024
const META = 4 // rrweb EventType.Meta: steht vor jedem Vollbild

function dienst(args: string[]): Promise<{ ok?: boolean; zuschauer?: Zuschauer; fehler?: string }> {
  return new Promise((resolve) => {
    execFile(DIENST, args, { timeout: 30_000 }, (_fehler, stdout) => {
      const zeile = String(stdout).trim().split("\n").pop() ?? ""
      try {
        resolve(JSON.parse(zeile))
      } catch {
        resolve({ ok: false, fehler: zeile || "keine Antwort" })
      }
    })
  })
}

async function fernDatei(sofort = false) {
  // für den Tunnel auf Hendriks PC: „ki-studio-dienst status“ liest daraus, ob die Fernansicht noch lebt
  if (!sofort && Date.now() - z.dateiGeschrieben < 10_000) return
  z.dateiGeschrieben = Date.now()
  try {
    await mkdir(path.dirname(FERN_DATEI), { recursive: true, mode: 0o700 })
    await writeFile(
      FERN_DATEI,
      JSON.stringify({
        letzter_puls: z.letzterPuls ? Math.floor(z.letzterPuls / 1000) : null,
        zuschauer: z.zuschauer,
      }),
      { mode: 0o600 }
    )
  } catch {
    // nur ein Hinweis für den Tunnel – das Studio läuft auch ohne
  }
}

async function fensterAuf() {
  if (z.zuschauer === "startet" || z.zuschauer === "offen" || z.zuschauer === "gesperrt") return
  if (Date.now() - z.letzterStart < NEUSTART_FRUEHESTENS_MS) return
  z.letzterStart = Date.now()
  z.zuschauer = "startet"
  const antwort = await dienst(["zuschauer", "start"])
  z.zuschauer = antwort.ok ? (antwort.zuschauer ?? "offen") : "fehler"
  void fernDatei(true)
}

async function sitzungEnde() {
  z.endeTimer = null
  z.letzterPuls = 0
  z.puffer = []
  z.bytes = 0
  z.letzterStart = 0
  await dienst(["zuschauer", "stop"])
  z.zuschauer = "aus"
  void fernDatei(true)
}

function puls() {
  z.letzterPuls = Date.now()
  if (z.endeTimer) {
    clearTimeout(z.endeTimer)
    z.endeTimer = null
  }
  void fensterAuf()
  void fernDatei()
}

z.waechter ??= setInterval(() => {
  if (z.letzterPuls && Date.now() - z.letzterPuls > PULS_WEG_MS) void sitzungEnde()
  // Fenster von Hand geschlossen, Bildschirm gesperrt? Für die Anzeige im Menü alle 20 s nachsehen.
  if (z.letzterPuls && z.zuschauer !== "startet" && Date.now() - z.letzteStatusfrage > 20_000) {
    z.letzteStatusfrage = Date.now()
    void dienst(["zuschauer", "status"]).then((antwort) => {
      if (antwort.ok && antwort.zuschauer && z.letzterPuls) z.zuschauer = antwort.zuschauer
    })
  }
}, 5_000)

function nichtHier() {
  return new NextResponse("Nicht gefunden", { status: 404 })
}

export async function POST(request: Request) {
  if (!zugangPflicht()) return nichtHier()
  if ((await anfrageRolle()) !== "fern")
    return NextResponse.json({ fehler: "Nur die Fernansicht" }, { status: 403 })
  let daten: { art?: string; ereignisse?: unknown[] }
  try {
    daten = JSON.parse(await request.text()) // sendBeacon schickt text/plain
  } catch {
    return NextResponse.json({ fehler: "Kein JSON" }, { status: 400 })
  }
  if (daten.art === "ende") {
    if (z.endeTimer) clearTimeout(z.endeTimer)
    z.endeTimer = setTimeout(() => void sitzungEnde(), ENDE_WARTEN_MS)
    return NextResponse.json({ ok: true })
  }
  puls()
  let checkout = false
  if (daten.art === "ereignisse" && Array.isArray(daten.ereignisse)) {
    for (const e of daten.ereignisse) {
      if ((e as { type?: number })?.type === META) {
        z.puffer = []
        z.bytes = 0
      }
      z.seq += 1
      z.puffer.push({ seq: z.seq, e })
      z.bytes += JSON.stringify(e).length
    }
    // zu groß, oder kein Startbild im Puffer (Studio hier neu gestartet): die Fernansicht soll ein Vollbild schicken
    checkout =
      z.bytes > MAX_BYTES || (z.puffer[0]?.e as { type?: number } | undefined)?.type !== META
  }
  return NextResponse.json({ ok: true, checkout, zuschauer: z.zuschauer })
}

export async function GET(request: Request) {
  if (!zugangPflicht()) return nichtHier()
  const rolle = await anfrageRolle()
  if (rolle !== "zuschauer" && rolle !== "fern")
    return NextResponse.json({ fehler: "Kein Zugang" }, { status: 403 })
  const url = new URL(request.url)
  if (url.searchParams.has("status"))
    return NextResponse.json({ zuschauer: z.zuschauer, aktiv: z.letzterPuls > 0 })
  if (rolle !== "zuschauer") return NextResponse.json({ fehler: "Nur das Zuschauerfenster" }, { status: 403 })
  const ab = Number(url.searchParams.get("ab") ?? "0") || 0
  const erstes = z.puffer[0]?.seq ?? z.seq + 1
  // neu: Der Zuschauer muss von vorn aufbauen (erster Abruf, neues Vollbild, Studio neu gestartet)
  const neu = ab < erstes || ab > z.seq
  const ereignisse = neu ? z.puffer : z.puffer.filter((x) => x.seq > ab)
  return NextResponse.json(
    { seq: z.seq, neu, aktiv: z.letzterPuls > 0, ereignisse: ereignisse.map((x) => x.e) },
    { headers: { "Cache-Control": "no-store" } }
  )
}
