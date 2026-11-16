"use client"

import { useEffect, useRef, useState } from "react"
import { Check, ImagePlus, Loader2, Shapes } from "lucide-react"

import { appSymbolSrc, useAppSymbol } from "@/lib/studio/app-symbol"
import { cn } from "@/lib/utils"

interface SymbolInfo {
  name: string
  eigen: boolean
}

interface SymbolList {
  aktuell: string | null
  symbole: SymbolInfo[]
  detail?: string
}

/** Points the browser tab at the newly chosen symbol without a reload. */
function refreshFavicon(version: number) {
  for (const link of document.querySelectorAll<HTMLLinkElement>(
    'link[rel~="icon"]'
  ))
    link.href = appSymbolSrc(version)
}

/** "App-Symbol": the KI-Studio's own icon – bottom left in the sidebar, in the browser tab and
    on the desktop. Pick one of the templates or upload a picture of your own. */
export function AppSymbolPage() {
  const [list, setList] = useState<SymbolList | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const version = useAppSymbol((state) => state.version)
  const bump = useAppSymbol((state) => state.bump)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch("/api/app-symbole", { cache: "no-store" })
      .then((r) => r.json() as Promise<SymbolList>)
      .then(setList)
      .catch(() =>
        setError("Die ComfyUI-Brücke antwortet nicht – läuft sie gerade?")
      )
  }, [])

  const send = async (body: object, label: string) => {
    setBusy(label)
    setError(null)
    try {
      const response = await fetch("/api/app-symbole", {
        method: "POST",
        body: JSON.stringify(body),
      })
      const value = (await response.json()) as SymbolList
      if (!response.ok) throw new Error(value.detail || "Das hat nicht geklappt.")
      setList(value)
      bump()
      refreshFavicon(version + 1)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const upload = (file: File) => {
    const reader = new FileReader()
    reader.onload = () =>
      void send({ hochladen: reader.result, name: file.name }, "upload")
    reader.onerror = () => setError("Die Datei ließ sich nicht lesen.")
    reader.readAsDataURL(file)
  }

  const templates = list?.symbole.filter((s) => !s.eigen) ?? []
  const own = list?.symbole.filter((s) => s.eigen) ?? []

  const tile = (symbol: SymbolInfo) => {
    const active = list?.aktuell === symbol.name
    return (
      <button
        key={symbol.name}
        type="button"
        onClick={() => void send({ waehlen: symbol.name }, symbol.name)}
        disabled={busy !== null}
        aria-pressed={active}
        aria-label={`App-Symbol ${symbol.name} wählen`}
        className={cn(
          "relative aspect-square rounded-2xl p-1.5 transition-[background-color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          active
            ? "bg-primary/10 ring-2 ring-primary"
            : "bg-white/[0.03] hover:bg-white/8"
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- small local icons from the bridge */}
        <img
          src={appSymbolSrc(version, symbol.name)}
          alt=""
          className="size-full object-contain"
        />
        {active ? (
          <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Check className="size-3.5" />
          </span>
        ) : null}
        {busy === symbol.name ? (
          <span className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/40">
            <Loader2 className="size-5 animate-spin" />
          </span>
        ) : null}
      </button>
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-10">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <header className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white/5">
            <Shapes className="size-5" />
          </span>
          <div className="flex flex-col">
            <h1 className="text-q-headline-sm-semi-bold">App-Symbol</h1>
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Das Symbol des KI-Studios – unten links, im Browser-Tab und auf
              dem Desktop.
            </p>
          </div>
        </header>

        <section className="flex items-center gap-5 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
          {/* eslint-disable-next-line @next/next/no-img-element -- the chosen icon from the bridge */}
          <img
            src={appSymbolSrc(version)}
            alt="Aktuelles App-Symbol"
            className="size-24 shrink-0 rounded-[22%] object-contain"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="text-q-body-md-medium text-foreground">
              Aktuelles Symbol
            </h2>
            <p className="text-q-caption-sm-regular text-q-text-secondary">
              Ein Klick auf eine Vorlage setzt sie sofort. Ein eigenes Bild wird
              quadratisch zugeschnitten (Mitte) – am schönsten mit abgerundeten
              Ecken und durchsichtigem Rand als PNG. Das Desktop-Symbol
              aktualisiert sich, sobald der Dateimanager neu zeichnet.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={busy !== null}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-white/8 px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-white/12 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
          >
            {busy === "upload" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ImagePlus className="size-4" />
            )}
            Eigenes hochladen
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ""
              if (file) upload(file)
            }}
          />
        </section>

        {error ? (
          <p className="text-sm text-q-state-error-fg" role="alert">
            {error}
          </p>
        ) : null}

        <section className="flex flex-col gap-3">
          <h2 className="text-q-body-md-medium text-foreground">Vorlagen</h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
            {list ? templates.map(tile) : null}
          </div>
        </section>

        {own.length ? (
          <section className="flex flex-col gap-3">
            <h2 className="text-q-body-md-medium text-foreground">
              Eigene Bilder
            </h2>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {own.map(tile)}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  )
}
