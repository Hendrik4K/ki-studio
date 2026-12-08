"use client"

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useState } from "react"
import { ExternalLink, FolderOpen, X } from "lucide-react"

import { Button } from "@/components/ui/button"

/**
 * Home, below the areas: the folders under ~/ki-studio/Ergebnisse/KI-Vergleiche – the model
 * comparisons and the portfolio automation's runs (Hendrik 24.11.2026: „alle Ergebnisse über Home
 * abrufbar“). One card per folder with its overview sheet („00 …“); a click unfolds every picture,
 * grouped by subfolder. Pictures load as small previews; a click opens the original in a new tab.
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

export function KiVergleiche() {
  const [ordner, setOrdner] = useState<Ordner[] | null>(null)
  const [offen, setOffen] = useState<string | null>(null)

  const laden = useCallback(() => {
    fetch("/api/vergleiche", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ ordner?: Ordner[] }>) : null))
      .then((daten) => setOrdner(daten?.ordner ?? []))
      // the bridge is down: Home simply has no comparisons section (the areas say the rest)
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
  // own page since 08.12.2026: say so instead of showing nothing
  if (ordner.length === 0)
    return (
      <p className="pt-10 text-q-body-sm-regular text-q-text-secondary">
        Noch keine Vergleiche in Ergebnisse/KI-Vergleiche (oder die Brücke läuft gerade nicht).
      </p>
    )
  const auf = ordner.find((o) => o.name === offen) ?? null

  return (
    <section
      aria-label="KI-Vergleiche"
      className="flex w-full max-w-[1120px] flex-col gap-4"
    >
      <div className="flex flex-col gap-0.5">
        <h2 className="text-q-body-md-medium text-foreground">KI-Vergleiche</h2>
        <p className="text-q-caption-sm-regular text-q-text-secondary">
          Modellvergleiche und Portfolio-Läufe aus Ergebnisse/KI-Vergleiche
        </p>
      </div>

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
    </section>
  )
}
