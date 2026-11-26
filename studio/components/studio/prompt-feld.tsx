"use client"

import { useEffect, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react"
import { RefreshCw, RotateCcw, WandSparkles } from "lucide-react"

import { improvePrompt } from "@/generation/actions"
import { PROMPT_HILFE } from "@/lib/studio/prompt-hilfe"
import type { PromptHilfe, PromptHilfeKey } from "@/lib/studio/prompt-hilfe"
import { cn } from "@/lib/utils"

/** Gemma 4 in the bridge: a random prompt that fits the block (`thema`). `kennt`: the bridge knew
    the topic – an older bridge answers with its general idea, which is then not used. */
async function vorschlagHolen(
  hilfe: PromptHilfe,
  vorher: string[]
): Promise<{ text: string; kennt: boolean }> {
  const response = await fetch("/api/werkstatt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      aktion: "vorschlag",
      rolle: "frei",
      thema: hilfe.thema,
      liste: !!hilfe.liste,
      vorher,
    }),
  })
  const answer = (await response.json().catch(() => null)) as {
    text?: unknown
    thema?: unknown
    error?: unknown
  } | null
  if (!response.ok)
    throw new Error(
      typeof answer?.error === "string"
        ? answer.error
        : `Die Anfrage an die Brücke ist gescheitert (${response.status}).`
    )
  const text = typeof answer?.text === "string" ? answer.text.trim() : ""
  if (!text) throw new Error("Gemma 4 hat nichts vorgeschlagen.")
  return { text, kennt: answer?.thema === true }
}

function grundOf(caught: unknown): string {
  const said = caught instanceof Error ? caught.message : String(caught)
  if (/failed to fetch|fetch failed|networkerror|load failed/i.test(said))
    return "Keine Verbindung zum Studio – bitte noch einmal versuchen."
  return said
}

/** One of the block's own examples, not the one in the field now. */
function beispielAus(hilfe: PromptHilfe, jetzt: string): string {
  const andere = hilfe.beispiele.filter((b) => b !== jetzt)
  const aus = andere.length ? andere : hilfe.beispiele
  return aus[Math.floor(Math.random() * aus.length)] ?? ""
}

/**
 * Das Prompt-Feld der Werkstatt-Bausteine („Prompt für die KI“), für alle gleich (Hendrik 19.11.2026):
 * immer offen und mindestens `zeilen` hoch; leer steht ein grauer Vorschlag darin, der beim
 * Hineinklicken verschwindet. Rechts mittig ein Knopf: ohne Cursor im Feld der Kreis – ein zufälliger
 * Prompt, der zum Baustein passt –, beim Schreiben der Zauberstab – Gemma 4 verbessert einen zu
 * dünnen Text, ein passender bleibt stehen. Jede Änderung wird sofort gespeichert (`onChange`).
 * Oben rechts in Rot der Rückweg: zurück zum eigenen Text nach dem Kreis oder Zauberstab, sonst
 * „Zurück zu Standard“.
 *
 * `standard`: der Text, der ohne eigene Änderung gilt – er steht dann im Feld (Lichtstufen).
 * Ohne `standard` ist das leere Feld der Standard (der Baustein nimmt seinen eigenen Text).
 */
export function PromptFeld({
  value,
  onChange,
  hilfe: key,
  label = "Prompt für die KI",
  placeholder,
  standard,
  disabled = false,
  standardLeer = true,
  zeilen = 4,
  hinweisImInfo = false,
  kopfEnde,
  unten,
  zeigerHalten = false,
}: {
  value: string | undefined
  onChange: (value: string | undefined) => void
  hilfe: PromptHilfeKey
  label?: string
  placeholder: string
  standard?: string
  /** without `standard`: the empty field is the block's standard ("Zurück zu Standard" empties it);
      false where the block needs the words (a described picture) – then only the way back after the
      loop or the wand */
  standardLeer?: boolean
  disabled?: boolean
  /** at least this many lines high */
  zeilen?: number
  /** the block's (i) says "Prompt-Hilfe noch nicht geprüft" – else the field says it itself */
  hinweisImInfo?: boolean
  /** something more at the right of the head row (the X of a shot) */
  kopfEnde?: ReactNode
  /** a grey note under the field */
  unten?: ReactNode
  /** the field keeps the pointer: a press in it does not move the block (canvas) */
  zeigerHalten?: boolean
}) {
  const hilfe: PromptHilfe = PROMPT_HILFE[key]
  const gezeigt = value ?? standard ?? ""
  const leer = !gezeigt.trim()
  const [fokus, setFokus] = useState(false)
  const [denkt, setDenkt] = useState(false)
  const [verbessert, setVerbessert] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const [notiz, setNotiz] = useState<string | null>(null)
  // the way back after the loop or the wand, while the field still shows what they wrote
  const [vorher, setVorher] = useState<{
    original: string | undefined
    text: string
  } | null>(null)
  // the empty field (or the shown standard) is what the block takes without own words
  const istStandard = standard !== undefined ? value === undefined : !value
  const nachKi = !!vorher && vorher.text === gezeigt
  const eigenerText =
    !!vorher &&
    (standard !== undefined ? vorher.original !== undefined : !!vorher.original)
  const rueckweg: { text: string; ziel: string | undefined } | null =
    nachKi && eigenerText
      ? { text: "Zurück zu deinem Text", ziel: vorher?.original }
      : nachKi && !standardLeer
        ? { text: "Vorschlag zurücknehmen", ziel: vorher?.original }
        : !istStandard && (standard !== undefined || standardLeer)
          ? { text: "Zurück zu Standard", ziel: undefined }
          : null
  const neueste = useRef(gezeigt)
  useEffect(() => {
    neueste.current = gezeigt
  }, [gezeigt])
  const frueher = useRef<string[]>([])
  const feld = useRef<HTMLTextAreaElement>(null)
  const zauberstab = useRef<HTMLButtonElement>(null)

  const setzen = (text: string) => {
    setVorher({ original: value, text })
    onChange(text)
  }

  const vorschlagen = async () => {
    if (denkt || disabled) return
    const gefragt = gezeigt
    setDenkt(true)
    setFehler(null)
    setNotiz(null)
    let text = ""
    try {
      const antwort = await vorschlagHolen(hilfe, frueher.current)
      if (antwort.kennt) text = antwort.text
      else {
        text = beispielAus(hilfe, gefragt)
        setNotiz(
          "Vorschlag aus der Beispielliste – Gemma 4 kennt diesen Baustein erst nach dem Neustart der Brücke."
        )
      }
    } catch (caught) {
      text = beispielAus(hilfe, gefragt)
      setNotiz(
        `Vorschlag aus der Beispielliste – Gemma 4 gerade nicht erreichbar (${grundOf(caught)}).`
      )
    } finally {
      setDenkt(false)
    }
    // typed on meanwhile: the own words win
    if (!text || neueste.current !== gefragt) return
    frueher.current = [...frueher.current, text].slice(-5)
    setzen(text)
  }

  const verbessern = async () => {
    const gefragt = gezeigt
    if (!gefragt.trim() || verbessert || disabled) return
    setVerbessert(true)
    setFehler(null)
    setNotiz(null)
    try {
      const antwort = await improvePrompt(
        gefragt,
        hilfe.art === "video" ? "video" : "image",
        { zweck: hilfe.zweck, liste: !!hilfe.liste }
      )
      if ("error" in antwort) setFehler(antwort.error)
      else if (neueste.current !== gefragt) return
      else if (antwort.unveraendert || antwort.text.trim() === gefragt.trim())
        setNotiz("Passt schon – Gemma 4 hat nichts geändert.")
      else setzen(antwort.text)
    } catch (caught) {
      setFehler(grundOf(caught))
    } finally {
      setVerbessert(false)
    }
  }

  // one button at one place: the loop while the field rests, the wand while one writes in it
  const zeigtStab = (fokus && !denkt) || verbessert
  const halten = zeigerHalten
    ? {
        onPointerDown: (event: ReactPointerEvent) => event.stopPropagation(),
      }
    : {}

  return (
    <div className="flex flex-col gap-1">
      <div className="flex min-h-5 items-center gap-2">
        {/* Runde 6 (Hendrik 26.11.2026): the prompt stands out – bigger, bolder heading */}
        <span className="flex-1 text-[13.5px] leading-tight font-bold text-zinc-100">
          {label}
        </span>
        {rueckweg ? (
          <button
            type="button"
            disabled={disabled}
            {...halten}
            onClick={() => {
              onChange(rueckweg.ziel)
              setVorher(null)
              setNotiz(null)
            }}
            title={
              rueckweg.ziel === undefined
                ? "Den Prompt auf den Standard zurücksetzen"
                : "Den Text von vor dem Vorschlag oder der Verbesserung zurückholen"
            }
            className="flex items-center gap-1 rounded px-1 text-[11px] font-semibold text-red-400 hover:bg-red-400/10 hover:text-red-300 disabled:opacity-40"
          >
            <RotateCcw className="size-3" />
            {rueckweg.text}
          </button>
        ) : null}
        {kopfEnde}
      </div>
      <div className="relative" {...halten}>
        <textarea
          ref={feld}
          value={gezeigt}
          disabled={disabled}
          onChange={(event) => {
            setNotiz(null)
            onChange(event.target.value)
          }}
          onFocus={() => setFokus(true)}
          onBlur={(event) => {
            // a click on the wand keeps the field "in writing"
            if (event.relatedTarget !== zauberstab.current) setFokus(false)
          }}
          // Escape ends the input: the field lets go of the cursor
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.blur()
          }}
          rows={zeilen}
          aria-label={label}
          placeholder={placeholder}
          style={{ minHeight: `calc(${zeilen}lh + 0.75rem)` }}
          className="block [field-sizing:content] w-full resize-none overflow-hidden rounded-lg border border-white/10 bg-black/20 py-2 pr-9 pl-2.5 text-[14.5px] leading-snug text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60 focus:placeholder:text-transparent"
        />
        <button
          type="button"
          tabIndex={zeigtStab ? -1 : 0}
          disabled={disabled || denkt || zeigtStab}
          onClick={() => void vorschlagen()}
          title={
            denkt
              ? "Gemma 4 denkt sich einen Prompt aus …"
              : "Zufälligen Prompt vorschlagen, der zu diesem Baustein passt"
          }
          aria-label="Zufälligen Prompt vorschlagen"
          className={cn(
            "absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-q-text-tertiary transition-[opacity,color] duration-300 hover:bg-white/5 hover:text-foreground disabled:hover:bg-transparent",
            zeigtStab ? "pointer-events-none opacity-0" : "opacity-100",
            denkt && "text-primary"
          )}
        >
          <RefreshCw
            className={cn("size-3.5", denkt && "animate-spin")}
            style={denkt ? { animationDuration: "0.9s" } : undefined}
          />
        </button>
        <button
          ref={zauberstab}
          type="button"
          tabIndex={zeigtStab ? 0 : -1}
          disabled={disabled || leer || verbessert || !zeigtStab}
          // keeps the cursor in the field: the click must not end the input first
          onMouseDown={(event) => event.preventDefault()}
          onBlur={(event) => {
            if (event.relatedTarget !== feld.current) setFokus(false)
          }}
          onClick={() => void verbessern()}
          title={
            verbessert
              ? "Gemma 4 verbessert den Prompt …"
              : leer
                ? "Erst etwas schreiben – dann verbessert der Zauberstab es"
                : "Prompt verbessern – Gemma 4 ergänzt einen zu kurzen Text passend zum Baustein, ein guter bleibt (lokal)"
          }
          aria-label="Prompt verbessern"
          className={cn(
            "absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-primary transition-[opacity,color,filter] duration-300 hover:bg-white/5 hover:drop-shadow-[0_0_6px_color-mix(in_oklab,var(--primary)_60%,transparent)] disabled:text-q-text-tertiary",
            zeigtStab ? "opacity-100" : "pointer-events-none opacity-0",
            verbessert && "animate-pulse disabled:text-primary"
          )}
        >
          <WandSparkles className="size-3.5" />
        </button>
      </div>
      {fehler ? (
        <span
          role="alert"
          className="text-q-caption-sm-regular text-q-state-error-fg"
        >
          {fehler}
        </span>
      ) : null}
      {notiz ? (
        <span className="text-[10px] leading-tight text-q-text-tertiary">
          {notiz}
        </span>
      ) : null}
      {unten}
      {!hinweisImInfo && !hilfe.geprueft ? (
        <span className="text-[10px] leading-tight font-semibold text-red-400">
          Prompt-Hilfe noch nicht geprüft
        </span>
      ) : null}
    </div>
  )
}
