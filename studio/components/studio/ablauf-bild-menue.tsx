"use client"

import { useEffect, useRef, useState } from "react"
import { ImageIcon, Loader2 } from "lucide-react"

import type { MediaItem, ModelEntry } from "@/generation/catalog"
import {
  fitMediaToModel,
  inferInputMode,
} from "@/generation/catalog/media-inputs"
import type { FlowBlock } from "@/lib/studio/fashion-flow"
import {
  KI_BILD_ARCHIV_MAX,
  KI_BILD_ARTEN,
  kiBildArchiv,
  kiBildArt,
  kiBildFavorit,
  kiBildFormat,
  kiBildGross,
  kiBildGroesse,
  kiBildLoeschen,
  kiBildMarken,
  kiBildModell,
  kiBildModelle,
} from "@/lib/studio/ki-bild"
import { gueltigeWerte, kiWertPatch, kiWerteVon, modellFelder } from "@/lib/studio/modell-werte"
import type { AssetLibraryItem, AssetSelection } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"
import { BildKnoepfe, useKiBildZiehen } from "@/components/studio/ki-bild-block"
import { StudioPromptBox } from "@/components/studio/studio-prompt-box"

/**
 * AI Studio (Hendrik 22.11.2026): Raum und Andere Kleidung auf „Beschreiben“ – das komplette Menü
 * „Bild erzeugen“ als Baustein (StudioPromptBox: Modellwahl, automatische Übersetzung, Format und
 * Größe, Referenzbilder), nur ohne die Tachos. Was entsteht, bleibt im Ablauf (Stern = bleibt; ohne
 * Stern fällt bei vollem Archiv das älteste heraus) – es landet nicht bei „Bilder“ (die Werkstatt
 * rechnet es, lib/studio/ki-bild.ts).
 *
 * Runde 3: der Bildbereich wie bei „Bild erzeugen“ – oben links groß das verwendete Bild (grün
 * umrandet), darunter klein im Raster die anderen bis zu 12; ein Klick macht eins zum verwendeten,
 * es rutscht nach oben links. Nach unten blenden sie hinter der Eingabeleiste aus, die unten über
 * dem Bildbereich schwebt (wie in layouts/studio.tsx); scrollen holt die letzte Reihe hervor.
 */

/** how high the picture area with the floating input bar is (Hendrik: „Höhe passt“) */
const BEREICH_HOEHE = 640

/** The pictures as on „Bild erzeugen“: the one in use big at the top left, the others small below. */
function BildMenueGalerie({
  block,
  disabled,
  titel,
  malt,
  malText,
  leerText,
  zusatz,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  titel: string
  malt: boolean
  malText: string
  leerText: string
  zusatz: string
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const gross = kiBildGross(block)
  const archiv = kiBildArchiv(block)
  // while a new one is painted it takes the big place – the one in use waits first in the grid
  const klein = malt && gross ? [gross, ...archiv] : archiv
  const [fw, fh] = kiBildFormat(block, kiBildModell(block)).split(":").map(Number)
  const seite = fw && fh ? `${fw} / ${fh}` : undefined
  const { ziel, zieht } = useKiBildZiehen(block, disabled, onPatch)
  const marken = kiBildMarken(block)
  const markeVon = (url: string) => {
    const i = marken.findIndex((b) => b.url === url)
    return i >= 0 ? i + 1 : undefined
  }
  return (
    <div
      {...ziel.handlers}
      title={ziel.armed ? "Hier loslassen – das Bild wird übernommen" : undefined}
      className={cn(
        "relative flex flex-col gap-2 rounded-lg transition-shadow",
        (ziel.over || ziel.armed) && "ring-2 ring-primary/70"
      )}
    >
      {zieht ? (
        <span className="pointer-events-none absolute top-1 left-1 z-30 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
          Bild wird übernommen …
        </span>
      ) : null}
      <div className="flex items-start gap-3">
        {malt ? (
          <div
            className="flex h-[300px] max-w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-primary/50 bg-primary/5 px-3 text-center"
            style={{ aspectRatio: seite }}
          >
            <Loader2 className="size-7 animate-spin text-primary" />
            <span className="text-q-caption-sm-regular text-q-text-secondary">
              {block.progress ?? malText}
            </span>
          </div>
        ) : gross ? (
          // the one in use – what the block gives on: green
          <div className="group/kibild relative shrink-0 overflow-hidden rounded-lg border-2 border-primary bg-black/30 shadow-[0_0_18px_-6px_var(--primary)]">
            <a
              href={gross.url}
              target="_blank"
              rel="noreferrer"
              title={
                gross.prompt
                  ? `Verwendet – groß ansehen: ${gross.prompt}`
                  : "Verwendet – groß ansehen"
              }
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- the bridge's own files */}
              <img
                src={gross.url}
                alt={`${titel}: verwendetes Bild`}
                className="block h-[300px] w-auto max-w-full object-contain"
              />
            </a>
            <span className="pointer-events-none absolute right-1.5 bottom-1.5 rounded-md bg-primary px-1.5 py-0.5 text-[10px] leading-none font-bold text-black">
              verwendet
            </span>
            <BildKnoepfe
              eintrag={gross}
              marke={markeVon(gross.url)}
              disabled={disabled}
              gross
              onFavorit={() => onPatch(kiBildFavorit(block, gross.url))}
              onLoeschen={() => onPatch(kiBildLoeschen(block, gross.url))}
            />
          </div>
        ) : (
          <div
            className="flex h-[300px] max-w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-4 text-center"
            style={{ aspectRatio: seite }}
          >
            <ImageIcon className="size-7 text-q-text-tertiary" />
            <span className="text-sm font-bold text-foreground/70">
              Noch kein Bild
            </span>
            <span className="text-q-caption-sm-regular text-q-text-tertiary">
              {leerText}
            </span>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
          <span className="text-q-caption-sm-medium font-semibold text-foreground">
            Weitere Bilder{" "}
            <span className="font-normal text-q-text-tertiary">
              {archiv.length} von {KI_BILD_ARCHIV_MAX}
            </span>
          </span>
          <span className="text-q-caption-sm-regular text-q-text-tertiary">
            Anklicken = verwenden (rutscht nach oben links). Mit Stern bleibt ein
            Bild; ohne Stern fällt bei vollem Platz das älteste heraus.
          </span>
          <span className="text-q-caption-sm-regular text-q-text-tertiary">
            Kommt automatisch dazu: „{zusatz}“
          </span>
        </div>
      </div>
      {klein.length ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2">
          {klein.map((eintrag) => (
            <div
              key={eintrag.url}
              className={cn(
                "group/kibild relative aspect-square overflow-hidden rounded-lg bg-black/30",
                markeVon(eintrag.url)
                  ? "border-2 border-emerald-400"
                  : "border border-white/10 hover:border-primary/60"
              )}
            >
              <button
                type="button"
                disabled={disabled || malt}
                onClick={() => onPatch({ kiGross: eintrag.url })}
                title={
                  eintrag.prompt
                    ? `Verwenden – ${eintrag.prompt}`
                    : "Dieses Bild verwenden"
                }
                aria-label="Dieses Bild verwenden"
                className="size-full disabled:cursor-default"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- the bridge's own files */}
                <img
                  src={eintrag.url}
                  alt=""
                  className="size-full object-cover transition-transform group-hover/kibild:scale-105"
                />
              </button>
              <BildKnoepfe
                eintrag={eintrag}
                marke={markeVon(eintrag.url)}
                disabled={disabled}
                onFavorit={() => onPatch(kiBildFavorit(block, eintrag.url))}
                onLoeschen={() => onPatch(kiBildLoeschen(block, eintrag.url))}
              />
            </div>
          ))}
        </div>
      ) : null}
      {archiv.length > KI_BILD_ARCHIV_MAX ? (
        <span className="text-q-caption-sm-regular text-amber-300/80">
          Mehr als {KI_BILD_ARCHIV_MAX} Bilder mit Stern – ohne Stern fällt keins
          mehr heraus.
        </span>
      ) : null}
    </div>
  )
}

/** The pictures that go with the words, in the roles the model takes (a Vorlage for Krea 2 …). */
export function bildMenueMedien(
  block: FlowBlock,
  model: ModelEntry
): MediaItem[] {
  return fitMediaToModel(
    model,
    (block.referenzen ?? []).map(
      (url): MediaItem => ({ id: url, url, role: "reference", kind: "image" })
    )
  )
}

/** What the picture runs with: the kind's shape and 1 MP, and what was set in the menu. */
export function bildMenueEinstellungen(
  block: FlowBlock,
  model: ModelEntry
): Record<string, unknown> {
  const feld = model.settings.aspectRatio
  // one's own shape („w:h“) where the model takes any (the dock's pill offers it)
  const eigenesFormat =
    feld?.type === "enum" &&
    feld.custom &&
    /^\d+:\d+$/.test(block.kiFormat ?? "")
      ? block.kiFormat
      : undefined
  return {
    aspectRatio: eigenesFormat ?? kiBildFormat(block, model),
    resolution: kiBildGroesse(block, model),
    // shape and size are the block's own (kiFormat, kiGroesse) – the rest as set in the menu
    ...gueltigeWerte(
      modellFelder(model, {}, ["aspectRatio", "resolution"]),
      kiWerteVon(block, model.id)
    ),
  }
}

/** how many pictures the model takes along at all (references and a Vorlage) */
function bilderMax(model: ModelEntry) {
  return (model.roles.reference ?? 0) + (model.roles.source ?? 0)
}

export function AblaufBildMenue({
  block,
  disabled,
  library,
  upload,
  onPatch,
  onErzeugen,
  onStop,
}: {
  block: FlowBlock
  /** the flow runs: nothing can be changed – only a running picture can be stopped */
  disabled: boolean
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
  onPatch: (patch: Partial<FlowBlock>) => void
  /** paints a new picture (only this step, through the bridge's queue) */
  onErzeugen: () => void
  onStop: () => void
}) {
  const modelle = kiBildModelle()
  const model = kiBildModell(block)
  const art = KI_BILD_ARTEN[kiBildArt(block)]
  const malt = block.status === "running"
  // the input bar floats over the pictures: the last row can still be scrolled clear of it
  const leiste = useRef<HTMLDivElement>(null)
  const [leisteHoehe, setLeisteHoehe] = useState(160)
  useEffect(() => {
    const node = leiste.current
    if (!node) return
    const observer = new ResizeObserver(() =>
      setLeisteHoehe(node.getBoundingClientRect().height)
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  if (!model)
    return (
      <span className="text-q-caption-sm-regular text-amber-300">
        Kein lokales Bildmodell gefunden.
      </span>
    )
  const media = bildMenueMedien(block, model)
  const settings = bildMenueEinstellungen(block, model)
  const prompt = block.prompt ?? ""
  // the pictures as the block keeps them: their addresses, newest last, as many as the model takes
  const setzen = (urls: string[]) => {
    const neu = [...new Set(urls)].slice(0, Math.max(bilderMax(model), 0) || 4)
    onPatch({ referenzen: neu.length ? neu : undefined })
  }
  const dazu = (auswahl: AssetSelection[]) =>
    setzen([
      ...(block.referenzen ?? []),
      ...auswahl.filter((a) => a.kind === "image").map((a) => a.src),
    ])
  return (
    <div
      className="relative overflow-hidden rounded-lg"
      style={{ height: BEREICH_HOEHE }}
    >
      {/* the pictures – they run on behind the input bar */}
      <div
        className="h-full overflow-y-auto pr-1 [scrollbar-width:thin]"
        style={{ paddingBottom: leisteHoehe + 12 }}
      >
        <BildMenueGalerie
          block={block}
          disabled={disabled}
          titel={art.titel}
          malt={malt}
          malText={`${model.label} malt das Bild …`}
          leerText="Unten beschreiben und „Generate“ klicken."
          zusatz={art.zusatz}
          onPatch={onPatch}
        />
      </div>
      {/* the dock of „Bild erzeugen“, without the gauges, over a soft fade (as in layouts/studio.tsx);
          while the flow runs it waits */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center pt-20"
        style={{
          backgroundImage:
            "linear-gradient(to bottom, transparent 0%, color-mix(in oklab, var(--card) 80%, transparent) 40%, color-mix(in oklab, var(--card) 94%, transparent) 100%)",
        }}
      >
        <div
          ref={leiste}
          className={cn(
            "w-full max-w-[1100px]",
            disabled && !malt ? "pointer-events-none opacity-60" : "pointer-events-auto"
          )}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <StudioPromptBox
            surfaces={["image"]}
            surface="image"
            onSurfaceChange={() => undefined}
            models={modelle}
            model={model}
            onModelChange={(kiModell) => onPatch({ kiModell })}
            settings={settings}
            onSettingChange={(key, value) => {
              const field = model.settings[key]
              const wert =
                typeof value === "string" ||
                typeof value === "number" ||
                typeof value === "boolean"
                  ? value
                  : undefined
              onPatch(
                key === "aspectRatio" && typeof value === "string"
                  ? // the shape stays the block's own (kiFormat) – also for the next model
                    { kiFormat: value }
                  : key === "resolution" && typeof value === "string"
                    ? { kiGroesse: value }
                    : kiWertPatch(
                        block,
                        model.id,
                        key,
                        field && wert === field.default ? undefined : wert
                      )
              )
            }}
            inputMode={inferInputMode(model, media)}
            media={media}
            onMediaAdd={(_role, auswahl) => dazu(auswahl)}
            onMediaDrop={dazu}
            onMediaRemove={(id) =>
              setzen((block.referenzen ?? []).filter((url) => url !== id))
            }
            // the local picture models take no start or end frames: every picture is a reference
            onMediaRoleChange={() => undefined}
            library={{
              items: library,
              onUpload: (file) => upload(file),
            }}
            placeholder={art.beispiel}
            prompt={prompt}
            onPromptChange={(text) => onPatch({ prompt: text })}
            onGenerate={onErzeugen}
            onCancel={onStop}
            generating={malt}
            generateDisabled={disabled || !prompt.trim()}
            disabledReason={
              disabled
                ? "Der Ablauf läuft gerade."
                : "Zuerst beschreiben, was entstehen soll."
            }
            skin="glass"
            className="w-full"
          />
        </div>
      </div>
    </div>
  )
}
