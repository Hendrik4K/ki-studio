"use client"

/* eslint-disable @next/next/no-img-element -- local results bypass the image proxy */

import { ImageIcon, Loader2 } from "lucide-react"

import {
  FLUX2_FOTO_PROMPT,
  istFluxKi,
  LICHT_KIS,
  LICHT_QUALITAETEN,
} from "@/lib/studio/fashion-flow"
import type { FlowBlock, LichtKi } from "@/lib/studio/fashion-flow"
import {
  gueltigeWerte,
  kiWertPatch,
  kiWerteVon,
  modellFelder,
} from "@/lib/studio/modell-werte"
import {
  kreaVon,
  lichtWahlVon,
  realismusVon,
  reiheEigenerPrompt,
  reihePromptStandard,
  reiheVon,
  seitenVon,
  wahlVon,
} from "@/lib/studio/studio-reihen"
import type { ReiheTeil } from "@/lib/studio/studio-reihen"
import { cn } from "@/lib/utils"
import { ModellEinstellungen } from "@/components/studio/modell-einstellungen"
import { PromptFeld } from "@/components/studio/prompt-feld"

import {
  KiEinstellungen,
  kiModell,
  lichtNaehe,
  lichtVerfahren,
  naeheOfRealismus,
  PLATZHALTER,
  RealismusLeiste,
  Schieber,
  Schild,
} from "./licht-stufen-block"

/** The catalog model behind the Vergleich's AI (Hendrik 22.11.2026, Runde 3: model choice, all
    settings and the prompt as in the Licht-Studio) – Krea 2 Turbo runs at its own standard steps. */
export function reiheModell(block: FlowBlock) {
  const { lichtKi, lichtQualitaet } = lichtWahlVon(block)
  return kiModell(lichtKi, lichtQualitaet)
}

/** The Vergleich's AI settings changed by hand – only those its model has. */
export function reiheKiWerte(block: FlowBlock) {
  const { ki, model, felder, ausser } = reiheModell(block)
  return gueltigeWerte(
    modellFelder(model, felder, ausser),
    kiWerteVon(block, ki)
  )
}

/** How FLUX Klein paints the Vergleich's photos: how close it starts to the render and – in a series
    with kiVerfahren (Kamerapositionen, Runde 6) – the Licht-Studio's way s1/s2/s3 for the realism
    (licht-stufen-block.tsx lichtVerfahren/lichtNaehe). Every other series keeps only its Nähe. */
export function reiheFluxWeg(block: FlowBlock): {
  naehe: ReturnType<typeof lichtNaehe>
  verfahren?: "s1" | "s2" | "s3"
} {
  const realismus = realismusVon(block)
  if (reiheVon(block).kiVerfahren) {
    const verfahren = lichtVerfahren(realismus)
    if (verfahren !== "bisher")
      return { naehe: lichtNaehe(realismus), verfahren }
  }
  return { naehe: naeheOfRealismus(realismus) ?? "nah" }
}

/** Which AI made the Vergleich's photos, and how – photos made otherwise are not carried on (reiheRun
    in fashion-workshop.tsx keeps it as result.kiKey). Without an own prompt or own settings it is
    exactly the key of before, so saved results stay valid: a series in the Licht-Studio's way
    [ki, steps, Nähe or strength], one of the classic way (Krea 2) none at all. */
export function reiheKiKey(block: FlowBlock): string | undefined {
  const reihe = reiheVon(block)
  const { lichtKi: ki, lichtQualitaet } = lichtWahlVon(block)
  const flux = reiheFluxWeg(block)
  const weg = istFluxKi(ki)
    ? flux.verfahren
      ? [flux.naehe, flux.verfahren]
      : flux.naehe
    : kreaVon(block)
  // FLUX.2 Klein's photo words (Runde 6) count like own ones: photos made with the old standard want „Neu rendern“
  const standard = reihePromptStandard(reihe, ki)
  const prompt =
    reiheEigenerPrompt(block)?.trim() ||
    (standard === FLUX2_FOTO_PROMPT ? standard : undefined)
  const werte = reiheKiWerte(block)
  const eigen =
    prompt || Object.keys(werte).length
      ? [
          {
            ...(prompt ? { prompt } : {}),
            ...(Object.keys(werte).length ? { werte } : {}),
          },
        ]
      : []
  if (reihe.kiWie === "licht")
    return JSON.stringify([
      ki,
      LICHT_QUALITAETEN[lichtQualitaet].schritte,
      weg,
      ...eigen,
    ])
  if (ki === "krea" && !eigen.length) return undefined
  return JSON.stringify([ki, weg, ...eigen])
}

/** „Neu rendern“ in the Vergleich (Hendrik 26.11.2026, Runde 5 Punkt 20): the AI settings (model,
    Realismus, settings, prompt) are no longer those the photos were made with – Blender's pictures
    stay (reiheRun uses them again while their key fits). */
export function reiheNeuNoetig(block: FlowBlock): boolean {
  const r = block.result
  if (block.status === "running" || !r?.bilder?.length || !r.modellKey)
    return false
  const krea = kreaVon(block)
  if ((r.krea ?? 0) !== krea) return true
  return krea > 0 && r.kiKey !== reiheKiKey(block)
}

/** The AI that made the block's photos (from result.kiKey); while it works or before the first run
    the one chosen. A classic series' result without a key: Krea 2. */
export function reiheKiVon(block: FlowBlock, working?: boolean): LichtKi {
  if (working || !block.result) return lichtWahlVon(block).lichtKi
  try {
    const ki = (JSON.parse(block.result.kiKey ?? "") as unknown[])[0]
    if (ki === "flux" || ki === "flux2" || ki === "krea") return ki
  } catch {
    // an old result
  }
  return reiheVon(block).kiWie === "licht" && block.result.kiKey
    ? "flux"
    : "krea"
}

/**
 * Baustein „Vergleich“ (the professor's teaching studios, see lib/studio/studio-reihen.ts): the
 * series' choices as pills, what it teaches, "Realismus der Figur" – on the left the Blender pictures
 * stay as they are, further right the AI chosen in the header makes a photo of each –, all settings
 * of that AI and the prompt (Hendrik 22.11.2026, Runde 3: as in the Licht-Studio).
 */
export function ReiheEditor({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const reihe = reiheVon(block)
  const wahl = wahlVon(block)
  const realismus = realismusVon(block)
  const krea = kreaVon(block)
  // the AI and quality shown: what was chosen, else the series' kiVorgabe
  const lichtWahl = lichtWahlVon(block)
  const wieLicht = reihe.kiWie === "licht"
  const mitKi = krea > 0
  const rm = reiheModell(block)
  return (
    <div className="flex flex-col gap-2">
      <p
        className="text-q-caption-sm-regular leading-snug text-q-text-secondary"
        title={reihe.hinweis}
      >
        {reihe.hinweis}
      </p>
      {(reihe.wahl ?? []).map((w) => (
        <div key={w.id} className="flex flex-col gap-1">
          <span className="text-[13px] font-semibold text-zinc-200">
            {w.label}
          </span>
          <div
            role="radiogroup"
            aria-label={w.label}
            className="flex flex-wrap gap-1 rounded-lg border border-white/10 bg-black/20 p-0.5"
          >
            {w.werte.map((v) => (
              <button
                key={v.wert}
                type="button"
                role="radio"
                aria-checked={wahl[w.id] === v.wert}
                disabled={disabled}
                title={v.hinweis}
                onClick={() =>
                  onPatch({ reiheWahl: { ...block.reiheWahl, [w.id]: v.wert } })
                }
                className={cn(
                  "flex-1 rounded-md px-2 py-1 text-[12.5px] whitespace-nowrap transition-colors disabled:opacity-50",
                  wahl[w.id] === v.wert
                    ? "bg-primary/20 font-bold text-foreground"
                    : "font-medium text-zinc-300 hover:text-foreground"
                )}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <RealismusRegler
        realismus={realismus}
        krea={krea}
        ki={lichtWahl.lichtKi}
        kiMax={reihe.kiMax}
        fluxWeg={reiheFluxWeg(block)}
        disabled={disabled}
        onChange={(realismus) => onPatch({ realismus })}
      />
      {/* Tiefenschärfe and Kameraposition: Qualität, Format and Auflösung as in the Lichtstufen */}
      {wieLicht ? (
        <KiEinstellungen
          block={{ ...block, ...lichtWahl }}
          disabled={disabled}
          onPatch={onPatch}
        />
      ) : null}
      {/* everything the chosen AI can, under each other (Hendrik 22.11.2026, Runde 3) */}
      <div className={cn("transition-opacity", !mitKi && "opacity-50")}>
        <ModellEinstellungen
          titel={rm.titel}
          model={rm.model}
          felder={rm.felder}
          ausser={rm.ausser}
          standard={rm.standard}
          werte={kiWerteVon(block, rm.ki)}
          hinweis={
            !mitKi
              ? "Gilt erst mit „Realismus der Figur“ – ganz links bleibt das Blender-Bild."
              : wieLicht
                ? `Format, Auflösung und Realismus stehen oben${istFluxKi(rm.ki) ? "; das Licht kommt aus Blender" : ""}.`
                : `Format und Auflösung gibt die Reihe vor, der Realismus steht oben${istFluxKi(rm.ki) ? "; das Licht kommt aus Blender" : ""}.`
          }
          disabled={disabled}
          onChange={(key, wert) => onPatch(kiWertPatch(block, rm.ki, key, wert))}
          onZuruecksetzen={() => {
            const alle = { ...block.kiWerte }
            delete alle[rm.ki]
            onPatch({
              kiWerte: Object.keys(alle).length ? alle : undefined,
            })
          }}
        />
      </div>
      <PromptFeld
        value={reiheEigenerPrompt(block)}
        onChange={(prompt) => onPatch({ prompt })}
        hilfe="vergleich"
        standard={reihePromptStandard(reihe, lichtWahlVon(block).lichtKi)}
        placeholder="z. B. „Fotorealistisches Foto, genau wie die Vorlage, echte Haut mit Poren, hellgraue Studiowand“ – leer gilt der Standard"
        disabled={disabled}
        hinweisImInfo
        unten={
          <span className="text-[11px] leading-tight text-q-text-tertiary">
            Danach hängt jedes Bild seine eigene Variante an (Brennweite, Blende,
            Kameraposition …). Gilt nur mit „Realismus der Figur“.
          </span>
        }
      />
    </div>
  )
}

/** "Realismus der Figur" in the Licht-Studio's look: above the slider what the AI chosen in the
    header does now (Krea 2's strength or FLUX Klein's Nähe), under it the bar of the Licht-Studio
    (RealismusLeiste: „wie in Blender“, „fotorealistisch“, „neuer Mensch“). */
function RealismusRegler({
  realismus,
  krea,
  ki,
  kiMax,
  fluxWeg,
  disabled,
  onChange,
}: {
  realismus: number
  krea: number
  ki: LichtKi
  /** Krea 2 goes at most this far in this series */
  kiMax?: number
  /** FLUX Klein's Nähe and (Kamerapositionen) the Licht-Studio's way – reiheFluxWeg */
  fluxWeg?: ReturnType<typeof reiheFluxWeg>
  disabled: boolean
  onChange: (realismus: number) => void
}) {
  const naehe = fluxWeg?.naehe ?? naeheOfRealismus(realismus)
  const verfahren = fluxWeg?.verfahren
    ? ` · Verfahren ${fluxWeg.verfahren}`
    : ""
  const name = LICHT_KIS[ki].name
  // Krea 2 stops at the series' kiMax (kreaVon): the slider only goes as far as that strength – a
  // value stored further right gives the same pictures and is shown at the limit
  const bis =
    !istFluxKi(ki) && kiMax !== undefined
      ? Math.min(1, Math.max(0.05, Math.ceil(((kiMax - 0.15) / 0.35) * 100) / 100))
      : undefined
  return (
    <div
      className="flex flex-col"
      title={`Ganz links bleibt die Figur genau wie in Blender. Zur Mitte („fotorealistisch“) macht ${name} (oben im Kopf gewählt) aus jedem Bild ein Foto – echte Haut, Haare und Stoff –, alle mit demselben Zufallswert, damit sich nur die Variante unterscheidet.${istFluxKi(ki) ? ` Danach kommt das Licht aus Blender zurück aufs Foto. Rechts („neuer Mensch“) wird freier gemalt und weicht mehr von der Figur ab.${naehe ? ` Jetzt: Nähe „${naehe}“.` : ""}` : ` Krea 2 geht dabei höchstens bis ${kiMax ?? "zur Obergrenze der Reihe"} – der Regler endet dort.`}`}
    >
      <span className="mx-auto text-[13px] font-bold text-primary">
        {!krea
          ? "nur Blender"
          : istFluxKi(ki)
            ? `${name} · Nähe „${naehe ?? "nah"}“${verfahren}`
            : `${name} · ${krea}`}
      </span>
      {/* three areas, „fotorealistisch“ in the middle (Hendrik 22.11.2026, Runde 4, Punkt 13) */}
      <RealismusLeiste
        realismus={realismus}
        bis={bis}
        bisText={
          bis === undefined
            ? undefined
            : `Krea 2 geht in dieser Reihe höchstens bis ${kiMax} – weiter rechts ändert sich nichts`
        }
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  )
}

function Picture({
  url,
  alt,
  title,
  aspect,
  schild,
  blender,
  working,
  anker,
}: {
  url?: string
  alt: string
  title: string
  aspect: string
  /** how it was made – floats up into the picture on hover */
  schild: string
  /** Blender's picture: orange behind it (as in the Licht-Studio) */
  blender?: boolean
  working?: boolean
  /** an input sits beside this picture's row (data-port-anker, see lib/studio/port-lagen.ts) */
  anker?: string
}) {
  return (
    <div
      data-port-anker={anker}
      className={cn(
        "group/bild relative rounded-md p-0.5",
        blender ? "bg-orange-500/85" : "bg-transparent"
      )}
      style={{ aspectRatio: aspect }}
    >
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" title={title}>
          <img
            src={url}
            alt={alt}
            className="block size-full rounded-[5px] bg-black/30 object-cover"
          />
        </a>
      ) : (
        // still empty (never run, or the result is outdated): a grey stock picture where the render
        // will go, so the block shows what will come (Hendrik 21.11.2026)
        // – bigger, on a darker ground (Runde 4, Punkt 12, as in the Licht-Studio)
        <div
          className={cn(
            PLATZHALTER,
            "aspect-auto size-full rounded-[5px]"
          )}
        >
          {working ? (
            <Loader2 className="size-7 animate-spin text-primary/70" />
          ) : (
            <ImageIcon
              aria-hidden
              className="h-auto w-1/3 max-w-14 text-white/20"
              strokeWidth={1.5}
            />
          )}
        </div>
      )}
      <Schild>{schild}</Schild>
    </div>
  )
}

/** The place of the Blender-Modell's line by a series' names: „modell“ at the first (the block's
    input), „modell-<series>“ at the others – the Brennweiten-Studio draws a line to each series that
    is on (modellLinien in lib/studio/kamera-kette.ts). */
function modellAnker(t: number, teil: ReiheTeil): string {
  return t === 0 ? "modell" : `modell-${teil.teil}`
}

/** Where a series' pictures start in the block's result – undefined when the result was made with
    other series (then its places wait). */
function startVon(
  block: FlowBlock,
  teile: ReiheTeil[],
  teil: ReiheTeil
): number | undefined {
  const aufbau = block.result?.reiheAufbau
  if (!aufbau)
    return teile.length === 1 && teil.teil === "reihe" ? 0 : undefined
  let start = 0
  for (const a of aufbau) {
    if (a.teil === teil.teil)
      return a.anzahl === teil.varianten.length ? start : undefined
    start += a.anzahl
  }
  return undefined
}

/**
 * The series side by side: each variant headed by its name, the Blender picture on top (orange
 * behind it, like Blender's colour) and – with "Realismus der Figur" – the same variant from Krea 2
 * right below it, so before and after stand under each other. The Brennweiten-Studio shows its two
 * series one under the other, each under its name; one switched off stays grey. Empty places wait
 * (a spinner while it works).
 *
 * `einPort`: the inputs sit beside the pictures instead of in rows of their own (Hendrik 19.11.2026 –
 * the block gets flatter). „Modell“ by the names of the first row, each series' input in the middle
 * of its Blender row (the upper picture); the input of the only series
 * is `einPort`. The names of the series move to the inputs (written upwards beside them, drawn by
 * the block) – here only a strip on the left stays free for them.
 */
export function ReiheGrid({
  block,
  teile,
  working,
  einPort,
}: {
  block: FlowBlock
  teile: ReiheTeil[]
  working?: boolean
  einPort?: string
}) {
  const seitlich = einPort !== undefined
  const reihe = reiheVon(block)
  const wieLicht = reihe.kiWie === "licht"
  // with the Licht-Studio's settings the block's own format (or own size) counts
  const aspect = !wieLicht
    ? seitenVon(reihe)
    : block.lichtGroesse
      ? `${block.lichtGroesse[0]} / ${block.lichtGroesse[1]}`
      : block.lichtVerhaeltnis
        ? `${block.lichtVerhaeltnis[0]} / ${block.lichtVerhaeltnis[1]}`
        : (block.lichtFormat ?? reihe.format ?? "4:5").replace(":", " / ")
  // before the first run: the rows the next run will fill (Blender, and KI when it is on)
  const krea =
    working || !block.result ? kreaVon(block) : (block.result.krea ?? 0)
  const renders = block.result?.modell?.bilder.map((b) => b.url) ?? []
  const bilder = block.result?.bilder ?? []
  // with AI: Blender over the photo, each pair side by side, or one picture with a slider (the
  // Vergleich buttons in the port row, as in the Licht-Studio)
  const vergleich = krea ? (block.vergleich ?? "uebereinander") : undefined
  // the AI that made the photos – since Runde 3 every series can have FLUX Klein (Hendrik 22.11.2026)
  const ki = reiheKiVon(block, working)
  const kiName = istFluxKi(ki)
    ? `${LICHT_KIS[ki].name} + Licht aus Blender`
    : `${LICHT_KIS.krea.name} · ${krea}`
  // Blender's row as a band of its own (Hendrik 22.11.2026, „Variante 3“): the Blender pictures in
  // an orange-tinted capsule – so the row reads as what Blender rendered (the orange frame of every
  // Blender element). Only where Blender has a row of its own: the pairs side by side and the slider
  // keep the layout of before. The tab with the Blender symbol that hung out on the left is gone
  // again (Runde 3: „sah ohne besser aus“) – „Modell“ sits by the names as before.
  const band = !krea || vergleich === "uebereinander"
  return (
    <div className={cn("flex flex-col gap-3", seitlich && "pl-3.5")}>
      {teile.map((teil, t) => {
        const start = startVon(block, teile, teil)
        const port = !seitlich
          ? undefined
          : teil.teil === "reihe"
            ? einPort || undefined
            : (teil.port ?? teil.teil)
        // the input in the middle of the series' upper picture (Blender), on its left (Hendrik 19.11.2026)
        const zeilenAnker = port
        const spalten =
          vergleich === "nebeneinander"
            ? Math.min(teil.varianten.length, 2)
            : Math.min(Math.max(teil.varianten.length, 1), 6)
        const raster = {
          gridTemplateColumns: `repeat(${spalten}, minmax(0, 1fr))`,
        }
        const bilderVon = (i: number) => {
          const n = start === undefined || teil.aus ? -1 : start + i
          return {
            render: n < 0 ? undefined : renders[n],
            foto: n < 0 ? undefined : bilder[n],
          }
        }
        const blenderBild = (v: ReiheTeil["varianten"][number], i: number, anker?: string) => {
          const { render, foto } = bilderVon(i)
          return (
            <Picture
              url={krea ? render : (foto ?? render)}
              alt={`${reihe.titel} ${i + 1} aus Blender: ${v.name}`}
              title={`${v.name} – Blender, ohne KI – groß ansehen`}
              aspect={aspect}
              schild="Blender"
              blender
              working={working && !teil.aus}
              anker={anker}
            />
          )
        }
        const kiBild = (v: ReiheTeil["varianten"][number], i: number, anker?: string) => (
          <Picture
            url={bilderVon(i).foto}
            alt={`${reihe.titel} ${i + 1} fotorealistisch: ${v.name}`}
            title={`${v.name} – mit ${kiName} – groß ansehen`}
            aspect={aspect}
            schild={kiName}
            working={working && !teil.aus}
            anker={anker}
          />
        )
        const ueberschrift = (v: ReiheTeil["varianten"][number], anker?: string) => (
          <span
            data-port-anker={anker}
            className="block truncate text-center text-[12px] leading-tight font-semibold text-foreground"
            title={v.name}
          >
            {v.kurz}
          </span>
        )
        // more than six variants wrap: each line of them is a band of its own
        const stuecke: number[] = []
        for (let k = 0; k < teil.varianten.length; k += spalten) stuecke.push(k)
        return (
          <section
            key={teil.teil}
            className={cn(
              "flex flex-col gap-1.5 transition-opacity",
              teil.aus && "opacity-35 grayscale",
              // Brennweiten-Studio: unchained, Objektiv's series folds out again (Hendrik 20.11.2026)
              teil.teil === "objektiv" &&
                "animate-in duration-700 fade-in slide-in-from-top-4"
            )}
          >
            {teil.titel && !seitlich ? (
              <header className="flex items-baseline gap-2">
                <span className="text-[12px] font-bold text-foreground">
                  {teil.titel}
                </span>
                <span className="truncate text-[11px] text-q-text-secondary">
                  {teil.aus
                    ? "ausgeschaltet – wird nicht gerendert"
                    : teil.untertitel}
                </span>
              </header>
            ) : null}
            {band ? (
              stuecke.map((k) => {
                const zeile = teil.varianten.slice(k, k + spalten)
                return (
                  <div key={k} className="flex flex-col gap-1.5">
                    {/* the names – the block's output stays up here, where it was */}
                    <div className="grid gap-x-1.5 px-[5px]" style={raster}>
                      {zeile.map((v, j) => (
                        <div key={`${v.kurz}-${k + j}`} className="min-w-0">
                          {ueberschrift(
                            v,
                            // the Blender-Modell's line into each series: „modell“ at
                            // the first, „modell-objektiv“ … at the others (Runde 4, Punkt 14)
                            seitlich && k === 0 && j === 0
                              ? modellAnker(t, teil)
                              : undefined
                          )}
                        </div>
                      ))}
                    </div>
                    {/* Blender's band: the series' input stays in its middle (Hendrik 19.11.2026) */}
                    <div
                      data-port-anker={k === 0 ? zeilenAnker : undefined}
                      className="relative rounded-xl border border-orange-500/70 bg-orange-500/[0.08] p-1 shadow-[0_0_16px_-4px_rgba(249,115,22,0.55)]"
                    >
                      <div className="grid gap-x-1.5" style={raster}>
                        {zeile.map((v, j) => (
                          <div key={`${v.kurz}-${k + j}`} className="min-w-0">
                            {blenderBild(v, k + j)}
                          </div>
                        ))}
                      </div>
                    </div>
                    {krea ? (
                      <div className="grid gap-x-1.5 px-[5px]" style={raster}>
                        {zeile.map((v, j) => (
                          <div key={`${v.kurz}-${k + j}`} className="min-w-0">
                            {kiBild(v, k + j)}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              })
            ) : (
              <div className="grid gap-x-1.5 gap-y-1.5" style={raster}>
                {teil.varianten.map((v, i) => {
                  const { render, foto } = bilderVon(i)
                  const anker = i === 0 ? zeilenAnker : undefined
                  return (
                    <figure
                      key={`${v.kurz}-${i}`}
                      className="flex min-w-0 flex-col gap-1"
                    >
                      <figcaption>
                        {ueberschrift(
                          v,
                          seitlich && i === 0 ? modellAnker(t, teil) : undefined
                        )}
                      </figcaption>
                      {vergleich === "schieber" && render && foto ? (
                        <div data-port-anker={anker}>
                          <Schieber
                            vorher={render}
                            nachher={foto}
                            alt={`${reihe.titel} ${i + 1}: ${v.name}`}
                            kiName={kiName}
                            aspect={aspect}
                          />
                        </div>
                      ) : vergleich === "schieber" ? (
                        kiBild(v, i, anker)
                      ) : (
                        <div className="grid grid-cols-2 gap-1">
                          {blenderBild(v, i, anker)}
                          {kiBild(v, i)}
                        </div>
                      )}
                    </figure>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
