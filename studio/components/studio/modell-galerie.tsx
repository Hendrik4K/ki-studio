"use client"

/** Beispielgalerie eines Bildmodells (Hendrik 04.12.2026): Klick auf den Stärken-Fächer im Modell-Menü
    öffnet alle festen Beispielbilder dieses Modells – Hendriks beste Benchmark-Ergebnisse, damit man
    sieht, was möglich ist. Hier wird nichts gelöscht: nur anschauen, groß ansehen und „Ordner öffnen“
    (dort kann Hendrik selbst aufräumen; „Neu einlesen“ holt den Stand danach). Daten: `lib/studio/modell-galerie.ts`. */

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  ImageOff,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react"

import { MODELS } from "@/generation/catalog"
import { Fsk18 } from "@/components/studio/fsk18"
import { SchiebeSchalter } from "@/components/studio/schiebe-schalter"
import { kiBildModellName } from "@/lib/studio/ki-bild"
import {
  GALERIE_ORDNER,
  galerieVergessen,
  useGalerieBilder,
  type GalerieBild,
} from "@/lib/studio/modell-galerie"

const MODELLE = Object.keys(GALERIE_ORDNER)
  .map((id) => MODELS.find((m) => m.id === id))
  .filter((m) => m !== undefined)
  .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  .map((m) => ({ id: m.id, name: kiBildModellName(m) }))

export function ModellGalerie({
  modelId,
  onModell,
  onClose,
}: {
  modelId: string
  onModell: (modelId: string) => void
  onClose: () => void
}) {
  const [neu, setNeu] = useState(0)
  const bilder = useGalerieBilder(modelId, neu)
  const [gross, setGross] = useState<number | null>(null)
  const [hinweis, setHinweis] = useState<string | null>(null)
  const name =
    MODELLE.find((m) => m.id === modelId)?.name ??
    kiBildModellName(MODELS.find((m) => m.id === modelId))

  const ordnerOeffnen = () => {
    setHinweis(null)
    void fetch("/api/modell-vorschau", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modell: modelId }),
    })
      .then(async (antwort) => {
        if (!antwort.ok)
          setHinweis(
            ((await antwort.json().catch(() => ({}))) as { error?: string })
              .error ?? "Der Ordner ließ sich nicht öffnen."
          )
      })
      .catch(() => setHinweis("Der Ordner ließ sich nicht öffnen."))
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-4 pb-28">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pb-4">
          <div className="flex min-w-0 flex-col">
            <h1 className="text-q-body-lg-medium text-foreground">
              {name} · Beispielbilder
            </h1>
            <p className="text-q-caption-sm-regular text-q-text-secondary">
              {bilder ? `${bilder.length} Beispielbilder` : "Lädt …"} aus den
              Benchmarks – fest hinterlegt, hier wird nichts gelöscht.
            </p>
          </div>
          {MODELLE.length > 1 ? (
            <SchiebeSchalter
              label="Beispielbilder welches Modells"
              optionen={MODELLE}
              wert={modelId}
              onWert={(id) => {
                setGross(null)
                onModell(id)
              }}
            />
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                galerieVergessen(modelId)
                setNeu((n) => n + 1)
              }}
              title="Nach Änderungen im Ordner neu einlesen"
              className="flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-3 text-xs text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground"
            >
              <RefreshCw className="size-3.5" />
              Neu einlesen
            </button>
            <button
              data-nur-vor-ort
              type="button"
              onClick={ordnerOeffnen}
              title={`~/ki-studio/Modell-Vorschau/${GALERIE_ORDNER[modelId] ?? ""}`}
              className="flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-3 text-xs text-foreground transition-colors hover:bg-white/10"
            >
              <FolderOpen className="size-3.5" />
              Ordner öffnen
            </button>
          </div>
          {hinweis ? (
            <p className="w-full text-q-caption-sm-regular text-amber-300">
              {hinweis}
            </p>
          ) : null}
        </div>

        {bilder === undefined ? (
          <div className="flex flex-1 items-center justify-center text-q-text-secondary">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : bilder.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-q-text-secondary">
            <ImageOff className="size-6" />
            <p className="text-sm">Für {name} liegen hier noch keine Beispielbilder.</p>
            <p className="text-xs">
              Bilder in den Ordner legen und „Neu einlesen“ drücken.
            </p>
          </div>
        ) : (
          <div className="columns-2 gap-3 sm:columns-3 lg:columns-4 2xl:columns-5">
            {bilder.map((bild, nummer) => (
              <button
                key={bild.datei}
                type="button"
                onClick={() => setGross(nummer)}
                title={bild.prompt || bild.datei}
                className="group mb-3 block w-full break-inside-avoid overflow-hidden rounded-lg focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
              >
                <Fsk18 an={bild.fsk18 === true} klein>
                  {/* eslint-disable-next-line @next/next/no-img-element -- feste JPG-Kopien über die eigene Route */}
                  <img
                    src={bild.src}
                    alt={bild.prompt || name}
                    width={bild.breite}
                    height={bild.hoehe}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="block h-auto w-full rounded-lg bg-white/[0.04] transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                </Fsk18>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center bg-gradient-to-t from-background via-background/80 to-transparent px-4 pt-16 pb-6">
        <button
          type="button"
          onClick={onClose}
          className="pointer-events-auto flex items-center gap-2 rounded-full bg-red-500 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_30px_-8px_rgba(0,0,0,0.9)] transition-colors hover:bg-red-600 focus-visible:ring-2 focus-visible:ring-red-300 focus-visible:outline-none"
        >
          <X className="size-4" />
          Schließen
        </button>
      </div>

      {bilder && gross !== null && bilder[gross] ? (
        <GrossAnsicht
          bilder={bilder}
          nummer={gross}
          name={name}
          onNummer={setGross}
          onClose={() => setGross(null)}
        />
      ) : null}
    </div>
  )
}

function GrossAnsicht({
  bilder,
  nummer,
  name,
  onNummer,
  onClose,
}: {
  bilder: GalerieBild[]
  nummer: number
  name: string
  onNummer: (nummer: number) => void
  onClose: () => void
}) {
  const bild = bilder[nummer]
  const blaettern = useCallback(
    (schritt: number) =>
      onNummer((nummer + schritt + bilder.length) % bilder.length),
    [nummer, bilder.length, onNummer]
  )
  useEffect(() => {
    const taste = (event: KeyboardEvent) => {
      // Hendrik 08.12.2026: Backspace goes back like Esc – not while typing
      const tippt = (event.target as HTMLElement | null)?.closest?.(
        "input, textarea, [contenteditable]"
      )
      if (event.key === "Escape" || (event.key === "Backspace" && !tippt))
        onClose()
      else if (event.key === "ArrowLeft") blaettern(-1)
      else if (event.key === "ArrowRight") blaettern(1)
      else return
      event.preventDefault()
    }
    window.addEventListener("keydown", taste)
    return () => window.removeEventListener("keydown", taste)
  }, [blaettern, onClose])
  const angaben = useMemo(
    () =>
      [
        bild?.format,
        bild?.sekunden ? `${bild.sekunden} s` : undefined,
        bild?.erstellt?.slice(0, 10).split("-").reverse().join("."),
        `${nummer + 1} von ${bilder.length}`,
      ].filter(Boolean),
    [bild, nummer, bilder.length]
  )
  if (!bild) return null
  return (
    <div
      role="dialog"
      aria-modal
      aria-label={`${name} – Bild ${nummer + 1}`}
      className="absolute inset-0 z-20 flex flex-col bg-black/90 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div className="flex min-h-0 flex-1 items-center justify-center gap-2 p-4">
        <button
          type="button"
          aria-label="Vorheriges Bild"
          onClick={(event) => {
            event.stopPropagation()
            blaettern(-1)
          }}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
        >
          <ChevronLeft className="size-5" />
        </button>
        <div
          className="flex min-h-0 min-w-0 flex-1 items-center justify-center self-stretch"
          onClick={(event) => event.stopPropagation()}
        >
          <Fsk18 an={bild.fsk18 === true}>
            {/* eslint-disable-next-line @next/next/no-img-element -- feste JPG-Kopien über die eigene Route */}
            <img
              key={bild.datei}
              src={bild.src}
              alt={bild.prompt || name}
              draggable={false}
              className="block max-h-[calc(100vh-14rem)] w-auto max-w-full rounded-lg object-contain animate-in fade-in duration-300"
            />
          </Fsk18>
        </div>
        <button
          type="button"
          aria-label="Nächstes Bild"
          onClick={(event) => {
            event.stopPropagation()
            blaettern(1)
          }}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
        >
          <ChevronRight className="size-5" />
        </button>
      </div>
      <div
        className="mx-auto flex w-full max-w-3xl flex-col gap-1.5 px-6 pb-6 text-center"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="text-xs text-white/60">
          {name} · {angaben.join(" · ")}
        </p>
        {bild.prompt ? (
          <p className="max-h-24 overflow-y-auto text-sm text-white/85 select-text">
            {bild.prompt}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        aria-label="Schließen"
        onClick={onClose}
        className="absolute top-4 right-4 flex size-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}
