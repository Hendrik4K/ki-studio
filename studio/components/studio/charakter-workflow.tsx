"use client"

/* eslint-disable @next/next/no-img-element -- local previews bypass the image proxy */

import { useEffect, useRef, useState } from "react"
import type { DragEvent, ReactNode } from "react"
import {
  Check,
  Dices,
  FolderOpen,
  ImagePlus,
  Loader2,
  Plus,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Wand2,
  X,
} from "lucide-react"

import { projectAction } from "@/generation/actions"
import { getModel } from "@/generation/catalog"
import type { GenerationPlane } from "@/generation/catalog"
import {
  DETAILS_MAX,
  FESTE_FELDER,
  HILFE_FELDER,
  STARTBILDER,
  STARTBILD_ZUSATZ,
  VORLAGEN,
  neuerSeed,
  personText,
  useCharakterWorkflow,
} from "@/lib/studio/charakter-workflow"
import type { Auftrag, Detail } from "@/lib/studio/charakter-workflow"
import type { RunRecord } from "@/lib/studio/history"
import type { AssetLibraryItem } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"

import { AssetLibraryModal } from "./asset-library"

/**
 * Charakter-Workflow (Werkstatt-Eintrag „Charakter-Sheet“): Figur → Einstellungen → sieben Felder →
 * Blatt + Ergebnis-Ordner. Jedes Bild läuft als normaler Auftrag über die Warteschlange der Brücke und
 * steht damit auch im Verlauf; Stand und Bild kommen aus diesem Auftrag (records).
 */

const WERKSTATT = { titel: "Character Sheet Pro", icon: "layers" }
const STARTMODELL = "local-flux2-klein-4b"
const FELDMODELL = "local-tool-charakterkachel"

type Props = {
  records: RunRecord[]
  submit: (
    plane: GenerationPlane,
    werkstatt?: RunRecord["werkstatt"]
  ) => Promise<RunRecord | null>
  library: AssetLibraryItem[]
  upload: (file: File) => Promise<AssetLibraryItem>
}

/** The Fashion-Werkstatt's slow calls (Gemma) – a route, see app/api/werkstatt. */
async function werkstatt(
  aktion: string,
  body: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const response = await fetch("/api/werkstatt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ aktion, ...body }),
  })
  const answer = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null
  if (!response.ok || !answer)
    throw new Error(
      (answer?.error as string | undefined) ??
        `Die Anfrage an die Brücke ist gescheitert (${response.status}).`
    )
  return answer
}

function defaults(modelId: string) {
  return Object.fromEntries(
    Object.entries(getModel(modelId).settings).map(([key, field]) => [
      key,
      field.default,
    ])
  )
}

type Stand = {
  status: "leer" | "laeuft" | "fertig" | "fehler"
  url?: string
  fehler?: string
}

function standVon(records: RunRecord[], auftrag?: Auftrag): Stand {
  if (!auftrag) return { status: "leer" }
  const run = records.find((r) => r.id === auftrag.id)
  if (!run) return { status: "laeuft" }
  if (run.status === "completed" && run.urls[0])
    return { status: "fertig", url: run.urls[0] }
  if (run.status === "failed")
    return { status: "fehler", fehler: run.error ?? "Fehlgeschlagen" }
  return { status: "laeuft" }
}

function Schritt({
  nummer,
  titel,
  hinweis,
  children,
  aktion,
}: {
  nummer: number
  titel: string
  hinweis?: string
  children: ReactNode
  aktion?: ReactNode
}) {
  return (
    <section className="flex flex-col gap-3 rounded-3xl border border-white/8 bg-white/[0.02] p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/8 text-q-body-sm-medium text-foreground">
            {nummer}
          </span>
          <div className="flex flex-col gap-0.5">
            <h2 className="text-q-body-md-medium text-foreground">{titel}</h2>
            {hinweis ? (
              <p className="max-w-2xl text-q-body-sm-regular text-q-text-secondary">
                {hinweis}
              </p>
            ) : null}
          </div>
        </div>
        {aktion}
      </header>
      {children}
    </section>
  )
}

function Knopf({
  onClick,
  disabled,
  children,
  haupt,
  title,
}: {
  onClick: () => void
  disabled?: boolean
  children: ReactNode
  haupt?: boolean
  title?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-q-body-sm-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50",
        haupt
          ? "bg-primary text-primary-foreground hover:bg-primary/85"
          : "border border-white/12 text-foreground hover:bg-white/8"
      )}
    >
      {children}
    </button>
  )
}

function Wahl({
  an,
  onClick,
  children,
}: {
  an: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={an}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-q-body-sm-regular transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        an
          ? "border-primary bg-primary/15 text-foreground"
          : "border-white/12 text-q-text-secondary hover:text-foreground"
      )}
    >
      {an ? <Check className="size-3.5 text-primary" /> : null}
      {children}
    </button>
  )
}

export function CharakterWorkflow({ records, submit, library, upload }: Props) {
  const s = useCharakterWorkflow()
  const [fehler, setFehler] = useState<string | null>(null)
  const [denkt, setDenkt] = useState<"vorschlag" | "formulieren" | null>(null)
  const [schickt, setSchickt] = useState(false)
  const [legtAb, setLegtAb] = useState(false)
  const [waehlt, setWaehlt] = useState(false)
  const [zieht, setZieht] = useState(false)

  const [erkennt, setErkennt] = useState(false)
  const [eigenes, setEigenes] = useState("")
  const erkanntFuer = useRef<string | null>(null)

  // the four fixed fields, then the figure's own details (Gemma, Hendrik 26.11.2026)
  const aktiveDetails = s.details.filter((d) => d.aktiv)
  const felder = [
    ...FESTE_FELDER.map((f) => ({
      id: f.id as string,
      titel: f.titel as string,
      aktiv: s.aktiv[f.id],
      detail: undefined as Detail | undefined,
    })),
    ...s.details.map((d) => ({
      id: d.id,
      titel: d.titel,
      aktiv: d.aktiv,
      detail: d as Detail | undefined,
    })),
  ].map((f) => ({ ...f, stand: standVon(records, s.felder[f.id]) }))
  const fertig = felder.filter((f) => f.aktiv && f.stand.status === "fertig")
  const laufen = felder.filter((f) => f.stand.status === "laeuft")
  const kandidaten = s.kandidaten.map((k) => ({
    ...k,
    stand: standVon(records, k),
  }))

  async function versuch(arbeit: () => Promise<void>) {
    setFehler(null)
    try {
      await arbeit()
    } catch (caught) {
      setFehler(caught instanceof Error ? caught.message : String(caught))
    }
  }

  // --- 1 Figur -------------------------------------------------------------------------------
  const vorschlag = () =>
    versuch(async () => {
      setDenkt("vorschlag")
      try {
        const antwort = await werkstatt("vorschlag", {
          rolle: "person",
          vorher: s.beschreibung ? [s.beschreibung] : [],
        })
        if (typeof antwort.text === "string")
          s.set({ beschreibung: antwort.text, prompt: "" })
      } finally {
        setDenkt(null)
      }
    })

  async function ausformulieren(): Promise<string> {
    const text = personText(s.beschreibung, s.hilfe)
    if (!text)
      throw new Error(
        "Beschreib zuerst die Person – oder hol dir mit „Vorschlag“ eine."
      )
    setDenkt("formulieren")
    try {
      const antwort = await werkstatt("beschreiben", {
        text,
        rolle: "person",
        naehe: 0.65,
      })
      // describe_picture answers { deutsch, englisch }: the English one goes to FLUX
      const prompt =
        typeof antwort.englisch === "string" ? antwort.englisch : ""
      if (!prompt) throw new Error("Gemma 4 hat keinen Text geliefert.")
      s.set({ prompt })
      return prompt
    } finally {
      setDenkt(null)
    }
  }

  const startbilderErzeugen = () =>
    versuch(async () => {
      const prompt = s.prompt.trim() || (await ausformulieren())
      setSchickt(true)
      try {
        const neu: Auftrag[] = []
        for (let i = 0; i < STARTBILDER; i++) {
          const seed = neuerSeed()
          const run = await submit(
            {
              model: STARTMODELL,
              prompt: { text: `${prompt} ${STARTBILD_ZUSATZ}` },
              media: {},
              settings: {
                ...defaults(STARTMODELL),
                aspectRatio: "3:4",
                resolution: "1 MP",
              },
              translate: false,
              seed,
            },
            WERKSTATT
          )
          if (!run)
            throw new Error("Konnte nicht starten – läuft die ComfyUI-Brücke?")
          neu.push({ id: run.id, seed })
        }
        s.set({ kandidaten: neu, startbild: null })
      } finally {
        setSchickt(false)
      }
    })

  async function fotoAblegen(files: File[]) {
    const bild = files.find((f) => f.type.startsWith("image/"))
    if (!bild) return
    await versuch(async () => {
      const item = await upload(bild)
      s.set({ startbild: item.src, felder: {}, ergebnis: null })
    })
  }

  // --- 2 Details der Figur: Gemma schaut aufs Startbild (nur Prozessor, ~1 Minute) ------------
  const detailsErkennen = (startbild: string) =>
    versuch(async () => {
      erkanntFuer.current = startbild
      setErkennt(true)
      try {
        const antwort = await werkstatt("charakter-details", { startbild })
        const liste = Array.isArray(antwort.details) ? antwort.details : []
        const stempel = Date.now().toString(36)
        const details: Detail[] = liste
          .filter(
            (d): d is { titel: string; motiv: string } =>
              !!d &&
              typeof d.titel === "string" &&
              typeof d.motiv === "string"
          )
          .slice(0, DETAILS_MAX)
          .map((d, i) => ({
            id: `d-${stempel}-${i}`,
            titel: d.titel,
            motiv: d.motiv,
            aktiv: true,
          }))
        // own details stay; Gemma's earlier ones go
        const eigene = useCharakterWorkflow
          .getState()
          .details.filter((d) => d.eigen)
        const platz = DETAILS_MAX - details.length
        s.set({
          details: [
            ...details,
            ...eigene.map((d, i) => ({ ...d, aktiv: d.aktiv && i < platz })),
          ],
          detailsVon: startbild,
        })
      } finally {
        setErkennt(false)
      }
    })

  // a new start picture: find its details once
  useEffect(() => {
    const bild = s.startbild
    if (!bild || s.detailsVon === bild || erkanntFuer.current === bild) return
    void detailsErkennen(bild)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the start picture changes
  }, [s.startbild, s.detailsVon])

  function detailUmschalten(d: Detail) {
    if (!d.aktiv && aktiveDetails.length >= DETAILS_MAX) {
      setFehler(`Höchstens ${DETAILS_MAX} Details passen aufs Blatt.`)
      return
    }
    s.set({
      details: s.details.map((x) =>
        x.id === d.id ? { ...x, aktiv: !x.aktiv } : x
      ),
      ergebnis: null,
    })
  }

  function eigenesDetail() {
    const text = eigenes.trim()
    if (!text) return
    s.set({
      details: [
        ...s.details,
        {
          id: `d-${Date.now().toString(36)}-e`,
          titel: text.slice(0, 40),
          motiv: text,
          aktiv: aktiveDetails.length < DETAILS_MAX,
          eigen: true,
        },
      ],
      ergebnis: null,
    })
    setEigenes("")
  }

  // --- 3 Felder ------------------------------------------------------------------------------
  async function feldRechnen(id: string, seed: number) {
    if (!s.startbild) throw new Error("Zuerst ein Startbild wählen.")
    const detail = s.details.find((d) => d.id === id)
    const nr = detail ? aktiveDetails.findIndex((d) => d.id === id) + 1 : 0
    const run = await submit(
      {
        model: FELDMODELL,
        prompt: { text: detail ? detail.motiv : "" },
        media: {
          reference: [
            {
              id: s.startbild,
              url: s.startbild,
              role: "reference",
              kind: "image",
            },
          ],
        },
        settings: {
          ...defaults(FELDMODELL),
          kachel: detail ? "detail" : id,
          // the detail's place on the sheet decides its shape
          ...(detail
            ? {
                detail_nr: Math.max(1, nr),
                detail_anzahl: Math.max(1, aktiveDetails.length),
              }
            : {}),
          vorlage: s.vorlage,
          resolution: s.aufloesung,
        },
        translate: false,
        seed,
      },
      WERKSTATT
    )
    if (!run)
      throw new Error("Konnte nicht starten – läuft die ComfyUI-Brücke?")
    s.setFeld(id, { id: run.id, seed })
  }

  const alleRechnen = () =>
    versuch(async () => {
      setSchickt(true)
      try {
        for (const f of felder)
          if (
            f.aktiv &&
            (f.stand.status === "leer" || f.stand.status === "fehler")
          )
            await feldRechnen(f.id, s.seed)
      } finally {
        setSchickt(false)
      }
    })

  // --- 4 Ergebnis ----------------------------------------------------------------------------
  const ablegen = () =>
    versuch(async () => {
      setLegtAb(true)
      try {
        const antwort = await werkstatt("charakter-blatt", {
          kacheln: Object.fromEntries(fertig.map((f) => [f.id, f.stand.url])),
          startbild: s.startbild ?? "",
          titel: s.titel.trim() || "Charakter-Sheet",
          details: aktiveDetails.map(({ id, titel, motiv }) => ({
            id,
            titel,
            motiv,
          })),
          protokoll: {
            Vorlage: s.vorlage,
            Details: aktiveDetails.map((d) => d.titel).join(", ") || "keine",
            Auflösung: s.aufloesung,
            Zufallswert: s.seed,
            ...(s.start === "prompt" && s.prompt ? { Person: s.prompt } : {}),
            Startbild: s.startbild ?? "",
          },
        })
        if (typeof antwort.url === "string")
          s.set({
            ergebnis: {
              url: antwort.url,
              projekt: String(antwort.projekt ?? ""),
              ablage: String(antwort.ablage ?? ""),
            },
          })
      } finally {
        setLegtAb(false)
      }
    })

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setZieht(false)
    void fotoAblegen(Array.from(event.dataTransfer.files))
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto pr-1 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-q-headline-sm-semi-bold text-foreground">
            Character Sheet Pro
          </h1>
          <p className="max-w-3xl text-q-caption-sm-regular text-q-text-tertiary">
            Eine Figur von allen Seiten: Seite, vorne, hinten, Gesicht bis zum
            Ausschnitt, Hände, Kleidung und Schuhe – jedes Feld wird einzeln
            gerechnet und lässt sich für sich neu würfeln. Am Ende liegen Blatt,
            Felder, Startbild und Protokoll zusammen in einem Ordner.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={s.titel}
            onChange={(e) => s.set({ titel: e.target.value })}
            placeholder="Name der Figur"
            aria-label="Name der Figur"
            className="h-9 w-56 rounded-full border border-white/12 bg-black/30 px-4 text-q-body-sm-regular text-foreground outline-none placeholder:text-q-text-tertiary focus-visible:border-white/30"
          />
          <Knopf
            onClick={() => s.reset()}
            title="Alles leeren und neu anfangen (fertige Bilder bleiben im Verlauf)"
          >
            <RotateCcw className="size-4" />
            Neu anfangen
          </Knopf>
        </div>
      </header>

      {fehler ? (
        <p
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-q-state-error-fg/40 bg-q-state-error-fg/10 px-4 py-2 text-q-body-sm-regular text-q-state-error-fg"
        >
          {fehler}
          <button
            type="button"
            aria-label="Meldung schließen"
            onClick={() => setFehler(null)}
          >
            <X className="size-4" />
          </button>
        </p>
      ) : null}

      {/* 1 Figur */}
      <Schritt
        nummer={1}
        titel="Figur"
        hinweis="Das Startbild ist das A und O: Jedes Feld schaut nur auf dieses Bild. Was darauf fehlt (z. B. verdeckte Hände), wird später erfunden – am besten ganze Figur, ruhige Pose, Hände sichtbar."
      >
        <div className="flex gap-2">
          <Wahl
            an={s.start === "foto"}
            onClick={() => s.set({ start: "foto" })}
          >
            Figur hab ich schon
          </Wahl>
          <Wahl
            an={s.start === "prompt"}
            onClick={() => s.set({ start: "prompt" })}
          >
            Person neu erfinden
          </Wahl>
        </div>

        {s.start === "foto" ? (
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setZieht(true)
            }}
            onDragLeave={() => setZieht(false)}
            onDrop={onDrop}
            className={cn(
              "flex min-h-48 items-center gap-5 rounded-2xl border-2 border-dashed p-4 transition-colors",
              zieht ? "border-primary bg-primary/5" : "border-white/12"
            )}
          >
            {s.startbild ? (
              <img
                src={s.startbild}
                alt="Startbild"
                className="h-56 rounded-xl bg-black/30 object-contain"
              />
            ) : null}
            <div className="flex flex-col gap-2">
              <span className="text-q-body-sm-regular text-q-text-secondary">
                {s.startbild
                  ? "Das ist das Startbild. Ein anderes hier ablegen oder wählen."
                  : "Foto oder Zeichnung der Figur hier ablegen."}
              </span>
              <Knopf onClick={() => setWaehlt(true)}>
                <ImagePlus className="size-4" />
                Aus meinen Bildern
              </Knopf>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <textarea
              value={s.beschreibung}
              onChange={(e) => s.set({ beschreibung: e.target.value })}
              placeholder="Wer ist die Person? Zum Beispiel: Eine Frau Mitte 30 mit langen braunen Haaren, schwarzes ärmelloses Kleid, goldene Kette …"
              rows={4}
              className="w-full resize-y rounded-2xl border border-white/10 bg-black/30 p-4 text-q-body-md-regular text-foreground outline-none placeholder:text-q-text-tertiary focus-visible:border-white/25"
            />
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
              {HILFE_FELDER.map((f) => (
                <label key={f.id} className="flex flex-col gap-1">
                  <span className="text-q-caption-sm-medium text-q-text-secondary">
                    {f.titel}
                  </span>
                  <input
                    value={s.hilfe[f.id] ?? ""}
                    onChange={(e) => s.setHilfe(f.id, e.target.value)}
                    placeholder={f.beispiel}
                    className="h-9 rounded-xl border border-white/10 bg-black/30 px-3 text-q-body-sm-regular text-foreground outline-none placeholder:text-q-text-tertiary focus-visible:border-white/25"
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Knopf onClick={() => void vorschlag()} disabled={!!denkt}>
                {denkt === "vorschlag" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Dices className="size-4" />
                )}
                Vorschlag
              </Knopf>
              <Knopf
                onClick={() =>
                  void versuch(async () => void (await ausformulieren()))
                }
                disabled={!!denkt}
                title="Gemma 4 macht aus deiner Beschreibung einen sauberen englischen Bild-Prompt"
              >
                {denkt === "formulieren" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Wand2 className="size-4" />
                )}
                Ausformulieren
              </Knopf>
            </div>
            {s.prompt ? (
              <label className="flex flex-col gap-1">
                <span className="text-q-caption-sm-medium text-q-text-secondary">
                  So geht es an das Bildmodell (änderbar)
                </span>
                <textarea
                  value={s.prompt}
                  onChange={(e) => s.set({ prompt: e.target.value })}
                  rows={3}
                  className="w-full resize-y rounded-2xl border border-white/10 bg-black/30 p-3 text-q-body-sm-regular text-foreground outline-none focus-visible:border-white/25"
                />
              </label>
            ) : null}
            <div>
              <Knopf
                haupt
                onClick={() => void startbilderErzeugen()}
                disabled={schickt || !!denkt}
              >
                {schickt ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Sparkles className="size-4" />
                )}
                {STARTBILDER} Startbilder erzeugen
              </Knopf>
            </div>
            {kandidaten.length ? (
              <div className="flex flex-wrap gap-3">
                {kandidaten.map((k) => {
                  const an = !!k.stand.url && k.stand.url === s.startbild
                  return (
                    <button
                      key={k.id}
                      type="button"
                      aria-pressed={an}
                      disabled={k.stand.status !== "fertig"}
                      onClick={() =>
                        k.stand.url &&
                        s.set({
                          startbild: k.stand.url,
                          felder: {},
                          ergebnis: null,
                        })
                      }
                      className={cn(
                        "relative flex h-64 w-48 items-center justify-center overflow-hidden rounded-xl border-2 bg-black/30 transition-colors",
                        an
                          ? "border-primary"
                          : "border-white/10 hover:border-white/30"
                      )}
                    >
                      {k.stand.url ? (
                        <img
                          src={k.stand.url}
                          alt="Startbild-Vorschlag"
                          className="size-full object-cover"
                        />
                      ) : k.stand.status === "fehler" ? (
                        <span className="p-3 text-q-caption-sm-regular text-q-state-error-fg">
                          {k.stand.fehler}
                        </span>
                      ) : (
                        <Loader2 className="size-5 animate-spin text-q-text-tertiary" />
                      )}
                      {an ? (
                        <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                          <Check className="size-4" />
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            ) : null}
          </div>
        )}
      </Schritt>

      {/* 2 Einstellungen */}
      <Schritt
        nummer={2}
        titel="Einstellungen"
        hinweis="„Fotorealistisch“ macht aus einer 3D-Figur oder Zeichnung echte Fotos. Die Details sucht Gemma auf dem Startbild – nur, was die Figur wirklich hat (Ringe, Ohrringe, Brille, Tattoo, Schuhe …). Abgewählte Felder bleiben auf dem Blatt hellgrau – weniger Felder gehen schneller (je Feld etwa 40 Sekunden)."
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-28 text-q-body-sm-regular text-q-text-secondary">
              Vorlage
            </span>
            {VORLAGEN.map((v) => (
              <Wahl
                key={v}
                an={s.vorlage === v}
                onClick={() => s.set({ vorlage: v })}
              >
                {v}
              </Wahl>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-28 text-q-body-sm-regular text-q-text-secondary">
              Felder
            </span>
            {FESTE_FELDER.map((f) => (
              <Wahl
                key={f.id}
                an={s.aktiv[f.id]}
                onClick={() =>
                  s.set({ aktiv: { ...s.aktiv, [f.id]: !s.aktiv[f.id] } })
                }
              >
                {f.titel}
              </Wahl>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-28 text-q-body-sm-regular text-q-text-secondary">
              Details
            </span>
            {erkennt ? (
              <span className="flex items-center gap-1.5 text-q-body-sm-regular text-q-text-tertiary">
                <Loader2 className="size-3.5 animate-spin" />
                Gemma schaut aufs Startbild …
              </span>
            ) : !s.startbild ? (
              <span className="text-q-body-sm-regular text-q-text-tertiary">
                kommen aus dem Startbild
              </span>
            ) : null}
            {s.details.map((d) => (
              <Wahl key={d.id} an={d.aktiv} onClick={() => detailUmschalten(d)}>
                <span title={d.motiv}>{d.titel}</span>
              </Wahl>
            ))}
            {s.startbild ? (
              <button
                type="button"
                aria-label="Details neu erkennen"
                title="Gemma schaut noch einmal aufs Startbild (etwa eine Minute)"
                disabled={erkennt}
                onClick={() => void detailsErkennen(s.startbild!)}
                className="flex size-8 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground disabled:opacity-40"
              >
                <Sparkles className="size-4" />
              </button>
            ) : null}
            <input
              value={eigenes}
              onChange={(e) => setEigenes(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") eigenesDetail()
              }}
              placeholder="eigenes Detail, z. B. Tattoo am Arm"
              aria-label="Eigenes Detail"
              className="h-8 w-56 rounded-full border border-white/12 bg-black/30 px-3 text-q-body-sm-regular text-foreground outline-none placeholder:text-q-text-tertiary focus-visible:border-white/30"
            />
            <button
              type="button"
              aria-label="Detail hinzufügen"
              disabled={!eigenes.trim()}
              onClick={eigenesDetail}
              className="flex size-8 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground disabled:opacity-40"
            >
              <Plus className="size-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-28 text-q-body-sm-regular text-q-text-secondary">
              Auflösung
            </span>
            {(["1 MP", "2 MP"] as const).map((a) => (
              <Wahl
                key={a}
                an={s.aufloesung === a}
                onClick={() => s.set({ aufloesung: a })}
              >
                {a}
              </Wahl>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-28 text-q-body-sm-regular text-q-text-secondary">
              Zufallswert
            </span>
            <span className="text-q-body-sm-regular font-mono text-foreground">
              {s.seed}
            </span>
            <button
              type="button"
              aria-label="Neuer Zufallswert"
              title="Neuer Zufallswert – gilt für alle Felder, die noch gerechnet werden"
              onClick={() => s.set({ seed: neuerSeed() })}
              className="flex size-8 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground"
            >
              <Dices className="size-4" />
            </button>
          </div>
        </div>
      </Schritt>

      {/* 3 Felder */}
      <Schritt
        nummer={3}
        titel="Felder"
        hinweis={
          s.startbild
            ? "Jedes fertige Feld erscheint sofort. Gefällt eins nicht, nur dieses neu würfeln."
            : "Zuerst oben ein Startbild ablegen oder wählen."
        }
        aktion={
          <Knopf
            haupt
            onClick={() => void alleRechnen()}
            disabled={!s.startbild || schickt}
          >
            {schickt ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Play className="size-4" />
            )}
            {fertig.length || laufen.length
              ? "Fehlende rechnen"
              : "Alle rechnen"}
          </Knopf>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
          {felder.map((f) => (
            <div
              key={f.id}
              className={cn(
                "flex flex-col gap-1.5",
                !f.aktiv && "opacity-40"
              )}
            >
              <div className="relative flex aspect-[3/5] items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/30">
                {f.stand.url ? (
                  <img
                    src={f.stand.url}
                    alt={f.titel}
                    className="size-full object-cover"
                  />
                ) : f.stand.status === "laeuft" ? (
                  <Loader2 className="size-5 animate-spin text-q-text-tertiary" />
                ) : f.stand.status === "fehler" ? (
                  <span className="p-2 text-center text-q-caption-sm-regular text-q-state-error-fg">
                    {f.stand.fehler}
                  </span>
                ) : (
                  <span className="text-q-caption-sm-regular text-q-text-tertiary">
                    {f.aktiv ? "noch nicht gerechnet" : "abgewählt"}
                  </span>
                )}
              </div>
              <span className="flex items-center justify-between gap-1">
                <span className="text-q-body-sm-medium text-foreground">
                  {f.titel}
                </span>
                <button
                  type="button"
                  aria-label={`${f.titel} neu würfeln`}
                  title="Nur dieses Feld neu würfeln (neuer Zufallswert)"
                  disabled={!s.startbild || f.stand.status === "laeuft"}
                  onClick={() =>
                    void versuch(() => feldRechnen(f.id, neuerSeed()))
                  }
                  className="flex size-7 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground disabled:opacity-40"
                >
                  <RefreshCw className="size-3.5" />
                </button>
              </span>
            </div>
          ))}
        </div>
      </Schritt>

      {/* 4 Ergebnis */}
      <Schritt
        nummer={4}
        titel="Blatt und Ordner"
        hinweis="Setzt die fertigen Felder zum Blatt zusammen und legt alles unter Ergebnisse/Workflows/Charakter-Sheet ab – als ZIP oder Ordner, wie der Schalter der Werkstatt steht."
        aktion={
          <Knopf
            haupt
            onClick={() => void ablegen()}
            disabled={!fertig.length || legtAb || laufen.length > 0}
            title={
              laufen.length
                ? "Erst warten, bis alle Felder fertig sind"
                : undefined
            }
          >
            {legtAb ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Check className="size-4" />
            )}
            Blatt zusammensetzen
          </Knopf>
        }
      >
        {s.ergebnis ? (
          <div className="flex flex-col gap-2">
            <img
              src={s.ergebnis.url}
              alt="Charakter-Sheet"
              className="w-full max-w-5xl rounded-xl bg-black/30"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Knopf
                onClick={() =>
                  void versuch(async () => {
                    await projectAction(s.ergebnis!.projekt, "zeigen", "zip")
                  })
                }
              >
                <FolderOpen className="size-4" />
                Ordner zeigen
              </Knopf>
              {s.ergebnis.ablage ? (
                <span className="truncate text-q-caption-sm-regular text-q-text-tertiary">
                  {s.ergebnis.ablage}
                </span>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="text-q-body-sm-regular text-q-text-tertiary">
            {fertig.length
              ? `${fertig.length} von ${felder.filter((f) => f.aktiv).length} Feldern fertig.`
              : "Noch kein Feld fertig."}
          </p>
        )}
      </Schritt>

      <AssetLibraryModal
        open={waehlt}
        onOpenChange={setWaehlt}
        items={library}
        onUpload={upload}
        accept={["image"]}
        onSelect={(auswahl) => {
          s.set({ startbild: auswahl.src, felder: {}, ergebnis: null })
          setWaehlt(false)
        }}
      />
    </div>
  )
}
