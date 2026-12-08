"use client"

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useState } from "react"
import { ChevronDown, ExternalLink, FolderOpen, Trophy, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DUELLE,
  DUELLE_ORDNER,
  HINGUCKER_GRUPPE,
  MODELLE,
  type Duell,
} from "@/lib/studio/modell-duelle"

/**
 * The KI-Vergleiche page (own page since 08.12.2026). On top the curated model duels from the
 * 123-prompt benchmark (lib/studio/modell-duelle.ts, pictures in Ergebnisse/KI-Vergleiche/Modell-Duelle),
 * then the highlights, at the bottom – folded – every other folder under Ergebnisse/KI-Vergleiche
 * („Werkstatt-Tests“: tool tests and portfolio runs, Hendrik 24.11.2026). One card per folder with its
 * overview sheet („00 …“); a click unfolds every picture, grouped by subfolder. Pictures load as small previews; a click opens the original in a new tab.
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
    (summe, gruppe) => summe + gruppe.bilder.filter((d) => d.art === "video").length,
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

function WerkstattTests({ ordner }: { ordner: Ordner[] }) {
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
              <h3 className="text-q-body-md-medium text-foreground">{auf.name}</h3>
              <span className="text-q-caption-sm-regular text-q-text-secondary">
                {zaehlen(auf)} · Klick öffnet das Original in einem neuen Tab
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
                    <a
                      key={datei.url}
                      href={datei.url}
                      target="_blank"
                      rel="noreferrer"
                      title={datei.name}
                      className="group relative block aspect-square overflow-hidden rounded-lg bg-black/40"
                    >
                      <img
                        src={datei.vorschau ?? datei.url}
                        alt={datei.name}
                        loading="lazy"
                        className="size-full object-contain transition-transform group-hover:scale-[1.02]"
                      />
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1 truncate bg-gradient-to-t from-black/80 to-transparent px-2 pt-4 pb-1.5 text-[11px] text-white/85 opacity-0 transition-opacity group-hover:opacity-100">
                        <ExternalLink className="size-3 shrink-0" />
                        <span className="truncate">{datei.name}</span>
                      </span>
                    </a>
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

/** Model label after the dash in a highlight's file name: „002 giant snail with a – Krea 2.png“ */
function modellAusName(name: string): string {
  const teil = name.split(" – ")[1] ?? ""
  return teil.replace(/\.[a-z0-9]+$/i, "")
}

function DuellKarte({ duell, gruppe }: { duell: Duell; gruppe: { name: string; bilder: Datei[] } }) {
  const [alle, setAlle] = useState(false)
  const gezeigt = gruppe.bilder.find((d) => d.name.startsWith(`${duell.nr} `)) ?? gruppe.bilder[0]
  if (!gezeigt) return null
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-q-body-md-medium text-foreground">{duell.kategorie}</h3>
          <p className="text-q-caption-sm-regular italic text-q-text-secondary">
            „{duell.prompt}“
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#d1fe17]/15 px-2.5 py-1 text-q-caption-sm-regular text-[#d1fe17]">
            <Trophy className="size-3.5" />
            Sieger: {duell.sieger}
          </span>
          <span className="rounded-full bg-white/[0.07] px-2.5 py-1 text-q-caption-sm-regular text-q-text-secondary">
            Bestes PC-Modell: {duell.pcSieger}
          </span>
        </div>
      </header>
      <a
        href={gezeigt.url}
        target="_blank"
        rel="noreferrer"
        title="Original in neuem Tab öffnen"
        className="block overflow-hidden rounded-xl bg-black/40"
      >
        {/* the full sheet (≈ 2000–4500 px wide, 200–500 KB): the 640 px preview would be blurry this wide */}
        <img src={gezeigt.url} alt={`${duell.kategorie}: ${duell.prompt}`} loading="lazy" className="w-full" />
      </a>
      <p className="text-q-body-sm-regular text-foreground/85">{duell.text}</p>
      <div>
        <Button variant="ghost" size="sm" aria-expanded={alle} onClick={() => setAlle(!alle)}>
          <ChevronDown className={`transition-transform ${alle ? "rotate-180" : ""}`} />
          {alle ? "Weitere Läufe ausblenden" : `Alle ${gruppe.bilder.length} Läufe dieser Kategorie`}
        </Button>
      </div>
      {alle ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {gruppe.bilder.map((datei) => (
            <a
              key={datei.url}
              href={datei.url}
              target="_blank"
              rel="noreferrer"
              title={datei.name.replace(/\.jpg$/i, "")}
              className="block overflow-hidden rounded-lg bg-black/40 transition-opacity hover:opacity-85"
            >
              <img src={datei.vorschau ?? datei.url} alt={datei.name} loading="lazy" className="w-full" />
            </a>
          ))}
        </div>
      ) : null}
    </article>
  )
}

export function KiVergleiche() {
  const [ordner, setOrdner] = useState<Ordner[] | null>(null)
  const [werkstatt, setWerkstatt] = useState(false)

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
        Noch keine Vergleiche in Ergebnisse/KI-Vergleiche (oder die Brücke läuft gerade nicht).
      </p>
    )

  const duelle = ordner.find((o) => o.name === DUELLE_ORDNER)
  const gruppe = (name: string) => duelle?.gruppen.find((g) => g.name === name)
  const hingucker = gruppe(HINGUCKER_GRUPPE)?.bilder.filter((d) => d.art === "bild") ?? []
  const tests = ordner.filter((o) => o.name !== DUELLE_ORDNER)

  return (
    <section aria-label="KI-Vergleiche" className="flex w-full max-w-[1120px] flex-col gap-10">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-q-body-lg-semi-bold text-foreground">Modell-Duelle</h2>
          <p className="max-w-[760px] text-q-body-sm-regular text-q-text-secondary">
            Fünf lokale Bildmodelle, derselbe Prompt, derselbe Startwert. Aus 123 Benchmark-Läufen
            die Bilder, an denen man die Unterschiede am besten sieht. Von links nach rechts:
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {MODELLE.map((m) => (
            <div key={m.name} className="flex flex-col gap-0.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
              <span className="text-q-body-sm-medium text-foreground">{m.name}</span>
              <span className="text-q-caption-sm-regular text-q-text-secondary">{m.rolle}</span>
              <span className="text-q-caption-sm-regular text-q-text-secondary">≈ {m.zeit} pro Bild</span>
            </div>
          ))}
        </div>
      </div>

      {duelle ? (
        <div className="flex flex-col gap-5">
          {DUELLE.map((d) => {
            const g = gruppe(d.kategorie)
            return g ? <DuellKarte key={d.kategorie} duell={d} gruppe={g} /> : null
          })}
        </div>
      ) : (
        <p className="text-q-body-sm-regular text-q-text-secondary">
          Der Ordner Ergebnisse/KI-Vergleiche/{DUELLE_ORDNER} fehlt.
        </p>
      )}

      {hingucker.length ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-q-body-lg-semi-bold text-foreground">Hingucker</h2>
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Die stärksten Einzelbilder aus allen lokalen Läufen, ohne Nachbearbeitung.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {hingucker.map((datei) => (
              <a
                key={datei.url}
                href={datei.url}
                target="_blank"
                rel="noreferrer"
                title={datei.name}
                className="group relative block aspect-square overflow-hidden rounded-xl bg-black/40"
              >
                <img
                  src={datei.vorschau ?? datei.url}
                  alt={datei.name}
                  loading="lazy"
                  className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                />
                <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2.5 pt-6 pb-2 text-q-caption-sm-regular text-white/90">
                  {modellAusName(datei.name)}
                </span>
              </a>
            ))}
          </div>
        </div>
      ) : null}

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
              <span className="text-q-body-md-medium text-foreground">Werkstatt-Tests</span>
              <span className="text-q-caption-sm-regular text-q-text-secondary">
                {tests.length} Ordner: Werkzeug-Tests und Portfolio-Läufe aus Ergebnisse/KI-Vergleiche
              </span>
            </span>
          </button>
          {werkstatt ? <WerkstattTests ordner={tests} /> : null}
        </div>
      ) : null}
    </section>
  )
}
