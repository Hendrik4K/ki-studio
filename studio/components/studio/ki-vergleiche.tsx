"use client"

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { ChevronDown, FolderOpen, Maximize2, Trophy, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  BENCHMARK_ORDNER,
  DUELLE,
  DUELLE_ORDNER,
  MODELLE,
  type Duell,
} from "@/lib/studio/modell-duelle"

/**
 * The KI-Vergleiche page (own page since 08.12.2026). On top the curated model duels from the
 * 123-prompt benchmark (lib/studio/modell-duelle.ts, pictures in Ergebnisse/KI-Vergleiche/Modell-Duelle),
 * each run as the five single pictures under a black name bar (Hendrik 08.12.2026), at the bottom –
 * folded – every other folder under Ergebnisse/KI-Vergleiche („Werkstatt-Tests“: tool tests and
 * portfolio runs, Hendrik 24.11.2026). One card per folder with its overview sheet („00 …“); a click
 * unfolds every picture, grouped by subfolder. A click on a picture opens the original in a lightbox.
 * The bridge serves them like /files (studio cookie), nothing here writes anything.
 */

type Datei = {
  name: string
  art: "bild" | "video"
  url: string
  vorschau: string | null
}

type Ordner = {
  name: string
  geaendert: number
  anzahl: number
  titelbild: string | null
  titelvideo: string | null
  gruppen: { name: string; bilder: Datei[] }[]
}

function datum(sekunden: number): string {
  return new Date(sekunden * 1000).toLocaleDateString("de-DE", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

function zaehlen(ordner: Ordner): string {
  const videos = ordner.gruppen.reduce(
    (summe, gruppe) =>
      summe + gruppe.bilder.filter((d) => d.art === "video").length,
    0
  )
  const bilder = ordner.anzahl - videos
  return [
    bilder ? `${bilder} ${bilder === 1 ? "Bild" : "Bilder"}` : "",
    videos ? `${videos} ${videos === 1 ? "Video" : "Videos"}` : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

function WerkstattTests({
  ordner,
  zeigen,
}: {
  ordner: Ordner[]
  zeigen: Zeigen
}) {
  const [offen, setOffen] = useState<string | null>(null)
  const auf = ordner.find((o) => o.name === offen) ?? null

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {ordner.map((o) => {
          const gewaehlt = o.name === offen
          return (
            <button
              key={o.name}
              type="button"
              aria-expanded={gewaehlt}
              onClick={() => setOffen(gewaehlt ? null : o.name)}
              className={`flex flex-col overflow-hidden rounded-2xl border text-left transition-colors ${
                gewaehlt
                  ? "border-white/40 bg-white/[0.08]"
                  : "border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.06]"
              }`}
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-black/40">
                {o.titelbild ? (
                  <img
                    src={o.titelbild}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover object-top"
                  />
                ) : o.titelvideo ? (
                  <video
                    src={o.titelvideo}
                    muted
                    playsInline
                    preload="metadata"
                    className="size-full object-cover"
                  />
                ) : (
                  <FolderOpen className="m-auto size-8 text-q-text-secondary" />
                )}
              </div>
              <span className="flex flex-col gap-0.5 p-3">
                <span className="line-clamp-2 text-q-body-md-medium text-foreground">
                  {o.name}
                </span>
                <span className="text-q-caption-sm-regular text-q-text-secondary">
                  {zaehlen(o)} · {datum(o.geaendert)}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      {auf ? (
        <div className="flex flex-col gap-5 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h3 className="text-q-body-md-medium text-foreground">
                {auf.name}
              </h3>
              <span className="text-q-caption-sm-regular text-q-text-secondary">
                {zaehlen(auf)} · Klick zeigt das Original groß
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Ordner schließen"
              onClick={() => setOffen(null)}
            >
              <X />
            </Button>
          </div>
          {auf.gruppen.map((gruppe) => (
            <div key={gruppe.name || "."} className="flex flex-col gap-2">
              {auf.gruppen.length > 1 ? (
                <h4 className="text-q-caption-sm-regular text-q-text-secondary">
                  {gruppe.name || "Übersicht"}
                </h4>
              ) : null}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {gruppe.bilder.map((datei) =>
                  datei.art === "video" ? (
                    <video
                      key={datei.url}
                      src={datei.url}
                      controls
                      playsInline
                      preload="metadata"
                      title={datei.name}
                      className="aspect-square w-full rounded-lg bg-black/40 object-contain"
                    />
                  ) : (
                    <button
                      key={datei.url}
                      type="button"
                      onClick={() =>
                        zeigen({ url: datei.url, titel: datei.name })
                      }
                      title={datei.name}
                      className="group relative block aspect-square cursor-zoom-in overflow-hidden rounded-lg bg-black/40"
                    >
                      <img
                        src={datei.vorschau ?? datei.url}
                        alt={datei.name}
                        loading="lazy"
                        className="size-full object-contain transition-transform group-hover:scale-[1.02]"
                      />
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1 truncate bg-gradient-to-t from-black/80 to-transparent px-2 pt-4 pb-1.5 text-[11px] text-white/85 opacity-0 transition-opacity group-hover:opacity-100">
                        <Maximize2 className="size-3 shrink-0" />
                        <span className="truncate">{datei.name}</span>
                      </span>
                    </button>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** One picture for the lightbox: the original plus a short caption. */
type Ansicht = { url: string; titel: string }
type Zeigen = (bild: Ansicht) => void

/**
 * Full-window view inside the app (Hendrik 08.12.2026, instead of a new browser tab): the original
 * at its own size, only scaled down to fit. X top right of the window, a click beside the picture
 * or Esc closes. The X lights up (red fill, black cross) whenever a click would close.
 */
function Lightbox({
  bild,
  schliessen,
}: {
  bild: Ansicht
  schliessen: () => void
}) {
  const [ueberBild, setUeberBild] = useState(false)

  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      // Hendrik 08.12.2026: Backspace goes back like Esc
      if (e.key === "Escape" || e.key === "Backspace") {
        e.preventDefault()
        schliessen()
      }
    }
    window.addEventListener("keydown", taste)
    const vorher = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", taste)
      document.body.style.overflow = vorher
    }
  }, [schliessen])

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bild.titel}
      onClick={schliessen}
      className="fixed inset-0 z-[200] flex cursor-pointer items-center justify-center bg-black/90"
    >
      <img
        src={bild.url}
        alt={bild.titel}
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => setUeberBild(true)}
        onMouseLeave={() => setUeberBild(false)}
        className="max-h-full max-w-full cursor-default object-contain"
      />
      <span className="pointer-events-none fixed top-4 left-4 max-w-[70vw] truncate rounded-md bg-black/60 px-2.5 py-1 text-q-body-sm-medium text-white/90">
        {bild.titel}
      </span>
      <button
        type="button"
        aria-label="Schließen"
        onClick={schliessen}
        className={`fixed top-4 right-4 flex size-10 items-center justify-center rounded-lg border-2 transition-colors ${
          ueberBild
            ? "border-red-500 bg-transparent text-red-500"
            : "border-black bg-red-500 text-black"
        }`}
      >
        <X className="size-6" strokeWidth={2.5} />
      </button>
    </div>,
    document.body
  )
}

/** Address of a file under Ergebnisse/KI-Vergleiche, on the same bridge as an address we already have. */
function vergleichsUrl(beispiel: string, rel: string): string {
  const basis = beispiel.slice(0, beispiel.indexOf("/vergleiche/"))
  return `${basis}/vergleiche/${rel.split("/").map(encodeURIComponent).join("/")}`
}

function modellName(m: (typeof MODELLE)[number]): string {
  return m.kiste ? `${m.name} (kiste)` : m.name
}

/** Black bar with the model names, each centred over its column (replaces the names burnt into the sheet). */
function NamensLeiste({ sieger }: { sieger?: string }) {
  return (
    <div className="grid grid-cols-5 gap-1 bg-black px-1 py-2">
      {MODELLE.map((m) => (
        <span
          key={m.name}
          className={`truncate text-center text-q-body-sm-medium ${
            sieger?.startsWith(m.name) ? "text-[#d1fe17]" : "text-white"
          }`}
        >
          {modellName(m)}
        </span>
      ))}
    </div>
  )
}

/** One run in a single row: the five pictures without burnt-in text, in full quality. */
function LaufReihe({
  kategorie,
  nr,
  beispiel,
  zeigen,
}: {
  kategorie: string
  nr: string
  beispiel: string
  zeigen: Zeigen
}) {
  const [fehlt, setFehlt] = useState<Record<string, boolean>>({})
  return (
    <div className="grid grid-cols-5 gap-1 bg-black px-1 pb-1">
      {MODELLE.map((m) => {
        const url = vergleichsUrl(
          beispiel,
          `${BENCHMARK_ORDNER}/${kategorie}/${nr}/${m.name}.png`
        )
        return fehlt[m.name] ? (
          <div
            key={m.name}
            className="flex min-h-24 items-center justify-center rounded-sm bg-white/[0.04] px-2 text-center text-q-caption-sm-regular text-q-text-secondary"
          >
            kein Bild in diesem Lauf
          </div>
        ) : (
          <button
            key={m.name}
            type="button"
            title={`${modellName(m)} groß ansehen`}
            onClick={() =>
              zeigen({ url, titel: `${kategorie} ${nr} · ${modellName(m)}` })
            }
            className="block cursor-zoom-in overflow-hidden rounded-sm"
          >
            {/* the original PNG (≈ 1–2 MB, 1 MP): Hendrik wants full quality, no preview */}
            <img
              src={url}
              alt={`${kategorie} ${nr}: ${m.name}`}
              loading="lazy"
              decoding="async"
              onError={() => setFehlt((f) => ({ ...f, [m.name]: true }))}
              className="block w-full transition-opacity hover:opacity-90"
            />
          </button>
        )
      })}
    </div>
  )
}

const LUECKE = 64 // px between the end of the text and its next copy
const START_TEMPO = 8 // px/s right after the mouse enters
const END_TEMPO = 48 // px/s after the run-up
const ANLAUF = 3 // seconds from START_TEMPO to END_TEMPO

/**
 * One line of text (the prompt, the evaluation) that fades out to the right when it does not fit.
 * While the mouse is anywhere on the card (Hendrik 08.12.2026) it starts slowly, speeds up a
 * little and then runs endlessly; when the mouse leaves it glides back to where it started.
 */
function Laufband({
  text,
  aktiv,
  className,
}: {
  text: string
  aktiv: boolean
  className: string
}) {
  const rahmen = useRef<HTMLDivElement>(null)
  const band = useRef<HTMLDivElement>(null)
  const erstes = useRef<HTMLSpanElement>(null)
  const weg = useRef(0)
  const [zuLang, setZuLang] = useState(false)

  useEffect(() => {
    const r = rahmen.current
    const e = erstes.current
    if (!r || !e) return
    const messen = () => setZuLang(e.offsetWidth > r.clientWidth + 1)
    messen()
    const beobachter = new ResizeObserver(messen)
    beobachter.observe(r)
    return () => beobachter.disconnect()
  }, [text])

  useEffect(() => {
    const r = rahmen.current
    const b = band.current
    const e = erstes.current
    if (!r || !b || !e) return
    const zeichnen = () => {
      b.style.transform = `translateX(${-weg.current}px)`
      const maske = !zuLang
        ? ""
        : weg.current > 0.5
          ? "linear-gradient(to right, transparent, black 40px, black calc(100% - 64px), transparent)"
          : "linear-gradient(to left, transparent, black 64px)"
      r.style.maskImage = maske
      r.style.setProperty("-webkit-mask-image", maske)
    }
    if (!zuLang) {
      weg.current = 0
      zeichnen()
      return
    }
    const periode = e.offsetWidth + LUECKE
    let start: number | null = null
    let letzte = 0
    let bild = 0
    const schritt = (jetzt: number) => {
      if (start === null) start = letzte = jetzt
      const dt = Math.min(0.05, (jetzt - letzte) / 1000)
      letzte = jetzt
      if (aktiv) {
        const anteil = Math.min(1, (jetzt - start) / 1000 / ANLAUF)
        const tempo = START_TEMPO + (END_TEMPO - START_TEMPO) * anteil * anteil
        weg.current = (weg.current + tempo * dt) % periode
      } else {
        // back to the start: forwards when the next copy is nearer, otherwise backwards
        const ziel = weg.current > periode / 2 ? periode : 0
        weg.current += (ziel - weg.current) * Math.min(1, dt * 5)
        if (Math.abs(ziel - weg.current) < 0.5) {
          weg.current = 0
          zeichnen()
          return
        }
      }
      zeichnen()
      bild = requestAnimationFrame(schritt)
    }
    bild = requestAnimationFrame(schritt)
    return () => cancelAnimationFrame(bild)
  }, [aktiv, zuLang, text])

  return (
    <div ref={rahmen} title={text} className="min-w-0 flex-1 overflow-hidden">
      <div ref={band} className="flex w-max will-change-transform">
        <span ref={erstes} className={`whitespace-nowrap ${className}`}>
          {text}
        </span>
        {zuLang ? (
          <span
            aria-hidden
            className={`whitespace-nowrap ${className}`}
            style={{ paddingLeft: LUECKE }}
          >
            {text}
          </span>
        ) : null}
      </div>
    </div>
  )
}

function laufNr(name: string): string {
  return name.split(" ")[0] ?? ""
}

function DuellKarte({
  duell,
  gruppe,
  zeigen,
}: {
  duell: Duell
  gruppe: { name: string; bilder: Datei[] }
  zeigen: Zeigen
}) {
  const [alle, setAlle] = useState(false)
  const [maus, setMaus] = useState(false)
  const marke = useRef<HTMLDivElement>(null)
  const leiste = useRef<HTMLDivElement>(null)
  const [klebt, setKlebt] = useState(false)
  const rechts = useRef<HTMLDivElement>(null)
  const [rechtsBreite, setRechtsBreite] = useState(0)

  useEffect(() => {
    const r = rechts.current
    if (!r) return
    const messen = () => setRechtsBreite(r.offsetWidth)
    messen()
    const beobachter = new ResizeObserver(messen)
    beobachter.observe(r)
    return () => beobachter.disconnect()
  }, [])

  // the studio's scroll area has 40 px padding on top, so the stuck bar sits 40 px low: while it
  // sticks, a strip above it hides the pictures scrolling past
  useEffect(() => {
    if (!alle) return
    const pruefen = () => {
      const m = marke.current?.getBoundingClientRect().top
      const l = leiste.current?.getBoundingClientRect().top
      setKlebt(m !== undefined && l !== undefined && l - m > 1)
    }
    pruefen()
    document.addEventListener("scroll", pruefen, true)
    return () => document.removeEventListener("scroll", pruefen, true)
  }, [alle])
  const gezeigt =
    gruppe.bilder.find((d) => d.name.startsWith(`${duell.nr} `)) ??
    gruppe.bilder[0]
  if (!gezeigt) return null
  return (
    <article
      onMouseEnter={() => setMaus(true)}
      onMouseLeave={() => setMaus(false)}
      className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4"
    >
      <header className="flex items-baseline gap-4">
        <h3 className="shrink-0 text-q-title-sm-semi-bold text-foreground">
          {duell.kategorie}
        </h3>
        <Laufband
          text={`„${duell.prompt}“`}
          aktiv={maus}
          className="text-q-body-md-regular text-foreground/75 italic"
        />
        <div
          ref={rechts}
          className="flex shrink-0 items-baseline gap-4 text-q-body-sm-medium"
        >
          {/* the green trophy already says „winner“ (Hendrik 08.12.2026) */}
          <span
            title="Sieger"
            className="inline-flex items-center gap-1.5 self-center text-[#d1fe17]"
          >
            <Trophy className="size-4" aria-label="Sieger:" />
            {duell.sieger}
          </span>
          <span className="text-q-text-secondary">
            Bestes PC-Modell: {duell.pcSieger}
          </span>
        </div>
      </header>
      <div className="overflow-hidden rounded-xl bg-black">
        <NamensLeiste sieger={duell.sieger} />
        <LaufReihe
          kategorie={duell.kategorie}
          nr={laufNr(gezeigt.name)}
          beispiel={gezeigt.url}
          zeigen={zeigen}
        />
      </div>
      {/* the bar with the fold button stays on top while scrolling through the runs */}
      <div className="flex flex-col">
        <div ref={marke} />
        <div
          ref={leiste}
          className={`flex flex-col ${alle ? "sticky top-0 z-10 -mx-4 bg-[#1a1b1d] px-4 pt-2" : ""} ${
            alle && klebt
              ? "before:absolute before:inset-x-0 before:bottom-full before:h-10 before:bg-[#1a1b1d]"
              : ""
          }`}
        >
          {/* left the evaluation as a running line, right the fold button as wide as the
              trophy + best-PC-model block above it (Hendrik 08.12.2026) */}
          <div className="flex items-center gap-4">
            <Laufband
              text={duell.text}
              aktiv={maus}
              className="text-q-body-sm-regular text-foreground/85"
            />
            <div
              className="flex shrink-0 justify-center"
              style={{ minWidth: rechtsBreite || undefined }}
            >
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={alle}
                onClick={() => setAlle(!alle)}
              >
                <ChevronDown
                  className={`transition-transform ${alle ? "rotate-180" : ""}`}
                />
                {alle
                  ? "Weitere Läufe einklappen"
                  : `Alle ${gruppe.bilder.length} Läufe dieser Kategorie`}
              </Button>
            </div>
          </div>
          {alle ? (
            <div className="mt-2 w-full overflow-hidden rounded-t-xl">
              <NamensLeiste />
            </div>
          ) : null}
        </div>
        {alle ? (
          <div className="flex flex-col gap-4 pt-3">
            {gruppe.bilder.map((datei) => {
              const nr = laufNr(datei.name)
              return (
                <div key={datei.url} className="flex flex-col gap-1.5">
                  <span className="truncate text-q-caption-sm-regular text-q-text-secondary">
                    Lauf {nr} ·{" "}
                    {datei.name.slice(nr.length + 1).replace(/\.jpg$/i, "")} …
                    {nr === laufNr(gezeigt.name) ? " (oben gezeigt)" : ""}
                  </span>
                  <div className="overflow-hidden rounded-xl bg-black pt-1">
                    <LaufReihe
                      kategorie={duell.kategorie}
                      nr={nr}
                      beispiel={datei.url}
                      zeigen={zeigen}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        ) : null}
      </div>
    </article>
  )
}

export function KiVergleiche() {
  const [ordner, setOrdner] = useState<Ordner[] | null>(null)
  const [werkstatt, setWerkstatt] = useState(false)
  const [gross, setGross] = useState<Ansicht | null>(null)
  const schliessen = useCallback(() => setGross(null), [])

  const laden = useCallback(() => {
    fetch("/api/vergleiche", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ ordner?: Ordner[] }>) : null))
      .then((daten) => setOrdner(daten?.ordner ?? []))
      .catch(() => setOrdner([]))
  }, [])

  useEffect(() => {
    laden()
    // a portfolio run finishes while the studio is open: back on the tab, the new folder is there
    const sichtbar = () => {
      if (document.visibilityState === "visible") laden()
    }
    document.addEventListener("visibilitychange", sichtbar)
    return () => document.removeEventListener("visibilitychange", sichtbar)
  }, [laden])

  if (!ordner) return null
  if (ordner.length === 0)
    return (
      <p className="pt-10 text-q-body-sm-regular text-q-text-secondary">
        Noch keine Vergleiche in Ergebnisse/KI-Vergleiche (oder die Brücke läuft
        gerade nicht).
      </p>
    )

  const duelle = ordner.find((o) => o.name === DUELLE_ORDNER)
  const gruppe = (name: string) => duelle?.gruppen.find((g) => g.name === name)
  const tests = ordner.filter((o) => o.name !== DUELLE_ORDNER)

  return (
    <section
      aria-label="KI-Vergleiche"
      className="flex w-full max-w-[1120px] flex-col gap-10"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-q-body-lg-semi-bold text-foreground">
            Modell-Duelle
          </h2>
          <p className="max-w-[760px] text-q-body-sm-regular text-q-text-secondary">
            Fünf lokale Bildmodelle, derselbe Prompt, derselbe Startwert. Aus
            123 Benchmark-Läufen die Bilder, an denen man die Unterschiede am
            besten sieht. Von links nach rechts:
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {MODELLE.map((m) => (
            <div
              key={m.name}
              className="flex flex-col gap-0.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
            >
              <span className="text-q-body-sm-medium text-foreground">
                {m.name}
              </span>
              <span className="text-q-caption-sm-regular text-q-text-secondary">
                {m.rolle}
              </span>
              <span className="text-q-caption-sm-regular text-q-text-secondary">
                ≈ {m.zeit} pro Bild
              </span>
            </div>
          ))}
        </div>
      </div>

      {duelle ? (
        <div className="flex flex-col gap-5">
          {DUELLE.map((d) => {
            const g = gruppe(d.kategorie)
            return g ? (
              <DuellKarte
                key={d.kategorie}
                duell={d}
                gruppe={g}
                zeigen={setGross}
              />
            ) : null
          })}
        </div>
      ) : (
        <p className="text-q-body-sm-regular text-q-text-secondary">
          Der Ordner Ergebnisse/KI-Vergleiche/{DUELLE_ORDNER} fehlt.
        </p>
      )}

      {tests.length ? (
        <div className="flex flex-col gap-4 border-t border-white/10 pt-6">
          <button
            type="button"
            aria-expanded={werkstatt}
            onClick={() => setWerkstatt(!werkstatt)}
            className="flex items-center gap-2 self-start text-left"
          >
            <ChevronDown
              className={`size-4 text-q-text-secondary transition-transform ${werkstatt ? "" : "-rotate-90"}`}
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-q-body-md-medium text-foreground">
                Werkstatt-Tests
              </span>
              <span className="text-q-caption-sm-regular text-q-text-secondary">
                {tests.length} Ordner: Werkzeug-Tests und Portfolio-Läufe aus
                Ergebnisse/KI-Vergleiche
              </span>
            </span>
          </button>
          {werkstatt ? (
            <WerkstattTests ordner={tests} zeigen={setGross} />
          ) : null}
        </div>
      ) : null}

      {gross ? <Lightbox bild={gross} schliessen={schliessen} /> : null}
    </section>
  )
}
