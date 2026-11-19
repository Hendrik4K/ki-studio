"use client"

import { useCallback, useEffect, useState } from "react"
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Languages,
  Loader2,
  RefreshCw,
} from "lucide-react"

import {
  changeTranslationModel,
  loadTranslation,
  openModelsFolder,
} from "@/generation/actions"
import { MODELS } from "@/generation/catalog"
import {
  hasPromptLanguage,
  speaksOnlyEnglish,
  translatesPrompt,
  usePromptLanguage,
  type PromptLanguage,
} from "@/generation/stores/prompt-language"
import { cn } from "@/lib/utils"

import { BritishFlag, GermanFlag, NoFlag } from "./language-flags"

/**
 * Übersetzung (sidebar, under 3D): which language prompts reach the models in (the same
 * flag as in the dock), which local language model translates, which models it concerns,
 * and the latest translations – kept by the local bridge (uebersetzung.json).
 */

type Entry = {
  zeit: string
  fuer: string
  original: string
  englisch: string
  modell: string
  sekunden?: number
}

type Info = {
  modell: string
  standard: string
  modelle: string[]
  verlauf: Entry[]
}

function parseInfo(value: unknown): Info | null {
  if (!value || typeof value !== "object") return null
  const data = value as Partial<Info>
  return {
    modell: String(data.modell ?? ""),
    standard: String(data.standard ?? ""),
    modelle: Array.isArray(data.modelle) ? data.modelle.map(String) : [],
    verlauf: Array.isArray(data.verlauf) ? (data.verlauf as Entry[]) : [],
  }
}

const CHOICES: {
  value: PromptLanguage
  title: string
  text: string
  flag: React.ReactNode
}[] = [
  {
    value: "de",
    title: "Deutsch",
    text: "Modelle, die Deutsch verstehen, bekommen deinen Text so, wie er ist. Nur Modelle, die ausschließlich Englisch können, bekommen eine Übersetzung.",
    flag: <GermanFlag className="h-[15px] w-6" />,
  },
  {
    value: "en",
    title: "Englisch",
    text: "Jeder Prompt wird vorher ins Englische übersetzt – die meisten Modelle verstehen Englisch am besten.",
    flag: <BritishFlag className="h-[15px] w-6" />,
  },
  {
    value: "off",
    title: "Keine Übersetzung",
    text: "Dein Text geht immer unverändert an das Modell – auch an reine Englisch-Modelle.",
    flag: <NoFlag className="size-5" />,
  },
]

/** The installed language models as translators – measured on this PC on 2 Nov 2026 with
    four German sentences (an edit instruction, a reference to image 2, a sign with
    lettering, a scene). Ratings 1–5. */
type Translator = {
  name: string
  maker: string
  released: string
  params: string
  accuracy: number
  speed: number
  verdict: string
  measured: string
}

const TRANSLATORS: Record<string, Translator> = {
  "gemma4:26b-a4b": {
    name: "Gemma 4 26B",
    maker: "Google",
    released: "März 2026",
    params: "25,2 Mrd. (ca. 4 aktiv)",
    accuracy: 5,
    speed: 5,
    verdict:
      "Übersetzt genau, lässt Schrift wie „Bäckerei Müller“ stehen und beschreibt bei Änderungen Material und Farbe mit – die beste Wahl.",
    measured: "≈ 1 s pro Satz · 7 s beim ersten Laden",
  },
  "qwen3.6:27b-coding": {
    name: "Qwen3.6 27B",
    maker: "Alibaba",
    released: "Apr. 2026",
    params: "27,3 Mrd.",
    accuracy: 5,
    speed: 3,
    verdict:
      "Ebenso genau und sauber formuliert, aber rund dreimal langsamer; beschreibt Änderungen etwas knapper.",
    measured: "≈ 3 s pro Satz · 14 s beim ersten Laden",
  },
  "devstral-small-2:24b": {
    name: "Devstral Small 2",
    maker: "Mistral AI",
    released: "Dez. 2025",
    params: "24,0 Mrd.",
    accuracy: 4,
    speed: 2,
    verdict:
      "Flüssige, schöne Sätze – aber langsam, und bei Bildbezügen fehlt schon mal, wer gemeint ist.",
    measured: "≈ 4 s pro Satz · 16 s beim ersten Laden",
  },
  "qwen3-coder:30b": {
    name: "Qwen3-Coder 30B",
    maker: "Alibaba",
    released: "Juli 2025",
    params: "30,5 Mrd. (3,3 aktiv)",
    accuracy: 3,
    speed: 5,
    verdict:
      "Sehr schnell, aber ungenau: hat im Test aus dem Dackel einen Pudel gemacht – eigentlich ein Programmiermodell.",
    measured: "≈ 1 s pro Satz · 11 s beim ersten Laden",
  },
  "gpt-oss:20b": {
    name: "gpt-oss 20B",
    maker: "OpenAI",
    released: "Aug. 2025",
    params: "20,9 Mrd. (3,6 aktiv)",
    accuracy: 1,
    speed: 3,
    verdict:
      "Nicht geeignet: ein Denkmodell – es lieferte im Test zweimal gar keine Übersetzung (dann bleibt dein Text unübersetzt).",
    measured: "≈ 3 s pro Satz · 16 s beim ersten Laden",
  },
}

function Dots({ label, value }: { label: string; value: number }) {
  return (
    <span
      className="flex items-center gap-1.5"
      aria-label={`${label}: ${value} von 5`}
    >
      <span className="w-20 text-q-caption-sm-regular text-q-text-secondary">
        {label}
      </span>
      {Array.from({ length: 5 }, (_, index) => (
        <span
          key={index}
          className={cn(
            "size-2 rounded-full",
            index < value ? "bg-primary" : "bg-white/12"
          )}
        />
      ))}
    </span>
  )
}

/** The chosen model in one line; "Ändern" unfolds every installed one to compare. */
function TranslatorSection({
  info,
  saving,
  onChoose,
}: {
  info: Info | null
  saving: boolean
  onChoose: (model: string) => void
}) {
  const [open, setOpen] = useState(false)
  const current = info ? TRANSLATORS[info.modell] : undefined
  // best first: accuracy, then speed; models not compared yet at the end
  const listed = [...(info?.modelle ?? [])].sort((a, b) => {
    const x = TRANSLATORS[a]
    const y = TRANSLATORS[b]
    if (!x || !y) return x ? -1 : y ? 1 : a.localeCompare(b)
    return y.accuracy - x.accuracy || y.speed - x.speed
  })
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-q-body-md-medium text-foreground">
            Übersetzungsmodell
          </h2>
          <p className="text-q-caption-sm-regular text-q-text-secondary">
            aus Ollama – nur kurz geladen, danach gleich wieder entladen
          </p>
        </div>
        <div className="flex flex-col items-center text-center">
          {info ? (
            <>
              <span className="text-q-body-md-semi-bold text-foreground">
                {current?.name ?? info.modell}
              </span>
              <span className="text-q-caption-sm-regular text-q-text-secondary">
                {current
                  ? `${current.maker} · ${current.released} · ${current.measured.split(" · ")[0]}`
                  : "noch nicht verglichen"}
              </span>
            </>
          ) : (
            <Loader2 className="size-4 animate-spin text-q-text-secondary" />
          )}
        </div>
        <div className="flex items-center justify-end gap-2">
          {/* the translators are Ollama models: their folder is KI-Modelle/Code & Sprache */}
          <button data-nur-vor-ort
            type="button"
            onClick={() => void openModelsFolder("code").catch(() => undefined)}
            title="Modellordner öffnen"
            aria-label="Modellordner öffnen"
            className="flex size-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-q-text-secondary hover:bg-white/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <FolderOpen className="size-4" />
          </button>
          <button
            type="button"
            aria-expanded={open}
            disabled={!info || info.modelle.length === 0}
            onClick={() => setOpen((value) => !value)}
            className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-q-body-sm-medium text-foreground hover:bg-white/8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
          >
            {open ? "Einklappen" : "Ändern"}
            {open ? (
              <ChevronUp className="size-4" />
            ) : (
              <ChevronDown className="size-4" />
            )}
          </button>
        </div>
      </div>
      {info && info.modelle.length === 0 ? (
        <p className="text-q-body-sm-regular text-q-text-secondary">
          Ollama antwortet nicht – ohne Sprachmodell gehen die Prompts
          unübersetzt an die Modelle.
        </p>
      ) : null}
      {open && info ? (
        <div className="flex flex-col gap-2">
          {listed.map((name) => {
            const entry = TRANSLATORS[name]
            const chosen = info.modell === name
            return (
              <button
                key={name}
                type="button"
                aria-pressed={chosen}
                disabled={saving}
                onClick={() => onChoose(name)}
                className={cn(
                  "flex flex-col gap-2 rounded-xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60 sm:flex-row sm:items-center sm:gap-5",
                  chosen
                    ? "border-primary/60 bg-primary/10"
                    : "border-white/10 bg-white/[0.02] hover:bg-white/5"
                )}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-q-body-sm-medium text-foreground">
                      {entry?.name ?? name}
                    </span>
                    {name === info.standard ? (
                      <span className="rounded-md bg-primary/20 px-1.5 text-q-caption-sm-medium text-foreground">
                        empfohlen
                      </span>
                    ) : null}
                    {chosen ? (
                      <span className="text-q-caption-sm-medium text-primary">
                        ausgewählt
                      </span>
                    ) : null}
                  </span>
                  <span className="text-q-caption-sm-regular text-q-text-secondary">
                    {entry
                      ? `${entry.maker} · erschienen ${entry.released} · ${entry.params} Parameter · ${entry.measured}`
                      : name}
                  </span>
                  <span className="text-q-body-sm-regular text-q-text-secondary">
                    {entry?.verdict ??
                      "Noch nicht verglichen – probier es aus und schau unten bei den letzten Übersetzungen."}
                  </span>
                </span>
                {entry ? (
                  <span className="flex shrink-0 flex-col gap-1">
                    <Dots label="Genauigkeit" value={entry.accuracy} />
                    <Dots label="Tempo" value={entry.speed} />
                  </span>
                ) : null}
              </button>
            )
          })}
          <p className="text-q-caption-sm-regular text-q-text-secondary">
            Verglichen am 2. Nov. 2026 auf diesem PC mit vier deutschen Sätzen –
            einer Bearbeiten-Anweisung, einem Bildbezug („Jacke aus @Bild2“),
            einem Schild mit Schrift und einer Szene.
          </p>
        </div>
      ) : null}
    </section>
  )
}

function Section({
  title,
  hint,
  children,
  action,
  collapsible = false,
  summary,
}: {
  title: string
  hint?: string
  children: React.ReactNode
  action?: React.ReactNode
  /** folded by default: the header opens it, so the latest translations are close */
  collapsible?: boolean
  /** shown on the folded header instead of the hint, e.g. "12 Modelle · 7 übersetzt" */
  summary?: string
}) {
  const [open, setOpen] = useState(!collapsible)
  const heading = (
    <div className="flex flex-col gap-0.5 text-left">
      <h2 className="text-q-body-md-medium text-foreground">{title}</h2>
      {(open ? hint : (summary ?? hint)) ? (
        <p className="text-q-body-sm-regular text-q-text-secondary">
          {open ? hint : (summary ?? hint)}
        </p>
      ) : null}
    </div>
  )
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
      {collapsible ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="group flex items-center justify-between gap-4"
        >
          {heading}
          {/* big and centred beside both header lines – as wide as the "Ändern" pill */}
          <span className="flex h-9 w-24 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-q-text-secondary group-hover:bg-white/8 group-hover:text-foreground">
            {open ? (
              <ChevronUp className="size-6" />
            ) : (
              <ChevronDown className="size-6" />
            )}
          </span>
        </button>
      ) : (
        <div className="flex items-start justify-between gap-4">
          {heading}
          {action}
        </div>
      )}
      {open ? children : null}
    </section>
  )
}

export function TranslationPage() {
  const { language, setLanguage } = usePromptLanguage()
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const refresh = useCallback(() => {
    loadTranslation()
      .then((value) => {
        setInfo(parseInfo(value))
        setError(null)
      })
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught))
      )
  }, [])
  useEffect(() => {
    refresh()
    // new translations show up while the page is open
    const timer = window.setInterval(refresh, 5000)
    return () => window.clearInterval(timer)
  }, [refresh])

  const choose = (model: string) => {
    setSaving(true)
    changeTranslationModel(model)
      .then((value) => setInfo(parseInfo(value)))
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught))
      )
      .finally(() => setSaving(false))
  }

  // the models the flag concerns, and what happens to their prompts right now
  const concerned = MODELS.filter(
    (model, index) =>
      hasPromptLanguage(model) &&
      !model.info?.unavailable &&
      // a tool once, even when it can run on several AI models
      MODELS.findIndex(
        (other) => (other.tool?.id ?? other.id) === (model.tool?.id ?? model.id)
      ) === index
  )

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-10">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <header className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white/5">
            <Languages className="size-5" />
          </span>
          <div className="flex flex-col">
            <h1 className="text-q-headline-sm-semi-bold">Übersetzung</h1>
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Übersetzt deine Prompts auf diesem PC ins Englische, bevor ein
              Modell rechnet – nichts verlässt deinen Rechner.
            </p>
          </div>
        </header>

        <Section
          title="Sprache deiner Prompts"
          hint="Gilt für alle Modelle – dieselbe Flagge wie im Dock direkt hinter dem Modell."
        >
          <div className="grid gap-2 sm:grid-cols-3">
            {CHOICES.map((choice) => (
              <button
                key={choice.value}
                type="button"
                aria-pressed={language === choice.value}
                onClick={() => setLanguage(choice.value)}
                className={cn(
                  "flex flex-col gap-2 rounded-xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  language === choice.value
                    ? "border-primary/60 bg-primary/10"
                    : "border-white/10 bg-white/[0.02] hover:bg-white/5"
                )}
              >
                <span className="flex items-center gap-2 text-q-body-sm-medium text-foreground">
                  {choice.flag}
                  {choice.title}
                </span>
                <span className="text-q-caption-sm-regular text-q-text-secondary">
                  {choice.text}
                </span>
              </button>
            ))}
          </div>
        </Section>

        <TranslatorSection info={info} saving={saving} onChoose={choose} />

        <Section
          title="Wen das betrifft"
          hint="Mit deiner Einstellung gerade – Code-Modelle verstehen Deutsch und bekommen nie eine Übersetzung."
          collapsible
          summary={`${concerned.length} Modelle · ${
            concerned.filter((model) => translatesPrompt(model, language))
              .length
          } davon werden übersetzt – zum Aufklappen anklicken`}
        >
          <ul className="flex flex-col divide-y divide-white/5">
            {concerned.map((model) => {
              const translated = translatesPrompt(model, language)
              return (
                <li
                  key={model.id}
                  className="flex items-center justify-between gap-3 py-2"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-q-body-sm-medium text-foreground">
                      {model.tool?.title ?? model.label}
                    </span>
                    <span className="text-q-caption-sm-regular text-q-text-secondary">
                      {speaksOnlyEnglish(model)
                        ? "versteht nur Englisch zuverlässig"
                        : "versteht auch Deutsch"}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "flex shrink-0 items-center gap-1.5 text-q-caption-sm-medium",
                      translated ? "text-foreground" : "text-q-text-secondary"
                    )}
                  >
                    {translated ? (
                      <>
                        <BritishFlag />
                        wird übersetzt
                      </>
                    ) : language === "off" && speaksOnlyEnglish(model) ? (
                      <>
                        <NoFlag />
                        unübersetzt
                      </>
                    ) : (
                      <>
                        <GermanFlag />
                        so wie geschrieben
                      </>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </Section>

        <Section
          title="Letzte Übersetzungen"
          hint="Dein Text bleibt im Verlauf stehen; die englische Fassung steht zusätzlich in den Herkunftsangaben jedes Bilds."
          action={
            <button
              type="button"
              aria-label="Neu laden"
              onClick={refresh}
              className="flex size-8 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground"
            >
              <RefreshCw className="size-4" />
            </button>
          }
        >
          {error ? (
            <p
              role="alert"
              className="text-q-body-sm-regular text-q-state-error-fg"
            >
              {error}
            </p>
          ) : null}
          {info && info.verlauf.length === 0 ? (
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Noch nichts übersetzt.
            </p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {info?.verlauf.map((entry, index) => (
              <li
                key={`${entry.zeit}-${index}`}
                className="flex flex-col gap-1.5 rounded-xl border border-white/8 bg-black/20 p-3"
              >
                <span className="flex flex-wrap items-center gap-x-2 text-q-caption-sm-regular text-q-text-secondary">
                  <span className="text-foreground">{entry.fuer}</span>
                  <span>·</span>
                  <span>{entry.zeit.slice(0, 16).replace("T", " ")}</span>
                  <span>·</span>
                  <span>
                    übersetzt mit {entry.modell}
                    {entry.sekunden != null
                      ? ` in ${String(entry.sekunden).replace(".", ",")} s`
                      : ""}
                  </span>
                </span>
                <span className="grid items-start gap-2 text-q-body-sm-regular sm:grid-cols-[1fr_auto_1fr]">
                  <span className="flex items-start gap-2 text-q-text-secondary">
                    <GermanFlag className="mt-1" />
                    {entry.original}
                  </span>
                  <ArrowRight className="mt-0.5 hidden size-4 text-q-text-secondary sm:block" />
                  <span className="flex items-start gap-2 text-foreground">
                    <BritishFlag className="mt-1" />
                    {entry.englisch}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  )
}
