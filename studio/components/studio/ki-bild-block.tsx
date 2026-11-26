"use client"

import { useState } from "react"
import type { ReactNode } from "react"
import {
  ChevronDown,
  ImageIcon,
  Loader2,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react"

import {
  KI_BILD_ARCHIV_MAX,
  KI_BILD_ARTEN,
  kiBildArchiv,
  kiBildArt,
  kiBildEigene,
  kiBildFavorit,
  kiBildFormat,
  kiBildFormate,
  kiBildGross,
  kiBildGroesse,
  kiBildGroessen,
  kiBildLoeschen,
  kiBildMarken,
  kiBildModell,
  kiBildModellName,
  kiBildModelle,
  kiBildNeu,
  kiBildVorlagenMax,
} from "@/lib/studio/ki-bild"
import { uploadAsset } from "@/lib/studio/uploads"
import { useDropTarget } from "./tool-stage"
import type { KiBildArt, KiBildEintrag } from "@/lib/studio/ki-bild"
import type { FlowBlock } from "@/lib/studio/fashion-flow"
import { cn } from "@/lib/utils"
import { PromptFeld } from "@/components/studio/prompt-feld"
import { ModellEinstellungen } from "@/components/studio/modell-einstellungen"
import { kiWertPatch, kiWerteVon } from "@/lib/studio/modell-werte"

import { LeistenWahl } from "./licht-stufen-block"

const ARTEN = Object.keys(KI_BILD_ARTEN) as KiBildArt[]

/** Stern und Papierkorb über einem Bild; der Papierkorb fragt im Bild selbst nach (auch die Bildmenüs
    des AI Studios, ablauf-bild-menue.tsx). */
export function BildKnoepfe({
  eintrag,
  marke,
  disabled,
  gross,
  onFavorit,
  onLoeschen,
}: {
  eintrag: KiBildEintrag
  /** Gegenstand mit Stern: seine Nummer (@1, @2 …) */
  marke?: number
  disabled: boolean
  gross?: boolean
  onFavorit: () => void
  onLoeschen: () => void
}) {
  const [fragt, setFragt] = useState(false)
  const knopf = cn(
    "flex items-center justify-center rounded-md bg-black/60 backdrop-blur-sm transition-opacity focus-visible:opacity-100 disabled:pointer-events-none",
    gross ? "size-8" : "size-6"
  )
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={onFavorit}
        title={
          eintrag.favorit
            ? "Stern entfernen – das Bild darf wieder aus dem vollen Archiv fallen"
            : "Mit Stern merken – fällt nie von selbst aus dem Archiv"
        }
        aria-label={eintrag.favorit ? "Stern entfernen" : "Mit Stern merken"}
        aria-pressed={!!eintrag.favorit}
        className={cn(
          knopf,
          "absolute top-1 left-1",
          eintrag.favorit
            ? "text-primary opacity-100"
            : "text-white/80 opacity-0 group-hover/kibild:opacity-100 hover:text-primary"
        )}
      >
        <Star
          className={cn(
            gross ? "size-4" : "size-3.5",
            eintrag.favorit && "fill-current"
          )}
        />
      </button>
      {marke ? (
        <span
          title={`Später in den Shots mit @${marke} ansprechbar`}
          className="pointer-events-none absolute bottom-1 left-1 rounded-md bg-emerald-400 px-2 py-1 text-[15px] leading-none font-extrabold text-black shadow-[0_0_8px_rgba(52,211,153,0.6)]"
        >
          @{marke}
        </span>
      ) : null}
      {fragt ? (
        <div className="absolute inset-0 z-10 flex animate-in flex-col items-center justify-center gap-1.5 rounded-lg border border-red-400/70 bg-black/85 px-1 text-center duration-150 fade-in">
          <span className="text-[11px] leading-tight font-semibold text-red-100">
            Aus dem Archiv nehmen?
          </span>
          {eintrag.favorit ? (
            <span className="text-[9px] leading-tight text-q-text-tertiary">
              hat einen Stern
            </span>
          ) : null}
          <span className="flex gap-1">
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setFragt(false)
                onLoeschen()
              }}
              className="rounded-md bg-red-500 px-2 py-0.5 text-[11px] font-semibold text-black hover:bg-red-400 disabled:opacity-50"
            >
              Ja
            </button>
            <button
              type="button"
              onClick={() => setFragt(false)}
              className="rounded-md border border-white/20 px-2 py-0.5 text-[11px] text-foreground hover:bg-white/10"
            >
              Nein
            </button>
          </span>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => setFragt(true)}
          title="Aus dem Archiv nehmen – die Datei bleibt in den Ergebnissen"
          aria-label="Bild aus dem Archiv nehmen"
          className={cn(
            knopf,
            "absolute top-1 right-1 text-white/80 opacity-0 group-hover/kibild:opacity-100 hover:bg-red-500 hover:text-black"
          )}
        >
          <Trash2 className={gross ? "size-4" : "size-3.5"} />
        </button>
      )}
    </>
  )
}

/**
 * Das große, gewählte Bild und darunter das ausklappbare Archiv (3 × 4) – geteilt vom KI-Bild und
 * den Bildmenüs des AI Studios (Raum, Andere Kleidung, Hendrik 22.11.2026). Die Logik: lib/studio/ki-bild.ts.
 */
/** Hendrik 26.11.2026: eigene Bilder hineinziehen (Dateien oder Bilder aus dem Studio) – jedes wird
    wie ein gemaltes das große Bild, das vorige rutscht ins Archiv. Für KI-Bild-Baustein und Bildmenü. */
export function useKiBildZiehen(
  block: FlowBlock,
  disabled: boolean,
  onPatch: (patch: Partial<FlowBlock>) => void
) {
  const [zieht, setZieht] = useState(false)
  const uebernehmen = (urls: string[]) => {
    let b = block
    let patch: Partial<FlowBlock> = {}
    for (const url of urls) {
      patch = kiBildNeu(b, { url, prompt: "hineingezogen", zeit: Date.now() })
      b = { ...b, ...patch }
    }
    if (urls.length) onPatch(patch)
  }
  const ziel = useDropTarget(
    (files) => {
      const bilder = files.filter((f) => f.type.startsWith("image/"))
      if (!bilder.length || disabled) return
      setZieht(true)
      void (async () => {
        try {
          const urls: string[] = []
          for (const f of bilder) urls.push((await uploadAsset(f)).src)
          uebernehmen(urls)
        } finally {
          setZieht(false)
        }
      })()
    },
    (urls) => {
      if (!disabled) uebernehmen(urls.filter(Boolean))
    }
  )
  return { ziel, zieht }
}

export function KiBildArchivAnsicht({
  block,
  disabled,
  titel,
  malt,
  malText,
  leerText,
  leereFelder = true,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  /** die leeren Plätze des Archivs gestrichelt zeigen (die Bildmenüs: nur was da ist) */
  leereFelder?: boolean
  /** für die Beschreibung des großen Bilds */
  titel: string
  malt: boolean
  /** solange gemalt wird (der Fortschritt des Bausteins geht vor) */
  malText: string
  leerText: string
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const [archivOffen, setArchivOffen] = useState(true)
  const gross = kiBildGross(block)
  const archiv = kiBildArchiv(block)
  const marken = kiBildMarken(block)
  const markeVon = (url: string) => {
    const i = marken.findIndex((b) => b.url === url)
    return i >= 0 ? i + 1 : undefined
  }
  const format = kiBildFormat(block, kiBildModell(block))
  const [fw, fh] = format.split(":").map(Number)
  const leer = leereFelder
    ? Math.max(0, KI_BILD_ARCHIV_MAX - archiv.length - (malt && gross ? 1 : 0))
    : 0
  const { ziel, zieht } = useKiBildZiehen(block, disabled, onPatch)
  return (
    <div
      {...ziel.handlers}
      title={ziel.armed ? "Hier loslassen – das Bild wird übernommen" : undefined}
      className={cn(
        "relative flex flex-col gap-[inherit] rounded-lg transition-shadow",
        (ziel.over || ziel.armed) && "ring-2 ring-primary/70"
      )}
    >
      {zieht ? (
        <span className="pointer-events-none absolute top-1 left-1 z-30 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
          Bild wird übernommen …
        </span>
      ) : null}
      {/* das große, gewählte Bild – der Ausgang des Bausteins */}
      {malt ? (
        <div
          className="flex max-h-[420px] min-h-40 w-full flex-col items-center justify-center gap-2 rounded-lg bg-primary/5 px-2 text-center"
          style={{ aspectRatio: fw && fh ? `${fw} / ${fh}` : undefined }}
        >
          <Loader2 className="size-6 animate-spin text-primary" />
          <span className="text-q-caption-sm-regular text-q-text-secondary">
            {block.progress ?? malText}
          </span>
        </div>
      ) : gross ? (
        <div
          className={cn(
            "group/kibild relative flex justify-center overflow-hidden rounded-lg bg-black/30",
            markeVon(gross.url) && "border-2 border-emerald-400"
          )}
        >
          <a
            href={gross.url}
            target="_blank"
            rel="noreferrer"
            title={
              gross.prompt ? `Groß ansehen – ${gross.prompt}` : "Groß ansehen"
            }
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- the bridge's own files */}
            <img
              src={gross.url}
              alt={`${titel}: gewähltes Bild`}
              className="block max-h-[420px] w-auto max-w-full object-contain"
            />
          </a>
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
        <div className="flex h-40 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-3 text-center">
          <ImageIcon className="size-6 text-q-text-tertiary" />
          <span className="text-sm font-bold text-foreground/70">
            Noch kein Bild
          </span>
          <span className="text-q-caption-sm-regular text-q-text-tertiary">
            {leerText}
          </span>
        </div>
      )}

      {/* das Archiv: höchstens 12, Sterne bleiben */}
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => setArchivOffen((offen) => !offen)}
          aria-expanded={archivOffen}
          className="flex items-center gap-1.5 rounded-md px-1 py-0.5 text-left text-q-caption-sm-medium text-q-text-secondary hover:text-foreground"
        >
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform",
              !archivOffen && "-rotate-90"
            )}
          />
          <span className="font-semibold">Archiv</span>
          <span className="text-q-text-tertiary">
            {archiv.length} von {KI_BILD_ARCHIV_MAX}
          </span>
          <span className="flex-1" />
          {archivOffen && archiv.length ? (
            <span className="text-[10px] text-q-text-tertiary">
              anklicken = groß
            </span>
          ) : null}
        </button>
        {archivOffen ? (
          <>
            <div className="grid grid-cols-4 gap-1.5">
              {/* while a new one is painted the big place shows the progress – the picture in use
                  waits first in the archive, it is never out of sight */}
              {(malt && gross ? [gross, ...archiv] : archiv).map((eintrag) => (
                <div
                  key={eintrag.url}
                  className={cn(
                    "group/kibild relative aspect-square overflow-hidden rounded-lg bg-black/30",
                    // Hendrik 26.11.2026: Gegenstände mit Stern grün umrandet – im Shot-Text als @1 … @4
                    markeVon(eintrag.url)
                      ? "border-2 border-emerald-400"
                      : "border border-white/10"
                  )}
                >
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onPatch({ kiGross: eintrag.url })}
                    title={
                      eintrag.prompt
                        ? `Groß zeigen – ${eintrag.prompt}`
                        : "Groß zeigen"
                    }
                    aria-label="Dieses Bild groß zeigen"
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
                    onLoeschen={() =>
                      onPatch(kiBildLoeschen(block, eintrag.url))
                    }
                  />
                </div>
              ))}
              {Array.from({ length: leer }, (_, i) => (
                <div
                  key={`leer-${i}`}
                  aria-hidden
                  className="aspect-square rounded-lg border border-dashed border-white/[0.07]"
                />
              ))}
            </div>
            {archiv.length > KI_BILD_ARCHIV_MAX ? (
              <span className="text-q-caption-sm-regular text-amber-300/80">
                Mehr als {KI_BILD_ARCHIV_MAX} Bilder mit Stern – ohne Stern
                fällt keins mehr heraus.
              </span>
            ) : null}
          </>
        ) : null}
      </div>

    </div>
  )
}

/**
 * Baustein „KI-Bild mit Archiv“ (AI Studio, Hendrik 21.11.2026): oben die Art, darunter das große,
 * gewählte Bild, darunter das ausklappbare Archiv (3 × 4), dann Referenzbilder, Prompt, Modell und
 * „Bild erzeugen“. Die Logik des Archivs steht in lib/studio/ki-bild.ts.
 */
export function KiBildBlock({
  block,
  disabled,
  onPatch,
  onErzeugen,
  referenzen,
  eigeneBilder,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
  /** malt ein neues Bild (nur dieser Schritt, über die Warteschlange der Brücke) */
  onErzeugen: () => void
  /** die Ablage der Referenzbilder (die des Studios) – nur bei Modellen, die welche nehmen */
  referenzen: ReactNode
  /** „Eigene Bilder“ (Hendrik 26.11.2026): die Ablage wie bei Person und Andere Kleidung – anklicken
      oder hineinziehen; an ihrer Stelle steht dann kein Archiv, kein Prompt und kein Modell */
  eigeneBilder: ReactNode
}) {
  const art = kiBildArt(block)
  const arten = KI_BILD_ARTEN[art]
  const modelle = kiBildModelle()
  const modell = kiBildModell(block)
  const modellName = kiBildModellName(modell)
  const vorlagenMax = kiBildVorlagenMax(modell)
  const gross = kiBildGross(block)
  const malt = block.status === "running"
  const prompt = block.prompt?.trim() ?? ""
  const format = kiBildFormat(block, modell)
  const eigene = kiBildEigene(block)

  const artWahl = (
      /* die Art: Titel, Beispiel und Zusatz richten sich danach */
      <div
        role="radiogroup"
        aria-label={eigene ? "Was zeigen die Bilder?" : "Was soll entstehen?"}
        className="grid grid-cols-4 rounded-lg border border-white/10 bg-black/30 p-0.5"
      >
        {ARTEN.map((a) => (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={art === a}
            disabled={disabled}
            onClick={() => onPatch({ kiArt: a, kiFormat: undefined })}
            className={cn(
              "rounded-md px-1 py-1.5 text-[11px] leading-none font-semibold transition-colors disabled:opacity-50",
              art === a
                ? "bg-primary text-black"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {KI_BILD_ARTEN[a].name}
          </button>
        ))}
      </div>
  )

  if (eigene)
    return (
      <div className="flex flex-col gap-2">
        {artWahl}
        {eigeneBilder}
        <span className="text-q-caption-sm-regular text-q-text-tertiary">
          {art === "gegenstand"
            ? "Weitergegeben werden alle Bilder der Reihe nach – im Shot-Text als @1, @2 …"
            : "Weitergegeben werden alle Bilder der Reihe nach."}
        </span>
      </div>
    )

  return (
    <div className="flex flex-col gap-2">
      {artWahl}

      <KiBildArchivAnsicht
        block={block}
        disabled={disabled}
        titel={arten.titel}
        malt={malt}
        malText={`${modellName} malt das Bild …`}
        leerText="Unten beschreiben und „Bild erzeugen“ klicken."
        onPatch={onPatch}
      />

      {vorlagenMax > 0 ? (
        <div className="flex flex-col gap-1">
          <span
            className="text-q-caption-sm-regular text-q-text-secondary"
            title={`Bilder, an denen sich ${modellName} orientiert – z. B. ein Gesicht, ein Stoff oder eine Form. Leer lassen geht auch.`}
          >
            Referenzbilder (optional, bis {vorlagenMax})
          </span>
          {referenzen}
        </div>
      ) : block.referenzen?.length ? (
        <span className="text-q-caption-sm-regular text-q-text-tertiary">
          {modellName} nimmt keine Referenzbilder – sie bleiben gespeichert und
          gehen mit FLUX 3 Klein wieder mit.
        </span>
      ) : null}

      <PromptFeld
        value={block.prompt}
        onChange={(text) => onPatch({ prompt: text ?? "" })}
        hilfe={arten.hilfe}
        label={arten.label}
        placeholder={arten.beispiel}
        standardLeer={false}
        disabled={disabled}
        unten={
          <span className="text-q-caption-sm-regular text-q-text-tertiary">
            Kommt automatisch dazu: „{arten.zusatz}“
          </span>
        }
      />

      {/* Runde 5c W2 (Hendrik 26.11.2026): as in the Lichtstudio – the models as a bar of pills, Format
          and Größe as rows, then the card with every other setting of the model (nothing left out) */}
      <div
        role="radiogroup"
        aria-label="Bildmodell"
        className="flex flex-wrap gap-0.5 rounded-lg border border-white/15 bg-white/[0.06] p-0.5"
      >
        {modelle.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={modell?.id === m.id}
            disabled={disabled}
            onClick={() => onPatch({ kiModell: m.id })}
            title={m.info?.strengths}
            className={cn(
              "h-6 min-w-0 flex-auto truncate rounded-md px-2 text-[12px] font-bold whitespace-nowrap transition-colors duration-300 disabled:opacity-50",
              modell?.id === m.id
                ? "bg-primary text-black shadow"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {kiBildModellName(m)}
          </button>
        ))}
      </div>
      {kiBildFormate(modell).length ? (
        <LeistenWahl
          label="Format"
          werte={kiBildFormate(modell).map((f) => ({ wert: f, text: f }))}
          wert={format}
          disabled={disabled}
          onWahl={(kiFormat) => onPatch({ kiFormat })}
        />
      ) : null}
      {kiBildGroessen(modell).length ? (
        <LeistenWahl
          label="Auflösung"
          werte={kiBildGroessen(modell).map((g) => ({ wert: g, text: g }))}
          wert={kiBildGroesse(block, modell)}
          disabled={disabled}
          onWahl={(kiGroesse) => onPatch({ kiGroesse })}
        />
      ) : null}
      {modell ? (
        <ModellEinstellungen
          titel={modellName}
          model={modell}
          ausser={["aspectRatio", "resolution"]}
          werte={kiWerteVon(block, modell.id)}
          hinweis="Format und Auflösung stehen oben."
          disabled={disabled}
          onChange={(key, wert) =>
            onPatch(kiWertPatch(block, modell.id, key, wert))
          }
          onZuruecksetzen={() => {
            const alle = { ...block.kiWerte }
            delete alle[modell.id]
            onPatch({ kiWerte: Object.keys(alle).length ? alle : undefined })
          }}
        />
      ) : null}

      <button
        type="button"
        disabled={disabled || malt || !prompt || !modell}
        onClick={onErzeugen}
        title={`${modellName} malt ein neues Bild – lokal über die Warteschlange der Brücke. Das jetzige rutscht ins Archiv.`}
        className="flex h-8 items-center justify-center gap-1.5 rounded-lg bg-primary text-sm font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
      >
        {gross ? (
          <RefreshCw className="size-3.5" />
        ) : (
          <Sparkles className="size-3.5" />
        )}
        {gross ? "Neues Bild erzeugen" : "Bild erzeugen"}
      </button>
    </div>
  )
}
