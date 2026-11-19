"use client"

import { useId } from "react"

/**
 * GPU-Verlauf von kiste (letzte Stunde) für das Umschalt-Menü im Fuß der Seitenleiste – wie das Schwebefenster
 * des Anwesenheits-Applets: geglättete Kurve, Fläche und Linie von grün (frei) über orange nach rot (voll), der
 * belegte Grafikspeicher fein gestrichelt. Daten: „ki-studio-dienst status“ auf kiste (gemessen von ki-gpu-verlauf).
 */

export type GpuPunkt = { t: number; max: number; mittel?: number; vram: number; vram_gesamt: number }

type Fern = { dienst: string; von: string; konten?: string[]; eigen?: boolean; anzahl?: number }
type Andere = {
  name: string
  konto: string
  ki?: boolean
  aktiv?: boolean
  angemeldet?: boolean
  vermutlich?: boolean
  arten?: string[]
  untaetig_min?: number
  fern_jetzt?: boolean
  programme?: { programm: string; seit_min: number; ram_gb: number }[]
}
export type Anwesenheit = {
  ich?: string
  konto?: string
  karte?: {
    busy?: number
    watt?: number | null
    watt_max?: number
    vram_gb?: number | null
    vram_gesamt_gb?: number
    rechnet?: boolean
    ich_rechne?: boolean
  }
  andere?: Andere[]
  fern?: Fern[]
  tueren?: { dienst: string; port: number }[]
  werkzeuge?: { name: string; konto: string }[]
}

export type Ton = "gut" | "da" | "ki" | "fern" | "grau" | null
export type Zeile = { text: string; ton: Ton; klein?: boolean }

export const TON_FARBE: Record<Exclude<Ton, null>, string> = {
  gut: "text-[#5fdc8a]",
  da: "text-[#ffb347]",
  ki: "text-[#ff7a6e]",
  fern: "text-[#c79bff]",
  grau: "text-[#9aa3ad]",
}

const SPANNE_S = 60 * 60
const RUHIG_PROZENT = 30

const komma = (v: number | null | undefined) => String(v ?? "–").replace(".", ",")

function dauer(min: number) {
  if (min < 60) return `${min} Min.`
  if (min < 48 * 60) return `${Math.round(min / 60)} Std.`
  return `${Math.round(min / 1440)} Tagen`
}

/** Anwesenheit auf kiste als Zeilen (wie beschreiben(…, "kiste") im Applet). */
function anwesenheitZeilen(d: Anwesenheit): Zeile[] {
  const zeilen: Zeile[] = []
  const fern = d.fern ?? []
  const fremd = fern.filter((f) => !f.eigen)
  if (fremd.length) {
    const teile = fremd.map((f) => {
      const konten = f.konten?.length ? `Konto ${f.konten.join(", ")}` : "noch nicht angemeldet"
      const von = f.von === "LAN" ? "aus dem Netz hier" : "von außerhalb"
      return `${f.dienst} ${von} (${konten})${(f.anzahl ?? 1) > 1 ? ` ×${f.anzahl}` : ""}`
    })
    zeilen.push({ text: "Fernzugriff jetzt: " + teile.join(" · "), ton: "fern" })
  } else if (fern.length) {
    zeilen.push({ text: "Fernzugriff: nur du (von diesem PC)", ton: "gut" })
  } else {
    zeilen.push({ text: "Fernzugriff: niemand verbunden", ton: "gut" })
  }
  for (const w of d.werkzeuge ?? [])
    zeilen.push({ text: `Fernwartung läuft: ${w.name} (Konto ${w.konto})`, ton: "fern" })
  for (const a of d.andere ?? []) {
    const name = a.name + (a.name !== a.konto ? ` (${a.konto})` : "")
    let text: string
    let ton: Ton
    if (a.ki) {
      const p = a.programme?.[0]
      text =
        `${name} – ${a.angemeldet ? "angemeldet" : "nicht angemeldet"}, rechnet${a.vermutlich ? " vermutlich" : ""}` +
        (p ? `: ${p.programm} (seit ${dauer(p.seit_min)}, ${komma(p.ram_gb)} GB Arbeitsspeicher)` : "")
      ton = "ki"
    } else if (a.aktiv) {
      text = `${name} – da (${(a.arten ?? []).join(", ")})`
      ton = "da"
    } else {
      text = `${name} – angemeldet, untätig` + (a.untaetig_min ? ` seit ${dauer(a.untaetig_min)}` : "")
      ton = "grau"
    }
    if (a.fern_jetzt) text += " · per Fernzugriff verbunden"
    zeilen.push({ text, ton: a.fern_jetzt && !a.ki ? "fern" : ton })
  }
  if (!d.andere?.length) zeilen.push({ text: "Sonst ist niemand da.", ton: "grau" })
  const k = d.karte
  if (k && k.watt !== undefined) {
    const leistung =
      k.watt !== null ? `${k.watt} W${k.watt_max ? ` von ${k.watt_max} W` : ""}` : `${k.busy ?? 0} %`
    const speicher =
      k.vram_gb != null ? ` · ${komma(k.vram_gb)} von ${komma(k.vram_gesamt_gb)} GB belegt` : ""
    zeilen.push(
      k.rechnet
        ? {
            text: `Grafikkarte rechnet: ${leistung}${speicher}` + (k.ich_rechne ? " – das bist du" : ""),
            ton: k.ich_rechne ? null : "ki",
          }
        : { text: `Grafikkarte frei: ${leistung}${speicher}`, ton: "grau" }
    )
  }
  if (d.tueren?.length)
    zeilen.push({
      text: "Offene Türen fürs Netz: " + d.tueren.map((t) => `${t.dienst} (${t.port})`).join(" · "),
      ton: "grau",
      klein: true,
    })
  return zeilen
}

/**
 * Einschätzung und Zusatzzeilen (die aufklappbaren „extra Infos“). einschaetzung: der farbige Hinweis, ob gerade ein
 * guter Moment zum Starten ist – er steht auch eingeklappt als Farbpunkt neben der Überschrift.
 */
export function kisteDetails(
  punkte: GpuPunkt[],
  anwesenheit: Anwesenheit | null | undefined,
  veraltetGemeldet: boolean,
  jetzt: number
): { einschaetzung: Zeile | null; zeilen: Zeile[] } {
  const zeilen: Zeile[] = []
  const letzter = punkte[punkte.length - 1]
  if (!letzter) return { einschaetzung: null, zeilen: anwesenheit ? anwesenheitZeilen(anwesenheit) : [] }
  const stunde = punkte.filter((p) => jetzt - p.t <= SPANNE_S)
  const spitze = stunde.reduce((a, p) => (p.max > a.max ? p : a), stunde[0] ?? letzter)
  const vor = Math.max(0, Math.round((jetzt - spitze.t) / 60))
  zeilen.push({
    text:
      `Jetzt ${letzter.max} % · Spitze ${spitze.max} % (${vor < 1 ? "gerade" : `vor ${vor} Min.`}) · ` +
      `Speicher ${komma(letzter.vram)} von ${komma(letzter.vram_gesamt)} GB (gestrichelt)`,
    ton: null,
  })
  if (anwesenheit) zeilen.push(...anwesenheitZeilen(anwesenheit))

  const zehn = punkte.filter((p) => jetzt - p.t <= 600)
  const spitzeZehn = zehn.length ? Math.max(...zehn.map((p) => p.max)) : 0
  const karte = anwesenheit?.karte
  let einschaetzung: Zeile
  if (veraltetGemeldet || jetzt - letzter.t > 120)
    einschaetzung = { text: "Stand ist älter – kiste antwortet gerade nicht.", ton: "grau" }
  else if (karte?.rechnet && !karte.ich_rechne)
    einschaetzung = { text: `Jemand anderes rechnet gerade (${karte.watt} W) – bitte nichts starten.`, ton: "ki" }
  else if (spitzeZehn < RUHIG_PROZENT && letzter.vram < 8)
    einschaetzung = { text: "Ruhig – guter Moment zum Starten.", ton: "gut" }
  else if (spitzeZehn >= 70) einschaetzung = { text: "Gerade unter Last – lieber kurz warten.", ton: "ki" }
  else einschaetzung = { text: "Leichte Last – Starten geht, kann aber langsamer sein.", ton: "da" }
  return { einschaetzung, zeilen }
}

// Zeichenfläche (viewBox-Einheiten); die Kurve füllt die Menübreite
const B = 300
const H = 104
const LINKS = 30
const RECHTS = 4
const OBEN = 6
const UNTEN = 16

/** jetzt: Zeitpunkt der Abfrage (Sekunden) – die Kurve endet dort rechts. */
export function KisteGpuKurve({ punkte, jetzt }: { punkte: GpuPunkt[]; jetzt: number }) {
  const id = useId().replace(/:/g, "")
  const gw = B - LINKS - RECHTS
  const gh = H - OBEN - UNTEN
  const x = (t: number) => LINKS + gw * (1 - Math.min(SPANNE_S, Math.max(0, jetzt - t)) / SPANNE_S)
  const y = (v: number) => OBEN + gh * (1 - Math.min(100, Math.max(0, v)) / 100)

  // Abschnitte ohne Lücke (mehr als 90 s zwischen zwei Punkten = keine Messung, z. B. kiste aus)
  const abschnitte: GpuPunkt[][] = []
  let aktuell: GpuPunkt[] = []
  for (const p of punkte.filter((p) => jetzt - p.t <= SPANNE_S).sort((a, b) => a.t - b.t)) {
    if (aktuell.length && p.t - aktuell[aktuell.length - 1].t > 90) {
      abschnitte.push(aktuell)
      aktuell = []
    }
    aktuell.push(p)
  }
  if (aktuell.length) abschnitte.push(aktuell)

  // Catmull-Rom als Bézier, nicht über 0…100 % hinaus
  const kurve = (pk: [number, number][]) => {
    const begrenzt = (v: number) => Math.min(y(0), Math.max(y(100), v))
    let d = `M${pk[0][0].toFixed(1)} ${pk[0][1].toFixed(1)}`
    for (let i = 0; i < pk.length - 1; i++) {
      const p0 = pk[Math.max(0, i - 1)]
      const p1 = pk[i]
      const p2 = pk[i + 1]
      const p3 = pk[Math.min(pk.length - 1, i + 2)]
      d +=
        ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)} ${begrenzt(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)}` +
        ` ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)} ${begrenzt(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)}` +
        ` ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`
    }
    return d
  }

  return (
    <svg
      viewBox={`0 0 ${B} ${H}`}
      className="block h-auto w-full"
      role="img"
      aria-label="Auslastung der Grafikkarte auf kiste in der letzten Stunde"
    >
      <defs>
        <linearGradient id={`v${id}`} gradientUnits="userSpaceOnUse" x1="0" y1={y(100)} x2="0" y2={y(0)}>
          <stop offset="0" stopColor="rgb(255,59,48)" />
          <stop offset="0.45" stopColor="rgb(255,158,26)" />
          <stop offset="1" stopColor="rgb(61,219,120)" />
        </linearGradient>
      </defs>
      {[0, 50, 100].map((v) => (
        <g key={v}>
          <line
            x1={LINKS}
            x2={B - RECHTS}
            y1={y(v)}
            y2={y(v)}
            stroke="white"
            strokeOpacity={v === 0 ? 0.18 : 0.08}
            strokeWidth={1}
          />
          <text x={LINKS - 4} y={y(v) + 3} textAnchor="end" fontSize={8} fill="white" fillOpacity={0.45}>
            {v} %
          </text>
        </g>
      ))}
      <text x={LINKS} y={H - 3} fontSize={8} fill="white" fillOpacity={0.45}>
        vor 60 Min.
      </text>
      <text x={B - RECHTS} y={H - 3} fontSize={8} fill="white" fillOpacity={0.45} textAnchor="end">
        jetzt
      </text>
      {abschnitte.map((ab, i) => {
        const pk = ab.map((p) => [x(p.t), y(p.max)] as [number, number])
        if (pk.length === 1)
          return <circle key={i} cx={pk[0][0]} cy={pk[0][1]} r={2} fill={`url(#v${id})`} />
        const linie = kurve(pk)
        const speicher = ab
          .filter((p) => p.vram_gesamt)
          .map((p) => [x(p.t), y((100 * p.vram) / p.vram_gesamt)] as [number, number])
        return (
          <g key={i}>
            <path
              d={`${linie} L${pk[pk.length - 1][0].toFixed(1)} ${y(0)} L${pk[0][0].toFixed(1)} ${y(0)} Z`}
              fill={`url(#v${id})`}
              fillOpacity={0.28}
            />
            <path d={linie} fill="none" stroke={`url(#v${id})`} strokeOpacity={0.95} strokeWidth={1.6} />
            {speicher.length > 1 ? (
              <path
                d={kurve(speicher)}
                fill="none"
                stroke="rgb(140,191,255)"
                strokeOpacity={0.8}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}
