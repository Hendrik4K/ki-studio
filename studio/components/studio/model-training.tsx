/* eslint-disable @next/next/no-img-element */
"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  Boxes,
  Check,
  ImagePlus,
  Loader2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Plus,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ToolPills } from "@/components/studio/tool-bar"
import {
  loadTraining,
  loadTrainings,
  trainingAction,
} from "@/generation/modelltraining"
import { uploadMedia } from "@/generation/upload"
import { cn } from "@/lib/utils"

/**
 * Eigene Modelle (Seitenleiste, view.kind "training"): oben die Übersicht aller trainierten Modelle mit Dauer, Datum,
 * Schritten und Güte, darunter das Training selbst. Eigene Charaktere als LoRA für FLUX.2 Klein. Fotos einer Person ablegen, von Gemma 4
 * beschreiben lassen, trainieren. Die Brücke trainiert in Abschnitten von 250 Schritten in ihrer Warteschlange,
 * speichert nach jedem Abschnitt einen Zwischenstand mit vier Probebildern und macht nach einem Abbruch dort weiter.
 * Den besten Zwischenstand wählt man selbst – er steht dann als eigenes Modell „Name · FLUX.2 Klein“ in der Liste
 * (gerechnet auf FLUX.2 Klein Base 4B, siehe klein2_workflow in bruecke_training.py).
 */

type Phase =
  | "neu"
  | "beschriften"
  | "bereit"
  | "wartet"
  | "vorbereiten"
  | "training"
  | "angehalten"
  | "fertig"
  | "fehler"

type Summary = {
  id: string
  name: string
  phase: Phase
  schritt: number
  gesamt: number
  gewaehlt: number | null
  fotos: number
  bild: string | null
  erledigt?: number
  angelegt?: number | null
  fertig_am?: number | null
  trainingszeit_s?: number | null
  basis?: string
  aufloesung?: number | null
  rang?: number | null
  vorlage_von?: string | null
  bewertung?: number | null
  kurve?: CurveHint | null
  format?: string
  /** a saved training state exists: "Weiter trainieren" can go on from the last step */
  kann_weiter?: boolean
}

/** What the bridge reads from the loss curve – deliberately weak, see kurven_hinweis() in bruecke_training.py. */
type CurveHint = {
  urteil: "lernt" | "eingependelt" | "flach"
  text: string
  gesunken_prozent: number
}

type Photo = { datei: string; url: string; text: string }
type Stage = { schritt: number; proben: string[] }

type Detail = {
  id: string
  name: string
  trigger: string
  klasse?: string
  gesamt: number
  abschnitt: number
  aufloesung: number
  format: string
  soll: string
  gewaehlt: number | null
  phase: Phase
  erledigt: number
  status: {
    text?: string
    schritt?: number
    sek_pro_schritt?: number
    loss?: number
  }
  fotos: Photo[]
  stufen: Stage[]
  kurve: [number, number][]
  eingerichtet: {
    ok: boolean
    fehlt: string[]
    rechner: "pc" | "kiste"
    /** what this machine's card can train (bridge: aufloesungen()) */
    aufloesungen?: number[]
    formate?: string[]
  }
}

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"]
const STEP_CHOICES = [1000, 2000, 3000, 4000, 5000]
const MAX_STEPS = 6000

const FORMAT_LABEL: Record<string, string> = {
  anpassen: "passt sich an",
  "1:1": "1:1",
  "3:4": "3:4",
  "4:3": "4:3",
  "2:3": "2:3",
  "16:9": "16:9",
  "9:16": "9:16",
}

/** "festes Format" picked: portrait photos of people fit 3:4 best */
const DEFAULT_FIXED_FORMAT = "3:4"

/** "Weiter trainieren" on a finished model: the next full thousand. */
function nextTotal(done: number) {
  return Math.min(MAX_STEPS, Math.floor(done / 1000) * 1000 + 1000)
}
const RUNNING: Phase[] = ["wartet", "vorbereiten", "training", "beschriften"]

const PHASE_LABEL: Record<Phase, string> = {
  neu: "Fotos sammeln",
  beschriften: "Gemma 4 beschreibt",
  bereit: "bereit zum Training",
  wartet: "wartet auf die Grafikkarte",
  vorbereiten: "bereitet vor",
  training: "trainiert",
  angehalten: "angehalten",
  fertig: "fertig",
  fehler: "Fehler",
}

function message(caught: unknown) {
  return caught instanceof Error ? caught.message : String(caught)
}

const CURVE_LABEL: Record<CurveHint["urteil"], string> = {
  lernt: "lernt noch",
  eingependelt: "eingependelt",
  flach: "kaum Änderung",
}

function day(seconds: number | null | undefined) {
  if (!seconds) return null
  return new Date(seconds * 1000).toLocaleDateString("de-DE", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

function duration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${Math.max(1, minutes)} min`
  const hours = Math.floor(minutes / 60)
  return `${hours} h ${minutes % 60} min`
}

export function ModelTraining() {
  const [list, setList] = useState<Summary[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [hint, setHint] = useState<string[]>([])

  const refresh = useCallback(async () => {
    try {
      const data = (await loadTrainings()) as { trainings?: Summary[] }
      const items = Array.isArray(data.trainings) ? data.trainings : []
      setList(items)
      const current = selected ?? items[0]?.id ?? null
      if (current !== selected) setSelected(current)
      if (current) setDetail((await loadTraining(current)) as Detail)
      else setDetail(null)
      setError(null)
    } catch (caught) {
      setError(message(caught))
    }
  }, [selected])

  const active = detail ? RUNNING.includes(detail.phase) : false
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load and polling of the bridge
    void refresh()
    const timer = window.setInterval(
      () => void refresh(),
      active ? 3000 : 10000
    )
    return () => window.clearInterval(timer)
  }, [refresh, active])

  const act = async (
    label: string,
    body: Record<string, unknown>
  ): Promise<Record<string, unknown> | null> => {
    setBusy(label)
    try {
      const result = (await trainingAction(body)) as Record<string, unknown>
      await refresh()
      return result
    } catch (caught) {
      setError(message(caught))
      return null
    } finally {
      setBusy(null)
    }
  }

  const create = async (name: string) => {
    const result = await act("neu", { aktion: "neu", name })
    if (result && typeof result.id === "string") {
      setSelected(result.id)
      return true
    }
    return false
  }

  const rename = (id: string, name: string) =>
    void act("umbenennen", { aktion: "umbenennen", id, name })

  const scrollToTraining = () =>
    document
      .getElementById("training-bereich")
      ?.scrollIntoView({ behavior: "smooth", block: "start" })

  // a finished model goes on: raise the total, open it – the user starts it there
  const continueTraining = async (id: string, done: number) => {
    const result = await act("weiter", {
      aktion: "einstellungen",
      id,
      gesamt: nextTotal(done),
    })
    setSelected(id)
    if (result) scrollToTraining()
  }

  const fromTemplate = async (id: string) => {
    const result = await act("vorlage", { aktion: "vorlage", id })
    if (result && typeof result.id === "string") {
      setSelected(result.id)
      document
        .getElementById("training-bereich")
        ?.scrollIntoView({ behavior: "smooth", block: "start" })
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-10">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <header className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white/5">
            <Boxes className="size-5" />
          </span>
          <div className="flex flex-col">
            <h1 className="text-q-headline-sm-semi-bold">Eigene Modelle</h1>
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Alles, was du selbst trainiert hast – eigene Charaktere als LoRA
              für FLUX.2 Klein. Ein Neustart mit denselben Fotos geht mit einem
              Klick.
            </p>
          </div>
        </header>

        {error ? (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-q-body-sm-regular">
            <span>{error}</span>
            <button
              type="button"
              aria-label="Meldung schließen"
              onClick={() => setError(null)}
              className="text-q-text-secondary hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        ) : null}

        <ModelOverview
          items={list.filter((item) => (item.erledigt ?? 0) > 0)}
          selected={selected}
          busy={busy}
          onOpen={(id) => {
            setSelected(id)
            scrollToTraining()
          }}
          onTemplate={(id) => void fromTemplate(id)}
          onContinue={(id, done) => void continueTraining(id, done)}
          onRate={(id, value) =>
            void act("bewerten", { aktion: "bewerten", id, wert: value })
          }
        />

        <h2 id="training-bereich" className="scroll-mt-4 text-q-body-md-medium">
          Trainieren
        </h2>
        <div className="grid gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
          <aside className="flex flex-col gap-2">
            <NewCharacter busy={busy !== null} onCreate={create} />
            {list.length === 0 ? (
              <p className="px-1 text-q-caption-sm-regular text-q-text-secondary">
                Noch kein Charakter. Klick auf „Neuer Charakter“, gib einen
                Namen ein, zum Beispiel „Lena“, und lege dann ihre Fotos ab.
              </p>
            ) : null}
            {list.map((item) => (
              <CharacterRow
                key={item.id}
                item={item}
                selected={item.id === selected}
                onSelect={() => setSelected(item.id)}
                onRename={(name) => rename(item.id, name)}
              />
            ))}
          </aside>

          {detail ? (
            <TrainingDetail
              key={detail.id}
              detail={detail}
              busy={busy}
              hint={hint}
              act={act}
              onRename={(name) => rename(detail.id, name)}
              onTemplate={() => void fromTemplate(detail.id)}
              onHint={setHint}
              onError={setError}
            />
          ) : (
            <section className="flex min-h-64 flex-col justify-center gap-3 rounded-2xl border border-white/8 bg-white/[0.02] p-6">
              <h2 className="text-q-body-md-medium">So geht es</h2>
              <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-q-body-sm-regular text-q-text-secondary">
                <li>
                  Links auf „Neuer Charakter“ klicken, Namen eingeben, mit Enter
                  oder dem grünen Haken anlegen.
                </li>
                <li>
                  20 bis 30 gute Fotos der Person hineinziehen: scharf, nur
                  diese Person, verschiedenes Licht, verschiedene Orte und
                  Kleidung, Gesicht nah und ganzer Körper.
                </li>
                <li>
                  Gemma 4 beschreibt jedes Foto – du kannst die Texte ändern.
                </li>
                <li>
                  „Training starten“. Alle 250 Schritte entsteht ein
                  Zwischenstand mit vier Probebildern.
                </li>
                <li>
                  Den besten Zwischenstand wählen – dann steht der Charakter in
                  der Modellliste als „Name · FLUX.2 Klein“.
                </li>
              </ol>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function TrainingDetail({
  detail,
  busy,
  hint,
  act,
  onRename,
  onTemplate,
  onHint,
  onError,
}: {
  detail: Detail
  onRename: (name: string) => void
  busy: string | null
  hint: string[]
  act: (
    label: string,
    body: Record<string, unknown>
  ) => Promise<Record<string, unknown> | null>
  onTemplate: () => void
  onHint: (hint: string[]) => void
  onError: (text: string | null) => void
}) {
  const [uploading, setUploading] = useState<{
    done: number
    all: number
  } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const running = RUNNING.includes(detail.phase)
  const training = detail.soll === "laeuft"
  const started = detail.erledigt > 0 || training
  const captioned = detail.fotos.filter((photo) => photo.text).length
  const step = detail.status.schritt ?? detail.erledigt
  const rest =
    detail.status.sek_pro_schritt && training
      ? duration((detail.gesamt - step) * detail.status.sek_pro_schritt)
      : null

  const addFiles = async (files: File[]) => {
    const pictures = files.filter((file) => ACCEPTED.includes(file.type))
    const skipped = files.length - pictures.length
    if (pictures.length === 0) {
      onError(
        "Nur JPEG, PNG oder WebP. Fotos vom iPhone (HEIC) bitte vorher als JPEG speichern."
      )
      return
    }
    setUploading({ done: 0, all: pictures.length })
    const urls: string[] = []
    try {
      for (const file of pictures) {
        urls.push((await uploadMedia(file)).url)
        setUploading({ done: urls.length, all: pictures.length })
      }
    } catch (caught) {
      onError(message(caught))
    }
    setUploading(null)
    if (urls.length) {
      const result = await act("fotos", {
        aktion: "fotos",
        id: detail.id,
        urls,
      })
      const notes = Array.isArray(result?.hinweis)
        ? (result.hinweis as string[])
        : []
      onHint(
        skipped
          ? [...notes, `${skipped} Datei(en) übersprungen (kein JPEG/PNG/WebP)`]
          : notes
      )
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <section className="flex flex-col gap-4 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <EditableName
              name={detail.name}
              onRename={onRename}
              className="text-q-headline-sm-semi-bold"
            />
            <p className="text-q-caption-sm-regular text-q-text-secondary">
              Erkennungswort{" "}
              <code className="text-foreground">{detail.trigger}</code>
              {" · "}
              {detail.eingerichtet.rechner === "kiste"
                ? "trainiert auf kiste (W7900)"
                : "trainiert auf diesem PC (RX 7800 XT, Sparmodus)"}
              {` · ${detail.aufloesung} px · Format ${FORMAT_LABEL[detail.format ?? "anpassen"] ?? detail.format}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {training ? (
              <Button
                variant="outline"
                onClick={() =>
                  void act("stopp", { aktion: "stopp", id: detail.id })
                }
                disabled={busy !== null}
              >
                <Pause />
                Anhalten
              </Button>
            ) : (
              <Button
                onClick={() =>
                  void act("start", {
                    aktion: "start",
                    id: detail.id,
                    gesamt: detail.gesamt,
                  })
                }
                disabled={
                  busy !== null ||
                  detail.erledigt >= detail.gesamt ||
                  detail.phase === "beschriften" ||
                  detail.fotos.length < 5 ||
                  !detail.eingerichtet.ok
                }
              >
                {busy === "start" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Play />
                )}
                {detail.erledigt > 0 ? "Weiter trainieren" : "Training starten"}
              </Button>
            )}
            {detail.fotos.length ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Neustart mit denselben Fotos"
                title="Neustart: neues Training mit denselben Fotos und Beschriftungen, Einstellungen frei wählbar"
                onClick={onTemplate}
                disabled={busy !== null}
              >
                {busy === "vorlage" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <RotateCcw />
                )}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Charakter löschen"
              onClick={() => setConfirmDelete(true)}
              disabled={busy !== null}
            >
              <Trash2 />
            </Button>
          </div>
        </div>

        {confirmDelete ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-q-body-sm-regular">
            <span>
              „{detail.name}“ mit Fotos, Zwischenständen und LoRA in den
              Papierkorb legen?
            </span>
            <span className="flex gap-2">
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Behalten
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setConfirmDelete(false)
                  void act("loeschen", { aktion: "loeschen", id: detail.id })
                }}
              >
                In den Papierkorb
              </Button>
            </span>
          </div>
        ) : null}

        {!detail.eingerichtet.ok ? (
          <p className="text-q-body-sm-regular text-destructive">
            Auf diesem Rechner fehlt noch:{" "}
            {detail.eingerichtet.fehlt.join(", ")}
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3 text-q-body-sm-regular">
            <span className="flex items-center gap-2">
              {running ? (
                <Loader2 className="size-4 animate-spin text-q-text-secondary" />
              ) : detail.phase === "fertig" ? (
                <Check className="size-4" />
              ) : null}
              {detail.status.text ?? PHASE_LABEL[detail.phase]}
            </span>
            <span className="shrink-0 text-q-text-secondary">
              {started ? `${step} / ${detail.gesamt} Schritte` : null}
              {rest ? ` · noch etwa ${rest}` : null}
            </span>
          </div>
          {started ? (
            <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-700"
                style={{
                  width: `${Math.min(100, (step / detail.gesamt) * 100)}%`,
                }}
              />
            </div>
          ) : null}
          {!training ? (
            <TrainingSettings
              detail={detail}
              busy={busy !== null}
              onChange={(values) =>
                void act("einstellungen", {
                  aktion: "einstellungen",
                  id: detail.id,
                  ...values,
                })
              }
            />
          ) : null}
          {detail.kurve.length > 2 ? <LossCurve points={detail.kurve} /> : null}
        </div>
      </section>

      {detail.stufen.length ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-q-body-md-medium">Zwischenstände</h2>
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Länger ist nicht immer besser: Irgendwann lernt das Modell die
              Fotos auswendig – Posen und Kleidung wirken dann steif. Nimm den
              Stand, bei dem die Person gut getroffen ist und die Szenen
              trotzdem frei wirken.
            </p>
          </div>
          {detail.stufen.map((stage) => (
            <div
              key={stage.schritt}
              className={cn(
                "flex flex-col gap-2 rounded-xl border p-3",
                detail.gewaehlt === stage.schritt
                  ? "border-primary/60 bg-primary/10"
                  : "border-white/8"
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-q-body-sm-medium">
                  Schritt {stage.schritt}
                </span>
                {detail.gewaehlt === stage.schritt ? (
                  <span className="flex items-center gap-1.5 text-q-caption-sm-medium">
                    <Check className="size-4" /> gewählt – in der Modellliste
                    als „{detail.name} · FLUX.2 Klein“
                  </span>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() =>
                      void act("waehlen", {
                        aktion: "waehlen",
                        id: detail.id,
                        schritt: stage.schritt,
                      })
                    }
                  >
                    Diesen nehmen
                  </Button>
                )}
              </div>
              {stage.proben.length ? (
                <div className="grid grid-cols-4 gap-2">
                  {stage.proben.map((url) => (
                    <a key={url} href={url} target="_blank" rel="noreferrer">
                      <img
                        src={url}
                        alt={`Probebild bei Schritt ${stage.schritt}`}
                        loading="lazy"
                        className="aspect-[3/4] w-full rounded-lg object-cover"
                      />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-q-caption-sm-regular text-q-text-secondary">
                  Probebilder entstehen gleich in der Warteschlange …
                </p>
              )}
            </div>
          ))}
        </section>
      ) : null}

      <section
        className={cn(
          "flex flex-col gap-3 rounded-2xl border bg-white/[0.02] p-5 transition-colors",
          dragging ? "border-primary/60 bg-primary/5" : "border-white/8"
        )}
        onDragOver={(event) => {
          if (started) return
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          if (!started) void addFiles(Array.from(event.dataTransfer.files))
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-q-body-md-medium">
              Fotos ({detail.fotos.length})
            </h2>
            <p className="text-q-body-sm-regular text-q-text-secondary">
              {started
                ? "Mit diesen Fotos wird trainiert."
                : "Hierher ziehen oder auswählen – am besten 20 bis 30, lange Seite ab 1024 Pixel."}
            </p>
          </div>
          {!started ? (
            <div className="flex gap-2">
              <input
                ref={fileInput}
                type="file"
                accept={ACCEPTED.join(",")}
                multiple
                hidden
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? [])
                  event.target.value = ""
                  void addFiles(files)
                }}
              />
              <Button
                variant="outline"
                onClick={() => fileInput.current?.click()}
                disabled={uploading !== null || busy !== null}
              >
                {uploading ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <ImagePlus />
                )}
                {uploading
                  ? `Lädt ${uploading.done}/${uploading.all}`
                  : "Fotos hinzufügen"}
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  void act("beschriften", {
                    aktion: "beschriften",
                    id: detail.id,
                  })
                }
                disabled={
                  busy !== null ||
                  detail.fotos.length === 0 ||
                  detail.phase === "beschriften" ||
                  captioned === detail.fotos.length
                }
              >
                <Sparkles />
                {captioned === 0
                  ? "Von Gemma beschreiben lassen"
                  : `Fehlende beschreiben (${detail.fotos.length - captioned})`}
              </Button>
            </div>
          ) : null}
        </div>
        {hint.length ? (
          <ul className="list-disc pl-5 text-q-caption-sm-regular text-q-text-secondary">
            {hint.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
        {detail.fotos.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {detail.fotos.map((photo) => (
              <PhotoCard
                key={photo.datei}
                photo={photo}
                locked={started}
                onRemove={() =>
                  void act("foto-weg", {
                    aktion: "foto-weg",
                    id: detail.id,
                    datei: photo.datei,
                  })
                }
                onText={(text) =>
                  void act("text", {
                    aktion: "text",
                    id: detail.id,
                    datei: photo.datei,
                    text,
                  })
                }
              />
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={started}
            className="flex h-36 items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 text-q-body-sm-regular text-q-text-secondary hover:bg-white/5"
          >
            <ImagePlus className="size-5" /> Fotos hierher ziehen
          </button>
        )}
      </section>
    </div>
  )
}

function PhotoCard({
  photo,
  locked,
  onRemove,
  onText,
}: {
  photo: Photo
  locked: boolean
  onRemove: () => void
  onText: (text: string) => void
}) {
  const [text, setText] = useState(photo.text)
  const [editing, setEditing] = useState(false)
  // a caption Gemma writes later shows up, unless it is being edited right now
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follow the bridge while not editing
    if (!editing) setText(photo.text)
  }, [photo.text, editing])

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-white/8 p-2">
      <div className="relative">
        <img
          src={photo.url}
          alt=""
          loading="lazy"
          className="aspect-[4/3] w-full rounded-lg object-cover"
        />
        {!locked ? (
          <button
            type="button"
            aria-label="Foto entfernen"
            onClick={onRemove}
            className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <textarea
        value={text}
        readOnly={locked}
        onFocus={() => setEditing(true)}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          setEditing(false)
          if (text.trim() !== photo.text) onText(text)
        }}
        rows={3}
        placeholder="Noch keine Beschreibung – Gemma schreibt sie, oder selbst auf Englisch eintragen."
        aria-label="Beschreibung des Fotos (Englisch)"
        className="w-full resize-none rounded-lg border border-white/8 bg-transparent px-2 py-1.5 text-q-caption-sm-regular outline-none focus-visible:border-ring"
      />
    </div>
  )
}

function LossCurve({ points }: { points: [number, number][] }) {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)]
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)]
  const path = points
    .map(([x, y], i) => {
      const px = ((x - x0) / Math.max(1, x1 - x0)) * 100
      const py = 28 - ((y - y0) / Math.max(1e-6, y1 - y0)) * 26
      return `${i ? "L" : "M"}${px.toFixed(2)},${py.toFixed(2)}`
    })
    .join(" ")
  return (
    <figure className="flex flex-col gap-1">
      <svg
        viewBox="0 0 100 30"
        preserveAspectRatio="none"
        className="h-12 w-full"
        role="img"
        aria-label="Fehlerkurve des Trainings"
      >
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
          className="text-q-text-secondary"
        />
      </svg>
      <figcaption className="text-q-caption-sm-regular text-q-text-tertiary">
        Fehlerkurve (geglättet) – sinkt sie kaum noch, lohnen mehr Schritte
        selten. Entscheidend sind die Probebilder.
      </figcaption>
    </figure>
  )
}

function ModelOverview({
  items,
  selected,
  busy,
  onOpen,
  onTemplate,
  onContinue,
  onRate,
}: {
  items: Summary[]
  selected: string | null
  busy: string | null
  onOpen: (id: string) => void
  onTemplate: (id: string) => void
  onContinue: (id: string, done: number) => void
  onRate: (id: string, value: number) => void
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-q-body-md-medium">
          Deine Modelle ({items.length})
        </h2>
        <p className="text-q-body-sm-regular text-q-text-secondary">
          Die Güte vergibst du selbst mit Sternen nach den Probebildern – das
          ist das verlässlichste Maß. Der Hinweis aus der Fehlerkurve sagt nur,
          ob das Training noch lernt, nicht ob die Person getroffen ist.
        </p>
      </div>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/12 px-4 py-6 text-center text-q-body-sm-regular text-q-text-secondary">
          Noch kein trainiertes Modell. Unten unter „Trainieren“ einen Charakter
          anlegen und Fotos hineinlegen.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <ModelCard
              key={item.id}
              item={item}
              active={item.id === selected}
              busy={busy}
              onOpen={() => onOpen(item.id)}
              onTemplate={() => onTemplate(item.id)}
              onContinue={() =>
                onContinue(item.id, item.erledigt ?? item.schritt)
              }
              onRate={(value) => onRate(item.id, value)}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function ModelCard({
  item,
  active,
  busy,
  onOpen,
  onTemplate,
  onContinue,
  onRate,
}: {
  item: Summary
  active: boolean
  busy: string | null
  onOpen: () => void
  onTemplate: () => void
  onContinue: () => void
  onRate: (value: number) => void
}) {
  const done = item.erledigt ?? item.schritt
  // finished, but the loss curve still falls: offer to go on from the saved state
  const canContinue =
    !!item.kann_weiter &&
    item.kurve?.urteil === "lernt" &&
    done >= item.gesamt &&
    done < MAX_STEPS
  const time = item.trainingszeit_s ? duration(item.trainingszeit_s) : null
  const facts: [string, string | null][] = [
    ["Basismodell", item.basis ?? "FLUX.2 Klein Base 4B"],
    [
      "Schritte",
      `${done} von ${item.gesamt}${item.gewaehlt ? ` · gewählt: ${item.gewaehlt}` : ""}`,
    ],
    ["Trainingszeit", time ?? "nicht erfasst"],
    ["Datum", day(item.fertig_am) ?? day(item.angelegt)],
    [
      "Einstellungen",
      [
        item.aufloesung ? `${item.aufloesung} px` : null,
        item.format && item.format !== "anpassen"
          ? `Format ${item.format}`
          : null,
        item.rang ? `Rang ${item.rang}` : null,
        `${item.fotos} Fotos`,
      ]
        .filter(Boolean)
        .join(" · "),
    ],
  ]
  return (
    <article
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border bg-white/[0.02]",
        active ? "border-primary/60" : "border-white/8"
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className="relative block aspect-[4/3] bg-white/5"
        aria-label={`${item.name} öffnen`}
      >
        {item.bild ? (
          <img
            src={item.bild}
            alt=""
            loading="lazy"
            className="size-full object-cover"
          />
        ) : null}
        <span className="absolute top-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-q-caption-sm-medium text-white">
          {item.gewaehlt
            ? "fertig – im Studio wählbar"
            : PHASE_LABEL[item.phase]}
        </span>
      </button>
      <div className="flex flex-1 flex-col gap-3 p-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="truncate text-q-body-md-medium">{item.name}</h3>
          <Stars value={item.bewertung ?? 0} onRate={onRate} />
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-q-caption-sm-regular">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-q-text-tertiary">{label}</dt>
              <dd className="truncate text-q-text-secondary">{value ?? "–"}</dd>
            </div>
          ))}
          <dt className="text-q-text-tertiary">Fehlerkurve</dt>
          <dd
            className="text-q-text-secondary"
            title={item.kurve?.text ?? "Zu wenige Schritte für eine Aussage."}
          >
            {item.kurve
              ? `${CURVE_LABEL[item.kurve.urteil]} (−${item.kurve.gesunken_prozent.toLocaleString("de-DE")} %)`
              : "zu kurz für eine Aussage"}
          </dd>
        </dl>
        <div className="mt-auto flex flex-wrap gap-1.5 [&>button]:px-2">
          <Button variant="outline" size="sm" onClick={onOpen}>
            Öffnen
          </Button>
          {canContinue ? (
            <Button
              variant="outline"
              size="sm"
              onClick={onContinue}
              disabled={busy !== null}
              title={`Macht beim letzten Stand (Schritt ${done}) weiter, bis ${nextTotal(done)} Schritte – gestartet wird erst mit „Weiter trainieren“ im Training unten.`}
            >
              {busy === "weiter" ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Play />
              )}
              Weiter trainieren
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            onClick={onTemplate}
            disabled={busy !== null || item.fotos === 0}
            title="Neustart mit denselben Fotos und Beschriftungen: unten öffnet sich ein neues Training, dort wählst du Schritte, Auflösung und Format neu – gestartet wird erst mit „Training starten“. Das alte Modell bleibt, bis du es löschst."
          >
            {busy === "vorlage" ? (
              <Loader2 className="animate-spin" />
            ) : (
              <RotateCcw />
            )}
            Neustart
          </Button>
        </div>
      </div>
    </article>
  )
}

function Stars({
  value,
  onRate,
}: {
  value: number
  onRate: (value: number) => void
}) {
  return (
    <span
      className="flex shrink-0"
      role="group"
      aria-label={`Deine Bewertung: ${value || "keine"} von 5`}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`${n} von 5 Sternen`}
          aria-pressed={value === n}
          // clicking the current rating again clears it
          onClick={() => onRate(value === n ? 0 : n)}
          className="p-0.5 text-q-text-tertiary hover:text-foreground"
        >
          <Star
            className={cn(
              "size-4",
              n <= value && "fill-current text-foreground"
            )}
          />
        </button>
      ))}
    </span>
  )
}

/** The dashed "+ Neuer Charakter" tile; a click turns it into a name field with X (cancel) and a green tick
    (create) – Enter creates as well (Hendrik 26.11.2026). */
function NewCharacter({
  busy,
  onCreate,
}: {
  busy: boolean
  onCreate: (name: string) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const cancel = () => {
    setName("")
    setOpen(false)
  }
  const submit = async () => {
    const value = name.trim()
    if (!value || busy) return
    if (await onCreate(value)) cancel()
  }
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-15 items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 text-q-body-sm-medium text-q-text-secondary transition-colors hover:border-white/40 hover:bg-white/5 hover:text-foreground"
      >
        <Plus className="size-5 text-white" />
        Neuer Charakter
      </button>
    )
  return (
    <form
      className="flex h-15 items-center gap-1.5 rounded-xl border border-dashed border-white/30 px-1.5"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <button
        type="button"
        aria-label="Abbrechen"
        onClick={cancel}
        className="flex size-8 shrink-0 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground"
      >
        <X className="size-4" />
      </button>
      <Input
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") cancel()
        }}
        placeholder="Name, z. B. Lena"
        aria-label="Name des neuen Charakters"
        maxLength={60}
        className="h-8 min-w-0"
      />
      <button
        type="submit"
        aria-label="Charakter anlegen"
        disabled={!name.trim() || busy}
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-black transition-colors hover:bg-emerald-400 disabled:opacity-40"
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Check className="size-4" />
        )}
      </button>
    </form>
  )
}

/** A name with a grey pencil on hover; the pencil (or, where `clickName`, the name) turns it into a field –
    Enter or leaving it saves, Escape cancels. */
function EditableName({
  name,
  onRename,
  className,
  clickName = true,
}: {
  name: string
  onRename: (name: string) => void
  className?: string
  clickName?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(name)
  const start = () => {
    setValue(name)
    setEditing(true)
  }
  const save = () => {
    setEditing(false)
    const next = value.trim()
    if (next && next !== name) onRename(next)
  }
  if (editing)
    return (
      <Input
        autoFocus
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") save()
          if (event.key === "Escape") setEditing(false)
        }}
        maxLength={60}
        aria-label="Neuer Name"
        className="relative z-10 h-8"
      />
    )
  return (
    <span className="group/name flex min-w-0 items-center gap-1.5">
      {clickName ? (
        <button
          type="button"
          onClick={start}
          title="Umbenennen"
          className={cn("truncate text-left", className)}
        >
          {name}
        </button>
      ) : (
        <span className={cn("truncate", className)}>{name}</span>
      )}
      <button
        type="button"
        onClick={start}
        aria-label={`„${name}“ umbenennen`}
        className="relative z-10 shrink-0 text-q-text-tertiary opacity-0 transition-opacity group-hover/name:opacity-100 group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100"
      >
        <Pencil className="size-3.5" />
      </button>
    </span>
  )
}

/** One character in the list: a click opens it, the pencil beside the name renames it. */
function CharacterRow({
  item,
  selected,
  onSelect,
  onRename,
}: {
  item: Summary
  selected: boolean
  onSelect: () => void
  onRename: (name: string) => void
}) {
  return (
    <div
      className={cn(
        "group/row relative flex items-center gap-3 rounded-xl border p-2 transition-colors",
        selected
          ? "border-primary/60 bg-primary/10"
          : "border-white/8 bg-white/[0.02] hover:bg-white/5"
      )}
    >
      {/* the whole row opens the character; name field and pencil sit above it */}
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`${item.name} öffnen`}
        className="absolute inset-0 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      />
      <span className="pointer-events-none size-11 shrink-0 overflow-hidden rounded-lg bg-white/5">
        {item.bild ? (
          <img src={item.bild} alt="" className="size-full object-cover" />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <EditableName
          name={item.name}
          onRename={onRename}
          clickName={false}
          className="text-q-body-sm-medium"
        />
        <span className="pointer-events-none truncate text-q-caption-sm-regular text-q-text-secondary">
          {item.gewaehlt
            ? `fertig · Stand ${item.gewaehlt}`
            : RUNNING.includes(item.phase)
              ? `${PHASE_LABEL[item.phase]} · ${item.schritt}/${item.gesamt}`
              : `${PHASE_LABEL[item.phase]} · ${item.fotos} Fotos`}
        </span>
      </span>
    </div>
  )
}

/** Steps, resolution and picture format as pill bars (style of the tool bar). Resolution and format only before
    the first step – a saved state belongs to its pictures. Every change is saved at once; nothing starts. */
function TrainingSettings({
  detail,
  busy,
  onChange,
}: {
  detail: Detail
  busy: boolean
  onChange: (values: Record<string, unknown>) => void
}) {
  const fresh = detail.erledigt === 0
  const steps = [...new Set([...STEP_CHOICES, detail.gesamt])]
    .filter((value) => value > detail.erledigt && value <= MAX_STEPS)
    .sort((a, b) => a - b)
  const resolutions = detail.eingerichtet.aufloesungen ?? [512, 768, 1024]
  const format = detail.format ?? "anpassen"
  const fixed = format !== "anpassen"
  const formats = detail.eingerichtet.formate ?? Object.keys(FORMAT_LABEL)
  const pick = (values: Record<string, unknown>) => {
    if (!busy) onChange(values)
  }
  const row = (label: string, bar: React.ReactNode, note?: string) => (
    <div className="grid gap-1.5 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:items-center sm:gap-3">
      <span className="text-q-caption-sm-medium text-q-text-secondary">
        {label}
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        {bar}
        {note ? (
          <span className="text-q-caption-sm-regular text-q-text-tertiary">
            {note}
          </span>
        ) : null}
      </div>
    </div>
  )
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-white/8 p-3">
      {steps.length
        ? row(
            fresh ? "Schritte" : "Weiter bis",
            <ToolPills
              thin
              dense
              entries={steps.map((value) => ({
                key: String(value),
                active: detail.gesamt === value,
                label: value.toLocaleString("de-DE"),
                onClick: () => pick({ gesamt: value }),
              }))}
            />,
            `Zwischenstand mit Probebildern alle ${detail.abschnitt} Schritte – oft ist ein früher Stand der beste.`
          )
        : null}
      {fresh
        ? row(
            "Auflösung",
            <ToolPills
              thin
              dense
              entries={resolutions.map((value) => ({
                key: String(value),
                active: detail.aufloesung === value,
                label: `${value} px`,
                onClick: () => pick({ aufloesung: value }),
              }))}
            />,
            detail.eingerichtet.rechner === "kiste"
              ? "Höher = schärfere Gesichter und Details, aber deutlich länger."
              : "Höher = schärfere Gesichter und Details, aber deutlich länger. Mehr als 1024 px schafft die 16-GB-Karte hier nicht sicher."
          )
        : null}
      {fresh
        ? row(
            "Format",
            <div className="flex flex-col gap-1.5">
              <ToolPills
                thin
                entries={[
                  {
                    key: "anpassen",
                    active: !fixed,
                    label: "passt sich an die Fotos an",
                    onClick: () => pick({ format: "anpassen" }),
                  },
                  {
                    key: "fest",
                    active: fixed,
                    label: "festes Format",
                    onClick: () => {
                      if (!fixed) pick({ format: DEFAULT_FIXED_FORMAT })
                    },
                  },
                ]}
              />
              {fixed ? (
                <ToolPills
                  thin
                  dense
                  entries={formats
                    .filter((value) => value !== "anpassen")
                    .map((value) => ({
                      key: value,
                      active: format === value,
                      label: FORMAT_LABEL[value] ?? value,
                      onClick: () => pick({ format: value }),
                    }))}
                />
              ) : null}
            </div>,
            fixed
              ? "Alle Fotos werden auf dieses Format zugeschnitten – oben bleibt mehr stehen, dort ist meist der Kopf."
              : "Jedes Foto behält sein eigenes Format – gut, wenn Hoch- und Querformate gemischt sind."
          )
        : null}
    </div>
  )
}
